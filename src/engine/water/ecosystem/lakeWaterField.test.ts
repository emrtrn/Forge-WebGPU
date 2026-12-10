import assert from "node:assert/strict";
import { test as check } from "vitest";
import { createLakeFixture } from "../lakeTestFixture.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "../terrainLakeWater.ts";
import { buildLakeWaterField, lakeWaterFieldBytes, lakeWaterFieldSteps, sampleLakeWaterField,
  type LakeWaterField, type LakeWaterFieldInput } from "./lakeWaterField.ts";

const fixture = (async () => {
  const { def, tiles, lake } = createLakeFixture();
  const snapshot = await prepareLakeSnapshot({ def, tiles }, lake);
  const geometry = await buildLakeGeometry(snapshot);
  assert.equal(geometry.status, "ready");
  assert.ok(geometry.coverage);
  const { min, nx, nz, spacing, triangles } = geometry.coverage;
  const input: LakeWaterFieldInput = {
    min, nx, nz, spacing, level: lake.surfaceLevel, wet: triangles,
    heights: snapshot.heights.map(height => height + def.origin[1]),
    shore: geometry.shore.map((coordinate, i) => coordinate + geometry.position[i % 2 === 0 ? 0 : 2]),
  };
  return { geometry, input, field: buildLakeWaterField(input) };
})();

const OPEN_WATER = [-20, -12] as const;
const ISLAND = [0, 0] as const;
const DRY_BASIN = [30, 0] as const;
const FAR_DRY_GROUND = [44, 44] as const;
// The raised connector is dry at this level. The wet strip east of the island is narrower than the main lake.
const NARROW_WATER = [15, 0] as const;

function sample(field: LakeWaterField, x: number, z: number) {
  const value = sampleLakeWaterField(field, x, z);
  assert.ok(value, `Expected a sample at (${x}, ${z})`);
  return value;
}

function bruteForceDistance(x: number, z: number, shore: Float32Array, maxDistance: number): number {
  let distance = maxDistance;
  for (let i = 0; i < shore.length; i += 4) {
    const x0 = shore[i]!, z0 = shore[i + 1]!, x1 = shore[i + 2]!, z1 = shore[i + 3]!;
    const dx = x1 - x0, dz = z1 - z0;
    const length = Math.hypot(dx, dz);
    const projection = length === 0 ? 0 : ((x - x0) * dx + (z - z0) * dz) / length;
    const t = length === 0 ? 0 : Math.max(0, Math.min(length, projection)) / length;
    distance = Math.min(distance, Math.hypot(x - (x0 + t * dx), z - (z0 + t * dz)));
  }
  return distance;
}

check("signed distance separates connected lake water, the island, the low dry basin and far ground", async () => {
  const { input, field } = await fixture;
  assert.ok(sample(field, ...OPEN_WATER).distance > 0);
  assert.ok(sample(field, ...ISLAND).distance < 0);
  assert.ok(sample(field, ...DRY_BASIN).distance < 0);
  assert.ok(sample(field, ...FAR_DRY_GROUND).distance < 0);
  const basinIndex = (DRY_BASIN[1] - input.min[1]) * (input.nx + 1) + DRY_BASIN[0] - input.min[0];
  assert.ok(input.heights[basinIndex]! < input.level);
});

check("the mesh freezes from both the outer bank and the island before the open water", async () => {
  const { geometry } = await fixture;
  const order = geometry.freezeOrder!;
  assert.equal(order.length, geometry.depths.length);
  const value = (x: number, z: number) => {
    const index = geometry.depths.findIndex((_, i) => geometry.positions[i * 3] === x && geometry.positions[i * 3 + 2] === z);
    assert.ok(index >= 0);
    return order[index]!;
  };
  assert.equal(value(-32, 0), 0);
  assert.equal(value(-6, 0), 0);
  assert.ok(value(-7, 0) < value(-20, -12));
});

check("bucketed distances match exact clamped segment distances at 200 deterministic vertices", async () => {
  const { input, field } = await fixture;
  const width = field.nx + 1;
  let state = 0x214b28c3;
  for (let i = 0; i < 200; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const index = state % field.distance.length;
    const x = field.min[0] + index % width * field.spacing;
    const z = field.min[1] + Math.floor(index / width) * field.spacing;
    const exact = bruteForceDistance(x, z, input.shore, field.maxDistance);
    assert.ok(Math.abs(Math.abs(field.distance[index]!) - exact) <= 1e-4, `Distance at (${x}, ${z})`);
  }
});

check("signed distance decreases across the south shore and crosses zero within one spacing", async () => {
  const { input, field } = await fixture;
  const x = -20, startZ = 16, endZ = 30;
  let shoreZ = Infinity;
  for (let i = 0; i < input.shore.length; i += 4) {
    const x0 = input.shore[i]!, z0 = input.shore[i + 1]!, x1 = input.shore[i + 2]!, z1 = input.shore[i + 3]!;
    if (x0 === x1 || x < Math.min(x0, x1) || x > Math.max(x0, x1)) continue;
    const z = z0 + (z1 - z0) * (x - x0) / (x1 - x0);
    if (z >= startZ && z <= endZ) shoreZ = Math.min(shoreZ, z);
  }
  assert.ok(Number.isFinite(shoreZ));

  let previous = sample(field, x, startZ).distance;
  assert.ok(previous > 0);
  let firstNonPositive = Infinity;
  for (let z = startZ + field.spacing; z <= endZ; z += field.spacing) {
    const distance = sample(field, x, z).distance;
    assert.ok(distance < previous, `Expected decreasing distance at Z=${z}`);
    if (distance <= 0) firstNonPositive = Math.min(firstNonPositive, z);
    previous = distance;
  }
  assert.ok(previous < 0);
  assert.ok(Math.abs(firstNonPositive - shoreZ) <= field.spacing);
});

check("the narrow wet strip is more sheltered than open water", async () => {
  const { field } = await fixture;
  const narrow = sample(field, ...NARROW_WATER);
  assert.ok(narrow.distance > 0);
  assert.ok(narrow.shelter > sample(field, ...OPEN_WATER).shelter);
  assert.ok(field.shelter.every(value => value >= 0 && value <= 1));
});

check("repeated builds and manual generator runs yield identical field bytes", async () => {
  const { input, field } = await fixture;
  const repeated = buildLakeWaterField(input);
  const steps = lakeWaterFieldSteps(input);
  let result = steps.next();
  let yields = 0;
  while (!result.done) { yields++; result = steps.next(); }
  assert.ok(yields > 0);
  for (const actual of [repeated, result.value]) {
    assert.deepEqual(new Uint8Array(actual.distance.buffer), new Uint8Array(field.distance.buffer));
    assert.deepEqual(new Uint8Array(actual.shelter.buffer), new Uint8Array(field.shelter.buffer));
  }
  assert.equal(lakeWaterFieldBytes(field), field.distance.length * 2 * Float32Array.BYTES_PER_ELEMENT);
});

check("world sampling matches vertices and bilinearly blends both channels inside a cell", async () => {
  const { field } = await fixture;
  const [x, z] = NARROW_WATER;
  const width = field.nx + 1;
  const i = (z - field.min[1]) * width + x - field.min[0];
  assert.deepEqual(sample(field, x, z), { distance: field.distance[i], shelter: field.shelter[i] });
  const mix = (values: Float32Array) => (3 * values[i]! + values[i + 1]! + 3 * values[i + width]! + values[i + width + 1]!) / 8;
  assert.deepEqual(sample(field, x + 0.25, z + 0.5), { distance: mix(field.distance), shelter: mix(field.shelter) });
  assert.equal(sampleLakeWaterField(field, field.min[0] - field.spacing, z), null);
});

const oneTriangle: LakeWaterFieldInput = {
  min: [0, 0], nx: 1, nz: 1, spacing: 1, level: 1, heights: [0, 1, 0, 0],
  wet: Uint8Array.of(1, 0), shore: new Float32Array(), maxDistance: 3, maxFetch: 1.5,
};

check("without shore segments all vertices get the clamp with the height and wet-incidence sign", () => {
  assert.deepEqual(buildLakeWaterField(oneTriangle).distance, Float32Array.of(3, -3, 3, -3));
});

check("shelter rays skip dry starts up to the distance limit and cap their fetch", () => {
  const limited = buildLakeWaterField({ ...oneTriangle, maxDistance: 0 });
  // Two cardinal rays from (0, 0) reach a second wet point. The other 14 rays count only the origin.
  assert.equal(sample(limited, 0, 0).shelter, Math.fround(7 / 24));
  assert.equal(sample(limited, 1, 1).shelter, 1);
  const reachesWater = buildLakeWaterField({ ...oneTriangle, maxDistance: 1 });
  // Five rays from (1, 1) reach water on the first step and immediately leave it.
  assert.equal(sample(reachesWater, 1, 1).shelter, Math.fround(19 / 24));
});

check("shelter interpolation includes the last row and column at a partial stride", () => {
  const wet = new Uint8Array(50);
  wet[49] = 1;
  const field = buildLakeWaterField({ ...oneTriangle, nx: 5, nz: 5, wet, heights: new Float32Array(36),
    shelterStride: 3, maxDistance: 0, maxFetch: 1 });
  assert.equal(sample(field, 5, 5).shelter, 0);
  assert.equal(sample(field, 4, 5).shelter, 0.5);
  assert.equal(sample(field, 5, 4).shelter, 0.5);
  assert.equal(sample(field, 4, 4).shelter, 0.75);
});

check("invalid array lengths and nonfinite values are rejected", () => {
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, wet: Uint8Array.of(1) }), /wet length/);
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, heights: [0] }), /heights length/);
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, heights: [0, 0, NaN, 0] }), /height at vertex 2/);
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, shore: Float32Array.of(0, 0) }), /shore length/);
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, shore: Float32Array.of(0, 0, Infinity, 0) }), /shore coordinates/);
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, min: [Infinity, 0] }), /bounds and level/);
  assert.throws(() => buildLakeWaterField({ ...oneTriangle, nx: 0 }), /nx and nz/);
});
