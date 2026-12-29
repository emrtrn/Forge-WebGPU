// PB6: a disposable, editable project containing the recipe, the published
// models and their placements. No write to the pack or to an existing level.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { normalizeJsonAsset, stringifyDocument, type JsonObject } from "../../src/core/index.ts";
import { NEW_LEVEL_LOOK } from "../../src/engine/environment/newLevelLook.ts";
import { stableHex } from "../../src/engine/forgeImport/ids.ts";
import { eulerDegreesToQuaternion } from "../../src/engine/math/euler.ts";
import type { BuildingRecipeDocument, BuildingStyle } from "../../src/engine/procgen/building/buildingRecipe.ts";
import { worldGeologySelection } from "../../src/engine/worldbuilder/geologyProfile.ts";
import { worldRockFamily } from "../../src/engine/worldbuilder/rockFamilies.ts";
import { BuildingRecipeAssetType } from "../../src/features/building/schema.ts";
import { fileRevision } from "../assets/revision.ts";
import { buildingOutputs } from "../procgen/buildingOutputs.ts";
import { runRandomWorld } from "../world/randomWorldRun.ts";

const pack = "content/packs/anatolian-town";
const read = (file: string): JsonObject => JSON.parse(readFileSync(file, "utf8"));
mkdirSync(".forge-cache", { recursive: true });
const root = mkdtempSync(".forge-cache/interior-preview-");
function write(file: string, value: unknown): string {
  const bytes = stringifyDocument(value);
  writeFileSync(join(root, file), bytes);
  return fileRevision(bytes);
}

const folder = "content/levels/Windows", id = "lvl_6afd0b5d36094a09901470a3eae55344";
mkdirSync(join(root, folder, "cells"), { recursive: true });
cpSync("samples/starter/src", join(root, "src"), { recursive: true });
cpSync("samples/starter/tsconfig.json", join(root, "tsconfig.json"));
write("forge.project.json", { ...read("samples/starter/forge.project.json"), name: "Interior Mapping", startLevel: folder, contentPacks: ["starter", "worldbuilder", "anatolian-town"] });
const style = read(`${pack}/styles/TownConcrete.buildingstyle.json`);
style.id = "ast_5d57864e39ec4c52ba0e38aff96d02a1";
(style.materials as JsonObject).interiorTrim = read(`${pack}/styles/M_InteriorTrim.material.json`).id!;
write("content/Windows.buildingstyle.json", style);

function publish(name: string, input: JsonObject, surface: JsonObject): string {
  const { value, issues } = normalizeJsonAsset(BuildingRecipeAssetType, input, { strict: true });
  if (!value || issues.length) throw new Error(JSON.stringify(issues));
  write(`content/${name}.buildingrecipe.json`, value);
  mkdirSync(join(root, "content", name));
  const outputs = buildingOutputs(String(value.id), value as unknown as BuildingRecipeDocument, surface as unknown as BuildingStyle, "content/" + name, name, [], []);
  for (const output of outputs) writeFileSync(join(root, output.path), output.bytes ?? output.text!);
  return outputs[0]!.id;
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
    shop: { frame: "iron", panel: "green", shutterBand: "metal", signBand: "cream", closed: 0, awnings: 1, awningBands: ["green", "cream"] },
  }, style);
}

// A project-local region profile keeps the original mix of roles, colours and
// building variants. Only the building recipes point at the new trim.
function region(): void {
  const assetId = (name: string) => "ast_" + stableHex("interior-preview/" + name);
  const timber = read(`${pack}/styles/TownTimber.buildingstyle.json`);
  const timberId = timber.id;
  timber.id = assetId("timber");
  (timber.materials as JsonObject).interiorTrim = (style.materials as JsonObject).interiorTrim!;
  write("content/Timber.buildingstyle.json", timber);
  const ids = new Map<string, string>();
  for (const file of readdirSync(pack + "/recipes").filter(name => name.endsWith(".buildingrecipe.json"))) {
    const recipe = read(pack + "/recipes/" + file);
    const surface = recipe.style === timberId ? timber : style;
    const id = assetId(file);
    ids.set(String(recipe.id), id);
    publish("Windows" + file.slice(0, -".buildingrecipe.json".length), { ...recipe, id, style: surface.id! }, surface);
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
  write("content/Interiors.regionprofile.json", profile);
}
region();
const flat = prototype(false), shop = prototype(true);
const transform = (x: number, y: number, z: number) => ({ p: [x, y, z], r: [0, 0, 0, 1], s: [1, 1, 1] });
const actor = (i: number, name: string) => ({
  id: "act_" + String(i).padStart(32, "0"), name, class: null, parent: null, spatiallyLoaded: false,
});
const persistent = write(folder + "/level.json", {
  schema: "forge.level/1", id, settings: { cellSize: 128, loadRange: 384 },
  actors: [
    ...NEW_LEVEL_LOOK.map(({ name, component, type, fields, position, rotation }, i) => ({
      ...actor(i + 1, name), transform: { p: position ?? [0, 0, 0], r: eulerDegreesToQuaternion(rotation ?? [0, 0, 0]), s: [1, 1, 1] },
      components: { [component]: { type, ...fields } },
    })),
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
