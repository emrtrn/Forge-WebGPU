import type { Vec3 } from "../../core/index.ts";
import type { SnowUseHit, SnowUseProfile } from "./snowUse.ts";

export const ROAD_SNOW_MAX_LIFT = 0.3;
/** Metres beside a road over which its lift runs out. A step would follow the terrain's lattice as saw teeth. */
export const ROAD_SNOW_SHOULDER = 1;
/** The least step up that is a kerb, not the road's own slope, and the metres in front of it the snow banks over. */
export const ROAD_KERB_STEP = 0.08;
export const ROAD_SNOW_BANK = 0.5;

/** Null excludes decks. A slightly buried road still accepts snow at terrain height. */
export function roadSnowLift(top: number | null, base: number | null, contactY?: number): number | null {
  if (top === null || base === null || (contactY !== undefined && Math.abs(contactY - top) > 0.1)) return null;
  const lift = top - base;
  return lift >= -0.03 && lift <= ROAD_SNOW_MAX_LIFT ? Math.max(0, lift) : null;
}

/** The closest point of a road's surface in plan, its edge strips left out: those dip below the ground. */
export interface RoadEdge extends Partial<SnowUseHit> {
  x: number;
  z: number;
  top: number;
  distance: number;
}

export type RoadHit = Partial<SnowUseHit> & { strip: boolean };

export interface RoadTops {
  readonly profiles: readonly SnowUseProfile[];
  /** On a hit, report the winning triangle's frame and whether it is an edge strip. */
  topAt(worldX: number, worldZ: number, hit?: RoadHit): number | null;
  /** The closest edge at least `above` high, null beyond `reach` metres. */
  edgeAt(worldX: number, worldZ: number, reach: number, above?: number, out?: RoadEdge): RoadEdge | null;
  /** Conservative by the 2 m cells the triangles touch, not a chunk's bounds: a bend's hold much open ground. */
  intersects(minX: number, minZ: number, maxX: number, maxZ: number): boolean;
}

export interface RoadSnowGround {
  readonly tops: RoadTops;
  /** Full-resolution displaced ground, independent of camera and LOD. */
  baseAt(x: number, z: number): number | null;
}

export interface RoadChunk {
  readonly uv?: Float32Array | undefined;
  readonly use?: Float32Array | undefined;
  readonly profile?: number;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  /** By vertex, above 0 on an edge strip (the road model's `_GROUNDBLEND`). */
  readonly blend?: Float32Array | undefined;
}

const CELL = 32;
const STEP = 2;
const cell = (v: number) => Math.floor(v / CELL);

/** Only reached for a chunk whose bounds contain the query. Buckets hold offsets into its original index buffer. */
function bucket({ positions: p, indices, blend, uv, use, profile }: RoadChunk, minX: number, minZ: number, maxX: number) {
  function frame(out: Partial<SnowUseHit>, a: number, b: number, c: number, u: number, v: number, strip: boolean) {
    if (!uv || !use || !profile) {
      if ("profile" in out) {
        out.profile = out.across = out.along = out.traffic = 0;
        out.framed = false;
      }
      return;
    }
    const w = 1 - u - v;
    out.profile = profile;
    out.across = w * uv[a]! + u * uv[b]! + v * uv[c]!;
    out.along = w * uv[a + 1]! + u * uv[b + 1]! + v * uv[c + 1]!;
    out.framed = w * use[a]! + u * use[b]! + v * use[c]! >= .5;
    out.traffic = strip ? 0 : w * use[a + 1]! + u * use[b + 1]! + v * use[c + 1]!;
  }
  const col = (x: number) => Math.floor((x - minX) / STEP);
  const row = (z: number) => Math.floor((z - minZ) / STEP);
  const width = col(maxX) + 1;
  const buckets = new Map<number, number[]>();
  const strip = (i: number) => !!blend && blend[indices[i]!]! + blend[indices[i + 1]!]! + blend[indices[i + 2]!]! > 0;
  // Only the outline can be closest to a point beside the road: the sides one triangle alone has.
  const sides = new Map<number, [number, number]>(), outline = new Map<number, [number, number][]>();
  const side = (a: number, b: number) => {
    const key = Math.min(a, b) * p.length + Math.max(a, b);
    if (!sides.delete(key)) sides.set(key, [a, b]);
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
    const ax = p[a]!, bx = p[b]!, cx = p[c]!, az = p[a + 2]!, bz = p[b + 2]!, cz = p[c + 2]!;
    if ((bz - az) * (cx - ax) <= (bx - ax) * (cz - az)) continue;
    if (!strip(i)) {
      side(a, b);
      side(b, c);
      side(c, a);
    }
    const x0 = col(Math.min(ax, bx, cx)), x1 = col(Math.max(ax, bx, cx));
    const z0 = row(Math.min(az, bz, cz)), z1 = row(Math.max(az, bz, cz));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const key = z * width + x;
      const list = buckets.get(key);
      if (list) list.push(i);
      else buckets.set(key, [i]);
    }
  }
  for (const line of sides.values()) {
    const [a, b] = line;
    const x1 = col(Math.max(p[a]!, p[b]!)), z1 = row(Math.max(p[a + 2]!, p[b + 2]!));
    for (let z = row(Math.min(p[a + 2]!, p[b + 2]!)); z <= z1; z++) for (let x = col(Math.min(p[a]!, p[b]!)); x <= x1; x++) {
      const key = z * width + x;
      const list = outline.get(key);
      if (list) list.push(line);
      else outline.set(key, [line]);
    }
  }
  const edge = (x: number, z: number, reach: number, above: number, out: RoadEdge): boolean => {
    let found = false;
    for (let r = row(z - reach); r <= row(z + reach); r++) for (let c = Math.max(0, col(x - reach)); c <= Math.min(width - 1, col(x + reach)); c++) {
      const lines = outline.get(r * width + c);
      if (!lines) continue;
      for (const [a, b] of lines) {
        const ax = p[a]!, az = p[a + 2]!, dx = p[b]! - ax, dz = p[b + 2]! - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const ex = ax + t * dx, ez = az + t * dz, distance = Math.hypot(x - ex, z - ez);
        const top = p[a + 1]! + t * (p[b + 1]! - p[a + 1]!);
        if (top < above || distance > (found ? out.distance : reach)) continue;
        found = true;
        out.x = ex;
        out.z = ez;
        out.top = top;
        out.distance = distance;
        frame(out, a / 3 * 2, b / 3 * 2, a / 3 * 2, t, 0, false);
      }
    }
    return found;
  };
  const at = (x: number, z: number, above: number, hit?: RoadHit) => {
    const list = buckets.get(row(z) * width + col(x));
    let top = above;
    if (list) for (const i of list) {
      const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
      const ax = p[a]!, az = p[a + 2]!, bx = p[b]! - ax, bz = p[b + 2]! - az, cx = p[c]! - ax, cz = p[c + 2]! - az;
      const area = bz * cx - bx * cz;
      const u = (z - az) * cx - (x - ax) * cz, v = bz * (x - ax) - bx * (z - az);
      if (u < 0 || v < 0 || u + v > area) continue;
      const ay = p[a + 1]!;
      const y = ay + (u * (p[b + 1]! - ay) + v * (p[c + 1]! - ay)) / area;
      if (y <= top) continue;
      top = y;
      if (hit) {
        hit.strip = strip(i);
        frame(hit, indices[i]! * 2, indices[i + 1]! * 2, indices[i + 2]! * 2, u / area, v / area, hit.strip);
      }
    }
    return top;
  };
  const intersects = (x0: number, z0: number, x1: number, z1: number) => {
    for (let r = row(z0); r <= row(z1); r++) for (let c = Math.max(0, col(x0)); c <= Math.min(width - 1, col(x1)); c++) {
      if (buckets.has(r * width + c)) return true;
    }
    return false;
  };
  return { at, edge, intersects };
}

/** Chunk cells in the mesh builder use centroids, so triangles can extend into neighbouring cells. */
export function createRoadTops(chunks: readonly RoadChunk[], [ox, oy, oz]: Readonly<Vec3>, profiles: readonly SnowUseProfile[] = []): RoadTops {
  const cells = new Map<number, Map<number, ReturnType<typeof bounds>[]>>();
  function bounds(chunk: RoadChunk) {
    const p = chunk.positions;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      minX = Math.min(minX, p[i]!);
      maxX = Math.max(maxX, p[i]!);
      minZ = Math.min(minZ, p[i + 2]!);
      maxZ = Math.max(maxZ, p[i + 2]!);
    }
    let sample: ReturnType<typeof bucket> | undefined;
    return { minX, minZ, maxX, maxZ, get faces() { return sample ??= bucket(chunk, minX, minZ, maxX); } };
  }
  for (const chunk of chunks) {
    const box = bounds(chunk);
    for (let z = cell(box.minZ); z <= cell(box.maxZ); z++) {
      let row = cells.get(z);
      if (!row) cells.set(z, row = new Map());
      for (let x = cell(box.minX); x <= cell(box.maxX); x++) {
        const list = row.get(x);
        if (list) list.push(box);
        else row.set(x, [box]);
      }
    }
  }
  return {
    profiles,
    topAt(worldX, worldZ, hit) {
      const x = worldX - ox, z = worldZ - oz;
      const list = cells.get(cell(z))?.get(cell(x));
      let top = -Infinity;
      if (list) for (const b of list) {
        if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) top = b.faces.at(x, z, top, hit);
      }
      return top === -Infinity ? null : top + oy;
    },
    edgeAt(worldX, worldZ, reach, above = -Infinity, out = { x: 0, z: 0, top: 0, distance: 0 }) {
      const x = worldX - ox, z = worldZ - oz;
      let found = false;
      for (let r = cell(z - reach); r <= cell(z + reach); r++) for (let c = cell(x - reach); c <= cell(x + reach); c++) {
        const list = cells.get(r)?.get(c);
        if (!list) continue;
        for (const b of list) {
          if (x < b.minX - reach || x > b.maxX + reach || z < b.minZ - reach || z > b.maxZ + reach) continue;
          if (b.faces.edge(x, z, found ? out.distance : reach, above - oy, out)) found = true;
        }
      }
      if (!found) return null;
      out.x += ox;
      out.z += oz;
      out.top += oy;
      return out;
    },
    intersects(minX, minZ, maxX, maxZ) {
      for (let z = cell(minZ - oz); z <= cell(maxZ - oz); z++) {
        const row = cells.get(z);
        if (!row) continue;
        for (let x = cell(minX - ox); x <= cell(maxX - ox); x++) {
          if (row.get(x)?.some(b => b.maxX >= minX - ox && b.minX <= maxX - ox && b.maxZ >= minZ - oz && b.minZ <= maxZ - oz
            && b.faces.intersects(minX - ox, minZ - oz, maxX - ox, maxZ - oz))) return true;
        }
      }
      return false;
    },
  };
}
