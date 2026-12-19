import assert from "node:assert/strict";
import { test } from "vitest";
import { resolveLakeEcosystemAround, type LakeEcosystemRule } from "../water/ecosystem/lakeEcosystemRules.ts";
import { writeMatrix } from "./foliagePlacement.ts";
import { nearestOnTrunk, restOnEnds } from "./foliageRest.ts";
import { normalizeFoliageTypeParams } from "./foliageTypeParams.ts";
import { generateFoliageCell, type FoliageRuleParams, type FoliageSurface } from "./proceduralFoliage.ts";

// The thin end's underside is 12 cm higher in the model, as a tapering trunk's is.
const contacts = [-2.4, -0.06, 0.1, 2.5, 0.06, -0.2, 0.3];
const at = (heightAt: (x: number, z: number) => number | null) => ({ heightAt });

function contactPoints(rest: NonNullable<ReturnType<typeof restOnEnds>>, x: number, z: number, yaw: number, scale: number) {
  const m = new Float32Array(16);
  writeMatrix(m, 0, x, rest.y, z, rest.normal, true, yaw, scale, 0);
  return [0, 3].map((i) => [0, 1, 2].map((axis) =>
    m[axis]! * contacts[i]! + m[4 + axis]! * contacts[i + 1]! + m[8 + axis]! * contacts[i + 2]! + m[12 + axis]!));
}

test("both contacts touch the ground on a bank that flattens out, at any turn and scale", () => {
  // A World Builder bank: 0.38, 0.63, 0.75 and 0.8 m up over four metres, then flat.
  const bank = (x: number, _z: number) => 0.8 * (1 - Math.max(0, 1 - Math.max(0, x) / 4) ** 2);
  for (const yaw of [0, 0.7, 2.1, -1.9]) for (const scale of [0.85, 1.15]) {
    const rest = restOnEnds(contacts, at(bank), 1.2, 3, yaw, scale)!;
    for (const [x, y, z] of contactPoints(rest, 1.2, 3, yaw, scale)) {
      // The end sits on the lower side across its width, never above the ground.
      assert.ok(y! <= bank(x!, z!) + 1e-3 && y! > bank(x!, z!) - 0.08, `${y} over ${bank(x!, z!)}`);
      const [tx, tz] = nearestOnTrunk(rest.trunk, x!, z!);
      assert.ok(Math.hypot(tx - x!, tz - z!) < 5e-3);
    }
    assert.ok(Math.abs(Math.hypot(...rest.normal) - 1) < 1e-9);
  }
});

test("a trunk may bridge a hollow, but not a hump, a cliff or missing ground", () => {
  const across = (middle: number) => restOnEnds(contacts, at((x) => Math.abs(x) < 1.6 ? middle : 0), 0, 0, 0, 1);
  assert.ok(across(-1.5));
  assert.ok(across(0.2));
  assert.equal(across(0.6), null);
  assert.equal(restOnEnds(contacts, at((x) => x > 0 ? 4 : 0), 0, 0, 0, 1), null);
  assert.equal(restOnEnds(contacts, at((x) => x > 2 ? null : 0), 0, 0, 0, 1), null);
});

const flat: FoliageSurface = {
  heightAt: () => 0, normalAt: () => [0, 1, 0], layerWeightAt: () => null,
  bounds: { minX: -200, maxX: 200, minZ: -200, maxZ: 200 },
  water: () => ({ level: 0, distance: 0, shelter: 0, flowX: 1, flowZ: 0 }),
};
const trunkType = { ...normalizeFoliageTypeParams({ randomYaw: true }), contacts };
const stem = normalizeFoliageTypeParams({});
const rule = (layer: string, more: Partial<FoliageRuleParams>, extra: Partial<LakeEcosystemRule> = {}): LakeEcosystemRule => ({
  id: layer, layer, category: "", zone: "bank", foliageType: layer,
  rule: { layerId: "", minWeight: 0, density: 4, seed: layer.length, water: { body: "brook" }, ...more }, ...extra,
});
const logs = rule("log", { restOnEnds: true, cluster: { spacing: 14, radius: 2, centre: true } }, { keepClear: true });
const grow = (r: FoliageRuleParams, type = stem) => {
  const { count, matrices } = generateFoliageCell(r, type, flat, { cellX: 0, cellZ: 0, cellSize: 40, keepFraction: 1, maxInstances: 20_000 });
  return Array.from({ length: count }, (_, i) => matrices.subarray(i * 16, i * 16 + 16));
};
const resolve = (rules: LakeEcosystemRule[]) =>
  resolveLakeEcosystemAround(rules, (type) => type === "log" ? trunkType : stem).rules;
/** In the space of the log's matrix, over its contacts. */
const insideLog = (log: Float32Array, p: Float32Array, pad = 0) => {
  const dx = p[12]! - log[12]!, dz = p[14]! - log[14]!;
  const world = (i: number): [number, number] => [0, 2].map((axis) => log[axis]! * contacts[i]! + log[8 + axis]! * contacts[i + 2]!) as [number, number];
  const [[ax, az], [bx, bz]] = [world(0), world(3)];
  const [tx, tz] = nearestOnTrunk({ ax, az, bx, bz, radius: 0 }, dx, dz);
  return Math.hypot(dx - tx, dz - tz) < 0.3 + pad;
};

test("layers written after a Keep Clear trunk stay out of it across its whole length; earlier ones do not move", () => {
  const [before, log, fern] = resolve([rule("moss", {}), logs, rule("fern", {})]);
  const trunks = grow(log!.rule, trunkType);
  assert.ok(trunks.length >= 4);
  const all = grow(rule("fern", {}).rule), kept = grow(fern!.rule);
  assert.deepEqual(kept, all.filter((p) => !trunks.some((t) => insideLog(t, p))));
  assert.ok(kept.length < all.length);
  assert.equal(before!.rule.clear, undefined);
  assert.equal(log!.rule.clear, undefined);
});

test("a one-sided reach gathers only where the current leaves or meets the trunk", () => {
  for (const [side, sign] of [["downstream", 1], ["upstream", -1]] as const) {
    const [log, drift] = resolve([logs, rule("drift", { density: 20 }, { around: { layer: "log", inner: 0, outer: 1.5, side } })]);
    const trunks = grow({ ...log!.rule }, trunkType), placed = grow(drift!.rule);
    assert.ok(placed.length > 20);
    // Trunks near the border lie partly in the next cell.
    for (const p of placed.filter((m) => m[12]! > 6 && m[12]! < 34 && m[14]! > 6 && m[14]! < 34)) {
      const near = trunks.find((t) => insideLog(t, p, 1.5))!;
      assert.ok(near && !insideLog(near, p, -0.001));
      const along = [0, 2].map((axis) => near[axis]! * (contacts[3]! - contacts[0]!) + near[8 + axis]! * (contacts[5]! - contacts[2]!));
      const start = near[12]! + near[0]! * contacts[0]! + near[8]! * contacts[2]!;
      const startZ = near[14]! + near[2]! * contacts[0]! + near[10]! * contacts[2]!;
      const [tx] = nearestOnTrunk({ ax: start, az: startZ, bx: start + along[0]!, bz: startZ + along[1]!, radius: 0 }, p[12]!, p[14]!);
      assert.ok((p[12]! - tx) * sign > 0);
    }
  }
});
