// Ported from Forge WebGL tests/engine/offroadTestWorld.test.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
// The level is this engine's model (samples/offroad, plan phase 8 F8-I); the terrain checks are Forge's.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { NEUTRAL_SURFACE_SAMPLE, resolveSurfaceSample } from "../../src/engine/physics/surface/surfaceResponse.ts";
import { buildTerrainPuddle, samplePuddleWater } from "../../src/engine/terrain/terrainPuddle.ts";
import { puddleRegionAroundSeed } from "../../src/engine/terrain/puddleBed.ts";
import { TerrainSurfaceSampler, worldTerrainSurfaceSource } from "../../src/engine/terrain/terrainSurface.ts";
import { generateOffroadTestWorld, offroadTestFiles, offroadTestFixtureFile, offroadTestLevel, OFFROAD_TEST_PUDDLE, OFFROAD_TEST_START } from "./offroadTestWorld.ts";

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

check("8i: the authored puddle fills the side basin and weather is opt-in on the test route", () => {
  const world = generateOffroadTestWorld();
  const actors = offroadTestLevel(world).actors;
  const puddle = actors.find((actor) => actor.name === "Wheel Ripple Puddle")!;
  assert.ok(puddle.class === null);
  const [x, y, z] = puddle.transform.p;
  const region = puddleRegionAroundSeed(world.def, [x, z], OFFROAD_TEST_PUDDLE.size, y);
  const water = buildTerrainPuddle(region, world.heightAt);
  assert.equal(water.status, "ready");
  assert.ok(water.area > 25, `driveable wet area, got ${water.area} m²`);
  for (const dx of [-1.025, .9]) for (const dz of [-2.1, 2.1]) {
    assert.ok(samplePuddleWater(water, x + dx, z + dz), "the basin fits all four tyres");
  }
  assert.equal(samplePuddleWater(water, 0, z), null);
  assert.equal(puddle.components?.puddle?.followWeather, false);
  const environment = actors.find((actor) => actor.name === "World Environment");
  assert.ok(environment?.class === null);
  const weather = environment.components.environment?.surface;
  assert.equal((weather as { weatherDrivesSurface?: boolean } | undefined)?.weatherDrivesSurface, true);
  assert.equal(world.def.layers.find((layer) => layer.id === "dirt")?.weather?.wetPhysicalMaterial, "mud");
});

check("8i: the K-180 class references the packaged model, wheel nodes and dent nodes", () => {
  const directory = join(repoRoot, "content/packs/vehicles/doruk-k180");
  const json = (file: string) => JSON.parse(readFileSync(join(directory, file), "utf8"));
  const model = json("DorukK180.glb.meta.json"), vehicle = json("DorukK180.vehicle.json");
  const actor = json("DorukK180.json"), damage = json("DorukK180.deformable.json");
  const glb = readFileSync(join(directory, "DorukK180.glb"));
  const scene = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as { nodes: { name: string }[] };
  const nodes = new Set(scene.nodes.map(({ name }) => name));
  assert.equal(actor.components.vehicle.model, model.id);
  assert.equal(actor.components.vehicle.definition, vehicle.id);
  assert.equal(actor.components.deformable.asset, damage.id);
  assert.equal(damage.model, model.id);
  assert.equal(vehicle.wheels.length, 4);
  for (const wheel of vehicle.wheels) assert.ok(nodes.has(wheel.visualNode), wheel.visualNode);
  for (const part of damage.parts) {
    assert.equal(part.detach.enabled, false, part.id);
    for (const node of part.nodes) assert.ok(nodes.has(node), node);
  }
  for (const side of ["Left", "Right"]) assert.equal(actor.components[`headlight${side}`].type, "forge.spotLight@1");
});
