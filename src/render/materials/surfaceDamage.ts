// A worn paved surface (roads plan PRI.9): cracks, tar-sealed cracks and repair patches over a material's own maps.
// The masks are images (R cracks, G sealed, B a 4 × 4 atlas of patches), never noise; noise only chooses where a
// stretch is damaged. Read with the mesh's own UV, so it is for surfaces whose UV runs in metres (a road module).
// `roadmark.w`, where the mesh has it, shifts the pattern, so two roads do not show the same one.
import * as TSLTyped from "three/tsl";
import { Color, type Texture } from "three/webgpu";
import { ROAD_MARK_ATTRIBUTE } from "../../engine/terrain/roadMarkings.ts";
import { hash12Node, valueNoiseNode } from "./waterRipples.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

export interface SurfaceDamage {
  readonly enabled: boolean;
  readonly maskTexture: string | null;
  /** Metres the tiling masks cover. */
  readonly size: number;
  /** Size of the damaged stretches, metres. */
  readonly scale: number;
  /** Share of the surface each kind may appear on, 0..1. */
  readonly cracks: number;
  readonly sealed: number;
  readonly patches: number;
  readonly crackColor: string;
  readonly sealColor: string;
  readonly patchTint: string;
}

/** What painted lines over a damaged surface lose: the paint breaks at a crack and is gone on a patch. */
export interface DamageMasks { readonly crack: AnyNode; readonly patch: AnyNode }

const masks = new WeakMap<object, DamageMasks>();
export const surfaceDamageMasks = (material: object): DamageMasks | null => masks.get(material) ?? null;
export const setSurfaceDamageMasks = (material: object, damage: DamageMasks): void => void masks.set(material, damage);

/** One patch may lie in each cell of this many metres across and along the road. */
const PATCH_CELL = [3, 7] as const;
const PATCH_SIZE = 3;

const linear = (hex: string): AnyNode => {
  const { r, g, b } = new Color(hex);
  return TSL.uniform(new Color(r, g, b));
};

/** The road's own number, 0..1; 0 on a mesh without one. */
const roadSeed = (): AnyNode => TSL.Fn((builder: { geometry?: { getAttribute(name: string): unknown } }) =>
  (builder.geometry?.getAttribute(ROAD_MARK_ATTRIBUTE) ? TSL.attribute(ROAD_MARK_ATTRIBUTE, "vec4").w : TSL.float(0)))();

export function applyDamage(damage: SurfaceDamage, mask: Texture, color: AnyNode, roughness: AnyNode): { color: AnyNode; roughness: AnyNode; masks: DamageMasks } {
  const { dFdx, dFdy, float, floor, fract, max, mix, positionWorld, smoothstep, texture, uniform, uv, vec2 } = TSL;
  const metres = uv().toVar("forgeDamageUv"), dx = dFdx(metres), dy = dFdy(metres);
  const seed = roadSeed().toVar("forgeRoadSeed");
  const size = uniform(damage.size), scale = uniform(damage.scale);
  const amount = { cracks: uniform(damage.cracks), sealed: uniform(damage.sealed), patches: uniform(damage.patches) };

  // Two lookups with different offsets, changed over along the road, so the tile does not repeat down a long one.
  const turn = valueNoiseNode(positionWorld.xz.div(size.mul(1.7))).mul(6).toVar();
  const at = (index: AnyNode): AnyNode => {
    const offset = vec2(hash12Node(vec2(index, seed.mul(97))), hash12Node(vec2(index.add(31), seed.mul(57))));
    return texture(mask, metres.div(size).add(offset)).grad(dx.div(size), dy.div(size)).rg;
  };
  const step = floor(turn);
  const lines = mix(at(step), at(step.add(1)), smoothstep(0.4, 0.6, fract(turn))).toVar("forgeDamageLines");
  /** 1 on the share `amount` of the land, in stretches. */
  const stretches = (share: AnyNode, shift: number): AnyNode => {
    const level = share.oneMinus();
    return smoothstep(level.sub(0.12), level.add(0.12), valueNoiseNode(positionWorld.xz.div(scale).add(shift)).mul(0.7).add(0.15)).mul(smoothstep(0, 0.05, share));
  };
  const sealed = lines.y.mul(stretches(amount.sealed, 41)).toVar("forgeSealed");
  const crack = lines.x.mul(stretches(amount.cracks, 7)).mul(sealed.oneMinus()).toVar("forgeCrack");

  const grid = vec2(metres.x.div(PATCH_CELL[0]).add(0.5), metres.y.div(PATCH_CELL[1]).add(seed.mul(91)));
  const cell = floor(grid).add(vec2(50, 0)).toVar();
  const inCell = fract(grid).mul(vec2(...PATCH_CELL));
  const room = PATCH_CELL[1] - PATCH_SIZE;
  const inside = vec2(inCell.x, inCell.y.sub(hash12Node(cell.add(17)).mul(room))).div(PATCH_SIZE).toVar();
  const pick = floor(hash12Node(cell.add(71)).mul(16));
  const atlas = vec2(pick.mod(4), floor(pick.div(4))).add(inside.clamp(0.002, 0.998)).div(4);
  const within = inside.y.greaterThan(0).and(inside.y.lessThan(1));
  const shape = texture(mask, atlas).grad(dx.div(PATCH_SIZE * 4), dy.div(PATCH_SIZE * 4)).b;
  const patch = within.and(hash12Node(cell).lessThan(amount.patches)).select(shape, float(0)).toVar("forgePatch");

  // A patch is newer than the cracks around it; its saw cut stays dark.
  const open = crack.mul(patch.oneMinus()), seal = sealed.mul(patch.oneMinus());
  const tone = mix(0.8, 1.15, hash12Node(cell.add(5)));
  const rim = patch.mul(patch.oneMinus()).mul(4);
  const repaired = color.mul(linear(damage.patchTint)).mul(tone);
  let out = mix(color, repaired, patch).mul(rim.mul(0.45).oneMinus());
  out = mix(out, linear(damage.crackColor), open.mul(0.85));
  out = mix(out, linear(damage.sealColor), seal.mul(0.9));
  return {
    color: out,
    roughness: mix(max(roughness, open), 0.5, seal.mul(0.8)),
    masks: { crack: max(open, seal), patch },
  };
}
