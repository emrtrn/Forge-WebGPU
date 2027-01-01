import { bakeLaneStrips } from "../environment/snowTrackMap.ts";
import assert from "node:assert/strict";
import { test } from "vitest";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../environment/worldEnvironment.ts";
import { WorldEnvironmentController } from "../environment/worldEnvironmentController.ts";
import { WorldEnvironmentKey } from "../environment/worldEnvironmentRuntime.ts";
import { sampleSnowSurface } from "../environment/snowSurface.ts";
import { wheelGroundResistance } from "../physics/surface/softGroundResistance.ts";
import { createRoadTops } from "./roadTops.ts";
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
  // A road without a regional grid keeps the old wet profile even in snowy weather.
  assert.equal(soaked.terrain!.snowDepth, 0);
  now = weather(1, true);
  assert.equal(road.contactAt(at)!.materialId, "gravel");
  now = weather(0);
  assert.deepEqual(road.contactAt(at), dry);
  now = { ...weather(0), submerged: () => true };
  assert.equal(road.contactAt(at)!.materialId, "mud");
});

function snowyRoad(traffic: number) {
  const p = { lanes: 2, laneWidth: 3.5, half: 3.5, centre: 0, walks: [null, null] as const, path: false };
  const chunk = {
    positions: new Float32Array([-3.5, 1, 0, -3.5, 1, 10, 3.5, 1, 0]), indices: new Uint32Array([0, 1, 2]),
    uv: new Float32Array([-3.5, 0, -3.5, 10, 3.5, 0]), use: new Float32Array([1, traffic, 1, traffic, 1, traffic]), profile: 1,
  };
  const ground = { tracks: { strips: bakeLaneStrips(), tiles: [] }, tops: createRoadTops([chunk], [0, 0, 0], [p, p]), baseAt: () => .9 };
  return { chunk, ground };
}

test("a busy two-lane road changes grip and material under a wheel, and switching off restores untouched snow", () => {
  const { chunk, ground } = snowyRoad(.9);
  const surface = { material: "gravel", wet: null, softDepth: 0 };
  let current = weather(0);
  const road = createRoadSurfaceSampler(surface, () => current, () => ground);
  const point = [-1, 1, .5] as const;
  const line = road.contactAt(point)!, beside = road.contactAt([-1.75, 1, .5])!;
  assert.ok(line.terrain!.snowDepth < beside.terrain!.snowDepth);
  assert.ok(line.terrain!.snowShare < beside.terrain!.snowShare);
  assert.ok(line.profile.frictionSlipScale > beside.profile.frictionSlipScale);
  assert.ok(beside.terrain!.snowDepth < .05);
  assert.equal(beside.materialId, "gravel");
  assert.equal(line.materialId, "gravel");
  current = { ...current, settings: { ...current.settings, snowTraffic: 0 } };
  const old = createRoadSurfaceSampler(surface, () => current, () => ({
    ...ground, tops: createRoadTops([{ positions: chunk.positions, indices: chunk.indices }], [0, 0, 0]),
  }));
  assert.deepEqual(road.contactAt(point), old.contactAt(point));
  assert.equal(road.contactAt(point)!.terrain!.snowDepth, sampleSnowSurface(current.surface, current.settings,
    { position: point, normalY: 1, snowAccept: 1, road: 1 }).depth);
});

test("Doruk can roll at road speed across a tracked lane while untouched snow still resists", () => {
  const { ground } = snowyRoad(.5);
  const grid = { ...ground, mesh: { x: 0, z: 0, step: .25 } };
  let current = weather(0);
  const road = createRoadSurfaceSampler({ material: "stone", wet: null, softDepth: 0 }, () => current, () => grid);
  const resistance = (x: number) => {
    const contact = road.contactAt([x, 1, .6])!;
    return wheelGroundResistance(contact.profile, 10000, .05, .56, 40 / 3.6);
  };
  // The front and rear tyres straddle the narrower baked pair. Include the snow between grooves.
  for (const freshSnow of [0, 1]) {
    current = { ...current, surface: { ...current.surface, freshSnow } };
    for (const offset of [-1.025, -.9, 0, .9, 1.025]) assert.ok(resistance(-1.75 + offset) < 600);
  }
  const middle = road.contactAt([-1.75, 1, .6])!;
  assert.ok(middle.terrain!.snowDepth > .1 && middle.materialId === "snow");
  current = { ...weather(0), settings: { ...current.settings, snowTraffic: 0 } };
  assert.ok(resistance(-1) > 5000);
});

const tops = createRoadTops([{
  positions: new Float32Array([0, 1, 0, 0, 1, 10, 10, 1, 0]), indices: new Uint32Array([0, 1, 2]),
}], [0, 0, 0]);

test("snow blends back to the soaked road profile and stops under shelter, water and on unmarked raised roads", () => {
  let current = weather(1), base = .87;
  const surface = { material: "gravel", wet: "mud", softDepth: .1 };
  const mud = createRoadSurfaceSampler(surface, () => current).contactAt(at)!;
  const road = createRoadSurfaceSampler(surface, () => current, () => ({ tops, baseAt: () => base }));
  const full = road.contactAt(at)!;
  const sample = sampleSnowSurface(current.surface, current.settings, { position: at, normalY: 1, snowAccept: 1, road: 1 });
  assert.equal(full.terrain!.snowDepth, sample.depth);
  assert.equal(full.materialId, "snow");
  assert.deepEqual(full.terrain!.baseProfile, mud.profile);
  current = { ...current, surface: { ...current.surface, snowDepth: .035 } };
  const thin = road.contactAt(at)!;
  assert.equal(thin.materialId, "mud");
  assert.ok(thin.terrain!.snowShare > 0 && thin.terrain!.snowShare < 1);
  assert.notDeepEqual(thin.profile, mud.profile);
  assert.notDeepEqual(thin.profile, full.profile);
  current = weather(1, true);
  assert.equal(road.contactAt(at)!.terrain!.snowDepth, 0);
  current = { ...weather(1), submerged: () => true };
  assert.deepEqual(road.contactAt(at), mud);
  current = weather(1);
  base = .6;
  assert.deepEqual(road.contactAt(at), mud);
});

test("the bridge has the road's packed snow and grip even above an empty ground grid, only at deck height", () => {
  const { ground } = snowyRoad(.9);
  const mesh = { x: 0, z: 0, step: .25 };
  const raised = { ...ground, mesh: { ...mesh, profileAt: () => 0 }, baseAt: () => -4,
    tops: { ...ground.tops, decks: [{ id: "bridge", x: 0, z: 0, dx: 0, dz: 1, length: 10, half: 3.5 }] } };
  const surface = { material: "gravel", wet: null, softDepth: 0 };
  const road = createRoadSurfaceSampler(surface, () => weather(0), () => ({ ...ground, mesh }));
  const bridge = createRoadSurfaceSampler(surface, () => weather(0), () => raised);
  for (const x of [-1, -1.75, -2.5]) {
    const point = [x, 1, .6] as const;
    const normal = road.contactAt(point)!, upper = bridge.contactAt(point)!;
    assert.ok(normal.terrain!.snowDepth > 0);
    assert.equal(upper.terrain!.snowDeck, "bridge");
    assert.equal(upper.terrain!.snowDepth, normal.terrain!.snowDepth);
    assert.deepEqual(upper.profile, normal.profile);
    assert.equal(bridge.contactAt([x, -4, .6])!.terrain!.snowDepth, 0);
  }
});

test("hard roads use their own terrain's sampler only while driven snow covers the ground", () => {
  const services = createServices(), controller = new WorldEnvironmentController();
  controller.load({});
  controller.setWeatherDrivesSurface(true);
  services.provide(WorldEnvironmentKey, { controller, environment: WORLD_ENVIRONMENT_DEFAULTS });
  const residency = createTerrainResidency(services);
  const surface = { material: "gravel", wet: null, softDepth: 0 };
  residency.addRoads(["road"], surface, () => ({ tops, baseAt: () => .87 }));
  residency.addRoads(["other"], surface, () => null);
  assert.equal(residency.samplerFor("road"), undefined);
  controller.setSurface({ snowCoverage: .4, snowDepth: .3 });
  assert.ok(residency.samplerFor("road")!.contactAt(at)!.terrain!.snowDepth > 0);
  controller.setSurface({ snowCoverage: 0 });
  assert.equal(residency.samplerFor("road"), undefined);
  controller.setSurface({ snowCoverage: 1, snowDepth: .3 });
  assert.equal(residency.samplerFor("road")!.contactAt(at)!.materialId, "snow");
  assert.equal(residency.samplerFor("other")!.contactAt(at)!.terrain!.snowDepth, 0);
  assert.equal(residency.deformable(), false);
  assert.equal(residency.deformationAt(at), null);
  controller.setWeatherDrivesSurface(false);
  assert.equal(residency.samplerFor("road"), undefined);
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
