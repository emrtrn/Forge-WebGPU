// Painted ground with an exact outline (PSL.14, Yuzey.12): a house's trodden edge, a garden path, a vegetable bed.
// The tiles keep their 2 m paint of it for the far view; near by, the road region rebuilds the ground that was
// there before, paints these outlines on it and the roads over them.
import { smoothstep } from "../environment/surfaceResponse.ts";
import { createBoxIndex } from "./boxIndex.ts";
import { mix } from "./roadPath.ts";
import { createPolygonRegion } from "./surfaceRegions.ts";
import type { WorldTerrainDef } from "./terrainTypes.ts";

export const GROUND_PAINT_SPACING = 0.125;
/** The 2 m paint of an area ends at most this far outside it, metres. */
export const GROUND_AREA_SPREAD = 1.5;

export interface GroundArea {
  readonly id: string;
  /** Terrain layer id. */
  readonly layer: string;
  readonly polygon: readonly (readonly [number, number])[];
  /** Width of the soft edge, metres; the outline runs along its middle. */
  readonly fade: number;
}

/** The areas whose layer the terrain still has; later ones lie on top. */
export function groundAreaIndex(def: WorldTerrainDef, areas: readonly GroundArea[]) {
  const reach = GROUND_AREA_SPREAD + def.spacing;
  return createBoxIndex(areas.flatMap(({ id, layer: name, polygon, fade }) => {
    const layer = def.layers.findIndex(l => l.id === name);
    if (layer < 0) return [];
    const { bounds: b, sample } = createPolygonRegion({
      id, source: id, version: 1, priority: 0, polygon, transition: fade / 2, paintSpacing: GROUND_PAINT_SPACING, layer });
    return [{
      boxes: [{ minX: b.minX - reach, minZ: b.minZ - reach, maxX: b.maxX + reach, maxZ: b.maxZ + reach }],
      /** Normalised weights in, normalised weights out; false where the area has no part. */
      paint(x: number, z: number, weights: number[]): boolean {
        if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
        const hit = sample(x, z);
        if (!hit) return false;
        const share = fade > 0 ? 1 - smoothstep(-fade / 2, fade / 2, hit.distance) : 1;
        for (let i = 0; i < weights.length; i++) weights[i] = mix(weights[i]!, i === layer ? 1 : 0, share);
        return true;
      },
    }];
  }));
}

/** Whether a point is in an outline or nearer to one than `room` metres. */
export function groundAreaClearance(outlines: readonly GroundArea["polygon"][], room: number): (x: number, z: number) => boolean {
  const index = createBoxIndex(outlines.map((polygon) => {
    const { bounds, sample } = createPolygonRegion({ id: "outline", source: "outline", version: 1, priority: 0, polygon, transition: room, paintSpacing: GROUND_PAINT_SPACING, layer: 0 });
    return { boxes: [bounds], sample };
  }));
  return (x, z) => [...index.at(x, z) ?? []].some(({ sample }) => sample(x, z) !== null);
}
