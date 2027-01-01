import { describe, expect, test } from "vitest";
import { BufferAttribute, Color, Mesh, MeshBasicNodeMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector4, WebGPURenderer } from "three/webgpu";
import { liftedRoadMaterial, ROAD_WEAR } from "./roadLift.ts";
import { roadSnowBindings, roadSnowMaterials } from "./roadSnowFilm.ts";
import { roadWaterBindings, roadWaterMaterials } from "./roadWater.ts";
import { SnowTrackOwner } from "../sync/snowTrackOwner.ts";
import { ROAD_HOLLOW_ATTRIBUTE } from "../../engine/terrain/roadRelief.ts";
import { SnowUseProfiles } from "../../engine/terrain/snowUse.ts";
import { createSurfaceCover } from "./surfaceCover.ts";
import { createSurfaceWeather, MATERIAL_HOLLOW_KEY, MATERIAL_WATERLINE_KEY, MATERIAL_WEATHER_KEY } from "./surfaceWeather.ts";
import { MATERIAL_GROUND_BLEND_KEY } from "./groundBlend.ts";
import { createTerrainSurfaceSampler } from "./terrainSurfaceSample.ts";
import { createTerrainWaterEffects } from "../water/terrainWaterEffects.ts";
import { roadMeltWater } from "../../engine/environment/roadWater.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { actorId } from "../../core/level/testKit.ts";

const weatherOf = (material: unknown) => (material as { forgeWeather?: unknown }).forgeWeather;

interface StorageBinding { readonly isStorageBuffer?: boolean; readonly attribute: { readonly array: Float32Array } }

function shaderPrograms(storage?: StorageBinding[], textures?: Set<unknown>) {
  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): {
      camera: PerspectiveCamera; scene: Scene; build(): void; vertexShader: string; fragmentShader: string;
      getBindings(): { bindings: (StorageBinding & { isSampledTexture?: boolean; texture?: unknown })[] }[];
    };
  };
  backend.capabilities.getUniformBufferLimit = () => 65536;
  const mesh = new Mesh(new PlaneGeometry());
  mesh.geometry.setAttribute(ROAD_WEAR, new BufferAttribute(new Float32Array(16), 4));
  mesh.geometry.setAttribute(ROAD_HOLLOW_ATTRIBUTE, new BufferAttribute(new Float32Array(4), 1));
  const camera = new PerspectiveCamera(), scene = new Scene();
  return (material: MeshStandardNodeMaterial) => {
    mesh.material = material;
    const builder = backend.createNodeBuilder(mesh, renderer);
    builder.camera = camera;
    builder.scene = scene;
    builder.build();
    if (storage) storage.push(...builder.getBindings().flatMap(group => group.bindings.filter(binding => binding.isStorageBuffer)));
    if (textures) for (const group of builder.getBindings()) for (const binding of group.bindings) {
      if (binding.isSampledTexture) textures.add(binding.texture);
    }
    // Three uses these strings as the program keys independently of the node graph's IDs.
    return { vertex: builder.vertexShader, fragment: builder.fragmentShader };
  };
}

describe("surface weather (plan phase W4)", () => {
  test("road film keeps traffic through thaw and reads thaw without traffic", () => {
    const cover = createSurfaceCover(), traffic = .7;
    const cases = [
      ["buried during snowfall", .2, 1, 0, traffic, 0],
      ["buried during thaw", .2, 1, .6, traffic, traffic],
      ["zero depth during thaw", 0, .5, 1, traffic, traffic],
      ["zero depth without thaw", 0, .5, 0, traffic, 0],
      ["no cover", 0, 0, 1, traffic, 0],
      ["no traffic during thaw", 0, .5, .8, 0, 0],
    ] as const;
    for (const [label, snowDepth, snowCoverage, snowThaw, snowTraffic, z] of cases) {
      cover.update({ state: { snowDepth, snowCoverage, snowThaw, wetness: 0, puddleFill: 0 },
        settings: { ...WORLD_ENVIRONMENT_DEFAULTS.surface, snowTraffic } });
      expect(cover.road.value, label).toMatchObject({ z, w: snowThaw });
    }
    cover.update({ state: { snowDepth: 0, snowCoverage: 0, wetness: 0, puddleFill: .1, meltWater: .5 },
      settings: { ...WORLD_ENVIRONMENT_DEFAULTS.surface, snowTraffic: traffic, wetSpread: .5 }, rain: .25 });
    expect(cover.road.value.z).toBe(0);
    expect(cover.melt.value).toEqual(new Vector4(.5, .375, roadMeltWater({ puddleFill: 0, meltWater: .5 }, 0, 1).fill * .5, 0));
    cover.update(null);
    expect(cover.melt.value).toEqual(new Vector4(0, 0, 0, 0));
    expect(cover.road.value).toMatchObject({ z: 0, w: 0 });
  });

  test("grounded roads keep their hollows and one program through snowfall and thaw", () => {
    const world = createSurfaceWeather(), textures = new Set<unknown>(), programs = shaderPrograms(undefined, textures);
    const owner = new SnowTrackOwner(1);
    const source = new MeshStandardNodeMaterial();
    source.userData[MATERIAL_HOLLOW_KEY] = true;
    const lifted = liftedRoadMaterial(source, true)!;
    roadSnowMaterials.set(lifted, roadSnowBindings(owner.bindings, []));
    roadWaterMaterials.set(lifted, roadWaterBindings([]));
    const road = world.material(lifted) as MeshStandardNodeMaterial;
    const dry = programs(road), key = road.customProgramCacheKey();
    expect(dry.vertex).toContain(ROAD_WEAR);
    expect(dry.vertex).toContain(ROAD_HOLLOW_ATTRIBUTE);
    expect(textures.has(owner.bindings.atlas.value)).toBe(true);
    expect(dry.fragment).toContain("textureSampleGrad(");
    expect(programs(world.material(source) as MeshStandardNodeMaterial).vertex).not.toContain(ROAD_WEAR);
    owner.bindings.active.value = 1;
    world.update({ state: { snowCoverage: .7, snowDepth: .004, wetness: 0, puddleFill: 0 },
      settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
    expect(road.customProgramCacheKey()).toBe(key);
    expect(programs(road)).toEqual(dry);
    world.update({ state: { snowCoverage: 1, snowDepth: .2, wetness: 1, puddleFill: .4, snowThaw: .6, freshSnow: .2, snowAge: .8 },
      settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
    expect(road.customProgramCacheKey()).toBe(key);
    expect(programs(road)).toEqual(dry);
    world.update({ state: { snowCoverage: 0, snowDepth: 0, wetness: 0, puddleFill: 0, meltWater: .5 },
      settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
    expect(road.customProgramCacheKey()).toBe(key);
    expect(programs(road)).toEqual(dry);
    world.dispose();
    owner.dispose();
    lifted.dispose();
    source.dispose();
  });

  test("road drainage without a snow atlas keeps one program in rain, drying and snow", () => {
    const world = createSurfaceWeather(), programs = shaderPrograms();
    const source = new MeshStandardNodeMaterial(), lifted = liftedRoadMaterial(source, true)!;
    const profiles = new SnowUseProfiles();
    const left = { inner: 3, low: 3.3, kerb: 3.45, walk: 5, foot: 1 };
    const right = { inner: 2.7, low: 3, kerb: 3, walk: 0, foot: .8 };
    const section = { lanes: 2, laneWidth: 3, half: 3, centre: 0, walks: [[3.45, 5], null], path: false } as const;
    profiles.add({ ...section, drainage: [left, right] });
    profiles.add(section);
    const water = roadWaterBindings(profiles.entries);
    expect(water.records.array.slice(0, 4)).toEqual([
      new Vector4(3, 3.3, 3.45, 5), new Vector4(2.7, 3, 3, 0), new Vector4(1, .8, 0, 0), new Vector4(0, 0, 0, 0),
    ]);
    roadWaterMaterials.set(lifted, water);
    const road = world.material(lifted) as MeshStandardNodeMaterial;
    const dry = programs(road), key = road.customProgramCacheKey();
    expect(key).toContain(`:drain:${water.records.id}`);
    expect(dry.fragment).toContain("array< vec4<f32>, 96 >");
    for (const [wetness, puddleFill, snowCoverage] of [[1, 1, 0], [.5, 0, 0], [.5, .3, .6]] as const) {
      world.update({ state: { wetness, puddleFill, snowCoverage, snowDepth: snowCoverage * .01 },
        settings: { ...WORLD_ENVIRONMENT_DEFAULTS.surface, patchSize: 1.5 } });
      expect(road.customProgramCacheKey()).toBe(key);
      expect(programs(road)).toEqual(dry);
    }
    world.dispose();
    lifted.dispose();
    source.dispose();
  });

  test("plain grounded roads keep each set's atlas out of other sets and the unbound program", () => {
    const world = createSurfaceWeather(), source = new MeshStandardNodeMaterial();
    const owners = [new SnowTrackOwner(1), new SnowTrackOwner(1)];
    const keys = new Set<string>();
    for (const owner of [...owners, null]) {
      const lifted = liftedRoadMaterial(source, true)!;
      if (owner) roadSnowMaterials.set(lifted, roadSnowBindings(owner.bindings, []));
      const road = world.material(lifted) as MeshStandardNodeMaterial, textures = new Set<unknown>();
      keys.add(road.customProgramCacheKey());
      const shader = shaderPrograms(undefined, textures)(road.clone());
      expect(textures).toEqual(new Set(owner ? [owner.bindings.atlas.value, owner.bindings.corridor.field.value] : []));
      if (!owner) expect(shader.fragment).not.toContain("texture_2d_array");
      lifted.dispose();
    }
    expect(keys.size).toBe(3);
    for (const owner of owners) owner.dispose();
    world.dispose();
    source.dispose();
  });

  test("ground blend uses one program for different values and keeps the off key", () => {
    const sampler = createTerrainSurfaceSampler();
    const world = createSurfaceWeather(undefined, sampler.sample);
    const make = (enabled: boolean, height: number) => {
      const material = new MeshStandardNodeMaterial();
      material.userData[MATERIAL_GROUND_BLEND_KEY] = { enabled, height, strength: 0.85, breakup: 0.5, normal: 0.6 };
      return material;
    };
    const old = world.material(new MeshStandardNodeMaterial()) as MeshStandardNodeMaterial;
    const off = world.material(make(false, 0.35)) as MeshStandardNodeMaterial;
    const rock = world.material(make(true, 0.4)) as MeshStandardNodeMaterial;
    const shore = world.material(make(true, 0.25)) as MeshStandardNodeMaterial;
    const programs = shaderPrograms();
    expect(programs(off)).toEqual(programs(old));
    expect(off.customProgramCacheKey()).not.toContain("|ground:");
    expect(rock.customProgramCacheKey()).not.toBe(off.customProgramCacheKey());
    const blended = programs(rock);
    expect(blended.fragment).toContain("textureLoad(");
    expect(blended).toEqual(programs(shore));
    expect(rock.clone()).toMatchObject({ forgeGroundBlendHeight: 0.4 });

    const dry = make(true, 0.4);
    dry.userData[MATERIAL_WEATHER_KEY] = { wetting: 0, snowAccept: 0 };
    const copy = world.material(dry);
    expect(copy).not.toBe(dry);
    expect(weatherOf(copy)).toBeNull();
    expect(world.material(copy)).toBe(copy);
    expect(createSurfaceWeather().material(dry)).toBe(dry);
    world.dispose();
    sampler.dispose();
  });

  test("without a connected surface only a waterline material reads the old lake table", () => {
    const world = createSurfaceWeather(), programs = shaderPrograms();
    const rock = new MeshStandardNodeMaterial();
    rock.userData[MATERIAL_WATERLINE_KEY] = true;
    const shore = world.material(rock) as MeshStandardNodeMaterial;
    const plain = world.material(new MeshStandardNodeMaterial()) as MeshStandardNodeMaterial;
    expect(programs(plain).fragment).not.toContain("forgeLakeLevel");
    expect(programs(shore).fragment).toContain("forgeLakeLevel");
    expect(programs(shore.clone())).toEqual(programs(shore));
    world.dispose();
  });

  test("static snow uses one fragment buffer across water edits, winter and batch clones", () => {
    const effects = createTerrainWaterEffects(true);
    const weather = createSurfaceWeather(undefined, undefined, undefined, effects);
    const make = (marked = false) => {
      const source = new MeshStandardNodeMaterial();
      if (marked) source.userData[MATERIAL_WATERLINE_KEY] = true;
      return weather.material(source) as MeshStandardNodeMaterial;
    };
    const programs = shaderPrograms();
    const early = make();
    const dry = programs(make());
    expect(dry).toEqual(programs(createSurfaceWeather().material(new MeshStandardNodeMaterial()) as MeshStandardNodeMaterial));
    effects.enableSnowLines();
    const bindings: StorageBinding[] = [];
    const stone = make();
    const initial = shaderPrograms(bindings)(stone);
    expect(programs(early)).toEqual(initial);
    expect(bindings).toHaveLength(1);
    expect(initial.vertex).not.toContain("var<storage");
    expect(initial.fragment).toContain("var<storage, read>");
    expect(initial.fragment).toMatch(/if \( \( [\w.]+\.x > 0\.0 \) \) \{\s*forgeSnowWaterLevel =/);
    expect(initial.fragment.match(/texture_\w+/g)).toEqual(dry.fragment.match(/texture_\w+/g));
    const terrain = actorId("ground");
    const line = { origin: [0, 0] as const, highest: 2, level: 2, width: 1, height: 1, spacing: 1, data: Float32Array.of(1, 2, 3, 4) };
    effects.set(terrain, "lake", { caustics: false, snowLine: line });
    effects.syncSnowLines();
    const binding = bindings[0]!;
    expect([...binding.attribute.array]).toEqual([0, 0, 1, 1, 2, 1, 2, 2, 1, 2, 3, 4]);
    const active = binding.attribute;
    weather.update({ state: { snowCoverage: 1, snowDepth: 0, wetness: 0, puddleFill: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
    effects.syncSnowLines();
    expect(binding.attribute).toBe(active);
    expect(programs(stone.clone())).toEqual(initial);
    expect(programs(make(true))).toEqual(initial);
    effects.set(terrain, "lake", null);
    effects.syncSnowLines();
    expect(binding.attribute.array).toEqual(new Float32Array(4));
    weather.update(null);
    expect(programs(stone)).toEqual(initial);
    weather.dispose();
    effects.disposeSnowLines();
    effects.pool.dispose();
  });

  test("a glTF material becomes a weathered node material with its own values; its clones stay weathered", () => {
    const weather = createSurfaceWeather();
    const source = new MeshStandardMaterial({ color: new Color(0.5, 0.2, 0.1), roughness: 0.6, metalness: 0.3 });
    const drawn = weather.material(source) as MeshStandardNodeMaterial;
    expect(drawn).not.toBe(source);
    expect(drawn.isNodeMaterial).toBe(true);
    expect(weatherOf(drawn)).toBeTruthy();
    expect(drawn.color.getHex()).toBe(source.color.getHex());
    expect(drawn.roughness).toBe(0.6);
    expect(drawn.roughnessNode).toBeTruthy();
    expect(weather.material(source)).toBe(drawn);
    // The batches clone what they draw (detail fade, GPU-driven views): the hook and the response go along.
    const clone = drawn.clone();
    expect(weatherOf(clone)).toBe(weatherOf(drawn));
    expect((clone as unknown as Record<string, unknown>).forgeWeatherPorosity).toBe(0.5);
    // A copy handed back in is drawn as it is.
    expect(weather.material(drawn)).toBe(drawn);
    expect((weather.material(new MeshPhysicalMaterial()) as { isMeshPhysicalNodeMaterial?: boolean }).isMeshPhysicalNodeMaterial).toBe(true);
    expect(weather.size).toBe(2);
  });

  test("a forge.material's response is read; one that takes neither wetness nor snow, and an unlit one, are left alone", () => {
    const weather = createSurfaceWeather();
    const hard = new MeshStandardNodeMaterial();
    hard.userData[MATERIAL_WEATHER_KEY] = { wetting: 1, porosity: 0, snowAccept: 0.5, puddleAccept: 1 };
    const drawn = weather.material(hard) as unknown as Record<string, unknown>;
    expect([drawn.forgeWeatherWetting, drawn.forgeWeatherPorosity, drawn.forgeWeatherSnowAccept]).toEqual([1, 0, 0.5]);
    const glass = new MeshStandardNodeMaterial();
    glass.userData[MATERIAL_WEATHER_KEY] = { wetting: 0, porosity: 0.5, snowAccept: 0, puddleAccept: 0 };
    expect(weather.material(glass)).toBe(glass);
    const unlit = new MeshBasicNodeMaterial();
    expect(weather.material(unlit)).toBe(unlit);
  });

  test("a disposed source takes its copy along; the world going disposes the rest", () => {
    const weather = createSurfaceWeather();
    const first = new MeshStandardNodeMaterial(), second = new MeshStandardNodeMaterial();
    const copies = [weather.material(first), weather.material(second)];
    const disposed: unknown[] = [];
    for (const copy of copies) copy.addEventListener("dispose", () => disposed.push(copy));
    first.dispose();
    expect(disposed).toEqual([copies[0]]);
    expect(weather.size).toBe(1);
    weather.dispose();
    expect(disposed).toEqual(copies);
    expect(weather.size).toBe(0);
  });
});
