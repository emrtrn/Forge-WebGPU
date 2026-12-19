import assert from "node:assert/strict";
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
      } else {
        assert.deepEqual(result.contacts, []);
      }
    }
  }
});

test("fallen deadwood contacts follow the grounded main trunk and enclose its XZ projection", () => {
  for (const kind of ["log", "branch"] as const) {
    for (const seed of [1, 3]) {
      const input = { kind, seed, branches: 0 };
      const result = generateDeadwood(input);
      const withStubs = generateDeadwood({ ...input, branches: 2 });
      assert.ok(result.ok && withStubs.ok);
      assert.equal(result.contacts.length, 7);
      assert.ok(result.contacts.every(Number.isFinite));
      const [ax, ay, az, bx, by, bz, halfWidth] = result.contacts as [number, number, number, number, number, number, number];
      assert.ok(ax < 0 && bx > 0 && ay < by && halfWidth > 0);
      assert.deepEqual(withStubs.contacts, result.contacts);
      assert.deepEqual(generateDeadwood(input), result);

      const length = Math.hypot(bx - ax, bz - az);
      const dx = (bx - ax) / length, dz = (bz - az) / length;
      let minA = Infinity, minB = Infinity;
      // LOD0 rings are roughly 0.3 m apart; a half-ring neighbourhood samples
      // the underside with up to a few centimetres of taper and lobe error.
      const neighbourhood = 0.2;
      const tolerance = kind === "log" ? 0.04 : 0.02;
      for (const mesh of [result.lods[0]!.bark, result.lods[0]!.heartwood]) {
        if (!mesh) continue;
        for (let i = 0; i < mesh.positions.length; i += 3) {
          const x = mesh.positions[i]!, y = mesh.positions[i + 1]!, z = mesh.positions[i + 2]!;
          const along = (x - ax) * dx + (z - az) * dz;
          assert.ok(Math.abs((z - az) * dx - (x - ax) * dz) <= halfWidth + 1e-6);
          if (Math.abs(along) <= neighbourhood) minA = Math.min(minA, y);
          if (Math.abs(along - length) <= neighbourhood) minB = Math.min(minB, y);
        }
      }
      assert.ok(Math.abs(minA - ay) <= tolerance, `${kind}/${seed}: thick end ${minA} vs ${ay}`);
      assert.ok(Math.abs(minB - by) <= tolerance, `${kind}/${seed}: thin end ${minB} vs ${by}`);
    }
  }
});

test("straight deadwood contacts are inset by six percent at both ends", () => {
  const result = generateDeadwood({ kind: "log", length: 5, bend: 0, branches: 0 });
  assert.ok(result.ok);
  const [ax, , az, bx, , bz] = result.contacts as [number, number, number, number, number, number, number];
  assert.ok(Math.abs(Math.hypot(ax, az) - 2.2) < 1e-6);
  assert.ok(Math.abs(Math.hypot(bx, bz) - 2.2) < 1e-6);
  assert.ok(Math.abs(Math.hypot(bx - ax, bz - az) - 4.4) < 1e-6);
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
