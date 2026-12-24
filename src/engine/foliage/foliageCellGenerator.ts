// Ported from Forge WebGL src/scene/foliageCellGenerator.ts @ forge-webgl-final (04b5fb23); same-thread generator only (the worker one is phase 5c F2, outside src/engine).
import type { TerrainQueryDef } from "../terrain/terrainHeightQuery.ts";
import { coastBandNear } from "../terrain/coastSampler.ts";
import { formationBounds, type GeologyFormation, type TerrainGeology } from "../terrain/terrainGeology.ts";
import type { TerrainSpline, TerrainTileData, WorldTerrainDef } from "../terrain/terrainTypes.ts";
import type { GeneratedGround } from "../terrain/generatedGround.ts";
import type { FoliageClearing } from "./foliageClearing.ts";
import type { FoliageTypeParams } from "./foliageTypeParams.ts";
import {
  FoliageTerrainStore, foliageAnchorReach, foliageClearSplines, type FoliageBlockRequest, type FoliageCellRequest, type FoliageGlobalMap, type FoliageRuleParams,
  type FoliageWaterSource, type GeneratedFoliageBlock, type GeneratedFoliageCell,
} from "./proceduralFoliage.ts";

/** A terrain the generator knows by id. */
export type FoliageGeneratorTerrainDef = TerrainQueryDef & {
  readonly layers: readonly { readonly id: string }[];
  readonly geology?: TerrainGeology;
  readonly splines?: readonly TerrainSpline[];
  readonly generatedGround?: { def: WorldTerrainDef; ground: GeneratedGround };
};

/** Only the grid, layer ids and world-space clearing splines are shared by all jobs. */
export function foliageGeneratorTerrain(def: FoliageGeneratorTerrainDef): FoliageGeneratorTerrainDef {
  const { tileQuads, spacing, tilesX, tilesZ, origin, layers } = def;
  const splines = foliageClearSplines(def);
  return {
    tileQuads, spacing, tilesX, tilesZ, origin: [...origin], layers: layers.map(({ id }) => ({ id })),
    ...(splines.length ? { splines } : {}),
    ...(def.generatedGround ? { generatedGround: def.generatedGround } : {}),
  };
}

// Formation lists belong to a terrain version. Keep the original order and
// precision, and apply the current world offset at query time.
const footprintBounds = new WeakMap<GeologyFormation[], Float64Array>();

function formationsIn(boxes: GeologyFormation[], ox: number, oz: number, x0: number, z0: number, x1: number, z1: number) {
  let bounds = footprintBounds.get(boxes);
  if (!bounds || bounds.length !== boxes.length * 4) {
    bounds = new Float64Array(boxes.length * 4);
    for (let i = 0; i < boxes.length; i++) {
      const { min, max } = formationBounds(boxes[i]!);
      bounds.set(min, 4 * i);
      bounds.set(max, 4 * i + 2);
    }
    footprintBounds.set(boxes, bounds);
  }
  const hits: GeologyFormation[] = [];
  for (let i = 0; i < bounds.length; i += 4) {
    if (bounds[i]! + ox <= x1 && bounds[i + 2]! + ox >= x0 &&
        bounds[i + 1]! + oz <= z1 && bounds[i + 3]! + oz >= z0) hits.push(boxes[i / 4]!);
  }
  return hits;
}

/** Send only the footprints a cell or block job can sample, including its anchor search. */
export function foliageFormationRegion(
  geology: TerrainGeology | undefined, rule: FoliageRuleParams, x: number, z: number, span: number,
): Pick<FoliageCellRequest, "formationGeology"> {
  if (!geology?.formations?.length && !geology?.coast) return {};
  const [ox, oz] = geology.offset ?? [0, 0];
  const { around, clear = [] } = rule;
  const reach = Math.max(0, ...(around?.anchors ?? []).map(({ type }) => foliageAnchorReach(around!, type)),
    ...clear.map(({ type }) => foliageAnchorReach({ anchors: clear, inner: 0, outer: 0 }, type)));
  const formations = geology.formations
    ? formationsIn(geology.formations, ox, oz, x - reach, z - reach, x + span + reach, z + span + reach) : [];
  const { offset } = geology;
  const coast = geology.coast && coastBandNear(geology.coast, x + span / 2 - ox, z + span / 2 - oz, span / 2 + reach)
    ? geology.coast : undefined;
  return formations.length || coast ? { formationGeology: {
    formations, ...(coast ? { coast } : {}), ...(offset ? { offset } : {}),
  } } : {};
}

/** One cell generated from the terrain's resident tiles. */
export interface FoliageCellJob {
  terrainId: string;
  rule: FoliageRuleParams;
  type: FoliageTypeParams;
  request: FoliageCellRequest;
}

/** One far billboard block over the terrain's global map and its mirrored tiles (foliageFarHost.ts). */
export interface FoliageBlockJob {
  terrainId: string;
  rule: FoliageRuleParams;
  type: FoliageTypeParams;
  request: FoliageBlockRequest;
}

export interface FoliageCellGenerator {
  /** Registers or replaces a terrain's definition and clears its tiles. */
  setTerrain(id: string, def: FoliageGeneratorTerrainDef): void;
  /** Copies a tile and its arrays. */
  setTile(id: string, tile: TerrainTileData): void;
  removeTile(id: string, x: number, z: number): void;
  removeTerrain(id: string): void;
  /** Sets the terrain's global map (far blocks); the terrain must be known. */
  setGlobal(id: string, global: FoliageGlobalMap | null): void;
  /** Sets or (null) removes a water body's data (ecosystem rules read it by body id). */
  setWater(body: string, field: FoliageWaterSource | null): void;
  /** Sets or (null) removes what stands beside a water body already (foliageObstacles.ts). */
  setObstacles(body: string, obstacles: Float32Array | null): void;
  /** Replaces the ground no plant stands on (foliageClearing.ts), on every terrain. */
  setClearings(clearings: readonly FoliageClearing[]): void;
  /** Rejects when the terrain is unknown or the generator was disposed. */
  generate(job: FoliageCellJob): Promise<GeneratedFoliageCell>;
  /** Rejects when the terrain is unknown, has no global map, or the generator was disposed. */
  generateBlock(job: FoliageBlockJob): Promise<GeneratedFoliageBlock>;
  dispose(): void;
}

export class LocalFoliageCellGenerator implements FoliageCellGenerator {
  private readonly store = new FoliageTerrainStore();
  private disposed = false;

  setTerrain(id: string, def: FoliageGeneratorTerrainDef): void {
    if (!this.disposed) this.store.setTerrain(id, def);
  }

  setTile(id: string, tile: TerrainTileData): void {
    if (!this.disposed) this.store.setTile(id, tile);
  }

  removeTile(id: string, x: number, z: number): void {
    if (!this.disposed) this.store.removeTile(id, x, z);
  }

  removeTerrain(id: string): void {
    if (!this.disposed) this.store.removeTerrain(id);
  }

  setGlobal(id: string, global: FoliageGlobalMap | null): void {
    if (!this.disposed) this.store.setGlobal(id, global);
  }

  setWater(body: string, field: FoliageWaterSource | null): void {
    if (!this.disposed) this.store.setWater(body, field);
  }

  setObstacles(body: string, obstacles: Float32Array | null): void {
    if (!this.disposed) this.store.setObstacles(body, obstacles);
  }

  setClearings(clearings: readonly FoliageClearing[]): void {
    if (!this.disposed) this.store.setClearings(clearings);
  }

  async generate(job: FoliageCellJob): Promise<GeneratedFoliageCell> {
    if (this.disposed) throw new Error("Foliage cell generator disposed");
    return this.store.generate(job.terrainId, job.rule, job.type, job.request);
  }

  async generateBlock(job: FoliageBlockJob): Promise<GeneratedFoliageBlock> {
    if (this.disposed) throw new Error("Foliage cell generator disposed");
    return this.store.generateBlock(job.terrainId, job.rule, job.type, job.request);
  }

  dispose(): void {
    this.disposed = true;
    this.store.clear();
  }
}
