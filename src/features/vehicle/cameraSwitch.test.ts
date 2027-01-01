import { expect, test } from "vitest";
import { normalizeActorDoc, type PlainActor } from "../../core/index.ts";
import { assetId, levelId } from "../../core/level/testKit.ts";
import { CameraServiceKey } from "../../engine/camera/worldCamera.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import type { ActionMap } from "../../engine/input/actionMap.ts";
import { InputServiceKey } from "../../engine/input/inputService.ts";
import { VehicleEntryKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { bootGame } from "../../runtime/boot.ts";
import { actor, components, harness } from "../../runtime/streaming/cellStreamingKit.ts";
import controller from "../controller/feature.ts";
import input from "../input/feature.ts";
import physics from "../physics/feature.ts";
import player from "../player/feature.ts";
import environment from "../world-environment/feature.ts";
import vehicle from "./feature.ts";

test("C cycles the driving camera and both chase views clear accumulated snow", async () => {
  const carBase = actor("a", 20, 20);
  const car: PlainActor = { ...carBase, transform: { ...carBase.transform, p: [20, 0.8, 20] }, components: {
    chassis: { type: "forge.collider@1", motion: "dynamic", size: [1.53, 0.48, 4], mass: 1150,
      local: { p: [0, 0.15, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } },
    vehicle: { type: "forge.vehicle@1", playerInput: true },
    control: { type: "forge.vehicleController@1", cameraDistance: 6, farCameraDistance: 15 },
  } };
  const start: PlainActor = { ...actor("d", 22, 20), components: { start: { type: "forge.playerStart@1" } } };
  const pawn: PlainActor = { ...actor("e", 22, 20), spatiallyLoaded: false, components: {
    movement: { type: "forge.characterMovement@1", player: true },
    // First person binds C to crouch; the car's camera must still get C once the player is in it.
    control: { type: "forge.firstPersonController@1", enterVehicles: true },
  } };
  const groundBase = actor("f", 20, 20);
  const ground: PlainActor = { ...groundBase, spatiallyLoaded: false, transform: { ...groundBase.transform, p: [20, -0.5, 20] },
    components: { floor: { type: "forge.blockingVolume@1", size: [80, 1, 80] } } };
  const sky: PlainActor = { ...actor("b", 0, 0), spatiallyLoaded: false, components: {
    environment: { type: "forge.worldEnvironment@3", surface: { lockSurface: true } },
  } };
  const mode = assetId("a");
  const h = harness({ "0_0": [car] });
  let keys!: ActionMap;
  let lookY = 0;
  const game = (await bootGame({
    ...h.options,
    features: [components, physics, input, player, controller, vehicle, environment],
    input: (actions) => {
      keys = actions;
      return { poll: () => [0, lookY], setPointerLock() {}, setTouchEnabled() {}, dispose() {} };
    },
    loadJsonAsset: async () => ({ schema: "forge.gameMode/1", id: mode, usePlacedPawn: true }),
    loadLevel: async (registry) => ({
      level: { schema: "forge.level/1", id: levelId("9"), actors: [start, pawn, ground, sky],
        settings: { cellSize: 100, loadRange: 16, gameMode: mode } },
      cells: { cells: ["0_0"], async read() {
        const actors = [car].map((doc) => normalizeActorDoc(doc, { strict: true, registry, resolveClass: () => undefined }).value!);
        return { payload: { actors, bytes: 100 }, issues: [] };
      } },
    }),
  }))!;
  try {
    const world = game.world;
    const entry = world.services.require(VehicleEntryKey);
    const tap = async (code: string) => { keys.handleDown(code); await h.run(1); keys.handleUp(code); await h.run(2); };
    const distanceToCar = () => {
      const pose = world.services.require(CameraServiceKey).current()!;
      const p = world.context.actor(car.id)!.transform.p;
      return Math.hypot(pose.position[0] - p[0], pose.position[2] - p[2]);
    };
    await h.run(45);
    await tap("KeyE");
    for (let i = 0; i < 10 && entry.mounted() !== car.id; i += 1) await h.run(5);
    expect(entry.mounted()).toBe(car.id);
    await h.run(10);
    const chase = distanceToCar();
    await tap("KeyC");
    const far = distanceToCar();
    expect(far).toBeGreaterThan(chase + 3);

    // Drive the arm into the floor. Snow changes the visible surface without moving the collider.
    const weather = world.services.require(WorldEnvironmentKey).controller;
    const height = () => world.services.require(CameraServiceKey).current()!.position[1];
    lookY = -1000;
    await h.run(2);
    lookY = 0;
    const bare = height();
    expect(bare).toBeCloseTo(0.15, 1);
    weather.setSurface({ snowCoverage: 1, snowDepth: 0.5 });
    await h.run(2);
    expect(height()).toBeGreaterThan(bare + 0.5);
    await tap("KeyC");
    expect(distanceToCar()).toBeLessThan(2);
    await tap("KeyC"); // bumper
    await tap("KeyC"); // chase
    expect(height()).toBeGreaterThan(bare + 0.5);
    weather.setSurface({ snowDepth: 2 });
    await h.run(2);
    expect(height()).toBeGreaterThan(2);
    expect(distanceToCar()).toBeGreaterThan(1);
    weather.setSurface({ snowCoverage: 0, snowDepth: 0 });
    await h.run(2);
    expect(height()).toBeCloseTo(bare, 2);

    // Getting out gives C back to the first-person crouch.
    await tap("KeyE");
    for (let i = 0; i < 10 && entry.mounted() === car.id; i += 1) await h.run(30);
    expect(entry.mounted()).toBeNull();
    await h.run(5);
    keys.handleDown("KeyC");
    await h.run(1);
    expect(world.services.require(InputServiceKey).get("crouch").held).toBe(true);
    expect(world.services.require(InputServiceKey).get("switch-camera").held).toBe(false);
    keys.handleUp("KeyC");
  } finally {
    game.stop();
  }
});
