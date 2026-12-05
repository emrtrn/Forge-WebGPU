import { readFile } from "node:fs/promises";
import { test, expect } from "vitest";
import { fractureDefFromAsset } from "../../src/engine/physics/damageAssets.ts";
import { decodeFractureBake, encodeFractureBake } from "../../src/engine/physics/fracture/fractureBinary.ts";
import { bakeFractureSource, fractureBakeKey, fractureSourceMesh } from "../../src/engine/physics/fracture/fractureModel.ts";
import { normalizeJsonAsset } from "../../src/core/index.ts";
import { FractureAsset } from "../../src/features/damage/schema.ts";
import { readGlbDamageMeshes } from "./glbDamageMeshes.ts";

test("a persisted Offroad fracture retains render geometry, colliders and support links", async () => {
  const source = new URL("../../samples/offroad/content/forge/starter-content/StaticMeshes/Destructible/SM_BreakableWall.glb", import.meta.url);
  const [glb, document] = await Promise.all([readFile(source), readFile(new URL("SM_BreakableWall.fracture.json", source), "utf8")]);
  const values = normalizeJsonAsset(FractureAsset, JSON.parse(document), { strict: true }).value!;
  const mesh = fractureSourceMesh(readGlbDamageMeshes(glb));
  const def = fractureDefFromAsset(values);
  const baked = bakeFractureSource(mesh, def);
  const key = fractureBakeKey(mesh, def);
  const bytes = encodeFractureBake(key, baked);
  expect(baked.chunks.length).toBeGreaterThan(1);
  expect(baked.links.length).toBeGreaterThan(0);
  expect(decodeFractureBake(bytes, key)).toEqual(baked);
  expect(decodeFractureBake(bytes, fractureBakeKey(mesh, { ...def, seed: def.seed + 1 }))).toBeNull();
  expect(decodeFractureBake(bytes.subarray(0, -4), key)).toBeNull();
});
