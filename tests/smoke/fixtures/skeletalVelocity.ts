import {
  AnimationClip, Bone, DataUtils, Float32BufferAttribute, Group, HalfFloatType, MeshBasicNodeMaterial,
  OrthographicCamera, PlaneGeometry, RenderPipeline, RGFormat, Scene, Skeleton, SkinnedMesh,
  Uint16BufferAttribute, Vector3, VectorKeyframeTrack, WebGPURenderer,
} from "three/webgpu";
import { mrt, output, pass, velocity } from "three/tsl";
import { createSchemaRegistry, installFeatures } from "../../../src/core/index.ts";
import { SkeletalClipsKey } from "../../../src/engine/animation/skeletalClips.ts";
import { QUALITY_PROFILES } from "../../../src/engine/perf/qualityProfiles.ts";
import feature from "../../../src/features/skeletal/feature.ts";
import binding from "../../../src/features/skeletal/render.ts";
import { NO_OUTPUT } from "../../../src/render/pipeline/output.ts";
import { createResourceCache } from "../../../src/render/resources/resourceCache.ts";
import { createWorldResources } from "../../../src/render/resources/worldResources.ts";
import { createWorld } from "../../../src/runtime/world.ts";

const SIZE = 64;
const MODEL = "ast_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

async function probeSkeletalVelocity() {
  const renderer = new WebGPURenderer({ antialias: false });
  renderer.setSize(SIZE, SIZE);
  await renderer.init();
  document.body.append(renderer.domElement);

  const geometry = new PlaneGeometry(1.5, 1.5);
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(16), 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const material = new MeshBasicNodeMaterial({ color: 0xffffff });
  const mesh = new SkinnedMesh(geometry, material);
  const bone = new Bone();
  bone.name = "Mover";
  mesh.add(bone);
  mesh.bind(new Skeleton([bone]));
  const animation = (name: string, x: number) =>
    new AnimationClip(name, 1, [new VectorKeyframeTrack("Mover.position", [0, 1], [0, 0, 0, x, 0, 0])]);
  const cache = createResourceCache();
  const resources = createWorldResources(cache, "skeletal-probe", {
    load: async () => ({ scene: mesh, slots: [material], slotMaterials: [], animations: [animation("Idle", 0), animation("Move", 0.5)] }),
  });
  const registry = createSchemaRegistry();
  installFeatures([feature], registry);
  const world = createWorld({ features: [feature], registry, strict: true, resolveClass: () => undefined });
  world.init();
  const [actor] = world.context.spawnActors([{
    id: "act_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", name: "Test rig", class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { body: { type: "forge.skeletalMesh@1", model: MODEL, clip: "Idle", castShadow: false } },
  }]);

  const scene = new Scene(), root = new Group();
  scene.add(root);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  camera.position.z = 3;
  const view = binding.create({
    world: world.context, scene, root, resources,
    environment: { override: null }, output: NO_OUTPUT, capture: null,
    lighting: { sunDirection: new Vector3(0, 1, 0) }, quality: () => QUALITY_PROFILES.high,
  });
  const scenePass = pass(scene, camera, { samples: 0 });
  scenePass.setMRT(mrt({ output, velocity }));
  const motionTexture = scenePass.getTexture("velocity");
  motionTexture.type = HalfFloatType;
  motionTexture.format = RGFormat;
  const pipeline = new RenderPipeline(renderer, scenePass.getTextureNode("output"));

  async function frame(dt: number) {
    await new Promise(requestAnimationFrame);
    view.sync!({ dt, camera, cullCamera: camera });
    pipeline.render();
    const data = await renderer.readRenderTargetPixelsAsync(scenePass.renderTarget, SIZE / 2, SIZE / 2, 1, 1, 1);
    const drawn = root.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    return { x: drawn.skeleton.bones[0]!.position.x, velocity: Array.from(data as Uint16Array, DataUtils.fromHalfFloat) };
  }

  try {
    view.actorsAdded!([actor!]);
    await cache.settled();
    await frame(0);
    const idle = await frame(0);
    const clips = world.services.require(SkeletalClipsKey);
    clips.blend(actor!.id, "body", [{ clip: "Idle", weight: 0.5 }, { clip: "Move", weight: 0.5 }]);
    const blended = await frame(0.25);
    clips.blend(actor!.id, "body", [{ clip: "Idle", weight: 0.25 }, { clip: "Move", weight: 0.75 }]);
    const advanced = await frame(0.25);
    const stationary = await frame(0);
    return { webgpu: "isWebGPUBackend" in renderer.backend, idle, blended, advanced, stationary };
  } finally {
    view.dispose?.();
    world.dispose();
    resources.releaseAll();
    mesh.skeleton.dispose();
    geometry.dispose();
    material.dispose();
    pipeline.dispose();
    scenePass.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  }
}

Object.assign(window, { probeSkeletalVelocity });
export type SkeletalVelocityProbe = typeof probeSkeletalVelocity;
