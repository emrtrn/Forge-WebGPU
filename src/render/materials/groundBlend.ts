// A rock's terrain contact band, applied before the world's surface weather. With the `vertex` mask
// (roads plan PRI.2, PRI-K3) the band is the model's `_GROUNDBLEND` attribute instead of the height above
// the ground: a road module's edge strip takes the terrain's colour there, 0 on the surface, 1 at its rim.

import { attribute, cameraViewMatrix, diffuseColor, dot, faceDirection, float, materialReference, mix, normalWorldGeometry, positionWorld, select, smoothstep, vec4 } from "three/tsl";
import type { MeshStandardNodeMaterial, Node } from "three/webgpu";
import { detailNoise } from "./terrainDetail.ts";
import type { SampleTerrainSurface } from "./terrainSurfaceSample.ts";

export const MATERIAL_GROUND_BLEND_KEY = "forgeGroundBlend";

export interface GroundBlend {
  readonly enabled: boolean;
  readonly height: number;
  readonly strength: number;
  readonly breakup: number;
  readonly normal: number;
  /** Absent on settings written before PRI.2: `height`. */
  readonly mask?: GroundBlendMask;
}

export type GroundBlendMask = "height" | "vertex";

/** The glTF attribute a `vertex` mask reads (three's loader keeps custom attributes lower-cased). */
export const GROUND_BLEND_ATTRIBUTE = "_groundblend";

const key = MATERIAL_GROUND_BLEND_KEY;
const parameter = (name: string) => materialReference(`${key}${name}`, "float") as unknown as Node<"float">;
const height = parameter("Height");
const strength = parameter("Strength");
const breakup = parameter("Breakup");
const normal = parameter("Normal");

export function bindGroundBlend(material: MeshStandardNodeMaterial, data: GroundBlend): void {
  Object.assign(material, {
    [`${key}Height`]: data.height, [`${key}Strength`]: data.strength,
    [`${key}Breakup`]: data.breakup, [`${key}Normal`]: data.normal,
  });
}

export function createGroundBlend(sample: SampleTerrainSurface, mask: GroundBlendMask = "height") {
  const ground = sample(positionWorld);
  const noise: Node<"float"> = detailNoise(positionWorld.xz.mul(3));
  let weight: Node<"float">;
  if (mask === "vertex") {
    // The rim reaches the ground colour; breakup moves where the strip turns, so the edge is not a ruled line.
    const edge = attribute<"float">(GROUND_BLEND_ATTRIBUTE, "float");
    const shifted = edge.add(edge.mul(float(1).sub(edge)).mul(breakup).mul(noise.sub(0.5)));
    weight = smoothstep(0, 1, shifted).mul(strength).mul(ground.weight).toVar();
  } else {
    const above = positionWorld.y.sub(ground.height);
    const band = height.mul(float(1).add(breakup.mul(noise)));
    const up = normalWorldGeometry.y.mul(faceDirection);
    // A boulder meets the ground on steep and undercut faces, so those keep most of the band.
    const facing = smoothstep(-0.2, 0.8, up).mul(0.25).add(0.75);
    weight = float(1).sub(smoothstep(0, band, above)).mul(strength).mul(ground.weight).mul(facing).toVar();
  }
  return {
    diffuse() {
      diffuseColor.assign(vec4(mix(diffuseColor.rgb, ground.albedo, weight), diffuseColor.a));
    },
    roughness: (base: Node<"float">) => mix(base, ground.roughness, weight),
    metalness: (base: Node<"float">) => mix(base, float(0), weight),
    normal(base: Node<"vec3">) {
      const amount = weight.mul(normal);
      // The cache normal is already in world space, so only the camera rotates it.
      const groundView = cameraViewMatrix.mul(vec4(ground.normal, 0)).xyz;
      const blended = mix(base, groundView, amount).toVar();
      return select(amount.greaterThan(0).and(dot(blended, blended).greaterThan(1e-10)), blended.normalize(), base);
    },
  };
}
