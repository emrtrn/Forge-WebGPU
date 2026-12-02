import assert from "node:assert/strict";
import { test } from "vitest";
import { submergedMesh } from "./grassSubmerged.ts";
import { meshBounds, validateMesh, type ProcMesh } from "./mesh.ts";

const hornwort = { height: 0.6, width: 0.025, bend: 0.4, shoots: 4, youngShoots: 0.2, dryBlades: 0.1 };
const milfoil = { height: 0.9, width: 0.035, bend: 0.3, shoots: 3, headColor: "#ff00ff" };
const triangles = (mesh: ProcMesh) => mesh.indices.length / 3;

test("submerged forms are deterministic, valid and budgeted in both LODs", () => {
  for (const seed of [3, 11, 29]) {
    for (const [form, shape] of [["hornwort", hornwort], ["milfoil", milfoil]] as const) {
      const lods = [submergedMesh(form, shape, seed, 0), submergedMesh(form, shape, seed, 1)];
      lods.forEach((mesh, lod) => {
        assert.deepEqual(validateMesh(mesh), []);
        assert.deepEqual(submergedMesh(form, shape, seed, lod), mesh, "same seed, same mesh");
        assert.ok(triangles(mesh) > 0 && triangles(mesh) <= [3000, 300][lod]!, `${form} lod ${lod}: ${triangles(mesh)} triangles`);
      });
      assert.ok(triangles(lods[1]!) * 8 < triangles(lods[0]!), "LOD 1 is far lighter");
    }
  }
});

test("a submerged plant stands on the bed, no taller than its stems and leaves reach", () => {
  for (const [form, shape] of [["hornwort", hornwort], ["milfoil", milfoil]] as const) {
    for (const lod of [0, 1]) {
      const bounds = meshBounds(submergedMesh(form, shape, 7, lod));
      assert.ok(bounds.min[1] > -0.005, `${form} lod ${lod}: lowest ${bounds.min[1]}`);
      assert.ok(bounds.max[1] < shape.height * 1.1 + shape.width * 1.2, `${form} lod ${lod}: highest ${bounds.max[1]}`);
      assert.ok(bounds.max[1] > shape.height * 0.5, `${form} lod ${lod}: rises`);
    }
  }
});

test("milfoil's top whorls take the head colour, its lower ones do not", () => {
  const mesh = submergedMesh("milfoil", { ...milfoil, dryBlades: 0 }, 5, 0);
  const top = meshBounds(mesh).max[1];
  let tipRed = 0, lowRed = 0;
  for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
    const [r, g] = [mesh.colors![vertex * 4]!, mesh.colors![vertex * 4 + 1]!];
    const y = mesh.positions[vertex * 3 + 1]!;
    if (y > top * 0.95 && r > g) tipRed++;
    if (y < top * 0.4 && r > g) lowRed++;
  }
  assert.ok(tipRed > 0, "tips tinted");
  assert.equal(lowRed, 0, "lower whorls green");
});
