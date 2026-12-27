import assert from "node:assert/strict";
import { test } from "vitest";
import { decomposeMat4 } from "../../math/affine.ts";
import { LocalFoliageCellGenerator } from "../../foliage/foliageCellGenerator.ts";
import { foliageObstacleQuery } from "../../foliage/foliageObstacles.ts";
import { FoliageRing } from "../../foliage/foliageRingHost.ts";
import { createFlatTerrainTile } from "../../terrain/terrainTypes.ts";
import type { RiverLock } from "./riverLocks.ts";
import { normalizeFoliageTypeParams } from "../../foliage/foliageTypeParams.ts";
import { foliageWaterMask, generateFoliageCell } from "../../foliage/proceduralFoliage.ts";
import { TerrainTileMap } from "../../terrain/terrainHeightQuery.ts";
import { editLakeBrushMask, lakeBrushDab, type LakeBrushLayer } from "./lakeBrushMask.ts";
import { resolveLakeEcosystemAround } from "./lakeEcosystemRules.ts";
import { riverEcosystemRules } from "./riverEcosystemRules.ts";
import { sampleRiverSet } from "./riverHabitatSet.ts";
import { resolveRiverReaches, riverReachOwner, type RiverReach } from "./riverReaches.ts";
import { bed, ecosystem, grass, habitat, landOf, layers, line, origin, point, reach, set, surface, tree, type } from "./riverTestFixture.ts";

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

function withLocks(locks: RiverLock[], reaches: RiverReach[], options: {
  brushMask?: readonly LakeBrushLayer[]; seed?: number; density?: { bankPlants: number };
  layerDensity?: { layer: string; multiplier: number }[];
} = {}, water = set, missing = false, profile = layers) {
  const { spans } = resolveRiverReaches(water, reaches);
  const typeOf = (id: string) => missing && id === "lost" ? null : type;
  const result = riverEcosystemRules("brook", { ...ecosystem, ...options, reaches, locks }, profile, spans, undefined, { water, typeOf });
  const rules = resolveLakeEcosystemAround(structuredClone(result.rules), typeOf).rules;
  return { rules, problems: "lockProblems" in result ? result.lockProblems : [] };
}

const values = (row: ReturnType<typeof grow>[number]) => row.matrix.split("/")[1]!.split(",").map(Number);
function lockOf(row: ReturnType<typeof grow>[number]): RiverLock {
  const { p, r, s } = decomposeMat4(values(row));
  return { id: "one", layer: row.layer, foliageType: "grass", position: p, rotation: r, scale: s, ground: bed(row.x, row.z) };
}

test("locking a scatter, stand centre or attachment preserves the planting and survives a new pattern", () => {
  for (const reaches of [[], [reach]]) {
    const base = grow(compile(reaches));
    for (const layer of ["grass", "tree", "roots", "rocks"]) {
      const chosen = base.find(row => row.layer === layer && row.owner === reaches.length - 1 && row.x > 32 && row.x < 64)!;
      const { x, z } = chosen, lock = lockOf(chosen), original = values(chosen);
      const check = (rows: typeof base) => {
        const here = rows.filter(r => r.x === x && r.z === z && r.layer === layer);
        assert.equal(here.length, 1, layer);
        values(here[0]!).forEach((v, i) => assert.ok(Math.abs(v - original[i]!) < 1e-5));
      };
      const next = grow(withLocks([lock], reaches).rules);
      check(next);
      const keep = (r: typeof chosen) => r.x === x && r.z === z ? r.layer !== layer : Math.hypot(x - r.x, z - r.z) > 0.4 * lock.scale[0];
      assert.deepEqual(matrices(next.filter(r => !(r.x === x && r.z === z && r.layer === layer))), matrices(base.filter(keep)));
      const cells = new Set<string>();
      lakeBrushDab(cells, x, z, 4);
      check(grow(withLocks([lock], reaches, { brushMask: editLakeBrushMask([], layer, "erase", cells) }).rules));
      check(grow(withLocks([lock], reaches.map(r => ({ ...r, variation: 8 })), { seed: 45 }).rules));
      const only = grow(withLocks([lock], reaches, { density: { bankPlants: 0 } }).rules);
      assert.equal(only.length, 1);
      check(only);
      check(grow(withLocks([lock], reaches, {}, set, false, []).rules));
      if (layer === "tree") {
        const roots = grow(withLocks([lock], reaches, { layerDensity: [{ layer, multiplier: 0 }] }).rules);
        assert.equal(roots.filter(r => r.x === x && r.z === z && r.layer === "roots").length, 1);
      }
    }
  }
});

test("inactive locks neither draw nor block, recover without rewriting data, and follow ground changes", () => {
  const row = grow(compile([])).find(r => r.layer === "tree")!;
  const lock = { ...lockOf(row), foliageType: "lost" }, saved = structuredClone(lock);
  const cells = new Set<string>();
  lakeBrushDab(cells, row.x, row.z, 3);
  const brushMask = editLakeBrushMask([], "", "exclude", cells);
  for (const [result, reason] of [
    [withLocks([lock], [], { brushMask }), "excluded"],
    [withLocks([lock], [], {}, { ...set, patches: new Map() }), "outside habitat"],
    [withLocks([lock], [], {}, set, true), "missing foliage type"],
    [withLocks([lock, lock], []), "missing or duplicate lock id"],
  ] as const) {
    assert.deepEqual(result.problems[0], { id: lock.id, reason });
    assert.deepEqual(result.rules, compile([], layers, reason === "excluded" ? brushMask : []));
  }
  const back = withLocks([lock], [], { density: { bankPlants: 0 } });
  assert.deepEqual(back.problems, []);
  const rows = grow(back.rules, 4096, { ...surface, heightAt: (x, z) => bed(x, z) + 3, blockedAt: () => true });
  assert.equal(rows.length, 1);
  assert.equal(values(rows[0]!)[13], Math.fround(lock.position[1] + 3));
  assert.deepEqual(lock, saved);
});

test("a grass lock replaces only its own slot and regrows just its ring cell on lock and unlock", async () => {
  const generator = new LocalFoliageCellGenerator(), tiles = new TerrainTileMap();
  const def = { origin, spacing: 1, tileQuads: 128, tilesX: 1, tilesZ: 1, layers: [] };
  tiles.set(createFlatTerrainTile(def, 0, 0));
  generator.setWater("brook", set);
  const terrain = { id: "land", def, tiles, existingTiles: null };
  const stem = normalizeFoliageTypeParams({});
  const source = (locks: RiverLock[]) => {
    const compiled = riverEcosystemRules("brook", { ...ecosystem, locks }, [grass], [], undefined, { water: set, typeOf: () => stem });
    return compiled.rules.map(({ id, rule }) => ({
      id, rule, type: stem, typeId: "grass", terrain, cullStart: 90, cullEnd: 120,
      ...(rule.fixed ? { area: { minX: 32, maxX: 64, minZ: 0, maxZ: 32 } } : {}),
    }));
  };
  const cells = new Map<string, Float32Array>(), changed: string[] = [];
  const ring = new FoliageRing({ generator, rules: source([]), sink: {
    set(owner, _, data, count) { changed.push(owner); cells.set(owner, data); return count; },
    remove(owner) { cells.delete(owner); },
  } });
  const fill = () => ring.prepare([48, 16], 1, 1);
  await fill();
  const owner = "ring:river:brook/grass:1_0", before = cells.get(owner)!;
  assert.ok(before.length > 16 && changed.length > 2);
  const { p, r, s } = decomposeMat4(Array.from(before.slice(0, 16)));
  changed.length = 0;
  ring.setRules(source([{ id: "a", layer: "grass", foliageType: "grass", ground: 0, position: p, rotation: r, scale: s }]));
  await fill();
  assert.deepEqual(changed.sort(), ["ring:river-lock:brook/a:1_0", owner]);
  assert.deepEqual(cells.get(owner), before.slice(16));
  changed.length = 0;
  ring.setRules(source([]));
  await fill();
  assert.deepEqual(changed, [owner]);
  assert.deepEqual(cells.get(owner), before);
  ring.dispose();
  generator.dispose();
});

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

test("profile edges taper in both directions and nearby stems form patches without a hard boundary", () => {
  const band = { spans: resolveRiverReaches(set, [reach]).spans, blend: 12 };
  const { chain, from, to } = band.spans[0]!;
  for (const [edge, sign] of [[from, 1], [to, -1]] as const) {
    const shares = [];
    let changes = 0;
    for (const offset of [-6, -3, 0, 3, 6]) {
      let count = 0;
      for (let i = 0; i < 4096; i++) {
        const p = { chain, arc: edge + sign * offset, lateral: 2, x: i % 64 - 32, z: Math.floor(i / 64) - 32 };
        const owner = riverReachOwner(band, p);
        if (owner === 0) count++;
        if (!offset && owner !== riverReachOwner(band, { ...p, x: p.x + 0.1 })) changes++;
      }
      shares.push(count / 4096);
    }
    assert.equal(shares[0], 0);
    assert.ok(shares[1]! > 0 && shares[1]! < 0.2);
    assert.ok(Math.abs(shares[2]! - 0.5) < 0.04);
    assert.ok(shares[3]! > 0.8 && shares[3]! < 1);
    assert.equal(shares[4], 1);
    assert.ok(changes > 0 && changes < 0.4 * 4096);
  }
});

test("overlapping profiles preserve shared slots and never interpolate across incompatible habitats", () => {
  const band = (min: number, max: number) => ({ enabled: true, min, max, falloff: 0 });
  const dry = { ...grass, id: "dry", depth: band(-1, -0.25), distance: band(-5, -1) };
  const wet = { ...grass, id: "wet", depth: band(0.12, 0.5), distance: band(0.5, 3), calm: band(0.6, 1) };
  const profiles = new Map([["pool", [grass, wet]]]);
  const reaches = [{ ...reach, profile: "pool" }, { ...reach, id: "bar", from: point(46), to: point(49) }];
  const land = { ...surface, water: (...args: Parameters<NonNullable<typeof surface.water>>) => {
    const sample = surface.water!(...args);
    return sample && { ...sample, calm: args[2] < line(args[1]) ? 1 : 0 };
  } };
  const run = (entries: RiverReach[]) => {
    const { spans } = resolveRiverReaches(set, entries);
    const result = riverEcosystemRules("brook", { ...ecosystem, reaches: entries }, [grass, dry], spans, profiles);
    return grow(result.rules, 4096, land);
  };
  const mix = run(reaches);
  assert.deepEqual(matrices(mix), matrices(run(reaches.map(r => ({ ...r, from: r.to, to: r.from })))));
  assert.deepEqual(matrices(mix.filter(r => r.layer === "grass")), matrices(grow(compile([], [grass]))));
  assert.equal(new Set(mix.map(r => [r.x, r.z].join())).size, mix.length);
  assert.ok(mix.some(r => r.layer === "wet") && mix.some(r => r.layer === "dry" && r.owner === 1));
  for (const { x, z, layer, owner } of mix) {
    if (layer === "grass") continue;
    const sample = land.water("brook", x, z)!;
    if (layer === "wet") assert.ok(owner === 0 && sample.calm === 1 && sample.distance >= 0.5 && bed(x, z) <= -0.12);
    else assert.ok(owner !== 0 && sample.distance <= -1 && bed(x, z) >= 0.25);
  }
});

test("spline edits keep a reach, brush, lock and user footprint together and restore the planting", () => {
  const xs = Array.from({ length: 33 }, (_, i) => i * 4 - 16);
  const split = [...xs.slice(0, 15), 42, ...xs.slice(15)];
  const path = (x: number) => x === 42 ? (line(40) + line(44)) / 2 : line(x);
  const reaches: RiverReach[] = [{ ...reach, side: "right", variation: 2 }];
  const initial = grow(compile(reaches, [grass]));
  const chosen = initial.find(r => r.owner === 0 && r.x > 53 && r.x < 59)!;
  const locks = [lockOf(chosen)];
  const wall = foliageObstacleQuery(new Float32Array([8, 23, 1, 0, 3, 2, 0]));
  const cells = new Set<string>();
  lakeBrushDab(cells, 21, 26, 4);
  const brushMask = editLakeBrushMask([], "grass", "erase", cells);
  const erased = ({ x, z }: typeof chosen) => cells.has(`${Math.floor(x / 2)},${Math.floor(z / 2)}`);
  const saved = structuredClone({ reaches, locks, brushMask });
  const plant = (points: number[], short = false) => {
    const water = habitat(points, path, bed);
    const land = landOf(water);
    const bare = grow(compile([], [grass]), 4096, land);
    assert.ok(bare.some(erased) && bare.some(r => wall(r.x, r.z, 0)));
    const result = withLocks(locks, reaches, { brushMask }, water, false, [grass]);
    const rows = grow(result.rules, 4096, { ...land, blockedAt: (_, x, z, radius) => wall(x, z, radius) });
    assert.ok(rows.length && !rows.some(r => erased(r) || wall(r.x, r.z, 0)));
    const local = rows.filter(r => r.owner === 0);
    assert.equal(local.length > 0, !short);
    assert.ok(local.every(r => r.z > line(r.x) && r.x > 22 && r.x < 74));
    assert.equal(rows.filter(r => r.x === chosen.x && r.z === chosen.z).length, short ? 0 : 1);
    assert.deepEqual(result.problems, short ? [{ id: "one", reason: "outside habitat" }] : []);
    assert.deepEqual(resolveRiverReaches(water, reaches).problems.map(p => p.id), short ? ["middle"] : []);
    assert.deepEqual({ reaches, locks, brushMask }, saved);
    return matrices(rows);
  };
  const before = plant(xs);
  plant(split);
  plant([...split].reverse());
  plant(split.filter(x => x <= 32).reverse(), true);
  assert.deepEqual(plant(xs), before);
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
