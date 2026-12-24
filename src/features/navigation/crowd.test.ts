import { expect, test } from "vitest";
import { defineFeature, type ActorId, type Vec3 } from "../../core/index.ts";
import { actorId, levelId } from "../../core/level/testKit.ts";
import { CrowdServiceKey } from "../../engine/navigation/worldCrowd.ts";
import { NavigationServiceKey } from "../../engine/navigation/worldNavigation.ts";
import { PhysicsRuntimeKey, PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { bootGame, type BootOptions } from "../../runtime/boot.ts";
import physicsFeature from "../physics/feature.ts";
import { Shape } from "../shape/schema.ts";
import navigationFeature from "./feature.ts";

const FPS = 60;
const box = (id: string, p: Vec3, s: Vec3) => ({
  id: actorId(id), name: `Box ${id}`, transform: { p, s: s.map((value) => value * 2) },
  components: { shape: { type: "forge.shape@2", primitive: "cube", parent: null } },
});
const FLOOR = box("f", [0, -0.5, 0], [40, 1, 40]);
const VOLUME = { id: actorId("e"), name: "Volume", components: { volume: { type: "forge.navigationVolume@1", parent: null, size: [40, 8, 40] } } };
const id = (index: number): ActorId => `act_${index.toString(16).padStart(32, "0")}` as ActorId;
const walker = (index: number, [x, z]: readonly [number, number], agent: object = {}) => ({
  id: id(index), name: `Walker ${index}`, transform: { p: [x, 0, z] },
  components: {
    agent: { type: "forge.crowdAgent@1", speed: 5, ...agent },
    body: { type: "forge.collider@1", parent: null, shape: "capsule", size: [0.8, 1.8, 0.8], motion: "kinematic", local: { p: [0, 0.9, 0] } },
  },
});

async function play(actors: readonly unknown[], run: (game: {
  readonly world: NonNullable<Awaited<ReturnType<typeof bootGame>>>["world"];
  at(index: number): Readonly<Vec3>;
  seconds(time: number, each?: () => void): void;
}) => Promise<void> | void): Promise<void> {
  let pending: ((time: number) => void) | undefined, frame = 0;
  const errors: string[] = [];
  const game = await bootGame({
    strict: true, features: [defineFeature({ id: "test.shape", components: [Shape] }), physicsFeature, navigationFeature],
    loadLevel: async () => ({ level: { schema: "forge.level/1", id: levelId("1"), actors } }),
    screen: { info() {}, clear() {}, error: ({ title, message }) => { errors.push(`${title} ${message}`); } },
    scheduler: { request: (next) => { pending = next; return 1; }, cancel: () => { pending = undefined; } },
  } satisfies BootOptions);
  expect(errors).toEqual([]);
  try {
    const { world } = game!;
    const seconds = (time: number, each?: () => void): void => {
      for (let i = 0; i < time * FPS; i += 1) {
        pending!((frame += 1) * 1000 / FPS);
        each?.();
      }
    };
    seconds(0.1);
    await world.services.require(NavigationServiceKey).ready();
    seconds(0.1);
    await run({ world, seconds, at: (index) => world.context.actor(id(index))!.transform.p });
  } finally {
    game?.stop();
  }
}
const apart = ([ax, , az]: Readonly<Vec3>, [bx, , bz]: Readonly<Vec3>): number => Math.hypot(ax - bx, az - bz);

test("a crowd sent behind a wall walks around it to its places, on the floor and side by side", () => {
  const start = Array.from({ length: 12 }, (_, i) => [(i % 6) * 1.2 - 3, 6 + Math.floor(i / 6) * 1.2] as const);
  return play([FLOOR, VOLUME, box("a", [0, 1.5, 0], [10, 3, 2]), ...start.map((at, i) => walker(i, at))], ({ world, seconds, at }) => {
    const crowd = world.services.require(CrowdServiceKey);
    const goals = start.map(([x, z]) => [x, 0, -z] as Vec3);
    goals.forEach((goal, i) => expect(crowd.moveTo(id(i), goal)).toBe(true));
    let inWall = 0, closest = Infinity, fastest = 0;
    let before = start.map((_, i) => [...at(i)] as Vec3);
    seconds(12, () => {
      const now = start.map((_, i) => [...at(i)] as Vec3);
      now.forEach((p, i) => {
        if (Math.abs(p[0]) < 5 && Math.abs(p[2]) < 1) inWall += 1;
        fastest = Math.max(fastest, apart(p, before[i]!) * FPS);
        for (const other of now.slice(i + 1)) closest = Math.min(closest, apart(p, other));
      });
      before = now;
    });
    expect(inWall).toBe(0);
    // Two bodies of 0.4 m: a jostle, never one inside the other.
    expect(closest).toBeGreaterThan(0.6);
    expect(fastest).toBeLessThan(5 * 1.5);
    goals.forEach((goal, i) => {
      expect(apart(at(i), goal)).toBeLessThan(0.5);
      expect(at(i)[1]).toBeCloseTo(0, 2);
      expect(crowd.motion(id(i))).toMatchObject({ state: "idle", goal: null });
    });
  });
});

test("a hundred squeezing past a corner do not walk into each other", () => {
  const start = Array.from({ length: 100 }, (_, i) => [((i % 20) - 9.5) * 1.3, 5 + Math.floor(i / 20) * 1.3] as const);
  return play([FLOOR, VOLUME, box("a", [0, 1.25, 0], [14, 2.5, 2]), ...start.map((at, i) => walker(i, at, { radius: 0.5 }))], ({ world, seconds, at }) => {
    const crowd = world.services.require(CrowdServiceKey);
    start.forEach(([x, z], i) => crowd.moveTo(id(i), [x, 0, -z]));
    let closest = Infinity;
    seconds(12, () => {
      const now = start.map((_, i) => at(i));
      now.forEach((p, i) => { for (const other of now.slice(i + 1)) closest = Math.min(closest, apart(p, other)); });
    });
    expect(closest).toBeGreaterThan(0.6);
  });
});

test("faces its way, stops when told, and says when there is no way", () => play([
  FLOOR, VOLUME, walker(1, [0, 0]), walker(2, [8, 0], { turnInPlace: true, turnRate: 90 }), box("a", [-12, 3, -12], [4, 6, 4]),
], ({ world, seconds, at }) => {
  const crowd = world.services.require(CrowdServiceKey);
  const yaw = (index: number): number => { const { r } = world.context.actor(id(index))!.transform; return 2 * Math.atan2(r[1], r[3]) * 180 / Math.PI; };
  crowd.moveTo(id(1), [5, 0, 0]);
  crowd.moveTo(id(2), [8, 0, -10]);
  seconds(0.5);
  expect(yaw(1)).toBeCloseTo(90, 0);
  // The one that turns in place is still coming about.
  expect(apart(at(2), [8, 0, 0])).toBeLessThan(0.1);
  expect(Math.abs(yaw(2))).toBeGreaterThan(30);
  crowd.stop(id(1));
  seconds(0.5);
  const stopped = [...at(1)] as Vec3;
  expect(stopped[0]).toBeLessThan(4);
  seconds(6);
  expect(apart(at(1), stopped)).toBeLessThan(0.05);
  expect(apart(at(2), [8, 0, -10])).toBeLessThan(0.2);

  crowd.moveTo(id(1), [60, 0, 0]);
  seconds(0.5);
  expect(crowd.motion(id(1))?.state).toBe("blocked");
  expect(crowd.moveTo(actorId("f"), [0, 0, 0])).toBe(false);
}));

test("runs at the speed the game sets, and goes on from where it is put", () => play([FLOOR, VOLUME, walker(1, [-15, 0])], ({ world, seconds, at }) => {
  const crowd = world.services.require(CrowdServiceKey);
  crowd.configure(id(1), { speed: 2 });
  crowd.moveTo(id(1), [15, 0, 0]);
  seconds(1);
  const from = at(1)[0];
  seconds(1);
  expect(at(1)[0] - from).toBeCloseTo(2, 1);
  const { transform } = world.context.actor(id(1))!;
  world.services.require(ActorMotionKey).setTransforms([{ actor: id(1), transform: { ...transform, p: [12, 0, 5] } }]);
  seconds(4);
  expect(apart(at(1), [15, 0, 0])).toBeLessThan(0.2);
}));

test("a kinematic body goes with its actor: rays hit it there, the ground under it stays reachable, the mesh stays as it is", () => play([
  FLOOR, VOLUME, walker(1, [0, 0]),
], ({ world, seconds, at }) => {
  const physics = world.services.require(PhysicsServiceKey);
  const down = (x: number, z: number, fixedOnly = false) => physics.castRay({ origin: [x, 10, z], direction: [0, -1, 0], distance: 20 }, { fixedOnly });
  const runtime = world.services.require(PhysicsRuntimeKey);
  runtime.physics.takeNavigationDirtyRegions();
  let made = 0;
  const { addBodies } = runtime.physics;
  runtime.physics.addBodies = (bodies) => { made += bodies.length; return addBodies.call(runtime.physics, bodies); };
  expect(down(0, 0)?.actor).toBe(id(1));
  world.services.require(CrowdServiceKey).moveTo(id(1), [6, 0, 0]);
  seconds(3);
  expect(at(1)[0]).toBeCloseTo(6, 0);
  // Carried along, not taken out of the physics world and put back every frame.
  expect(made).toBe(0);
  expect(down(at(1)[0], at(1)[2])?.actor).toBe(id(1));
  expect(down(0, 0)?.actor).toBe(actorId("f"));
  expect(down(at(1)[0], at(1)[2], true)).toMatchObject({ actor: actorId("f"), point: [expect.anything(), expect.closeTo(0), expect.anything()] });
  world.services.require(ActorMotionKey).setTransforms([{ actor: id(1), transform: { ...world.context.actor(id(1))!.transform, p: [-6, 0, 0] } }]);
  expect(runtime.physics.takeNavigationDirtyRegions()).toEqual([]);
}));
