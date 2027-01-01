/**
 * Random world preview (RANDOM_WORLD_PLAN step 5,
 * `engine/worldbuilder/randomWorldPreview.ts`): the editor window's bird's-eye
 * picture comes from the same brief and ground the builder uses.
 */
// Ported from Forge WebGL tests/engine/randomWorldPreview.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest. docs/PORT_LOG.md §2.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shapeBriefTerrain } from "./geologyLandforms.ts";
import { naturalTerrainPass } from "./naturalTerrain.ts";
import { createBriefTerrain, naturalLandscape } from "./briefTerrain.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "./geologyProfile.ts";
import { normalizeGroundCover, type GroundCover } from "./groundCover.ts";
import { COVERS, randomWorldBrief, worldExtent, type CoverName, type RandomWorldOptions } from "./randomWorld.ts";
import { randomWorldPreview, PREVIEW_WATER_COLOR, type PreviewTerrainCache, type RandomWorldPreview } from "./randomWorldPreview.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";
import { test } from "vitest";

type Check = (label: string, run: () => void) => void;

const OPTIONS: RandomWorldOptions = {
  id: "preview_test",
  name: "Preview Test",
  seed: 7,
  size: "1km",
  landform: "hills",
  mountainHeight: "medium",
  settlements: [{ type: "village" }, { type: "hamlet" }],
  cover: "forest",
};

function cover(name: CoverName): GroundCover {
  const { cover: loaded, issues } = // Boundary (plan 2b): covers are data documents of the worldbuilder pack, read by label.
  normalizeGroundCover(JSON.parse(readFileSync(COVERS[name].replace(/^engine:/, ""), "utf8")).data);
  assert.deepEqual(issues, []);
  return loaded!;
}

function preview(options: Partial<RandomWorldOptions>, resolution = 64): RandomWorldPreview {
  const merged = { ...OPTIONS, ...options };
  return randomWorldPreview(merged, cover(merged.cover ?? "forest"), resolution);
}

function meanColor(world: RandomWorldPreview): [number, number, number] {
  const sum = [0, 0, 0];
  for (let k = 0; k < world.pixels.length; k += 4) for (let c = 0; c < 3; c += 1) sum[c]! += world.pixels[k + c]!;
  const count = world.pixels.length / 4;
  return [sum[0]! / count, sum[1]! / count, sum[2]! / count];
}

export function registerRandomWorldPreviewTests(check: Check): void {
  check("random world preview: an island has open sea around dry land, with the builder's shoreline", () => {
    const options = { ...OPTIONS, landform: "island" as const, rivers: 0 };
    const a = preview(options, 64), b = preview(options, 64);
    assert.deepEqual(a.pixels, b.pixels);
    const { brief } = normalizeWorldBrief(randomWorldBrief(options).brief);
    const terrain = createBriefTerrain(brief!);
    let wet = 0, dry = 0;
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
      const at = (j * 64 + i) * 4;
      const water = PREVIEW_WATER_COLOR.every((v, channel) => a.pixels[at + channel] === v);
      const x = -512 + (i + .5) * 16, z = -512 + (j + .5) * 16;
      assert.equal(water, terrain.ground(x, z) < terrain.ocean!.surfaceLevel, `${x},${z}`);
      if (water) wet++; else dry++;
    }
    assert.ok(wet > 1200 && dry > 1200, `${wet} sea pixels, ${dry} land pixels`);
  });
  for (const islandForm of ["broadBody", "longRidge", "twoRegions", "triangular", "shelteredBay"] as const)
  check(`random world preview: ${islandForm} matches the shoreline of the saved brief`, () => {
    const options = { ...OPTIONS, landform: "island" as const, islandForm, seed: 5 };
    const n = 64, picture = preview(options, n);
    const { brief, issues } = normalizeWorldBrief(JSON.parse(JSON.stringify(randomWorldBrief(options).brief)));
    assert.deepEqual(issues, []);
    assert.ok(brief?.terrain.island?.outline?.length);
    const terrain = createBriefTerrain(brief!);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const water = PREVIEW_WATER_COLOR.every((v, channel) => picture.pixels[(j * n + i) * 4 + channel] === v);
      const x = (i + .5) * picture.extent / n - picture.extent / 2;
      const z = (j + .5) * picture.extent / n - picture.extent / 2;
      assert.equal(water, terrain.ground(x, z) < terrain.ocean!.surfaceLevel, `${x},${z}`);
    }
  });
  check("random world preview: same choices, same picture", () => {
    const a = preview({});
    const b = preview({});
    assert.equal(a.pixels.length, 64 * 64 * 4);
    assert.deepEqual(a.pixels, b.pixels);
    assert.deepEqual(a.settlements, b.settlements);
    assert.notDeepEqual(preview({ seed: 8 }).pixels, a.pixels);
    assert.equal(a.extent, worldExtent("1km"));
  });

  check("random world preview: settlements and roads sit where the brief puts them", () => {
    const world = preview({});
    const { brief } = normalizeWorldBrief(structuredClone(randomWorldBrief(OPTIONS).brief));
    const typed = brief as WorldBrief;
    const { min, max } = briefWorldBounds(typed);
    assert.equal(world.settlements.length, typed.settlements.length);
    typed.settlements.forEach((settlement, index) => {
      const [x, z] = briefToWorld(typed, settlement.center);
      const [u, v] = world.settlements[index]!.at;
      assert.ok(Math.abs(u - (x - min[0]) / (max[0] - min[0])) < 1e-9);
      assert.ok(Math.abs(v - (z - min[1]) / (max[1] - min[1])) < 1e-9);
    });
    assert.equal(world.roads.length, typed.roads.edges.length);
    for (const road of world.roads) for (const value of road.points.flat()) assert.ok(value >= 0 && value <= 1, road.id);
  });

  check("random world preview: rivers and lakes are the builder's water", () => {
    const options = { ...OPTIONS, rivers: 1, lakes: 1, seed: 21 };
    const world = preview(options, 96);
    const { brief } = normalizeWorldBrief(structuredClone(randomWorldBrief(options).brief));
    const terrain = createBriefTerrain(brief as WorldBrief);
    assert.equal(world.rivers.length, terrain.courses.length);
    assert.equal(world.lakes.length, terrain.lakes.length);
    assert.ok(world.lakes.length > 0, "seed 21 has a lake");
    let water = 0;
    for (let k = 0; k < world.pixels.length; k += 4) {
      if (world.pixels[k] === PREVIEW_WATER_COLOR[0] && world.pixels[k + 1] === PREVIEW_WATER_COLOR[1] && world.pixels[k + 2] === PREVIEW_WATER_COLOR[2]) water += 1;
    }
    assert.ok(water > 0, "the lake is filled in");
  });

  check("random world preview: landform and cover change the picture", () => {
    const plain = preview({ landform: "plain" });
    const mountains = preview({ landform: "mountains", mountainHeight: "high" });
    const span = (world: RandomWorldPreview): number => world.heightRange[1] - world.heightRange[0];
    assert.ok(span(mountains) > 3 * span(plain), `${span(mountains)} vs ${span(plain)}`);
    const [forest, desert] = [meanColor(preview({ cover: "forest" })), meanColor(preview({ cover: "desert" }))];
    // Desert ground is warmer and lighter than forest floor.
    assert.ok(desert[0] - desert[2] > forest[0] - forest[2] && desert[0] > forest[0], `${desert} vs ${forest}`);
  });
}

registerRandomWorldPreviewTests(test as unknown as Parameters<typeof registerRandomWorldPreviewTests>[0]);

test("transferring the draft preserves the layout and the exact detailed preview", () => {
  const geology = worldGeologySelection("auto", "granite", 0.6);
  const profile = normalizeGeologyProfile(JSON.parse(readFileSync(geology.profile.replace(/^engine:/, ""), "utf8")).data);
  const options = { ...OPTIONS, terrainVersion: 3 as const, geology };
  const forest = cover("forest");
  const cache: PreviewTerrainCache = {};
  const expected = randomWorldPreview(options, forest, 96, profile, undefined, cache);
  const drafts: RandomWorldPreview[] = [];
  const detailed = randomWorldPreview(options, forest, 96, profile, draft => {
    drafts.push(structuredClone(draft, {
      transfer: [draft.pixels.buffer, draft.barePixels.buffer, draft.heights.buffer],
    }));
  });
  assert.equal(drafts.length, 1);
  const draft = drafts[0]!;
  assert.ok(draft.resolution < detailed.resolution);
  assert.equal(draft.geology, undefined);
  assert.deepEqual(draft.roads, detailed.roads);
  assert.deepEqual(draft.settlements, detailed.settlements);
  assert.deepEqual(detailed, expected);

  const terrain = cache.last!.terrain;
  const roadless = { ...options, settlements: [], roads: false };
  const reused = randomWorldPreview(roadless, forest, 96, profile, undefined, cache);
  assert.equal(cache.last!.terrain, terrain);
  assert.deepEqual(reused, randomWorldPreview(roadless, forest, 96, profile));
  const denser = { ...roadless, geology: { ...geology, density: 0.9 } };
  const changed = randomWorldPreview(denser, forest, 96, profile, undefined, cache);
  assert.notEqual(cache.last!.terrain, terrain);
  assert.equal(changed.geology?.selection.density, 0.9);
}, 30_000);

test("preview stencils match the full hill surface, including a cached snow-line repaint", () => {
  const geology = worldGeologySelection("auto", "granite", 0.6);
  const profile = normalizeGeologyProfile(JSON.parse(readFileSync(geology.profile.replace(/^engine:/, ""), "utf8")).data);
  const options = { ...OPTIONS, terrainVersion: 3 as const, geology, roads: false, settlements: [] };
  const brief = normalizeWorldBrief(randomWorldBrief(options).brief).brief!;
  const land = naturalLandscape(brief);
  const cache: PreviewTerrainCache = {};
  const forest = randomWorldPreview(options, cover("forest"), 73, profile, undefined, cache);
  const saved = cache.last!;
  const snow = { ...options, cover: "alpine" as const };
  const alpine = randomWorldPreview(snow, cover("alpine"), 73, profile, undefined, cache);
  assert.equal(cache.last, saved);

  // Paint the same requests using every offset, as in Create. The odd
  // raster width exercises fractional positions and both slope probes.
  const shaped = shapeBriefTerrain(land, createBriefTerrain(land), saved.geology);
  const terrain = naturalTerrainPass(brief, profile)!.shape(land, shaped, saved.geology);
  const full = { last: { ...saved, terrain } };
  assert.deepEqual(forest, randomWorldPreview(options, cover("forest"), 73, profile, undefined, full));
  assert.deepEqual(alpine, randomWorldPreview(snow, cover("alpine"), 73, profile, undefined, full));
  assert.equal(full.last.terrain, terrain);

  const resized = randomWorldPreview(options, cover("forest"), 96, profile, undefined, cache);
  assert.notEqual(cache.last, saved);
  full.last.key = cache.last!.key;
  assert.deepEqual(resized, randomWorldPreview(options, cover("forest"), 96, profile, undefined, full));
}, 30_000);

// Not from Forge: the preview's own forest colour.
test("random world preview: a denser forest reads darker", () => {
  const brightness = (forest: "low" | "medium" | "high"): number => meanColor(preview({ densities: { forest } })).reduce((sum, c) => sum + c, 0);
  const [low, medium, high] = [brightness("low"), brightness("medium"), brightness("high")];
  assert.ok(low > medium && medium > high, `${low} ${medium} ${high}`);
});
