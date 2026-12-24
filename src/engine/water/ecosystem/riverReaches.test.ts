import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../../core/index.ts";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { foliageWaterMask, generateFoliageCell, worldTerrainFoliageSurface } from "../../foliage/proceduralFoliage.ts";
import { TerrainTileMap } from "../../terrain/terrainHeightQuery.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import { buildRiverWaterRibbon } from "../riverRibbon.ts";
import { editLakeBrushMask, lakeBrushDab, type LakeBrushLayer } from "./lakeBrushMask.ts";
import { resolveLakeEcosystemAround } from "./lakeEcosystemRules.ts";
import { riverEcosystemRules, type RiverEcosystemLayerInput } from "./riverEcosystemRules.ts";
import { riverHabitatSetSteps, sampleRiverSet } from "./riverHabitatSet.ts";
import { resolveRiverReaches, riverReachOwner, type RiverReach } from "./riverReaches.ts";

const origin: Vec3 = [0, 0, 0];
const line = (x: number) => 16 + 5 * Math.sin(x * Math.PI / 48);
const bed = (x: number, z: number) => (Math.abs(z - line(x)) - 3) / 5;

function habitat(xs: number[], path: (x: number) => number, groundAt: typeof bed) {
  const points = xs.map((x, i) => ({ id: String(i), position: [x, 0, path(x)] as Vec3, width: 5, falloff: 0 }));
  const ribbon = buildRiverWaterRibbon({
    id: "brook", smooth: false, points,
    segments: points.slice(1).map(({ id }, i) => ({ id: "s" + id, startPointId: String(i), endPointId: id })),
  }, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt: groundAt });
  return finishWork(riverHabitatSetSteps({ ribbon, origin, groundAt, body: "brook", terrain: "land", version: 1 }));
}

const set = habitat(Array.from({ length: 33 }, (_, i) => i * 4 - 16), line, bed);
const surface = worldTerrainFoliageSurface({ origin, spacing: 1, tileQuads: 128, tilesX: 1, tilesZ: 1, layers: [] },
  new TerrainTileMap(), new Map([["brook", set]]));
surface.heightAt = bed;
surface.normalAt = () => [0, 1, 0];
const point = (x: number) => ({ x, z: line(x) });
const reach: RiverReach = { id: "middle", enabled: true, from: point(32), to: point(64), side: "both" };
const ecosystem = { enabled: true, seed: 17, bankWidth: 5, reachBlend: 12, density: { bankPlants: 0.8 },
  layerDensity: [{ layer: "grass", multiplier: 1.25 }] };
const off = { enabled: false, min: 0, max: 0, falloff: 0 };
const grass: RiverEcosystemLayerInput = {
  id: "grass", zone: "bank", foliageType: "grass", density: 1, distance: off, depth: off,
  cluster: { enabled: false, spacing: 1, radius: 1 }, slope: { min: 0, max: 90, falloff: 0 },
  noise: { amount: 0, scale: 1 }, edgeScale: 0.7,
};
const tree = { ...grass, id: "tree", stand: "grove", keepClear: true,
  cluster: { enabled: true, spacing: 3, radius: 1.5, centre: true } };
const layers = [
  tree, { ...tree, id: "willow" }, { ...grass, id: "roots", attachToStand: "grove" },
  { ...grass, id: "rocks", cluster: { ...tree.cluster, spacing: 6, radius: 3, packing: 0.75 },
    around: { layer: "tree", inner: 0.5, outer: 0 } },
  { ...grass, id: "moss", around: { layer: "rocks", inner: 0.2, outer: 2 } }, grass,
];
const type = { ...normalizeFoliageTypeParams({ randomYaw: true }), footprint: Array(16).fill(0.4) };

function compile(reaches: RiverReach[], profile = layers, brushMask: readonly LakeBrushLayer[] = []) {
  const { spans, problems } = resolveRiverReaches(set, reaches);
  assert.deepEqual(problems, []);
  const result = riverEcosystemRules("brook", { ...ecosystem, reaches, brushMask }, profile, spans);
  return resolveLakeEcosystemAround(structuredClone(result.rules), () => type).rules;
}

function grow(rules: ReturnType<typeof compile>, maxInstances = 4096, land = surface) {
  return rules.flatMap(({ rule, layer }) => {
    const rows: { layer: string; owner: number; x: number; z: number; matrix: string }[] = [];
    for (let cellX = 0; cellX < 6; cellX++) for (let cellZ = 0; cellZ < 2; cellZ++) {
      const { matrices, count } = generateFoliageCell(rule, type, land, { cellX, cellZ, cellSize: 16, keepFraction: 1, maxInstances });
      for (let i = 0; i < count; i++) {
        const m = matrices.subarray(i * 16, i * 16 + 16);
        rows.push({ layer, owner: rule.water!.reach?.own ?? -1, x: m[12]!, z: m[14]!, matrix: layer + "/" + m.join(",") });
      }
    }
    return rows;
  });
}
const matrices = (rows: ReturnType<typeof grow>) => rows.map(row => row.matrix).sort();

test("a neutral reach partitions every transform, including packed, clear, around and attached layers", () => {
  const base = grow(compile([])), rules = compile([reach]), split = grow(rules);
  assert.equal(new Set(rules.map(r => r.id)).size, 2 * layers.length);
  for (const { id } of layers) for (const owner of [-1, 0]) {
    assert.ok(split.some(row => row.layer === id && row.owner === owner), id);
  }
  assert.deepEqual(matrices(split), matrices(base));
  assert.deepEqual(matrices(grow(rules, 3)), matrices(grow(compile([]), 3)), "one cap across the border");
  for (const { rule } of rules) {
    if (rule.attached) assert.equal(rule.attached.length, 2);
    if (rule.water!.reach!.own === 0) {
      const empty = generateFoliageCell(rule, type, { ...surface, heightAt: () => assert.fail("outside reach") },
        { cellX: 0, cellZ: 0, cellSize: 8, keepFraction: 1 });
      assert.equal(empty.count, 0);
    }
  }
});

test("density and variation change the reach locally, keeping distant transforms and multiplying both controls", () => {
  const outside = ({ x }: { x: number }) => x < 16 || x > 80;
  const base = grow(compile([]));
  const inside = (rows: typeof base) => matrices(rows.filter(row => row.layer === "grass" && row.owner === 0));
  const original = inside(grow(compile([reach])));
  for (const [gain, variation] of [[0, 0], [0.5, 0], [2, 0], [1, 7]] as const) {
    const rules = compile([{ ...reach, density: { bankPlants: gain }, variation }]);
    const rows = grow(rules);
    assert.deepEqual(matrices(rows.filter(outside)), matrices(base.filter(outside)));
    const local = inside(rows);
    assert.equal(rules.find(r => r.layer === "grass" && r.rule.water!.reach!.own === 0)?.rule.density ?? 0, gain);
    if (!gain) assert.equal(rows.filter(row => row.owner === 0).length, 0);
    else if (variation) assert.notDeepEqual(local, original);
    else assert.ok(gain < 1 ? local.length < original.length : local.length > original.length);
  }
});

test("a brush crossing a reach boundary only changes eligible cells of its layer and feeds dependent anchors", () => {
  const cells = new Set<string>();
  lakeBrushDab(cells, 32, line(32), 14);
  const inside = ({ layer, x, z }: { layer: string; x: number; z: number }) =>
    layer === "grass" && cells.has(`${Math.floor(x / 2)},${Math.floor(z / 2)}`);
  const base = grow(compile([reach]));
  const erased = grow(compile([reach], layers, editLakeBrushMask([], "grass", "erase", cells)));
  const paint = editLakeBrushMask([], "grass", "paint", cells);
  const painted = grow(compile([reach], layers, paint));
  assert.deepEqual(matrices(erased), matrices(base.filter(row => !inside(row))));
  assert.deepEqual(matrices(painted.filter(row => !inside(row))), matrices(erased));
  for (const owner of [-1, 0]) {
    const count = (rows: typeof base) => rows.filter(row => inside(row) && row.owner === owner).length;
    assert.ok(count(painted) > count(base) && count(base) > 0);
  }
  // Matrix translations are Float32. Rehashing them can cross a millimetre rounding boundary.
  assert.deepEqual(matrices(painted), matrices(grow(compile([], layers, paint))));
  const owners = new Map(painted.filter(inside).map(row => [[row.x, row.z].join(), row.owner]));
  for (const row of base.filter(inside)) assert.equal(owners.get([row.x, row.z].join()), row.owner);
  for (const row of painted.filter(inside)) {
    const sample = sampleRiverSet(set, row.x, row.z)!;
    assert.ok(sample.distance > -6.25 && sample.distance < 1.25);
  }
  const anchors = compile([reach], layers, editLakeBrushMask([], "tree", "erase", cells));
  for (const { rule } of anchors.filter(r => r.layer === "roots")) {
    assert.ok(rule.attached?.some(a => a.rule.lakeMask?.erase));
  }
  const blocked = grow(compile([reach], [grass], editLakeBrushMask([], "grass", "paint", cells)), 4096,
    { ...surface, blockedAt: () => true });
  assert.equal(blocked.length, 0);
});

test("a stand still supplies cross-border anchors when its named species is absent locally", () => {
  const rules = compile([{ ...reach, density: { bankTrees: 0 }, variation: 2 }], [
    { ...tree, category: "bankTrees" }, { ...tree, id: "willow" },
    { ...grass, around: { layer: "tree", inner: 0.4, outer: 3 } },
  ]);
  const grassRules = rules.filter(r => r.layer === "grass");
  assert.equal(grassRules.length, 2);
  for (const { rule } of grassRules) {
    assert.deepEqual(rule.around?.anchors.map(a => a.rule.water!.reach!.own), [-1, -1, 0]);
    assert.deepEqual(rule.clear?.map(a => a.rule.water!.reach!.own), [-1, -1, 0]);
  }
});

test("the downstream banks follow both turns of the S", () => {
  const both = { ...reach, from: point(-12), to: point(108) };
  const rules = compile([{ ...both, side: "left" }, { ...both, id: "right", side: "right" }], [grass]);
  const rows = grow(rules);
  assert.deepEqual(matrices(rows), matrices(grow(compile([], [grass]))));
  for (const row of rows) assert.equal(row.owner, row.z > line(row.x) ? 1 : 0);
  for (const owner of [0, 1]) for (const turn of [0, 1]) {
    assert.ok(rows.some(row => row.owner === owner && Math.floor(row.x / 48) === turn));
  }
});

test("adjacent reaches partition a shared blend, later overlaps win and the upper bound is open", () => {
  const reaches = [{ ...reach, to: point(48) }, { ...reach, id: "next", from: point(48) }];
  const rules = compile(reaches, [grass]);
  const seen = new Set<number>();
  for (let i = -40; i <= 40; i++) {
    const x = 48 + i / 10, z = line(x) + 5;
    const sample = surface.water!("brook", x, z, true)!;
    const owners = rules.filter(({ rule }) => foliageWaterMask(rule.water!, sample, bed(x, z)) > 0);
    assert.equal(owners.length, 1);
    seen.add(owners[0]!.rule.water!.reach!.own);
  }
  assert.deepEqual(seen, new Set([0, 1]));
  const { spans } = resolveRiverReaches(set, [...reaches, { ...reach, id: "last", side: "right" }]);
  const end = sampleRiverSet(set, 48, 16)!;
  assert.equal(riverReachOwner({ spans, blend: 0 }, { ...end, lateral: -1 }), 1);
  assert.equal(riverReachOwner({ spans, blend: 0 }, { ...end, lateral: 0 }), 2);
});

test("world ends survive splits, shortening within 16 m and reversal, never a lost or unrelated chain", () => {
  const straight = (xs: number[], z = 0) => habitat(xs, () => z, () => -1);
  const saved: RiverReach = { ...reach, from: { x: 8, z: 0 }, to: { x: 80, z: 0 }, side: "right" };
  const original = structuredClone(saved);
  const resolve = (xs: number[], z = 0) => resolveRiverReaches(straight(xs, z), [saved]);
  const initial = resolve([0, 96]);
  assert.deepEqual(resolve([0, 30, 60, 96]), initial);
  assert.deepEqual(initial, structuredClone(initial));
  assert.equal(resolve([0, 64]).spans[0]?.to, 64);
  const reversed = resolve([96, 0]).spans[0]!;
  assert.deepEqual([reversed.from, reversed.to, reversed.side], [16, 88, -1]);
  assert.deepEqual(reversed.bounds, initial.spans[0]!.bounds);
  const broken = straight([0, 96]);
  const patch = broken.patches.get("2_0")!;
  patch.chain[16] = 1;
  const different = resolveRiverReaches(broken, [saved]);
  patch.chain[16] = 0xffff;
  const missing = resolveRiverReaches(broken, [saved]);
  const short = resolveRiverReaches(broken, [{ ...saved, to: { x: 8.5, z: 0 } }]);
  for (const result of [resolve([0, 63]), resolve([0, 96], 60), different, missing, short]) {
    assert.deepEqual(result.spans, []);
    assert.deepEqual(result.problems.map(p => p.id), [saved.id]);
  }
  assert.deepEqual(saved, original);
});
