// Ported from Forge WebGL src/scene/proceduralFoliageRing.ts @ forge-webgl-final (04b5fb23); the model ring only — far billboards and far tint are phase 5c F3; drawing goes through a sink instead of Forge's FoliageRenderBinding.
import type { TerrainTileLookup } from "../terrain/terrainHeightQuery.ts";
import { changedLockArea } from "../water/ecosystem/riverLocks.ts";
import { tileKey, type TerrainTileData } from "../terrain/terrainTypes.ts";
import { FOLIAGE_FULL_BANDS, foliageRingRadius, planFoliageRing, type FoliageRingBounds, type FoliageRingCell } from "../world/foliageRing.ts";
import { foliageFormationRegion, foliageGeneratorTerrain, type FoliageCellGenerator, type FoliageGeneratorTerrainDef } from "./foliageCellGenerator.ts";
import type { FoliageTypeParams } from "./foliageTypeParams.ts";
import { foliageRuleBounds, foliageRuleCellSize } from "./foliageRuleCells.ts";
import type { FoliageRuleParams } from "./proceduralFoliage.ts";

export interface FoliageRingTerrain {
  readonly id: string;
  readonly def: FoliageGeneratorTerrainDef;
  /** Resident tiles (live for a streamed terrain). */
  readonly tiles: TerrainTileLookup;
  /** Tile slots that exist ("x_z"); others are holes, never waited for. Null: every slot. */
  readonly existingTiles: ReadonlySet<string> | null;
}

export interface FoliageRingRule {
  /** The rule's stable id (`forge.landscapeFoliage` rule `id`). */
  readonly id: string;
  /** The `forge.foliageType` GUID the sink draws with. */
  readonly typeId: string;
  readonly rule: FoliageRuleParams;
  readonly type: FoliageTypeParams;
  /** The type's authored cull distances, metres (0 = never culls), or the stand's reach. */
  readonly cullStart: number;
  readonly cullEnd: number;
  /** A stand with a reach of its own: neither the distance bands nor the quality's foliage density thin it. */
  readonly full?: boolean;
  /** The only ground the rule can grow on (a lake's field): cells past it are never planned. Absent: the whole terrain. */
  readonly area?: FoliageRingBounds;
  /** Inside `area`, the cells it can grow in (a river's habitat): the others are never asked for. Absent: every cell. */
  readonly touches?: FoliageTouches;
  readonly terrain: FoliageRingTerrain;
}

export interface FoliageRingSink {
  /** Replaces what `owner` draws (count instances, 16 column-major floats each); returns the count drawn. */
  set(owner: string, typeId: string, matrices: Float32Array, count: number): number;
  remove(owner: string): void;
}

export interface FoliageRingOptions {
  readonly rules: readonly FoliageRingRule[];
  readonly sink: FoliageRingSink;
  readonly generator: FoliageCellGenerator;
  /** Jobs in flight at once (default 8). */
  readonly maxInFlight?: number;
  /** Defaults to console.warn. */
  readonly warn?: (message: string) => void;
}

export interface FoliageRingSnapshot {
  cells: number;
  instances: number;
  pending: number;
}

/** One rule's cells in the ring (measurements). */
export interface FoliageRingLayer {
  readonly id: string;
  readonly typeId: string;
  readonly cellSize: number;
  readonly cells: number;
  /** Built cells that hold nothing. */
  readonly empty: number;
  readonly instances: number;
  readonly pending: number;
  readonly queued: number;
}

interface PendingCell {
  keep: number;
  token: number;
}

interface ReadyCell {
  state: RuleState;
  key: string;
  keep: number;
  token: number;
  matrices: Float32Array;
  count: number;
}

interface RuleState {
  source: FoliageRingRule;
  /** Ring cell size, metres; fixed per rule for the ring's life. */
  cellSize: number;
  bounds: FoliageRingBounds;
  built: Map<string, { keep: number; count: number }>;
  pending: Map<string, PendingCell>;
  warnedCap: boolean;
}

export function foliageRingOwner(ruleId: string, cellKey: string): string {
  return `ring:${ruleId}:${cellKey}`;
}

export type FoliageTouches = (minX: number, minZ: number, maxX: number, maxZ: number) => boolean;

export function invalidateFoliageCells(
  built: ReadonlyMap<string, { keep: number }>, pending: Map<string, PendingCell>, size: number, touches: FoliageTouches,
): number {
  const before = pending.size;
  // A rebuild can be both drawn and pending. Dropping its token also rejects queued answers.
  for (const key of new Set([...built.keys(), ...pending.keys()])) {
    const [x, z] = key.split("_").map(Number) as [number, number];
    if (!touches(x * size, z * size, (x + 1) * size, (z + 1) * size)) continue;
    const entry = built.get(key);
    if (entry) entry.keep = Number.NaN;
    pending.delete(key);
  }
  return before - pending.size;
}

export function sameFoliageRingRule(a: FoliageRingRule, b: FoliageRingRule, invalidate?: (touches: FoliageTouches) => void): boolean {
  const local = invalidate && (a.rule.riverLocks || b.rule.riverLocks);
  const omit = local ? (key: string, value: unknown) => key === "riverLocks" ? undefined : value : undefined;
  const same = a.typeId === b.typeId && a.terrain.id === b.terrain.id
    && a.cullStart === b.cullStart && a.cullEnd === b.cullEnd && a.full === b.full
    && JSON.stringify(a.rule, omit) === JSON.stringify(b.rule, omit) && JSON.stringify(a.type) === JSON.stringify(b.type)
    && JSON.stringify(a.area) === JSON.stringify(b.area);
  if (same && local) invalidate(changedLockArea(a.rule, b.rule, b.type));
  return same;
}

export class FoliageRing {
  private readonly options: FoliageRingOptions;
  private rules: RuleState[] = [];
  private readonly terrains = new Map<string, FoliageRingTerrain>();
  /** Per terrain: the tile objects the generator holds a copy of. */
  private readonly synced = new Map<string, Map<string, TerrainTileData>>();
  private readonly ready: ReadyCell[] = [];
  private readonly inFlight = new Set<Promise<void>>();
  /** The last plan's cells not asked for yet, in plan order (rule by rule, nearest first). */
  private queue: { rule: number; cell: FoliageRingCell }[] = [];
  /** Cells the last pump passed over because their tiles were not resident yet. */
  private waiting = 0;
  private readonly warn: (message: string) => void;
  private nextToken = 1;
  private disposed = false;

  constructor(options: FoliageRingOptions) {
    this.options = options;
    this.warn = options.warn ?? console.warn;
    this.setRules(options.rules);
  }

  /** Preserve cells and pending jobs on the same terrain versions. The next update replans the queue. */
  setRules(rules: readonly FoliageRingRule[]): void {
    if (this.disposed) return;
    const previous = new Map(this.rules.map((state) => [state.source.id, state]));
    for (const { terrain } of rules) {
      if (this.terrains.has(terrain.id)) continue;
      this.terrains.set(terrain.id, terrain);
      this.synced.set(terrain.id, new Map());
      this.options.generator.setTerrain(terrain.id, foliageGeneratorTerrain(terrain.def));
    }
    this.rules = rules.map((source) => {
      const state = previous.get(source.id);
      if (state && sameFoliageRingRule(state.source, source, touches =>
        invalidateFoliageCells(state.built, state.pending, state.cellSize, touches))) {
        state.source = source;
        previous.delete(source.id);
        return state;
      }
      return {
        source,
        cellSize: foliageRuleCellSize(source.rule, source.cullEnd, source.full),
        bounds: terrainBounds(this.terrains.get(source.terrain.id)!.def),
        built: new Map(), pending: new Map(), warnedCap: false,
      };
    });
    for (const state of previous.values()) this.clearRule(state);
    this.queue = [];
    this.waiting = 0;
  }

  /**
   * Plans the rings (when `replan`), requests queued cells while fewer than `maxInFlight` are in flight and
   * builds `budget` finished ones, then more while `more` says so (the caller's time budget: a slow frame
   * must not slow the ring down to a few cells a second, and cells built in one frame grow a batch once
   * instead of once a frame). Planning every rule is the costly part: a caller skips it while the camera
   * stands still, and the queue keeps feeding the generator in between.
   */
  update(center: readonly [number, number], cullScale: number, density: number, budget = 1, more?: () => boolean, replan = true): void {
    if (this.disposed) return;
    this.syncTiles();
    if (replan) this.plan(center, cullScale, density);
    this.pump(this.options.maxInFlight ?? 8);
    this.apply(budget, more);
  }

  /** Cells left to request, including any waiting for terrain, even between groups of worker jobs. */
  get queued(): number {
    return this.queue.length;
  }

  /** Cells asked for and not built yet. */
  get pending(): number {
    let pending = 0;
    for (const state of this.rules) pending += state.pending.size;
    return pending;
  }

  /** Cells of the last plan still waiting for their tiles: planning again picks them up once the tiles are in. */
  get waitingForTiles(): number {
    return this.waiting;
  }

  /**
   * How far from the camera the rings read terrain tiles, metres: the widest ring, its outermost cell whole,
   * with the margin `cellTilesReady` asks for. A cell past the resident tiles is never built.
   */
  tileReach(cullScale: number): number {
    let reach = 0;
    for (const { source, cellSize, bounds } of this.rules) {
      const { radius } = foliageRingRadius(source.cullEnd, cullScale, bounds);
      const { spacing } = this.terrains.get(source.terrain.id)!.def;
      reach = Math.max(reach, radius + (cellSize + 2 * spacing) * Math.SQRT2);
    }
    return reach;
  }

  /** Generates and builds every cell in range with resident tiles at once. */
  async prepare(center: readonly [number, number], cullScale: number, density: number): Promise<void> {
    if (this.disposed) return;
    this.syncTiles();
    this.plan(center, cullScale, density);
    this.pump(Infinity);
    while (this.inFlight.size > 0) await Promise.all([...this.inFlight]);
    if (!this.disposed) this.apply(Infinity);
  }

  /** Mirrors a changed terrain again, keeping the old batches until replaced. */
  replaceTerrain(terrain: FoliageRingTerrain): void {
    if (this.disposed || !this.terrains.has(terrain.id)) return;
    this.terrains.set(terrain.id, terrain);
    this.synced.set(terrain.id, new Map());
    this.options.generator.setTerrain(terrain.id, foliageGeneratorTerrain(terrain.def));
    for (const state of this.rules) {
      if (state.source.terrain.id !== terrain.id) continue;
      state.bounds = terrainBounds(terrain.def);
      // NaN matches no keep fraction, so the planner rebuilds every built cell.
      for (const entry of state.built.values()) entry.keep = Number.NaN;
      // In-flight answers read the old tiles; their tokens no longer match.
      state.pending.clear();
    }
    this.queue = [];
  }

  /** The ground changed only where `touches` says: those cells grow again, their instances stay until replaced. */
  invalidate(touches: FoliageTouches): void {
    if (this.disposed) return;
    for (const state of this.rules) invalidateFoliageCells(state.built, state.pending, state.cellSize, touches);
    this.queue = [];
    this.waiting = 0;
  }

  snapshot(): FoliageRingSnapshot {
    let cells = 0;
    let instances = 0;
    let pending = 0;
    for (const state of this.rules) {
      cells += state.built.size;
      pending += state.pending.size;
      for (const { count } of state.built.values()) instances += count;
    }
    return { cells, instances, pending };
  }

  /** {@link snapshot} by rule, with the empty and the queued cells. */
  layers(): FoliageRingLayer[] {
    const queued = new Array<number>(this.rules.length).fill(0);
    for (const { rule } of this.queue) queued[rule]! += 1;
    return this.rules.map(({ source, cellSize, built, pending }, index) => {
      let empty = 0, instances = 0;
      for (const { count } of built.values()) { instances += count; if (count === 0) empty += 1; }
      return { id: source.id, typeId: source.typeId, cellSize, cells: built.size, empty, instances, pending: pending.size, queued: queued[index]! };
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const state of this.rules) this.clearRule(state);
    this.ready.length = 0;
    this.queue = [];
    for (const id of this.terrains.keys()) this.options.generator.removeTerrain(id);
  }

  private clearRule(state: RuleState): void {
    for (const key of state.built.keys()) this.options.sink.remove(foliageRingOwner(state.source.id, key));
    state.built.clear();
    state.pending.clear();
  }

  private plan(center: readonly [number, number], cullScale: number, density: number): void {
    const queue: { rule: number; cell: FoliageRingCell }[] = [];
    for (const [index, state] of this.rules.entries()) {
      const { id, typeId, cullEnd } = state.source;
      const { radius, capped } = foliageRingRadius(cullEnd, cullScale, state.bounds);
      if (capped && !state.warnedCap) {
        state.warnedCap = true;
        this.warn(`[foliage] rule ${id}: "${typeId}" never culls; its ring is capped at ${radius} m on this terrain. Set a cull distance.`);
      }
      const known = new Map<string, number>();
      for (const [key, { keep }] of state.built) known.set(key, keep);
      for (const [key, { keep }] of state.pending) known.set(key, keep);
      const plan = planFoliageRing({
        center, radius, density: state.source.rule.fixed || (state.source.full && density > 0) ? 1 : density, bounds: foliageRuleBounds(state.bounds, state.source.area), built: known, cellSize: state.cellSize,
        ...(state.source.full ? { bands: FOLIAGE_FULL_BANDS } : {}), ...(state.source.touches ? { touches: state.source.touches } : {}),
      });
      for (const key of plan.unload) {
        state.pending.delete(key);
        if (state.built.delete(key)) this.options.sink.remove(foliageRingOwner(id, key));
      }
      for (const cell of plan.build) queue.push({ rule: index, cell });
    }
    this.queue = queue;
  }

  /** Asks the generator for queued cells while fewer than `maxInFlight` jobs are in flight. */
  private pump(maxInFlight: number): void {
    let waiting = 0;
    let next = 0;
    const kept: { rule: number; cell: FoliageRingCell }[] = [];
    for (; next < this.queue.length && this.inFlight.size < maxInFlight; next += 1) {
      const entry = this.queue[next]!;
      const state = this.rules[entry.rule]!;
      const { cell } = entry;
      // Asked for (or rebuilt at this keep) since the plan: nothing to do.
      if (state.pending.get(cell.key)?.keep === cell.keepFraction) continue;
      const terrain = this.terrains.get(state.source.terrain.id)!;
      if (!this.cellTilesReady(terrain, cell.cellX, cell.cellZ, state.cellSize)) { waiting += 1; kept.push(entry); continue; }
      this.request(state, terrain, cell);
    }
    this.queue = kept.concat(this.queue.slice(next));
    this.waiting = waiting;
  }

  private request(state: RuleState, terrain: FoliageRingTerrain, cell: FoliageRingCell): void {
    const { id, rule, type } = state.source;
    const token = this.nextToken++;
    state.pending.set(cell.key, { keep: cell.keepFraction, token });
    const job = this.options.generator.generate({
      terrainId: terrain.id,
      rule,
      type,
      request: { cellX: cell.cellX, cellZ: cell.cellZ, cellSize: state.cellSize, keepFraction: cell.keepFraction,
        ...foliageFormationRegion(terrain.def.geology, rule, cell.cellX * state.cellSize, cell.cellZ * state.cellSize, state.cellSize) },
    }).then(
      ({ count, matrices }) => {
        if (this.disposed || state.pending.get(cell.key)?.token !== token) return;
        this.ready.push({ state, key: cell.key, keep: cell.keepFraction, token, matrices, count });
      },
      (error: unknown) => {
        if (this.disposed || state.pending.get(cell.key)?.token !== token) return;
        this.warn(`[foliage] rule ${id} cell ${cell.key}: ${error instanceof Error ? error.message : String(error)}`);
        // Built empty, so a failing cell is not retried every frame.
        this.ready.push({ state, key: cell.key, keep: cell.keepFraction, token, matrices: new Float32Array(0), count: 0 });
      },
    ).finally(() => this.inFlight.delete(job));
    this.inFlight.add(job);
  }

  private apply(budget: number, more?: () => boolean): void {
    let applied = 0;
    while (this.ready.length > 0 && (applied < budget || (more?.() ?? false))) {
      const result = this.ready.shift()!;
      const { state } = result;
      // Unloaded or re-requested since: drop this answer.
      if (state.pending.get(result.key)?.token !== result.token) continue;
      state.pending.delete(result.key);
      const count = this.options.sink.set(
        foliageRingOwner(state.source.id, result.key), state.source.typeId, result.matrices, result.count);
      state.built.set(result.key, { keep: result.keep, count });
      applied += 1;
    }
  }

  /** Forgets mirrored tiles that streamed out or were replaced. */
  private syncTiles(): void {
    for (const [id, synced] of this.synced) {
      const terrain = this.terrains.get(id)!;
      for (const [key, tile] of synced) {
        if (terrain.tiles.tile(tile.x, tile.z) === tile) continue;
        synced.delete(key);
        this.options.generator.removeTile(id, tile.x, tile.z);
      }
    }
  }

  /** True once every existing tile under the cell (plus a two-vertex margin for normals) is mirrored. */
  private cellTilesReady(terrain: FoliageRingTerrain, cellX: number, cellZ: number, cellSize: number): boolean {
    const { def } = terrain;
    const tileSize = def.tileQuads * def.spacing;
    const margin = 2 * def.spacing;
    const range = (min: number, max: number, origin: number, tiles: number) => [
      Math.max(0, Math.floor((min - margin - origin) / tileSize)),
      Math.min(tiles - 1, Math.floor((max + margin - origin) / tileSize)),
    ] as const;
    const [x0, x1] = range(cellX * cellSize, (cellX + 1) * cellSize, def.origin[0], def.tilesX);
    const [z0, z1] = range(cellZ * cellSize, (cellZ + 1) * cellSize, def.origin[2], def.tilesZ);
    const synced = this.synced.get(terrain.id)!;
    for (let z = z0; z <= z1; z += 1) {
      for (let x = x0; x <= x1; x += 1) {
        const key = tileKey(x, z);
        if (terrain.existingTiles && !terrain.existingTiles.has(key)) continue;
        const tile = terrain.tiles.tile(x, z);
        if (!tile) return false;
        if (synced.get(key) !== tile) {
          this.options.generator.setTile(terrain.id, tile);
          synced.set(key, tile);
        }
      }
    }
    return true;
  }
}

function terrainBounds(def: FoliageGeneratorTerrainDef): FoliageRingBounds {
  return {
    minX: def.origin[0],
    maxX: def.origin[0] + def.tilesX * def.tileQuads * def.spacing,
    minZ: def.origin[2],
    maxZ: def.origin[2] + def.tilesZ * def.tileQuads * def.spacing,
  };
}
