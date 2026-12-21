import { heightInCell, type TerrainQueryDef } from "./terrainHeightQuery.ts";
import type { SurfaceRegion } from "./surfaceRegions.ts";

export const RIVER_DIVISION = 4;
export const RIVER_BLOCK_CELLS = 4 * RIVER_DIVISION;
export const RIVER_BLOCK_SAMPLES = (RIVER_BLOCK_CELLS + 1) ** 2;
export const RIVER_LIMIT_MM = 1000;

export interface RiverGround {
  signature: TerrainQueryDef;
  spacing: number;
  /** Row-major block index to signed millimetres, including both edges. */
  blocks: Map<number, Int16Array>;
}

export function riverGroundSignature({ origin, spacing, tilesX, tilesZ, tileQuads }: TerrainQueryDef): TerrainQueryDef {
  return { origin: [...origin], spacing, tilesX, tilesZ, tileQuads };
}

export function matchesRiverFrame(def: TerrainQueryDef, frame: TerrainQueryDef): boolean {
  return frame?.spacing === def.spacing && frame.tilesX === def.tilesX && frame.tilesZ === def.tilesZ
    && frame.tileQuads === def.tileQuads && Array.isArray(frame.origin) && frame.origin.length === 3
    && frame.origin.every((value, i) => value === def.origin[i]);
}

export function riverGrid(def: TerrainQueryDef) {
  const cells = RIVER_BLOCK_CELLS;
  const spacing = def.spacing / RIVER_DIVISION;
  return { cells, spacing, span: cells * spacing, columns: def.tileQuads * def.tilesX * RIVER_DIVISION / cells,
    rows: def.tileQuads * def.tilesZ * RIVER_DIVISION / cells };
}

export function riverGroundAt({ signature, spacing, blocks }: RiverGround) {
  const [ox, , oz] = signature.origin;
  const { cells, columns, rows } = riverGrid(signature);
  const stride = cells + 1;
  return (x: number, z: number): number => {
    const gx = (x - ox) / spacing, gz = (z - oz) / spacing;
    const bx = Math.floor(gx / cells), bz = Math.floor(gz / cells);
    if (bx < 0 || bz < 0 || bx >= columns || bz >= rows) return 0;
    const block = blocks.get(bz * columns + bx);
    if (!block) return 0;
    const i = Math.floor(gx), j = Math.floor(gz);
    const k = (j - bz * cells) * stride + i - bx * cells;
    return heightInCell(block[k]!, block[k + 1]!, block[k + stride]!, block[k + stride + 1]!, gx - i, gz - j) / 1000;
  };
}

export function riverRegions(def: TerrainQueryDef, ground?: RiverGround): SurfaceRegion[] {
  const { columns, rows, span, spacing } = riverGrid(def);
  if (!ground?.blocks.size || !matchesRiverFrame(def, ground.signature) || ground.spacing !== spacing) return [];
  const [ox, , oz] = def.origin;
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, low = 0, high = 0;
  for (const [key, block] of ground.blocks) {
    const x = ox + (key % columns) * span, z = oz + Math.floor(key / columns) * span;
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x + span);
    maxZ = Math.max(maxZ, z + span);
    for (const mm of block) {
      low = Math.min(low, mm);
      high = Math.max(high, mm);
    }
  }
  const at = riverGroundAt(ground), id = "rivers:bed";
  return [{
    id, source: id, priority: -1, version: 1, transition: 0, discardOnEdit: true,
    geometrySpacing: spacing, heightDeltaRange: [low / 1000, high / 1000], bounds: { minX, minZ, maxX, maxZ },
    intersects(box) {
      const left = Math.max(0, Math.ceil((box.minX - ox) / span) - 1);
      const top = Math.max(0, Math.ceil((box.minZ - oz) / span) - 1);
      const right = Math.min(columns - 1, Math.floor((box.maxX - ox) / span));
      const bottom = Math.min(rows - 1, Math.floor((box.maxZ - oz) / span));
      for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) {
        if (ground.blocks.has(j * columns + i)) return true;
      }
      return false;
    },
    sample(x, z) {
      const heightDelta = at(x, z);
      return heightDelta ? { id, distance: 0, influence: 1, heightDelta } : null;
    },
  }];
}
