import { expect, test } from "vitest";
import {
  CubeDepthTexture, DepthTexture, GreaterEqualCompare, LessEqualCompare, LinearFilter, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, PlaneGeometry, Scene, Texture, WebGPURenderer,
  type CubeTexture, type Node, type TextureComparisonFunction,
} from "three/webgpu";
import { cubeTexture, texture, uv, vec3 } from "three/tsl";
import { shareShadowSamplers } from "./sharedShadowSampler.ts";

interface Binding { isSampler?: boolean; isSampledTexture?: boolean; texture?: Texture }

function shadowMap(compare: TextureComparisonFunction): DepthTexture {
  const map = new DepthTexture(4, 4);
  map.compareFunction = compare;
  map.minFilter = map.magFilter = LinearFilter;
  return map;
}

/** The fragment WGSL of a material and its bindings, in layout order. No driver compiles it here. */
function build(color: Node<"float">): { wgsl: string; groups: Binding[][] } {
  const renderer = new WebGPURenderer({ canvas: { width: 1, height: 1 } as HTMLCanvasElement });
  renderer.hasFeature = () => false;
  renderer.hasCompatibility = () => true;
  Object.assign(renderer, { _bindings: { getSharedBindGroup: (group: unknown) => group } });
  shareShadowSamplers(renderer);
  const backend = renderer.backend as unknown as {
    capabilities: { getUniformBufferLimit(): number };
    utils: { getTextureSampleData(): object };
    createNodeBuilder(mesh: Mesh, renderer: WebGPURenderer): { camera: PerspectiveCamera; scene: Scene; fragmentShader: string; build(): void; getBindings(): { bindings: Binding[] }[] };
  };
  backend.capabilities.getUniformBufferLimit = () => 65536;
  // Asks the current render context, which there is none of.
  backend.utils.getTextureSampleData = () => ({ samples: 1, primarySamples: 1, isMSAA: false });
  const material = new MeshBasicNodeMaterial();
  material.colorNode = vec3(color);
  const builder = backend.createNodeBuilder(new Mesh(new PlaneGeometry(), material), renderer);
  builder.camera = new PerspectiveCamera();
  builder.scene = new Scene();
  builder.build();
  return { wgsl: builder.fragmentShader, groups: builder.getBindings().map((group) => group.bindings) };
}

test("shadow maps with equal samplers share one; the declarations keep the bind groups' order", () => {
  const plain = new Texture();
  const maps = [shadowMap(GreaterEqualCompare), shadowMap(GreaterEqualCompare), shadowMap(GreaterEqualCompare), shadowMap(LessEqualCompare)];
  const cube = new CubeDepthTexture(4);
  cube.compareFunction = GreaterEqualCompare;
  let color = texture(plain, uv()).r as Node<"float">;
  for (const map of maps) color = color.add(texture(map, uv()).compare(0.5) as unknown as Node<"float">) as Node<"float">;
  // Bound after the maps: its indices move with every sampler left out.
  color = color.add(cubeTexture(cube as unknown as CubeTexture, vec3(0, 1, 0)).compare(0.5) as unknown as Node<"float">).add(texture(new Texture(), uv()).g) as Node<"float">;
  const { wgsl, groups } = build(color);

  // Three equal maps, the other comparison, the cube.
  expect(wgsl.match(/: sampler_comparison;/g)).toHaveLength(3);
  expect(wgsl.match(/: texture_depth_2d;/g)).toHaveLength(4);
  const reads = [...wgsl.matchAll(/textureSampleCompare\( (\w+), (\w+)_sampler/g)].map(([, map, sampler]) => [map, sampler] as const);
  expect(new Set(reads.map(([map]) => map)).size).toBe(5);
  expect(new Set(reads.map(([, sampler]) => sampler)).size).toBe(3);

  const declared = [...wgsl.matchAll(/@binding\( (\d+) \) @group\( (\d+) \) var (\w+) : (\w+)/g)];
  expect(declared.length).toBeGreaterThan(0);
  for (const [, index, group, , type] of declared) {
    const bound = groups[Number(group)]![Number(index)]!;
    expect([bound.isSampler === true && bound.isSampledTexture !== true, bound.isSampledTexture === true]).toEqual([type!.startsWith("sampler"), type!.startsWith("texture")]);
  }
  expect(groups.flat().filter((one) => one.isSampler).length).toBe(declared.length);
});
