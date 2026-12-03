import { expect, test } from "vitest";
import { actorId, assetId, levelId } from "../../core/level/testKit.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import { TerrainDeformationKey } from "../../engine/terrain/terrainDeformation.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { bootGame, type BootOptions } from "../../runtime/boot.ts";
import physicsFeature from "../physics/feature.ts";
import terrainFeature from "../terrain/feature.ts";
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

/** Drives the reference car straight ahead for two seconds over a flat terrain painted with `material` (or none). */
async function drive(material: string | null) {
  let pending: ((time: number) => void) | undefined;
  const options = {
    strict: true,
    features: [physicsFeature, terrainFeature, vehicleFeature],
    loadLevel: async () => ({ level: { schema: "forge.level/1", id: levelId("1"), actors: [ground, car] } }),
    headlessTerrain: async () => {
      const document = createFlatWorldTerrain({ name: "Test", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
      if (material) document.def.layers[0] = { ...document.def.layers[0]!, physicalMaterial: material };
      return document;
    },
    screen: { info: () => {}, error: ({ title, message }) => { throw new Error(`${title} ${message}`); }, clear: () => {} },
    scheduler: { request: (frame) => { pending = frame; return 1; }, cancel: () => { pending = undefined; } },
  } satisfies BootOptions;
  const game = (await bootGame(options))!;
  pending!(0);
  const world = game.world;
  world.services.require(VehicleServiceKey).input(car.id, { throttle: 1, brake: 0, steer: 0, handbrake: false });
  for (let frame = 1; frame <= 120; frame += 1) pending!(frame * 1000 / 60);
  const deformation = world.services.require(TerrainDeformationKey);
  const state = world.services.require(VehicleServiceKey).state(car.id)!;
  // Mud keeps its ruts: halfway between where the front left tyre started and where it is now.
  const [x, , z] = state.wheels[0]!.hardPoint!;
  const startZ = car.transform.p[2]! + state.wheels[0]!.position[2];
  const result = { snapshot: deformation.snapshot(), state, rut: deformation.sample(x, (startZ + z) / 2).depth };
  game.stop();
  return result;
}

test("vehicle wheels leave tracks in a deformable terrain layer and the window follows the car", async () => {
  const { snapshot, state, rut } = await drive("mud");
  expect(snapshot).not.toBeNull();
  expect(snapshot!.activeCells).toBeGreaterThan(0);
  expect(snapshot!.maxDepth).toBeGreaterThan(0);
  expect(snapshot!.stampedWheels).toBeGreaterThan(0);
  const [x, , z] = state.wheels[0]!.hardPoint!;
  expect(Math.hypot(snapshot!.centre[0] - x, snapshot!.centre[1] - z)).toBeLessThan(3);
  expect(rut).toBeGreaterThan(0);
});

test("a terrain without deformable layers keeps no track window", async () => {
  const { snapshot, rut } = await drive(null);
  expect(snapshot).toBeNull();
  expect(rut).toBe(0);
});
