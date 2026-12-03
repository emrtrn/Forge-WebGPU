import { expect, test } from "vitest";
import type { SaveGameDoc } from "../../core/index.ts";
import { actorId, assetId, levelId } from "../../core/level/testKit.ts";
import { CheckpointKey } from "../../engine/persistence/checkpointService.ts";
import { createMemoryStorageAdapter, SaveGameStore } from "../../engine/persistence/saveGameStore.ts";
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

/** Drives the reference car straight ahead for two seconds over a flat terrain painted with `material` (or none). */
async function drive(material: string | null, { throttle = 1, frames = 120, store, initialSlot, saveSlot, probe }: DriveOptions = {}) {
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
    ...(store ? { checkpoint: { store, ...(initialSlot ? { initialSlot } : {}) } } : {}),
  } satisfies BootOptions;
  const game = (await bootGame(options))!;
  pending!(0);
  const world = game.world;
  world.services.require(VehicleServiceKey).input(car.id, { throttle, brake: 0, steer: 0, handbrake: false });
  for (let frame = 1; frame <= frames; frame += 1) pending!(frame * 1000 / 60);
  const deformation = world.services.require(TerrainDeformationKey);
  const state = world.services.require(VehicleServiceKey).state(car.id)!;
  // Mud keeps its ruts: halfway between where the front left tyre started and where it is now.
  const [x, , z] = state.wheels[0]!.hardPoint!;
  const startZ = car.transform.p[2]! + state.wheels[0]!.position[2];
  const rutAt = [x, (startZ + z) / 2] as const;
  const result = {
    snapshot: deformation.snapshot(), state, rutAt, rut: deformation.sample(...rutAt).depth,
    probed: probe ? deformation.sample(...probe).depth : 0,
    saved: saveSlot ? world.services.require(CheckpointKey).save(saveSlot) : false,
  };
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
