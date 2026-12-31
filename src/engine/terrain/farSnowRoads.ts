import { SNOW_PLOUGH as p } from "../environment/snowPlough.ts";
import { finishBake } from "../environment/snowTrackMap.ts";
import type { RoadChunk, RoadHit, RoadTops } from "./roadTops.ts";
import type { SnowUseProfile } from "./snowUse.ts";

const CELL = 128, STEP = 1, REACH = 1.35 * STEP;
const bin = (x: number, z: number) => z * 0x1000000 + x;
const rows = [-p.wander, .1, .25, p.rise, p.fall, .9, p.end + p.wander];

export interface FarSnowCell {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  positions: Float32Array;
  normals: Float32Array;
  /** Across, along, traffic, churn. */
  frame: Float32Array;
  /** Profile × 2 + framed, opening, bank, drop. */
  shape: Float32Array;
  indices: Uint32Array;
}

function newCell() {
  return {
    positions: [] as number[], normals: [] as number[], frame: [] as number[], shape: [] as number[],
    indices: [] as number[], vertices: new Map<number, number>(),
  };
}
type Cell = ReturnType<typeof newCell>;

function finish({ positions, normals, frame, shape, indices }: Cell): FarSnowCell {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]!, y = positions[i + 1]!, z = positions[i + 2]!;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    const length = Math.hypot(normals[i]!, normals[i + 1]!, normals[i + 2]!);
    if (!length) normals[i + 1] = 1;
    else for (let j = i; j < i + 3; j++) normals[j] = normals[j]! / length;
  }
  return { minX, minY, minZ, maxX, maxY, maxZ, positions: Float32Array.from(positions), normals: Float32Array.from(normals),
    frame: Float32Array.from(frame), shape: Float32Array.from(shape), indices: Uint32Array.from(indices) };
}

interface Edge {
  x: number; y: number; z: number;
  nx: number; nz: number;
  side: number; profile: number; k: number; traffic: number;
  previous?: Edge; next?: Edge;
  section?: Point[];
}
interface Point { key: number; x: number; y: number; z: number; across: number; churn: number; drop: number; edge: Edge }

/** Sample each metre once, including where it falls on a triangle or chunk boundary. */
function bankEdges(tops: RoadTops, originY: number) {
  const hit: RoadHit = { strip: false };
  const bins = new Map<number, Edge[]>(), edges: Edge[] = [];
  function nearest(e: Edge, k: number, radius: number) {
    let best: Edge | undefined, distance = radius ** 2;
    for (let j = Math.floor((e.z - radius) / REACH); j <= Math.floor((e.z + radius) / REACH); j++) {
      for (let i = Math.floor((e.x - radius) / REACH); i <= Math.floor((e.x + radius) / REACH); i++) {
        const list = bins.get(bin(i, j));
        if (!list) continue;
        for (const other of list) {
          if (other.k !== k || other.side !== e.side || other.profile !== e.profile || other.nx * e.nx + other.nz * e.nz < .7) continue;
          const d = (other.x - e.x) ** 2 + (other.z - e.z) ** 2;
          if (d <= distance) { distance = d; best = other; }
        }
      }
    }
    return best;
  }
  return {
    add(e: Edge) {
      if (nearest(e, e.k, .005)) return;
      // A paved mouth interrupts the whole bank, including its foot on the verge.
      const top = tops.topAt(tops.originX + e.x, tops.originZ + e.z, hit);
      if (top !== null && Math.abs(top - originY - e.y) <= .35 && hit.churn === 1) return;
      const key = bin(Math.floor(e.x / REACH), Math.floor(e.z / REACH));
      const list = bins.get(key);
      if (list) list.push(e);
      else bins.set(key, [e]);
      edges.push(e);
    },
    *connect() {
      let count = 0;
      for (const e of edges) {
        if (++count % 512 === 0) yield;
        const next = nearest(e, e.k + 1, REACH);
        if (!next || nearest(next, e.k, REACH) !== e) continue;
        e.next = next;
        next.previous = e;
      }
      return edges;
    },
  };
}

/** The same local origin as the grounded chunks. Only the top queries use world metres. */
export function buildFarSnowRoads(chunks: readonly RoadChunk[], tops: RoadTops, profiles: readonly SnowUseProfile[], originY = 0): FarSnowCell[] {
  return finishBake(farSnowRoadSteps(chunks, tops, profiles, originY));
}

export function* farSnowRoadSteps(chunks: readonly RoadChunk[], tops: RoadTops, profiles: readonly SnowUseProfile[], originY: number): Generator<void, FarSnowCell[]> {
  const cells = new Map<number, Cell>(), banks = bankEdges(tops, originY);
  function cell(sumX: number, sumZ: number) {
    const key = bin(Math.floor(sumX / (3 * CELL)), Math.floor(sumZ / (3 * CELL)));
    let cell = cells.get(key);
    if (!cell) cells.set(key, cell = newCell());
    return cell;
  }
  let offset = 0, triangles = 0;
  for (const { positions: pos, indices, blend, use, uv, profile } of chunks) {
    if (!use || !uv || !profile) continue;
    const section = profiles[profile];
    if (!section) continue;
    const { half, centre } = section;
    const across = (v: number) => uv[v * 2 + Number(use[v * 2] === 2)]!;
    const along = (v: number) => uv[v * 2 + Number(use[v * 2] !== 2)]!;
    const traffic = (v: number) => use[v * 2 + 1]!;
    function vertex(cell: Cell, v: number, framed: boolean, plain: boolean, nx: number, ny: number, nz: number) {
      const key = 3 * (offset + v) + (plain ? 2 : Number(framed));
      let index = cell.vertices.get(key);
      if (index === undefined) {
        index = cell.positions.length / 3;
        cell.vertices.set(key, index);
        cell.positions.push(pos[3 * v]!, pos[3 * v + 1]!, pos[3 * v + 2]!);
        cell.normals.push(0, 0, 0);
        cell.frame.push(framed ? across(v) : 0, framed ? along(v) : 0, plain ? 0 : traffic(v), framed || plain ? 0 : 1);
        cell.shape.push(profile! * 2 + Number(framed), 0, 0, 0);
      }
      const i = index * 3;
      cell.normals[i] = cell.normals[i]! + nx;
      cell.normals[i + 1] = cell.normals[i + 1]! + ny;
      cell.normals[i + 2] = cell.normals[i + 2]! + nz;
      cell.indices.push(index);
    }
    for (let i = 0; i < indices.length; i += 3) {
      if (++triangles % 2048 === 0) yield;
      const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
      if (!(traffic(a) > 0 && traffic(b) > 0 && traffic(c) > 0)) continue;
      const x = pos[3 * a]!, y = pos[3 * a + 1]!, z = pos[3 * a + 2]!;
      const bx = pos[3 * b]! - x, by = pos[3 * b + 1]! - y, bz = pos[3 * b + 2]! - z;
      const cx = pos[3 * c]! - x, cy = pos[3 * c + 1]! - y, cz = pos[3 * c + 2]! - z;
      const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx;
      if (ny < 0 || (!ny && !nx && !nz)) continue;
      const target = cell(3 * x + bx + cx, 3 * z + bz + cz);
      const strip = !!blend && blend[a]! + blend[b]! + blend[c]! > 0;
      // Snow rounds a kerb off: its upright face takes the light of the snow on top. Neither it nor the edge strip is
      // worn: the whole section would pass within a few centimetres.
      const flat = ny > Math.hypot(nx, nz) ? 1 : 0;
      const framed = Math.min(use[2 * a]!, use[2 * b]!, use[2 * c]!) >= .5;
      for (const v of [a, b, c]) vertex(target, v, framed, strip || !flat, flat * nx, flat * ny, flat * nz);
      if (strip || !ny || !framed || section.path || centre !== 0 || Math.max(traffic(a), traffic(b), traffic(c)) <= p.traffic[0]) continue;

      // Invert the triangle in road metres at (±half, k). Take the side facing the carriageway.
      const u = across(a), v = along(a), bu = across(b) - u, cu = across(c) - u, bv = along(b) - v, cv = along(c) - v;
      const det = bu * cv - bv * cu;
      if (Math.abs(det) < 1e-8) continue;
      const gx = bz * cu - cz * bu, gz = cx * bu - bx * cu;
      for (let side = -1; side <= 1; side += 2) {
        const du = side * half - u;
        if (du < Math.min(0, bu, cu) - 1e-5 || du > Math.max(0, bu, cu) + 1e-5 || Math.min(0, side * bu, side * cu) >= side * du) continue;
        const scale = side / Math.hypot(gx, gz);
        const first = Math.ceil((v + Math.min(0, bv, cv)) / STEP - 1e-5);
        const last = Math.floor((v + Math.max(0, bv, cv)) / STEP + 1e-5);
        for (let k = first; k <= last; k++) {
          const dv = k * STEP - v;
          const s = (du * cv - dv * cu) / det, t = (dv * bu - du * bv) / det;
          if (s < -1e-5 || t < -1e-5 || s + t > 1.00001) continue;
          const flow = (1 - s - t) * traffic(a) + s * traffic(b) + t * traffic(c);
          if (flow > p.traffic[0]) banks.add({ x: x + s * bx + t * cx, y: y + s * by + t * cy, z: z + s * bz + t * cz,
            nx: gx * scale, nz: gz * scale, k, side, profile, traffic: flow });
        }
      }
    }
    offset += pos.length / 3;
  }

  let key = 0;
  const hit: RoadHit = { strip: false };
  function crossSection(edge: Edge) {
    if (edge.section) return edge.section;
    const { half, walks } = profiles[edge.profile]!;
    const room = (walks[edge.side < 0 ? 0 : 1]?.[0] ?? Infinity) - half;
    const inner = p.inner[0] + (p.inner[1] - p.inner[0]) * Math.min(1, Math.max(0, (room - p.tight) / p.room));
    const end = !edge.previous || !edge.next;
    const points: Point[] = [];
    for (const u of rows) {
      const s = u - inner, x = edge.x + edge.nx * s, z = edge.z + edge.nz * s;
      const top = tops.topAt(x + tops.originX, z + tops.originZ, hit);
      const near = top !== null && Math.abs(top - originY - edge.y) <= .35;
      points.push({ key: --key, edge, x, z, y: near ? top - originY : edge.y, across: edge.side * (half + s),
        churn: end ? 1 : near ? hit.churn ?? 0 : 0, drop: 0 });
    }
    points.push({ ...points[points.length - 1]!, key: --key, drop: .4 });
    return edge.section = points;
  }
  function bankVertex(cell: Cell, point: Point) {
    const { key, edge, x, y, z, across, churn, drop } = point;
    let index = cell.vertices.get(key);
    if (index === undefined) {
      index = cell.positions.length / 3;
      cell.vertices.set(key, index);
      cell.positions.push(x, y, z);
      cell.normals.push(0, 1, 0);
      cell.frame.push(across, edge.k * STEP, edge.traffic, churn);
      cell.shape.push(edge.profile * 2 + 1, 0, 1, drop);
    }
    cell.indices.push(index);
  }
  function face(a: Point, b: Point, c: Point) {
    const target = cell(a.x + b.x + c.x, a.z + b.z + c.z);
    bankVertex(target, a); bankVertex(target, b); bankVertex(target, c);
  }
  const edges = yield* banks.connect();
  let segments = 0;
  for (const e of edges) {
    if (++segments % 128 === 0) yield;
    if (!e.next) continue;
    const forward = (e.next.z - e.z) * e.nx > (e.next.x - e.x) * e.nz;
    const a = crossSection(forward ? e : e.next), b = crossSection(forward ? e.next : e);
    for (let i = 1; i < a.length; i++) {
      face(a[i - 1]!, b[i - 1]!, a[i]!);
      face(a[i]!, b[i - 1]!, b[i]!);
    }
  }
  const result: FarSnowCell[] = [];
  for (const cell of cells.values()) {
    result.push(finish(cell));
    yield;
  }
  return result;
}
