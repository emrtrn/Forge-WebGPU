import type { FoliageRingBounds } from "../../world/foliageRing.ts";
import type { RiverBank, RiverReport, RiverReportLayer } from "./riverReport.ts";

interface Pair<T = number> { before: T; after: T }
interface CellChange extends Pair { layer: string; x: number; z: number; size: number }
interface LayerChange extends Pair { layer: string; cells: number; bounds: FoliageRingBounds }
interface BankChange extends RiverBank, Pair { changed: boolean; status?: "added" | "removed" }
type Dependency = { layer: string } & RiverReportLayer["links"][number];
type Problem = { kind: "reach" | "lock"; id: string; reason: string } | { kind: "skipped"; layer: string; reason: string };

export interface RiverChanges {
  river: string;
  comparable: true;
  seed?: Pair;
  area?: Pair<RiverReport["area"]>;
  placed: Pair;
  /** Whole-layer counts. Bounds enclose just the changed cells, in metres. */
  changed: LayerChange[];
  cells: CellChange[];
  dependents: Dependency[];
  banks: BankChange[];
  /** Instances in identical cells, including those in partially changed layers. */
  unchanged: { cells: number; instances: number; layers: string[]; banks: RiverBank[] };
  problems: { appeared: Problem[]; resolved: Problem[] };
}

export type RiverReportDiff = RiverChanges | { river: string; comparable: false; reason: string };

function compareCells(before: RiverReport, after: RiverReport, unchanged: RiverChanges["unchanged"]) {
  type Cell = CellChange & { beforeDigest: number; afterDigest: number };
  const layers = new Map<string, Map<string, Cell>>();
  // First occurrence in resolved layer/grid order, then new entries in the second report's order.
  for (const side of ["before", "after"] as const) {
    const report = side === "before" ? before : after;
    for (const { layer } of report.layers) if (!layers.has(layer)) layers.set(layer, new Map());
    for (const { layer, size, x, z, count, digest } of report.cells) {
      const grid = layers.get(layer)!;
      const key = `${size}/${x}/${z}`;
      let cell = grid.get(key);
      if (!cell) {
        cell = { layer, size, x, z, before: 0, after: 0, beforeDigest: 0, afterDigest: 0 };
        grid.set(key, cell);
      }
      cell[side] += count;
      const hash = side === "before" ? "beforeDigest" : "afterDigest";
      cell[hash] = (cell[hash] + digest) >>> 0;
    }
  }
  const cells: CellChange[] = [], changed: LayerChange[] = [];
  const oldLayers = new Set(before.layers.map(l => l.layer)), newLayers = new Set(after.layers.map(l => l.layer));
  for (const [layer, grid] of layers) {
    let from = 0, to = 0;
    const start = cells.length;
    const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
    for (const cell of grid.values()) {
      from += cell.before;
      to += cell.after;
      if (cell.before === cell.after && cell.beforeDigest === cell.afterDigest) {
        unchanged.cells++;
        unchanged.instances += cell.before;
        continue;
      }
      const { x, z, size } = cell;
      cells.push({ layer, x, z, size, before: cell.before, after: cell.after });
      bounds.minX = Math.min(bounds.minX, x * size);
      bounds.minZ = Math.min(bounds.minZ, z * size);
      bounds.maxX = Math.max(bounds.maxX, (x + 1) * size);
      bounds.maxZ = Math.max(bounds.maxZ, (z + 1) * size);
    }
    if (cells.length > start) changed.push({ layer, before: from, after: to, cells: cells.length - start, bounds });
    else if (oldLayers.has(layer) && newLayers.has(layer)) unchanged.layers.push(layer);
  }
  return { cells, changed };
}

function dependencies(before: RiverReport, after: RiverReport, changed: LayerChange[]) {
  const moved = new Set(changed.map(c => c.layer));
  const links = new Map<string, Dependency>();
  for (const report of [before, after]) for (const { layer, links: edges } of report.layers) {
    if (!moved.has(layer)) continue;
    for (const { on, link } of edges) {
      if (moved.has(on)) links.set(JSON.stringify([layer, on, link]), { layer, on, link });
    }
  }
  return [...links.values()];
}

function bankRows(report: RiverReport) {
  const groups = new Map<string, RiverBank & { placed: number; rows: Map<string, RiverReport["rows"][number]> }>();
  function group({ reach, bank }: RiverBank) {
    const key = JSON.stringify([reach, bank]);
    let entry = groups.get(key);
    if (!entry) groups.set(key, entry = { reach, bank, placed: 0, rows: new Map() });
    return entry;
  }
  group({ reach: null, bank: "left" });
  group({ reach: null, bank: "right" });
  report.reachBanks.forEach(group);
  for (const row of report.rows) {
    const entry = group(row);
    entry.placed += row.placed;
    if (row.placed) entry.rows.set(row.layer, row);
  }
  return groups;
}

function compareBanks(before: RiverReport, after: RiverReport): BankChange[] {
  const old = bankRows(before), current = bankRows(after);
  const banks: BankChange[] = [];
  for (const key of new Set([...old.keys(), ...current.keys()])) {
    const a = old.get(key), b = current.get(key);
    const { reach, bank } = (a ?? b)!;
    const item = { reach, bank, before: a?.placed ?? 0, after: b?.placed ?? 0 };
    if (!a || !b) {
      banks.push({ ...item, changed: true, status: a ? "removed" : "added" });
      continue;
    }
    const changed = a.rows.size !== b.rows.size || [...a.rows].some(([layer, row]) => {
      const other = b.rows.get(layer);
      return row.placed !== other?.placed || row.digest !== other.digest;
    });
    banks.push({ ...item, changed });
  }
  return banks;
}

function problems(report: RiverReport): Problem[] {
  return [
    ...report.reachProblems.map(({ id, reason }) => ({ kind: "reach" as const, id, reason })),
    ...report.lockProblems.map(({ id, reason }) => ({ kind: "lock" as const, id, reason })),
    ...report.skipped.map(({ layer, reason }) => ({ kind: "skipped" as const, layer, reason })),
  ];
}

// Multiple reach variants may skip the same layer for the same reason.
function excess(from: Problem[], other: Problem[]) {
  const counts = new Map<string, number>();
  for (const item of other) {
    const key = JSON.stringify(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return from.filter(item => {
    const key = JSON.stringify(item), count = counts.get(key);
    if (!count) return true;
    counts.set(key, count - 1);
    return false;
  });
}

/** Compare physical placement independently of which rule or reach now owns each instance. */
export function compareRiverReports(before: RiverReport, after: RiverReport): RiverReportDiff {
  const { river } = before;
  if (river !== after.river) return { river, comparable: false, reason: `Different river: ${after.river}` };
  if (before.generator !== after.generator) {
    return { river, comparable: false, reason: `Different generator versions: ${before.generator} -> ${after.generator}` };
  }
  const banks = compareBanks(before, after);
  const unchanged: RiverChanges["unchanged"] = {
    cells: 0, instances: 0, layers: [], banks: banks.filter(b => !b.changed).map(({ reach, bank }) => ({ reach, bank })),
  };
  const { cells, changed } = compareCells(before, after, unchanged);
  const old = problems(before), current = problems(after);
  const areaChanged = (["minX", "minZ", "maxX", "maxZ"] as const).some(k => before.area?.[k] !== after.area?.[k]);
  return {
    river, comparable: true,
    ...(before.seed !== after.seed ? { seed: { before: before.seed, after: after.seed } } : {}),
    ...(areaChanged ? { area: { before: before.area, after: after.area } } : {}),
    placed: { before: before.totals.placed, after: after.totals.placed },
    changed, cells, dependents: dependencies(before, after, changed), banks, unchanged,
    problems: { appeared: excess(current, old), resolved: excess(old, current) },
  };
}
