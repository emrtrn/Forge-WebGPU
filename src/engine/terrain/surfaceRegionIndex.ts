import { SURFACE_LEVEL_SPANS, surfacePageBounds, surfacePageSize, type SurfaceBounds, type SurfacePageAddress } from "./terrainSurfacePages.ts";
import { parseTileKey, terrainTileWorldSize, type WorldTerrainDef, tileKey } from "./terrainTypes.ts";

interface IndexedRegion {
  readonly id: string;
  /** Closed world X/Z bounds, including the transition. */
  readonly bounds: SurfaceBounds;
}

type TileDefinition = Pick<WorldTerrainDef, "origin" | "tileQuads" | "spacing" | "tiles">;

export interface SurfaceRegionInvalidation {
  /** Separate old/new bounds, including transitions. Equal bounds appear once. */
  readonly bounds: readonly SurfaceBounds[];
  readonly tiles: readonly string[];
  /** Repeatable iterable of physical world addresses, independent of cache windows. */
  readonly pages: Iterable<SurfacePageAddress>;
}

interface Entry<T> {
  readonly region: T;
  readonly bounds: SurfaceBounds;
  readonly tiles: readonly string[];
  readonly cellSize: number;
  readonly cells: readonly string[];
}

const BASE_CELL_SIZE = surfacePageSize(SURFACE_LEVEL_SPANS.length - 1);
const MAX_CELLS_PER_REGION = 256;

function overlaps(a: SurfaceBounds, b: SurfaceBounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minZ <= b.maxZ && a.maxZ >= b.minZ;
}

function contains(outer: SurfaceBounds, inner: SurfaceBounds): boolean {
  return outer.minX <= inner.minX && outer.maxX >= inner.maxX && outer.minZ <= inner.minZ && outer.maxZ >= inner.maxZ;
}

function cellAt(value: number, size: number): number {
  const index = Math.floor(value / size);
  // A negative subnormal can round to zero when divided by the cell size.
  return index * size > value ? index - 1 : index || 0;
}

/** Both copies of a seam sample belong to the affected cells. */
function gridRange(bounds: SurfaceBounds, size: number): SurfaceBounds {
  const minX = cellAt(bounds.minX, size);
  const minZ = cellAt(bounds.minZ, size);
  return {
    minX: minX * size === bounds.minX ? minX - 1 : minX,
    minZ: minZ * size === bounds.minZ ? minZ - 1 : minZ,
    maxX: cellAt(bounds.maxX, size),
    maxZ: cellAt(bounds.maxZ, size),
  };
}

function* pagesIn(level: number, range: SurfaceBounds, seen?: SurfaceBounds): Iterable<SurfacePageAddress> {
  if (seen && contains(seen, range)) return;
  for (let z = range.minZ; z <= range.maxZ; z += 1) {
    const skip = seen && z >= seen.minZ && z <= seen.maxZ ? seen : undefined;
    for (let x = range.minX; x <= range.maxX; x += 1) {
      if (skip && x >= skip.minX && x <= skip.maxX) {
        x = skip.maxX;
        continue;
      }
      yield { level, x, z };
    }
  }
}

function invalidation<T>(before?: Entry<T>, after?: Entry<T>): SurfaceRegionInvalidation {
  const oldBounds = before?.bounds;
  const newBounds = after?.bounds;
  const bounds = oldBounds ? [{ ...oldBounds }] : [];
  if (newBounds && !(oldBounds && contains(oldBounds, newBounds) && contains(newBounds, oldBounds))) bounds.push({ ...newBounds });
  return {
    bounds,
    tiles: [...new Set([...(before?.tiles ?? []), ...(after?.tiles ?? [])])],
    pages: {
      *[Symbol.iterator]() {
        for (const level of SURFACE_LEVEL_SPANS.keys()) {
          const size = surfacePageSize(level);
          const seen = oldBounds && gridRange(oldBounds, size);
          if (seen) yield* pagesIn(level, seen);
          if (newBounds) yield* pagesIn(level, gridRange(newBounds, size), seen);
        }
      },
    },
  };
}

function updateBuckets<T>(buckets: Map<string, Set<Entry<T>>>, keys: readonly string[], entry: Entry<T>, add: boolean): void {
  for (const key of keys) {
    const bucket = buckets.get(key);
    if (add) {
      if (bucket) bucket.add(entry);
      else buckets.set(key, new Set([entry]));
    } else if (bucket) {
      bucket.delete(entry);
      if (bucket.size === 0) buckets.delete(key);
    }
  }
}

function compareRegionIds(a: IndexedRegion, b: IndexedRegion): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Candidate lookup over declared terrain tiles and world-aligned surface pages. */
export class SurfaceRegionIndex<T extends IndexedRegion = IndexedRegion> {
  private readonly tileBounds: { key: string; bounds: SurfaceBounds }[];
  private readonly entries = new Map<string, Entry<T>>();
  private readonly tiles = new Map<string, Set<Entry<T>>>();
  // Coarse cells always contain whole pages. Large sources use larger cells to bound storage.
  private readonly pageCells = new Map<number, Map<string, Set<Entry<T>>>>();

  constructor(def: TileDefinition) {
    const size = terrainTileWorldSize(def);
    const [originX, , originZ] = def.origin;
    this.tileBounds = def.tiles.map(({ key }) => {
      const { x, z } = parseTileKey(key)!;
      return {
        key,
        bounds: {
          minX: originX + x * size, minZ: originZ + z * size,
          maxX: originX + (x + 1) * size, maxZ: originZ + (z + 1) * size,
        },
      };
    });
  }

  upsert(region: T): SurfaceRegionInvalidation {
    const bounds = { ...region.bounds };
    if (!Object.values(bounds).every(Number.isFinite) || !(bounds.minX <= bounds.maxX && bounds.minZ <= bounds.maxZ) ||
      !Object.values(gridRange(bounds, surfacePageSize(0))).every(Number.isSafeInteger)) {
      throw new RangeError("Surface region bounds must have valid world page addresses");
    }

    const tiles = this.tileBounds.filter((tile) => overlaps(tile.bounds, bounds)).map(({ key }) => key);
    let cellSize = BASE_CELL_SIZE;
    let range = gridRange(bounds, cellSize);
    while ((range.maxX - range.minX + 1) * (range.maxZ - range.minZ + 1) > MAX_CELLS_PER_REGION) {
      cellSize *= 2;
      range = gridRange(bounds, cellSize);
    }
    const cells: string[] = [];
    for (let z = range.minZ; z <= range.maxZ; z += 1) {
      for (let x = range.minX; x <= range.maxX; x += 1) cells.push(tileKey(x, z));
    }

    const previous = this.entries.get(region.id);
    if (previous) this.detach(previous);
    const entry = { region, bounds, tiles, cellSize, cells };
    this.entries.set(region.id, entry);
    updateBuckets(this.tiles, tiles, entry, true);
    let buckets = this.pageCells.get(cellSize);
    if (!buckets) this.pageCells.set(cellSize, buckets = new Map());
    updateBuckets(buckets, cells, entry, true);
    return invalidation(previous, entry);
  }

  remove(id: string): SurfaceRegionInvalidation {
    const entry = this.entries.get(id);
    if (entry) {
      this.entries.delete(id);
      this.detach(entry);
    }
    return invalidation(entry);
  }

  forTile(x: number, z: number): readonly T[] {
    return [...(this.tiles.get(tileKey(x, z)) ?? [])].map(({ region }) => region).sort(compareRegionIds);
  }

  forPage(page: SurfacePageAddress, spans?: readonly number[]): readonly T[] {
    const bounds = surfacePageBounds(page, spans);
    const regions = new Set<T>();
    for (const [size, buckets] of this.pageCells) {
      const range = gridRange(bounds, size);
      for (let z = range.minZ; z <= range.maxZ; z += 1) {
        for (let x = range.minX; x <= range.maxX; x += 1) {
          for (const entry of buckets.get(tileKey(x, z)) ?? []) {
            if (overlaps(entry.bounds, bounds)) regions.add(entry.region);
          }
        }
      }
    }
    return [...regions].sort(compareRegionIds);
  }

  at(x: number, z: number): readonly T[] {
    return this.query({ minX: x, minZ: z, maxX: x, maxZ: z });
  }

  private query(bounds: SurfaceBounds): T[] {
    const regions: T[] = [];
    for (const [size, buckets] of this.pageCells) {
      const key = tileKey(cellAt(bounds.minX, size), cellAt(bounds.minZ, size));
      for (const entry of buckets.get(key) ?? []) {
        if (overlaps(entry.bounds, bounds)) regions.push(entry.region);
      }
    }
    return regions.sort(compareRegionIds);
  }

  private detach(entry: Entry<T>): void {
    updateBuckets(this.tiles, entry.tiles, entry, false);
    const buckets = this.pageCells.get(entry.cellSize)!;
    updateBuckets(buckets, entry.cells, entry, false);
    if (buckets.size === 0) this.pageCells.delete(entry.cellSize);
  }
}
