// Where a material's colour texture is an atlas (buildings plan §8): a building style says which rows of its wall and
// trim atlases hold which surface. A proxy takes each surface's own mean colour instead of the whole atlas's: stone
// stays grey beside pale plaster. One colour a surface, not one a triangle: the bake welds vertices of equal colour.
import type { AssetIndex } from "../../src/core/index.ts";
import type { BuildingStyleData } from "../../src/features/building/schema.ts";

/** A surface's rectangle in the image, pixels from its upper left corner. */
export interface AtlasRegion { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface StyleAtlas { readonly width: number; readonly height: number; readonly regions: readonly AtlasRegion[] }

/** The styles' atlases by material, and the styles that name a material (their change makes a bake stale). */
export function styleAtlases(index: AssetIndex): { atlases: Map<string, StyleAtlas>; stylesOf: Map<string, string[]> } {
  const atlases = new Map<string, StyleAtlas>(), stylesOf = new Map<string, string[]>();
  for (const [id, doc] of [...index.jsonAssets].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (doc.schema !== "forge.buildingStyle/1") continue;
    const { materials: { wall, trim }, atlas: { width, height }, wallBands, trimBands, swatches, swatchRows, curtains } = doc as unknown as BuildingStyleData;
    const rows = (y: number, count: number): AtlasRegion => ({ x: 0, y, width, height: count });
    const add = (material: string | null, regions: AtlasRegion[]): void => {
      if (!material) return;
      stylesOf.set(material, [...(stylesOf.get(material) ?? []), id]);
      const known = atlases.get(material);
      // Styles may share an atlas, each with pictures of its own in it.
      if (!known) atlases.set(material, { width, height, regions });
      else if (known.width === width && known.height === height) atlases.set(material, { ...known, regions: [...known.regions, ...regions] });
    };
    add(wall, wallBands.map(({ row, rows: count }) => rows(row, count)));
    add(trim, [
      ...curtains.map(({ x, y, size }) => ({ x, y, width: size, height: size })),
      ...trimBands.map(({ row, rows: count }) => rows(row, count)), ...swatches.map(({ row }) => rows(row, swatchRows)),
    ]);
  }
  return { atlases, stylesOf };
}

/** The region under a glTF coordinate (V runs up the image, U repeats), or -1. */
export function atlasRegionAt({ width, height, regions }: StyleAtlas, u: number, v: number): number {
  const x = (u - Math.floor(u)) * width, y = (1 - v) * height;
  return regions.findIndex((region) => x >= region.x && x < region.x + region.width && y >= region.y && y < region.y + region.height);
}
