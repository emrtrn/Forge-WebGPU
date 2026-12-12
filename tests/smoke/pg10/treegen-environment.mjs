// Run with node tests/smoke/pg10/treegen-environment.mjs <forest CLI report.json>.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { createId, stringifyDocument } from "../../../src/core/index.ts";
import { buildLevelFoliage } from "../../../src/core/level/foliageCells.ts";
import { WORLD_ENVIRONMENT_TAG } from "../../../src/engine/forgeImport/environment.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { outputId } from "../../../tools/procgen/outputs.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { installGpuMemory, gpuMemory } from "../gpuMemory.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, setCaptureEnvironment, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { crownMask, pixels } from "./treegen-far-transition.mjs";

const baseline = process.argv[2];
assert.ok(baseline, "Pass the forest CLI report");
const read = async path => JSON.parse(await readFile(path, "utf8"));
const source = await read(baseline);
const run = await mkdtemp(join(REPO_ROOT, ".forge-cache", "pg10", "treegen-environment-"));
const project = join(run, "starter");
await mkdir(project);
for (const folder of ["content", "src"]) await cp(join(source.project, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(source.project, file), join(project, file));
console.log(run);
const oak = await read(join(project, "content/trees/english-oak-334-forest.treegenrecipe.json"));
const original = await read(join(project, "content/levels/english-oak-334/level.json"));
const cases = [
  { name: "oak", input: oak.data.recipe, profile: "forest" },
  { name: "pine", input: { species: "Scots Pine", seed: 334, height: 10, resolution: 512 }, profile: "game" },
  ...["dry", "charred", "defoliated"].map(condition => ({ name: condition, condition, input: oak.data.recipe, profile: "game" })),
];
for (const item of cases) {
  const id = outputId(oak.id, `environment/${item.name}`);
  item.recipe = `content/trees/treegen-${item.name}.treegenrecipe.json`;
  const { condition } = item;
  await writeFile(join(project, item.recipe), stringifyDocument({ ...oak, id, data: { ...oak.data, profile: item.profile,
    recipe: item.input, environment: true, ...(condition ? { condition } : {}) } }));
  const result = await promisify(execFile)(process.execPath,
    ["tools/forge.ts", "generate", "--project", project, "--recipe", item.recipe, "--json"], { cwd: REPO_ROOT });
  item.generation = JSON.parse(result.stdout);
  item.family = outputId(id, "treegen/family");
  item.foliage = outputId(id, "treegen/334/foliageType");
}
cases.push({ ...cases[0], name: "painted-oak", painted: true });
for (const item of cases) {
  const level = structuredClone(original);
  level.id = createId("level");
  const plant = level.actors.find(actor => actor.components.plant);
  plant.components.plant.family = item.family;
  const env = { ...plant, id: createId("actor"), name: "Environment", components: { environment: { type: WORLD_ENVIRONMENT_TAG, hour: 16 } } };
  level.actors.push(env);
  if (item.painted) level.actors = level.actors.filter(actor => actor !== plant);
  item.level = `content/levels/treegen-environment-${item.name}`;
  const folder = join(project, item.level), text = stringifyDocument(level);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "level.json"), text);
  await writeFile(join(folder, "cells.json"), stringifyDocument({ schema: "forge.levelCells/1", level: level.id, persistent: fileRevision(text), cells: {} }));
  if (item.painted) {
    const { index, cells } = buildLevelFoliage({ level: level.id, cellSize: 128, groups: [{ type: item.foliage,
      instances: [{ position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1, seed: 334 }] }] });
    await mkdir(join(folder, "foliage"));
    await writeFile(join(folder, "foliage.json"), stringifyDocument(index));
    for (const [key, bytes] of cells) await writeFile(join(folder, "foliage", `${key}.bin`), bytes);
  }
}
const { index } = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(index.issues, []);
assert.equal(index.jsonAssets.get(cases[1].family).response.habit, "evergreen");
const pose = { position: [9, 5.2, 15.7], target: [0, 5, 0] };
const seasons = ["summer", "autumn", "winter", "snow", "spring"];
await withCaptureBrowser(run, async (browser, baseURL) => {
  for (const item of cases) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT });
    await installGpuMemory(page);
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, item.level, pose);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    item.backend = await requireWebGpu(canvas);
    await setCaptureEnvironment(page);
    await page.waitForFunction(() => {
      const host = window.__forgeDev.host();
      return host.gpuDriven.lastDraws > 0 && host.cache.stats().pending === 0 && host.preparingObjects().length === 0;
    }, null, { timeout: 90_000 });
    item.shots = {};
    for (const lod of item.name === "oak" || item.painted ? [0, 1, 2, 3] : [0, 3]) {
      item.shots[lod] = {};
      for (const season of item.condition ? ["summer"] : seasons) {
        const drawn = await page.evaluate(async ({ lod, season }) => {
          const dev = window.__forgeDev;
          await dev.foliageLod(lod);
          dev.setSeason(season === "snow" ? "winter" : season);
          dev.setSurface({ snowCoverage: season === "snow" ? 0.65 : 0, wetness: season === "autumn" ? 0.7 : 0 });
          for (let frame = 0; frame < 15; frame++) await new Promise(resolve => requestAnimationFrame(resolve));
          const host = dev.host(), batch = host.gpuDriven.lastBatches[0];
          return batch.readCounts(host.renderer, 0);
        }, { lod, season });
        assert.deepEqual(drawn, Array.from({ length: 4 }, (_, i) => Number(i === lod)));
        const path = join(run, `${item.name}-lod${lod}-${season}.png`);
        const rgb = await pixels(await canvas.screenshot({ path }));
        item.shots[lod][season] = { path, greenPixels: crownMask(rgb).reduce((n, v) => n + v, 0) };
      }
    }
    if (item.name === "oak" || item.painted || item.name === "pine") {
      for (const shots of Object.values(item.shots)) {
        assert.ok(shots.summer.greenPixels > 0);
        if (item.name === "pine") {
          assert.ok(shots.winter.greenPixels > shots.summer.greenPixels * 0.4);
          assert.ok(shots.autumn.greenPixels > shots.summer.greenPixels * 0.4);
        }
        else assert.ok(shots.winter.greenPixels < shots.summer.greenPixels * 0.15);
      }
    }
    if (item.name === "oak") {
      const before = await gpuMemory(page);
      item.timedTransition = await page.evaluate(async () => {
        const dev = window.__forgeDev;
        dev.setSeason("summer"); dev.pause();
        try {
          dev.transitionSeason({ season: "winter", seconds: 0.25 });
          const progress = [];
          for (let n = 0; n < 20; n++) {
            await dev.step(1000 / 60);
            const state = dev.environmentState();
            progress.push({ season: state.season, progress: state.seasonProgress });
          }
          return progress;
        } finally { dev.resume(); }
      });
      const after = await gpuMemory(page);
      item.transitionPrograms = { pipelines: after.pipelines - before.pipelines, modules: after.shaderModules - before.shaderModules };
      assert.deepEqual(item.transitionPrograms, { pipelines: 0, modules: 0 });
    }
    if (item.painted) {
      await page.evaluate(() => {
        const dev = window.__forgeDev;
        dev.setSeason("winter");
        dev.moveCamera(6000, 5.2, 15.7, [6000, 5, 0]);
      });
      await page.waitForFunction(() => window.__forgeDev.host().gpuDriven.stats().instances === 0, null, { timeout: 60_000 });
      await page.evaluate(pose => window.__forgeDev.moveCamera(...pose.position, pose.target), pose);
      await page.waitForFunction(() => {
        const dev = window.__forgeDev, host = dev.host();
        return host.gpuDriven.stats().instances === 1 && host.gpuDriven.lastDraws > 0 &&
          host.cache.stats().pending === 0 && dev.environmentState().season === "winter";
      }, null, { timeout: 60_000 });
      item.cellReloadPreservedWinter = true;
    }
    assert.deepEqual(errors, []);
    await page.close();
    console.log(item.name, "WebGPU", Object.keys(item.shots).length, "representations");
  }
});
await writeFile(join(run, "report.json"), stringifyDocument({ baseline, project, cases, indexIssues: index.issues }));
console.log(join(run, "report.json"));
