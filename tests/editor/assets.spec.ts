// Phase 4 / 7: a complete temporary game (including its own JSON asset
// schema), no writes to real engine/sample content. Real GPU mode uses the
// same scenarios with the WebGPU smoke command and --headed.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { expect, type Page, type TestInfo } from "@playwright/test";
import { encodeRgbaPng } from "../../tools/procgen/png.ts";
import { forgeServerPlugin } from "../../tools/server/vitePlugin.ts";
import { cubeGlb } from "./glb.ts";
import { openEditor, patient, row, testBudget, WEBGL_QUERY, WEBGPU, SAVE_CONFLICT, test } from "./support.ts";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const LEVEL = "content/levels/assets", FOLDER = "content/asset-editors";
const MODEL = `ast_${"a".repeat(31)}1`, MATERIAL = `ast_${"a".repeat(31)}2`, CLASS = `ast_${"a".repeat(31)}3`, DATA = `ast_${"a".repeat(31)}4`;
const EXTRA_DATA = `ast_${"a".repeat(31)}0`;
const CATEGORY = `ast_${"a".repeat(31)}b`;
const EFFECT = `ast_${"f".repeat(30)}01`, ATLAS = `ast_${"f".repeat(30)}02`;
const MESH = `act_${"b".repeat(31)}1`, INSTANCE = `act_${"b".repeat(31)}2`, CHILD = `act_${"b".repeat(31)}3`;
const RIG = `ast_${"f".repeat(30)}04`, RIG_CLASS = `ast_${"f".repeat(30)}05`, CHARACTER = `act_${"b".repeat(31)}4`;
let temp: string, project: string, server: ViteDevServer | undefined, base: string;
const disk = (path: string) => join(project, ...path.split("/"));
const json = async (path: string) => JSON.parse(await readFile(disk(path), "utf8"));
const write = (path: string, value: unknown) => writeFile(disk(path), JSON.stringify(value));
const species = async (name: string) => JSON.parse(await readFile(join(REPO, "content/packs/starter/procgen/trees", `${name}.treerecipe.json`), "utf8"));
const SHEET = `ast_${"d".repeat(32)}`;
const comparison = `${FOLDER}/comparison.treerecipe.json`, comparisonId = `ast_${"a".repeat(31)}6`;
const MEADOW = [["MeadowClover", "clover", 53], ["MeadowWildflower", "wildflower", 71], ["MeadowSeedHeads", "seed-head", 61]] as const;

test.beforeAll(async () => {
  temp = await mkdtemp(join(tmpdir(), "forge-asset-editors-smoke-")); project = join(temp, "game");
  await cp(join(REPO, "samples/starter"), project, { recursive: true });
  await mkdir(disk(FOLDER), { recursive: true }); await mkdir(disk(LEVEL), { recursive: true });
  await writeFile(disk("src/game.ts"), `import { defineGameModule, defineFeature, defineJsonAssetType, defineSubsystem, DataAssetsKey, SkeletalClipsKey, array, assetRef, object, text, num } from '@forge/sdk';
const Category = defineJsonAssetType('test.category', 1, { suffix: '.category.json', fields: { name: text({default:'Category'}) } });
const Values = defineJsonAssetType('test.values', 1, { suffix: '.values.json', fields: { title: text({default:'Values'}), category: assetRef({assetType:Category.name}), rows: array(object({ label: text(), value: num({default:0,min:0,max:100}), stats: object({ speed: num({default:0}) }) })) } });
const AnimationEventProbe = defineSubsystem({ id:'test.animationEventProbe', create(world) {
  let stop: (() => void) | undefined;
  return {
    beginPlay() { stop = world.services.get(SkeletalClipsKey)?.onAnimationEvent((event) => {
      document.documentElement.dataset.animationEvent = JSON.stringify(event);
    }); },
    endPlay() { stop?.(); },
  };
} });
export default defineGameModule({ id:'starter.assets', features:[defineFeature({id:'test.values',assetTypes:[Values, Category],subsystems:[AnimationEventProbe]})],
  async validateData(assets) {
    const all = await assets.list(Values);
    return all.filter(row => row.title === 'Require category' && !row.category).map(row => row.title + ': choose a category.');
  },
  onBeginPlay(ctx) {
    if (!new URLSearchParams(location.search).has('readAssets')) return;
    const assets = ctx.services.require(DataAssetsKey);
    void Promise.all([assets.get(Values, '${DATA}'), assets.list(Values)]).then(([record, records]) => {
      document.documentElement.dataset.dataAssets = JSON.stringify({ value: record?.rows[0]?.value, titles: records.map(row => row.title) });
    });
  },
});\n`);
  await writeFile(disk(`${FOLDER}/cube.glb`), cubeGlb());
  await write(`${FOLDER}/cube.glb.meta.json`, { schema: "forge.assetMeta/1", id: MODEL, type: "forge.model@2", license: "CC0-1.0", source: { origin: "asset editor smoke" }, import: { materials: [MATERIAL] } });
  await write(`${FOLDER}/surface.material.json`, { schema: "forge.material/1", id: MATERIAL, baseColor: "#aa2200", roughness: 0.5 });
  const tree = JSON.parse(await readFile(join(REPO, "content/packs/starter/procgen/trees/Broadleaf.treerecipe.json"), "utf8"));
  await write(`${FOLDER}/grove.treerecipe.json`, { ...tree, id: `ast_${"a".repeat(31)}5`, variants: [1], young: { age: 0.2, variants: [9] }, impostor: { ...tree.impostor, views: 4, frameSize: "64" } });
  const family = JSON.parse(await readFile(join(REPO, "content/packs/starter/procgen/trees/Broadleaf/Broadleaf.plantfamily.json"), "utf8"));
  await write(`${FOLDER}/family.plantfamily.json`, { ...family, id: `ast_${"a".repeat(31)}9` });
  await write(`${FOLDER}/page.familysheet.json`, { schema: "forge.familySheet/1", id: SHEET, entries: [] });
  const rock = JSON.parse(await readFile(join(REPO, "content/packs/starter/procgen/rocks/RockRounded.rockrecipe.json"), "utf8"));
  await write(`${FOLDER}/boulder.rockrecipe.json`, { ...rock, id: `ast_${"a".repeat(31)}8`, variants: [4, 5], lods: [2, 1] });
  const town = async (path: string) => JSON.parse(await readFile(join(REPO, "content/packs/anatolian-town", path), "utf8"));
  const STYLE = `ast_${"b".repeat(31)}1`, house = await town("recipes/ConcreteHouse.buildingrecipe.json");
  await write(`${FOLDER}/town.buildingstyle.json`, { ...await town("styles/TownConcrete.buildingstyle.json"), id: STYLE, materials: { wall: MATERIAL, roof: null, trim: null } });
  await write(`${FOLDER}/house.buildingrecipe.json`, { ...house, id: `ast_${"b".repeat(31)}2`, style: STYLE, variants: house.variants.slice(0, 2).map((variant: object) => ({ ...variant, door: "recipe" })), door: { ...house.door, position: "left" } });
  // The pack's workshops as they were published, in this project's material.
  await write(`${FOLDER}/TownWorkshop.buildingrecipe.json`, { ...await town("recipes/TownWorkshop.buildingrecipe.json"), style: STYLE });
  for (const name of ["TownWorkshop_71", "TownWorkshop_72"]) {
    const meta = await town(`recipes/TownWorkshop/${name}.glb.meta.json`);
    await writeFile(disk(`${FOLDER}/${name}.glb`), await readFile(join(REPO, "content/packs/anatolian-town/recipes/TownWorkshop", `${name}.glb`)));
    await write(`${FOLDER}/${name}.glb.meta.json`, { ...meta, import: { ...meta.import, materials: meta.import.materials.map(() => MATERIAL) } });
  }
  await write(`${FOLDER}/tree2.treerecipe.json`, { schema: "forge.treeRecipe/1", id: `ast_${"a".repeat(31)}7`, variants: [7] });
  await write(comparison, { ...await species("Oak"), id: comparisonId });
  await write(`${FOLDER}/stump.deadwoodrecipe.json`, { schema: "forge.deadwoodRecipe/1", id: `ast_${"d".repeat(31)}1`, linked: comparisonId, variants: [1] });
  await write(`${FOLDER}/leaves.litterrecipe.json`, { schema: "forge.litterRecipe/1", id: `ast_${"d".repeat(31)}2`, linked: comparisonId, variants: [1] });
  await write(`${FOLDER}/fern.frondrecipe.json`, { schema: "forge.frondRecipe/1", id: `ast_${"d".repeat(31)}3`, variants: [17, 43] });
  for (const [index, [name]] of MEADOW.entries()) {
    const file = `${name}.grassrecipe.json`;
    const recipe = JSON.parse(await readFile(join(REPO, "content/packs/starter/procgen/grass", file), "utf8"));
    await write(`${FOLDER}/${file}`, { ...recipe, id: `ast_${"e".repeat(31)}${index + 1}` });
  }
  await write(`${FOLDER}/item.actor.json`, { schema: "forge.actorClass/1", id: CLASS, name: "Item", components: { shape: { type: "forge.shape@2", primitive: "cube", color: "#c8c8c8" } } });
  await cp(join(REPO, "content/packs/starter/characters/UAL1_TPS.glb"), disk(`${FOLDER}/rig.glb`));
  await write(`${FOLDER}/rig.glb.meta.json`, {
    ...JSON.parse(await readFile(join(REPO, "content/packs/starter/characters/UAL1_TPS.glb.meta.json"), "utf8")),
    id: RIG,
  });
  await write(`${FOLDER}/rig.actor.json`, { schema: "forge.actorClass/1", id: RIG_CLASS, name: "Rig", components: {
    body: { type: "forge.skeletalMesh@1", model: RIG, clip: "Idle_Loop" },
  } });
  await write(`${FOLDER}/data.values.json`, { schema: "test.values/1", id: DATA, title: "Values", rows: Array.from({ length: 1000 }, (_, index) => ({ label: `Row ${index}`, value: index % 100 })) });
  await write(`${FOLDER}/extra.values.json`, { schema: "test.values/1", id: EXTRA_DATA, title: "Second source", rows: [{ label: "Second row", value: 2 }] });
  await write(`${FOLDER}/materials.category.json`, { schema: "test.category/1", id: CATEGORY, name: "Materials" });
  await write(`${LEVEL}/level.json`, { schema: "forge.level/1", id: `lvl_${"c".repeat(32)}`, actors: [
    { id: MESH, name: "Mesh", spatiallyLoaded: false, components: { mesh: { type: "forge.staticMesh@2", mesh: MODEL } } },
    { id: INSTANCE, name: "Instance", class: CLASS, spatiallyLoaded: false, transform: { p: [2, 0, 0] }, overrides: { shape: { type: "forge.shape@2", castShadow: false } } },
    { id: CHILD, name: "Child", parent: MESH, spatiallyLoaded: false, transform: { p: [0, 1, 0] } },
    { id: CHARACTER, name: "Character", class: RIG_CLASS, spatiallyLoaded: false, transform: { p: [5, 0, 0] } },
  ] });
  const colors = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0]];
  const pixels = Uint8Array.from({ length: 32 * 32 * 4 }, (_, i) => {
    const pixel = i >>> 2, color = colors[(pixel % 32 >= 16 ? 1 : 0) + (pixel >= 16 * 32 ? 2 : 0)]!;
    return i % 4 === 3 ? 255 : color[i % 4]!;
  });
  await writeFile(disk(`${FOLDER}/atlas.png`), encodeRgbaPng(32, 32, pixels));
  await write(`${FOLDER}/atlas.png.meta.json`, { schema: "forge.assetMeta/1", id: ATLAS, type: "forge.texture@1", license: "CC0-1.0", source: { origin: "authored" } });
  await write(`${FOLDER}/atlas.effect.json`, { schema: "forge.particleEffect/1", id: EFFECT, texture: ATLAS,
    atlasColumns: 2, atlasRows: 2, atlasFrames: 4, rate: 16, lifetime: 1.6, velocity: [0, 3, 0], spread: 0, size: 0.18, endSize: 0.18 });
  await write(`${FOLDER}/layout.ui.json`, { schema: "forge.uiWidget/1", id: `ast_${"f".repeat(30)}03`, preview: [640, 360],
    nodes: [{ id: "speed", kind: "Text", text: "Speed", anchor: "topRight", offset: [24, 32], size: [96, 36] }] });
  server = await createServer({ root: REPO, configFile: false, logLevel: "error", plugins: [forgeServerPlugin({ projectRoot: project })],
    resolve: { alias: { "@forge/sdk": join(REPO, "src/sdk/index.ts"), "@forge/editor-sdk": join(REPO, "src/editor-sdk/index.ts") } }, server: { host: "127.0.0.1", port: 0 },
  });
  await server.listen(); base = server.resolvedUrls!.local[0]!;
});
test.afterAll(async () => { await server?.close(); if (temp) await rm(temp, { recursive: true, force: true }); });

async function open(page: Page, allow: readonly RegExp[] = []) {
  return openEditor(page, { level: LEVEL, base, allow });
}
async function asset(page: Page, file: string) {
  await page.locator("[data-content-toggle]").click();
  await page.locator(`button.folder-row[title="${FOLDER}"]`).click();
  // Only the cards in view are in the page: a search brings any file of the folder there.
  await page.locator("[data-content-search]").fill(file);
  await page.locator(`[data-asset-path="${FOLDER}/${file}"]`).dblclick();
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-ready", "1");
}
async function save(page: Page) {
  await page.getByTestId("asset-editor-save").click();
  await expect(page.getByTestId("asset-editor-status")).toHaveText(/^Saved /);
  await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
}
async function close(page: Page) {
  await page.getByTestId("asset-editor-close").click();
  await expect(page.getByTestId("asset-editor")).toHaveCount(0);
}
async function previewShot(page: Page, name: string, info: TestInfo) {
  await expect(page.getByTestId("asset-editor-preview")).toHaveAttribute("data-preview-ready", "1");
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const clip = (await page.getByTestId("asset-editor-preview").boundingBox())!;
  const shot = await page.screenshot({ clip, path: join(REPO, ".forge-cache/asset-editor-visual", `${name}-${WEBGL_QUERY ? "webgl" : "webgpu"}.png`) });
  const deviation = await page.evaluate(async (base64) => {
    const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
    const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext("2d")!; context.drawImage(image, 0, 0);
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let sum = 0, squares = 0; const count = data.length / 4;
    for (let i = 0; i < data.length; i += 4) { const value = data[i]! * 0.2126 + data[i + 1]! * 0.7152 + data[i + 2]! * 0.0722; sum += value; squares += value * value; }
    return Math.sqrt(Math.max(0, squares / count - (sum / count) ** 2));
  }, shot.toString("base64"));
  expect(deviation, "the asset preview draws visible geometry").toBeGreaterThan(4);
  await page.screenshot({ path: join(REPO, ".forge-cache/asset-editor-visual", `${name}-window-${WEBGL_QUERY ? "webgl" : "webgpu"}.png`) });
  await info.attach(`${name}-preview`, { body: shot, contentType: "image/png" });
}

test("model damage tools create a linked fracture, explode it and save its bake", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "cube.glb");
  await page.getByTestId("asset-model-new-fracture").click();
  await expect(page.getByTestId("damage-preview-summary")).toHaveText(/^\d+ fracture pieces$/, { timeout: patient(35000) });
  const slider = page.getByTestId("fracture-explosion");
  const range = (await slider.boundingBox())!;
  await slider.click({ position: { x: range.width - 4, y: range.height / 2 } });
  await expect(slider).toHaveValue("1");
  await previewShot(page, "fracture-exploded", info);
  await page.getByRole("button", { name: "Bake & Save", exact: true }).click();
  await expect(page.getByTestId("asset-editor-status")).toHaveText(/^Generated and saved /, { timeout: patient(35000) });
  const document = await json(`${FOLDER}/cube.fracture.json`);
  const meta = await json(`${FOLDER}/cube.fracture.bin.meta.json`);
  expect(document.model).toBe(MODEL);
  expect(document.bake).toBe(meta.id);
  expect(meta.type).toBe("forge.fractureBake@1");
  expect((await readFile(disk(`${FOLDER}/cube.fracture.bin`))).subarray(0, 4).toString()).toBe("FFB1");
  await close(page);
  await row(page, MESH).click();
  await page.getByTestId("detail-add-component").click();
  await page.locator('[data-testid="component-picker-item"][data-id="forge.fracturable"]').click();
  await page.getByTestId("detail-component-fracturable").locator('button[title="Seç"]').click({ timeout: patient(5000) });
  await page.locator(`[data-testid="asset-picker-item"][data-id="${document.id}"]`).click();
  await expect(page.getByTestId("detail-fracturable-asset")).toHaveAttribute("title", document.id);
  const popup = page.waitForEvent("popup", { timeout: patient(15000) });
  await page.getByTestId("editor-play").click();
  const play = await popup;
  try {
    await expect(play.locator(`canvas[data-forge-backend="${WEBGPU ? "webgpu" : "webgl2"}"]`)).toBeVisible();
    await expect.poll(() => play.evaluate(actor => {
      const dev = (window as unknown as {
        __forgeDev?: { damage: { snapshot(): { bakes: number }; inspect(): { fracturable(id: string): { chunks: number } | null } } };
      }).__forgeDev;
      const result = dev?.damage.inspect().fracturable(actor);
      return result && result.chunks > 1 ? dev!.damage.snapshot().bakes : null;
    }, MESH), { timeout: patient(35000) }).toBe(0);
  } finally { await play.close(); }
  expect(errors).toEqual([]);
});

test("model damage tools edit and reopen deformable parts", async ({ page }) => {
  page.setDefaultTimeout(10000);
  const errors = await open(page);
  await asset(page, "cube.glb");
  await page.getByTestId("asset-model-new-deformable").click();
  await expect(page.getByTestId("damage-preview-summary")).toContainText("Mesh nodes: Cube", { timeout: 35000 });
  await page.getByTestId("asset-field-parts-add").click();
  const partId = page.getByTestId("asset-field-parts[0].id");
  await partId.fill("shell");
  await partId.press("Tab");
  await page.getByTestId("asset-field-parts[0].nodes-add").click();
  await page.getByTestId("asset-field-parts[0].nodes[0]").fill("Cube");
  await page.getByTestId("asset-field-parts[0].nodes[0]").press("Tab");
  await expect(page.getByTestId("damage-preview-summary")).toContainText("1 part region");
  await save(page);
  const saved = await json(`${FOLDER}/cube.deformable.json`);
  expect(saved.model).toBe(MODEL);
  expect(saved.parts[0]).toMatchObject({ id: "shell", nodes: ["Cube"] });
  await close(page);
  await asset(page, "cube.glb");
  await page.getByTestId("asset-model-open-deformable").click();
  await page.locator(`[data-testid="asset-damage-picker-item"][data-id="${saved.id}"]`).click();
  await expect(page.getByTestId("damage-preview-summary")).toContainText("1 part region", { timeout: 35000 });
  expect(errors).toEqual([]);
});

test("PG8 meadow recipes display both seeded variants and mesh LODs", async ({ page }, info) => {
  testBudget(120000);
  const errors = await open(page);
  for (const [name, form, seed] of MEADOW) {
    await asset(page, `${name}.grassrecipe.json`);
    const preview = page.getByTestId("asset-editor-preview");
    await expect(page.getByTestId("asset-field-form")).toHaveValue(form);
    await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
    if (form === "seed-head") {
      const plants = page.getByTestId("asset-field-patchPlants");
      await expect(plants).toHaveValue("1");
      await plants.fill("6");
      await plants.press("Tab");
      await expect(preview).toContainText("6 plants");
      await save(page);
      expect((await json(`${FOLDER}/${name}.grassrecipe.json`)).patchPlants).toBe(6);
    }
    await preview.getByLabel("View").selectOption("seeds");
    await expect(page.getByTestId("preview-labels").locator("span")).toHaveText([/^Seed \d+$/, `Seed ${seed}`]);
    await preview.getByLabel("View").selectOption("single");
    await preview.getByLabel("Seed").selectOption(String(seed));
    await preview.getByLabel("View").selectOption("lods");
    await expect(page.getByTestId("preview-labels").locator("span")).toHaveText([/^LOD 0 · \d+/, /^LOD 1 · \d+/]);
    await previewShot(page, `pg8-${form}`, info);
    await close(page);
  }
  expect(errors).toEqual([]);
});

test("PG7 frond recipe previews both LODs and publishes the edited plant family", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "fern.frondrecipe.json");
  const preview = page.getByTestId("asset-editor-preview");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  const count = page.getByTestId("asset-field-fronds");
  await count.fill("6");
  await count.press("Tab");
  await expect(page.getByTestId("frond-preview-stats")).toContainText("6 fronds");
  await preview.getByLabel("View").selectOption("lods");
  await expect(page.getByTestId("preview-labels").locator("span")).toHaveText([/^LOD 0 · \d+$/, /^LOD 1 · \d+$/]);
  await previewShot(page, "pg7-frond", info);
  await page.getByTestId("asset-editor-generate").click();
  await expect(page.getByTestId("asset-editor-status")).toContainText("Generated and saved", { timeout: 60000 });
  expect((await json(`${FOLDER}/fern.frondrecipe.json`)).fronds).toBe(6);
  const family = await json(`${FOLDER}/fern/fern.plantfamily.json`);
  expect(family.prototypes.map((prototype: { seed: number }) => prototype.seed)).toEqual([17, 43]);
  expect(await json(`${FOLDER}/fern/fern_43.foliagetype.json`)).toMatchObject({
    family: family.id, prototype: 1, mesh: family.prototypes[1].lods[0].mesh, lods: family.prototypes[1].lods.slice(1), collision: false,
  });
  await expect(page.getByTestId("asset-related-outputs")).toContainText("fern · Plant Family");
  expect(errors).toEqual([]);
});

test("tree recipe edits the live variant, publishes a family and reopens the saved draft", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "grove.treerecipe.json");
  const preview = page.getByTestId("asset-editor-preview");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  const height = page.getByTestId("asset-field-height");
  await height.fill("10"); await height.press("Tab");
  await height.fill("11"); await height.press("Tab");
  const variant = page.getByTestId("asset-field-variants[0]");
  await variant.fill("7"); await variant.press("Tab");
  await ready(); await expect(preview.getByLabel("Seed")).toHaveValue("7");
  await expect(page.getByTestId("tree-preview-stats")).toContainText("triangles");
  await previewShot(page, "tree-broadleaf-seed7", info);
  await preview.getByLabel("LOD").selectOption("2");
  const triangles = Number((await page.getByTestId("tree-preview-stats").innerText()).split(" ")[0]!.replaceAll(",", ""));
  expect(triangles).toBeLessThanOrEqual(800);
  expect((await json(`${FOLDER}/grove.treerecipe.json`)).height).toBe(12);
  await page.getByTestId("asset-editor-generate").click();
  await expect(page.getByTestId("asset-editor-status")).toContainText("Generated and saved", { timeout: 60000 });
  const family = await json(`${FOLDER}/grove/grove.plantfamily.json`);
  expect(family.prototypes.map((p: { seed: number; young: boolean }) => [p.seed, p.young])).toEqual([[7, false], [9, true]]);
  expect(family.prototypes[0].lods).toHaveLength(3);
  expect((await json(`${FOLDER}/grove/grove_7.foliagetype.json`)).family).toBe(family.id);
  expect(await json(`${FOLDER}/grove/grove_9_young.foliagetype.json`)).toMatchObject({ family: family.id, prototype: 1 });
  await close(page); await asset(page, "grove.treerecipe.json");
  await ready(); await expect(height).toHaveValue("11");
  await expect(preview.getByLabel("Seed")).toHaveValue("7"); expect(errors).toEqual([]);
});

test("a recipe preview whose worker script does not load says so, and recovers from one failed load by itself", async ({ page }) => {
  const errors = await open(page);
  let failing = Infinity, failed = 0;
  await page.route("**/recipePreview.worker.ts*", (route) => {
    if (failing <= 0) return route.continue();
    failing -= 1; failed += 1;
    return route.abort();
  });
  await asset(page, "grove.treerecipe.json");
  const preview = page.getByTestId("asset-editor-preview"), stats = page.getByTestId("tree-preview-stats");
  await expect(stats).toContainText("The preview worker could not be loaded", { timeout: patient(10000) });
  await expect(preview).toHaveAttribute("data-preview-ready", "0");
  expect(failed).toBe(3);
  failing = 1;
  const height = page.getByTestId("asset-field-height");
  await height.fill("10"); await height.press("Tab");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await expect(stats).toContainText("triangles");
  expect(failed).toBe(4);
  expect(errors).toEqual([]);
});

test("tree recipe compares Source, LODs and impostor, shows every seed, the family's memory and the preview's weather", async ({ page }, info) => {
  testBudget(120000);
  const errors = await open(page);
  await asset(page, "grove.treerecipe.json");
  const preview = page.getByTestId("asset-editor-preview"), labels = page.getByTestId("preview-labels").locator("span");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 60000 });
  await ready();
  await expect(page.getByTestId("tree-preview-memory")).toContainText("MiB");
  await preview.getByLabel("View").selectOption("lods");
  await ready();
  await expect(labels).toHaveText([/^Source · /, /^LOD 0 · /, /^LOD 1 · /, /^LOD 2 · /, "Impostor · 2"]);
  await expect(preview.getByLabel("LOD", { exact: false }).first()).toBeDisabled();
  await previewShot(page, "tree-side-by-side", info);
  // The preview's own weather: winter bares a deciduous tree, and the recipe stays as saved.
  await preview.getByLabel("Season").selectOption("winter");
  await previewShot(page, "tree-side-by-side-winter", info);
  await preview.getByLabel("Snow").fill("1");
  await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
  await preview.getByLabel("View").selectOption("seeds");
  await ready();
  await expect(labels).toHaveText([/^Seed [0-9]+$/, "Seed 9 (young)"]);
  // Related: the bark recipe behind the wood material opens from here.
  await expect(page.getByTestId("asset-related-uses")).toContainText("Bark · Surface Texture Recipe");
  await page.getByTestId("asset-related-uses").getByText("M_Bark", { exact: false }).click();
  await expect(page.getByTestId("asset-editor")).not.toHaveAttribute("data-asset-id", `ast_${"a".repeat(31)}5`);
  await close(page); expect(errors).toEqual([]);
});

test("plant family previews prototypes, LODs and a single plant beside foliage in every season; its response edits follow live", async ({ page }, info) => {
  testBudget(120000);
  const errors = await open(page);
  await asset(page, "family.plantfamily.json");
  const preview = page.getByTestId("asset-editor-preview"), labels = page.getByTestId("preview-labels").locator("span");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 60000 });
  await ready();
  await expect(labels).toHaveText(["Prototype 0", "Prototype 1", "Prototype 2", "Prototype 3", "Prototype 4"]);
  const flex = page.getByTestId("asset-field-response.windFlex");
  await flex.fill("0.5"); await flex.press("Tab");
  await ready(); await save(page);
  expect((await json(`${FOLDER}/family.plantfamily.json`)).response.windFlex).toBe(0.5);
  await expect(page.getByTestId("asset-related")).toContainText("Broadleaf · Tree Recipe");
  // The pack's own family has Foliage Types; it opens read-only.
  await page.getByTestId("asset-editor-open").click();
  await page.locator('[data-testid="asset-open-picker-item"][data-id="ast_e6beb70fb2c3ee3f49dc40b4d332462c"]').click();
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", "ast_e6beb70fb2c3ee3f49dc40b4d332462c");
  await ready();
  await preview.getByLabel("View").selectOption("lods"); await ready();
  await expect(labels).toHaveText(["LOD 0", "LOD 1", "LOD 2", "Impostor"]);
  await previewShot(page, "family-lods", info);
  await preview.getByLabel("View").selectOption("foliage"); await ready();
  await expect(labels).toHaveText(["forge.plant", "Foliage"]);
  for (const season of ["spring", "summer", "autumn", "winter"]) {
    await preview.getByLabel("Season").selectOption(season);
    if (season === "winter") await preview.getByLabel("Snow").fill("0.8");
    await previewShot(page, `family-foliage-${season}`, info);
  }
  await close(page); expect(errors).toEqual([]);
});

test("family sheet lists generated recipes, shows their output, keeps an answer for that output and reads Changed after a new one", async ({ page }, info) => {
  testBudget(150000);
  const errors = await open(page);
  await asset(page, "page.familysheet.json");
  await expect(page.getByTestId("family-sheet-list")).toContainText("No recipe is listed");
  await page.getByTestId("family-sheet-add-all").click();
  const broadleaf = page.locator('[data-testid="family-sheet-card"][data-recipe="ast_1cc830feab66656728f8bf965079b68a"]');
  const angular = page.locator('[data-testid="family-sheet-card"]').filter({ hasText: "RockAngular" });
  await expect(broadleaf).toBeVisible();
  // A recipe with no output is not listed by itself; picked by hand it cannot be approved.
  await expect(page.getByTestId("family-sheet-list")).not.toContainText("comparison");
  await page.getByTestId("family-sheet-add").click();
  await page.locator(".details-picker").getByText("comparison").first().click();
  const bare = page.locator('[data-testid="family-sheet-card"]').filter({ hasText: "comparison" });
  await expect(bare).toContainText("not generated");
  await expect(bare.getByTestId("family-sheet-approve")).toBeDisabled();
  await bare.getByTestId("family-sheet-remove").click();
  // The card's output in the preview: a plant and a rock.
  const preview = page.getByTestId("asset-editor-preview"), labels = page.getByTestId("preview-labels").locator("span");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 60000 });
  await broadleaf.locator(".asset-component-node").click(); await ready();
  await expect(labels).toHaveText(["Seed 1", "Seed 2", "Seed 3", "Seed 11 (young)", "Seed 12 (young)"]);
  await preview.getByLabel("View").selectOption("lods"); await ready();
  await expect(labels).toHaveText(["LOD 0", "LOD 1", "LOD 2", "Impostor"]);
  await previewShot(page, "sheet-broadleaf", info);
  await angular.locator(".asset-component-node").click(); await ready();
  await expect(labels).toHaveText(["LOD 0", "LOD 1", "LOD 2"]);
  await previewShot(page, "sheet-rock", info);
  // A building's models stand beside a person, without the plants' season; a plant after it is drawn as before.
  const workshop = page.locator('[data-testid="family-sheet-card"]').filter({ hasText: "TownWorkshop" });
  await workshop.locator(".asset-component-node").click(); await ready();
  await expect(labels).toHaveText([/^71 · [\d.]+ × [\d.]+ × [\d.]+ m$/, /^72 · /]);
  await expect(preview.getByLabel("Season")).toBeHidden();
  await previewShot(page, "sheet-building", info);
  await preview.getByLabel("View").selectOption("1"); await ready();
  await expect(labels).toHaveText([/^72 · /]);
  await workshop.getByTestId("family-sheet-approve").click();
  await expect(workshop).toHaveAttribute("data-state", "approved");
  await workshop.getByTestId("family-sheet-reset").click();
  await angular.locator(".asset-component-node").click(); await ready();
  await expect(labels).toHaveText(["Seed 1", "Seed 2", "Seed 3"]);
  await broadleaf.getByTestId("family-sheet-approve").click();
  await expect(broadleaf).toHaveAttribute("data-state", "approved");
  await angular.getByTestId("family-sheet-reject").click();
  await angular.getByTestId("family-sheet-note").fill("too sharp"); await angular.getByTestId("family-sheet-note").press("Tab");
  await save(page);
  const saved = (await json(`${FOLDER}/page.familysheet.json`)).entries as { recipe: string; status: string; digest: string; note: string }[];
  const approved = saved.find((entry) => entry.status === "approved")!;
  expect(approved).toMatchObject({ recipe: "ast_1cc830feab66656728f8bf965079b68a", digest: expect.stringMatching(/^[0-9a-f]{32}$/) });
  expect(saved.find((entry) => entry.status === "rejected")).toMatchObject({ note: "too sharp" });
  await close(page);
  // Another output than the approved one: the page says so when it is opened again.
  await write(`${FOLDER}/page.familysheet.json`, { schema: "forge.familySheet/1", id: SHEET, entries: saved.map((entry) => entry === approved ? { ...entry, digest: "0".repeat(32) } : entry) });
  await asset(page, "page.familysheet.json");
  await expect(broadleaf).toHaveAttribute("data-state", "changed");
  await expect(angular).toHaveAttribute("data-state", "rejected");
  await close(page); expect(errors).toEqual([]);
});

test("rock recipe previews its seeds, generates models and reopens the saved draft", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "boulder.rockrecipe.json");
  const preview = page.getByTestId("asset-editor-preview");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await ready();
  const cuts = page.getByTestId("asset-field-cuts");
  await cuts.fill("5"); await cuts.press("Tab"); await ready();
  await expect(page.getByTestId("rock-preview-stats")).toContainText("320 triangles");
  await preview.getByLabel("View").selectOption("seeds"); await ready();
  await expect(page.getByTestId("preview-labels").locator("span")).toHaveText(["Seed 4", "Seed 5"]);
  await previewShot(page, "rock-gallery", info);
  await expect(page.getByTestId("asset-related")).toContainText("not generated yet");
  await page.getByTestId("asset-editor-generate").click();
  await expect(page.getByTestId("asset-editor-status")).toContainText("Generated and saved", { timeout: 60000 });
  expect((await json(`${FOLDER}/boulder.rockrecipe.json`)).cuts).toBe(5);
  expect((await json(`${FOLDER}/boulder/boulder_5_lod1.glb.meta.json`)).generated.recipe).toBe(`ast_${"a".repeat(31)}8`);
  await expect(page.getByTestId("asset-related-outputs")).toContainText("Generated (2)");
  await close(page); await asset(page, "boulder.rockrecipe.json"); await ready();
  await expect(cuts).toHaveValue("5"); expect(errors).toEqual([]);
});

test("building recipe previews its prototypes, moves the door, generates models and reopens the same", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "house.buildingrecipe.json");
  const preview = page.getByTestId("asset-editor-preview"), stats = page.getByTestId("building-preview-stats");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await expect(stats).toContainText("2 buildings");
  await previewShot(page, "building-row", info);
  await page.getByTestId("asset-field-door.position").selectOption("right");
  await page.getByTestId("asset-editor-generate").click();
  await expect(page.getByTestId("asset-editor-status")).toContainText("Generated and saved", { timeout: 60000 });
  expect((await json(`${FOLDER}/house.buildingrecipe.json`)).door.position).toBe("right");
  const meta = await json(`${FOLDER}/house/house_21.glb.meta.json`), model = await readFile(disk(`${FOLDER}/house/house_21.glb`));
  expect(meta.generated.generator).toBe("building");
  expect(meta.import.entrances[0].position[0]).toBeGreaterThan(1);
  const shown = (await stats.innerText()).split(" ms")[0]!.split(" · ").slice(0, 2);
  await close(page); await asset(page, "house.buildingrecipe.json");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  for (const text of shown) await expect(stats).toContainText(text);
  // Nothing changed: generating again leaves the same bytes.
  await page.getByTestId("asset-editor-generate").click();
  await expect(page.getByTestId("asset-editor-status")).toContainText(/Generated and saved|up to date/, { timeout: 60000 });
  expect((await readFile(disk(`${FOLDER}/house/house_21.glb`))).equals(model)).toBe(true);
  expect(errors).toEqual([]);
});

test("PG6 previews and publishes linked deadwood and litter recipes", async ({ page }, info) => {
  const errors = await open(page);
  for (const [name, generator] of [["stump", "deadwood"], ["leaves", "litter"]] as const) {
    const file = `${name}.${generator}recipe.json`;
    await asset(page, file);
    const preview = page.getByTestId("asset-editor-preview");
    await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
    await previewShot(page, `pg6-${name}`, info);
    await expect(page.getByTestId("asset-related")).toContainText("comparison");
    await page.getByTestId("asset-editor-generate").click();
    await expect(page.getByTestId("asset-editor-status")).toContainText("Generated and saved", { timeout: 60000 });
    const meta = await json(`${FOLDER}/${name}/${name}_1_lod0.glb.meta.json`);
    expect(meta.generated.generator).toBe(generator);
    expect(meta.import.collision.convex.length).toBe(name === "stump" ? 1 : 0);
    await close(page);
  }
  await asset(page, "grove.treerecipe.json");
  await page.getByTestId("asset-editor-open").click();
  await page.locator('[data-testid="asset-open-picker-item"][data-id="ast_6c9a2e41d8f347b19e5c21a0b748d301"]').click();
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", "ast_6c9a2e41d8f347b19e5c21a0b748d301");
  await expect(page.getByTestId("asset-editor-generate")).toBeDisabled();
  const cypress = page.getByTestId("asset-editor-preview");
  await expect(cypress).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await previewShot(page, "pg6-cypress", info);
  await close(page);
  expect(errors).toEqual([]);
});

test("tree recipe previews starter species, seeds and LODs in a read-only pack", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "grove.treerecipe.json");
  for (const [name, id] of [["broadleaf", "ast_1cc830feab66656728f8bf965079b68a"], ["conifer", "ast_fd4f39c78d58ef550273be682359d194"]] as const) {
    await page.getByTestId("asset-editor-open").click();
    await page.locator(`[data-testid="asset-open-picker-item"][data-id="${id}"]`).click();
    await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", id);
    await expect(page.getByTestId("asset-editor-generate")).toBeDisabled();
    const preview = page.getByTestId("asset-editor-preview");
    for (const seed of ["1", "3"]) {
      await preview.getByLabel("Seed").selectOption(seed);
      await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
      await previewShot(page, `tree-${name}-seed${seed}`, info);
    }
    const bounds = (await preview.boundingBox())!;
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.wheel(0, -850);
    await previewShot(page, `tree-${name}-branch-detail`, info);
    await page.getByTestId("asset-editor-focus").click();
  }
  await close(page); expect(errors).toEqual([]);
});

test("tree recipe changes Habit to Shrub, previews and publishes the new topology", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "tree2.treerecipe.json");
  const habit = page.getByTestId("asset-field-habit");
  const stems = page.getByTestId("asset-field-shrub.stemCount");
  const preview = page.getByTestId("asset-editor-preview");
  await expect(habit).toHaveValue("broadleaf");
  await expect(stems).toHaveCount(0);
  await habit.selectOption("shrub");
  await expect(stems).toHaveValue("6");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await expect(preview.getByLabel("Seed")).toHaveValue("7");
  await previewShot(page, "tree-shrub-habit", info);
  await page.getByTestId("asset-editor-undo").click();
  await expect(habit).toHaveValue("broadleaf");
  await expect(page.getByTestId("asset-field-height")).toHaveValue("12");
  await page.getByTestId("asset-editor-redo").click();
  await stems.fill("7"); await stems.press("Tab");
  await page.getByTestId("asset-editor-generate").click();
  await expect(page.getByTestId("asset-editor-status")).toContainText("Generated and saved", { timeout: 60000 });
  expect(await json(`${FOLDER}/tree2.treerecipe.json`)).toMatchObject({ generatorVersion: 6, habit: "shrub", shrub: { stemCount: 7 } });
  expect(await json(`${FOLDER}/tree2/tree2.plantfamily.json`)).toMatchObject({ generatorVersion: 7, collider: "none", prototypes: [{ seed: 7 }] });
  await page.getByTestId("asset-editor-reload").click();
  await expect(habit).toHaveValue("shrub");
  await expect(stems).toHaveValue("7");
  expect(errors).toEqual([]);
});

test("Species Preset gives a recipe a starter species in one undo and says Custom once it is changed", async ({ page }) => {
  const errors = await open(page);
  await asset(page, "grove.treerecipe.json");
  const species = page.getByTestId("asset-tree-species"), shape = page.getByTestId("asset-field-spray.leafShape"), preview = page.getByTestId("asset-editor-preview");
  const undo = page.getByTestId("asset-editor-undo");
  // The impostor settings of this recipe are its own: not the starter's Broadleaf.
  await expect(species).toHaveValue("");
  await species.selectOption("Pine");
  await expect(species).toHaveValue("Pine");
  await expect(shape).toHaveValue("needle");
  await expect(page.getByTestId("asset-field-habit")).toHaveValue("broadleaf");
  await expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  await species.selectOption("Hazel");
  await expect(page.getByTestId("asset-field-shrub.stemCount")).toHaveValue("6");
  await undo.click();
  await expect(species).toHaveValue("Pine");
  const droop = page.getByTestId("asset-field-growth.droop"); await droop.fill("0.3"); await droop.press("Tab");
  await expect(species).toHaveValue("");
  await undo.click(); await undo.click();
  await expect(shape).toHaveValue("ovate");
  await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
  await close(page); expect(errors).toEqual([]);
});

test("tree growth compares crown and age at a fixed camera across two seeds", async ({ page }) => {
  testBudget(180000);
  const errors = await open(page);
  await asset(page, "comparison.treerecipe.json");
  const preview = page.getByTestId("asset-editor-preview"), surface = preview.locator(".tree-preview-surface");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1", { timeout: 35000 });
  const capture = async (label: string) => {
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await page.screenshot({ clip: (await surface.boundingBox())!, path: join(REPO, ".forge-cache/vegetation-growth",
      `${label}-${WEBGL_QUERY ? "webgl" : "webgpu"}.png`) });
  };
  await ready(); // Frame the mature oak once. Draft changes and disk reloads preserve the orbit.
  for (const name of ["Oak", "Poplar", "Broadleaf"]) {
    if (name !== "Oak") {
      const recipe = await species(name);
      await write(comparison, { ...recipe, id: comparisonId });
      await page.getByTestId("asset-editor-reload").click();
      await expect(page.getByTestId("asset-field-trunkRadius")).toHaveValue(String(recipe.trunkRadius));
      await ready();
    }
    for (const age of [60, 12]) {
      if (age === 12) {
        const field = page.getByTestId("asset-field-growth.age");
        await field.fill(String(age)); await field.press("Tab"); await ready();
      }
      for (const seed of ["1", "2"]) {
        await preview.getByLabel("Seed").selectOption(seed); await ready();
        const label = `${name}-${age}-seed${seed}`;
        const wood = preview.getByLabel("Wood only");
        await wood.uncheck(); await capture(`${label}-leaf`);
        await wood.check(); await capture(`${label}-wood`);
      }
    }
    await page.getByTestId("asset-editor-undo").click();
    await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
  }
  await close(page); expect(errors).toEqual([]);
});

test("S10a game code reads saved JSON data by id and by type", async ({ page }) => {
  await page.goto(`${base}?level=${encodeURIComponent(LEVEL)}&readAssets${WEBGL_QUERY}`);
  await expect(page.getByTestId("forge-canvas")).toHaveAttribute("data-forge-ready", "1");
  await expect(page.locator("html")).toHaveAttribute("data-data-assets", JSON.stringify({ value: 0, titles: ["Second source", "Values"] }));
});

test("S10c one type table edits records and array rows in their own files", async ({ page }) => {
  await open(page);
  await asset(page, "data.values.json");
  const originals = await Promise.all(["data", "extra"].map((name) => readFile(disk(`${FOLDER}/${name}.values.json`))));
  try {
    await page.getByTestId("asset-editor-type-table").click();
    const table = page.getByTestId("asset-type-table");
    await expect(table.getByTestId("asset-table-row")).toHaveCount(2);
    const title = table.getByTestId(`asset-cell-${DATA}-title-value`);
    await title.fill("New title");
    await title.press("Tab");
    await table.getByRole("button", { name: "rows", exact: true }).click();
    await table.getByLabel("Search rows").fill("Second row");
    const value = table.getByTestId(`asset-cell-${EXTRA_DATA}-0-value-value`);
    await value.fill("27");
    await value.press("Tab");
    await page.getByTestId("asset-editor-undo").click();
    await expect(value).toHaveValue("2");
    await page.getByTestId("asset-editor-redo").click();
    await save(page);
    expect((await json(`${FOLDER}/data.values.json`)).title).toBe("New title");
    expect((await json(`${FOLDER}/extra.values.json`)).rows[0].value).toBe(27);
    await close(page);
  } finally {
    await Promise.all(["data", "extra"].map((name, index) => writeFile(disk(`${FOLDER}/${name}.values.json`), originals[index]!)));
  }
});

test("S10d compares with Git HEAD and validates draft references in a type table", async ({ page }) => {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: project, windowsHide: true, stdio: "pipe" });
  git("init");
  git("add", "--", `${FOLDER}/data.values.json`);
  git("-c", "user.name=Forge Test", "-c", "user.email=test@example.invalid", "commit", "-m", "Committed data fixture");
  await open(page);
  await asset(page, "data.values.json");
  await page.getByTestId("asset-editor-type-table").click();
  const table = page.getByTestId("asset-type-table");
  const title = table.getByTestId(`asset-cell-${DATA}-title-value`);
  await title.fill("Require category");
  await title.press("Tab");
  const restore = table.getByRole("button", { name: "Restore committed Title in data" });
  await expect(restore).toBeVisible();
  await page.getByTestId("asset-editor-validate-data").click();
  await expect(page.getByTestId("asset-editor-status")).toHaveText("Require category: choose a category.");
  const category = table.getByTestId(`asset-cell-${DATA}-category-value`);
  await category.locator("..").getByRole("button", { name: "Browse" }).click();
  const picker = page.getByTestId("asset-editor-picker");
  await expect(picker.getByTestId("asset-editor-picker-item")).toHaveCount(1);
  await picker.locator(`[data-id="${CATEGORY}"]`).click();
  await expect(category).toHaveText("materials");
  await page.getByTestId("asset-editor-validate-data").click();
  await expect(page.getByTestId("asset-editor-status")).toHaveText("Data validation passed.");
  await restore.click();
  await expect(title).toHaveValue("Values");
  await expect(restore).toHaveCount(0);
  await page.getByTestId("asset-editor-undo").click();
  await expect(title).toHaveValue("Require category");
  await page.getByTestId("asset-editor-close").click();
  await page.getByTestId("asset-unsaved-discard").click();
  await expect(page.getByTestId("asset-editor")).toHaveCount(0);
});

test("game JSON data: virtual table, compound row form, undo, canonical save and reopen", async ({ page }) => {
  const errors = await open(page); await asset(page, "data.values.json");
  const rows = page.getByTestId("asset-table-row"); expect(await rows.count()).toBeLessThanOrEqual(200);
  const value = page.getByTestId("asset-cell-0-value-value"); await value.fill("37"); await value.press("Tab");
  await expect(page.getByTestId("asset-row-row.value")).toHaveValue("37");
  await page.getByRole("button", { name: "Stats / Speed", exact: true }).click();
  await page.getByLabel("Search rows").fill("Row 999");
  await expect(rows).toHaveCount(1);
  const speed = page.getByTestId("asset-cell-999-stats.speed-value");
  await speed.fill("17");
  await speed.press("Tab");
  await page.getByLabel("Filter column").selectOption("stats.speed");
  await page.getByLabel("Filter value").fill("missing");
  await expect(rows).toHaveCount(0);
  await page.getByLabel("Filter value").fill("17");
  await expect(rows).toHaveCount(1);
  await page.getByLabel("Filter column").selectOption("");
  await page.getByLabel("Search rows").fill("");
  await page.getByRole("button", { name: "Stats / Speed ↑", exact: true }).click();
  await expect(rows.first()).toHaveAttribute("data-row", "999");
  await page.getByRole("button", { name: "Stats / Speed ↓", exact: true }).click();
  await page.getByTestId("asset-editor-undo").click();
  await expect(page.getByTestId("asset-row-row.value")).toHaveValue("37");
  await page.getByTestId("asset-editor-undo").click(); await expect(value).toHaveValue("0");
  await page.getByTestId("asset-editor-redo").click(); await expect(value).toHaveValue("37");
  await page.getByTestId("asset-table-add").click(); await page.getByTestId("asset-editor-undo").click();
  await page.getByTestId("asset-table-viewport").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(page.locator('[data-testid="asset-table-row"][data-row="999"]')).toBeVisible(); expect(await rows.count()).toBeLessThanOrEqual(200);
  await save(page); expect((await json(`${FOLDER}/data.values.json`)).rows[0].value).toBe(37);
  await close(page); await asset(page, "data.values.json"); await expect(value).toHaveValue("37"); await close(page); expect(errors).toEqual([]);
});

test("material: private sphere preview, asset-only undo and save; the dirty level and child survive", async ({ page }, info) => {
  const errors = await open(page);
  const levelBefore = await readFile(disk(`${LEVEL}/level.json`), "utf8");
  await page.locator(`[data-actor-id="${MESH}"]`).first().click();
  await page.getByTestId("detail-name").fill("Unsaved Mesh"); await page.getByTestId("detail-name").press("Tab");
  await expect(page.getByTestId("editor-save")).toBeEnabled();
  await asset(page, "surface.material.json");
  await expect(page.getByTestId("asset-editor-preview")).toHaveAttribute("data-preview-ready", "1");
  await expect(page.getByTestId("forge-canvas")).toHaveCount(1);
  const roughness = page.getByTestId("asset-field-roughness"); await roughness.fill("0.75"); await roughness.press("Tab");
  await page.keyboard.press("Control+z"); await expect(roughness).toHaveValue("0.5");
  await page.keyboard.press("Control+y"); await expect(roughness).toHaveValue("0.75");
  const color = page.getByTestId("asset-field-baseColor");
  await color.evaluate((element) => { (element as HTMLInputElement).value = "#22aa00"; element.dispatchEvent(new Event("input", { bubbles: true })); element.dispatchEvent(new Event("change", { bubbles: true })); });
  await previewShot(page, "material", info);
  await save(page); await close(page);
  await expect(page.getByTestId("detail-name")).toHaveValue("Unsaved Mesh"); await expect(page.getByTestId("editor-save")).toBeEnabled();
  await expect(page.locator(`[data-testid="outliner-row"][data-actor-id="${CHILD}"]`)).toBeVisible();
  expect(await readFile(disk(`${LEVEL}/level.json`), "utf8")).toBe(levelBefore);
  expect((await json(`${FOLDER}/surface.material.json`)).baseColor).toBe("#22aa00");
  // Clear the unsaved level edit without writing the fixture.
  await page.getByTestId("editor-undo").click(); expect(errors).toEqual([]);
});

test("model: slots, UVW form/gizmo, vertex fill/remove, undo and metadata-only save", async ({ page }, info) => {
  const errors = await open(page), bytes = await readFile(disk(`${FOLDER}/cube.glb`));
  await asset(page, "cube.glb");
  const preview = page.getByTestId("asset-editor-preview"); await expect(preview).toHaveAttribute("data-preview-ready", "1");
  await expect(page.getByTestId("asset-slot-0-material")).toBeVisible();
  await page.getByTestId("asset-field-import.uvw.mapType").selectOption("box");
  await page.getByTestId("asset-uvw-move").click();
  await expect.poll(async () => JSON.parse(await preview.getAttribute("data-asset-gizmo") ?? "{}")["move:x"] !== undefined).toBe(true);
  const points = JSON.parse((await preview.getAttribute("data-asset-gizmo"))!), box = (await preview.boundingBox())!;
  const point = points["move:x"] as number[];
  const x = box.x + (point[0]! + 1) * box.width / 2, y = box.y + (1 - point[1]!) * box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 50, y, { steps: 6 }); await page.mouse.up();
  const location = page.getByTestId("asset-field-import.uvw.position[0]");
  await expect(location).not.toHaveValue("0");
  await page.getByTestId("asset-editor-undo").click(); await expect(location).toHaveValue("0");
  await page.getByTestId("asset-editor-redo").click();
  await page.getByTestId("asset-vertex-fill").click(); await save(page);
  let meta = await json(`${FOLDER}/cube.glb.meta.json`); expect(meta.import.vertexColors[0].colors).toHaveLength(meta.import.vertexColors[0].vertexCount * 4);
  expect(meta.id).toBe(MODEL); expect(meta.import.materials).toEqual([MATERIAL]); expect(meta.import.uvw.mapType).toBe("box");
  await previewShot(page, "model", info);
  await page.getByTestId("asset-vertex-remove").click(); await page.getByTestId("asset-editor-undo").click();
  await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
  await close(page); await asset(page, "cube.glb"); await expect(page.getByTestId("asset-editor-preview")).toHaveAttribute("data-preview-ready", "1");
  expect(await readFile(disk(`${FOLDER}/cube.glb`))).toEqual(bytes); await close(page); expect(errors).toEqual([]);
});

test("S3 animation: scrub a rig, preview clips and choose the component clip in Details and class defaults", async ({ page }) => {
  const errors = await open(page);
  await asset(page, "rig.glb");
  const preview = page.getByTestId("asset-editor-preview");
  await expect(preview).toHaveAttribute("data-preview-ready", "1");
  const clip = preview.getByLabel("Animation Clip");
  await clip.selectOption({ label: "Walk_Loop" });
  const timeline = preview.getByLabel("Animation Time");
  const pose = async () => {
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const { x, y, width, height } = (await preview.boundingBox())!;
    return page.screenshot({ clip: { x, y, width, height: height - 55 } });
  };
  const first = await pose();
  const track = (await timeline.boundingBox())!;
  await timeline.click({ position: { x: track.width / 3, y: track.height / 2 } });
  await expect(timeline).not.toHaveValue("0");
  expect(await pose()).not.toEqual(first);
  await timeline.press("Home");
  await preview.getByRole("button", { name: "Play", exact: true }).click();
  await expect(timeline).not.toHaveValue("0");
  await preview.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
  await close(page);

  await page.locator(`[data-testid="outliner-row"][data-actor-id="${CHARACTER}"]`).click();
  const pick = (name: string) => page.locator(`[data-testid="model-clip-picker-item"][data-id="${name}"]`).click();
  await page.getByTestId("detail-body-clip-browse").click();
  await pick("Walk_Loop");
  await expect(page.getByTestId("detail-body-clip")).toHaveValue("Walk_Loop");
  await page.keyboard.press("Control+z");
  await expect(page.getByTestId("detail-body-clip")).toHaveValue("Idle_Loop");
  await page.keyboard.press("Control+e");
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", RIG_CLASS);
  await page.locator('[data-component-id="body"]').click();
  await page.getByTestId("asset-component-clip-browse").click();
  await pick("Walk_Loop");
  await expect(page.getByTestId("asset-component-clip")).toHaveValue("Walk_Loop");
  await page.getByTestId("asset-editor-undo").click();
  await expect(page.getByTestId("asset-component-clip")).toHaveValue("Idle_Loop");
  await close(page);
  expect(errors).toEqual([]);
});

test("S4 sockets: select a bone, preview an offset, undo and save the model metadata", async ({ page }) => {
  const errors = await open(page);
  const file = `${FOLDER}/rig.glb.meta.json`;
  const original = await readFile(disk(file));
  await asset(page, "rig.glb");
  const preview = page.getByTestId("asset-editor-preview");
  const ready = () => expect(preview).toHaveAttribute("data-preview-ready", "1");
  await ready();
  const name = page.getByTestId("model-socket-name"), bone = page.getByTestId("model-socket-bone");
  try {
    await page.getByRole("button", { name: "Add Socket", exact: true }).click();
    await name.fill("Grip");
    await name.press("Tab");
    await bone.selectOption("hand_r");
    const offset = page.getByTestId("model-socket-local.p[0]");
    await ready();
    const before = await preview.screenshot();
    await offset.fill("0.45");
    await offset.press("Tab");
    await ready();
    expect(await preview.screenshot()).not.toEqual(before);
    await page.getByTestId("asset-editor-undo").click();
    await expect(offset).toHaveValue("0");
    await page.getByTestId("asset-editor-redo").click();
    await expect(offset).toHaveValue("0.45");
    await save(page);
    await close(page);
    await asset(page, "rig.glb");
    await page.getByLabel("Model Socket").selectOption({ label: "Grip" });
    await expect(bone).toHaveValue("hand_r");
    await expect(offset).toHaveValue("0.45");
    expect((await json(file)).import.sockets).toEqual([{ name: "Grip", bone: "hand_r", local: { p: [0.45, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } }]);
    await close(page);
    expect(errors).toEqual([]);
  } finally { await writeFile(disk(file), original); }
});

test("S5 animation events: timeline markers survive undo and save and notify game code in Play", async ({ page }) => {
  const errors = await open(page);
  const file = `${FOLDER}/rig.glb.meta.json`;
  const original = await readFile(disk(file));
  try {
    await asset(page, "rig.glb");
    const preview = page.getByTestId("asset-editor-preview");
    await expect(preview).toHaveAttribute("data-preview-ready", "1");
    const clips = preview.getByLabel("Animation Clip");
    await clips.selectOption({ label: "Idle_Loop" });
    await preview.getByRole("button", { name: "Add Event", exact: true }).click();
    const name = preview.getByLabel("Event Name"), time = preview.getByLabel("Time (s)");
    await name.fill("Breath");
    await name.press("Tab");
    await time.fill("0.2");
    await time.press("Tab");
    const marker = preview.getByRole("button", { name: "Breath at 0.200 s" });
    await expect(marker).toBeVisible();
    await clips.selectOption({ label: "Walk_Loop" });
    await expect(marker).toHaveCount(0);
    await clips.selectOption({ label: "Idle_Loop" });
    await marker.click();
    await expect(preview.getByLabel("Animation Time")).toHaveValue("0.2");
    await preview.getByRole("button", { name: "Remove Event" }).click();
    await expect(marker).toHaveCount(0);
    await page.getByTestId("asset-editor-undo").click();
    await expect(marker).toBeVisible();
    await save(page);
    expect((await json(file)).import.animationEvents).toEqual([{ clip: "Idle_Loop", name: "Breath", time: 0.2 }]);
    await close(page);
    await asset(page, "rig.glb");
    await expect(marker).toBeVisible();
    await close(page);

    await page.goto(`${base}?level=${encodeURIComponent(LEVEL)}${WEBGL_QUERY}`);
    const canvas = page.getByTestId("forge-canvas");
    await expect(canvas).toHaveAttribute("data-forge-ready", "1");
    if (!WEBGL_QUERY) await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");
    await expect(page.locator("html")).toHaveAttribute("data-animation-event", JSON.stringify({
      actor: CHARACTER, component: "body", clip: "Idle_Loop", name: "Breath", time: 0.2,
    }));
    expect(errors).toEqual([]);
  } finally { await writeFile(disk(file), original); }
});

test("dirty close: Cancel keeps draft, Discard closes; 409 keeps draft and Reload reads disk", async ({ page }) => {
  await open(page); await asset(page, "surface.material.json");
  const roughness = page.getByTestId("asset-field-roughness"); await roughness.fill("0.3"); await roughness.press("Tab");
  await page.getByTestId("asset-editor-close").click(); await page.getByTestId("asset-unsaved-cancel").click(); await expect(roughness).toHaveValue("0.3");
  const next = await json(`${FOLDER}/surface.material.json`); next.roughness = 0.9; await write(`${FOLDER}/surface.material.json`, next);
  await page.getByTestId("asset-editor-save").click(); await expect(page.getByTestId("asset-editor-status")).toContainText("409"); await expect(roughness).toHaveValue("0.3");
  page.once("dialog", (dialog) => void dialog.accept()); await page.getByTestId("asset-editor-reload").click(); await expect(roughness).toHaveValue("0.9");
  await roughness.fill("0.4"); await roughness.press("Tab"); await page.getByTestId("asset-editor-close").click(); await page.getByTestId("asset-unsaved-save").click();
  await expect(page.getByTestId("asset-editor")).toHaveCount(0); expect((await json(`${FOLDER}/surface.material.json`)).roughness).toBe(0.4);
  await asset(page, "surface.material.json"); await roughness.fill("0.6"); await roughness.press("Tab"); await page.getByTestId("asset-editor-close").click(); await page.getByTestId("asset-unsaved-discard").click();
  await expect(page.getByTestId("asset-editor")).toHaveCount(0);
});

test("409 Compare (step 8): disjoint changes merge and both are saved; a conflict picked Theirs takes the disk's value", async ({ page }) => {
  const errors = await open(page, [SAVE_CONFLICT]); await asset(page, "surface.material.json");
  const file = `${FOLDER}/surface.material.json`, original = await readFile(disk(file));
  const roughness = page.getByTestId("asset-field-roughness");
  await roughness.fill("0.6"); await roughness.press("Tab");
  await write(file, { ...(await json(file)), baseColor: "#00ff00" });
  await page.getByTestId("asset-editor-save").click(); await expect(page.getByTestId("asset-editor-status")).toContainText("409");
  await page.getByTestId("asset-editor-compare").click();
  await expect(page.getByTestId("asset-compare-summary")).toContainText("0 conflicts");
  await page.getByTestId("asset-compare-apply").click(); await expect(page.getByTestId("asset-compare")).toHaveCount(0);
  await expect(page.getByTestId("asset-editor-status")).toContainText("Merged with the disk; save to write");
  await save(page);
  expect(await json(file)).toMatchObject({ roughness: 0.6, baseColor: "#00ff00" });

  await roughness.fill("0.7"); await roughness.press("Tab");
  await write(file, { ...(await json(file)), roughness: 0.2 });
  await page.getByTestId("asset-editor-save").click(); await expect(page.getByTestId("asset-editor-status")).toContainText("409");
  await page.getByTestId("asset-editor-compare").click();
  const row = page.getByTestId("asset-compare-row"); await expect(row).toHaveCount(1); await expect(row).toContainText("roughness");
  await row.getByTestId("asset-compare-theirs").click(); await page.getByTestId("asset-compare-apply").click();
  await expect(roughness).toHaveValue("0.2"); await expect(page.getByTestId("asset-editor-save")).toBeDisabled();
  // Escape closes the Compare window, not the asset window.
  await page.getByTestId("asset-editor-compare").click(); await expect(page.getByTestId("asset-compare")).toBeVisible();
  await page.keyboard.press("Escape"); await expect(page.getByTestId("asset-compare")).toHaveCount(0); await expect(page.getByTestId("asset-editor")).toBeVisible();
  await close(page); expect(errors).toEqual([]);
  // The later tests start from the material as it was.
  await writeFile(disk(file), original);
});

test("actor class: Ctrl+E, component tree/defaults and live instances; destructive override changes refused", async ({ page }, info) => {
  const errors = await open(page), levelBefore = await readFile(disk(`${LEVEL}/level.json`), "utf8");
  await page.locator(`[data-testid="outliner-row"][data-actor-id="${INSTANCE}"]`).click(); await page.keyboard.press("Control+e");
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", CLASS);
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-ready", "1");
  await page.locator('[data-component-id="shape"]').click();
  await page.getByTestId("asset-component-primitive").selectOption("sphere"); await save(page);
  await page.getByTestId("asset-component-add").click(); await page.locator('[data-testid="asset-component-picker-item"][data-id="forge.pointLight"]').click();
  await expect(page.locator('[data-component-id="pointLight"]')).toBeVisible();
  await page.getByTestId("asset-component-parent").selectOption("shape");
  await page.locator('[data-component-id="shape"]').click(); await page.getByTestId("asset-component-primitive").selectOption("cone");
  await page.getByTestId("asset-component-parent").selectOption("pointLight");
  await expect(page.getByTestId("asset-editor-status")).toContainText("loops");
  await expect(page.getByTestId("asset-component-primitive")).toHaveValue("cone"); await expect(page.getByTestId("asset-component-parent")).toHaveValue("");
  await page.getByTestId("asset-editor-undo").click(); await page.getByTestId("asset-editor-undo").click(); await page.getByTestId("asset-editor-undo").click();
  await page.locator('[data-component-id="shape"]').click(); await page.getByTestId("asset-component-remove").click();
  await page.getByTestId("asset-editor-save").click(); await expect(page.getByTestId("asset-editor-status")).toContainText("Instance");
  await page.getByTestId("asset-editor-undo").click();
  await previewShot(page, "class", info);
  await close(page); await expect(page.getByTestId("detail-shape-primitive")).toHaveValue("sphere");
  expect(await readFile(disk(`${LEVEL}/level.json`), "utf8")).toBe(levelBefore); expect(errors).toEqual([]);
});

test("read-only pack assets open for inspection with no write controls", async ({ page }) => {
  const errors = await open(page); await page.locator("[data-content-toggle]").click();
  await page.locator('button.folder-row[title="engine:content/packs/starter"]').click();
  await page.locator('button.folder-row[title="engine:content/packs/starter/classes"]').click();
  await page.locator('[data-asset-type="forge.actorClass"]').first().dblclick();
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-ready", "1");
  await expect(page.getByTestId("asset-editor-save")).toBeDisabled(); await expect(page.getByTestId("asset-component-add")).toBeDisabled();
  await expect(page.getByTestId("asset-field-name")).toBeDisabled(); await close(page); expect(errors).toEqual([]);
});

test("switching assets confirms dirty state and a closed, late load cannot replace the next asset", async ({ page }) => {
  await open(page); await asset(page, "surface.material.json");
  const roughness = page.getByTestId("asset-field-roughness"); await roughness.fill("0.2"); await roughness.press("Tab");
  await page.getByTestId("asset-editor-open").click(); await page.locator(`[data-testid="asset-open-picker-item"][data-id="${MODEL}"]`).click();
  await expect(page.getByTestId("asset-unsaved")).toBeVisible(); await page.getByTestId("asset-unsaved-cancel").click();
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", MATERIAL); await expect(roughness).toHaveValue("0.2");
  await page.getByTestId("asset-editor-open").click(); await page.locator(`[data-testid="asset-open-picker-item"][data-id="${MODEL}"]`).click();
  await page.getByTestId("asset-unsaved-discard").click(); await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", MODEL); await close(page);

  let release!: () => void; const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/__forge/read?path=*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("path") === `${FOLDER}/data.values.json`) await held;
    await route.continue();
  });
  await page.locator("[data-content-toggle]").click(); await page.locator(`button.folder-row[title="${FOLDER}"]`).click();
  await page.locator("[data-content-search]").fill("data.values.json");
  await page.locator(`[data-asset-path="${FOLDER}/data.values.json"]`).dblclick();
  await expect(page.getByTestId("asset-editor")).toBeVisible(); await close(page);
  await asset(page, "surface.material.json");
  const response = page.waitForResponse((response) => new URL(response.url()).searchParams.get("path") === `${FOLDER}/data.values.json`);
  release(); await response;
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect(page.getByTestId("asset-editor")).toHaveAttribute("data-asset-id", MATERIAL); await close(page);
});

test("repeated preview windows release their private GPU geometry and retain one canvas", async ({ page }) => {
  const errors = await open(page), samples: { geometries: number; textures: number }[] = [];
  // Five windows; the first is a warm-up: the main viewport may create a shared geometry once around it (seen alone, without the rest of the file).
  for (let i = 0; i < 5; i++) {
    await asset(page, "cube.glb"); await expect(page.getByTestId("asset-editor-preview")).toHaveAttribute("data-preview-ready", "1");
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await expect(page.getByTestId("forge-canvas")).toHaveCount(1); await close(page);
    if (i > 0) samples.push(JSON.parse((await page.getByTestId("forge-canvas").getAttribute("data-asset-preview-memory"))!));
  }
  expect(samples.at(-1)!.geometries).toBeLessThanOrEqual(samples[0]!.geometries);
  expect(samples.at(-1)!.textures).toBeLessThanOrEqual(samples[0]!.textures);
  expect(errors).toEqual([]);
});

test("particle effect previews atlas frames and saves edits through the asset editor", async ({ page }, info) => {
  const errors = await open(page);
  await asset(page, "atlas.effect.json");
  const preview = page.getByTestId("asset-editor-preview");
  await expect(preview).toHaveAttribute("data-preview-ready", "1");
  const canvas = preview.getByTestId("forge-canvas");
  await expect(canvas).toBeVisible();
  if (!WEBGL_QUERY) await expect(canvas).toHaveAttribute("data-forge-backend", "webgpu");

  await expect.poll(async () => {
    const shot = await preview.screenshot();
    return page.evaluate(async (base64) => {
      const image = new Image(); image.src = `data:image/png;base64,${base64}`; await image.decode();
      const copy = document.createElement("canvas"); copy.width = image.width; copy.height = image.height;
      const drawing = copy.getContext("2d")!; drawing.drawImage(image, 0, 0);
      const data = drawing.getImageData(0, 0, copy.width, copy.height).data;
      const hits = [false, false, false];
      for (let i = 0; i < data.length; i += 4) {
        for (let channel = 0; channel < 3; channel++) {
          if (data[i + channel]! > 80 && data[i + channel]! > Math.max(data[i + (channel + 1) % 3]!, data[i + (channel + 2) % 3]!) * 2) hits[channel] = true;
        }
      }
      return hits;
    }, shot.toString("base64"));
  }, { timeout: 12_000 }).toEqual([true, true, true]);
  await info.attach("Particle atlas", { body: await preview.screenshot(), contentType: "image/png" });

  const frames = page.getByTestId("asset-field-atlasFrames");
  await frames.fill("2"); await frames.press("Tab");
  await save(page);
  expect(await json(`${FOLDER}/atlas.effect.json`)).toMatchObject({ atlasFrames: 2, texture: ATLAS });
  await page.getByTestId("asset-editor-preset").click();
  await page.getByTestId("asset-preset-item").getByText("Embers").click();
  await expect(page.getByTestId("asset-field-rate")).toHaveValue("20");
  await page.getByTestId("asset-editor-undo").click();
  await expect(frames).toHaveValue("2");
  await close(page);
  expect(errors).toEqual([]);
});

test("HUD preview moves a widget relative to its anchor and saves the offset", async ({ page }) => {
  const errors = await open(page);
  await asset(page, "layout.ui.json");
  const preview = page.getByLabel("HUD layout preview");
  const widget = preview.locator('[data-ui-id="speed"]');
  await expect(widget).toBeVisible();
  await widget.hover();
  const initial = await widget.boundingBox();
  const scale = await preview.evaluate((element) => new DOMMatrix((element.firstElementChild as HTMLElement).style.transform).a);
  expect(initial).not.toBeNull();
  const x = initial!.x + initial!.width / 2, y = initial!.y + initial!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 48 * scale, y + 24 * scale, { steps: 4 });
  await page.mouse.up();
  await expect(widget).toHaveCSS("right", "72px");
  await expect(widget).toHaveCSS("top", "56px");
  await page.getByTestId("asset-editor-undo").click();
  await expect(widget).toHaveCSS("right", "24px");
  await expect(widget).toHaveCSS("top", "32px");
  await page.getByTestId("asset-editor-redo").click();
  await save(page);
  expect(await json(`${FOLDER}/layout.ui.json`)).toMatchObject({ nodes: [{ id: "speed", anchor: "topRight", offset: [72, 56] }] });
  expect(errors).toEqual([]);
});

test("a widget's nodes are built, moved, named and undone in its tree", async ({ page }) => {
  const errors = await open(page);
  await asset(page, "layout.ui.json");
  const tree = page.getByRole("tree", { name: "Widget Nodes" }), rows = tree.getByRole("treeitem");
  const row = (name: string) => rows.filter({ has: page.getByText(name, { exact: true }) });
  const part = (field: string) => page.getByTestId(`asset-part-${field}`);
  // The place a node has for itself goes when something else lays it out.
  await row("speed").click();
  await expect(part("offset[0]")).toBeVisible();
  await expect(part("message")).toHaveCount(0);
  await page.getByLabel("Add Node").selectOption("Panel");
  await expect(row("panel")).toHaveAttribute("aria-selected", "true");
  await row("speed").dragTo(row("panel"));
  await expect(row("speed")).toHaveAttribute("aria-level", "2");
  await expect(part("offset[0]")).toHaveCount(0);
  await expect(page.getByLabel("HUD layout preview").locator('[data-ui-id="panel"] [data-ui-id="speed"]')).toBeVisible();
  // A new name goes to what stands in the node.
  await row("panel").click();
  await part("id").fill("frame");
  await part("id").press("Tab");
  await expect(row("speed")).toHaveAttribute("aria-level", "2");
  await expect(rows).toHaveCount(2);
  // A press in the preview selects the innermost node there.
  await page.getByLabel("HUD layout preview").locator('[data-ui-id="speed"]').click();
  await expect(row("speed")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Delete");
  await expect(rows).toHaveCount(1);
  await page.getByTestId("asset-editor-undo").click();
  await expect(rows).toHaveCount(2);
  await save(page);
  expect((await json(`${FOLDER}/layout.ui.json`)).nodes.map(({ id, parent }: { id: string; parent: string }) => [id, parent])).toEqual([["frame", ""], ["speed", "frame"]]);
  expect(errors).toEqual([]);
});
