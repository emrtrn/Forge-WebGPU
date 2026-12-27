import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import type { RenderHost } from "../../src/render/host/renderHost.ts";
import { installGpuMemory } from "./gpuMemory.ts";
import { evaluate, type Frame, type Pose } from "./lakeMeasurePage.ts";
import { RENDER_REFS, REPO_ROOT, SMOKE_QUALITY, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { riverSeasonLevel, type RiverSeasonLevel } from "./riverEcosystemScene.ts";
import { RIVER_CAMERA } from "./riverReference.ts";
import type { RiverSeasonState } from "./riverSeasonsShots.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

interface Hooks {
  host(): RenderHost;
  cameraFov(fov: number): void;
}

type AdapterProof = RenderHost["proof"] & { fallbackAdapter: boolean | null };
type OpenSeasonLevel = (page: Page, fixture: RiverSeasonLevel, pose: Pose) => Promise<void>;

export async function recordRiverSeasons(
  part: string, details: object, measure: (open: OpenSeasonLevel) => Promise<void>,
): Promise<void> {
  const date = new Date().toISOString();
  const runs = join(RENDER_REFS, "runs");
  const file = join(runs, `${date.replace(/[:.]/g, "-")}-river-seasons-${part}.json`);
  const errors: string[] = [];
  const proofs: Record<string, AdapterProof> = {};
  const record = {
    schema: 1, date, commit: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain"]) !== "",
    viewport: SMOKE_VIEWPORT, quality: SMOKE_QUALITY, camera: RIVER_CAMERA, proofs, details, errors,
  };
  try {
    await measure(async (page, fixture, pose) => {
      const level = riverSeasonLevel(fixture);
      page.on("pageerror", (error) => errors.push(`${level}: ${error.message}`));
      page.on("console", (message) => {
        if ((message.type() === "error" && !isOptionalHlodMiss(message))
          || /device lost|foliage worker failed|not drawn|not read|validation error|not a placed One per Cluster/i.test(message.text())) {
          errors.push(`${level}: ${message.text()}`);
        }
      });
      await installGpuMemory(page);
      await openSmokeLevel(page, level, pose);
      const proof = await evaluate(page, (dev, camera) => {
        const hooks = dev as unknown as Hooks;
        hooks.cameraFov(camera.fov);
        dev.setHour(camera.hour);
        dev.setWeather("clear", 0);
        dev.setWeatherDrivesSurface(false);
        const host = hooks.host();
        const backend = host.renderer.backend as { device?: { adapterInfo?: { isFallbackAdapter?: boolean } } };
        return { ...host.proof, fallbackAdapter: backend.device?.adapterInfo?.isFallbackAdapter ?? null };
      }, RIVER_CAMERA);
      proofs[level] = proof;
      await expect(page.locator("canvas[data-forge-backend='webgpu']")).toBeVisible();
      expect(proof.backend).toBe("webgpu");
      const adapter = Object.values(proof.adapter ?? {}).filter(Boolean).join(" ");
      expect(adapter, "the active adapter identifies itself").not.toBe("");
      expect(adapter).not.toMatch(/swiftshader|software|fallback|llvmpipe|warp|microsoft basic/i);
      expect(proof.fallbackAdapter).not.toBe(true);
      expect(await evaluate(page, (dev) => dev.environmentState(), null), "the level has a World Environment").not.toBeNull();
    });
    expect(errors).toEqual([]);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
    throw error;
  } finally {
    mkdirSync(runs, { recursive: true });
    const assertions = test.info().errors.map(({ message }) => message);
    writeFileSync(file, `${JSON.stringify({ ...record, assertions }, null, 2)}\n`);
    console.log(`record: ${file}`);
  }
}

export const setRiverSeason = (page: Page, target: Pick<RiverSeasonState, "season" | "snowCoverage">) =>
  evaluate(page, (dev, { season, snowCoverage }) => {
    dev.setSeason(season);
    dev.setSurface({ snowCoverage, wetness: 0, snowDepth: 0 });
  }, target);

export const riverEnvironment = (page: Page) => evaluate(page, (dev) => dev.environmentState(), null);

export async function riverPlacement(page: Page) {
  return evaluate(page, async (dev) => {
    const ring = await dev.gpuDriven.level();
    if (!ring || ring.cells === undefined || ring.pending !== 0) throw new Error("The foliage ring is not settled");
    return { ring: { cells: ring.cells, instances: ring.instances }, transforms: dev.gpuDriven.levelInstances() };
  }, null);
}

interface Layer { id: string; foliageType: string; category: string }
export function riverLayerGroups(profile: RiverSeasonLevel["profile"]) {
  const file = join(REPO_ROOT, "content/packs/starter/ecosystems", profile + ".riverecosystem.json");
  const { layers } = JSON.parse(readFileSync(file, "utf8")) as { layers: Layer[] };
  const groups = new Map<string, Layer[]>();
  for (const layer of layers) {
    const group = groups.get(layer.foliageType) ?? [];
    group.push(layer);
    groups.set(layer.foliageType, group);
  }
  // The counters are shared when multiple layers use the same foliage type.
  return [...groups].map(([type, group]) => ({
    type, label: group.map(({ id }) => id).join("+"), layers: group,
    fixed: group.some(({ category, id }) => ["rocks", "gravel", "deadwood"].includes(category) || /^(bank|cut)-roots/.test(id)),
  }));
}

export async function riverDrawCounts(page: Page, groups: ReturnType<typeof riverLayerGroups>) {
  const layersByType = Object.fromEntries(groups.map(({ type, label }) => [type, label]));
  const batches = await evaluate(page, async (dev, labels) => {
    const { gpuDriven, renderer } = (dev as unknown as Hooks).host();
    const main = gpuDriven.lastViews.find(({ role }) => role === "main");
    if (!main) throw new Error("The main view was not drawn");
    const counts = [];
    for (const batch of gpuDriven.lastBatches) {
      if (!batch.name.startsWith("foliage/")) continue;
      const type = batch.name.split("/")[1]?.split("#")[0];
      const layer = type && labels[type];
      const view = batch.viewLayers.indexOf(main.layer);
      if (!layer || view < 0) continue;
      const lods = await batch.readCounts(renderer, view);
      counts.push({ batch: batch.name, layer, lods, drawn: lods.reduce((sum, count) => sum + count, 0) });
    }
    return counts;
  }, layersByType);
  const byLayer = Object.fromEntries(groups.map(({ label }) => [label, 0]));
  for (const { layer, drawn } of batches) byLayer[layer]! += drawn;
  const fixed = Object.fromEntries(groups.filter(({ fixed }) => fixed).map(({ label }) => [label, byLayer[label]!]));
  return { batches, byLayer, fixed };
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2;
}

export function plainFrameCost(samples: Frame[]) {
  const plain = samples.filter(({ capture }) => !capture);
  if (!plain.length) throw new Error("No plain frames were sampled");
  return {
    plainFrames: plain.length, captureFrames: samples.length - plain.length,
    gpuMedianMs: median(plain.map(({ gpuMs }) => gpuMs)), submitMedianMs: median(plain.map(({ submitMs }) => submitMs)),
  };
}
