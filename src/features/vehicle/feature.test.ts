import { expect, test, vi } from "vitest";
import assert from "node:assert/strict";
import type { SaveGameDoc } from "../../core/index.ts";
import { actorId, assetId, levelId } from "../../core/level/testKit.ts";
import { CheckpointKey } from "../../engine/persistence/checkpointService.ts";
import { createMemoryStorageAdapter, SaveGameStore } from "../../engine/persistence/saveGameStore.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { PhysicsRuntimeKey, StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { triangleMeshPrimitive } from "../../engine/physics/triangleMeshCollider.ts";
import { createRoadTops } from "../../engine/terrain/roadTops.ts";
import { wheelSurfaceFeedback } from "../../engine/physics/surface/wheelSurfaceFx.ts";
import { resolveSurfaceSample } from "../../engine/physics/surface/surfaceResponse.ts";
import { AudioServiceKey } from "../../engine/audio/worldAudio.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { TerrainDeformationKey } from "../../engine/terrain/terrainDeformation.ts";
import { TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { PuddleSurfaceLevelKey, WaterSurfaceLevelKey } from "../../engine/water/waterSurfaceQueries.ts";
import { bootGame, type BootOptions } from "../../runtime/boot.ts";
import { AudioSubsystem } from "../../runtime/audio/audioSubsystem.ts";
import physicsFeature from "../physics/feature.ts";
import terrainFeature from "../terrain/feature.ts";
import environmentFeature from "../world-environment/feature.ts";
import vehicleFeature from "./feature.ts";

const car = {
  id: actorId("3"), name: "Car", transform: { p: [0, 0.8, -6] },
  components: {
    chassis: { type: "forge.collider@1", motion: "dynamic", size: [1.53, 0.48, 3.15], mass: 1150, parent: null },
    vehicle: { type: "forge.vehicle@1", parent: null },
  },
};
const ground = {
  id: actorId("4"), name: "World Terrain",
  components: { terrain: { type: "forge.terrain@2", parent: null, data: assetId("3") } },
};
const environment = {
  id: actorId("5"), name: "Weather", spatiallyLoaded: false,
  components: { environment: { type: "forge.worldEnvironment@3", surface: { weatherDrivesSurface: true } } },
};
const roof = {
  id: actorId("6"), name: "Roof", transform: { p: [8, 4, 0] },
  components: { roof: { type: "forge.collider@1", motion: "static", size: [4, .5, 4], parent: null } },
};

interface DriveOptions {
  readonly throttle?: number;
  readonly frames?: number;
  /** Plays through a checkpoint on this store, starting from `initialSlot` and saving to `saveSlot` before it stops. */
  readonly store?: SaveGameStore<SaveGameDoc>;
  readonly initialSlot?: string;
  readonly saveSlot?: string;
  /** A point whose track depth is reported. */
  readonly probe?: readonly [number, number];
}

async function openDrive(material: string | null, { store, initialSlot }: DriveOptions, liveWeather = false, wetMaterial?: string) {
  let pending: ((time: number) => void) | undefined;
  const options = {
    strict: true,
    features: [physicsFeature, terrainFeature, vehicleFeature, ...(liveWeather ? [environmentFeature] : [])],
    loadLevel: async () => ({ level: { schema: "forge.level/1", id: levelId("1"), actors: [ground, car, ...(liveWeather ? [environment, roof] : [])] } }),
    headlessTerrain: async () => {
      const document = createFlatWorldTerrain({ name: "Test", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
      if (material) document.def.layers[0] = { ...document.def.layers[0]!, physicalMaterial: material };
      if (wetMaterial) document.def.layers[0] = { ...document.def.layers[0]!, weather: { wetPhysicalMaterial: wetMaterial } };
      return document;
    },
    screen: { info: () => {}, error: ({ title, message }) => { throw new Error(`${title} ${message}`); }, clear: () => {} },
    scheduler: { request: (frame) => { pending = frame; return 1; }, cancel: () => { pending = undefined; } },
    ...(store ? { checkpoint: { store, ...(initialSlot ? { initialSlot } : {}) } } : {}),
  } satisfies BootOptions;
  const game = (await bootGame(options))!;
  let frame = 0;
  const advance = (frames: number) => {
    for (let i = 0; i < frames; i += 1) pending!(frame++ * 1000 / 60);
  };
  return { game, advance };
}

/** Drives the reference car straight ahead for two seconds over a flat terrain painted with `material` (or none). */
async function drive(material: string | null, { throttle = 1, frames = 120, store, initialSlot, saveSlot, probe }: DriveOptions = {}) {
  const { game, advance } = await openDrive(material, { ...(store ? { store } : {}), ...(initialSlot ? { initialSlot } : {}) });
  advance(1);
  const world = game.world;
  world.services.require(VehicleServiceKey).input(car.id, { throttle, brake: 0, steer: 0, handbrake: false });
  advance(frames);
  const deformation = world.services.require(TerrainDeformationKey);
  const state = world.services.require(VehicleServiceKey).state(car.id)!;
  // Mud keeps its ruts: halfway between where the front left tyre started and where it is now.
  const [x, , z] = state.wheels[0]!.hardPoint!;
  const startZ = car.transform.p[2]! + state.wheels[0]!.position[2];
  const rutAt = [x, (startZ + z) / 2] as const;
  const result = {
    snapshot: deformation.snapshot(), state, rutAt, rut: deformation.sample(...rutAt).depth,
    rutRipples: deformation.rutRipples().length,
    probed: probe ? deformation.sample(...probe).depth : 0,
    saved: saveSlot ? world.services.require(CheckpointKey).save(saveSlot) : false,
  };
  game.stop();
  return result;
}

test("vehicle wheels leave tracks in a deformable terrain layer and the window follows the car", async () => {
  const { snapshot, state, rut, rutRipples } = await drive("mud");
  expect(snapshot).not.toBeNull();
  expect(snapshot!.activeCells).toBeGreaterThan(0);
  expect(snapshot!.maxDepth).toBeGreaterThan(0);
  expect(snapshot!.stampedWheels).toBeGreaterThan(0);
  const [x, , z] = state.wheels[0]!.hardPoint!;
  expect(Math.hypot(snapshot!.centre[0] - x, snapshot!.centre[1] - z)).toBeLessThan(3);
  expect(rut).toBeGreaterThan(0);
  expect(rutRipples).toBeGreaterThan(0);
});

test("only the authored drag slows a vehicle in the air, not a loose body's damping", async () => {
  const { game, advance } = await openDrive(null, {});
  advance(2);
  const { physics } = game.world.services.require(PhysicsRuntimeKey);
  const id = physics.vehicleEntityIds()[0]!;
  const drag = physics.vehicleDefinition(id)!.aerodynamics.dragCoefficient * 30 ** 2 / physics.vehicleDefinition(id)!.massKg;
  physics.restoreVehicle(id, { position: [0, 20, -20], rotation: [0, 0, 0], scale: [1, 1, 1] },
    { linearVelocity: [0, 0, 30], angularVelocity: [0, 0, 0], handbrake: false, drivetrain: null });
  advance(30);
  // Half a second: the default damping of 0.12 / s would take 1.7 m/s.
  expect(30 - physics.vehicleMotion(id)!.linearVelocity[2]).toBeLessThan(drag * 0.5 + 0.1);
  game.stop();
});

test("dry sand forms ruts without producing standing-water waves", async () => {
  const { rut, rutRipples } = await drive("sand");
  expect(rut).toBeGreaterThan(0);
  expect(rutRipples).toBe(0);
});

test("a terrain without deformable layers keeps no track window", async () => {
  const { snapshot, rut } = await drive(null);
  expect(snapshot).toBeNull();
  expect(rut).toBe(0);
});

test("rain makes firm terrain take mud ruts and drying keeps the ruts without stamping fresh firm ground", async () => {
  const { game, advance } = await openDrive(null, {}, true, "mud");
  const { services } = game.world;
  const weather = services.require(WorldEnvironmentKey).controller;
  const tracks = services.require(TerrainDeformationKey);
  const vehicle = services.require(VehicleServiceKey);
  try {
    advance(30);
    vehicle.input(car.id, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    advance(15);
    expect(tracks.field()!.stats().activeCellCount).toBe(0);
    expect(vehicle.state(car.id)!.wheels.every((wheel) => (wheel.sinkDepth ?? 0) === 0)).toBe(true);

    weather.setWeather("rain");
    weather.setSurface({ wetness: 1 });
    advance(45);
    const wet = tracks.field()!.stats();
    expect(wet.activeCellCount).toBeGreaterThan(0);
    expect(wet.maxDepth).toBeGreaterThan(.02);
    expect(vehicle.state(car.id)!.wheels.some((wheel) => (wheel.sinkDepth ?? 0) > .01)).toBe(true);

    weather.setWeather("clear");
    weather.setSurface({ wetness: 0, puddleFill: 0 });
    advance(12);
    expect(tracks.snapshot()!.stampedWheels).toBe(0);
    expect(tracks.field()!.stats().maxDepth).toBe(wet.maxDepth);
  } finally {
    game.stop();
  }
});

test("snow accumulates around a stopped car and shallow snow supports the tyres after real travel", async () => {
  const { game, advance } = await openDrive(null, {}, true);
  const { services } = game.world;
  const weather = services.require(WorldEnvironmentKey).controller;
  const vehicle = services.require(VehicleServiceKey);
  const pose = () => game.world.context.actor(car.id)!.transform.p;
  const park = { throttle: 0, brake: 0, steer: 0, handbrake: true };
  try {
    vehicle.input(car.id, park);
    advance(120);
    const parked = [...pose()];
    weather.setWeather("snow");
    weather.setSurface({ snowCoverage: 1, snowDepth: .14 });
    advance(90);
    expect(Math.abs(pose()[1] - parked[1]!)).toBeLessThan(.015);
    expect(vehicle.state(car.id)!.wheels.every((wheel) => (wheel.sinkDepth ?? 0) >= -.005)).toBe(true);

    vehicle.input(car.id, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    advance(300);
    expect(pose()[2] - parked[2]!).toBeGreaterThan(1);
    expect(vehicle.state(car.id)!.wheels.some((wheel) => (wheel.sinkDepth ?? 0) < -.025)).toBe(true);

    vehicle.input(car.id, park);
    advance(100);
    const onSnow = [...pose()];
    weather.setSurface({ snowDepth: .45 });
    advance(80);
    expect(pose()[1] - onSnow[1]!).toBeLessThan(.015);
    weather.setWeather("clear");
    weather.setSurface({ snowDepth: 0, snowCoverage: 0 });
    advance(80);
    expect(pose()[1]).toBeLessThan(onSnow[1]! - .015);
  } finally {
    game.stop();
  }
});

test("a snowy soft road supports moving tyres and only the snow takes their ruts", async () => {
  const { game, advance } = await openDrive(null, {}, true);
  const { services } = game.world;
  const vehicle = services.require(VehicleServiceKey);
  const tracks = services.require(TerrainDeformationKey);
  const id = "road:test", origin: [number, number, number] = [0, .12, 0];
  const positions = new Float32Array([-4, 0, -20, -4, 0, 20, 4, 0, -20, 4, 0, 20]);
  const indices = new Uint32Array([0, 1, 2, 2, 1, 3]);
  const tops = createRoadTops([{ positions, indices }], origin);
  try {
    services.require(StaticCollisionSourceKey).add(id, ground.id, "terrain", origin, triangleMeshPrimitive(positions, indices), "mud");
    services.require(TerrainResidencyKey).addRoads([id], { material: "mud", wet: null, softDepth: .1 }, () => ({ tops, baseAt: () => 0 }));
    services.require(WorldEnvironmentKey).controller.setSurface({ snowCoverage: 1, snowDepth: .14 });
    advance(30);
    vehicle.input(car.id, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    advance(100);
    const wheels = vehicle.state(car.id)!.wheels;
    assert.ok(wheels.some(w => w.groundEntityId === id && (w.sinkDepth ?? 0) < 0));
    assert.ok(tracks.snowField()!.stats().maxDepth > 0);
    assert.equal(tracks.field()!.stats().activeCellCount, 0);
  } finally {
    game.stop();
  }
});

test("deep snow resists wheelspin without lifting a car that cannot advance", async () => {
  const { game, advance } = await openDrive(null, {}, true);
  const { services } = game.world;
  const weather = services.require(WorldEnvironmentKey).controller;
  const vehicle = services.require(VehicleServiceKey);
  const pose = () => game.world.context.actor(car.id)!.transform.p;
  try {
    vehicle.input(car.id, { throttle: 0, brake: 0, steer: 0, handbrake: true });
    advance(120);
    const [x, y, z] = pose();
    weather.setSurface({ snowCoverage: 1, snowDepth: .85 });
    advance(80);
    vehicle.input(car.id, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    advance(120);
    expect(Math.hypot(pose()[0] - x, pose()[2] - z)).toBeLessThan(.1);
    expect(pose()[1] - y).toBeLessThan(.015);
    const state = vehicle.state(car.id)!;
    expect(state.wheels.every((wheel) => (wheel.sinkDepth ?? 0) >= -.005)).toBe(true);
    expect(state.wheels.some((wheel) => (wheel.tractionSlip ?? 0) > .2)).toBe(true);
  } finally {
    game.stop();
  }
});

test("W8 and 8c: snow grip and feedback share a contact while a separate rut holds the wheel above the collider", async () => {
  const { game, advance } = await openDrive(null, {}, true);
  const { services } = game.world;
  const audio = new AudioSubsystem();
  const play = vi.spyOn(audio, "play");
  services.provide(AudioServiceKey, audio);
  const weather = services.require(WorldEnvironmentKey).controller;
  const vehicle = services.require(VehicleServiceKey);
  const { physics, ids } = services.require(PhysicsRuntimeKey);
  const deformation = services.require(TerrainDeformationKey);
  try {
    advance(30);
    const chassis = [...ids(car.id)][0]!;
    const groundId = vehicle.state(car.id)!.wheels[0]!.groundEntityId!;
    const residency = services.require(TerrainResidencyKey);
    const terrain = residency.samplerFor(groundId)!;
    expect(terrain.contactAt([0, 0, 0])!.materialId).toBeNull();
    weather.setSurface({ snowCoverage: 1, snowDepth: .3 });
    let waterLevel: number | null = .2;
    let puddleLevel: number | null = .1;
    services.provide(WaterSurfaceLevelKey, (x) => x === -4 ? waterLevel : null);
    services.provide(PuddleSurfaceLevelKey, (x) => x === -8 ? puddleLevel : null);
    for (const x of [8, -4, -8]) expect(terrain.contactAt([x, 0, 0])!.terrain!.snowDepth).toBe(0);
    expect(terrain.contactAt([0, 0, 0])!.terrain!.snowDepth).toBeCloseTo(.3);
    waterLevel = null;
    puddleLevel = null;
    expect(terrain.dominantMaterialAt([-4, 0, 0])).toBe("snow");
    expect(terrain.dominantMaterialAt([-8, 0, 0])).toBe("snow");

    weather.setSurface({ snowDepth: .14 });
    vehicle.input(car.id, { throttle: 1, brake: 0, steer: 0, handbrake: false });
    advance(80);
    const state = vehicle.state(car.id)!;
    const index = state.wheels.findIndex((wheel) => wheel.inContact && (wheel.tractionSlip ?? 0) > .01);
    expect(index).toBeGreaterThanOrEqual(0);
    const contact = physics.vehicleWheelSurface(chassis, index)!;
    expect(contact.profile).toEqual(resolveSurfaceSample("snow"));
    expect(contact.terrain!.snowDepth).toBeGreaterThan(.1);
    const feedback = wheelSurfaceFeedback(contact, { inContact: true, wheelSpeed: 4, groundSpeed: 4, chassisSpeed: 4 });
    expect(feedback.effect).toBe("starter-fx-snow-dust");
    expect(feedback.emissionRate).toBeGreaterThan(0);
    expect(play).toHaveBeenCalledWith(feedback.sound, expect.objectContaining({ loop: true, spatial: true }));
    expect(state.wheels.some((wheel) => (wheel.sinkDepth ?? 0) < 0)).toBe(true);
    expect(deformation.field()!.stats().activeCellCount).toBe(0);
    const rut = deformation.snowField()!.stats().maxDepth;
    expect(rut).toBeGreaterThan(0);
    expect(rut).toBeLessThan(.3);

    weather.setWeatherDrivesSurface(false);
    expect(residency.samplerFor(groundId)).toBeUndefined();
    advance(2);
    expect(physics.vehicleWheelSurface(chassis, index)?.materialId).toBeNull();
    expect(deformation.snowField()).toBeNull();
    physics.resetVehicle(chassis, { position: [0, 12, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
    advance(3);
    expect(physics.vehicleWheelSurface(chassis, index)).toBeNull();
  } finally {
    game.stop();
    audio.dispose();
  }
});

test("a save game keeps the tracks and a restored Play loads them back", async () => {
  const store = new SaveGameStore<SaveGameDoc>({ gameId: "terrain-tracks", schema: 1, storage: createMemoryStorageAdapter() });
  const first = await drive("mud", { store, saveSlot: "quick" });
  expect(first.saved).toBe(true);
  const saved = store.readSlot("quick")!.payload.states?.["forge.terrainTracks"];
  expect(saved?.type).toBe("forge.terrainTracks@1");
  expect(new TextEncoder().encode(String(saved?.payload)).byteLength).toBeLessThanOrEqual(64 * 1024);
  // Standing still for one frame: the rut behind the car is the saved one, within the codec's 8-bit depth step.
  const restored = await drive("mud", { store, initialSlot: "quick", throttle: 0, frames: 1, probe: first.rutAt });
  expect(first.rut).toBeGreaterThan(0);
  expect(Math.abs(restored.probed - first.rut)).toBeLessThanOrEqual(first.snapshot!.maxDepth / 510 + 1e-4);
  const fresh = await drive("mud", { throttle: 0, frames: 1, probe: first.rutAt });
  expect(fresh.probed).toBe(0);
});

test("8c: a saved Play restores weather snow and its tracks on terrain with no soft paint", async () => {
  const store = new SaveGameStore<SaveGameDoc>({ gameId: "snow-tracks", schema: 1, storage: createMemoryStorageAdapter() });
  const original = await openDrive(null, { store }, true);
  let originalDepth: number;
  let x: number, z: number;
  try {
    const { services } = original.game.world;
    services.require(WorldEnvironmentKey).controller.setSurface({ snowCoverage: 1, snowDepth: .3 });
    original.advance(65);
    const field = services.require(TerrainDeformationKey).snowField()!;
    [x, z] = [.0625, .0625];
    originalDepth = 0;
    field.forEachActiveCell((wx, wz, depth) => {
      if (depth <= originalDepth) return;
      originalDepth = depth;
      [x, z] = [wx, wz];
    });
    expect(originalDepth).toBeGreaterThan(.02);
    expect(services.require(CheckpointKey).save("snow")).toBe(true);
  } finally {
    original.game.stop();
  }
  const restored = await openDrive(null, { store, initialSlot: "snow" }, true);
  try {
    restored.advance(2);
    const { services } = restored.game.world;
    const tracks = services.require(TerrainDeformationKey);
    expect(services.require(WorldEnvironmentKey).controller.current()!.surface.snowDepth).toBeGreaterThan(.2);
    expect(tracks.snowField()!.sample(x, z).depth).toBeCloseTo(originalDepth, 2);
    expect(tracks.field()!.stats().activeCellCount).toBe(0);
  } finally {
    restored.game.stop();
  }
});
