import { expect, test } from "vitest";
import { createSchemaRegistry, defineFeature, installFeatures, normalizeAssetMeta, type JsonObject, type Vec3 } from "../../core/index.ts";
import { actorId, assetId, levelId } from "../../core/level/testKit.ts";
import { CharacterMovementSolver, type CharacterStepInput } from "../../engine/movement/characterMovementSolver.ts";
import { MovementPhysicsKey, PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { generateRock } from "../../engine/procgen/rock/rockGenerator.ts";
import { bootGame } from "../../runtime/boot.ts";
import modelFeature from "../model/feature.ts";
import { StaticMesh } from "../static-mesh/schema.ts";
import physicsFeature from "./feature.ts";
import { resolveCollider } from "./runtime.ts";

const mesh = assetId("e");
const staticMesh = { type: "forge.staticMesh@2", mesh, collision: true } as const;
const bounds = { min: [-4, -9, -7], max: [4, 0, 0.4] } as const;
const meta = { schema: "forge.assetMeta/1", id: mesh, type: "forge.model@2", license: "CC0-1.0", source: { origin: "test" } };
const registry = createSchemaRegistry();
installFeatures([modelFeature], registry);

test("model meta round-trips authored surfaces and resolves a scaled trimesh with stone and no bounds primitive", () => {
  const triangles = [{ points: [1, 0, -2, 1, -3, -2, 1, 0, -4], indices: [0, 1, 2] }];
  const collision = { triangles, physicalMaterial: "stone" };
  const loaded = normalizeAssetMeta({ ...meta, import: { collision } }, { strict: true, registry });
  expect(loaded.ok).toBe(true);
  const saved = normalizeAssetMeta(JSON.parse(JSON.stringify(loaded.value)), { strict: true, registry });
  expect(saved.value?.import?.collision).toMatchObject(collision);
  expect(normalizeAssetMeta(meta, { strict: true, registry }).value?.import?.collision).toMatchObject({ triangles: [] });

  const collider = resolveCollider("forge.staticMesh", staticMesh, [2, 3, 4], () => ({ bounds, settings: saved.value?.import?.collision }));
  expect(collider).toMatchObject({ isStatic: true, physicalMaterialId: "stone", friction: 0.7, restitution: 0.05 });
  expect(collider?.primitives).toEqual([{
    shape: "trimesh", vertices: [[2, 0, -8], [2, -9, -8], [2, 0, -16]],
    indices: [0, 1, 2], size: [0, 9, 8], center: [2, -4.5, -12],
  }]);
});

test("the pawn stands on the cap, steps both ways across a yawed seam, and meets a solid face below", async () => {
  const rightMesh = assetId("f"), leftActor = actorId("b"), rightActor = actorId("c"), lowerFloor = actorId("d");
  const yaw = Math.PI / 30;
  const models = new Map([mesh, rightMesh].map((id, index) => {
    const rock = generateRock({ shape: "cliff", seed: index + 1, strata: { notch: 0 } });
    if (!rock.ok || !rock.collision) throw new Error("Missing cliff collision");
    const settings = { triangles: rock.collision.map(({ points, indices }) => ({ points, indices })), physicalMaterial: "stone" } satisfies JsonObject;
    return [id, { bounds, settings }] as const;
  }));
  const game = await bootGame({
    features: [physicsFeature, defineFeature({ id: "test.mesh", components: [StaticMesh] })],
    strict: true,
    modelCollision: id => models.get(id as typeof mesh) ?? null,
    loadLevel: async () => ({
      level: { schema: "forge.level/1", id: levelId("1"), actors: [
        { id: leftActor, name: "Left module", components: { rock: staticMesh } },
        { id: rightActor, name: "Right module", transform: { p: [7.2, 0.3, 0], r: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)] },
          components: { rock: { ...staticMesh, mesh: rightMesh } } },
        { id: lowerFloor, name: "Lower floor", transform: { p: [0, -3, 1] },
          components: { ground: { type: "forge.collider@1", size: [20, 1, 20] } } },
      ] },
    }),
    screen: { info: () => {}, error: error => { throw new Error(error.message); }, clear: () => {} },
    scheduler: { request: () => 1, cancel: () => {} },
  });
  expect(game).not.toBeNull();
  try {
    const services = game!.world.services;
    const physics = services.require(PhysicsServiceKey);
    const hit = physics.castRay({ origin: [0, 2, -2], direction: [0, -1, 0], distance: 5 });
    expect(hit).toMatchObject({ actor: leftActor, distance: 2, normal: [0, 1, 0], physicalMaterial: "stone" });
    // A bounds box would stop an upward ray at the base of the open model.
    const underside = physics.castRay({ origin: [0, -10, -2], direction: [0, 1, 0], distance: 4 }, { ignore: [lowerFloor] });
    expect(underside).toBeNull();

    const solver = new CharacterMovementSolver(services.require(MovementPhysicsKey));
    const pawn = actorId("a");
    const home: Vec3 = [2, 0, -2];
    const input: CharacterStepInput = {
      actor: pawn, feet: home, direction: [0, 0], speed: 3, jumpSpeed: 5, gravity: 20,
      capsule: { radius: 0.32, height: 1.8 }, maxStepHeight: 0.45, maxStepDown: 0.5, maxSlopeAngleDeg: 45,
    };
    const walk = (start: Vec3, direction: readonly [number, number], frames: number) => {
      let state = solver.step({ ...input, feet: start, direction: [0, 0] }, 1 / 60);
      expect(state.grounded).toBe(true);
      expect(state.feet[1]).toBeCloseTo(start[1]);
      for (let frame = 0; frame < frames; frame++) {
        state = solver.step({ ...input, feet: state.feet, direction }, 1 / 60);
        expect(state.grounded).toBe(true);
      }
      return state.feet;
    };
    const higher = walk(home, [1, 0], 100);
    expect(higher[0]).toBeGreaterThan(6.5);
    expect(higher[1]).toBeCloseTo(0.3);
    const lower = walk(higher, [-1, 0], 100);
    expect(lower[0]).toBeLessThan(2.5);
    expect(lower[1]).toBeCloseTo(0);
    solver.forget(pawn);
    const face = physics.castRay({ origin: [0, -2.4, 2], direction: [0, 0, -1], distance: 5 });
    expect(face).toMatchObject({ actor: leftActor, physicalMaterial: "stone" });
    expect(face!.normal[1]).toBeCloseTo(0);
    const stopped = walk([0, -2.5, 2], [0, -1], 90);
    expect(stopped[2]).toBeGreaterThan(2 - face!.distance);
    expect(stopped[2]).toBeLessThan(2 - face!.distance + 0.8);
    expect(stopped[1]).toBeCloseTo(-2.5);
  } finally {
    game?.stop();
  }
});
