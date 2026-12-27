import { foliageCellSeed } from "../../foliage/foliageHash.ts";
import { terrainSculptNoise } from "../../terrain/terrainSculpt.ts";
import { RIVER_PATCH_SIZE as SIZE, RiverHabitatFlag } from "./riverHabitat.ts";
import { sampleRiverSet, type RiverHabitatSet } from "./riverHabitatSet.ts";

interface Point { readonly x: number; readonly z: number }
export interface RiverReach {
  readonly id: string;
  readonly name?: string;
  readonly enabled: boolean;
  readonly from: Point;
  readonly to: Point;
  readonly side: "both" | "left" | "right";
  readonly profile?: string | null;
  readonly variation?: number;
  readonly density?: Readonly<Record<string, number>>;
}

export interface RiverReachProblem { readonly id: string; readonly reason: string }

export interface RiverSpan {
  readonly id: string;
  readonly chain: number;
  readonly from: number;
  readonly to: number;
  readonly side: -1 | 0 | 1;
  readonly bounds: { minX: number; minZ: number; maxX: number; maxZ: number };
}

export interface RiverReachBand {
  readonly spans: readonly RiverSpan[];
  readonly blend: number;
  readonly own: number;
}

export interface RiverReachSample extends Point {
  readonly chain: number;
  readonly arc: number;
  readonly lateral: number;
}

const { unknown, contested } = RiverHabitatFlag;
const SNAP = 16;

function endpoint(set: RiverHabitatSet, { x, z }: Point) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const sample = sampleRiverSet(set, x, z);
  if (sample && !(sample.flags & unknown)) return sample.flags & contested ? null : sample;

  let best = SNAP ** 2, nearest: { chain: number; arc: number } | null = null;
  let ambiguous = false;
  for (let dz = -SNAP; dz <= SNAP; dz++) for (let dx = -SNAP; dx <= SNAP; dx++) {
    const px = Math.round(x) + dx, pz = Math.round(z) + dz;
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d > best) continue;
    const patch = set.patches.get(Math.floor(px / SIZE) + "_" + Math.floor(pz / SIZE));
    if (!patch) continue;
    const i = (pz - patch.minZ) * (SIZE + 1) + px - patch.minX;
    if (patch.flags[i]! & (unknown | contested)) continue;
    const chain = patch.chain[i]!, arc = patch.arc[i]!;
    if (nearest && d === best) {
      if (nearest.chain !== chain || Math.abs(nearest.arc - arc) > 2) ambiguous = true;
      continue;
    }
    nearest = { chain, arc };
    best = d;
    ambiguous = false;
  }
  return ambiguous ? null : nearest;
}

export function riverReachEnd(set: RiverHabitatSet, point: Point) {
  const hit = endpoint(set, point);
  return hit && hit.chain !== 0xffff && Number.isFinite(hit.arc) ? hit : null;
}

export function riverReachProblem(a: ReturnType<typeof riverReachEnd>, b: ReturnType<typeof riverReachEnd>) {
  if (!a || !b) return "no unambiguous river chain within 16 m";
  if (a.chain !== b.chain) return "ends on different chains";
  if (Math.abs(a.arc - b.arc) < 1) return "shorter than 1 m";
  return null;
}

// Index by arc so that many short reaches still cost one pass over the habitat.
// Interpolation spans at most 2 m of arc and one grid square in XZ.
function boundSpans(set: RiverHabitatSet, spans: RiverSpan[], blend: number) {
  const chains = new Map<number, Map<number, RiverSpan[]>>();
  const pad = blend / 2 + 2;
  for (const span of spans) {
    let bins = chains.get(span.chain);
    if (!bins) chains.set(span.chain, bins = new Map());
    for (let b = Math.floor((span.from - pad) / SIZE); b <= Math.floor((span.to + pad) / SIZE); b++) {
      let bin = bins.get(b);
      if (!bin) bins.set(b, bin = []);
      bin.push(span);
    }
  }
  for (const patch of set.patches.values()) {
    for (let i = 0; i < patch.chain.length; i++) {
      if (patch.flags[i]! & unknown) continue;
      const arc = patch.arc[i]!, bin = chains.get(patch.chain[i]!)?.get(Math.floor(arc / SIZE));
      if (!bin) continue;
      const x = patch.minX + i % (SIZE + 1), z = patch.minZ + Math.floor(i / (SIZE + 1));
      for (const { from, to, bounds } of bin) {
        if (arc < from - pad || arc > to + pad) continue;
        bounds.minX = Math.min(bounds.minX, x - 1);
        bounds.minZ = Math.min(bounds.minZ, z - 1);
        bounds.maxX = Math.max(bounds.maxX, x + 1);
        bounds.maxZ = Math.max(bounds.maxZ, z + 1);
      }
    }
  }
}

export function resolveRiverReaches(set: RiverHabitatSet, reaches: readonly RiverReach[], blend = 12) {
  const spans: RiverSpan[] = [], problems: RiverReachProblem[] = [];
  const seen = new Set<string>();
  for (const { id, enabled, from, to, side } of reaches) {
    if (!enabled) continue;
    if (!id.trim() || seen.has(id)) {
      problems.push({ id, reason: "missing or duplicate reach id" });
      continue;
    }
    seen.add(id);
    const a = riverReachEnd(set, from), b = riverReachEnd(set, to);
    const reason = riverReachProblem(a, b);
    if (reason) problems.push({ id, reason });
    else if (a && b) {
      spans.push({
        id, chain: a.chain, from: Math.min(a.arc, b.arc), to: Math.max(a.arc, b.arc),
        side: side === "both" ? 0 : (side === "right") === (a.arc < b.arc) ? 1 : -1,
        bounds: { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity },
      });
    }
  }
  if (spans.length) boundSpans(set, spans, blend);
  return { spans, problems };
}

// One bounded offset for the whole partition. Nearby stems tend to belong to
// the same patch, with individual slots interleaved at its edges. The sum tapers
// the probability at both ends. Use the stored XZ precision for lock replay.
function blendOffset(point: Point, blend: number) {
  const x = Math.fround(point.x), z = Math.fround(point.z);
  const patch = terrainSculptNoise(x / 2.4, z / 2.4, 0x62616e6b);
  const slot = foliageCellSeed(0x72697672, Math.round(x * 1000), Math.round(z * 1000)) / 2 ** 31 - 1;
  return (0.58 * patch + 0.42 * slot) * (blend / 2);
}

export function riverReachOwner({ spans, blend }: Pick<RiverReachBand, "spans" | "blend">, point: RiverReachSample): number {
  const { arc } = point, side = point.lateral >= 0 ? 1 : -1, pad = blend / 2;
  let shifted: number | undefined;
  for (let i = spans.length - 1; i >= 0; i--) {
    const span = spans[i]!;
    if (span.chain !== point.chain || (span.side && span.side !== side)) continue;
    if (arc < span.from - pad || arc >= span.to + pad) continue;
    if (arc >= span.from + pad && arc < span.to - pad) return i;
    // Never shift the habitat sample or the candidate itself. Only pay for
    // the field inside a transition, even for short and overlapping reaches.
    shifted ??= arc + blendOffset(point, blend);
    if (span.from <= shifted && shifted < span.to) return i;
  }
  return -1;
}

export function reachTouches(band: RiverReachBand, x0: number, z0: number, x1: number, z1: number) {
  const box = band.spans[band.own]?.bounds;
  return !box || (x0 < box.maxX && x1 > box.minX && z0 < box.maxZ && z1 > box.minZ);
}

export function ownsRiverPoint(band: RiverReachBand, sample: RiverReachSample | undefined) {
  return !!sample && riverReachOwner(band, sample) === band.own;
}
