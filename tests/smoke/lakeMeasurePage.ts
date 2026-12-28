// Shared camera poses, settling and frame sampling for the lake measurements.
import type { Page } from "@playwright/test";
import type { WorldEnvironmentState } from "../../src/engine/environment/environmentResolve.ts";
import type { PlantSeason } from "../../src/engine/plant/plantResponse.ts";

type Vec = [number, number, number];
export interface Pose { id: string; position: Vec; target: Vec }
export const POSES: readonly Pose[] = [
  { id: "lake-1", position: [154.9, 44.54, 60.9], target: [109, 6.29, 15] },
  { id: "lake-2", position: [142.2, 51.52, -115.8], target: [90, 8.02, -168] },
  { id: "lake-1-bank", position: [133.37, 10.69, 28.55], target: [135.39, 6.69, 39.68] },
];
export const HOME = POSES[0]!;
export const AWAY: Pose = { id: "away", position: [HOME.position[0] + 6000, HOME.position[1], HOME.position[2]], target: [HOME.position[0] + 6050, HOME.position[1] - 5, HOME.position[2]] };

export interface Frame { at: number; capture: boolean; cpuMs: number; submitMs: number; cullMs: number; computeMs: number; renderMs: number; gpuMs: number; gpuComputeMs: number; draws: number; dispatches: number }
interface Counted { instances: number; pending?: number; cells?: number; blocks?: number; rings?: number }
interface Dev {
  pause(): void; resume(): void;
  moveCamera(x: number, y: number, z: number, target: Vec): void;
  setWeather(id: string, intensity?: number): void; setSeason(season: PlantSeason): void; setHour(hour: number): void;
  setWeatherDrivesSurface(on: boolean): void;
  setSurface(surface: { snowCoverage: number; wetness?: number; snowDepth?: number }): void;
  transitionSeason(request: { season: PlantSeason; seconds: number }): void;
  environmentState(): Readonly<WorldEnvironmentState> | null;
  streaming(): { cache?: { pending: number; entries: number }; gpu?: { geometries: number; textures: number } | null };
  step(ms: number, compute: boolean): Promise<{ ran: boolean; cpuMs: number; gpuMs: number | null; computeMs: number | null; submitMs: number | null }>;
  gpuDriven: {
    level(): Promise<Counted | null>;
    levelFar(): Promise<Counted | null>;
    levelInstances(): Record<string, { count: number; digest: number }>;
    stats(): { batches: number; groups: number; instances: number } | null;
  };
  host(): {
    renderer: { compute(...args: unknown[]): unknown; info: { autoReset: boolean; reset(): void; render: { drawCalls: number } } };
    gpuDriven: { cull(...args: unknown[]): unknown; lastDraws: number; lastViews: { role: string }[]; lastBatches: { name: string; lastDraws: number }[] };
  };
}

export const evaluate = <A, T>(page: Page, run: (dev: Dev, arg: A) => T | Promise<T>, arg: A): Promise<T> =>
  page.evaluate(([source, value]) => (new Function("dev", "arg", `return (${source})(dev, arg);`) as (dev: unknown, arg: unknown) => T)(
    (window as unknown as { __forgeDev: unknown }).__forgeDev, value), [run.toString(), arg] as const) as Promise<T>;

export const state = (page: Page) => evaluate(page, async (dev) => {
  const { cache, gpu } = dev.streaming(), batches = dev.gpuDriven.stats();
  return { pending: cache?.pending ?? 0, entries: cache?.entries ?? 0, three: gpu, ring: await dev.gpuDriven.level(), far: await dev.gpuDriven.levelFar(), batches: batches && { batches: batches.batches, groups: batches.groups, instances: batches.instances } };
}, null);

/** The camera at `pose`, running until nothing is pending and the counts hold over four polls; then paused. `far: false` does not wait for the far trees. */
export async function settle(page: Page, pose: Pose, far = true) {
  await page.bringToFront();
  await evaluate(page, (dev, { position: [x, y, z], target }) => { dev.moveCamera(x, y, z, target); dev.resume(); }, pose);
  let last = "", same = 0;
  // Five minutes: back from 6 km, a 2 km world's far trees fill a block or two a second.
  for (let i = 0; i < 500 && same < 4; i += 1) {
    await page.waitForTimeout(600);
    const next = await state(page), key = JSON.stringify(far ? next : { ...next, far: null, batches: null });
    same = next.pending === 0 && next.ring !== null && next.ring.pending === 0 && key === last ? same + 1 : 0;
    last = key;
  }
  if (same < 4) throw new Error(`${pose.id} did not settle: ${last}`);
  await evaluate(page, (dev) => dev.pause(), null);
  return JSON.parse(last) as Awaited<ReturnType<typeof state>>;
}

/** `count` stepped frames after `warm`; the parts of the submission as frameParts.ts splits it. */
export const frames = (page: Page, warm: number, count: number): Promise<Frame[]> => evaluate(page, async (dev, { warm, count }) => {
  const { renderer, gpuDriven } = dev.host();
  const { compute, info } = renderer;
  const { cull } = gpuDriven;
  let culling = false, calls = 0, dispatches = 0, cullMs = 0, computeMs = 0;
  renderer.compute = (...args) => {
    const began = performance.now();
    const result = compute.apply(renderer, args);
    calls += 1;
    if (culling) { computeMs += performance.now() - began; dispatches += Array.isArray(args[0]) ? args[0].length : 1; }
    return result;
  };
  gpuDriven.cull = (...args) => {
    const began = performance.now();
    culling = true;
    try { return cull.apply(gpuDriven, args); } finally { culling = false; cullMs += performance.now() - began; }
  };
  info.autoReset = false;
  try {
    const out: Frame[] = [];
    for (let i = -warm; i < count; i += 1) {
      info.reset();
      calls = dispatches = cullMs = computeMs = 0;
      const step = await dev.step(1000 / 60, true);
      if (i < 0) continue;
      if (!step.ran || step.gpuMs === null || step.submitMs === null) throw new Error(`frame ${i}: ${JSON.stringify(step)}`);
      const gpuComputeMs = calls > 0 ? step.computeMs ?? 0 : 0, at = Date.now();
      out.push({ at, capture: gpuDriven.lastViews.some(({ role }) => role === "camera"), cpuMs: step.cpuMs, submitMs: step.submitMs,
        cullMs: cullMs - computeMs, computeMs, renderMs: step.submitMs - cullMs, gpuMs: step.gpuMs + gpuComputeMs, gpuComputeMs,
        draws: info.render.drawCalls + gpuDriven.lastDraws, dispatches });
    }
    return out;
  } finally {
    renderer.compute = compute;
    gpuDriven.cull = cull;
    info.autoReset = true;
  }
}, { warm, count });
