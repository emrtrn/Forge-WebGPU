// A transparent surface writes the scene pass's normal and reflection targets whole: they do not blend, so where
// it is all but clear it would cut the ground's own reflection off along its edge. Such a material says here what
// lies under it and how much of that shows; the scene pass writes the mix (renderPipeline.ts).
import type { Material, Node } from "three/webgpu";

export interface GroundFilm {
  /** 0 the surface alone … 1 the ground alone. */
  readonly share: Node<"float">;
  readonly roughness: Node<"float">;
  /** View space. */
  readonly normal: Node<"vec3">;
}

const films = new WeakMap<Material, GroundFilm>();

export function setGroundFilm(material: Material, film: GroundFilm): void {
  films.set(material, film);
}

export function groundFilmOf(material: Material | undefined): GroundFilm | null {
  return (material && films.get(material)) ?? null;
}
