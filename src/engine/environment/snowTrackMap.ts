import { createStream } from "../procgen/random.ts";
import { periodicFbm2 } from "../procgen/texture/tileNoise.ts";
import { WHEEL_OFFSET, wheelOffset, type SnowUse, type SnowUseProfile } from "../terrain/snowUse.ts";
import { smoothstep } from "./surfaceResponse.ts";
import { kerbRoom, type SnowMouth } from "../terrain/snowTurns.ts";

export const TRACK_SIZE = 512;
export const TILE_METRES = 32;
export const STRIP_WIDTH = 4, STRIP_LENGTH = 64;
export const RIM = .15;
/** Half width of a wheel line's bed and of its foot, and where its ridge stands, metres from its middle. */
export const RUT_EDGE = [.13, .4] as const, RIDGE_AT = .47;
export const TRACK_ZERO = Math.round(255 * RIM / (1 + RIM));
const N = TRACK_SIZE;
/** `side`: metres from the middle of the nearest wheel line, so that tyre detail can follow its bends. */
export interface SnowTracks { rut: number; light: number; grain: number; side: number }
/** Texel steps per metre of `side` around 128. */
export const SIDE_SCALE = 240;
export const encodeSide = (d: number) => Math.max(0, Math.min(255, 128 + d * SIDE_SCALE));
export type LaneStrips = readonly [Uint8Array, Uint8Array];
/** Centre in the same XZ space as the road mesh, snapped to whole texels. */
export interface SnowTrackTile {
  readonly x: number; readonly z: number; readonly data: Uint8Array;
  readonly mouth: SnowMouth;
}
export interface SnowTrackMap { readonly strips: LaneStrips; readonly tiles: readonly SnowTrackTile[] }

function clearTracks(out: SnowTracks): SnowTracks {
  out.rut = out.light = out.side = 0;
  out.grain = .5;
  return out;
}

/** The pavement between the painted edge and the mouth still has main-road UVs.
 * Swept kerbs/walks have along outside [from,to]. Extend the mouth mask over
 * just this opening when preparing SnowUse for the regional texture and physics. */
export function openingChurn(m: SnowMouth, across: number, along: number, x: number, z: number): number {
  const a = across * m.bank, half = m.through.profile.half;
  if (a < half - .8 || a > m.half + .001 || along <= m.from || along >= m.to) return 0;
  let room = Math.min(along - m.from, m.to - along) * .5;
  for (const corner of m.corners) {
    room = Math.min(room, kerbRoom(m, corner, x, z));
  }
  return smoothstep(0, .6, room);
}

/** Two roads' metres meet at a corner's ends. A trodden band that wanders by them runs straight there. */
function walkCalm(mouths: readonly SnowMouth[] | undefined, x: number, z: number): number {
  let calm = 0;
  if (mouths) for (const { corners } of mouths) for (const { centre, radius, straight } of corners) {
    const d = Math.sqrt((x - centre[0]) ** 2 + (z - centre[1]) ** 2) - Math.hypot(radius, straight);
    calm = Math.max(calm, 1 - smoothstep(.5, 5, d));
  }
  return calm;
}

export function snowTrackChurn(mouths: readonly SnowMouth[] | undefined, use: SnowUse, p: SnowUseProfile, x: number, z: number): number {
  const walk = use.framed && p.walks[use.across < 0 ? 0 : 1];
  if (walk && Math.abs(use.across) >= walk[0]) return walkCalm(mouths, x, z);
  if (Math.abs(use.across) < p.half - .8) return use.churn;
  let churn = use.framed && Math.abs(use.across) > p.half + .001 ? 0 : use.churn;
  if (!mouths) return churn;
  for (let i = 0; i < mouths.length; i++) {
    const m = mouths[i]!, cx = m.at[0], cz = m.at[2];
    if (Math.abs(x - cx) > TILE_METRES / 2 || Math.abs(z - cz) > TILE_METRES / 2) continue;
    // RoadTops' outer edge includes the sidewalk. At the port the asphalt
    // actually stops at the kerb, even though the mouth blend is still full.
    const { point, tangent } = m.approach.frames[0]!;
    const along = ((x - point[0]) * tangent[0] + (z - point[1]) * tangent[1]) * m.approach.sign;
    if (use.framed && along >= -.01 && along < 1.51 && p.half === m.approach.profile.half
        && Math.abs((use.along - m.approach.along) * m.approach.sign - along) < .2) {
      churn = Math.min(churn, smoothstep(0, .6, p.half - Math.abs(use.across)));
    }
    if (m.through.profile.half !== p.half || m.bank * use.across < 0) continue;
    if (use.framed && m.half > p.half) churn = Math.max(churn, openingChurn(m, use.across, use.along, x, z));
    if (!use.framed) {
      for (const corner of m.corners) {
        churn = Math.min(churn, smoothstep(0, .6, kerbRoom(m, corner, x, z)));
      }
      // A split farm track opens a gap down its centre at the port.
      const gap = m.approach.profile.centre / 2;
      if (gap && along > -.6 && along <= .01) {
        const lateral = Math.abs((x - point[0]) * tangent[1] - (z - point[1]) * tangent[0]);
        const inner = smoothstep(gap, gap + .15, lateral);
        const outer = smoothstep(0, .4, m.approach.profile.half - lateral);
        churn += (inner * outer - churn) * smoothstep(-.6, 0, along);
      }
    }
  }
  return churn;
}

function* strip(seed: number): Generator<void, Uint8Array> {
  const rng = createStream(seed, "wheels");
  const pairs = Array.from({ length: rng.int(4, 6) }, (_, i) => ({
    bias: (i % 2 ? 1 : -1) * rng.range(.09, .35), phase: rng.range(0, 6.28),
    frequency: rng.int(2, 5), amplitude: rng.range(.1, .26), fade: rng.range(0, 6.28),
    offset: 0, intensity: 0,
  }));
  const data = new Uint8Array(N * N * 4);
  const histogram = new Uint32Array(256);
  const phase = rng.range(0, 6.28);
  for (let y = 0; y < N; y++) {
    const v = (y + .5) / N, angle = v * 2 * Math.PI;
    const drift = .065 * Math.sin(2 * angle + phase) + .043 * Math.sin(5 * angle - phase);
    for (const p of pairs) {
      p.offset = p.bias + p.amplitude * Math.sin(angle * p.frequency + p.phase) + .04 * Math.cos(angle * 7 + p.fade);
      p.intensity = smoothstep(-.9, .4, Math.sin(2 * angle + p.fade) + .4 * Math.cos(5 * angle + p.phase));
    }
    for (let x = 0; x < N; x++) {
      if (!(x % 64)) yield;
      const u = ((x + .5) / N - .5) * STRIP_WIDTH;
      const i = (y * N + x) * 4;
      const cross = (u - drift) * 4;
      // Large wet streaks break into finer parallel threads. All octaves wrap at 64 m.
      const noise = periodicFbm2(cross, v * 27, 16, 4, 2, .73, seed, 27);
      const grain = Math.max(0, Math.min(255, Math.round(128 + 330 * noise)));
      data[i + 2] = grain;
      histogram[grain]!++;
      const crumbs = periodicFbm2(u * 18, v * 470, 72, 2, 2, .65, seed + 73, 470);
      const side = Math.abs(u - drift) - WHEEL_OFFSET;
      const edge = Math.abs(side) + .09 * crumbs + noise * .09;
      const rut = 1 - smoothstep(...RUT_EDGE, edge);
      const ridge = RIM * (1 - smoothstep(0, .165, Math.abs(edge - RIDGE_AT)));
      let light = 0;
      for (const pair of pairs) {
        const distance = Math.abs(Math.abs(u - pair.offset) - WHEEL_OFFSET);
        light = Math.max(light, pair.intensity * (1 - smoothstep(.05, .2, distance + .08 * crumbs)));
      }
      const fade = 1 - smoothstep(1.3, 1.48, Math.abs(u));
      data[i] = Math.round(255 * (RIM + (rut - ridge) * fade) / (1 + RIM));
      data[i + 1] = Math.round(255 * light * fade);
      data[i + 3] = Math.round(encodeSide(side));
    }
  }
  // Equalise once at bake time so wet thresholds have the same meaning on both variants.
  let sum = 0;
  for (let i = 0; i < histogram.length; i++) {
    const count = histogram[i]!;
    histogram[i] = Math.round(255 * (sum + .5 * count) / (N * N));
    sum += count;
  }
  for (let i = 2; i < data.length; i += 4) {
    if ((i & 8191) === 2) yield;
    data[i] = histogram[data[i]!]!;
  }
  return data;
}

export function* laneStripSteps(): Generator<void, LaneStrips> {
  return [yield* strip(371), yield* strip(8803)];
}

export function finishBake<T>(steps: Generator<void, T>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export function bakeLaneStrips(): LaneStrips {
  return finishBake(laneStripSteps());
}

function channel(data: Uint8Array, i: number, j: number, u: number, v: number) {
  const a = data[i]!, b = data[j]!;
  return (a + u * (data[i + 4]! - a)) * (1 - v) + (b + u * (data[j + 4]! - b)) * v;
}

// Level zero, texel centres at half integers. Only strips reach the wrap in Y.
function bilinear(data: Uint8Array, x: number, y: number, weight: number, out: SnowTracks) {
  const col = Math.floor(x), row = Math.floor(y);
  const i = ((row & (N - 1)) * N + col) * 4, j = (((row + 1) & (N - 1)) * N + col) * 4;
  const u = x - col, v = y - row;
  const red = channel(data, i, j, u, v);
  const rut = red === TRACK_ZERO ? 0 : red * ((1 + RIM) / 255) - RIM;
  out.rut += (rut - out.rut) * weight;
  out.light += (channel(data, i + 1, j + 1, u, v) / 255 - out.light) * weight;
  out.grain += (channel(data, i + 2, j + 2, u, v) / 255 - out.grain) * weight;
  out.side += ((channel(data, i + 3, j + 3, u, v) - 128) / SIDE_SCALE - out.side) * weight;
}

export function sampleLaneStrip(strips: LaneStrips, id: number, p: SnowUseProfile, across: number, along: number, out: SnowTracks) {
  clearTracks(out);
  if (!id || p.path || Math.abs(across) >= p.half || Math.abs(across) < p.centre / 2) return out;
  const lane = p.centre ? 0 : Math.min(p.lanes - 1, Math.floor((across + p.half) / p.laneWidth));
  const offset = p.centre ? across : across + p.half - (lane + .5) * p.laneWidth;
  const u = offset * WHEEL_OFFSET / wheelOffset(p) * (lane & 1 ? -1 : 1);
  const v = along + (lane & 1 ? 27 : 0);
  const room = (p.centre ? p.half : p.laneWidth / 2) - Math.abs(offset);
  const fade = smoothstep(0, .22, room) * (1 - smoothstep(1.65, 1.95, Math.abs(u)));
  if (fade > 0) bilinear(strips[(id + lane) & 1]!, (u / STRIP_WIDTH + .5) * N - .5, v * (N / STRIP_LENGTH) - .5, fade, out);
  return out;
}

/** Prefer the most interior tile in overlaps. Crossfade the final metre into the higher
 * resolution lane field: re-filtering a 7.8 mm strip on a 62.5 mm grid loses fine detail. */
export function sampleSnowTracks(map: SnowTrackMap, use: SnowUse, profile: SnowUseProfile | undefined,
  x: number, z: number, out: SnowTracks): SnowTracks {
  clearTracks(out);
  if (!profile || profile.path || !use.profile || use.traffic <= 0 ||
      (use.framed && ((!use.churn && Math.abs(use.across) >= profile.half) || Math.abs(use.across) < profile.centre / 2))) return out;
  let best: SnowTrackTile | undefined, room = 0;
  for (let i = 0; i < map.tiles.length; i++) {
    const tile = map.tiles[i]!;
    const d = TILE_METRES / 2 - Math.max(Math.abs(x - tile.x), Math.abs(z - tile.z));
    if (d > room) { best = tile; room = d; }
  }
  if (room < 1 && use.framed) sampleLaneStrip(map.strips, use.profile, profile, use.across, use.along, out);
  const scale = N / TILE_METRES;
  if (best && room > .5 / scale) bilinear(best.data, (x - best.x) * scale + (N - 1) / 2,
    (z - best.z) * scale + (N - 1) / 2, smoothstep(.5 / scale, 1, room), out);
  return out;
}
