import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { gpuMemory, installGpuMemory, resetGpuPeak } from "./gpuMemory.ts";
import { RENDER_REFS, SMOKE_SCENES } from "./renderScenes.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Step { readonly gpuMs: number | null; readonly computeMs: number | null; readonly cpuMs: number; readonly submitMs: number | null }
interface Dev {
  pause(): void;
  step(ms: number, compute?: boolean): Promise<Step>;
  spawn(raw: unknown[]): string[];
  destroy(ids: string[]): void;
  waterResult(actor: string): Promise<string | undefined>;
  waterPreview(enabled: boolean): Promise<void>;
  moveCamera(x: number, y: number, z: number, look: readonly [number, number, number]): void;
}

const ACCEPTANCE_PAIRS = 300;
const p95 = (samples: number[]) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1] ?? null;

test("ocean: paired 1080p high GPU and resource measurement", async ({ page }, info) => {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if ((message.type() === "error" || message.text().includes("GPUValidationError")) && !isOptionalHlodMiss(message)) failures.push(message.text());
  });
  await installGpuMemory(page);
  const island = SMOKE_SCENES.find((scene) => scene.id === "island")!;
  const pose = island.poses[2]!;
  await openSmokeLevel(page, island.level, pose);
  const hardware = await page.evaluate(async () => {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info: { vendor: string; architecture: string; device: string; description: string } } | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    if (!adapter) return null;
    const { vendor, architecture, device, description } = adapter.info;
    return { vendor, architecture, device, description };
  });
  await page.evaluate(async () => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    dev.pause();
    for (let i = 0; i < 20; i++) await dev.step(1000 / 60, true);
  });
  const base = await gpuMemory(page);
  await resetGpuPeak(page);
  const actor = await page.evaluate(() => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    return dev.spawn([{ id: "act_ffffffffffffffffffffffffffffff77", spatiallyLoaded: false, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
      components: { water: { type: "forge.ocean@1", offshorePolicy: "all", offshoreDepth: 40, waves: { seed: 39863 }, reflectionMode: "planar", reflectionQuality: "high" } } }])[0]!;
  });
  await expect.poll(() => page.evaluate((id) => (window as unknown as { __forgeDev: Dev }).__forgeDev.waterResult(id), actor), { timeout: 60_000 }).toBe("Hazır.");
  const samples = await page.evaluate(async ({ pairs, position, target }) => {
    const dev = (window as unknown as { __forgeDev: Dev }).__forgeDev;
    const sample = async (enabled: boolean) => { await dev.waterPreview(enabled); return dev.step(1000 / 60, true); };
    const result: { dry: Step; wet: Step }[] = [];
    for (let i = -30; i < pairs; i++) {
      const travel = Math.max(i, 0) / pairs * 18;
      dev.moveCamera(position[0] + travel, position[1], position[2] - travel * 0.25, target);
      const first = await sample(i % 2 !== 0);
      const second = await sample(i % 2 === 0);
      if (i >= 0) result.push(i % 2 === 0 ? { dry: first, wet: second } : { dry: second, wet: first });
    }
    return result;
  }, { pairs: ACCEPTANCE_PAIRS, position: pose.position!, target: pose.target! });
  const wet = await gpuMemory(page);
  await page.evaluate((id) => (window as unknown as { __forgeDev: Dev }).__forgeDev.destroy([id]), actor);
  const pairs = samples.flatMap(({ dry, wet }) => dry.gpuMs !== null && wet.gpuMs !== null && dry.computeMs !== null && wet.computeMs !== null
    ? [{ render: wet.gpuMs - dry.gpuMs, compute: wet.computeMs - dry.computeMs }] : []);
  const report = {
    revision: git(["rev-parse", "--short", "HEAD"]), hardware, samples: pairs.length,
    baselineGpuMs: p95(samples.flatMap(({ dry }) => dry.gpuMs !== null && dry.computeMs !== null ? [dry.gpuMs + dry.computeMs] : [])),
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
});
