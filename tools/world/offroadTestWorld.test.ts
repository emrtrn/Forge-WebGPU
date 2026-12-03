// Ported from Forge WebGL tests/engine/offroadTestWorld.test.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// The level is this engine's model (samples/offroad, plan phase 8 F8-I); the terrain checks are Forge's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { NEUTRAL_SURFACE_SAMPLE, resolveSurfaceSample } from "../../src/engine/physics/surface/surfaceResponse.ts";
import { TerrainSurfaceSampler, worldTerrainSurfaceSource } from "../../src/engine/terrain/terrainSurface.ts";
import { generateOffroadTestWorld, offroadTestFiles, offroadTestFixtureFile, OFFROAD_TEST_START } from "./offroadTestWorld.ts";

const check = test;
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

check("offroad test level: committed files match the generator (rerun npm run world:offroad)", () => {
  const read = (path: string) => readFileSync(join(repoRoot, offroadTestFixtureFile(path)));
  for (const [path, bytes] of offroadTestFiles(generateOffroadTestWorld())) {
    assert.ok(read(path).equals(bytes), path);
  }
});

check("offroad test level: the road from the start crosses mud, snow and sand; fields and road are neutral", () => {
  const world = generateOffroadTestWorld();
  const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(world)!);
  const at = (x: number, z: number) => sampler.sampleAt([x, 0, z]);
  assert.deepEqual(at(...OFFROAD_TEST_START), NEUTRAL_SURFACE_SAMPLE, "the car starts on plain road");
  assert.deepEqual(at(0, -50), resolveSurfaceSample("mud"));
  assert.deepEqual(at(0, 10), resolveSurfaceSample("snow"));
  assert.deepEqual(at(0, 70), resolveSurfaceSample("sand"));
  assert.deepEqual(at(0, -20), NEUTRAL_SURFACE_SAMPLE, "road between patches");
  assert.deepEqual(at(60, -50), NEUTRAL_SURFACE_SAMPLE, "grass field beside a patch");
  const edge = at(0, -71.5)!;
  assert.ok(edge.frictionSlipScale < 1 && edge.frictionSlipScale > resolveSurfaceSample("mud").frictionSlipScale, "patch edges blend");
});
