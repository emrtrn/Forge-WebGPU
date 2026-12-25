import type { ActorId } from "../../core/index.ts";
import { puddleBedHeight, terrainContainsSeed } from "../../engine/terrain/puddleBed.ts";
import { generatedRegions, type GeneratedGround } from "../../engine/terrain/generatedGround.ts";
import { TerrainEditingKey } from "../../engine/terrain/terrainEditing.ts";
import { parseTileKey, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { readLakeTile } from "../../engine/water/lakeTileReads.ts";
import type { TerrainData } from "../resources/terrains.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import type { RenderBindingContext } from "../sync/renderBinding.ts";
import { terrainSurface, type TerrainSurface } from "../sync/terrainSurfaces.ts";

export interface WaterTerrain {
  readonly actor: ActorId;
  readonly def: WorldTerrainDef;
  readonly resident: Map<string, TerrainTileData>;
  read(key: string, signal?: AbortSignal): Promise<TerrainTileData>;
  /** The generated detail the terrain is drawn with, or will be before its first draw. Read it after the tiles: one that changed drops it. */
  ground(): GeneratedGround | undefined;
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
      ground() {
        const live = terrainSurface(ctx.scene, actor.id);
        if (live) return live.generatedGround();
        const { roadSurface, riverSurface } = session?.generatedSurface() ?? data;
        const road = roadSurface?.ground, river = riverSurface?.ground;
        if (!ctx.computeRenderer || (!road && !river)) return undefined;
        return { ...(river ? { river } : {}), ...(road ? { road } : {}) };
      },
      release() { reader.dispose(); releaseResource(); },
    };
  }
  throw new Error("Suya bağlı bir terrain veya spline bulunamadı.");
}

/** Prefer the ring's live terrain. Only open a reader if a cell extends beyond the resident tiles. */
export async function readPlantingTiles(ctx: RenderBindingContext, actor: ActorId, surface: Pick<TerrainSurface, "tiles">,
  keys: Iterable<string>, signal: AbortSignal, check: () => void) {
  const tiles = new Map<string, TerrainTileData>(), missing: string[] = [];
  const session = ctx.world.services.get(TerrainEditingKey)?.find(actor)?.session;
  for (const key of keys) {
    const { x, z } = parseTileKey(key)!;
    const tile = surface.tiles.tile(x, z) ?? session?.edited.get(key);
    if (tile) tiles.set(key, tile);
    else missing.push(key);
  }
  if (missing.length) {
    const terrain = await findWaterTerrain(ctx, actor, [0, 0], null, signal);
    try {
      for (const [key, tile] of await readWaterTiles(terrain, missing, signal, check)) tiles.set(key, tile);
    } finally { terrain.release(); }
  }
  return tiles;
}

async function readWaterTiles(terrain: WaterTerrain, keys: readonly string[], signal: AbortSignal, check?: () => void) {
  const tiles = new Map<string, TerrainTileData>();
  let next = 0;
  const results = await Promise.allSettled(Array.from({ length: Math.min(4, keys.length) }, async () => {
    while (next < keys.length) {
      signal.throwIfAborted();
      check?.();
      const key = keys[next++]!;
      const tile = terrain.resident.get(key) ?? await readLakeTile(() => terrain.read(key, signal), signal);
      tiles.set(key, tile);
    }
  }));
  signal.throwIfAborted();
  const failure = results.find((result) => result.status === "rejected");
  if (failure?.status === "rejected") throw failure.reason;
  return tiles;
}

/** With `detail` the bed is the drawn and collided one, else the saved tiles. */
export async function readWaterBed(terrain: WaterTerrain, keys: readonly string[], signal: AbortSignal, detail = false) {
  const tiles = await readWaterTiles(terrain, keys, signal);
  return puddleBedHeight(terrain.def, tiles, detail ? generatedRegions(terrain.def, terrain.ground()) : []);
}
