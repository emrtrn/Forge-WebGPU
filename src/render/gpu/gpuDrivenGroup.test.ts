import { readFileSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { BoxGeometry, Group, InterleavedBufferAttribute, Matrix4, MeshBasicNodeMaterial, MeshStandardMaterial, MeshStandardNodeMaterial, PerspectiveCamera, WebGPUCoordinateSystem, type Mesh, type WebGPURenderer } from "three/webgpu";
import { modelParts } from "../resources/modelParts.ts";
import { modelMaterialSlots } from "../resources/modelSetup.ts";
import { createGpuDriven } from "./gpuDriven.ts";
import { ARGS, MAIN_VIEW_LAYER, cameraViewLayer, shadowViewLayer, type GpuDrivenBatchOptions } from "./gpuDrivenBatch.ts";
import { createGpuDrivenGroup, groupDraws } from "./gpuDrivenGroup.ts";
import { prewarmGpuBatch } from "./prewarmBatch.ts";

const at = (z: number) => new Matrix4().makeTranslation(0, 0, z).elements;
const stride = ARGS * Uint32Array.BYTES_PER_ELEMENT;
const open = new Float32Array(24);
for (let i = 3; i < open.length; i += 4) open[i] = 1;
const MAIN = { planes: open, origin: [0, 0, 0] as const, role: "main" as const, layer: MAIN_VIEW_LAYER };
const SHADOW = { ...MAIN, role: "shadow" as const, layer: shadowViewLayer(1) };
const CAMERA = { ...MAIN, role: "camera" as const, layer: cameraViewLayer(0) };
const meshesAt = (meshes: readonly Mesh[], layer: number) => meshes.filter((mesh) => mesh.layers.mask === 1 << layer);

function makeOptions() {
  const material = new MeshBasicNodeMaterial();
  const parent = new Group();
  return (name: string, lodCount = 2): GpuDrivenBatchOptions => ({
    name, parent, group: "family", distanceMode: "origin", bounds: { center: [0, 0, 0], radius: 1 },
    lodOrder: [-0.9, -0.8], staggeredFade: true,
    lods: Array.from({ length: lodCount }, (_, lod) => [{ name: `lod${lod}`, geometry: new BoxGeometry(), local: new Matrix4(), material }]),
  });
}

function harness() {
  const options = makeOptions();
  const first = options("first");
  const compile = vi.fn(async () => {});
  const group = createGpuDrivenGroup({ compileComputeAsync: compile } as unknown as WebGPURenderer, first);
  const add = (opts: GpuDrivenBatchOptions, shadowStart: number) => {
    const member = group.add(opts, groupDraws(opts));
    member.setDistances({ fadeStart: 80, cullEnd: 100, lodStarts: [30], shadowLodStarts: [shadowStart] });
    return member;
  };
  return { options, first, compile, group, add };
}

describe("GPU-driven family", () => {
  test("combined opaque surfaces submit near rows first and follow the nearest active LOD in each view", async () => {
    const options = makeOptions();
    const first = { ...options("first"), combineOpaqueLods: true };
    const renderer = { compileComputeAsync: async () => {} } as unknown as WebGPURenderer;
    const group = createGpuDrivenGroup(renderer, first);
    const warm = vi.fn(async () => {});
    const add = async (opts: GpuDrivenBatchOptions, z: number) => {
      const member = group.add(opts, groupDraws(opts));
      member.setDistances({ fadeStart: 80, cullEnd: 100, lodStarts: [30] });
      member.instances.add(at(z));
      await prewarmGpuBatch(member, false, warm);
      return member;
    };
    const far = await add(first, -65);
    const near = await add({ ...options("second"), combineOpaqueLods: true }, -10);
    expect(warm).toHaveBeenCalledOnce();
    const camera = { ...CAMERA, origin: [0, 0, 40] as const };
    group.prepare([MAIN, camera, SHADOW]);
    expect(far.meshes).toHaveLength(1);
    const mesh = far.meshes[0]!;
    expect(near.meshes[0]).toBe(mesh);
    expect(mesh.geometry.indirectOffset).toEqual([2 * stride, stride]);
    expect(mesh.renderOrder).toBe(-0.9);
    const other = meshesAt(near.allMeshes, camera.layer);
    expect(other).toHaveLength(1);
    expect(other[0]!.renderOrder).toBe(-0.8);
    expect(meshesAt(far.allMeshes, SHADOW.layer)).toHaveLength(1);
    expect(group.lastDraws).toBe(far.lastDraws + near.lastDraws);
    near.dispose();
    group.prepare([MAIN]);
    expect(far.meshes[0]).toBe(mesh);
    expect(mesh.geometry.indirectOffset).toEqual([stride]);
    expect(mesh.renderOrder).toBe(-0.8);
    group.dispose();
  });

  test.each([{ transparent: true }, { depthWrite: false }, { stencilWrite: true }])(
    "keeps order-sensitive LODs separate for %o", (state) => {
      const source = makeOptions()("ordered");
      const material = new MeshBasicNodeMaterial(state);
      const opts = { ...source, combineOpaqueLods: true, lods: source.lods.map(parts => parts.map(part => ({ ...part, material }))) };
      const group = createGpuDrivenGroup({} as WebGPURenderer, opts);
      const member = group.add(opts, groupDraws(opts));
      group.prepare([MAIN]);
      expect(member.meshes.map(mesh => mesh.renderOrder)).toEqual([-0.9, -0.8]);
      group.dispose();
    },
  );

  test("plain grass prototypes share a shader and keep per-LOD offsets, distinct colours stay separate", async () => {
    const options = makeOptions();
    const grass = (name: string, color = 0xffffff) => {
      const source = options(name);
      return { ...source, lods: source.lods.map(parts => parts.map(part => ({
        ...part, material: new MeshStandardMaterial({ name: "Grass", vertexColors: true, color }),
      }))) };
    };
    const renderer = { library: { fromMaterial: () => new MeshStandardNodeMaterial() }, compileComputeAsync: async () => {} };
    const group = createGpuDrivenGroup(renderer as unknown as WebGPURenderer, grass("family"));
    const warm = vi.fn(async () => {});
    const add = async (source: GpuDrivenBatchOptions) => {
      const member = group.add(source, groupDraws(source));
      member.setDistances({ fadeStart: 80, cullEnd: 100, lodStarts: [30] });
      member.instances.add(at(-10));
      member.instances.add(at(-55));
      await prewarmGpuBatch(member, false, warm);
      group.prepare([MAIN]);
      return member;
    };
    const first = await add(grass("first")), second = await add(grass("second"));
    expect(warm).toHaveBeenCalledTimes(1);
    expect(second.meshes).toEqual(first.meshes);
    expect(first.meshes.map(mesh => mesh.geometry.indirectOffset)).toEqual([[0, 2 * stride], [stride, 3 * stride]]);
    expect(first.meshes[0]!.material).toBe(first.meshes[1]!.material);
    const other = await add(grass("other", 0xffeecc));
    expect(other.meshes[0]!.material).not.toBe(first.meshes[0]!.material);
    first.dispose();
    group.prepare([MAIN]);
    expect(second.meshes.map(mesh => mesh.geometry.indirectOffset)).toEqual([[0], [stride]]);
    group.dispose();
  });

  test("two generated Broadleaf prototypes share each lit LOD and one depth-only mesh for their leaf material", async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const parent = new Group(), material = new MeshBasicNodeMaterial();
    const load = async (prototype: number): Promise<GpuDrivenBatchOptions> => {
      const lods = await Promise.all([0, 1, 2].map(async (lod) => {
        const file = new URL(`../../../content/packs/starter/procgen/trees/Broadleaf/Broadleaf_${prototype}_lod${lod}.glb`, import.meta.url);
        const { scene } = await loader.parseAsync(Uint8Array.from(readFileSync(file)).buffer, "");
        const slots = modelMaterialSlots(scene);
        return modelParts({ scene, slots, slotMaterials: slots.map(() => null) }, slots.map(() => material))
          .filter(({ geometry }) => geometry.attributes.uv?.normalized);
      }));
      return { name: `Broadleaf_${prototype}`, parent, lods, bounds: { center: [0, 0, 0], radius: 1 }, distanceMode: "origin" };
    };
    const [first, second] = await Promise.all([load(1), load(2)]);
    const locals = [first, second].flatMap(({ lods }) => lods.map((parts) => {
      expect(parts).toHaveLength(1);
      expect(parts[0]!.geometry.attributes.position).toBeInstanceOf(InterleavedBufferAttribute);
      return parts[0]!.local.elements;
    }));
    expect(new Set(locals.map((local) => JSON.stringify(local))).size).toBe(6);
    const group = createGpuDrivenGroup({} as WebGPURenderer, first);
    const [a, b] = [first, second].map((options) => {
      const member = group.add(options, groupDraws(options));
      member.setDistances({ fadeStart: 95, cullEnd: 100, lodStarts: [25, 65] });
      for (const z of [-10, -45, -80]) member.instances.add(at(z));
      return member;
    });
    group.prepare([MAIN, SHADOW]);
    expect(a!.meshes).toEqual(b!.meshes);
    expect(a!.meshes).toHaveLength(3);
    expect(new Set(a!.meshes.map((mesh) => mesh.material)).size).toBe(1);
    const released = vi.fn();
    (a!.meshes[0]!.material as MeshBasicNodeMaterial).addEventListener("dispose", released);
    const depth = meshesAt(a!.allMeshes, SHADOW.layer);
    expect(depth).toHaveLength(1);
    expect(depth[0]!.material).not.toBe(a!.meshes[0]!.material);
    expect(depth[0]!.geometry.indirectOffset).toHaveLength(6);
    for (const mesh of a!.meshes) {
      expect(mesh.geometry.indirectOffset).toHaveLength(2);
      expect(mesh.geometry.attributes.position).toBe(depth[0]!.geometry.attributes.position);
      expect(mesh.geometry.attributes.position!.array).toBeInstanceOf(Float32Array);
      expect(mesh.geometry.attributes.normal).toBeInstanceOf(InterleavedBufferAttribute);
    }
    group.dispose();
    expect(released).toHaveBeenCalledOnce();
  });

  test("one shadow mesh, one mesh per lit LOD, and member-specific rows and counts", async () => {
    const { group, first, options, add } = harness();
    const a = add(first, 0);
    const removed = a.instances.add(at(-10));
    const prepared = group.prepare([MAIN, SHADOW]);
    expect(prepared[1]!.count).toBeNull();
    expect(prepared[1]!.dispatchSize).toBe(1);
    const materials = a.allMeshes.map((mesh) => mesh.material);
    const oldGeometry = a.meshes[0]!.geometry;
    const b = add(options("second"), 80);
    const kept = b.instances.add(at(-60), 0, 17);
    b.instances.setZone(kept, 23);
    const rank = b.instances.fadeRank(0);
    expect(group.prepare([MAIN, SHADOW])).toEqual(prepared);
    expect(prepared[1]!.dispatchSize).toBe(2);
    expect(prepared[2]!.dispatchSize).toBe(4);
    expect(a.allMeshes.map((mesh) => mesh.material)).toEqual(materials);
    expect(a.meshes[0]!.geometry).not.toBe(oldGeometry);
    expect(a.meshes).toEqual(b.meshes);
    expect(b.meshes.map((mesh) => mesh.renderOrder)).toEqual([-0.9, -0.8]);
    const [shadow] = meshesAt(b.allMeshes, SHADOW.layer);
    expect(meshesAt(b.allMeshes, SHADOW.layer)).toHaveLength(1);
    expect(shadow!.geometry.index).toBe(a.meshes[0]!.geometry.index);
    expect(a.meshes.map((mesh) => mesh.geometry.indirectOffset)).toEqual([[0], [3 * stride]]);
    expect(shadow!.geometry.indirectOffset).toEqual([stride, 2 * stride]);
    expect(group.objects).toBe(3);
    expect(group.lastDraws).toBe(4);
    expect(a.lastDraws).toBe(2);
    expect(b.lastDraws).toBe(2);

    const counters = new Uint32Array([1, 0, 0, 0, 0, 1, 0, 0]);
    const target = { getArrayBufferAsync: async () => counters.buffer } as unknown as WebGPURenderer;
    expect(await a.readCounts(target)).toEqual([1, 0]);
    expect(await b.readCounts(target)).toEqual([0, 1]);

    a.dispose();
    expect(b.instances.has(removed)).toBe(false);
    expect(b.instances.has(kept)).toBe(true);
    expect(b.instances.fadeRank(0)).toBe(rank);
    expect([...b.instances.matrices()]).toEqual(at(-60));
    expect(b.instances.count).toBe(1);
    group.prepare([MAIN, SHADOW]);
    expect(prepared[1]!.dispatchSize).toBe(1);
    expect(prepared[2]!.dispatchSize).toBe(2);
    expect(b.meshes.map((mesh) => mesh.geometry.indirectOffset)).toEqual([[], [stride]]);
    expect(shadow!.geometry.indirectOffset).toEqual([0]);
    expect(group.lastDraws).toBe(2);
    b.setZoneMode("shadow");
    group.prepare([MAIN, SHADOW]);
    expect(b.meshes.every((mesh) => !mesh.visible)).toBe(true);
    expect(shadow!.visible).toBe(true);
  });

  test("an unreachable view dispatches once and reports no counts", async () => {
    const { group, first, add } = harness();
    const a = add(first, 30);
    a.instances.add(at(-200));
    expect(group.prepare([MAIN, SHADOW])).toHaveLength(6);
    expect(group.prepare([MAIN, SHADOW])).toHaveLength(0);
    expect(await a.readCounts({} as WebGPURenderer, 1)).toEqual([0, 0]);
    expect(a.allMeshes.every((mesh) => !mesh.visible)).toBe(true);
  });

  test("concurrent members share a surface warmup and failed warmup still releases their rows", async () => {
    const { group, first, options, add, compile } = harness();
    const a = add(first, 30);
    a.instances.add(at(-10));
    let reject!: (error: Error) => void;
    const pending = new Promise<void>((_, fail) => { reject = fail; });
    const warm = vi.fn(() => pending);
    const firstWarm = prewarmGpuBatch(a, true, warm);
    const b = add(options("second"), 30);
    b.instances.add(at(-10));
    const secondWarm = prewarmGpuBatch(b, true, warm);
    expect(warm).toHaveBeenCalledTimes(1);
    expect(group.prepare([MAIN, SHADOW])).toEqual([]);
    expect(a.allMeshes.every((mesh) => !mesh.visible && mesh.parent === null)).toBe(true);

    reject(new Error("warmup failed"));
    await expect(firstWarm).rejects.toThrow("warmup failed");
    await secondWarm;
    expect(warm).toHaveBeenCalledTimes(1);
    expect(compile).toHaveBeenCalledTimes(1);
    expect(group.prepare([MAIN, SHADOW])).toHaveLength(6);
    expect(a.meshes[0]!.geometry.indirectOffset).toEqual([0, 2 * stride]);
  });

  test.each([true, false])("camera readying defers disposal until attach and the last LOD releases the surface (retain far LOD: %s)", (retainFar) => {
    const { group, first, options, add } = harness();
    const a = add(first, 30);
    a.instances.add(at(-10));
    group.prepare([MAIN, CAMERA]);
    const known = group.cameraRevision;
    const camera = group.readyViews([CAMERA]);
    const [held] = camera.meshes[0]!;
    const released = vi.fn();
    const geometryReleased = vi.fn();
    held!.geometry.addEventListener("dispose", geometryReleased);
    (held!.material as MeshBasicNodeMaterial).addEventListener("dispose", released);
    const other = options("other");
    other.lods[0]![0]!.geometry.setAttribute("extra", new BoxGeometry().attributes.position!);
    if (!retainFar) other.lods[1]![0]!.geometry.setAttribute("extra", new BoxGeometry().attributes.position!);
    const b = add(other, 30);
    a.dispose();
    group.prepare([MAIN]);
    expect(released).not.toHaveBeenCalled();
    expect(geometryReleased).not.toHaveBeenCalled();
    expect(group.cameraRevision).toBe(known);
    camera.attach();
    expect(geometryReleased).toHaveBeenCalledOnce();
    expect(released).toHaveBeenCalledTimes(retainFar ? 0 : 1);
    expect(group.cameraRevision).toBeGreaterThan(known);
    const live = meshesAt(b.allMeshes, CAMERA.layer);
    expect(live).toHaveLength(2);
    expect(live.some((mesh) => mesh.material === held!.material)).toBe(retainFar);
    b.dispose();
    expect(released).toHaveBeenCalledOnce();
  });

  test.each([true, false])("the host groups eligible members only with indirect-first-instance (%s)", (feature) => {
    const options = makeOptions();
    const first = options("first", 1);
    const renderer = {
      backend: { isWebGPUBackend: true }, shadowMap: { enabled: false }, compute: vi.fn((_nodes: readonly unknown[]) => {}),
      hasFeature: (name: string) => feature && name === "indirect-first-instance",
    };
    const drawing = createGpuDriven(renderer as unknown as WebGPURenderer);
    const a = drawing.createBatch(first);
    const b = drawing.createBatch(options("second", 1));
    const meshes = vi.spyOn(a, "allMeshes", "get");
    for (const batch of [a, b]) batch.instances.add(at(-10));
    const camera = new PerspectiveCamera();
    camera.coordinateSystem = WebGPUCoordinateSystem;
    camera.updateProjectionMatrix();
    drawing.cull(first.parent, camera);
    expect(meshes).not.toHaveBeenCalled();
    expect(drawing.lastBatches).toEqual([a, b]);
    expect(drawing.stats()).toMatchObject({ batches: 2, groups: feature ? 1 : 2, objects: feature ? 1 : 2, draws: 2 });
    expect(meshes).toHaveBeenCalledTimes(feature ? 0 : 1);
    expect(renderer.compute.mock.calls[0]![0]).toHaveLength(feature ? 3 : 6);
    drawing.removeBatch(a);
    drawing.removeBatch(b);
    expect(drawing.stats()).toMatchObject({ batches: 0, groups: 0 });
  });
});
