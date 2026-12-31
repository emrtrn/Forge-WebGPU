// A road that lies on the ground, seen from far (settlement plan PSL.8). The ground is drawn coarser with distance
// (CDLOD: a 2 m grid near, 8 m from half a kilometre, 16 m from one), so on a hill it cuts through a road that lies
// four centimetres above the true one. The road's vertices therefore rise with their distance from the camera, by an
// angle: about one pixel at 1080p, at every distance. Raised upwards, not pulled along the view ray: a pull that
// clears the same error on a slope would draw the road over the cars and people on it.
//
// Measured on the hill settlement (48 eyes at 1.7, 15, 80 and 400 m, road points at 150 m and more): the road the
// ground hid falls from 7-26 % to 0.2 %, and road behind a hill shows by at most four pixels at the crest.

import { cameraPosition, cameraProjectionMatrix, distance, float, modelWorldMatrix, positionLocal, vec3, vec4 } from "three/tsl";
import { NodeMaterial, type Material, type Node } from "three/webgpu";
import { offsetPosition } from "./displacement.ts";
import { setSurfaceDamageMasks, surfaceDamageMasks } from "./surfaceDamage.ts";

export const ROAD_WEAR = "forgeRoadWear";

/** Metres from the camera to where the ground is drawn as it is (terrainLod.ts: the first blend starts at 179 m). */
export const LIFT_FROM = 100;
/** Metres of rise per metre beyond that. */
export const LIFT_PER_METRE = 0.0012;

/** Only road chunks carry traffic. The structures beside them share the lift. */
export function liftedRoadMaterial(source: Material, wear = false): Material | null {
  if (!(source instanceof NodeMaterial) && !wear) return null;
  const copy = source.clone();
  copy.name = source.name;
  if (wear) copy.userData[ROAD_WEAR] = true;
  // The copy holds no textures of its own (surfaceMaterials.ts releases them with the source).
  delete copy.userData.forgeTextureKeys;
  if (!(copy instanceof NodeMaterial) || !(source instanceof NodeMaterial)) return copy;
  const damage = surfaceDamageMasks(source);
  if (damage) setSurfaceDamageMasks(copy, damage);
  const base = (source.positionNode as Node<"vec3"> | null) ?? positionLocal;
  const away = distance(cameraPosition, modelWorldMatrix.mul(vec4(base, 1)).xyz);
  // Zero for a parallel view (shadow, rain cover): its distance says nothing about the ground's grid, and its last matrix entry is 1.
  const perspective = float(1).sub((cameraProjectionMatrix as unknown as { element(i: number): { element(i: number): Node<"float"> } }).element(3).element(3));
  const lift = away.sub(LIFT_FROM).max(0).mul(LIFT_PER_METRE).mul(perspective);
  copy.positionNode = offsetPosition(base, vec3(0, lift, 0));
  return copy;
}
