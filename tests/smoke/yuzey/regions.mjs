// node tests/smoke/yuzey/regions.mjs [path to a Yüzey.0 run]
// A migration rehearsal on a COPY. Keep the v1 edit log outside the project.
// The dev probe runs the new CPU query on the real editor and Play inputs.
// It does not install a new renderer or change the editor's save behaviour.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { encodeSurfaceEdits, restoreSurfaceEdits } from "../../../src/engine/terrain/surfaceEdits.ts";
import { loadWorldTerrain } from "../../../src/engine/terrain/terrainLoader.ts";
import { tileKey } from "../../../src/engine/terrain/terrainTypes.ts";
import { prepareStarter } from "../pri/prepare.mjs";
import { digest, requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { prepareControls } from "./controls.mjs";
import { probe } from "./regionProbe.mjs";

const level = "content/levels/SurfaceFlat";
const definition = "terrain/SurfaceFlat.terrain.json";

async function snapshot(dir) {
  const files = {};
  for (const file of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (file.isFile()) {
      const path = join(file.parentPath, file.name);
      files[path.slice(dir.length + 1)] = digest(await readFile(path));
    }
  }
  return files;
}

async function legacy(dir) {
  const load = path => readFile(join(dir, path));
  const { def, tiles } = await loadWorldTerrain(definition, JSON.parse(await load(definition)).data, load);
  assert.ok(def.splines.some(s => s.id === "diagonal"));
  const frame = [def.origin, def.spacing, def.tileQuads];
  const stamp = (field, extra) => digest(JSON.stringify([frame, extra,
    [...tiles].sort(([a], [b]) => a.localeCompare(b)).map(([id, tile]) => [id, digest(tile[field])])]));
  const base = { height: stamp("heights"), paint: stamp("weights", def.layers.map(l => l.id)) };
  return { def, lookup: { tile: (x, z) => tiles.get(tileKey(x, z)) }, base };
}

async function browserInputs(browser, baseURL, input) {
  const editor = await browser.newPage({ baseURL });
  const errors = watchPageErrors(editor);
  // Observe the normal editor load, including recordTile's revision checks.
  // Only this disposable editor tab sees the hook. Play uses its live terrain view.
  await editor.route("**/src/engine/terrain/terrainEditSession.ts*", async route => {
    const response = await route.fetch();
    const body = await response.text() + `
      const record = TerrainEditSession.prototype.recordTile;
      TerrainEditSession.prototype.recordTile = function (...args) {
        record.apply(this, args);
        window.__surfaceSession = this;
      };
    `;
    await route.fulfill({ response, body });
  });
  await editor.goto("/?editor&level=" + encodeURIComponent(level));
  await editor.locator("[data-editor-ready='1']").waitFor({ timeout: 120000 });
  await editor.waitForFunction(() => window.__surfaceSession?.world.tiles.size === 2, null, { timeout: 60000 });
  const editorProof = await requireWebGpu(editor.getByTestId("forge-canvas"));
  const editing = await editor.evaluate(async args => {
    const { probe } = await import("/tests/smoke/yuzey/regionProbe.mjs");
    const session = window.__surfaceSession;
    const result = probe(session.world.def, session.world, args, true);
    if (session.dirty || !session.documentRevision || [...session.files].some(([key, f]) => !session.readable(key) || !f.revision)) {
      throw new Error("Invalid session after sampling");
    }
    return result;
  }, input);
  const opened = editor.context().waitForEvent("page", { timeout: 60000 });
  await editor.getByTestId("editor-play").click();
  const game = await opened;
  const gameErrors = watchPageErrors(game);
  await game.waitForURL(/[?&]play=/);
  const canvas = game.locator("canvas[data-forge-ready='1']");
  await canvas.waitFor({ timeout: 120000 });
  const playProof = await requireWebGpu(canvas);
  await game.waitForFunction(async () => {
    const heights = await window.__forgeDev?.terrainHeights([[-1, 0], [1, 0]]);
    return heights?.every(Number.isFinite);
  }, null, { timeout: 60000 });
  const play = await game.evaluate(async args => {
    const { probe } = await import("/tests/smoke/yuzey/regionProbe.mjs");
    const { taggedTerrainViews } = await import("/src/render/sync/debugTags.ts");
    const [{ def, view }] = taggedTerrainViews(window.__forgeDev.host().world.scene);
    return probe(def, view.source, args);
  }, input);
  assert.deepEqual([...errors, ...gameErrors], []);
  return { editorProof, playProof, editing, play };
}

await mkdir(".forge-cache", { recursive: true });
const run = await mkdtemp(resolve(".forge-cache/yuzey1-"));
console.log(run);
const project = await prepareStarter(run);
const dir = join(project, level);
if (process.argv[2]) await cp(join(resolve(process.argv[2]), "starter", level), dir, { recursive: true, force: false, errorOnExist: true });
else await prepareControls(run);
const before = await snapshot(dir);
const { def, lookup, base } = await legacy(dir);
const brush = { source: "hand", version: 1, priority: 10, z: 0, radius: 2, strength: 0.5, falloff: 1 };
const path = join(run, "manual.json");
await writeFile(path, encodeSurfaceEdits([
  { ...brush, id: "paint", x: 0, operation: "paint", layer: def.layers.findIndex(l => l.id === "rock"), paintSpacing: 0.125 },
  { ...brush, id: "lift", x: 2, operation: "raise", geometrySpacing: 0.25 },
], base));
const text = await readFile(path, "utf8");
const input = { base, text };
const cli = probe(def, lookup, input);
assert.deepEqual(cli.original, cli.baked);
assert.deepEqual(cli.original, cli.removed);
assert.ok(cli.active.every(s => s.effects > 0));
assert.ok(cli.active[6].height === cli.original[6].height && cli.active[8].height > cli.original[8].height);
assert.notDeepEqual(cli.active[7].weights, cli.original[7].weights);
assert.deepEqual(probe(def, lookup, input, true), cli);
const { sources, conflicts } = restoreSurfaceEdits(text, { ...base, height: "regenerated" });
assert.deepEqual(sources.map(s => s.id), ["paint"]);
assert.deepEqual(conflicts.map(c => c.source.id), ["lift"]);
console.log("Node: 9 samples, reversed order, legacy fallback, baked path, removal and edit conflict OK");
const evidence = await withCaptureBrowser(run, (browser, url) => browserInputs(browser, url, input));
assert.deepEqual(evidence.editing, cli);
assert.deepEqual(evidence.play, cli);
assert.deepEqual(await snapshot(dir), before);
const reopened = await legacy(dir);
assert.deepEqual(reopened.base, base);
assert.deepEqual(probe(reopened.def, reopened.lookup, { text: await readFile(path, "utf8"), base: reopened.base }), cli);
await writeFile(join(run, "regions.json"), JSON.stringify({ before, cli, ...evidence, conflicts }, null, 2));
console.log("Editor / Play / Node identical. Original level byte-identical and readable after reopening.");
