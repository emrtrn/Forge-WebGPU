// The terrain material's layer textures and bindings (plan phase 5a step 3).
// Rewrites Forge's "the paint layers share one array sampler, as the cascade
// budget counts" (terrainRender.test.ts, R): there the GLSL's sampler lines
// were counted, here the textures the fragment nodes read.
import { describe, expect, test } from "vitest";
import assert from "node:assert/strict";
import { BufferAttribute, DataArrayTexture, DataTexture, Mesh, PerspectiveCamera, PlaneGeometry, Scene, Texture, Vector3, WebGPURenderer, type MeshStandardNodeMaterial, type Node } from "three/webgpu";
import { diffuseColor, vec3, vec4 } from "three/tsl";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import type { TerrainLayerDetail } from "../resources/surfaceMaterials.ts";
import { createTerrainLayerTextures, createTerrainMaterial, type TerrainLayerTextures, type TerrainMaterialInput } from "./terrain.ts";
import { createTerrainSurfaceSampler, emptyTerrainSurfaceSample } from "./terrainSurfaceSample.ts";
import { createTerrainSeason } from "./terrainSeason.ts";
import { parseTerrainSurfaceShading } from "./terrainSurfaceShading.ts";
import { TerrainTracks } from "./terrainTracks.ts";
import { TerrainRegional } from "./terrainRegional.ts";
import { ROAD_FRAME, ROAD_SHAPE } from "./farSnowRoad.ts";
import { roadSnowBindings } from "./roadSnowFilm.ts";
import { createSurfaceWeather } from "./surfaceWeather.ts";
import { SnowTrackOwner } from "../sync/snowTrackOwner.ts";

function rgba(width: number, height: number, fill: readonly number[]): DataTexture {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(fill, i * 4);
  const texture = new DataTexture(data, width, height);
  texture.needsUpdate = true;
  return texture;
}

function layer(overrides: Partial<TerrainLayerInput> = {}): TerrainLayerInput {
  return { color: "#808080", texture: null, scale: [0.1, 0.1], roughness: 0.8, flipY: false, normalTexture: null, roughnessTexture: null, detail: null, ...overrides };
}

const detail = (normalTexture: Texture, atlasSize: 1 | 2): TerrainLayerDetail => ({
  normalTexture, atlasSize, uvTiling: [1, 1], strength: 0.65, coverage: 0.55, baseNormalStrength: 1, patchSize: 6, direction: 0, directionVariation: 12, seed: 1, roughness: 0.4,
});

/** The fragment WGSL, its `main` flow only, and every texture bound to it. No driver compiles it here. */
function fragment(material: MeshStandardNodeMaterial, geometry = new PlaneGeometry()): { main: string; textures: Set<Texture> } {
  // No light reads the normal here.
  material.outputNode = vec4(vec3(material.normalNode as Node<"vec3">).add(vec3((material.colorNode ?? diffuseColor.rgb) as Node<"vec3">)).mul(material.roughnessNode as Node<"float">), 1);
  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): {
      camera: PerspectiveCamera; scene: Scene; fragmentShader: string; build(): void;
      bindings: { fragment: Record<string, { isSampledTexture?: boolean; texture: Texture }[]> };
    };
  };
  backend.capabilities.getUniformBufferLimit = () => 65536;
  const builder = backend.createNodeBuilder(new Mesh(geometry, material), renderer);
  builder.camera = new PerspectiveCamera();
  builder.scene = new Scene();
  builder.build();
  const textures = new Set(Object.values(builder.bindings.fragment).flat().filter((one) => one.isSampledTexture).map((one) => one.texture));
  return { main: builder.fragmentShader.slice(builder.fragmentShader.indexOf("fn main(")), textures };
}

function material(layers: readonly TerrainLayerInput[], layerTextures: TerrainLayerTextures, farTiling = true, tracks?: TerrainTracks, trackSnow = false,
  surfaceShading?: TerrainMaterialInput["surfaceShading"], roadLayer?: number, steepProjection = false, season?: TerrainMaterialInput["season"],
  snow?: Pick<TerrainMaterialInput, "regional" | "snowMaps" | "roadSnow">) {
  const slot = (format: number) => {
    const texture = new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 2), 4, 4, 2);
    texture.format = format as never;
    return texture;
  };
  const global = new DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
  const made = createTerrainMaterial({
    ...snow, heights: slot(0), normals: slot(0), weights: slot(0),
    globalHeights: global, globalNormals: global, globalWeights: slot(0),
    globalSize: [4, 4], globalSpacing: 8, origin: new Vector3(), spacing: 1, tileVertices: 4, extent: [3, 3], patchQuads: 32,
    layers, layerTextures, farTiling, steepProjection, trackSnow, ...(tracks ? { tracks } : {}), ...(season ? { season } : {}),
    ...(surfaceShading ? { surfaceShading } : {}), ...(roadLayer === undefined ? {} : { roadLayer }),
  });
  return { material: made.material };
}

describe("terrain material", () => {
  test("far road snow shares the atlas for lanes, junctions, thin cover and two dirt samples", () => {
    const maps = new SnowTrackOwner(1), world = createSurfaceWeather();
    const road = world.farSnowRoad(roadSnowBindings(maps.bindings, []));
    const geometry = new PlaneGeometry();
    for (const name of [ROAD_FRAME, ROAD_SHAPE]) geometry.setAttribute(name, new BufferAttribute(new Float32Array(16), 4));
    const shader = fragment(road.material, geometry);
    expect(shader.textures.has(maps.bindings.atlas.value)).toBe(true);
    expect(shader.main.match(/textureSampleGrad\(/g)).toHaveLength(5);
    expect(shader.main).not.toContain("textureSampleLevel(");
    expect(shader.main).toContain("discard");
    road.material.dispose();
    geometry.dispose();
    world.dispose();
    maps.dispose();
  });

  test("ploughed snow builds with one shared detail atlas", () => {
    const layers = [layer()], textures = createTerrainLayerTextures(layers);
    const regional = new TerrainRegional({ spacing: .25, range: 12, roads: true, sampleDelta: () => 0 });
    const maps = new SnowTrackOwner(1);
    const made = material(layers, textures, true, undefined, false, undefined, undefined, false, undefined,
      { regional, snowMaps: maps.bindings, roadSnow: true });
    const shader = fragment(made.material);
    expect(shader.textures.has(maps.bindings.atlas.value)).toBe(true);
    expect(shader.main).toContain("textureSampleGrad(");
    made.material.dispose();
    regional.dispose();
    maps.dispose();
    textures.dispose();
  });

  test("season uniforms blend only active layers and reset without a world environment", () => {
    const turf = { seed: 1, dry: 0.5, contrast: 0.2 };
    const season = createTerrainSeason([{ turf }, {}, { season: { dryColor: "#ff0000", dry: { spring: 1, summer: 0.2, autumn: 0, winter: 1 } } }]);
    expect(season.entries.map(e => e.index)).toEqual([0, 2]);
    season.update({ season: "winter", seasonFrom: "summer", seasonProgress: 0.5 });
    expect(season.entries[0]!.value.w).toBeCloseTo(0.4);
    expect(season.entries[1]!.value.x).toBeCloseTo(0.6);
    expect(season.mean.w).toBeCloseTo(0.5);
    season.update(null);
    expect(season.active.value).toBe(0);
    expect(season.mean.w).toBe(0);
  });

  test("classic and cached terrain dry once with no extra texture reads", () => {
    const turf = { seed: 2, dry: 0.6, contrast: 0.5 };
    const layers = [layer({ turf, texture: rgba(4, 4, [80, 120, 30, 255]) }), layer()];
    const textures = createTerrainLayerTextures(layers);
    const sampler = createTerrainSurfaceSampler();
    const season = createTerrainSeason([{ turf }, {}]);
    for (const mode of [undefined, { mode: "cache", sample: sampler.samplePaint }] as const) {
      const build = (profile?: typeof season) => fragment(material(layers, textures, true, undefined, false, mode, undefined, false, profile).material);
      const original = build(), seasonal = build(season);
      expect(seasonal.textures.size).toBe(original.textures.size);
      for (const call of ["textureSample", "textureSampleGrad", "textureSampleLevel", "textureLoad"]) {
        expect(seasonal.main.split(call + "(").length).toBeLessThanOrEqual(original.main.split(call + "(").length);
      }
      expect(seasonal.main.match(/textureSample\(/g)).toHaveLength(2);
      expect(seasonal.main.match(/0\.2126/g)).toHaveLength(1);
    }
    sampler.dispose();
    textures.dispose();
  });

  for (const shading of [{ mode: "cache", sample: emptyTerrainSurfaceSample }, { mode: "bound" }] as const) {
    test(`builds with ${shading.mode} surface shading`, () => {
      const layers = [layer({ texture: rgba(4, 4, [255, 0, 0, 255]), normalTexture: rgba(4, 4, [128, 128, 255, 255]) })];
      const textures = createTerrainLayerTextures(layers);
      const made = material(layers, textures, true, undefined, false, shading);
      assert.ok(made.material.colorNode && made.material.roughnessNode && made.material.normalNode);
      made.material.dispose();
      textures.dispose();
    });
  }

  test("unknown terrain surface shading selects classic", () => {
    assert.equal(parseTerrainSurfaceShading("unknown"), "classic");
  });

  test("layer textures: albedo slices in order, roughness packed where a map exists, normals then detail slices", () => {
    const layers = [
      layer({ texture: rgba(2, 2, [200, 10, 10, 255]) }),
      layer(),
      layer({ texture: rgba(2, 2, [10, 200, 10, 255]), roughnessTexture: rgba(2, 2, [0, 64, 0, 255]), normalTexture: rgba(2, 2, [128, 128, 255, 255]), heightTexture: rgba(2, 2, [73, 0, 0, 255]) }),
      layer({ roughnessTexture: rgba(1, 1, [0, 32, 0, 255]), color: "#102030", detail: detail(rgba(4, 4, [128, 128, 255, 255]), 2) }),
    ];
    const textures = createTerrainLayerTextures(layers);
    expect(textures.albedoIndex).toEqual([0, -1, 1, 2]);
    expect(textures.roughnessInAlpha).toEqual([false, false, true, true]);
    const albedo = textures.albedo!.image.data as Uint8Array;
    expect(albedo[1 * 16 + 3]).toBe(64);
    // No albedo: the base colour carries the packed roughness.
    expect([...albedo.subarray(2 * 16, 2 * 16 + 4)]).toEqual([0x10, 0x20, 0x30, 32]);
    expect(textures.normalIndex).toEqual([-1, -1, 0, -1]);
    expect(textures.heightInAlpha).toEqual([false, false, true, false]);
    expect([...((textures.normals!.image.data as Uint8Array).subarray(0, 4))]).toEqual([128, 128, 255, 73]);
    expect(textures.detailIndex).toEqual([-1, -1, -1, 1]);
    // One normal map and a 2 x 2 detail atlas: five slices.
    expect(textures.normals!.image.depth).toBe(5);
    textures.dispose();
  });

  test("the paint layers share one albedo and one normal array binding, whatever the layer count", () => {
    for (const count of [1, 5, 8]) {
      for (const textured of [false, true]) {
        const layers = Array.from({ length: count }, (_, i) =>
          layer(textured ? { texture: rgba(4, 4, [i * 30, 0, 0, 255]), normalTexture: rgba(4, 4, [128, 128, 255, 255]) } : { color: `#${(i + 1).toString(16).repeat(6)}` }),
        );
        const layerTextures = createTerrainLayerTextures(layers);
        const { textures } = fragment(material(layers, layerTextures).material);
        const own = [...textures].filter((texture) => texture === layerTextures.albedo || texture === layerTextures.normals);
        expect(own.length).toBe(textured ? 2 : 0);
        for (const one of layers) expect(textures.has(one.texture as Texture)).toBe(false);
        // Slot normals and weights, global normals (and its hole flag) and weights.
        expect(textures.size - own.length).toBeLessThanOrEqual(4);
        layerTextures.dispose();
      }
    }
  });

  test("far tiling is compiled in or out; holes are cut by the mask", () => {
    const layers = [layer({ texture: rgba(4, 4, [255, 0, 0, 255]) })];
    const layerTextures = createTerrainLayerTextures(layers);
    const reads = (farTiling: boolean): number => {
      const { material: m } = material(layers, layerTextures, farTiling);
      expect(m.maskNode).not.toBeNull();
      return fragment(m).main.match(/textureSampleGrad\(/g)?.length ?? 0;
    };
    // The far copy is a second read of the layer's slice.
    expect(reads(false)).toBeGreaterThan(0);
    expect(reads(true)).toBe(2 * reads(false));
    layerTextures.dispose();
  });

  test("steep ground reads every layer but the road through a second view, with the same bindings", () => {
    const maps = { texture: rgba(4, 4, [90, 90, 90, 255]), normalTexture: rgba(4, 4, [128, 128, 255, 255]) };
    const layers = [layer(maps), layer(maps)];
    const layerTextures = createTerrainLayerTextures(layers);
    const built = (steep: boolean, road?: number) => fragment(material(layers, layerTextures, false, undefined, false, undefined, road, steep).material);
    const reads = ({ main }: { main: string }): number => main.match(/textureSampleGrad\(/g)?.length ?? 0;
    const flat = built(false), steep = built(true);
    expect(reads(flat)).toBeGreaterThan(0);
    expect(reads(steep)).toBe(2 * reads(flat));
    expect(reads(built(true, 1)) - reads(built(false, 1))).toBe(reads(flat) / 2);
    expect(steep.textures.size).toBe(flat.textures.size);
    layerTextures.dispose();
  });

  test.each([false, true])("a layer is read only under its weight, with derivatives taken before the branch (steep projection %s)", (steep) => {
    const transition = { amount: 0.75, scale: 2, edgeIndex: 1, edgeWidth: 0.6 };
    const maps = { texture: rgba(4, 4, [90, 90, 90, 255]), normalTexture: rgba(4, 4, [128, 128, 255, 255]), heightTexture: rgba(4, 4, [73, 0, 0, 255]) };
    const layers = [layer({ ...maps, transition }), layer(maps), layer(maps)];
    const layerTextures = createTerrainLayerTextures(layers);
    const { main } = fragment(material(layers, layerTextures, true, undefined, false, undefined, 2, steep).material);
    const open: boolean[] = [], reads: boolean[] = [], derivatives: boolean[] = [];
    for (const line of main.split("\n").map((one) => one.trim())) {
      const varying = open.pop();
      if (varying !== undefined && !line.startsWith("}")) open.push(varying);
      if (line.includes("textureSampleGrad(")) reads.push(open.at(-1) === true);
      if (line.includes("dpdx(")) derivatives.push(open.includes(true));
      // Only a branch on a uniform takes every pixel the same way.
      if (line.endsWith("{")) open.push(line.startsWith("} else") ? varying === true : line.startsWith("if") && !line.includes("object."));
    }
    expect(reads.length).toBeGreaterThanOrEqual(9);
    expect(reads).not.toContain(false);
    expect(derivatives.length).toBeGreaterThan(0);
    expect(derivatives).not.toContain(true);
    // The road's normal is normalized before its weight cancels it: a zero one would be NaN there.
    expect(main).toContain("vec4<f32>( 0.5, 0.5, 1.0, 0.5 )");
    layerTextures.dispose();
  });

  test("runtime tracks are compiled into the lit pass for dry paint, wet paint or weather snow", () => {
    const mud = { tint: [0.035, 0.025, 0.015] as const, tintStrength: 0.85, wetness: 0.9 };
    const tracks = new TerrainTracks();
    const reads = (layers: readonly TerrainLayerInput[], withTracks: boolean, trackSnow = false): boolean => {
      const layerTextures = createTerrainLayerTextures(layers);
      const { textures } = fragment(material(layers, layerTextures, true, withTracks ? tracks : undefined, trackSnow).material);
      layerTextures.dispose();
      return [...textures].some((texture) => texture.name === "terrain-tracks");
    };
    expect(reads([layer(), layer({ tracks: mud })], true)).toBe(true);
    expect(reads([layer(), layer()], true)).toBe(false);
    expect(reads([layer({ wetTracks: mud })], true)).toBe(true);
    expect(reads([layer(), layer()], true, true)).toBe(true);
    expect(reads([layer({ tracks: mud })], false)).toBe(false);
    tracks.dispose();
  });
});
