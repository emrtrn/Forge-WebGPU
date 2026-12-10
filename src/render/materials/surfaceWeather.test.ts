import { describe, expect, test } from "vitest";
import { Color, Mesh, MeshBasicNodeMaterial, MeshPhysicalMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGPURenderer } from "three/webgpu";
import { createSurfaceWeather, MATERIAL_WATERLINE_KEY, MATERIAL_WEATHER_KEY } from "./surfaceWeather.ts";
import { MATERIAL_GROUND_BLEND_KEY } from "./groundBlend.ts";
import { createTerrainSurfaceSampler } from "./terrainSurfaceSample.ts";

const weatherOf = (material: unknown) => (material as { forgeWeather?: unknown }).forgeWeather;

function shaderPrograms() {
  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): {
      camera: PerspectiveCamera; scene: Scene; build(): void; vertexShader: string; fragmentShader: string;
    };
  };
  backend.capabilities.getUniformBufferLimit = () => 65536;
  const mesh = new Mesh(new PlaneGeometry());
  const camera = new PerspectiveCamera(), scene = new Scene();
  return (material: MeshStandardNodeMaterial) => {
    mesh.material = material;
    const builder = backend.createNodeBuilder(mesh, renderer);
    builder.camera = camera;
    builder.scene = scene;
    builder.build();
    // Three uses these strings as the program keys independently of the node graph's IDs.
    return { vertex: builder.vertexShader, fragment: builder.fragmentShader };
  };
}

describe("surface weather (plan phase W4)", () => {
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

  test("only a waterline material reads the lake table for weather, including on its batch clone", () => {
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
