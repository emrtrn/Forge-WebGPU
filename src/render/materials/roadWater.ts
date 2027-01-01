import * as TSLTyped from "three/tsl";
import { Vector4, type Material } from "three/webgpu";
import { ROAD_WATER as c } from "../../engine/environment/roadWater.ts";
import { MAX_SNOW_PROFILES, type SnowUseProfile } from "../../engine/terrain/snowUse.ts";
import { valueNoiseNode } from "./waterRipples.ts";

type Node = any;
const { If, abs, float, floor, int, max, min, mix, select, smoothstep, sqrt, uniformArray, vec2, vec3, vertexStage } =
  TSLTyped as unknown as Record<string, Node>;

export function roadWaterBindings(profiles: readonly SnowUseProfile[]) {
  const table = Array.from({ length: 3 * MAX_SNOW_PROFILES }, () => new Vector4(0, 0, 0, 0));
  for (let i = 1; i < profiles.length; i++) {
    const sides = profiles[i]!.drainage;
    if (!sides) continue;
    const index = 3 * (i - 1);
    sides.forEach(({ inner, low, kerb, walk }, side) => table[index + side]!.set(inner, low, kerb, walk));
    table[index + 2]!.set(sides[0].foot, sides[1].foot, 0, 0);
  }
  return { records: uniformArray(table, "vec4") };
}

/** The road frame's w holds profile * 2 + framed, and this much of the mouth's share on top. */
export const MOUTH_WATER = .4;

export type RoadWaterBindings = ReturnType<typeof roadWaterBindings>;
export const roadWaterMaterials = new WeakMap<Material, RoadWaterBindings>();

/** The whole triangle shares its profile, including unframed mouths and corners. */
export function roadPavedNode({ use, records }: RoadWaterBindings & { use: Node }): Node {
  const profile = int(floor(use.w.add(.5))).div(int(2));
  const index = max(int(0), profile.sub(int(1))).mul(int(3));
  const low = max(records.element(index).y, records.element(index.add(int(1))).y);
  return vertexStage(select(profile.greaterThan(int(0)).and(low.greaterThan(0)), float(1), float(0)));
}

/** Twin of environment/roadWater.ts. Keep both noise pairs inside their own branches. */
function drained(use: Node, side: Node, foot: Node, amount: Node, core: Node, size: Node, ny: Node, cavity: Node | null): Node {
  const inner = side.x, low = side.y, kerb = side.z, walk = side.w;
  const a = abs(use.y).toVar(), uv = use.zy;
  const lie = float(c.outside).toVar(), damp = float(c.outside).toVar(), late = float(0).toVar(), hold = float(0).toVar();
  const road = a.lessThanEqual(low);
  If(road.or(walk.equal(0).and(kerb.equal(low))), () => {
    const n1 = valueNoiseNode(uv.div(vec2(...c.long).mul(size)));
    const n2 = valueNoiseNode(uv.div(vec2(...c.short).mul(size)).add(vec2(c.shift, 0)));
    const streak = smoothstep(...c.streak, mix(n2, n1, c.longShare)).toVar();
    If(road, () => {
      const slope = smoothstep(inner.mul(c.slopeStart), inner, a);
      const reach = mix(...c.ditch, streak).toVar();
      const ditch = smoothstep(inner.sub(reach), inner.add(c.rim).sub(reach.mul(c.flat)), a);
      lie.assign(mix(slope.mul(c.slopeLie), 1, ditch).mul(foot));
      hold.assign(1);
      damp.assign(max(lie, smoothstep(inner.mul(c.dampStart), inner, a).mul(c.dampSlope)).add(streak.sub(.5).mul(c.dampVariation)).saturate());
    }).Else(() => {
      lie.assign(foot);
      damp.assign(foot);
      hold.assign(smoothstep(low, low.add(c.skirt), a).oneMinus());
    });
    const grit = valueNoiseNode(uv.div(vec2(...c.grit))).sub(.5);
    late.assign(lie.sub(streak.oneMinus().mul(c.dryGap)).add(grit.mul(c.ragged).mul(lie)).saturate());
  }).ElseIf(a.lessThanEqual(kerb), () => {
    lie.assign(c.kerb);
    damp.assign(c.kerb);
  }).ElseIf(walk.greaterThan(0).and(a.lessThanEqual(walk)), () => {
    const m1 = valueNoiseNode(uv.div(vec2(...c.paving).mul(size)).add(vec2(c.offset[0], 0)));
    const m2 = valueNoiseNode(uv.div(vec2(...c.fine).mul(size)).add(vec2(0, c.offset[1])));
    const w = smoothstep(...c.walk, m1.mul(c.weights[0]).add(m2.mul(c.weights[1]))).toVar();
    lie.assign(w.mul(c.walkVariation).add(c.walkDamp));
    damp.assign(lie);
    late.assign(w.mul(c.walkDelay).add(c.walkLate));
    hold.assign(1);
  });
  if (cavity) late.addAssign(late.oneMinus().mul(cavity).mul(lie));
  const tilt = sqrt(max(0, ny.mul(ny).oneMinus()));
  hold.mulAssign(smoothstep(...c.grade, tilt).mul(c.runoff).oneMinus());
  const at = (x: Node, band: number) => {
    const start = late.oneMinus().mul(1 - band);
    return smoothstep(start, start.add(band), x.saturate());
  };
  const patch = at(amount.z, c.patchBand).mul(hold).mul(mix(c.minPatch, 1, smoothstep(...c.patchLie, lie))).toVar();
  const puddle = at(amount.z.mul(core), c.poolBand).mul(hold).mul(smoothstep(...c.poolLie, lie));
  const f = damp.oneMinus().mul(c.filmDelay);
  const film = mix(smoothstep(f, f.add(c.filmBand), amount.y), amount.y, smoothstep(0, c.evenSnow, amount.x));
  return vec3(film, patch, min(puddle, patch));
}

/** Film, patch and puddle. Unframed mouths and sections with zero low distance keep world-space water. */
export function roadWaterNode({ use, records }: RoadWaterBindings & { use: Node }, amount: Node, fill: Node, core: Node, size: Node,
  ny: Node, cavity: Node | null, world: (amount: Node) => Node): Node {
  const local = vec3(amount.xy, fill);
  const result = vec3(amount.y, 0, 0).toVar();
  const code = int(floor(use.w.add(.5))).toVar(), framed = code.mod(int(2)).equal(int(1));
  const index = max(int(0), code.div(int(2)).sub(int(1))).mul(int(3)).toVar();
  const left = use.y.lessThan(0);
  const side = records.element(index.add(select(left, int(0), int(1)))).toVar();
  If(framed.and(side.y.greaterThan(0)), () => {
    const feet = records.element(index.add(int(2)));
    result.assign(drained(use, side, select(left, feet.x, feet.y), local, core, size, ny, cavity));
    const share = use.w.sub(float(code)).div(MOUTH_WATER).saturate().toVar();
    If(share.greaterThan(.01), () => {
      const water = vec2(0).toVar();
      If(fill.greaterThan(0), () => { water.assign(world(local)); });
      result.assign(mix(result, vec3(amount.y, water), share));
    });
  }).ElseIf(fill.greaterThan(0), () => { result.yz.assign(world(local)); });
  return result;
}
