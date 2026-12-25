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
  digest: number;
}

export type RiverBank = Pick<RiverReportRow, "reach" | "bank">;
export interface RiverReportLayer {
  layer: string;
  stand?: string;
  around?: string;
  /** All resolved members, including those from reach variants. */
  links: { on: string; link: "stand" | "around" | "keepClear" | "attached" }[];
}

export interface RiverReport extends RiverReportProblems {
  river: string;
  seed: number;
  generator: number;
  kind: "estimate";
  area: FoliageRingBounds | null;
  layers: RiverReportLayer[];
  /** A reach may have no rows at all when its density is zero. */
  reachBanks: RiverBank[];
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

// Hash a single Mat4. Unsigned sums can be regrouped across rules, reaches and banks.
function instanceHash(bytes: Uint8Array, offset: number): number {
  let hash = 0x811c9dc5;
  for (let i = offset; i < offset + 64; i++) hash = Math.imul(hash ^ bytes[i]!, 0x01000193);
  return hash >>> 0;
}

function reportLayers(rules: readonly LakeEcosystemRule[]): RiverReportLayer[] {
  const layers = new Map<string, RiverReportLayer>();
  const stands = new Map<string, Set<string>>();
  // Centre resolution can shallow-copy a rule to add exclusions. Its water band stays unique and shared.
  const owners = new Map(rules.map(({ layer, rule }) => [rule.water, layer]));
  const standKey = ({ stand, rule }: LakeEcosystemRule) => JSON.stringify([rule.water?.reach?.own ?? -1, stand]);
  for (const entry of rules) {
    const { layer, stand, around } = entry;
    let info = layers.get(layer);
    if (!info) layers.set(layer, info = { layer, links: [] });
    if (around) info.around ??= around.layer;
    if (stand) {
      info.stand ??= stand;
      const key = standKey(entry);
      let members = stands.get(key);
      if (!members) stands.set(key, members = new Set());
      members.add(layer);
    }
  }
  const seen = new Set<string>();
  for (const entry of rules) {
    const { layer, rule } = entry;
    const add = (link: RiverReportLayer["links"][number]["link"], on: string | undefined) => {
      if (on === undefined || on === layer) return;
      const key = JSON.stringify([layer, link, on]);
      if (seen.has(key)) return;
      seen.add(key);
      layers.get(layer)!.links.push({ on, link });
    };
    if (entry.stand) for (const member of stands.get(standKey(entry))!) add("stand", member);
    for (const anchor of rule.around?.anchors ?? []) add("around", owners.get(anchor.rule.water));
    for (const anchor of rule.clear ?? []) add("keepClear", owners.get(anchor.rule.water));
    for (const anchor of rule.attached ?? []) add("attached", owners.get(anchor.rule.water));
  }
  return [...layers.values()];
}

/** All ring cells at full density, in rule and grid order. One cooperative step per cell. */
export function* riverReportSteps(input: RiverReportInput): Generator<void, RiverReport> {
  const { river, seed, spans, water, store, terrainId, bounds, skipped, reachProblems, lockProblems } = input;
  const body = riverSetBounds(water);
  const area = body && foliageRuleBounds(bounds, body);
  const report: RiverReport = {
    river, seed, generator: RIVER_ECOSYSTEM_GENERATOR, kind: "estimate", area, skipped, reachProblems, lockProblems,
    layers: reportLayers(input.rules), reachBanks: [], rows: [], totals: counts(), outside: 0, locks: 0, cells: [],
  };
  for (const { id: reach, side } of spans) {
    if (side <= 0) report.reachBanks.push({ reach, bank: "left" });
    if (side >= 0) report.reachBanks.push({ reach, bank: "right" });
  }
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
      if (!group[bank].has(layer)) group[bank].set(layer, { reach: group.reach, bank, layer, digest: 0, ...counts() });
    }
    const left = group.left.get(layer)!, right = group.right.get(layer)!;
    const tally = (reason: FoliageReject | null, x: number, z: number, hash = 0) => {
      if (reason === "reach") return;
      const sample: FoliageWaterSample | null = riverPlacementSample(water, x, z, true);
      // Only the base grid counts missing samples. Never rehash a placed Float32 translation.
      if (reason !== null && spans.length && (sample?.reach ? riverReachOwner(input, sample.reach) : -1) !== own) return;
      if (!sample?.reach || sample.distance <= -RIVER_HABITAT_REACH) { report.outside++; return; }
      const row = sample.reach.lateral >= 0 ? right : left;
      if (reason === null) row.digest = (row.digest + hash) >>> 0;
      record(row, reason);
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
          const bytes = new Uint8Array(matrices.buffer, matrices.byteOffset, matrices.byteLength);
          let digest = 0;
          for (let i = 0; i < count; i++) {
            const hash = instanceHash(bytes, i * 64);
            digest = (digest + hash) >>> 0;
            tally(null, matrices[i * 16 + 12]!, matrices[i * 16 + 14]!, hash);
          }
          report.cells.push({ rule: id, layer, x, z, size, count, digest });
          if (rule.fixed) report.locks += count;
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
