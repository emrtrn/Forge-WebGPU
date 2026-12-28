// A fence as an actor of its own (`forge.structure`, buildings plan PB4, §6.3): its points stand in the component, how
// it is built in a `forge.fenceStyle`, and the two meet here. Nothing is stored but the points; the drawn fence, the
// proxy seen from afar and the solids a body meets are all made from them. Without a style it is a plain low wall.
import type { Vec3 } from "../../../core/index.ts";
import type { ColliderPrimitive } from "../../physics/colliderTypes.ts";
import { createStream } from "../random.ts";
import { BuildingKit } from "../building/buildingKit.ts";
import { slotMaterials } from "../building/buildingGenerator.ts";
import type { BuildingStyle } from "../building/buildingRecipe.ts";
import { drawFence } from "./fence.ts";
import { panelPoint, spansOf, type FencePoint, type FenceStyle } from "./fenceLine.ts";
import { Surface } from "./geometry.ts";

/** A `forge.fenceStyle` as it is stored: `style` names the building style of iron, wood and slabs, `wallStyle` that of masonry and roof tiles (null: the same). */
export interface FenceStyleDocument extends FenceStyle {
  readonly style: string | null;
  readonly wallStyle: string | null;
  /** What a new fence of this style measures. */
  readonly height: number;
  readonly depth: number;
}

/** A style with the building styles it names. */
export interface FenceAssets { readonly fence: FenceStyleDocument; readonly trim: BuildingStyle; readonly wall: BuildingStyle }

/** One draw of a fence: its material asset, and the vertex data of generated buildings (buildingKit.ts) without their part ids. */
export interface FencePart {
  /** Null: the plain colour of `STRUCTURE_COLORS.fence`. */
  readonly material: string | null;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint32Array;
  /** `_EDGE`, `_WEAR` and where the placement's colour would show. */
  readonly edges: Float32Array | null;
  readonly wear: Float32Array | null;
  readonly tint: Float32Array | null;
}

export interface FenceLine {
  /** Each run is one outline: `drawFence` closes it unless its last point is `open`. */
  readonly runs: readonly (readonly FencePoint[])[];
  readonly height: number;
  readonly depth: number;
  readonly seed: number;
}

/** Reads the assets of a style; null when it or a building style is not there. */
export async function loadFenceAssets(id: string, json: (id: string) => Promise<unknown>): Promise<FenceAssets | null> {
  const fence = await json(id) as FenceStyleDocument | null;
  if (!fence || typeof fence.style !== "string") return null;
  const [trim, wall] = await Promise.all([json(fence.style), json(fence.wallStyle ?? fence.style)]) as [BuildingStyle | null, BuildingStyle | null];
  return trim && wall ? { fence, trim, wall } : null;
}

/** Plain panels: gates and openings stay empty. */
function plainFence({ runs, height, depth }: FenceLine): FencePart[] {
  const surface = new Surface("stone", 16);
  for (const points of runs) {
    let u = 0;
    for (const span of spansOf(points)) {
      const to = u + span.length;
      if (span.kind === "panel") {
        const at = panelPoint({ span, ends: [span.out, span.out], posts: [0, 0], u }), l = span.length, d = depth / 2;
        const low = (s: number): number => span.from[1] + span.slope * s - 0.2, high = (s: number): number => span.from[1] + span.slope * s + height;
        const [a, b, c, e] = [at(0, low(0), d), at(l, low(l), d), at(l, low(l), -d), at(0, low(0), -d)];
        const [f, g, h, k] = [at(0, high(0), d), at(l, high(l), d), at(l, high(l), -d), at(0, high(0), -d)];
        const face = (p: Vec3, q: Vec3, r: Vec3, s: Vec3, from: number, end: number): void => surface.panel(p, q, r, s, false, from, end, 0, 0, 0, 0, true);
        face(a, b, g, f, u, to); face(c, e, k, h, u, to); face(b, c, h, g, 0, depth); face(e, a, f, k, 0, depth); face(f, g, h, k, u, to);
      }
      u = to;
    }
  }
  const { positions, normals, uvs, indices } = surface.finish();
  return indices.length ? [{ material: null, positions, normals, uvs, indices, edges: null, wear: null, tint: null }] : [];
}

/** The fence as its style builds it; `far` is for a proxy: its masonry alone, plain. */
export function buildFenceParts(line: FenceLine, assets: FenceAssets | null, far = false): FencePart[] {
  if (!assets) return plainFence(line);
  const { fence, trim, wall } = assets, same = trim === wall;
  const kits = { trim: new BuildingKit(trim, createStream(line.seed, "fence/trim")), wall: null as unknown as BuildingKit };
  kits.wall = same ? kits.trim : new BuildingKit(wall, createStream(line.seed, "fence/wall"));
  for (const points of line.runs) drawFence({ kits, style: fence, height: line.height, depth: line.depth, far }, points);
  return (same ? [[kits.trim, trim]] as const : [[kits.trim, trim], [kits.wall, wall]] as const).flatMap(([kit, style]) => {
    const slots = kit.build(false, !far && kit.wears), materials = slotMaterials(style, slots);
    return slots.map(({ mesh, uvs, edges, wear, tint }, i): FencePart => ({ material: materials[i]!, ...mesh, uvs, edges, wear, tint }));
  });
}

/** A box round every panel, leaning with the ground; a gate and an opening let through. */
export function fenceColliders({ runs, height, depth }: FenceLine): ColliderPrimitive[] {
  return runs.flatMap((points) => spansOf(points).flatMap((span): ColliderPrimitive[] => {
    if (span.kind !== "panel") return [];
    const at = panelPoint({ span, ends: [span.out, span.out], posts: [0, 0], u: 0 }), { length, slope, from, along } = span;
    const middle = from[1] + slope * length / 2;
    if (Math.abs(slope) < 0.01) {
      return [{ shape: "box", size: [length, height, depth], center: at(length / 2, middle + height / 2, 0), rotation: [0, Math.atan2(-along[2], along[0]) * 180 / Math.PI, 0] }];
    }
    const corners = [0, length].flatMap((s) => [0, height].flatMap((y) => [depth / 2, -depth / 2].map((d) => at(s, from[1] + slope * s + y, d))));
    const [min, max] = boundsOf(corners);
    return [{ shape: "convex", points: corners, size: [0, 1, 2].map((a) => max[a]! - min[a]!) as Vec3, center: [0, 1, 2].map((a) => (max[a]! + min[a]!) / 2) as Vec3 }];
  }));
}

export function boundsOf(points: readonly Vec3[]): [Vec3, Vec3] {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let a = 0; a < 3; a += 1) { min[a] = Math.min(min[a]!, p[a]!); max[a] = Math.max(max[a]!, p[a]!); }
  return [min, max];
}
