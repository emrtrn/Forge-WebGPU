// Forge staticDetailCulling / foliageFade, expressed as TSL mask slots.
// The per-instance origin/scale excludes the model's own node transforms.
import { Vector2, Vector3, type Camera, type InstancedMesh, type InstancedBufferAttribute, type Material, type NodeMaterial, type Node } from "three/webgpu";
import * as TSL from "three/tsl";
import { bool, distance, dot, float, fract, max, screenCoordinate, smoothstep, uniform, varying, vec2 } from "three/tsl";
import { NO_CULL_DISTANCE } from "../../engine/world/instanceCulling.ts";
import { CASTER_FADE_START } from "../../engine/world/shadowCasters.ts";
import { detailCullWindow } from "../../engine/world/detailCulling.ts";

/** The screen-door threshold of the dither fade (interleaved gradient noise); the GPU-driven batches share it. */
export const detailFadeDither = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));

// r187 binds referenceAttribute per render object, like instanceMatrix. A
// captured attribute or uniform per batch otherwise makes every clone a new
// shader graph, including the main pass of a shadow-only fade.
interface FadeMesh extends InstancedMesh {
  forgePlacements: InstancedBufferAttribute;
  forgeDetail: { origin: Vector3; range: Vector2 };
  forgeCaster: { origin: Vector3; cameras: ReadonlySet<Camera> | null; end: number };
}
// The r187 TSL entry point exports this accessor but its declarations omit it.
const { referenceAttribute } = TSL as unknown as { referenceAttribute(name: string, type: "vec4"): Node<"vec4"> };
const placement = varying(referenceAttribute("forgePlacements", "vec4"));
const eye = uniform(new Vector3()).onObjectUpdate(({ object }) => (object as FadeMesh).forgeDetail.origin);
const windowRange = uniform(new Vector2()).onObjectUpdate(({ object }) => (object as FadeMesh).forgeDetail.range);
const scaledDistance = distance(eye, placement.xyz).div(max(placement.w, 0.000001));
const keepsDetail = smoothstep(windowRange.x, windowRange.y, scaledDistance).lessThanEqual(detailFadeDither);
const casterEye = uniform(new Vector3()).onObjectUpdate(({ object }) => (object as FadeMesh).forgeCaster.origin);
const end = uniform(NO_CULL_DISTANCE).onObjectUpdate(({ object, camera }) => {
  const caster = (object as FadeMesh).forgeCaster;
  return caster.end > 0 && camera && caster.cameras?.has(camera) ? caster.end : NO_CULL_DISTANCE;
});
const keepsCaster = smoothstep(end.mul(CASTER_FADE_START), end, distance(casterEye, placement.xyz)).lessThanEqual(detailFadeDither);
const keepsBoth = keepsDetail.and(keepsCaster);

export function createDetailFade(distanceAtScaleOne: number, placements: InstancedBufferAttribute) {
  const detail = { origin: new Vector3(), range: new Vector2(...detailCullWindow(distanceAtScaleOne, 1)) };
  const clones = new Map<Material, Material>();
  return {
    bind(mesh: InstancedMesh) { Object.assign(mesh, { forgePlacements: placements, forgeDetail: detail }); },
    material(source: Material): Material {
      if (!(source as NodeMaterial).isNodeMaterial) return source;
      const existing = clones.get(source); if (existing) return existing;
      const clone = source.clone() as NodeMaterial;
      if (clone.isNodeMaterial) {
        clone.maskNode = clone.maskNode ? bool(clone.maskNode as Node<"bool">).and(keepsDetail) : keepsDetail;
        clone.maskShadowNode = clone.maskShadowNode ? bool(clone.maskShadowNode as Node<"bool">).and(keepsDetail) : keepsDetail;
      }
      clones.set(source, clone); return clone;
    },
    update(camera: Vector3, qualityScale: number) {
      detail.origin.copy(camera); detail.range.set(...detailCullWindow(distanceAtScaleOne, qualityScale));
    },
    dispose() { for (const clone of clones.values()) clone.dispose(); clones.clear(); },
  };
}

/** Fade a class-limited instanced caster only in the sun's actual shadow passes. */
export function createCasterFade(placements: InstancedBufferAttribute) {
  const caster: FadeMesh["forgeCaster"] = { origin: new Vector3(), cameras: null, end: 0 };
  const clones = new Map<Material, Material>();
  return {
    bind(mesh: InstancedMesh) { Object.assign(mesh, { forgePlacements: placements, forgeCaster: caster }); },
    material(source: Material): Material {
      if (!(source as NodeMaterial).isNodeMaterial) return source;
      const existing = clones.get(source);
      if (existing) return existing;
      const clone = source.clone() as NodeMaterial;
      clone.maskShadowNode = clone.maskShadowNode === keepsDetail ? keepsBoth
        : clone.maskShadowNode ? bool(clone.maskShadowNode as Node<"bool">).and(keepsCaster) : keepsCaster;
      clones.set(source, clone);
      return clone;
    },
    update(cameraOrigin: Vector3, sunCameras: ReadonlySet<Camera>, endDistance: number) {
      caster.origin.copy(cameraOrigin);
      caster.cameras = sunCameras;
      caster.end = endDistance;
    },
    dispose() { for (const clone of clones.values()) clone.dispose(); clones.clear(); },
  };
}
