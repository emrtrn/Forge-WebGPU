// A smooth surface asks for screen-space reflections by its roughness (renderPipeline.ts). One that is smooth but
// shows nothing recognisable says so here: it keeps the sky's reflection, without tracing the frame for each pixel.
import type { Material, Node } from "three/webgpu";

const shares = new WeakMap<Material, Node<"float">>();

/** `share`: 0 the sky alone … 1 what the roughness asks for. */
export function setScreenReflections(material: Material, share: Node<"float">): void {
  shares.set(material, share);
}

export function screenReflectionsOf(material: Material | undefined): Node<"float"> | null {
  return (material && shares.get(material)) ?? null;
}
