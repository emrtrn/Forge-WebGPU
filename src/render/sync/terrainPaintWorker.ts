import { generatedRegions, type GeneratedGround } from "../../engine/terrain/generatedGround.ts";
import type { SurfaceBounds } from "../../engine/terrain/terrainSurfacePages.ts";
import { terrainSourceQueryDef } from "../../engine/terrain/terrainRenderSource.ts";
import { TERRAIN_MAX_LAYERS, tileKey, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { openPaintCache, paintDigest, paintSourceKey } from "./terrainPaintCache.ts";
import { packPaintPage, samplePaintPage } from "./terrainPaintPage.ts";

export interface PaintSetup { def: WorldTerrainDef; ground: GeneratedGround; quads: number }
export interface PaintRequest {
  id: number; bounds: SurfaceBounds; ox: number; oz: number; regions: string[];
  tiles: string[]; changed: Omit<TerrainTileData, "heights">[]; removed: string[];
}
export type PaintReply = { id: number; data: Uint16Array; waiting: boolean; cached: boolean } | { error: string };

const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent<PaintSetup | PaintRequest>) => void;
  postMessage(reply: PaintReply, transfers?: Transferable[]): void;
};

function createBaker({ def, ground, quads }: PaintSetup) {
  const byId = new Map(generatedRegions(def, ground).map(region => [region.id, region]));
  const keys = new Set(def.tiles.map(tile => tile.key));
  const local = terrainSourceQueryDef(def);
  const samples = new Float32Array((quads + 1) ** 2 * TERRAIN_MAX_LAYERS);
  const weights = new Map<string, TerrainTileData>();
  const revisions = new Map<string, Promise<string>>();
  const tiles = { tile: (x: number, z: number) => weights.get(tileKey(x, z)) };
  const heights = new Float32Array(0); // Only weights are read.
  let cache: Awaited<ReturnType<typeof openPaintCache>> = null;
  let identity = "";
  const opening = openPaintCache().then(async db => {
    if (!db) return;
    identity = await paintSourceKey(def, ground, quads);
    cache = db;
  }).catch(() => {});
  // Browser storage is optional. Never stall the worker behind a locked database.
  const ready = Promise.race([opening, new Promise<void>(resolve => setTimeout(resolve, 200))]);

  return async (job: PaintRequest) => {
    const { id, bounds, ox, oz } = job;
    for (const key of job.removed) { weights.delete(key); revisions.delete(key); }
    for (const tile of job.changed) {
      const key = tileKey(tile.x, tile.z);
      weights.set(key, { ...tile, heights });
      revisions.delete(key);
    }
    await ready;
    let key: string | undefined;
    if (cache) {
      try {
        const inputs = await Promise.all(job.tiles.map(async name => {
          const tile = weights.get(name);
          if (!tile) return [name, null];
          let hash = revisions.get(name);
          if (!hash) {
            hash = paintDigest(tile.weights as Uint8Array<ArrayBuffer>);
            revisions.set(name, hash);
          }
          return [name, tile.size, tile.layerCount, await hash];
        }));
        key = JSON.stringify([identity, bounds, ox, oz, job.regions, inputs]);
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const data = await Promise.race([cache.read(key, samples.length), new Promise<null>(resolve => {
          timeout = setTimeout(() => { cache = null; resolve(null); }, 150);
        })]);
        clearTimeout(timeout);
        if (data) {
          scope.postMessage({ id, data, waiting: false, cached: true }, [data.buffer]);
          return;
        }
      } catch { cache = null; }
    }
    const regions = job.regions.map(name => {
      const region = byId.get(name);
      if (!region) throw new Error("Unknown generated paint region " + name);
      return region;
    });
    const result = samplePaintPage(regions, bounds, quads, local, tiles, keys, ox, oz, samples);
    const data = result.painted ? packPaintPage(samples, quads) : new Uint16Array();
    if (cache && key && !result.waiting) {
      try { cache.write(key, data); } catch { cache = null; }
    }
    scope.postMessage({ id, data, waiting: result.waiting, cached: false }, [data.buffer]);
  };
}

// Tile updates and page reads must remain ordered across asynchronous cache reads.
let bake: ReturnType<typeof createBaker>;
let queue = Promise.resolve();
scope.onmessage = ({ data }) => {
  queue = queue.then(() => {
    if ("def" in data) bake = createBaker(data);
    else return bake(data);
  }).catch((error: unknown) => scope.postMessage({ error: String(error) }));
};
