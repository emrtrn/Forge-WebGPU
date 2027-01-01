// Source of the regional road reconstruction. A full-strength road bake can
// erase the underlying paint, so capture it while the builder still has it.
import type { GroundArea } from "./groundAreas.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";
import type { TerrainUndoPatch } from "./terrainEdit.ts";
import { hashString } from "../procgen/random.ts";
import { parseTileKey, tileKey, type TerrainTileData, type WorldTerrainDef } from "./terrainTypes.ts";

/** The terrain under a deck and the road running on to it ease into the approach over this length, metres. */
export const DECK_BLEND = 1.5;

/** Horizontal footprint of a bridge's deck and the height the terrain stays under. */
export interface RoadBridgeDeck {
  center: readonly [number, number];
  direction: readonly [number, number];
  halfLength: number;
  halfWidth: number;
  top: number;
}

/** The splines' own decks: a moved road takes its deck along, whatever model stands there. */
export function splineDecks(splines: readonly ForgeLandscapeSpline[]): RoadBridgeDeck[] {
  return splines.flatMap(({ hidden, points, segments }) => (hidden ? [] : segments.flatMap(({ deck, startPointId, endPointId }) => {
    const a = points.find(({ id }) => id === startPointId)?.position, b = points.find(({ id }) => id === endPointId)?.position;
    if (!deck || !a || !b) return [];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]], length = Math.hypot(dx, dz);
    return length > 0 ? [{
      center: [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2] as const, direction: [dx / length, dz / length] as const,
      halfLength: length / 2, halfWidth: deck.width / 2, top: Math.min(a[1], b[1]),
    }] : [];
  })));
}

export interface RoadGround {
  signature: number;
  /** Spline ids in the builder's actual order, including junction precedence. */
  order: string[];
  /** Global vertex index, metres to undo, then signed RGBA8 corrections in layer order. */
  changes: [number, number, ...number[]][];
  /** Decks known only from their actors, in levels whose splines do not name them (`segment.deck`). */
  bridgeDecks?: readonly RoadBridgeDeck[];
  /** Vertex index and channel mask (height 1, paint 2) changed by a later operation. */
  protectedVertices?: readonly (readonly [number, number])[];
  /** Painted ground beside and under the roads, drawn from its outlines; `changes` also undo its 2 m paint. */
  areas?: readonly GroundArea[];
  /** Outlines of kept grass: only low plants grow there. */
  lawns?: readonly GroundArea["polygon"][];
}

/** Grid and authored input identity. Tile byte revisions are checked independently. */
export function roadGroundSignature(def: WorldTerrainDef): number {
  return hashString(JSON.stringify([def.origin, def.spacing, def.tilesX, def.tilesZ, def.tileQuads,
    def.layers.map(l => l.id), def.splines]));
}

interface CapturedVertex {
  delta: RoadGround["changes"][number];
  height: number;
  weights: number[];
  protection: number;
}

/** Fold the road passes in order and detect where later stages changed their output. */
export function createRoadGroundCapture(def: WorldTerrainDef) {
  const vertices = new Map<number, CapturedVertex>();
  const order = new Set<string>();
  const stride = def.tilesX * def.tileQuads + 1;
  const layers = def.layers.length;

  /** `id`: the road that made the patches; null for the 2 m paint of the areas. */
  function add(id: string | null, patches: readonly TerrainUndoPatch[]) {
    if (id !== null) order.add(id);
    for (const { key, rect, before, after } of patches) {
      const tile = parseTileKey(key)!;
      const width = rect.x1 - rect.x0 + 1, count = before.heights.length;
      for (let i = 0; i < count; i++) {
        const x = rect.x0 + i % width, z = rect.z0 + Math.floor(i / width);
        // World Builder bakes the complete grid, with identical seam copies.
        if ((!x && tile.x) || (!z && tile.z)) continue;
        const index = (tile.z * def.tileQuads + z) * stride + tile.x * def.tileQuads + x;
        const dh = before.heights[i]! - after.heights[i]!;
        let vertex = vertices.get(index);
        for (let layer = 0; layer < layers; layer++) {
          const offset = (Math.floor(layer / 4) * count + i) * 4 + layer % 4;
          const dw = before.weights[offset]! - after.weights[offset]!;
          if (!vertex && (dw || dh)) {
            const weights = Array.from({ length: layers }, (_, k) => before.weights[(Math.floor(k / 4) * count + i) * 4 + k % 4]!);
            vertex = { delta: [index, 0, ...weights.map(() => 0)], height: before.heights[i]!, weights, protection: 0 };
            vertices.set(index, vertex);
          }
          if (!vertex) continue;
          if (vertex.weights[layer] !== before.weights[offset]) vertex.protection |= 2;
          vertex.weights[layer] = after.weights[offset]!;
          vertex.delta[layer + 2] = vertex.delta[layer + 2]! + dw;
        }
        if (!vertex) continue;
        if (vertex.height !== before.heights[i]) vertex.protection |= 1;
        vertex.height = after.heights[i]!;
        vertex.delta[1] += dh;
      }
    }
  }

  function finish(finalDef: WorldTerrainDef, tiles?: ReadonlyMap<string, TerrainTileData>, areas: readonly GroundArea[] = [], lawns: readonly GroundArea["polygon"][] = []): RoadGround {
    const changes: RoadGround["changes"] = [];
    const protectedVertices: [number, number][] = [];
    const quads = def.tileQuads;
    for (const [index, vertex] of vertices) {
      let protection = tiles ? vertex.protection : 0;
      if (tiles) {
        const x = index % stride, z = Math.floor(index / stride);
        const tx = Math.max(0, Math.ceil(x / quads) - 1), tz = Math.max(0, Math.ceil(z / quads) - 1);
        const tile = tiles.get(tileKey(tx, tz));
        if (!tile) continue;
        const i = (z - tz * quads) * tile.size + x - tx * quads;
        if (tile.heights[i] !== vertex.height) protection |= 1;
        if (vertex.weights.some((weight, k) => tile.weights[(Math.floor(k / 4) * tile.size ** 2 + i) * 4 + k % 4] !== weight)) protection |= 2;
      }
      const [key, height, ...paint] = vertex.delta;
      changes.push([key, protection & 1 ? 0 : height, ...paint.map(w => protection & 2 ? 0 : w)]);
      if (protection) protectedVertices.push([index, protection]);
    }
    return { signature: roadGroundSignature(finalDef), order: [...order], changes,
      ...(protectedVertices.length ? { protectedVertices } : {}), ...(areas.length ? { areas } : {}), ...(lawns.length ? { lawns } : {}) };
  }
  return { add, finish };
}

/** Collapse successive road passes and duplicated tile edges to one correction per vertex. */
export function captureRoadGround(def: WorldTerrainDef, passes: readonly { id: string; patches: readonly TerrainUndoPatch[] }[]): RoadGround {
  const capture = createRoadGroundCapture(def);
  for (const { id, patches } of passes) capture.add(id, patches);
  return capture.finish(def);
}

/** Same diagonal as terrainHeightAt, same bilinear weights as terrainLayerWeightsAt. */
export function roadGroundAt(def: WorldTerrainDef, ground: RoadGround) {
  const changes = new Map(ground.changes.map(row => [row[0], row]));
  const protectedVertices = new Map(ground.protectedVertices);
  const stride = def.tilesX * def.tileQuads + 1;
  return (x: number, z: number, weights?: number[], protection?: { height: number; paint: number }) => {
    const gx = (x - def.origin[0]) / def.spacing, gz = (z - def.origin[2]) / def.spacing;
    const col = Math.floor(gx), row = Math.floor(gz), i = row * stride + col;
    const u = gx - col, v = gz - row;
    const a = changes.get(i), b = changes.get(i + 1), c = changes.get(i + stride), d = changes.get(i + stride + 1);
    if (protection && protectedVertices.size) {
      const sample = (index: number, mask: number) => ((protectedVertices.get(index) ?? 0) & mask) ? 1 : 0;
      protection.height = u + v <= 1
        ? sample(i, 1) * (1 - u - v) + sample(i + 1, 1) * u + sample(i + stride, 1) * v
        : sample(i + stride + 1, 1) * (u + v - 1) + sample(i + 1, 1) * (1 - v) + sample(i + stride, 1) * (1 - u);
      protection.paint = sample(i, 2) * (1-u) * (1-v) + sample(i+1, 2) * u * (1-v)
        + sample(i+stride, 2) * (1-u) * v + sample(i+stride+1, 2) * u * v;
    }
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
