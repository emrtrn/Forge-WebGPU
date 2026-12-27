import type { ActorId } from "../../core/index.ts";
import { foliageTypeParamsOf } from "../../engine/foliage/foliageAsset.ts";
import { foliageGeneratorTerrain } from "../../engine/foliage/foliageCellGenerator.ts";
import type { FoliageClearing } from "../../engine/foliage/foliageClearing.ts";
import type { FoliageFar } from "../../engine/foliage/foliageFarHost.ts";
import type { FoliageRing } from "../../engine/foliage/foliageRingHost.ts";
import { FoliageTerrainStore, type FoliageWaterSource } from "../../engine/foliage/proceduralFoliage.ts";
import { terrainWorldBounds, type TerrainTileData } from "../../engine/terrain/terrainTypes.ts";
import { plantingTiles } from "../../engine/water/ecosystem/plantingTiles.ts";
import { riverReportSteps, type RiverReport, type RiverReportInput } from "../../engine/water/ecosystem/riverReport.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import type { FoliageBatches } from "../../render/foliage/foliageBatches.ts";
import type { GpuDrivenBatches } from "../../render/gpu/gpuDriven.ts";
import type { TerrainSurface } from "../../render/sync/terrainSurfaces.ts";
import type { FoliageTypeData } from "./schema.ts";
import { isRiverWater, type compileWaterRules, type WaterEcosystemData, type WaterEcosystemKind } from "./waterEcosystems.ts";

type Surface = Pick<TerrainSurface, "def" | "tiles" | "generatedGround">;
interface Placement {
  eco?: {
    data: WaterEcosystemData;
    kind: Pick<WaterEcosystemKind, "shape">;
    compiled: ReturnType<typeof compileWaterRules> | null;
    profile: unknown;
    loading: symbol | null;
    rulesChanged: boolean;
    waterVersion: number;
  };
  types: ReadonlyMap<string, { data: FoliageTypeData } | null> | null;
  surface: Surface | null;
  ring: Pick<FoliageRing, "pending" | "queued"> | null;
  ringDraws?: ReadonlyMap<string, unknown>;
  far: Pick<FoliageFar, "snapshot" | "pending"> | null;
  filling: boolean;
  busy: unknown;
}

export interface RiverCountSource {
  placed: ReadonlyMap<ActorId, Placement>;
  waters: ReadonlyMap<ActorId, FoliageWaterSource>;
  obstacleSets: ReadonlyMap<ActorId, Float32Array>;
  clearings(): readonly FoliageClearing[];
  revision(terrain: ActorId): number | undefined;
  readTiles(terrain: ActorId, surface: Surface, keys: Set<string>, signal: AbortSignal, check: () => void): Promise<Map<string, TerrainTileData>>;
  batches: Pick<FoliageBatches, "visitOwners" | "batches"> | null;
  farBatches: FoliageBatches["batches"] | undefined;
  readMainCount: GpuDrivenBatches["readMainCount"];
}

export type RiverCount = { reason: string } | {
  estimate: RiverReport;
  generated: {
    instances: number;
    cells: number;
    layers: Map<string, number>;
    far: { instances: number; blocks: number } | null;
  };
  drawn: { instances: number; sharedTypes: number };
  current(): boolean;
};

// A cached report shouldn't keep a replaced river's placement inputs alive.
function freshness(source: RiverCountSource, actor: ActorId, terrain: ActorId, entry: Placement) {
  const version = entry.eco!.waterVersion, revision = source.revision(terrain);
  const inputs = new WeakSet<object>([entry.eco!.compiled!, entry.ring!, entry.surface!, source.waters.get(actor)!, source.clearings()]);
  const obstacles = source.obstacleSets.get(actor);
  if (obstacles) inputs.add(obstacles);
  const hadObstacles = !!obstacles;
  return () => {
    const live = source.placed.get(actor), eco = live?.eco;
    const water = source.waters.get(actor), set = source.obstacleSets.get(actor);
    return !!eco?.compiled && !eco.loading && !eco.rulesChanged && inputs.has(eco.compiled)
      && !!live?.ring && inputs.has(live.ring) && !!live.surface && inputs.has(live.surface)
      && eco.kind.shape(actor)?.version === version && !!water && inputs.has(water)
      && source.revision(terrain) === revision && inputs.has(source.clearings())
      && (set ? inputs.has(set) : !hadObstacles);
  };
}

export async function countRiver(source: RiverCountSource, actor: ActorId, signal: AbortSignal,
  value?: Readonly<Record<string, unknown>>): Promise<RiverCount> {
  signal.throwIfAborted();
  const { batches, readMainCount } = source;
  const entry = source.placed.get(actor), eco = entry?.eco, data = eco?.data;
  if (!entry || !eco || !data || !("locks" in data)) return { reason: "Etkin bir nehir profili veya kilit bulunamadı." };
  const { types, surface, ring, far } = entry, { compiled } = eco;
  if (!types || !compiled || eco.loading || (value && Object.entries(data).some(([k, v]) => JSON.stringify(value[k]) !== JSON.stringify(v)))) {
    return { reason: "Yerleşim kuralları yükleniyor." };
  }
  const water = source.waters.get(actor), shape = eco.kind.shape(actor);
  if (!shape || !water || !isRiverWater(water) || !water.patches.size || shape.version !== eco.waterVersion) {
    return { reason: "Nehrin su yüzeyi hazır değil." };
  }
  const building = () => !ring || eco.rulesChanged || entry.filling || entry.busy || ring.pending || ring.queued || far?.pending;
  const busy = "Kamera çevresindeki hücreler hazırlanıyor.";
  if (!surface || building()) return { reason: busy };
  if (!batches?.visitOwners || !readMainCount) return { reason: "Ana görünüm hazır değil." };

  const terrain = shape.terrain, current = freshness(source, actor, terrain, entry);
  const check = () => {
    signal.throwIfAborted();
    if (!current()) throw new DOMException("Nehir değişti, sayım durduruldu.", "AbortError");
  };
  const { rules } = compiled, skipped = [...compiled.skipped];
  if (!eco.profile) skipped.push({ layer: "profile", reason: data.profile ? "missing profile" : "no profile selected" });
  const params = new Map<string, NonNullable<ReturnType<RiverReportInput["typeOf"]>>>();
  const layers = new Map<string, number>(), prefix = actor + "/ring:";
  const owners = new Map<string, string>();
  // The ring knows the actual per-river hooks, including stream height variants.
  const drawIds = new Set(entry.ringDraws?.keys());
  for (const { id, layer, foliageType, rule } of rules) {
    if (!entry.ringDraws) drawIds.add(rule.water?.anchor === "surface" ? foliageType + "#floating@" + actor : foliageType);
    layers.set(layer, 0);
    owners.set(prefix + id, layer);
    const type = types.get(foliageType)?.data;
    if (!type) skipped.push({ layer, reason: "missing foliage type or model" });
    else if (!params.has(foliageType)) params.set(foliageType, { ...foliageTypeParamsOf(type), cullEnd: type.cullEnd, collision: type.collision });
  }
  const typeOf = (id: string) => params.get(id) ?? null;
  const { def } = surface, terrainId = terrain + "#" + actor;
  // A plain task between slices: scheduler.yield's continuations run ahead of the frame and hold it back.
  const work = new CooperativeWork({ signal, budgetMs: 8, onSlice: check, yieldTask: () => new Promise(resolve => setTimeout(resolve, 0)) });
  const tiles = await source.readTiles(terrain, surface, plantingTiles(def, { water, rules, typeOf }), signal, check);
  check();
  const ground = surface.generatedGround(), store = new FoliageTerrainStore();
  const estimate = await work.run("river placement", (function* () {
    store.setTerrain(terrainId, foliageGeneratorTerrain(ground ? { ...def, generatedGround: { def, ground } } : def));
    store.setWater(actor, water);
    store.setObstacles(actor, source.obstacleSets.get(actor) ?? null);
    store.setClearings(source.clearings());
    for (const tile of tiles.values()) { store.setTile(terrainId, tile); yield; }
    return yield* riverReportSteps({
      river: actor, seed: data.seed, rules, spans: rules[0]?.rule.water?.reach?.spans ?? [], blend: data.reachBlend,
      water, store, terrainId, bounds: terrainWorldBounds(def), geology: def.geology, typeOf, skipped,
      reachProblems: compiled.problems ?? [], lockProblems: compiled.lockProblems ?? [],
    });
  })());
  check();
  if (building()) return { reason: busy };
  // Snapshot owners and issue every readback together so all counts refer to one frame.
  const shared = new Set<string>();
  for (const [other, placement] of source.placed) {
    if (other !== actor) for (const id of placement.ringDraws?.keys() ?? []) if (drawIds.has(id)) shared.add(id);
  }
  let cells = 0, instances = 0;
  batches.visitOwners("", (owner, type, matrices) => {
    if (!owner.startsWith(prefix)) {
      if (drawIds.has(type.id)) shared.add(type.id); // Includes painted foliage.
      return;
    }
    const layer = owners.get(owner.slice(0, owner.lastIndexOf(":")));
    if (layer === undefined || !matrices.length) return;
    const count = matrices.length / 16;
    cells++;
    instances += count;
    layers.set(layer, layers.get(layer)! + count);
  });
  const distant = far?.snapshot();
  const generated = { instances, cells, layers, far: distant ? { blocks: distant.blocks, instances: distant.instances } : null };
  const reads = [...batches.batches, ...(source.farBatches ?? [])]
    .filter(batch => drawIds.has(batch.name.slice(batch.name.indexOf("/") + 1)))
    .map(batch => readMainCount(batch));
  const drawn = (await Promise.all(reads)).reduce((sum, count) => sum + count, 0);
  check();
  return { estimate, generated, drawn: { instances: drawn, sharedTypes: shared.size }, current };
}
