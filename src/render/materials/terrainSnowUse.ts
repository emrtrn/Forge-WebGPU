import { SNOW_TRAFFIC as c } from "../../engine/environment/snowTraffic.ts";
import { valueNoiseNode } from "./waterRipples.ts";
import * as TSLTyped from "three/tsl";
import { WHEEL_OFFSET } from "../../engine/terrain/snowUse.ts";

// Mirror terrain.ts's untyped TSL arithmetic and dynamic uniform indexing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
const { Fn, If, dFdx, dFdy, dot, sin, smoothstep, vec4, abs, clamp, float, floor, fract, int, max, min, mix, select, vec2, vec3 } =
  TSLTyped as unknown as Record<string, AnyNode>;

/** TSL twin of wheelLines. Section = lanes (-1 for paths), width, centre gap, half. */
export function wheelLinesNode(section: AnyNode, lane: AnyNode) {
  const split = section.z.greaterThan(0);
  const middle = select(split, float(0), lane.add(.5).mul(section.y).sub(section.w));
  const offset = select(split, section.w.add(section.z.mul(.5)).mul(.5), float(WHEEL_OFFSET));
  return vec2(middle.sub(offset), middle.add(offset));
}

const SEAM_SLOPE = 1.5;

/** Twin of wornSnow. Both stages share the same uniforms. The pixel passes the
 * depth its triangle was drawn with. Only the pixel
 * needs the slush and wet shares and the noise for the wet albedo. */
export function wornSnowNode(records: AnyNode, amount: AnyNode, depth: AnyNode, frame: AnyNode, packed: AnyNode, xz: AnyNode, drawn?: AnyNode) {
  const pixel = drawn !== undefined;
  return Fn(() => {
    // One metre of road is at most one metre across. A steeper frame is the
    // one triangle where it jumps to another road: the lines of both would
    // be squeezed into it. Derivatives need uniform control flow.
    const seam = pixel ? (() => {
      const ax = dFdx(frame.x), ay = dFdy(frame.x), px = dFdx(xz), py = dFdy(xz);
      return ax.mul(ax).add(ay.mul(ay)).greaterThan(dot(px, px).add(dot(py, py)).mul(SEAM_SLOPE ** 2)).toVar();
    })() : null;
    const result = (pixel ? vec4(depth, 0, 0, 0) : float(depth)).toVar();
    If(amount.greaterThan(0), () => {
      const code = int(packed);
      If(code.greaterThan(int(0)).and(frame.z.greaterThan(0)).and(depth.greaterThan(c.packed)), () => {
        const section = records.element(code.div(int(2)).sub(int(1)).mul(int(2))).toVar();
        const framed = code.mod(int(2)).equal(int(1));
        const a = abs(frame.x), churn = frame.w;
        If(section.x.greaterThan(0).and(a.lessThan(section.w).or(churn.greaterThan(0))), () => {
          const gap = section.z.mul(.5);
          const edge = select(section.w.lessThan(c.narrowHalf), min(c.edge, section.w.mul(c.narrowShare)), float(c.edge));
          const inside = smoothstep(section.w.sub(edge), section.w, a).oneMinus()
            .mul(select(gap.greaterThan(0), smoothstep(gap, gap.add(c.centreEdge), a), float(1))).toVar();
          const t = min(1, frame.z.mul(amount)).toVar();
          const n = valueNoiseNode(xz.div(c.noiseSize)).toVar();
          const n2 = valueNoiseNode(xz.div(c.fineSize)).toVar();
          const churned = t.mul(mix(n, n2, c.junctionFine).mul(c.junctionNoise).add(c.junction));
          const excess = depth.sub(c.packed);
          const pressed = churned.mul(churn).toVar(), ridge = float(0).toVar();
          If(framed, () => {
            let across = frame.x;
            for (const [wavelength, amplitude] of c.wander) across = across.sub(sin(frame.y.mul(2 * Math.PI / wavelength)).mul(amplitude));
            // Nearest left and right wheel may belong to different lanes.
            const lane = (x: AnyNode) => clamp(floor(x.add(section.w).div(section.y)), 0, section.x.sub(1));
            const left = wheelLinesNode(section, lane(across.add(WHEEL_OFFSET))).x;
            const right = wheelLinesNode(section, lane(across.sub(WHEEL_OFFSET))).y;
            const d = min(abs(across.sub(left)), abs(across.sub(right))).add(n2.sub(.5).mul(c.jitter)).toVar();
            const bottom = t.mul(c.widening).add(c.bottom);
            const line = smoothstep(bottom, bottom.add(c.shoulder), d).oneMinus();
            const strength = mix(c.compression, 1, t);
            const deep = line.mul(strength).mul(t.oneMinus().mul(c.variation).mul(n).oneMinus());
            const between = t.mul(c.between).mul(mix(1 - c.betweenNoise, 1, n));
            pressed.addAssign(max(deep, between).mul(inside).mul(churn.oneMinus()));
            ridge.assign(min(c.ridgeMax, excess.mul(c.ridgeShare).mul(strength)).mul(t).mul(inside).mul(churn.oneMinus())
              .mul(smoothstep(bottom.add(c.ridgeStart), bottom.add(c.ridgePeak), d))
              .mul(smoothstep(bottom.add(c.ridgePeak), bottom.add(c.ridgeEnd), d).oneMinus()));
          });
          const rise = max(c.packed, depth.sub(excess.mul(pressed)).add(ridge)).toVar();
          if (seam) If(seam, () => {
            rise.assign(drawn);
            pressed.assign(clamp(depth.sub(drawn).div(excess), 0, 1));
          });
          if (pixel) {
            const p = pressed.mul(smoothstep(c.packed, c.colorDepth, depth)).mul(n2.mul(c.patchNoise).add(c.patchLight));
            const wet = min(c.wetLimit, smoothstep(...c.wet, p)).mul(smoothstep(...c.wetPatch, mix(n, n2, c.wetFine)));
            result.assign(vec4(rise, smoothstep(...c.slush, p), wet, n));
          } else result.assign(rise);
        });
      });
    });
    return result;
  })();
}

export function snowWear(wear: AnyNode, amount: AnyNode) {
  const slush = wear.y, wet = wear.z;
  const whenActive = (base: AnyNode, changed: AnyNode) => Fn(() => {
    const result = base.toVar();
    If(amount.greaterThan(0), () => { result.assign(changed); });
    return result;
  })();
  return {
    tint: (snow: AnyNode) => whenActive(snow, mix(mix(snow, snow.mul(vec3(...c.slushTint)), slush),
      vec3(...c.wetColor).mul(wear.w.mul(c.wetNoise).add(c.wetLight)), wet)),
    roughness: (r: AnyNode) => whenActive(r, mix(mix(r, c.slushRoughness, slush), c.wetRoughness, wet)),
    glow: whenActive(float(1), slush.oneMinus().mul(wet.oneMinus())),
  };
}

/** Called in the unlit editor branch only. The frame comes entirely from varyings. */
export function snowTrafficColor(records: AnyNode, frame: AnyNode, packed: AnyNode) {
  const grey = vec3(.18);
  if (!frame || !packed) return grey;
  const code = int(packed);
  const index = max(code.div(int(2)).sub(int(1)), int(0)).mul(int(2));
  const section = records.element(index).toVar();
  const walks = records.element(index.add(int(1))).toVar();
  const across = frame.x, distance = abs(across);
  const walk = select(across.lessThan(0), walks.xy, walks.zw);
  const sidewalk = distance.greaterThanEqual(walk.x).and(distance.lessThanEqual(walk.y));
  const lane = clamp(floor(across.add(section.w).div(max(section.y, .001))), 0, max(0, section.x.sub(1)));
  const pair = wheelLinesNode(section, lane);
  const wheels = min(abs(across.sub(pair.x)), abs(across.sub(pair.y))).lessThanEqual(.15)
    .and(distance.lessThanEqual(section.w));
  const road = select(wheels, vec3(1, .015, .01), vec3(.01, .045, .28));
  const paved = select(sidewalk, vec3(.02, .85, .12), road);
  const color = select(section.x.lessThan(0), vec3(1, .8, .01),
    select(code.mod(int(2)).equal(int(0)), vec3(.58, .04, .92), paved)).toVar();
  const tick = abs(fract(frame.y.div(5).add(.5)).sub(.5)).lessThan(.012);
  const marked = select(tick, mix(color, vec3(1), .65), color);
  return select(code.greaterThan(int(0)).and(frame.z.greaterThan(0)), marked.mul(frame.z), grey);
}
