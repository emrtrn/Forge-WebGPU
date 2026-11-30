// Prepare once with each version's engine/content and compare the saved scenes on the same engine.
// node tests/smoke/pg85.mjs prepare <new-output> [meadow-project] [farmland-project]
// node tests/smoke/pg85.mjs compare <before> <after> <new-output>
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";
import { foliageStandReach } from "../../src/engine/foliage/foliageAsset.ts";
import { foliageClusterMask, foliageClusterWeight } from "../../src/engine/foliage/foliageCluster.ts";
import { foliageRuleDensity, foliageRuleWeightMask, worldTerrainFoliageSurface } from "../../src/engine/foliage/proceduralFoliage.ts";
import { TerrainTileMap } from "../../src/engine/terrain/terrainHeightQuery.ts";
import { decodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import { runWorldBrief } from "../../tools/world/worldBriefRun.ts";
import { capturePg8 } from "./pg8Capture.mjs";
import { REPO_ROOT, SMOKE_PORT } from "./renderPaths.ts";
import { git } from "./smokePage.ts";

const seed = 37687, quality = "high", viewport = { width: 1200, height: 800 };
const warmFrames = 45, sampleFrames = 120;
const scenes = { meadow: "World_3", farmland: "PG8_farmland" };
const poses = [
  { id: "walk", position: [605.4251608718694, 3.6315934217793897, 345.37006434874775], target: [562, 1.4811119985580445, 328] },
  { id: "middle", position: [602, 14.713521599769592, 352], target: [567, 1.4320536851882935, 329] },
  { id: "valley", position: [704, 74.26390981674194, 408], target: [527, 1.0345844328403473, 306] },
];
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, value) => writeFile(path, JSON.stringify(value, null, 2) + "\n");
const levelOf = (name) => `content/levels/${name}`;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const cropCount = (record) => (record.byFamily["field-wheat"]?.instances ?? 0) + (record.byFamily["field-green-crop"]?.instances ?? 0);

function batchTypes(rules) {
  const types = {};
  for (const rule of rules) {
    const family = rule.id.replace(/-\d+$/, "");
    const reach = rule.stand && foliageStandReach({ enabled: true, ...rule.stand });
    const id = rule.foliageTypeId + (reach ? `@${reach.cullEnd}-${reach.far}-${reach.detail}` : "");
    // A type drawn in one batch can be shared by several cover rules.
    (types[`foliage/${id}`] ??= new Set()).add(family);
    if (reach && reach.far > 0) (types[`foliage-far/${id}`] ??= new Set()).add(family);
  }
  return Object.fromEntries(Object.entries(types).map(([batch, families]) => [batch, [...families].sort().join(" + ")]));
}

async function prepare(output, meadowSource, farmlandSource) {
  await mkdir(output);
  const builds = { engineCommit: git(["rev-parse", "HEAD"]), scenes: {} };
  for (const [scene, name] of Object.entries(scenes)) {
    const source = scene === "meadow" ? meadowSource : farmlandSource;
    const project = join(output, scene), level = levelOf(name), brief = `${level}/${name}.worldbrief.json`;
    assert.equal((await json(join(source, brief))).data.seed, seed, scene + ": brief seed");
    await mkdir(project);
    for (const path of ["forge.project.json", "tsconfig.json", "src", level]) {
      await cp(join(source, path), join(project, path), { recursive: true });
    }
    const { build } = await runWorldBrief({ engineRoot: REPO_ROOT, projectRoot: project, brief, force: true });
    assert.ok(!build.deferred.some((line) => line.startsWith("foliage:")), build.deferred.join("\n"));
    await writeJson(join(project, "pg85-foliage.json"), build.foliage);
    builds.scenes[scene] = { name, level };
    console.log(scene, project, build.foliage.length);
  }
  await writeJson(join(output, "builds.json"), builds);
}

async function terrainHashes(project, level) {
  const folder = join(project, level, "terrain");
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile()).map(({ parentPath, name }) => join(parentPath, name)).sort();
  assert.ok(files.length > 0, "expected generated terrain");
  return Promise.all(files.map(async (file) => sha256(await readFile(file))));
}

/** Integrate the clump rule's expected placements at 1 m spacing, within the benchmark's valley floor. */
async function meadowOverlap(project) {
  const terrain = join(project, levelOf(scenes.meadow), "terrain");
  const { data } = await json(join(terrain, "terrain.terrain.json"));
  const tiles = new TerrainTileMap();
  for (const name of await readdir(join(terrain, "terrain.tiles"))) {
    tiles.set(decodeTerrainTile(await readFile(join(terrain, "terrain.tiles", name))));
  }
  const surface = worldTerrainFoliageSurface(data, tiles);
  const rules = await json(join(project, "pg85-foliage.json"));
  const drift = rules.find(({ id }) => id === "meadow-seed-head-drift");
  const grass = rules.filter(({ id }) => /^meadow-(clump|sward)(-\d+)?$/.test(id));
  const bounds = { minX: 460, maxX: 660, minZ: 245, maxZ: 430 };
  const rows = { core: { areaM2: 0, unmasked: 0, masked: 0 }, outside: { areaM2: 0, unmasked: 0, masked: 0 } };
  for (let z = bounds.minZ + 0.5; z < bounds.maxZ; z++) {
    for (let x = bounds.minX + 0.5; x < bounds.maxX; x++) {
      const cluster = foliageClusterMask(drift.cluster, drift.seed, x, z);
      const weight = surface.layerWeightAt(drift.layerId, x, z);
      const row = cluster >= 0.45 && weight >= drift.minWeight + 0.15 ? rows.core : cluster === 0 && weight > 0.1 ? rows.outside : null;
      if (!row) continue;
      row.areaM2++;
      for (const rule of grass) {
        const plantWeight = surface.layerWeightAt(rule.layerId, x, z);
        if (plantWeight < rule.minWeight) continue;
        const expected = foliageRuleDensity(rule) * foliageRuleWeightMask({ ...rule, ...rule.edge }, plantWeight);
        row.unmasked += expected;
        row.masked += expected * (rule.cluster ? foliageClusterWeight(rule.cluster, rule.seed, x, z) : 1);
      }
    }
  }
  for (const row of Object.values(rows)) {
    assert.ok(row.areaM2 > 0);
    row.unmasked = Number((row.unmasked / row.areaM2).toFixed(3));
    row.masked = Number((row.masked / row.areaM2).toFixed(3));
  }
  assert.ok(rows.core.masked < rows.core.unmasked);
  assert.equal(rows.outside.masked, rows.outside.unmasked);
  return { bounds, unit: "expected grass clumps per square metre", ...rows };
}

async function comparisonPage(report, output) {
  const labels = { meadow: "Çayır", farmland: "Tarla", walk: "Yürüyüş", middle: "Orta mesafe", valley: "Vadi" };
  const rows = Object.entries(report.cases).flatMap(([scene, pair]) => poses.map(({ id }) => {
    const cells = [pair.before[id], pair.after[id]].map((record) =>
      `<td><a href="${record.screenshot}"><img src="${record.screenshot}" alt="${labels[scene]} · ${labels[id]}"></a>
      <div>GPU p50 / p95 ${record.gpuMs.p50} / ${record.gpuMs.p95} ms · ${record.drawCalls.p50} draw
      ${scene === "farmland" ? `· ${record.cropInstances} ekin öbeği` : ""}</div></td>`);
    return `<tr><th scope="row">${labels[scene]}<br>${labels[id]}</th>${cells.join("")}</tr>`;
  })).join("\n");
  await writeFile(join(output, "index.html"), `<!doctype html>
<html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>PG8.5 çayır ve tarla karşılaştırması</title>
<style>body{font:15px system-ui,sans-serif;margin:24px;background:#111820;color:#eef4fa}table{width:100%;border-spacing:8px}img{display:block;width:100%}td{width:45%;vertical-align:top}th{text-align:left}td div{padding:6px 0}a{color:#b4dbfd}</style>
<h1>PG8.5 çayır ve tarla karşılaştırması</h1>
<p>Tohum ${seed} · High · 1200 × 800 · WebGPU · <a href="report.json">Ölçüm kaydı</a></p>
<table><thead><tr><td></td><th scope="col">Önce</th><th scope="col">Sonra</th></tr></thead><tbody>${rows}</tbody></table>`);
}

async function compare(before, after, output) {
  await mkdir(output);
  const records = { before: await json(join(before, "builds.json")), after: await json(join(after, "builds.json")) };
  const report = { seed, quality, viewport, devicePixelRatio: 1, warmFrames, sampleFrames, poses, builds: records,
    engineCommit: git(["rev-parse", "HEAD"]), meadowOverlap: await meadowOverlap(join(after, "meadow")), cases: {} };
  const browser = await chromium.launch({ channel: "chrome", headless: false, args: [
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
  ] });
  try {
    for (const [scene, name] of Object.entries(scenes)) {
      const level = levelOf(name);
      const beforeHashes = await terrainHashes(join(before, scene), level);
      assert.deepEqual(await terrainHashes(join(after, scene), level), beforeHashes, scene + ": terrain changed");
      const results = report.cases[scene] = { terrainFiles: beforeHashes.length, before: {}, after: {} };
      for (const [result, root] of Object.entries({ before, after })) {
        const project = join(root, scene);
        const types = batchTypes(await json(join(project, "pg85-foliage.json")));
        process.env.FORGE_PROJECT_ROOT = project;
        const server = await createServer({ configLoader: "native", cacheDir: join(output, "vite"),
          server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true, watch: null, hmr: false } });
        try {
          await server.listen();
          for (const pose of poses) {
            const destination = join(output, `${scene}-${result}-${pose.id}.png`);
            const record = await capturePg8(browser, server.resolvedUrls.local[0], { level, pose, types, destination, viewport,
              quality, warmFrames, sampleFrames, strictWebGpu: true });
            const { meadowInstances: foliageInstances, ...witness } = record;
            const reference = results.before[pose.id];
            if (reference) {
              for (const key of ["position", "quaternion", "fov", "exposure", "proof"]) {
                assert.deepEqual(record[key], reference[key], `${scene}/${pose.id}: ${key}`);
              }
            }
            results[result][pose.id] = { ...witness, foliageInstances, ...(scene === "farmland" ? { cropInstances: cropCount(record) } : {}) };
            console.log(scene, result, pose.id, record.gpuMs, foliageInstances, record.drawCalls);
            await writeJson(join(output, "report.json"), report);
          }
        } finally {
          await server.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  await comparisonPage(report, output);
}

const [command, ...args] = process.argv.slice(2).map((arg, index) => index === 0 ? arg : resolve(arg));
if (command === "prepare" && args.length >= 1) {
  const [output, meadowSource = resolve(".forge-cache/pg8/clump-trial"),
    farmlandSource = resolve(".forge-cache/pg8/clump-covers/project")] = args;
  await prepare(output, meadowSource, farmlandSource);
} else if (command === "compare" && args.length === 3) {
  await compare(...args);
} else {
  throw new Error("Expected prepare <new-output> [meadow-project] [farmland-project] or compare <before> <after> <new-output>.");
}
