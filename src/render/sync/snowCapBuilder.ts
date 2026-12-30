import { buildSnowCapRequest, type BuiltSnowCap, type SnowCapRequest, type SnowCapResponse } from "./snowCapBuild.ts";

interface Job {
  /** Read when its turn comes: unpacking every waiting model at once would take a frame itself. */
  request(): SnowCapRequest;
  wanted(): boolean;
  done(built: BuiltSnowCap): void;
}

export interface SnowCapBuilder {
  /** Calls `done` with the shell, later; never when it is no longer `wanted` by its turn. */
  build(job: Job): void;
  /** Shells asked for and not built yet. */
  readonly pending: number;
  dispose(): void;
}

/** One worker, one shell at a time; on the main thread where there is no worker, or when it fails. */
export function createSnowCapBuilder(): SnowCapBuilder {
  const queue: Job[] = [];
  let worker: Worker | null = null, running: Job | null = null, broken = typeof Worker === "undefined", disposed = false;
  const here = (job: Job): void => { if (!disposed && job.wanted()) job.done(buildSnowCapRequest(job.request())); };
  const fail = (reason: string): void => {
    if (disposed) return;
    console.warn(`forge render: building snow shells on the main thread (${reason})`);
    broken = true;
    worker?.terminate();
    worker = null;
    const jobs = [...(running ? [running] : []), ...queue.splice(0)];
    running = null;
    jobs.forEach(here);
  };
  const start = (): Worker => {
    const made = new Worker(new URL("./snowCapWorker.ts", import.meta.url), { type: "module" });
    made.onmessage = ({ data }: MessageEvent<SnowCapResponse>) => {
      if ("error" in data) { fail(data.error); return; }
      const job = running;
      running = null;
      if (!disposed && job?.wanted()) job.done(data);
      pump();
    };
    made.onerror = (event) => fail(event.message || "the worker failed");
    made.onmessageerror = () => fail("its geometry could not be read");
    return made;
  };
  const pump = (): void => {
    while (!disposed && !running && queue.length > 0) {
      const job = queue.shift()!;
      if (!job.wanted()) continue;
      running = job;
      try { (worker ??= start()).postMessage(job.request()); } catch (error) { fail(String(error)); }
    }
  };
  return {
    build(job) {
      if (broken) here(job);
      else { queue.push(job); pump(); }
    },
    get pending() { return queue.length + (running ? 1 : 0); },
    dispose() {
      disposed = true;
      queue.length = 0;
      worker?.terminate();
    },
  };
}
