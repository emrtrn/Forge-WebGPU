// Optional, transient input for the regional road comparison. Never infer ground
// from saved splines: full-strength road paint can have erased every other layer.
import type { TerrainUndoPatch } from "./terrainEdit.ts";
import { hashString } from "../procgen/random.ts";
import { parseTileKey, type WorldTerrainDef } from "./terrainTypes.ts";

/** Horizontal footprint and top of a generated deck, measured from its placement. */
export interface RoadBridgeDeck {
  center: readonly [number, number];
  direction: readonly [number, number];
  halfLength: number;
  halfWidth: number;
  top: number;
}

export interface RoadGround {
  signature: number;
  /** Spline ids in the builder's actual order, including junction precedence. */
  order: string[];
  /** Global vertex index, metres to undo, then signed RGBA8 corrections in layer order. */
  changes: [number, number, ...number[]][];
  /** Optional actual deck placements in the same disposable generated world. */
  bridgeDecks?: readonly RoadBridgeDeck[];
}

/** Transient snapshot only. Discard on tile edits as well as a changed definition. */
export function roadGroundSignature(def: WorldTerrainDef): number {
  return hashString(JSON.stringify([def.origin, def.spacing, def.tilesX, def.tilesZ, def.tileQuads,
    def.layers.map(l => l.id), def.splines]));
}

/** Collapse successive road passes and duplicated tile edges to one correction per vertex. */
export function captureRoadGround(def: WorldTerrainDef, passes: readonly { id: string; patches: readonly TerrainUndoPatch[] }[]): RoadGround {
  const corrections = new Map<number, RoadGround["changes"][number]>();
  const stride = def.tilesX * def.tileQuads + 1;
  for (const { patches } of passes) {
    for (const { key, rect, before, after } of patches) {
      const tile = parseTileKey(key)!;
      const width = rect.x1 - rect.x0 + 1, count = before.heights.length;
      for (let i = 0; i < count; i++) {
        const x = rect.x0 + i % width, z = rect.z0 + Math.floor(i / width);
        // World Builder bakes the complete grid, with identical seam copies.
        if ((!x && tile.x) || (!z && tile.z)) continue;
        const index = (tile.z * def.tileQuads + z) * stride + tile.x * def.tileQuads + x;
        const dh = before.heights[i]! - after.heights[i]!;
        let delta = corrections.get(index);
        for (let layer = 0; layer < def.layers.length; layer++) {
          const offset = (Math.floor(layer / 4) * count + i) * 4 + layer % 4;
          const dw = before.weights[offset]! - after.weights[offset]!;
          if (!dw && !dh) continue;
          if (!delta) {
            delta = [index, 0, ...def.layers.map(() => 0)];
            corrections.set(index, delta);
          }
          delta[layer + 2] = delta[layer + 2]! + dw;
        }
        if (delta) delta[1] += dh;
      }
    }
  }
  return { signature: roadGroundSignature(def), order: [...new Set(passes.map(p => p.id))], changes: [...corrections.values()] };
}

/** Same diagonal as terrainHeightAt, same bilinear weights as terrainLayerWeightsAt. */
export function roadGroundAt(def: WorldTerrainDef, ground: RoadGround) {
  const changes = new Map(ground.changes.map(row => [row[0], row]));
  const stride = def.tilesX * def.tileQuads + 1;
  return (x: number, z: number, weights?: number[]) => {
    const gx = (x - def.origin[0]) / def.spacing, gz = (z - def.origin[2]) / def.spacing;
    const col = Math.floor(gx), row = Math.floor(gz), i = row * stride + col;
    const u = gx - col, v = gz - row;
    const a = changes.get(i), b = changes.get(i + 1), c = changes.get(i + stride), d = changes.get(i + stride + 1);
    if (!a && !b && !c && !d) return 0;
    if (weights) {
      for (let k = 0; k < weights.length; k++) {
        const j = k + 2;
        const top = (a?.[j] ?? 0) * (1 - u) + (b?.[j] ?? 0) * u;
        const bottom = (c?.[j] ?? 0) * (1 - u) + (d?.[j] ?? 0) * u;
        weights[k] = Math.max(0, weights[k]! + (top * (1 - v) + bottom * v) / 255);
      }
    }
    return u + v <= 1
      ? (a?.[1] ?? 0) * (1 - u - v) + (b?.[1] ?? 0) * u + (c?.[1] ?? 0) * v
      : (d?.[1] ?? 0) * (u + v - 1) + (b?.[1] ?? 0) * (1 - v) + (c?.[1] ?? 0) * (1 - u);
  };
}
