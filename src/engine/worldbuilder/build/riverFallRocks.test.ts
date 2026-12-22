import assert from "node:assert/strict";
import { test } from "vitest";
import { createFlatTerrainTile, type TerrainTileData } from "../../terrain/terrainTypes.ts";
import { createFlatWorldTerrain, WORLD_TERRAIN_CREATE_DEFAULTS } from "../../terrain/worldTerrainCreate.ts";
import { createBriefTerrain, type WaterCourse } from "../briefTerrain.ts";
import { worldGeologySelection } from "../geologyProfile.ts";
import type { WorldPoint } from "../normalize.ts";
import type { RiverShape } from "../riverShape.ts";
import { randomWorldBrief } from "../randomWorld.ts";
import { normalizeWorldBrief } from "../worldBrief.ts";
import { paintRiverFaces, paintRiverFalls, planRiverFallRocks, riverFallFace, riverFallSites } from "./riverFallRocks.ts";

function straightRiver(drop: number) {
  const points: WorldPoint[] = [[-20, 0], [0, 0], [4, 0], [24, 0]];
  const level = [drop + 2, drop + 2, 2, 2];
  const course: WaterCourse = {
    id: "river", water: { id: "river", kind: "river", source: "generated" }, width: 4, points, anchors: [0, 1, 2, 3],
    level, surface: level.map(y => y - 1), bed: level.map(y => y - 2), side: [2, 2, 2, 2],
    falls: [{ top: 1, bottom: 2, height: drop }],
  };
  const sampleHeight = (x: number, z: number) => drop * Math.min(1, Math.max(0, 1 - x / 4)) + (z <= -2 || z >= 3 ? 2 : 0);
  return { sites: riverFallSites([course], sampleHeight, 2), sampleHeight };
}

test("waterfall rocks grow with the drop and keep their places when a rock is skipped", () => {
  const low = straightRiver(5), high = straightRiver(15);
  const options = { seed: 11, sampleHeight: high.sampleHeight, skip: () => false };
  const small = planRiverFallRocks(low.sites, { ...options, sampleHeight: low.sampleHeight });
  const large = planRiverFallRocks(high.sites, options);
  assert.equal(small.length, 6);
  assert.equal(large.length, 14);
  assert.ok(Math.max(...large.map(rock => rock.scale)) > Math.max(...small.map(rock => rock.scale)));
  assert.deepEqual(planRiverFallRocks(high.sites, options), large);
  const [first, ...others] = large;
  assert.deepEqual(planRiverFallRocks(high.sites, { ...options, skip: ({ at }) => at[0] === first!.at[0] && at[1] === first!.at[1] }), others);

  const [site] = high.sites;
  assert.equal(site?.id, "river-fall-1");
  assert.deepEqual([site.lip, site.foot, site.left, site.right], [[0, 0], [4, 0], 1.75, 2.75]);
  for (const [rocks, ground] of [[small, low.sampleHeight], [large, high.sampleHeight]] as const) {
    for (const { id, at, scale, y } of rocks) {
      const [x, z] = at, lip = id.includes("-lip-");
      const inner = Math.abs(z) - 1.15 * scale;
      const edge = lip ? (z < 0 ? site.left : site.right) : (z < 0 ? 2 : 3);
      assert.ok(inner >= edge - (lip ? 0.3 : 0.5) - 1e-9, id);
      assert.ok(lip ? x < site.lip[0] : x > site.foot[0], id);
      assert.ok(y < ground(...at), id);
    }
  }
});

test("a 1 km mountain brief has rendered fall sites with seated rocks", () => {
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    id: "falls", name: "Falls", seed: 11, size: "1km", landform: "mountains", mountainHeight: "high",
    settlements: [], rivers: 1, lakes: 0, terrainVersion: 3, cover: "forest", geology: worldGeologySelection("auto", "granite"),
  }).brief);
  assert.deepEqual(issues, []);
  const ground = createBriefTerrain(brief!);
  const sites = riverFallSites(ground.courses, ground.height, brief!.terrain.spacing);
  assert.ok(sites.length > 0);
  assert.equal(sites.length, ground.courses.reduce((count, course) => count + course.falls.length, 0));
  const rocks = planRiverFallRocks(sites, { seed: 11, sampleHeight: ground.height, skip: () => false });
  assert.ok(rocks.length > 0);
  assert.ok(rocks.every(rock => rock.y < ground.height(...rock.at)));
});

test("fall paint transfers only bed bytes, fades on both axes and matches across a tile seam", () => {
  const { sites } = straightRiver(5);
  const { def } = createFlatWorldTerrain({ ...WORLD_TERRAIN_CREATE_DEFAULTS, tileQuads: 64, tilesX: 2 });
  def.layers = ["grass", "bed", "sand", "soil", "rock"].map(id => ({ id, name: id, color: "#ffffff" }));
  const west = createFlatTerrainTile(def, 0, 0), east = createFlatTerrainTile(def, 1, 0);
  const tiles = new Map([["0_0", west], ["1_0", east]]);
  const weights = (tile: TerrainTileData, i: number, z: number) => {
    const index = 4 * ((z + 32) * tile.size + i);
    return [index, index + 1, index + 2, index + 3, index + tile.size ** 2 * 4];
  };
  const before = [80, 100, 15, 5, 55];
  for (const tile of tiles.values()) {
    for (let z = -32; z <= 32; z++) {
      for (let i = 0; i < tile.size; i++) weights(tile, i, z).forEach((at, layer) => { tile.weights[at] = before[layer]!; });
    }
  }
  const read = (tile: TerrainTileData, i: number, z: number) => weights(tile, i, z).map(at => tile.weights[at]);
  paintRiverFalls(def, tiles, sites, "bed", "missing");
  paintRiverFalls(def, tiles, sites, "bed", "bed");
  assert.deepEqual(read(east, 2, 0), before);
  paintRiverFalls(def, tiles, sites, "bed", "rock");
  assert.deepEqual(read(east, 2, 0), [80, 0, 15, 5, 155]);
  assert.deepEqual(read(west, 62, 5), [80, 85, 15, 5, 70]);
  assert.deepEqual(read(west, 61, 0), before);
  assert.deepEqual(read(east, 9, 0), before);
  assert.deepEqual(read(east, 2, 7), before);
  assert.deepEqual(read(east, 2, -6), before);
  for (let z = -32; z <= 32; z++) assert.deepEqual(read(west, 64, z), read(east, 0, z));
});

test("a version 2 fall's face is rock from lip to lip, only there, and a road keeps its paint", () => {
  const { sites } = straightRiver(15);
  assert.equal(riverFallFace(sites)(2, 0), 0, "older beds have no shape");
  const row = { distance: [0, 44], leftLip: [-12, -12], rightLip: [10, 10] } as Partial<RiverShape> as RiverShape;
  const face = riverFallFace(sites.map((site) => ({ ...site, course: { ...site.course, shape: row } })));
  assert.deepEqual([[2, 0], [2, 11], [2, -11], [-4, 0], [12, 0], [2, 20]].map(([x, z]) => face(x!, z!)), [1, 1, 1, 0, 0, 0]);
  const { def } = createFlatWorldTerrain({ ...WORLD_TERRAIN_CREATE_DEFAULTS, tileQuads: 64, tilesX: 1 });
  def.layers = ["sand", "road", "rock"].map(id => ({ id, name: id, color: "#ffffff" }));
  const tile = createFlatTerrainTile(def, 0, 0);
  for (let i = 0; i < tile.size ** 2; i++) tile.weights.set([155, 100, 0], i * 4);
  paintRiverFaces(def, new Map([["0_0", tile]]), face, "rock", "road");
  const read = (x: number, z: number) => [...tile.weights.subarray(4 * ((z - def.origin[2]) / def.spacing * tile.size + (x - def.origin[0]) / def.spacing)).subarray(0, 3)];
  assert.deepEqual([read(2, 10), read(2, 20)], [[0, 100, 155], [155, 100, 0]]);
});
