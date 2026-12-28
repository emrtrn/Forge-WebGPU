// Where a placement's colour shows on a material (buildings plan PB2, §6.6): everywhere (the default), nowhere
// (a roof, joinery), or where the model's `_TINT` attribute says so (a house's plaster, not its stone). three
// multiplies the whole surface by an InstancedMesh's instance colour, so the masked material divides it out again
// where it does not belong; the GPU-driven path multiplies by `maskedPlacementColor` itself. HLOD bakes the same rule
// (tools/world/hlodBuild.ts).

import type { Color, Material, Node } from "three/webgpu";
import { attribute, float, Fn, instanceColor, mix, vec3 } from "three/tsl";

export const PLACEMENT_COLOR_MODES = ["all", "mask", "none"] as const;
export type PlacementColorMode = (typeof PLACEMENT_COLOR_MODES)[number];

const MATERIAL_PLACEMENT_COLOR_KEY = "forgePlacementColor";
/** The glTF attribute `_TINT` (three's loader keeps custom attributes lower-cased): 1 takes the colour, 0 does not. */
export const TINT_ATTRIBUTE = "_tint";
/** Below this an instance colour cannot be divided out of the surface it masks. */
const LEAST = 1 / 1024;

type Vec3Node = Node<"vec3">;
interface Builder { readonly geometry?: { hasAttribute(name: string): boolean }; readonly object?: { readonly instanceColor?: unknown } }

export function setPlacementColorMode(material: Material, mode: PlacementColorMode): void {
  if (mode !== "all") material.userData[MATERIAL_PLACEMENT_COLOR_KEY] = mode;
}

export function placementColorMode(material: Material | Material[] | undefined): PlacementColorMode {
  const mode = (Array.isArray(material) ? material[0] : material)?.userData[MATERIAL_PLACEMENT_COLOR_KEY] as PlacementColorMode | undefined;
  return mode ?? "all";
}

/** The colour written for an instance of a masked material. */
export const maskableColor = (color: Color): Color => color.setRGB(Math.max(LEAST, color.r), Math.max(LEAST, color.g), Math.max(LEAST, color.b));

/** `color` where the model takes it, white elsewhere; a model without the attribute takes it everywhere. `coat`: the share of the surface that still has its paint. */
export function maskedPlacementColor(color: Vec3Node, coat: Node<"float"> = float(1)): Vec3Node {
  return Fn((builder) => ((builder as unknown as Builder).geometry?.hasAttribute(TINT_ATTRIBUTE) === true
    ? mix(vec3(1), color, attribute<"float">(TINT_ATTRIBUTE, "float").mul(coat)) : color))() as unknown as Vec3Node;
}

/** Undoes three's instance colour on the parts of a masked material that keep their own. */
export function withoutInstanceColor(surface: Vec3Node, coat?: Node<"float">): Vec3Node {
  return Fn((builder) => ((builder as unknown as Builder).object?.instanceColor
    ? surface.mul(maskedPlacementColor(instanceColor as unknown as Vec3Node, coat).div(instanceColor)) : surface.mul(float(1))))() as unknown as Vec3Node;
}
