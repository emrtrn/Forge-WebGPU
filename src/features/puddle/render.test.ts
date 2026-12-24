import { describe, expect, test, vi } from "vitest";
import { Group, PerspectiveCamera, Scene, Texture, type Mesh } from "three/webgpu";
import * as puddleMaterial from "../../render/materials/puddle.ts";
import { createPuddleWindNormal, puddleWindNormal } from "../../render/sync/puddleWindNormal.ts";
import { STARTER_WATER_NORMAL } from "../../render/resources/textures.ts";
import { resolveLevelWind } from "../../engine/environment/wind.ts";
import { createServices, type ActorId, type ComponentEntry, type WorldActor } from "../../core/index.ts";
import { resolveQualitySettings } from "../../engine/perf/qualityProfiles.ts";
import { StaticCollisionSourceKey } from "../../engine/physics/physicsService.ts";
import { VehicleServiceKey } from "../../engine/physics/vehicle/worldVehicle.ts";
import type { VehicleState, VehicleWheelState } from "../../engine/physics/vehicle/vehicleTypes.ts";
import { NEW_PUDDLE_APPEARANCE, PUDDLE_WHEEL_RIPPLE_DEFAULTS, PUDDLE_WIND_DEFAULTS } from "../../engine/terrain/puddleWater.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import { createTerrainResidency, TerrainResidencyKey } from "../../engine/terrain/terrainResidency.ts";
import { createFlatTerrainTile, tileKey, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import type { TerrainData, TerrainTileReader } from "../../render/resources/terrains.ts";
import type { WorldResources } from "../../render/resources/worldResources.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import binding from "./render.ts";
import { Puddle, PuddleStatusKey, type PuddleData } from "./schema.ts";
import { PuddleSurfaceLevelKey } from "../../engine/water/waterSurfaceQueries.ts";

const TERRAIN = "ast_00000000000000000000000000000001";

/** A 2 x 2 tile bowl (32 quads, 1 m) centred on the origin, datum 4: height 4 + 0.01 r². */
function bowl(streams: boolean) {
  const q = 32;
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Bowl", tileQuads: q, spacing: 1, tilesX: 2, tilesZ: 2,
    origin: [-32, 4, -32], heightMin: -50, heightMax: 50, collision: true, layers: [], tiles: [],
  };
  const tiles = new Map<string, TerrainTileData>();
  for (let tz = 0; tz < 2; tz += 1) {
    for (let tx = 0; tx < 2; tx += 1) {
      const tile = createFlatTerrainTile(def, tx, tz);
      for (let z = 0; z <= q; z += 1) {
        for (let x = 0; x <= q; x += 1) {
          const wx = -32 + tx * q + x;
          const wz = -32 + tz * q + z;
          tile.heights[z * (q + 1) + x] = 0.01 * (wx * wx + wz * wz);
        }
      }
      tiles.set(tileKey(tx, tz), tile);
      def.tiles.push({ key: tileKey(tx, tz), minHeight: 0, maxHeight: 50 });
    }
  }
  const reads: string[] = [];
  const terrain: TerrainData = {
    def,
    global: buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles)),
    tiles: streams ? null : tiles,
    layers: [],
    revisions: { document: null, global: null, tiles: new Map() },
    readTile: async () => { throw new Error("the game binding reads tiles through openTiles"); },
    layersFor: async () => [],
    openTiles(): TerrainTileReader {
      return { read: async (key) => (reads.push(key), tiles.get(key)!), dispose: () => {} };
    },
  };
  return { terrain, reads };
}

function harness(options: { streams?: boolean; puddle?: Partial<PuddleData>; at?: [number, number, number]; terrain?: boolean;
  weather?: { fill: number }; vehicle?: { state: VehicleState | null } } = {}) {
  const { terrain, reads } = bowl(options.streams ?? false);
  const terrainActor = {
    id: "act_00000000000000000000000000000001" as ActorId, name: "Bowl",
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { terrain: { type: "forge.terrain@2", data: TERRAIN, material: null } },
  } as unknown as WorldActor;
  const make = (p: [number, number, number], fields: Partial<PuddleData> = {}) =>
    ({
      id: "act_00000000000000000000000000000002" as ActorId, name: "Puddle",
      transform: { p, r: [0, 0, 0, 1], s: [1, 1, 1] },
      components: { puddle: { type: "forge.puddle@1", parent: null, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, ...defaults(), ...options.puddle, ...fields } },
    }) as unknown as WorldActor;
  const actors = new Map<string, WorldActor>([[terrainActor.id, terrainActor]]);
  const holds = { open: 0, released: [] as string[], loads: 0 };
  const resources = {
    terrain: async () => (holds.loads += 1, terrain),
    release: (key: string) => holds.released.push(key),
    busy: () => {
      holds.open += 1;
      let open = true;
      return () => {
        if (open) holds.open -= 1;
        open = false;
      };
    },
    track: <T,>(work: Promise<T>) => work,
  } as unknown as WorldResources;
  const services = createServices();
  const groundIds: string[] = [];
  const vehicle = options.vehicle;
  const vehicleActor = { id: "act_00000000000000000000000000000003" as ActorId, name: "Car",
    components: { vehicle: { type: "forge.vehicle@1" } } } as unknown as WorldActor;
  if (vehicle && terrain.tiles) {
    services.provide(VehicleServiceKey, { state: () => vehicle.state, definition: () => null, input: () => false });
    services.provide(StaticCollisionSourceKey, { add: (id) => groundIds.push(id), remove: () => {}, ray: () => null });
    const residency = createTerrainResidency(services);
    residency.place({ actor: terrainActor.id, component: "terrain", document: { def: terrain.def, tiles: new Map(terrain.tiles) } });
    services.provide(TerrainResidencyKey, residency);
  }
  const weather = options.weather;
  if (weather) services.provide(WorldEnvironmentKey, { controller: { current: () => ({ surface: { puddleFill: weather.fill }, weather: { preset: "clear", intensity: 0 }, season: "summer" }) } } as never);
  const root = new Group();
  const quality = { ...resolveQualitySettings("high") };
  const ctx = {
    world: {
      services,
      actor: (id: ActorId) => actors.get(id),
      componentsOf: (type: string): ComponentEntry[] => {
        if (type === "forge.terrain" && options.terrain !== false) return [{ actor: terrainActor, key: "terrain", component: terrainActor.components.terrain! }];
        if (type === "forge.vehicle" && vehicle) return [{ actor: vehicleActor, key: "vehicle", component: vehicleActor.components.vehicle! }];
        return [];
      },
    },
    scene: new Scene(),
    root,
    resources,
    quality: () => quality,
  } as unknown as RenderBindingContext;
  const instance = binding.create(ctx);
  const camera = new PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 12, 14);
  camera.lookAt(0, 4, 0);
  camera.updateMatrixWorld();
  const frame = (dt = 1 / 60) => instance.sync?.({ dt, camera, cullCamera: camera });
  /** Frames until every fill settled (or 200 frames). */
  const settle = async () => {
    for (let i = 0; i < 200; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      frame();
      if (holds.open === 0) return;
    }
  };
  let puddle = make(options.at ?? [0, 4.3, 0]);
  actors.set(puddle.id, puddle);
  instance.actorsAdded?.([puddle]);
  const meshes = () => root.children.filter((child) => (child as Mesh).isMesh && child.name === "Puddle/puddle") as Mesh[];
  const status = () => services.get(PuddleStatusKey)!.result(puddle.id, "puddle");
  const move = (p: [number, number, number], fields: Partial<PuddleData> = {}) => {
    const previous = puddle;
    const transformOnly = Object.keys(fields).length === 0;
    // The live World updates the same actor object for transform-only edits.
    if (transformOnly) puddle.transform = { ...puddle.transform, p };
    else puddle = make(p, { ...(previous.components.puddle as unknown as PuddleData), ...fields });
    actors.set(puddle.id, puddle);
    instance.actorsChanged?.([{ actor: puddle, previous, transformOnly }]);
  };
  return { instance, holds, reads, meshes, status, settle, move, quality, frame, groundIds,
    waterLevel: services.require(PuddleSurfaceLevelKey), remove: () => instance.actorsRemoved?.([puddle]) };
}

function defaults(): PuddleData {
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(Puddle.fields)) out[key] = (field as { default: unknown }).default;
  return out as unknown as PuddleData;
}

describe("puddle binding", () => {
  test("F8-P: moving tyres emit on the owned wet terrain, respect the ripple cap, and pause or clear without changing the graph", async () => {
    const materialFactory = vi.spyOn(puddleMaterial, "createPuddleMaterial");
    const weather = { fill: 1 };
    const vehicle: { state: VehicleState | null } = { state: null };
    const { groundIds, settle, frame, move, quality, instance } = harness({ weather, vehicle, puddle: { reflectionMode: "environment" } });
    try {
      await settle();
      const material = materialFactory.mock.results.at(-1)!.value as ReturnType<typeof puddleMaterial.createPuddleMaterial>;
      const rings = vi.spyOn(material, "setWheelRipples");
      const graph = material.material.normalNode, version = material.material.version;
      const wheel = (x: number, groundEntityId: string, inContact = true): VehicleWheelState => ({
        position: [0, 0, 0], radius: .35, suspensionLength: .3, suspensionForce: 1000,
        rotation: 1, steering: 0, inContact, groundEntityId,
        contactPoint: [x, 4.16, 0], worldCenter: [x, 4.5, 0], worldAxle: [1, 0, 0], hardPoint: null,
      });
      const drive = (wheels: VehicleWheelState[], forwardSpeed = 2) => {
        vehicle.state = { forwardSpeed, engineLoad: .1, drivetrain: null, wheels };
      };
      const ownGround = groundIds.at(-1)!;
      drive([wheel(4, "unrelated-collider"), wheel(4, ownGround, false), wheel(8, ownGround),
        { ...wheel(0, ownGround), worldCenter: [0, 3.8, 0] }]);
      frame();
      expect(material.wheelRippleCount).toBe(0);
      quality.terrainWaterQuality = "low";
      drive(Array.from({ length: 6 }, (_, i) => wheel(3.8 + i * .1, ownGround)));
      frame();
      expect(material.wheelRippleCount).toBe(4);
      expect(rings.mock.calls.at(-1)![2].every((row) => row.some((radius) => radius > 0))).toBe(true);
      frame(0);
      expect(rings.mock.calls.at(-1)![0].every((ripple) => ripple.age === 0)).toBe(true);
      frame();
      expect(rings.mock.calls.at(-1)![0].some((ripple) => ripple.age > 0)).toBe(true);
      weather.fill = .2;
      frame();
      expect(material.wheelRippleCount).toBe(0);

      weather.fill = 1;
      drive([wheel(0, ownGround)], 0);
      frame();
      expect(material.wheelRippleCount).toBe(0);
      drive([wheel(0, ownGround, false)]);
      frame();
      drive([wheel(0, ownGround)]);
      frame();
      expect(material.wheelRippleCount).toBe(1);
      move([0, 4.3, 0], { wheelRipplesEnabled: false });
      frame(0);
      expect(material.wheelRippleCount).toBe(0);
      expect(material.material.normalNode).toBe(graph);
      expect(material.material.version).toBe(version);
    } finally {
      instance.dispose?.();
      materialFactory.mockRestore();
    }
  });

  test("wind: no normal has no ripples; phase and material graph stay continuous across pause and appearance edits", () => {
    const d = defaults();
    const material = puddleMaterial.createPuddleMaterial(d);
    const wind = resolveLevelWind({}, null);
    const normal = new Texture();
    material.setWindNormal(normal);
    const graph = material.material.normalNode;
    const version = material.material.version;
    material.updateWind(wind, 0, d, 0, 0);
    material.updateWind(wind, 1, d, 0, 0);
    const phase = material.windMotion.phase;
    expect(phase).toBeGreaterThan(0);
    material.updateWind(wind, 1, { ...d, windSpeedResponse: 2 }, 0, 0);
    expect(material.windMotion.phase).toBe(phase);
    material.updateWind(wind, 2, d, 0, 0);
    expect(material.windMotion.phase).not.toBe(phase);
    expect(material.material.normalNode).toBe(graph);
    expect(material.material.version).toBe(version);
    material.setWindNormal(null);
    expect(material.material.normalNode).not.toBe(graph);
    material.dispose();
    normal.dispose();
  });

  test("puddle wind chooses the authored normal or the project starter texture when enabled", () => {
    const indexed = { hasTexture: (guid: string) => guid === STARTER_WATER_NORMAL };
    const empty = { hasTexture: () => false };
    expect(puddleWindNormal(indexed, true, null)).toBe(STARTER_WATER_NORMAL);
    expect(puddleWindNormal(indexed, true, "custom")).toBe("custom");
    expect(puddleWindNormal(indexed, false, "custom")).toBeNull();
    expect(puddleWindNormal(empty, true, null)).toBeNull();
  });

  test("puddle wind: late normal load cannot resurrect a deleted body or discarded draft", async () => {
    const pending = new Map<string, (texture: Texture) => void>();
    const released: string[] = [];
    const shown: (Texture | null)[] = [];
    const resources = {
      texture: (guid: string) => new Promise<Texture>((resolve) => pending.set(guid, resolve)),
      release: (key: string) => released.push(key),
    } as unknown as WorldResources;
    const loader = createPuddleWindNormal(resources, (texture) => shown.push(texture));
    const first = new Texture();
    const second = new Texture();
    loader.update("first");
    loader.update("second");
    pending.get("first")!(first);
    await Promise.resolve();
    expect(shown).toEqual([null, null]);
    pending.get("second")!(second);
    await Promise.resolve();
    expect(shown.at(-1)).toBe(second);
    loader.update("third");
    loader.dispose();
    pending.get("third")!(first);
    await Promise.resolve();
    expect(shown.at(-1)).toBeNull();
    expect(released).toEqual(["texture:first:linear", "texture:second:linear", "texture:third:linear"]);
    first.dispose();
    second.dispose();
  });

  test("the schema keeps Forge's defaults and ranges (a new puddle: planar)", () => {
    const d = defaults();
    for (const key of ["color", "opacity", "roughness", "reflectionStrength", "reflectionQuality", "planarReflectionStrength", "mudDensity", "mudColor"] as const) {
      expect(d[key], key).toBe(NEW_PUDDLE_APPEARANCE[key]);
    }
    expect(d.reflectionMode).toBe("planar");
    for (const [key, value] of Object.entries({ ...PUDDLE_WIND_DEFAULTS, ...PUDDLE_WHEEL_RIPPLE_DEFAULTS })) expect(d[key as keyof PuddleData], key).toBe(value);
  });

  test("fills the bowl under its seed to its level, holds readiness until then and publishes the outcome", async () => {
    const { holds, meshes, status, settle } = harness();
    expect(holds.open).toBe(1);
    expect(status()?.status).toBe("loading");
    await settle();
    expect(holds.open).toBe(0);
    const result = status()!;
    expect(result.status).toBe("ready");
    // 0.3 m over the bottom: a disc of radius sqrt(30).
    expect(Math.abs(result.area - Math.PI * 30)).toBeLessThan(3);
    const [mesh] = meshes();
    expect(mesh!.visible).toBe(true);
    const positions = mesh!.geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i += 1) expect(positions.getY(i)).toBeCloseTo(4.3, 5);
    expect(mesh!.geometry.getAttribute("puddleDepth").count).toBe(positions.count);
  });

  test("a streamed terrain lends its tiles through its reader: only the area's", async () => {
    const { reads, status, settle } = harness({ streams: true, puddle: { size: 6 }, at: [0, 4.05, 0] });
    await settle();
    expect(status()!.status).toBe("ready");
    expect(reads.sort()).toEqual(["0_0", "0_1", "1_0", "1_1"]);
  });

  test("moving it fills again; a failed fill keeps the previous surface, a dry seed clears it", async () => {
    const { meshes, status, settle, move } = harness();
    await settle();
    const first = meshes()[0]!.geometry;
    // Raised past the working area: open boundary, the old surface stays.
    move([0, 4.5, 0]);
    expect(status()!.status).toBe("loading");
    await settle();
    expect(status()!.status).toBe("open-boundary");
    expect(meshes()[0]!.geometry).toBe(first);
    expect(meshes()[0]!.visible).toBe(true);
    // A larger working area holds it.
    move([0, 4.5, 0], { size: 20 });
    await settle();
    expect(status()!.status).toBe("ready");
    expect(status()!.area).toBeGreaterThan(Math.PI * 45);
    // Below the bottom: dry, nothing drawn.
    move([0, 3.9, 0]);
    await settle();
    expect(status()!.status).toBe("dry");
    expect(meshes()[0]!.visible).toBe(false);
  });

  test("weather fill: the World Environment's standing water lowers the water until it is gone; not following, or no World Environment, stays full", async () => {
    const weather = { fill: 0 };
    const { meshes, status, settle, frame, move, waterLevel, remove } = harness({ weather });
    await settle();
    expect(meshes()[0]!.visible).toBe(false);
    expect(status()!.message).toContain("Follow Weather");
    weather.fill = 1;
    frame();
    expect(meshes()[0]!.visible).toBe(true);
    expect(status()!.message).toContain("%100");
    expect(waterLevel(0, 0)).toBeCloseTo(4.3);
    expect(waterLevel(12, 12)).toBeNull();
    weather.fill = 0.5;
    expect(waterLevel(0, 0)).toBeLessThan(4.3);
    frame();
    expect(meshes()[0]!.visible).toBe(true);
    expect(status()!.message).toContain("%50");
    weather.fill = 0;
    expect(waterLevel(0, 0)).toBeNull();
    frame();
    expect(meshes()[0]!.visible).toBe(false);
    expect(status()!.status).toBe("ready");
    expect(status()!.message).toContain("su görünmüyor");
    move([0, 4.3, 0], { followWeather: false });
    frame();
    expect(meshes()[0]!.visible).toBe(true);
    expect(status()!.message).not.toContain("%");
    expect(waterLevel(0, 0)).toBeCloseTo(4.3);
    remove();
    expect(waterLevel(0, 0)).toBeNull();
    const without = harness();
    await without.settle();
    expect(without.meshes()[0]!.visible).toBe(true);
  });

  test("no terrain under the seed, or none at all, is reported; removal gives the terrain back", async () => {
    const off = harness({ at: [60, 4.3, 0] });
    await off.settle();
    expect(off.status()!.status).toBe("no-terrain");
    const none = harness({ terrain: false });
    await none.settle();
    expect(none.status()!.status).toBe("no-terrain");
    const held = harness();
    await held.settle();
    held.remove();
    expect(held.meshes()).toEqual([]);
    expect(held.holds.released).toContain(`terrain:${TERRAIN}`);
  });
});
