import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../../core/index.ts";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { foliageGeneratorTerrain } from "../../foliage/foliageCellGenerator.ts";
import type { WorldTerrainSpline } from "../../terrain/terrainTypes.ts";
import {
  FoliageTerrainStore, generateFoliageCell, worldTerrainFoliageSurface,
  type FoliageRuleParams, type GeneratedFoliageCell,
} from "../../foliage/proceduralFoliage.ts";
import { TerrainTileMap } from "../../terrain/terrainHeightQuery.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { riverEcosystemRules } from "./riverEcosystemRules.ts";
import { limitRiverFloating } from "./riverSurfaceCover.ts";
import { riverFloatSeeds } from "./riverFloating.ts";
import { RiverHabitatFlag } from "./riverHabitat.ts";
import { riverBankSteps } from "./riverBank.ts";
import {
  riverHabitatSetSteps, riverPlacementSample, riverSetBounds, riverSetTouches, riverWetAt,
  sampleRiverSet, type RiverHabitatSet,
} from "./riverHabitatSet.ts";

const origin: Vec3 = [0, 0, 0];
const level = (x: number) => 12 - x / 8;
const depth = (z: number) => (4 - Math.abs(z - 12)) / 2;
const groundAt = (x: number, z: number) => level(x) - depth(z);
const ribbon = buildRiverWaterRibbon({
  id: "brook", smooth: false,
  points: [-16, 80].map(x => ({ id: String(x), position: [x, level(x), 12], width: 6, falloff: 0 })),
  segments: [{ id: "reach", startPointId: "-16", endPointId: "80" }],
}, { surfaceLevel: level(-16), widthScale: 1, sampleSpacing: 1, heightAt: groundAt });
const input = { ribbon, origin, groundAt, body: "brook", terrain: "land", version: 3 };
const river = finishWork(riverHabitatSetSteps(input));
const def = { origin, tileQuads: 64, tilesX: 1, tilesZ: 1, spacing: 1, layers: [] };
const heights = Float32Array.from({ length: 65 ** 2 }, (_, i) => groundAt(i % 65, Math.floor(i / 65)));
const tile = { x: 0, z: 0, size: 65, heights, weights: new Uint8Array(0), layerCount: 0 };
const type = normalizeFoliageTypeParams({ randomYaw: true, scaleMin: [0.6, 0.6, 0.6], scaleMax: [1.4, 1.4, 1.4] });
const request = { cellX: 0, cellZ: 0, cellSize: 20, keepFraction: 1 };
const reeds = riverEcosystemRules("brook", { enabled: true, seed: 17, bankWidth: 4 }, [{
  id: "reed", zone: "margin", foliageType: "reeds", density: 1,
  distance: { enabled: false, min: 0, max: 0, falloff: 0 },
  depth: { enabled: true, min: 0, max: 0.5, falloff: 0 },
  cluster: { enabled: false, spacing: 1, radius: 1 }, slope: { min: 0, max: 90, falloff: 0 },
  noise: { amount: 0, scale: 1 }, edgeScale: 1,
}]).rules[0]!.rule;

function storeFor(...ids: string[]) {
  const store = new FoliageTerrainStore();
  for (const id of ids) {
    store.setTerrain(id, def);
    store.setTile(id, tile);
  }
  return store;
}

function instances({ count, matrices }: GeneratedFoliageCell) {
  return Array.from({ length: count }, (_, i) => matrices.slice(i * 16, (i + 1) * 16));
}

test("floating layers share one pocket across cells, with seeds local to its version", () => {
  const calm = Float32Array.from(ribbon.travel, (_, i) => ribbon.lateralOffsets[i]! >= 2 ? 1 : 0);
  const water = structuredClone(finishWork(riverHabitatSetSteps({ ...input, calm })));
  const grid = water.floating!;
  const store = storeFor("land");
  const layer = { ...reeds, density: 4, water: { ...reeds.water!, anchor: "surface" as const,
    calm: { min: 0.5, max: 1, falloff: 0.15 } } };
  const rules = ["a", "b"].map((id, seed) => ({ id, layer: id, category: "floating", zone: "margin", foliageType: id, rule: { ...layer, seed } }));
  const typeOf = () => ({ ...type, radius: 0.5, cullEnd: 80 });
  assert.equal(limitRiverFloating(rules, river, typeOf, 0.65).length, 0);
  store.setWater("brook", water);
  let area = 0;
  for (const { rule } of limitRiverFloating(rules, water, typeOf, 0.65)) for (const cellX of [1, 0]) {
    const { count, matrices } = store.generate("land", rule, type, { ...request, cellX, cellSize: 32 });
    const seeds = riverFloatSeeds(grid, matrices, count);
    for (const [i, seed] of seeds.entries()) {
      const j = i * 16, x = matrices[j + 12]!, z = matrices[j + 14]!;
      assert.ok(riverPlacementSample(water, x, z)!.calm >= 0.35);
      assert.equal(Math.fround(grid.anchors[seed]!.level), matrices[j + 13]);
      assert.ok(Math.abs(grid.anchors[seed]!.x - x) <= 0.25);
      area += Math.PI * (matrices[j + 5]! * 0.5) ** 2;
    }
  }
  assert.ok(area > 0 && area <= grid.areas[1]! * 0.35);
});

test("structured clone preserves signed patch ownership and excludes only unsafe sites", () => {
  const copy = structuredClone(river);
  for (const x of [-4, -0.01, 0, 31.9, 32, 32.1]) {
    assert.ok(sampleRiverSet(river, x, 12));
    assert.deepEqual(sampleRiverSet(copy, x, 12), sampleRiverSet(river, x, 12));
  }
  const patch = copy.patches.get("0_0")!;
  const i = 12 * 33 + 10;
  for (const flag of [RiverHabitatFlag.fall, RiverHabitatFlag.contested]) {
    patch.flags[i] = RiverHabitatFlag.wet | flag;
    assert.ok(riverWetAt(copy, 10, 12));
    assert.equal(riverPlacementSample(copy, 10, 12), null);
  }
  patch.flags[i] = 0;
  patch.level[i] = Infinity;
  assert.equal(riverPlacementSample(copy, 10, 12), null);
  patch.level[i] = level(10);
  patch.distance[i] = NaN;
  assert.equal(riverPlacementSample(copy, 10, 12), null);
  assert.ok(riverPlacementSample(river, 10, 12));
});

test("a bend band keeps the inner bank on both left and right turns", () => {
  assert.equal(riverPlacementSample(river, 10, 9)!.bend, 0);
  for (const sign of [-1, 1]) {
    const radius = (x: number, z: number) => Math.hypot(x - 10, z - (12 + sign * 30));
    const groundAt = (x: number, z: number) => Math.abs(radius(x, z) - 30) - 3;
    const points = Array.from({ length: 17 }, (_, i) => {
      const angle = (i - 8) / 10;
      const position: Vec3 = [10 + 30 * Math.sin(angle), 0, 12 + sign * 30 * (1 - Math.cos(angle))];
      return { id: String(i), position, width: 5, falloff: 0 };
    });
    const ribbon = buildRiverWaterRibbon({
      id: "brook", smooth: false, points,
      segments: points.slice(1).map(({ id }, i) => ({ id: "s" + id, startPointId: String(i), endPointId: id })),
    }, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt: groundAt });
    const turn = finishWork(riverHabitatSetSteps({ ...input, groundAt, ribbon }));
    assert.ok(riverPlacementSample(turn, 10, 12 + sign * 2)!.bend > 0);
    assert.ok(riverPlacementSample(turn, 10, 12 - sign * 2)!.bend < 0);
    const surface = worldTerrainFoliageSurface(def, new TerrainTileMap(), new Map([["brook", turn]]));
    surface.heightAt = groundAt;
    surface.normalAt = () => [0, 1, 0];
    const rule = { ...reeds, water: { ...reeds.water!, bend: { min: 0.1, max: 1, falloff: 0 } } };
    const plants = instances(generateFoliageCell(rule, type, surface, request));
    assert.ok(plants.length > 0);
    for (const m of plants) assert.ok(radius(m[12]!, m[14]!) < 30);
  }
});

test("bend fades across the centreline and ignores invalid measurements", () => {
  const set = structuredClone(river), patch = set.patches.get("0_0")!;
  const read = () => riverPlacementSample(set, 10, 13)!.bend;
  patch.width.fill(8);
  patch.curvature.fill(1 / 48);
  assert.ok(Math.abs(read() - 0.25) < 1e-6);
  patch.width.fill(0);
  assert.equal(read(), 0);
  patch.width.fill(8);
  patch.curvature.fill(Infinity);
  assert.equal(read(), 0);
});

test("bank surface follows the falling waterline across a patch seam and cuts out unsafe cells", () => {
  const set = structuredClone(river);
  assert.equal(finishWork(riverBankSteps(set, 5)), null, "straight reach");
  for (const p of set.patches.values()) p.curvature.fill(1 / 30);
  assert.equal(finishWork(riverBankSteps(set, 0)), null);
  const read = (x: number, z: number, corner = 0) => {
    const field = finishWork(riverBankSteps(set, 5))!;
    const u = x - field.minX, v = z - field.minZ;
    const slot = field.directory[Math.floor(v / 32) * field.nx + Math.floor(u / 32)]!;
    return field.patches[slot - 1]![(v % 32 * 32 + u % 32) * 4 + corner]!;
  };
  assert.ok(read(0, 16) > 0, "gravel on the inside");
  assert.ok(read(0, 7) < 0, "soil on the outside");
  assert.equal(read(-1, 7, 1), read(0, 7));
  assert.equal(read(0, 7), read(32, 7));
  assert.equal(read(0, 12), 0, "deep channel");
  const patch = set.patches.get("0_0")!;
  for (const flag of [RiverHabitatFlag.unknown, RiverHabitatFlag.fall, RiverHabitatFlag.contested]) {
    patch.flags[7 * 33 + 1] = flag;
    assert.equal(read(0, 7), 0, "no bleed through an excluded corner");
  }
});

test("one failed patch warns once and leaves a half-open hole, including at negative coordinates", () => {
  const warnings: string[] = [];
  const broken = finishWork(riverHabitatSetSteps({ ...input, groundAt(x, z) {
    if (x === 12 && z === 12) throw new Error("bad tile");
    return groundAt(x, z);
  } }, message => warnings.push(message)));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /0_0/);
  assert.equal(broken.patches.size, river.patches.size - 1);
  assert.equal(sampleRiverSet(broken, 0, 12), null);
  assert.equal(riverSetTouches(broken, 0, 0, 32, 32), false);
  assert.equal(riverSetTouches(broken, -0.01, 0, 32, 32), true);
  assert.equal(riverSetTouches(broken, 32, 0, 32, 32), false);
  assert.deepEqual(sampleRiverSet(broken, 32, 12), sampleRiverSet(river, 32, 12));
  const single = { ...river, patches: new Map([["-1_0", river.patches.get("-1_0")!]]) };
  assert.deepEqual(riverSetBounds(single), { minX: -32, maxX: 0, minZ: 0, maxZ: 32 });
  assert.equal(riverSetBounds({ ...river, patches: new Map() }), null);
});

test("both banks follow the falling water line across patch seams, without gaps or duplicates", () => {
  const store = storeFor("land#brook");
  const grow = (set: RiverHabitatSet) => {
    store.setWater("brook", set);
    return [0, 1, 2].flatMap(cellX => instances(store.generate("land#brook", reeds, type, { ...request, cellX })));
  };
  const all = grow(river);
  assert.deepEqual(grow({ ...river, patches: new Map([...river.patches].reverse()) }), all);
  // One jittered candidate per square metre, exactly one metre of accepted depth on each bank.
  const slots = new Set<string>();
  for (const m of all) {
    const x = m[12]!, y = m[13]!, z = m[14]!;
    assert.ok(Math.abs(y - groundAt(x, z)) < 1e-5);
    assert.ok(level(x) - y >= -1e-5 && level(x) - y <= 0.50001);
    slots.add(Math.floor(x) + "_" + Math.floor(z));
  }
  assert.equal(all.length, 120);
  for (let x = 0; x < 60; x++) for (const z of [8, 15]) assert.ok(slots.has(x + "_" + z));

  const patches = new Map(river.patches);
  patches.delete("1_0");
  assert.deepEqual(grow({ ...river, patches }), all.filter(m => m[12]! < 32));

  const flagged = structuredClone(river);
  const { flags } = flagged.patches.get("0_0")!;
  const { unknown, fall, contested } = RiverHabitatFlag;
  for (const [x, flag] of [[5, unknown], [12, fall], [21, contested]] as const) {
    for (let z = 0; z <= 32; z++) flags[z * 33 + x] = flags[z * 33 + x]! | flag;
  }
  assert.deepEqual(grow(flagged), all.filter(m => [5, 12, 21].every(x => Math.abs(m[12]! - x) >= 1)));
});

const land = { layerId: "", density: 1, minWeight: 0, seed: 42 };
const centres = { ...land, cluster: { centre: true, spacing: 2, radius: 1 } };

test("obstacles remove only intersecting instances, before edge scaling, in cells and cloned far blocks", () => {
  const store = storeFor("land");
  store.setWater("brook", river);
  const rule = { ...land, edgeScale: 0, water: { body: "brook", shelter: { min: 0.5, max: 1, falloff: 1 } } };
  const rock = { ...type, footprint: Array.from({ length: 16 }, (_, i) => i % 2 ? 1.5 : 0.5) };
  const grow = () => instances(store.generate("land", rule, rock, request));
  const before = grow(), dry = store.generate("land", land, rock, request);
  // Shelter is zero throughout: use the longest lobe (1.5 m) at twice the drawn scale.
  const free = before.filter(m => Math.abs(m[12]! - 10) > 2 + 3 * Math.hypot(m[0]!, m[1]!, m[2]!));
  assert.ok(free.length > 0 && free.length < before.length);
  const obstacles = new Float32Array([10, 10, 1, 0, 2, 20, 0]);
  store.setObstacles("other", obstacles);
  assert.deepEqual(grow(), before);
  store.setObstacles("brook", obstacles);
  assert.deepEqual(grow(), free);
  assert.deepEqual(store.generate("land", land, rock, request), dry);
  store.setObstacles("brook", structuredClone(obstacles));
  store.setTerrain("land", def);
  store.setTile("land", tile);
  store.setGlobal("land", { map: { width: 65, height: 65, stride: 1, heights }, normals: new Float32Array(heights.length * 3), weights: tile.weights });
  assert.deepEqual(instances(store.generateBlock("land", rule, rock, {
    blockX: 0, blockZ: 0, cellsPerSide: 1, cellSize: request.cellSize, keepFraction: 1,
  })), free);
  store.setObstacles("brook", null);
  assert.deepEqual(grow(), before);
});

test("a bridge chord protects both approaches before the deck streams in, with clearance for the entire rim", () => {
  const store = storeFor("land#brook");
  store.setWater("brook", river);
  const span: WorldTerrainSpline = {
    id: "wb-road-test", coordinateSpace: "world",
    points: [-2, 26].map((z, i) => ({ id: String(i), position: [10, 20, z], width: 4, falloff: 1 })),
    segments: [{ id: "deck", startPointId: "0", endPointId: "1",
      deform: { enabled: false, raiseTerrain: false, lowerTerrain: false, flatten: false } }],
  };
  const rock = { ...type, footprint: Array(16).fill(1) };
  for (const base of [land, centres]) {
    const rule = { ...base, water: { body: "brook" } };
    const grow = (splines: WorldTerrainSpline[]) => {
      store.setTerrain("land#brook", structuredClone(foliageGeneratorTerrain({ ...def, splines })));
      store.setTile("land#brook", tile);
      return instances(store.generate("land#brook", rule, rock, request));
    };
    const all = grow([]);
    const radius = (m: Float32Array) => Math.hypot(m[0]!, m[1]!, m[2]!);
    assert.ok(all.some(m => Math.abs(m[12]! - 10) < 2 && m[14]! < 8));
    assert.ok(all.some(m => Math.abs(m[12]! - 10) < 2 && m[14]! > 16));
    assert.ok(all.some(m => Math.abs(m[12]! - 10) > 2 && Math.abs(m[12]! - 10) < 2 + radius(m)));
    for (const m of all) assert.ok(Math.abs(m[14]! - 12) >= 8 / 6 + radius(m) - 1e-5);
    // The four-metre road carries a five-metre deck.
    const free = all.filter(m => Math.abs(m[12]! - 10) > 2.5 + radius(m));
    assert.deepEqual(grow([span]), free);
    assert.deepEqual(grow([{ ...span, hidden: true }]), all);
    const road = { ...span, id: "track", segments: [{ id: "strip", startPointId: "0", endPointId: "1",
      mesh: { enabled: true, assetId: "path", clear: [[-2, 2] as [number, number]] } }] };
    assert.deepEqual(grow([road]), all.filter(m => Math.abs(m[12]! - 10) > 2 + radius(m)));
  }
});

test("painted ford rejects a river rock touching the road with its rim and leaves other candidates in place", () => {
  const tiles = new TerrainTileMap();
  tiles.set(tile);
  const surface = worldTerrainFoliageSurface(def, tiles, new Map([["brook", river]]));
  const rock = { ...type, scaleMin: [1, 1, 1] as Vec3, scaleMax: [1, 1, 1] as Vec3, footprint: Array(16).fill(1) };
  const grow = () => instances(generateFoliageCell({ ...land, water: { body: "brook" } }, rock, surface, request));
  const all = grow();
  surface.layerWeightAt = (id, x) => id === "road" && Math.abs(x - 10) <= 1 ? 0.15 : 0;
  const outside = all.filter(m => Math.abs(m[12]! - 10) > 2);
  assert.ok(outside.length && outside.length < all.length);
  assert.deepEqual(grow(), outside);
});

test("patchless cells equal full generation without terrain queries, including centres and attachments", () => {
  const tiles = new TerrainTileMap();
  tiles.set(tile);
  const set = { ...river, patches: new Map([["1_0", river.patches.get("1_0")!]]) };
  const surface = worldTerrainFoliageSurface(def, tiles, new Map([["brook", set]]));
  const { waterTouches, ...full } = surface;
  assert.ok(waterTouches?.("missing", 0, 0, 20, 20));
  const skip = { ...surface, heightAt: () => assert.fail("sampled height"), normalAt: () => assert.fail("sampled normal") };
  for (const rule of [reeds, { ...reeds, cluster: centres.cluster },
    { ...reeds, cluster: { ...centres.cluster, packing: 0.5 } }, { ...reeds, attached: [{ rule: centres, type }] }]) {
    const expected = generateFoliageCell(rule, type, full, request);
    assert.equal(expected.count, 0);
    assert.deepEqual(generateFoliageCell(rule, type, skip, request), expected);
  }
});

test("land avoidance removes only wet matrices in cells, centres and far blocks on the owning terrain", () => {
  const store = storeFor("land", "land#brook", "other");
  store.setGlobal("land", { map: { width: 65, height: 65, stride: 1, heights }, normals: new Float32Array(heights.length * 3), weights: tile.weights });
  for (const original of [land, centres]) {
    const rule = { ...original, avoidWater: true };
    const grow = (id = "land") => instances(store.generate(id, rule, type, request));
    const before = grow();
    const dry = before.filter(m => m[14]! < 8 || m[14]! > 16);
    assert.ok(dry.length > 0 && dry.length < before.length);
    store.setWater("brook", river);
    assert.deepEqual(grow(), dry);
    assert.deepEqual(instances(store.generateBlock("land", rule, type, {
      blockX: 0, blockZ: 0, cellsPerSide: 1, cellSize: request.cellSize, keepFraction: 1,
    })), dry);
    assert.deepEqual(instances(store.generate("land", original, type, request)), before);
    assert.deepEqual(grow("other"), before);
    assert.deepEqual(grow("land#brook"), before);
    store.setWater("brook", null);
    assert.deepEqual(grow(), before);
  }
});

test("replacing and removing one river leaves the second river and lake byte-identical", () => {
  const store = storeFor("land");
  store.setWater("brook", river);
  store.setWater("other", finishWork(riverHabitatSetSteps({
    ...input, body: "other", origin: [0, 0, 10], groundAt: (x, z) => groundAt(x, z - 10),
  })));
  store.setWater("lake", {
    min: [0, 0], nx: 1, nz: 1, spacing: 64, level: 14, maxDistance: 64,
    distance: new Float32Array(4).fill(2), shelter: new Float32Array(4),
  });
  const grow = (body: string) => {
    const rule: FoliageRuleParams = { ...land, water: { body, distance: { min: 0, max: 10, falloff: 0 } } };
    return store.generate("land", rule, type, request);
  };
  const other = grow("other"), lake = grow("lake");
  assert.ok(other.count > 0 && other.count < grow("brook").count && grow("brook").count < lake.count);
  for (const replacement of [{ ...river, version: 4, patches: new Map() }, null]) {
    store.setWater("brook", replacement);
    assert.equal(grow("brook").count, 0);
    assert.deepEqual(grow("other"), other);
    assert.deepEqual(grow("lake"), lake);
  }
});
