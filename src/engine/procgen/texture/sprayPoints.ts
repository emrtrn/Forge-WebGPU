// The half-size blossom / fruit mask shares the spray atlas's tiles and UVs.

import { createStream, type RandomStream } from "../random.ts";
import type { SprayDots, SprayParams } from "../tree/crown/crownParams.ts";
import { SPRAY_CUT, type SprayAtlas } from "./sprayTexture.ts";

export interface SprayPoints {
  readonly size: number;
  readonly rgba: Uint8Array;
}

const GRID = 2;
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));
const byte = (n: number): number => Math.round(255 * clamp01(n));

interface Tile {
  readonly edge: number;
  readonly alpha: Float32Array;
  readonly covered: readonly number[];
  readonly rowSums: Float32Array;
  readonly points: Float32Array;
}

function readTile(atlas: Pick<SprayAtlas, "size" | "rgba">, edge: number, x0: number, y0: number): Tile {
  const alpha = new Float32Array(edge * edge), rowSums = new Float32Array((edge + 1) * edge);
  const covered: number[] = [], points = new Float32Array(edge * edge * 4);
  for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) {
    const i = y * edge + x, source = ((y0 + y) * atlas.size + x0 + x) * 8 + 3, below = source + atlas.size * 4;
    const cover = (atlas.rgba[source]! + atlas.rgba[source + 4]! + atlas.rgba[below]! + atlas.rgba[below + 4]!) / 1020;
    alpha[i] = cover;
    const prefix = y * (edge + 1) + x;
    rowSums[prefix + 1] = rowSums[prefix]! + cover;
    if (cover >= SPRAY_CUT) covered.push(i);
    points[i * 4 + 2] = 0.5;
    points[i * 4 + 3] = 1;
  }
  return { edge, alpha, covered, rowSums, points };
}

/** Mean leaf alpha inside the dot's ellipse, with space outside the tile counted as empty. */
function meanAlpha(tile: Tile, x: number, y: number, rx: number, ry: number): number {
  const { edge, rowSums } = tile;
  let sum = 0, samples = 0;
  for (let dy = -Math.floor(ry); dy <= ry; dy++) {
    const span = Math.floor(rx * Math.sqrt(1 - (dy / ry) ** 2));
    samples += 2 * span + 1;
    if (y + dy < 0 || y + dy >= edge) continue;
    const row = (y + dy) * (edge + 1);
    sum += rowSums[row + Math.min(edge, x + span + 1)]! - rowSums[row + Math.max(0, x - span)]!;
  }
  return sum / samples;
}

/** Paint one dot and count the texels newly covered at 50% or more. */
function paintDot(tile: Tile, x: number, y: number, rx: number, ry: number, turn: number, kind: "blossom" | "fruit"): number {
  const { edge, alpha, points } = tile;
  const ix = Math.floor(x), iy = Math.floor(y);
  if (x - rx - 0.5 < 0 || x + rx + 0.5 > edge || y - ry - 0.5 < 0 || y + ry + 0.5 > edge || alpha[iy * edge + ix]! < SPRAY_CUT) return 0;
  const blossom = kind === "blossom", channel = blossom ? 0 : 1, pixels = Math.min(rx, ry);
  let added = 0;
  for (let py = Math.floor(y - ry); py <= Math.floor(y + ry); py++) for (let px = Math.floor(x - rx); px <= Math.floor(x + rx); px++) {
    const i = py * edge + px, leaf = alpha[i]!;
    if (leaf < 0.01) continue;
    const dx = (px + 0.5 - x) / rx, dy = (py + 0.5 - y) / ry;
    const dist = Math.hypot(dx, dy);
    const petal = blossom ? (1 + Math.cos(5 * (Math.atan2(dy, dx) - turn))) / 2 : 0;
    const radius = blossom ? 0.68 + 0.32 * petal : 1;
    const cover = clamp01(0.5 + (radius - dist) * pixels) * leaf;
    if (cover === 0) continue;
    const offset = i * 4, before = points[offset + channel]!;
    points[offset + channel] = Math.max(before, cover);
    if (before < 0.5 && points[offset + channel]! >= 0.5) added++;
    const tone = blossom
      ? 0.37 + 0.19 * clamp01(dist) + 0.14 * petal * clamp01(dist)
      : 0.26 + 0.29 * Math.sqrt(Math.max(0, 1 - dist ** 2)) - 0.14 * (dx + dy)
        + 0.22 * Math.exp(-35 * ((dx + 0.32) ** 2 + (dy + 0.35) ** 2));
    points[offset + 2] = points[offset + 2]! * (1 - cover) + clamp01(tone) * cover;
    if (blossom) {
      const eye = clamp01(0.5 + (0.28 - dist) * pixels);
      points[offset + 3] = points[offset + 3]! * (1 - cover) + (1 - eye) * cover;
    }
  }
  return added;
}

function paintGroups(tile: Tile, params: SprayParams, kind: "blossom" | "fruit", dots: SprayDots, random: RandomStream): void {
  const { edge, covered } = tile;
  const target = Math.ceil(covered.length * dots.density);
  const u = edge / params.length, v = u / params.aspect;
  const spread = 0.5 * dots.size * Math.sqrt(dots.cluster);
  // Small dots remain readable: at least 1.5 pixels on the shorter axis, keeping the aspect.
  const minRadius = 1.5 / Math.min(u, v), radius = Math.max(minRadius, dots.size / 2);
  const rx = radius * u, ry = radius * v;
  const attempts = Math.min(25000, Math.max(256, Math.ceil(target * 48 / (Math.PI * rx * ry * Math.sqrt(dots.cluster)))));
  let painted = 0;
  for (let attempt = 0; attempt < attempts && painted < target; attempt++) {
    let cx = 0, cy = 0, best = -1;
    for (let pick = 0; pick < 5; pick++) {
      const index = covered[random.int(0, covered.length - 1)]!, x = index % edge, y = Math.floor(index / edge);
      const score = meanAlpha(tile, x, y, rx, ry);
      if (score > best) { cx = x + 0.5; cy = y + 0.5; best = score; }
    }
    for (let dot = 0; dot < dots.cluster && painted < target; dot++) {
      const turn = random.range(0, 2 * Math.PI), offset = dot === 0 ? 0 : Math.sqrt(random.next()) * spread;
      const x = cx + Math.cos(turn) * offset * u, y = cy + Math.sin(turn) * offset * v;
      const size = Math.max(minRadius, dots.size / 2 * random.range(0.8, 1.15));
      painted += paintDot(tile, x, y, size * u, size * v * (kind === "fruit" ? 1.12 : 1), random.range(0, 2 * Math.PI), kind);
    }
  }
}

export function bakeSprayPoints(params: SprayParams, seed: number, atlas: Pick<SprayAtlas, "size" | "rgba">): SprayPoints | null {
  if (params.blossom.density === 0 && params.fruit.density === 0) return null;
  const size = atlas.size / 2, edge = size / GRID, rgba = new Uint8Array(size * size * 4);
  for (let t = 0; t < GRID * GRID; t++) {
    const x0 = (t % GRID) * edge, y0 = Math.floor(t / GRID) * edge;
    const tile = readTile(atlas, edge, x0, y0);
    for (const kind of ["blossom", "fruit"] as const) {
      const dots = params[kind];
      if (dots.density > 0) paintGroups(tile, params, kind, dots, createStream(seed, `spray-points/${kind}/${t}`));
    }
    for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) {
      const offset = (y * edge + x) * 4, out = ((y0 + y) * size + x0 + x) * 4;
      rgba[out] = byte(tile.points[offset]!);
      rgba[out + 1] = byte(tile.points[offset + 1]!);
      const drawn = rgba[out] !== 0 || rgba[out + 1] !== 0;
      rgba[out + 2] = drawn ? byte(tile.points[offset + 2]!) : 128;
      rgba[out + 3] = drawn ? byte(tile.points[offset + 3]!) : 255;
    }
  }
  return { size, rgba };
}
