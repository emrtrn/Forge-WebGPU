import { describe, expect, test, vi } from "vitest";
import { BoxGeometry, FloatType, Group, InstancedMesh, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, RenderTarget, Scene } from "three/webgpu";
import { SCENE_SOURCE_KEY } from "../../engine/perf/sceneCost.ts";
import type { PuddleMaterial, PuddleReflection } from "../materials/puddle.ts";
import { PLANAR_CAPTURE_DEPTH } from "../water/waterSceneDepth.ts";
import { PUDDLE_REFLECTION_SOURCES, PuddleReflections, createPuddleReflectionSource, type PuddleReflectionSettings, type PuddleSourceFactory } from "./puddleReflections.ts";

/** A capture factory without a GPU: counts what it makes and disposes. */
function factory() {
  const made: { level: number; quality: string; disposed: boolean }[] = [];
  const create: PuddleSourceFactory = (level, quality) => {
    const record = { level, quality, disposed: false };
    made.push(record);
    return { reflection: { node: record, texel: 1 }, target: new Group(), dispose: () => (record.disposed = true) };
  };
  return { made, create };
}

function surface(root: Group, x: number, level: number) {
  const mesh = new Mesh(new BoxGeometry(3, 0.01, 3), new MeshBasicNodeMaterial());
  mesh.position.set(x, level, -20);
  mesh.updateMatrixWorld();
  root.add(mesh);
  let current: PuddleReflection | null = null;
  const material = { setReflection: (next: PuddleReflection | null) => (current = next), get reflection() { return current; } } as unknown as PuddleMaterial;
  return { mesh, material, reflected: () => current };
}

const planar = (level: number, quality: PuddleReflectionSettings["quality"] = "high"): PuddleReflectionSettings => ({ level, mode: "planar", quality, planarStrength: 1 });

function camera(): PerspectiveCamera {
  const cam = new PerspectiveCamera(60, 1, 0.1, 500);
  cam.position.set(2, 10, -10);
  cam.lookAt(2, 0, -20);
  cam.updateMatrixWorld();
  return cam;
}

describe("puddle reflections (Forge's PuddlePlanarReflections rules)", () => {
  test.each([true, false])("a nested capture reuses world matrices and restores auto-update (%s)", (auto) => {
    const scene = new Scene(), main = camera();
    scene.matrixWorldAutoUpdate = auto;
    const source = createPuddleReflectionSource(0, "high", scene);
    scene.updateMatrixWorld(true);
    const render = vi.fn((drawn: Scene, eye: PerspectiveCamera) => {
      expect(drawn).toBe(scene);
      expect(drawn.matrixWorldAutoUpdate).toBe(false);
      expect(eye).not.toBe(main);
      expect(eye.matrixWorld.elements[13]).toBeCloseTo(-main.position.y);
    });
    const renderer = {
      getDrawingBufferSize: (size: { set(x: number, y: number): void }) => size.set(800, 600),
      getRenderTarget: () => null, getMRT: () => null, setRenderTarget() {}, setMRT() {}, render,
    };
    const node = source.reflection.node as unknown as { reflector: { updateBefore(frame: object): void } };
    node.reflector.updateBefore({ scene, camera: main, material: new MeshBasicNodeMaterial(), renderer });
    expect(render).toHaveBeenCalledOnce();
    expect(scene.matrixWorldAutoUpdate).toBe(auto);
    source.dispose();
  });

  test("a capture with a depth texture has the format of one without, and is marked as a capture (PRE-13d)", () => {
    const source = createPuddleReflectionSource(0, "high", new Scene(), undefined, [0, 1, 0], true);
    const { reflector } = source.reflection.node as unknown as { reflector: { getRenderTarget(camera: PerspectiveCamera): RenderTarget } };
    for (const target of [reflector.getRenderTarget(new PerspectiveCamera()), source.warmup!.target]) expect(target.depthTexture?.type).toBe(FloatType);
    expect(reflector.getRenderTarget(new PerspectiveCamera()).depthTexture!.userData[PLANAR_CAPTURE_DEPTH]).toBe(true);
    source.dispose();
  });

  test("a planar warmup projects resident static batches and restores the main view's visibility immediately", () => {
    const root = new Group();
    new Scene().add(root);
    const lake = surface(root, 0, .5);
    const rocks = new InstancedMesh(new BoxGeometry(), new MeshBasicNodeMaterial(), 1);
    rocks.userData[SCENE_SOURCE_KEY] = "staticMesh";
    rocks.visible = false;
    root.add(rocks);
    const target = new RenderTarget();
    const create: PuddleSourceFactory = () => ({
      reflection: { node: {}, texel: 1, depth: {} }, target: new Group(),
      warmup: { key: "lake", target }, dispose: () => target.dispose(),
    });
    let projected = false;
    const reflections = new PuddleReflections(root, create, undefined, work => {
      work.around!.before();
      projected = rocks.visible && !rocks.frustumCulled && !lake.mesh.visible;
      work.around!.after();
      return Promise.resolve();
    });
    reflections.set(lake.mesh, lake.material, { ...planar(.5), lake: true });
    reflections.update(camera(), 0);
    expect(projected).toBe(true);
    expect(rocks.visible).toBe(false);
    expect(rocks.frustumCulled).toBe(true);
    expect(lake.mesh.visible).toBe(true);
    reflections.dispose();
  });

  test("late road and static meshes warm once per mirror format before first use", async () => {
    const root = new Group();
    const scene = new Scene();
    scene.add(root);
    const target = new RenderTarget();
    const create: PuddleSourceFactory = () => ({
      reflection: { node: {}, texel: 1 }, target: new Group(), warmup: { key: "water", target }, dispose() {},
    });
    const warm = vi.fn(async (_work: import("../host/cameraViewWarmup.ts").WarmupWork) => {});
    const reflections = new PuddleReflections(root, create, undefined, warm);
    for (const height of [0, 1]) {
      const s = surface(root, 0, height);
      reflections.set(s.mesh, s.material, planar(height));
    }
    const main = camera();
    reflections.update(main);
    expect(reflections.sourceCount).toBe(2);
    warm.mockClear();
    const meshes = ["road", "staticMesh", "foliage"].map(source => {
      const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicNodeMaterial(), 1);
      mesh.userData[SCENE_SOURCE_KEY] = source;
      return mesh;
    });
    // A road's chunks on the ground are one plain mesh.
    const ground = new Mesh(new BoxGeometry(), new MeshBasicNodeMaterial());
    ground.userData[SCENE_SOURCE_KEY] = "road";
    meshes.unshift(ground as unknown as (typeof meshes)[number]);
    await reflections.prepareBatches(meshes, scene);
    await reflections.prepareBatches(meshes, scene, AbortSignal.abort());
    expect(warm).toHaveBeenCalledTimes(1);
    const job = warm.mock.calls[0]![0];
    expect(job.objects).toEqual(meshes.slice(0, 3));
    expect(job.view?.target).toBe(target);
    expect(job.view?.camera).not.toBe(main);
    reflections.dispose();
    target.dispose();
  });

  test("puddles at one level share a capture; at most two captures; the quality ceiling lowers them", () => {
    const root = new Group();
    const { made, create } = factory();
    const reflections = new PuddleReflections(root, create);
    const a = surface(root, -3, 0.5);
    const b = surface(root, 0.5, 0.5);
    const c = surface(root, 4, 1.25);
    const d = surface(root, 7.5, 2);
    reflections.set(a.mesh, a.material, planar(0.5));
    reflections.set(b.mesh, b.material, planar(0.5));
    reflections.set(c.mesh, c.material, planar(1.25));
    reflections.set(d.mesh, d.material, planar(2));
    reflections.update(camera(), 0);
    expect(reflections.sourceCount).toBe(PUDDLE_REFLECTION_SOURCES);
    expect(a.reflected()).not.toBeNull();
    expect(b.reflected()).toBe(a.reflected());
    expect([a, b, c, d].filter((s) => s.reflected() !== null)).toHaveLength(3);
    expect(made.every((record) => record.quality === "high")).toBe(true);

    // The profile's medium tier: the captures are remade at medium.
    reflections.setCeiling("medium");
    reflections.update(camera(), 1);
    expect(made.filter((record) => !record.disposed).every((record) => record.quality === "medium")).toBe(true);
    // Off: nothing reflects and every capture is given back.
    reflections.setCeiling("off");
    expect(reflections.sourceCount).toBe(0);
    expect([a, b, c, d].every((s) => s.reflected() === null)).toBe(true);
    expect(made.every((record) => record.disposed)).toBe(true);
  });

  test("environment mode, low quality, zero strength or a hidden surface take no capture; removal gives it back", () => {
    const root = new Group();
    const { made, create } = factory();
    const reflections = new PuddleReflections(root, create);
    const a = surface(root, 0, 0.5);
    const view = camera();
    for (const settings of [{ ...planar(0.5), mode: "environment" as const }, planar(0.5, "low"), { ...planar(0.5), planarStrength: 0 }]) {
      reflections.set(a.mesh, a.material, settings);
      reflections.update(view, 0);
      expect(reflections.sourceCount).toBe(0);
    }
    reflections.set(a.mesh, a.material, planar(0.5));
    a.mesh.visible = false;
    reflections.update(view, 0);
    expect(reflections.sourceCount).toBe(0);
    a.mesh.visible = true;
    // Within 0.1 s nothing is chosen again, unless something changed.
    reflections.update(view, 50);
    expect(reflections.sourceCount).toBe(0);
    reflections.update(view, 200);
    expect(reflections.sourceCount).toBe(1);
    reflections.remove(a.mesh);
    expect(a.reflected()).toBeNull();
    expect(made.at(-1)!.disposed).toBe(true);
  });

  test("a group under 1 % of the screen takes no capture", () => {
    const root = new Group();
    const { create } = factory();
    const reflections = new PuddleReflections(root, create);
    const far = surface(root, 0, 0.5);
    far.mesh.scale.set(0.02, 1, 0.02);
    far.mesh.position.set(0, 0.5, -200);
    far.mesh.updateMatrixWorld();
    reflections.set(far.mesh, far.material, planar(0.5));
    reflections.update(camera(), 0);
    expect(reflections.sourceCount).toBe(0);
  });

  test("a shared capture redraws as often as its most demanding surface asks", () => {
    const root = new Group();
    const intervals: number[] = [];
    const refreshes: number[] = [];
    const create: PuddleSourceFactory = () => ({
      reflection: { node: {}, texel: 1 },
      target: new Group(),
      setCaptureInterval: (ms) => intervals.push(ms),
      refresh: () => refreshes.push(1),
      dispose() {},
    });
    const reflections = new PuddleReflections(root, create);
    const lake = surface(root, 0, 0.5);
    const puddle = surface(root, 1, 0.5);
    const view = camera();
    reflections.set(lake.mesh, lake.material, { ...planar(0.5), captureIntervalMs: 100 });
    reflections.update(view, 0);
    expect(intervals.at(-1)).toBe(100);

    // A surface that asks nothing (a puddle samples in screen space) wants every frame.
    reflections.set(puddle.mesh, puddle.material, planar(0.5));
    reflections.update(view, 1);
    expect(intervals.at(-1)).toBe(0);

    reflections.set(puddle.mesh, puddle.material, { ...planar(0.5), captureIntervalMs: 250 });
    reflections.update(view, 2);
    expect(intervals.at(-1)).toBe(100);

    // Edits and a lowered water plane ask the held image to be redrawn.
    const before = refreshes.length;
    reflections.setDrop(lake.mesh, 0.05);
    expect(refreshes.length).toBeGreaterThan(before);
  });

  test("a capture whose water is behind the ground for 0.2 s is hidden, and shown again with the first pixel in sight (PRE-13e)", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const root = new Group(), lake = surface(root, 0, 0.5), pond = surface(root, 4, 0.5), view = camera(), hidden: boolean[] = [];
      const create: PuddleSourceFactory = () => ({ reflection: { node: {}, texel: 1 }, target: new Group(), setHidden: (next) => hidden.push(next), dispose: () => {} });
      const reflections = new PuddleReflections(root, create);
      for (const { mesh, material } of [lake, pond]) reflections.set(mesh, material, planar(0.5));
      const frame = (occluded: readonly unknown[]) => {
        reflections.update(view);
        const renderer = { isOccluded: (object: { parent: unknown }) => occluded.includes(object.parent) };
        for (const { mesh } of [lake, pond]) for (const probe of mesh.children as Mesh[]) probe.onBeforeRender(renderer as never, root as never, view, probe.geometry, probe.material as never, null as never);
        vi.advanceTimersByTime(50);
        return hidden.at(-1);
      };
      frame([]);
      expect(lake.mesh.children).toMatchObject([{ occlusionTest: true, geometry: lake.mesh.geometry }]);
      // One of the capture's two surfaces in sight is enough.
      for (let i = 0; i < 10; i += 1) expect(frame([lake.mesh])).toBe(false);
      for (let i = 0; i < 4; i += 1) expect(frame([lake.mesh, pond.mesh])).toBe(false);
      frame([lake.mesh, pond.mesh]);
      expect(frame([lake.mesh])).toBe(true);
      expect(frame([lake.mesh])).toBe(false);
      reflections.dispose();
      expect(lake.mesh.children).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a lake capture hides other screen-refraction water even when it has no planar source", () => {
    const root = new Group();
    const lake = surface(root, 0, 0.5);
    const river = surface(root, 2, 1);
    let excluded: readonly unknown[] = [];
    const create: PuddleSourceFactory = (_level, _quality, _root, _views, _normal, isLake) => ({
      reflection: { node: {}, texel: 1, ...(isLake ? { depth: {} } : {}) },
      target: new Group(),
      exclude: (objects) => { excluded = objects; },
      dispose() {},
    });
    const reflections = new PuddleReflections(root, create);
    const view = camera();
    reflections.set(river.mesh, river.material, { ...planar(1), mode: "environment", screenRefraction: true });
    reflections.set(lake.mesh, lake.material, { ...planar(0.5), lake: true });
    reflections.update(view, 0);
    expect(reflections.sourceCount).toBe(1);
    expect(excluded).toEqual([lake.mesh, river.mesh]);

    reflections.set(lake.mesh, lake.material, planar(0.5));
    reflections.update(view, 1);
    expect(excluded).toEqual([lake.mesh]);
  });

  test("an ocean clips its capture without a lake's depth texture, and the capture is remade when `clip` changes", () => {
    const root = new Group();
    const ocean = surface(root, 0, 0.5);
    const calls: { lake: boolean | undefined; clip: boolean | undefined }[] = [];
    const create: PuddleSourceFactory = (_level, _quality, _root, _views, _normal, lake, clip) => {
      calls.push({ lake, clip });
      return { reflection: { node: {}, texel: 1, ...(lake ? { depth: {} } : {}) }, target: new Group(), clip, dispose() {} };
    };
    const reflections = new PuddleReflections(root, create);
    const view = camera();
    reflections.set(ocean.mesh, ocean.material, { ...planar(0.5), clip: true });
    reflections.update(view, 0);
    expect(calls).toEqual([{ lake: false, clip: true }]);
    expect(ocean.reflected()!.depth).toBeUndefined();

    reflections.set(ocean.mesh, ocean.material, planar(0.5));
    reflections.update(view, 1);
    expect(calls.at(-1)).toEqual({ lake: false, clip: false });
  });
});
