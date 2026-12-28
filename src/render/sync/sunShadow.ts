// Directional shadows (plan phase 3 step 3, architecture §4.9).
//
// - A sun with Cascaded Shadows casts through three's CSMShadowNode with Forge
//   WebGL's splits (engine/world/sunCascades: practical split, lambda 0.75,
//   near 1 m, distance 200 m x the quality's shadowDistanceScale, 100 m light
//   margin). The node takes the rendering camera itself in its setup; the
//   camera is never assigned by hand (that skips its init and the shadow
//   receivers vanish, phase 1 finding).
// - Every other shadow-casting directional light uses one map that follows
//   the camera (Forge's engine/render-three/sunFollowShadow.ts, rewritten on
//   three/webgpu): re-centred ahead of the camera every frame and texel
//   snapped in light space (engine/world/followShadow), half extent 60 m x
//   shadowDistanceScale. Forge's third mode, one map fitted to the level's
//   bounds, is not kept (design decision: cascades or the follow map).
// - Depth bias -0.0005 (Forge's SHADOW_DEPTH_BIAS; with reversed depth three
//   flips the comparison itself), normal bias 0.02, the follow map included.
//   Forge gave the follow map a 2 cm world bias (-0.02 / its 300 m depth
//   range); on WebGPU that showed acne across a lit floor on the real GPU
//   (phase 3 step 3 smoke), so it keeps the shared -0.0005 (about 15 cm over
//   300 m, the phase 1 spike's value).
// - The cascades take Forge's per-cascade values instead (its
//   engine/render-three/sunCascadeShadow.ts): a depth range fitted to the
//   cascade (the light margin plus the cascade's width, not three's default
//   0.5..500 m), a 2 cm world depth bias over that range and a normal bias of
//   0.75 of the cascade's texel. CSMShadowNode clones the sun's shadow and
//   multiplies its bias by (cascade + 1): over 500 m that was 25 / 50 / 75 cm,
//   which lifted the shadow off its caster's foot (L03's cube). The fit runs
//   whenever the node refits its frustums, which it now also does when the
//   camera's projection changes (a resized viewport).
//
// With shadowCascadeStagger, the cull schedules the distant maps in two
// groups. A reused map retains the exact matrix it was drawn with.

import { CSMShadowNode } from "three/examples/jsm/csm/CSMShadowNode.js";
import { Matrix4, Vector3, type DirectionalLight, type DirectionalLightShadow, type Light, type NodeFrame, type Object3D, type PointLight, type SpotLight } from "three/webgpu";
import { computeFollowShadowFrame } from "../../engine/world/followShadow.ts";
import { computeCascadeSplits, SUN_CASCADE_DEPTH_MARGIN, SUN_CASCADE_NEAR, SUN_CASCADE_SPLIT_LAMBDA } from "../../engine/world/sunCascades.ts";
import { releaseBoundedFollowShadow, useBoundedFollowShadow } from "./boundedShadow.ts";

export const SHADOW_DEPTH_BIAS = -0.0005;
export const SHADOW_NORMAL_BIAS = 0.02;
/** Half width of the follow map before the quality's shadowDistanceScale (Forge). */
export const FOLLOW_SHADOW_HALF_EXTENT = 60;
/** Reach toward and away from the light around the focus, metres (Forge). */
export const FOLLOW_SHADOW_DEPTH = 150;
/** How far ahead of the camera (x half extent) the follow map is centred (Forge). */
const FOLLOW_SHADOW_LEAD = 0.5;
/** World depth bias of every cascade, metres (Forge's CASCADE_BIAS_METERS). */
export const CASCADE_BIAS_METERS = 0.02;
/** Normal bias of a cascade, in that cascade's texels (Forge). */
export const CASCADE_NORMAL_BIAS_TEXELS = 0.75;

type ShadowLight = DirectionalLight | PointLight | SpotLight;

/** Map size and biases of a shadow-casting light; a new size drops the old map. */
export function configureShadow(light: ShadowLight, mapSize: number): void {
  if (light.shadow.mapSize.width !== mapSize) {
    light.shadow.mapSize.set(mapSize, mapSize);
    light.shadow.map?.dispose();
    light.shadow.map = null;
    light.shadow.needsUpdate = true;
  }
  light.shadow.bias = SHADOW_DEPTH_BIAS;
  light.shadow.normalBias = SHADOW_NORMAL_BIAS;
}

const lightWorld = new Vector3();
const targetWorld = new Vector3();
const forward = new Vector3();
const scratch = new Vector3();

function setWorldPosition(object: Object3D, world: readonly [number, number, number]): void {
  const position = scratch.set(world[0], world[1], world[2]);
  if (object.parent) {
    object.parent.updateWorldMatrix(true, false);
    object.parent.worldToLocal(position);
  }
  object.position.copy(position);
  object.updateMatrixWorld(true);
}

/**
 * Re-centres `light`'s shadow frustum on a point ahead of the camera along its
 * horizontal forward; light and target move together along the light
 * direction, so the lighting does not change. False when the light has no
 * usable direction (it is left alone).
 */
export function updateFollowShadow(light: DirectionalLight, cameraPosition: Vector3, cameraForward: Vector3, halfExtent: number): boolean {
  light.updateWorldMatrix(true, false);
  light.target.updateWorldMatrix(true, false);
  light.getWorldPosition(lightWorld);
  light.target.getWorldPosition(targetWorld);
  forward.set(cameraForward.x, 0, cameraForward.z);
  if (forward.lengthSq() > 1e-8) forward.normalize();
  const focus = forward.multiplyScalar(halfExtent * FOLLOW_SHADOW_LEAD).add(cameraPosition);
  const frame = computeFollowShadowFrame({
    lightDirection: [targetWorld.x - lightWorld.x, targetWorld.y - lightWorld.y, targetWorld.z - lightWorld.z],
    focus: [focus.x, focus.y, focus.z],
    halfExtent,
    mapSize: light.shadow.mapSize.width,
    depthAbove: FOLLOW_SHADOW_DEPTH,
    depthBelow: FOLLOW_SHADOW_DEPTH,
  });
  if (!frame) return false;
  useBoundedFollowShadow(light);
  setWorldPosition(light, frame.position);
  setWorldPosition(light.target, frame.target);
  const camera = light.shadow.camera;
  camera.left = frame.left;
  camera.right = frame.right;
  camera.top = frame.top;
  camera.bottom = frame.bottom;
  camera.near = frame.near;
  camera.far = frame.far;
  camera.updateProjectionMatrix();
  return true;
}

/** The cascades of one sun: built for a count / distance / map size, rebuilt when one changes. */
export interface SunCascades {
  /** Cascades for this frame's quality; false (and inactive) below 2. */
  apply(count: number, distance: number, mapSize: number, stagger?: boolean): boolean;
  readonly active: boolean;
  deactivate(): void;
}

/**
 * Fits each cascade's shadow camera depth to its cascade and sets Forge's
 * biases: near 0, far = light margin + the cascade's width (the node puts the
 * light `lightMargin` past the nearest point of a slice no deeper than its
 * width), depth bias {@link CASCADE_BIAS_METERS} over that range, normal bias
 * {@link CASCADE_NORMAL_BIAS_TEXELS} texels. Run after the node sized the
 * cascades (left / right).
 */
export function fitCascadeShadows(lights: readonly { shadow?: DirectionalLightShadow }[], lightMargin: number): void {
  for (const { shadow } of lights) {
    if (!shadow) continue;
    const camera = shadow.camera;
    const width = camera.right - camera.left;
    camera.near = 0;
    camera.far = lightMargin + width;
    camera.updateProjectionMatrix();
    shadow.bias = -CASCADE_BIAS_METERS / (camera.far - camera.near);
    shadow.normalBias = (width / shadow.mapSize.width) * CASCADE_NORMAL_BIAS_TEXELS;
  }
}

/**
 * True when two projections differ at most by where the image centre lies.
 * TRAA moves it by a sub-pixel view offset while the scene draws, which is no
 * reason to refit: the off-centre terms (elements 8 and 9; 12 and 13 of an
 * orthographic projection) are left out, the rest compared up to the rounding
 * the offset leaves behind.
 */
function sameLens(fitted: Matrix4, current: Matrix4): boolean {
  const first = current.elements[15] === 0 ? 8 : 12;
  return current.elements.every((value, index) =>
    index === first || index === first + 1 || Math.abs(value - fitted.elements[index]!) <= 1e-9 * Math.max(1, Math.abs(value)));
}

/**
 * CSMShadowNode with Forge's per-cascade depth fit and biases, refitted when
 * the camera's projection changes (the node itself fits once, at setup).
 */
export class SunCascadeShadowNode extends CSMShadowNode {
  private readonly fittedProjection = new Matrix4();
  stagger = false;
  private alternate = 0;
  private readonly lastView = new Matrix4();
  private readonly lastSun = new Vector3();
  private readonly sunDirection = new Vector3();

  /** Called once by the host's cull, never by nested reflection or compilation passes.
   * Keep the near cascade current. Camera cuts and lighting changes refresh all maps. */
  scheduleMaps(): void {
    if (!this.camera) return;
    const view = this.camera.matrixWorld;
    const a = view.elements, b = this.lastView.elements;
    const sun = this.light as DirectionalLight;
    const direction = this.sunDirection.subVectors(sun.target.position, sun.position).normalize();
    const reset = !this.alternate || Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) > 2
      || a[8] * b[8] + a[9] * b[9] + a[10] * b[10] < 0.995 || this.lastSun.dot(direction) < 0.99999;
    this.lastView.copy(view);
    this.lastSun.copy(direction);
    for (const [index, light] of this.lights.entries()) {
      const shadow = light.shadow!;
      shadow.autoUpdate = !this.stagger;
      if (this.stagger && (reset || !shadow.map || index === 0 || index % 2 === this.alternate % 2)) shadow.needsUpdate = true;
    }
    this.alternate = this.stagger ? (this.alternate === 1 ? 2 : 1) : 0;
  }

  override updateFrustums(): void {
    this.alternate = 0;
    super.updateFrustums();
    fitCascadeShadows(this.lights, this.lightMargin);
    if (this.camera) this.fittedProjection.copy(this.camera.projectionMatrix);
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    if (this.camera && !sameLens(this.fittedProjection, this.camera.projectionMatrix)) this.updateFrustums();
    return super.updateBefore(frame);
  }
}

export function createSunCascades(light: DirectionalLight): SunCascades {
  let node: SunCascadeShadowNode | null = null;
  let key = "";
  const deactivate = (): void => {
    if (!node) return;
    delete (light.shadow as { shadowNode?: unknown }).shadowNode;
    node.dispose();
    node = null;
    key = "";
  };
  return {
    apply(count, distance, mapSize, stagger = false) {
      if (count < 2) {
        deactivate();
        return false;
      }
      const next = `${count}|${distance}|${mapSize}`;
      if (node && next === key) {
        node.stagger = stagger;
        return true;
      }
      deactivate();
      releaseBoundedFollowShadow(light);
      configureShadow(light, mapSize);
      node = new SunCascadeShadowNode(light as unknown as ConstructorParameters<typeof CSMShadowNode>[0], {
        cascades: count,
        maxFar: distance,
        mode: "custom",
        lightMargin: SUN_CASCADE_DEPTH_MARGIN,
        customSplitsCallback: (cascades: number, _near: number, far: number, breaks: number[]) => {
          const splits = computeCascadeSplits(cascades, SUN_CASCADE_NEAR, far, SUN_CASCADE_SPLIT_LAMBDA);
          for (let index = 0; index < cascades - 1; index += 1) breaks.push(splits[index]! / far);
          breaks.push(1);
        },
      });
      node.fade = true;
      node.stagger = stagger;
      (light.shadow as { shadowNode?: unknown }).shadowNode = node;
      key = next;
      return true;
    },
    get active() {
      return node !== null;
    },
    deactivate,
  };
}

export function isShadowLight(light: Light): light is ShadowLight {
  return (light as { shadow?: unknown }).shadow !== undefined;
}
