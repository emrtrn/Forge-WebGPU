import { SNOW_TRAFFIC as c } from "../../engine/environment/snowTraffic.ts";
import { RIM, SIDE_SCALE, STRIP_WIDTH, STRIP_LENGTH, TILE_METRES, TRACK_SIZE } from "../../engine/environment/snowTrackMap.ts";
import * as TSLTyped from "three/tsl";
import { WHEEL_OFFSET } from "../../engine/terrain/snowUse.ts";

// Mirror terrain.ts's untyped TSL arithmetic and dynamic uniform indexing.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
const { Fn, If, dFdx, dFdy, dot, cameraPosition, distance, uint, smoothstep, vec4, abs, clamp, float, floor, fract, int, max, min, mix, select, vec2, vec3 } =
  TSLTyped as unknown as Record<string, AnyNode>;

/** TSL twin of wheelLines. Section = lanes (-1 for paths), width, centre gap, half. */
export function wheelLinesNode(section: AnyNode, lane: AnyNode) {
  const split = section.z.greaterThan(0);
  const middle = select(split, float(0), lane.add(.5).mul(section.y).sub(section.w));
  const offset = select(split, section.w.add(section.z.mul(.5)).mul(.5), float(WHEEL_OFFSET));
  return vec2(middle.sub(offset), middle.add(offset));
}

/** Atlas: two lane strips, the junction tiles, then the detail picture (R tyre lines, G trampled snow). */
export const TILE_CAPACITY = 6, DETAIL_LAYER = 2 + TILE_CAPACITY;
const SEAM_SLOPE = 1.5;
/** Share of the loose snow pressed at a seam's vertices from which it counts as fully driven. */
const SEAM_PRESSED = .4;

export interface SnowBindings {
  readonly atlas: AnyNode;
  readonly rects: AnyNode;
  readonly active: AnyNode;
}

function vertexOnly(builder: AnyNode) {
  const backend = builder.renderer.backend;
  return backend.isWebGLBackend || (backend.device?.limits?.maxSampledTexturesPerShaderStage ?? 32) <= 16;
}

// The low seven bits are the old profile/frame code (up to 65).
// The upper bits are one plus the most interior tile index, zero outside.
export function snowTileCode(maps: SnowBindings, code: AnyNode, xz: AnyNode) {
  const room = float(0).toVar(), id = uint(0).toVar();
  If(maps.active.greaterThan(0).and(code.greaterThan(uint(0))), () => {
    for (let i = 0; i < TILE_CAPACITY; i++) {
      const rect = maps.rects.element(int(i)), delta = abs(xz.sub(rect.xy));
      const d = rect.w.sub(max(delta.x, delta.y)).toVar();
      If(d.greaterThan(room), () => { room.assign(d); id.assign(uint(i + 1)); });
    }
  });
  return code.add(id.mul(uint(128)));
}

/** Twin of sampleSnowTracks and wornSnowTracks. The packed result is
 * height for the gradient, slush, wet, brightness. Only pixels see relief. */
export function trackWearNode(maps: SnowBindings, records: AnyNode, amount: AnyNode, depth: AnyNode,
  frame: AnyNode, packed: AnyNode, xz: AnyNode, fallback: AnyNode, drawn?: AnyNode) {
  const pixel = drawn !== undefined;
  return Fn((builder: AnyNode) => {
    const compact = vertexOnly(builder);
    if (pixel && compact) return vec4(drawn, fallback);
    const result = vec4(depth, 0, 0, 1).toVar();
    // Derivatives must precede all non-uniform control flow. Differentiate
    // metres, then transform the gradients by the chosen lane's signed scale.
    const dx = pixel ? dFdx(frame.xy).toVar() : null, dy = pixel ? dFdy(frame.xy).toVar() : null;
    const px = pixel ? dFdx(xz).toVar() : null, py = pixel ? dFdy(xz).toVar() : null;
    const code = int(packed).mod(int(128)), slot = int(packed).div(int(128));
    If(maps.active.greaterThan(0).and(amount.greaterThan(0)).and(code.greaterThan(int(0)))
      .and(frame.z.greaterThan(0)).and(depth.greaterThan(c.packed)), () => {
      const id = code.div(int(2)), index = id.sub(int(1)).mul(int(2));
      const section = records.element(index).toVar(), framed = code.mod(int(2)).equal(int(1));
      const a = abs(frame.x), gap = section.z.mul(.5);
      const edge = select(section.w.lessThan(c.narrowHalf), min(c.edge, section.w.mul(c.narrowShare)), float(c.edge));
      const stripInside = smoothstep(section.w.sub(edge), section.w, a).oneMinus()
        .mul(select(gap.greaterThan(0), smoothstep(gap, gap.add(c.centreEdge), a), float(1)));
      const lane = select(framed, stripInside, float(0)).toVar();
      const inside = lane.add(frame.w.mul(lane.oneMinus())).toVar();
      // Where two road frames meet inside one triangle, across means nothing between
      // its vertices. How far the vertices themselves are pressed says what is driven.
      const seam = pixel ? dx.x.mul(dx.x).add(dy.x.mul(dy.x)).greaterThan(dot(px, px).add(dot(py, py)).mul(SEAM_SLOPE ** 2)).toVar() : null;
      if (pixel) If(seam, () => {
        inside.assign(smoothstep(0, SEAM_PRESSED, depth.sub(drawn).div(depth.sub(c.packed).max(.001))));
      });
      const walks = records.element(index.add(int(1)));
      const walk = select(frame.x.lessThan(0), walks.x, walks.z);
      const onRoad = framed.not().or(a.greaterThanEqual(gap).and(walk.lessThan(0).or(a.lessThan(walk))));
      const valid = pixel ? seam.or(onRoad) : onRoad;
      If(section.x.greaterThan(0).and(inside.greaterThan(0)).and(valid), () => {
        const rect = maps.rects.element(max(int(0), slot.sub(int(1)))).toVar();
        const delta = xz.sub(rect.xy).toVar();
        const room = select(slot.greaterThan(int(0)), rect.w.sub(max(abs(delta.x), abs(delta.y))), float(0));
        const weight = smoothstep(TILE_METRES / TRACK_SIZE / 2, 1, room).toVar();
        const neutral = vec4(RIM / (1 + RIM), 0, .5, 128 / 255);
        const value = neutral.toVar();
        If(weight.lessThan(1).and(framed).and(a.lessThan(section.w)), () => {
          const split = gap.greaterThan(0);
          const lane = select(split, float(0), clamp(floor(frame.x.add(section.w).div(section.y)), 0, section.x.sub(1))).toVar();
          const odd = int(lane).mod(int(2)).equal(int(1));
          const pair = wheelLinesNode(section, lane);
          const offset = frame.x.sub(pair.x.add(pair.y).mul(.5));
          const scale = vec2(select(odd, float(-1), float(1)).mul(2 * WHEEL_OFFSET / STRIP_WIDTH).div(pair.y.sub(pair.x)), 1 / STRIP_LENGTH);
          const uv = vec2(offset, frame.y.add(select(odd, float(27), float(0)))).mul(scale).add(vec2(.5, 0));
          const room = select(split, section.w, section.y.mul(.5)).sub(abs(offset));
          const fade = smoothstep(0, .22, room).mul(smoothstep(1.65, 1.95, abs(offset.mul(scale.x).mul(STRIP_WIDTH))).oneMinus());
          const tap = maps.atlas.sample(uv).depth(id.add(int(lane)).mod(int(2)));
          value.assign(mix(neutral, pixel ? tap.grad(dx.mul(scale), dy.mul(scale)) : tap.level(0), fade));
        });
        If(weight.greaterThan(0), () => {
          const uv = delta.div(TILE_METRES).add(.5).toVar();
          const tile = (at: AnyNode) => maps.atlas.sample(at).depth(int(rect.z));
          const seen = (pixel ? tile(uv).grad(px.div(TILE_METRES), py.div(TILE_METRES)) : tile(uv).level(0)).toVar();
          if (pixel) {
            // Up close a texel spans many pixels, and the slope of a bilinear height is flat within each: tiles of
            // light. A cubic B-spline (four bilinear taps) has a smooth slope.
            const close = smoothstep(.5, 1.5, max(dot(px, px), dot(py, py)).sqrt().mul(TRACK_SIZE / TILE_METRES)).oneMinus().toVar();
            If(close.greaterThan(0), () => {
              const at = uv.mul(TRACK_SIZE).sub(.5).toVar(), f = fract(at).toVar(), base = floor(at).add(.5).toVar();
              const f2 = f.mul(f).toVar(), f3 = f2.mul(f).toVar();
              const w0 = f.oneMinus().pow(3).div(6).toVar(), w1 = f3.mul(3).sub(f2.mul(6)).add(4).div(6).toVar();
              const w3 = f3.div(6).toVar(), low = w0.add(w1).toVar(), high = low.oneMinus().toVar();
              const a = base.sub(1).add(w1.div(low)).div(TRACK_SIZE).toVar(), b = base.add(1).add(w3.div(high)).div(TRACK_SIZE).toVar();
              const smooth = tile(a).level(0).mul(low.x).add(tile(vec2(b.x, a.y)).level(0).mul(high.x)).mul(low.y)
                .add(tile(vec2(a.x, b.y)).level(0).mul(low.x).add(tile(b).level(0).mul(high.x)).mul(high.y));
              seen.assign(mix(seen, smooth, close));
            });
          }
          value.assign(mix(value, seen, weight));
        });
        const t = min(1, frame.z.mul(amount)).toVar();
        const raw = value.r.mul(1 + RIM).sub(RIM);
        const rut = raw.mul(mix(...c.rutStrength, min(1, t.div(c.fullRut))));
        // Vertices carry the wheel lines alone, as wornSnowTracks does for the wheels.
        const light = pixel ? value.g.mul(mix(...c.lightStrength, t)) : float(0);
        const flat = smoothstep(c.blanket[0], c.blanket[1], t).mul(c.blanket[2]);
        const between = pixel ? flat.mul(value.b.mul(2).sub(1).mul(c.blanketVariation).add(1)) : flat;
        const pressed = inside.mul(mix(between, 1, max(rut, light)));
        const excess = depth.sub(c.packed);
        const ridge = min(c.ridgeMax, max(0, rut.add(light).negate()).mul(excess)).mul(inside);
        result.x.assign(max(c.packed, depth.sub(excess.mul(pressed)).add(ridge)));
        if (pixel || compact) {
          // Tyre lines run along the wheel line at its own metres across; which way it runs hardly matters to
          // streaks this long, so world metres serve along it. Crumbs of trampled snow lie between the lines.
          const fine = float(0).toVar();
          if (pixel) {
            const near = smoothstep(...c.fineFade, distance(cameraPosition.xz, xz)).oneMinus().mul(inside).toVar();
            If(near.greaterThan(0), () => {
              const wide = max(dot(px, px), dot(py, py)).sqrt(), narrow = min(dot(px, px), dot(py, py)).sqrt().mul(1.5).min(wide);
              const side = value.a.sub(128 / 255).mul(255 / SIDE_SCALE);
              const tyre = maps.atlas.sample(vec2(side.div(c.tyreSize[0]).add(.5), xz.x.add(xz.y).mul(Math.SQRT1_2 / c.tyreSize[1])))
                .depth(int(DETAIL_LAYER)).grad(vec2(narrow.div(c.tyreSize[0]), 0), vec2(0, wide.div(c.tyreSize[1]))).r;
              const crumbs = maps.atlas.sample(xz.div(c.crumbSize)).depth(int(DETAIL_LAYER)).grad(px.div(c.crumbSize), py.div(c.crumbSize)).g;
              fine.assign(mix(crumbs, tyre, smoothstep(.05, .45, max(raw, value.g))).mul(2).sub(1).mul(near));
            });
          }
          const wet = inside.mul(smoothstep(...c.wetGroove, raw.sub(fine.mul(c.tyreDry)))).mul(smoothstep(...c.wetTraffic, t.add(value.b.sub(.5).mul(c.wetGrain))));
          const slush = inside.sub(wet).mul(smoothstep(...c.slushTraffic, t))
            .mul(mix(between.mul(c.slushBetween), 1, smoothstep(...c.slushGroove, max(raw, value.g))));
          result.yzw.assign(vec3(slush, wet, value.b.mul(c.wetNoise).add(c.wetLight).add(fine.mul(c.fineLight))));
          if (pixel) {
            result.x.addAssign(fine.mul(c.fineHeight));
            If(seam.and(weight.lessThan(1)), () => {
              result.x.assign(mix(drawn, result.x, weight));
              result.yz.mulAssign(weight);
            });
          }
        }
      });
    });
    if (compact) fallback.assign(result.yzw);
    return result;
  })();
}

export function snowWear(wear: AnyNode, amount: AnyNode, traffic: AnyNode) {
  const slush = wear.y, wet = wear.z;
  const whenActive = (base: AnyNode, changed: AnyNode) => Fn(() => {
    const result = base.toVar();
    If(amount.greaterThan(0), () => { result.assign(changed); });
    return result;
  })();
  const dirt = smoothstep(.58, .9, traffic.mul(amount)).mul(wet).mul(clamp(float(1.5).sub(wear.w), 0, 1));
  return {
    tint: (snow: AnyNode) => whenActive(snow, mix(mix(snow, snow.mul(vec3(...c.slushTint)), slush),
      vec3(...c.wetColor), wet).mul(mix(vec3(1), vec3(...c.trackDirt), dirt)).mul(wear.w)),
    roughness: (r: AnyNode) => whenActive(r, mix(mix(r, c.slushRoughness, slush), c.wetRoughness, wet)),
    glow: whenActive(float(1), slush.oneMinus().mul(wet.oneMinus())),
  };
}

/** Called in the unlit editor branch only. The frame comes entirely from varyings. */
export function snowTrafficColor(records: AnyNode, frame: AnyNode, packed: AnyNode) {
  const grey = vec3(.18);
  if (!frame || !packed) return grey;
  const code = int(packed).mod(int(128));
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
