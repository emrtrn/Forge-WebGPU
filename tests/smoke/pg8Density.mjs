// Run from the repo with node tests/smoke/pg8Density.mjs [project] [multipliers.json].
// The three builds go into new local copies so the source project can stay open.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { COVERS } from "../../src/engine/worldbuilder/randomWorld.ts";
import { COVER_DENSITY_LEVELS, GROUND_VEGETATION_FACTORS, isGroundVegetationFactor } from "../../src/engine/worldbuilder/worldBrief.ts";
import { runWorldBrief } from "../../tools/world/worldBriefRun.ts";
import { REPO_ROOT, SMOKE_PORT } from "./renderPaths.ts";
import { git, isOptionalHlodMiss, openSmokeLevel } from "./smokePage.ts";

const LEVEL = "content/levels/World_3";
const BRIEF = `${LEVEL}/World_3.worldbrief.json`;
const SEED = 37687;
const VIEWPORT = { width: 1200, height: 800 };
const QUALITY = "high";
const WARM_FRAMES = 45;
const SAMPLE_FRAMES = 120;
const POSES = [
  { id: "walk", label: "Yürüyüş", position: [605.4251608718694, 3.6315934217793897, 345.37006434874775], target: [562, 1.4811119985580445, 328] },
  { id: "middle", label: "Orta mesafe", position: [602, 14.713521599769592, 352], target: [567, 1.4320536851882935, 329] },
  { id: "valley", label: "Vadi", position: [704, 74.26390981674194, 408], target: [527, 1.0345844328403473, 306] },
];

const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, data) => writeFile(path, JSON.stringify(data, null, 2) + "\n");
const summarize = (values) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3));
  return { p50: at(0.5), p95: at(0.95) };
};

async function terrainHashes(project) {
  const folder = join(project, LEVEL, "terrain");
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map(({ parentPath, name }) => join(parentPath, name)).sort();
  assert.ok(files.length > 0, "expected generated terrain");
  return Promise.all(files.map(async (file) => createHash("sha256").update(await readFile(file)).digest("hex")));
}

async function capture(browser, url, pose, types, destination) {
  const page = await browser.newPage({ baseURL: url, viewport: VIEWPORT, deviceScaleFactor: 1 });
  try {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if ((message.type() === "error" && !isOptionalHlodMiss(message)) || message.text().includes("Foliage worker failed")) errors.push(message.text());
    });
    await openSmokeLevel(page, LEVEL, pose, "", QUALITY);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    const backend = await canvas.getAttribute("data-forge-backend");
    await page.evaluate(({ position, target }) => {
      const dev = window.__forgeDev;
      dev.moveCamera(...position, target);
      dev.setWeather("clear");
      dev.setSeason("summer");
      dev.setSurface({ snowCoverage: 0, wetness: 0 });
    }, pose);
    const settled = async (webgpu) => {
      const dev = window.__forgeDev, ring = webgpu ? await dev.gpuDriven.level() : null;
      return (!webgpu || (ring && ring.cells > 0 && ring.pending === 0)) && dev.streaming().cache?.pending === 0;
    };
    await page.waitForFunction(settled, backend === "webgpu", { timeout: 90_000 });
    // Let the render binding attach loaded models, then check the worker queue again.
    await page.waitForTimeout(1250);
    await page.waitForFunction(settled, backend === "webgpu", { timeout: 90_000 });

    const record = await page.evaluate(async ({ warm, samples, types }) => {
      const host = window.__forgeDev.host();
      const info = host.renderer.info;
      const oldAutoReset = info.autoReset, original = host.frame;
      const timestamp = host.proof.backend === "webgpu" && host.proof.timestampQuery;
      const frames = await new Promise((resolve, reject) => {
        let count = 0, reading = false;
        const rows = [];
        const restore = () => {
          clearTimeout(timeout);
          host.frame = original;
          info.autoReset = oldAutoReset;
        };
        const timeout = setTimeout(() => {
          restore();
          reject(new Error(`Only ${rows.length} frames recorded`));
        }, 65_000);
        info.autoReset = false;
        host.frame = function (time) {
          info.reset();
          original.call(host, time);
          if (++count <= warm || reading) return;
          const draws = info.render.drawCalls + host.gpuDriven.lastDraws;
          reading = true;
          void (timestamp ? host.gpuTime() : Promise.resolve(null)).then((gpuMs) => {
            reading = false;
            rows.push({ gpuMs, draws });
            if (rows.length === samples) {
              restore();
              resolve(rows);
            }
          }, (error) => {
            restore();
            reject(error);
          });
        };
      });
      const byFamily = {};
      if (host.proof.backend === "webgpu") {
        for (const family of Object.values(types)) byFamily[family] ??= { instances: 0, triangles: 0 };
        const { foliageProbe } = await import("/src/render/sync/debugTags.ts");
        for (const batch of foliageProbe(host.world.scene).batches()) {
          const family = types[batch.name];
          if (!family) continue;
          const counts = await batch.readCounts(host.renderer);
          for (const [index, count] of counts.entries()) {
            byFamily[family].instances += count;
            byFamily[family].triangles += count * batch.lodTriangles[index];
          }
        }
      }
      return {
        frames, proof: host.proof, byFamily, position: host.camera.position.toArray(),
        quaternion: host.camera.quaternion.toArray(), fov: host.camera.fov, exposure: host.world.output.exposure,
      };
    }, { warm: WARM_FRAMES, samples: SAMPLE_FRAMES, types });
    await canvas.screenshot({ path: destination });
    assert.deepEqual(errors, [], pose.id);
    const { frames, byFamily, ...witness } = record;
    const gpu = frames.map(({ gpuMs }) => gpuMs).filter((value) => Number.isFinite(value) && value > 0);
    return {
      ...witness, screenshot: basename(destination), timestampSamples: gpu.length, gpuMs: summarize(gpu),
      drawCalls: summarize(frames.map(({ draws }) => draws)),
      meadowInstances: backend === "webgpu" ? Object.values(byFamily).reduce((sum, row) => sum + row.instances, 0) : null,
      byFamily,
    };
  } finally {
    await page.close();
  }
}

const source = resolve(process.argv[2] ?? join(REPO_ROOT, ".forge-cache/pg8/density-trial"));
const brief = await json(join(source, BRIEF));
assert.equal(brief.data.seed, SEED, "the PG8 camera poses require the reference seed");
assert.equal(brief.data.cover.file, COVERS.meadow, "the reference brief must use the Meadow cover");
const overrides = process.argv[3] ? await json(resolve(process.argv[3])) : {};
assert.ok(overrides && typeof overrides === "object" && !Array.isArray(overrides), "multipliers must be an object");
for (const [level, entry] of Object.entries(overrides)) {
  assert.ok(COVER_DENSITY_LEVELS.includes(level), `unknown density level: ${level}`);
  assert.ok(entry && typeof entry === "object" && !Array.isArray(entry), `${level} must be an object`);
  for (const [key, value] of Object.entries(entry)) {
    assert.ok(key === "groundVegetationFactor" || key === "meadowBaseFactor", `unknown multiplier: ${level}.${key}`);
    assert.ok(isGroundVegetationFactor(value), `${level}.${key} must be a number between 0 and 3`);
  }
}
const factors = Object.fromEntries(COVER_DENSITY_LEVELS.map((level) => {
  const groundVegetationFactor = overrides[level]?.groundVegetationFactor ?? GROUND_VEGETATION_FACTORS[level];
  const meadowBaseFactor = overrides[level]?.meadowBaseFactor ?? GROUND_VEGETATION_FACTORS[level];
  return [level, { groundVegetationFactor, meadowBaseFactor }];
}));
const runs = join(REPO_ROOT, ".forge-cache/pg8/density-runs");
await mkdir(runs, { recursive: true });
const output = await mkdtemp(join(runs, "compare-"));
console.log(output);
const report = {
  engineCommit: git(["rev-parse", "HEAD"]), seed: SEED, quality: QUALITY, viewport: VIEWPORT, devicePixelRatio: 1,
  warmFrames: WARM_FRAMES, samplesPerPose: SAMPLE_FRAMES, poses: POSES, cases: {},
};
const browser = await chromium.launch({ channel: "chrome", headless: false, args: [
  "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
] });
let referenceTerrain;
try {
  for (const level of COVER_DENSITY_LEVELS) {
    const project = join(output, level);
    await cp(source, project, {
      recursive: true,
      filter: (path) => ![".forge-cache", ".forge-journal"].includes(basename(path)) || path === source,
    });
    const cover = { ...brief.data.cover, groundVegetation: level, ...factors[level] };
    await writeJson(join(project, BRIEF), { ...brief, data: { ...brief.data, cover } });
    const { build } = await runWorldBrief({ engineRoot: REPO_ROOT, projectRoot: project, brief: BRIEF, force: true });
    const terrain = await terrainHashes(project);
    referenceTerrain ??= terrain;
    assert.deepEqual(terrain, referenceTerrain, "terrain and meadow patch paint must match across densities");
    const types = Object.fromEntries(build.foliage.filter(({ id }) => id.startsWith("meadow-") && id !== "meadow-bush" && !id.startsWith("meadow-bush-"))
      .map(({ id, foliageTypeId }) => [`foliage/${foliageTypeId}`, id.replace(/-\d+$/, "")]));
    process.env.FORGE_PROJECT_ROOT = project;
    const server = await createServer({ configLoader: "native", cacheDir: join(output, "vite"),
      server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true, watch: null, hmr: false } });
    try {
      await server.listen();
      const results = report.cases[level] = { factors: factors[level], poses: {} };
      for (const pose of POSES) {
        const record = await capture(browser, server.resolvedUrls.local[0], pose, types, join(output, `${level}-${pose.id}.png`));
        const reference = report.cases.low.poses[pose.id];
        if (reference) {
          for (const key of ["position", "quaternion", "fov", "exposure", "proof"]) assert.deepEqual(record[key], reference[key], `${pose.id}: ${key}`);
        }
        results.poses[pose.id] = record;
        console.log(level, pose.id, record.gpuMs, record.meadowInstances, record.drawCalls);
        await writeJson(join(output, "report.json"), report);
      }
    } finally {
      await server.close();
    }
  }
} finally {
  await browser.close();
}

const headings = COVER_DENSITY_LEVELS.map((level) => `<th scope="col">${level}</th>`).join("");
const rows = POSES.map((pose) => {
  const cells = COVER_DENSITY_LEVELS.map((level) => {
    const result = report.cases[level].poses[pose.id];
    const time = result.gpuMs ? `${result.gpuMs.p50} / ${result.gpuMs.p95} ms GPU · ` : "";
    const instances = result.meadowInstances ?? "—";
    return `<td><a href="${result.screenshot}"><img src="${result.screenshot}" alt="${pose.label}, ${level}"></a><div>${time}${instances} bitki · ${result.drawCalls.p50} draw</div></td>`;
  }).join("");
  return `<tr><th scope="row">${pose.label}</th>${cells}</tr>`;
}).join("\n");
await writeFile(join(output, "index.html"), `<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PG8 çayır yoğunluğu</title>
<style>body{font:15px system-ui,sans-serif;margin:24px;background:#111820;color:#eef4fa}table{width:100%;border-spacing:8px}img{display:block;width:100%}td{width:30%;vertical-align:top}th{text-align:left;text-transform:capitalize}td div{padding:6px 0}a{color:#b4dbfd}</style>
<h1>PG8 çayır yoğunluğu</h1><p>World_3 · Tohum ${SEED} · High · 1200 × 800 · GPU p50 / p95 · <a href="report.json">Ölçüm kaydı</a></p>
<table><thead><tr><td></td>${headings}</tr></thead><tbody>${rows}</tbody></table>
`);
