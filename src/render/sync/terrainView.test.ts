import { snowJunction } from "../materials/snowJunctionFixture.ts";
import { snowTurns, turnNormal } from "../../engine/terrain/snowTurns.ts";
import { emptySnowUse } from "../../engine/terrain/snowUse.ts";
import { describe, expect, test } from "vitest";
import assert from "node:assert/strict";
import { createBrushRegion } from "../../engine/terrain/surfaceRegions.ts";
import { SnowUseProfiles, wheelLines } from "../../engine/terrain/snowUse.ts";
import { createRoadTops } from "../../engine/terrain/roadTops.ts";
import { createRoadSurfaceSampler } from "../../engine/terrain/roadSurface.ts";
import { DeformationField } from "../../engine/terrain/deformationField.ts";
import { TerrainTracks } from "../materials/terrainTracks.ts";
import { Box3, DirectionalLight, Frustum, Group, Matrix4, Mesh, NodeMaterial, PerspectiveCamera, PlaneGeometry, RenderTarget, Scene, Vector3, WebGPURenderer, type DataTexture, type Texture } from "three/webgpu";
import { mrt, positionGeometry, vec4 } from "three/tsl";
import { encodeTerrainGlobalMap, validateTerrainGlobalMap } from "../../engine/terrain/terrainGlobalMapFile.ts";
import { TerrainLodSelector } from "../../engine/terrain/terrainLod.ts";
import {
  TerrainWorldHeightBounds,
  buildTerrainGlobalAttributes,
  terrainSourceQueryDef,
  worldTerrainRenderSource,
} from "../../engine/terrain/terrainRenderSource.ts";
import { createFlatTerrainTile, tileKey, type TerrainTileData, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { terrainShaderHeight, terrainVisualSample } from "../../engine/terrain/terrainVisualHeight.ts";
import { terrainHeightAt } from "../../engine/terrain/terrainHeightQuery.ts";
import { TerrainSurfaceSampler, worldTerrainSurfaceSource } from "../../engine/terrain/terrainSurface.ts";
import { fillTerrainHoles, TerrainView, terrainShadowCasters } from "./terrainView.ts";
import { createTerrainSurfaceCache } from "./terrainSurfaceCache.ts";
import { clipSurfaceTile, surfacePageTexels, surfaceTexelAt } from "./terrainSurfaceLayout.ts";
import { surfacePageBounds } from "../../engine/terrain/terrainSurfacePages.ts";
import { prepareLocalWaterEffect } from "../water/terrainWaterEffects.ts";
import { WaterDataPool } from "../water/terrainWaterAtlas.ts";
import { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { terrainSnowDriftDepth } from "../../engine/environment/terrainSnow.ts";

function terrain(tilesX: number, tilesZ: number) {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX, tilesZ, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -10, heightMax: 10 });
  const global = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles));
  return { def, tiles: tiles as Map<string, TerrainTileData>, global };
}

const layers = [{ color: "#808080", texture: null, scale: [0.1, 0.1] as const, roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null }];

interface ShaderBuilder {
  camera: PerspectiveCamera;
  scene: Scene;
  vertexShader: string;
  fragmentShader: string;
  build(): void;
  bindings: Record<"vertex" | "fragment", Record<string, { isSampledTexture?: boolean; texture: Texture }[]>>;
  getBindings(): { bindings: { isSampledTexture?: boolean; isSampler?: boolean; texture: Texture & { image: { width: number } }; update(): boolean }[] }[];
}

function buildSurfaceShader(renderer: WebGPURenderer, mesh: Mesh, camera: PerspectiveCamera, scene: Scene): ShaderBuilder {
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): ShaderBuilder;
  };
  renderer.hasFeature = () => false;
  Object.assign(backend, { renderer });
  if (backend.capabilities) backend.capabilities.getUniformBufferLimit = () => 65536;
  // Shared uniform groups go through the bindings that init() creates; this renderer never starts.
  Object.assign(renderer, { _bindings: { getSharedBindGroup: <T>(group: T): T => group } });
  const builder = backend.createNodeBuilder(mesh, renderer);
  builder.camera = camera;
  builder.scene = scene;
  builder.build();
  return builder;
}

/** A camera at the middle of an 8 x 8 grid (1024 m), low, looking along +X. */
function middleCamera(def: { origin: readonly number[] }): PerspectiveCamera {
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(def.origin[0]! + 512, 15, def.origin[2]! + 512);
  camera.lookAt(def.origin[0]! + 1024, 15, def.origin[2]! + 512);
  camera.updateMatrixWorld();
  return camera;
}

describe("terrain view", () => {
  test.each([false, true])("snow wear uses the vertex grid and a shared flat profile (forceWebGL=%s)", forceWebGL => {
    for (const editorViews of [false, true]) {
      const renderer = new WebGPURenderer({ forceWebGL, canvas: { width: 1, height: 1 } as HTMLCanvasElement });
      const source = terrain(1, 1);
      const tracks = new TerrainTracks();
      // Exercise the extra weather varying alongside smooth snow, roads and tracks.
      const { map } = source.global;
      const global = editorViews ? { ...source.global, weatherPaint: new Uint8Array(map.width * map.height * 8) } : source.global;
      const view = new TerrainView({ ...source, global, tracks, trackSnow: true, layers, editorViews });
      view.setRoadTops(createRoadTops([], [0, 0, 0]));
      view.setSurfaceRegions([createBrushRegion({ id: "bed", source: "generated", version: 1, priority: 1, x: 0, z: 0,
        radius: 4, falloff: 1, strength: 1, operation: "flatten", geometrySpacing: .25, height: .5 })]);
      view.setEditorView("snowUse", 0);
      const { bindings, vertexShader, fragmentShader } = buildSurfaceShader(renderer, view.mesh, new PerspectiveCamera(), new Scene());
      const key = view.mesh.material.customProgramCacheKey();
      view.setSurfaceCover({ state: { snowCoverage: 1, snowDepth: .3, wetness: .7, puddleFill: 0, freshSnow: .3, snowAge: .8, snowThaw: .5 },
        settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
      expect(view.mesh.material.customProgramCacheKey()).toBe(key);
      if (editorViews) expect(fragmentShader).toContain("vTerrainWeather");
      expect(fragmentShader.match(/ = ForgeSnowPixel\(/g)).toHaveLength(1);
      expect(fragmentShader.indexOf(".stain.")).toBeGreaterThan(fragmentShader.indexOf(" = ForgeSnowPixel("));
      if (forceWebGL) expect(fragmentShader).not.toContain(".cut");
      else if (!editorViews) {
        expect(fragmentShader).toMatch(/\.cut <= 0\.5[^;]*discard/);
        const { positionNode, colorNode, maskNode } = view.mesh.material;
        const shadow = Object.assign(new NodeMaterial(), { isShadowPassMaterial: true, positionNode, colorNode, maskNode });
        const height = view.heightProbe(), raw = view.paintProbe(0);
        expect(raw.maskNode).toBe(height.maskNode);
        for (const pass of [shadow, height, raw]) {
          const mesh = new Mesh(view.mesh.geometry, pass);
          const shader = buildSurfaceShader(renderer, mesh, new PerspectiveCamera(), new Scene()).fragmentShader;
          expect(shader).not.toMatch(/ForgeSnowPixel|\.cut/);
          if (pass !== raw) expect(shader).toContain("discard");
        }
        shadow.dispose();
      }
      const reads = (stage: "vertex" | "fragment") => Object.values(bindings[stage]).flat()
        .filter(b => b.isSampledTexture && b.texture.name === "terrain-snow-use");
      expect(reads("vertex")).toHaveLength(1);
      // Where two road frames meet, a pixel looks its own up; a device with only 16 textures never does.
      expect(reads("fragment")).toHaveLength(forceWebGL ? 0 : 1);
      expect(fragmentShader).toMatch(forceWebGL ? /flat in uint vTerrainUseCode/ : /@interpolate\(flat, either\) vTerrainUseCode : u32/);
      for (const shader of forceWebGL && !editorViews ? [vertexShader] : [vertexShader, fragmentShader]) {
        expect(shader).not.toMatch(/NaN|undefined/);
        expect(shader).toMatch(forceWebGL ? /vec4 \w+\[ ?64 ?\]/ : /array< vec4<f32>, 64 >/);
      }
      const inputs = fragmentShader.slice(fragmentShader.indexOf(forceWebGL ? "void main(" : "fn main("));
      const locations = forceWebGL ? fragmentShader.match(/^(?:flat )?in /gm) : inputs.match(/@location\(/g);
      const samplers = fragmentShader.match(forceWebGL ? /uniform (?:\w+ )?sampler\w+/g : /: sampler/g);
      const atlas = (stage: "vertex" | "fragment") => Object.values(bindings[stage]).flat()
        .filter(b => b.isSampledTexture && b.texture.name === "terrain-snow-tracks");
      expect(atlas("vertex")).toHaveLength(1);
      expect(atlas("fragment")).toHaveLength(forceWebGL ? 0 : 1);
      if (!forceWebGL) expect(fragmentShader).toContain("textureSampleGrad");
      console.log("snow shader", { forceWebGL, editorViews, locations: locations!.length, samplers: samplers!.length,
        textures: Object.values(bindings.fragment).flat().filter(b => b.isSampledTexture).length });
      // L01's lit scene pass uses three more locations than this isolated material.
      expect(locations!.length + 3).toBeLessThanOrEqual(16);
      expect(samplers!.length).toBeLessThanOrEqual(16);
      view.dispose();
      tracks.dispose();
    }
  });
  test("a baked footpath gets a temporary editor grid without enabling road physics", () => {
    const source = terrain(1, 1);
    source.def.splines = [{ id: "trail", coordinateSpace: "world",
      points: [-30, 30].map(z => ({ id: String(z), position: [0, 0, z], width: 2, falloff: 1 })),
      segments: [{ id: "s", startPointId: "-30", endPointId: "30", paint: { enabled: true, layerId: "soil", strength: 1 } }] }];
    const view = new TerrainView({ ...source, layers, editorViews: true });
    const camera = new PerspectiveCamera();
    camera.position.set(0, 3, 0);
    const draw = () => { view.update(camera, [], false); return view.visualSurface(); };
    const before = draw();
    view.setEditorView("snowUse", 0);
    expect(draw().surface.regionalOffset).toBeDefined();
    expect(view.roadSnow).toBeNull();
    view.setEditorView("lit", 0);
    expect(draw().surface.regionalOffset).toBeUndefined();
    expect(draw().nodes).toEqual(before.nodes);
    view.dispose();
  });

  test("only the editor binds a geology texture, without a sampler, reused across frames and sub-modes", () => {
    const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
    Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
    const source = terrain(1, 1);
    const samplers: number[] = [];
    for (const editorViews of [false, true]) {
      const view = new TerrainView({ ...source, layers, editorViews });
      view.setEditorView("geology", 0, [], "protection");
      const builder = buildSurfaceShader(renderer, view.mesh, new PerspectiveCamera(), new Scene());
      const textures = builder.getBindings().flatMap((group) => group.bindings)
        .filter((binding) => binding.isSampledTexture && binding.texture.name === "terrain-geology");
      expect(textures.length).toBe(editorViews ? 1 : 0);
      samplers.push(builder.getBindings().flatMap((group) => group.bindings).filter((binding) => binding.isSampler && !binding.isSampledTexture).length);
      if (editorViews) {
        const texture = textures[0]!.texture;
        const version = texture.version;
        view.setEditorView("geology", 0, [], "protection");
        expect(texture.version).toBe(version);
        view.setEditorView("geology", 0, [], "footprint");
        expect(texture.version).toBe(version + 1);
      }
      view.dispose();
    }
    // A game's terrain may use all 16 samplers of the stage: one more and the editor draws no ground.
    expect(samplers[0]).toBeGreaterThan(0);
    expect(samplers[1]).toBe(samplers[0]);
  });
  test("surface quads clip at a shared tile border and keep terrain-local and atlas coordinates aligned", () => {
    const page = { level: 0, x: -1, z: 0 };
    const west = { minX: -15, minZ: 1, maxX: -3, maxZ: 13 };
    const east = { minX: -3, minZ: 1, maxX: 9, maxZ: 13 };
    const a = clipSurfaceTile(page, 64, west, -15, 1, 2)!;
    const b = clipSurfaceTile(page, 64, east, -15, 1, 3)!;
    expect(a).toEqual({
      texels: { minX: 56, minZ: 1, maxX: 61, maxZ: 8 },
      local: { minX: 7, minZ: 0, maxX: 12, maxZ: 7 }, tileX: 0, tileZ: 0, slot: 2,
    });
    expect(b).toEqual({
      texels: { minX: 61, minZ: 1, maxX: 64, maxZ: 8 },
      local: { minX: 12, minZ: 0, maxX: 15, maxZ: 7 }, tileX: 12, tileZ: 0, slot: 3,
    });
    expect(clipSurfaceTile({ ...page, x: 0 }, 64, west, -15, 1, 2)).toBeNull();
    for (const level of [0, 1]) {
      const address = { level, x: -9, z: 17 };
      const rect = surfacePageBounds(address);
      const pixels = surfacePageTexels(address, 512);
      const step = (rect.maxX - rect.minX) / 64;
      expect(surfaceTexelAt(level, 512, rect.minX + step * 2.5, rect.minZ + step * 5.5)).toEqual({
        page: address, column: pixels.minX + 2, row: pixels.minZ + 5,
      });
    }
  });

  test("the surface cache parks missing tiles, wakes on upload and edits, and drops its atlas with the view", async () => {
    const { def, global, tiles } = terrain(1, 1);
    def.layers[0]!.turf = { seed: 5, dry: 0.6, contrast: 0.2 };
    const tile = tiles.get("0_0")!;
    tiles.clear();
    const cache = createTerrainSurfaceCache({ webgpu: true, resolution: 64 });
    const view = new TerrainView({ def, global, tiles, layers, surfaceCache: cache });
    const camera = new PerspectiveCamera();
    const x = def.origin[0] + 20, z = def.origin[2] + 20;
    camera.position.set(x, 8, z);
    const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
    const previous = new RenderTarget(16, 16);
    const outputs = mrt({});
    renderer.setRenderTarget(previous, 2, 1);
    renderer.setMRT(outputs);
    renderer.autoClear = false;
    renderer.autoClearColor = false;
    const passes: { clear: boolean; draws: string[] }[] = [];
    renderer.render = (scene) => {
      passes.push({ clear: renderer.autoClear, draws: scene.children.filter((object) => object.visible)
        .map((object) => (object as Mesh).material as NodeMaterial).map((material) => material.name) });
    };
    let alpha = 1.625;
    renderer.readRenderTargetPixelsAsync = async (_target, _x, _z, _w, _h, attachment) =>
      attachment === 0 ? new Uint8Array([128, 0, 255, 51]) : new Float32Array([-3, 0, 0, alpha]);

    expect(cache.stats.bytesAllocated).toBe(0);
    cache.render(renderer, camera);
    expect(cache.stats.lastFrameDrawn).toBe(16);
    expect(passes[0]).toEqual({ clear: true, draws: ["terrain-surface-clear"] });
    for (let i = 0; i < 32; i += 1) cache.render(renderer, camera);
    expect(cache.stats.drawn).toBe(128);
    expect(cache.stats.lastFrameDrawn).toBe(0);
    expect(cache.stats.pending).toBeGreaterThan(0);

    tiles.set("0_0", tile);
    view.refreshTile("0_0");
    view.update(camera, [], false);
    cache.render(renderer, camera);
    expect(passes.at(-1)).toEqual({ clear: false, draws: ["terrain-surface-clear", "terrain-surface-tile"] });
    expect(await cache.read(x, z)).toEqual({ albedo: [(128 / 255) ** 2, 0, 1], roughness: 0.2, normal: [0, 1, 0], height: -3, valid: true, seasonalWeight: 0.625 });
    alpha = 0;
    expect((await cache.read(x, z)).valid).toBe(false);
    alpha = 4;
    expect((await cache.read(x, z)).seasonalWeight).toBe(1);
    for (let i = 0; i < 32; i++) cache.render(renderer, camera);
    const before = cache.stats, material = view.mesh.material, version = material.version;
    const tintProgress: number[] = [];
    view.setFarTint({
      coverage: new Float32Array(global.map.width * global.map.height), color: [0, 1, 0], start: 30, end: 100,
      seasonal: state => {
        tintProgress.push(state?.seasonProgress ?? -1);
        return { color: [1, 0, 0], strength: 1 };
      },
    });
    for (const seasonProgress of [0, 0.5, 1]) {
      view.setSeason({ season: "winter", seasonFrom: "summer", seasonProgress });
      cache.render(renderer, camera);
      expect(cache.stats.drawn).toBe(before.drawn);
      expect(cache.stats.invalidated).toBe(before.invalidated);
      expect(view.mesh.material).toBe(material);
      expect(material.version).toBe(version);
    }
    expect(tintProgress).toEqual([-1, 0, 0.5, 1]);
    view.updateTile("0_0", { x0: 10, x1: 10, z0: 10, z1: 10 });
    expect((await cache.read(x, z)).valid).toBe(false);
    cache.render(renderer, camera);
    expect((await cache.read(x, z)).valid).toBe(true);
    view.mesh.position.x += 128;
    cache.plan(camera);
    expect((await cache.read(x, z)).valid).toBe(false);
    expect(renderer.getRenderTarget()).toBe(previous);
    expect(renderer.getActiveCubeFace()).toBe(2);
    expect(renderer.getActiveMipmapLevel()).toBe(1);
    expect(renderer.getMRT()).toBe(outputs);
    expect(renderer.autoClear).toBe(false);
    expect(renderer.autoClearColor).toBe(false);
    view.dispose();
    expect(cache.stats.bytesAllocated).toBe(0);
    expect(cache.available).toBe(false);
    cache.dispose();
    previous.dispose();
  });

  test("both consumer stages keep their bindings when the terrain atlas replaces the placeholders", () => {
    const { def, global, tiles } = terrain(1, 1);
    const cache = createTerrainSurfaceCache({ webgpu: true, resolution: 64 });
    const camera = new PerspectiveCamera();
    camera.position.set(def.origin[0] + 20, 8, def.origin[2] + 20);
    const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
    const scene = new Scene();
    const material = new NodeMaterial();
    material.fog = false;
    const sample = cache.sample(positionGeometry);
    material.vertexNode = vec4(positionGeometry.add(sample.normal.mul(sample.height).mul(sample.weight)), 1);
    material.fragmentNode = vec4(sample.albedo, sample.roughness.mul(sample.weight));
    const consumer = new Mesh(new PlaneGeometry(), material);
    const builder = buildSurfaceShader(renderer, consumer, camera, scene);
    const bindings = builder.getBindings().flatMap((group) => group.bindings).filter((binding) => binding.isSampledTexture);
    for (const shader of [builder.vertexShader, builder.fragmentShader]) {
      expect(shader).toContain("0.2126");
      expect(shader.match(/: texture_2d<f32>/g)).toHaveLength(2);
      expect(shader).toContain("textureLoad(");
      expect(shader).toContain("textureSampleLevel(");
      expect(shader).not.toContain("textureSample(");
    }
    expect(new Set(bindings.map((binding) => binding.texture)).size).toBe(2);
    expect(bindings.every((binding) => binding.texture.image.width === 1)).toBe(true);
    const version = material.version;
    def.layers[0]!.turf = { seed: 3, dry: 0.6, contrast: 0.2 };
    const view = new TerrainView({ def, global, tiles, layers, surfaceCache: cache });
    renderer.render = (scene) => {
      for (const mesh of (scene as Scene).children.filter((object) => object.visible) as Mesh[]) {
        const writer = buildSurfaceShader(renderer, mesh, camera, scene as Scene);
        expect(writer.fragmentShader).not.toContain("0.2126");
        expect(writer.fragmentShader.match(/@location\( [01] \) m[01]\s*:\s*vec4<f32>/g)).toHaveLength(2);
      }
    };
    cache.render(renderer, camera);
    expect(bindings.every((binding) => binding.update() && binding.texture.image.width === 128)).toBe(true);
    cache.setEnabled(false);
    expect(cache.available).toBe(false);
    cache.setEnabled(true);
    expect(cache.available).toBe(true);
    expect(material.version).toBe(version);
    // The atlas keeps its target (and its batches' pipelines) at the new size; nothing reads it until it is drawn.
    cache.setResolution(128);
    expect(cache.available).toBe(false);
    cache.render(renderer, camera);
    expect(cache.stats.lastFrameDrawn).toBe(16);
    expect(bindings.every((binding) => binding.update() && binding.texture.image.width === 256)).toBe(true);
    cache.setResolution(0);
    cache.render(renderer, camera);
    expect(cache.stats.bytesAllocated).toBe(0);
    expect(cache.stats.lastFrameDrawn).toBe(0);
    expect(bindings.every((binding) => binding.update() && binding.texture.image.width === 1)).toBe(true);
    view.dispose();
    cache.dispose();
    material.dispose();
    consumer.geometry.dispose();
  });

  test.each([1, .4])("wheel and terrain probe agree within a millimetre at snow coverage %s", (snowCoverage) => {
    const { def, tiles } = terrain(2, 1);
    def.layers[0] = { ...def.layers[0]!, weather: { snowAccept: .75 } };
    for (const tile of tiles.values()) {
      for (let z = 0; z < tile.size; z += 1) {
        for (let x = 0; x < tile.size; x += 1) {
          const offset = x + tile.x * def.tileQuads - def.tileQuads;
          // A bowl at world (-36, 0) in otherwise bare ground, west of the ramp.
          const dx = offset * def.spacing + 36, dz = def.origin[2] + z * def.spacing;
          const bowl = Math.min(0, .02 * (dx * dx + dz * dz) - 1);
          tile.heights[z * tile.size + x] = Math.max(0, Math.min(10, offset * 2)) + bowl;
        }
      }
    }
    const global = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles));
    const view = new TerrainView({ def, global, tiles, layers: layers.map((layer) => ({
      ...layer, weather: { wetting: 1, porosity: .5, snowAccept: .75, wetPhysicalMaterial: null },
    })) });
    const cover = { state: { snowCoverage, snowDepth: .4, wetness: 0, puddleFill: 0 },
      settings: WORLD_ENVIRONMENT_DEFAULTS.surface };
    view.setSurfaceCover(cover);
    const camera = new PerspectiveCamera();
    const [ox, oy, oz] = def.origin;
    camera.position.set(ox + 128, oy + 8, oz + 60);
    view.update(camera, [], false);
    const { surface, nodes } = view.visualSurface(true);
    const sampler = new TerrainSurfaceSampler(worldTerrainSurfaceSource({ def, tiles }, true)!, () => ({
      surface: cover.state, settings: cover.settings,
    }));
    if (snowCoverage < 1) {
      const rise = (x: number, y = 0) => {
        const drawn = terrainVisualSample(surface, nodes, x - ox, -oz)!.height - y;
        const contact = sampler.contactAt([x, oy + y, 0])!.terrain!.snowDepth;
        expect(Math.abs(contact - drawn)).toBeLessThan(.001);
        return contact;
      };
      expect(rise(-12)).toBe(0);
      expect(rise(-16)).toBeGreaterThan(.1);
      expect(rise(-36, -1)).toBeGreaterThan(.1);
      view.dispose();
      return;
    }
    const depths = [120, 126.5, 128, 129.5, 134, 141].map((x) => {
      const z = 60;
      const node = nodes.find((entry) => entry.tile?.x === (x < 128 ? 0 : 1)
        && x >= entry.x0 && x <= entry.x0 + entry.size && z >= entry.z0 && z <= entry.z0 + entry.size)!;
      const y = terrainShaderHeight(surface, node, x, z);
      const drawnDepth = surface.snowOffset!(node, x, y, z);
      const contact = sampler.contactAt([ox + x, oy + y, oz + z])!;
      expect(Math.abs(contact.terrain!.snowDepth - drawnDepth)).toBeLessThan(.001);
      return drawnDepth;
    });
    expect(depths[0]).toBeCloseTo(terrainSnowDriftDepth(.4, ox + 120, oz + 60) * .75);
    expect(depths.some((depth) => depth > 0 && depth < .29)).toBe(true);
    view.dispose();
  });

  test.each(["straight", "curve", "junction"])("wheel depth matches the drawn triangles on a %s", kind => {
    const view = new TerrainView({ ...terrain(1, 1), layers });
    const top = .1, profiles = new SnowUseProfiles();
    const section = { lanes: 2, laneWidth: 3.5, half: 3.5, centre: 0, walks: [null, null] as const, path: false };
    const profile = profiles.add(section);
    const positions: number[] = [], uv: number[] = [], use: number[] = [], indices: number[] = [];
    const xy = (x: number, s: number) => kind === "curve"
      ? [24 - (24 - x) * Math.cos(s / 24), (24 - x) * Math.sin(s / 24)] as const : [x, s] as const;
    for (let s = -12; s <= 12; s++) {
      const i = positions.length / 3;
      for (const x of [-3.5, 3.5]) {
        const [wx, wz] = xy(x, s);
        positions.push(wx, 0, wz);
        uv.push(x, s + 12);
        use.push(1, .9);
      }
      if (s < 12) indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    }
    const tops = kind === "junction" ? snowJunction() : createRoadTops([{
      positions: Float32Array.from(positions), indices: Uint32Array.from(indices), uv: Float32Array.from(uv), use: Float32Array.from(use), profile,
    }], [0, top, 0], profiles.entries);
    view.setRoadTops(tops);
    view.setSurfaceRegions([createBrushRegion({ id: "bed", source: "generated", version: 1, priority: 1, x: 0, z: 0,
      radius: 20, falloff: 1, strength: 1, operation: "flatten", geometrySpacing: .25, height: 0 })]);
    const camera = new PerspectiveCamera();
    camera.position.set(0, 3, 0);
    const cover = { state: { snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface };
    view.setSurfaceCover(cover);
    for (let i = 0; i < 2000 && !view.snowTracksReady; i++) view.update(camera, [], false);
    expect(view.snowTracksReady).toBe(true);
    const { surface, nodes } = view.visualSurface(true);
    const sampler = createRoadSurfaceSampler({ material: "gravel", wet: null, softDepth: 0 },
      () => ({ surface: cover.state, settings: cover.settings }), () => view.roadSnow);
    const hit = { ...emptySnowUse(), strip: false };
    let main = 0, elsewhere = 0, deepest = 0, count = 0;
    const compare = (x: number, z: number, rut: boolean) => {
      const y = tops.topAt(x, z, hit);
      assert.ok(y != null && !hit.strip);
      const depth = sampler.contactAt([x, y, z])!.terrain!.snowDepth;
      const drawn = terrainVisualSample(surface, nodes, x + 64, z + 64)!.height - y;
      const error = Math.abs(depth - drawn);
      if (rut) {
        main = Math.max(main, error);
        deepest = Math.max(deepest, depth);
        count++;
      } else elsewhere = Math.max(elsewhere, error);
    };
    const roadProfile = tops.profiles[1]!;
    for (let i = -40; i <= 40; i++) {
      const pos = (a: number) => kind === "junction" ? [i * .193, -a] as const : xy(a, i * .193);
      for (const lane of [0, 1]) for (const line of wheelLines(roadProfile, lane)) {
        const [x, z] = pos(line);
        compare(x, z, true);
      }
      for (let j = -28; j <= 28; j++) {
        const [x, z] = pos(roadProfile.half * j / 30);
        compare(x, z, false);
      }
    }
    if (kind === "junction") {
      expect(view.roadSnow!.tracks!.tiles).toHaveLength(1);
      const turns = snowTurns(tops.mouths[0]!, tops.mouths).filter(t => !t.light);
      expect(turns.length).toBeGreaterThan(0);
      for (const turn of turns) turn.points.forEach(([x, z], i) => {
        const [nx, nz] = turnNormal(turn, i);
        for (const d of [-turn.start.gauge, turn.start.gauge]) compare(x + nx * d, z + nz * d, true);
      });
    }
    expect(main).toBeLessThanOrEqual(.02);
    // A turning tyre passes within 40 cm of the kerb, where the snow already rises.
    expect(deepest).toBeLessThan(kind === "junction" ? .15 : .09);
    if (kind === "straight") {
      const map = view.roadSnow!.tracks;
      const beforeSnowfall = sampler.contactAt([1, top, 0])!.terrain!.snowDepth;
      for (const [freshSnow, snowThaw] of [[1, 0], [0, .6]] as const) {
        Object.assign(cover.state, { freshSnow, snowThaw });
        view.setSurfaceCover(cover);
        view.update(camera, [], false);
        expect(view.roadSnow!.tracks).toBe(map);
        const visual = view.visualSurface(true);
        const depth = sampler.contactAt([1, top, 0])!.terrain!.snowDepth;
        const drawn = terrainVisualSample(visual.surface, visual.nodes, 65, 64)!.height - top;
        expect(Math.abs(depth - Math.max(0, drawn))).toBeLessThan(.02);
        if (snowThaw) expect(drawn).toBeCloseTo(.015, 3);
        else expect(depth).toBe(beforeSnowfall);
      }
    }
    view.dispose();
  }, 15000);

  test("at a grid vertex snow starts on the road and even a deep rut leaves snow above it", () => {
    const source = terrain(1, 1), tracks = new TerrainTracks();
    const view = new TerrainView({ ...source, tracks, trackSnow: true, layers: layers.map(layer => ({
      ...layer, weather: { wetting: 1, porosity: .5, snowAccept: 0, wetPhysicalMaterial: null },
    })) });
    const camera = new PerspectiveCamera();
    camera.position.set(0, 4, 0);
    const top = .625;
    const make = () => createRoadTops([{
      positions: new Float32Array([-4, 0, -4, -4, 0, 8, 8, 0, -4]), indices: new Uint32Array([0, 1, 2]),
    }], [0, top, 0]);
    const cover = { state: { snowCoverage: 1, snowDepth: .1, wetness: 0, puddleFill: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface };
    const road = createRoadSurfaceSampler({ material: "gravel", wet: null, softDepth: 0 },
      () => ({ surface: cover.state, settings: cover.settings }), () => view.roadSnow);
    const depth = () => road.contactAt([0, top, 0])!.terrain!.snowDepth;
    const draw = () => {
      view.update(camera, [], false);
      const { surface, nodes } = view.visualSurface(true);
      return terrainVisualSample(surface, nodes, 64, 64)!.height;
    };
    view.setRoadTops(make());
    view.setSurfaceCover(cover);
    assert.equal(draw(), 0);
    assert.equal(depth(), 0);
    view.setSurfaceRegions([createBrushRegion({ id: "bed", source: "generated", version: 1, priority: 1, x: 0, z: 0,
      radius: 4, falloff: 1, strength: 1, operation: "flatten", geometrySpacing: .25, height: .5 })]);
    const material = view.mesh.material;
    const drawn = draw();
    assert.equal(depth(), .1);
    assert.ok(Math.abs(drawn - top - depth()) < .001);
    const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
    const shader = buildSurfaceShader(renderer, view.mesh, camera, new Scene());
    assert.match(shader.vertexShader, /vTerrainSnowRise/);
    view.setRoadTops(make());
    assert.equal(view.mesh.material, material);
    cover.state.snowCoverage = .8;
    view.setSurfaceCover(cover);
    const partial = draw();
    assert.ok(depth() > .03 && depth() < .1);
    assert.ok(Math.abs(partial - top - depth()) < .001);
    assert.equal(view.mesh.material, material);
    const options = { windowSize: 8, cellSize: .125 };
    const snow = new DeformationField(options);
    snow.stampDisc([0, 0], 1, .3);
    tracks.texels.attach(new DeformationField(options), null, snow);
    tracks.snowCover.value = .1;
    const rut = draw();
    assert.ok(rut > top && rut < partial);
    view.setSurfaceCover(null);
    assert.equal(draw(), .5);
    view.dispose();
    tracks.dispose();
  });

  test("snow placement follows the water raster between texel centres, including with caustics off", async () => {
    const { def, tiles, global } = terrain(1, 1);
    const view = new TerrainView({ def, tiles, global, layers });
    const [ox, , oz] = def.origin;
    const pool = new WaterDataPool();
    const water = await prepareLocalWaterEffect([ox, oz, ox + 2, oz + 2], 1,
      (x) => x < ox + 1 ? null : { depth: 0.3 }, false, new CooperativeWork(), pool);
    view.setSurfaceCover({ state: { snowCoverage: 1, snowDepth: 0.4, wetness: 0, puddleFill: 0 },
      settings: WORLD_ENVIRONMENT_DEFAULTS.surface });
    const read = (x: number) => {
      const { surface, nodes } = view.visualSurface(true);
      return surface.snowOffset!(nodes[0]!, x, 0, 1);
    };
    const bare = [0.5, 1, 1.5, 3].map(read);
    expect(bare.every((rise) => rise > 0)).toBe(true);
    view.setWaterLighting([water], () => vec4(0), () => null);
    expect(read(0.5)).toBeCloseTo(bare[0]!);
    expect(read(1)).toBeCloseTo(bare[1]! / 2);
    expect(read(1.5)).toBe(0);
    expect(read(3)).toBeCloseTo(bare[3]!);
    view.setWaterLighting([], () => vec4(0), () => null);
    expect(read(1.5)).toBeCloseTo(bare[2]!);
    water.dispose();
    pool.dispose();
    view.dispose();
  });

  test("WES cover never writes heights, paint or physical layers, nor rebuilds the shader or the G8 probe", () => {
    const { def, tiles, global } = terrain(1, 1);
    const authored = structuredClone({ def, tiles });
    const view = new TerrainView({ def, global, tiles, layers });
    const geometry = view.mesh.geometry;
    const material = view.mesh.material;
    const graph = [material.colorNode, material.roughnessNode, material.normalNode, material.positionNode, material.maskNode];
    const probe = view.heightProbe();
    const version = material.version;
    for (const [snowCoverage, wetness] of [[1, 0], [0, 1], [.5, .7], [0, 0]]) {
      view.setSurfaceCover({ state: { snowCoverage: snowCoverage!, wetness: wetness!, puddleFill: 0, snowDepth: .2 },
        settings: { ...WORLD_ENVIRONMENT_DEFAULTS.surface, snowSpread: snowCoverage! } });
    }
    view.setSurfaceCover(null);
    expect(view.mesh.geometry).toBe(geometry);
    expect(view.mesh.material).toBe(material);
    expect(material.version).toBe(version);
    expect([material.colorNode, material.roughnessNode, material.normalNode, material.positionNode, material.maskNode]).toEqual(graph);
    expect(view.heightProbe()).toBe(probe);
    expect({ def, tiles }).toEqual(authored);
    view.dispose();
  });

  test("raised snow refines nearby terrain and restores the original selection after melting", () => {
    const { def, tiles, global } = terrain(4, 4);
    const view = new TerrainView({ def, global, tiles, layers });
    const camera = new PerspectiveCamera();
    camera.position.set(def.origin[0] + 220, 4, def.origin[2] + 220);
    const select = () => {
      view.update(camera, [], false);
      return view.visualSurface().nodes;
    };
    const dry = select();
    const setDepth = (snowDepth: number) => view.setSurfaceCover({
      state: { snowCoverage: .4, snowDepth, wetness: 0, puddleFill: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface,
    });
    setDepth(0.4);
    const raised = select();
    const leaf = 32 * def.spacing;
    expect(Math.min(...dry.map((node) => node.size))).toBe(leaf);
    expect(Math.min(...raised.map((node) => node.size))).toBe(leaf / 4);
    view.setTrackDetailLevels(1);
    expect(Math.min(...select().map((node) => node.size))).toBe(leaf / 2);
    view.setTrackDetailLevels(2);
    const distant = dry.filter((node) => node.x0 >= 384);
    expect(distant.length).toBeGreaterThan(0);
    expect(raised.filter((node) => node.x0 >= 384)).toEqual(distant);
    camera.position.y = 40;
    expect(Math.min(...select().map((node) => node.size))).toBe(leaf);
    camera.position.y = 4;
    setDepth(0);
    expect(select()).toEqual(dry);
    view.dispose();
  });

  test("culls by the camera's side planes; a shadow caster aimed behind it keeps the nodes it shades from", () => {
    const { def, tiles, global } = terrain(8, 8);
    const view = new TerrainView({ def, global, tiles, layers });
    const camera = middleCamera(def);
    view.update(camera, [], false);
    const unculled = view.selection.nodes;
    view.update(camera, []);
    const culled = view.selection.nodes;
    expect(culled).toBeGreaterThan(0);
    expect(culled).toBeLessThan(unculled);

    // A light behind the camera, its orthographic shadow box over the -X half.
    const scene = new Scene();
    const light = new DirectionalLight();
    light.castShadow = true;
    light.position.set(def.origin[0] + 256, 400, def.origin[2] + 512);
    light.target.position.set(def.origin[0] + 256, 0, def.origin[2] + 512);
    Object.assign(light.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 1, far: 1000 });
    light.shadow.camera.updateProjectionMatrix();
    scene.add(light, light.target);
    const casters = terrainShadowCasters(scene);
    expect(casters).toEqual([light]);
    view.update(camera, casters);
    expect(view.selection.nodes).toBeGreaterThan(culled);
    // A terrain that casts no shadow ignores the casters.
    view.mesh.castShadow = false;
    view.update(camera, casters);
    expect(view.selection.nodes).toBe(culled);
    view.dispose();
  });

  test("quality hooks: self shadow toggles casting and the shadow cull; far tiling rebuilds the material once", () => {
    const { def, tiles, global } = terrain(4, 4);
    const view = new TerrainView({ def, global, tiles, layers, selfShadow: false, farTiling: true });
    expect(view.mesh.castShadow).toBe(false);
    view.setSelfShadow(true);
    expect(view.mesh.castShadow).toBe(true);
    const first = view.mesh.material;
    let disposed = 0;
    first.addEventListener("dispose", () => (disposed += 1));
    view.setFarTiling(true);
    expect(view.mesh.material).toBe(first);
    view.setFarTiling(false);
    expect(view.mesh.material).not.toBe(first);
    expect(disposed).toBe(1);
    view.dispose();
  });

  test("a sun with cascades casts through its cascade lights, not its own shadow camera", () => {
    const scene = new Scene();
    const sun = new DirectionalLight();
    sun.castShadow = true;
    (sun.shadow as unknown as { shadowNode: unknown }).shadowNode = { lights: [] };
    const cascade = new Group() as unknown as Record<string, unknown>;
    Object.assign(cascade, { castShadow: true, target: new Group(), shadow: new DirectionalLight().shadow });
    scene.add(sun, cascade as unknown as Group);
    expect(terrainShadowCasters(scene)).toEqual([cascade]);
    sun.visible = false;
    expect(terrainShadowCasters(scene)).toEqual([cascade]);
  });

  test("residency: the nearest loaded tiles take slots, at most four uploads a frame, and a tile that leaves is refreshed", () => {
    const { def, tiles, global } = terrain(8, 8);
    const live = new Map<string, TerrainTileData>();
    const view = new TerrainView({ def, global, tiles: live, layers });
    const camera = middleCamera(def);
    view.update(camera, []);
    expect([view.residentTileCount, view.pendingUploads]).toEqual([0, 0]);
    for (const key of ["3_3", "4_3", "3_4", "4_4", "2_3", "5_4"]) {
      live.set(key, tiles.get(key)!);
      view.refreshTile(key);
    }
    view.update(camera, []);
    expect([view.residentTileCount, view.pendingUploads]).toEqual([4, 2]);
    view.update(camera, []);
    expect([view.residentTileCount, view.pendingUploads]).toEqual([6, 0]);
    expect(view.selection.slotNodes).toBeGreaterThan(0);
    live.delete("4_4");
    view.refreshTile("4_4");
    view.update(camera, []);
    expect(view.residentTileCount).toBe(5);
    view.dispose();
  });

  test("tiles leaving in one frame leave their neighbours' seam normals as a fresh upload of the rest has them", () => {
    const { def, tiles, global } = terrain(8, 8);
    for (const tile of tiles.values()) {
      for (let z = 0; z < tile.size; z += 1) {
        for (let x = 0; x < tile.size; x += 1) {
          const wx = tile.x * def.tileQuads + x, wz = tile.z * def.tileQuads + z;
          tile.heights[z * tile.size + x] = 4 * Math.sin(wx * 0.07) + 3 * Math.cos(wz * 0.11);
        }
      }
    }
    type Inside = { normals: Uint16Array; tileTexels: number; pool: { slotOf(key: string): number | undefined } };
    const normalsOf = (view: TerrainView, key: string) => {
      const inside = view as unknown as Inside;
      const slot = inside.pool.slotOf(key)!;
      return [...inside.normals.subarray(slot * inside.tileTexels * 2, (slot + 1) * inside.tileTexels * 2)];
    };
    const settle = (view: TerrainView, camera: PerspectiveCamera) => {
      for (let i = 0; i < 4; i += 1) view.update(camera, []);
    };
    const camera = middleCamera(def);
    const live = new Map<string, TerrainTileData>();
    const view = new TerrainView({ def, global, tiles: live, layers });
    for (const key of ["3_3", "4_3", "5_3", "3_4", "4_4", "5_4"]) {
      live.set(key, tiles.get(key)!);
      view.refreshTile(key);
    }
    settle(view, camera);
    for (const key of ["4_3", "5_3", "5_4"]) {
      live.delete(key);
      view.refreshTile(key);
    }
    settle(view, camera);
    const rest = ["3_3", "3_4", "4_4"];
    const fresh = new TerrainView({ def, global, tiles: new Map(rest.map((key) => [key, tiles.get(key)!])), layers });
    for (const key of rest) fresh.refreshTile(key);
    settle(fresh, camera);
    for (const key of rest) expect(normalsOf(view, key), key).toEqual(normalsOf(fresh, key));
    view.dispose();
    fresh.dispose();
  });

  test("Forge's hole filling: a hole takes its valid neighbours' mean, spreading inward; nothing valid takes the fallback", () => {
    const heights = Float32Array.from([1, NaN, 3, NaN, NaN, NaN, 5, NaN, 7]);
    expect([...fillTerrainHoles(heights, 3, 3, 0)]).toEqual([1, 2, 3, 3, 4, 5, 5, 6, 7]);
    expect([...fillTerrainHoles(Float32Array.from([NaN, NaN]), 2, 1, -2)]).toEqual([-2, -2]);
  });
});

/** The drawn nodes, read back from the patch's instance attributes. */
function drawnNodes(view: TerrainView) {
  const geometry = view.mesh.geometry;
  const a = geometry.getAttribute("terrainNodeA");
  const b = geometry.getAttribute("terrainNodeB");
  return Array.from({ length: geometry.instanceCount }, (_, i) => ({ x0: a.getX(i), z0: a.getY(i), size: a.getZ(i), slot: a.getW(i), tileX: b.getX(i), tileZ: b.getY(i) }));
}

function random(seed: number): () => number {
  let state = seed;
  return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 0x100000000);
}

/** Forge's world fixture: heights from one function of global vertex coordinates, one tile left out. */
function hillyWorld(tilesX: number, tilesZ: number, q: number, spacing: number, hole: string | null) {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "World", tileQuads: q, spacing, tilesX, tilesZ,
    origin: [-10, 2, 5], heightMin: -100, heightMax: 100, collision: true,
    layers: Array.from({ length: 4 }, (_, i) => ({ id: `l${i}`, name: `Layer ${i}`, color: "#ffffff" })), tiles: [],
  };
  const tiles = new Map<string, TerrainTileData>();
  const size = q + 1;
  for (let tz = 0; tz < tilesZ; tz += 1) {
    for (let tx = 0; tx < tilesX; tx += 1) {
      const key = tileKey(tx, tz);
      if (key === hole) continue;
      const heights = new Float32Array(size * size);
      const weights = new Uint8Array(size * size * 4);
      for (let z = 0; z < size; z += 1) {
        for (let x = 0; x < size; x += 1) {
          const gx = tx * q + x;
          const gz = tz * q + z;
          heights[z * size + x] = Math.fround(5 * Math.sin(gx * 0.09) * Math.cos(gz * 0.05) + 0.02 * gx - 0.01 * gz);
          weights.set([gx % 256, gz % 256, (gx + gz) % 256, 7], (z * size + x) * 4);
        }
      }
      tiles.set(key, { x: tx, z: tz, size, heights, layerCount: 4, weights });
      def.tiles.push({ key, minHeight: Math.min(...heights), maxHeight: Math.max(...heights) });
    }
  }
  return { def, tiles };
}

function cameraAt(x: number, y: number, z: number, target?: readonly [number, number, number]): PerspectiveCamera {
  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 5000);
  camera.position.set(x, y, z);
  if (target) camera.lookAt(target[0], target[1], target[2]);
  camera.updateMatrixWorld();
  return camera;
}

// Rewritten from Forge WebGL @ forge-webgl-final (04b5fb23), R checks of
// terrainWorldRenderer.test / terrainRenderer.test / terrainRender.test (plan
// phase 5a step 4): the global map and the quadtree coverage, on TerrainView.
describe("terrain view: global map and coverage", () => {
  test("decoded global attributes produce identical textures and selection with a missing tile", () => {
    const { def, tiles } = hillyWorld(3, 2, 64, 1.5, tileKey(2, 1));
    const expected = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles));
    const decoded = validateTerrainGlobalMap(def, encodeTerrainGlobalMap(def, expected));
    expect(decoded).toEqual(expected);
    expect(decoded.map.heights.some(Number.isNaN)).toBe(true);
    const computed = new TerrainView({ def, global: expected, tiles, layers });
    const fromFile = new TerrainView({ def, global: decoded, tiles, layers });
    const textures = (view: TerrainView) => (view as unknown as { farTextures: { textures: readonly DataTexture[] } }).farTextures.textures;
    // Precomputed attributes are used directly.
    expect(textures(fromFile)[2]!.image.data).toBe(decoded.weights);
    for (let i = 0; i < 3; i += 1) expect(textures(fromFile)[i]!.image).toEqual(textures(computed)[i]!.image);
    const camera = cameraAt(300, 200, 200, [0, 0, 0]);
    computed.update(camera, []);
    fromFile.update(camera, []);
    expect(drawnNodes(fromFile)).toEqual(drawnNodes(computed));
    computed.dispose();
    fromFile.dispose();
  });

  test("selected nodes tile the authored grid once from any camera; on the surface level 0 is one patch", () => {
    for (const [tilesX, tilesZ, q] of [[1, 1, 256], [3, 2, 64]] as const) {
      const { def, tiles } = hillyWorld(tilesX, tilesZ, q, 1.5, null);
      const view = new TerrainView({ def, global: buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles)), tiles, layers });
      const extentX = tilesX * q * 1.5;
      const extentZ = tilesZ * q * 1.5;
      const next = random(5);
      for (let round = 0; round < 25; round += 1) {
        // The view cull keeps a subset; unculled, the same camera's LOD covers it all.
        view.update(cameraAt(def.origin[0] + (next() - 0.5) * extentX * 3, next() * 300, def.origin[2] + (next() - 0.5) * extentZ * 3), [], false);
        const rects = drawnNodes(view).map(({ x0, z0, size }) => [x0, z0, Math.min(x0 + size, extentX), Math.min(z0 + size, extentZ)] as const);
        let area = 0;
        for (const [x0, z0, x1, z1] of rects) {
          expect(x1 > x0 && z1 > z0, "nodes start inside the authored grid").toBe(true);
          area += (x1 - x0) * (z1 - z0);
        }
        expect(Math.abs(area - extentX * extentZ)).toBeLessThan(1e-6 * extentX * extentZ);
        const samples = random(3);
        for (let probe = 0; probe < 200; probe += 1) {
          const px = samples() * extentX;
          const pz = samples() * extentZ;
          const covering = rects.filter(([x0, z0, x1, z1]) => px >= x0 && px < x1 && pz >= z0 && pz < z1).length;
          expect(covering, `point ${px},${pz}`).toBe(1);
        }
      }
      view.update(cameraAt(def.origin[0] + 3, def.origin[1] + 10, def.origin[2] + 5, [def.origin[0] + extentX / 2, 0, def.origin[2] + extentZ / 2]), []);
      expect(Math.min(...drawnNodes(view).map((node) => node.size))).toBe(32 * 1.5);
      view.dispose();
    }
  });

  test("selected nodes cover every tile once and never a missing tile at full resolution", () => {
    const q = 64;
    const spacing = 1.5;
    const { def, tiles } = hillyWorld(3, 2, q, spacing, tileKey(2, 1));
    const view = new TerrainView({ def, global: buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles)), tiles, layers });
    const width = 3 * q * spacing;
    const depth = 2 * q * spacing;
    const inHole = (x: number, z: number) => Math.floor(x / (q * spacing)) === 2 && Math.floor(z / (q * spacing)) === 1;
    const next = random(9);
    for (let round = 0; round < 30; round += 1) {
      view.update(cameraAt(def.origin[0] + (next() - 0.25) * width * 1.5, def.origin[1] + next() * 200, def.origin[2] + (next() - 0.25) * depth * 1.5), [], false);
      const list = drawnNodes(view);
      for (let probe = 0; probe < 150; probe += 1) {
        const px = next() * width;
        const pz = next() * depth;
        const covering = list.filter((node) => px >= node.x0 && px < node.x0 + node.size && pz >= node.z0 && pz < node.z0 + node.size);
        if (inHole(px, pz)) {
          expect(covering.length <= 1 && covering.every((node) => node.slot < 0), "a hole is only ever drawn (and discarded) from the global map").toBe(true);
          continue;
        }
        expect(covering.length, `point ${px},${pz}`).toBe(1);
      }
    }
    view.dispose();
  });

  test("LOD: a 2×3 tile extent tiles the footprint with track-detail refinement; a frustum past it selects nothing", () => {
    const def: WorldTerrainDef = {
      schema: 1, type: "worldTerrain", name: "Render", tileQuads: 32, spacing: 1, tilesX: 2, tilesZ: 3,
      origin: [0, 0, 0], heightMin: -64, heightMax: 64, collision: true,
      layers: [{ id: "l0", name: "L0", color: "#808080" }, { id: "l1", name: "L1", color: "#808080" }], tiles: [],
    };
    const tiles = new Map<string, TerrainTileData>();
    for (let z = 0; z < 3; z += 1) for (let x = 0; x < 2; x += 1) {
      tiles.set(tileKey(x, z), createFlatTerrainTile(def, x, z));
      def.tiles.push({ key: tileKey(x, z), minHeight: 0, maxHeight: 0 });
    }
    const source = worldTerrainRenderSource(def, tiles);
    const bounds = new TerrainWorldHeightBounds(source);
    const selector = new TerrainLodSelector(terrainSourceQueryDef(source), (l, x, z) => bounds.node(l, x, z), { extent: source.extent });
    expect([selector.extentX, selector.extentZ]).toEqual([64, 96]);
    for (const camera of [[0, 10, 0], [-200, 50, 300], [31, 2, 47]] as const) {
      for (const detail of [null, { minX: 0, minZ: 0, maxX: 64, maxZ: 96, levels: 2 }]) {
        const nodes = selector.select(camera, undefined, detail);
        let area = 0;
        for (const { box } of nodes) {
          expect(box.minX >= 0 && box.maxX <= 64 && box.minZ >= 0 && box.maxZ <= 96).toBe(true);
          expect(box.maxX > box.minX && box.maxZ > box.minZ).toBe(true);
          area += (box.maxX - box.minX) * (box.maxZ - box.minZ);
        }
        expect(area).toBe(64 * 96);
        if (detail && camera[0] === 0) expect(nodes.some((node) => node.level < 0)).toBe(true);
      }
    }
    for (const extent of [[0, 10], [NaN, 10], [Infinity, 10]] as const) {
      expect(() => new TerrainLodSelector(terrainSourceQueryDef(source), () => ({ min: 0, max: 0 }), { extent })).toThrow(/extent/);
    }
    const camera = new PerspectiveCamera(90, 1, 0.1, 5000);
    camera.position.set(32, 1, 300);
    camera.lookAt(32, 1, 5000);
    camera.updateMatrixWorld(true);
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const visible = (box: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }) =>
      frustum.intersectsBox(new Box3(new Vector3(box.minX, box.minY, box.minZ), new Vector3(box.maxX, box.maxY, box.maxZ)));
    expect(selector.select([32, 1, 300], visible)).toHaveLength(0);
  });
});

// G8 (plan phase 5a step 5): what the view hands to the CPU twin and the GPU readback.
describe("terrain view: G8 hooks", () => {
  test("visualSurface is the drawn selection; near the camera the twin reads the tile's own surface", () => {
    const { def, tiles } = hillyWorld(3, 2, 64, 1.5, null);
    const view = new TerrainView({ def, global: buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles)), tiles, layers });
    view.update(cameraAt(def.origin[0] + 100, def.origin[1] + 8, def.origin[2] + 60, [def.origin[0] + 200, 0, def.origin[2] + 60]), [], false);
    const { surface, nodes } = view.visualSurface();
    expect(nodes.map(({ x0, z0, size }) => [x0, z0, size])).toEqual(drawnNodes(view).map(({ x0, z0, size }) => [x0, z0, size]));
    expect(surface.camera).toEqual([100, 8, 60]);
    const query = { tileQuads: def.tileQuads, spacing: def.spacing, tilesX: def.tilesX, tilesZ: def.tilesZ, origin: [0, 0, 0] as [number, number, number] };
    for (const [x, z] of [[100.3, 60.2], [97.9, 55.1], [110.6, 63.7]] as const) {
      const sample = terrainVisualSample(surface, nodes, x, z)!;
      expect(sample.morph).toBe(0);
      expect(sample.node.tile).not.toBeNull();
      expect(sample.height).toBeCloseTo(terrainHeightAt(query, surface.tiles, x, z)!, 4);
    }
    view.dispose();
  });

  test("the height probe is built once per material and goes with it", () => {
    const { def, tiles } = hillyWorld(1, 1, 64, 1.5, null);
    const view = new TerrainView({ def, global: buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles)), tiles, layers });
    const probe = view.heightProbe();
    expect(view.heightProbe()).toBe(probe);
    let disposed = 0;
    probe.addEventListener("dispose", () => (disposed += 1));
    view.setFarTiling(false);
    expect(disposed).toBe(1);
    expect(view.heightProbe()).not.toBe(probe);
    view.dispose();
  });
});
