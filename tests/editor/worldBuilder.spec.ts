// The World Builder window in the editor (plan 5d step 8, INV-B13), on its own
// dev server and project copy (the window restarts the server, D14): a project
// without the `worldbuilder` pack adds it with one button; the choices draw a
// preview; Create builds into the open level and opens it again: the level's
// settings and environment stay (an unsaved edit too), the objects are in
// Outliner folders, and a level that holds a world is asked about first. Its nature comes
// from the starter pack's recipes (vegetation plan PG5): a single tree and
// foliage rules of the generated families, edited, saved and read again, and
// the families no family sheet approves in the status.

import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { expect, type Page } from "@playwright/test";
import { forgeServerPlugin } from "../../tools/server/vitePlugin.ts";
import { generatedOutputId } from "../../src/engine/procgen/recipeOutput.ts";
import { BACKEND, named, openEditor, patient, row, testBudget, watchErrors, WEBGPU, writeLevel, test } from "./support.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** What the page meets while the server restarts under it. */
const RESTARTING = [/WebSocket/, /ERR_CONNECTION/, /\[vite\]/, /Failed to fetch/];
/**
 * The WebGL2 fallback's hardware limits (16 texture units, 16 vertex attributes): a lake world with the new-level look
 * (World Environment, SSR) draws terrain and plants past them there, where WebGPU takes the adapter's larger limits.
 * Only the forced-WebGL run lets them through; the WebGPU run counts them as errors.
 */
const WEBGL2_LIMITS = WEBGPU ? [] : [/MAX_TEXTURE_IMAGE_UNITS/, /Attribute location out of range/];
let temp: string, project: string, server: ViteDevServer, base: string;
const LEVEL = "content/levels/Smoke";
const LEVEL_ID = `lvl_${"5".repeat(32)}`, ENVIRONMENT = `act_${"5".repeat(32)}`;
/** Of the starter pack's recipes: their families and Foliage Types are what the world must name. */
const PLANTS = ["trees/Broadleaf", "trees/Oak", "trees/Maple", "trees/Birch", "trees/Poplar", "trees/JuniperUpright", "trees/WildRose", "trees/Dogwood", "grass/MeadowGrass"].map((name) => join(REPO, "content/packs/starter/procgen", name));
const text = (path: string) => readFile(join(project, ...path.split("/")), "utf8");

test.beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), "forge-world-builder-smoke-"));
  project = join(temp, "game");
  await cp(join(REPO, "samples/starter"), project, { recursive: true });
  await writeFile(join(project, "content/nature.familysheet.json"), JSON.stringify({ schema: "forge.familySheet/1", id: `ast_${"5".repeat(32)}`, entries: [] }));
  // The level the window is opened in: its scene settings only.
  writeLevel(LEVEL, LEVEL_ID, [{
    id: ENVIRONMENT, name: "My Sky", class: null, parent: null, spatiallyLoaded: false, transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { sky: { type: "forge.skyAtmosphere@1", turbidity: 7 } },
  }], project);
  writeLevel("content/levels/Meadow", `lvl_${"6".repeat(32)}`, [], project);
  writeLevel("content/levels/Lakes", `lvl_${"7".repeat(32)}`, [], project);
  server = await createServer({
    root: REPO, configFile: false, logLevel: "error", plugins: [forgeServerPlugin({ projectRoot: project })],
    resolve: { alias: { "@forge/sdk": join(REPO, "src/sdk/index.ts"), "@forge/editor-sdk": join(REPO, "src/editor-sdk/index.ts") } }, server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen();
  base = server.resolvedUrls!.local[0]!;
});

test.afterAll(async () => {
  await server?.close();
  if (temp) await rm(temp, { recursive: true, force: true });
});

const field = (page: Page, key: string) => page.getByTestId(`world-builder-${key}`);
const panel = (page: Page) => page.getByTestId("random-world-panel");

type Actor = { id: string; name: string; transform: { p: [number, number, number] }; components?: Record<string, { type: string; [field: string]: unknown }> };

/** The level's actors with the file each is stored in (`level.json` or a cell). */
async function actorsOf(): Promise<(Actor & { file: string })[]> {
  const files = [`${LEVEL}/level.json`, ...(await readdir(join(project, LEVEL, "cells"))).map((name) => `${LEVEL}/cells/${name}`)];
  return (await Promise.all(files.map(async (file) => (JSON.parse(await text(file)) as { actors: Actor[] }).actors.map((actor) => ({ ...actor, file }))))).flat();
}
const treesOf = async () => (await actorsOf()).filter((actor) => Object.values(actor.components ?? {}).some(({ type }) => type.startsWith("forge.plant@")));

/** Loads the actor's cell (a fresh world's camera looks from afar) and selects the actor. */
async function selectIn(page: Page, actor: { id: string; name: string; file: string }): Promise<void> {
  const key = /cells\/(.+)\.json$/.exec(actor.file)![1]!;
  await page.getByTestId("outliner-wp-tab").click();
  await page.getByTestId("wp-cell-search").fill(key);
  const cell = page.getByTestId("wp-cell").filter({ hasText: new RegExp(`^${key}`) });
  await cell.locator('input[type="checkbox"]').check();
  await page.getByTestId("wp-load").click();
  await expect(cell).toHaveAttribute("data-loaded", "true", { timeout: patient(30_000) });
  await page.getByTestId("outliner-actors-tab").click();
  await page.getByTestId("outliner-search").fill(actor.name);
  await row(page, actor.id).click();
}

async function openWindow(page: Page): Promise<void> {
  await page.getByTestId("add-actor-button").hover();
  await page.locator(".add-actor-menu").getByText("Terrain", { exact: true }).first().hover();
  await page.locator("[data-testid='add-action-forge.worldBuilder']:visible").click();
  await expect(page.getByTestId("world-builder")).toBeVisible();
}

test("World Builder: add the pack, preview, build into the open level keeping its sky, replace a world only after a question", async ({ page }) => {
  testBudget(1_200_000);
  await page.addInitScript((level) => localStorage.setItem(`forge.editor.hlod.auto:Starter/${level}`, "false"), LEVEL);
  const errors = await openEditor(page, { base, level: LEVEL, allow: RESTARTING });
  await openWindow(page);

  // The pack is missing: nothing can be built; one button adds it and the server restarts under the page.
  await expect(page.getByTestId("world-builder-pack")).toContainText("worldbuilder");
  await expect(page.getByTestId("random-world-create")).toBeDisabled();
  await page.getByTestId("world-builder-add-pack").click();
  await expect(page.getByTestId("world-builder-pack")).toBeHidden({ timeout: patient(60_000) });
  expect(JSON.parse(await text("forge.project.json"))).toMatchObject({ contentPacks: ["starter", "worldbuilder"] });
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: patient(60_000) });

  // The choices: the preview follows them, water says it waits, an island narrows the others.
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(30_000) });
  await expect(page.getByTestId("random-world-summary")).toContainText("2 × 2 km");
  await expect(page.getByTestId("world-builder-water-note")).toBeHidden();
  const naturalDensity = field(page, "naturalDensity");
  await expect(naturalDensity).toHaveValue("medium");
  await expect(naturalDensity.locator("option")).toHaveText(["Low", "Medium", "High"]);
  for (const id of ["forest", "rocks", "groundVegetation", "geology", "geologyDensity"]) {
    await expect(field(page, id)).toHaveCount(0);
  }
  await expect(page.getByText("Ground Vegetation Multipliers", { exact: true })).toHaveCount(0);
  await field(page, "landform").selectOption("island");
  await expect(field(page, "islandForm").locator("option")).toHaveText([
    "Geniş Gövde", "Uzun Sırt", "İki Bölge", "Üçgensi Ada", "Korunaklı Koy",
  ]);
  await expect(field(page, "islandForm")).toHaveValue("broadBody");
  await expect(page.getByTestId("world-builder-water-note")).toBeVisible();
  await expect(field(page, "rivers")).toHaveCount(0);
  await expect(field(page, "size").locator("option")).toHaveText(["1 km", "2 km", "4 km"]);
  await field(page, "size").selectOption("4km");
  await expect(page.getByTestId("random-world-summary")).toContainText("4 × 4 km", { timeout: patient(30_000) });
  await field(page, "landform").selectOption("coast");
  await expect(field(page, "size").locator("option")).toHaveText(["1 km", "2 km"]);
  await field(page, "landform").selectOption("plain");
  await field(page, "size").selectOption("1km");
  await field(page, "cover").selectOption("steppe");
  await naturalDensity.selectOption("high");
  await page.getByTestId("random-world-settlement").first().getByTestId("random-world-remove").click();
  await expect(page.getByTestId("random-world-settlement")).toHaveCount(1);
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready");
  await expect(page.getByTestId("random-world-summary")).toContainText("1 × 1 km · 1 yerleşim");

  // The target is the open level. It holds scene settings only, so Create asks nothing (a dialog would be dismissed); an unsaved name stays.
  await expect(page.getByTestId("random-world-level")).toHaveText(LEVEL);
  page.once("dialog", (dialog) => void dialog.accept("Kept Sky"));
  await row(page, ENVIRONMENT).dblclick();
  await expect(row(page, ENVIRONMENT).locator("strong")).toHaveText("Kept Sky");
  await page.evaluate(() => { (window as unknown as { beforeReplace: boolean }).beforeReplace = true; });
  await page.getByTestId("random-world-create").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { beforeReplace?: boolean }).beforeReplace ?? false).catch(() => true), { timeout: patient(90_000) }).toBe(false);
  await expect(page).toHaveURL(/level=content%2Flevels%2FSmoke/);
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: patient(90_000) });
  await expect(page.getByTestId("editor-status")).toContainText("World built");
  // The project has a family sheet that lists none of them.
  await expect(page.getByTestId("editor-status")).toContainText(/Not approved: .*Broadleaf \(pending\)/);

  // On disk: the brief beside the level, plant rules on the terrain, rocks and trees from the starter pack.
  const level = JSON.parse(await text("content/levels/Smoke/level.json")) as { id: string; actors: { name: string; components: Record<string, { type: string; rules?: unknown[] }> }[] };
  expect(level.id).toBe(LEVEL_ID);
  expect(level.actors.map((actor) => actor.name).filter((name) => /Sky|Sun/.test(name))).toEqual(["Kept Sky"]);
  const terrain = level.actors.find((actor) => actor.components.terrain)!;
  expect(terrain.components.foliage).toMatchObject({ type: "forge.landscapeFoliage@1" });
  expect(terrain.components.foliage!.rules!.length).toBeGreaterThan(0);
  const brief = JSON.parse(await text("content/levels/Smoke/Smoke.worldbrief.json")).data;
  expect(brief.cover.file).toContain("steppe");
  expect(brief.cover).toMatchObject({
    forest: "high", rocks: "high", groundVegetation: "high", groundVegetationFactor: 2,
  });
  expect(brief.geology).toMatchObject({ character: "auto", density: 0.8 });
  await expect(named(page, terrain.name)).toBeVisible();

  // The Content Browser lists it.
  await page.locator("[data-content-toggle]").click();
  await page.locator('button.folder-row[title="content/levels"]').click();
  await expect(page.locator('[data-asset-path="content/levels/Smoke/level.json"], [data-asset-path="content/levels/Smoke"]').first()).toBeVisible();
  await page.locator("[data-content-toggle]").click();

  // Nature is generated: the rules name the recipes' Foliage Types, and one tree of a starter family stands in the settlement.
  const types = new Map<string, string>(), families = new Map<string, string>();
  for (const folder of PLANTS) for (const name of await readdir(folder)) {
    if (!/\.(foliagetype|plantfamily)\.json$/.test(name)) continue;
    const { id } = JSON.parse(await readFile(join(folder, name), "utf8")) as { id: string };
    (name.endsWith(".plantfamily.json") ? families : types).set(id, name);
  }
  const grown = (terrain.components.foliage!.rules as { foliageType: string }[]).map((rule) => types.get(rule.foliageType));
  expect(grown).not.toContain(undefined);
  expect(grown).toEqual(expect.arrayContaining(["MeadowGrass_1.foliagetype.json", "MeadowGrass_3.foliagetype.json", "JuniperUpright_1.foliagetype.json", "WildRose_1.foliagetype.json", "Dogwood_1.foliagetype.json", "Poplar_1.foliagetype.json", "Poplar_11_young.foliagetype.json"]));
  const [tree, ...more] = await treesOf();
  expect(more).toEqual([]);
  expect(families.get(tree!.components!.plant!.family as string)).toMatch(/^(Broadleaf|Oak|Maple|Birch)\.plantfamily\.json$/);

  // Edit the tree, save, open the level again: the same family, the new place.
  await selectIn(page, tree!);
  await page.getByTestId("outliner-search").fill("");
  await page.locator('[data-testid="outliner-folder"][data-folder="World"]').click();
  await page.locator('[data-testid="outliner-folder"][data-folder="World/Vegetation"]').click();
  await expect(row(page, tree!.id)).toBeVisible();
  const raised = Number((tree!.transform.p[1] + 2).toFixed(2));
  await page.getByTestId("detail-transform.p[1]").fill(String(raised));
  await page.getByTestId("detail-transform.p[1]").press("Enter");
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Saved /);
  const [saved] = await treesOf();
  expect(saved).toMatchObject({ id: tree!.id, components: tree!.components });
  expect(saved!.transform.p[1]).toBeCloseTo(raised, 2);
  await page.reload();
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: patient(90_000) });
  await selectIn(page, tree!);
  await expect(page.getByTestId("detail-transform.p[1]")).toHaveValue(String(raised));
  await page.getByTestId("forge-canvas").hover();
  await page.keyboard.press("f");
  for (let step = 0; step < 14; step += 1) { await page.mouse.wheel(0, 240); await page.waitForTimeout(60); }
  await page.waitForTimeout(6_000); // Its models and the foliage round it, for the one picture.
  await page.screenshot({ path: join(REPO, ".forge-cache/world-builder", `nature-${BACKEND}.png`) });

  // The sheet is in the Content Browser.
  await page.locator("[data-content-toggle]").click();
  await page.locator('button.folder-row[title="content"]').click();
  await expect(page.locator('[data-asset-path="content/nature.familysheet.json"]')).toBeVisible();
  await page.locator("[data-content-toggle]").click();

  // A level that holds a world is replaced only after a question, with its level id and its sky.
  await openWindow(page);
  await expect(page.getByTestId("random-world-level")).toHaveText("content/levels/Smoke");
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(30_000) });
  page.once("dialog", (dialog) => void dialog.dismiss());
  await page.getByTestId("random-world-create").click();
  await expect(panel(page)).toHaveAttribute("data-create-state", "cancelled");
  await field(page, "cover").selectOption("desert");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.evaluate(() => { (window as unknown as { beforeReplace: boolean }).beforeReplace = true; });
  await page.getByTestId("random-world-create").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { beforeReplace?: boolean }).beforeReplace ?? false).catch(() => true), { timeout: patient(90_000) }).toBe(false);
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: patient(90_000) });
  const again = JSON.parse(await text("content/levels/Smoke/level.json")) as typeof level;
  expect(again.id).toBe(LEVEL_ID);
  expect(again.actors.map((actor) => actor.name)).toContain("Kept Sky");
  expect((JSON.parse(await text("content/levels/Smoke/Smoke.worldbrief.json")) as { data: { cover: { file: string } } }).data.cover.file).toContain("desert");
  expect(errors).toEqual([]);
});

test("PLE-08 Lake Ecosystem profile, density and brush survive save, reload and Play", async ({ page }) => {
  testBudget(1_200_000);
  const levelPath = "content/levels/Lakes";
  const errors = await openEditor(page, { base, level: levelPath, allow: [...RESTARTING, ...WEBGL2_LIMITS] });
  await openWindow(page);
  const addPack = page.getByTestId("world-builder-add-pack");
  if (await addPack.isVisible()) {
    await addPack.click();
    await expect(page.getByTestId("world-builder-pack")).toBeHidden({ timeout: patient(60_000) });
  }
  await expect(field(page, "lakeEcosystem")).toHaveCount(0);
  await field(page, "size").selectOption("2km");
  await field(page, "landform").selectOption("valley");
  await expect(field(page, "riverEcosystem")).toHaveCount(0);
  await field(page, "rivers").fill("1");
  await field(page, "rivers").press("Tab");
  await expect(field(page, "riverEcosystem")).toHaveValue("cover");
  await expect(field(page, "riverEcosystem").locator("option")).toHaveText(["Cover Default", "None", "Braided River", "Forest Creek", "Mediterranean River", "Mountain River", "River Sedge", "Temperate River", "Vegetated Stream", "Wetland River"]);
  await field(page, "rivers").fill("0");
  await field(page, "rivers").press("Tab");
  await field(page, "lakes").fill("2");
  await field(page, "lakes").press("Tab");
  await field(page, "cover").selectOption("alpine");
  await field(page, "seed").fill("1042");
  await field(page, "seed").press("Tab");
  const select = field(page, "lakeEcosystem");
  await expect(select).toHaveValue("cover");
  await expect(select.locator("option")).toHaveText(["Cover Default", "None", "Alpine Lake", "Marsh & Wetland", "Meadow Pond", "Mediterranean Lake", "Temperate Forest Lake"]);
  const alpine = await select.getByRole("option", { name: "Alpine Lake", exact: true }).getAttribute("value");
  const profile = await select.selectOption({ label: "Marsh & Wetland" });
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(30_000) });
  await page.getByTestId("random-world-create").click();
  await expect(page.getByTestId("editor-status")).toContainText("World built", { timeout: patient(120_000) });
  const brief = JSON.parse(await text(`${levelPath}/Lakes.worldbrief.json`));
  expect(brief.data.cover.lakeEcosystem).toBe(profile[0]);
  const savedLevel = async () => JSON.parse(await text(`${levelPath}/level.json`)) as { actors: Actor[] };
  const level = await savedLevel();
  const lakes = level.actors.filter((actor) => actor.name.startsWith("Lake "));
  expect(lakes).toHaveLength(2);
  expect(lakes.map((actor) => actor.components?.ecosystem?.profile)).toEqual([profile[0], profile[0]]);

  const lake = lakes[0]!;
  await page.addInitScript(({ level, position }) => {
    const [x, y, z] = position;
    const half = Math.atan2(36, 9) / 2;
    localStorage.setItem(`forge.editor.cameraPose.${encodeURIComponent(`Starter/${level}`)}`, JSON.stringify({
      position: [x, y + 36, z + 9], quaternion: [-Math.sin(half), 0, 0, Math.cos(half)], up: [0, 1, 0],
    }));
  }, { level: levelPath, position: lake.transform.p });
  const reopenedErrors = await openEditor(page, { base, level: levelPath, allow: WEBGL2_LIMITS });
  const selectLake = async (actor: Actor) => {
    // Outliner slots are recycled as streamed actors arrive. Dispatch on the actor row in its current slot.
    await row(page, actor.id).dispatchEvent("click");
    await expect(page.getByTestId("detail-name")).toHaveValue(actor.name);
  };
  await selectLake(lake);
  await expect(page.getByTestId("water-status")).toHaveText("Hazır.", { timeout: patient(90_000) });
  const reeds = page.getByTestId("detail-ecosystem-density.reeds");
  const slider = page.getByTestId("detail-ecosystem-density.reeds-slider");
  await expect(reeds).toHaveValue("1");
  await expect(slider).toBeVisible();
  await slider.evaluate((element) => {
    const input = element as HTMLInputElement;
    input.value = "0";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(reeds).toHaveValue("0");
  await page.getByTestId("editor-undo").click();
  await expect(reeds).toHaveValue("1");
  await page.getByTestId("editor-redo").click();
  await expect(reeds).toHaveValue("0");

  // The brush samples the pointer once per drawn frame. On CI the software WebGL frames are seconds apart and the page
  // stalls on the third stroke, so the brush is checked on the WebGPU run only (`smoke:editor:webgpu`).
  const excluded = page.getByTestId("detail-ecosystem-brushMask[1].erase");
  let exclusion = "", paintId = "";
  if (WEBGPU) {
    const brush = page.getByTestId("lake-brush-toggle"), brushMode = page.getByTestId("lake-brush-mode");
    const brushLayer = page.getByTestId("lake-brush-layer");
    await expect(brushLayer.locator("option").first()).toHaveText(/\S/);
    paintId = await brushLayer.inputValue();
    const drawStroke = async () => {
      await brush.click();
      await expect(brush).toHaveText("Finish Brush");
      const box = (await page.getByTestId("forge-canvas").boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x - 12, y);
      await page.mouse.down();
      await page.mouse.move(x + 12, y, { steps: 5 });
      await page.mouse.up();
      await brush.click();
    };
    await drawStroke();
    const painted = page.getByTestId("detail-ecosystem-brushMask[0].paint");
    await expect(painted).toHaveValue(/-?\d+,-?\d+/);
    await page.getByTestId("editor-undo").click();
    await expect(painted).toHaveCount(0);
    await page.getByTestId("editor-redo").click();
    await expect(painted).toHaveValue(/-?\d+,-?\d+/);
    await brushMode.selectOption("erase");
    await brushLayer.selectOption(paintId);
    await drawStroke();
    await expect(page.getByTestId("detail-ecosystem-brushMask[0].erase")).toHaveValue(/-?\d+,-?\d+/);
    await brushMode.selectOption("exclude");
    await drawStroke();
    await expect(excluded).toHaveValue(/-?\d+,-?\d+/);
    exclusion = await excluded.inputValue();
  }
  await page.getByTestId("editor-save").click();
  await expect.poll(async () => (await savedLevel()).actors.find(({ id }) => id === lake.id)?.components?.ecosystem).toMatchObject({
    density: { reeds: 0 },
    ...(WEBGPU ? { brushMask: [{ layer: paintId, erase: expect.any(String) }, { layer: "", erase: exclusion }] } : {}),
  });

  const reloadErrors = await openEditor(page, { base, level: levelPath, allow: WEBGL2_LIMITS });
  await selectLake(lake);
  await expect(reeds).toHaveValue("0");
  if (WEBGPU) await expect(excluded).toHaveValue(exclusion);
  await selectLake(lakes[1]!);
  await expect(reeds).toHaveValue("1");
  await expect(excluded).toHaveCount(0);
  await selectLake(lake);
  const profileField = page.getByTestId("detail-ecosystem-profile");
  await profileField.locator("xpath=..").getByRole("button", { name: "Select asset" }).click();
  const alpineAsset = page.locator(`[data-testid="asset-picker-item"][data-id="${alpine}"]`);
  await expect(alpineAsset).toBeVisible();
  await alpineAsset.click();
  await expect(profileField).toHaveAttribute("title", alpine!);
  await page.getByTestId("editor-undo").click();
  await expect(profileField).toHaveAttribute("title", profile[0]!);
  await row(page, lake.id).click({ button: "right" });
  await page.getByTestId("outliner-menu-delete").click();
  await expect(row(page, lake.id)).toHaveCount(0);
  await page.getByTestId("editor-undo").click();
  await selectLake(lake);
  if (WEBGPU) await expect(excluded).toHaveValue(exclusion);
  await expect(profileField).toHaveAttribute("title", profile[0]!);

  const popup = page.context().waitForEvent("page", { timeout: patient(30_000) });
  await page.getByTestId("editor-play").click();
  const play = await popup;
  const playErrors = watchErrors(play, WEBGL2_LIMITS);
  await expect(play.locator(`canvas[data-forge-backend="${BACKEND}"]`)).toBeVisible({ timeout: patient(60_000) });
  // Software WebGL needs far longer than any CI budget to prepare the lake water in Play; the real GPU run checks it.
  if (WEBGPU) await expect.poll(() => play.evaluate(async (ids) => {
    type Ring = { rings: number; instances: number };
    const dev = (window as unknown as { __forgeDev?: {
      waterResult(id: string): Promise<string | undefined>;
      host(): { world?: { scene: { getObjectByName(name: string): { userData: { forgeDebugFoliage?: { ring(): Ring } } } | undefined } } } | null;
    } }).__forgeDev;
    if (!dev) return false;
    const water = await Promise.all(ids.map((id) => dev.waterResult(id)));
    const ring = dev.host()?.world?.scene.getObjectByName("foliage")?.userData.forgeDebugFoliage?.ring();
    return water.every((status) => status === "Hazır.") && (ring?.rings ?? 0) >= 3 && (ring?.instances ?? 0) > 0;
  }, lakes.map(({ id }) => id)), { timeout: patient(90_000) }).toBe(true);
  await play.close();
  expect(errors).toEqual([]);
  expect(reopenedErrors).toEqual([]);
  expect(reloadErrors).toEqual([]);
  expect(playErrors).toEqual([]);
});

test("PG8 Meadow builds base cover, short grass, clover, wildflowers and dry seed heads with Low natural density", async ({ page }) => {
  testBudget(240_000);
  const levelPath = "content/levels/Meadow";
  const errors = await openEditor(page, { base, level: levelPath, allow: RESTARTING });
  await openWindow(page);
  const addPack = page.getByTestId("world-builder-add-pack");
  if (await addPack.isVisible()) {
    await addPack.click();
    await expect(page.getByTestId("world-builder-pack")).toBeHidden({ timeout: patient(60_000) });
  }
  await field(page, "size").selectOption("1km");
  await field(page, "landform").selectOption("plain");
  await field(page, "cover").selectOption("meadow");
  await field(page, "naturalDensity").selectOption("low");
  await field(page, "seed").fill("37687");
  await field(page, "seed").press("Tab");
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(30_000) });
  await page.getByTestId("random-world-create").click();
  await expect(page.getByTestId("editor-status")).toContainText("World built", { timeout: patient(120_000) });
  const brief = JSON.parse(await text(`${levelPath}/Meadow.worldbrief.json`));
  expect(brief.data.seed).toBe(37687);
  expect(brief.data.cover.file).toContain("meadow.cover.json");
  expect(brief.data.cover).toMatchObject({ forest: "low", rocks: "low", groundVegetation: "low", groundVegetationFactor: 0.5, meadowBaseFactor: 0.5 });
  expect(brief.data.geology).toMatchObject({ character: "auto", density: 0.4 });
  const level = JSON.parse(await text(`${levelPath}/level.json`));
  const rules = level.actors.find((actor: Actor) => actor.components?.terrain).components.foliage.rules;
  expect(rules).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "meadow-grass-3", layer: "meadow-islands" }),
    expect.objectContaining({ id: "meadow-clover-2", layer: "meadow-islands" }),
    expect.objectContaining({ id: "meadow-wildflower-2", layer: "meadow-islands" }),
    expect.objectContaining({ id: "meadow-seed-head-2", layer: "meadow-islands" }),
    // The two prototypes share the recipe's density of 2 scaled by the base multiplier.
    expect.objectContaining({ id: "meadow-base-grass", layer: "meadow", density: 0.5 }),
    expect.objectContaining({ id: "meadow-base-grass-2", layer: "meadow", density: 0.5 }),
  ]));
  expect(errors).toEqual([]);
});

test("PG6 Forest builds with starter deadwood, litter and cypress", async ({ page }, info) => {
  testBudget(180_000);
  const levelPath = "content/levels/PG6Forest";
  writeLevel(levelPath, `lvl_${"8".repeat(32)}`, [], project);
  const errors = await openEditor(page, { base, level: levelPath, allow: RESTARTING });
  await openWindow(page);
  const addPack = field(page, "add-pack");
  if (await addPack.isVisible()) {
    await addPack.click();
    await expect(field(page, "pack")).toBeHidden({ timeout: patient(60_000) });
  }
  await expect(field(page, "cover")).toHaveValue("forest");
  await field(page, "size").selectOption("1km");
  await field(page, "seed").fill("37687");
  await field(page, "seed").press("Tab");
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(30_000) });
  await page.getByTestId("random-world-create").click();
  await expect(page.getByTestId("editor-status")).toContainText("World built", { timeout: patient(90_000) });
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1");

  const level = JSON.parse(await text(`${levelPath}/level.json`)) as { actors: Actor[] };
  const foliage = level.actors.find((actor) => actor.components?.terrain)?.components?.foliage;
  const rules = foliage?.rules as { id: string; layer: string; foliageType: string }[] | undefined;
  expect(rules).toBeDefined();
  for (const [rule, folder, name, generator, seed] of [
    ["forest-cypress", "trees", "Cypress", "tree", "1"],
    ["forest-cypress-young", "trees", "Cypress", "tree", "11_young"],
    ["forest-oak-stump", "deadwood", "OakStump", "deadwood", "1"],
    ["forest-pine-fallen-log", "deadwood", "PineFallenLog", "deadwood", "1"],
    ["forest-birch-broken-branch", "deadwood", "BirchBrokenBranch", "deadwood", "1"],
    ["forest-oak-fallen-leaves", "litter", "OakFallenLeaves", "litter", "1"],
    ["forest-pine-cones", "litter", "PineCones", "litter", "1"],
    ["forest-birch-twigs", "litter", "BirchTwigs", "litter", "1"],
    ["forest-rounded-pebble-cluster", "litter", "RoundedPebbleCluster", "litter", "1"],
  ] as const) {
    const recipe = JSON.parse(await readFile(join(REPO, "content/packs/starter/procgen", folder, `${name}.${generator}recipe.json`), "utf8")) as { id: string };
    expect(rules).toContainEqual(expect.objectContaining({
      id: rule, layer: "forest", foliageType: generatedOutputId(recipe.id, `${generator}/${seed}/foliageType`),
    }));
  }
  await info.attach("PG6 Forest", { body: await page.screenshot(), contentType: "image/png" });
  expect(errors).toEqual([]);
});

test("World Builder creates an island beach without preset or mode buttons", async ({ page }, info) => {
  testBudget(240_000);
  const level = "content/levels/IslandBeach";
  writeLevel(level, `lvl_${"8".repeat(32)}`, [], project);
  const errors = await openEditor(page, { base, level, allow: [...RESTARTING, ...WEBGL2_LIMITS] });
  await openWindow(page);
  if (await field(page, "add-pack").isVisible()) {
    await field(page, "add-pack").click();
    await expect(field(page, "pack")).toBeHidden({ timeout: patient(60_000) });
  }
  // Adding the pack restarts the server. A hidden pack prompt can also
  // mean that the old document has just been unloaded.
  await expect(page.getByTestId("forge-editor")).toHaveAttribute("data-editor-ready", "1", { timeout: patient(60_000) });
  await expect(field(page, "naturalDensity")).toHaveValue("medium", { timeout: patient(60_000) });
  for (const id of ["hills91", "coast1203", "bay1203", "natural-hills", "natural-shore", "hills-note"]) {
    await expect(field(page, id)).toHaveCount(0);
  }
  await field(page, "size").selectOption("1km");
  await field(page, "landform").selectOption("island");
  await field(page, "islandForm").selectOption("shelteredBay");
  await field(page, "seed").fill("1203");
  await field(page, "seed").press("Tab");
  await field(page, "cover").selectOption("meadow");
  // Without roads the settlements are out of reach; the choice comes back with them.
  await field(page, "roads").uncheck();
  await expect(page.getByTestId("random-world-settlement").first()).toBeHidden();
  await field(page, "roads").check();
  await expect(page.getByTestId("random-world-settlement").first()).toBeVisible();
  await page.getByTestId("random-world-remove").first().click();
  await page.getByTestId("random-world-remove").first().click();
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(60_000) });
  await page.getByTestId("world-builder").screenshot({ path: info.outputPath("world-builder.png") });
  await page.getByTestId("random-world-create").click();
  await expect(page.getByTestId("editor-status")).toContainText("World built", { timeout: patient(120_000) });
  expect(JSON.parse(await text(`${level}/IslandBeach.worldbrief.json`)).data)
    .toMatchObject({ terrainVersion: 3, seed: 1203, settlements: [], water: [] });
  const terrain = JSON.parse(await text(`${level}/terrain/terrain.terrain.json`)).data;
  // Every world has roads, so a meadow island has one spare paint channel: wet sand, no wind ripples.
  expect(terrain.layers).toEqual(expect.arrayContaining([expect.objectContaining({ id: "swash" }), expect.objectContaining({ id: "road" })]));
  expect(JSON.parse(await text(`${level}/foliage.json`)).types.length).toBeGreaterThan(12);
  expect(terrain.tiles).toHaveLength(64);
  expect(errors).toEqual([]);
});

test("TGE.1 previews geology and builds it into the open level", async ({ page }) => {
  testBudget(180_000);
  const source = "content/levels/TGE";
  writeLevel(source, `lvl_${"7".repeat(32)}`, [{
    id: `act_${"7".repeat(32)}`, name: "Authored Actor", class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, components: {},
  }], project);
  const original = await text(`${source}/level.json`);
  const errors = await openEditor(page, { base, level: source, allow: RESTARTING });
  await openWindow(page);
  const addPack = field(page, "add-pack");
  if (await addPack.isVisible()) {
    await addPack.click();
    await expect(field(page, "pack")).toBeHidden({ timeout: patient(60_000) });
  }
  await field(page, "size").selectOption("1km");
  await field(page, "landform").selectOption("valley");
  await field(page, "cover").selectOption("meadow");
  await expect(field(page, "naturalDensity")).toHaveValue("medium");
  await field(page, "seed").fill("37687");
  await field(page, "seed").press("Tab");
  await expect(panel(page)).toHaveAttribute("data-preview-state", "ready", { timeout: patient(30_000) });
  const overlay = field(page, "geology-overlay");
  await overlay.click();
  await expect(overlay).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("random-world-level")).toHaveText(source);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByTestId("random-world-create").click();
  await expect(page.getByTestId("editor-status")).toContainText("World built", { timeout: patient(90_000) });
  expect(await text(`${source}/level.json`)).not.toBe(original);
  const definition = JSON.parse(await text(`${source}/terrain/terrain.terrain.json`));
  expect(definition.data.geology.selection).toMatchObject({ character: "auto", profileVersion: 5, density: 0.6 });
  expect(definition.data.geology.candidates).toHaveLength(0);
  expect(definition.data.geology.landforms.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
