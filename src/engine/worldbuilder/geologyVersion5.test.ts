import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "vitest";
import { recipeOutputs } from "../procgen/recipeOutputs.ts";
import { createGeologyAnalysisSampler, decodeGeologyAnalysis } from "../terrain/geologyAnalysis.ts";
import { naturalLandscape } from "./briefTerrain.ts";
import { buildWorldFromBrief } from "./build/worldBuild.ts";
import { normalizeGeologyProfile, worldGeologySelection, type GeologyProfileName } from "./geologyProfile.ts";
import { normalizeGroundCover } from "./groundCover.ts";
import { COVERS, randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "./regionProfileTestFixture.ts";
import { normalizeWorldBrief } from "./worldBrief.ts";

const BASELINE = {
  id: "Hills", name: "Hills", landform: "hills", seed: 283, size: "1km", mountainHeight: "medium", cover: "meadow",
  settlements: [], lakes: 0, rivers: 0, geology: worldGeologySelection("rugged", "granite"),
} satisfies RandomWorldOptions;

const pack = (label: string) => JSON.parse(readFileSync(label.slice(7), "utf8"));
const roadRecipes = (): unknown[] => readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
  .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")));
const cover = normalizeGroundCover(pack(COVERS.meadow).data).cover!;
const variants = new Map<string, string[]>();
for (const name of ["CliffGranite", "CliffGraniteLeft", "CliffGraniteRight", "LedgeGranite", "ShelfGranite", "OutcropGranite"]) {
  const recipe = JSON.parse(readFileSync(`content/packs/starter/procgen/rocks/${name}.rockrecipe.json`, "utf8"));
  variants.set(recipe.id, recipeOutputs(recipe.id, "forge.rockRecipe", recipe)!.prototypes.map(({ mesh }) => mesh));
}

function build(options: RandomWorldOptions) {
  const { brief: whole, issues } = normalizeWorldBrief(randomWorldBrief(options).brief);
  assert.deepEqual(issues, []);
  const brief = naturalLandscape(whole!);
  return buildWorldFromBrief({
    brief, cover, geologyProfile: normalizeGeologyProfile(pack(brief.geology!.profile).data),
    profile: resolvedRegionProfile(pack(brief.regionProfile!).data, roadRecipes()), assetIdForFile: () => null,
    generated: (recipe) => ({ recipe, name: recipe, state: "built", approval: null, placements: variants.get(recipe) ?? [recipe], foliageTypes: [recipe], youngFoliageTypes: [] }),
  });
}

test("v5 profiles keep v4's fields and every version has its own asset", () => {
  const ids = new Set();
  for (const rock of ["granite", "sandstone"] satisfies GeologyProfileName[]) {
    for (const version of [1, 2, 3, 4, 5] as const) {
      const asset = pack(worldGeologySelection("rugged", rock, undefined, version).profile);
      assert.match(asset.id, /^ast_[0-9a-f]{32}$/);
      assert.ok(!ids.has(asset.id));
      ids.add(asset.id);
      assert.equal(normalizeGeologyProfile(asset.data).version, version);
    }
    const v4 = pack(worldGeologySelection("rugged", rock, undefined, 4).profile).data;
    assert.deepEqual({ ...pack(worldGeologySelection("rugged", rock).profile).data, version: 4 }, v4);
  }
});

test("the saved geology analysis holds the built ground's erosion, the same bytes every time", () => {
  const world = build(BASELINE), again = build(BASELINE);
  const bytes = world.geologyAnalysisBytes!;
  assert.equal(bytes.length, 28 + 256 * 256 * 2);
  assert.deepEqual(bytes, again.geologyAnalysisBytes);
  assert.deepEqual(decodeGeologyAnalysis(bytes).origin, [-510, -510]);
  const analysis = createGeologyAnalysisSampler(world.def, bytes);
  let changed = 0, free = 0;
  for (let z = -510; z < 512; z += 16) for (let x = -510; x < 512; x += 16) {
    const erosion = analysis.erosion(x, z)!;
    const delta = Math.max(-6.4, Math.min(6.35, world.ground.erosion!(x, z)));
    assert.ok(Math.abs(erosion - delta) <= 0.025001);
    if (erosion !== 0) changed++;
    if (analysis.protection(x, z) === 0) free++;
  }
  assert.ok(changed && free);
  assert.deepEqual(world.groups, again.groups);
  assert.deepEqual(world.def.geology, again.def.geology);
  // Compared as booleans: printing a difference of whole tiles runs out of memory.
  assert.ok([...world.tileBytes].every(([key, tile]) => again.tileBytes.get(key)!.every((byte, i) => byte === tile[i])));
}, 90_000);

test("v5 hills keep v4's plan with turf under uneven pieces", () => {
  const v5 = build(BASELINE);
  const v4 = build({ ...BASELINE, geology: worldGeologySelection("rugged", "granite", undefined, 4) });
  assert.ok(v5.geologyAnalysisBytes && !v4.geologyAnalysisBytes);
  assert.ok(v5.foliage.length > 0 && v5.groups.length > 0);
  // Compared as booleans: printing a difference of whole tiles runs out of memory.
  assert.deepEqual(v5.def.geology!.formations, v4.def.geology!.formations);
  assert.ok([...v5.tileBytes.keys()].every((key) => v4.tileBytes.has(key)));
  const pieces = (world: typeof v5) => new Map(world.groups.flatMap(({ assetId, placements }) =>
    placements.filter(({ id }) => /^geo-\w+-\d+-\d+$/.test(id!)).map((placement) => [placement.id!, { assetId, placement }] as const)));
  const before = pieces(v4), after = pieces(v5);
  assert.ok(after.size > 0 && after.size === before.size);
  for (const [id, { assetId, placement }] of after) {
    const planned = before.get(id)!;
    assert.equal(assetId, planned.assetId);
    assert.ok(Math.hypot(...placement.position.map((value, axis) => value - planned.placement.position[axis]!)) < 1.4, id);
    // Neighbours on one level would share a plane again.
    const next = after.get(id.replace(/\d+$/, (n) => String(Number(n) + 1)));
    if (!next || !id.startsWith("geo-cliff-")) continue;
    const shift = (piece: typeof next) => piece.placement.position[1]! - before.get(piece.placement.id!)!.placement.position[1]!;
    assert.ok(Math.abs(shift(next) - shift(after.get(id)!)) > 0.5, id);
  }
}, 90_000);
