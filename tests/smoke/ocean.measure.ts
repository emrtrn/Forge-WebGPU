import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { gpuMemory, installGpuMemory, resetGpuPeak } from "./gpuMemory.ts";
import { SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { RENDER_REFS, SMOKE_SCENES } from "./renderScenes.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Step { readonly ran: boolean; readonly gpuMs: number | null; readonly computeMs: number | null }
interface Dev {
  pause(): void;
  step(ms: number, compute?: boolean): Promise<Step>;
  spawn(raw: unknown[]): string[];
  waterResult(actor: string): Promise<string | undefined>;
  moveCamera(x: number, y: number, z: number, look: readonly [number, number, number]): void;
  planarCaptures(): number;
  host(): { world?: { scene: { getObjectByName(name: string): { material: { envMapIntensity: number } } | undefined } } };
}

const ACCEPTANCE_PAIRS = 300;
const BLOCK_FRAMES = 30;
const p95 = (samples: number[]) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1] ?? null;

test("ocean: paired 1080p high GPU and resource measurement", async ({ page, context }, info) => {
  const failures: string[] = [];
  const island = SMOKE_SCENES.find((scene) => scene.id === "island")!;
  const pose = island.poses[2]!;
  const prepare = async (view: Page) => {
    view.on("pageerror", (error) => failures.push(error.message));
    view.on("console", (message) => {
      if ((message.type() === "error" || /GPUValidationError|Error while (?:parsing|validating)|Pipeline.*invalid/.test(message.text()))
        && !isOptionalHlodMiss(message)) failures.push(message.text());
    });
    await installGpuMemory(view);
    await openSmokeLevel(view, island.level, pose);
    await expect(view.locator("canvas[data-forge-ready='1']")).toHaveAttribute("data-forge-backend", "webgpu");
    await view.evaluate(async () => {
      const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
      dev.pause();
      for (let i = 0; i < 20; i++) await dev.step(1000 / 60, true);
    });
  };
  // Hiding water between frames can evict the planar source during selection.
  // Keep the dry and wet worlds separate so the wet capture can stay warm.
  await prepare(page);
  const dryPage = await context.newPage();
  await prepare(dryPage);
  await page.bringToFront();
  const hardware = await page.evaluate(async () => {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info: { vendor: string; architecture: string; device: string; description: string } } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    if (!adapter) return null;
    const { vendor, architecture, device, description } = adapter.info;
    return { vendor, architecture, device, description };
  });
  await resetGpuPeak(page);
  const actor = await page.evaluate(() => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    return dev.spawn([{ id: "act_ffffffffffffffffffffffffffffff77", name: "Measured Ocean", spatiallyLoaded: false, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
      components: { water: { type: "forge.ocean@1", offshorePolicy: "all", offshoreDepth: 40, waves: { seed: 39863 }, reflectionMode: "planar", reflectionQuality: "high" } } }])[0]!;
  });
  await expect.poll(() => page.evaluate((id) => (window as unknown as { __forgeDev: Dev }).__forgeDev.waterResult(id), actor), { timeout: 60_000 }).toBe("Hazır.");
  const planarReady = (view: Page) => view.evaluate(() => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    // The planar variant zeroes the environment intensity when assigned.
    return dev.planarCaptures() > 0 && dev.host().world?.scene.getObjectByName("ocean/Measured Ocean")?.material.envMapIntensity === 0;
  });
  await expect.poll(async () => {
    await page.evaluate(() => (window as unknown as { __forgeDev: Dev }).__forgeDev.step(1000 / 60, true));
    return planarReady(page);
  }, { timeout: 60_000 }).toBe(true);

  const sampleBlock = (view: Page, start: number) => view.evaluate(async ({ start, count, pairs, position, target }) => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    const result: Step[] = [];
    for (let i = start; i < start + count; i++) {
      const travel = Math.max(i, 0) / pairs * 18;
      dev.moveCamera(position[0] + travel, position[1], position[2] - travel * 0.25, target);
      result.push(await dev.step(1000 / 60, true));
    }
    return result;
  }, { start, count: BLOCK_FRAMES, pairs: ACCEPTANCE_PAIRS, position: pose.position!, target: pose.target! });
  const drySamples: Step[] = [];
  const wetSamples: Step[] = [];
  for (let start = -BLOCK_FRAMES; start < ACCEPTANCE_PAIRS; start += BLOCK_FRAMES) {
    const order = (start / BLOCK_FRAMES) % 2 === 0 ? [dryPage, page] : [page, dryPage];
    for (const view of order) {
      await view.bringToFront();
      const frames = await sampleBlock(view, start);
      if (start >= 0) (view === page ? wetSamples : drySamples).push(...frames);
    }
  }
  const base = await gpuMemory(dryPage);
  const wet = await gpuMemory(page);
  const planarSources = await page.evaluate(() => (window as unknown as { __forgeDev: Dev }).__forgeDev.planarCaptures());
  const pairs = wetSamples.flatMap((wet, index) => {
    const dry = drySamples[index];
    return dry?.ran && wet.ran && dry.gpuMs !== null && wet.gpuMs !== null && dry.computeMs !== null && wet.computeMs !== null
      ? [{ render: wet.gpuMs - dry.gpuMs, compute: wet.computeMs - dry.computeMs }] : [];
  });
  const report = {
    revision: git(["rev-parse", "--short", "HEAD"]), hardware, samples: pairs.length, planarSources,
    viewport: SMOKE_VIEWPORT, profile: SMOKE_QUALITY, dpr: 1, sampling: "alternating 30-frame blocks at 60 Hz",
    baselineGpuMs: p95(drySamples.flatMap((dry) => dry.gpuMs !== null && dry.computeMs !== null ? [dry.gpuMs + dry.computeMs] : [])),
    pairedGpuP95Ms: p95(pairs.map(({ render, compute }) => render + compute)),
    renderP95Ms: p95(pairs.map(({ render }) => render)), computeP95Ms: p95(pairs.map(({ compute }) => compute)),
    allocatedMiB: (wet.liveBytes - base.liveBytes) / 1024 ** 2, peakMiB: (wet.peakBytes - base.liveBytes) / 1024 ** 2,
    memory: { base, wet }, failures,
  };
  const dir = join(RENDER_REFS, "runs");
  mkdirSync(dir, { recursive: true });
  const record = JSON.stringify(report, null, 2);
  const prefix = new Date().toISOString().replaceAll(":", "-");
  writeFileSync(join(dir, `${prefix}-ocean.json`), record);
  await info.attach("ocean-measurement", { body: record, contentType: "application/json" });
  console.log(`Ocean GPU p95 +${report.pairedGpuP95Ms} ms, peak +${report.peakMiB} MiB, ${report.samples} paired samples.`);
  expect(failures).toEqual([]);
  expect(pairs).toHaveLength(ACCEPTANCE_PAIRS);
  expect(await planarReady(page)).toBe(true);
});
