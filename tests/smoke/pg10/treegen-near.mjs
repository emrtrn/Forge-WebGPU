// Run with node tests/smoke/pg10/treegen-near.mjs <treegen-middle report.json>.
import assert from "node:assert/strict";
import { copyFile, cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createId, stringifyDocument } from "../../../src/core/index.ts";
import { outputId } from "../../../tools/procgen/outputs.ts";
import { createClassStore, createDocumentCheck } from "../../../tools/save/documentCheck.ts";
import { createSaveService } from "../../../tools/save/transaction.ts";
import { createWritePolicy } from "../../../tools/server/projectPaths.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { crownMask, mask, measureNaturalTransition, overlap, pixels, strip } from "./treegen-far-transition.mjs";

const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const middlePath = process.argv[2];
assert.ok(middlePath, "Pass the TreeGen middle report");
const middle = await readJson(middlePath);
const far = await readJson(middle.farReportPath);
const baseline = await readJson(far.baselinePath);
const [game, lean] = baseline.candidates;
const cluster = middle.variants.find(item => item.name === "cluster-lod1");
assert.equal(cluster.stats.triangles, 4884);
const run = await mkdtemp(join(REPO_ROOT, ".forge-cache", "pg10", "treegen-near-"));
const project = join(run, "starter");
await mkdir(project);
for (const folder of ["content", "src"]) await cp(join(middle.project, folder), join(project, folder), { recursive: true });
for (const file of ["forge.project.json", "tsconfig.json"]) await copyFile(join(middle.project, file), join(project, file));
console.log(run);
const target = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(target.index.issues, []);
const family = target.index.jsonAssets.get(cluster.family);
const leans = target.index.jsonAssets.get(lean.family);
const leanFamily = outputId(cluster.family, "lean-near");
const leanLevel = "content/levels/english-oak-334-lean-near";
const level = await readJson(join(project, cluster.level, "level.json"));
level.id = createId("level");
level.actors.find(actor => actor.components.plant).components.plant.family = leanFamily;
const saved = await createSaveService({ policy: createWritePolicy(project, target.manifest.contentRoots),
  check: createDocumentCheck(target.registry, createClassStore(project, target.registry, target.index)) }).commit({
  writes: [
    { path: `${leanLevel}/level.json`, base: null, text: stringifyDocument(level) },
    { path: "content/trees/english-oak-334-lean-near.plantfamily.json", base: null, text: stringifyDocument({
      ...family, id: leanFamily, prototypes: [{ ...family.prototypes[0],
        lods: [leans.prototypes[0].lods[0], ...family.prototypes[0].lods.slice(1)] }],
    }) },
  ],
});
assert.equal(saved.status, "saved", JSON.stringify(saved));
const { index } = await openWorldProject(REPO_ROOT, project);
assert.deepEqual(index.issues, []);
const variants = [{ name: "game", level: cluster.level, lod0: game.lods[0] }, { name: "lean", level: leanLevel, lod0: lean.lods[0] }];
const routes = { main: far.poses.far, side: far.poses["far-240"] };
const report = await withCaptureBrowser(run, async (browser, baseURL) => {
  async function open(label) {
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    await openSmokeLevel(page, label, far.poses.middle);
    const canvas = page.locator("canvas[data-forge-ready='1']");
    return { page, canvas, errors, backend: await requireWebGpu(canvas) };
  }
  const empty = await open(baseline.blank);
  const background = await pixels(await empty.canvas.screenshot());
  assert.deepEqual(empty.errors, []);
  await empty.page.close();
  for (const item of variants) {
    const { page, canvas, errors, backend } = await open(item.level);
    item.backend = backend;
    item.routes = {};
    await page.waitForFunction(() => {
      const host = window.__forgeDev.host();
      return host.gpuDriven.lastDraws > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
    }, null, { timeout: 60_000 });
    for (const [name, pose] of Object.entries(routes)) {
      const result = await measureNaturalTransition(page, canvas, pose, run, `${item.name}-${name}`, { nextLod: 1 });
      for (const change of result.switches) {
        const [from, to] = await Promise.all([change.from.path, change.to.path].map(pixels));
        change.silhouette = overlap(mask(from, background), mask(to, background));
        change.crown = overlap(crownMask(from), crownMask(to));
        change.luminanceJump = change.to.crownLuminance.mean - change.from.crownLuminance.mean;
      }
      item.routes[name] = result;
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const comparisons = {};
  for (const name of Object.keys(routes)) {
    const panels = variants.flatMap(item => {
      const { from, to } = item.routes[name].switches[0];
      return [from.path, to.path];
    });
    comparisons[name] = await strip(join(run, `compare-${name}.png`), panels, far.rig.background);
  }
  return { variants, comparisons };
});
await writeFile(join(run, "report.json"), stringifyDocument({ project, middlePath, ...report }));
console.log(join(run, "report.json"));
