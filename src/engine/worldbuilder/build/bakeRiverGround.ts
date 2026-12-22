import { smoothstep } from "../../environment/surfaceResponse.ts";
import { packRiverPaint, riverGrid, riverGroundSignature, RIVER_BLOCK_SAMPLES, RIVER_DIVISION, RIVER_LIMIT_MM, type RiverGround, type RiverPaintLayers } from "../../terrain/riverGround.ts";
import { heightInCell } from "../../terrain/terrainHeightQuery.ts";
import { tileKey, type TerrainTileData, type WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { BRIDGE_BANK_REACH } from "../bridges.ts";
import { gradientNoise } from "../noise.ts";
import { riverPaintAt } from "../riverPaint.ts";
import { RIVER_LIP_MARGIN, riverShapeAt } from "../riverShape.ts";

type Tiles = ReadonlyMap<string, TerrainTileData>;

function gravel(along: number, across: number, depth: number, seed: number): number {
  const bar = gradientNoise(along / 3, across / 1.4, seed) + 0.35 * gradientNoise(along / 2, across, seed + 1);
  const scale = smoothstep(0, 0.24, depth) * (0.25 + 0.75 * smoothstep(0.35, 1.4, depth));
  return Math.max(-0.055, Math.min(0.055, bar * 0.09)) * scale;
}

/** Gravel lies in low tongues along the stream, dry and wet alike, so the waterline breaks up on them. */
function sheets(along: number, across: number, depth: number, seed: number): number {
  const tongue = gradientNoise(along / 5.5, across / 1.7, seed) + .55 * gradientNoise(along / 2.1, across / 1.1, seed + 1);
  return .085 * tongue * (1 + smoothstep(.5, 1.4, depth));
}

export function bakeRiverGround(def: WorldTerrainDef, terrain: BriefTerrain, initial: Tiles, final: Tiles, seed: number, layers?: RiverPaintLayers,
  face: (x: number, z: number) => number = () => 0): RiverGround | undefined {
  const sample = terrain.riverSample;
  if (!sample) return;
  const [ox, , oz] = def.origin;
  const { columns, rows, cells, spacing, span } = riverGrid(def);
  const candidates = new Map<number, number[]>();
  for (const { points, width, shape } of terrain.courses) {
    const reach = width / 2 + BRIDGE_BANK_REACH + (shape ? RIVER_LIP_MARGIN : 0);
    for (let i = 1; i < points.length; i++) {
      const [x, z] = points[i - 1]!, [u, v] = points[i]!;
      const left = Math.max(0, Math.floor((Math.min(x, u) - reach - ox) / span));
      const top = Math.max(0, Math.floor((Math.min(z, v) - reach - oz) / span));
      const right = Math.min(columns - 1, Math.floor((Math.max(x, u) + reach - ox) / span));
      const bottom = Math.min(rows - 1, Math.floor((Math.max(z, v) + reach - oz) / span));
      for (let j = top; j <= bottom; j++) for (let k = left; k <= right; k++) {
        const key = j * columns + k;
        const segments = candidates.get(key);
        if (segments) segments.push(i - 1);
        else candidates.set(key, [i - 1]);
      }
    }
  }

  // Compare both snapshots. Lakes and coastal shaping may already be in the first.
  const q = def.tileQuads, width = def.tilesX * q, height = def.tilesZ * q;
  const held = new Map<number, number>();
  const nodes = new Map<number, number>();
  const halo = Math.ceil(4 / def.spacing) + 1;
  const stride = width + 1;
  const division = RIVER_DIVISION, size = cells / division;
  for (const key of candidates.keys()) {
    const x = key % columns * size, z = Math.floor(key / columns) * size;
    for (let j = z; j <= z + size; j++) for (let i = x; i <= x + size; i++) {
      const index = j * stride + i;
      if (nodes.has(index)) continue;
      const tx = Math.min(def.tilesX - 1, Math.floor(i / q)), tz = Math.min(def.tilesZ - 1, Math.floor(j / q));
      const id = tileKey(tx, tz), k = (j - tz * q) * (q + 1) + i - tx * q;
      const before = initial.get(id)!.heights[k]!;
      const plain = sample(ox + i * def.spacing, oz + j * def.spacing)?.height ?? before;
      nodes.set(index, plain);
      if (final.get(id)!.heights[k] === before && before === Math.fround(plain)) continue;
      for (let v = Math.max(0, j - halo); v <= Math.min(height, j + halo); v++) {
        for (let u = Math.max(0, i - halo); u <= Math.min(width, i + halo); u++) {
          const d = Math.max(Math.abs(i - u), Math.abs(j - v)) - 1;
          const n = v * stride + u;
          held.set(n, Math.min(held.get(n) ?? 1, smoothstep(0, 4, d * def.spacing)));
        }
      }
    }
  }

  const blocks = new Map<number, Int16Array>(), painted = new Map<number, Uint16Array>();
  for (const [key, segments] of candidates) {
    const x = key % columns * cells, z = Math.floor(key / columns) * cells;
    const block = new Int16Array(RIVER_BLOCK_SAMPLES), paint = new Uint16Array(RIVER_BLOCK_SAMPLES);
    let occupied = false;
    for (let j = z; j <= z + cells; j++) for (let i = x; i <= x + cells; i++) {
      if (!i || !j || i === columns * cells || j === rows * cells) continue;
      const gx = i / division, gz = j / division;
      const col = Math.min(Math.floor(gx), (x + cells) / division - 1);
      const row = Math.min(Math.floor(gz), (z + cells) / division - 1);
      const n = row * stride + col, u = gx - col, v = gz - row;
      const weight = heightInCell(held.get(n) ?? 1, held.get(n + 1) ?? 1, held.get(n + stride) ?? 1, held.get(n + stride + 1) ?? 1, u, v);
      if (!weight) continue;
      const point = sample(ox + i * spacing, oz + j * spacing, segments);
      if (!point || point.hold === 1 || !(point.carved || point.hit.course.shape)) continue;
      const { hit, along, across, height: carved, hold } = point;
      const { shape } = hit.course;
      const outer = hit.halfBed + hit.bank + (shape ? RIVER_LIP_MARGIN : 0) - hit.distance;
      if (outer <= 0) continue;
      const base = heightInCell(nodes.get(n)!, nodes.get(n + 1)!, nodes.get(n + stride)!, nodes.get(n + stride + 1)!, u, v);
      const depth = hit.surface - carved;
      const relief = !shape ? depth > 0 ? gravel(along, across, depth, seed) : 0
        : hit.distance < hit.halfBed ? sheets(along, across, depth, seed) : 0;
      const fade = weight * (1 - hold) * smoothstep(0, shape ? RIVER_LIP_MARGIN - .5 : Math.min(2, hit.bank), outer);
      const delta = Math.round(1000 * fade * (carved - base + relief));
      const at = (j - z) * (cells + 1) + i - x;
      if (layers && shape && weight > .5) {
        const px = ox + i * spacing, pz = oz + j * spacing, bed = 1 - face(px, pz);
        const { gravel, sand, earth } = riverPaintAt(riverShapeAt(shape, along), px, pz, across, carved + relief - hit.surface, seed);
        paint[at] = packRiverPaint(gravel * bed, sand * bed, earth * bed);
      }
      if (!delta) continue;
      block[at] = Math.max(-RIVER_LIMIT_MM, Math.min(RIVER_LIMIT_MM, delta));
      occupied = true;
    }
    if (!occupied) continue;
    blocks.set(key, block);
    if (paint.some(v => v)) painted.set(key, paint);
  }
  if (blocks.size) return { signature: riverGroundSignature(def), spacing, blocks, ...(layers && painted.size ? { paint: { layers, blocks: painted } } : {}) };
}
