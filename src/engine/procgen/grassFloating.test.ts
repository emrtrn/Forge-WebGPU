import assert from "node:assert/strict";
import { test } from "vitest";
import { duckweedMesh, projectedCover, waterLilyMesh } from "./grassFloating.ts";
import { meshBounds, validateMesh, type ProcMesh } from "./mesh.ts";

const lily = { width: 0.12, bend: 0.4, footprint: 0.5, bladeCount: 8, patchPlants: 3, youngShoots: 0.5, dryBlades: 0.1, headColor: "#ff00ff" };
const duckweed = { width: 0.012, bend: 0, footprint: 0.5, aspect: 1.4, dryBlades: 0.1 };
const triangles = (mesh: ProcMesh) => mesh.indices.length / 3;
const isMagenta = (r: number, g: number, b: number) => r > 0.1 && g < 0.1 * r && Math.abs(r - b) < 0.05 * r;
const hasMagenta = (mesh: ProcMesh) => {
  for (let i = 0; i < mesh.colors!.length; i += 4) if (isMagenta(mesh.colors![i]!, mesh.colors![i + 1]!, mesh.colors![i + 2]!)) return true;
  return false;
};

test("floating forms are deterministic, valid and budgeted in both LODs", () => {
  for (const seed of [3, 11, 29]) {
    for (const [make, shape, budget] of [[waterLilyMesh, lily, [2500, 400]], [duckweedMesh, duckweed, [5000, 16]]] as const) {
      const lods = [make(shape, seed, 0), make(shape, seed, 1)];
      lods.forEach((mesh, lod) => {
        assert.deepEqual(validateMesh(mesh), []);
        assert.deepEqual(make(shape, seed, lod), mesh, "same seed, same mesh");
        assert.ok(triangles(mesh) > 0 && triangles(mesh) <= budget[lod]!, `${make.name} lod ${lod}: ${triangles(mesh)} triangles`);
      });
      assert.ok(triangles(lods[1]!) < triangles(lods[0]!));
    }
  }
});

test("pads and fronds lie on the water: above the level, a few centimetres at most, facing up", () => {
  for (const seed of [3, 11]) {
    for (const mesh of [waterLilyMesh({ ...lily, youngShoots: 1 }, seed, 0), duckweedMesh(duckweed, seed, 0), duckweedMesh(duckweed, seed, 1)]) {
      const bounds = meshBounds(mesh);
      assert.ok(bounds.min[1] > 0, `lowest vertex ${bounds.min[1]} above the level`);
      assert.ok(bounds.max[1] < 0.03, `highest vertex ${bounds.max[1]}`);
      for (let i = 1; i < mesh.normals.length; i += 3) assert.ok(mesh.normals[i]! > 0.6, "faces up");
    }
  }
});

test("a water lily flowers only on rhizomes that are not young; pads keep apart in depth", () => {
  const flowering = [1, 2, 3, 4, 5].map((seed) => hasMagenta(waterLilyMesh({ ...lily, youngShoots: 0 }, seed, 0)));
  assert.ok(flowering.every(Boolean));
  for (const seed of [1, 2, 3, 4, 5]) assert.ok(!hasMagenta(waterLilyMesh({ ...lily, youngShoots: 1 }, seed, 0)));
  // Eight pad layers a millimetre and more apart.
  const mesh = waterLilyMesh({ ...lily, youngShoots: 1, bend: 0 }, 7, 0);
  const heights = new Set<number>();
  for (let i = 1; i < mesh.positions.length; i += 3) if (mesh.normals[i]! > 0.999) heights.add(Math.round(mesh.positions[i]! * 1e4));
  assert.ok(heights.size >= 8);
});

test("pad sizes vary within a rhizome: a few diameters", () => {
  const mesh = waterLilyMesh({ ...lily, patchPlants: 1, youngShoots: 1, bladeCount: 10 }, 5, 1);
  // LOD 1: one centre and nine rim vertices per pad.
  const radii: number[] = [];
  for (let v = 0; v < mesh.positions.length / 3; v += 10) {
    const cx = mesh.positions[v * 3]!, cz = mesh.positions[v * 3 + 2]!;
    radii.push(Math.hypot(mesh.positions[(v + 5) * 3]! - cx, mesh.positions[(v + 5) * 3 + 2]! - cz));
  }
  assert.equal(radii.length, 10);
  assert.ok(Math.max(...radii) / Math.min(...radii) > 1.4, radii.join(", "));
});

test("the distant lily patch keeps its pad centres and projected cover", () => {
  const shape = { ...lily, youngShoots: 1 };
  for (const seed of [3, 11, 29, 41]) {
    const near = waterLilyMesh(shape, seed, 1), far = waterLilyMesh(shape, seed, 2);
    assert.deepEqual(validateMesh(far), []);
    assert.deepEqual(far, waterLilyMesh(shape, seed, 2));
    assert.ok(triangles(far) <= triangles(near) / 2);
    const ratio = projectedCover(far, 0.005) / projectedCover(near, 0.005);
    assert.ok(ratio > 0.9 && ratio < 1.12, `seed ${seed}: cover ratio ${ratio}`);
    for (let pad = 0; pad < shape.patchPlants * shape.bladeCount; pad++) {
      for (const axis of [0, 2]) {
        const vertices = Array.from({ length: 6 }, (_, i) => far.positions[(pad * 6 + i) * 3 + axis]!);
        const centre = vertices.reduce((a, b) => a + b, 0) / vertices.length;
        assert.ok(Math.abs(centre - near.positions[pad * 30 + axis]!) < 1e-6);
      }
    }
  }
});

test("duckweed's far LOD is its mat in the patch's blended tone, lighter than the near mat", () => {
  const near = duckweedMesh(duckweed, 9, 0), far = duckweedMesh(duckweed, 9, 1);
  assert.ok(triangles(far) <= 12);
  assert.ok(far.colors![1]! > near.colors![1]!, "the far mat carries the fronds' share of light");
  // The fronds cover the patch: the near mesh's cover is about the mat's, loose fronds past its edge.
  assert.ok(projectedCover(near, 0.01) >= projectedCover(far, 0.01) * 0.95);
});

test("projected cover counts each covered cell once", () => {
  const square = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]), indices: new Uint32Array([0, 2, 1, 0, 3, 2]) };
  assert.ok(Math.abs(projectedCover(square, 0.01) - 1) < 0.03);
  const twice = { positions: square.positions, indices: new Uint32Array([0, 2, 1, 0, 3, 2, 0, 2, 1]) };
  assert.equal(projectedCover(twice, 0.01), projectedCover(square, 0.01));
});
