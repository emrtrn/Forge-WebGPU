// The shading terms a crown family's meshes and impostor share (vegetation
// plan PG5b, §9.8; plantDrawing.ts, impostorMaterial.ts).

import { cameraViewMatrix, dot, float, hash, max, min, mix, normalize, uniform, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

/**
 * Dev A/B of a crown's shading terms (PG3b crown clump diagnosis, `__forgeDev.crownTerms`), 1 on / 0 off, for
 * meshes and impostors alike: the crown shade, the leaves' normal map, the light let through and the direct light
 * on leaves, the leaves' normals and their colour. Uniforms: switching compiles nothing.
 */
export interface CrownTerms {
  readonly shade: number; readonly normalMap: number; readonly through: number; readonly sun: number;
  /** 0: leaves lit as if facing straight up (no normal-dependent light at all). */
  readonly normals: number;
  /** 0: leaves one flat green (no texture or per-leaf colour). */
  readonly albedo: number;
}
const TERM_KEYS = ["shade", "normalMap", "through", "sun", "normals", "albedo"] as const;
export const crownTerms = { shade: uniform(1), normalMap: uniform(1), through: uniform(1), sun: uniform(1), normals: uniform(1), albedo: uniform(1) };
export function setCrownTerms(terms: Partial<CrownTerms>): CrownTerms {
  for (const key of TERM_KEYS) if (terms[key] !== undefined) crownTerms[key].value = terms[key];
  return Object.fromEntries(TERM_KEYS.map((key) => [key, crownTerms[key].value])) as unknown as CrownTerms;
}
/** crownTerms.albedo: the leaf colour, or one flat green (sRGB-ish mean of the starter leaves, linear). */
export const termAlbedo = (rgb: Node<"vec3">): Node<"vec3"> => mix(vec3(0.09, 0.2, 0.05), rgb, crownTerms.albedo);
/** crownTerms.normals: a world normal, or straight up. */
export const termNormal = (normal: Node<"vec3">): Node<"vec3"> => mix(vec3(0, 1, 0), normal, crownTerms.normals);
/** The same for a view-space normal. */
export const termNormalView = (normal: Node<"vec3">): Node<"vec3"> =>
  normalize(mix(cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz, normal, crownTerms.normals));

/** What a place in the crown keeps of its colour: `light` 1 outside, small in the core. */
export const crownShade = (light: Node<"float">, depth: Node<"float">): Node<"float"> => mix(float(1), light.mul(0.6).add(0.4), depth.mul(crownTerms.shade));
/**
 * The season's colour on a leaf. A tint multiplied into green only darkens it (orange on green is brown): the more
 * saturated the tint, the more it takes the leaf's brightness instead of its colour. White leaves the leaf as it is.
 */
export function seasonTint(leaf: Node<"vec3">, tint: Node<"vec3">): Node<"vec3"> {
  const high = max(tint.x, max(tint.y, tint.z)), low = min(tint.x, min(tint.y, tint.z));
  const saturation = high.sub(low).div(high.max(1e-4));
  const bright = dot(leaf, vec3(0.2126, 0.7152, 0.0722)).mul(1.7);
  return mix(leaf.mul(tint), tint.mul(bright), saturation);
}
/** The colour of the light a leaf lets through. */
export const throughColor = (leaf: Node<"vec3">, translucency: Node<"float">): Node<"vec3"> => leaf.mul(vec3(1.3, 1.2, 0.55)).mul(translucency);
/** An instance's own tone: a little lighter or darker, a little warmer or cooler. */
export function instanceTone(seed: Node<"uint">): Node<"vec3"> {
  const tone = float(0.9).add(hash(seed.add(17)).mul(0.2)), warm = hash(seed.add(41)).sub(0.5).mul(0.16);
  return vec3(tone.add(warm), tone, tone.sub(warm.mul(0.6)));
}
