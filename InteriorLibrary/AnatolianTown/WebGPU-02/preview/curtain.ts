// Isolated AnatolianTown curtain preview. The opening is on the front plane of a box, with its own origin
// inside that plane. All lengths below are metres. Only the original pane
// writes depth; the layers are composited in the opaque trim material.
import * as Nodes from "three/tsl";
import { Vector2, type Scene, type Texture } from "three/webgpu";
import { placementInstance, placementWear, ROOM_ATTRIBUTE } from "./placementColor.ts";
import { valueNoiseNode } from "./waterRipples.ts";

// The resource cache can serve several worlds, and a separate preview scene.
const clocks = new WeakMap<Scene, Vector2>(), noon = new Vector2(12, 60);
export function setInteriorClock(scene: Scene, hour: number | null, elevation = 60): void {
  if (hour === null) clocks.delete(scene);
  else {
    const clock = clocks.get(scene);
    if (clock) clock.set(hour, elevation);
    else clocks.set(scene, new Vector2(hour, elevation));
  }
}

// As in surfaceWear.ts, dynamic TSL swizzles and builders exceed the typed overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const T = Nodes as unknown as Record<string, N>;

function random(key: N): N {
  const x = T.uint(key).toVar();
  const a = x.bitXor(x.shiftRight(T.uint(16))).mul(T.uint(0x7feb352d)).toVar();
  const b = a.bitXor(a.shiftRight(T.uint(15))).mul(T.uint(0x846ca68b)).toVar();
  return T.float(b.bitXor(b.shiftRight(T.uint(16))).shiftRight(T.uint(8))).div(16777216).toVar();
}

export function interiorWindow(atlas: Texture): { mask: N; diffuse: N; roughness: N; light: N } {
  const { abs, clamp, cross, dot, float, floor, Fn, If, max, min, mix, normalWorldGeometry, normalize,
    positionWorld, cameraPosition, select, smoothstep, step, texture, uniform, varying, vec2, vec3, vec4 } = T;
  const clock = uniform(new Vector2()).onRenderUpdate(({ scene }: { scene: Scene }) => clocks.get(scene) ?? noon);
  const packed = Fn((builder: { geometry?: { hasAttribute(name: string): boolean } }) =>
    builder.geometry?.hasAttribute(ROOM_ATTRIBUTE) ? T.attribute(ROOM_ATTRIBUTE, "vec4") : vec4(0))();
  // Split the signs before rasterization. Quantised fields are constant on a quad.
  const size = abs(packed.z);
  const room = varying(vec4(packed.xy, floor(size.div(1000)), size.mod(1000)));
  // Keep the pane corners and key in one varying. With motion vectors,
  // weather and cloth the material reaches WebGPU's fragment input limit.
  const opening = varying(vec3(step(vec2(0), packed.zw), abs(packed.w)));
  const encoded = opening.z, pane = opening.xy;
  const mask = step(0.5, encoded);
  const result = Fn(() => {
    const out = T.mat3(vec3(0), vec3(0), vec3(0)).toVar();
    If(mask.greaterThan(0), () => {
      const key = floor(encoded.add(0.5));
      const box = room.zw.mul(0.01).toVar();
      const origin = room.xy;
      const shop = key.mod(2);
      const seed = floor(placementInstance.y.mul(65536).add(0.5)).mod(65536);
      const id = T.uint(floor(key.div(16))).bitXor(T.uint(seed).shiftLeft(T.uint(16))).toVar();
      const style = random(id), occupant = random(id.add(T.uint(47311))), closing = random(id.add(T.uint(97117)));
      const row = select(shop.greaterThan(0), float(3), floor(style.mul(3))).toVar();
      const ray = positionWorld.sub(cameraPosition).toVar(), metres = T.length(ray).toVar();
      const near = smoothstep(16, 22, metres).oneMinus().toVar();
      const middle = smoothstep(42, 52, metres).oneMinus().toVar();
      const far = smoothstep(80, 100, metres).oneMinus().toVar();
      const color = vec3(0.31, 0.265, 0.21).toVar();
      const grime = float(0).toVar();
      const hour = clock.x.add(12).mod(24).add(12);
      const start = random(id.add(T.uint(63271))).mul(2.5).add(17);
      const end = mix(closing.mul(4.5).add(21.5), closing.mul(2).add(20), shop);
      const evening = smoothstep(start, start.add(0.3), hour).mul(smoothstep(end, end.add(0.3), hour).oneMinus());
      const dawn = mix(occupant.mul(2.25).add(28.75), float(31), shop);
      const morning = smoothstep(dawn, dawn.add(0.25), hour).mul(smoothstep(33, 34, hour).oneMinus());
      const night = smoothstep(-6, 7, clock.y).oneMinus();
      const stair = step(9000, floor(key.div(16)));
      const closedShop = max(smoothstep(end.sub(0.45), end, clock.x), smoothstep(6.6, 7.2, clock.x).oneMinus());
      const dusk = closing.mul(4).add(1);
      const privacy = mix(smoothstep(dusk, dusk.add(6), clock.y).oneMinus(), closedShop, shop).toVar();
      const transmission = vec3(0).toVar();
      If(metres.lessThan(100), () => {
        // Atlas rows are room variants. Columns: back, side, floor, ceiling,
        // far and near furniture, drape, sheer. Explicit LOD for divergent reads.
        const lod = clamp(T.log2(max(1, metres.mul(0.15))), 0, 4).toVar();
        const read = (column: N, uv: N, variant = row): N => {
          const local = clamp(vec2(uv.x, uv.y.oneMinus()), 0, 1).mul(0.875).add(0.0625);
          return texture(atlas, vec2(column, variant).add(local).div(vec2(8, 4))).level(lod).toVar();
        };
        If(metres.greaterThan(42), () => {
          color.assign(mix(color, read(0, origin.div(box)).rgb, far));
        });
        If(metres.lessThan(52), () => {
          const normal = normalize(normalWorldGeometry).toVar();
          const right = normalize(cross(vec3(0, 1, 0), normal));
          const slope = vec2(dot(ray, right), ray.y).div(max(0.0001, dot(ray.negate(), normal))).toVar();
          const distance = select(slope.greaterThan(0), box.sub(origin), origin).div(max(abs(slope), vec2(0.00001))).toVar();
          const depth = style.mul(1.4).add(3.3).toVar();
          const hit = min(min(distance.x, distance.y), depth).toVar();
          const xy = origin.add(slope.mul(hit)).div(box).toVar(), z = hit.div(depth);
          const back = hit.equal(depth), side = hit.equal(distance.x);
          const column = select(back, float(0), select(side, float(1), select(slope.y.greaterThan(0), float(3), float(2))));
          const uv = select(back, xy, select(side, vec2(select(slope.x.greaterThan(0), z.oneMinus(), z), xy.y), vec2(xy.x, z)));
          const inside = read(column, uv).rgb.mul(mix(1, 0.72, z)).toVar();
          const layer = (column: number, d: number, amount: N, local: N, variant = row) => {
            const picture = read(column, local, variant);
            const visible = smoothstep(d, d + 0.04, hit);
            inside.assign(mix(inside, picture.rgb, picture.a.mul(amount).mul(visible)));
          };
          const furniture = (d: number) => {
            const point = origin.add(slope.mul(d)).div(box);
            return vec2(select(occupant.lessThan(0.5), point.x, point.x.oneMinus()), point.y);
          };
          layer(4, 2.65, float(1), furniture(2.65));
          If(metres.lessThan(22), () => {
            layer(5, 1.15, near, furniture(1.15));
            // Each opening gets its own curtains and marks, even for a shared room.
            const paneKey = id.add(T.uint(floor(key.mod(16).div(4)))).add(T.uint(391));
            const fabric = floor(random(paneKey).mul(4));
            If(placementWear().greaterThan(0), () => {
              const dirt = valueNoiseNode(pane.mul(vec2(48, 12)).add(fabric.mul(7)));
              const rim = smoothstep(0.29, 0.5, max(abs(pane.x.sub(0.5)), abs(pane.y.sub(0.5))));
              grime.assign(near.mul(rim.mul(0.65).add(0.14)).mul(dirt).mul(placementWear()));
            });
          });
          color.assign(mix(color, inside, middle));
        });
        // Pattern and fold spacing vary between adjacent windows of the same room.
        const phase = random(id.add(T.uint(floor(key.mod(16).div(4)))).add(T.uint(111)));
        const x = pane.x, y = pane.y;
        const { sin, cos, exp } = T;
        const selvage = abs(x.sub(0.5)).mul(2);
        const hang = sin(x.mul(15).add(phase.mul(8)).add(y.mul(2.2))).mul(0.017)
          .add(cos(x.mul(32).sub(y.mul(1.85)).add(style.mul(9))).mul(0.006));
        const fabricUV = x.add(y.oneMinus().mul(hang)).toVar();
        const threads = (count: N, drift: number) => {
          const u = fabricUV.mul(count).add(phase.mul(5)).add(drift);
          const a = u.add(sin(u.mul(0.38)).mul(0.78)).add(sin(u.mul(0.16).add(y)).mul(1.3)).toVar();
          const ridge = sin(a.add(sin(a).mul(0.63)));
          const returnFold = cos(a.mul(2).add(0.58)).mul(0.13);
          return clamp(ridge.mul(0.36).add(returnFold).add(0.56).add(cos(u.mul(0.31)).mul(0.09)),0,1).toVar();
        };
        const detail = smoothstep(20, 52, metres).oneMinus();
        const laceFolds = mix(0.5, threads(phase.mul(34).add(76).sub(stair.mul(36)), 0.4), detail).toVar();
        const velvet = mix(0.5, threads(phase.mul(28).add(46).sub(stair.mul(19)), 3.1), detail).toVar();
        const scallop = laceFolds.sub(0.5).mul(0.014);
        const lace = read(7,vec2(fabricUV.add(scallop),y.add(scallop.mul(0.42))),mix(row,float(2),stair));
        const ties = read(6,pane,mix(row,float(2),stair));
        const voileShade = laceFolds.mul(0.48).add(0.56);
        const voile = mix(vec3(1,0.95,0.83),lace.rgb,lace.a).mul(voileShade);
        const opacity = clamp(laceFolds.mul(0.17).add(0.23).add(lace.a.mul(0.47)),0,0.85);
        const open = mix(mix(color, vec3(0.075,0.085,0.09),stair),voile,opacity.mul(mix(1,0.08,shop))).toVar();
        open.assign(mix(open,ties.rgb.mul(1.55),ties.a.mul(mix(1,0.6,shop))));
        // Two leaves meeting with an overlap. A closed curtain blocks all room detail.
        const overlap = privacy.mul(1.07).add(selvage).add(scallop);
        const drawn = smoothstep(0.96,1.045,overlap).mul(smoothstep(0,0.12,privacy)).toVar();
        const hem = smoothstep(0,0.032,selvage);
        const weave = velvet.mul(0.64).add(0.32).mul(hem.mul(0.24).add(0.76)).toVar();
        const linen = mix(vec3(0.61,0.43,0.32),vec3(0.44,0.54,0.58), style);
        const drape = mix(linen.mul(weave),voile,0.26);
        color.assign(mix(color,mix(open,drape,drawn),far));
        // Light pools are in room space, spanning both windows. Transmission has no furniture term.
        const lamp = vec2(occupant.mul(1.55).sub(0.05),closing.mul(0.6).add(0.21));
        const delta = origin.div(box).sub(lamp).mul(vec2(2.35,1.6));
        const pool = exp(dot(delta,delta).mul(-2.2)).mul(0.86).add(0.14);
        const embroidery = lace.a.mul(0.22).oneMinus();
        const litFabric = weave.mul(laceFolds.mul(0.24).add(0.88)).mul(pool).mul(embroidery);
        const power = mix(mix(0.67,0.18,step(0.66,style)),float(0.14),stair);
        transmission.assign(mix(vec3(litFabric.mul(power).mul(drawn)),open.mul(vec3(1.18,1.36,1.55)).mul(closedShop.oneMinus()),shop).mul(far));
      });
      const quiet = smoothstep(21.1,21.65,hour).mul(smoothstep(26,27,hour).oneMinus());
      const occupied = step(0.10,random(id.add(T.uint(191)))).mul(step(0.16,occupant));
      const home = mix(1,step(0.33,occupant),quiet).mul(occupied);
      const on = mix(max(evening,morning).mul(max(shop,home)),float(0.5),stair).mul(night);
      const bulb = mix(vec3(1,0.35,0.105),vec3(1,0.76,0.49),clamp(closing.mul(3.2).sub(1.32),0,1));
      out.element(0).assign(mix(color.mul(mix(0.435,0.128,night)), vec3(0.19,0.165,0.14),grime));
      out.element(1).assign(bulb.mul(transmission).mul(on).mul(grime.mul(-0.48).add(1)));
      out.element(2).assign(vec3(grime.mul(0.36).add(0.29)));
    });
    return out;
  })().toVar();
  return { mask, diffuse: result.element(0), light: result.element(1), roughness: result.element(2).x };
}
