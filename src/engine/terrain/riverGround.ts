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
  /** The bed's own paint at the same samples, for blocks of `blocks`; see {@link packRiverPaint}. */
  paint?: { readonly layers: RiverPaintLayers; readonly blocks: Map<number, Uint16Array> };
}

/** Layer id of the river's gravel. It lies on a strip of the land, so the ground shades it only where it is painted. */
export const RIVER_GRAVEL = "rivergravel";

/** Terrain layer ids: the three shares, and the road, which stays on top of them. */
export type RiverPaintLayers = readonly [gravel: string, sand: string, earth: string, road: string];

/** Three 5-bit shares and a top bit that says the bed paints here; zero leaves the terrain's paint alone. */
export function packRiverPaint(gravel: number, sand: number, earth: number): number {
  const g = Math.round(31 * gravel), s = Math.min(31 - g, Math.round(31 * sand));
  return 0x8000 | g | s << 5 | Math.min(31 - g - s, Math.round(31 * earth)) << 10;
}

/** Reads the shares between samples; null outside the painted ground. */
function savedPaintAt({ signature, spacing, paint }: RiverGround) {
  const [ox, , oz] = signature.origin, { cells, columns, rows } = riverGrid(signature), stride = cells + 1;
  return (x: number, z: number): [number, number, number] | null => {
    const gx = (x - ox) / spacing, gz = (z - oz) / spacing, bx = Math.floor(gx / cells), bz = Math.floor(gz / cells);
    if (bx < 0 || bz < 0 || bx >= columns || bz >= rows) return null;
    const block = paint!.blocks.get(bz * columns + bx);
    if (!block) return null;
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = (j - bz * cells) * stride + i - bx * cells;
    if (!block[k + (v >= .5 ? stride : 0) + (u >= .5 ? 1 : 0)]) return null;
    let sum = 0;
    const shares: [number, number, number] = [0, 0, 0];
    for (const [at, w] of [[k, (1 - u) * (1 - v)], [k + 1, u * (1 - v)], [k + stride, (1 - u) * v], [k + stride + 1, u * v]] as const) {
      const bits = block[at]!;
      if (!w || !bits) continue;
      sum += 31 * w;
      for (let n = 0; n < 3; n++) shares[n]! += w * (bits >> 5 * n & 31);
    }
    for (let n = 0; n < 3; n++) shares[n]! /= sum;
    return shares;
  };
}

/** The bed's shares over the land's own paint. The road keeps its weight; gravel and sand the coarse paint spread past the edge give way to the land. */
export function mixRiverPaint(base: readonly number[], shares: readonly [number, number, number], [gravel, sand, earth, road]: readonly number[]): number[] {
  const kept = base[road!] ?? 0;
  const land = base.map((w, i) => i === gravel || i === sand || i === road ? 0 : w);
  const sum = land.reduce((a, b) => a + b, 0), river = sum > 0 ? Math.min(1, shares[0] + shares[1] + shares[2]) : 1;
  const own = shares[0] + shares[1] + shares[2] || 1;
  const out = land.map(w => sum > 0 ? w / sum * (1 - river) * (1 - kept) : 0);
  const scale = (1 - kept) * river / own;
  out[gravel!]! += (shares[0] || (river && !(shares[1] || shares[2]) ? 1 : 0)) * scale;
  out[sand!]! += shares[1] * scale;
  out[earth!]! += shares[2] * scale;
  if (kept) out[road!]! += kept;
  return out;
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

export function riverRegions(def: TerrainQueryDef & { layers?: readonly { id: string }[] }, ground?: RiverGround): SurfaceRegion[] {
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
  const layers = ground.paint?.layers.map(name => def.layers?.findIndex(layer => layer.id === name) ?? -1);
  // A palette that lost one of the layers keeps the terrain's own paint.
  const paintAt = layers?.slice(0, 3).every(layer => layer >= 0) ? savedPaintAt(ground) : null;
  return [{
    id, source: id, priority: -1, version: 1, transition: 0, discardOnEdit: true,
    geometrySpacing: spacing, ...(paintAt ? { paintSpacing: spacing } : {}), heightDeltaRange: [low / 1000, high / 1000], bounds: { minX, minZ, maxX, maxZ },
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
    sample(x, z, base) {
      const heightDelta = at(x, z);
      const shares = paintAt && base?.weights.length && base.paintSpacing > spacing ? paintAt(x, z) : null;
      if (!shares) return heightDelta ? { id, distance: 0, influence: 1, heightDelta } : null;
      return { id, distance: 0, influence: 1, heightDelta, targetWeights: mixRiverPaint(base!.weights, shares, layers!) };
    },
  }];
}
