import { buildFenceParts, type FenceAssets, type FenceLine, type FencePart } from "../../engine/procgen/structures/placedFence.ts";
import type { FenceRequest, FenceResponse } from "./fenceGeometryWorker.ts";

interface Job extends FenceRequest {
  wanted(): boolean;
  done(parts: FencePart[]): void;
}

export interface FenceBuilder {
  /** Calls `done` with the fence, later; never when it is no longer `wanted` by its turn. */
  build(line: FenceLine, assets: FenceAssets, wanted: () => boolean, done: (parts: FencePart[]) => void): void;
  dispose(): void;
}

/** One worker, one fence at a time; on the main thread where there is no worker, or when it fails. */
export function createFenceBuilder(): FenceBuilder {
  const queue: Job[] = [];
  let worker: Worker | null = null, running: Job | null = null, broken = typeof Worker === "undefined", disposed = false;
  const finish = (job: Job, parts: FencePart[]): void => { if (!disposed && job.wanted()) job.done(parts); };
  const here = (job: Job): void => { if (!disposed && job.wanted()) job.done(buildFenceParts(job.line, job.assets)); };
  const fail = (reason: string): void => {
    if (disposed) return;
    console.warn(`forge render: building fences on the main thread (${reason})`);
    broken = true;
    worker?.terminate();
    worker = null;
    const jobs = [...(running ? [running] : []), ...queue.splice(0)];
    running = null;
    jobs.forEach(here);
  };
  const start = (): Worker => {
    const made = new Worker(new URL("./fenceGeometryWorker.ts", import.meta.url), { type: "module" });
    made.onmessage = ({ data }: MessageEvent<FenceResponse>) => {
      if ("error" in data) { fail(data.error); return; }
      const job = running;
      running = null;
      // The next one is built while this one is taken in.
      pump();
      if (job) finish(job, data.parts);
    };
    made.onerror = (event) => fail(event.message || "the worker failed");
    made.onmessageerror = () => fail("its geometry could not be read");
    return made;
  };
  const pump = (): void => {
    while (!running && queue.length > 0) {
      const job = queue.shift()!;
      if (!job.wanted()) continue;
      running = job;
      try { (worker ??= start()).postMessage({ line: job.line, assets: job.assets } satisfies FenceRequest); }
      catch (error) { fail(String(error)); }
    }
  };
  return {
    build(line, assets, wanted, done) {
      const job: Job = { line, assets, wanted, done };
      if (broken) here(job);
      else { queue.push(job); pump(); }
    },
    dispose() {
      disposed = true;
      queue.length = 0;
      worker?.terminate();
    },
  };
}
