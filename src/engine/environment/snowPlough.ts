import type { SnowUse, SnowUseProfile } from "../terrain/snowUse.ts";
import type { SnowWear } from "./snowTraffic.ts";
import { smoothstep } from "./surfaceResponse.ts";

export const SNOW_PLOUGH = {
  traffic: [.7, .85], amount: .3, keep: [.05, .1],
  tight: .45, room: .85, inner: [.35, .1], clear: [-.25, .15],
  rise: .4, fall: .55, end: 1.25, wander: .12, height: 1.15, melt: .15,
  slow: 2 * Math.PI / 2.7, bend: 2 * Math.PI / 6.3, swell: .1, cell: .6, detail: .33, amplitude: .22,
  climb: .5, tile: 2.4, relief: .08, step: .04, fade: [30, 60],
} as const;

// At the 2 m limit, including drift: 2 * 1.16 * (1.15 * 1.32 - 1).
export const SNOW_PLOUGH_MAX_RISE = 1.21;

/** Metres inside the road edge from which a passage is known: the bank's inner foot (.35 + .12) and a 25 cm cell across.
 * Pixels interpolate the opening. Starting it under the bank would shade half a bank along the lattice's triangles. */
export const SNOW_OPENING_INSIDE = .9;

const p = SNOW_PLOUGH;

// Upper 24 bits fit exactly in f32. Keep the multiplies and shifts unsigned in bankNoise.
function hash(x: number, y: number): number {
  const v = (Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801)) >>> 0;
  const a = Math.imul(v ^ (v >>> 15), 2654435769) >>> 0;
  return (Math.imul(a ^ (a >>> 13), 3266489917) >>> 8) / 8388608 - 1;
}

function bankNoise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y);
  const u = smoothstep(0, 1, x - i), v = smoothstep(0, 1, y - j);
  const a = hash(i, j) * (1 - u) + hash(i + 1, j) * u;
  const b = hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u;
  return a * (1 - v) + b * v;
}

/** Depth before tyre or foot pressure. Only the bank resists that pressure. */
export function ploughedSnow(depth: number, use: SnowUse, profile: SnowUseProfile, wear: SnowWear, out?: { bank: number }): number {
  if (out) out.bank = 0;
  const fade = use.fade ?? 1;
  if (profile.path || profile.centre > 0 || !wear.amount || !fade || use.traffic <= p.traffic[0] * fade) return depth;
  const keep = p.keep[0] + (p.keep[1] - p.keep[0]) * wear.fresh;
  if (depth <= keep) return depth;
  const share = smoothstep(...p.traffic, use.traffic / fade) * smoothstep(0, p.amount, wear.amount) * fade;
  const removed = depth - keep;
  if (!use.framed) return depth - removed * (share * use.churn);
  const s = Math.abs(use.across) - profile.half;
  const room = (profile.walks[use.across < 0 ? 0 : 1]?.[0] ?? Infinity) - profile.half;
  const inner = p.inner[0] + (p.inner[1] - p.inner[0]) * Math.min(1, Math.max(0, (room - p.tight) / p.room));
  const walk = s >= room;
  const cleared = walk ? 0 : Math.max(1 - smoothstep(...p.clear, s + inner), use.churn);
  const base = depth - removed * (share * Math.max(cleared, use.opening ?? 0));
  const closed = share * (1 - Math.max(use.opening ?? 0, walk ? 0 : use.churn));
  if (!closed || s + inner <= -p.wander || s + inner >= p.end + p.wander) return base;
  const wave = Math.sin(p.slow * use.along + (use.across < 0 ? Math.PI : 0) + 1.4 * Math.sin(p.bend * use.along));
  const u = s + inner - p.wander * wave;
  const bank = closed * smoothstep(0, p.rise, u) * (1 - smoothstep(p.fall, p.end, u));
  if (!bank) return base;
  const x = use.along / p.cell, y = (use.across + (use.across < 0 ? 17 : 0)) / p.cell;
  const lumps = 1 + p.swell * wave + p.amplitude * ((1 - p.detail) * bankNoise(x, y) + p.detail * bankNoise(2 * x, 2 * y));
  const crest = Math.max(depth * p.height, removed / (removed + p.melt)) * lumps;
  if (out) out.bank = bank;
  return base + Math.max(0, crest - base) * bank;
}
