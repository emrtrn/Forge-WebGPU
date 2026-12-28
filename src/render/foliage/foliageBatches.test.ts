import { describe, expect, test } from "vitest";
import { BoxGeometry, Group, InstancedBufferAttribute, Matrix4, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, PerspectiveCamera, Scene, WebGPURenderer } from "three/webgpu";
import { float } from "three/tsl";
import { createServices } from "../../core/index.ts";
import { createCpuDrivenBatch } from "../gpu/cpuDrivenBatch.ts";
import { MAIN_VIEW_LAYER, type GpuDrivenBatch } from "../gpu/gpuDrivenBatch.ts";
import { applyCpuInstanceShading } from "../gpu/instanceShading.ts";
import { createTerrainSurfaceSampler } from "../materials/terrainSurfaceSample.ts";
import { plantWorld } from "../plant/plantDrawing.ts";
import type { ModelTemplate, WorldResources } from "../resources/worldResources.ts";
import { createFoliageBatches, foliageGroupKey, type FoliageTypeDraw } from "./foliageBatches.ts";

const at = (x: number): number[] => new Matrix4().makeTranslation(x, 0, 0).toArray();

function harness() {
  const loads = new Map<string, () => void>();
  const released: string[] = [];
  const created: GpuDrivenBatch[] = [];
  const removed: GpuDrivenBatch[] = [];
  const template = (): ModelTemplate => {
    const material = new MeshBasicNodeMaterial();
    const scene = new Group();
    scene.add(new Mesh(new BoxGeometry(2, 2, 2), material));
    return { scene, slots: [material], slotMaterials: [null] };
  };
  const resources = {
    model: (guid: string) => new Promise<ModelTemplate>((resolve) => loads.set(guid, () => resolve(template()))),
    materialKey: (guid: string) => `material:${guid}`,
    material: async () => new MeshBasicNodeMaterial(),
    release: (key: string) => released.push(key),
  } as unknown as WorldResources;
  const parent = new Group();
  const foliage = createFoliageBatches({
    parent, resources, quality: { cullScale: 1, verticalFov: 60 },
    gpuDriven: {
      createBatch: (options) => { const batch = createCpuDrivenBatch({} as WebGPURenderer, options); created.push(batch); return batch; },
      removeBatch: (batch) => { removed.push(batch); batch.dispose(); },
    },
  });
  /** Lets the given models load, then waits for every batch. */
  const finish = async (...guids: string[]) => {
    for (let i = 0; i < 5 && !guids.every((guid) => loads.has(guid)); i += 1) await Promise.resolve();
    for (const guid of guids) loads.get(guid)!();
    await foliage.ready();
  };
  return { foliage, finish, released, created, removed };
}

const GRASS: FoliageTypeDraw = { id: "type-grass", mesh: "model-grass", lods: [], castShadow: true, cullStart: 40, cullEnd: 60 };

test("foliage groups share shading settings while keeping prototype distances and LODs independent", () => {
  const sway = { amplitude: 0.5, height: 2, frequency: 1, source: "vertex" as const };
  const windy = { ...GRASS, sway, fadeSpread: 5 };
  const key = foliageGroupKey(windy, true);
  expect(key).toBeDefined();
  expect(foliageGroupKey({ ...windy, sway: { ...sway, height: 8 }, cullEnd: 200, fadeSpread: 20,
    stand: { lodScale: 2 }, lods: [{ mesh: "other-lod", screenSize: 0.08 }] }, true)).toBe(key);
  expect(foliageGroupKey({ ...windy, sway: { ...sway, instancePhase: 0.5 } }, true)).not.toBe(key);
  expect(foliageGroupKey({ ...windy, castShadow: false }, true)).not.toBe(key);
  expect(foliageGroupKey({ ...windy, fadeSpread: 0 }, true)).not.toBe(key);
  expect(foliageGroupKey(windy, false)).toBeUndefined();
  expect(foliageGroupKey({ ...windy, sway: { ...sway, source: "height" } }, true)).toBeUndefined();
  expect(foliageGroupKey({ ...GRASS, floating: true }, true)).toBeUndefined();
  expect(foliageGroupKey({ ...GRASS, underwater: { amplitude: 1, height: 2, period: 3 } }, true)).toBeUndefined();
  expect(foliageGroupKey(GRASS, true, true)).toBeUndefined();
});

test("plant points distinguish families and only plain types split by impostor presence", () => {
  const tint = { foliage: 1, tint: "#ffffff" };
  const plant: NonNullable<FoliageTypeDraw["plant"]> = {
    id: "family", wood: null, leaf: null, twigTint: [1, 1, 1], crown: true,
    response: { habit: "evergreen", spring: tint, summer: tint, autumn: tint, winter: tint, windFlex: 1, snow: { wood: 1, leaf: 1 }, wetness: 1 },
    points: { mask: "dots", blossom: [1, 0, 0], center: [0, 1, 0], fruit: [0, 0, 1] },
  };
  const impostor: NonNullable<FoliageTypeDraw["impostor"]> = {
    albedo: "albedo", normal: "normal", views: 8, screenSize: 0.1, color: null, frames: null, woodCutoff: 0.5, leafCutoff: 0.5, mipBias: 0,
  };
  const family = { ...GRASS, plant };
  expect(foliageGroupKey({ ...family, impostor }, false)).toBe(foliageGroupKey(family, false));
  expect(foliageGroupKey({ ...family, plant: { ...plant, points: null } }, false)).not.toBe(foliageGroupKey(family, false));
  expect(foliageGroupKey({ ...GRASS, impostor }, false)).not.toBe(foliageGroupKey(GRASS, false));
  const roots = { ...family, groundTint: 0.65, groundTintHeight: 0.12 };
  const key = foliageGroupKey(roots, false);
  expect(foliageGroupKey({ ...roots, id: "same-tint" }, false)).toBe(key);
  expect(foliageGroupKey({ ...roots, groundTint: 0.4 }, false)).not.toBe(key);
  expect(foliageGroupKey({ ...roots, groundTintHeight: 0.2 }, false)).toBe(key);
  expect(foliageGroupKey({ ...roots, groundTint: 0, groundTintHeight: 0.2 }, false)).toBe(foliageGroupKey(family, false));
});

const tint = { foliage: 1, tint: "#ffffff" };
const family: NonNullable<FoliageTypeDraw["plant"]> = {
  id: "grass", wood: null, leaf: null, twigTint: [1, 1, 1], crown: false,
  response: { habit: "evergreen", spring: tint, summer: tint, autumn: tint, winter: tint, windFlex: 1, snow: { wood: 1, leaf: 1 }, wetness: 1 },
};

test.each([
  { kind: "herb", type: { plant: family }, marked: true },
  { kind: "woody plant", type: { plant: { ...family, wood: "bark" } }, marked: false },
  { kind: "rock", type: {}, marked: false },
  { kind: "underwater", type: { underwater: { amplitude: 1, height: 2, period: 3 } }, marked: true },
])("river foam mark for $kind is confined to the main view", async ({ type, marked }) => {
  const { foliage, finish } = harness();
  foliage.set({ ...GRASS, ...type }, "cell", at(1));
  await finish(GRASS.mesh);
  const batch = foliage.batches[0]!;
  const planes = new Float32Array(24);
  batch.prepare([{ planes, origin: [0, 0, 0], role: "main", layer: MAIN_VIEW_LAYER },
    { planes, origin: [0, 0, 0], role: "shadow", layer: 1 }]);
  expect(batch.allMeshes.map(mesh => (mesh.material as MeshBasicNodeMaterial).outputNode !== null)).toEqual([marked, false]);
  foliage.dispose();
});

test("grass draws sample the terrain only in the vertex stage, without adding a shadow or zero-tint shader", () => {
  const world = plantWorld({ services: createServices(), componentsOf: () => [] });
  const sampler = createTerrainSurfaceSampler();
  const instanceAttribute = (...values: number[]) => new InstancedBufferAttribute(new Float32Array(values), values.length);
  const instance = {
    placement: instanceAttribute(0, 0, 0, 1), seed: float(1),
    basis: [instanceAttribute(1, 0, 0), instanceAttribute(0, 1, 0), instanceAttribute(0, 0, 1)] as const,
  };
  const local = new Matrix4();
  const material = new MeshStandardNodeMaterial({ name: "Grass", vertexColors: true });
  const shadow = material.clone();
  const shading = world.shading(family, { amplitude: 0.1, frequency: 0.7, height: 0.3, source: "height" }, 60, null,
    { strength: 0.65, height: 0.2, sample: sampler.sample });
  applyCpuInstanceShading(world.shading(family, null, 60), material, "main", instance, local);
  expect(material.colorNode).toBeNull();
  applyCpuInstanceShading(shading, shadow, "shadow", instance, local);
  expect(shadow.colorNode).toBeNull();
  applyCpuInstanceShading(shading, material, "main", instance, local);

  const mesh = new Mesh(new BoxGeometry(), material);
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
  const builder = backend.createNodeBuilder(mesh, renderer);
  builder.camera = new PerspectiveCamera();
  builder.scene = new Scene();
  builder.build();
  expect(builder.vertexShader).toContain("textureLoad(");
  expect(builder.fragmentShader).not.toContain("textureLoad(");
  sampler.dispose();
});

describe("foliage on the GPU-driven path (5c R4)", () => {
  test("replacing a river wave table never migrates its old owners' indices", async () => {
    const { foliage, finish, removed } = harness();
    const type = { ...GRASS, id: "leaf#floating@brook", floating: () => ({}) };
    foliage.set(type, "old", at(1), new Uint32Array([1025]));
    await finish(type.mesh);
    foliage.set({ ...type, floating: () => ({}) }, "new", at(2), new Uint32Array([1]));
    await finish(type.mesh);
    expect(removed).toHaveLength(1);
    expect(foliage.batches[0]!.instances.count).toBe(1);
    foliage.dispose();
  });

  test("a river type whose last cell left keeps its batch until its wave table goes", async () => {
    const { foliage, finish, created, removed } = harness();
    const waves = () => ({}), type = { ...GRASS, id: "leaf#floating@brook", floating: waves };
    foliage.set(type, "cell", at(1));
    await finish(type.mesh);
    foliage.remove("cell");
    foliage.set(type, "cell", at(2));
    expect(created).toHaveLength(1);
    expect(foliage.batches[0]!.instances.count).toBe(1);
    foliage.retire((hook) => hook !== waves);
    expect(removed).toEqual([]);
    foliage.retire((hook) => hook === waves);
    expect(removed).toEqual(created);
    expect(foliage.batches).toEqual([]);
    foliage.dispose();
  });

  test("owners set, replace and remove their instances; instances set while the model loads arrive with the batch", async () => {
    const { foliage, finish, created } = harness();
    foliage.set(GRASS, "cell:0_0", [...at(1), ...at(2)]);
    foliage.set(GRASS, "ring:3", at(3));
    expect(foliage.batches).toEqual([]);
    await finish("model-grass");
    const [batch] = foliage.batches;
    expect(created).toEqual([batch]);
    expect(batch!.instances.count).toBe(3);
    expect(batch!.cullBatch).toMatchObject({ distanceMode: "origin", cullEnd: 60 });

    foliage.set(GRASS, "cell:0_0", at(4));
    expect(batch!.instances.count).toBe(2);
    foliage.set(GRASS, "ring:3", []);
    expect(batch!.instances.count).toBe(1);
    foliage.remove("cell:0_0");
    expect(batch!.instances.count).toBe(0);

    foliage.setQuality({ cullScale: 0.5, verticalFov: 60 });
    expect(batch!.cullBatch.cullEnd).toBe(30);
  });

  test("a changed type is a new batch and its owners move along; dispose releases the models", async () => {
    const { foliage, finish, created, removed, released } = harness();
    foliage.set(GRASS, "cell:0_0", [...at(1), ...at(2)]);
    await finish("model-grass");
    const shadowless = { ...GRASS, castShadow: false, lods: [{ mesh: "model-grass-lod1", screenSize: 0.2 }] };
    foliage.set(shadowless, "cell:1_0", at(5));
    expect(removed).toEqual([created[0]]);
    await Promise.resolve();
    expect(foliage.batches).toEqual([]);
    await finish("model-grass", "model-grass-lod1");
    const [batch] = foliage.batches;
    expect(batch!.lodCount).toBe(2);
    expect(batch!.instances.count).toBe(3);
    batch!.prepare([{ planes: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), origin: [0, 0, 0], role: "main", layer: MAIN_VIEW_LAYER }, { planes: new Float32Array(24).fill(0).map((_, i) => (i % 4 === 3 ? 1 : 0)), origin: [0, 0, 0], role: "shadow", layer: 1 }]);
    expect(batch!.views, "castShadow false: no shadow view").toBe(1);
    foliage.dispose();
    expect(released).toEqual(expect.arrayContaining(["model:model-grass", "model:model-grass-lod1"]));
    expect(removed).toContain(batch);
  });
});
