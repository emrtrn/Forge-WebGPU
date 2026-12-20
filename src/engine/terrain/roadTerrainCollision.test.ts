import assert from "node:assert/strict";
import { test } from "vitest";
import { createServices, type ActorId, type Vec3 } from "../../core/index.ts";
import { primitiveColliderDesc } from "../physics/physicsBodies.ts";
import type { RayCast } from "../physics/physicsCasts.ts";
import { StaticCollisionSourceKey } from "../physics/physicsService.ts";
import { createRoadTerrainCollision } from "./roadTerrainCollision.ts";
import { createBrushRegion, type SurfaceRegion } from "./surfaceRegions.ts";
import { createTerrainResidency, TerrainPhysicsFocusKey } from "./terrainResidency.ts";
import { createFlatTerrainTile, tileKey, type WorldTerrainDef } from "./terrainTypes.ts";
import { landscapeColliderActorId } from "./worldTerrainActor.ts";

function gate() {
  let open!: () => void;
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, open };
}

test("regional terrain contacts cross tile and resolution boundaries, follow the pawn and fall back to the saved bake", async () => {
  const rapier = await import("@dimforge/rapier3d-compat");
  await rapier.init();
  const world = new rapier.World({ x: 0, y: -9.81, z: 0 });
  const services = createServices();
  const actor = "ground" as ActorId, component = "terrain";
  const bodies = new Map<string, ReturnType<typeof world.createRigidBody>>();
  const ids = new Map<number, string>();
  const ray = ({ origin, direction, distance }: RayCast, accept: (id: string) => boolean) => {
    const cast = new rapier.Ray({ x: origin[0], y: origin[1], z: origin[2] },
      { x: direction[0], y: direction[1], z: direction[2] });
    const hit = world.castRayAndGetNormal(cast, distance, true, undefined, undefined, undefined, undefined,
      c => accept(ids.get(c.handle)!));
    if (!hit) return null;
    const { x, y, z } = cast.pointAt(hit.timeOfImpact);
    const point: Vec3 = [x, y, z], normal: Vec3 = [hit.normal.x, hit.normal.y, hit.normal.z];
    return { entityId: ids.get(hit.collider.handle)!, distance: hit.timeOfImpact, point, normal };
  };
  services.provide(StaticCollisionSourceKey, {
    add(id, _, __, [x, y, z], primitive) {
      assert.ok(!bodies.has(id));
      const body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(x, y, z));
      const handle = world.createCollider(primitiveColliderDesc(rapier, primitive), body).handle;
      bodies.set(id, body);
      ids.set(handle, id);
    },
    remove(removed) {
      for (const id of removed) {
        const body = bodies.get(id)!;
        ids.delete(body.collider(0).handle);
        world.removeRigidBody(body);
        bodies.delete(id);
      }
    },
    ray,
  });
  services.provide(TerrainPhysicsFocusKey, { sources: () => [{ position: [64, 7] }] });
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Regional ground", tileQuads: 32, spacing: 2, tilesX: 6, tilesZ: 1,
    origin: [0, 10, 0], collision: true, heightMin: -10, heightMax: 10,
    layers: [{ id: "grass", name: "Grass", color: "#ffffff", physicalMaterial: "default" },
      { id: "road", name: "Road", color: "#888888", physicalMaterial: "gravel" }],
    tiles: Array.from({ length: 6 }, (_, x) => ({ key: tileKey(x, 0), minHeight: 0, maxHeight: 0 })),
  };
  const resident = createTerrainResidency(services);
  const handle = resident.place({ actor, component, document: { def, tiles: new Map() },
    fetch: async (key) => createFlatTerrainTile(def, Number(key.split("_")[0]), 0) });
  const ground: SurfaceRegion = {
    id: "road", source: "road", version: 1, priority: 0, transition: 1, geometrySpacing: 0.25,
    bounds: { minX: 61, maxX: 67, minZ: 5, maxZ: 9 },
    sample(x, z) {
      const heightDelta = -0.2 * Math.max(0, 1 - Math.abs(z - 7) / 2) * Math.max(0, 1 - Math.abs(x - 64) / 3);
      return { id: "road", distance: 0, influence: 1, heightDelta };
    },
  };
  const paint = createBrushRegion({ id: "paint", source: "paint", version: 1, priority: 0,
    operation: "paint", x: 64, z: 7, radius: 2, falloff: 1, strength: 1, layer: 1, paintSpacing: 0.125 });
  const at = (x: number, z: number) => ray({ origin: [x, 20, z], direction: [0, -1, 0], distance: 20 },
    id => resident.ownsCollider(actor, component, id))!;
  const tick = async (position: readonly [number, number]) => {
    for (let i = 0; i < 22; i++) {
      handle.update([{ position }], []);
      await Promise.resolve();
    }
    world.step();
  };

  try {
    await tick([64, 7]);
    const saved = at(64, 7);
    assert.equal(saved.point[1], 10);
    const initialGrip = resident.samplerFor(saved.entityId)?.contactAt(saved.point);
    assert.equal(initialGrip?.materialId, "default");
    const prepared = gate();
    const collision = createRoadTerrainCollision(def, [ground]);
    handle.setRoadRegions([ground, paint], async tile => {
      await prepared.wait;
      return collision.patches(tile);
    });
    assert.equal(at(64, 7).point[1], 10, "keep the previous collider while a replacement is built");
    prepared.open();
    await tick([64, 7]);
    for (const x of [63.75, 64, 64.25]) {
      const hit = at(x, 7);
      assert.ok(Math.abs(hit.point[1] - (10 - 0.2 * (1 - Math.abs(x - 64) / 3))) < 0.0001);
      assert.equal(landscapeColliderActorId(hit.entityId), actor + "/" + component);
      assert.equal(resident.samplerFor(hit.entityId)?.contactAt(hit.point)?.materialId, "gravel");
    }
    const fine = at(64, 7);
    assert.notEqual(resident.samplerFor(fine.entityId)?.contactAt(fine.point)?.profile.frictionSlipScale,
      initialGrip?.profile.frictionSlipScale);
    for (const z of [31.99, 32, 32.01]) assert.equal(at(63.75, z).point[1], 10);
    await tick([350, 7]);
    assert.deepEqual(at(64, 7).point, fine.point);
    assert.ok(handle.stream?.canOccupy([64, 7]));
    const stale = gate();
    const superseded: AbortSignal[] = [];
    handle.setRoadRegions([ground, paint], async (tile, signal) => {
      superseded.push(signal);
      await stale.wait;
      return collision.patches(tile);
    });
    handle.setRoadRegions([]);
    assert.ok(superseded.length > 0 && superseded.every(signal => signal.aborted));
    stale.open();
    await tick([350, 7]);
    assert.equal(at(64, 7).point[1], 10);
    assert.equal(resident.samplerFor(at(64, 7).entityId)?.contactAt(saved.point)?.materialId, "default");
    assert.ok(![...bodies.keys()].some(id => id.includes("@")));
  } finally {
    resident.dispose();
    assert.equal(bodies.size, 0);
    world.free();
  }
});
