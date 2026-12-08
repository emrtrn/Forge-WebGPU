// Lake plants hitch (P0 follow-up, 2026-12-08): a low flight onto a lake with an ecosystem and a planar
// reflection. The project is FORGE_REFERENCE_ROOT's webgpu-scenes (a copy of the reference editor's, with
// the World Builder 1 km level); the smoke server and profile, paused and stepped at 60 Hz, headed real WebGPU.
// Per frame: wall time until the GPU queue is done, CPU, the pipelines made (sync / async, with their
// target formats: a reflection draws into one rgba16float target, the main pass into its MRT), the
// GPU-driven views and the scripts of Long Animation Frames. Not in the gate or CI.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { RENDER_REFS, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { installGpuApiLog } from "./gpuApiLog.ts";
import { isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LEVEL = process.env.FORGE_LAKE_LEVEL ?? "content/levels/1km";
/** lake-1 of the 1 km world (its water actor's position). */
const LAKE: [number, number, number] = [266.5, -0.17, -1577.8];
const FAR = Number(process.env.FORGE_LAKE_FAR ?? 500), NEAR = 30, HEIGHT = 6;
const STEPS = Number(process.env.FORGE_LAKE_STEPS ?? 600);
const RUNS = Number(process.env.FORGE_LAKE_RUNS ?? 2);

const forge = <T>(page: Page, run: string, arg?: unknown): Promise<T> =>
  page.evaluate(([source, value]) => (new Function("dev", "arg", `return (${source})(dev, arg);`) as (dev: unknown, arg: unknown) => unknown)(
    (window as unknown as { __forgeDev: unknown }).__forgeDev, value), [run, arg] as const) as Promise<T>;

interface Frame {
  distance: number; wallMs: number; cpuMs: number; gpuMs: number | null;
  sync: string[]; async: number; modules: number; views: string; batches: number; scripts: string[]; objects: string[]; asked: string;
}

const frame = (page: Page, camera: { at: [number, number, number]; look: [number, number, number] } | null) =>
  forge<Omit<Frame, "distance">>(page, `async (d, a) => {
    const log = window.__pipelines; const from = window.__pipelinesSeen ?? 0;
    window.__loaf ??= (() => { const seen = []; new PerformanceObserver((list) => seen.push(...list.getEntries())).observe({ type: "long-animation-frame", buffered: false }); return seen; })();
    const loafFrom = window.__loaf.length;
    // Which object and material each synchronous render pipeline was made for (three's backend, test-only).
    const backend = d.host()?.renderer.backend;
    if (backend && !backend.__forgeTagged) {
      backend.__forgeTagged = true; window.__syncObjects = [];
      const original = backend.createRenderPipeline.bind(backend);
      backend.createRenderPipeline = (ro, promises) => {
        if (promises) {
          window.__asyncObjects ??= [];
          window.__asyncObjects.push(/ camera[0-9]/.test(ro.object.name) ? "batch-camera-view" : (ro.context?.textures?.length === 1 ? "other-reflection" : "other-main"));
        }
        if (!promises) {
          const chain = []; for (let o = ro.object; o && chain.length < 4; o = o.parent) chain.push(o.name || o.type);
          const target = ro.context?.textures?.map((t) => t.type + "/" + (t.name || "")).join(",") ?? "canvas";
          window.__syncObjects.push(chain.join(" < ") + " | " + (ro.material.name || ro.material.type) + " | rt " + target + " | mrt " + !!ro.context?.mrt + " | cam " + (ro.camera?.name || ro.camera?.type));
        }
        return original(ro, promises);
      };
    }
    const objectsFrom = window.__syncObjects?.length ?? 0;
    const asyncFrom = window.__asyncObjects?.length ?? 0;
    if (a) d.moveCamera(a.at[0], a.at[1], a.at[2], a.look);
    const started = performance.now();
    const step = await d.step(1000 / 60);
    await d.host()?.renderer.backend.device.queue.onSubmittedWorkDone();
    const wallMs = performance.now() - started;
    await new Promise((r) => setTimeout(r, 0));
    const events = log.slice(from); window.__pipelinesSeen = log.length;
    const pipelines = events.filter((e) => e.name.includes("Pipeline"));
    const host = d.host();
    const views = (host?.gpuDriven.lastViews ?? []).map((v) => v.role[0]).join("");
    const scripts = window.__loaf.slice(loafFrom).flatMap((e) => e.scripts.filter((s) => s.duration > 5)
      .map((s) => Math.round(s.duration) + "ms " + (s.sourceFunctionName || s.invoker || "?") + " " + (s.sourceURL || "").split("/").pop() + ":" + s.sourceCharPosition));
    return { wallMs, cpuMs: step.cpuMs, gpuMs: step.gpuMs,
      sync: pipelines.filter((e) => e.sync).map((e) => Math.round(e.ms) + "ms " + e.name.replace("create", "") + " " + e.label),
      async: pipelines.filter((e) => !e.sync).length, modules: events.filter((e) => e.name === "createShaderModule").length,
      views, batches: host?.gpuDriven.stats().batches ?? 0, scripts, objects: (window.__syncObjects ?? []).slice(objectsFrom),
      asked: Object.entries((window.__asyncObjects ?? []).slice(asyncFrom).reduce((m, k) => (m[k] = (m[k] ?? 0) + 1, m), {})).map(([k, n]) => k + ":" + n).join(" ") };
  }`, camera);

const r = (v: number) => Math.round(v * 10) / 10;
function summary(frames: readonly Frame[]) {
  const walls = frames.map((f) => f.wallMs).sort((a, b) => a - b);
  const q = (p: number) => walls[Math.min(walls.length - 1, Math.ceil(p * walls.length) - 1)] ?? 0;
  return {
    frames: frames.length, median: r(q(0.5)), p99: r(q(0.99)), max: r(walls.at(-1) ?? 0),
    over: { 33: frames.filter((f) => f.wallMs > 33.3).length, 50: frames.filter((f) => f.wallMs > 50).length, 100: frames.filter((f) => f.wallMs > 100).length },
    syncPipelines: frames.reduce((s, f) => s + f.sync.length, 0),
    slowest: [...frames].sort((a, b) => b.wallMs - a.wallMs).slice(0, 8).map((f) => ({
      distance: r(f.distance), wallMs: r(f.wallMs), cpuMs: r(f.cpuMs), gpuMs: f.gpuMs === null ? null : r(f.gpuMs), views: f.views, batches: f.batches,
      async: f.async, modules: f.modules, sync: f.sync, scripts: f.scripts })),
    asked: frames.filter((f) => f.asked).map((f) => ({ distance: r(f.distance), wallMs: r(f.wallMs), asked: f.asked })),
    syncFrames: frames.filter((f) => f.sync.length > 0 || f.objects.length > 0).map((f) => ({ distance: r(f.distance), wallMs: r(f.wallMs), views: f.views, sync: f.sync, objects: f.objects })),
  };
}

test.use({ viewport: SMOKE_VIEWPORT });

test("lake hitch: low flight onto a lake with plants and a planar reflection", async ({ page }) => {
  test.setTimeout(1_200_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text()); });
  await page.addInitScript(installGpuApiLog);
  const start: [number, number, number] = [LAKE[0], LAKE[1] + HEIGHT + FAR * 0.03, LAKE[2] + FAR];
  await openSmokeLevel(page, LEVEL, { id: "lake", position: start, target: [LAKE[0], LAKE[1], LAKE[2]] } as Parameters<typeof openSmokeLevel>[2]);
  await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
  await page.waitForTimeout(1500);
  await forge(page, "(d) => d.pause()");
  // The start pose settles: its own first views are not the lake's.
  for (let i = 0; i < 120; i += 1) await frame(page, null);

  const runs = [];
  for (let run = 0; run < RUNS; run += 1) {
    const frames: Frame[] = [];
    for (let i = 0; i < STEPS; i += 1) {
      const distance = FAR + (NEAR - FAR) * (i / (STEPS - 1));
      const at: [number, number, number] = [LAKE[0], LAKE[1] + HEIGHT + distance * 0.03, LAKE[2] + distance];
      frames.push({ distance, ...(await frame(page, { at, look: [LAKE[0], LAKE[1], LAKE[2] - 40] })) });
    }
    runs.push({ run, ...summary(frames) });
    // Back out of the lake's reach before the next run (its plants stay loaded: a warm run).
    await forge(page, "(d, a) => d.moveCamera(a[0], a[1], a[2], a[3])", [start[0], start[1], start[2] + 400, [start[0], start[1], start[2] + 800]]);
    for (let i = 0; i < 60; i += 1) await frame(page, null);
  }
  const record = { date: new Date().toISOString(), level: LEVEL, lake: LAKE, route: { far: FAR, near: NEAR, steps: STEPS }, runs };
  console.log(JSON.stringify(record, null, 2));
  mkdirSync(join(RENDER_REFS, "runs"), { recursive: true });
  writeFileSync(join(RENDER_REFS, "runs", `${new Date().toISOString().replace(/[:.]/g, "-")}-lake-hitch.json`), `${JSON.stringify(record, null, 2)}\n`);
  expect(errors).toEqual([]);
});
