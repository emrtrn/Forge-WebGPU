// Ported from Forge WebGL tests/engine/terrainSurface.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest; 5 check(s) not yet portable left out. docs/PORT_LOG.md §2.
import { applyTerrainBrush, createTerrainEditWorld } from "./terrainEdit.ts";
import assert from "node:assert/strict";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../environment/worldEnvironment.ts";
import { PhysicsSubsystem } from "../physics/physicsSubsystem.ts";
import { resolvePhysicsBodies } from "../../../tests/reference/forge-webgl/physicsBodies.ts";
import { nominalWheelLoad, sinkage, vehicleWheelWidth } from "../physics/surface/sinkage.ts";
import { NEUTRAL_SURFACE_SAMPLE, createPhysicalMaterialSurfaceProvider, resolveSurfaceSample, type VehicleSurfaceProvider } from "../physics/surface/surfaceResponse.ts";
import { NEUTRAL_VEHICLE_INPUT, createReferenceCarDefinition } from "../physics/vehicle/vehicleTypes.ts";
import { TerrainSurfaceSampler, createTerrainSurfaceProvider, terrainLayerPhysicalMaterials, worldTerrainSurfaceSource, type TerrainContactWeather } from "./terrainSurface.ts";
import { TERRAIN_LAYERS_PER_WEIGHT_BLOCK, createFlatTerrainTile, tileKey, type TerrainTileData, type WorldTerrainDef, type WorldTerrainLayerDef } from "./terrainTypes.ts";
import { worldTerrainColliderEntities } from "../../../tests/reference/forge-webgl/terrainEntities.ts";
import { landscapeColliderActorId } from "./worldTerrainActor.ts";
import { test } from "vitest";


type Check = (label: string, fn: () => void) => void;
type CheckAsync = (label: string, fn: () => Promise<void>) => Promise<void>;
const close = (actual: number, expected: number, epsilon = 1e-9): void =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);

/**
 * TERRAIN_DEFORMATION Faz 1b: paint layers carry physical materials, and a wheel
 * on a terrain collider feels the weight-blended profile under its contact.
 */

const Q = 64;

function setWeight(tile: TerrainTileData, layer: number, vertex: number, weight: number): void {
  const block = Math.floor(layer / TERRAIN_LAYERS_PER_WEIGHT_BLOCK);
  tile.weights[block * tile.size * tile.size * 4 + vertex * 4 + (layer % TERRAIN_LAYERS_PER_WEIGHT_BLOCK)] = Math.round(weight * 255);
}

/** One flat 64 m tile centred on the origin; `paint(x, z)` returns per-layer weights at each vertex. */
function flatTerrain(layers: WorldTerrainLayerDef[], paint?: (x: number, z: number) => number[]) {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Surface", tileQuads: Q, spacing: 1, tilesX: 1, tilesZ: 1,
    origin: [-Q / 2, 0, -Q / 2], heightMin: -1, heightMax: 1, layers, tiles: [{ key: "0_0", minHeight: 0, maxHeight: 0 }],
    collision: true,
  };
  const tile = createFlatTerrainTile(def, 0, 0);
  if (paint) {
    for (let z = 0; z <= Q; z += 1) {
      for (let x = 0; x <= Q; x += 1) {
        paint(x - Q / 2, z - Q / 2).forEach((weight, layer) => setWeight(tile, layer, z * (Q + 1) + x, weight));
      }
    }
  }
  return { def, tiles: new Map([[tileKey(0, 0), tile]]) };
}

const LAYERS = (grass: string | null, mud: string | null): WorldTerrainLayerDef[] => [
  { id: "grass", name: "Grass", color: "#4a7a3a", ...(grass ? { physicalMaterial: grass } : {}) },
  { id: "mud", name: "Mud", color: "#5a4030", ...(mud ? { physicalMaterial: mud } : {}) },
];

/** Grass for x < -1, mud for x > 1, a linear blend between. */
const BORDER = (x: number): number[] => {
  const mud = Math.min(1, Math.max(0, (x + 1) / 2));
  return [1 - mud, mud];
};

const contactPoint = [0, 0, 0] as const;
const weatherAt = (snowDepth: number, wetness = 0): TerrainContactWeather => ({
  surface: { snowCoverage: 1, snowDepth, wetness, puddleFill: 0 },
  settings: WORLD_ENVIRONMENT_DEFAULTS.surface,
});

test("local depth changes wheel contact only inside the brush and respects a cleared patch", () => {
  const doc = flatTerrain(LAYERS("grass", "mud"));
  const world = createTerrainEditWorld(doc.def, doc.tiles.values());
  const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(world, true)!, () => weatherAt(0));
  const brush = { mode: "weather", channel: "snowDepth", target: .15, strength: 1, radius: 4, falloff: 1, x: 0, z: 0 } as const;
  applyTerrainBrush(world, brush);
  assert.ok(sampler.contactAt(contactPoint)!.terrain!.snowDepth > .25);
  assert.equal(sampler.contactAt([5, 0, 0])!.terrain!.snowDepth, 0);
  applyTerrainBrush(world, { ...brush, channel: "snowCoverage", target: 0 });
  assert.equal(sampler.contactAt(contactPoint)!.terrain!.snowDepth, 0);
});

test("local wetness drives the wet physical layer even without rainfall", () => {
  const doc = flatTerrain([{ ...LAYERS("sand", null)[0]!, weather: { wetPhysicalMaterial: "mud" } }]);
  const world = createTerrainEditWorld(doc.def, doc.tiles.values());
  const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(world, true)!, () => weatherAt(0));
  applyTerrainBrush(world, { mode: "weather", channel: "wetness", target: 1, strength: 1, radius: 4, falloff: 1, x: 0, z: 0 });
  assert.equal(sampler.dominantMaterialAt(contactPoint), "mud");
  assert.equal(sampler.dominantMaterialAt([6, 0, 0]), "sand");
});

test("W8: grass, dirt and sand blend toward snow, then return to the same authored profile", () => {
  const grounds: WorldTerrainLayerDef[] = [
    { id: "grass", name: "Grass", color: "#407030" },
    { id: "dirt", name: "Dirt", color: "#503020", physicalMaterial: "default" },
    { id: "sand", name: "Sand", color: "#dfc590", physicalMaterial: "sand", physicalMaterialOverrides: { rollingResistance: .31 } },
  ];
  for (const layer of grounds) {
    let weather: TerrainContactWeather | null = null;
    const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain([layer]), true)!, () => weather);
    const base = sampler.sampleAt(contactPoint);
    weather = weatherAt(.025);
    const thin = sampler.contactAt(contactPoint)!;
    close(thin.terrain!.snowShare, .15625);
    assert.ok(thin.profile.frictionSlipScale < base!.frictionSlipScale);
    assert.equal(thin.materialId, layer.physicalMaterial ?? null);
    weather = weatherAt(.3);
    assert.deepEqual(sampler.sampleAt(contactPoint), resolveSurfaceSample("snow"));
    assert.equal(sampler.dominantMaterialAt(contactPoint), "snow");
    weather = weatherAt(0);
    assert.deepEqual(sampler.sampleAt(contactPoint), base);
    weather = { ...weatherAt(.3), settings: { ...weather.settings, snowSpread: .5 } };
    assert.deepEqual(sampler.sampleAt(contactPoint), base);
  }
});

test("W8: paint weights and snow acceptance govern the blend, and shelter and water return the base profile", () => {
  const layers = LAYERS("sand", "mud");
  let weather: TerrainContactWeather | null = weatherAt(.4);
  const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain(layers, BORDER))!, () => weather);
  const mixed = sampler.contactAt(contactPoint)!;
  close(mixed.terrain!.snowDepth, .2);
  close(mixed.terrain!.snowShare, .5);
  assert.deepEqual(mixed.profile, resolveSurfaceSample([{ physicalMaterialId: "snow", weight: 1 }, { physicalMaterialId: "mud", weight: 1 }]));
  assert.equal(sampler.dominantMaterialAt([-1, 0, 0]), "snow");
  assert.deepEqual(sampler.sampleAt([10, 0, 0]), resolveSurfaceSample("mud"));
  weather = { ...weather, sheltered: () => true };
  assert.deepEqual(sampler.sampleAt(contactPoint), mixed.terrain!.baseProfile);
  weather = { ...weatherAt(.4), submerged: () => true };
  assert.deepEqual(sampler.sampleAt(contactPoint), mixed.terrain!.baseProfile);
  weather = null;
  assert.deepEqual(sampler.sampleAt(contactPoint), mixed.terrain!.baseProfile);
});

test("W8: a wet preset follows local wetting and painted snow survives a melt", () => {
  const layer = { ...LAYERS("sand", null)[0]!, weather: { wetting: .75, wetPhysicalMaterial: "mud" } };
  let weather = weatherAt(0, 1);
  const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain([layer]))!, () => weather);
  assert.deepEqual(sampler.sampleAt(contactPoint), resolveSurfaceSample([
    { physicalMaterialId: "sand", weight: 1 }, { physicalMaterialId: "mud", weight: 3 },
  ]));
  assert.equal(sampler.dominantMaterialAt(contactPoint), "mud");
  // Ground under water is soaked in any weather, under a roof too, and snow does not lie on it.
  const soaked = sampler.contactAt(contactPoint)!;
  weather = { ...weatherAt(.4), submerged: () => true, sheltered: () => true };
  assert.deepEqual(sampler.contactAt(contactPoint), soaked);
  weather = weatherAt(0);
  assert.deepEqual(sampler.sampleAt(contactPoint), resolveSurfaceSample("sand"));
  const permanent = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain(LAYERS("snow", null)))!, () => weather);
  assert.equal(permanent.dominantMaterialAt(contactPoint), "snow");
  assert.equal(permanent.contactAt(contactPoint)!.terrain!.snowDepth, 0);
});

test("wet soil blends deformation and sinkage with the same contact weights", () => {
  for (const dry of [null, "sand"]) {
    const layer = { ...LAYERS(dry, null)[0]!, weather: { wetPhysicalMaterial: "mud" } };
    let weather = weatherAt(0);
    const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain([layer]), true)!, () => weather);
    const mud = resolveSurfaceSample("mud").softGround!;
    const dryDepth = resolveSurfaceSample(dry).softGround?.maxDepth ?? 0;
    assert.equal(sampler.deformable, true);
    assert.equal(sampler.deformationAt(contactPoint)?.maxDepth ?? 0, dryDepth);
    for (const share of [0.25, 0.75, 1]) {
      weather = weatherAt(0, share);
      const deformation = sampler.deformationAt(contactPoint)!;
      const soil = sampler.contactAt(contactPoint)!.terrain!.baseProfile;
      close(deformation.maxDepth * deformation.deformability, dryDepth * (1 - share) + mud.maxDepth * share);
      close(deformation.maxDepth, soil.softGround!.maxDepth);
      close(deformation.deformability, soil.deformability);
      close(deformation.digRate, soil.softGround!.digRate);
    }
    weather = weatherAt(.3, 1);
    const snow = sampler.contactAt(contactPoint)!;
    assert.equal(snow.materialId, "snow");
    assert.deepEqual(snow.terrain!.baseProfile, resolveSurfaceSample("mud"));
    for (const block of [{ sheltered: () => true }, {}]) {
      weather = { ...weatherAt(0, Object.keys(block).length > 0 ? 1 : 0), ...block };
      assert.equal(sampler.deformationAt(contactPoint)?.maxDepth ?? 0, dryDepth);
    }
    weather = { ...weatherAt(0), submerged: () => true };
    assert.equal(sampler.deformationAt(contactPoint)!.maxDepth, mud.maxDepth);
  }
});

export function registerTerrainSurfaceTests(check: Check): void {
  check("terrain surface: a terrain with no physical material layer builds no source", () => {
    assert.equal(terrainLayerPhysicalMaterials([{}, { physicalMaterial: null }]), null);
    assert.deepEqual(terrainLayerPhysicalMaterials([{}, { physicalMaterial: "mud" }]), [null, "mud"]);
    assert.equal(worldTerrainSurfaceSource(flatTerrain(LAYERS(null, null), BORDER)), null);
  });

  check("terrain surface: layer weights blend like resolveSurfaceSample across a mud border", () => {
    const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain(LAYERS(null, "mud"), BORDER))!);
    const mud = resolveSurfaceSample("mud");
    assert.deepEqual(sampler.sampleAt([-10, 0, 3]), NEUTRAL_SURFACE_SAMPLE);
    assert.deepEqual(sampler.sampleAt([10, 0, 3]), mud);
    // Vertex weights are stored as bytes and interpolated between vertices.
    const stored = (x: number, layer: number): number => Math.round(BORDER(x)[layer]! * 255) / 255;
    for (const x of [-0.75, -0.2, 0, 0.4, 0.9]) {
      const fx = x - Math.floor(x);
      const weight = (layer: number) => stored(Math.floor(x), layer) * (1 - fx) + stored(Math.floor(x) + 1, layer) * fx;
      const expected = resolveSurfaceSample([
        { physicalMaterialId: null, weight: weight(0) }, { physicalMaterialId: "mud", weight: weight(1) },
      ]);
      const actual = sampler.sampleAt([x, 0, 3])!;
      close(actual.tractionCoefficient!, expected.tractionCoefficient!);
      for (const key of ["frictionSlipScale", "sideFrictionScale", "rollingResistance", "deformability"] as const) {
        close(actual[key], expected[key]);
      }
    }
    assert.equal(sampler.sampleAt([Q, 0, 0]), null, "off the terrain");
    assert.equal(sampler.dominantMaterialAt([-0.75, 0, 0]), null);
    assert.equal(sampler.dominantMaterialAt([0.75, 0, 0]), "mud");
  });

  check("terrain surface: collider ids map to the Landscape actor; other ground uses the fallback", () => {
    assert.equal(landscapeColliderActorId("landscape:world:3_-2"), "world");
    assert.equal(landscapeColliderActorId("landscape:legacy"), "legacy");
    assert.equal(landscapeColliderActorId("landscape:a:b"), "a:b");
    assert.equal(landscapeColliderActorId("landscape-splines:world"), null);
    assert.equal(landscapeColliderActorId("rock"), null);
    const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource(flatTerrain(LAYERS(null, "mud"), BORDER))!);
    const fallbackCalls: (string | null)[] = [];
    const fallback: VehicleSurfaceProvider = (_vehicle, _wheel, ground) => {
      fallbackCalls.push(ground);
      return resolveSurfaceSample("snow");
    };
    const provider = createTerrainSurfaceProvider(
      (id) => landscapeColliderActorId(id) === "world" ? sampler : undefined, fallback);
    assert.deepEqual(provider("car", 0, "landscape:world:0_0", [10, 0, 0]), resolveSurfaceSample("mud"));
    assert.deepEqual(provider("car", 0, "landscape:world:0_0", [500, 0, 0]), NEUTRAL_SURFACE_SAMPLE);
    assert.deepEqual(provider("car", 0, "landscape:other:0_0", [10, 0, 0]), resolveSurfaceSample("snow"));
    assert.deepEqual(provider("car", 0, "rock", [10, 0, 0]), resolveSurfaceSample("snow"));
    assert.deepEqual(provider("car", 0, null, [10, 0, 0]), resolveSurfaceSample("snow"));
    assert.deepEqual(fallbackCalls, ["landscape:other:0_0", "rock", null]);
  });

  check("sinkage: an empty vehicle presses half the layer, heavier loads sink deeper but never past it", () => {
    const profile = { maxDepth: 0.22 };
    const at = (load: number, deformability = 1) => sinkage(profile, deformability, { load, nominalLoad: 3000, width: 0.25 });
    close(at(3000), 0.11);
    close(at(6000), 0.165);
    close(at(3000, 0.5), 0.055);
    close(at(3000, 2), 0.11, 1e-12);
    let previous = 0;
    for (const ratio of [0.25, 0.5, 1, 1.5, 2, 4, 8]) {
      const depth = at(3000 * ratio);
      assert.ok(depth > previous && depth < 0.22, `ratio ${ratio}: ${depth}`);
      previous = depth;
    }
    close(sinkage(profile, 1, { load: Number.MAX_VALUE, nominalLoad: Number.MIN_VALUE, width: 0.25 }), 0.22);
    for (const [deformability, load, nominalLoad] of [[0, 3000, 3000], [-1, 3000, 3000], [1, -1, 3000], [1, 0, 3000],
      [1, 3000, 0], [1, NaN, 3000], [NaN, 3000, 3000], [1, 3000, Infinity]]) {
      assert.equal(sinkage(profile, deformability!, { load: load!, nominalLoad: nominalLoad!, width: 0.25 }), 0);
    }
    assert.equal(sinkage(undefined, 1, { load: 3000, nominalLoad: 3000, width: 0.25 }), 0);
    assert.equal(sinkage({ maxDepth: -1 }, 1, { load: 3000, nominalLoad: 3000, width: 0.25 }), 0);
  });

  check("sinkage: nominal load is the empty chassis weight per wheel; width defaults from the radius", () => {
    const car = createReferenceCarDefinition();
    close(nominalWheelLoad(car), car.massKg * 9.81 / car.wheels.length);
    assert.equal(nominalWheelLoad({ massKg: 1000, wheels: [] }), 0);
    close(vehicleWheelWidth({ radius: 0.4 }), 0.28);
    assert.equal(vehicleWheelWidth({ radius: 0.4, width: 0.5 }), 0.5);
  });
}

/** Reference car on a flat World Terrain heightfield, full throttle; forward speed every 0.5 s. */
async function driveOnTerrain(layers: WorldTerrainLayerDef[], provider: "mesh" | "terrain"): Promise<{ speeds: number[]; ground: Set<string> }> {
  const terrain = flatTerrain(layers);
  const physics = new PhysicsSubsystem({ backend: "rapier" });
  physics.setGravity([0, -9.81, 0]);
  physics.setTransformSink(() => {});
  physics.replaceBodies(resolvePhysicsBodies([...worldTerrainColliderEntities({ id: "world", name: "World", collision: true }, terrain), {
    id: "car",
    components: {
      Transform: { position: [0, 1, -20], rotation: [0, 0, 0], scale: [1, 1, 1] },
      Collider: { shape: "box", size: [1.8, 0.6, 4.2], isStatic: false, isSensor: false, simulatePhysics: true },
    },
  }]));
  try {
    await physics.init();
    const mesh = createPhysicalMaterialSurfaceProvider((id) => physics.colliderPhysicalMaterialId(id));
    const source = worldTerrainSurfaceSource(terrain);
    const sampler = source ? new TerrainSurfaceSampler(source) : null;
    physics.setVehicleSurfaceProvider(provider === "mesh" ? mesh
      : createTerrainSurfaceProvider((id) => landscapeColliderActorId(id) === "world" ? sampler : undefined, mesh));
    assert.equal(physics.createVehicle("car", createReferenceCarDefinition()), true);
    const dt = 1 / 60;
    let frame = 0;
    const tick = (seconds: number): void => {
      for (let step = 0; step < Math.round(seconds / dt); step += 1) {
        frame += 1;
        physics.update({ deltaSeconds: dt, elapsedSeconds: frame * dt, frame });
      }
    };
    tick(1);
    physics.setVehicleInput("car", { ...NEUTRAL_VEHICLE_INPUT, throttle: 1 });
    const speeds: number[] = [];
    const ground = new Set<string>();
    for (let index = 0; index < 6; index += 1) {
      tick(0.5);
      const state = physics.vehicleState("car")!;
      speeds.push(state.forwardSpeed);
      for (const wheel of state.wheels) if (wheel.groundEntityId) ground.add(wheel.groundEntityId);
    }
    return { speeds, ground };
  } finally {
    physics.dispose();
  }
}

export async function registerTerrainSurfaceRapierTests(checkAsync: CheckAsync): Promise<void> {
  await checkAsync("terrain surface rapier: a terrain without physical materials drives exactly like the collider provider", async () => {
    const mesh = await driveOnTerrain(LAYERS(null, null), "mesh");
    const terrain = await driveOnTerrain(LAYERS(null, null), "terrain");
    assert.deepEqual(terrain.speeds, mesh.speeds);
    assert.deepEqual([...terrain.ground], ["landscape:world:0_0"]);
  });

  await checkAsync("terrain surface rapier: a mud paint layer slows the car on a World Terrain heightfield", async () => {
    const neutral = await driveOnTerrain(LAYERS(null, null), "terrain");
    const mud = await driveOnTerrain(LAYERS("mud", null), "terrain");
    assert.ok(mud.speeds[1]! > 0 && mud.speeds[1]! < neutral.speeds[1]! * 0.8, `1 s: mud=${mud.speeds[1]}, neutral=${neutral.speeds[1]}`);
    assert.ok(mud.speeds[5]! < neutral.speeds[5]! * 0.8, `3 s: mud=${mud.speeds[5]}, neutral=${neutral.speeds[5]}`);
    // The collider-material path cannot see paint layers: the same terrain stays neutral there.
    assert.deepEqual((await driveOnTerrain(LAYERS("mud", null), "mesh")).speeds, neutral.speeds);
  });
}

registerTerrainSurfaceTests(test as unknown as Parameters<typeof registerTerrainSurfaceTests>[0]);
await registerTerrainSurfaceRapierTests(test as unknown as Parameters<typeof registerTerrainSurfaceRapierTests>[0]);
