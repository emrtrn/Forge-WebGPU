import assert from "node:assert/strict";
import { test } from "vitest";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../environment/worldEnvironment.ts";
import { createRoadSurfaceSampler, roadSurfaceResponds } from "./roadSurface.ts";
import { createTerrainResidency } from "./terrainResidency.ts";
import type { TerrainContactWeather } from "./terrainSurface.ts";
import { WaterSurfaceLevelKey } from "../water/waterSurfaceQueries.ts";
import { createServices } from "../../core/index.ts";

const at = [3, 1, 4] as const;
const weather = (wetness: number, sheltered = false): TerrainContactWeather => ({
  surface: { snowCoverage: 1, snowDepth: 0.3, wetness, puddleFill: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface, sheltered: () => sheltered,
});

test("an earth road turns to shallow mud as it soaks and back as it dries", () => {
  let now: TerrainContactWeather | null = null;
  const road = createRoadSurfaceSampler({ material: "gravel", wet: "mud", softDepth: 0.1 }, () => now);
  const dry = road.contactAt(at)!;
  assert.deepEqual([dry.materialId, road.deformationAt(at), road.deformable], ["gravel", null, true]);
  now = weather(0.3);
  const damp = road.contactAt(at)!;
  now = weather(1);
  const soaked = road.contactAt(at)!;
  assert.equal(soaked.materialId, "mud");
  assert.ok(soaked.profile.frictionSlipScale < damp.profile.frictionSlipScale && damp.profile.frictionSlipScale < dry.profile.frictionSlipScale);
  assert.equal(road.deformationAt(at)!.maxDepth, 0.1);
  // Snow lies on a road as a covering, not as a layer a wheel sinks into; a roof keeps the rain off.
  assert.equal(soaked.terrain!.snowDepth, 0);
  now = weather(1, true);
  assert.equal(road.contactAt(at)!.materialId, "gravel");
  now = weather(0);
  assert.deepEqual(road.contactAt(at), dry);
  now = { ...weather(0), submerged: () => true };
  assert.equal(road.contactAt(at)!.materialId, "mud");
});

test("water soaks the ground in a level without a World Environment", () => {
  const services = createServices();
  services.provide(WaterSurfaceLevelKey, (x) => x > 0 ? 2 : null);
  const residency = createTerrainResidency(services);
  residency.addRoads(["ford"], { material: "gravel", wet: "mud", softDepth: 0.1 });
  const ford = residency.samplerFor("ford")!;
  assert.deepEqual([[3, 1, 4], [3, 3, 4], [-3, 1, 4]].map(([x, y, z]) => ford.contactAt([x!, y!, z!])!.materialId), ["mud", "gravel", "gravel"]);
});

test("a soft road is soft when dry, a hard one keeps its collider's material", () => {
  const sand = createRoadSurfaceSampler({ material: "sand", wet: null, softDepth: 0 }, () => null);
  assert.equal(sand.deformationAt(at)!.maxDepth, 0.15);
  assert.ok(roadSurfaceResponds({ material: "sand", wet: null, softDepth: 0 }));
  // A thin layer over the compacted bed rolls easier than loose sand; a deeper one than the material's own, no harder.
  const rolling = (softDepth: number): number => createRoadSurfaceSampler({ material: "sand", wet: null, softDepth }, () => null).contactAt(at)!.profile.rollingResistance;
  assert.ok(Math.abs(rolling(0.06) / rolling(0) - 0.4) < 1e-9);
  assert.equal(rolling(0.3), rolling(0));
  for (const material of ["gravel", "stone", null]) assert.ok(!roadSurfaceResponds({ material, wet: null, softDepth: 0.1 }));
  assert.ok(roadSurfaceResponds({ material: "gravel", wet: "mud", softDepth: 0 }));
});
