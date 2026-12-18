import type { ActorId } from "../../core/index.ts";
import { splineToPolyline, type ForgeLandscapeSpline } from "../../engine/terrain/landscape.ts";
import { puddleBedHeight, terrainContainsSeed } from "../../engine/terrain/puddleBed.ts";
import { TerrainEditingKey } from "../../engine/terrain/terrainEditing.ts";
import { terrainSplineToWorld } from "../../engine/terrain/terrainSplineData.ts";
import { terrainTileWorldBounds, parseTileKey, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { readLakeTile } from "../../engine/water/lakeTileReads.ts";
import { RIVER_BANK_REACH } from "../../engine/water/riverRibbon.ts";
import type { TerrainData } from "../resources/terrains.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import type { RenderBindingContext } from "../sync/renderBinding.ts";

export function sourceSplines(def: WorldTerrainDef) {
  return (def.splines ?? []).map((spline) => spline.coordinateSpace === "world" ? spline : terrainSplineToWorld(def, spline));
}

export interface WaterTerrain {
  readonly actor: ActorId;
  readonly def: WorldTerrainDef;
  readonly resident: Map<string, TerrainTileData>;
  read(key: string, signal?: AbortSignal): Promise<TerrainTileData>;
  release(): void;
}

export async function findWaterTerrain(ctx: RenderBindingContext, terrainActor: ActorId | null, seed: readonly [number, number], spline: string | null, signal: AbortSignal): Promise<WaterTerrain> {
  for (const { actor, key, component } of ctx.world.componentsOf("forge.terrain")) {
    if (terrainActor && actor.id !== terrainActor) continue;
    const guid = (component as { data?: string | null }).data;
    if (!guid) continue;
    const releaseResource = () => ctx.resources.release(resourceKey.terrain(guid));
    let data: TerrainData;
    try { data = await ctx.resources.terrain(guid); }
    catch (error) {
      releaseResource();
      if (terrainActor || signal.aborted) throw error;
      continue;
    }
    const session = ctx.world.services.get(TerrainEditingKey)?.find(actor.id, key)?.session;
    const def = session?.world.def ?? data.def;
    const matches = spline ? def.splines?.some((value) => value.id === spline) : terrainActor || terrainContainsSeed(def, seed);
    if (signal.aborted || !matches) {
      releaseResource();
      signal.throwIfAborted();
      continue;
    }
    const resident = new Map(data.tiles ?? []);
    for (const [key, tile] of session?.world.tiles ?? []) if (session!.readable(key)) resident.set(key, tile);
    const reader = data.openTiles();
    return {
      actor: actor.id, def: structuredClone(def), resident,
      read: (key, readSignal) => reader.read(key, readSignal ?? signal),
      release() { reader.dispose(); releaseResource(); },
    };
  }
  throw new Error("Suya bağlı bir terrain veya spline bulunamadı.");
}

export async function readWaterBed(terrain: WaterTerrain, keys: readonly string[], signal: AbortSignal) {
  const tiles = new Map<string, TerrainTileData>();
  let next = 0;
  const results = await Promise.allSettled(Array.from({ length: Math.min(4, keys.length) }, async () => {
    while (next < keys.length) {
      signal.throwIfAborted();
      const key = keys[next++]!;
      const tile = terrain.resident.get(key) ?? await readLakeTile(() => terrain.read(key, signal), signal);
      tiles.set(key, tile);
    }
  }));
  signal.throwIfAborted();
  const failure = results.find((result) => result.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  return puddleBedHeight(terrain.def, tiles);
}

/** Tiles under the river's strip and `margin` metres past its widest bank. */
export function riverTiles(def: WorldTerrainDef, spline: ForgeLandscapeSpline, widthScale: number, margin = 0) {
  const reaches = splineToPolyline(spline, 24).map(({ start, end }) => {
    const radius = Math.max(start.width, end.width) * widthScale + RIVER_BANK_REACH + def.spacing + margin;
    return {
      minX: Math.min(start.position[0], end.position[0]) - radius,
      maxX: Math.max(start.position[0], end.position[0]) + radius,
      minZ: Math.min(start.position[2], end.position[2]) - radius,
      maxZ: Math.max(start.position[2], end.position[2]) + radius,
    };
  });
  return def.tiles.filter(({ key }) => {
    const coordinates = parseTileKey(key);
    if (!coordinates) return false;
    const tile = terrainTileWorldBounds(def, coordinates.x, coordinates.z);
    return reaches.some((reach) => reach.maxX >= tile.minX && reach.minX <= tile.maxX && reach.maxZ >= tile.minZ && reach.minZ <= tile.maxZ);
  }).map(({ key }) => key);
}
