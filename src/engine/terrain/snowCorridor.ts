import { SNOW_PLOUGH } from "../environment/snowPlough.ts";
import { SNOW_TRAFFIC } from "../environment/snowTraffic.ts";
import { SNOW_WALK } from "../environment/snowWalk.ts";
import { smoothstep } from "../environment/surfaceResponse.ts";
import type { RoadChunk, RoadTops } from "./roadTops.ts";
import type { SnowUseProfile } from "./snowUse.ts";

/** Metres beside a road that the map measures. Covers the two coarsest quads the corridor is opened for. */
export const CORRIDOR_REACH = 12;
const MAX_SIDE = 2048;
/** Offsets to the nearest road, in 1/64 m. */
const UNIT = 64, NONE = 0x7fff;

export interface SnowCorridor {
  /** World metres of the first texel's corner. */
  x: number; z: number;
  width: number; height: number;
  /** Metres a texel spans. */
  texel: number;
  /** Two bytes a texel: distance to the road over `CORRIDOR_REACH`, share of the snow its traffic removes. */
  data: Uint8Array;
}

/** Loose snow gone from a whole lane: ploughed away, and packed between the wheel lines. */
export function corridorShare(traffic: number, centre: number): number {
  const ploughed = centre === 0 ? smoothstep(...SNOW_PLOUGH.traffic, traffic) : 0;
  const packed = SNOW_TRAFFIC.blanket[2] * smoothstep(SNOW_TRAFFIC.blanket[0], SNOW_TRAFFIC.blanket[1], traffic);
  return ploughed + (1 - ploughed) * packed;
}

/** Loose snow trodden away along the middle of a sidewalk. */
const walkShare = (traffic: number): number =>
  SNOW_WALK.pressure[0] + (SNOW_WALK.pressure[1] - SNOW_WALK.pressure[0]) * smoothstep(0, SNOW_WALK.full, traffic);

/** Where the far terrain has to lower its snow. Its camera grid knows the roads only nearby. */
export function* snowCorridorSteps(chunks: readonly RoadChunk[], tops: Pick<RoadTops, "originX" | "originZ">,
  profiles: readonly SnowUseProfile[]): Generator<void, SnowCorridor | null> {
  const lanes: number[] = []; // x and z of three corners, share
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity, count = 0;
  for (const { positions: p, indices, blend, use, uv, profile } of chunks) {
    const section = profile ? profiles[profile] : undefined;
    if (!use || !uv || !section || section.path) continue;
    for (let i = 0; i < indices.length; i += 3) {
      if (++count % 4096 === 0) yield;
      const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
      const traffic = Math.max(...corners.map(v => use[2 * v + 1]!));
      if (!corners.every(v => use[2 * v + 1]! > 0) || (blend && corners.some(v => blend[v]! > 0))) continue;
      const across = corners.reduce((sum, v) => sum + uv[2 * v + Number(use[2 * v] === 2)]!, 0) / 3;
      const walk = section.walks[across < 0 ? 0 : 1];
      const share = walk && Math.abs(across) > walk[0] && corners.every(v => use[2 * v]! >= .5)
        ? walkShare(traffic) : corridorShare(traffic, section.centre);
      if (share < .02) continue;
      for (const v of corners) {
        const x = p[3 * v]!, z = p[3 * v + 2]!;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        lanes.push(x, z);
      }
      lanes.push(share);
    }
  }
  if (!lanes.length) return null;
  const pad = CORRIDOR_REACH + 2;
  const texel = Math.max(1, (Math.max(maxX - minX, maxZ - minZ) + 2 * pad) / MAX_SIDE);
  const width = Math.ceil((maxX - minX + 2 * pad) / texel), height = Math.ceil((maxZ - minZ + 2 * pad) / texel);
  const x0 = minX - pad, z0 = minZ - pad;
  const dx = new Int16Array(width * height).fill(NONE), dz = new Int16Array(width * height);
  const data = new Uint8Array(2 * width * height);

  // Exact beside the lanes, then carried outwards a texel at a time.
  for (let i = 0; i < lanes.length; i += 7) {
    if (i % (7 * 1024) === 0) yield;
    const [ax, az, bx, bz, cx, cz, share] = lanes.slice(i, i + 7) as [number, number, number, number, number, number, number];
    const from = (v: number, start: number) => Math.max(0, Math.floor((v - start) / texel - 1.5));
    const endX = Math.min(width - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / texel + .5));
    const endZ = Math.min(height - 1, Math.ceil((Math.max(az, bz, cz) - z0) / texel + .5));
    for (let row = from(Math.min(az, bz, cz), z0); row <= endZ; row++) for (let col = from(Math.min(ax, bx, cx), x0); col <= endX; col++) {
      const x = x0 + (col + .5) * texel, z = z0 + (row + .5) * texel;
      const s0 = (bx - ax) * (z - az) - (bz - az) * (x - ax), s1 = (cx - bx) * (z - bz) - (cz - bz) * (x - bx);
      const s2 = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
      let ox = 0, oz = 0;
      if (Math.min(s0, s1, s2) < 0 && Math.max(s0, s1, s2) > 0) {
        let best = Infinity;
        for (const [px, pz, qx, qz] of [[ax, az, bx, bz], [bx, bz, cx, cz], [cx, cz, ax, az]] as const) {
          const ex = qx - px, ez = qz - pz, length = ex * ex + ez * ez;
          const t = length ? Math.min(1, Math.max(0, ((x - px) * ex + (z - pz) * ez) / length)) : 0;
          const vx = px + t * ex - x, vz = pz + t * ez - z, d = vx * vx + vz * vz;
          if (d < best) { best = d; ox = vx; oz = vz; }
        }
      }
      const at = row * width + col, qx = Math.round(ox * UNIT), qz = Math.round(oz * UNIT), d = qx * qx + qz * qz;
      const old = dx[at] === NONE ? Infinity : dx[at]! ** 2 + dz[at]! ** 2, value = Math.round(share * 255);
      if (d > old || (d === old && value <= data[2 * at + 1]!)) continue;
      dx[at] = qx;
      dz[at] = qz;
      data[2 * at + 1] = value;
    }
  }
  const step = Math.round(texel * UNIT), limit = (CORRIDOR_REACH * UNIT) ** 2;
  const take = (at: number, col: number, row: number, i: number, j: number) => {
    const c = col + i, r = row + j;
    if (c < 0 || r < 0 || c >= width || r >= height) return;
    const from = r * width + c;
    if (dx[from] === NONE) return;
    const x = dx[from]! + i * step, z = dz[from]! + j * step, d = x * x + z * z;
    if (d > limit || (dx[at] !== NONE && d >= dx[at]! ** 2 + dz[at]! ** 2)) return;
    dx[at] = x;
    dz[at] = z;
    data[2 * at + 1] = data[2 * from + 1]!;
  };
  for (const way of [1, -1]) {
    for (let n = 0; n < height; n++) {
      if (n % 32 === 0) yield;
      const row = way > 0 ? n : height - 1 - n;
      for (let m = 0; m < width; m++) {
        const col = way > 0 ? m : width - 1 - m, at = row * width + col;
        take(at, col, row, -way, 0);
        for (let i = -1; i <= 1; i++) take(at, col, row, i, -way);
      }
      for (let m = width - 1; m >= 0; m--) {
        const col = way > 0 ? m : width - 1 - m;
        take(row * width + col, col, row, way, 0);
      }
    }
  }
  for (let at = 0; at < dx.length; at++) {
    data[2 * at] = dx[at] === NONE ? 255 : Math.min(255, Math.round(Math.hypot(dx[at]!, dz[at]!) / UNIT / CORRIDOR_REACH * 255));
  }
  return { x: x0 + tops.originX, z: z0 + tops.originZ, width, height, texel, data };
}
