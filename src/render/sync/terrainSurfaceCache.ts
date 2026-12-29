// World-owned, disposable visual terrain cache (TGE.2). A frame clears its
// selected pages, then draws one batch of clipped tile quads per terrain.
// The page table publishes every page once drawn, before the scene samples it.
// Changed content stays on show until its page is drawn again: a road's fine
// paint settles in new places as the camera moves, and a page taken away for
// it would flash whatever wears the ground without a fallback of its own.

import {
  FloatType, LinearFilter, NearestFilter, NoColorSpace, OrthographicCamera, RenderTarget, RGBAFormat, Scene, UnsignedByteType, Vector3,
  type Camera, type Node, type WebGPURenderer,
} from "three/webgpu";
import { mrt } from "three/tsl";
import {
  SURFACE_LEVEL_SPANS, SURFACE_PAGES_PER_LEVEL, SURFACE_PAGE_SIDE, TerrainSurfacePages, surfacePageBounds, surfacePageIndex, surfacePageSize,
  type SurfaceBounds, type SurfacePage,
} from "../../engine/terrain/terrainSurfacePages.ts";
import { createTerrainSurfaceSampler, emptyTerrainSurfaceSample, SURFACE_SEASON_SLOTS } from "../materials/terrainSurfaceSample.ts";
import { createSurfaceBatch, SURFACE_COLOR, SURFACE_GROUND, type TerrainSurfaceInput } from "../materials/terrainSurfaceWrite.ts";
import type { WarmupWork } from "../host/cameraViewWarmup.ts";
import { clipSurfaceTile, surfacePageTexels, surfaceTexelAt, surfaceTileBounds, type SurfaceQuad } from "./terrainSurfaceLayout.ts";

export interface TerrainSurfaceView {
  readonly input: TerrainSurfaceInput;
  readonly tilesX: number;
  readonly tilesZ: number;
  readonly tileSize: number;
  origin(): Vector3;
  /** Undefined for an undeclared tile, null for a declared one without a slot. */
  slot(x: number, z: number): number | null | undefined;
}

interface TerrainBatch {
  readonly seasonSlot: number;
  readonly view: TerrainSurfaceView;
  readonly origin: Vector3;
  readonly quads: SurfaceQuad[];
  batch?: ReturnType<typeof createSurfaceBatch>;
  input?: TerrainSurfaceInput;
  /** Compiled for an input the view takes later (`prepare`). */
  next?: { readonly input: TerrainSurfaceInput; readonly batch: ReturnType<typeof createSurfaceBatch> };
}

export interface TerrainSurfaceReadback {
  /** Raw page data. The season itself is applied only by consumers. */
  readonly seasonalWeight: number;
  readonly albedo: readonly [number, number, number];
  readonly roughness: number;
  readonly normal: readonly [number, number, number];
  readonly height: number;
  readonly valid: boolean;
}

const EMPTY_READBACK: TerrainSurfaceReadback = { albedo: [0, 0, 0], roughness: 1, normal: [0, 1, 0], height: 0, valid: false, seasonalWeight: 0 };
const PAGE_COUNT = SURFACE_LEVEL_SPANS.length * SURFACE_PAGES_PER_LEVEL;

function collectQuads(terrain: TerrainBatch, page: SurfacePage, resolution: number): boolean {
  const { view, origin } = terrain;
  const { tileSize } = view;
  const bounds = surfacePageBounds(page);
  const x0 = Math.max(0, Math.floor((bounds.minX - origin.x) / tileSize));
  const z0 = Math.max(0, Math.floor((bounds.minZ - origin.z) / tileSize));
  const x1 = Math.min(view.tilesX, Math.ceil((bounds.maxX - origin.x) / tileSize));
  const z1 = Math.min(view.tilesZ, Math.ceil((bounds.maxZ - origin.z) / tileSize));
  let waiting = false;
  for (let z = z0; z < z1; z += 1) {
    for (let x = x0; x < x1; x += 1) {
      const slot = view.slot(x, z);
      if (slot === undefined) continue;
      const tile = surfaceTileBounds(x, z, tileSize, origin.x, origin.z);
      const quad = clipSurfaceTile(page, resolution, tile, origin.x, origin.z, slot ?? 0);
      if (!quad) continue;
      if (slot === null) waiting = true;
      else terrain.quads.push(quad);
    }
  }
  return waiting;
}

function createAtlas(resolution: number) {
  const target = new RenderTarget(resolution * 2, resolution, {
    count: 2, depthBuffer: false, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter,
    format: RGBAFormat, type: UnsignedByteType, colorSpace: NoColorSpace,
  });
  const [color, ground] = target.textures;
  color!.name = SURFACE_COLOR;
  ground!.name = SURFACE_GROUND;
  ground!.type = FloatType;
  ground!.minFilter = ground!.magFilter = NearestFilter;
  const outputs = mrt({});
  outputs.setClearColor(SURFACE_COLOR, 0, 0);
  outputs.setClearColor(SURFACE_GROUND, 0, 0);
  return { target, outputs, cleared: false };
}

export type TerrainSurfaceCache = ReturnType<typeof createTerrainSurfaceCache>;

export function createTerrainSurfaceCache(options: { readonly webgpu: boolean; readonly resolution: number }) {
  const terrains = new Map<TerrainSurfaceView, TerrainBatch>();
  const eye = new Vector3();
  let scene: Scene | undefined;
  let camera: OrthographicCamera | undefined;
  let clear: ReturnType<typeof createSurfaceBatch> | undefined;
  let atlas: ReturnType<typeof createAtlas> | undefined;
  let owner: WebGPURenderer | undefined;
  let planner: TerrainSurfacePages | undefined;
  let sampler: ReturnType<typeof createTerrainSurfaceSampler> | undefined;
  let resolution = 0;
  let enabled = true;
  let disposed = false;
  let lastFrameDrawn = 0;
  let lastRenderCpuMs = 0;
  let priorDrawn = 0;
  let priorInvalidated = 0;

  const active = () => options.webgpu && enabled && resolution > 0 && terrains.size > 0 && !disposed;
  const bind = () => {
    if (!sampler) return;
    sampler.bind(atlas?.target.textures[0], atlas?.target.textures[1]);
    sampler.enabled.value = active() && atlas?.cleared ? 1 : 0;
    sampler.resolution.value = resolution || 1;
  };
  const publish = () => {
    if (!sampler) return;
    for (let i = 0; i < PAGE_COUNT; i += 1) {
      const page = planner?.shownPage(i);
      sampler.pages[i]!.set(page?.x ?? 0, page?.z ?? 0, page ? 1 : 0, 0);
    }
    sampler.windows.forEach((origin, level) => {
      const window = planner?.window(level);
      const size = surfacePageSize(level);
      origin.set((window?.x ?? 0) * size, (window?.z ?? 0) * size);
    });
  };
  const dropPages = () => {
    if (!planner) return;
    planner.markDirty(null);
    priorDrawn += planner.stats.drawn;
    priorInvalidated += planner.stats.invalidated;
    planner = undefined;
  };
  const dropAtlas = () => {
    const target = atlas?.target;
    atlas = undefined;
    owner = undefined;
    dropPages();
    bind();
    publish();
    target?.dispose();
    clear?.dispose();
    clear = undefined;
    for (const terrain of terrains.values()) {
      terrain.batch?.dispose();
      delete terrain.batch;
      terrain.next?.batch.dispose();
      delete terrain.next;
    }
    scene = camera = undefined;
  };
  const setResolution = (size: number) => {
    // Pages have an integer texel side. Custom settings stay within the high-profile memory budget.
    const aligned = Math.floor(size / SURFACE_PAGE_SIDE) * SURFACE_PAGE_SIDE;
    const next = options.webgpu && Number.isFinite(size) ? Math.max(0, Math.min(1024, aligned)) : 0;
    if (next === resolution) return;
    resolution = next;
    if (!next || !atlas) return dropAtlas();
    // Another size of the same target: its batches keep their pipelines.
    atlas.target.setSize(next * 2, next);
    atlas.cleared = false;
    dropPages();
    bind();
    publish();
  };
  setResolution(options.resolution);

  const invalidate = (bounds: SurfaceBounds | null) => {
    planner?.markDirty(bounds);
  };
  const unregister = (view: TerrainSurfaceView) => {
    const terrain = terrains.get(view);
    if (!terrain) return;
    terrain.batch?.dispose();
    terrain.next?.batch.dispose();
    terrains.delete(view);
    if (terrains.size === 0) dropAtlas();
    else {
      const { x, z } = terrain.origin;
      invalidate({ minX: x, minZ: z, maxX: x + view.tilesX * view.tileSize, maxZ: z + view.tilesZ * view.tileSize });
    }
  };
  const plan = (viewCamera: Camera) => {
    if (!active()) return;
    viewCamera.getWorldPosition(eye);
    if (!Number.isFinite(eye.x) || !Number.isFinite(eye.z)) return;
    let moved = false;
    if (sampler) sampler.drying.value = 0;
    let shared = 0;
    for (const terrain of terrains.values()) {
      const season = terrain.view.input.season;
      if (sampler && season?.paletteKey) {
        const value = sampler.seasons[terrain.seasonSlot]!;
        if (terrain.seasonSlot === SURFACE_SEASON_SLOTS - 1) value.lerp(season.mean, 1 / ++shared);
        else value.copy(season.mean);
        if (season.mean.w > 0) sampler.drying.value = 1;
      }
      const origin = terrain.view.origin();
      if (!terrain.origin.equals(origin)) {
        moved = true;
        terrain.origin.copy(origin);
      }
    }
    planner ??= new TerrainSurfacePages(resolution);
    if (moved) planner.markDirty(null);
    if (planner.update(eye.x, eye.z)) publish();
  };

  const sample = (position: Node<"vec3">, seasonal: boolean) => {
    if (!options.webgpu || disposed) return emptyTerrainSurfaceSample();
    if (!sampler) {
      sampler = createTerrainSurfaceSampler();
      bind();
      publish();
    }
    return seasonal ? sampler.sample(position) : sampler.samplePaint(position);
  };

  return {
    register(view: TerrainSurfaceView) {
      if (!options.webgpu || disposed) return () => {};
      if (!terrains.has(view)) {
        // Identical profiles share a slot. If the table fills, blend excess profiles in its last slot.
        const key = view.input.season?.paletteKey;
        let seasonSlot = 0;
        if (key) {
          const used = new Map<number, string>();
          for (const terrain of terrains.values()) {
            const other = terrain.view.input.season?.paletteKey;
            if (other) used.set(terrain.seasonSlot, other);
          }
          const match = [...used].find(([, profile]) => profile === key);
          if (match) seasonSlot = match[0];
          else while (seasonSlot < SURFACE_SEASON_SLOTS - 1 && used.has(seasonSlot)) seasonSlot++;
        }
        terrains.set(view, { view, seasonSlot, origin: view.origin().clone(), quads: [] });
        invalidate(null);
      }
      return () => unregister(view);
    },
    unregister, invalidate, plan, setResolution,
    /** Compiles the batch of an input `view` is about to take off the frame; without an atlas there is nothing to compile for. */
    async prepare(view: TerrainSurfaceView, input: TerrainSurfaceInput, warm: (work: WarmupWork) => Promise<void>): Promise<void> {
      const terrain = terrains.get(view);
      if (!terrain || !atlas || !scene || !camera) return;
      const batch = createSurfaceBatch(input, terrain.seasonSlot);
      const empty = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
      batch.update([{ texels: empty, local: empty, tileX: 0, tileZ: 0, slot: 0 }], resolution, terrain.origin);
      const { target } = atlas;
      await warm({ objects: [batch.mesh], scene, view: { camera, target, mrt: atlas.outputs } });
      // A batch disposed while compiling can stall the queue: what became of the terrain is looked at only now.
      if (terrains.get(view) !== terrain || atlas?.target !== target) return batch.dispose();
      terrain.next?.batch.dispose();
      terrain.next = { input, batch };
    },
    setEnabled(value: boolean) {
      enabled = value;
      bind();
    },
    get available() {
      return Boolean(active() && atlas?.cleared);
    },
    sample: (position: Node<"vec3">) => sample(position, true),
    // The terrain applies its own per-layer response after the cache/fallback blend.
    samplePaint: (position: Node<"vec3">) => sample(position, false),
    render(renderer: WebGPURenderer, viewCamera: Camera) {
      lastFrameDrawn = lastRenderCpuMs = 0;
      if (!active()) return;
      const start = performance.now();
      if (owner && renderer !== owner) dropAtlas();
      plan(viewCamera);
      if (!planner) return;
      const pages = planner.take(planner.stats.missing > PAGE_COUNT / 2 ? 16 : 4);
      if (!pages.length) {
        lastRenderCpuMs = performance.now() - start;
        return;
      }
      atlas ??= createAtlas(resolution);
      owner = renderer;
      if (!scene) {
        scene = new Scene();
        camera = new OrthographicCamera();
        clear = createSurfaceBatch();
        scene.add(clear.mesh);
      }
      for (const terrain of terrains.values()) terrain.quads.length = 0;
      const waiting = pages.map((page) => {
        let missing = false;
        for (const terrain of terrains.values()) missing = collectQuads(terrain, page, resolution) || missing;
        return missing;
      });
      clear!.update(pages.map((page) => {
        const texels = surfacePageTexels(page, resolution);
        return { texels, local: texels, tileX: 0, tileZ: 0, slot: 0 };
      }), resolution);
      let order = 0;
      for (const terrain of terrains.values()) {
        order += 1;
        if (terrain.quads.length && (!terrain.batch || terrain.input !== terrain.view.input)) {
          terrain.batch?.dispose();
          terrain.input = terrain.view.input;
          const ready = terrain.next?.input === terrain.input ? terrain.next.batch : undefined;
          if (!ready) terrain.next?.batch.dispose();
          delete terrain.next;
          terrain.batch = ready ?? createSurfaceBatch(terrain.input, terrain.seasonSlot);
          scene.add(terrain.batch.mesh);
        }
        if (!terrain.batch) continue;
        terrain.batch.mesh.renderOrder = order;
        terrain.batch.update(terrain.quads, resolution, terrain.origin);
      }

      const previous = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
      const outputs = renderer.getMRT();
      const { autoClear, autoClearColor } = renderer;
      try {
        renderer.setRenderTarget(atlas.target);
        renderer.setMRT(atlas.outputs);
        renderer.autoClear = !atlas.cleared;
        renderer.autoClearColor = true;
        renderer.render(scene, camera!);
        atlas.cleared = true;
        pages.forEach((page, i) => { if (planner?.commit(page, waiting[i])) lastFrameDrawn += 1; });
        publish();
        bind();
      } finally {
        renderer.autoClear = autoClear;
        renderer.autoClearColor = autoClearColor;
        renderer.setRenderTarget(previous, face, mip);
        renderer.setMRT(outputs);
        lastRenderCpuMs = performance.now() - start;
      }
    },
    async read(x: number, z: number): Promise<TerrainSurfaceReadback> {
      if (!active() || !atlas?.cleared || !owner || !Number.isFinite(x) || !Number.isFinite(z)) return EMPTY_READBACK;
      const { target } = atlas;
      for (let level = 0; level < SURFACE_LEVEL_SPANS.length; level += 1) {
        const { page, column, row } = surfaceTexelAt(level, resolution, x, z);
        const index = surfacePageIndex(page);
        const current = planner?.validPage(index);
        if (!current || current.x !== page.x || current.z !== page.z) continue;
        const [color, ground] = await Promise.all([
          owner.readRenderTargetPixelsAsync(target, column, row, 1, 1, 0) as Promise<Uint8Array>,
          owner.readRenderTargetPixelsAsync(target, column, row, 1, 1, 1) as Promise<Float32Array>,
        ]);
        if (!active() || target !== atlas?.target) return EMPTY_READBACK;
        if (current !== planner?.validPage(index) || !(ground[3]! > 0.5)) continue;
        const nx = ground[1]!, nz = ground[2]!;
        const normal = new Vector3(nx, Math.sqrt(Math.max(0, 1 - nx * nx - nz * nz)), nz).normalize();
        return {
          albedo: [(color[0]! / 255) ** 2, (color[1]! / 255) ** 2, (color[2]! / 255) ** 2],
          roughness: color[3]! / 255, normal: [normal.x, normal.y, normal.z], height: ground[0]!, valid: true,
          seasonalWeight: (ground[3]! - 1) % 2,
        };
      }
      return EMPTY_READBACK;
    },
    get stats() {
      const stats = planner?.stats;
      return {
        resolution, drawn: priorDrawn + (stats?.drawn ?? 0), lastFrameDrawn, pending: stats?.pending ?? 0,
        invalidated: priorInvalidated + (stats?.invalidated ?? 0), bytesAllocated: atlas ? 2 * resolution ** 2 * (4 + 16) : 0,
        lastRenderCpuMs,
      };
    },
    dispose() {
      disposed = true;
      dropAtlas();
      terrains.clear();
      sampler?.dispose();
      sampler = undefined;
    },
  };
}
