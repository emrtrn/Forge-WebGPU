/**
 * What the building generator reads (buildings plan §5.1, §5.5): the recipe
 * (`forge.buildingRecipe`: one kind of building and its list of prototypes) and
 * the style it is drawn with (`forge.buildingStyle`: three materials and where
 * each surface lies in their atlases). Both are content; the engine names no
 * style. The schemas are `features/building/schema.ts`.
 */
import type { BuildingWearKind } from "./buildingEdges.ts";
import type { InteriorRoom } from "./buildingRooms.ts";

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
  readonly materials: { readonly wall: string | null; readonly roof: string | null; readonly trim: string | null; readonly interiorTrim?: string | null };
  readonly atlas: { readonly width: number; readonly height: number; readonly gutter: number };
  readonly wallBands: readonly WallBand[];
  readonly trimBands: readonly TrimBand[];
  /** Plain colours of the trim atlas, `swatchRows` high; `BUILDING_SWATCHES` have to be among them. */
  readonly swatches: ReadonlyArray<{ readonly name: string; readonly row: number; readonly wear?: BuildingWearKind }>;
  readonly swatchRows: number;
  /** Pictures of what stands behind the glass, square, in the trim atlas. */
  readonly curtains: ReadonlyArray<{ readonly x: number; readonly y: number; readonly size: number }>;
  /** Kinds of room in the interior trim's atlas (`buildingRooms.ts`). */
  readonly interiors?: readonly InteriorRoom[];
  /** What one repeat of the roof texture covers, metres. */
  readonly roofMetres: number;
  /** Rows of tiles side by side in one repeat, and where the first one's crest lies in it, 0 to 1. 0 or absent: the texture has none to follow. */
  readonly roofColumns?: number;
  readonly roofColumnStart?: number;
}

/** Plain colours the generator asks for by itself: hollows, plain panes, gutters, railings, hinges and handles. */
export const BUILDING_SWATCHES = ["void", "glass", "metal", "iron", "dark"] as const;

export const BUILDING_ELEMENTS = ["wall", "window", "balcony", "shop"] as const;
export type BuildingElement = (typeof BUILDING_ELEMENTS)[number];
export const RULE_STOREYS = ["all", "ground", "upper", "top"] as const;
export const RULE_FACES = ["all", "front", "side", "back"] as const;
/** `none`: no street door besides those of its shop fronts. */
export const DOOR_POSITIONS = ["varied", "centre", "left", "right", "none"] as const;
export type DoorPosition = (typeof DOOR_POSITIONS)[number];
export const DOOR_KINDS = ["boards", "glazed", "sliding"] as const;
export const STAIR_WINDOWS = ["none", "windows", "strip"] as const;
export const JETTIES = ["none", "full", "oriel"] as const;
export const ROOF_TYPES = ["flat", "shed", "gable", "hip"] as const;
export type RoofType = (typeof ROOF_TYPES)[number];
export const RIDGES = ["auto", "width", "depth"] as const;
/** The plan: a rectangle, or one with a wing at an end (L), in the middle (T) or at both ends (U). */
export const PLAN_SHAPES = ["rect", "l", "t", "u"] as const;
export type PlanShape = (typeof PLAN_SHAPES)[number];
export const WING_SIDES = ["front", "back", "side"] as const;
export const WING_ENDS = ["varied", "left", "right"] as const;
export const PORCHES = ["none", "door", "front", "side"] as const;
/** Sides on which a neighbour stands wall to wall. */
export const ATTACHED_SIDES = ["none", "left", "right", "both"] as const;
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
  readonly shape: "recipe" | PlanShape;
}

type Range = readonly [number, number];

/** Lengths in metres, angles in degrees. Surfaces are names of the style's bands and swatches. */
export interface BuildingRecipeDocument {
  readonly style: string | null;
  readonly variants: readonly BuildingVariant[];
  /** On these sides (left and right as seen from the street) the wall is blind and the roof ends at it: a neighbour adjoins. Absent: none. */
  readonly attached?: (typeof ATTACHED_SIDES)[number];
  /** The outline of the whole plan, wings and a side porch included. */
  readonly footprint: { readonly shape: PlanShape; readonly width: Range; readonly depth: Range };
  /** Of an L, T or U plan: how wide a wing is, and how far it stands out (of a `side` wing: how far it stands back from the front). */
  readonly wing: {
    readonly side: (typeof WING_SIDES)[number]; readonly end: (typeof WING_ENDS)[number]; readonly width: Range; readonly depth: Range;
    /** Storeys less than the body's; then it has a roof of its own against the body's wall. */
    readonly lower: number; readonly roof: "main" | RoofType;
  };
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
  /** What the facade's `shop` bays hold: as many side by side as `bays`, one front. */
  readonly shop: {
    readonly bays: number; readonly height: number; readonly bulkhead: number;
    readonly frame: string; readonly panel: string;
    /** Share of the fronts behind a roller shutter. */
    readonly closed: number; readonly shutterBand: string;
    readonly sign: number; readonly signBand: string;
    /** Depth, share of the fronts that have one, and the surfaces its stripes take in turn. */
    readonly awning: number; readonly awnings: number; readonly awningBands: readonly string[];
  };
  /** Names of the style's `interiors` behind the glass. Every storey has the same plan; `bays`: most bays of one room. */
  readonly rooms?: { readonly front: readonly string[]; readonly other: readonly string[]; readonly shop: readonly string[]; readonly stair: string; readonly bays: number };
  /** A lean-to roof on posts: over the door, along its wall, or on a side of the plan. */
  readonly porch: { readonly kind: (typeof PORCHES)[number]; readonly depth: number; readonly pitch: number; readonly spacing: number; readonly band: string; readonly footing: string };
  readonly balcony: { readonly width: number; readonly depth: number; readonly recess: number; readonly rail: (typeof RAILS)[number]; readonly railBand: string; readonly enclosed: number };
  readonly timber: { readonly band: string; readonly posts: boolean; readonly lacing: number };
  readonly roof: {
    readonly type: RoofType; readonly pitch: number; readonly eave: number; readonly ridge: (typeof RIDGES)[number];
    readonly soffitBand: string; readonly fasciaBand: string;
    readonly rafters: number; readonly gutter: boolean; readonly tileEnds: number; readonly ridgeTiles: number;
    readonly parapet: number; readonly chimneys: Range; readonly chimneyBand: string;
  };
}

/** Whether a neighbour stands against that side. */
export const isAttached = ({ attached = "none" }: Pick<BuildingRecipeDocument, "attached">, side: string): boolean => attached === side || (attached === "both" && (side === "left" || side === "right"));

/** Output role of a prototype's model under its recipe's GUID. */
export const buildingRole = (key: string): string => `building/${key}/lod0`;

/** A prototype's name within its recipe: the seed; a mirrored one keeps its original's beside it. */
export const buildingVariantKey = ({ seed, mirror }: Pick<BuildingVariant, "seed" | "mirror">): string => (mirror ? `${seed}_mirror` : `${seed}`);

/** The recipe's prototypes, each key once. */
export function buildingVariants(document: Readonly<Record<string, unknown>>): BuildingVariant[] {
  const listed = Array.isArray(document.variants) ? document.variants as BuildingVariant[] : [];
  return [...new Map(listed.filter((variant) => typeof variant?.seed === "number").map((variant) => [buildingVariantKey(variant), variant])).values()];
}
