import { describe, expect, test } from "vitest";
import { BoxGeometry, Group, Matrix4, MeshBasicNodeMaterial, type WebGPURenderer } from "three/webgpu";
import { frustumPlanesOf } from "../../engine/world/instanceCulling.ts";
import { cameraViewLayer, coverViewLayer, createGpuDrivenBatch, MAIN_VIEW_LAYER, shadowViewLayer } from "./gpuDrivenBatch.ts";
import { CullViewBuffers } from "./cullViewBuffers.ts";

// A camera at the origin looking down -Z, WebGPU clip depth.
const f = 1 / Math.tan(Math.PI / 6);
const projection = [f, 0, 0, 0, 0, f, 0, 0, 0, 0, -1.0001, -1, 0, 0, -0.10001, 0];
const origin = [0, 0, 0] as [number, number, number];
const MAIN = { planes: frustumPlanesOf(projection, "zeroToOne"), origin, role: "main" as const, layer: MAIN_VIEW_LAYER };
// The other way, +Z.
const SHADOW = { planes: frustumPlanesOf(new Matrix4().fromArray(projection).multiply(new Matrix4().makeRotationY(Math.PI)).elements, "zeroToOne"), origin, role: "shadow" as const, layer: shadowViewLayer(1) };
const at = (z: number): number[] => new Matrix4().makeTranslation(0, 0, z).toArray();
const DISPATCHES = 3;

describe("gpu-driven batch", () => {
  test("a reflection keeps its shared cull inputs when a preceding shadow view disappears", () => {
    const buffers = new CullViewBuffers();
    const camera = { ...MAIN, role: "camera" as const, layer: cameraViewLayer(0), lodScale: 2 };
    const first = buffers.read(camera.layer).planes.value;
    const second = buffers.read(camera.layer).planes.value;
    const main = buffers.read(MAIN.layer).planes.value;
    const renderOrigin = buffers.read(camera.layer).renderOrigin;
    buffers.update([MAIN, SHADOW, camera]);
    expect(second).toBe(first);
    expect(first).not.toBe(main);
    expect(buffers.read(camera.layer).renderOrigin).toBe(renderOrigin);
    expect(buffers.read(MAIN.layer).renderOrigin).not.toBe(renderOrigin);
    expect(first.array[27]).toBe(0.5);
    buffers.update([MAIN, { ...camera, planes: SHADOW.planes, origin: [4, 5, 6], lodScale: 4 }]);
    expect(Array.from(second.array)).toEqual(Array.from(new Float32Array([...Array.from(SHADOW.planes), 4, 5, 6, 0.25])));
    expect(Array.from(main.array.slice(24))).toEqual([0, 0, 0, 1]);
    expect(renderOrigin.value.toArray()).toEqual([4, 5, 6]);
    expect(buffers.read(MAIN.layer).renderOrigin.value.toArray()).toEqual([0, 0, 0]);
    buffers.dispose();
  });

  const make = (compileComputeAsync?: () => Promise<void>) => {
    const batch = createGpuDrivenBatch({ compileComputeAsync } as unknown as WebGPURenderer, {
      name: "test", parent: new Group(), distanceMode: "origin", bounds: { center: [0, 0, 0], radius: 1 },
      lods: [[{ geometry: new BoxGeometry(), material: new MeshBasicNodeMaterial(), local: new Matrix4(), name: "part" }]],
    });
    batch.setDistances({ fadeStart: 80, cullEnd: 100, lodStarts: [] });
    return batch;
  };

  test("one grounded chunk shares its material across LODs and the precipitation cover, and follows its terrain without owning the material", () => {
    const material = new MeshBasicNodeMaterial();
    let disposed = false;
    material.addEventListener("dispose", () => { disposed = true; });
    const part = { geometry: new BoxGeometry(), material, local: new Matrix4().makeTranslation(2, 0, 0), name: "road" };
    const batch = createGpuDrivenBatch({} as WebGPURenderer, {
      name: "road", parent: new Group(), distanceMode: "scaled", bounds: { center: [2, 0, 0], radius: 1 },
      singlePlacement: true, capacity: 1, castShadow: false, precipitationCover: true, lods: [[part], [part]],
    });
    batch.setDistances({ fadeStart: 1e8, cullEnd: 1e8, lodStarts: [30] });
    const handle = batch.instances.add(at(-10));
    expect(batch.prepare([MAIN, SHADOW])).toHaveLength(1);
    expect(batch.allMeshes).toHaveLength(2);
    expect(batch.allMeshes.every((mesh) => mesh.material === material)).toBe(true);
    expect(batch.meshes[0]!.matrix.elements.slice(12, 15)).toEqual([2, 0, -10]);
    batch.prepare([MAIN, { ...MAIN, role: "cover", layer: coverViewLayer(0) }]);
    expect(batch.allMeshes).toHaveLength(4);
    expect(batch.allMeshes.every((mesh) => mesh.material === material)).toBe(true);
    expect(batch.allMeshes[2]!.matrix.elements.slice(12, 15)).toEqual([2, 0, -10]);
    batch.instances.move(handle, at(-50));
    batch.prepare([MAIN]);
    expect(batch.meshes[1]!.matrix.elements.slice(12, 15)).toEqual([2, 0, -50]);
    batch.dispose();
    expect(disposed).toBe(false);
    material.dispose();
    part.geometry.dispose();
  });

  test("off-centre road chunks use the transformed sphere separately for each camera and keep grazing draws", () => {
    const part = { geometry: new BoxGeometry(), material: new MeshBasicNodeMaterial(), local: new Matrix4(), name: "road" };
    const batch = createGpuDrivenBatch({} as WebGPURenderer, {
      name: "offset", parent: new Group(), distanceMode: "scaled", bounds: { center: [1000, 0, 0], radius: 2 },
      singlePlacement: true, capacity: 1, castShadow: false, lods: [[part]],
    });
    const handle = batch.instances.add(new Matrix4().makeRotationY(-Math.PI / 2).toArray());
    const views = [MAIN, { ...SHADOW, role: "camera" as const, layer: cameraViewLayer(0) }];
    batch.prepare(views);
    expect(batch.allMeshes.map(m => m.visible)).toEqual([false, true]);
    expect(batch.prepare(views)).toHaveLength(1);
    batch.instances.move(handle, new Matrix4().makeScale(2, 2, 2).setPosition(-2000, 0, 3.89).toArray());
    batch.prepare(views);
    expect(batch.meshes[0]!.visible).toBe(true);
    batch.instances.move(handle, at(-20));
    batch.prepare(views);
    expect(batch.allMeshes.every(m => !m.visible)).toBe(true);
    batch.dispose();
    part.material.dispose();
    part.geometry.dispose();
  });

  test("alternating shadow cascades retain both prepared slots", () => {
    const batch = make();
    batch.instances.add(at(10));
    batch.prepare([MAIN, SHADOW]);
    const first = batch.allMeshes[1];
    const far = { ...SHADOW, layer: shadowViewLayer(2) };
    batch.prepare([MAIN, far]);
    const second = batch.allMeshes[1];
    expect(first?.visible).toBe(false);
    batch.prepare([MAIN, SHADOW]);
    expect(batch.allMeshes[1]).toBe(first);
    batch.prepare([MAIN, far]);
    expect(batch.allMeshes[1]).toBe(second);
    expect(batch.allMeshes).toHaveLength(3);
    batch.dispose();
  });

  test("a view that draws nothing dispatches its cull once, then not until it draws (ALWR)", async () => {
    const batch = make();
    const [handle] = batch.instances.addMany(at(-10), 1);
    // The first cull of every view runs: its GPU resources are made ahead.
    expect(batch.prepare([MAIN, SHADOW])).toHaveLength(2 * DISPATCHES);
    const drawn = batch.prepare([MAIN, SHADOW]);
    expect(drawn).toHaveLength(DISPATCHES);
    expect(drawn[1]!.count).toBeNull();
    expect(drawn[1]!.dispatchSize).toBe(1);
    expect(batch.allMeshes.map((mesh) => mesh.visible)).toEqual([true, false]);
    expect(await batch.readCounts({} as WebGPURenderer, 1)).toEqual([0]);

    // Behind the camera: the main view's cull stops, the shadow view's starts in the same frame it shows in.
    batch.instances.move(handle!, at(10));
    batch.prepare([MAIN, SHADOW]);
    batch.instances.remove(handle!);
    const [behind] = batch.instances.addMany(at(10), 1);
    const shadowed = batch.prepare([MAIN, SHADOW]);
    expect(batch.allMeshes.map((mesh) => mesh.visible)).toEqual([false, true]);
    expect(shadowed).toHaveLength(DISPATCHES);
    expect(shadowed.some((node) => drawn.includes(node))).toBe(false);

    // Nothing left to draw: nothing dispatched.
    batch.instances.remove(behind!);
    expect(batch.prepare([MAIN, SHADOW])).toEqual([]);
  });

  test("a warmup's prepare is not counted: the first frame after it culls every view", async () => {
    const batch = make(() => Promise.resolve());
    batch.prepare([MAIN, SHADOW]);
    const compiling = batch.compileCompute!();
    expect(batch.prepare([MAIN, SHADOW])).toEqual([]);
    await compiling;
    expect(batch.prepare([MAIN, SHADOW])).toHaveLength(2 * DISPATCHES);
    expect(batch.prepare([MAIN, SHADOW])).toEqual([]);
  });
});
