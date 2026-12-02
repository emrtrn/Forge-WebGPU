// PLE-04: floating pads on the lake's waves. The water's surface mesh moves its vertices by lakeWaveOffset and
// interpolates in between; a pad's vertex rises by the same wave at its own X/Z, from the depth its instance
// carries. The pad must stay on the water: never under the surface, never visibly above it.
import assert from "node:assert/strict";
import { test } from "vitest";
import { lakeWaveOffset, lakeWaveParameters } from "../lakeWaves.ts";
import { LAKE_SURFACE_WAVE_DEFAULTS } from "../lakePlacement.ts";
import { encodeFloatingSeed, FLOATING_DEPTH_STEP, floatingLift, floatingSeedDepth, floatingSeeds, floatingSeedSlope, floatingWaveOffset, lakeDepthAt, lakeDepthPlane, type LakeFloatingWaves } from "./lakeFloating.ts";

const LEVEL = 12;

/** A lake grid whose bed falls from the shore (x = 0) to 4 m deep, with a ripple across it. */
function lake(spacing: number, n = 24) {
  const heights = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const x = i * spacing, z = j * spacing;
    heights[j * (n + 1) + i] = LEVEL + 0.2 - Math.min(4, x * 0.25) + 0.15 * Math.sin(z * 0.7);
  }
  return { min: [100, -40] as const, nx: n, nz: n, spacing, heights, level: LEVEL };
}

/** The water mesh's surface at world X/Z: its vertices' waves, interpolated over the cell's triangle. */
function surface(input: ReturnType<typeof lake>, waves: LakeFloatingWaves, x: number, z: number, seconds: number): number {
  const gx = (x - input.min[0]) / input.spacing, gz = (z - input.min[1]) / input.spacing;
  const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
  const at = (di: number, dj: number) => {
    const wx = input.min[0] + (i + di) * input.spacing, wz = input.min[1] + (j + dj) * input.spacing;
    const depth = Math.max(0, LEVEL - input.heights[(j + dj) * (input.nx + 1) + i + di]!);
    return lakeWaveOffset(wx - waves.origin[0], wz - waves.origin[1], depth, seconds, waves.parameters);
  };
  return fx + fz <= 1
    ? at(0, 0) + (at(1, 0) - at(0, 0)) * fx + (at(0, 1) - at(0, 0)) * fz
    : at(1, 1) + (at(0, 1) - at(1, 1)) * (1 - fx) + (at(1, 0) - at(1, 1)) * (1 - fz);
}

test("a floating seed carries the depth in 2 cm steps and its slope in 8 bits per axis", () => {
  assert.equal(floatingSeedDepth(encodeFloatingSeed(1.234, [0.2, -0.3])), Math.round(1.234 / FLOATING_DEPTH_STEP) * FLOATING_DEPTH_STEP);
  const [sx, sz] = floatingSeedSlope(encodeFloatingSeed(1, [0.2, -0.3]));
  assert.ok(Math.abs(sx - 0.2) < 0.005 && Math.abs(sz + 0.3) < 0.005, `${sx}, ${sz}`);
  assert.deepEqual(floatingSeedSlope(encodeFloatingSeed(1, [4, -4])).map((v) => Math.round(v)), [1, -1], "clamped");
  assert.ok(encodeFloatingSeed(9, [9, 9]) < 1 << 24, "within the 24 bits both draw paths keep");
  assert.equal(floatingSeedDepth(encodeFloatingSeed(9)), 255 * FLOATING_DEPTH_STEP);
  assert.equal(floatingSeedDepth(encodeFloatingSeed(-1)), 0);
});

test("the depth is the surface mesh's: exact at vertices, linear on its triangles, null off the grid", () => {
  const input = lake(2);
  assert.ok(Math.abs(lakeDepthAt(input, 100 + 6, -40 + 4)! - (LEVEL - input.heights[2 * 25 + 3]!)) < 1e-5);
  // The plane's slope carries the depth across its triangle.
  for (const [x, z] of [[110.3, -30.4], [111.7, -29.2]] as const) {
    const plane = lakeDepthPlane(input, x, z)!;
    const there = lakeDepthPlane(input, x + 0.1, z - 0.05)!;
    assert.ok(Math.abs(plane.depth + plane.slope[0] * 0.1 - plane.slope[1] * 0.05 - there.depth) < 1e-4);
  }
  assert.equal(lakeDepthAt(input, 99, 0), null);
  assert.equal(lakeDepthAt(input, 100, -40 + 49), null);
  const matrices = new Float32Array(32);
  matrices[12] = 110; matrices[14] = -30; matrices[28] = 140; matrices[30] = -20;
  const seeds = floatingSeeds(input, matrices, 2);
  assert.ok(Math.abs(floatingSeedDepth(seeds[0]!) - lakeDepthAt(input, 110, -30)!) <= FLOATING_DEPTH_STEP / 2);
  assert.deepEqual(floatingSeeds(input, matrices, 2), seeds, "deterministic");
});

// Strong waves: in water as deep as the lily band (from the waves' shore depth, 0.5 m), where the wave is not
// cut by the depth. In shallower water a 10 cm wave fades within a metre and the water mesh's straight lines
// part from it by centimetres: duckweed in a shallow cove takes the default waves.
for (const [name, height, spacing, shallowest] of [
  ["default 2 cm waves, 1 m grid", 0.02, 1, 0.3], ["default waves, 2 m grid", 0.02, 2, 0.3], ["default waves, shallow cove", 0.02, 1, 0.05],
  ["strong 10 cm waves, 1 m grid", 0.1, 1, 0.6],
] as const) {
  test(`a pad stays on the water in ${name}: never under the surface, at most a few millimetres over it`, () => {
    const input = lake(spacing);
    const parameters = lakeWaveParameters({ ...LAKE_SURFACE_WAVE_DEFAULTS, surfaceWaveHeight: height }, 107, -31);
    const waves: LakeFloatingWaves = { parameters, origin: [107, -31] };
    let low = Infinity, high = -Infinity;
    for (let n = 0; n < 400; n++) {
      // A pad's origin in water at least `shallowest` deep, and a vertex up to 0.6 m from it (a pad's rim, a mat's edge).
      const ox = 100 + 2 + ((n * 7.31) % 1) * (input.nx * spacing - 4), oz = -40 + 2 + ((n * 3.77) % 1) * (input.nz * spacing - 4);
      const plane = lakeDepthPlane(input, ox, oz)!;
      const seed = encodeFloatingSeed(plane.depth, plane.slope);
      if (floatingSeedDepth(seed) < shallowest) continue;
      const angle = n * 2.4, reach = 0.6 * ((n * 0.618) % 1);
      const vx = ox + Math.cos(angle) * reach, vz = oz + Math.sin(angle) * reach;
      for (const seconds of [0, 1.3, 2.9, 4.4, 17.7, 101.2]) {
        const gap = floatingWaveOffset(waves, seed, [ox, oz], vx, vz, seconds) - surface(input, waves, vx, vz, seconds);
        low = Math.min(low, gap);
        high = Math.max(high, gap);
      }
    }
    assert.ok(low > 0, `lowest gap ${low * 1000} mm`);
    assert.ok(high < 2 * floatingLift(height), `highest gap ${high * 1000} mm`);
  });
}
