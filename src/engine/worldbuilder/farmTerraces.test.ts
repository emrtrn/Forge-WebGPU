import { expect, test } from "vitest";
import { applyTerrainUndoPatches, createTerrainEditWorld } from "../terrain/terrainEdit.ts";
import { terrainHeightAt } from "../terrain/terrainHeightQuery.ts";
import { createTerrainPadPatches, padWeight } from "../terrain/terrainPads.ts";
import { createFlatTerrainTile, tileKey, type WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { planFarmTerraces, type FarmTerraceRequest } from "./farmTerraces.ts";
import { insidePolygon } from "./field.ts";
import type { WorldPoint } from "./normalize.ts";
import { polygonsOverlap } from "./parcels.ts";
import { slopeGrade } from "./settlementTopography.ts";

const grade = slopeGrade(13);
const cone = (x: number, z: number) => grade * Math.hypot(x, z);
const request: FarmTerraceRequest = {
  idPrefix: "farm", center: [0, 0], ring: [60, 400], ground: cone,
  blockedAt: () => false, blend: 4, maxFields: 4, seed: 8,
};
const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const midpoint = (a: WorldPoint, b: WorldPoint): WorldPoint => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

test("curved fields follow the contour with separate, ascending benches", () => {
  const fields = planFarmTerraces(request);
  expect(fields).toHaveLength(4);
  const polygons: WorldPoint[][] = [];
  for (const [i, field] of fields.entries()) {
    expect(field.id).toBe(`farm-${i + 1}`);
    expect(field.strips.length).toBeGreaterThanOrEqual(3);
    expect(field.strips.length).toBeLessThanOrEqual(6);
    const rise = 10 * grade;
    for (const [k, strip] of field.strips.entries()) {
      expect(strip.id).toBe(`${field.id}-${k + 1}`);
      if (k > 0) expect(Math.abs(strip.level - field.strips[k - 1]!.level - rise)).toBeLessThan(0.05);
      const half = strip.polygon.length / 2;
      const low = strip.polygon.slice(0, half), high = strip.polygon.slice(half).reverse();
      // On the cone the two edges are angularly monotone and radially separated.
      const [x, z] = low[0]!;
      const angle = ([a, b]: WorldPoint) => Math.atan2(x * b - z * a, x * a + z * b);
      const sign = Math.sign(angle(low.at(-1)!));
      for (const edge of [low, high]) {
        expect(edge.slice(1).every((p, j) => sign * (angle(p) - angle(edge[j]!)) > 0)).toBe(true);
      }
      expect(Math.max(...low.map((p) => Math.hypot(...p)))).toBeLessThan(Math.min(...high.map((p) => Math.hypot(...p))));
      for (let j = 0; j < half; j++) {
        const middle = midpoint(low[j]!, high[j]!);
        expect(Math.abs(cone(...middle) - strip.level)).toBeLessThan(rise / 3);
      }
      expect(polygons.every((p) => !polygonsOverlap(p, strip.polygon))).toBe(true);
      polygons.push(strip.polygon);
    }
  }
});

test("2 m terrain bake levels the flats and feathers the banks under the walls", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Farm terrace test", tileQuads: 64, spacing: 2,
    tilesX: 2, tilesZ: 2, origin: [-128, 0, -128], heightMin: -256, heightMax: 256,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff" }], tiles: [], collision: true,
  };
  const tiles = [];
  for (let tz = 0; tz < 2; tz++) for (let tx = 0; tx < 2; tx++) {
    const tile = createFlatTerrainTile(def, tx, tz);
    for (let j = 0; j <= def.tileQuads; j++) for (let i = 0; i <= def.tileQuads; i++) {
      const x = def.origin[0] + 2 * (tx * def.tileQuads + i);
      const z = def.origin[2] + 2 * (tz * def.tileQuads + j);
      tile.heights[j * (def.tileQuads + 1) + i] = cone(x, z);
    }
    def.tiles.push({ key: tileKey(tx, tz), minHeight: 0, maxHeight: 64 });
    tiles.push(tile);
  }
  const world = createTerrainEditWorld(def, tiles);
  const height = (x: number, z: number) => terrainHeightAt(def, world, x, z);
  const [field] = planFarmTerraces({ ...request, ground: height, ring: [60, 90], maxFields: 1 });
  expect(field).toBeDefined();
  const { strips, walls, outline } = field!;
  const pads = strips.map((strip) => ({ polygon: strip.polygon, height: strip.level, falloff: strip.falloff }));
  applyTerrainUndoPatches(world, createTerrainPadPatches(world, pads));
  let bank = 0;
  const flatVertices = pads.map(() => 0);
  for (let z = -126; z <= 126; z += 2) for (let x = -126; x <= 126; x += 2) {
    const y = height(x, z)!;
    for (const [k, pad] of pads.entries()) {
      if (insidePolygon(x, z, pad.polygon)) {
        expect(Math.abs(y - pad.height)).toBeLessThan(0.1);
        flatVertices[k]!++;
      }
    }
    const affected = pads.some((pad) => padWeight(pad, x, z) > 0);
    if (!affected) expect(y).toBe(Math.fround(cone(x, z)));
    if (!affected || insidePolygon(x, z, outline)) continue;
    for (const [dx, dz] of [[2, 0], [0, 2], [2, 2], [-2, 2], [-2, 0], [0, -2], [-2, -2], [2, -2]] as WorldPoint[]) {
      if (insidePolygon(x + dx, z + dz, outline)) continue;
      bank = Math.max(bank, Math.abs(y - height(x + dx, z + dz)!) / Math.hypot(dx, dz));
    }
  }
  expect(flatVertices.every((n) => n > 10)).toBe(true);
  // At the ends a grid leg can sample both the bank and part of the riser ramp.
  expect(bank).toBeLessThan(slopeGrade(35) + 0.1);
  const gapFractions: number[] = [];
  let run = 0, gapAt = 0;
  expect(walls.length).toBeGreaterThan(strips.length);
  for (const [i, wall] of walls.entries()) {
    expect(distance(wall.from, wall.to)).toBeLessThanOrEqual(8.002);
    const [x, z] = midpoint(wall.from, wall.to);
    const radius = Math.hypot(x, z);
    const sample = (d: number) => height(x * (1 + d / radius), z * (1 + d / radius))!;
    expect(Math.abs(wall.bottom - (sample(-1) - 0.3))).toBeLessThan(0.24);
    expect(Math.abs(wall.top - (sample(1) + 0.1))).toBeLessThan(0.24);
    expect(wall.top - wall.bottom).toBeGreaterThan(0.9);
    const opening = i === 0 ? 0 : distance(walls[i - 1]!.to, wall.from);
    if (opening > 4) {
      gapFractions.push(gapAt / run);
      run = 0;
      gapAt = 0;
    }
    else if (opening > 0.01) {
      expect(opening).toBeCloseTo(2, 1);
      expect(gapAt).toBe(0);
      gapAt = run + opening / 2;
      run += opening;
    }
    run += distance(wall.from, wall.to);
  }
  gapFractions.push(gapAt / run);
  expect(gapFractions).toHaveLength(strips.length - 1);
  for (const [i, fraction] of gapFractions.entries()) {
    expect(fraction).toBeCloseTo(i % 2 === 0 ? 0.38 : 0.62, 2);
  }
});

test("rejects flat, steep and excluded terrain, leaving a road clear of the bake", () => {
  for (const ground of [() => 0, (x: number) => x * slopeGrade(25)]) {
    expect(planFarmTerraces({ ...request, ground })).toEqual([]);
  }
  expect(planFarmTerraces({ ...request, blockedAt: () => true })).toEqual([]);
  const road = ([, z]: WorldPoint) => Math.abs(z) <= 7;
  const fields = planFarmTerraces({ ...request, blockedAt: road });
  expect(fields).toHaveLength(4);
  for (const field of fields) for (const strip of field.strips) {
    const zs = strip.polygon.map((p) => p[1]);
    expect(Math.min(...zs) - strip.falloff > 7 || Math.max(...zs) + strip.falloff < -7).toBe(true);
  }
});

test("seeded placement repeats and honours the field cap", () => {
  const limited = { ...request, maxFields: 2 };
  const first = planFarmTerraces(limited);
  expect(first).toHaveLength(2);
  expect(planFarmTerraces(limited)).toEqual(first);
  expect(planFarmTerraces({ ...limited, maxFields: 0 })).toEqual([]);
});
