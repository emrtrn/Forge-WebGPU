import type { TerrainWorldBounds } from "./terrainTypes.ts";

const CELL = 12;
const cell = (x: number) => Math.floor(x / CELL);

/** One spatial lookup for many shapes, each by its boxes. A cell lists its shapes in their given order. */
export function createBoxIndex<T extends { readonly boxes: readonly TerrainWorldBounds[] }>(shapes: readonly T[]) {
  const cells = new Map<string, Set<T>>();
  const bounds = { minX: Infinity, minZ: Infinity, maxX: -Infinity, maxZ: -Infinity };
  for (const shape of shapes) {
    for (const box of shape.boxes) {
      bounds.minX = Math.min(box.minX, bounds.minX);
      bounds.minZ = Math.min(box.minZ, bounds.minZ);
      bounds.maxX = Math.max(box.maxX, bounds.maxX);
      bounds.maxZ = Math.max(box.maxZ, bounds.maxZ);
      for (let j = cell(box.minZ); j <= cell(box.maxZ); j++) for (let i = cell(box.minX); i <= cell(box.maxX); i++) {
        const key = i + "_" + j;
        let bucket = cells.get(key);
        if (!bucket) cells.set(key, bucket = new Set());
        bucket.add(shape);
      }
    }
  }
  // Adjacent paint samples tend to fall in the same cell.
  let lastX = NaN, lastZ = NaN, last: Set<T> | undefined;
  return {
    bounds,
    intersects(b: TerrainWorldBounds) {
      for (let j = cell(b.minZ); j <= cell(b.maxZ); j++) for (let i = cell(b.minX); i <= cell(b.maxX); i++) {
        if (cells.has(i + "_" + j)) return true;
      }
      return false;
    },
    at(x: number, z: number) {
      const cx = cell(x), cz = cell(z);
      if (lastX !== cx || lastZ !== cz) {
        lastX = cx; lastZ = cz;
        last = cells.get(cx + "_" + cz);
      }
      return last;
    },
  };
}
