// PLE-03: one instance per cluster centre, rules round it, and foliage collision.
import assert from "node:assert/strict";
import { test } from "vitest";
import { foliageAnchorEdge, generateFoliageCell, type FoliageRuleParams, type FoliageSurface } from "./proceduralFoliage.ts";
import type { FoliageTypeParams } from "./foliageTypeParams.ts";
import { FoliageCollision, foliageInstanceHull } from "./foliageCollision.ts";
import { resolveLakeEcosystemAround, type LakeEcosystemRule } from "../water/ecosystem/lakeEcosystemRules.ts";
import type { ColliderPrimitive } from "../physics/colliderTypes.ts";

const flat: FoliageSurface = {
  heightAt: () => 2, normalAt: () => [0, 1, 0], layerWeightAt: () => 1,
  bounds: { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 },
};
const type = (lo: number, hi: number): FoliageTypeParams => ({
  scaleMin: [lo, lo, lo], scaleMax: [hi, hi, hi], randomYaw: true, alignToNormal: false,
  zOffsetMin: 0, zOffsetMax: 0, slopeMin: 0, slopeMax: 90,
});
const anchorRule: FoliageRuleParams = { layerId: "", density: 0.01, minWeight: 0, seed: 91, cluster: { spacing: 12, radius: 4, centre: true } };
const anchorType = type(1.2, 2.4);

function instances(rule: FoliageRuleParams, t: FoliageTypeParams, keepFraction = 1, cells = 4, size = 16) {
  const out: { x: number; z: number; scale: number; yaw: number }[] = [];
  for (let cz = -cells / 2; cz < cells / 2; cz += 1) for (let cx = -cells / 2; cx < cells / 2; cx += 1) {
    const cell = generateFoliageCell(rule, t, flat, { cellX: cx, cellZ: cz, cellSize: size, keepFraction });
    for (let i = 0; i < cell.count; i += 1) {
      const m = cell.matrices.subarray(i * 16, i * 16 + 16);
      out.push({ x: m[12]!, z: m[14]!, scale: Math.hypot(m[0]!, m[1]!, m[2]!), yaw: Math.atan2(m[8]!, m[0]!) });
    }
  }
  return out;
}

test("a centre rule places one instance per cluster, unthinned and the same on every run", () => {
  const all = instances(anchorRule, anchorType);
  assert.ok(all.length > 4);
  assert.deepEqual(instances(anchorRule, anchorType, 0.25), all, "neither distance bands nor quality thin it");
  assert.deepEqual(instances(anchorRule, anchorType), all);
  const cells = new Set(all.map(({ x, z }) => `${Math.floor(x / 12)},${Math.floor(z / 12)}`));
  assert.equal(cells.size, all.length, "one per cluster cell");
  for (const { scale } of all) assert.ok(scale >= 1.2 - 1e-5 && scale <= 2.4 + 1e-5);
  assert.notDeepEqual(instances({ ...anchorRule, seed: 92 }, anchorType), all);
});

test("a rule round the anchors never grows inside one and, with a reach, not past it (across cell edges)", () => {
  // The anchors of a wider area: a satellite on the edge may grow round one outside its cells.
  const anchors = instances(anchorRule, anchorType, 1, 8);
  const satellite = (outer: number): FoliageRuleParams => ({
    layerId: "", density: 2, minWeight: 0, seed: 7, around: { anchors: [{ rule: anchorRule, type: anchorType }], inner: 1, outer },
  });
  const ring = instances(satellite(3), type(0.2, 0.4));
  const keepOut = instances(satellite(0), type(0.2, 0.4));
  assert.ok(ring.length > 50 && keepOut.length > ring.length);
  for (const rock of [ring, keepOut]) for (const p of rock) {
    for (const a of anchors) assert.ok(Math.hypot(p.x - a.x, p.z - a.z) >= a.scale * 1 - 1e-4, "inside an anchor");
  }
  for (const p of ring) assert.ok(anchors.some((a) => Math.hypot(p.x - a.x, p.z - a.z) < a.scale * 3), "past every anchor's reach");
});

test("a centre rule keeps out of another centre rule's anchors, and rules round it see the same instances", () => {
  const anchors = instances(anchorRule, anchorType, 1, 8);
  // Packed shore cobbles round boulders: without `around` some land inside a boulder.
  const cobbles: FoliageRuleParams = { layerId: "", density: 1, minWeight: 0, seed: 33, cluster: { spacing: 6, radius: 3, centre: true, packing: 0.5 } };
  const cobbleType = type(0.1, 0.2);
  const inside = (p: { x: number; z: number }) => anchors.some((a) => Math.hypot(p.x - a.x, p.z - a.z) < a.scale * 0.5);
  const free = instances(cobbles, cobbleType);
  assert.ok(free.some(inside), "the fixture puts cobbles inside a boulder");
  const kept = { ...cobbles, around: { anchors: [{ rule: anchorRule, type: anchorType }], inner: 0.5, outer: 4 } };
  const placed = instances(kept, cobbleType);
  assert.ok(placed.length > 100 && placed.length < free.length);
  assert.ok(!placed.some(inside), "a cobble inside a boulder");
  const keyOf = (p: { x: number; z: number }) => `${p.x.toFixed(4)},${p.z.toFixed(4)}`;
  const freeKeys = new Set(free.map(keyOf));
  assert.ok(placed.every((p) => freeKeys.has(keyOf(p))), "keeping out only removes cobbles");
  // Gravel round the kept cobbles never grows round a cobble that was kept out.
  const gravel = instances({ layerId: "", density: 3, minWeight: 0, seed: 8, around: { anchors: [{ rule: kept, type: cobbleType }], inner: 0, outer: 3 } }, type(0.1, 0.1));
  assert.ok(gravel.length > 50);
  for (const g of gravel) assert.ok(placed.some((c) => Math.hypot(g.x - c.x, g.z - c.z) < c.scale * 3 + 1e-4), "gravel round a removed cobble");
});

test("a rule round a missing or not one-per-cluster layer is dropped; one that only keeps out stays", () => {
  const rule = (layer: string, extra: Partial<FoliageRuleParams> = {}, around?: LakeEcosystemRule["around"]): LakeEcosystemRule => ({
    id: `lake:a/${layer}`, layer, category: "rocks", zone: "shore", foliageType: `t-${layer}`, rule: { layerId: "", density: 1, minWeight: 0, seed: 1, ...extra }, ...(around ? { around } : {}),
  });
  const { rules, skipped } = resolveLakeEcosystemAround([
    rule("boulder", { cluster: { spacing: 10, radius: 3, centre: true } }),
    rule("plain"),
    rule("stones", {}, { layer: "boulder", inner: 1, outer: 3 }),
    rule("moss", {}, { layer: "plain", inner: 1, outer: 3 }),
    rule("sedge", {}, { layer: "gone", inner: 1, outer: 0 }),
  ], () => anchorType);
  assert.deepEqual(rules.map((one) => one.layer), ["boulder", "plain", "stones", "sedge"]);
  assert.deepEqual(skipped.map((one) => one.layer), ["moss"]);
  assert.equal(rules[3]!.rule.around, undefined);
  assert.equal(rules[2]!.rule.around?.anchors[0]!.rule.seed, 1);
});

test("a layer round a One per Cluster layer that keeps out of another grows round the kept instances", () => {
  const rule = (layer: string, extra: Partial<FoliageRuleParams> = {}, around?: LakeEcosystemRule["around"]): LakeEcosystemRule => ({
    id: `lake:a/${layer}`, layer, category: "rocks", zone: "shore", foliageType: `t-${layer}`, rule: { layerId: "", density: 1, minWeight: 0, seed: layer.length, ...extra }, ...(around ? { around } : {}),
  });
  const { rules, skipped } = resolveLakeEcosystemAround([
    rule("gravel", {}, { layer: "cobble", inner: 0, outer: 1 }),
    rule("boulder", { cluster: { spacing: 10, radius: 3, centre: true } }),
    rule("cobble", { cluster: { spacing: 6, radius: 3, centre: true, packing: 0.4 } }, { layer: "boulder", inner: 0.3, outer: 2 }),
    rule("lonely", { cluster: { spacing: 6, radius: 3, centre: true } }, { layer: "gone", inner: 0.3, outer: 2 }),
  ], () => anchorType);
  assert.deepEqual(rules.map((one) => one.layer), ["gravel", "boulder", "cobble", "lonely"], "order kept; a centre without its anchor stays");
  assert.deepEqual(skipped, []);
  const cobble = rules[2]!.rule.around!;
  assert.equal(cobble.outer, 0, "a centre only keeps out");
  assert.equal(cobble.anchors[0]!.rule.around, undefined);
  assert.equal(rules[0]!.rule.around!.anchors[0]!.rule, rules[2]!.rule, "gravel grows round the resolved cobbles");
  assert.equal(rules[3]!.rule.around, undefined);
});

test("foliage collision bakes the instance's turn and scale into the hull and follows the focus", () => {
  // Yaw 90° (x → -z), scale 2, at (10, 1, 20).
  const matrix = [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 0, 10, 1, 20, 1];
  const hull = [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, 0, 1];
  const body = foliageInstanceHull(matrix, 0, hull)!;
  assert.deepEqual(body.position, [10, 1, 20]);
  assert.deepEqual(body.primitive.points![0], [0, 0, -2]);
  assert.deepEqual(body.primitive.points![3], [2, 0, 0]);

  const added = new Map<string, ColliderPrimitive>();
  const collision = new FoliageCollision({
    source: { add: (id, _actor, _component, _position, primitive) => { added.set(id, primitive); }, remove: (ids) => { for (const id of ids) added.delete(id); }, ray: () => null },
    hulls: (typeId) => (typeId === "rock" ? [hull] : []), radius: 30,
  });
  const two = new Float32Array(32);
  two.set(matrix, 0); two.set(matrix, 16); two[28] = 100;
  collision.update([[0, 0]]);
  collision.set("lake" as never, "ring:a:0_0", "rock", two, 2);
  collision.set("lake" as never, "ring:a:0_0", "grass", two, 2);
  assert.equal(collision.bodies, 2, "a cell within reach registers every rock, no grass");
  collision.update([[500, 500]]);
  assert.equal(added.size, 0, "far from the focus the cell lets its bodies go");
  collision.update([[10, 20]]);
  assert.equal(added.size, 2);
  collision.remove("ring:a:0_0");
  assert.equal(added.size, 0);
});

test("foliage collision registers baked triangle surfaces with their material", () => {
  const added: unknown[] = [];
  const triangles = [{ points: [1, 0, 0, 1, -2, 0, 1, 0, 1], indices: [0, 1, 2] }];
  const collision = new FoliageCollision({
    source: { add: (_id, _actor, _component, position, primitive, material) => {
      added.push([position, primitive.vertices, primitive.indices, material]);
    }, remove: () => {}, ray: () => null },
    hulls: () => [],
    surface: typeId => typeId === "cliff" ? { triangles, physicalMaterial: "stone" } : undefined,
  });
  const matrix = [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 0, 10, 1, 20, 1];
  collision.update([[10, 20]]);
  assert.equal(collision.collides("cliff"), true);
  collision.set("terrain" as never, "ring:0", "cliff", matrix, 1);
  assert.deepEqual(added, [[[10, 1, 20], [[0, 0, -2], [0, -4, -2], [2, 0, -2]], [0, 1, 2], "stone"]]);
  collision.dispose();
});

test("a stand's one-per-cluster members deal its clusters, and a rule round the stand keeps out of all of them", () => {
  const member = (from: number, to: number): FoliageRuleParams => ({ ...anchorRule, stand: { from, to, patch: 0 } });
  const a = instances(member(0, 0.4), anchorType, 1, 8), b = instances(member(0.4, 1), anchorType, 1, 8);
  const whole = instances(anchorRule, anchorType, 1, 8);
  assert.ok(a.length > 0 && b.length > 0);
  const key = ({ x, z }: { x: number; z: number }) => `${x},${z}`;
  assert.deepEqual([...a, ...b].map(key).sort(), whole.map(key).sort(), "one rock per cluster, its member by the cluster");
  const around = instances({
    layerId: "", density: 2, minWeight: 0, seed: 7,
    around: { anchors: [{ rule: member(0, 0.4), type: anchorType }, { rule: member(0.4, 1), type: anchorType }], inner: 1, outer: 0 },
  }, type(0.2, 0.4));
  for (const p of around) for (const rock of whole) assert.ok(Math.hypot(p.x - rock.x, p.z - rock.z) >= rock.scale - 1e-4);
});

test("a rule round anchors with a base outline keeps out of the outline as each instance turns it", () => {
  // A long lobe toward model +X (2 m), 0.5 m elsewhere.
  const footprint = Array.from({ length: 16 }, (_, k) => (k === 0 ? 2 : k === 1 || k === 15 ? 1.25 : 0.5));
  const lobed = { ...anchorType, footprint };
  const rule: FoliageRuleParams = { ...anchorRule, seed: 93 };
  const cell = generateFoliageCell(rule, lobed, flat, { cellX: -2, cellZ: -2, cellSize: 64, keepFraction: 1 });
  assert.ok(cell.count > 3);
  for (let i = 0; i < cell.count; i += 1) {
    const m = cell.matrices.subarray(i * 16, i * 16 + 16);
    const scale = Math.hypot(m[0]!, m[1]!, m[2]!);
    const yaw = Math.atan2(m[8]!, m[0]!);
    // The lobe's tip in the world: model (2, 0, 0) through the instance's matrix.
    const tip = [m[12]! + 2 * m[0]!, m[14]! + 2 * m[2]!] as const;
    const anchor = { x: m[12]!, z: m[14]!, yaw, scale, footprint };
    assert.ok(Math.abs(foliageAnchorEdge(anchor, tip[0], tip[1]) - 2 * scale) < 1e-3, "the outline turns with the instance");
  }
  const around = instances({
    layerId: "", density: 3, minWeight: 0, seed: 7, around: { anchors: [{ rule, type: lobed }], inner: 0.05, outer: 0 },
  }, type(0.2, 0.4));
  const rocks = instances(rule, lobed, 1, 8);
  for (const p of around) {
    for (const r of rocks) {
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      const edge = foliageAnchorEdge({ ...r, footprint }, p.x, p.z);
      assert.ok(d >= edge + 0.05 * r.scale - 1e-4, "inside a rock's turned outline");
    }
  }
});

test("a packed centre rule fills its clusters with rock groups: the same slots across cell edges, larger in the middle", () => {
  const group: FoliageRuleParams = { layerId: "", density: 1, minWeight: 0, seed: 17, cluster: { spacing: 40, radius: 12, centre: true, packing: 3 } };
  const small = instances(group, anchorType, 1, 8, 16), large = instances(group, anchorType, 1, 2, 64);
  const key = (p: { x: number; z: number; scale: number }) => `${p.x.toFixed(4)},${p.z.toFixed(4)},${p.scale.toFixed(4)}`;
  assert.deepEqual(small.map(key).sort(), large.map(key).sort(), "cell size changes nothing");
  assert.ok(small.length > 20, `${small.length} rocks`);
  assert.deepEqual(instances(group, anchorType, 0.25, 8, 16), small, "neither distance nor quality thins a group");
  // Rocks stand in groups: most have a neighbour within two sub-grid steps.
  const crowded = small.filter((p) => small.some((q) => q !== p && Math.hypot(p.x - q.x, p.z - q.z) < 6));
  assert.ok(crowded.length > 0.9 * small.length);
  // Irili ufaklı: the scales spread over most of the type's range.
  const scales = small.map((p) => p.scale);
  assert.ok(Math.max(...scales) - Math.min(...scales) > 0.6 * (2.4 - 1.2));
});

test("an instance with a base outline is seated on its lowest rim and sinks by its type's sink", () => {
  const slope: FoliageSurface = { ...flat, heightAt: (x) => 2 + 0.3 * x, normalAt: () => [0, 1, 0] };
  const rock: FoliageTypeParams = { ...type(1, 1), randomYaw: false, footprint: Array(16).fill(1) };
  const rule: FoliageRuleParams = { layerId: "", density: 1, minWeight: 0, seed: 5, cluster: { spacing: 10, radius: 3, centre: true } };
  const cell = generateFoliageCell(rule, rock, slope, { cellX: 0, cellZ: 0, cellSize: 10, keepFraction: 1 });
  assert.ok(cell.count > 0);
  const x = cell.matrices[12]!, y = cell.matrices[13]!;
  // Upright on a 0.3 slope: the downhill rim is 1 m away, so the base drops 0.3 m below the centre's ground.
  assert.ok(Math.abs(y - (2 + 0.3 * x - 0.3)) < 1e-4, `${y}`);
  const sunk = generateFoliageCell(rule, { ...rock, sink: 0.5 }, slope, { cellX: 0, cellZ: 0, cellSize: 10, keepFraction: 1 });
  const drop = y - sunk.matrices[13]!;
  assert.ok(drop >= 0 && drop <= 0.5 + 1e-6);
});
