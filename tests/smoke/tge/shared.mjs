import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId } from "../../../src/core/index.ts";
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
    settlements: [], roads: "between", lakes: 0, rivers: 0, ...(landform === "coast" ? { seaSide: "west" } : {}) };
}

export const digest = value => createHash("sha256").update(value).digest("hex");

export function tileFingerprint(build) {
  const tiles = [...build.tileBytes].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, bytes]) => [key, digest(bytes)]);
  return { tileCount: tiles.length, tiles: digest(JSON.stringify(tiles)), global: digest(build.globalBytes) };
}

export function writeBareLevel(project, folder, build) {
  const level = worldLevel({ ...build, groups: [], foliage: [] }, { levelId: createId("level"), terrainId: "terrain" });
  return writeWorld(project, { folder, level, tileBytes: build.tileBytes, globalBytes: build.globalBytes });
}

export async function withCaptureBrowser(run, capture) {
  const [{ chromium }, { createServer }] = await Promise.all([import("playwright"), import("vite")]);
  process.env.FORGE_PROJECT_ROOT = join(run, "starter");
  const server = await createServer({ configLoader: "native", cacheDir: join(run, "vite"),
    optimizeDeps: { entries: ["index.html"] },
    server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true,
      watch: { ignored: ["**/.forge-cache/**"] }, hmr: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({ channel: "chrome", headless: false, args: [
      "--disable-gpu-vsync", "--disable-frame-rate-limit", "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    ] });
    await capture(browser, server.resolvedUrls.local[0]);
  } finally {
    try {
      await browser?.close();
    } finally {
      await server.close();
    }
  }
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
    if (dev.streaming().cache?.pending || dev.streamingFrame()?.pending) return false;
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
