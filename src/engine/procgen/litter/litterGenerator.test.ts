import assert from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { validateMesh } from "../mesh.ts";
import { generateLitter, normalizeLitterParams } from "./litterGenerator.ts";

const treeRecipe = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../../content/packs/starter/procgen/trees/${name}.treerecipe.json`, import.meta.url), "utf8")) as Record<string, unknown>;
const rockRecipe = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../../content/packs/starter/procgen/rocks/${name}.rockrecipe.json`, import.meta.url), "utf8")) as Record<string, unknown>;

test("litter generates valid low-poly meshes for leaves, cones, twigs, and pebbles", () => {
  for (const kind of ["leaves", "cones", "twigs", "pebbles"] as const) {
    const result = generateLitter({ seed: 2, kind });
    assert.ok(result.ok, `${kind} failed`);
    assert.equal(result.lods.length, 2);
    for (const lod of result.lods) {
      assert.deepStrictEqual(validateMesh(lod), []);
      assert.ok(lod.colors && lod.colors.length === (lod.positions.length / 3) * 4);
    }
    assert.ok(result.stats[0]!.triangles > result.stats[1]!.triangles);
    assert.deepStrictEqual(generateLitter({ seed: 2, kind }), result);
  }
});

test("litter linked to a tree or rock inherits species traits", () => {
  const oak = treeRecipe("Oak");
  const pine = treeRecipe("Pine");
  const rounded = rockRecipe("RockRounded");

  const oakParams = normalizeLitterParams({ kind: "leaves", primaryColor: null, secondaryColor: null }, { linkedTree: oak });
  const pineParams = normalizeLitterParams({ kind: "leaves" }, { linkedTree: pine });
  assert.equal(oakParams.leafShape, "lobed");
  assert.equal(pineParams.leafShape, "needle");
  assert.notEqual(oakParams.primaryColor, pineParams.primaryColor);

  const pebbles = generateLitter({ seed: 1, kind: "pebbles" }, { linkedRock: rounded });
  assert.ok(pebbles.ok);
  assert.equal(pebbles.lods.length, 2);
  assert.equal(generateLitter({ kind: "pebbles", count: 18, lods: [2, 1] }).ok, false);
});
