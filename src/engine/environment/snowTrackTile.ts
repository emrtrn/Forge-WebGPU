import type { RoadChunk } from "../terrain/roadTops.ts";
import type { SnowUseProfile } from "../terrain/snowUse.ts";
import { snowTurnSteps, turnNormal, type SnowMouth, type SnowTurn } from "../terrain/snowTurns.ts";
import { lightStrength, rutStrength } from "./snowTraffic.ts";
import { smoothstep } from "./surfaceResponse.ts";
import {
  finishBake, openingChurn, RIM, sampleLaneStrip, TILE_METRES, TRACK_SIZE as N, TRACK_ZERO,
  type LaneStrips, type SnowTrackTile,
} from "./snowTrackMap.ts";

const SCALE = N / TILE_METRES;
const PAD = 8; // An outline just off the tile must give the same fade on either tile.
const W = N + 2 * PAD;
const ZERO = TRACK_ZERO;
const RANGE = 255 / (1 + RIM);

/** Reuse between tiles. Only the returned RGBA layer is retained by the map. */
export function trackWorkspace() {
  return {
    top: new Float32Array(W * W), traffic: new Float32Array(W * W), mask: new Uint8Array(W * W),
    across: new Float32Array(W * W), along: new Float32Array(W * W), frame: new Int16Array(W * W),
  };
}
type Workspace = ReturnType<typeof trackWorkspace>;

// Highest upward-facing triangle wins, as in roadTops. Keep non-driving faces in the
// height test: the sidewalk can be drawn directly over a parking bay's asphalt.
function* raster(chunk: RoadChunk, profiles: readonly SnowUseProfile[], ox: number, oz: number, w: Workspace, openings: readonly SnowMouth[]) {
  const { positions: p, indices, uv, blend, use, profile = 0 } = chunk;
  const road = profiles[profile];
  for (let j = 0; j < indices.length; j += 3) {
    if (!(j % 48)) yield;
    const a = indices[j]!, b = indices[j + 1]!, c = indices[j + 2]!;
    const ax = (p[3 * a]! - ox) * SCALE, az = (p[3 * a + 2]! - oz) * SCALE;
    const bx = (p[3 * b]! - ox) * SCALE, bz = (p[3 * b + 2]! - oz) * SCALE;
    const cx = (p[3 * c]! - ox) * SCALE, cz = (p[3 * c + 2]! - oz) * SCALE;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx)));
    const z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz))), z1 = Math.min(W - 1, Math.floor(Math.max(az, bz, cz)));
    if (x1 < x0 || z1 < z0) continue;
    const area = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (area <= 0) continue;
    const ux = (az - cz) / area, uz = (cx - ax) / area, vx = (bz - az) / area, vz = (ax - bx) / area;
    const valid = road && !road.path && profile && uv && use && !(blend && blend[a]! + blend[b]! + blend[c]! > 0);
    const sill = use?.[2 * a] === 2 ? 1 : 0;
    const frame = use?.[2 * a];
    const constantFrame = use && frame === use[2 * b] && frame === use[2 * c];
    const flow = use?.[2 * a + 1];
    const constantFlow = use && flow === use[2 * b + 1] && flow === use[2 * c + 1];
    const ay = p[3 * a + 1]!, by = p[3 * b + 1]! - ay, cy = p[3 * c + 1]! - ay;
    for (let z = z0; z <= z1; z++) {
      if (!(z % 8)) yield;
      for (let x = x0; x <= x1; x++) {
        const u = (x - ax) * ux + (z - az) * uz, v = (x - ax) * vx + (z - az) * vz, r = 1 - u - v;
        if (u < -1e-7 || v < -1e-7 || r < -1e-7) continue;
        const i = z * W + x, y = ay + u * by + v * cy;
        if (y <= w.top[i]!) continue;
        w.top[i] = y;
        w.frame[i] = 0;
        if (!valid) continue;
        const framed = constantFrame ? frame! >= .5 : use[2 * a]! * r + use[2 * b]! * u + use[2 * c]! * v >= .5;
        const across = uv[2 * a + sill]! * r + uv[2 * b + sill]! * u + uv[2 * c + sill]! * v;
        const along = uv[2 * a + 1 - sill]! * r + uv[2 * b + 1 - sill]! * u + uv[2 * c + 1 - sill]! * v;
        if (framed && Math.abs(across) < road.centre / 2) continue;
        let open = !framed;
        if (framed && Math.abs(across) >= road.half) {
          for (const m of openings) {
            if (m.through.profile.half === road.half && openingChurn(m, across, along, ox + x / SCALE, oz + z / SCALE)) open = true;
          }
          if (!open) continue;
        }
        w.frame[i] = open ? -profile : profile;
        w.across[i] = across;
        w.along[i] = along;
        w.traffic[i] = constantFlow ? flow! : use[2 * a + 1]! * r + use[2 * b + 1]! * u + use[2 * c + 1]! * v;
      }
    }
  }
}

// Short chamfer distance in thirds of a texel, saturated beyond the last 40 cm.
function* outline({ frame, mask }: Workspace) {
  for (let i = W + 1; i < W * (W - 1) - 1; i++) {
    if (!(i % 4096)) yield;
    mask[i] = frame[i] ? Math.min(22, mask[i - 1]! + 3, mask[i - W]! + 3, mask[i - W - 1]! + 4, mask[i - W + 1]! + 4) : 0;
  }
  for (let i = W * (W - 1) - 2; i > W; i--) {
    if (!(i % 4096)) yield;
    if (mask[i]) mask[i] = Math.min(mask[i]!, mask[i + 1]! + 3, mask[i + W]! + 3, mask[i + W + 1]! + 4, mask[i + W - 1]! + 4);
  }
}

function* lanes(data: Uint8Array, w: Workspace, strips: LaneStrips, profiles: readonly SnowUseProfile[],
  mouths: readonly SnowMouth[], ox: number, oz: number) {
  const hit = { rut: 0, light: 0, grain: .5, fine: .5 };
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!x) yield;
    const i = (z + PAD) * W + x + PAD, j = (z * N + x) * 4, id = w.frame[i]!;
    if (!id || !w.traffic[i]) continue;
    const along = w.along[i]!, across = w.across[i]!;
    let fade = 1, lightFade = 1;
    if (id > 0) {
      for (let k = 0; k < mouths.length; k++) {
        const approach = mouths[k]!.approach;
        const d = (along - approach.along) * approach.sign;
        if (d < -.05 || d > 6) continue;
        // Distinguish roads with identical sections and coincident along coordinates.
        const { point, tangent } = approach.frames[0]!;
        const dx = ox + x / SCALE - point[0], dz = oz + z / SCALE - point[1];
        if (Math.abs(dx * tangent[0] + dz * tangent[1] - d * approach.sign) < 1 &&
            Math.abs(dx * tangent[1] - dz * tangent[0] - across) < 1.5) {
          const enter = smoothstep(-2.7, 3.3, d);
          fade *= enter;
          lightFade *= enter;
          // RoadTops blends traffic over the first 1.5 m of the approach. Undo
          // its effect on depth, so quiet lines keep their own depth up to the mouth.
          if (d < 1.5) {
            const local: number = w.traffic[i]!;
            const blended: number = local + (mouths[k]!.through.traffic - local) * (1 - smoothstep(0, 1.5, d));
            w.traffic[i] = blended;
            if (blended > local) {
              fade *= rutStrength(local) / rutStrength(blended);
              lightFade *= lightStrength(local) / lightStrength(blended);
            }
          }
        }
      }
      sampleLaneStrip(strips, id, profiles[id]!, across, along, hit);
      // Uint8 stores truncate. All channels are non-negative.
      data[j] = (RIM + hit.rut * fade) * RANGE + .5;
      data[j + 1] = 255 * hit.light * lightFade + .5;
      data[j + 2] = 255 * hit.grain + .5;
      data[j + 3] = 128.5 + fade * (255 * hit.fine - 128);
    } else {
      // The patch UV runs across the extended main-road plane, outside its lane range.
      const col = Math.floor(along * 128) & (N - 1), row = Math.floor(across * 8) & (N - 1);
      data[j + 2] = strips[0][(row * N + col) * 4 + 2]!;
    }
  }
}

// Sweep both tyres between successive path normals. Half-open end planes assign
// each texel to one slice even on a bend. Reuse strip detail in the path's frame.
function* stamp(data: Uint8Array, w: Workspace, strip: Uint8Array, turn: SnowTurn, ox: number, oz: number) {
  const { points, light, phase, strength, traffic } = turn;
  const width = light ? .205 : .51, pressing = light ? lightStrength : rutStrength;
  let normal = turnNormal(turn, 0);
  let prev = turn.start.gauge;
  for (let k = 1; k < points.length; k++) {
    if (!(k % 4)) yield;
    const next = turnNormal(turn, k);
    const a = points[k - 1]!, b = points[k]!;
    const t = k / (points.length - 1);
    const gauge = turn.start.gauge + (turn.end.gauge - turn.start.gauge) * smoothstep(.18, .82, t);
    const mid = (k - .5) / (points.length - 1);
    const fade = strength * smoothstep(0, .09, mid) * smoothstep(0, turn.movement === "straight" ? .09 : .18, 1 - mid);
    const line = phase * 8 + k * 3;
    for (let sign = -1; sign <= 1; sign += 2) {
      const ax = (a[0] + normal[0] * prev * sign - ox) * SCALE, az = (a[1] + normal[1] * prev * sign - oz) * SCALE;
      const bx = (b[0] + next[0] * gauge * sign - ox) * SCALE, bz = (b[1] + next[1] * gauge * sign - oz) * SCALE;
      const dx = bx - ax, dz = bz - az, inv = 1 / (SCALE * Math.sqrt(dx * dx + dz * dz));
      const rx = Math.max(Math.abs(normal[0]), Math.abs(next[0])) * width * SCALE + .2;
      const rz = Math.max(Math.abs(normal[1]), Math.abs(next[1])) * width * SCALE + .2;
      const x0 = Math.max(0, Math.ceil(Math.min(ax, bx) - rx)), x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx) + rx));
      const z0 = Math.max(0, Math.ceil(Math.min(az, bz) - rz)), z1 = Math.min(N - 1, Math.floor(Math.max(az, bz) + rz));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const u = (z - az) * normal[0] - (x - ax) * normal[1], v = (x - bx) * next[1] - (z - bz) * next[0];
        if (u < 0 || v <= 0) continue;
        const d = ((x - ax) * dz - (z - az) * dx) * inv;
        if (Math.abs(d) > width) continue;
        const index = (z + PAD) * W + x + PAD;
        if (!w.frame[index] || !w.traffic[index]) continue;
        const local = w.traffic[index]!;
        const s = local > traffic ? fade * pressing(traffic) / pressing(local) : fade;
        const j = (z * N + x) * 4;
        if (light && s * 255 <= data[j + 1]!) continue;
        const row = Math.floor(line + 3 * u / (u + v)) & (N - 1);
        const texel = (row * N + Math.floor(256 + sign * 96 + d * 128)) * 4;
        const grain = strip[texel + 2]!, fine = strip[texel + 3]!;
        const edge = Math.abs(d) + .00032 * (fine - 128) + .00015 * (grain - 128);
        const value = s * (1 - (light ? smoothstep(.06, .2, edge) : smoothstep(.1, .33, edge)));
        if (light) {
          if (value * 255 <= data[j + 1]!) continue;
          data[j + 1] = 255 * value + .5;
        } else {
          const ridge = RIM * (1 - smoothstep(0, .14, Math.abs(edge - .4))) * s;
          const red = ((RIM + value - ridge) * RANGE + .5) | 0;
          if (red > ZERO ? red <= data[j]! : data[j]! > ZERO || red >= data[j]!) continue;
          data[j] = red;
        }
        if (light && data[j]! > ZERO + value * RANGE) continue;
        data[j + 2] = data[j + 2]! + value * (grain - data[j + 2]!) + .5;
        data[j + 3] = 128.5 + s * (fine - 128);
      }
    }
    normal = next;
    prev = gauge;
  }
}

export function bakeSnowTrackTile(...args: Parameters<typeof snowTileSteps>): SnowTrackTile {
  return finishBake(snowTileSteps(...args));
}

export function* snowTileSteps(mouth: SnowMouth, mouths: readonly SnowMouth[], chunks: readonly RoadChunk[],
  profiles: readonly SnowUseProfile[], strips: LaneStrips, w = trackWorkspace()): Generator<void, SnowTrackTile> {
  const x = Math.round(mouth.at[0] * SCALE) / SCALE, z = Math.round(mouth.at[2] * SCALE) / SCALE;
  const ox = x - (N - 1) / (2 * SCALE), oz = z - (N - 1) / (2 * SCALE);
  yield;
  w.top.fill(-Infinity);
  w.frame.fill(0);
  const neighbours = mouths.filter(m => Math.abs(m.at[0] - x) <= 48 && Math.abs(m.at[2] - z) <= 48);
  const openings = neighbours.filter(m => m.half > m.through.profile.half);
  for (const chunk of chunks) yield* raster(chunk, profiles, ox - PAD / SCALE, oz - PAD / SCALE, w, openings);
  yield* outline(w);
  const data = new Uint8Array(N * N * 4);
  data[0] = ZERO;
  data[2] = data[3] = 128;
  const pixels = new Uint32Array(data.buffer);
  pixels.fill(pixels[0]!);
  yield;
  yield* lanes(data, w, strips, profiles, neighbours, ox, oz);
  for (const m of neighbours) for (const turn of yield* snowTurnSteps(m, neighbours)) {
    yield* stamp(data, w, strips[turn.light ? 1 : 0], turn, ox, oz);
  }
  for (let k = 0; k < N; k++) for (let i = 0; i < N; i++) {
    if (!i && !(k % 4)) yield;
    const d = w.mask[(k + PAD) * W + i + PAD]!;
    if (!d || d >= 21) continue;
    const fade = smoothstep(1.5, 21, d), j = (k * N + i) * 4;
    data[j] = Math.round(ZERO + (data[j]! - ZERO) * fade);
    data[j + 1] = Math.round(data[j + 1]! * fade);
    data[j + 3] = Math.round(128 + (data[j + 3]! - 128) * fade);
  }
  return { x, z, data, mouth };
}
