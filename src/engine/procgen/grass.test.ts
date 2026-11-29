import assert from "node:assert/strict";
import { test } from "vitest";
import { generateGrass } from "./grass.ts";
import { meshBounds, validateMesh } from "./mesh.ts";

const shape = { height: 0.42, width: 0.037, bend: 0.62, bladeCount: 13 };

test("grass seeds change the tuft, stay within both budgets and pin ribbons at the root", () => {
  for (const seed of [1, 2, 3]) {
    const lods = generateGrass(shape, seed);
    assert.deepEqual(lods, generateGrass(shape, seed));
    assert.deepEqual(lods, generateGrass({ ...shape, form: "ribbon", shoots: 8 }, seed));
    assert.notDeepEqual(lods[0].mesh.positions, generateGrass(shape, seed + 1)[0].mesh.positions);
    for (const [{ mesh, wind }, vertices, triangles] of [[lods[0], 11, 117], [lods[1], 5, 18]] as const) {
      assert.equal(mesh.indices.length / 3, triangles);
      for (let root = 0; root < mesh.positions.length / 3; root += vertices) {
        assert.equal(mesh.positions[root * 3 + 1], 0);
        assert.equal(mesh.positions[(root + 1) * 3 + 1], 0);
        for (const component of [0, 1, 3]) assert.equal(wind[root * 4 + component], 0);
        assert.equal(wind[(root + vertices - 1) * 4], 1);
      }
    }
    assert.equal(meshBounds(lods[0].mesh).min[1], 0);
  }
});

test("low meadow cover spreads its roots and cuts geometry in both LODs", () => {
  const recipe = { ...shape, form: "ground-mat" as const, height: 0.11, width: 0.018, bend: 0.84, bladeCount: 10 };
  const lods = generateGrass(recipe, 31);
  assert.deepEqual(lods, generateGrass(recipe, 31));
  assert.equal(lods[0].mesh.indices.length / 3, 50);
  assert.equal(lods[1].mesh.indices.length / 3, 15);
  const bounds = meshBounds(lods[0].mesh);
  assert.ok(bounds.max[0] - bounds.min[0] > 0.28);
  assert.ok(bounds.max[1] < 0.14);
  assert.deepEqual(validateMesh(lods[0].mesh), []);
  assert.deepEqual(validateMesh(lods[1].mesh), []);
});

test("meadow forms retain their stems, colour and valid wind data across seeded LODs", () => {
  for (const form of ["clover", "wildflower", "seed-head", "rosette", "bellflower", "umbel"] as const) {
    const recipe = { ...shape, form, height: 0.31, width: 0.014, shoots: 5 };
    const lods = generateGrass(recipe, 23);
    assert.deepEqual(lods, generateGrass(recipe, 23));
    assert.notDeepEqual(lods[0].mesh.positions, generateGrass(recipe, 61)[0].mesh.positions);
    assert.ok(lods[0].mesh.indices.length > lods[1].mesh.indices.length);
    const height = meshBounds(lods[0].mesh).max[1];
    assert.ok(Math.abs(height - meshBounds(lods[1].mesh).max[1]) < 0.025);
    for (const { mesh, wind } of lods) {
      assert.deepEqual(validateMesh(mesh), []);
      assert.equal(wind.length, mesh.positions.length / 3 * 4);
      assert.equal(mesh.colors?.length, wind.length);
      assert.equal(meshBounds(mesh).min[1], 0);
      assert.equal(wind[0], 0);
    }
  }
});
