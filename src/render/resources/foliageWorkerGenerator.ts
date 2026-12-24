// Foliage ring cells and far blocks generated off the main thread (plan 5c F2): Forge WebGL's
// WorkerFoliageCellGenerator (src/scene/foliageCellGenerator.ts @ forge-webgl-final), grown into a small
// pool. Each worker runs engine/world/workers/foliageWorker.ts (pure, three-free) and holds its own copy of
// every terrain, tile and global map: updates go to all of them before any later job, so whichever worker
// takes a job reads the same tiles. A job goes to the worker with the fewest jobs in flight; matrices are
// transferred back. A level's first fill asks for hundreds of cells at once: one worker generated them one
// after another while the page waited (the 2 km World Builder forest: seconds of an idle main thread).
//
// The same-thread generator mirrors every terrain and tile, so a worker that fails hands the pending jobs
// to it with one warning and the ring never notices.
//
// Lives in the render layer, beside the terrain worker pool (a browser API; `src/engine` stays DOM-free).
// Where `Worker` is missing (Node tests) the same-thread generator runs instead.

import {
  LocalFoliageCellGenerator, foliageGeneratorTerrain, type FoliageBlockJob, type FoliageCellGenerator, type FoliageCellJob, type FoliageGeneratorTerrainDef,
} from "../../engine/foliage/foliageCellGenerator.ts";
import type { FoliageClearing } from "../../engine/foliage/foliageClearing.ts";
import type { FoliageGlobalMap, FoliageWaterSource, GeneratedFoliageBlock, GeneratedFoliageCell } from "../../engine/foliage/proceduralFoliage.ts";
import type { TerrainTileData } from "../../engine/terrain/terrainTypes.ts";
import type { FoliageWorkerRequest, FoliageWorkerResponse } from "../../engine/world/workers/foliageWorker.ts";

const DISPOSED_MESSAGE = "Foliage cell generator disposed";

type PendingJob = { worker: number } & (
  | { kind: "cell"; job: FoliageCellJob; resolve(result: GeneratedFoliageCell): void; reject(error: unknown): void }
  | { kind: "block"; job: FoliageBlockJob; resolve(result: GeneratedFoliageBlock): void; reject(error: unknown): void });

/** Workers for ring cells: a few, leaving cores to the page, the terrain workers and the GPU process. */
export function foliageWorkerCount(): number {
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency ?? 2 : 2;
  return Math.max(1, Math.min(3, cores - 3));
}

/** A pool of workers with mirrored local state and transparent fallback after a failure. */
export class WorkerFoliageCellGenerator implements FoliageCellGenerator {
  private readonly local = new LocalFoliageCellGenerator();
  private readonly pending = new Map<number, PendingJob>();
  private workers: Worker[] = [];
  /** Jobs in flight per worker. */
  private load: number[] = [];
  private nextId = 0;
  private disposed = false;
  private warned = false;

  constructor(count = 1) {
    try {
      for (let index = 0; index < Math.max(1, count); index += 1) {
        const worker = new Worker(new URL("../../engine/world/workers/foliageWorker.ts", import.meta.url), { type: "module" });
        this.workers.push(worker);
        this.load.push(0);
        worker.onmessage = ({ data }: MessageEvent<FoliageWorkerResponse>) => this.answer(worker, data);
        worker.onerror = (event) => {
          event.preventDefault?.();
          this.fallback(new Error(event.message || "Foliage worker failed"));
        };
        worker.onmessageerror = () => this.fallback(new Error("Foliage worker message could not be decoded"));
      }
    } catch (error) { this.fallback(error); }
  }

  setTerrain(terrainId: string, def: FoliageGeneratorTerrainDef): void {
    if (this.disposed) return;
    const reduced = foliageGeneratorTerrain(def);
    this.local.setTerrain(terrainId, reduced);
    this.broadcast(() => ({ type: "terrain", terrainId, def: reduced }));
  }

  setTile(terrainId: string, tile: TerrainTileData): void {
    if (this.disposed) return;
    this.local.setTile(terrainId, tile);
    // Each worker gets its own copy, transferred.
    this.broadcast(() => {
      const copy = { ...tile, heights: tile.heights.slice(), weights: tile.weights.slice() };
      return [{ type: "tile", terrainId, tile: copy }, [copy.heights.buffer as ArrayBuffer, copy.weights.buffer as ArrayBuffer]];
    });
  }

  removeTile(terrainId: string, x: number, z: number): void {
    if (this.disposed) return;
    this.local.removeTile(terrainId, x, z);
    this.broadcast(() => ({ type: "removeTile", terrainId, x, z }));
  }

  removeTerrain(terrainId: string): void {
    if (this.disposed) return;
    this.local.removeTerrain(terrainId);
    this.broadcast(() => ({ type: "removeTerrain", terrainId }));
  }

  setGlobal(terrainId: string, global: FoliageGlobalMap | null): void {
    if (this.disposed) return;
    this.local.setGlobal(terrainId, global);
    this.broadcast(() => ({ type: "global", terrainId, global }));
  }

  setWater(body: string, field: FoliageWaterSource | null): void {
    if (this.disposed) return;
    this.local.setWater(body, field);
    // Structured clone: each worker gets its own copy of the field's arrays.
    this.broadcast(() => ({ type: "water", body, field }));
  }

  setObstacles(body: string, obstacles: Float32Array | null): void {
    if (this.disposed) return;
    this.local.setObstacles(body, obstacles);
    this.broadcast(() => ({ type: "obstacles", body, obstacles }));
  }

  setClearings(clearings: readonly FoliageClearing[]): void {
    if (this.disposed) return;
    this.local.setClearings(clearings);
    this.broadcast(() => ({ type: "clearings", clearings }));
  }

  generate(job: FoliageCellJob): Promise<GeneratedFoliageCell> {
    if (this.disposed) return Promise.reject(new Error(DISPOSED_MESSAGE));
    if (this.workers.length === 0) return this.local.generate(job);
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const worker = this.leastLoaded();
      this.pending.set(id, { worker, kind: "cell", job, resolve, reject });
      this.send(worker, { type: "generate", id, job });
    });
  }

  generateBlock(job: FoliageBlockJob): Promise<GeneratedFoliageBlock> {
    if (this.disposed) return Promise.reject(new Error(DISPOSED_MESSAGE));
    if (this.workers.length === 0) return this.local.generateBlock(job);
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      const worker = this.leastLoaded();
      this.pending.set(id, { worker, kind: "block", job, resolve, reject });
      this.send(worker, { type: "generateBlock", id, job });
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopWorkers();
    this.local.dispose();
    for (const pending of this.pending.values()) pending.reject(new Error(DISPOSED_MESSAGE));
    this.pending.clear();
  }

  private answer(worker: Worker, data: FoliageWorkerResponse): void {
    if (this.disposed || !this.workers.includes(worker)) return;
    if (data.type === "error" && data.id === null) {
      this.fallback(new Error(data.message));
      return;
    }
    if (data.id === null) return;
    const pending = this.pending.get(data.id);
    if (!pending) return;
    this.pending.delete(data.id);
    this.load[pending.worker] = Math.max(0, (this.load[pending.worker] ?? 1) - 1);
    if (data.type !== "generated") pending.reject(new Error(data.message));
    else if (pending.kind === "block") pending.resolve({ count: data.count, matrices: data.matrices, exact: data.exact === true });
    else pending.resolve({ count: data.count, matrices: data.matrices });
  }

  private leastLoaded(): number {
    let best = 0;
    for (let index = 1; index < this.load.length; index += 1) if (this.load[index]! < this.load[best]!) best = index;
    return best;
  }

  private send(worker: number, message: FoliageWorkerRequest): void {
    this.load[worker] = (this.load[worker] ?? 0) + 1;
    try { this.workers[worker]!.postMessage(message); }
    catch (error) { this.fallback(error); }
  }

  /** The same update to every worker, in order; `make` gives each its own message (a tile's copy). */
  private broadcast(make: () => FoliageWorkerRequest | [FoliageWorkerRequest, ArrayBuffer[]]): void {
    for (const worker of this.workers) {
      const made = make();
      const [message, transfer] = Array.isArray(made) ? made : [made, []];
      try { worker.postMessage(message, transfer); }
      catch (error) { this.fallback(error); return; }
    }
  }

  private stopWorkers(): void {
    const workers = this.workers;
    this.workers = [];
    this.load = [];
    for (const worker of workers) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
    }
  }

  private fallback(error: unknown): void {
    if (this.disposed) return;
    this.stopWorkers();
    if (!this.warned) {
      this.warned = true;
      console.warn("Foliage worker failed; using local foliage generation", error);
    }
    for (const [id, pending] of this.pending) {
      const fail = (failure: unknown): void => { if (this.pending.delete(id)) pending.reject(failure); };
      if (pending.kind === "block") {
        this.local.generateBlock(pending.job).then((result) => { if (this.pending.delete(id)) pending.resolve(result); }, fail);
      } else {
        this.local.generate(pending.job).then((result) => { if (this.pending.delete(id)) pending.resolve(result); }, fail);
      }
    }
  }
}

/** A pool of `workers` workers when available, otherwise the same-thread generator. */
export function createFoliageCellGenerator(workers = 1): FoliageCellGenerator {
  return typeof Worker !== "undefined" ? new WorkerFoliageCellGenerator(workers) : new LocalFoliageCellGenerator();
}
