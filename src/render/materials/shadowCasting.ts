// Which surfaces can cast a shadow (Forge WebGL's shadowCasting.ts, `27514808`).
// A shadow map has no notion of opacity: window glass would block the sun like
// a wall. A mesh whose materials are all see-through (`transparent`, opacity
// below 1) never casts, whatever its component's `castShadow` says. Leaf cards
// that blend only at their texture's alpha (opacity 1) keep casting.

import type { Material } from "three/webgpu";

export function canCastShadow(material: Material | readonly Material[]): boolean {
  const materials = Array.isArray(material) ? material as readonly Material[] : [material as Material];
  return materials.length === 0 || materials.some((one) => !(one.transparent && one.opacity < 1));
}
