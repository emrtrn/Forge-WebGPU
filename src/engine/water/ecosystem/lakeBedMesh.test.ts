import assert from "node:assert/strict";
import { test as check } from "vitest";
import { createLakeFixture } from "../lakeTestFixture.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "../terrainLakeWater.ts";
import type { LakeWaterFieldInput } from "./lakeWaterField.ts";
import { buildLakeBedMesh, LAKE_BED_LIFT, LAKE_BED_MAX_LOD_LIFT, type LakeBedMesh, type LakeBedParams } from "./lakeBedMesh.ts";

const PARAMS: LakeBedParams = { edgeStart: 0.03 };

const fixture = (async () => {
  const { def, tiles, lake } = createLakeFixture();
  const snapshot = await prepareLakeSnapshot({ def, tiles }, lake);
  const geometry = await buildLakeGeometry(snapshot);
  assert.equal(geometry.status, "ready");
  const { min, nx, nz, spacing, triangles } = geometry.coverage!;
  const input: LakeWaterFieldInput = {
    min, nx, nz, spacing, level: lake.surfaceLevel, wet: triangles,
    heights: snapshot.heights.map((height) => height + def.origin[1]),
    shore: geometry.shore.map((coordinate, i) => coordinate + geometry.position[i % 2 === 0 ? 0 : 2]),
  };
  return input;
})();

/** Each triangle as its sorted world corner keys. */
function triangles(mesh: LakeBedMesh): string[] {
  const out: string[] = [];
  for (const chunk of mesh.chunks) {
    for (let i = 0; i < chunk.indices.length; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const v = chunk.indices[i + k]!;
        return `${chunk.positions[v * 3]!.toFixed(3)},${chunk.positions[v * 3 + 2]!.toFixed(3)}`;
      });
      out.push(corners.sort().join("|"));
    }
  }
  return out.sort();
}

const heightAt = (input: LakeWaterFieldInput, x: number, z: number): number => {
  const i = Math.round((x - input.min[0]) / input.spacing), j = Math.round((z - input.min[1]) / input.spacing);
  return input.heights[j * (input.nx + 1) + i]!;
};

check("same shape and params give the same bytes", async () => {
  const input = await fixture;
  const a = buildLakeBedMesh(input, PARAMS), b = buildLakeBedMesh(input, PARAMS);
  assert.equal(a.chunks.length, b.chunks.length);
  a.chunks.forEach((chunk, i) => {
    for (const key of ["positions", "normals", "depths", "indices"] as const) {
      assert.deepEqual(Buffer.from(chunk[key].buffer), Buffer.from(b.chunks[i]![key].buffer), key);
    }
  });
});

check("keeps exactly the connected wet faces with a corner deeper than the edge: no island, no dry basin", async () => {
  const input = await fixture;
  for (const edgeStart of [0.03, 0.4]) {
    const mesh = buildLakeBedMesh(input, { edgeStart });
    const width = input.nx + 1, depth = (v: number) => input.level - input.heights[v]!;
    let expected = 0;
    for (let t = 0; t < input.wet.length; t++) {
      if (!input.wet[t]) continue;
      const cell = t >> 1, a = Math.floor(cell / input.nx) * width + cell % input.nx;
      const tri = t & 1 ? [a + 1, a + width, a + width + 1] : [a, a + width, a + 1];
      if (Math.max(...tri.map(depth)) > edgeStart) expected++;
    }
    assert.ok(expected > 100);
    assert.equal(mesh.triangles, expected);
    for (const chunk of mesh.chunks) {
      for (let i = 0; i < chunk.indices.length; i += 3) {
        const deepest = Math.max(...[0, 1, 2].map((k) => chunk.depths[chunk.indices[i + k]!]!));
        assert.ok(deepest > edgeStart);
      }
    }
    // The island (0, 0) and the disconnected dry basin (30, 0) take no face.
    for (const [x, z] of [[0, 0], [30, 0]] as const) {
      for (const chunk of mesh.chunks) {
        for (let v = 0; v < chunk.depths.length; v++) {
          assert.ok(Math.hypot(chunk.positions[v * 3]! - x, chunk.positions[v * 3 + 2]! - z) > 1.5, `vertex near (${x}, ${z})`);
        }
      }
    }
  }
});

check("the bed sits lift above the terrain, under the water, and above the coarse grids' edges", () => {
  // A paraboloid bowl on a 1 m grid: concave everywhere, so a coarse grid's chord passes above the fine surface.
  const n = 64, level = 0;
  const heights = new Float64Array((n + 1) ** 2);
  for (let z = 0; z <= n; z++) for (let x = 0; x <= n; x++) heights[z * (n + 1) + x] = -4 + 0.004 * ((x - 32) ** 2 + (z - 32) ** 2);
  const input: LakeWaterFieldInput = { min: [0, 0], nx: n, nz: n, spacing: 1, heights, level, wet: new Uint8Array(n * n * 2).fill(1), shore: new Float32Array() };
  const mesh = buildLakeBedMesh(input, { edgeStart: 0.03, chunkCells: 1000 });
  const lifted = new Map<string, number>();
  const chunk = mesh.chunks[0]!;
  for (let v = 0; v < chunk.depths.length; v++) {
    const x = chunk.positions[v * 3]!, y = chunk.positions[v * 3 + 1]!, z = chunk.positions[v * 3 + 2]!;
    const ground = heightAt(input, x, z);
    assert.ok(y >= ground + LAKE_BED_LIFT - 1e-6 && y <= ground + LAKE_BED_LIFT + LAKE_BED_MAX_LOD_LIFT + 1e-6);
    if (level - ground > 0.2) assert.ok(y < level);
    lifted.set(`${x},${z}`, y);
  }
  // Odd vertices between two even ones on a row (stride 2), and the middle of a stride-4 edge.
  for (let z = 4; z <= 60; z += 4) for (let x = 5; x <= 59; x += 2) {
    if (level - heightAt(input, x, z) < 0.2) continue;
    const chord = (heightAt(input, x - 1, z) + heightAt(input, x + 1, z)) / 2;
    assert.ok(lifted.get(`${x},${z}`)! >= chord + LAKE_BED_LIFT - 1e-5, `(${x}, ${z}) under the stride-2 edge`);
  }
  for (let z = 4; z <= 60; z += 4) for (let x = 6; x <= 58; x += 4) {
    if (level - heightAt(input, x, z) < 0.2) continue;
    const chord = (heightAt(input, x - 2, z) + heightAt(input, x + 2, z)) / 2;
    assert.ok(lifted.get(`${x},${z}`)! >= chord + LAKE_BED_LIFT - 1e-5, `(${x}, ${z}) under the stride-4 edge`);
  }
});

check("chunks hold every face exactly once", async () => {
  const input = await fixture;
  const whole = buildLakeBedMesh(input, { ...PARAMS, chunkCells: 10_000 });
  const split = buildLakeBedMesh(input, { ...PARAMS, chunkCells: 7 });
  assert.equal(whole.chunks.length, 1);
  assert.ok(split.chunks.length > 4);
  assert.deepEqual(triangles(split), triangles(whole));
  for (const chunk of split.chunks) {
    for (let v = 0; v < chunk.depths.length; v++) {
      for (let k = 0; k < 3; k++) assert.ok(chunk.positions[v * 3 + k]! >= chunk.min[k]! && chunk.positions[v * 3 + k]! <= chunk.max[k]!);
    }
  }
});
