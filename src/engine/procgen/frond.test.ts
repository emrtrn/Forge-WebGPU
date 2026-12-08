import assert from "node:assert/strict";
import { test } from "vitest";
import { generateFronds } from "./frond.ts";
import { meshBounds, validateMesh } from "./mesh.ts";

test("wide, shallow fronds keep their leaflets above the root plane at both LODs", () => {
  const shape = { height: 0.08, length: 3, width: 0.42, fronds: 12, leafletPairs: 16, leafColor: null };
  const [near, far] = generateFronds(shape, 17);
  for (const { mesh, wind } of [near, far]) {
    assert.deepEqual(validateMesh(mesh), []);
    assert.ok(meshBounds(mesh).min[1] >= 0);
    assert.equal(wind.length / 4, mesh.positions.length / 3);
  }
  assert.ok(far.mesh.indices.length < near.mesh.indices.length);
});
