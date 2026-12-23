import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId } from "../../../src/core/index.ts";
import { WORLD_ENVIRONMENT_TAG } from "../../../src/engine/forgeImport/environment.ts";
import { worldLevel } from "../../../src/engine/worldbuilder/build/worldLevel.ts";
import { writeWorld } from "../../../tools/world/worldWrite.ts";
import { REPO_ROOT, SMOKE_PORT } from "../renderPaths.ts";
import { isOptionalHlodMiss } from "../smokePage.ts";

export async function prepareStarter(prefix) {
  const base = join(REPO_ROOT, ".forge-cache", "tge");
  await mkdir(base, { recursive: true });
  const run = await mkdtemp(join(base, prefix));
  const projectRoot = join(run, "starter");
  await cp(join(REPO_ROOT, "samples", "starter"), projectRoot, {
    recursive: true, filter: path => !/[\\/](\.forge(?:-cache|-journal|-staging|-session)?|node_modules)([\\/]|$)/.test(path),
  });
  const manifest = join(projectRoot, "forge.project.json");
  const project = JSON.parse(await readFile(manifest, "utf8"));
  project.contentPacks = [...new Set([...project.contentPacks, "worldbuilder"])];
  await writeFile(manifest, JSON.stringify(project, null, 2));
  return { run, projectRoot };
}

export function baselineWorld(landform, seed) {
  return { size: "1km", landform, seed, mountainHeight: "medium", cover: "meadow",
    settlements: [], lakes: 0, rivers: 0, ...(landform === "coast" ? { seaSide: "west" } : {}) };
}

export const digest = value => createHash("sha256").update(value).digest("hex");

export function tileFingerprint(build) {
  const tiles = [...build.tileBytes].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bytes]) => [key, digest(bytes)]);
  return { tileCount: tiles.length, tiles: digest(JSON.stringify(tiles)), global: digest(build.globalBytes) };
}

export function stats(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = p => sorted[Math.ceil(sorted.length * p) - 1];
  return { samples: sorted.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
    median: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), max: sorted.at(-1) };
}

export function writeBareLevel(project, folder, build) {
  const level = worldLevel({ ...build, groups: [], foliage: [] }, { levelId: createId("level"), terrainId: "terrain" });
  return writeWorld(project, { folder, level, tileBytes: build.tileBytes, globalBytes: build.globalBytes });
}

export async function withCaptureServer(run, capture, { engineRoot = REPO_ROOT, port = SMOKE_PORT, cache = "vite" } = {}) {
  const { createServer } = await import("vite");
  process.env.FORGE_PROJECT_ROOT = join(run, "starter");
  const server = await createServer({ root: engineRoot, configFile: join(engineRoot, "vite.config.ts"),
    configLoader: "native", cacheDir: join(run, cache),
    optimizeDeps: { entries: ["index.html"] },
    server: { host: "127.0.0.1", port, strictPort: true,
      watch: { ignored: ["**/.forge-cache/**"] }, hmr: false } });
  try {
    await server.listen();
    return await capture(server.resolvedUrls.local[0]);
  } finally {
    await server.close();
  }
}

export async function withCaptureBrowser(run, capture, serverOptions) {
  const { chromium } = await import("playwright");
  return withCaptureServer(run, async baseURL => {
    const browser = await chromium.launch({ channel: "chrome", headless: false, args: [
      ...(serverOptions?.vsync ? [] : ["--disable-gpu-vsync", "--disable-frame-rate-limit"]), "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    ] });
    try {
      return await capture(browser, baseURL);
    } finally {
      await browser.close();
    }
  }, serverOptions);
}

export function watchPageErrors(page) {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error" && !isOptionalHlodMiss(message)) errors.push(message.text());
  });
  return errors;
}

export async function requireWebGpu(canvas) {
  const proof = JSON.parse(await canvas.getAttribute("data-forge-backend-proof"));
  assert.equal(proof?.isWebGPUBackend, true);
  return proof;
}

export async function settle(page, covered) {
  await page.waitForFunction(async covered => {
    const dev = window.__forgeDev;
    const { cache, cells } = dev.streaming();
    if (cache?.pending || cells?.fetching || cells?.queued) return false;
    if (!covered) return true;
    const ring = await dev.gpuDriven.level();
    return ring && ring.cells > 0 && ring.pending === 0;
  }, covered, { timeout: 90000 });
}

export async function moveAndSettle(page, pose, covered = false) {
  await page.evaluate(p => window.__forgeDev.moveCamera(...p.position, p.target), pose);
  await page.waitForTimeout(500);
  await settle(page, covered);
  await page.waitForTimeout(1200);
}

/** After a jump the ring replans some frames later and reads as settled until then: wait for it to stop changing. */
export async function plantsSettled(page) {
  await page.evaluate(async () => {
    let last = "", since = 0, frames = 0;
    for (const end = performance.now() + 45000; performance.now() < end;) {
      await new Promise(requestAnimationFrame);
      const ring = await window.__forgeDev.gpuDriven.level();
      const now = `${ring?.cells}/${ring?.instances}/${ring?.pending}`;
      if (now !== last || ring?.pending) { last = now; since = performance.now(); frames = 0; }
      else if (++frames >= 45 && performance.now() - since > 1500) return;
    }
    throw new Error("the plants did not settle");
  });
}

export async function setCaptureEnvironment(page) {
  const settings = { hour: 16, season: "summer", weather: "clear", snowCoverage: 0, wetness: 0 };
  const state = await page.evaluate(({ type, settings }) => {
    const dev = window.__forgeDev;
    if (!dev.environmentState()) {
      // The generated greybox look has a sun and sky but no environment controller.
      dev.spawn([{
        id: "act_ffffffffffffffffffffffffffffffa7",
        spatiallyLoaded: false,
        components: { environment: { type, hour: settings.hour } },
      }]);
    }
    dev.setHour(settings.hour);
    dev.setSeason(settings.season);
    dev.setWeather(settings.weather);
    dev.setSurface({ snowCoverage: settings.snowCoverage, wetness: settings.wetness });
    const current = dev.environmentState();
    return current && { hour: current.hour, season: current.season, weather: current.weather.preset,
      snowCoverage: current.surface.snowCoverage, wetness: current.surface.wetness };
  }, { type: WORLD_ENVIRONMENT_TAG, settings });
  assert.deepEqual(state, settings);
  return state;
}

export async function writeComparison(page, path, sources, labels, width, height) {
  const encoded = await page.evaluate(async ({ images, labels, width, height }) => {
    const decoded = await Promise.all(images.map(async source => {
      const img = new Image();
      img.src = "data:image/png;base64," + source;
      await img.decode();
      return img;
    }));
    const canvas = document.createElement("canvas");
    canvas.width = 2 * width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.font = "bold 20px sans-serif";
    for (const [index, label] of labels.entries()) {
      const x = index * width;
      ctx.drawImage(decoded[index], x, 0, width, height);
      ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
      ctx.fillRect(x + 12, 12, ctx.measureText(label).width + 20, 34);
      ctx.fillStyle = "white";
      ctx.fillText(label, x + 22, 36);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  }, { images: sources.map(png => png.toString("base64")), labels, width, height });
  await writeFile(path, Buffer.from(encoded, "base64"));
}
