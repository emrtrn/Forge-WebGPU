// Shadow pass pipelines compiled off the frame (P0 LOD stutter, measure:lod-hitch). The host's
// warmup (compileAsync) prepares the main pass only: three draws no shadow map while it precompiles
// (ShadowNode.updateBefore), and compiling with the shadow pass's override material would build the
// wrong programs, because the override takes its source material's nodes only while one object
// renders (Renderer.renderObject) and compileAsync builds after they are put back. So every caster's
// first shadow draw created its pipelines synchronously: 90-120 ms per LOD of a generated tree.
//
// Here each source material gets a stand-in: three's shadow material (ShadowBaseNode) with the
// nodes and state renderObject gives it for that source, drawn with no override into a target of
// the shadow map's formats (ShadowNode.setupRenderTarget). Same WGSL and the same pipeline state,
// so the shadow pass finds the pipeline already made (three keys programs by their code and
// pipelines by state and formats). A stand-in lives as long as its source material: disposing it
// would release the pipeline before the shadow pass uses it.

import {
  BackSide,
  DepthTexture,
  DoubleSide,
  FrontSide,
  Group,
  NoBlending,
  NodeMaterial,
  OrthographicCamera,
  RenderTarget,
  VSMShadowMap,
  type Light,
  type Material,
  type Mesh,
  type Node,
  type Object3D,
  type Scene,
  type TextureDataType,
  type WebGPURenderer,
} from "three/webgpu";
import { vec4 } from "three/tsl";

interface ShadowNodes { colorNode: Node | null; depthNode: Node | null; positionNode: Node | null }
type ShadowNodesOf = (this: WebGPURenderer, material: Material) => ShadowNodes;
type NodeFields = { positionNode?: Node | null; colorNode?: Node | null; depthNode?: Node | null; transmission?: number; transmissionNode?: Node | null; backdropNode?: Node | null; alphaMap?: unknown; displacementMap?: unknown; displacementScale?: number; displacementBias?: number; shadowSide?: Material["side"] | null };

const SHADOW_SIDE: Record<number, Material["side"]> = { [FrontSide]: BackSide, [BackSide]: FrontSide, [DoubleSide]: DoubleSide };

export interface ShadowWarmup {
  /**
   * Compiles the shadow pass pipelines of `objects`' casters (meshes with `castShadow`) against
   * `scene`'s shadow casting lights; nothing when shadows are off or no light casts one. The
   * objects are detached (the host's staging group, `home`) and go back there.
   */
  compile(objects: readonly Object3D[], scene: Scene, home: Group, progress?: (event: ProgressEvent) => void): Promise<void>;
  dispose(): void;
}

export function createShadowWarmup(renderer: WebGPURenderer): ShadowWarmup {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.layers.enableAll();
  let target: RenderTarget | null = null;
  const stands = new WeakMap<Material, { stand: NodeMaterial; version: number; side: Material["side"] }>();
  const shadowNodesOf = (renderer as unknown as { _getShadowNodes?: ShadowNodesOf })._getShadowNodes;

  const targetFor = (type: TextureDataType): RenderTarget => {
    if (target?.texture.type === type) return target;
    target?.dispose();
    target = new RenderTarget(1, 1);
    target.texture.name = "ShadowMap";
    target.texture.type = type;
    target.depthTexture = new DepthTexture(1, 1);
    target.depthTexture.name = "ShadowDepthTexture";
    return target;
  };

  // Renderer.renderObject's shadow override (three r187), for one source material.
  const standFor = (source: Material, vsm: boolean): NodeMaterial => {
    const fields = source as Material & NodeFields;
    const side = vsm ? (fields.shadowSide ?? source.side) : (fields.shadowSide ?? SHADOW_SIDE[source.side]!);
    const known = stands.get(source);
    if (known && known.version === source.version && known.side === side) return known.stand;
    known?.stand.dispose();
    // ShadowBaseNode's shadow material.
    const stand = new NodeMaterial();
    // Fields three sets by name, typed loosely: the node slots take any node here.
    const set = stand as unknown as Record<string, unknown>;
    set.colorNode = vec4(0, 0, 0, 1);
    set.isShadowPassMaterial = true;
    stand.name = "ShadowMaterial";
    stand.blending = NoBlending;
    stand.fog = false;
    // What renderObject lays over it for this source.
    if (fields.positionNode?.isNode) set.positionNode = fields.positionNode;
    stand.alphaTest = source.alphaTest;
    set.alphaMap = fields.alphaMap;
    set.displacementMap = fields.displacementMap;
    set.displacementScale = fields.displacementScale;
    set.displacementBias = fields.displacementBias;
    // three's expression as it is: it can leave `null`, not `false`, and the value is part of the pipeline's cache key.
    set.transparent = source.transparent || (fields.transmission as number) > 0
      || (fields.transmissionNode && fields.transmissionNode.isNode) || (fields.backdropNode && fields.backdropNode.isNode);
    const { colorNode, depthNode, positionNode } = shadowNodesOf!.call(renderer, source);
    stand.side = side;
    if (colorNode !== null) set.colorNode = colorNode;
    if (depthNode !== null) set.depthNode = depthNode;
    if (positionNode !== null) set.positionNode = positionNode;
    stand.allowOverride = false;
    if (!known) source.addEventListener("dispose", () => { stands.get(source)?.stand.dispose(); stands.delete(source); });
    stands.set(source, { stand, version: source.version, side });
    return stand;
  };

  return {
    compile(objects, scene, home, progress) {
      if (!renderer.shadowMap.enabled || !shadowNodesOf) return Promise.resolve();
      const lights = (renderer.lighting.getNode(scene) as unknown as { getLights(): Light[] }).getLights();
      const caster = lights.find((light) => light.castShadow && (light as { shadow?: unknown }).shadow);
      if (!caster) return Promise.resolve();
      const casters = objects.filter((object): object is Mesh => (object as Mesh).isMesh === true && object.castShadow);
      if (casters.length === 0) return Promise.resolve();
      const vsm = renderer.shadowMap.type === VSMShadowMap;
      const mapType = (caster as Light & { shadow: { mapType: TextureDataType } }).shadow.mapType;
      const group = new Group();
      const kept = casters.map((mesh) => ({ mesh, material: mesh.material, visible: mesh.visible, culled: mesh.frustumCulled }));
      const previousTarget = renderer.getRenderTarget(), previousMrt = renderer.getMRT();
      const background = scene.background, backgroundNode = (scene as Scene & { backgroundNode: unknown }).backgroundNode;
      let compiled: Promise<void>;
      try {
        for (const { mesh, material } of kept) {
          mesh.material = Array.isArray(material) ? material.map((one) => standFor(one, vsm)) : standFor(material, vsm);
          mesh.visible = true;
          mesh.frustumCulled = false;
          group.add(mesh);
        }
        // The shadow pass's state (ShadowNode.updateShadow): its target, no MRT, no background.
        renderer.setRenderTarget(targetFor(mapType));
        renderer.setMRT(null);
        scene.background = null;
        (scene as Scene & { backgroundNode: unknown }).backgroundNode = null;
        // compileAsync takes the objects, materials and state before its first await.
        compiled = renderer.compileAsync(group, camera, scene, progress).then(() => {});
      } finally {
        scene.background = background;
        (scene as Scene & { backgroundNode: unknown }).backgroundNode = backgroundNode;
        renderer.setRenderTarget(previousTarget);
        renderer.setMRT(previousMrt);
        for (const { mesh, material, visible, culled } of kept) {
          mesh.material = material;
          mesh.visible = visible;
          mesh.frustumCulled = culled;
          home.add(mesh);
        }
      }
      // compileAsync leaves its captured target behind when it ends (renderPipeline.ts `compile`).
      return compiled.finally(() => { renderer.setRenderTarget(previousTarget); renderer.setMRT(previousMrt); });
    },
    dispose() {
      target?.dispose();
      target = null;
    },
  };
}
