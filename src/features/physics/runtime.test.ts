import { expect, test, test as checkAsync } from "vitest";
import { defineFeature, type ActorId, type SaveGameDoc } from "../../core/index.ts";
import { actorId, assetId, levelId } from "../../core/level/testKit.ts";
import { springArmPosition } from "../../engine/camera/springArm.ts";
import type { ColliderPrimitive } from "../../engine/physics/colliderTypes.ts";
import { MovementPhysicsKey, PhysicsRuntimeKey, PhysicsServiceKey, StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { CharacterMovementSolver, type CharacterStepInput } from "../../engine/movement/characterMovementSolver.ts";
import { defineBehavior, type BehaviorEvent } from "../../engine/behavior/worldBehavior.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { CheckpointKey } from "../../engine/persistence/checkpointService.ts";
import { SaveGameStore, createMemoryStorageAdapter } from "../../engine/persistence/saveGameStore.ts";
import { bootGame, type BootOptions } from "../../runtime/boot.ts";
import { defineGameModule } from "../../runtime/gameModule.ts";
import { Shape } from "../shape/schema.ts";
import { StaticMesh } from "../static-mesh/schema.ts";
import { Structure } from "../structure/schema.ts";
import physicsFeature from "./feature.ts";
import behaviorFeature from "../behavior/feature.ts";
import navigationFeature from "../navigation/feature.ts";
import vehicleFeature from "../vehicle/feature.ts";
import { NavigationServiceKey } from "../../engine/navigation/worldNavigation.ts";
import { VehicleDriverKey, VehicleEntryKey, VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import terrainFeature from "../terrain/feature.ts";
import playerFeature from "../player/feature.ts";
import { CharacterMovementKey } from "../../gameplay/character/characterMovement.ts";
import { PlayerServiceKey } from "../../gameplay/player/playerSpawn.ts";

const check = test;
const LEVEL = { schema: "forge.level/1", id: levelId("1") };

const ShapeFeature = defineFeature({ id: "test.shape", components: [Shape] });

function harness(overrides: Pick<BootOptions, "features" | "loadLevel" | "headlessTerrain" | "modelCollision" | "loadJsonAsset">) {
  const shown: { kind: string; title: string }[] = [];
  let pending: ((time: number) => void) | undefined;
  const options = {
    ...overrides,
    strict: true,
    screen: {
      info: (title: string) => { shown.push({ kind: "info", title }); },
      error: ({ title, message }: { title: string; message: string }) => { shown.push({ kind: "error", title: title + " " + message }); },
      clear: () => { shown.push({ kind: "clear", title: "" }); },
    },
    scheduler: {
      request: (frame: (time: number) => void) => { pending = frame; return 1; },
      cancel: () => { pending = undefined; },
    },
  } satisfies BootOptions;
  return { options, shown, step: (time: number) => pending!(time) };
}

test("headless physics is queryable before the first step and stays isolated across Worlds", async () => {
  const features = [physicsFeature, ShapeFeature];
  const floor = {
    id: actorId("1"), name: "Floor",
    transform: { p: [0, 0, 0], s: [8, 2, 8] },
    components: { shape: { type: "forge.shape@2", parent: null } },
  };
  const a = harness({ features, loadLevel: async () => ({ level: { ...LEVEL, actors: [floor] } }) });
  const b = harness({ features, loadLevel: async () => ({ level: { ...LEVEL, actors: [] } }) });
  const [first, second] = await Promise.all([bootGame(a.options), bootGame(b.options)]);
  expect(a.shown).toEqual([{ kind: "clear", title: "" }]);
  expect(b.shown).toEqual([{ kind: "clear", title: "" }]);
  try {
    const physics = first!.world.services.require(PhysicsServiceKey);
    const other = second!.world.services.require(PhysicsServiceKey);
    const ray = { origin: [0, 4, 0], direction: [0, -2, 0], distance: 5 } as const;
    const shape = { ...ray, shape: { kind: "sphere", radius: 0.25 } } as const;
    expect(physics.castRay(ray)).toMatchObject({ actor: floor.id, component: "shape", distance: 3.5, normal: [0, 1, 0] });
    const initialShape = physics.castShape(shape);
    expect(initialShape?.distance).toBeCloseTo(3.25);
    expect(other.castRay(ray)).toBeNull();
    a.step(0);
    a.step(20);
    expect(physics.castShape(shape)?.distance).toBeCloseTo(initialShape!.distance);
    expect(physics.castRay(ray, { ignore: [floor.id] })).toBeNull();

    first!.world.context.destroyActors([floor.id]);
    expect(physics.castRay(ray)).toBeNull();
    const spawned = first!.world.context.spawnActors([{ ...floor, id: actorId("2") }]);
    expect(physics.castRay(ray)?.actor).toBe(spawned[0]?.id);
    expect(other.castRay(ray)).toBeNull();
  } finally {
    first?.stop();
    second?.stop();
  }
});

test("headless physics uses the level's gravity vector", async () => {
  const body = {
    id: actorId("f"), name: "Body",
    components: { collider: { type: "forge.collider@1", motion: "dynamic" } },
  };
  const setup = harness({
    features: [physicsFeature],
    loadLevel: async () => ({ level: { ...LEVEL, settings: { gravity: [12, 0, 0] }, actors: [body] } }),
  });
  const game = (await bootGame(setup.options))!;
  try {
    for (let frame = 0; frame < 10; frame++) setup.step(frame * 20);
    const position = game.world.context.actor(body.id)?.transform.p;
    expect(position?.[0]).toBeGreaterThan(0.02);
    expect(position?.[1]).toBeCloseTo(0);
  } finally {
    game.stop();
  }
});

test("a chase camera clears the rotated building's eaves and roof without moving the physical wall", async () => {
  const house = actorId("a");
  const setup = harness({
    features: [physicsFeature, defineFeature({ id: "test.mesh", components: [StaticMesh] })],
    loadLevel: async () => ({ level: { ...LEVEL, actors: [{
      id: house, name: "House", transform: { p: [0, 0, -10], r: [0, Math.SQRT1_2, 0, Math.SQRT1_2] },
      components: { mesh: { type: "forge.staticMesh@2", mesh: assetId("b") } },
    }] } }),
    // The floor plan ends at 6.2 m, the eaves at 7.25 m, and the roof rises above the walls.
    modelCollision: () => ({
      building: true, bounds: { min: [-7.25, -1, -6.75], max: [7.25, 12.9, 6.75] },
      settings: { primitives: [{ shape: "box", size: [12.4, 10.9, 11.4], center: [0, 4.45, 0], rotation: [0, 0, 0] }] },
    }),
  });
  const game = (await bootGame(setup.options))!;
  try {
    const physics = game.world.services.require(PhysicsServiceKey);
    const cameraZ = (height: number, snow = 0) =>
      springArmPosition(physics, [0, height, 0], [0, 0, -1], 22, 0.15, [], snow)[2];
    const ray = { origin: [0, 2, 0], direction: [0, 0, -1], distance: 22 } as const;
    const checkHouse = () => {
      expect(cameraZ(2)).toBeCloseTo(-2.58, 1);
      expect(cameraZ(11, 0.5)).toBeCloseTo(-2.58, 1);
      expect(cameraZ(14)).toBe(-22);
      expect(physics.castRay(ray, { channel: "visibility" })?.distance).toBeCloseTo(3.8);
      expect(physics.castRay(ray, { physicalChannel: "pawn" })?.distance).toBeCloseTo(3.8);
    };
    checkHouse();
    setup.step(0);
    setup.step(20);
    checkHouse();
    physics.setCollisionEnabled(house, false);
    expect(cameraZ(2)).toBe(-22);
    physics.setCollisionEnabled(house, true);
    expect(cameraZ(11)).toBeCloseTo(-2.58, 1);
    game.world.context.destroyActors([house]);
    expect(cameraZ(2)).toBe(-22);
  } finally {
    game.stop();
  }
});

test("model collision profiles keep visibility and camera queries independent", async () => {
  const actors = [{
    id: actorId("8"), name: "Transparent Wall", transform: { p: [0, 0, -2] },
    components: { wall: { type: "forge.staticMesh@2", mesh: assetId("e") } },
  }, {
    id: actorId("9"), name: "Solid Wall", transform: { p: [0, 0, -5] },
    components: { wall: { type: "forge.staticMesh@2", mesh: assetId("f") } },
  }];
  const setup = harness({
    features: [physicsFeature, defineFeature({ id: "test.mesh", components: [StaticMesh] })],
    loadLevel: async () => ({ level: { ...LEVEL, actors } }),
    modelCollision: (asset) => ({
      bounds: { min: [-1, -1, -0.5], max: [1, 1, 0.5] },
      settings: asset === assetId("e") ? { profile: { preset: "custom", responses: { visibility: "ignore" } } } : {},
    }),
  });
  const game = await bootGame(setup.options);
  expect(game).not.toBeNull();
  try {
    const physics = game!.world.services.require(PhysicsServiceKey);
    const query = { origin: [0, 0, 0], direction: [0, 0, -1], distance: 10 } as const;
    expect(physics.castRay(query)?.actor).toBe(actorId("9"));
    expect(physics.castRay(query, { channel: "camera" })?.actor).toBe(actorId("8"));
    setup.step(0);
    setup.step(20);
    expect(physics.castRay(query)?.actor).toBe(actorId("9"));
    expect(physics.castRay(query, { channel: "camera" })?.actor).toBe(actorId("8"));
  } finally {
    game?.stop();
  }
});

test.each([
  { wall: "block", mover: "block", expected: "hit" },
  { wall: "overlap", mover: "block", expected: "overlap" },
  { wall: "block", mover: "overlap", expected: "overlap" },
  { wall: "overlap", mover: "ignore", expected: null },
  { wall: "ignore", mover: "block", expected: null },
])("Rapier responds to wall $wall and mover $mover with $expected", async ({ wall, mover, expected }) => {
  const wallId = actorId("a"), moverId = actorId("b");
  const actors = [{
    id: wallId, name: "Wall", transform: { p: [0, 0, 0] },
    components: { volume: { type: "forge.blockingVolume@1", size: [0.25, 4, 4],
      profile: { preset: "custom", responses: { worldDynamic: wall } } } },
  }, {
    id: moverId, name: "Mover", transform: { p: [-2, 0, 0] },
    components: { body: { type: "forge.collider@1", size: [0.5, 0.5, 0.5], gravity: false, motion: "dynamic",
      profile: { preset: "custom", objectType: "worldDynamic", responses: { worldStatic: mover } } } },
  }];
  const setup = harness({ features: [physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame(setup.options);
  expect(game).not.toBeNull();
  try {
    const runtime = game!.world.services.require(PhysicsRuntimeKey);
    game!.world.services.require(PhysicsServiceKey).applyImpulse(moverId, [3, 0, 0]);
    const observed = new Set<string>();
    for (let frame = 0; frame <= 90; frame += 1) {
      setup.step(frame * (1000 / 60));
      for (const contact of runtime.contacts()) observed.add(contact.isSensor ? "overlap" : "hit");
    }
    expect([...observed]).toEqual(expected === null ? [] : [expected]);
    const x = game!.world.context.actor(moverId)!.transform.p[0];
    if (expected === "hit") expect(x).toBeLessThan(-0.25);
    else expect(x).toBeGreaterThan(2);
    if (expected !== "hit") expect(runtime.contacts()).toEqual([]);
  } finally {
    game?.stop();
  }
});

test("a pawn sweep and a visibility trace select different profile responses", async () => {
  const actors = [
    { id: actorId("a"), name: "Overlapping Pawn", transform: { p: [0, 0, -2] },
      components: { volume: { type: "forge.collider@1", profile: { preset: "custom", responses: { pawn: "overlap" } } } } },
    { id: actorId("b"), name: "Query Only", transform: { p: [0, 0, -4] },
      components: { volume: { type: "forge.collider@1", profile: { preset: "custom", collisionEnabled: "query" } } } },
    { id: actorId("c"), name: "Physics Only", transform: { p: [0, 0, -6] },
      components: { volume: { type: "forge.collider@1", profile: { preset: "custom", collisionEnabled: "physics" } } } },
    { id: actorId("d"), name: "Disabled", transform: { p: [0, 0, -1] },
      components: { volume: { type: "forge.collider@1", profile: { preset: "noCollision" } } } },
  ];
  const setup = harness({ features: [physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame(setup.options);
  expect(game).not.toBeNull();
  try {
    const physics = game!.world.services.require(PhysicsServiceKey);
    const query = { origin: [0, 0, 0], direction: [0, 0, -1], distance: 10 } as const;
    expect(physics.castRay(query)?.actor).toBe(actorId("a"));
    expect(physics.castRay(query, { ignore: [actorId("a")] })?.actor).toBe(actorId("b"));
    expect(physics.castRay(query, { ignore: [actorId("a"), actorId("b")] })).toBeNull();
    const shape = { ...query, shape: { kind: "sphere", radius: 0.15 } } as const;
    expect(physics.castShape(shape, { physicalChannel: "pawn" })?.actor).toBe(actorId("c"));
  } finally {
    game?.stop();
  }
});

test("movement queries ignore the pawn and non-blocking or disabled geometry", async () => {
  const pawn = actorId("a"), overlapping = actorId("b"), wall = actorId("c"), terrain = actorId("d");
  const actors = [
    { id: pawn, name: "Pawn", components: { body: { type: "forge.collider@1", size: [1, 2, 1] } } },
    { id: overlapping, name: "Overlap", components: { body: { type: "forge.collider@1",
      profile: { preset: "custom", responses: { pawn: "overlap" } } } } },
    { id: wall, name: "Wall", transform: { p: [3, 0, 0] },
      components: { body: { type: "forge.collider@1", size: [1, 2, 1] } } },
    { id: terrain, name: "Terrain" },
  ];
  const setup = harness({ features: [physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame(setup.options);
  expect(game).not.toBeNull();
  try {
    const services = game!.world.services;
    const movement = services.require(MovementPhysicsKey);
    const physics = services.require(PhysicsServiceKey);
    const geometry = services.require(StaticCollisionSourceKey);
    const heightfield: ColliderPrimitive = {
      shape: "heightfield", size: [2, 0, 2],
      heightfield: { quadsX: 1, quadsZ: 1, spacing: 2, heights: new Float32Array(4) },
    };
    geometry.add("pawn-heightfield", pawn, "ground", [0, 1, 0], heightfield);
    geometry.add("terrain-heightfield", terrain, "ground", [0, 0, 0], heightfield);
    geometry.add("pawn-mesh", pawn, "mesh", [0, 2, 0], {
      shape: "trimesh", size: [2, 0, 2], vertices: [[-1, 0, -1], [-1, 0, 1], [1, 0, -1]], indices: [0, 1, 2],
    });

    expect(movement.colliderHalfExtents(pawn, "body")).toEqual([0.5, 1, 0.5]);
    expect(movement.colliderHalfExtents(pawn, "missing")).toBeNull();
    expect(movement.staticBlockerAabbsNear(pawn, 0, 0, 4).map(({ min }) => min[0])).toEqual([2.5]);
    const surfaces = movement.staticSurfaceTrianglesNear(pawn, 0, 0);
    expect(surfaces).toHaveLength(2);
    expect(surfaces.every(({ a, b, c }) => a[1] === 0 && b[1] === 0 && c[1] === 0)).toBe(true);

    physics.setCollisionEnabled(wall, false);
    physics.setCollisionEnabled(terrain, false);
    expect(movement.staticBlockerAabbsNear(pawn, 0, 0, 4)).toEqual([]);
    expect(movement.staticSurfaceTrianglesNear(pawn, 0, 0)).toEqual([]);
    expect(movement.hasStaticGround(pawn)).toBe(false);
    expect(movement.colliderHalfExtents(wall, "body")).toBeNull();

    physics.setCollisionEnabled(terrain, true);
    expect(movement.staticSurfaceTrianglesNear(pawn, 0, 0)).toEqual(surfaces);
    expect(movement.hasStaticGround(pawn)).toBe(true);
  } finally {
    game?.stop();
  }
});

test("a single actor step uses World geometry and reports resolved motion", async () => {
  const pawn = actorId("a"), other = actorId("b");
  const actors = [
    { id: actorId("c"), name: "Floor", transform: { p: [0, -0.5, 0] },
      components: { body: { type: "forge.collider@1", size: [20, 1, 20] } } },
    { id: actorId("d"), name: "Wall", transform: { p: [0.75, 1, 0] },
      components: { body: { type: "forge.collider@1", size: [0.5, 2, 10] } } },
  ];
  const setup = harness({ features: [physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame(setup.options);
  expect(game).not.toBeNull();
  try {
    const solver = new CharacterMovementSolver(game!.world.services.require(MovementPhysicsKey));
    const input: CharacterStepInput = {
      actor: pawn, feet: [0, 0, 0], direction: [1, -1], speed: 6.9, jumpSpeed: 6.9, gravity: 22,
      capsule: { radius: 0.32, height: 1.8 },
      maxStepHeight: 0.45, maxStepDown: 0.5, maxSlopeAngleDeg: 45,
    };
    const move = solver.step(input, 0.1);
    expect(move.grounded).toBe(true);
    expect(move.feet[0]).toBeCloseTo(0.18);
    expect(move.feet[2]).toBeCloseTo(-0.49);
    expect(move.velocity[0]).toBeCloseTo(1.8);
    expect(input.feet).toEqual([0, 0, 0]);

    const still = { ...input, feet: move.feet, direction: [0, 0] as const };
    const jump = solver.step({ ...still, jump: true, limitRise: () => 0.05 }, 0.05);
    expect(jump).toMatchObject({ grounded: false, hitCeiling: true });
    expect(jump.feet[1]).toBeCloseTo(0.05);

    const separate = solver.step({ ...still, actor: other, jump: true }, 0.05);
    expect(separate.hitCeiling).toBe(false);
    expect(separate.feet[1]).toBeCloseTo(0.29);
    const landing = solver.step({ ...still, feet: jump.feet }, 0.05);
    expect(landing).toMatchObject({ grounded: true, hitCeiling: false });
    expect(landing.feet[1]).toBe(0);
  } finally {
    game?.stop();
  }
});

test("the character service falls from an airborne spawn and stops a jump at a ceiling", async () => {
  const pawn = actorId("a");
  const actors = [
    { id: pawn, name: "Pawn", transform: { p: [0, 0.8, 0] },
      components: { locomotion: { type: "forge.characterMovement@1" } } },
    { id: actorId("c"), name: "Floor", transform: { p: [0, -0.5, 0] },
      components: { body: { type: "forge.collider@1", size: [20, 1, 20] } } },
    { id: actorId("d"), name: "Ceiling", transform: { p: [0, 2.55, 0] },
      components: { body: { type: "forge.collider@1", size: [4, 0.1, 4] } } },
  ];
  const setup = harness({ features: [physicsFeature, playerFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame(setup.options);
  expect(game).not.toBeNull();
  try {
    const movement = game!.world.services.require(CharacterMovementKey);
    const height = () => game!.world.context.actor(pawn)!.transform.p[1];
    const dt = 1 / 60;
    const still = { x: 0, z: 0 };
    expect(movement.move(pawn, { ...still, jump: true }, dt)?.grounded).toBe(false);
    expect(height()).toBeLessThan(0.8);
    for (let frame = 0; frame < 60; frame++) movement.move(pawn, still, dt);
    expect(movement.move(pawn, still, 0)?.grounded).toBe(true);

    movement.move(pawn, { ...still, jump: true }, dt);
    let peak = height();
    for (let frame = 0; frame < 60; frame++) {
      movement.move(pawn, still, dt);
      peak = Math.max(peak, height());
    }
    expect(peak).toBeCloseTo(2.5 - 1.8 - 0.016);
    expect(height()).toBe(0);
  } finally {
    game?.stop();
  }
});

test("the World delivers an opted-in Rapier impact to the actor's code behavior", async () => {
  const crate = actorId("2"), floor = actorId("3");
  const observed: Extract<BehaviorEvent, { kind: "impact" }>[] = [];
  const behavior = defineBehavior({
    id: "test.impact",
    events: { impact(_context, event) { if (event.kind === "impact") observed.push(event); } },
  });
  const actors = [{
    id: crate, name: "Crate", transform: { p: [0, 2.5, 0] },
    components: { body: { type: "forge.collider@1", motion: "dynamic", mass: 10 },
      behavior: { type: "forge.behavior@1", script: behavior.id } },
  }, {
    id: floor, name: "Floor", transform: { p: [0, -0.5, 0] },
    components: { body: { type: "forge.collider@1", size: [20, 1, 20] } },
  }];
  const setup = harness({ features: [behaviorFeature, physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame({ ...setup.options, gameModule: defineGameModule({ id: "test.impacts", behaviors: [behavior] }) });
  expect(game).not.toBeNull();
  try {
    for (let frame = 0; frame <= 90; frame += 1) setup.step(frame * (1000 / 60));
    const landing = observed.find((event) => event.impulse > 50);
    expect(landing).toMatchObject({ other: floor });
    expect(landing!.impulse).toBeLessThan(80);
    expect(landing!.normal[1]).toBeLessThan(-0.99);
    expect(landing!.point![1]).toBeCloseTo(0, 1);
  } finally {
    game?.stop();
  }
});

check("behavior can react to physics contacts from the engine tick", async () => {
  const mover = actorId("1"), sensor = actorId("2");
  const overlapping: { other: string; phase: string }[] = [];
  const reaction = defineBehavior({
    id: "test.contactReaction",
    events: { overlap({ actor, world }, event) {
      if (event.kind !== "overlap" || event.phase !== "begin") return;
      overlapping.push({ other: event.other, phase: event.phase });
      const [x, y] = actor.transform.p;
      world.services.require(ActorMotionKey).setTransforms([{ actor: actor.id, transform: { ...actor.transform, p: [x, y, 7] } }]);
    } },
  });
  const actors = [
    { id: mover, name: "Mover", components: {
      body: { type: "forge.collider@1", motion: "dynamic", gravity: false },
      reaction: { type: "forge.behavior@1", script: reaction.id },
    } },
    { id: sensor, name: "Sensor", transform: { p: [0.25, 0, 0] },
      components: { body: { type: "forge.collider@1", sensor: true } } },
  ];
  const setup = harness({ features: [behaviorFeature, physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame({ ...setup.options, gameModule: defineGameModule({ id: "test.contacts", behaviors: [reaction] }) });
  expect(game).not.toBeNull();
  try {
    setup.step(0);
    setup.step(20);
    expect(overlapping).toEqual([{ other: sensor, phase: "begin" }]);
    expect(game!.world.context.actor(mover)?.transform.p).toEqual([0, 0, 7]);
  } finally {
    game?.stop();
  }
});

check("actor command: destroy cuts subsequent ticks, contacts and messages", async () => {
  const doomed = actorId("a"), player = actorId("b");
  let ticks = 0, overlaps = 0, received = 0, sent = 0;
  const remove = defineBehavior({
    id: "test.selfRemove",
    events: { overlap(_context, event) { if (event.kind === "overlap" && event.phase === "begin") overlaps += 1; } },
    messages: { ping: { target: "self", handle() { received += 1; } } },
    tick({ world, deltaSeconds }) {
      if (deltaSeconds === 0) return;
      ticks += 1;
      world.destroyActors([doomed]);
    },
  });
  const sender = defineBehavior({ id: "test.sender", tick({ world, send }) {
    if (world.actor(doomed)) return;
    sent += 1;
    send("ping", doomed);
  } });
  const actors = [
    { id: doomed, name: "Doomed", components: { body: { type: "forge.collider@1", sensor: true },
      behavior: { type: "forge.behavior@1", script: remove.id } } },
    { id: player, name: "Player", components: { body: { type: "forge.collider@1", motion: "dynamic", gravity: false },
      behavior: { type: "forge.behavior@1", script: sender.id } } },
  ];
  const setup = harness({ features: [behaviorFeature, physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors } }) });
  const game = await bootGame({ ...setup.options, gameModule: defineGameModule({ id: "test.destroy", behaviors: [remove, sender] }) });
  expect(game).not.toBeNull();
  try {
    setup.step(0);
    setup.step(20);
    expect(overlaps).toBe(1);
    expect(ticks).toBe(1);
    const runtime = game!.world.services.require(PhysicsRuntimeKey);
    expect(game!.world.context.actor(doomed)).toBeUndefined();
    expect([...runtime.ids(doomed)]).toEqual([]);
    expect(runtime.contacts()).toEqual([]);
    setup.step(40);
    expect(ticks).toBe(1);
    expect(sent).toBeGreaterThan(0);
    expect(received).toBe(0);
  } finally {
    game?.stop();
  }
});

check("actor command: setCollisionEnabled reaches the host sink at end of tick", async () => {
  const door = actorId("a");
  const openDoor = defineBehavior({ id: "test.openDoor", tick({ actor, world }) {
    world.services.require(PhysicsServiceKey).setCollisionEnabled(actor.id, false);
  } });
  const actor = { id: door, name: "Door", transform: { p: [0, 0, -2] },
    components: { shape: { type: "forge.collider@1" }, script: { type: "forge.behavior@1", script: openDoor.id } } };
  const setup = harness({ features: [behaviorFeature, physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors: [actor] } }) });
  const game = await bootGame({ ...setup.options, gameModule: defineGameModule({ id: "test.door", behaviors: [openDoor] }) });
  expect(game).not.toBeNull();
  try {
    const physics = game!.world.services.require(PhysicsServiceKey);
    const query = { origin: [0, 0, 0], direction: [0, 0, -1], distance: 5 } as const;
    expect(physics.castRay(query)?.actor).toBe(door);
    setup.step(0);
    expect(physics.castRay(query)).toBeNull();
    expect(game!.world.context.actor(door)).toBeDefined();
    expect(physics.setCollisionEnabled(door, true)).toBe(true);
    expect(physics.castRay(query)?.actor).toBe(door);
  } finally {
    game?.stop();
  }
});

test("actor collision saved through a checkpoint applies to all colliders before the first query", async () => {
  const door = actorId("a");
  const actor = { id: door, name: "Door", transform: { p: [0, 0, -2] },
    components: { body: { type: "forge.collider@1" }, volume: { type: "forge.blockingVolume@1" } } };
  const loadLevel = async () => ({ level: { ...LEVEL, actors: [actor] } });
  const check = harness({ features: [physicsFeature], loadLevel });
  const store = new SaveGameStore<SaveGameDoc>({ gameId: "collision-fixture", schema: 1, storage: createMemoryStorageAdapter() });
  const query = { origin: [0, 0, 0], direction: [0, 0, -1], distance: 5 } as const;
  const original = await bootGame({ ...check.options, checkpoint: { store } });
  expect(original).not.toBeNull();
  try {
    const physics = original!.world.services.require(PhysicsServiceKey);
    expect(physics.setCollisionEnabled(door, false, { persist: true })).toBe(true);
    expect(physics.castRay(query)).toBeNull();
    expect(physics.setCollisionEnabled(door, true)).toBe(true);
    expect(physics.castRay(query)?.actor).toBe(door);
    expect(original!.world.services.require(CheckpointKey).save("quick")).toBe(true);
  } finally {
    original?.stop();
  }
  const restored = await bootGame({ ...check.options, checkpoint: { store, initialSlot: "quick" } });
  expect(restored).not.toBeNull();
  try {
    const physics = restored!.world.services.require(PhysicsServiceKey);
    expect(physics.castRay(query)).toBeNull();
    expect(physics.setCollisionEnabled(door, true, { persist: true })).toBe(true);
    expect(physics.castRay(query)?.actor).toBe(door);
  } finally {
    restored?.stop();
  }
});

checkAsync("physics contacts: a static crowd does not change reported pairs or their order", async () => {
  const box = (name: string, p: [number, number, number], motion = "static", sensor = false) => ({
    name, transform: { p }, components: { collider: { type: "forge.collider@1", motion, sensor, gravity: false } },
  });
  const actors = Array.from({ length: 60 }, (_, index) => box(`static:${index}`, [20 + (index % 10) * 3, 0, Math.floor(index / 10) * 3]));
  actors.splice(51, 0, box("crowd-trigger", [20, 0, 0.3], "static", true));
  actors.splice(41, 0, box("probe", [0, 0, 0.4], "dynamic", true));
  actors.splice(31, 0, box("dynamic", [0, 0, 0], "dynamic"));
  actors.splice(21, 0, box("trigger", [-0.25, 0, 0], "static", true));
  actors.splice(11, 0, box("wall", [0.25, 0, 0]));
  const authored = actors.map((actor, index) => ({
    ...actor, id: `act_${index.toString(16).padStart(32, "0")}`,
  }));
  const contactsFor = async (levelActors: typeof authored) => {
    const setup = harness({ features: [physicsFeature], loadLevel: async () => ({ level: { ...LEVEL, actors: levelActors } }) });
    const game = await bootGame(setup.options);
    expect(game).not.toBeNull();
    try {
      setup.step(0);
      setup.step(16);
      const runtime = game!.world.services.require(PhysicsRuntimeKey);
      const actorName = (body: string) => game!.world.context.actor(runtime.owner(body)!)?.name;
      return runtime.contacts().map(({ a, b, isSensor }) => [actorName(a), actorName(b), isSensor]);
    } finally {
      game?.stop();
    }
  };
  const baseline = await contactsFor(authored.filter(({ name }) => !name.startsWith("static:") && name !== "crowd-trigger"));
  expect(baseline).toEqual([
    ["wall", "dynamic", false], ["wall", "probe", true], ["trigger", "dynamic", true],
    ["trigger", "probe", true], ["dynamic", "probe", true],
  ]);
  expect(await contactsFor(authored)).toEqual(baseline);
});

test("a runtime vehicle drives on the loaded terrain heightfield and Recast finds a path across it", async () => {
  const chassis = {
    id: actorId("3"), name: "Car", transform: { p: [0, 0.8, -4] },
    components: {
      chassis: { type: "forge.collider@1", motion: "dynamic", size: [1.53, 0.48, 3.15], mass: 1150, parent: null },
      vehicle: { type: "forge.vehicle@1", parent: null },
    },
  };
  const floor = {
    id: actorId("4"), name: "World Terrain",
    components: { terrain: { type: "forge.terrain@2", parent: null, data: assetId("3") } },
  };
  const overlappingDeck = {
    id: actorId("5"), name: "Non-blocking deck", transform: { p: [0, 0.43, 0] },
    components: { volume: { type: "forge.blockingVolume@1", size: [4, 0.08, 20],
      profile: { preset: "custom", responses: { worldDynamic: "overlap" } } } },
  };
  const { options, step, shown } = harness({
    features: [physicsFeature, terrainFeature, navigationFeature, vehicleFeature],
    loadLevel: async () => ({ level: { ...LEVEL, actors: [floor, overlappingDeck, chassis] } }),
    headlessTerrain: async () => createFlatWorldTerrain({ name: "Test", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 }),
  });
  const game = await bootGame(options);
  expect(shown).toEqual([{ kind: "clear", title: "" }]);
  try {
    step(0);
    const world = game!.world;
    const vehicle = world.services.require(VehicleServiceKey);
    expect(vehicle.input(chassis.id, { throttle: 1, brake: 0, steer: 0, handbrake: false })).toBe(true);
    for (let frame = 1; frame <= 120; frame += 1) step(frame * 1000 / 60);
    const drive = vehicle.state(chassis.id);
    const grounded = drive!.wheels.filter((wheel) => wheel.inContact);
    expect(grounded.length).toBeGreaterThan(0);
    expect(grounded.every((wheel) => Math.abs(wheel.contactPoint![1]) < 0.1)).toBe(true);
    expect(drive?.forwardSpeed).toBeGreaterThan(2);
    expect(world.context.actor(chassis.id)?.transform.p[2]).toBeGreaterThan(-3);

    const navigation = world.services.require(NavigationServiceKey);
    expect(await navigation.ready()).toBe(true);
    const path = navigation.path([-5, 0, -4], [-3, 0, 6], { radius: 0.3, height: 1.8 });
    expect(path.status).toBe("success");
    expect(path.points.length).toBeGreaterThan(1);
  } finally {
    game?.stop();
  }
});

test("boarding transfers possession and dismount rejects occupied ground", async () => {
  const car = {
    id: actorId("3"), name: "Car", transform: { p: [0, 0.8, 0] },
    components: {
      chassis: { type: "forge.collider@1", motion: "dynamic", size: [0.9, 0.3, 2.1] },
      vehicle: { type: "forge.vehicle@1", playerInput: true },
    },
  };
  const pawn = {
    id: actorId("4"), name: "Pawn", transform: { p: [2.7, 0, 0] },
    components: {
      movement: { type: "forge.characterMovement@1", player: true },
      collider: { type: "forge.collider@1", size: [0.2, 0.4, 0.2],
        local: { p: [0, 0.7, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } },
    },
  };
  const floor = {
    id: actorId("5"), name: "Floor", transform: { p: [0, -0.5, 0] },
    components: { volume: { type: "forge.blockingVolume@1", size: [20, 0.5, 20] } },
  };
  const wall = (id: ActorId, p: number[]) => ({
    id, name: "Wall", transform: { p },
    components: { volume: { type: "forge.blockingVolume@1", size: [0.25, 1.2, 0.25] } },
  });
  const first = wall(actorId("6"), [1.7, 1.1, 0]);
  const second = wall(actorId("7"), [-1.7, 1.1, 0]);
  const third = wall(actorId("8"), [0, 1.1, -3.2]);
  const { options, step } = harness({
    features: [physicsFeature, playerFeature, vehicleFeature],
    loadLevel: async () => ({ level: { ...LEVEL, actors: [floor, car, pawn] } }),
  });
  const game = await bootGame(options);
  try {
    const { world } = game!;
    const players = world.services.require(PlayerServiceKey);
    const entry = world.services.require(VehicleEntryKey);
    const driver = world.services.require(VehicleDriverKey);
    const physics = world.services.require(PhysicsServiceKey);
    const ray = { origin: [2.7, 2, 0], direction: [0, -1, 0], distance: 1.8 } as const;
    players.possess(pawn.id);
    expect(entry.enter()).toBeNull();
    for (let frame = 0; frame <= 60; frame += 1) step(frame * 1000 / 60);
    expect(physics.castRay(ray)?.actor).toBe(pawn.id);
    world.context.spawnActors([first]);
    expect(entry.enter()).toBeNull();
    world.context.destroyActors([first.id]);
    expect(entry.enter()).toBe(car.id);
    expect(players.possessed()?.id).toBe(car.id);
    expect(driver.seated(pawn.id)).toBe(true);
    expect(physics.castRay(ray)).toBeNull();
    world.context.spawnActors([first, second, third]);
    entry.exit();
    step(61 * 1000 / 60);
    expect(entry.mounted()).toBe(car.id);
    world.context.destroyActors([second.id]);
    entry.exit();
    step(62 * 1000 / 60);
    expect(players.possessed()?.id).toBe(pawn.id);
    expect(driver.seated(pawn.id)).toBe(false);
    expect(players.possessed()!.transform.p[0]).toBeCloseTo(-1.7, 1);
    expect(physics.castRay({ ...ray, origin: [-1.7, 2, 0] })?.actor).toBe(pawn.id);
    expect(entry.enter()).toBe(car.id);
    world.context.destroyActors([car.id]);
    step(63 * 1000 / 60);
    expect(players.possessed()?.id).toBe(pawn.id);
    expect(entry.mounted()).toBeNull();
  } finally {
    game?.stop();
  }
});

test("vehicle assets apply drive and sound tuning while old assets keep flat-force defaults", async () => {
  const legacy = assetId("a");
  const configured = assetId("b");
  const sound = assetId("c");
  const actors = [legacy, configured].map((definition, index) => ({
    id: actorId(String(index + 1)), name: `Car ${index}`, transform: { p: [index * 5, 0.8, 0] },
    components: {
      chassis: { type: "forge.collider@1", motion: "dynamic" },
      vehicle: { type: "forge.vehicle@1", definition },
    },
  }));
  const { options, step } = harness({
    features: [physicsFeature, vehicleFeature],
    loadLevel: async () => ({ level: { ...LEVEL, actors } }),
    loadJsonAsset: async (id) => id === legacy ? { schema: "forge.vehicle/1", id, sound } : {
      schema: "forge.vehicle/1", id, sound, rollingResistanceForce: 540,
      steerRateCurve: [{ speedMps: 10, scale: 0.6 }, { speedMps: 0, scale: 1 }],
      aerodynamics: { dragCoefficient: 0.7 },
      drivetrain: { enabled: true, engine: { idleRpm: 800 }, differential: { driveType: "AWD" } },
      soundMix: { idlePitch: 0.8, refDistance: 9 },
    },
  });
  const game = await bootGame(options);
  try {
    await Promise.resolve();
    step(0);
    const vehicle = game!.world.services.require(VehicleServiceKey);
    expect(vehicle.definition(actors[0]!.id)).toMatchObject({
      massKg: 1150, rollingResistanceForce: 300, drivetrain: null, engineSound: { sound, idlePitch: 1 },
    });
    expect(vehicle.definition(actors[1]!.id)).toMatchObject({
      rollingResistanceForce: 540, aerodynamics: { dragCoefficient: 0.7, downforceCoefficient: 0 },
      steerRateCurve: [{ speedMps: 0, scale: 1 }, { speedMps: 10, scale: 0.6 }],
      drivetrain: { engine: { idleRpm: 800 }, differential: { driveType: "AWD" } },
      engineSound: { sound, idlePitch: 0.8, maxPitch: 2.2, refDistance: 9 },
    });
  } finally {
    game?.stop();
  }
});

test("a spline AI drives through the chassis and releases control on player possession", async () => {
  const route = {
    id: actorId("3"), name: "Route", transform: { p: [3, 0, -5], s: [1, 1, 2] },
    components: { route: { type: "forge.spline@1", points: [[0, 0, 0], [0, 0, 13]] } },
  };
  const car = {
    id: actorId("4"), name: "AI Car", transform: { p: [3, 0.8, -5] },
    components: {
      chassis: { type: "forge.collider@1", motion: "dynamic", size: [0.69, 0.25, 1.95] },
      vehicle: { type: "forge.vehicle@1" },
      driver: { type: "forge.vehicleAiDriver@1", route: route.id, targetSpeed: 6 },
    },
  };
  const floor = {
    id: actorId("5"), name: "Floor", transform: { p: [0, -0.5, 0] },
    components: { volume: { type: "forge.blockingVolume@1", size: [20, 0.5, 60] } },
  };
  const { options, step } = harness({
    features: [physicsFeature, playerFeature, vehicleFeature],
    loadLevel: async () => ({ level: { ...LEVEL, actors: [floor, car] } }),
  });
  const game = await bootGame(options);
  try {
    const { world } = game!;
    const players = world.services.require(PlayerServiceKey);
    const service = world.services.require(VehicleServiceKey);
    let frame = 0;
    const advance = (frames: number) => {
      for (let index = 0; index < frames; index += 1) step(frame++ * 1000 / 60);
    };
    const position = () => world.context.actor(car.id)!.transform.p;
    advance(60);
    expect(position()[2]).toBeCloseTo(-5, 1);
    world.context.spawnActors([route]);
    advance(120);
    expect(position()[2]).toBeGreaterThan(1);
    expect(position()[0]).toBeCloseTo(3, 1);
    expect(service.state(car.id)!.forwardSpeed).toBeGreaterThan(4);
    advance(390);
    expect(position()[2]).toBeGreaterThan(17);
    expect(position()[2]).toBeLessThan(21.5);
    expect(Math.abs(service.state(car.id)!.forwardSpeed)).toBeLessThan(0.5);
    expect(service.state(car.id)!.telemetry?.input.handbrake).toBe(true);
    players.possess(car.id);
    advance(2);
    players.possess(null);
    const stopped = position()[2];
    world.context.destroyActors([route.id]);
    world.context.spawnActors([{ ...route, transform: { ...route.transform, p: [3, 0, stopped - 2] } }]);
    advance(120);
    expect(position()[2]).toBeCloseTo(stopped, 1);
  } finally {
    game?.stop();
  }
});

test("painted terrain grip reaches the wheels on World heightfield contacts", async () => {
  const terrain = createFlatWorldTerrain({ name: "Grip", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
  terrain.def.layers[0]!.physicalMaterial = "stone";
  terrain.def.layers[1]!.physicalMaterial = "snow";
  terrain.def.layers[1]!.physicalMaterialOverrides = { maxDepth: 0, tractionCoefficient: 0.07 };
  const tile = terrain.tiles.get("0_0")!;
  for (let z = 0; z < tile.size; z += 1) {
    for (let x = 32; x < tile.size; x += 1) {
      const i = (z * tile.size + x) * 4;
      tile.weights[i] = 0;
      tile.weights[i + 1] = 255;
    }
  }
  const actors = [
    { id: actorId("1"), name: "Grip", components: { terrain: { type: "forge.terrain@2", data: assetId("1") } } },
    ...[-6, 6].map((x, index) => ({
      id: actorId(String(index + 2)), name: `Car ${index}`, transform: { p: [x, 0.7, -10] },
      components: {
        vehicle: { type: "forge.vehicle@1" },
        chassis: { type: "forge.collider@1", motion: "dynamic", size: [0.69, 0.25, 1.95] },
      },
    })),
  ];
  const { options, step } = harness({
    features: [physicsFeature, terrainFeature, vehicleFeature],
    loadLevel: async () => ({ level: { ...LEVEL, actors } }),
    headlessTerrain: async () => terrain,
  });
  const game = await bootGame(options);
  try {
    const service = game!.world.services.require(VehicleServiceKey);
    for (let frame = 0; frame < 60; frame += 1) step(frame * 1000 / 60);
    for (const id of [actorId("2"), actorId("3")]) {
      expect(service.input(id, { throttle: 1, steer: 0, brake: 0, handbrake: false })).toBe(true);
    }
    // The toy-sized chassis box rocks on ice, so contact is read over the last second and not in one frame.
    const touched = { firm: new Set<number>(), slippery: new Set<number>() };
    for (let frame = 60; frame < 180; frame += 1) {
      step(frame * 1000 / 60);
      if (frame < 120) continue;
      service.state(actorId("2"))!.wheels.forEach((wheel, index) => { if (wheel.inContact) touched.firm.add(index); });
      service.state(actorId("3"))!.wheels.forEach((wheel, index) => { if (wheel.inContact) touched.slippery.add(index); });
    }
    const firm = service.state(actorId("2"))!;
    const slippery = service.state(actorId("3"))!;
    expect(touched.firm.size).toBe(4);
    expect(touched.slippery.size).toBe(4);
    expect(firm.forwardSpeed).toBeGreaterThan(slippery.forwardSpeed + 2);
    expect(Math.max(...slippery.wheels.map((wheel) => wheel.tractionSlip ?? 0))).toBeGreaterThan(0.35);
  } finally {
    game?.stop();
  }
});

test("a character walks up a generated flight, over the earth behind a wall, and is stopped by the wall's face", async () => {
  const pawn = actorId("1");
  const structure = (kind: string, size: number[], p: number[], id: string) => ({
    id: actorId(id), name: kind, transform: { p }, components: { structure: { type: "forge.structure@1", kind, size, fillTop: 0.38 } },
  });
  const setup = harness({
    features: [physicsFeature, defineFeature({ id: "test.structure", components: [Shape, Structure] })],
    loadLevel: async () => ({ level: { ...LEVEL, actors: [
      { id: pawn, name: "Pawn", transform: { p: [0, 0, -3] }, components: {} },
      { id: actorId("2"), name: "Ground", transform: { p: [0, -0.5, 0], s: [100, 2, 100] }, components: { shape: { type: "forge.shape@2", primitive: "cube" } } },
      // A pad 1.5 m up behind the flight, and beside it a wall that holds it.
      { id: actorId("3"), name: "Pad", transform: { p: [0, 0.75, 7.3], s: [40, 3, 20] }, components: { shape: { type: "forge.shape@2", primitive: "cube" } } },
      structure("steps", [2.5, 1.5, 2.3], [0, 0, 0], "4"),
      { ...structure("wall", [6, 1.9, 2], [6, 0, 1.3], "5"), transform: { p: [6, 0, 1.3], r: [0, 1, 0, 0] } },
    ] } }),
  });
  const game = await bootGame(setup.options);
  try {
    const walk = (from: [number, number, number], seconds: number) => {
      // A solver remembers where its actor stood.
      const solver = new CharacterMovementSolver(game!.world.services.require(MovementPhysicsKey));
      let state = { feet: from as readonly [number, number, number], velocity: [0, 0, 0] as readonly [number, number, number], grounded: true };
      for (let t = 0; t < seconds; t += 1 / 60) {
        state = solver.step({
          actor: pawn, ...state, direction: [0, 1], speed: 2, jump: false, jumpSpeed: 5, gravity: 9.81, killZ: -20,
          capsule: { radius: 0.32, height: 1.8 }, maxStepHeight: 0.45, maxStepDown: 0.5, maxSlopeAngleDeg: 45,
        } as unknown as CharacterStepInput, 1 / 60) as unknown as typeof state;
      }
      return state;
    };
    const up = walk([0, 0, -1.5], 3);
    expect(up.grounded).toBe(true);
    expect(up.feet[1]).toBeCloseTo(1.5, 1);
    expect(up.feet[2]).toBeGreaterThan(3);
    const stopped = walk([6, 0, -1.5], 3);
    expect(stopped.feet[1]).toBeCloseTo(0, 1);
    expect(stopped.feet[2]).toBeLessThan(0.1);
    // From the wall's earth onto the pad without a step.
    const over = walk([6, 1.52, 1.4], 1);
    expect(over.feet[1]).toBeCloseTo(1.5, 1);
    expect(over.feet[2]).toBeGreaterThan(3);
  } finally {
    game?.stop();
  }
});
