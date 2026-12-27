import type { Vec3 } from "../../../core/index.ts";
import type { RiverWaterRibbonData } from "../riverRibbon.ts";
import {
  RIVER_PATCH_SIZE as SIZE, RiverHabitatFlag, riverHabitatAnalysisSteps, riverPatchKeys, riverPatchSteps,
  sampleRiverHabitat, type RiverHabitatPatch,
} from "./riverHabitat.ts";

import { riverFlowShelter } from "./riverShelter.ts";
import { riverFloatGridSteps, type RiverFloatGrid } from "./riverFloating.ts";
import { onRiverIsland, riverIslandSteps, type RiverIsland } from "./riverIslands.ts";

export interface RiverHabitatSet {
  readonly kind: "river";
  readonly body: string;
  readonly terrain: string;
  readonly version: number;
  readonly patches: ReadonlyMap<string, RiverHabitatPatch>;
  readonly floating?: RiverFloatGrid;
  readonly islands?: readonly RiverIsland[];
}

export interface RiverHabitatSetInput {
  readonly ribbon: RiverWaterRibbonData;
  readonly calm?: Float32Array | undefined;
  readonly origin: Vec3;
  readonly body: string;
  readonly terrain: string;
  readonly version: number;
  readonly groundAt: (x: number, z: number) => number | null;
}

export function* riverHabitatSetSteps(input: RiverHabitatSetInput, warn?: (message: string) => void): Generator<void, RiverHabitatSet> {
  const { ribbon, origin, body, terrain, version, groundAt } = input;
  const analysis = yield* riverHabitatAnalysisSteps(ribbon, origin, body, version, groundAt, input.calm);
  const patches = new Map<string, RiverHabitatPatch>();
  for (const key of riverPatchKeys(analysis)) {
    yield;
    try {
      patches.set(key, yield* riverPatchSteps(analysis, key));
    } catch (error) {
      warn?.(`River ${body} patch ${key} skipped: ${String(error)}`);
    }
  }
  const floating = input.calm?.some(v => v >= 0.35) ? yield* riverFloatGridSteps(ribbon, origin, input.calm, patches.values()) : null;
  const set: RiverHabitatSet = { kind: "river", body, terrain, version, patches, ...(floating?.anchors.length ? { floating } : {}) };
  if (!analysis.splits) return set;
  const islands = yield* riverIslandSteps(analysis.splits.rows, analysis.splits.shore, origin, (x, z, chain) => {
    const sample = sampleRiverSet(set, x, z), ground = groundAt(x, z);
    if (!sample || sample.chain !== chain || ground === null || sample.flags & (unknown | fall | contested)) return null;
    const depth = sample.level - ground;
    return (depth > 0) === !!(sample.flags & wet) && depth * sample.distance > 0 ? depth : null;
  });
  return islands.length ? { ...set, islands } : set;
}

export function sampleRiverSet(set: RiverHabitatSet, x: number, z: number) {
  const patch = set.patches.get(Math.floor(x / SIZE) + "_" + Math.floor(z / SIZE));
  return patch ? sampleRiverHabitat(patch, x, z) : null;
}

export function riverSetBounds(set: RiverHabitatSet) {
  if (!set.patches.size) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const patch of set.patches.values()) {
    minX = Math.min(minX, patch.minX);
    maxX = Math.max(maxX, patch.minX + SIZE);
    minZ = Math.min(minZ, patch.minZ);
    maxZ = Math.max(maxZ, patch.minZ + SIZE);
  }
  return { minX, maxX, minZ, maxZ };
}

export function riverSetTouches(set: RiverHabitatSet, minX: number, minZ: number, maxX: number, maxZ: number): boolean {
  if (!(minX < maxX && minZ < maxZ)) return false;
  const x0 = Math.floor(minX / SIZE), z0 = Math.floor(minZ / SIZE);
  const x1 = Math.ceil(maxX / SIZE), z1 = Math.ceil(maxZ / SIZE);
  if ((x1 - x0) * (z1 - z0) > set.patches.size) {
    for (const p of set.patches.values()) {
      if (p.minX < maxX && p.minX + SIZE > minX && p.minZ < maxZ && p.minZ + SIZE > minZ) return true;
    }
  } else {
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (set.patches.has(x + "_" + z)) return true;
    }
  }
  return false;
}

const { wet, unknown, fall, contested } = RiverHabitatFlag;
const signedUnit = (v: number) => Math.max(-1, Math.min(1, v));

/** Shared by object placement and the terrain. Positive on the inside of the bend. */
export function riverBend(width: number, curvature: number, lateral: number): number {
  return width > 0 && Number.isFinite(width) && Number.isFinite(curvature) && Number.isFinite(lateral)
    ? signedUnit(3 * curvature * width) * signedUnit(lateral / (width / 4)) || 0 : 0;
}

export function riverPlacementSample(set: RiverHabitatSet, x: number, z: number, withReach = false) {
  const sample = sampleRiverSet(set, x, z);
  if (!sample || sample.flags & (unknown | fall | contested)) return null;
  const { level, distance, curvature, lateral, width, flowX, flowZ, chain } = sample;
  if (!Number.isFinite(level) || !Number.isFinite(distance)) return null;
  // Keep the middle third open to the eye along the channel. Measure from
  // the real bank, not the spline centre (the wet section may be asymmetric).
  const channelMargin = (Number.isFinite(width) ? Math.max(0, width) / 3 : 0) - distance;
  const bend = riverBend(width, curvature, lateral);
  const placement = {
    level, distance, bend, channelMargin, flowX, flowZ, calm: sample.calm,
    get island() {
      return distance < 0 && !!set.islands && onRiverIsland(set.islands, chain, x, z);
    },
    // Slow water: the inside of a bend, or behind a headland. The walk up the current
    // costs a few samples, so only a rule with a shelter band asks.
    get shelter() { return bend >= 1 ? 1 : Math.max(0, bend, riverFlowShelter((px, pz) => sampleRiverSet(set, px, pz), x, z)); },
  };
  // Preserve the lazy shelter getter and the original sample shape on ordinary rivers.
  return withReach ? Object.assign(placement, { reach: sample }) : placement;
}

/** In the river's water, also in falls and contested reaches. Where the strip ends in open water the nearest vertex decides. */
export function riverWetAt(set: RiverHabitatSet, x: number, z: number): boolean {
  const patch = set.patches.get(Math.floor(x / SIZE) + "_" + Math.floor(z / SIZE));
  const flags = patch && sampleRiverHabitat(patch, x, z)?.flags;
  if (!patch || flags === undefined) return false;
  if (!(flags & unknown)) return !!(flags & wet);
  return !!(patch.flags[Math.round(z - patch.minZ) * (SIZE + 1) + Math.round(x - patch.minX)]! & wet);
}
