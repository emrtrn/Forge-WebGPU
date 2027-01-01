// Ported from Forge WebGL engine/scene/proceduralFoliage.ts @ forge-webgl-final (04b5fb23); generation-only boundary.
/** Deterministic, render-agnostic foliage generation over resident ground surfaces. */
import {
  terrainHeightAt, terrainSmoothNormalAt, terrainLayerWeightsAt, TerrainTileMap,
  type TerrainQueryDef, type TerrainTileLookup,
} from "../terrain/terrainHeightQuery.ts";
import type { TerrainSpline, TerrainTileData, WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { terrainSplineToWorld } from "../terrain/terrainSplineData.ts";
import { generatedRegions } from "../terrain/generatedGround.ts";
import { groundAreaClearance } from "../terrain/groundAreas.ts";
import { splineDecks } from "../terrain/roadGround.ts";
import { roadStructureFootprints } from "../terrain/roadStructureClearance.ts";
import { hasRoadStructures } from "../terrain/roadStructureLines.ts";
import { roadCoreExclusion } from "../terrain/roadRegions.ts";
import { createSurfaceQuery, type SurfaceRegion } from "../terrain/surfaceRegions.ts";
import type { FoliageGeneratorTerrainDef } from "./foliageCellGenerator.ts";
import { resolveLandscapeSplineMeshChains, splineToPolyline } from "../terrain/landscape.ts";
import { roundedRoadChain } from "../terrain/roadCentreline.ts";
import { createFormationSampler, type TerrainGeology } from "../terrain/terrainGeology.ts";
import { createCoastSampler } from "../terrain/coastSampler.ts";
import { terrainMaskAt, terrainMaskBand } from "../terrain/terrainMask.ts";
import type { FoliageReject, FoliageTrace } from "./foliageTrace.ts";
import type { FoliageTypeParams } from "./foliageTypeParams.ts";
import type { TerrainMaskBands } from "../terrain/terrainMask.ts";
import type { TerrainGlobalMap } from "../terrain/terrainGlobalMap.ts";
import { foliageCellSeed } from "./foliageHash.ts";
import { foliageClearingQuery, type FoliageClearing } from "./foliageClearing.ts";
import { foliageObstacleQuery } from "./foliageObstacles.ts";
import { forEachBridgeSpan, hasBridgeSpan, riverCrossings } from "./riverCrossings.ts";
import { makeFoliageRng, passesFoliageFilters, surfaceSlopeDegrees } from "./foliageRoll.ts";
import { forEachStandSlot, type FoliageStandParams } from "./foliageStand.ts";
import { createFoliageClusterField, foliageClusterBoost, forEachFoliageClusterCentre, type FoliageClusterCentre, type FoliageClusterParams } from "./foliageCluster.ts";
import type { Vec3 } from "../../core/schema/fields.ts";
import { sampleLakeWaterField, type LakeWaterField } from "../water/ecosystem/lakeWaterField.ts";
import { riverPlacementSample, riverSetBounds, riverSetTouches, riverWetAt, type RiverHabitatSet } from "../water/ecosystem/riverHabitatSet.ts";
import { ownsRiverPoint, reachTouches, type RiverReachBand, type RiverReachSample } from "../water/ecosystem/riverReaches.ts";
import { lockedCell, riverAnchorReplay, withoutLockedSlots, type ActiveLock, type RiverLockContext } from "../water/ecosystem/riverLocks.ts";
import { applyLakePlacementMask, type LakePlacementMask } from "../water/ecosystem/lakeBrushMask.ts";
import type { LakeBand } from "../water/ecosystem/lakeZones.ts";
import type { RiverCover } from "../water/ecosystem/riverSurfaceCover.ts";
import { applyRiverCover, riverFloatAnchor, type RiverSurfaceAnchor } from "../water/ecosystem/riverFloating.ts";
import { foliageSeatDrop, foliageYaw, UP, writeMatrix } from "./foliagePlacement.ts";
import { foliageContactReach, nearestOnTrunk, restOnEnds, someAlongTrunk, type FoliageRest, type FoliageTrunk } from "./foliageRest.ts";
export { foliageSeatDrop } from "./foliagePlacement.ts";

/** Shrubs and trees stay this far off a modelled bridge, metres. */
const BRIDGE_SHRUB_ROOM = 2;
/** The same beside a yard's path or trodden soil, metres. */
const AREA_SHRUB_ROOM = 1.5;

export interface FoliageSurface {
  /** Exact collider height at world X/Z, or null off-surface / not resident. */
  heightAt(x: number, z: number): number | null;
  /** Unit normal for alignment at world X/Z, or null. */
  normalAt(x: number, z: number): Vec3 | null;
  /** Layer paint weight 0..1, or null for an unknown layer / off-surface. */
  layerWeightAt(layerId: string, x: number, z: number): number | null;
  excludesPlacement?(x: number, z: number): boolean;
  /** World X/Z bounds of the surface. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** A water body at world X/Z (`FoliageRuleParams.water`); null off its data or unknown. */
  water?(body: string, x: number, z: number, withReach?: boolean): FoliageWaterSample | null;
  floatingAt?(body: string, x: number, z: number): RiverSurfaceAnchor | undefined;
  /** A circle there touches something placed beside the body (PRE K3). */
  blockedAt?(body: string, x: number, z: number, radius: number): boolean;
  riverCrossing?(x: number, z: number, radius: number): boolean;
  /** False where the body's data covers nothing of the box. */
  waterTouches?(body: string, minX: number, minZ: number, maxX: number, maxZ: number, islandOnly?: boolean): boolean;
  /** In the water of a river whose ecosystem is on (`FoliageRuleParams.avoidWater`). */
  wetAt?(x: number, z: number): boolean;
}

/** What a water band reads at a point. */
export interface FoliageWaterSample {
  readonly island?: boolean;
  reach?: RiverReachSample;
  /** The body's surface level, world metres. */
  level: number;
  /** Signed shore distance, metres (> 0 in the water). */
  distance: number;
  /** 0 exposed .. 1 sheltered. */
  shelter: number;
  /** -1 outer bank .. 0 straight .. 1 inner bank. */
  bend?: number;
  calm?: number;
  /** Room from this point to the open part of a river channel, in metres. */
  channelMargin?: number;
  /** Unit direction a river flows here, world X/Z. */
  flowX?: number;
  flowZ?: number;
}

/** A lake's field or a river's habitat patches. */
export type FoliageWaterSource = LakeWaterField | RiverHabitatSet;
export type FoliageWaterFields = ReadonlyMap<string, FoliageWaterSource>;

/** Whether `field` has anything for a rule in the box: a river's habitat patches (`islandOnly`: its islands). A lake answers point by point. */
export function foliageWaterTouches(field: FoliageWaterSource | undefined, minX: number, minZ: number, maxX: number, maxZ: number, islandOnly = false): boolean {
  if (islandOnly) return !!field && "kind" in field && !!field.islands?.some(i =>
    i.minX < maxX && i.maxX > minX && i.minZ < maxZ && i.maxZ > minZ);
  return !field || !("kind" in field) || riverSetTouches(field, minX, minZ, maxX, maxZ);
}

function waterLookup(waters?: FoliageWaterFields): Pick<FoliageSurface, "water" | "waterTouches" | "floatingAt"> {
  if (!waters) return {};
  return {
    floatingAt(body, x, z) {
      const field = waters.get(body);
      return field && "kind" in field ? riverFloatAnchor(field.floating, x, z) : undefined;
    },
    water(body, x, z, withReach) {
      const field = waters.get(body);
      if (!field) return null;
      if ("kind" in field) return riverPlacementSample(field, x, z, withReach);
      const sample = sampleLakeWaterField(field, x, z);
      return sample ? { level: field.level, distance: sample.distance, shelter: sample.shelter } : null;
    },
    waterTouches: (body, minX, minZ, maxX, maxZ, islandOnly) => foliageWaterTouches(waters.get(body), minX, minZ, maxX, maxZ, islandOnly),
  };
}

/** World Terrain surface over the resident tiles. */
export function worldTerrainFoliageSurface(
  def: TerrainQueryDef & { layers: readonly { id: string }[] },
  tiles: TerrainTileLookup,
  waters?: FoliageWaterFields,
): FoliageSurface {
  return {
    ...waterLookup(waters),
    heightAt: (x, z) => terrainHeightAt(def, tiles, x, z),
    normalAt: (x, z) => terrainSmoothNormalAt(def, tiles, x, z),
    layerWeightAt: (layerId, x, z) => {
      const index = def.layers.findIndex((layer) => layer.id === layerId);
      if (index < 0) return null;
      const weights = terrainLayerWeightsAt(def, tiles, x, z);
      return weights === null ? null : weights[index] ?? 0;
    },
    bounds: {
      minX: def.origin[0], maxX: def.origin[0] + def.tilesX * def.tileQuads * def.spacing,
      minZ: def.origin[2], maxZ: def.origin[2] + def.tilesZ * def.tileQuads * def.spacing,
    },
  };
}

/** The global map shape a far surface reads (`TerrainGlobalAttributes` without the render import). */
export interface FoliageGlobalMap {
  /** Heights are world-space, matching this repo's TerrainGlobalMap. */
  map: TerrainGlobalMap;
  /** Per sample: normal X, normal Z, hole flag. */
  normals: Float32Array;
  /** RGBA8 blocks of `width × height` texels, block-major (layer `b*4+c`). */
  weights: Uint8Array;
}

/**
 * A surface over the terrain's global map (one sample per `stride` vertices,
 * always resident), preferring the exact resident tiles where they exist. Far
 * foliage grows on it: away from the camera the tiles are streamed out, near
 * it the plants match the exact ring. `exact` reports whether every query so
 * far was answered from tiles.
 */
export function globalFoliageSurface(
  def: TerrainQueryDef & { layers: readonly { id: string }[] },
  global: FoliageGlobalMap,
  tiles: TerrainTileLookup,
  waters?: FoliageWaterFields,
): FoliageSurface & { exact: boolean } {
  const exactSurface = worldTerrainFoliageSurface(def, tiles, waters);
  const { width, height, stride, heights } = global.map;
  const step = stride * def.spacing;
  const texels = width * height;
  const sample = (x: number, z: number): { i: number; fx: number; fz: number } | null => {
    const gx = (x - def.origin[0]) / step, gz = (z - def.origin[2]) / step;
    if (!(gx >= 0 && gz >= 0 && gx <= width - 1 && gz <= height - 1)) return null;
    const ix = Math.min(Math.floor(gx), width - 2), iz = Math.min(Math.floor(gz), height - 2);
    return { i: iz * width + ix, fx: gx - ix, fz: gz - iz };
  };
  const bilinear = (read: (i: number) => number, at: { i: number; fx: number; fz: number }): number | null => {
    const a = read(at.i), b = read(at.i + 1), c = read(at.i + width), d = read(at.i + width + 1);
    if (![a, b, c, d].every(Number.isFinite)) return null;
    return (a + (b - a) * at.fx) * (1 - at.fz) + (c + (d - c) * at.fx) * at.fz;
  };
  const surface: FoliageSurface & { exact: boolean } = {
    ...exactSurface,
    exact: true,
    heightAt: (x, z) => {
      const exact = exactSurface.heightAt(x, z);
      if (exact !== null) return exact;
      surface.exact = false;
      const at = sample(x, z);
      const local = at ? bilinear((i) => heights[i]!, at) : null;
      return local;
    },
    normalAt: (x, z) => {
      const exact = exactSurface.normalAt(x, z);
      if (exact !== null) return exact;
      surface.exact = false;
      const at = sample(x, z);
      if (!at) return null;
      const nx = bilinear((i) => global.normals[i * 3]!, at), nz = bilinear((i) => global.normals[i * 3 + 1]!, at);
      if (nx === null || nz === null) return null;
      return [nx, Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)), nz];
    },
    layerWeightAt: (layerId, x, z) => {
      const exact = exactSurface.layerWeightAt(layerId, x, z);
      if (exact !== null) return exact;
      const layer = def.layers.findIndex((entry) => entry.id === layerId);
      if (layer < 0) return null;
      surface.exact = false;
      const at = sample(x, z);
      if (!at) return null;
      const base = Math.floor(layer / 4) * texels * 4, channel = layer % 4;
      const weight = bilinear((i) => global.weights[base + i * 4 + channel]! / 255, at);
      return weight;
    },
  };
  return surface;
}

export { foliageCellSeed };
export const MAX_FOLIAGE_CELL_INSTANCES = 4096;

type FormationRegion = Pick<TerrainGeology, "formations" | "offset" | "coast">;

function withFormationExclusion(surface: FoliageSurface, region: FormationRegion | undefined): FoliageSurface {
  if (!region?.formations?.length && !region?.coast) return surface;
  const formationAt = createFormationSampler(region);
  const coast = region.coast && createCoastSampler(region.coast.shoreSeed, region.coast, region.offset);
  return { ...surface, excludesPlacement: (x, z) => formationAt(x, z) !== undefined
    || !!coast?.sample(x, z).rocky || !!surface.excludesPlacement?.(x, z) };
}

export interface FoliageCellRequest {
  formationGeology?: FormationRegion;
  cellX: number;
  cellZ: number;
  /** Covers [cellX*cellSize, (cellX+1)*cellSize) on X, likewise Z; origin 0,0. */
  cellSize: number;
  /** Keep a candidate only when its fixed random value r < keepFraction (0..1). */
  keepFraction: number;
  /** Defaults to MAX_FOLIAGE_CELL_INSTANCES. */
  maxInstances?: number;
}

export interface GeneratedFoliageCell {
  count: number;
  /** Exactly count * 16 floats, column-major per instance. */
  matrices: Float32Array;
}

/** Keep the full graph of each contributing spline: even unmeshed neighbours steer a bend. */
export function foliageClearSplines(def: TerrainQueryDef & { splines?: readonly TerrainSpline[] }): WorldTerrainSpline[] {
  const result: WorldTerrainSpline[] = [];
  for (const spline of def.splines ?? []) {
    if (spline.hidden || !(hasBridgeSpan(spline) || hasRoadStructures(spline) || spline.segments.some(({ mesh }) => mesh?.enabled && mesh.clear?.length))) continue;
    result.push(spline.coordinateSpace === "world" ? { ...spline, coordinateSpace: "world" } : terrainSplineToWorld(def, spline));
  }
  return result;
}

type Strips = [number, number][];

/** Match roadMesh.ts: bent chains can reverse authored edges, rigid pieces use the default sampling. */
function forEachClearPiece(spline: WorldTerrainSpline, visit: (a: Vec3, b: Vec3, strips: Strips) => void): void {
  const bent = new Map<string, Strips>();
  let rigid = false;
  for (const { id, mesh } of spline.segments) {
    if (!mesh?.enabled || !mesh.clear?.length) continue;
    if (mesh.deform) bent.set(id, mesh.clear);
    else rigid = true;
  }
  if (bent.size) for (const chain of resolveLandscapeSplineMeshChains(spline, spline.smooth ? 32 : 1)) {
    for (const { id, points } of roundedRoadChain(chain).segments) {
      const strips = bent.get(id);
      if (!strips) continue;
      for (let i = 1; i < points.length; i++) visit(points[i - 1]!, points[i]!, strips);
    }
  }
  if (rigid) for (const { segment: { mesh }, start, end } of splineToPolyline(spline)) {
    if (mesh?.enabled && !mesh.deform && mesh.clear?.length) visit(start.position, end.position, mesh.clear);
  }
}

/** Only XZ geometry and intervals affect placement. On a bridge the points supply the width. */
export function foliageClearanceKey(splines: readonly WorldTerrainSpline[]): string {
  const pieces: string[] = [];
  for (const spline of splines) {
    forEachClearPiece(spline, (a, b, strips) => pieces.push(`${a[0]},${a[2]},${b[0]},${b[2]}:${strips}`));
    forEachBridgeSpan(spline, (a, b, strips) => pieces.push(`bridge:${a[0]},${a[2]},${b[0]},${b[2]}:${strips}`));
    pieces.push("|");
  }
  const structures = roadStructureFootprints(splines);
  if (structures.length) pieces.push(`structures:${structures}`);
  return pieces.join(";");
}

interface ClearPiece {
  x: number; z: number; endX: number; endZ: number;
  dx: number; dz: number; length: number;
  strips: Strips;
  reach: number;
  next?: ClearPiece[];
}

function inStrips(strips: Strips, distance: number): boolean {
  for (const [from, to] of strips) if (distance >= from && distance <= to) return true;
  return false;
}

/** Test every projected piece, unlike a paint corridor's single strongest influence. */
export function foliageClearance(splines: readonly WorldTerrainSpline[]): FoliageSurface["excludesPlacement"] {
  if (!splines.length) return undefined;
  const pieces: ClearPiece[] = [];
  let size = 4;
  for (const spline of splines) {
    const first = pieces.length;
    const starts = new Map<string, ClearPiece[]>();
    // All subdivisions of one segment share a snapshot of the same strips.
    const profiles = new Map<Strips, { strips: Strips; reach: number }>();
    forEachClearPiece(spline, (a, b, strips) => {
      const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
      if (!(length > 0) || !Number.isFinite(length)) return;
      let profile = profiles.get(strips);
      if (!profile) {
        profile = { strips: strips.map(([from, to]) => [from, to]), reach: Math.max(...strips.flat().map(Math.abs)) };
        profiles.set(strips, profile);
      }
      const piece = { x: a[0], z: a[2], endX: b[0], endZ: b[2], dx: dx / length, dz: dz / length, length, ...profile };
      pieces.push(piece);
      const key = `${a[0]},${a[2]}`;
      const outgoing = starts.get(key);
      if (outgoing) outgoing.push(piece);
      else starts.set(key, [piece]);
      // Keep bucket indices safe and bound the footprint of long diagonals and wide strips.
      size = Math.max(size, length / 32, profile.reach, Number.EPSILON * Math.max(Math.abs(a[0]), Math.abs(a[2])));
    });
    for (let i = first; i < pieces.length; i++) {
      const piece = pieces[i]!;
      const next = starts.get(`${piece.endX},${piece.endZ}`);
      if (next) piece.next = next;
    }
  }
  if (!pieces.length) return undefined;
  const rows = new Map<number, Map<number, ClearPiece[]>>();
  for (const piece of pieces) {
    const { x, z, endX: bx, endZ: bz } = piece;
    let reach = piece.reach;
    if (piece.next) for (const next of piece.next) reach = Math.max(reach, next.reach);
    const x0 = Math.floor((Math.min(x, bx) - reach) / size), x1 = Math.floor((Math.max(x, bx) + reach) / size);
    const z0 = Math.floor((Math.min(z, bz) - reach) / size), z1 = Math.floor((Math.max(z, bz) + reach) / size);
    for (let iz = z0; iz <= z1; iz++) {
      let row = rows.get(iz);
      if (!row) rows.set(iz, row = new Map());
      for (let ix = x0; ix <= x1; ix++) {
        const bucket = row.get(ix);
        if (bucket) bucket.push(piece);
        else row.set(ix, [piece]);
      }
    }
  }
  return (x, z) => {
    const bucket = rows.get(Math.floor(z / size))?.get(Math.floor(x / size));
    if (!bucket) return false;
    for (const { x: ax, z: az, dx, dz, length, strips, next } of bucket) {
      const vx = x - ax, vz = z - az;
      const along = vx * dx + vz * dz;
      if (along < 0) continue;
      if (along <= length) {
        // Module +X is cross(up, tangent).
        if (inStrips(strips, vx * dz - vz * dx)) return true;
      } else if (next) for (const outgoing of next) {
        // Round only the outside wedge. Capping each short piece would erase the grassy median.
        const jx = x - outgoing.x, jz = z - outgoing.z;
        if (jx * outgoing.dx + jz * outgoing.dz >= 0) continue;
        const turn = dx * outgoing.dz - dz * outgoing.dx;
        if (turn === 0) continue;
        const distance = Math.sign(turn) * Math.hypot(jx, jz);
        if (inStrips(strips, distance) || inStrips(outgoing.strips, distance)) return true;
      }
    }
    return false;
  };
}

/** Use the same generated ground for both the resident and far rings. */
function regionalFoliageSurface(def: FoliageGeneratorTerrainDef, regions: readonly SurfaceRegion[]) {
  const query = createSurfaceQuery(regions);
  const layers = def.layers.map(layer => layer.id);
  return (surface: FoliageSurface): void => {
    const heightAt = surface.heightAt, layerWeightAt = surface.layerWeightAt;
    const affected = (x: number, z: number) => regions.some(region =>
      x >= region.bounds.minX && x <= region.bounds.maxX && z >= region.bounds.minZ && z <= region.bounds.maxZ
      && (!region.intersects || region.intersects({ minX: x, maxX: x, minZ: z, maxZ: z })));
    let lastX = NaN, lastZ = NaN;
    let last: ReturnType<typeof query> | null = null;
    function sample(x: number, z: number) {
      if (x === lastX && z === lastZ) return last;
      lastX = x;
      lastZ = z;
      last = null;
      const height = heightAt(x, z);
      if (height === null) return null;
      const weights = layers.map(layer => layerWeightAt(layer, x, z) ?? 0);
      return last = query(x, z, { height, weights, geometrySpacing: def.spacing, paintSpacing: def.spacing });
    }
    surface.heightAt = (x, z) => affected(x, z) ? sample(x, z)?.height ?? null : heightAt(x, z);
    surface.layerWeightAt = (layer, x, z) => {
      const index = layers.indexOf(layer);
      return index < 0 ? null : affected(x, z) ? sample(x, z)?.weights[index] ?? null : layerWeightAt(layer, x, z);
    };
  };
}

interface Yards {
  /** Near a yard's painted ground, where a shrub would lean on the house or hide the path. */
  beside(x: number, z: number): boolean;
  /** In a garden: its grass is kept short. */
  lawn(x: number, z: number): boolean;
}

/** Copied terrain state shared by worker and same-thread foliage generators. */
export class FoliageTerrainStore {
  private readonly terrains = new Map<string, {
    def: TerrainQueryDef & { layers: readonly { id: string }[] };
    tiles: TerrainTileMap;
    excludesPlacement: FoliageSurface["excludesPlacement"];
    riverCrossing: FoliageSurface["riverCrossing"];
    regionalSurface?: (surface: FoliageSurface) => void;
    deckClear?: (x: number, z: number, radius: number) => boolean;
    deckRoom: number;
    yards?: Yards;
    /** The far surface's always-resident map (far billboard blocks); null until set. */
    global: FoliageGlobalMap | null;
  }>();
  /** Water fields by body; they outlive a terrain's re-registration (a ring restart). */
  private readonly waters = new Map<string, FoliageWaterSource>();
  private readonly obstacles = new Map<string, ReturnType<typeof foliageObstacleQuery>>();
  private cleared: ReturnType<typeof foliageClearingQuery>;

  /** Sets or (null) removes a water body's field. */
  setWater(body: string, field: FoliageWaterSource | null): void {
    if (field) this.waters.set(body, field);
    else this.waters.delete(body);
  }

  setObstacles(body: string, obstacles: Float32Array | null): void {
    if (obstacles?.length) this.obstacles.set(body, foliageObstacleQuery(obstacles));
    else this.obstacles.delete(body);
  }

  /** The ground no plant stands on, on every terrain. */
  setClearings(clearings: readonly FoliageClearing[]): void {
    this.cleared = foliageClearingQuery(clearings);
  }

  private bindClearings(surface: FoliageSurface): void {
    const { cleared } = this, before = surface.excludesPlacement;
    if (cleared) surface.excludesPlacement = (x, z) => cleared(x, z) || !!before?.(x, z);
  }

  private bindYards(surface: FoliageSurface, { yards }: { yards?: Yards }, { tall, low }: FoliageTypeParams): void {
    if (!yards || (low && !tall)) return;
    const before = surface.excludesPlacement;
    surface.excludesPlacement = (x, z) => !!before?.(x, z) || yards.lawn(x, z) || (!!tall && yards.beside(x, z));
  }

  private bindWater(surface: FoliageSurface, terrainId: string): void {
    if (this.obstacles.size) surface.blockedAt = (body, x, z, radius) => this.obstacles.get(body)?.(x, z, radius) ?? false;
    const rivers: { set: RiverHabitatSet; box: NonNullable<ReturnType<typeof riverSetBounds>> }[] = [];
    for (const set of this.waters.values()) {
      if (!("kind" in set) || set.terrain !== terrainId) continue;
      const box = riverSetBounds(set);
      if (box) rivers.push({ set, box });
    }
    // Most of a terrain is far from its rivers: the box answers there.
    if (rivers.length) surface.wetAt = (x, z) => rivers.some(({ set, box }) =>
      x >= box.minX && x < box.maxX && z >= box.minZ && z < box.maxZ && riverWetAt(set, x, z));
  }

  setTerrain(terrainId: string, def: FoliageGeneratorTerrainDef): void {
    const { tileQuads, spacing, tilesX, tilesZ } = def;
    const splines = foliageClearSplines(def);
    const regional = def.generatedGround;
    const regions = regional ? generatedRegions(regional.def, regional.ground) : [];
    const strips = foliageClearance(splines), footprints = roadStructureFootprints(splines);
    const structures = footprints.length ? foliageObstacleQuery(footprints) : undefined;
    const clear = structures ? (x: number, z: number): boolean => !!strips?.(x, z) || structures(x, z, 0) : strips;
    const pathClear = regional?.ground.road && regions.length ? roadCoreExclusion(regional.def, regional.ground.road) : undefined;
    const decks = [...splineDecks(splines), ...regions.length ? regional?.ground.road?.bridgeDecks ?? [] : []];
    this.terrains.set(terrainId, {
      def: { tileQuads, spacing, tilesX, tilesZ, origin: [...def.origin], layers: def.layers.map((layer) => ({ id: layer.id })) },
      excludesPlacement: pathClear ? (x, z) => !!clear?.(x, z) || pathClear(x, z) : clear,
      riverCrossing: riverCrossings(splines, forEachClearPiece),
      ...(regions.length ? { regionalSurface: regionalFoliageSurface(def, regions) } : {}),
      ...(decks.length ? { deckClear: foliageObstacleQuery(Float32Array.from(decks.flatMap(deck =>
        [...deck.center, ...deck.direction, deck.halfLength, deck.halfWidth, 0]))) } : {}),
      // A modelled bridge has kerbs and railings that a bush beside it would grow through.
      deckRoom: splines.some(({ segments }) => segments.some(({ deck }) => deck?.style)) ? BRIDGE_SHRUB_ROOM : 0,
      ...(regions.length && regional?.ground.road?.areas ? { yards: {
        beside: groundAreaClearance(regional.ground.road.areas.map(({ polygon }) => polygon), AREA_SHRUB_ROOM),
        lawn: groundAreaClearance(regional.ground.road.lawns ?? [], 0),
      } } : {}),
      tiles: new TerrainTileMap(), global: null,
    });
  }

  /** The terrain's global map, heights in world space (far blocks read it where tiles are missing). */
  setGlobal(terrainId: string, global: FoliageGlobalMap | null): void {
    const terrain = this.terrains.get(terrainId);
    if (!terrain) throw new Error(`Unknown foliage terrain: ${terrainId}`);
    terrain.global = global;
  }

  setTile(terrainId: string, tile: TerrainTileData): void {
    const terrain = this.terrains.get(terrainId);
    if (!terrain) throw new Error(`Unknown foliage terrain: ${terrainId}`);
    terrain.tiles.set({ ...tile, heights: tile.heights.slice(), weights: tile.weights.slice() });
  }

  removeTile(terrainId: string, x: number, z: number): void {
    this.terrains.get(terrainId)?.tiles.delete(x, z);
  }

  removeTerrain(terrainId: string): void { this.terrains.delete(terrainId); }

  generate(terrainId: string, rule: FoliageRuleParams, type: FoliageTypeParams,
    request: FoliageCellRequest, trace?: FoliageTrace): GeneratedFoliageCell {
    const terrain = this.terrains.get(terrainId);
    if (!terrain) throw new Error(`Unknown foliage terrain: ${terrainId}`);
    const surface = worldTerrainFoliageSurface(terrain.def, terrain.tiles, this.waters);
    terrain.regionalSurface?.(surface);
    this.bindWater(surface, terrainId);
    if (terrain.excludesPlacement) surface.excludesPlacement = terrain.excludesPlacement;
    const room = type.tall ? terrain.deckRoom : 0;
    if (terrain.deckClear && (!rule.water || room)) {
      surface.excludesPlacement = (x, z) => !!terrain.excludesPlacement?.(x, z) || terrain.deckClear!(x, z, room);
    }
    this.bindYards(surface, terrain, type);
    this.bindClearings(surface);
    if (terrain.riverCrossing) surface.riverCrossing = terrain.riverCrossing;
    return generateFoliageCell(rule, type, surface, request, trace);
  }

  /** A far block over the global map, exact tiles where mirrored; `exact`: every query was answered from tiles. */
  generateBlock(terrainId: string, rule: FoliageRuleParams, type: FoliageTypeParams,
    request: FoliageBlockRequest): GeneratedFoliageBlock {
    const terrain = this.terrains.get(terrainId);
    if (!terrain) throw new Error(`Unknown foliage terrain: ${terrainId}`);
    if (!terrain.global) throw new Error(`Foliage terrain ${terrainId} has no global map`);
    const surface = globalFoliageSurface(terrain.def, terrain.global, terrain.tiles, this.waters);
    terrain.regionalSurface?.(surface);
    this.bindWater(surface, terrainId);
    if (terrain.excludesPlacement) surface.excludesPlacement = terrain.excludesPlacement;
    const room = type.tall ? terrain.deckRoom : 0;
    if (terrain.deckClear && (!rule.water || room)) {
      surface.excludesPlacement = (x, z) => !!terrain.excludesPlacement?.(x, z) || terrain.deckClear!(x, z, room);
    }
    this.bindYards(surface, terrain, type);
    this.bindClearings(surface);
    if (terrain.riverCrossing) surface.riverCrossing = terrain.riverCrossing;
    const generated = generateFoliageBlock(rule, type, surface, request);
    return { ...generated, exact: surface.exact };
  }

  clear(): void { this.terrains.clear(); this.waters.clear(); this.obstacles.clear(); this.cleared = undefined; }
}

/** Check before edge thinning, also when regenerating a cluster's anchors.
 * A river rock's widest rim must fit regardless of its yaw. */
function waterBlocked(surface: FoliageSurface, rule: FoliageRuleParams, { footprint }: FoliageTypeParams,
  sample: FoliageWaterSample, x: number, z: number, scale: number, trunk?: FoliageTrunk): FoliageReject | null {
  const { channelMargin } = sample;
  if (channelMargin === undefined && !surface.blockedAt) return null;
  if (trunk) {
    let blocked: FoliageReject | null = null;
    someAlongTrunk(trunk, (tx, tz, radius) => {
      const at = surface.water?.(rule.water!.body, tx, tz);
      blocked = at ? waterBlocked(surface, rule, { footprint: [radius] } as FoliageTypeParams, at, tx, tz, 1) : "noWater";
      return !!blocked;
    });
    return blocked;
  }
  let extent = 0;
  if (footprint?.length) extent = channelMargin !== undefined
    ? Math.max(...footprint) : footprint.reduce((a, b) => a + b, 0) / footprint.length;
  const radius = Math.max(extent * scale, rule.around?.inner ?? 0);
  if (channelMargin !== undefined) {
    if (extent > 0 && radius > channelMargin) return "channel";
    if (surface.riverCrossing?.(x, z, radius)) return "crossing";
    // A painted ford or path can have neither a deck nor a mesh strip.
    const paint = surface.layerWeightAt("road", x, z);
    if (paint !== null) {
      if (paint >= 0.15) return "crossing";
      if (extent > 0) for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        if ((surface.layerWeightAt("road", x + radius * Math.cos(a), z + radius * Math.sin(a)) ?? 0) >= 0.15) return "crossing";
      }
    }
  }
  return surface.blockedAt?.(rule.water!.body, x, z, radius) ? "obstacle" : null;
}

/**
 * Generates stable jittered candidates, consuming six random draws before any rejection
 * (a `stand` rule: the stand's slots, foliageStand.ts). The rule's height/slope/noise bands
 * and the ramps of its paint weight give each candidate a 0..1 mask; it stays only while its
 * fixed `r < keepFraction × mask`, so a narrower band or a lower mask only removes plants and
 * never moves the others. `edgeScale` shrinks a plant toward the band edge
 * (`scale × lerp(edgeScale, 1, mask)`).
 */
export function generateFoliageCell(
  rule: FoliageRuleParams,
  type: FoliageTypeParams,
  surface: FoliageSurface,
  request: FoliageCellRequest,
  trace?: FoliageTrace,
): GeneratedFoliageCell {
  const { cellX, cellZ, cellSize } = request;
  const cell = rule.fixed ? lockedCell(rule.fixed, surface, cellX * cellSize, cellZ * cellSize, cellSize, trace)
    : growCell(rule, type, surface, request, trace);
  const placed = rule.riverLocks ? withoutLockedSlots(rule.riverLocks, cell, trace) : cell;
  return rule.riverCover ? applyRiverCover(rule.riverCover, placed, surface, request, trace) : placed;
}

function growCell(rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface,
  request: FoliageCellRequest, trace?: FoliageTrace): GeneratedFoliageCell {
  const { cellX, cellZ, cellSize, keepFraction } = request;
  const minX = cellX * cellSize, minZ = cellZ * cellSize, water = rule.water;
  // Packed and attached centres also check their own water band at a site clipped to this cell.
  if (rule.density <= 0 || keepFraction <= 0 || cellSize <= 0 ||
    (water?.reach && !reachTouches(water.reach, minX, minZ, minX + cellSize, minZ + cellSize)) ||
    (water && surface.waterTouches?.(water.body, minX, minZ, minX + cellSize, minZ + cellSize, water.landform === "island") === false)) {
    return { count: 0, matrices: new Float32Array(0) };
  }
  surface = withFormationExclusion(surface, request.formationGeology);
  const maxInstances = Math.max(0, Math.floor(request.maxInstances ?? MAX_FOLIAGE_CELL_INSTANCES));
  const bands = landscapeFoliageRuleIsUnbanded(rule) ? null : landscapeFoliageRuleBands(rule);
  const ramped = foliageRuleHasWeightRamps(rule);
  const edgeScale = rule.edgeScale ?? LANDSCAPE_FOLIAGE_RULE_BAND_DEFAULTS.edgeScale;
  const groundRadius = type.alignToNormal ? 0 : rule.groundRadius ?? 0;
  const noiseSeed = rule.seed | 0;
  if (rule.attached) return generateAttachedCell(rule, type, surface, minX, minZ, cellSize, maxInstances, trace);
  if (rule.cluster?.centre) return generateCentredCell(rule, type, surface, minX, minZ, cellSize, maxInstances, trace);
  const anchors = rule.around ? foliageAnchorsNear(rule.around, surface, minX, minZ, minX + cellSize, minZ + cellSize) : null;
  // Looked up when a candidate has passed everything cheaper: many cells never need them.
  let clear: FoliageAnchor[] | null | undefined;
  const contacts = restContacts(rule, type);
  // Clusters keep the rule's average: their candidates are denser by the inverse of their cover (foliageCluster.ts).
  const boost = rule.cluster ? foliageClusterBoost(rule.cluster) : 1;
  const clusterSeed = rule.cluster?.maskSeed ?? noiseSeed;
  const clusterField = rule.cluster && createFoliageClusterField(rule.cluster, clusterSeed, minX, minZ, minX + cellSize, minZ + cellSize);
  const perSide = Math.max(1, Math.round(cellSize * Math.sqrt(rule.density * boost)));
  // A stand's slots vary a little from cell to cell round the share's count.
  const candidates = rule.stand ? Math.ceil(foliageRuleDensity(rule) * boost * cellSize * cellSize * 2) + 64 : perSide * perSide;
  const limit = Math.min(candidates, maxInstances);
  // Partition the original capped sequence. A border must not buy a second cell budget.
  const defer = water?.reach && (rule.stand || limit < candidates) ? water.reach : undefined;
  const matrices = new Float32Array(limit * 16);
  let count = 0, remaining = limit;
  const place = (x: number, z: number, r: number, scaleT: number, yawT: number, offsetT: number): void => {
    if (r >= keepFraction) return trace?.("density", x, z);
    if (surface.excludesPlacement?.(x, z)) return trace?.("excluded", x, z);
    if (rule.avoidWater && surface.wetAt?.(x, z)) return trace?.("water", x, z);
    if (rule.avoidPaint && avoidsPaint(rule.avoidPaint, surface, x, z)) return trace?.("paint", x, z);
    // A lake ecosystem rule may have no paint gate.
    const weight = rule.layerId ? surface.layerWeightAt(rule.layerId, x, z) : 1;
    if (weight === null || weight + 1e-6 < rule.minWeight) return trace?.("paint", x, z);
    let mask = ramped ? foliageRuleWeightMask(rule, weight) : 1;
    if (r >= keepFraction * mask) return trace?.("paint", x, z);
    if (clusterField) {
      mask *= clusterField.weight(x, z);
      if (r >= keepFraction * mask) return trace?.("cluster", x, z);
    }
    if (anchors) {
      mask *= foliageAroundWeight(anchors, rule.around!.outer > 0, x, z, rule.around!.side);
      if (r >= keepFraction * mask) return trace?.("around", x, z);
    }
    const ground = surface.heightAt(x, z);
    const groundNormal = surface.normalAt(x, z);
    if (ground === null || groundNormal === null) return trace?.("noGround", x, z);
    let y = ground, n = groundNormal, waterSample: FoliageWaterSample | null = null;
    if (water) {
      waterSample = surface.water?.(water.body, x, z, !!water.reach) ?? null;
      if (!waterSample) return trace?.("noWater", x, z);
      if (!defer && water.reach && !ownsRiverPoint(water.reach, waterSample.reach)) return trace?.("reach", x, z);
      const habitat = habitatMask(water, waterSample, ground);
      const open = mask;
      mask *= applyLakePlacementMask(rule.lakeMask, x, z, habitat);
      // The brush answers only for what the habitat would have let grow.
      if (r >= keepFraction * mask) return trace?.(r < keepFraction * open * habitat ? "brush" : "habitat", x, z);
      // Floating plants sit on the level, upright; the type's filters and the bands read that.
      if (water.anchor === "surface") { y = waterSample.level; n = UP; }
    }
    if (!passesFoliageFilters(type, { position: [x, y, z], normal: n })) return trace?.("filter", x, z);
    if (bands) {
      mask *= terrainMaskAt(bands, y, surfaceSlopeDegrees(n), x, z, noiseSeed);
      if (r >= keepFraction * mask) return trace?.("bands", x, z);
    }
    const fit = water?.streamHeight && waterSample ? (waterSample.level - ground) / water.streamHeight : undefined;
    if (fit !== undefined && !(fit > 0 && fit >= type.scaleMin[0] && fit <= type.scaleMax[0])) return trace?.("habitat", x, z);
    const baseScale = fit ?? (type.scaleMin[0] + (type.scaleMax[0] - type.scaleMin[0]) * scaleT);
    clear ??= clearAnchorsNear(rule, type, surface, minX, minZ, minX + cellSize, minZ + cellSize) ?? [];
    if (clear.length && insideTrunk(clear, x, z, typeRadius(type) * baseScale)) return trace?.("clear", x, z);
    const blocked = waterSample && waterBlocked(surface, rule, type, waterSample, x, z, baseScale);
    if (blocked) return trace?.(blocked, x, z);
    const edge = bands || ramped || rule.cluster || water || anchors ? edgeScale + (1 - edgeScale) * mask : 1;
    // A smaller edge instance would lose the surface. Thin the edges by the mask alone.
    const scale = fit ?? baseScale * edge;
    const yaw = foliageYaw(type, yawT, surface, x, z, water, waterSample);
    const offset = type.zOffsetMin + (type.zOffsetMax - type.zOffsetMin) * offsetT;
    const rest = contacts && restAt(rule, type, surface, x, z, yaw, scale, waterSample, anchors, clear);
    if (typeof rest === "string") return trace?.(rest, x, z);
    remaining--; // Even a deferred slot owned by another reach consumes this cell's budget.
    if (defer && !ownsRiverPoint(defer, waterSample?.reach)) return trace?.("reach", x, z);
    if (remaining < 0) return trace?.("budget", x, z);
    // Seat the open trunk base at the downhill rim of its footprint. The
    // normal estimates the local slope without a second, possibly unloaded tile.
    const groundDrop = groundRadius > 0
      ? scale * groundRadius * Math.hypot(n[0], n[2]) / Math.max(n[1], 0.5)
      : 0;
    // A type with a base outline (rocks) sits on its rim's lowest ground; `sink` rolls from the yaw's draw
    // (four turns of it), so the stream of draws stays as it was.
    const seat = !rest && type.footprint && water?.anchor !== "surface" ? foliageSeatDrop(type, surface, x, y, z, n, yaw, scale) : 0;
    const sink = type.sink ? type.sink * ((yawT * 4) % 1) * scale : 0;
    if (rest) writeMatrix(matrices, count * 16, x, rest.y - sink - (water?.groundInset ?? 0), z, rest.normal, true, yaw, scale, offset);
    else writeMatrix(matrices, count * 16, x, y - groundDrop - seat - sink - (water?.groundInset ?? 0), z, n, type.alignToNormal, yaw, scale, offset);
    count += 1;
  };
  if (rule.stand) {
    forEachStandSlot(rule.seed, rule.density * boost, rule.stand, minX, minZ, minX + cellSize, minZ + cellSize, (slot) => {
      place(slot.x, slot.z, slot.r, slot.scaleT, slot.yawT, slot.offsetT);
      return remaining > 0 || !!trace;
    }, clusterField && rule.cluster?.oneSpecies && !rule.cluster.invert ? { cluster: rule.cluster, seed: clusterSeed, field: clusterField } : undefined);
    return { count, matrices: matrices.slice(0, count * 16) };
  }
  const rng = makeFoliageRng(foliageCellSeed(rule.seed, cellX, cellZ));
  const step = cellSize / perSide;
  for (let row = 0; row < perSide && (remaining > 0 || trace); row += 1) {
    for (let col = 0; col < perSide && (remaining > 0 || trace); col += 1) {
      const jx = rng(), jz = rng(), r = rng(), scaleT = rng(), yawT = rng(), offsetT = rng();
      place(minX + (col + jx) * step, minZ + (row + jz) * step, r, scaleT, yawT, offsetT);
    }
  }
  return { count, matrices: matrices.slice(0, count * 16) };
}

function restContacts(rule: FoliageRuleParams, type: FoliageTypeParams): number[] | undefined {
  return rule.restOnEnds && type.contacts?.length === 7 ? type.contacts : undefined;
}

/** The type laid on its two ends, or why it does not fit: in the water's open part, on a road or through an anchor. */
function restAt(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, x: number, z: number, yaw: number, scale: number,
  sample: FoliageWaterSample | null, keepOut: readonly FoliageAnchor[] | null, clear: readonly FoliageAnchor[] | null,
): FoliageRest | FoliageReject {
  const rest = restOnEnds(type.contacts!, surface, x, z, yaw, scale);
  if (!rest) return "rest";
  if (keepOut?.length && someAlongTrunk(rest.trunk, (tx, tz) => foliageAroundWeight(keepOut, false, tx, tz) === 0)) return "around";
  if (clear?.length && someAlongTrunk(rest.trunk, (tx, tz, radius) => insideTrunk(clear, tx, tz, radius))) return "clear";
  return (sample && waterBlocked(surface, rule, type, sample, x, z, scale, rest.trunk)) ?? rest;
}

/** The base radius that has to stay out of a trunk: a stem is a point, a stone its outline's mean. */
function typeRadius({ footprint }: FoliageTypeParams): number {
  return footprint?.length ? footprint.reduce((a, b) => a + b, 0) / footprint.length : 0;
}

function clearAnchorsNear(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, minX: number, minZ: number, maxX: number, maxZ: number,
): FoliageAnchor[] | null {
  if (!rule.clear?.length) return null;
  const pad = Math.max(typeRadius(type), foliageContactReach(restContacts(rule, type))) * type.scaleMax[0];
  return foliageAnchorsNear({ anchors: rule.clear, inner: 0, outer: 0 }, surface, minX - pad, minZ - pad, maxX + pad, maxZ + pad);
}

function insideTrunk(anchors: readonly FoliageAnchor[], x: number, z: number, radius: number): boolean {
  return anchors.some((anchor) => {
    const [distance, edge] = anchorDistance(anchor, x, z);
    return distance < edge + radius;
  });
}

/** A centre needs at least this much of its rule's masks (paint ramps, water and height / slope / noise bands). */
const CENTRE_MIN_MASK = 0.5;

/** Where a `centre` rule's instance stands in a cluster, or null when the spot does not take it. */
export interface FoliageCentre {
  x: number; y: number; z: number;
  normal: Vec3;
  scale: number;
  yaw: number;
  offset: number;
  /** Metres the instance sinks below its seat (the type's `sink` × its roll × scale). */
  sink: number;
  /** On the ground (not floating on a water surface): it is seated on its outline. */
  grounded: boolean;
  water: FoliageWaterSample | null;
  /** It lies on its two ends ({@link restOnEnds}); `y` and `normal` are then its own. */
  trunk?: FoliageTrunk;
}

function avoidsPaint(layers: readonly string[], surface: FoliageSurface, x: number, z: number): boolean {
  return layers.some((id) => (surface.layerWeightAt(id, x, z) ?? 0) >= 0.15);
}

/**
 * Whether a cluster's centre takes the `centre` rule's instance, decided without a random draw (the rule's
 * mask is at least {@link CENTRE_MIN_MASK}) and without the ring's keep fraction: a large rock is neither
 * thinned with distance nor by the quality's density, so its collision does not change with them, and a rule
 * growing round it can repeat the decision.
 */
function centreSite(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, x: number, z: number, scale: number,
  defer: boolean, trace?: FoliageTrace,
) {
  if (surface.excludesPlacement?.(x, z)) { trace?.("excluded", x, z); return null; }
  if (rule.avoidWater && surface.wetAt?.(x, z)) { trace?.("water", x, z); return null; }
  if (rule.avoidPaint && avoidsPaint(rule.avoidPaint, surface, x, z)) { trace?.("paint", x, z); return null; }
  const weight = rule.layerId ? surface.layerWeightAt(rule.layerId, x, z) : 1;
  if (weight === null || weight + 1e-6 < rule.minWeight) { trace?.("paint", x, z); return null; }
  const paint = foliageRuleHasWeightRamps(rule) ? foliageRuleWeightMask(rule, weight) : 1;
  const ground = surface.heightAt(x, z), groundNormal = surface.normalAt(x, z);
  if (ground === null || groundNormal === null) { trace?.("noGround", x, z); return null; }
  let y = ground, normal = groundNormal, waterSample: FoliageWaterSample | null = null;
  let habitat = 1, masked = 1, owned = true;
  if (rule.water) {
    waterSample = surface.water?.(rule.water.body, x, z, !!rule.water.reach) ?? null;
    if (!waterSample) { trace?.("noWater", x, z); return null; }
    owned = defer || !rule.water.reach || ownsRiverPoint(rule.water.reach, waterSample.reach);
    habitat = owned ? habitatMask(rule.water, waterSample, ground) : 0;
    masked = applyLakePlacementMask(rule.lakeMask, x, z, habitat);
    if (rule.water.anchor === "surface") { y = waterSample.level; normal = UP; }
  }
  if (!passesFoliageFilters(type, { position: [x, y, z], normal })) { trace?.("filter", x, z); return null; }
  let mask = paint * masked;
  if (!landscapeFoliageRuleIsUnbanded(rule)) mask *= terrainMaskAt(landscapeFoliageRuleBands(rule), y, surfaceSlopeDegrees(normal), x, z, rule.seed | 0);
  if (!(mask >= CENTRE_MIN_MASK)) {
    // If each factor passes on its own, attribute the low product to the rule's bands.
    if (trace) {
      if (paint < CENTRE_MIN_MASK) trace("paint", x, z);
      else if (!owned) trace("reach", x, z);
      else if (habitat < CENTRE_MIN_MASK && masked <= habitat) trace("habitat", x, z);
      else trace(masked < habitat ? "brush" : "bands", x, z);
    }
    return null;
  }
  const blocked = waterSample && waterBlocked(surface, rule, type, waterSample, x, z, scale);
  if (blocked) { trace?.(blocked, x, z); return null; }
  return { y, normal, waterSample };
}

function foliageCentreAt(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, centre: FoliageClusterCentre,
  near: () => { keepOut: readonly FoliageAnchor[] | null; clear: readonly FoliageAnchor[] | null },
  defer: boolean, trace?: FoliageTrace,
): FoliageCentre | null {
  const { x, z } = centre;
  const scale = type.scaleMin[0] + (type.scaleMax[0] - type.scaleMin[0]) * centre.size;
  const site = centreSite(rule, type, surface, x, z, scale, defer, trace);
  if (!site) return null;
  const { keepOut, clear } = near();
  if (keepOut?.length && foliageAroundWeight(keepOut, false, x, z) === 0) { trace?.("around", x, z); return null; }
  if (clear?.length && insideTrunk(clear, x, z, typeRadius(type) * scale)) { trace?.("clear", x, z); return null; }
  const yaw = foliageYaw(type, centre.turn, surface, x, z, rule.water, site.waterSample);
  const rest = restContacts(rule, type) && restAt(rule, type, surface, x, z, yaw, scale, site.waterSample, keepOut, clear);
  if (typeof rest === "string") { trace?.(rest, x, z); return null; }
  return {
    x, y: rest?.y ?? site.y, z, normal: rest?.normal ?? site.normal, scale, yaw, water: site.waterSample,
    ...(rest ? { trunk: rest.trunk } : {}),
    offset: type.zOffsetMin + (type.zOffsetMax - type.zOffsetMin) * centre.lift,
    sink: (type.sink ?? 0) * centre.sink * scale + (rule.water?.groundInset ?? 0),
    grounded: rule.water?.anchor !== "surface",
  };
}

/**
 * A `centre` rule's instances whose centres fall in the rectangle: a stand member's share of the clusters only.
 * With `around`, a centre inside another `centre` rule's keep-out is not taken (PLE-06b: shore cobbles stay out of
 * the boulders); a reach does not apply to centres. The anchors' own rules carry no `around`, so this stays one
 * level deep, and the rules growing round this one ask here too and see the same instances.
 */
function forEachCentre(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, minX: number, minZ: number, maxX: number, maxZ: number,
  visit: (at: FoliageCentre) => void, defer = false, replay = true, trace?: FoliageTrace,
): void {
  const cluster = rule.cluster;
  if (!cluster?.centre) return;
  if (rule.water?.reach && !reachTouches(rule.water.reach, minX, minZ, maxX, maxZ)) return;
  const stand = rule.stand;
  const reach = foliageContactReach(restContacts(rule, type)) * type.scaleMax[0];
  // Looked up at the first centre its own ground and water take: most cells have none.
  let found: ReturnType<Parameters<typeof foliageCentreAt>[4]> | undefined;
  const near = () => found ??= {
    keepOut: rule.around ? foliageAnchorsNear(rule.around, surface, minX - reach, minZ - reach, maxX + reach, maxZ + reach) : null,
    clear: clearAnchorsNear(rule, type, surface, minX, minZ, maxX, maxZ),
  };
  const locked = replay && (rule.fixed || rule.riverLocks)
    ? riverAnchorReplay(rule, type, surface, minX, minZ, maxX, maxZ, visit) : null;
  if (rule.fixed) return locked?.finish();
  const accept = locked?.centre ?? visit;
  forEachFoliageClusterCentre(cluster, cluster.maskSeed ?? rule.seed | 0, minX, minZ, maxX, maxZ, (centre) => {
    if (stand && (centre.pick < stand.from || centre.pick >= stand.to)) return;
    const at = foliageCentreAt(rule, type, surface, centre, near, defer, trace);
    if (at) accept(at);
  });
  locked?.finish();
}

// Only postpone ownership until after the cap when the grid could actually fill it.
function cappedCentreReach(rule: FoliageRuleParams, cellSize: number, limit: number) {
  if (!rule.water?.reach) return;
  const slots = ({ cluster }: FoliageRuleParams) => cluster ? (Math.ceil(cellSize / (cluster.packing || cluster.spacing)) + 1) ** 2 : 0;
  const total = rule.attached?.reduce((n, anchor) => n + slots(anchor.rule), 0) ?? slots(rule);
  return total > limit ? rule.water.reach : undefined;
}

/** A `centre` rule's cell: one instance at each centre in the cell that takes it. */
function generateCentredCell(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, minX: number, minZ: number, cellSize: number, maxInstances: number,
  trace?: FoliageTrace,
): GeneratedFoliageCell {
  const placed: FoliageCentre[] = [], band = cappedCentreReach(rule, cellSize, maxInstances);
  let accepted = 0;
  forEachCentre(rule, type, surface, minX, minZ, minX + cellSize, minZ + cellSize, (at) => {
    if (accepted++ >= maxInstances) {
      return trace?.(band && !ownsRiverPoint(band, at.water?.reach) ? "reach" : "budget", at.x, at.z);
    }
    if (band && !ownsRiverPoint(band, at.water?.reach)) return trace?.("reach", at.x, at.z);
    placed.push(at);
  }, !!band, false, trace);
  const matrices = new Float32Array(placed.length * 16);
  placed.forEach((at, index) => {
    // Seated here, not in foliageCentreAt: the rules growing round the instances need only where they stand.
    const seat = at.grounded && !at.trunk ? foliageSeatDrop(type, surface, at.x, at.y, at.z, at.normal, at.yaw, at.scale) : 0;
    writeMatrix(matrices, index * 16, at.x, at.y - seat - at.sink, at.z, at.normal, type.alignToNormal || !!at.trunk, at.yaw, at.scale, at.offset);
  });
  return { count: placed.length, matrices };
}

/** Reuse the accepted stand centres in this cell. The attachment follows the terrain normal at the trunk, or lies
 * on its own two ends: bank roots run from the tree down to the water. */
function generateAttachedCell(
  rule: FoliageRuleParams, type: FoliageTypeParams, surface: FoliageSurface, minX: number, minZ: number, cellSize: number, maxInstances: number,
  trace?: FoliageTrace,
): GeneratedFoliageCell {
  const placed: FoliageCentre[] = [], band = cappedCentreReach(rule, cellSize, maxInstances);
  let accepted = 0;
  const contacts = restContacts(rule, type);
  let clear: FoliageAnchor[] | null | undefined;
  for (const anchor of rule.attached!) {
    forEachCentre(anchor.rule, anchor.type, surface, minX, minZ, minX + cellSize, minZ + cellSize, (at) => {
      const full = accepted >= maxInstances;
      if (full && !trace) return;
      const site = centreSite(rule, type, surface, at.x, at.z, at.scale, !!band, trace);
      if (!site) return;
      const { trunk: _trunk, ...tree } = at;
      const yaw = rule.water?.orientation ? foliageYaw({ ...type, randomYaw: false }, 0, surface, at.x, at.z, rule.water, site.waterSample) : at.yaw;
      if (contacts) clear ??= clearAnchorsNear(rule, type, surface, minX, minZ, minX + cellSize, minZ + cellSize) ?? [];
      const rest = contacts && restAt(rule, type, surface, at.x, at.z, yaw, at.scale, site.waterSample, null, clear ?? null);
      if (typeof rest === "string") return trace?.(rest, at.x, at.z);
      accepted++;
      if (band && !ownsRiverPoint(band, site.waterSample?.reach)) return trace?.("reach", at.x, at.z);
      if (full) return trace?.("budget", at.x, at.z);
      placed.push({ ...tree, yaw, y: rest?.y ?? site.y, normal: rest?.normal ?? site.normal, ...(rest ? { trunk: rest.trunk } : {}) });
    }, !!band);
  }
  const matrices = new Float32Array(placed.length * 16);
  placed.forEach(({ x, y, z, normal, yaw, scale, trunk }, index) => {
    const seat = trunk ? 0 : foliageSeatDrop(type, surface, x, y, z, normal, yaw, scale);
    writeMatrix(matrices, index * 16, x, y - seat - (rule.water?.groundInset ?? 0), z, normal, type.alignToNormal || !!trunk, yaw, scale, 0);
  });
  return { count: placed.length, matrices };
}

/** An anchor instance a rule grows round: where it stands, its turn and scale, and its type's base outline. */
export interface FoliageAnchor {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  /** Model-space edge distance at 16 azimuths from +X; null: the anchor is a point (distances from its centre). */
  readonly footprint: readonly number[] | null;
  readonly inner: number;
  readonly outer: number;
  /** It lies on its two ends: distances are from this, not from an outline. */
  readonly trunk?: FoliageTrunk;
  /** The river's flow where it stands. */
  readonly flowX?: number;
  readonly flowZ?: number;
}

export function foliageAnchorReach(around: FoliageAroundParams, type: FoliageTypeParams): number {
  const edge = Math.max(type.footprint?.length ? Math.max(...type.footprint) : 0, foliageContactReach(type.contacts));
  return (edge + Math.max(around.inner, around.outer)) * Math.max(type.scaleMin[0], type.scaleMax[0]);
}

/** The anchors whose reach touches the rectangle. */
function foliageAnchorsNear(around: FoliageAroundParams, surface: FoliageSurface, minX: number, minZ: number, maxX: number, maxZ: number): FoliageAnchor[] {
  const anchors: FoliageAnchor[] = [];
  for (const { rule, type } of around.anchors) {
    const footprint = type.footprint?.length ? type.footprint : null;
    const reach = foliageAnchorReach(around, type);
    forEachCentre(rule, type, surface, minX - reach, minZ - reach, maxX + reach, maxZ + reach, (at) => {
      anchors.push({
        x: at.x, z: at.z, yaw: at.yaw, scale: at.scale, footprint, inner: around.inner, outer: around.outer,
        ...(at.trunk ? { trunk: at.trunk } : {}), ...(at.water?.flowX !== undefined ? { flowX: at.water.flowX, flowZ: at.water.flowZ } : {}),
      });
    });
  }
  return anchors;
}

/** The anchor's edge toward world X/Z, metres from its centre: its outline turned and scaled (0 without one). */
export function foliageAnchorEdge(anchor: Pick<FoliageAnchor, "x" | "z" | "yaw" | "scale" | "footprint">, x: number, z: number): number {
  const outline = anchor.footprint;
  if (!outline) return 0;
  // The instance turns its model by `yaw` about +Y: a model azimuth φ faces world azimuth φ − yaw.
  const turns = (Math.atan2(z - anchor.z, x - anchor.x) + anchor.yaw) / (2 * Math.PI);
  const at = (turns - Math.floor(turns)) * outline.length;
  const i = Math.floor(at) % outline.length, t = at - Math.floor(at);
  return (outline[i]! * (1 - t) + outline[(i + 1) % outline.length]! * t) * anchor.scale;
}

/** Metres from the anchor (its centre, or the nearest point of its trunk), and its edge that way. */
function anchorDistance(anchor: FoliageAnchor, x: number, z: number): [number, number] {
  if (!anchor.trunk) return [Math.hypot(x - anchor.x, z - anchor.z), foliageAnchorEdge(anchor, x, z)];
  const [tx, tz] = nearestOnTrunk(anchor.trunk, x, z);
  return [Math.hypot(x - tx, z - tz), anchor.trunk.radius];
}

/** 0..1: how far toward the asked side of the current the point lies; 1 without a current. */
function anchorSide(anchor: FoliageAnchor, side: FoliageAroundParams["side"], x: number, z: number): number {
  if (!side || side === "all" || anchor.flowX === undefined) return 1;
  const [tx, tz] = anchor.trunk ? nearestOnTrunk(anchor.trunk, x, z) : [anchor.x, anchor.z];
  const along = ((x - tx) * anchor.flowX + (z - tz) * anchor.flowZ!) / Math.max(1e-6, Math.hypot(x - tx, z - tz));
  return smoothstep((side === "upstream" ? -along : along) / 0.7);
}

/**
 * 0 inside any anchor's keep-out: its outline (turned and scaled) plus `inner` × its scale. Outside: with a reach
 * (`ring`), densest at the keep-out and gone at the outline plus `outer` × scale (the strongest anchor counts);
 * without one, 1.
 */
export function foliageAroundWeight(
  anchors: readonly FoliageAnchor[], ring: boolean, x: number, z: number, side?: FoliageAroundParams["side"],
): number {
  let best = ring ? 0 : 1;
  for (const anchor of anchors) {
    const [distance, edge] = anchorDistance(anchor, x, z);
    const inner = edge + anchor.inner * anchor.scale, outer = edge + anchor.outer * anchor.scale;
    if (distance < inner) return 0;
    if (!ring || distance >= outer) continue;
    const t = (distance - inner) / Math.max(1e-6, outer - inner);
    best = Math.max(best, (1 - t * t * (3 - 2 * t)) * anchorSide(anchor, side, x, z));
  }
  return best;
}

/** A generated far block and whether only exact tiles answered its queries. */
export interface GeneratedFoliageBlock extends GeneratedFoliageCell {
  exact: boolean;
}

export interface FoliageBlockRequest {
  formationGeology?: FormationRegion;
  /** Block grid coordinates; a block covers `cellsPerSide²` ring cells. */
  blockX: number;
  blockZ: number;
  /** The rule's ring cell size: the block is generated cell by cell, so a plant sits where the ring puts it. */
  cellSize: number;
  cellsPerSide: number;
  keepFraction: number;
}

/**
 * The ring cells of one block generated and packed together (far billboards draw
 * a block as one batch). Same seeds and cells as the ring, so at the hand-off a
 * billboard stands exactly where its model stood.
 */
export function generateFoliageBlock(
  rule: FoliageRuleParams,
  type: FoliageTypeParams,
  surface: FoliageSurface,
  request: FoliageBlockRequest,
): GeneratedFoliageCell {
  const { blockX, blockZ, cellSize, cellsPerSide, keepFraction } = request;
  surface = withFormationExclusion(surface, request.formationGeology);
  const parts: GeneratedFoliageCell[] = [];
  let count = 0;
  for (let z = 0; z < cellsPerSide; z += 1) {
    for (let x = 0; x < cellsPerSide; x += 1) {
      const cell = generateFoliageCell(rule, type, surface, {
        cellX: blockX * cellsPerSide + x, cellZ: blockZ * cellsPerSide + z, cellSize, keepFraction,
      });
      if (cell.count === 0) continue;
      parts.push(cell);
      count += cell.count;
    }
  }
  const matrices = new Float32Array(count * 16);
  let at = 0;
  for (const part of parts) { matrices.set(part.matrices, at); at += part.matrices.length; }
  return { count, matrices };
}

export interface FoliageFarTintSource {
  rule: FoliageRuleParams;
  type: FoliageTypeParams;
  /** The plants' mean colour, linear RGB 0..1. */
  color: readonly [number, number, number];
  /** Ground one plant's crown covers at scale 1, m². */
  footprint: number;
}

/** Seen low and from far, crowns hide far more ground than they cover from above. */
const FAR_TINT_OVERLAP = 4;

export interface FoliageFarTintMap {
  /** Per global map sample, 0..1: how much ground the plants hide. */
  coverage: Float32Array;
  /** The plants' colour, coverage-weighted over the map (linear RGB). */
  color: [number, number, number];
}

/**
 * Far foliage tint over a terrain's global map: per sample, how much ground
 * the rules' plants hide — `farTint × (1 − e^(−4 · density · footprint · scale²))`
 * where the rule's layer, bands and the type's own limits hold, rules combined
 * as layers over each other — and their mean colour. Null when no rule's type
 * has a far tint.
 */
export function foliageFarTintMap(
  def: TerrainQueryDef & { layers: readonly { id: string }[] },
  global: FoliageGlobalMap,
  sources: readonly FoliageFarTintSource[],
): FoliageFarTintMap | null {
  const active = sources
    .map((source) => ({
      ...source,
      layer: def.layers.findIndex((layer) => layer.id === source.rule.layerId),
      strength: Math.min(1, Math.max(0, source.type.farTint ?? 0)),
      bands: landscapeFoliageRuleIsUnbanded(source.rule) ? null : landscapeFoliageRuleBands(source.rule),
      scale: (source.type.scaleMin[0] + source.type.scaleMax[0]) / 2,
    }))
    .filter((source) => source.strength > 0 && source.layer >= 0);
  if (active.length === 0) return null;
  const { width, height, stride, heights } = global.map;
  const step = stride * def.spacing;
  const texels = width * height;
  const coverage = new Float32Array(texels);
  let r = 0, g = 0, b = 0, sum = 0;
  for (let iz = 0; iz < height; iz += 1) {
    for (let ix = 0; ix < width; ix += 1) {
      const i = iz * width + ix;
      const local = heights[i]!;
      if (!Number.isFinite(local)) continue;
      const x = def.origin[0] + ix * step, z = def.origin[2] + iz * step, y = local;
      const nx = global.normals[i * 3]!, nz = global.normals[i * 3 + 1]!;
      const normal: Vec3 = [nx, Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)), nz];
      const slope = surfaceSlopeDegrees(normal);
      let clear = 1;
      for (const source of active) {
        const weight = global.weights[(Math.floor(source.layer / 4) * texels + i) * 4 + source.layer % 4]! / 255;
        if (weight + 1e-6 < source.rule.minWeight) continue;
        if (!passesFoliageFilters(source.type, { position: [x, y, z], normal })) continue;
        const mask = (source.bands ? terrainMaskAt(source.bands, y, slope, x, z, source.rule.seed | 0) : 1) * foliageRuleWeightMask(source.rule, weight);
        const cover = 1 - Math.exp(-FAR_TINT_OVERLAP * foliageRuleDensity(source.rule) * source.footprint * source.scale * source.scale);
        const alpha = source.strength * cover * mask;
        if (!(alpha > 0)) continue;
        clear *= 1 - alpha;
        r += source.color[0] * alpha; g += source.color[1] * alpha; b += source.color[2] * alpha; sum += alpha;
      }
      coverage[i] = 1 - clear;
    }
  }
  const first = active[0]!.color;
  return { coverage, color: sum > 0 ? [r / sum, g / sum, b / sum] : [first[0], first[1], first[2]] };
}

/** Only generation inputs; asset and landscape identities belong to the caller. */
export interface FoliageRuleParams {
  fixed?: ActiveLock;
  riverCover?: RiverCover;
  riverLocks?: RiverLockContext;
  layerId: string;
  density: number;
  minWeight: number;
  seed: number;
  heightMin?: number;
  heightMax?: number;
  heightFalloff?: number;
  slopeMin?: number;
  slopeMax?: number;
  slopeFalloff?: number;
  noiseAmount?: number;
  noiseScale?: number;
  edgeScale?: number;
  /** Model-space base radius (metres) of upright trunks to seat on slopes. */
  groundRadius?: number;
  /** Paint weight over `minWeight` at which the rule has its full density (absent: at once). */
  fadeIn?: number;
  /** Paint weight above which the rule thins out over `fadeOut` (absent: never). */
  maxWeight?: number;
  fadeOut?: number;
  /** The rule is a share of a stand; `density` is then the whole stand's. */
  stand?: FoliageStandParams;
  /** The rule grows in clusters; `density` stays its average (foliageCluster.ts). A stand's rules share one. */
  cluster?: FoliageClusterParams;
  /** With a water band, `layerId` may be empty. */
  water?: FoliageWaterBand;
  /** Keep land plants out of rivers with active ecosystems on this terrain. */
  avoidWater?: boolean;
  /** Authored paint, erase and exclusion on the lake's terrain. */
  lakeMask?: LakePlacementMask;
  /** The rule grows round another rule's cluster centres and never inside them (PLE-03). */
  around?: FoliageAroundParams;
  /** Place at accepted ground centres of a stand, inheriting their scale and yaw. */
  attached?: FoliageAroundParams["anchors"];
  /** Nothing of this rule stands inside these rules' instances (PRE-10: no fern through a fallen trunk). */
  clear?: FoliageAroundParams["anchors"];
  /** Lay each instance on the two ends its type names (`contacts`) and drop it where it does not fit (foliageRest.ts). */
  restOnEnds?: boolean;
  /** Exclude terrain paint at or above 0.15 (forest, waterside, paths). */
  avoidPaint?: readonly string[];
}

/**
 * Round a `centre` rule's instances (PLE-03: stones and moss round a large rock). The anchor's instances are
 * worked out again here from its rule and type, so the rules need not wait for each other and cells stay
 * independent. Distances are metres at the anchor's scale 1 and grow with each anchor's own scale.
 */
export interface FoliageAroundParams {
  /**
   * The anchors: `centre` rules and the types they place. The members of one stand share its clusters (each
   * cluster's centre grows the member its pick falls to), so a rule round a stand surrounds all of them.
   */
  anchors: { rule: FoliageRuleParams; type: FoliageTypeParams }[];
  /**
   * Nothing of this rule grows closer than this beyond an anchor's base outline (its type's `footprint`, turned
   * with the instance; without one, from its centre). Metres at the anchor's scale 1.
   */
  inner: number;
  /** The rule is densest at `inner` and gone at `outer` beyond the outline; 0: everywhere outside `inner` (it only keeps out). */
  outer: number;
  /** With a reach, beside a river: only on the side the current leaves behind the anchor, or the side it arrives at. */
  side?: "all" | "downstream" | "upstream";
}

/** Water bands, each with a smooth falloff. */
export interface FoliageWaterBand {
  landform?: "island" | "mainland";
  reach?: RiverReachBand;
  /** The water body's actor id. */
  body: string;
  /** Metres below the body's surface (negative: above the water). */
  depth?: LakeBand;
  /** Signed shore distance, metres (> 0 in the water). */
  distance?: LakeBand;
  /** 0 exposed .. 1 sheltered. */
  shelter?: LakeBand;
  /** -1 outer bank .. 1 inner bank of a river. */
  bend?: LakeBand;
  calm?: LakeBand;
  /** "surface": the plant floats on the level, upright (floating leaves). Default "ground". */
  anchor?: "ground" | "surface";
  /** Turn the model's +X toward the water or tangent to the shoreline. */
  orientation?: "towardWater" | "alongShore";
  alignToFlow?: boolean;
  /** Rooted shoots with a surface tip fit the actual water column within their allowed scale. */
  streamHeight?: number;
  /** World metres to lower a ground-anchored instance. */
  groundInset?: number;
}

/** 0..1: how well a point with ground height `ground` fits the band. */
export function foliageWaterMask(band: FoliageWaterBand, sample: FoliageWaterSample, ground: number): number {
  if (band.reach && !ownsRiverPoint(band.reach, sample.reach)) return 0;
  return habitatMask(band, sample, ground);
}

function habitatMask(band: FoliageWaterBand, sample: FoliageWaterSample, ground: number): number {
  if (band.landform && (!(ground > sample.level && sample.distance < 0)
    || sample.island !== (band.landform === "island"))) return 0;
  if (band.alignToFlow && (!(Math.hypot(sample.flowX ?? 0, sample.flowZ ?? 0) > 0.5)
    || !(sample.level > ground && sample.distance > 0) || (sample.channelMargin ?? 0) < 0)) return 0;
  const at = (value: number, b: LakeBand | undefined): number => b ? terrainMaskBand(value, b.min, b.max, b.falloff) : 1;
  let open = at(sample.level - ground, band.depth) * at(sample.distance, band.distance) * at(sample.bend ?? 0, band.bend);
  if (band.calm) open *= at(sample.calm ?? 0, band.calm);
  // A river works its shelter out when asked.
  return open > 0 && band.shelter ? open * at(sample.shelter, band.shelter) : open;
}

/** Instances per m² the rule places at full paint. */
export function foliageRuleDensity(rule: Pick<FoliageRuleParams, "density" | "stand">): number {
  return rule.stand ? rule.density * Math.max(0, rule.stand.to - rule.stand.from) : rule.density;
}

function foliageRuleHasWeightRamps(rule: FoliageRuleParams): boolean {
  return (rule.fadeIn ?? 0) > 0 || (rule.maxWeight ?? 1) < 1;
}

function smoothstep(value: number): number {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

/** 0..1: how much of the rule's density a paint weight (at or over `minWeight`) has. */
export function foliageRuleWeightMask(rule: Pick<FoliageRuleParams, "minWeight" | "fadeIn" | "maxWeight" | "fadeOut">, weight: number): number {
  const fadeIn = rule.fadeIn ?? 0, maxWeight = rule.maxWeight ?? 1, fadeOut = rule.fadeOut ?? 0;
  const into = fadeIn > 0 ? smoothstep((weight - rule.minWeight) / fadeIn) : 1;
  if (maxWeight >= 1 || weight <= maxWeight) return into;
  return fadeOut > 0 ? into * (1 - smoothstep((weight - maxWeight) / fadeOut)) : 0;
}

/** Values an absent {@link FoliageRuleParams} band field stands for. */
export const LANDSCAPE_FOLIAGE_RULE_BAND_DEFAULTS = {
  heightFalloff: 0, slopeMin: 0, slopeMax: 90, slopeFalloff: 0, noiseAmount: 0, noiseScale: 20, edgeScale: 1,
} as const;

/** The rule's bands with every default filled in (open heights are `±Infinity`). */
export function landscapeFoliageRuleBands(rule: FoliageRuleParams): TerrainMaskBands & { edgeScale: number } {
  const d = LANDSCAPE_FOLIAGE_RULE_BAND_DEFAULTS;
  return {
    heightMin: rule.heightMin ?? -Infinity,
    heightMax: rule.heightMax ?? Infinity,
    heightFalloff: rule.heightFalloff ?? d.heightFalloff,
    slopeMin: rule.slopeMin ?? d.slopeMin,
    slopeMax: rule.slopeMax ?? d.slopeMax,
    slopeFalloff: rule.slopeFalloff ?? d.slopeFalloff,
    noiseAmount: rule.noiseAmount ?? d.noiseAmount,
    noiseScale: rule.noiseScale ?? d.noiseScale,
    edgeScale: rule.edgeScale ?? d.edgeScale,
  };
}

/** True when the rule narrows nothing: every candidate keeps full density and scale. */
export function landscapeFoliageRuleIsUnbanded(rule: FoliageRuleParams): boolean {
  const d = LANDSCAPE_FOLIAGE_RULE_BAND_DEFAULTS;
  return rule.heightMin === undefined && rule.heightMax === undefined
    && (rule.slopeMin ?? d.slopeMin) <= 0 && (rule.slopeMax ?? d.slopeMax) >= 90
    && !((rule.noiseAmount ?? 0) > 0);
}
