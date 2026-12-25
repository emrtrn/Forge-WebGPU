// What a hand edit leaves of the generated river bed and road surface (Yuzey.8): a vertex the brush changed goes
// back to the saved 2 m ground, and the detail returns across the cells around it. Height and paint are kept apart.
// The result is an ordinary ground, so the file, the drawing, physics, water and planting need no second rule.
import { riverGrid, RIVER_BLOCK_SAMPLES, RIVER_DIVISION, type RiverGround } from "./riverGround.ts";
import type { RoadGround } from "./roadGround.ts";
import { roadReach } from "./roadRegions.ts";
import type { TerrainPatchValues } from "./terrainEdit.ts";
import { heightInCell, type TerrainQueryDef } from "./terrainHeightQuery.ts";
import { parseTileKey, terrainWeightBlockCount, tileKey, type TerrainTileData, type WorldTerrainDef } from "./terrainTypes.ts";

export const EDITED_HEIGHT = 1;
export const EDITED_PAINT = 2;

/** Tile key to one channel mask per vertex. Both copies of a seam vertex may carry it. */
export type EditedVertices = ReadonlyMap<string, Uint8Array>;

/** The vertices of a tile that differ from `before`; null when none does. */
export function editedTileVertices(before: TerrainPatchValues, tile: TerrainTileData): Uint8Array | null {
  const count = tile.size ** 2, blocks = terrainWeightBlockCount(tile.layerCount);
  const mask = new Uint8Array(count);
  let any = false;
  for (let i = 0; i < count; i++) {
    let bits = before.heights[i] === tile.heights[i] ? 0 : EDITED_HEIGHT;
    for (let k = 0; k < blocks * 4; k++) {
      const at = (Math.floor(k / 4) * count + i) * 4 + k % 4;
      if (before.weights[at] === tile.weights[at]) continue;
      bits |= EDITED_PAINT;
      break;
    }
    if (bits) any = true;
    mask[i] = bits;
  }
  return any ? mask : null;
}

function maskAt({ tileQuads: q, tilesX, tilesZ }: TerrainQueryDef, edited: EditedVertices) {
  const grid = Array.from({ length: tilesX * tilesZ }, (_, i) => edited.get(tileKey(i % tilesX, Math.floor(i / tilesX))));
  return (x: number, z: number): number => {
    if (x < 0 || z < 0 || x > tilesX * q || z > tilesZ * q) return 0;
    const tx = Math.min(tilesX - 1, Math.floor(x / q)), tz = Math.min(tilesZ - 1, Math.floor(z / q));
    let bits = 0;
    for (let j = tz; j >= 0 && z <= (j + 1) * q; j--) for (let i = tx; i >= 0 && x <= (i + 1) * q; i--) {
      bits |= grid[j * tilesX + i]?.[(z - j * q) * (q + 1) + x - i * q] ?? 0;
    }
    return bits;
  };
}

/** The same object when no edit reaches the bed; undefined when nothing of it is left. */
export function editedRiverGround(ground: RiverGround, edited: EditedVertices): RiverGround | undefined {
  if (!edited.size) return ground;
  const { signature } = ground, { columns, rows, cells } = riverGrid(signature);
  const at = maskAt(signature, edited), quads = cells / RIVER_DIVISION, stride = cells + 1;
  const blocks = new Map(ground.blocks), painted = new Map(ground.paint?.blocks);
  let changed = false;
  for (const [key, source] of ground.blocks) {
    const x = key % columns * quads, z = Math.floor(key / columns) * quads;
    let bits = 0;
    for (let j = 0; j <= quads; j++) for (let i = 0; i <= quads; i++) bits |= at(x + i, z + j);
    if (!bits) continue;
    const block = source.slice(), colour = painted.get(key)?.slice();
    let touched = false;
    for (let k = 0; k < RIVER_BLOCK_SAMPLES; k++) {
      if (!block[k] && !colour?.[k]) continue;
      // The cell depends on the sample alone, so both blocks of a seam round to the same value.
      const gx = x + k % stride / RIVER_DIVISION, gz = z + Math.floor(k / stride) / RIVER_DIVISION;
      const col = Math.min(Math.floor(gx), columns * quads - 1), row = Math.min(Math.floor(gz), rows * quads - 1);
      const u = gx - col, v = gz - row;
      const a = at(col, row), b = at(col + 1, row), c = at(col, row + 1), d = at(col + 1, row + 1);
      const height = heightInCell(a & 1, b & 1, c & 1, d & 1, u, v);
      if (height && block[k]) {
        block[k] = Math.round(block[k]! * (1 - height));
        touched = true;
      }
      const paint = ((a >> 1) * (1 - u) + (b >> 1) * u) * (1 - v) + ((c >> 1) * (1 - u) + (d >> 1) * u) * v;
      if (paint >= 0.5 && colour?.[k]) {
        colour[k] = 0;
        touched = true;
      }
    }
    if (!touched) continue;
    changed = true;
    // As when it was made: a block without height detail is not kept, nor is its paint.
    if (block.some(mm => mm)) blocks.set(key, block);
    else blocks.delete(key);
    if (colour?.some(share => share) && blocks.has(key)) painted.set(key, colour);
    else painted.delete(key);
  }
  if (!changed) return ground;
  if (!blocks.size) return undefined;
  const { paint, ...rest } = ground;
  return { ...rest, blocks, ...(paint ? { paint: { layers: paint.layers, blocks: painted } } : {}) };
}

/** The road's own rule for ground changed after it (`protectedVertices`); the same object when no edit reaches a road. */
export function editedRoadGround(def: WorldTerrainDef, ground: RoadGround, edited: EditedVertices): RoadGround {
  if (!edited.size) return ground;
  const reach = roadReach(def, ground);
  const rows = new Map(ground.changes.map(row => [row[0], row]));
  const held = new Map(ground.protectedVertices);
  const { origin: [ox, , oz], spacing, tileQuads: q } = def, stride = def.tilesX * q + 1;
  // A vertex carries its value one cell further.
  const near = (x0: number, z0: number, x1: number, z1: number) => reach({
    minX: ox + (x0 - 1) * spacing, minZ: oz + (z0 - 1) * spacing, maxX: ox + (x1 + 1) * spacing, maxZ: oz + (z1 + 1) * spacing });
  let changed = false;
  for (const [key, mask] of edited) {
    const tile = parseTileKey(key)!, x0 = tile.x * q, z0 = tile.z * q;
    if (!near(x0, z0, x0 + q, z0 + q)) continue;
    for (let i = 0; i < mask.length; i++) {
      const bits = mask[i]!;
      if (!bits) continue;
      const x = x0 + i % (q + 1), z = z0 + Math.floor(i / (q + 1)), index = z * stride + x;
      const before = held.get(index) ?? 0;
      if ((before | bits) === before) continue;
      const row = rows.get(index);
      if (!row && !near(x, z, x, z)) continue;
      const [, height, ...paint] = row ?? [index, 0, ...def.layers.map(() => 0)];
      held.set(index, before | bits);
      rows.set(index, [index, bits & EDITED_HEIGHT ? 0 : height, ...paint.map(w => bits & EDITED_PAINT ? 0 : w)]);
      changed = true;
    }
  }
  return changed ? { ...ground, changes: [...rows.values()], protectedVertices: [...held] } : ground;
}
