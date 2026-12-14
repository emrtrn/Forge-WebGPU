import { expect, test } from "vitest";
import { normalizeActorDoc, type PlainActor } from "../../core/index.ts";
import { assetId, levelId } from "../../core/level/testKit.ts";
import { CameraServiceKey } from "../../engine/camera/worldCamera.ts";
import type { ActionMap } from "../../engine/input/actionMap.ts";
import { VehicleEntryKey, VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { PlayerServiceKey } from "../../gameplay/player/playerSpawn.ts";
import { bootGame } from "../../runtime/boot.ts";
import { CellStreamingKey } from "../../runtime/streaming/cellStreaming.ts";
import { actor, components, harness } from "../../runtime/streaming/cellStreamingKit.ts";
import controller from "../controller/feature.ts";
import input from "../input/feature.ts";
import physics from "../physics/feature.ts";
import player from "../player/feature.ts";
import vehicle from "./feature.ts";

test("first person can board a long vehicle away from the origin and drive past its streaming cell", async () => {
  const carBase = actor("a", 950, 96);
  const car: PlainActor = { ...carBase, transform: { ...carBase.transform, p: [950, 0.8, 96] }, components: {
    chassis: { type: "forge.collider@1", motion: "dynamic", size: [1.53, 0.48, 7.5], mass: 1150,
      local: { p: [0, 0.15, -1.5], r: [0, 0, 0, 1], s: [1, 1, 1] } },
    vehicle: { type: "forge.vehicle@1", playerInput: true },
    control: { type: "forge.vehicleController@1", cameraDistance: 0 },
  } };
  const accessory = actor("b", 0, 0, "a");
  const marker = actor("c", 957, 94);
  const start: PlainActor = { ...actor("d", 951.8, 91), spatiallyLoaded: false,
    components: { start: { type: "forge.playerStart@1" } } };
  const pawn: PlainActor = { ...actor("e", 0, 0), spatiallyLoaded: false, components: {
    movement: { type: "forge.characterMovement@1", player: true },
    control: { type: "forge.firstPersonController@1", enterVehicles: true },
  } };
  const groundBase = actor("f", 950, 150);
  const ground: PlainActor = { ...groundBase, spatiallyLoaded: false, transform: { ...groundBase.transform, p: [950, -0.5, 150] },
    components: { floor: { type: "forge.blockingVolume@1", size: [40, 1, 200] } } };
  const mode = assetId("a");
  const cell = "9_0";
  const h = harness({ [cell]: [car, accessory, marker] });
  let keys!: ActionMap;
  let followPlayer = true;
  const game = (await bootGame({
    ...h.options,
    features: [components, physics, input, player, controller, vehicle],
    input: (actions) => {
      keys = actions;
      return { poll: () => [0, 0], setPointerLock() {}, setTouchEnabled() {}, dispose() {} };
    },
    loadJsonAsset: async () => ({ schema: "forge.gameMode/1", id: mode, usePlacedPawn: true }),
    loadLevel: async (registry) => ({
      level: { schema: "forge.level/1", id: levelId("9"), actors: [start, pawn, ground],
        settings: { cellSize: 100, loadRange: 16, gameMode: mode } },
      cells: { cells: [cell], async read() {
        const actors = [car, accessory, marker].map((doc) => normalizeActorDoc(doc, { strict: true, registry, resolveClass: () => undefined }).value!);
        return { payload: { actors, bytes: 100 }, issues: [] };
      } },
    }),
    render: { ...h.options.render!, frame(_time, world) {
      const view = world.services.get(CameraServiceKey)?.current();
      if (followPlayer && view) h.move(view.position[0], view.position[2]);
    } },
  }))!;
  try {
    const world = game.world;
    const players = world.services.require(PlayerServiceKey);
    const entry = world.services.require(VehicleEntryKey);
    const streaming = world.services.require(CellStreamingKey);
    const interact = async () => {
      keys.handleDown("KeyE");
      await h.run(1);
      keys.handleUp("KeyE");
      await h.run(2);
    };
    await h.run(45);
    expect(players.possessed()?.id).toBe(pawn.id);
    expect(streaming.isCellActive(cell)).toBe(true);
    const originalCar = world.context.actor(car.id)!;
    const originalAccessory = world.context.actor(accessory.id);
    expect(Math.abs(players.possessed()!.transform.p[2] - originalCar.transform.p[2])).toBeGreaterThan(3.5);

    await interact();
    expect(entry.mounted()).toBe(car.id);
    keys.handleDown("KeyW");
    for (let i = 0; i < 12 && streaming.isCellActive(cell); i += 1) await h.run(30);
    keys.handleUp("KeyW");
    await h.run(2);
    expect(streaming.isCellActive(cell)).toBe(false);
    expect(world.context.actor(marker.id)).toBeUndefined();
    expect(players.possessed()).toBe(originalCar);
    expect(originalCar.transform.p[2]).toBeGreaterThan(120);
    expect(world.context.actor(accessory.id)).toBe(originalAccessory);
    expect(streaming.captureLive().get(car.id)?.transform).toEqual(originalCar.transform);
    expect(world.services.require(VehicleServiceKey).state(car.id)?.forwardSpeed).toBeGreaterThan(2);

    await interact();
    for (let i = 0; i < 8 && entry.mounted(); i += 1) await h.run(30);
    expect(players.possessed()?.id).toBe(pawn.id);
    expect(players.possessed()!.transform.p[2]).toBeCloseTo(originalCar.transform.p[2], 0);

    followPlayer = false;
    h.move(carBase.transform.p[0], carBase.transform.p[2]);
    await h.run(10);
    expect(streaming.isCellActive(cell)).toBe(true);
    expect(world.context.actor(marker.id)).toBeDefined();
    expect(world.context.actor(car.id)).toBe(originalCar);
    expect(world.context.actor(accessory.id)).toBe(originalAccessory);
    expect(originalCar.transform.p[2]).toBeGreaterThan(120);
  } finally {
    game.stop();
  }
});
