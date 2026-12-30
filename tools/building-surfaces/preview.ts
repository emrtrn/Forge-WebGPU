// PB6: a disposable, editable project containing the recipe, the published
// models and their placements. No write to the pack or to an existing level.
// `--into <project>`: only the street of every kind of building, into a project
// that mounts the pack: `content/levels/PB6` and `content/models/pb6`.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { normalizeJsonAsset, stringifyDocument, type JsonObject } from "../../src/core/index.ts";
import { NEW_LEVEL_LOOK } from "../../src/engine/environment/newLevelLook.ts";
import { stableHex } from "../../src/engine/forgeImport/ids.ts";
import { eulerDegreesToQuaternion } from "../../src/engine/math/euler.ts";
import { generateBuilding } from "../../src/engine/procgen/building/buildingGenerator.ts";
import { buildingVariants, type BuildingRecipeDocument, type BuildingStyle } from "../../src/engine/procgen/building/buildingRecipe.ts";
import { worldGeologySelection } from "../../src/engine/worldbuilder/geologyProfile.ts";
import { worldRockFamily } from "../../src/engine/worldbuilder/rockFamilies.ts";
import { BuildingRecipeAssetType } from "../../src/features/building/schema.ts";
import { fileRevision } from "../assets/revision.ts";
import { buildingOutputs } from "../procgen/buildingOutputs.ts";
import { runRandomWorld } from "../world/randomWorldRun.ts";

const pack = "content/packs/anatolian-town";
const read = (file: string): JsonObject => JSON.parse(readFileSync(file, "utf8"));
const into = process.argv.includes("--into") ? process.argv[process.argv.indexOf("--into") + 1] : undefined;
mkdirSync(".forge-cache", { recursive: true });
const root = into ? resolve(into) : mkdtempSync(".forge-cache/interior-preview-");
/** Where the furnished copies of the pack's recipes go. */
const copies = into ? "content/models/pb6" : "content";
function write(file: string, value: unknown): string {
  const bytes = stringifyDocument(value);
  writeFileSync(join(root, file), bytes);
  return fileRevision(bytes);
}

const folder = "content/levels/Windows", id = "lvl_6afd0b5d36094a09901470a3eae55344";
mkdirSync(join(root, copies), { recursive: true });
if (!into) {
  mkdirSync(join(root, folder, "cells"), { recursive: true });
  cpSync("samples/starter/src", join(root, "src"), { recursive: true });
  cpSync("samples/starter/tsconfig.json", join(root, "tsconfig.json"));
}
if (!into) write("forge.project.json", { ...read("samples/starter/forge.project.json"), name: "Interior Mapping", startLevel: folder, contentPacks: ["starter", "worldbuilder", "anatolian-town"] });
const style = read(`${pack}/styles/TownConcrete.buildingstyle.json`);
style.id = "ast_5d57864e39ec4c52ba0e38aff96d02a1";
(style.materials as JsonObject).interiorTrim = read(`${pack}/styles/M_InteriorTrim.material.json`).id!;
write(`${copies}/Windows.buildingstyle.json`, style);

interface Published { readonly id: string; readonly width: number; readonly depth: number }

function publish(name: string, input: JsonObject, surface: JsonObject): Published[] {
  const { value, issues } = normalizeJsonAsset(BuildingRecipeAssetType, input, { strict: true });
  if (!value || issues.length) throw new Error(JSON.stringify(issues));
  write(`${copies}/${name}.buildingrecipe.json`, value);
  mkdirSync(join(root, copies, name), { recursive: true });
  const doc = value as unknown as BuildingRecipeDocument, warnings: string[] = [];
  const outputs = buildingOutputs(String(value.id), doc, surface as unknown as BuildingStyle, `${copies}/${name}`, name, [], warnings);
  for (const output of outputs) writeFileSync(join(root, output.path), output.bytes ?? output.text!);
  const missing = warnings.filter((text) => text.includes("interior"));
  if (missing.length) throw new Error(`${name}: ${missing.join("; ")}`);
  const models = outputs.filter((output) => output.bytes);
  return buildingVariants(value).map((variant, i) => {
    const { width, depth } = generateBuilding(doc, surface as unknown as BuildingStyle, variant);
    return { id: models[i]!.id, width, depth };
  });
}

function prototype(shop: boolean): string {
  const name = shop ? "Shop" : "Rooms";
  const input = read(`${pack}/recipes/ConcreteFlats.buildingrecipe.json`);
  const recipeId = shop ? "ast_85038547960b496c8a6931b68b75e289" : "ast_85038547960b496c8a6931b68b75e288";
  const rule = { storeys: "all", face: "all", element: "window", every: 1, offset: 0, chance: 1, symmetric: false };
  return publish(name, {
    ...input, id: recipeId, style: style.id, variants: (input.variants as JsonObject[]).slice(0, 1),
    facade: { ...input.facade as JsonObject, rules: [...(shop ? [{ ...rule, storeys: "ground", face: "front", element: "shop" }] : []), rule] },
    window: { ...input.window as JsonObject, curtains: 0.5 },
    rooms: { ...input.rooms as JsonObject, shop: ["shop"] },
    shop: { frame: "iron", panel: "green", shutterBand: "metal", signBand: "cream", closed: 0, awnings: 1, awningBands: ["green", "cream"] },
  }, style)[0]!.id;
}

// A project-local region profile keeps the original mix of roles, colours and
// building variants. Only the building recipes point at the new trim.
function region(): Map<string, Published[]> {
  const assetId = (name: string) => "ast_" + stableHex("interior-preview/" + name);
  const timber = read(`${pack}/styles/TownTimber.buildingstyle.json`);
  const timberId = timber.id;
  timber.id = assetId("timber");
  (timber.materials as JsonObject).interiorTrim = (style.materials as JsonObject).interiorTrim!;
  write(`${copies}/Timber.buildingstyle.json`, timber);
  const ids = new Map<string, string>(), built = new Map<string, Published[]>();
  for (const file of readdirSync(pack + "/recipes").filter(name => name.endsWith(".buildingrecipe.json"))) {
    const recipe = read(pack + "/recipes/" + file);
    const surface = recipe.style === timberId ? timber : style;
    const id = assetId(file);
    ids.set(String(recipe.id), id);
    const name = file.slice(0, -".buildingrecipe.json".length);
    built.set(name, publish("Windows" + name, { ...recipe, id, style: surface.id! }, surface));
  }
  const profile = read(pack + "/profiles/anatolian-town.regionprofile.json"), data = profile.data as JsonObject;
  profile.id = assetId("profile");
  data.id = "anatolian-interiors";
  data.label = "Anatolian Town — Interiors";
  for (const [key, role] of Object.entries(data.roles as Record<string, JsonObject>)) {
    if (!key.startsWith("building.")) continue;
    role.assetIds = (role.assetIds as string[]).map(id => {
      const copy = ids.get(id);
      if (!copy) throw new Error("Unknown building recipe " + id);
      return copy;
    });
  }
  write(`${copies}/Interiors.regionprofile.json`, profile);
  return built;
}
const built = region();
const transform = (x: number, y: number, z: number) => ({ p: [x, y, z], r: [0, 0, 0, 1], s: [1, 1, 1] });
const actor = (i: number, name: string) => ({
  id: "act_" + String(i).padStart(32, "0"), name, class: null, parent: null, spatiallyLoaded: false,
});
const look = NEW_LEVEL_LOOK.map(({ name, component, type, fields, position, rotation }, i) => ({
  ...actor(i + 1, name), transform: { p: position ?? [0, 0, 0], r: eulerDegreesToQuaternion(rotation ?? [0, 0, 0]), s: [1, 1, 1] },
  components: { [component]: { type, ...fields } },
}));

// Both sides of a street, every kind of building once and the flats twice.
const colors = ["#f2ece0", "#e6d3a3", "#c9d2cc", "#dfba91", "#e8dcc2", "#d9c3a0", "#dcc98f"];
function street(where: string, levelId: string): void {
  const rows = [["ConcreteFlats/0", "TownSchool/0", "ShopFlats/0", "TownHall/0", "ConcreteFlats/1", "TownShop/1"], ["TimberHouse/2", "TimberShop/0", "TimberWingHouse/0", "TimberPorchHouse/0", "TownWorkshop/0", "TimberBarn/0", "ConcreteHouse/2"]];
  let count = 30;
  const houses = rows.flatMap((names, side) => {
    const models = names.map((name) => ({ name, ...built.get(name.split("/")[0]!)![Number(name.split("/")[1])]! }));
    let x = -models.reduce((sum, { width }) => sum + width + 5, -5) / 2;
    return models.map(({ name, id: mesh, width, depth }) => {
      const at = x + width / 2, turn = side === 0 ? 0 : 180;
      x += width + 5;
      return {
        ...actor(count, name.split("/")[0]!), transform: { p: [side === 0 ? at : -at, 0, side === 0 ? -depth / 2 : 18 + depth / 2], r: eulerDegreesToQuaternion([0, turn, 0]), s: [1, 1, 1] },
        components: { mesh: { type: "forge.staticMesh@2", mesh, color: colors[count++ % colors.length]!, wear: side === 0 ? 0 : 0.2 } },
      };
    });
  });
  mkdirSync(join(root, where), { recursive: true });
  const level = write(where + "/level.json", {
    schema: "forge.level/1", id: levelId, settings: { cellSize: 128, loadRange: 384 },
    actors: [
      ...look, { ...actor(20, "Player Start"), transform: transform(0, 1.8, 9), components: { start: { type: "forge.playerStart@1" } } },
      { ...actor(21, "Ground"), transform: { ...transform(0, -0.2, 9), s: [170, 0.4, 90] }, components: { shape: { type: "forge.shape@2", primitive: "cube", color: "#5b5a54" } } },
      ...houses,
    ],
  });
  write(where + "/cells.json", { schema: "forge.levelCells/1", level: levelId, persistent: level, cells: {} });
}
if (into) {
  street("content/levels/PB6", "lvl_" + stableHex("interior-preview/PB6"));
  console.log(`${into}: content/levels/PB6, content/models/pb6`);
  process.exit(0);
}
street("content/levels/Street", "lvl_" + stableHex("interior-preview/Street"));
const flat = prototype(false), shop = prototype(true);
const persistent = write(folder + "/level.json", {
  schema: "forge.level/1", id, settings: { cellSize: 128, loadRange: 384 },
  actors: [
    ...look,
    { ...actor(20, "Player Start"), transform: transform(30, 1.8, 45), components: { start: { type: "forge.playerStart@1" } } },
    { ...actor(21, "Ground"), transform: { ...transform(37, -0.1, 32), s: [168, 0.4, 144] },
      components: { shape: { type: "forge.shape@2", primitive: "cube", color: "#817f76" } } },
  ],
});
const cell = write(folder + "/cells/0_0.json", {
  schema: "forge.levelCell/1", level: id, cell: "0_0",
  actors: [flat, flat, shop].map((mesh, i) => ({
    ...actor(30 + i, ["Apartments", "Worn apartments", "Shop and apartments"][i]!), spatiallyLoaded: true, transform: transform(30 + 14 * i, 0, 30),
    components: { mesh: { type: "forge.staticMesh@2", mesh, color: ["#f2ece0", "#c9d2cc", "#dfba91"][i], wear: [0, 0.85, 0.3][i] } },
  })),
});
write(folder + "/cells.json", { schema: "forge.levelCells/1", level: id, persistent, cells: { "0_0": cell } });
for (const type of ["town", "city"] as const) {
  if (!process.argv.includes("--" + type)) continue;
  const out = "content/levels/" + type;
  const result = await runRandomWorld({
    engineRoot: process.cwd(), projectRoot: resolve(root), out,
    world: { seed: 11, size: "2km", landform: "hills", mountainHeight: "medium", terrainVersion: 3, cover: "forest",
      geology: worldGeologySelection("auto", "granite"), rockFamily: worldRockFamily("forest", "hills"),
      settlements: [{ type }], regionProfile: "content/Interiors.regionprofile.json" },
  });
  const buildings = result.build.groups.flatMap(group => group.placements).filter(p => p.role?.startsWith("building."));
  if (!buildings.length) throw new Error("No buildings generated for " + type);
  console.log(`${out} – ${buildings.length} buildings, ${result.level.counts.placeholders} placeholders`);
}
console.log(`npm.cmd run forge -- dev --project ${root}`);
