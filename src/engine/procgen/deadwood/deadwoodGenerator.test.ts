import assert from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { validateMesh } from "../mesh.ts";
import { generateDeadwood } from "./deadwoodGenerator.ts";

const treeRecipe = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`../../../../content/packs/starter/procgen/trees/${name}.treerecipe.json`, import.meta.url), "utf8")) as Record<string, unknown>;

test("deadwood generates valid watertight LODs and convex hull collider for stump, log, and branch", () => {
  for (const kind of ["stump", "log", "branch"] as const) {
    for (const cutStyle of ["sawn", "broken"] as const) {
      const result = generateDeadwood({ seed: 3, kind, cutStyle, branches: kind === "stump" ? 0 : 2 });
      assert.ok(result.ok, `${kind}/${cutStyle} failed`);
      assert.equal(result.lods.length, 3);
      assert.ok(result.collider !== null && result.collider.points.length >= 12);
      for (const lod of result.lods) {
        assert.deepStrictEqual(validateMesh(lod.bark), []);
        assert.ok(lod.bark.uvs.length === (lod.bark.positions.length / 3) * 2);
        if (lod.heartwood) {
          assert.deepStrictEqual(validateMesh(lod.heartwood), []);
          assert.ok(lod.heartwood.uvs.length === (lod.heartwood.positions.length / 3) * 2);
        }
      }
      assert.ok(result.stats[0]!.triangles > result.stats[1]!.triangles);
      assert.ok(result.stats[1]!.triangles >= result.stats[2]!.triangles);
      if (kind !== "stump") {
        // Fallen logs and branches rest grounded at -embedDepth.
        assert.ok(Math.abs(result.bounds.min[1] + (kind === "branch" ? 0.02 : 0.06)) < 1e-4);
      }
    }
  }
});

test("deadwood linked to a tree recipe derives trunk radius and flare deterministically", () => {
  const oak = treeRecipe("Oak");
  const birch = treeRecipe("Birch");
  const oakStump = generateDeadwood({ seed: 1, kind: "stump" }, { linkedTree: oak });
  const birchStump = generateDeadwood({ seed: 1, kind: "stump" }, { linkedTree: birch });
  assert.ok(oakStump.ok && birchStump.ok);
  const widthOf = (b: { min: readonly number[]; max: readonly number[] }) => b.max[0]! - b.min[0]!;
  assert.ok(widthOf(oakStump.bounds) > widthOf(birchStump.bounds) * 1.4, "Oak stump must be thicker than Birch stump");

  // Determinism: same inputs give identical buffers.
  const again = generateDeadwood({ seed: 1, kind: "stump" }, { linkedTree: oak });
  assert.deepStrictEqual(oakStump, again);
});
