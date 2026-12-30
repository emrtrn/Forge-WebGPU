import { expect, test, vi } from "vitest";
import { Group, Mesh, PerspectiveCamera, Scene, Texture, TextureLoader, WebGPURenderer } from "three/webgpu";
import { texture } from "three/tsl";
import { createServices, defaultValue, normalizeComponent, type WorldActor } from "../../core/index.ts";
import { lakeShapes } from "../../engine/water/ecosystem/lakeShapes.ts";
import { createLakeFixture } from "../../engine/water/lakeTestFixture.ts";
import type { RenderBindingContext } from "../../render/sync/renderBinding.ts";
import type { createWaterMaterial } from "../../render/water/waterMaterial.ts";
import binding from "./render.ts";
import { Lake, River, RIVER_WATER_LOOKS, type LakeData } from "./schema.ts";

test("live ice edits keep the built lake and its planar warmup on the same uniforms", async () => {
  const { def, tiles } = createLakeFixture();
  const services = createServices(), root = new Group();
  const defaults = Object.fromEntries(Object.entries(Lake.fields).map(([key, field]) => [key, defaultValue(field)])) as LakeData;
  const actor = (ice: LakeData["ice"]) => ({
    id: "lake", parent: null, name: "Lake", transform: { p: [-12, 12, -3], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { lake: { ...defaults, type: "forge.lake@1", size: 100, ice } },
  }) as unknown as WorldActor;
  const terrain = vi.fn(async () => ({ def, tiles, openTiles: () => ({ dispose() {} }) }));
  const register = vi.fn<(_mesh: Mesh, _surface: ReturnType<typeof createWaterMaterial>) => void>();
  const prepare = vi.fn(async (_objects: Mesh[]) => {});
  const weather = { state: { snowDepth: 0.15, snowCoverage: 0.5 }, settings: { snowSpread: 1 } };
  const ctx = {
    world: { services, componentsOf: () => [{ actor: { id: "ground" }, key: "terrain", component: { data: "terrain" } }] },
    resources: { terrain, busy: () => () => {}, release() {}, hasTexture: () => false },
    planarReflections: { set: register, remove() {} }, root, prepare, surfaceWeather: { input: weather },
    quality: () => ({ terrainWaterQuality: "medium" }),
  } as unknown as RenderBindingContext;
  const loader = vi.spyOn(TextureLoader.prototype, "load").mockReturnValue(new Texture());
  const instance = binding.create(ctx);
  const original = actor(defaults.ice);
  try {
    instance.actorsAdded!([original]);
    expect(instance.deferFirstDraw?.()).toBe(true);
    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(1), { timeout: 15_000 });
    expect(instance.deferFirstDraw?.()).toBe(false);
    const [mesh, surface] = register.mock.calls[0]!;
    expect(prepare.mock.calls[0]?.[0][0]).toBe(mesh);
    expect(prepare.mock.invocationCallOrder[0]).toBeLessThan(register.mock.invocationCallOrder[0]!);
    const shape = lakeShapes(services).get(original.id)!;
    const frame = () => instance.sync!({ dt: 0, camera: null, cullCamera: null });
    frame();
    expect(shape.iceAmount).toBe(.5);
    weather.settings.snowSpread = .5;
    frame();
    expect(shape.iceAmount).toBe(.25);
    weather.settings.snowSpread = 1;
    weather.state.snowCoverage = 1;
    frame();
    expect(shape.iceAmount).toBe(1);
    const version = surface.material.version;
    const edited = actor({ ...defaults.ice, fullSnowDepth: 0.3, reflection: 1.7, color: "#123456" });
    instance.actorsChanged!([{ actor: edited, previous: original, transformOnly: false }]);
    frame();
    expect(shape.iceAmount).toBe(0.5);
    expect(lakeShapes(services).get(original.id)).toBe(shape);
    expect(terrain).toHaveBeenCalledTimes(1);
    expect(surface.material.version).toBe(version);

    const planar = surface.variant({ node: texture(new Texture()), texel: 1 / 512 });
    try {
      // Build WGSL without a device. Both graphs must actually bind the same amount node.
      const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
      renderer.hasFeature = () => false;
      Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
      const backend = renderer.backend as unknown as {
        capabilities: { getUniformBufferLimit(): number };
        createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): {
          camera: PerspectiveCamera; scene: Scene; build(): void; fragmentShader: string;
          uniforms: { fragment: { node: { value?: unknown } }[] };
        };
      };
      Object.assign(backend, { renderer });
      backend.capabilities.getUniformBufferLimit = () => 65536;
      const programs = [surface.material, planar.material].map(material => {
        const builder = backend.createNodeBuilder(new Mesh(mesh.geometry, material), renderer);
        builder.camera = new PerspectiveCamera();
        builder.scene = new Scene();
        builder.build();
        return builder;
      });
      const shared = programs[0]!.uniforms.fragment.map(u => u.node).filter(node =>
        node.value === 0.5 && programs[1]!.uniforms.fragment.some(u => u.node === node));
      const thawed = actor({ ...defaults.ice, mode: "never" });
      instance.actorsChanged!([{ actor: thawed, previous: edited, transformOnly: false }]);
      frame();
      expect(shared.some(node => node.value === 0)).toBe(true);
      expect(shape.iceAmount).toBe(0);
      expect(surface.material.version).toBe(version);
    } finally { planar.dispose(); }
  } finally { instance.dispose!(); loader.mockRestore(); }
});

test("an older river takes the shared water unless its look was authored", () => {
  const migrate = River.migrations![1]!;
  expect(migrate({ flowSpeed: 2, shallowColor: "#32a69a", absorptionDistance: 9, reflectionMode: "planar", reflectionInterval: 50 })).toEqual({ flowSpeed: 2 });
  expect(migrate({ shallowColor: "#102030", absorptionDistance: 4 })).toEqual({ shallowColor: "#102030", absorptionDistance: 4 });
});

test("a river saved before the presets keeps its water; a new one takes it from its ecosystem", () => {
  const read = (raw: object) => normalizeComponent(River, raw, { strict: true }).value!;
  const before = { shallowColor: "#779a82", deepColor: "#234f4b", absorptionDistance: 2, bedVisibility: 0.9, opacity: 0.35, reflectionStrength: 0.34 };
  expect(read({ type: "forge.river@2", ...before })).toMatchObject({ type: "forge.river@3", waterPreset: "custom", ...before });
  expect(read({ type: "forge.river@2" })).toMatchObject({ waterPreset: "auto" });
  expect(read({ type: "forge.river@3" })).toMatchObject({ waterPreset: "auto", ...RIVER_WATER_LOOKS.naturalRiver });
});
