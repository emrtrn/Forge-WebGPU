import assert from "node:assert/strict";
import { test } from "vitest";
import { composeMat4, normalize, quatFromAxisAngle, rotate, transformPoint } from "../../math/affine.ts";
import { dentMeshData, type DentMeshSpace } from "./dentMeshData.ts";
import { applyDent, createDentSurface, type DentSurface, type DentVec3 } from "./impactDeform.ts";

const restLocal = [
  0, 0, 0.25, 0.15, 0, 0.25, 2, 0, 0.25,
  0, 0.3, 0.25, 0.15, 0.3, 0.25, 2, 0.3, 0.25,
];
const localNormal = normalize([0.15, -0.25, 1]);

function xyz(data: ArrayLike<number>, offset: number): DentVec3 {
  return [data[offset]!, data[offset + 1]!, data[offset + 2]!];
}

function near(actual: ArrayLike<number>, expected: ArrayLike<number>, tolerance = 1e-5): void {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < actual.length; i += 1) {
    assert.ok(Math.abs(actual[i]! - expected[i]!) < tolerance, `element ${i}: ${actual[i]} ≈ ${expected[i]}`);
  }
}

function mesh(mirror = 1, scale: DentMeshSpace["scale"] = [2, 0.5, 1.5]) {
  const rotation = quatFromAxisAngle(normalize([1, 2, 3]), 0.6);
  const nodeScale: DentVec3 = [1.25 * mirror, 0.75, 1.8];
  const meshToRoot = composeMat4([2, -1, 0.8], rotation, nodeScale);
  const space: DentMeshSpace = { meshToRoot, scale };
  const [sx, sy, sz] = scale;

  function dentPosition(local: DentVec3): DentVec3 {
    const [x, y, z] = transformPoint(meshToRoot, local);
    return [Math.fround(x) * sx, Math.fround(y) * sy, Math.fround(z) * sz];
  }

  // For S·R·D, the inverse-transpose is S⁻¹·R·D⁻¹. Use the node's TRS here
  // so the reference normal transform stays independent of the writer's matrix math.
  function dentNormal([nx, ny, nz]: DentVec3): DentVec3 {
    const root = normalize(rotate(rotation, [nx / nodeScale[0], ny / nodeScale[1], nz / nodeScale[2]]));
    return normalize([Math.fround(root[0]) / sx, sy === 0 ? 0 : Math.fround(root[1]) / sy, Math.fround(root[2]) / sz]);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  for (let offset = 0; offset < restLocal.length; offset += 3) {
    positions.push(...dentPosition(xyz(restLocal, offset)));
    normals.push(...dentNormal(localNormal));
  }
  const surface = createDentSurface({ positions, normals, indices: [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4] });
  return { space, surface, dentPosition, dentNormal };
}

function dent(surface: DentSurface): void {
  const direction = normalize([0.4, -0.3, -1]);
  const change = applyDent(surface, { point: xyz(surface.rest, 0), direction, depth: 0.12 }, { radius: 0.5, maxDepth: 0.04 });
  assert.ok(change.moved > 0 && change.moved < surface.vertexCount);
}

for (const [label, mirror] of [["scaled and rotated", 1], ["mirrored", -1]] as const) {
  test(`dent mesh data maps a ${label} mesh back to local space before and after a dent`, () => {
    const { space, surface, dentPosition, dentNormal } = mesh(mirror);
    const rest = dentMeshData(surface, restLocal, space, null);
    near(rest.positions, restLocal);
    for (let offset = 0; offset < restLocal.length; offset += 3) {
      near(xyz(rest.normals, offset), localNormal);
    }

    dent(surface);
    assert.ok(surface.normals.some((value, i) => Math.abs(value - surface.restNormals[i]!) > 1e-4));
    const live = dentMeshData(surface, restLocal, space, null);
    for (let offset = 0; offset < restLocal.length; offset += 3) {
      near(dentPosition(xyz(live.positions, offset)), xyz(surface.positions, offset));
      const normal = xyz(live.normals, offset);
      near([Math.hypot(...normal)], [1]);
      near(dentNormal(normal), xyz(surface.normals, offset), 1e-4);
    }
  });
}

test("dent mesh data uses the full push length for wear, even when the dent depth is clamped", () => {
  const { space, surface } = mesh();
  dent(surface);
  for (const depth of [null, 0, -1]) {
    assert.equal(dentMeshData(surface, restLocal, space, depth).wear, null);
  }
  const depth = 0.08;
  const { wear } = dentMeshData(surface, restLocal, space, depth);
  assert.ok(wear);
  assert.equal(wear.length, surface.vertexCount);
  assert.equal(wear[0], 1);
  assert.equal(wear[2], 0);
  assert.ok(wear.some((value) => value > 0 && value < 1));
  for (const [vertex, value] of wear.entries()) {
    assert.ok(value >= 0 && value <= 1);
    near([value], [Math.min(1, Math.hypot(...xyz(surface.pushes, vertex * 3)) / depth)]);
  }
});

test("dent mesh data updates only the selected vertices in the supplied buffers", () => {
  const { space, surface } = mesh();
  dent(surface);
  const full = dentMeshData(surface, restLocal, space, 0.08);
  const out = {
    positions: new Float32Array(restLocal.length).fill(7),
    normals: new Float32Array(restLocal.length).fill(8),
    wear: new Float32Array(surface.vertexCount).fill(9),
  };
  const vertices = Uint32Array.of(4, 0);
  assert.equal(dentMeshData(surface, restLocal, space, 0.08, out, vertices), out);
  for (let vertex = 0; vertex < surface.vertexCount; vertex += 1) {
    const offset = vertex * 3;
    const selected = vertices.includes(vertex);
    assert.deepEqual(xyz(out.positions, offset), selected ? xyz(full.positions, offset) : [7, 7, 7]);
    assert.deepEqual(xyz(out.normals, offset), selected ? xyz(full.normals, offset) : [8, 8, 8]);
    assert.equal(out.wear[vertex], selected ? full.wear![vertex] : 9);
  }
});

test("dent mesh data handles a zero scale axis and keeps supplied normals", () => {
  const { surface, space } = mesh(1, [2, 0, 1.5]);
  dent(surface);
  // This normal only points along the collapsed axis, so its transpose is zero.
  surface.normals.set([0, 1, 0]);
  const fresh = dentMeshData(surface, restLocal, space, null);
  near(fresh.positions, restLocal);
  assert.deepEqual(xyz(fresh.normals, 0), [0, 0, 0]);
  assert.ok(fresh.normals.every(Number.isFinite));
  near([Math.hypot(...xyz(fresh.normals, 3))], [1]);

  const normals = Float32Array.from(restLocal, (_, i) => localNormal[i % 3]!);
  const out = { positions: new Float32Array(restLocal.length), normals: normals.slice(), wear: null };
  assert.equal(dentMeshData(surface, restLocal, space, null, out), out);
  near(out.positions, restLocal);
  assert.deepEqual(out.normals, normals);
});
