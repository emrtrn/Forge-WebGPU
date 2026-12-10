// The lake's ice (PLE-12): wind-swept "black ice". The sheet freezes from the shore inwards (the TSL twin of
// engine/water/lakeIce.ts) and what is frozen looks like this, from below:
// - the water column under it in the ice's own colours and clarity (lakeMaterial.ts, one read of the scene);
// - fracture sheets, hairline cracks and frozen bubbles inside the ice, read along the refracted view ray at
//   several depths, so they sink into it as the eye moves;
// - plates some 16 m wide: Voronoi cells, each with its own turn and shift of the pattern (nothing tiles), its own
//   slight tilt (the reflection breaks from plate to plate) and, on some borders, a fracture;
// - hoar frost at the shore and in patches, and thin streaks of drifted snow: never a cover of snow.
// What is white is a lit surface (`white` the share, `whiteColor` the albedo), not radiance: it takes the sun, its
// shadows and the sky. Everything sits behind one uniform branch; the weather only moves uniforms.
import { Color, EnvironmentNode, type Node, type NodeBuilder, type Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { LAKE_ICE_EDGE, LAKE_ICE_MATURE, lakeIceCalm } from "../../engine/water/lakeIce.ts";
import { hash12Node, valueNoiseNode } from "../materials/waterRipples.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, attribute, cameraPosition, clamp, cos, dFdx, dFdy, dot, exp, float, floor, Fn, fract, If, length, Loop, max, mix,
  normalize, positionWorld, select, sin, smoothstep, sqrt, struct, texture, uniform, varying, vec2, vec3 } = TSL as unknown as Record<string, ShaderNode>;

/** Metres one tile of the detail pattern covers, and the mean width of a plate, at Detail Scale 1. */
const PATTERN = 8;
const PLATE = 16;
const FROST_PATTERN = 11;
/** Metres the fractures reach down, and the depths of the bubbles. */
const CRACK_DEPTH = 0.4;
const CRACK_STEPS = 5;
/** Metres a pixel covers at which what lies inside the ice is gone, and the sheets' share of the surface line there. */
const INSIDE_END = 0.1;
const FAR_SHEET = 1.5;
const BUBBLE_DEPTHS = [0.05, 0.16, 0.34] as const;
const REFRACTION = 1 / 1.31;

export interface LakeIceSettings {
  readonly color: string;
  readonly deepColor: string;
  readonly clarity: number;
  readonly cracks: number;
  readonly bubbles: number;
  readonly frost: number;
  readonly snowDust: number;
  readonly roughness: number;
  readonly reflection: number;
  readonly detailScale: number;
}

/** tools/lake-ice/bake.ts's textures; null: the ice is a plain clear sheet. */
export interface LakeIceTextures { readonly detail: Texture; readonly surface: Texture }

const NUMBERS = ["clarity", "cracks", "bubbles", "frost", "snowDust", "roughness", "reflection", "detailScale"] as const;

/** Owned by the lake. Its terrain, surface and off-frame reflection variant see the same live values. */
export function createLakeIce(settings: LakeIceSettings) {
  const amount = uniform(0), calm = uniform(1);
  const shallow = uniform(new Color(settings.color)), deep = uniform(new Color(settings.deepColor));
  const numbers = Object.fromEntries(NUMBERS.map((key) => [key, uniform(settings[key])])) as Record<(typeof NUMBERS)[number], ShaderNode>;
  let shallowHex = settings.color, deepHex = settings.deepColor;
  return {
    amount, calm, shallow, deep, ...numbers,
    set(value: number, next: LakeIceSettings) {
      amount.value = value;
      calm.value = lakeIceCalm(value);
      if (shallowHex !== next.color) shallow.value.set(shallowHex = next.color);
      if (deepHex !== next.deepColor) deep.value.set(deepHex = next.deepColor);
      for (const key of NUMBERS) numbers[key].value = next[key];
    },
  };
}
export type LakeIce = ReturnType<typeof createLakeIce>;

/** TSL twin of engine/water/lakeIce.ts. The front also reaches the last point of open water. */
function iceFront(amount: ShaderNode, order: ShaderNode): { frozen: ShaderNode; age: ShaderNode } {
  const passed = amount.mul(1 + LAKE_ICE_EDGE).sub(order);
  const full = amount.greaterThanEqual(1);
  return {
    frozen: select(full, float(1), smoothstep(0, LAKE_ICE_EDGE, passed)),
    age: select(full, float(1), clamp(amount.sub(order).div(LAKE_ICE_MATURE), 0, 1)),
  };
}

export function iceVertexGain(ice: LakeIce): ShaderNode {
  return Fn(() => {
    const gain = float(1).toVar();
    If(ice.amount.greaterThan(0), () => {
      gain.assign(iceFront(ice.amount, attribute("waterFreeze", "float")).frozen.oneMinus().mul(ice.calm));
    });
    return gain;
  })();
}

const turned = (v: ShaderNode, turn: ShaderNode) => vec2(v.x.mul(turn.x).sub(v.y.mul(turn.y)), v.x.mul(turn.y).add(v.y.mul(turn.x)));
const unturned = (v: ShaderNode, turn: ShaderNode) => vec2(v.x.mul(turn.x).add(v.y.mul(turn.y)), v.y.mul(turn.x).sub(v.x.mul(turn.y)));
const hash2 = (p: ShaderNode) => vec2(hash12Node(p), hash12Node(p.add(vec2(37.3, 17.9))));

const Plate = struct({ cell: "vec2", toward: "vec2", distance: "float", pair: "float" });

/** The plate at `p` (plate widths): its cell, the nearest border (distance in plate widths, the way to it) and that border's hash. */
const plateAt = Fn(([p]: ShaderNode[]) => {
  const base = floor(p).toVar(), f = fract(p).toVar();
  const nearest = vec2(0).toVar(), to = vec2(0).toVar(), best = float(8).toVar();
  const site = (offset: ShaderNode) => offset.add(hash2(base.add(offset)).mul(0.8).add(0.1)).sub(f);
  const offsetOf = (i: ShaderNode) => vec2(float(i.mod(3)).sub(1), float(i.div(3)).sub(1));
  Loop({ start: 0, end: 9, type: "int", condition: "<" }, ({ i }: { i: ShaderNode }) => {
    const offset = offsetOf(i).toVar(), r = site(offset).toVar(), d = dot(r, r).toVar();
    If(d.lessThan(best), () => { best.assign(d); to.assign(r); nearest.assign(offset); });
  });
  const distance = float(8).toVar(), toward = vec2(1, 0).toVar(), other = vec2(0).toVar();
  Loop({ start: 0, end: 9, type: "int", condition: "<" }, ({ i }: { i: ShaderNode }) => {
    const offset = nearest.add(offsetOf(i)).toVar(), r = site(offset).toVar(), across = r.sub(to).toVar();
    If(dot(across, across).greaterThan(1e-5), () => {
      const way = normalize(across).toVar(), d = dot(to.add(r).mul(0.5), way).toVar();
      If(d.lessThan(distance), () => { distance.assign(d); toward.assign(way); other.assign(offset); });
    });
  });
  // The same from either side of the border.
  return Plate(base.add(nearest), toward, distance, hash12Node(base.mul(2).add(nearest).add(other).mul(1.7)));
});

export interface WaterLook {
  readonly slope: ShaderNode; readonly shallow: ShaderNode; readonly deep: ShaderNode;
  readonly absorption: ShaderNode; readonly roughness: ShaderNode; readonly reflection: ShaderNode;
}

const Look = struct({ slope: "vec2", shallow: "vec3", deep: "vec3", absorption: "float",
  roughness: "float", reflection: "float", open: "float", white: "float", whiteColor: "vec3" });

/**
 * The lake's look with its frozen share: the open water's values where `open` is 1. `wind` is the unit direction
 * the snow dust streaks along, `depth` the water's depth under the ice.
 */
export function lakeIceLook(ice: LakeIce, textures: LakeIceTextures | null, xz: ShaderNode, depth: ShaderNode,
  wind: readonly [number, number], water: WaterLook) {
  const order = varying(attribute("waterFreeze", "float"));
  const look: ShaderNode = Fn(() => {
    const slope = vec2(water.slope).toVar(), open = float(1).toVar();
    const shallow = vec3(water.shallow).toVar(), deep = vec3(water.deep).toVar();
    const absorption = float(water.absorption).toVar(), roughness = float(water.roughness).toVar();
    const reflection = float(water.reflection).toVar();
    const white = float(0).toVar(), whiteColor = vec3(0.9).toVar();
    If(ice.amount.greaterThan(0), () => {
      const dx = dFdx(xz).toVar(), dy = dFdy(xz).toVar();
      const footprint = max(length(dx), length(dy)).toVar();
      const fetch = (map: Texture, uv: ShaderNode, perMetre: ShaderNode, turn?: ShaderNode) => texture(map, uv)
        .grad((turn ? turned(dx, turn) : dx).mul(perMetre), (turn ? turned(dy, turn) : dy).mul(perMetre));
      const frostPerMetre = float(1 / FROST_PATTERN).div(ice.detailScale).toVar();
      const frostTurn = vec2(Math.cos(0.65), Math.sin(0.65));
      // Two sizes of the frost, across each other: what is common to both is patchy and never tiles.
      const frostFine = textures ? fetch(textures.detail, xz.mul(frostPerMetre), frostPerMetre).a : valueNoiseNode(xz.mul(1.3));
      const frostBroad = textures ? fetch(textures.detail, turned(xz, frostTurn).mul(frostPerMetre.mul(0.31)), frostPerMetre.mul(0.31), frostTurn).a
        : valueNoiseNode(xz.mul(0.4));
      const crystal = frostFine.mul(0.55).add(frostBroad.mul(0.45)).toVar();
      // The front runs out in feathers: the frost's own picture, over a slow wander.
      const ragged = order.add(valueNoiseNode(xz.div(9)).sub(0.5).mul(0.1)).sub(crystal.sub(0.3).mul(0.09)).clamp(0, 1);
      const front = iceFront(ice.amount, ragged);
      const frozen = front.frozen.toVar(), age = front.age.toVar();
      If(frozen.greaterThan(0), () => {
        // Metres sideways per metre of depth along the refracted view ray.
        const eye = normalize(cameraPosition.sub(positionWorld)).toVar();
        const bent = eye.xz.mul(REFRACTION).toVar();
        const lean = bent.div(sqrt(max(float(1).sub(dot(bent, bent)), 0.1))).negate().toVar();
        const grown = smoothstep(0.05, 0.6, age).toVar();

        const plateSize = ice.detailScale.mul(PLATE).toVar();
        const wander = vec2(valueNoiseNode(xz.div(plateSize.mul(0.28))), valueNoiseNode(xz.div(plateSize.mul(0.28)).add(vec2(31.7, 11.3)))).sub(0.5);
        const plate = plateAt(xz.div(plateSize).add(wander.mul(0.22))).toVar();
        const cell = plate.get("cell"), toward = plate.get("toward");
        const own = hash2(cell.mul(1.37).add(5.1)).toVar();
        const angle = own.x.mul(Math.PI * 2);
        const turn = vec2(cos(angle), sin(angle)).toVar();
        const perMetre = float(1 / PATTERN).div(ice.detailScale).toVar();
        const at = (down: ShaderNode) => turned(xz.add(lean.mul(down)), turn).mul(perMetre).add(own.mul(7.3));

        // Borders: half of them hairlines, a few a wide healed fracture. A hairline thinner than a pixel dims instead.
        const strength = smoothstep(0.35, 0.95, plate.get("pair")).toVar();
        const width = mix(0.014, 0.09, strength.mul(strength)).toVar();
        const gap = plate.get("distance").mul(plateSize).add(crystal.sub(0.3).mul(width.mul(1.5))).toVar();
        const reach = width.add(footprint);
        const line = float(1).sub(smoothstep(0, reach, abs(gap))).mul(width.div(reach));
        // The fracture's wall under the surface: how far down the view ray meets it.
        const facing = dot(lean, toward).toVar();
        const down = gap.div(select(facing.lessThan(0), facing.min(-0.02), facing.max(0.02))).toVar();
        const wall = select(down.greaterThan(0), exp(down.div(CRACK_DEPTH * 0.35).negate()), float(0))
          .mul(smoothstep(0.02, 0.3, abs(facing))).mul(crystal.mul(0.5).add(0.25));
        const border = line.add(wall.mul(strength.mul(0.8).add(0.2))).mul(mix(0.5, 1, strength)).toVar();

        const crack = float(0).toVar(), bubble = float(0).toVar();
        const bump = vec2(0).toVar();
        if (textures) {
          const inside = float(1).sub(smoothstep(INSIDE_END * 0.5, INSIDE_END, footprint)).toVar();
          const top = fetch(textures.detail, at(float(0)), perMetre, turn).toVar();
          const sheet = top.r.mul(FAR_SHEET).toVar();
          crack.assign(top.r.add(top.g.mul(0.5)));
          const gather = smoothstep(0.42, 0.75, valueNoiseNode(xz.div(6.5).add(vec2(3.7, 9.1)))).toVar();
          If(inside.greaterThan(0), () => {
            // A static pixel hash spreads the steps, so a fracture reads as a sheet going down, not as copies of a line.
            const jitter = hash12Node(floor(TSL.screenCoordinate.xy as ShaderNode)).mul(0.8).toVar();
            const near = float(0).toVar();
            for (let i = 0; i < CRACK_STEPS; i++) {
              const t = float(i).add(jitter).div(CRACK_STEPS);
              const down = t.mul(t).mul(CRACK_DEPTH).toVar();
              near.addAssign(fetch(textures.detail, at(down), perMetre, turn).r.mul(exp(down.mul(-5))));
            }
            sheet.assign(mix(sheet, near.mul(2.5 / CRACK_STEPS), inside));
            If(gather.greaterThan(0), () => {
              for (const [i, down] of BUBBLE_DEPTHS.entries()) {
                const read = fetch(textures.detail, at(down).mul(1.35).add(i * 0.37), perMetre.mul(1.35), turn).b;
                bubble.assign(max(bubble, read.mul([0.95, 0.6, 0.35][i]!).mul(i === 0 ? 1 : inside)));
              }
            });
          }).Else(() => {
            bubble.assign(fetch(textures.detail, at(float(BUBBLE_DEPTHS[0])).mul(1.35), perMetre.mul(1.35), turn).b.mul(0.95));
          });
          // Some stretches of the lake are riven, others nearly whole.
          const riven = mix(0.35, 1, smoothstep(0.3, 0.7, valueNoiseNode(xz.div(19).add(vec2(1.3, 7.7)))));
          crack.assign(max(crack, sheet).mul(riven));
          bubble.mulAssign(gather);
          const relief = fetch(textures.surface, at(0), perMetre, turn).rg.mul(2).sub(1);
          bump.assign(unturned(relief.negate(), turn));
        }
        crack.assign(clamp(crack.add(border), 0, 1).mul(ice.cracks).mul(1.15).mul(grown).min(1));
        bubble.assign(clamp(bubble.mul(ice.bubbles).mul(1.5).mul(grown), 0, 0.9));

        // Frost: the shore's white ice, and patches further out.
        const shore = exp(depth.div(0.28).negate()).mul(0.75).add(float(1).sub(smoothstep(0, 0.2, order)).mul(0.25)).toVar();
        const patches = valueNoiseNode(xz.div(23)).mul(0.6).add(valueNoiseNode(xz.div(8.3).add(vec2(9.2, 4.4))).mul(0.4));
        const cover = ice.frost.mul(0.75).add(shore.mul(ice.frost.mul(0.6).add(0.15))).toVar();
        const rime = smoothstep(float(1.05).sub(cover.mul(1.1)), float(1.35).sub(cover.mul(0.9)), patches.add(crystal.mul(0.85))).toVar();
        const veil = smoothstep(0.45, 0.9, patches).mul(ice.frost).mul(0.1);
        const edge = frozen.mul(frozen.oneMinus()).mul(4).mul(crystal).mul(0.5);
        const frost = clamp(rime.mul(crystal.mul(0.75).add(0.2)).add(veil), 0, 0.8).mul(grown).add(edge).min(0.85).toVar();

        // Drifted snow: thin streaks along the wind, broken by the frost's grain. It never closes.
        const along = vec2(dot(xz, vec2(wind[0], wind[1])), dot(xz, vec2(-wind[1], wind[0]))).toVar();
        const bend = valueNoiseNode(along.mul(0.09)).mul(2.4);
        const streak = valueNoiseNode(vec2(along.x.mul(0.07), along.y.add(bend).mul(0.8))).mul(0.6)
          .add(valueNoiseNode(vec2(along.x.mul(0.21), along.y.add(bend).mul(2.9))).mul(0.4));
        const dust = smoothstep(float(0.86).sub(ice.snowDust.mul(0.3)), float(1.02).sub(ice.snowDust.mul(0.2)), streak.add(crystal.sub(0.25).mul(0.75)))
          .mul(ice.snowDust.mul(0.5).add(0.15)).mul(smoothstep(0.1, 0.45, crystal)).mul(smoothstep(0, 0.02, ice.snowDust)).mul(grown).toVar();

        const clear = crack.oneMinus().mul(bubble.oneMinus()).mul(frost.oneMinus()).mul(dust.oneMinus());
        const total = max(crack.add(bubble).add(frost).add(dust), 1e-4);
        white.assign(clear.oneMinus().mul(frozen));
        whiteColor.assign(vec3(0.72, 0.86, 0.9).mul(crack).add(vec3(0.8, 0.88, 0.9).mul(bubble)).add(vec3(0.86, 0.91, 0.94).mul(frost))
          .add(vec3(0.92, 0.94, 0.97).mul(dust)).div(total));

        const sheetSlope = hash2(cell.mul(2.91).add(1.7)).sub(0.5).mul(0.02)
          .add(vec2(valueNoiseNode(xz.mul(0.35)), valueNoiseNode(xz.mul(0.35).add(vec2(17.1, 3.3)))).sub(0.5).mul(0.016));
        const iceRoughness = ice.roughness.add(frost.mul(0.45)).add(dust.mul(0.5)).add(crack.mul(0.18))
          .add(valueNoiseNode(xz.mul(0.6)).mul(patches).mul(0.12)).clamp(0.02, 0.9);
        open.assign(frozen.oneMinus());
        slope.assign(mix(slope, sheetSlope.add(bump.mul(0.12)), frozen));
        shallow.assign(mix(shallow, ice.shallow.mul(hash12Node(cell).mul(0.16).add(0.92)), frozen));
        deep.assign(mix(deep, ice.deep, frozen));
        absorption.assign(mix(absorption, ice.clarity, frozen));
        roughness.assign(mix(roughness, iceRoughness, frozen));
        reflection.assign(mix(reflection, ice.reflection.mul(frost.mul(0.5).add(dust).min(1).oneMinus()), frozen));
      });
    });
    return Look(slope, shallow, deep, absorption, roughness, reflection, open, white, whiteColor);
  })().toVar();
  const get = (name: string): ShaderNode => look.get(name);
  return { slope: get("slope"), shallow: get("shallow"), deep: get("deep"), absorption: get("absorption"), roughness: get("roughness"),
    reflection: get("reflection"), open: get("open"), white: get("white"), whiteColor: get("whiteColor") };
}

/**
 * The scene's environment as diffuse light alone. A lake that draws its mirror image itself (planar) takes no
 * environment reflection, but what is white on its ice still needs the sky's light.
 */
export class DiffuseEnvironmentNode extends EnvironmentNode {
  override setup(builder: NodeBuilder): ReturnType<EnvironmentNode["setup"]> {
    const context = builder.context as { radiance: Node };
    const { radiance } = context;
    context.radiance = vec3(0).toVar();
    const result = super.setup(builder);
    context.radiance = radiance;
    return result;
  }
}
