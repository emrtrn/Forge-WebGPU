import assert from "node:assert/strict";
import { test } from "vitest";
import { validateMesh } from "../mesh.ts";
import { generatePebblePatch, normalizePebblePatchParams } from "./pebblePatch.ts";

function patch(input?: Readonly<Record<string, unknown>>) {
  const result = generatePebblePatch(input);
  assert.ok(result.ok, JSON.stringify(result));
  return result;
}

function bytes(array: Float32Array | Uint32Array): Uint8Array {
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

test("pebble patches repeat byte for byte and vary with the seed", () => {
  const first = patch({ seed: 1 }), repeat = patch({ seed: 1 }), different = patch({ seed: 2 });
  for (const [lod, mesh] of first.lods.entries()) {
    const same = repeat.lods[lod]!;
    for (const key of ["positions", "normals", "indices", "colors"] as const) {
      assert.ok(mesh[key] && same[key]);
      assert.deepEqual(bytes(mesh[key]), bytes(same[key]), key);
    }
    assert.notDeepEqual(bytes(mesh.positions), bytes(different.lods[lod]!.positions));
  }
});

test("every LOD has valid geometry and samples the same pebbles at its own resolution", () => {
  const levels = [2, 1, 0];
  const { lods, stats, pebbles } = patch({ lods: levels });
  const fine = lods[0]!.positions;
  const fineStride = fine.length / pebbles;
  for (const [lod, mesh] of lods.entries()) {
    const verticesPerPebble = 10 * 4 ** levels[lod]! + 2;
    assert.deepEqual(validateMesh(mesh), []);
    assert.ok(stats[lod]!.isClosed);
    assert.equal(stats[lod]!.vertices / verticesPerPebble, pebbles);
    if (lod > 0) assert.ok(stats[lod]!.triangles < stats[lod - 1]!.triangles);
    const stride = verticesPerPebble * 3;
    for (let i = 0; i < pebbles; i++) {
      assert.deepEqual(mesh.positions.subarray(i * stride, (i + 1) * stride),
        fine.subarray(i * fineStride, i * fineStride + stride));
    }
  }
});

test("pebbles have separated footprints inside the disc and straddle ground level", () => {
  const crowded = { count: 64, radius: 0.12, sizeMin: 0.06, sizeMax: 0.06, noiseAmplitude: 0 };
  for (const input of [{ count: 9, radius: 0.35 }, crowded]) {
    const { lods, pebbles } = patch({ ...input, embed: 0.3 });
    assert.ok(pebbles > 1);
    if (input === crowded) assert.ok(pebbles < input.count);
    for (const mesh of lods) {
      const stride = mesh.positions.length / pebbles;
      const footprints: { x: number; z: number; radius: number }[] = [];
      for (let start = 0; start < mesh.positions.length; start += stride) {
        let sumX = 0, sumZ = 0;
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let vertex = start; vertex < start + stride; vertex += 3) {
          const x = mesh.positions[vertex]!, y = mesh.positions[vertex + 1]!, z = mesh.positions[vertex + 2]!;
          sumX += x; sumZ += z;
          minX = Math.min(minX, x); maxX = Math.max(maxX, x);
          minY = Math.min(minY, y); maxY = Math.max(maxY, y);
          minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        const x = sumX / (stride / 3), z = sumZ / (stride / 3);
        const radius = Math.min(maxX - minX, maxZ - minZ) / 2;
        assert.ok(Math.hypot(x, z) <= input.radius + 1e-6);
        for (const other of footprints) {
          assert.ok(Math.hypot(x - other.x, z - other.z) >= radius + other.radius - 1e-6);
        }
        assert.ok(minY < 0 && maxY > 0);
        footprints.push({ x, z, radius });
      }
    }
  }
});

test("the budget preflights the requested count before placement and clamps the override", () => {
  const input = { count: 64, radius: 0.02, sizeMin: 2, lods: [5] };
  for (const [vertexCap, override] of [[20000, undefined], [200000, { vertexCap: 1e6 }]] as const) {
    const result = generatePebblePatch(input, override);
    assert.ok(!result.ok);
    assert.equal(result.report.code, "vertex-budget");
    assert.equal(result.report.lod, 0);
    assert.equal(result.report.requestedVertices, 655488);
    assert.equal(result.report.vertexCap, vertexCap);
  }
});

test("normalization clamps ranges, floors integers, and keeps up to four unique LODs", () => {
  assert.deepEqual(normalizePebblePatchParams({
    seed: -1, count: 0, radius: Infinity, sizeMin: 3, sizeMax: -1,
    flatness: 2, embed: -1, noiseAmplitude: 1, noiseScale: 0, noiseOctaves: 2.9,
    lods: [0, 4.8, 2, 4, -1, NaN, 6, 3, 1],
  }), {
    seed: 4294967295, count: 1, radius: 0.35, sizeMin: 2, sizeMax: 2,
    flatness: 0.85, embed: 0, noiseAmplitude: 0.35, noiseScale: 0.01, noiseOctaves: 2,
    lods: [5, 4, 3, 2],
  });
});
