// Run with node tests/smoke/pg10/treegen-studio.mjs <generated project parent>.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { FORGE_REQUEST_HEADER, createId, stringifyDocument } from "../../../src/core/index.ts";
import { fromTreeGenStudio, toTreeGenStudio } from "../../../src/features/procgen/treegenEditorTools.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { outputId } from "../../../tools/procgen/outputs.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { requireWebGpu, withCaptureBrowser } from "../tge/shared.mjs";

const run = resolve(process.argv[2]);
const { data } = JSON.parse(await readFile(new URL("./english-oak-334.treegenrecipe.json", import.meta.url), "utf8"));
const headers = { [FORGE_REQUEST_HEADER]: "1" };
await withCaptureBrowser(run, async (browser, baseURL) => {
  const page = await browser.newPage({ baseURL, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const pin = new URLSearchParams(data.source);
  const studio = await page.request.get(`/__forge/treegen-studio?${pin}`, { headers });
  assert.equal(studio.status(), 200);
  const html = await studio.text();
  assert.ok(html.includes("TreeGen"));
  // Exercise the same standalone document and project fragment as the editor button.
  await page.route("**/treegen-studio-test", route => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto(`/treegen-studio-test#project=${Buffer.from(JSON.stringify(toTreeGenStudio(data))).toString("base64url")}`);
  await page.locator("#projectMenu").click();
  const started = page.waitForEvent("download");
  await page.locator("#saveProject").click();
  const downloaded = await started;
  const exported = JSON.parse(await readFile(await downloaded.path(), "utf8"));
  assert.equal(exported.species, "English Oak");
  assert.equal(exported.seed, 334);
  assert.deepEqual(fromTreeGenStudio(exported, data).recipe, data.recipe);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("TreeGen Studio opened the Forge recipe and exported the same native JSON.");
  if (process.argv[3] === "--compare") {
    const labels = ["content/levels/english-oak-334", "content/levels/treegen-update"];
    const project = join(run, "starter"), recipe = "content/trees/latest.treegenrecipe.json";
    const document = JSON.parse(await readFile(join(project, recipe), "utf8"));
    const probe = await browser.newPage({ baseURL });
    const publish = await probe.request.post("/__forge/recipe-bake", { headers, data: {
      path: recipe, base: fileRevision(await readFile(join(project, recipe))), document,
    } });
    assert.equal(publish.status(), 200, await publish.text());
    await probe.close();
    const level = JSON.parse(await readFile(join(project, labels[0], "level.json"), "utf8"));
    level.id = createId("level");
    level.actors.find(actor => actor.components.plant).components.plant.family = outputId(document.id, "treegen/family");
    const folder = join(project, labels[1]), text = stringifyDocument(level);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "level.json"), text);
    await writeFile(join(folder, "cells.json"), stringifyDocument({ schema: "forge.levelCells/1", level: level.id, persistent: fileRevision(text), cells: {} }));
    for (const [i, label] of labels.entries()) {
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT });
      await openSmokeLevel(page, label, { position: [9, 5.2, 15.7], target: [0, 5, 0] });
      const canvas = page.locator("canvas[data-forge-ready='1']");
      await requireWebGpu(canvas);
      await page.evaluate(() => window.__forgeDev.foliageLod(0));
      await page.waitForFunction(() => {
        const host = window.__forgeDev.host();
        return host.gpuDriven.lastDraws > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
      });
      await canvas.screenshot({ path: join(run, `release-${["pinned", "latest"][i]}.png`) });
      await page.close();
    }
  }
});
