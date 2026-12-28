/**
 * What the building generator reads (buildings plan §5.1, §5.5): the recipe
 * (`forge.buildingRecipe`: one kind of building and its list of prototypes) and
 * the style it is drawn with (`forge.buildingStyle`: three materials and where
 * each surface lies in their atlases). Both are content; the engine names no
 * style. The schemas are `features/building/schema.ts`.
 */
import type { BuildingWearKind } from "./buildingEdges.ts";

/** A strip of an atlas that repeats along U, and inside itself along V every `metres`. */
export interface AtlasBand {
  readonly name: string;
  readonly wear?: BuildingWearKind;
  /** First row from the image's top, and how many; `gutter` rows at each end repeat the content for the mips. */
  readonly row: number;
  readonly rows: number;
  /** What one repeat covers in V; U repeats at the same density. */
  readonly metres: number;
}

export interface WallBand extends AtlasBand {
  /** Takes the placement's colour (`_TINT`): plaster does, stone does not. */
  readonly tint: boolean;
}

export interface TrimBand extends AtlasBand {
  /** One piece, such as a board, takes the whole strip across. */
  readonly fit: boolean;
}

export interface BuildingStyle {
  readonly materials: { readonly wall: string | null; readonly roof: string | null; readonly trim: string | null };
  readonly atlas: { readonly width: number; readonly height: number; readonly gutter: number };
  readonly wallBands: readonly WallBand[];
  readonly trimBands: readonly TrimBand[];
  /** Plain colours of the trim atlas, `swatchRows` high; `BUILDING_SWATCHES` have to be among them. */
  readonly swatches: ReadonlyArray<{ readonly name: string; readonly row: number; readonly wear?: BuildingWearKind }>;
  readonly swatchRows: number;
  /** Pictures of what stands behind the glass, square, in the trim atlas. */
  readonly curtains: ReadonlyArray<{ readonly x: number; readonly y: number; readonly size: number }>;
  /** What one repeat of the roof texture covers, metres. */
  readonly roofMetres: number;
}

/** Plain colours the generator asks for by itself: hollows, plain panes, gutters, railings, hinges and handles. */
export const BUILDING_SWATCHES = ["void", "glass", "metal", "iron", "dark"] as const;

export const BUILDING_ELEMENTS = ["wall", "window", "balcony"] as const;
export type BuildingElement = (typeof BUILDING_ELEMENTS)[number];
export const RULE_STOREYS = ["all", "ground", "upper", "top"] as const;
export const RULE_FACES = ["all", "front", "side", "back"] as const;
export const DOOR_POSITIONS = ["varied", "centre", "left", "right"] as const;
export type DoorPosition = (typeof DOOR_POSITIONS)[number];
export const DOOR_KINDS = ["boards", "glazed", "sliding"] as const;
export const STAIR_WINDOWS = ["none", "windows", "strip"] as const;
export const JETTIES = ["none", "full", "oriel"] as const;
export const ROOF_TYPES = ["flat", "shed", "gable", "hip"] as const;
export type RoofType = (typeof ROOF_TYPES)[number];
export const RIDGES = ["auto", "width", "depth"] as const;
export const RAILS = ["bars", "panel", "varied"] as const;

/** One line of the facade: the first that matches a bay decides what stands there. */
export interface FacadeRule {
  readonly storeys: (typeof RULE_STOREYS)[number];
  readonly face: (typeof RULE_FACES)[number];
  readonly element: BuildingElement;
  /** Every n-th bay, from `offset`; counted from both ends when symmetric. */
  readonly every: number;
  readonly offset: number;
  readonly chance: number;
  readonly symmetric: boolean;
}

export interface WindowSpec {
  readonly width: number;
  readonly height: number;
  /** Above the storey's floor. */
  readonly sill: number;
  /** How deep the glass lies in the wall. */
  readonly reveal: number;
  /** Lights side by side, and glazing bars across. */
  readonly lights: number;
  readonly bars: number;
}

export interface BuildingVariant {
  readonly seed: number;
  /** 0: drawn from the recipe's range. */
  readonly width: number;
  readonly depth: number;
  readonly storeys: number;
  readonly mirror: boolean;
  /** `recipe`: the recipe's own. */
  readonly door: "recipe" | DoorPosition;
  readonly roof: "recipe" | RoofType;
}

type Range = readonly [number, number];

/** Lengths in metres, angles in degrees. Surfaces are names of the style's bands and swatches. */
export interface BuildingRecipeDocument {
  readonly style: string | null;
  readonly variants: readonly BuildingVariant[];
  readonly footprint: { readonly width: Range; readonly depth: Range };
  readonly storeys: { readonly count: Range; readonly ground: number; readonly upper: number };
  readonly foundation: { readonly floor: number; readonly skirt: number; readonly plinth: number; readonly windows: boolean };
  /** `base` lies between the plinth and a raised ground floor. */
  readonly walls: { readonly plinth: string; readonly base: string; readonly ground: string; readonly upper: string; readonly recess: string; readonly slab: string };
  readonly jetty: { readonly kind: (typeof JETTIES)[number]; readonly front: number; readonly sides: number; readonly struts: boolean };
  readonly facade: { readonly bay: number; readonly corner: number; readonly stair: (typeof STAIR_WINDOWS)[number]; readonly rules: readonly FacadeRule[] };
  /** `casing`: width of a frame that stands proud of the wall and fills the opening's depth; 0 is a plain reveal. */
  readonly window: WindowSpec & { readonly frame: string; readonly casing: number; readonly sillBand: string; readonly curtains: number; readonly shutters: number; readonly closed: number; readonly shutterBand: string };
  readonly groundWindow: WindowSpec & { readonly enabled: boolean };
  readonly door: {
    readonly position: DoorPosition; readonly kind: (typeof DOOR_KINDS)[number];
    readonly width: number; readonly height: number; readonly sill: number; readonly reveal: number;
    readonly frame: string;
    /** Each prototype takes one. */
    readonly leaves: readonly string[];
    readonly canopy: number; readonly canopyBand: string;
    /** A second, narrower door in another bay of the front. */
    readonly second: number;
  };
  readonly balcony: { readonly width: number; readonly depth: number; readonly recess: number; readonly rail: (typeof RAILS)[number]; readonly railBand: string; readonly enclosed: number };
  readonly timber: { readonly band: string; readonly posts: boolean; readonly lacing: number };
  readonly roof: {
    readonly type: RoofType; readonly pitch: number; readonly eave: number; readonly ridge: (typeof RIDGES)[number];
    readonly soffitBand: string; readonly fasciaBand: string;
    readonly rafters: number; readonly gutter: boolean; readonly tileEnds: number; readonly ridgeTiles: number;
    readonly parapet: number; readonly chimneys: Range; readonly chimneyBand: string;
  };
}

/** Output role of a prototype's model under its recipe's GUID. */
export const buildingRole = (key: string): string => `building/${key}/lod0`;

/** A prototype's name within its recipe: the seed; a mirrored one keeps its original's beside it. */
export const buildingVariantKey = ({ seed, mirror }: Pick<BuildingVariant, "seed" | "mirror">): string => (mirror ? `${seed}_mirror` : `${seed}`);

/** The recipe's prototypes, each key once. */
export function buildingVariants(document: Readonly<Record<string, unknown>>): BuildingVariant[] {
  const listed = Array.isArray(document.variants) ? document.variants as BuildingVariant[] : [];
  return [...new Map(listed.filter((variant) => typeof variant?.seed === "number").map((variant) => [buildingVariantKey(variant), variant])).values()];
}
