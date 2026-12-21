import type { RiverGround } from "../../engine/terrain/riverGround.ts";
import type { RoadGround } from "../../engine/terrain/roadGround.ts";
import type { RoadTerrainPatch } from "../../engine/terrain/roadTerrainCollision.ts";
import type { TerrainTileData, WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import type { RoadTerrainCollisionRequest, RoadTerrainCollisionResponse } from "../../engine/world/workers/roadTerrainCollisionWorker.ts";

interface Job {
  readonly request: RoadTerrainCollisionRequest;
  readonly signal: AbortSignal;
  resolve(patches: RoadTerrainPatch[]): void;
  reject(error: unknown): void;
}

export function roadTerrainCollisionWorker(def: WorldTerrainDef, ground?: RoadGround, riverGround?: RiverGround) {
  if (typeof Worker === "undefined") return null;
  const worker = new Worker(new URL("../../engine/world/workers/roadTerrainCollisionWorker.ts", import.meta.url), { type: "module" });
  const queue: Job[] = [];
  let failure: Error | undefined, running: Job | undefined, serial = 0;
  const stop = (error: Error) => {
    failure = error;
    worker.terminate();
    running?.reject(error);
    running = undefined;
    for (const job of queue.splice(0)) job.reject(error);
  };
  const post = (message: RoadTerrainCollisionRequest) => {
    try { worker.postMessage(message); }
    catch (error) { stop(error instanceof Error ? error : new Error(String(error))); }
  };
  const pump = () => {
    if (running || failure) return;
    while (queue.length) {
      const job = queue.shift()!;
      if (job.signal.aborted) {
        job.reject(job.signal.reason);
        continue;
      }
      running = job;
      post(job.request);
      break;
    }
  };
  worker.onmessage = ({ data }: MessageEvent<RoadTerrainCollisionResponse>) => {
    const job = running;
    if (!job || !("id" in job.request) || job.request.id !== data.id) return;
    running = undefined;
    if (job.signal.aborted) job.reject(job.signal.reason);
    else if ("error" in data) job.reject(new Error(data.error));
    else job.resolve(data.patches);
    pump();
  };
  worker.onerror = event => stop(new Error(event.message || "Road terrain collision worker failed"));
  worker.onmessageerror = () => stop(new Error("Could not decode road terrain collision geometry"));
  post({ def, ground, riverGround });
  return {
    build({ x, z, size, heights }: TerrainTileData, signal: AbortSignal): Promise<RoadTerrainPatch[]> {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        queue.push({ request: { id: ++serial, tile: { x, z, size, heights } }, signal, resolve, reject });
        pump();
      });
    },
    dispose: () => stop(new Error("Road terrain collision worker disposed")),
  };
}
