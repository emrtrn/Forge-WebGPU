// One comparison sampler for all 2D shadow maps of a shader. three r187 binds a sampler with every texture,
// and a stage may have 16: on Ultra the terrain beside a road or river uses them all (four cascades), so one
// shadowed Spot Light more failed its pipeline and no ground was drawn. The maps' samplers are identical.
//
// Wraps the WGSL builder the backend makes; WebGL2 has no separate samplers and is left alone. It relies on
// the builder's `isUnfilterable` deciding both the sampler's binding and its declaration, and on the name
// `<texture>_sampler`: check both when three is upgraded (sharedShadowSampler.test.ts fails if they change).
//
// Point Lights keep a sampler each: three gives every cube texture one. A shadow map must not also be read
// without a comparison in the same shader; that read would find no sampler.

import type { DepthTexture, Texture, WebGPURenderer } from "three/webgpu";

interface TextureUniformNode {
  readonly value: Texture;
  readonly groupNode: { readonly name: string };
  readonly gatherNode?: unknown;
  isSampleCompare?(): boolean;
}

interface WgslBuilder {
  shaderStage: string;
  isSampleCompare(texture: Texture): boolean;
  isUnfilterable(texture: Texture): boolean;
  getUniformFromNode(node: TextureUniformNode, type: string, stage?: string, name?: string | null): { readonly name: string };
  getUniforms(stage: string): string;
  generateTextureCompare(texture: Texture, property: string, ...rest: unknown[]): string;
}

interface NodeBuilderBackend {
  readonly isWebGPUBackend?: boolean;
  createNodeBuilder(object: unknown, renderer: WebGPURenderer): WgslBuilder;
}

/** What makes two shadow maps' samplers the same (three's sampler cache key), within one bind group. */
function samplerKey(builder: WgslBuilder, node: TextureUniformNode): string | null {
  const texture = node.value as DepthTexture & { isCubeTexture?: boolean; wrapR?: number };
  if (texture.isCubeTexture || node.gatherNode || !builder.isSampleCompare(texture) || !node.isSampleCompare?.()) return null;
  return [node.groupNode.name, texture.minFilter, texture.magFilter, texture.wrapS, texture.wrapT, texture.wrapR, texture.anisotropy, texture.compareFunction].join("|");
}

function shareSamplers(builder: WgslBuilder): WgslBuilder {
  const { isUnfilterable, getUniformFromNode, getUniforms, generateTextureCompare } = builder;
  /** The map whose sampler the others with its key use. */
  const owners = new Map<string, { texture: Texture; name: string }>();
  /** Maps without a sampler of their own, and by uniform name the owner whose sampler they use. */
  const borrowing = new Set<Texture>();
  const ownerOf = new Map<string, string>();
  let binding = false;

  builder.isUnfilterable = (texture) => (binding && borrowing.has(texture)) || isUnfilterable.call(builder, texture);
  builder.getUniformFromNode = (node, type, stage = builder.shaderStage, name = null) => {
    const key = type === "texture" && stage === "fragment" ? samplerKey(builder, node) : null;
    if (key === null) return getUniformFromNode.call(builder, node, type, stage, name);
    const owner = owners.get(key);
    const borrows = owner !== undefined && owner.texture !== node.value;
    if (borrows) borrowing.add(node.value);
    binding = true;
    const uniform = getUniformFromNode.call(builder, node, type, stage, name);
    binding = false;
    if (borrows) ownerOf.set(uniform.name, owner.name);
    else if (!owner) owners.set(key, { texture: node.value, name: uniform.name });
    return uniform;
  };
  builder.getUniforms = (stage) => {
    binding = stage === "fragment";
    const code = getUniforms.call(builder, stage);
    binding = false;
    return code;
  };
  builder.generateTextureCompare = (texture, property, ...rest) => {
    const code = generateTextureCompare.call(builder, texture, property, ...rest);
    const owner = ownerOf.get(property);
    return owner === undefined ? code : code.replace(`${property}_sampler`, `${owner}_sampler`);
  };
  return builder;
}

/** Call once, before the renderer builds its first material. */
export function shareShadowSamplers(renderer: WebGPURenderer): void {
  const backend = renderer.backend as unknown as NodeBuilderBackend;
  if (!backend.isWebGPUBackend) return;
  const { createNodeBuilder } = backend;
  backend.createNodeBuilder = (object, owner) => shareSamplers(createNodeBuilder.call(backend, object, owner));
}
