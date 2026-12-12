// A `forge.plantFamily` prototype as the foliage path draws it (vegetation
// plan PG2): its LOD chain (one model per LOD, wood and leaves two slots) and
// the family's materials and response. Read as a document (`json:<guid>`);
// the binding hands in the normaliser (render cannot import a feature's
// schema). Shared by the foliage binding (a type with `family`) and the
// plant binding (a `forge.plant` actor), so both draw the same thing.

import type { PlantResponseProfile } from "../../engine/plant/plantResponse.ts";
import { decodeImpostorFrames } from "../../engine/procgen/bake/impostorBounds.ts";
import { resourceKey } from "../resources/resourceCache.ts";
import type { WorldResources } from "../resources/worldResources.ts";
import type { FoliageTypeDraw } from "../foliage/foliageBatches.ts";
import type { PlantFamilyDraw, PlantPointsDraw } from "./plantDrawing.ts";

/** The fields of a normalised `forge.plantFamily` the renderer reads (features/plant/schema.ts). */
export interface PlantFamilyFieldsRead {
  readonly generatorVersion: number;
  readonly prototypes: readonly {
    readonly lods: readonly { readonly mesh: string | null; readonly screenSize: number }[];
    readonly impostor?: ImpostorSlot;
    readonly height: number;
  }[];
  readonly materials: { readonly wood: string | null; readonly leaf: string | null; readonly leafLods?: readonly (string | null)[] };
  readonly twigTint: string;
  readonly points?: { readonly mask: string | null; readonly blossomColor: string; readonly centerColor: string; readonly fruitColor: string };
  readonly response: PlantResponseProfile;
  readonly sway: { readonly amplitude: number; readonly frequency: number };
}

/** The impostor slot as the schemas have it (features/plant, features/foliage). */
export interface ImpostorSlot {
  readonly albedo: string | null;
  readonly normal: string | null;
  readonly views: number;
  readonly screenSize: number;
  /** sRGB `#rrggbb` mean of the leaf layer, written by the bake; null when unknown. */
  readonly color?: string | null;
  /** Pixels per frame side (PG3b); 0 or absent when unknown. */
  readonly frameSize?: number;
  /** Per-view crop = card bounds as hex (PG3b.2 / PG3b.4, engine/procgen/bake/impostorBounds.ts); empty: the full, uncropped card. */
  readonly frames?: string;
  /** PG3b.4: the blended coverage from which wood / leaves show (the recipe's; defaults 0.2 / 0.3). */
  readonly woodCutoff?: number;
  readonly leafCutoff?: number;
  /** PG3b crown clumps: the leaf layer's mip bias (the recipe's; absent 0). */
  readonly mipBias?: number;
}

/** A baked impostor atlas (PG3): its two textures, frames per side and the screen size it starts at. */
export interface ImpostorRef {
  readonly albedo: string;
  readonly normal: string;
  readonly views: number;
  readonly screenSize: number;
  /**
   * The leaf layer's mean colour, linear RGB (the far tint's colour), from the slot's `color`: a compressed
   * (KTX2) atlas cannot be read back at run time. Null: read from the loaded atlas when it can be.
   */
  readonly color: readonly [number, number, number] | null;
  /**
   * Per-view crop = card rectangles in the frame plane (sphere radii), four floats per frame (PG3b.2 / PG3b.4);
   * null: the full card over uncropped frames (an atlas baked before the table, or a table that does not match).
   */
  readonly frames: Float32Array | null;
  /** Coverage cuts (PG3b.4). */
  readonly woodCutoff: number;
  readonly leafCutoff: number;
  /** The leaf layer's mip bias (PG3b crown clumps). */
  readonly mipBias: number;
}

const srgbChannel = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

/** `#rrggbb` (sRGB) as linear RGB; null for anything else. */
export function linearFromHex(hex: unknown): [number, number, number] | null {
  if (typeof hex !== "string" || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const value = Number.parseInt(hex.slice(1), 16);
  return [srgbChannel(((value >> 16) & 255) / 255), srgbChannel(((value >> 8) & 255) / 255), srgbChannel((value & 255) / 255)];
}

export function plantPointColors(blossom: unknown, center: unknown, fruit: unknown): Omit<PlantPointsDraw, "mask"> {
  return {
    blossom: linearFromHex(blossom) ?? [1, 1, 1],
    center: linearFromHex(center) ?? linearFromHex("#e8d46a")!,
    fruit: linearFromHex(fruit) ?? linearFromHex("#a3221f")!,
  };
}

const unreadFrames = (albedo: string): null => {
  console.warn(`impostor ${albedo}: its card bounds do not match the atlas; drawn with the full card`);
  return null;
};

/** The impostor of a family prototype or foliage type, when both textures are set. */
export function impostorRef(value: ImpostorSlot | undefined): ImpostorRef | null {
  return value && typeof value.albedo === "string" && value.albedo.length > 0 && typeof value.normal === "string" && value.normal.length > 0
    ? {
      albedo: value.albedo, normal: value.normal, views: value.views, screenSize: value.screenSize, color: linearFromHex(value.color),
      frames: value.frames ? decodeImpostorFrames(value.frames, value.views, value.frameSize ?? 0) ?? unreadFrames(value.albedo) : null,
      woodCutoff: value.woodCutoff ?? 0.3, leafCutoff: value.leafCutoff ?? 0.3, mipBias: value.mipBias ?? 0,
    } : null;
}

export interface FamilyPrototypeDraw {
  /** LOD 0's model. */
  readonly mesh: string;
  readonly lods: readonly { readonly mesh: string; readonly screenSize: number }[];
  readonly plant: PlantFamilyDraw;
  readonly impostor: ImpostorRef | null;
  readonly height: number;
  /** The family's sway (from the vertex weights; the single plant's, and its foliage type's). */
  readonly sway: { readonly amplitude: number; readonly height: number; readonly frequency: number; readonly source: "vertex" };
}

/** A family document's prototype; null when it has none with a model at this index. */
export function familyPrototype(family: PlantFamilyFieldsRead, guid: string, prototype: number): FamilyPrototypeDraw | null {
  const entry = family.prototypes[Math.max(0, Math.floor(prototype))];
  const chain = (entry?.lods ?? []).flatMap((lod) => (typeof lod.mesh === "string" && lod.mesh.length > 0 ? [{ mesh: lod.mesh, screenSize: lod.screenSize }] : []));
  if (!entry || chain.length === 0) return null;
  const points = family.points;
  return {
    mesh: chain[0]!.mesh,
    lods: chain.slice(1),
    plant: {
      id: guid, wood: family.materials.wood, leaf: family.materials.leaf, crown: family.generatorVersion >= 6,
      ...(family.materials.leafLods?.length ? { leafLods: family.materials.leafLods.filter((material): material is string => material !== null) } : {}),
      twigTint: linearFromHex(family.twigTint) ?? [1, 1, 1], response: family.response,
      points: points?.mask ? { mask: points.mask, ...plantPointColors(points.blossomColor, points.centerColor, points.fruitColor) } : null,
    },
    impostor: impostorRef(entry.impostor),
    height: entry.height,
    sway: { amplitude: family.sway.amplitude, height: Math.max(entry.height, 0.01), frequency: family.sway.frequency, source: "vertex" },
  };
}

/** A single plant of a family as the plant path draws it: one batch per family, prototype and shadow. */
export function plantDraw(prototype: FamilyPrototypeDraw, family: string, index: number, castShadow: boolean): FoliageTypeDraw {
  return {
    id: `plant:${family}:${Math.floor(index)}:${castShadow ? 1 : 0}`,
    mesh: prototype.mesh, lods: prototype.lods, castShadow, cullStart: 0, cullEnd: 0,
    sway: prototype.sway, plant: prototype.plant, impostor: prototype.impostor,
  };
}

/** Null (with a warning) when the family cannot be read or has no such prototype with a model. */
export async function readFamilyPrototype(
  resources: WorldResources,
  guid: string,
  prototype: number,
  keys: string[],
  normalize: (raw: unknown) => PlantFamilyFieldsRead | null,
): Promise<FamilyPrototypeDraw | null> {
  keys.push(resourceKey.json(guid));
  try {
    const family = normalize(await resources.json(guid));
    if (!family) throw new Error("unreadable");
    const draw = familyPrototype(family, guid, prototype);
    if (!draw) throw new Error(`no prototype ${prototype} with a model`);
    return draw;
  } catch (error) {
    console.warn(`forge render: plant family ${guid} not drawn: ${String(error)}`);
    return null;
  }
}
