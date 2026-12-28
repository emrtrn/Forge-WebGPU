// Where a placement's colour shows on a material (buildings plan PB2, §6.6): everywhere (the default), nowhere
// (a roof, joinery), or where the model's `_TINT` attribute says so (a house's plaster, not its stone). three
// multiplies the whole surface by an InstancedMesh's instance colour, so the masked material divides it out again
// where it does not belong. HLOD bakes the same rule (tools/world/hlodBuild.ts).
//
// The same colour carries how worn a placement is (PB3b, `forge.staticMesh` `wear`) to a material that wears: in steps
// above any colour, on red. An attribute of its own would pass three's eight vertex buffers and cost every batch a
// program of its own.

import type { BufferAttribute, BufferGeometry, Color, Material, Mesh, Node, Object3D } from "three/webgpu";
import { attribute, float, floor, Fn, instanceColor, mix, step, vec3 } from "three/tsl";

export const PLACEMENT_COLOR_MODES = ["all", "mask", "none"] as const;
export type PlacementColorMode = (typeof PLACEMENT_COLOR_MODES)[number];

const MATERIAL_PLACEMENT_COLOR_KEY = "forgePlacementColor", MATERIAL_WEARS_KEY = "forgeWears";
/** The glTF attribute `_TINT` (three's loader keeps custom attributes lower-cased): 1 takes the colour, 0 does not. */
export const TINT_ATTRIBUTE = "_tint";
/** `_WEAR` (surfaceWear.ts). Loaded, its first value holds the tint too (`foldTint`). */
export const WEAR_ATTRIBUTE = "_wear";
/** What `foldTint` adds to a wear kind where the colour shows; kinds are whole numbers. */
const TINT_SHARE = 0.25;
/** Below this an instance colour cannot be divided out of the surface it masks. */
const LEAST = 1 / 1024;
/** Red's room for the colour, and the steps of wear above it. */
const WEAR_UNIT = 8, WEAR_STEPS = 16;

type Vec3Node = Node<"vec3">;
type FloatNode = Node<"float">;
interface Builder { readonly geometry?: { hasAttribute(name: string): boolean }; readonly object?: { readonly instanceColor?: unknown } }

export function setPlacementColorMode(material: Material, mode: PlacementColorMode): void {
  if (mode !== "all") material.userData[MATERIAL_PLACEMENT_COLOR_KEY] = mode;
}

const first = (material: Material | Material[] | undefined): Material | undefined => (Array.isArray(material) ? material[0] : material);

export function placementColorMode(material: Material | Material[] | undefined): PlacementColorMode {
  return (first(material)?.userData[MATERIAL_PLACEMENT_COLOR_KEY] as PlacementColorMode | undefined) ?? "all";
}

/** The material reads its placements' wear. */
export function setMaterialWears(material: Material): void { material.userData[MATERIAL_WEARS_KEY] = true; }
export const materialWears = (material: Material | Material[] | undefined): boolean => first(material)?.userData[MATERIAL_WEARS_KEY] === true;
/** The material's own colour already shows its placement's (`placedColor`). */
export const placesColor = (material: Material): boolean => placementColorMode(material) === "mask" || materialWears(material);

/** The colour written for an instance of a masked material. */
export const maskableColor = (color: Color): Color => color.setRGB(Math.max(LEAST, color.r), Math.max(LEAST, color.g), Math.max(LEAST, color.b));

/** `color` with a placement's wear (0 to 1) above it, for a material that wears. */
export function wornInstanceColor(color: Color, wear: number): Color {
  maskableColor(color);
  const steps = wear > 0 ? Math.max(1, Math.round(Math.min(1, wear) * WEAR_STEPS)) : 0;
  color.r = Math.min(color.r, WEAR_UNIT - 0.1) + steps * WEAR_UNIT;
  return color;
}

/** What the placement brings, as written: three's instance colour; the GPU-driven path puts its own here (`overrideNodes`). */
export const placementInstance = Fn((builder) => ((builder as unknown as Builder).object?.instanceColor
  ? vec3(instanceColor as unknown as Vec3Node) : vec3(1)))() as unknown as Vec3Node;

const wearSteps = (): FloatNode => floor(placementInstance.x.div(WEAR_UNIT)) as unknown as FloatNode;
/** How worn the placement is, 0 to 1. */
export const placementWear = (): FloatNode => wearSteps().div(WEAR_STEPS) as unknown as FloatNode;

/** 1 where the model takes the placement's colour; a model without the data takes it everywhere. */
const tintShare = Fn((builder) => {
  const { geometry } = builder as unknown as Builder;
  if (geometry?.hasAttribute(TINT_ATTRIBUTE)) return attribute<"float">(TINT_ATTRIBUTE, "float");
  if (!geometry?.hasAttribute(WEAR_ATTRIBUTE)) return float(1);
  const kind = attribute<"vec4">(WEAR_ATTRIBUTE, "vec4").x;
  return step(TINT_SHARE / 2, kind.sub(floor(kind.add(0.5))));
});

/**
 * A loaded building's attributes as they are drawn: the tint goes into the wear data and what no shader reads goes.
 * Past eight buffers, instances included, three compiles a program per mesh instead of sharing one.
 */
export function foldTint(root: Object3D): void {
  const done = new Set<BufferGeometry>();
  root.traverse((child) => {
    const geometry = (child as Mesh).geometry as BufferGeometry | undefined, wear = geometry?.attributes[WEAR_ATTRIBUTE] as BufferAttribute | undefined;
    if (!geometry || !wear || done.has(geometry)) return;
    done.add(geometry);
    const tint = geometry.attributes[TINT_ATTRIBUTE] as BufferAttribute | undefined;
    for (let i = 0; i < wear.count; i += 1) wear.setX(i, wear.getX(i) + TINT_SHARE * (tint ? tint.getX(i) : 1));
    geometry.deleteAttribute(TINT_ATTRIBUTE);
    geometry.deleteAttribute("_part");
  });
}

/**
 * A material's colour with its placement's where `mode` says so, three's own instance colour taken out again.
 * `wears`: the instance colour carries wear. `coat`: the share of the surface that still has its paint.
 */
export function placedColor(surface: Vec3Node, mode: PlacementColorMode, wears: boolean, coat: FloatNode = float(1)): Vec3Node {
  const own = wears ? vec3(placementInstance.x.sub(wearSteps().mul(WEAR_UNIT)), placementInstance.yz) : placementInstance;
  const shown = mode === "none" ? vec3(1) : mode === "all" ? own : mix(vec3(1), own, (tintShare() as unknown as FloatNode).mul(coat));
  return Fn((builder) => ((builder as unknown as Builder).object?.instanceColor
    ? surface.mul(shown).div(instanceColor) : surface.mul(shown)))() as unknown as Vec3Node;
}
