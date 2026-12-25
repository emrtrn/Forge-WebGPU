import { foliageFormationRegion } from "../../foliage/foliageCellGenerator.ts";
import { foliageRuleBounds, foliageRuleCellSize, waterRuleArea, waterRuleIsFull } from "../../foliage/foliageRuleCells.ts";
import type { FoliageReject } from "../../foliage/foliageTrace.ts";
import type { FoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import type { FoliageTerrainStore, FoliageWaterSample } from "../../foliage/proceduralFoliage.ts";
import type { TerrainGeology } from "../../terrain/terrainGeology.ts";
import type { FoliageRingBounds } from "../../world/foliageRing.ts";
import type { LakeEcosystemCompiled, LakeEcosystemRule } from "./lakeEcosystemRules.ts";
import { RIVER_ECOSYSTEM_GENERATOR } from "./riverEcosystemRules.ts";
import { RIVER_HABITAT_REACH } from "./riverHabitat.ts";
import { riverPlacementSample, riverSetBounds, type RiverHabitatSet } from "./riverHabitatSet.ts";
import { riverReachOwner, type RiverReachProblem, type RiverSpan } from "./riverReaches.ts";

interface RiverReportProblems {
  skipped: Readonly<LakeEcosystemCompiled["skipped"]>;
  reachProblems: readonly RiverReachProblem[];
  lockProblems: readonly { id: string; reason: string }[];
}

export interface RiverReportInput extends RiverReportProblems {
  river: string;
  seed: number;
  rules: readonly LakeEcosystemRule[];
  spans: readonly RiverSpan[];
  blend: number;
  water: RiverHabitatSet;
  store: FoliageTerrainStore;
  terrainId: string;
  bounds: FoliageRingBounds;
  geology?: TerrainGeology | undefined;
  typeOf(id: string): (FoliageTypeParams & { cullEnd: number; collision: boolean }) | null;
}

export interface RiverReportCounts {
  candidates: number;
  eligible: number;
  placed: number;
  budget: number;
  rejected: Partial<Record<FoliageReject, number>>;
}

export interface RiverReportRow extends RiverReportCounts {
  reach: string | null;
  bank: "left" | "right";
  layer: string;
}

export interface RiverReport extends RiverReportProblems {
  river: string;
  seed: number;
  generator: number;
  kind: "estimate";
  area: FoliageRingBounds | null;
  rows: RiverReportRow[];
  totals: RiverReportCounts;
  outside: number;
  locks: number;
  cells: { rule: string; layer: string; x: number; z: number; size: number; count: number; digest: number }[];
}

function counts(): RiverReportCounts {
  return { candidates: 0, eligible: 0, placed: 0, budget: 0, rejected: {} };
}

function record(row: RiverReportCounts, reason: FoliageReject | null) {
  row.candidates++;
  if (reason === null || reason === "budget" || reason === "lock") row.eligible++;
  if (reason === null) row.placed++;
  else if (reason === "budget") row.budget++;
  else row.rejected[reason] = (row.rejected[reason] ?? 0) + 1;
}

function digest(matrices: Float32Array): number {
  let hash = 0x811c9dc5;
  // A lock may leave a subarray backed by more matrices than the cell returned.
  for (const byte of new Uint8Array(matrices.buffer, matrices.byteOffset, matrices.byteLength)) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return hash >>> 0;
}

/** All ring cells at full density, in rule and grid order. One cooperative step per cell. */
export function* riverReportSteps(input: RiverReportInput): Generator<void, RiverReport> {
  const { river, seed, spans, water, store, terrainId, bounds, skipped, reachProblems, lockProblems } = input;
  const body = riverSetBounds(water);
  const area = body && foliageRuleBounds(bounds, body);
  const report: RiverReport = {
    river, seed, generator: RIVER_ECOSYSTEM_GENERATOR, kind: "estimate", area, skipped, reachProblems, lockProblems,
    rows: [], totals: counts(), outside: 0, locks: 0, cells: [],
  };
  if (!area || area.minX >= area.maxX || area.minZ >= area.maxZ) {
    report.area = null;
    return report;
  }

  // Insertion order within each bank follows the resolved rules, even when a lock adds to an earlier layer.
  const groups = [null, ...spans.map(span => span.id)].map(reach => ({
    reach, left: new Map<string, RiverReportRow>(), right: new Map<string, RiverReportRow>(),
  }));
  for (const { id, rule, layer, foliageType } of input.rules) {
    const type = input.typeOf(foliageType);
    if (!type) continue;
    const own = rule.water?.reach?.own ?? -1;
    const group = groups[own + 1]!;
    for (const bank of ["left", "right"] as const) {
      if (!group[bank].has(layer)) group[bank].set(layer, { reach: group.reach, bank, layer, ...counts() });
    }
    const left = group.left.get(layer)!, right = group.right.get(layer)!;
    const tally = (reason: FoliageReject | null, x: number, z: number) => {
      if (reason === "reach") return;
      const sample: FoliageWaterSample | null = riverPlacementSample(water, x, z, true);
      // Only the base grid counts missing samples. Never rehash a placed Float32 translation.
      if (reason !== null && spans.length && (sample?.reach ? riverReachOwner(input, sample.reach) : -1) !== own) return;
      if (!sample?.reach || sample.distance <= -RIVER_HABITAT_REACH) { report.outside++; return; }
      record(sample.reach.lateral >= 0 ? right : left, reason);
      record(report.totals, reason);
    };

    const size = foliageRuleCellSize(rule, type.cullEnd, waterRuleIsFull(rule, type.collision));
    const box = foliageRuleBounds(bounds, waterRuleArea(rule, area));
    if (box.minX >= box.maxX || box.minZ >= box.maxZ) continue;
    for (let z = Math.floor(box.minZ / size); z * size < box.maxZ; z++) {
      for (let x = Math.floor(box.minX / size); x * size < box.maxX; x++) {
        const { count, matrices } = store.generate(terrainId, rule, type, {
          cellX: x, cellZ: z, cellSize: size, keepFraction: 1,
          ...foliageFormationRegion(input.geology, rule, x * size, z * size, size),
        }, tally);
        if (count) {
          report.cells.push({ rule: id, layer, x, z, size, count, digest: digest(matrices) });
          if (rule.fixed) report.locks += count;
          for (let i = 0; i < count; i++) tally(null, matrices[i * 16 + 12]!, matrices[i * 16 + 14]!);
        }
        yield;
      }
    }
  }
  for (const { left, right } of groups) {
    for (const bank of [left, right]) for (const row of bank.values()) if (row.candidates) report.rows.push(row);
  }
  return report;
}
