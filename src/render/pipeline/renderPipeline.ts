// The frame pipeline (plan phase 3 step 6, architecture §4.9): one three
// `RenderPipeline` over an MRT scene pass, built from a plan
// (pipelinePlan.ts) and rebuilt only when it does not fit the plan (`planFits`)
// or the scene or the camera changes; authored numbers (bloom strength, grading, ...) are
// uniforms written every frame. The scene and late passes outlive a rebuild
// that keeps their targets (`Stage`): new targets give every object a new
// render object, and three rebuilds the terrain's and the ocean's node code
// for each (1.3 s in one frame when the quality only turned bloom off). Forge WebGL's composer passes are rewritten
// as three's TSL nodes (GTAO, SSGI, SSR, TRAA, SMAA, depth of field, bloom,
// RGB shift, film) and two TSL functions (Forge's grading and vignette
// shaders); the three addons are used only here.
//
// The output transform is the renderer's: tone mapping and exposure from the
// frame's output (output.ts), applied by the render pipeline's last step, or
// by the renderer itself when a plan has no pass and the scene is drawn
// straight to the canvas (with the renderer's MSAA, as Forge drew a level
// without effect passes). The late layer (lateLayer.ts: rain, snow) is drawn in
// its own pass over the anti-aliased colour; while it has nothing to draw, its
// pass is skipped and its cleared target composited. The scene pass has no MSAA: its depth, normal and
// velocity feed the screen-space passes, and anti-aliasing is TRAA / SMAA.
//
// Forge's mapping of its 1-based authored values onto its passes is kept
// where three's node is the same algorithm (bloom: UnrealBloom, x 0.001;
// RGB shift x 0.01; GTAO radius x 0.1, `intensity` blends the occlusion in).
// Depth of field is a different model in three (circle of confusion, not
// Bokeh): focus is the same distance, the distance to full blur is Forge's
// `maxBlur / aperture` ratio and the bokeh scale is `maxBlur`.

import {
  ACESFilmicToneMapping,
  Color,
  HalfFloatType,
  Matrix4,
  NeutralToneMapping,
  NoToneMapping,
  PerspectiveCamera,
  RenderPipeline,
  RGFormat,
  UnsignedByteType,
  type Camera,
  type Object3D,
  type Node,
  type Scene,
  type Texture,
  type ToneMapping,
  type UniformNode,
  type WebGPURenderer,
  type Material,
} from "three/webgpu";
import {
  EnvironmentBRDF,
  Fn,
  diffuseColor,
  dot,
  float,
  getViewPosition,
  luminance,
  materialAlphaTest,
  max,
  mix,
  mrt,
  normalView,
  output,
  packNormalToRGB,
  pass,
  pmremTexture,
  positionViewDirection,
  reflect,
  roughness,
  sample,
  screenUV,
  smoothstep,
  specularColorBlended,
  specularF90,
  uniform,
  unpackRGBToNormal,
  vec2,
  vec3,
  vec4,
  velocity,
} from "three/tsl";
import { bloom, type default as BloomNode } from "three/examples/jsm/tsl/display/BloomNode.js";
import { dof } from "three/examples/jsm/tsl/display/DepthOfFieldNode.js";
import { film } from "three/examples/jsm/tsl/display/FilmNode.js";
import { ao, type default as GTAONode } from "three/examples/jsm/tsl/display/GTAONode.js";
import { rgbShift } from "three/examples/jsm/tsl/display/RGBShiftNode.js";
import { smaa } from "three/examples/jsm/tsl/display/SMAANode.js";
import { ssgi, type default as SSGINode } from "three/examples/jsm/tsl/display/SSGINode.js";
import type SSRNode from "three/examples/jsm/tsl/display/SSRNode.js";
import { traa } from "three/examples/jsm/tsl/display/TRAANode.js";
import { coverageSsr } from "./coverageSsr.ts";
import { groundFilmOf } from "./groundFilm.ts";
import { screenReflectionsOf } from "./screenReflections.ts";
import type { LateLayer } from "./lateLayer.ts";
import type { FrameOutput, OutputToneMapping, PostProcessSettings } from "./output.ts";
import { planFits, planPipeline, type PipelinePlan } from "./pipelinePlan.ts";
import type { QualitySettings } from "../../engine/perf/qualityProfiles.ts";
import type { UnderwaterView } from "../water/underwaterView.ts";

/** Forge's `BLOOM_INTENSITY_SCALE`: the authored 1 is UnrealBloom strength 0.001 (the sun disc's HDR radiance). */
export const BLOOM_INTENSITY_SCALE = 0.001;
/** Forge's `CHROMATIC_ABERRATION_AMOUNT_SCALE`: the authored 0.5 is the RGB shift's default 0.005. */
export const CHROMATIC_ABERRATION_AMOUNT_SCALE = 0.01;
/** Forge's `AO_RADIUS_SCALE`: the authored 1 is a 0.1 m sample radius (contact shadow scale). */
export const AO_RADIUS_SCALE = 0.1;
/** Forge's Bokeh scales; their ratio is the distance to full blur per unit of `maxBlur / aperture`. */
const DOF_APERTURE_SCALE = 0.0002;
const DOF_MAXBLUR_SCALE = 0.01;
/** SSR settings of the phase 1 measurement (spike S3); quality and thickness are authored (`SSR_DEFAULTS`). */
const SSR_SETTINGS = { maxDistance: 50, blurQuality: 2 } as const;
/** The Post Process `ssr` group's defaults (schema), for data written before it. */
export const SSR_DEFAULTS = { maxRoughness: 0.6, intensity: 1, quality: 0.5, thickness: 0.5 } as const;
/** SSR fades out over the last 30 % of `maxRoughness`. */
const SSR_ROUGHNESS_FADE = 0.7;
/** Floor of the SSR node's built-in grazing term in the weight's division (head-on views). */
const SSR_MIN_GRAZING = 0.05;

/**
 * The SSR weight the scene pass writes (`specular` R; plan decision
 * 2026-11-26). three's mirror SSR weighs a hit by its metalness channel and
 * the grazing term 1 - (N.V)^2, so only metals reflected. The channel carries
 * the material's own specular reflectance instead: three's split-sum
 * environment BRDF of its F0 / F90 (IOR, specular intensity and metalness
 * included; zero on unlit materials) at its roughness, divided by that
 * grazing term, faded out towards `maxRoughness`. Every lit material then
 * reflects by its roughness and Fresnel, except alpha-tested ones (grass,
 * leaves, fences: thin cut-outs SSR hits only now and then, so they flicker;
 * user decision 2026-11-26), which keep their environment reflection.
 */
function ssrWeight(maxRoughness: Node<"float">): F {
  return Fn((_args: unknown[], builder: { material?: Material }) => {
    const ground = groundFilmOf(builder.material);
    if (builder.material?.userData?.forgePlanarReflection && !ground) return float(0);
    const rough = ground?.roughness ?? roughness;
    const nDotV = dot(ground?.normal ?? normalView, positionViewDirection).clamp(1e-4, 1);
    const reflectance = luminance(EnvironmentBRDF({ dotNV: nDotV, roughness: rough,
      specularColor: ground ? vec3(0.04) : specularColorBlended, specularF90: ground ? float(1) : specularF90 }));
    const grazing = max(float(1).sub(nDotV.mul(nDotV)), SSR_MIN_GRAZING);
    const fade = float(1).sub(smoothstep(maxRoughness.mul(SSR_ROUGHNESS_FADE), maxRoughness, rough));
    if (ground) return reflectance.div(grazing).min(1).mul(fade).mul(ground.share);
    const solid = float(1).sub(materialAlphaTest.greaterThan(0).select(float(1), float(0)));
    const weight = reflectance.div(grazing).min(1).mul(fade).mul(solid);
    const share = screenReflectionsOf(builder.material);
    return share ? weight.mul(share) : weight;
  })() as F;
}
/** What the scene pass writes beside the colour: the surface's own, or the ground's where a clear film lies on it. */
const targetNormal = (): V3 => Fn((_args: unknown[], builder: { material?: Material }) => {
  const ground = groundFilmOf(builder.material);
  return ground ? mix(normalView, ground.normal, ground.share).normalize() : normalView;
})() as V3;
const targetRoughness = (): F => Fn((_args: unknown[], builder: { material?: Material }) => {
  const ground = groundFilmOf(builder.material);
  return ground ? mix(roughness, ground.roughness, ground.share) : roughness;
})() as F;
/** Match the previous SSGI setup for levels without the group (phase 1 S3 medium). */
const SSGI_DEFAULTS = { giIntensity: 10, radius: 0, thickness: 1, sliceCount: 2, stepCount: 8 } as const;

const TONE_MAPPINGS: Record<OutputToneMapping, ToneMapping> = {
  none: NoToneMapping,
  aces: ACESFilmicToneMapping,
  neutral: NeutralToneMapping,
};

/** Distance from the focus at which three's depth of field reaches full blur, from Forge's Bokeh terms. */
export function dofFocalLength(aperture: number, maxBlur: number): number {
  const apertureScaled = aperture * DOF_APERTURE_SCALE;
  if (!(apertureScaled > 0)) return 1e6;
  return Math.max(1e-3, (Math.max(0, maxBlur) * DOF_MAXBLUR_SCALE) / apertureScaled);
}

type F = Node<"float">;
type V3 = Node<"vec3">;
type V4 = Node<"vec4">;

interface Uniforms {
  readonly bloomShare: UniformNode<"float">;
  readonly aoIntensity: UniformNode<"float">;
  readonly focus: UniformNode<"float">;
  readonly focalLength: UniformNode<"float">;
  readonly bokehScale: UniformNode<"float">;
  readonly saturation: UniformNode<"float">;
  readonly contrast: UniformNode<"float">;
  readonly temperature: UniformNode<"float">;
  readonly tint: UniformNode<"float">;
  readonly caAmount: UniformNode<"float">;
  readonly vignetteIntensity: UniformNode<"float">;
  readonly vignetteOffset: UniformNode<"float">;
  readonly grain: UniformNode<"float">;
}

/** The passes that draw the scene; a rebuilt pipeline keeps them while `key`, the scene, the camera and the late layer stay. */
interface Stage {
  readonly key: string;
  readonly scene: Scene;
  readonly camera: Camera;
  readonly late: LateLayer | null;
  readonly scenePass: ReturnType<typeof pass>;
  readonly latePass: ReturnType<typeof pass> | null;
  readonly ssrMaxRoughness: UniformNode<"float">;
  dispose(): void;
}

interface Built {
  readonly scene: Scene;
  readonly camera: Camera;
  readonly late: LateLayer | null;
  readonly underwater: UnderwaterView | null;
  readonly pipeline: RenderPipeline;
  readonly plan: PipelinePlan;
  /** The scene pass's depth (single sample, the jittered camera's when TRAA runs). */
  readonly depth: Texture | null;
  /** The environment the SSR composite was built for (null without SSR or a Sky Light). */
  readonly environment: Texture | null;
  /** The frame's plan, which this pipeline fits (`planFits`): the passes it leaves out idle. */
  update(post: PostProcessSettings, plan: PipelinePlan): void;
  dispose(): void;
}

/** Runs a screen pass node only while `active`; its last picture stays in its target. */
function idling(node: object, active: () => boolean): void {
  const pass = node as { updateBefore(frame: unknown): boolean | undefined };
  const draw = pass.updateBefore.bind(node);
  pass.updateBefore = (frame) => (active() ? draw(frame) : undefined);
}

/** Forge's colour grading shader: white balance, contrast around mid grey, saturation by Rec. 601 luma. */
function grade(rgb: V3, u: Uniforms): V3 {
  const balanced = rgb.add(vec3(u.temperature.mul(0.1), u.tint.mul(-0.1), u.temperature.mul(-0.1))) as V3;
  const contrasted = balanced.sub(0.5).mul(u.contrast).add(0.5) as V3;
  const luma = dot(contrasted, vec3(0.299, 0.587, 0.114));
  return mix(vec3(luma), contrasted, u.saturation) as V3;
}

/** three's VignetteShader: towards 1 - darkness by the squared distance from the centre, scaled by the offset. */
function vignette(rgb: V3, u: Uniforms): V3 {
  const centred = screenUV.sub(0.5).mul(u.vignetteOffset);
  return mix(rgb, vec3(float(1).sub(u.vignetteIntensity)), dot(centred, centred)) as V3;
}

/** The late layer's pass: transparent clear; not drawn while the layer is empty (once more, to clear it). */
function createLatePass(late: LateLayer, camera: Camera): ReturnType<typeof pass> {
  const latePass = pass(late.scene, camera, { samples: 0 });
  const draw = latePass.updateBefore.bind(latePass) as unknown as (frame: { renderer: WebGPURenderer }) => void;
  const clearColor = new Color();
  let drawn = false;
  (latePass as unknown as { updateBefore: (frame: { renderer: WebGPURenderer }) => void }).updateBefore = (frame) => {
    const active = late.active;
    if (!active && !drawn) return;
    drawn = active;
    const { renderer } = frame;
    renderer.getClearColor(clearColor);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    draw(frame);
    renderer.setClearColor(clearColor, alpha);
  };
  return latePass;
}

/** What a stage is drawn with: its targets. */
const stageKey = (plan: PipelinePlan): string => plan.mrt.map((target) => target.name).join(",");

function createStage(scene: Scene, camera: Camera, plan: PipelinePlan, late: LateLayer | null): Stage {
  const scenePass = pass(scene, camera, { samples: 0 });
  const targets = new Set(plan.mrt.map((target) => target.name));
  const outputs: Record<string, Node> = { output };
  if (targets.has("normal")) outputs.normal = packNormalToRGB(targetNormal());
  if (targets.has("velocity")) outputs.velocity = velocity;
  const ssrMaxRoughness = uniform(SSR_DEFAULTS.maxRoughness);
  if (targets.has("specular")) outputs.specular = vec2(ssrWeight(ssrMaxRoughness), targetRoughness());
  if (targets.has("diffuse")) outputs.diffuse = diffuseColor;
  scenePass.setMRT(mrt(outputs));
  if (targets.has("normal")) scenePass.getTexture("normal").type = UnsignedByteType;
  if (targets.has("velocity")) {
    const texture = scenePass.getTexture("velocity");
    texture.type = HalfFloatType;
    texture.format = RGFormat;
  }
  if (targets.has("specular")) {
    const texture = scenePass.getTexture("specular");
    texture.type = UnsignedByteType;
    texture.format = RGFormat;
  }
  if (targets.has("diffuse")) scenePass.getTexture("diffuse").type = UnsignedByteType;
  const latePass = late ? createLatePass(late, camera) : null;
  return {
    key: stageKey(plan), scene, camera, late, scenePass, latePass, ssrMaxRoughness,
    dispose() {
      latePass?.dispose();
      scenePass.dispose();
    },
  };
}

function build(renderer: WebGPURenderer, stage: Stage, plan: PipelinePlan, underwater: UnderwaterView | null): Built {
  const { scene, camera, late, scenePass, latePass, ssrMaxRoughness } = stage;
  const disposables: { dispose(): void }[] = [];
  const has = (name: string): boolean => plan.passes.includes(name as PipelinePlan["passes"][number]);
  let running = plan;
  const u: Uniforms = {
    bloomShare: uniform(1),
    aoIntensity: uniform(1),
    focus: uniform(10),
    focalLength: uniform(1),
    bokehScale: uniform(1),
    saturation: uniform(1),
    contrast: uniform(1),
    temperature: uniform(0),
    tint: uniform(0),
    caAmount: uniform(0.005),
    vignetteIntensity: uniform(0.35),
    vignetteOffset: uniform(1),
    grain: uniform(0.5),
  };

  const targets = new Set(plan.mrt.map((target) => target.name));
  let reflectionNode: SSRNode | null = null;
  const ssrIntensity = uniform(SSR_DEFAULTS.intensity);
  /** The Sky Light's PMREM SSR replaces; a change of it rebuilds the pipeline (`render`). */
  const environment = has("ssr") ? scene.environment : null;
  const ssrCamera = { projectionInverse: uniform(new Matrix4()), world: uniform(new Matrix4()), environmentIntensity: uniform(1) };

  const color = scenePass.getTextureNode("output");
  const depth = scenePass.getTextureNode("depth");
  const normal = targets.has("normal")
    ? (sample((uv: Node<"vec2">) => unpackRGBToNormal(scenePass.getTextureNode("normal").sample(uv).xyz)) as unknown as V3)
    : null;

  let rgb = color.rgb as V3;
  let gtao: GTAONode | null = null;
  let gi: SSGINode | null = null;
  const traaOn = has("traa");

  if (has("gtao") && normal) {
    gtao = ao(depth, normal, camera);
    gtao.resolutionScale = plan.aoResolutionScale;
    gtao.useTemporalFiltering = traaOn;
    idling(gtao, () => running.passes.includes("gtao"));
    disposables.push(gtao);
    rgb = rgb.mul(mix(float(1), gtao.getTextureNode().r, u.aoIntensity)) as V3;
  } else if (has("ssgi") && normal) {
    gi = ssgi(color, depth, normal, camera as PerspectiveCamera);
    gi.useTemporalFiltering = traaOn;
    gi.resolutionScale = plan.aoResolutionScale;
    disposables.push(gi);
    const albedo = scenePass.getTextureNode("diffuse");
    // Three r187 writes scalar occlusion and indirect diffuse light to separate targets.
    const visibility = mix(float(1), gi.getAONode(), u.aoIntensity);
    rgb = rgb.mul(visibility).add(albedo.rgb.mul(gi.getGINode())) as V3;
  }

  if (has("ssr") && normal) {
    const specular = scenePass.getTextureNode("specular");
    const reflection = coverageSsr(color, depth, normal, {
      metalnessNode: specular.r as F,
      roughnessNode: specular.g as F,
      // The channel is the reflectance weight, not metalness: only pixels of weight 0 (rough ground, leaves) are left
      // out, before their ray is marched. Dielectrics keep theirs.
      reflectNonMetals: false,
      stochastic: false,
      binaryRefine: plan.ssrRefine,
      camera,
    });
    reflectionNode = reflection;
    reflection.quality.value = SSR_DEFAULTS.quality;
    reflection.maxDistance.value = SSR_SETTINGS.maxDistance;
    reflection.thickness.value = SSR_DEFAULTS.thickness;
    reflection.blurQuality = SSR_SETTINGS.blurQuality;
    reflection.resolutionScale = plan.ssrResolutionScale;
    disposables.push(reflection);
    let reflected = reflection.rgb as V3;
    // Where a ray hit, SSR takes the place of the environment reflection the scene pass already lit:
    // the Sky Light's PMREM at the pixel's reflected direction and roughness, by the same weight and
    // grazing term the SSR node applied, is taken out (plan decision 2026-11-26). The SSR alpha is the
    // share it replaces (coverage × distance fade, `coverageSsr.ts`), blurred alongside the colour, so a
    // partly covered texel takes out only as much as it adds.
    if (environment) {
      const viewPosition = getViewPosition(screenUV, depth.x as F, ssrCamera.projectionInverse);
      const viewNormal = (normal as unknown as { sample(uv: Node): V3 }).sample(screenUV);
      const nDotV = dot(viewNormal, viewPosition.negate().normalize()).clamp(0, 1);
      const reflectWorld = ssrCamera.world.mul(vec4(reflect(viewPosition.normalize(), viewNormal), 0)).xyz;
      const radiance = pmremTexture(environment, reflectWorld, specular.g).rgb.mul(ssrCamera.environmentIntensity);
      const share = specular.r.mul(float(1).sub(nDotV.mul(nDotV)));
      reflected = reflected.sub(radiance.mul(share).mul(reflection.a)) as V3;
    }
    rgb = max(rgb.add(reflected.mul(ssrIntensity)), 0) as V3;
  }

  let node: V4 = (gtao || gi || has("ssr") ? vec4(rgb, color.a) : color) as V4;

  if (traaOn) {
    const resolved = traa(node, depth, scenePass.getTextureNode("velocity"), camera);
    disposables.push(resolved);
    node = resolved as unknown as V4;
  } else if (has("smaa")) {
    const resolved = smaa(node);
    disposables.push(resolved);
    node = resolved as unknown as V4;
  }

  // After the history and the MRT passes, before what blurs and grades the picture (premultiplied).
  if (latePass) {
    const over = latePass.getTextureNode("output");
    node = vec4(node.rgb.mul(float(1).sub(over.a)).add(over.rgb), node.a) as V4;
  }

  if (underwater) node = underwater.compose(node, scenePass.getViewZNode());

  if (has("dof")) {
    const blurred = dof(node, scenePass.getViewZNode(), u.focus, u.focalLength, u.bokehScale);
    disposables.push(blurred);
    node = blurred as unknown as V4;
  }

  let bloomNode: BloomNode | null = null;
  if (has("bloom")) {
    bloomNode = bloom(node);
    bloomNode.setResolutionScale(plan.bloomResolutionScale);
    idling(bloomNode, () => running.passes.includes("bloom"));
    disposables.push(bloomNode);
    node = node.add(bloomNode.mul(u.bloomShare)) as V4;
  }

  if (has("grading")) node = vec4(grade(node.rgb as V3, u), node.a) as V4;
  if (has("chromaticAberration")) {
    const shifted = rgbShift(node, u.caAmount);
    disposables.push(shifted);
    node = shifted as unknown as V4;
  }
  if (has("vignette")) node = vec4(vignette(node.rgb as V3, u), node.a) as V4;
  if (has("grain")) node = film(node, u.grain) as unknown as V4;

  const pipeline = new RenderPipeline(renderer, node);
  return {
    scene,
    camera,
    late,
    underwater,
    pipeline,
    plan,
    depth: scenePass.renderTarget.depthTexture,
    environment,
    update(post, next) {
      running = next;
      const runs = (name: PipelinePlan["passes"][number]): boolean => next.passes.includes(name);
      u.aoIntensity.value = runs("gtao") || runs("ssgi") ? post.ao.intensity : 0;
      u.bloomShare.value = runs("bloom") ? 1 : 0;
      if (gtao && runs("gtao")) gtao.resolutionScale = next.aoResolutionScale;
      if (gi) gi.resolutionScale = next.aoResolutionScale;
      if (reflectionNode) reflectionNode.resolutionScale = next.ssrResolutionScale;
      if (runs("bloom")) bloomNode?.setResolutionScale(next.bloomResolutionScale);
      ssrMaxRoughness.value = post.ssr?.maxRoughness ?? SSR_DEFAULTS.maxRoughness;
      ssrIntensity.value = post.ssr?.intensity ?? SSR_DEFAULTS.intensity;
      if (reflectionNode) {
        reflectionNode.quality.value = post.ssr?.quality ?? SSR_DEFAULTS.quality;
        reflectionNode.thickness.value = post.ssr?.thickness ?? SSR_DEFAULTS.thickness;
      }
      ssrCamera.projectionInverse.value.copy(camera.projectionMatrixInverse);
      ssrCamera.world.value.copy(camera.matrixWorld);
      ssrCamera.environmentIntensity.value = scene.environmentIntensity;
      if (gtao) gtao.radius.value = post.ao.radius * AO_RADIUS_SCALE;
      if (gi) {
        const settings = post.ssgi ?? SSGI_DEFAULTS;
        gi.giIntensity.value = settings.giIntensity;
        gi.radius.value = settings.radius > 0 ? settings.radius : post.ao.radius;
        gi.thickness.value = settings.thickness;
        gi.sliceCount.value = Math.round(settings.sliceCount);
        gi.stepCount.value = Math.round(settings.stepCount);
      }
      u.focus.value = post.dof.focusDistance;
      u.focalLength.value = dofFocalLength(post.dof.aperture, post.dof.maxBlur);
      u.bokehScale.value = Math.max(0, post.dof.maxBlur);
      if (bloomNode) {
        bloomNode.strength.value = post.bloom.intensity * BLOOM_INTENSITY_SCALE;
        bloomNode.radius.value = post.bloom.radius;
        bloomNode.threshold.value = post.bloom.threshold;
      }
      u.saturation.value = post.saturation;
      u.contrast.value = post.contrast;
      u.temperature.value = post.temperature;
      u.tint.value = post.tint;
      u.caAmount.value = post.chromaticAberration.amount * CHROMATIC_ABERRATION_AMOUNT_SCALE;
      u.vignetteIntensity.value = post.vignette.intensity;
      u.vignetteOffset.value = post.vignette.offset;
      u.grain.value = post.grain.intensity;
    },
    dispose() {
      pipeline.dispose();
      for (const disposable of disposables.reverse()) disposable.dispose();
    },
  };
}

export interface FramePipeline {
  /** The late layer's drawings are compiling: the host's queue waits. */
  readonly preparing: boolean;
  compile(objects: Object3D, scene: Scene, camera: Camera, progress?: (event: ProgressEvent) => void): Promise<void>;
  /** Draws a frame: the plan from the gated Post Process and the quality; rebuilt only when it changes. */
  render(scene: Scene, camera: Camera, output: FrameOutput, quality: QualitySettings, late?: LateLayer | null, underwater?: UnderwaterView | null): void;
  /** The plan of the last frame. */
  readonly plan: PipelinePlan;
  /** Pipelines built so far (a rebuild counts). */
  readonly builds: number;
  /**
   * The last frame's scene depth when it went through the pipeline's scene
   * pass; null when it was drawn straight to the canvas (its depth is the
   * renderer's multisampled frame buffer, which cannot be sampled). The
   * editor's overlay tests against it (plan phase 4 step 3).
   */
  readonly sceneDepth: Texture | null;
  dispose(): void;
}

/** A late layer compile that never settles (renderHost.ts WARMUP_STALL_MS) frees the host's queue after this long, ms. */
const LATE_STALL_MS = 60_000;

/** `compiling`: the host's warmup queue has a compile running; three can hold only one at a time. */
export function createFramePipeline(renderer: WebGPURenderer, compiling: () => boolean = () => false): FramePipeline {
  let built: Built | null = null;
  let stage: Stage | null = null;
  let stages = 0;
  let plan = planPipeline(null, {} as QualitySettings);
  let builds = 0;
  let direct = true;
  const release = (): void => {
    built?.dispose();
    built = null;
    stage?.dispose();
    stage = null;
  };
  /** What the late layer's drawings were last prepared for: the first rain then compiles nothing. */
  let prepared = "";
  let preparedLate: LateLayer | null = null;
  let preparing = false;
  const prepareLate = (late: LateLayer, parent: Scene, camera: Camera): void => {
    const key = `${direct ? "direct" : stages}:${late.root.children.map((child) => child.id).join(",")}`;
    // While another compile runs it waits for a later frame.
    if ((late === preparedLate && key === prepared) || preparing || compiling()) return;
    preparedLate = late;
    prepared = key;
    if (late.root.children.length === 0) return;
    const children = [...late.root.children], visible = children.map((child) => child.visible);
    preparing = true;
    const settle = (): void => {
      clearTimeout(stall);
      if (late === preparedLate && key === prepared) preparing = false;
      for (const child of children) late.prepared.add(child);
    };
    const stall = setTimeout(settle, LATE_STALL_MS);
    const previousTarget = renderer.getRenderTarget(), previousMrt = renderer.getMRT();
    for (const child of late.root.children) child.visible = true;
    try {
      if (!direct && stage?.latePass) { renderer.setRenderTarget(stage.latePass.renderTarget); renderer.setMRT(null); }
      // The state is taken before the first await; visibility is put back at once.
      // compileAsync leaves its captured target and MRT behind when it ends, as `compile` below knows.
      void renderer.compileAsync(late.root, camera, parent)
        .catch((error: unknown) => console.warn("Late layer not prepared", error))
        .finally(() => { renderer.setRenderTarget(previousTarget); renderer.setMRT(previousMrt); settle(); });
    } finally {
      children.forEach((child, i) => { child.visible = visible[i]!; });
      renderer.setRenderTarget(previousTarget);
      renderer.setMRT(previousMrt);
    }
  };
  return {
    get preparing() { return preparing; },
    compile(objects, scene, camera, progress) {
      // Capture the actual scene pass's MRT/depth/sample formats. Restore
      // renderer state immediately; compileAsync captures it before yielding.
      const previousTarget = renderer.getRenderTarget(), previousMrt = renderer.getMRT();
      try {
        if (!direct && stage) { renderer.setRenderTarget(stage.scenePass.renderTarget); renderer.setMRT(stage.scenePass.getMRT()); }
        return renderer.compileAsync(objects, camera, scene, progress).then(() => {}).finally(() => {
          renderer.setRenderTarget(previousTarget); renderer.setMRT(previousMrt);
        });
      } finally { renderer.setRenderTarget(previousTarget); renderer.setMRT(previousMrt); }
    },
    render(scene, camera, frame, quality, late = null, underwater = null) {
      // Decide before allocating the diffuse target so Rendering stats report the actual AO pass.
      const ssgiSupported = quality.ssgiAllowed && camera instanceof PerspectiveCamera && renderer.hasFeature("rg11b10ufloat-renderable");
      plan = planPipeline(frame.postProcess, quality, ssgiSupported);
      const toneMapping = TONE_MAPPINGS[frame.toneMapping];
      if (renderer.toneMapping !== toneMapping) renderer.toneMapping = toneMapping;
      renderer.toneMappingExposure = frame.exposure;
      if ((plan.direct || !frame.postProcess) && !underwater?.active) {
        release();
        direct = true;
        if (late) {
          if (late.root.parent !== scene) scene.add(late.root);
          late.setSceneDepth(null);
          prepareLate(late, scene, camera);
        }
        renderer.render(scene, camera);
        return;
      }
      direct = false;
      if (!built || !planFits(built.plan, plan) || built.scene !== scene || built.camera !== camera || built.late !== late || built.underwater !== underwater
        || (plan.passes.includes("ssr") && built.environment !== scene.environment)) {
        if (stage && stage.key === stageKey(plan) && stage.scene === scene && stage.camera === camera && stage.late === late) built?.dispose();
        else {
          release();
          stage = createStage(scene, camera, plan, late);
          stages += 1;
        }
        built = build(renderer, stage, plan, underwater);
        builds += 1;
      }
      if (late) {
        if (late.root.parent !== late.scene) late.scene.add(late.root);
        late.scene.fogNode = scene.fogNode;
        late.setSceneDepth(built.depth);
      }
      if (frame.postProcess) built.update(frame.postProcess, plan);
      built.pipeline.render();
      // Once the pass has set its target up (its formats are the renderer's only then).
      if (late) prepareLate(late, late.scene, camera);
    },
    get plan() {
      return plan;
    },
    get builds() {
      return builds;
    },
    get sceneDepth() {
      return direct || !built ? null : built.depth;
    },
    dispose: release,
  };
}
