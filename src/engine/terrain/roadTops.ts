import { snowTrackChurn, type SnowTrackMap } from "../environment/snowTrackMap.ts";
import type { SnowMouth } from "./snowTurns.ts";
import { smoothstep } from "../environment/surfaceResponse.ts";
import type { Vec3 } from "../../core/index.ts";
import type { SnowUseHit, SnowUseProfile } from "./snowUse.ts";
import type { Footpaths } from "./footpaths.ts";
import type { SnowOpenings } from "./snowOpenings.ts";
import type { SnowDeck } from "./deckSnow.ts";

export const ROAD_SNOW_MAX_LIFT = 0.3;
/** Metres beside a road over which its lift runs out. A step would follow the terrain's lattice as saw teeth. */
export const ROAD_SNOW_SHOULDER = 1;
/** Keep the frame to the outer foot of a ploughed bank, past the lift fade. */
export const ROAD_SNOW_FRAME = 1.4;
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
  readonly decks?: readonly SnowDeck[];
  readonly originX: number;
  readonly originZ: number;
  readonly mouths: readonly SnowMouth[];
  /** Local-space candidates, including triangles straddling cell cuts. */
  chunksIn(x: number, z: number, radius: number): RoadChunk[];
  readonly profiles: readonly SnowUseProfile[];
  /** On a hit, report the winning triangle's frame and whether it is an edge strip. */
  topAt(worldX: number, worldZ: number, hit?: RoadHit): number | null;
  /** The closest edge at least `above` high, null beyond `reach` metres. */
  edgeAt(worldX: number, worldZ: number, reach: number, above?: number, out?: RoadEdge): RoadEdge | null;
  /** Conservative by the 2 m cells the triangles touch, not a chunk's bounds: a bend's hold much open ground. */
  intersects(minX: number, minZ: number, maxX: number, maxZ: number): boolean;
}

/** How much of a road's snow the ground beside it takes, 1 at the edge. */
export interface RoadSnowGround {
  readonly tops: RoadTops;
  readonly paths?: Footpaths;
  readonly openings?: SnowOpenings | undefined;
  tracks?: SnowTrackMap | null;
  /** The finest vertices of the drawn snow. Wheels stand on its triangles, not on the finer track map. */
  readonly mesh?: {
    readonly x: number; readonly z: number; readonly step: number;
    /** The prepared vertex knows which road stands on the ground. Undefined outside the window. */
    profileAt?(x: number, z: number): number | undefined;
  };
  /** Full-resolution displaced ground, independent of camera and LOD. */
  baseAt(x: number, z: number): number | null;
}

/** How much of a road's snow the ground beside it takes, 1 at the edge. */
export function roadShoulder(ground: RoadSnowGround | null, x: number, z: number): number {
  const edge = ground?.tops.edgeAt(x, z, ROAD_SNOW_SHOULDER);
  if (!edge || roadSnowLift(edge.top, ground!.baseAt(edge.x, edge.z)) === null) return 0;
  return 1 - smoothstep(0, ROAD_SNOW_SHOULDER, edge.distance);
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
  function frame(out: Partial<SnowUseHit>, a: number, b: number, c: number, u: number, v: number) {
    if (!uv || !use || !profile) {
      if ("profile" in out) {
        out.churn = 0;
        out.profile = out.across = out.along = out.traffic = 0;
        out.framed = false;
      }
      return;
    }
    const w = 1 - u - v;
    out.churn = 0;
    out.profile = profile;
    const first = w * uv[a]! + u * uv[b]! + v * uv[c]!;
    const second = w * uv[a + 1]! + u * uv[b + 1]! + v * uv[c + 1]!;
    const sill = use[a] === 2;
    out.across = sill ? second : first;
    out.along = sill ? first : second;
    out.framed = w * use[a]! + u * use[b]! + v * use[c]! >= .5;
    out.traffic = w * use[a + 1]! + u * use[b + 1]! + v * use[c + 1]!;
  }
  const col = (x: number) => Math.floor((x - minX) / STEP);
  const row = (z: number) => Math.floor((z - minZ) / STEP);
  const width = col(maxX) + 1;
  const buckets = new Map<number, number[]>();
  const strip = (i: number) => !!blend && blend[indices[i]!]! + blend[indices[i + 1]!]! + blend[indices[i + 2]!]! > 0;
  // Only the outline can be closest to a point beside the road: the sides one triangle alone has.
  type Side = [number, number, boolean?];
  const sides = new Map<number, Side>(), outline = new Map<number, Side[]>();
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
  const edge = (x: number, z: number, reach: number, above: number, out: RoadEdge, inside?: (x: number, z: number) => boolean): boolean => {
    let found = false;
    for (let r = row(z - reach); r <= row(z + reach); r++) for (let c = Math.max(0, col(x - reach)); c <= Math.min(width - 1, col(x + reach)); c++) {
      const lines = outline.get(r * width + c);
      if (!lines) continue;
      for (const line of lines) {
        if (inside && line[2]) continue;
        const a = line[0], b = line[1];
        const ax = p[a]!, az = p[a + 2]!, dx = p[b]! - ax, dz = p[b + 2]! - az;
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        const top = p[a + 1]! + t * (p[b + 1]! - p[a + 1]!);
        if (top < above) continue;
        const ex = ax + t * dx, ez = az + t * dz, limit = found ? out.distance : reach;
        if (Math.abs(x - ex) > limit || Math.abs(z - ez) > limit) continue;
        const distance = Math.hypot(x - ex, z - ez);
        if (distance > limit) continue;
        // A cell cut or UV seam can have two different vertex indices. For
        // the inward fade only, discard such internal sides once, lazily.
        if (inside) {
          if (line[2] === undefined) {
            const step = .002 / (Math.hypot(dx, dz) || 1);
            line[2] = inside(ax + dx / 2 - dz * step, az + dz / 2 + dx * step);
          }
          if (line[2]) continue;
        }
        found = true;
        out.x = ex;
        out.z = ez;
        out.top = top;
        out.distance = distance;
        frame(out, a / 3 * 2, b / 3 * 2, a / 3 * 2, t, 0);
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
        frame(hit, indices[i]! * 2, indices[i + 1]! * 2, indices[i + 2]! * 2, u / area, v / area);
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

const MOUTH_REACH = 1.5, OUTLINE_FADE = .6; // metres
const bin = (x: number, z: number) => z * 0x1000000 + x;
interface MouthEdge { x: number; z: number; dx: number; dz: number; traffic: number; change: number }

/** The vertices on the other side of a cell cut have different indices.
 * Match positions before indexing the surviving sides by their expanded bounds. */
function mouthEdges(chunks: readonly RoadChunk[]) {
  const sides = new Map<string, MouthEdge | null>();
  for (const { positions: p, indices, use, profile, blend } of chunks) {
    if (!use || !profile) continue;
    let first = 0;
    while (first < use.length && use[first]! >= .5) first += 2;
    if (first === use.length) continue;
    const position = (a: number) => p[3 * a] + "/" + p[3 * a + 1] + "/" + p[3 * a + 2];
    const side = (a: number, b: number) => {
      const u = position(a), v = position(b);
      const key = u < v ? u + ":" + v : v + ":" + u;
      if (sides.has(key)) { sides.set(key, null); return; }
      const x = p[3 * a]!, z = p[3 * a + 2]!, traffic = use[2 * a + 1]!;
      sides.set(key, { x, z, dx: p[3 * b]! - x, dz: p[3 * b + 2]! - z, traffic, change: use[2 * b + 1]! - traffic });
    };
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
      if (use[2 * a]! >= .5 || use[2 * b]! >= .5 || use[2 * c]! >= .5 || (blend && blend[a]! + blend[b]! + blend[c]! > 0)) continue;
      side(a, b); side(b, c); side(c, a);
    }
  }
  const bins = new Map<number, MouthEdge[]>();
  for (const edge of sides.values()) {
    if (!edge) continue;
    const { x, z, dx, dz } = edge;
    const low = (a: number, d: number) => Math.floor((Math.min(a, a + d) - MOUTH_REACH) / STEP);
    const high = (a: number, d: number) => Math.floor((Math.max(a, a + d) + MOUTH_REACH) / STEP);
    for (let j = low(z, dz); j <= high(z, dz); j++) for (let i = low(x, dx); i <= high(x, dx); i++) {
      const key = bin(i, j), list = bins.get(key);
      if (list) list.push(edge);
      else bins.set(key, [edge]);
    }
  }
  return bins;
}

/** Chunk cells in the mesh builder use centroids, so triangles can extend into neighbouring cells. */
export function createRoadTops(chunks: readonly RoadChunk[], [ox, oy, oz]: Readonly<Vec3>, profiles: readonly SnowUseProfile[] = [], junctions: readonly SnowMouth[] = []): RoadTops {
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
    return { chunk, minX, minZ, maxX, maxZ, get faces() { return sample ??= bucket(chunk, minX, minZ, maxX); } };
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
  const nearby = new Map<number, SnowMouth[]>();
  for (const m of junctions) {
    for (let z = cell(m.at[2] - 16); z <= cell(m.at[2] + 16); z++) for (let x = cell(m.at[0] - 16); x <= cell(m.at[0] + 16); x++) {
      const key = bin(x, z), list = nearby.get(key);
      if (list) list.push(m);
      else nearby.set(key, [m]);
    }
  }
  const mouths = mouthEdges(chunks);
  const outline: RoadEdge = { x: 0, z: 0, top: 0, distance: 0 };
  const probe = { strip: false };
  const inside = (x: number, z: number) => rawTop(x, z, probe) !== -Infinity && !probe.strip;
  function rawTop(x: number, z: number, hit?: RoadHit) {
    const list = cells.get(cell(z))?.get(cell(x));
    let top = -Infinity;
    if (list) for (const b of list) {
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) top = b.faces.at(x, z, top, hit);
    }
    return top;
  }
  function edgeAt(worldX: number, worldZ: number, reach: number, above = -Infinity,
    out: RoadEdge = { x: 0, z: 0, top: 0, distance: 0 }, exterior = false) {
    const x = worldX - ox, z = worldZ - oz;
    let found = false;
    for (let r = cell(z - reach); r <= cell(z + reach); r++) for (let c = cell(x - reach); c <= cell(x + reach); c++) {
      const list = cells.get(r)?.get(c);
      if (!list) continue;
      for (const b of list) {
        if (x < b.minX - reach || x > b.maxX + reach || z < b.minZ - reach || z > b.maxZ + reach) continue;
        if (b.faces.edge(x, z, found ? out.distance : reach, above - oy, out, exterior ? inside : undefined)) found = true;
      }
    }
    if (!found) return null;
    out.x += ox;
    out.z += oz;
    out.top += oy;
    return out;
  }
  function blendMouth(x: number, z: number, hit: RoadHit) {
    let share = hit.framed ? 0 : 1;
    const edges = hit.framed && mouths.get(bin(Math.floor(x / STEP), Math.floor(z / STEP)));
    if (edges) {
      let best = MOUTH_REACH ** 2, traffic = hit.traffic!;
      for (const e of edges) {
        const u = x - e.x, v = z - e.z;
        const t = Math.max(0, Math.min(1, (u * e.dx + v * e.dz) / (e.dx * e.dx + e.dz * e.dz || 1)));
        const d = (u - t * e.dx) ** 2 + (v - t * e.dz) ** 2;
        if (d < best) { best = d; traffic = e.traffic + t * e.change; }
      }
      share = 1 - smoothstep(0, MOUTH_REACH, Math.sqrt(best));
      hit.traffic = hit.traffic! + (traffic - hit.traffic!) * share;
    }
    if (share > 0) {
      const edge = edgeAt(x + ox, z + oz, OUTLINE_FADE, -Infinity, outline, true);
      hit.churn = edge ? share * smoothstep(0, OUTLINE_FADE, edge.distance) : share;
    }
  }
  return {
    profiles, edgeAt, mouths: junctions, originX: ox, originZ: oz,
    chunksIn(x, z, radius) {
      const result = new Set<RoadChunk>();
      for (let r = cell(z - radius); r <= cell(z + radius); r++) for (let c = cell(x - radius); c <= cell(x + radius); c++) {
        const list = cells.get(r)?.get(c);
        if (list) for (const b of list) if (b.maxX >= x - radius && b.minX <= x + radius &&
            b.maxZ >= z - radius && b.minZ <= z + radius) result.add(b.chunk);
      }
      return [...result];
    },
    topAt(worldX, worldZ, hit) {
      const x = worldX - ox, z = worldZ - oz;
      const top = rawTop(x, z, hit);
      if (top === -Infinity) return null;
      if (hit?.profile && !hit.strip && mouths.size) {
        blendMouth(x, z, hit);
        const profile = profiles[hit.profile];
        if (junctions.length && profile && Math.abs(hit.across!) >= profile.half - .8) {
          hit.churn = snowTrackChurn(nearby.get(bin(cell(x), cell(z))), hit as SnowUseHit, profile, x, z);
        }
      }
      return top + oy;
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
