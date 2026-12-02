import assert from "node:assert/strict";
import { test } from "vitest";
import { splitNormalsByAngle, validateMesh } from "../mesh.ts";
import type { ProcMesh } from "../mesh.ts";
import { createStream } from "../random.ts";
import { meshStats } from "../stats.ts";
import { cross, dot, pointAt, sub, unit } from "../vector.ts";
import type { Vec3 } from "../vector.ts";
import { generateRockChunks, normalizeRockChunkParams } from "./rockChunks.ts";
import { generateRock } from "./rockGenerator.ts";

function chunks(params: Record<string, unknown> = {}) {
  const result = generateRockChunks(params);
  assert.ok(result.ok, result.ok ? undefined : result.report.message);
  return result;
}

function bytes(array: Float32Array | Uint32Array): Uint8Array {
  return new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

function sameMesh(a: ProcMesh, b: ProcMesh): void {
  for (const key of ["positions", "normals", "indices", "colors"] as const) {
    assert.ok(a[key] && b[key]);
    assert.deepEqual(bytes(a[key]), bytes(b[key]), key);
  }
}

function assertColliderContains(result: ReturnType<typeof chunks>): void {
  const { points, indices } = result.collider;
  assert.ok(points.length / 3 <= 32);
  assert.ok(meshStats({ positions: points, normals: new Float32Array(points.length), indices }).isClosed);
  const tolerance = Math.max(...sub(result.stats[0]!.bounds.max, result.stats[0]!.bounds.min)) * 1e-5;
  const positions = result.lods[0]!.positions;
  for (let i = 0; i < indices.length; i += 3) {
    const a = pointAt(points, indices[i]!);
    const normal = unit(cross(sub(pointAt(points, indices[i + 1]!), a), sub(pointAt(points, indices[i + 2]!), a)));
    for (let vertex = 0; vertex < positions.length / 3; vertex++) {
      assert.ok(dot(normal, sub(pointAt(positions, vertex), a)) <= tolerance, `vertex outside collider face ${i / 3}`);
    }
  }
}

test("chunk params use finite defaults and normalize the block and detail ranges", () => {
  assert.deepEqual(normalizeRockChunkParams(), {
    seed: 1, size: [2, 1.4, 1.7], variance: 0.25, countMin: 1, countMax: 3,
    boxiness: 0.7, spread: 0.6, points: 28, jitter: 0.08, creaseAngle: 35, embedDepth: 0.1, embedShare: 0, lods: 3,
  });
  assert.deepEqual(normalizeRockChunkParams({
    seed: -1.5, size: [0, NaN, 2000], variance: 1, countMin: 4.9, countMax: 2,
    boxiness: -1, spread: Infinity, points: 96.9, jitter: -1, creaseAngle: 200, embedDepth: -1, embedShare: 2, lods: 3.5,
  }), {
    seed: 0xffffffff, size: [0.01, 1.4, 1000], variance: 0.6, countMin: 4, countMax: 4,
    boxiness: 0, spread: 0.6, points: 96, jitter: 0, creaseAngle: 180, embedDepth: 0, embedShare: 0.9, lods: 3,
  });
});

test("chunks dispatch is byte-identical and the rock layout is independent of the LOD count", () => {
  const params = { seed: 4, countMin: 1, countMax: 4, lods: 3 };
  const a = chunks(params), b = chunks(params);
  const dispatched = generateRock({ ...params, shape: "chunks" });
  assert.ok(dispatched.ok);
  assert.equal(dispatched.blocks, a.blocks);
  const extended = chunks({ ...params, lods: 4 });
  assert.equal(extended.blocks, a.blocks);
  for (const other of [b, dispatched, extended]) {
    a.lods.forEach((mesh, i) => sameMesh(mesh, other.lods[i]!));
    assert.deepEqual(bytes(other.collider.points), bytes(a.collider.points));
    assert.deepEqual(bytes(other.collider.indices), bytes(a.collider.indices));
  }
});

test("seeds change block count and bounds while keeping valid grounded LODs and a conservative collider", () => {
  const bounds = new Set<string>();
  const counts = new Set<number>();
  const embedDepth = 0.23;
  for (let seed = 1; seed <= 6; seed++) {
    const result = chunks({ seed, countMin: 1, countMax: 4, embedDepth });
    counts.add(result.blocks);
    bounds.add(JSON.stringify(result.stats[0]!.bounds));
    result.lods.forEach((mesh, lod) => {
      assert.deepEqual(validateMesh(mesh), []);
      assert.ok(Math.abs(result.stats[lod]!.bounds.min[1] + embedDepth) <= 1e-5);
      if (lod > 0) assert.ok(mesh.indices.length < result.lods[lod - 1]!.indices.length);
    });
    assertColliderContains(result);
  }
  assert.ok(counts.size >= 3);
  assert.equal(bounds.size, 6);
});

test("six 96-point blocks fit the LOD0 budget when all samples lie on their hulls", () => {
  const result = chunks({ countMin: 6, countMax: 6, points: 96, boxiness: 0, jitter: 0, lods: 4 });
  assert.equal(result.blocks, 6);
  assert.equal(result.stats[0]!.triangles, 6 * (2 * 96 - 4));
  assert.ok(result.stats[0]!.triangles <= 3000);
  result.lods.forEach((mesh, lod) => {
    assert.deepEqual(validateMesh(mesh), []);
    if (lod > 0) assert.ok(result.stats[lod]!.triangles < result.stats[lod - 1]!.triangles);
  });
  assertColliderContains(result);
});

function mainBlockAxes(seed: number): Vec3[] {
  const random = createStream(seed, "chunks/layout");
  for (let i = 0; i < 4; i++) random.next(); // Count, then three half extents.
  const tilt = Math.PI / 30;
  const yaw = random.range(0, 2 * Math.PI), x = random.range(-tilt, tilt), z = random.range(-tilt, tilt);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [
    [c * Math.cos(z), Math.sin(z), -s * Math.cos(z)],
    [-c * Math.sin(z) * Math.cos(x) + s * Math.sin(x), Math.cos(z) * Math.cos(x),
      s * Math.sin(z) * Math.cos(x) + c * Math.sin(x)],
    [c * Math.sin(z) * Math.sin(x) + s * Math.cos(x), -Math.cos(z) * Math.sin(x),
      -s * Math.sin(z) * Math.sin(x) + c * Math.cos(x)],
  ];
}

function faceAreaShare(mesh: ProcMesh, axes: Vec3[]): number {
  let aligned = 0, total = 0;
  const threshold = Math.cos(Math.PI / 18);
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = pointAt(mesh.positions, mesh.indices[i]!);
    const weighted = cross(sub(pointAt(mesh.positions, mesh.indices[i + 1]!), a), sub(pointAt(mesh.positions, mesh.indices[i + 2]!), a));
    const area = Math.hypot(...weighted);
    total += area;
    if (axes.some(axis => Math.abs(dot(weighted, axis)) >= threshold * area)) aligned += area;
  }
  return aligned / total;
}

test("boxiness increases the area of faces aligned to the block axes within ten degrees", () => {
  for (const seed of [1, 2, 3]) {
    const axes = mainBlockAxes(seed);
    const params = { seed, countMin: 1, countMax: 1, size: [2, 2, 2], variance: 0, jitter: 0, points: 96, lods: 1 };
    const rounded = faceAreaShare(chunks({ ...params, boxiness: 0 }).lods[0]!, axes);
    const box = faceAreaShare(chunks({ ...params, boxiness: 1 }).lods[0]!, axes);
    assert.ok(box > rounded, `seed ${seed}: box=${box}, rounded=${rounded}`);
  }
});

test("180 degrees keeps one vertex per hull position and 20 degrees splits vertices", () => {
  const smooth = chunks({ boxiness: 1, creaseAngle: 180 });
  const sharp = chunks({ boxiness: 1, creaseAngle: 20 });
  smooth.lods.forEach((mesh, lod) => {
    const points = new Set(Array.from({ length: mesh.positions.length / 3 }, (_, i) => pointAt(mesh.positions, i).join(",")));
    assert.equal(points.size, mesh.positions.length / 3);
    assert.equal(mesh.indices.length, sharp.lods[lod]!.indices.length);
    assert.ok(sharp.lods[lod]!.positions.length > mesh.positions.length);
  });
});

test("crease splitting preserves the two triangles on each cube face as one smoothing group", () => {
  const positions = Float32Array.of(-1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1,
    -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1);
  const cube: ProcMesh = {
    positions,
    normals: new Float32Array(positions.length),
    indices: Uint32Array.of(0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4,
      3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5),
  };
  const sharp = splitNormalsByAngle(cube, 30), smooth = splitNormalsByAngle(cube, 180);
  assert.equal(sharp.positions.length / 3, 24);
  assert.equal(smooth.positions.length / 3, 8);
  for (const mesh of [sharp, smooth]) assert.deepEqual(validateMesh(mesh), []);
  for (let i = 0; i < sharp.normals.length; i += 3) {
    assert.deepEqual(sharp.normals.slice(i, i + 3).map(Math.abs).sort(), Float32Array.of(0, 0, 1));
  }
  assert.ok(cube.normals.every(n => n === 0));
});

test("rounded and angular rock variance is opt-in and changes the axis proportions for each seed", () => {
  for (const shape of ["rounded", "angular"]) {
    for (const seed of [1, 2]) {
      const params = { shape, seed, size: [2, 3, 4], lods: [2, 1, 0] };
      const defaults = generateRock(params), zero = generateRock({ ...params, variance: 0 });
      const varied = generateRock({ ...params, variance: 0.6 });
      assert.ok(defaults.ok && zero.ok && varied.ok);
      defaults.lods.forEach((mesh, lod) => sameMesh(mesh, zero.lods[lod]!));
      assert.deepEqual(bytes(defaults.collider.points), bytes(zero.collider.points));
      assert.deepEqual(bytes(defaults.collider.indices), bytes(zero.collider.indices));
      const before = sub(defaults.stats[0]!.bounds.max, defaults.stats[0]!.bounds.min);
      const after = sub(varied.stats[0]!.bounds.max, varied.stats[0]!.bounds.min);
      assert.ok(Math.abs(after[0] / before[0] - after[1] / before[1]) > 0.01);
    }
  }
});
