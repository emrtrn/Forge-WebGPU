import type { Vec3 } from "../../../core/index.ts";
import { finishWork } from "../../work/cooperativeWork.ts";
import { RIVER_FALL_RUNOUT } from "../riverFalls.ts";
import type { RiverWaterRibbonData } from "../riverRibbon.ts";
import { riverSections, riverShoreSegments, RiverShoreKind, type RiverSection } from "./riverSections.ts";

export const RIVER_PATCH_SIZE = 32;
export const RIVER_HABITAT_REACH = 16;
const SIZE = RIVER_PATCH_SIZE, STRIDE = SIZE + 1, COUNT = STRIDE * STRIDE;
const REACH = RIVER_HABITAT_REACH, BIN = 4;
const CHAIN_OFFSET = 11 * Float32Array.BYTES_PER_ELEMENT * COUNT;
const FLAG_OFFSET = CHAIN_OFFSET + Uint16Array.BYTES_PER_ELEMENT * COUNT;
export const RiverHabitatFlag = { wet: 1, unknown: 2, fall: 4, contested: 8 } as const;
const { wet, unknown, fall, contested } = RiverHabitatFlag;

/** Row-major, +X first. All views share one transferable buffer (47 bytes per vertex).
 * Distance is positive in water. Missing heights are NaN, missing chain is 0xffff. */
export interface RiverHabitatPatch {
  readonly body: string;
  readonly version: number;
  readonly key: string;
  readonly minX: number;
  readonly minZ: number;
  readonly distance: Float32Array;
  readonly level: Float32Array;
  readonly ground: Float32Array;
  readonly arc: Float32Array;
  readonly lateral: Float32Array;
  readonly width: Float32Array;
  readonly curvature: Float32Array;
  readonly flowX: Float32Array;
  readonly flowZ: Float32Array;
  readonly multiplier: Float32Array;
  readonly calm: Float32Array;
  readonly chain: Uint16Array;
  readonly flags: Uint8Array;
}

interface Strip {
  a: RiverSection;
  b: RiverSection;
  fallUntil: number;
}
interface Face {
  strip: Strip;
  i: number; j: number; k: number;
  x: number; z: number;
  ux: number; uz: number; vx: number; vz: number;
  det: number;
  next: number;
}
interface Location { strip: Strip; t: number; level: number; calm?: number }
interface Edge {
  x: number; z: number; dx: number; dz: number; length2: number;
  y: number; dy: number; kind: RiverShoreKind;
  strip: Strip; start: number; end: number;
}
interface Bin { faces: Face[]; edges: Edge[] }
export interface RiverHabitatAnalysis {
  readonly body: string;
  readonly version: number;
  readonly groundAt: (x: number, z: number) => number | null;
  readonly ribbon: RiverWaterRibbonData;
  readonly calm?: Float32Array | undefined;
  readonly origin: Vec3;
  readonly bins: Map<string, Bin>;
  readonly keys: Set<string>;
  splits?: { rows: RiverSection[]; shore: ReturnType<typeof riverShoreSegments> };
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const arcAt = (s: Strip, t: number) => mix(s.a.distance, s.b.distance, t);
const binKey = (x: number, z: number) => Math.floor(x / BIN) + "_" + Math.floor(z / BIN);

function index(bins: Map<string, Bin>, x0: number, z0: number, x1: number, z1: number, add: (bin: Bin) => void) {
  for (let z = Math.floor(z0 / BIN); z <= Math.floor(z1 / BIN); z++) {
    for (let x = Math.floor(x0 / BIN); x <= Math.floor(x1 / BIN); x++) {
      const key = x + "_" + z;
      let bin = bins.get(key);
      if (!bin) bins.set(key, bin = { faces: [], edges: [] });
      add(bin);
    }
  }
}

// Same barycentric and depth cutoffs as RiverSurfaceQuery, retaining every covering strip.
function project(analysis: RiverHabitatAnalysis, f: Face, x: number, z: number, boundary = false) {
  const dx = x - f.x, dz = z - f.z;
  const u = (dx * f.vz - dz * f.vx) / f.det, v = (f.ux * dz - f.uz * dx) / f.det;
  const w = 1 - u - v, outside = Math.max(0, -w, -u, -v);
  if (!boundary && outside > 1e-7) return null;
  const { positions: p, bedDepths: d } = analysis.ribbon.surface;
  const { i, j, k, next, strip } = f;
  const depth = d[i]! * w + d[j]! * u + d[k]! * v;
  if (!boundary && depth <= 1e-5) return null;
  const level = analysis.origin[1] + p[3 * i + 1]! * w + p[3 * j + 1]! * u + p[3 * k + 1]! * v;
  const t = clamp((i >= next ? w : 0) + (j >= next ? u : 0) + (k >= next ? v : 0));
  const field = analysis.calm;
  const calm = field ? clamp(field[i]! * w + field[j]! * u + field[k]! * v) : 0;
  return { strip, t, level, depth, outside, calm };
}

function before(a: Strip, t: number, b: Strip, u: number) {
  return (a.a.chain - b.a.chain || arcAt(a, t) - arcAt(b, u) || a.a.row - b.a.row) < 0;
}

// Shore pairs have no row IDs. Match both Float32 endpoints to one source face in XYZ.
function attach(analysis: RiverHabitatAnalysis, x: number, y: number, z: number,
  dx: number, dy: number, dz: number, kind: RiverShoreKind) {
  const bin = analysis.bins.get(binKey(x + dx / 2, z + dz / 2));
  let best: Edge | undefined, error = Infinity;
  for (const face of bin?.faces ?? []) {
    const a = project(analysis, face, x, z, true)!, b = project(analysis, face, x + dx, z + dz, true)!;
    const score = a.outside + b.outside + Math.abs(a.level - y) + Math.abs(b.level - y - dy)
      + (kind === RiverShoreKind.shore ? Math.abs(a.depth) + Math.abs(b.depth) : 0);
    if (score < error || (score === error && best && before(face.strip, a.t, best.strip, best.start))) {
      error = score;
      best = { x, y, z, dx, dy, dz, kind, length2: dx * dx + dz * dz, strip: face.strip, start: a.t, end: b.t };
    }
  }
  return best;
}

function fraction(e: Edge, x: number, z: number) {
  return e.length2 ? clamp(((x - e.x) * e.dx + (z - e.z) * e.dz) / e.length2) : 0;
}
function squared(e: Edge, x: number, z: number, t: number) {
  const dx = x - e.x - t * e.dx, dz = z - e.z - t * e.dz;
  return dx * dx + dz * dz;
}

// Minimum segment/box distance occurs at an endpoint or corner unless they intersect.
function inReach(e: Edge, x: number, z: number) {
  const point = (px: number, pz: number) =>
    Math.max(0, x - px, px - x - SIZE) ** 2 + Math.max(0, z - pz, pz - z - SIZE) ** 2 <= REACH ** 2;
  if (point(e.x, e.z) || point(e.x + e.dx, e.z + e.dz)) return true;
  for (const px of [x, x + SIZE]) for (const pz of [z, z + SIZE]) {
    if (squared(e, px, pz, fraction(e, px, pz)) <= REACH ** 2) return true;
  }
  const t = fraction(e, x + SIZE / 2, z + SIZE / 2);
  return point(e.x + t * e.dx, e.z + t * e.dz);
}

export function analyzeRiverHabitat(ribbon: RiverWaterRibbonData, origin: Vec3, body: string, version: number,
  groundAt: RiverHabitatAnalysis["groundAt"], calm?: Float32Array): RiverHabitatAnalysis {
  return finishWork(riverHabitatAnalysisSteps(ribbon, origin, body, version, groundAt, calm));
}

export function* riverHabitatAnalysisSteps(ribbon: RiverWaterRibbonData, origin: Vec3, body: string, version: number,
  groundAt: RiverHabitatAnalysis["groundAt"], calm?: Float32Array): Generator<void, RiverHabitatAnalysis> {
  const analysis: RiverHabitatAnalysis = { ribbon, origin, body, version, groundAt, calm, bins: new Map(), keys: new Set() };
  const rows = riverSections(ribbon);
  if (!rows.length) return analysis;
  yield;
  for (let r = 0; r < rows.length; r++) {
    if (r && r % 256 === 0) yield;
    const row = rows[r]!;
    rows[r] = { ...row, center: row.center.map((v, axis) => v + origin[axis]!) as Vec3 };
  }
  const width = ribbon.lateralOffsets.length / rows.length;
  if (rows.at(-1)!.chain >= 0xffff) throw new Error("River habitat exceeds the chain budget");
  let until = -Infinity;
  const strips: Strip[] = [];
  for (let r = 0; r < rows.length; r++) {
    if (r % 256 === 0) yield;
    const a = rows[r]!;
    if (!a.row) until = -Infinity;
    if (ribbon.fall[4 * r * width + 3]) {
      until = ribbon.fall[4 * (r + 1) * width + 2] ? Infinity : a.distance + RIVER_FALL_RUNOUT;
    }
    strips.push({ a, b: rows[r + 1] ?? a, fallUntil: until });
  }
  const { positions: p, indices, bedDepths: d } = ribbon.surface;
  for (let n = 0; n < indices.length; n += 3) {
    if (n % (3 * 256) === 0) yield;
    const i = indices[n]!, j = indices[n + 1]!, k = indices[n + 2]!;
    if (Math.max(d[i]!, d[j]!, d[k]!) <= 0) continue;
    const x = p[3 * i]! + origin[0], z = p[3 * i + 2]! + origin[2];
    const ux = p[3 * j]! - p[3 * i]!, uz = p[3 * j + 2]! - p[3 * i + 2]!;
    const vx = p[3 * k]! - p[3 * i]!, vz = p[3 * k + 2]! - p[3 * i + 2]!;
    const det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-12) continue;
    const row = Math.floor(Math.min(i, j, k) / width);
    const face = { strip: strips[row]!, next: (row + 1) * width, i, j, k, x, z, ux, uz, vx, vz, det };
    // Include rounded shore vertices on either side of a bin seam.
    const pad = 1e-6 * Math.max(1, Math.abs(x - origin[0]), Math.abs(z - origin[2]), Math.abs(ux), Math.abs(uz), Math.abs(vx), Math.abs(vz));
    index(analysis.bins, x + Math.min(0, ux, vx) - pad, z + Math.min(0, uz, vz) - pad,
      x + Math.max(0, ux, vx) + pad, z + Math.max(0, uz, vz) + pad, bin => bin.faces.push(face));
  }
  // A patch entirely surrounded by water need not have a boundary nearby.
  let visited = 0;
  for (const [key, bin] of analysis.bins) {
    if (visited++ % 256 === 0) yield;
    const [x, z] = key.split("_").map(n => Number(n) * BIN);
    if (x! % SIZE === 0 && z! % SIZE === 0 && bin.faces.some(f => project(analysis, f, x!, z!))) {
      analysis.keys.add(x! / SIZE + "_" + z! / SIZE);
    }
  }
  yield;
  const shore = riverShoreSegments(ribbon);
  const { positions, kinds } = shore;
  const splits = rows.filter(row => !row.fall && row.spans.length > 1);
  if (splits.length) analysis.splits = { rows: splits, shore };
  for (let i = 0; i < kinds.length; i++) {
    if (i % 64 === 0) yield;
    const j = i * 6, x = positions[j]! + origin[0], y = positions[j + 1]! + origin[1], z = positions[j + 2]! + origin[2];
    const dx = positions[j + 3]! - positions[j]!, dy = positions[j + 4]! - positions[j + 1]!, dz = positions[j + 5]! - positions[j + 2]!;
    const edge = attach(analysis, x, y, z, dx, dy, dz, kinds[i]! as RiverShoreKind);
    if (!edge) continue;
    const x0 = x + Math.min(0, dx) - REACH, x1 = x + Math.max(0, dx) + REACH;
    const z0 = z + Math.min(0, dz) - REACH, z1 = z + Math.max(0, dz) + REACH;
    index(analysis.bins, x0, z0, x1, z1, bin => bin.edges.push(edge));
    for (let pz = Math.floor(z0 / SIZE); pz <= Math.floor(z1 / SIZE); pz++) {
      for (let px = Math.floor(x0 / SIZE); px <= Math.floor(x1 / SIZE); px++) {
        const key = px + "_" + pz;
        if (!analysis.keys.has(key) && inReach(edge, px * SIZE, pz * SIZE)) analysis.keys.add(key);
      }
    }
  }
  return analysis;
}

export function riverPatchKeys(analysis: RiverHabitatAnalysis): string[] {
  return [...analysis.keys].sort();
}

function widthAt(section: RiverSection, lateral: number) {
  let width = 0, nearest = Infinity;
  for (const span of section.spans) {
    const gap = Math.max(0, span.left - lateral, lateral - span.right);
    if (gap < nearest) {
      nearest = gap;
      width = span.right - span.left;
    }
  }
  return width;
}

// Allow 2 cm of terrain/triangle classification noise. Neither alone can make water.
const TOLERANCE = 0.02;
function writeVertex(analysis: RiverHabitatAnalysis, patch: RiverHabitatPatch, i: number, x: number, z: number) {
  const ground = analysis.groundAt(x, z) ?? NaN;
  patch.ground[i] = ground;
  const bin = analysis.bins.get(binKey(x, z));
  if (!bin) return;
  let owner: Location | undefined, flags = 0;
  const hits: Location[] = [];
  for (const face of bin.faces) {
    const hit = project(analysis, face, x, z);
    if (!hit) continue;
    const a = hit.strip.a;
    for (const other of hits) {
      const b = other.strip.a;
      if ((a.chain !== b.chain || Math.abs(a.row - b.row) > 1) && Math.abs(hit.level - other.level) > 0.05 + 1e-9) {
        flags |= contested;
      }
    }
    hits.push(hit);
    if (!owner || before(hit.strip, hit.t, owner.strip, owner.t)) owner = hit;
  }
  let nearest: Edge | undefined, along = 0, best = REACH ** 2, shore = best;
  for (const edge of bin.edges) {
    const u = fraction(edge, x, z), d = squared(edge, x, z, u);
    if (edge.kind === RiverShoreKind.shore && d < shore) shore = d;
    if (owner || d > best) continue;
    if (nearest && d === best) {
      const t = mix(edge.start, edge.end, u), s = mix(nearest.start, nearest.end, along);
      if (before(nearest.strip, s, edge.strip, t)) continue;
      if (!before(edge.strip, t, nearest.strip, s) && edge.kind >= nearest.kind) continue;
    }
    best = d;
    nearest = edge;
    along = u;
  }
  const water = !!owner;
  if (!owner) {
    if (!nearest) return;
    if (nearest.kind !== RiverShoreKind.shore) {
      if (nearest.kind === RiverShoreKind.fall) patch.flags[i] = unknown | fall;
      return;
    }
    owner = { strip: nearest.strip, t: mix(nearest.start, nearest.end, along), level: nearest.y + along * nearest.dy };
  }
  const { strip: { a, b, fallUntil }, t, level } = owner;
  const depth = level - ground;
  if (!Number.isFinite(ground) || (water ? depth < -TOLERANCE : depth > TOLERANCE)) flags |= unknown;
  if (water && depth > 0) flags |= wet;
  const arc = arcAt(owner.strip, t);
  if (arc < fallUntil - 1e-9 || (t === 1 && b.fall)) flags |= fall;
  const fx = mix(a.flow[0], b.flow[0], t), fz = mix(a.flow[1], b.flow[1], t);
  const length = Math.hypot(fx, fz) || 1;
  const lateral = ((z - mix(a.center[2], b.center[2], t)) * fx - (x - mix(a.center[0], b.center[0], t)) * fz) / length;
  patch.distance[i] = (flags & wet ? 1 : -1) * Math.sqrt(shore);
  patch.level[i] = level;
  patch.chain[i] = a.chain;
  patch.arc[i] = arc;
  patch.lateral[i] = lateral;
  patch.width[i] = mix(widthAt(a, lateral), widthAt(b, lateral), t);
  patch.curvature[i] = mix(a.curvature, b.curvature, t);
  patch.flowX[i] = fx / length;
  patch.flowZ[i] = fz / length;
  patch.multiplier[i] = mix(a.multiplier, b.multiplier, t);
  patch.calm[i] = owner.calm ?? 0;
  patch.flags[i] = flags;
}

export function* riverPatchSteps(analysis: RiverHabitatAnalysis, key: string): Generator<void, RiverHabitatPatch> {
  if (!analysis.keys.has(key)) throw new Error("Unknown river patch " + key);
  const coords = key.split("_"), minX = Number(coords[0]) * SIZE, minZ = Number(coords[1]) * SIZE;
  const buffer = new ArrayBuffer(FLAG_OFFSET + COUNT);
  const floats = (slot: number) => new Float32Array(buffer, slot * 4 * COUNT, COUNT).fill(NaN);
  const patch: RiverHabitatPatch = {
    body: analysis.body, version: analysis.version, key, minX, minZ,
    distance: floats(0).fill(-REACH), level: floats(1), ground: floats(2), arc: floats(3),
    lateral: floats(4), width: floats(5), curvature: floats(6), flowX: floats(7), flowZ: floats(8), multiplier: floats(9), calm: floats(10).fill(0),
    chain: new Uint16Array(buffer, CHAIN_OFFSET, COUNT).fill(0xffff),
    flags: new Uint8Array(buffer, FLAG_OFFSET, COUNT).fill(unknown),
  };
  for (let z = 0; z <= SIZE; z++) {
    for (let x = 0; x <= SIZE; x++) writeVertex(analysis, patch, z * STRIDE + x, minX + x, minZ + z);
    if (z % 2 === 1) yield;
  }
  return patch;
}

export function buildRiverPatch(analysis: RiverHabitatAnalysis, key: string): RiverHabitatPatch {
  return finishWork(riverPatchSteps(analysis, key));
}

/** Only positive-weight corners participate, including in the exclusion flags.
 * The upper row/column supplies interpolation support but belongs to the next patch. */
export function sampleRiverHabitat(patch: RiverHabitatPatch, x: number, z: number) {
  const px = x - patch.minX, pz = z - patch.minZ;
  if (!(px >= 0 && px < SIZE && pz >= 0 && pz < SIZE)) return null;
  const ix = Math.floor(px), iz = Math.floor(pz), i = iz * STRIDE + ix;
  const tx = px - ix, tz = pz - iz;
  const corners = [i, i + 1, i + STRIDE, i + STRIDE + 1];
  const weights = [(1 - tx) * (1 - tz), tx * (1 - tz), (1 - tx) * tz, tx * tz];
  let flags = 0, nearest = i, weight = -1, blend = true;
  for (let j = 0; j < 4; j++) {
    const a = corners[j]!, w = weights[j]!;
    if (!w) continue;
    flags |= patch.flags[a]!;
    if (patch.flags[a]! & unknown) {
      blend = false;
      continue;
    }
    if (w > weight || (w === weight && (patch.chain[a]! - patch.chain[nearest]! || patch.arc[a]! - patch.arc[nearest]!) < 0)) {
      nearest = a;
      weight = w;
    }
    // A metre cell cannot safely bridge a jump over 2 m along the channel or a reversal.
    for (let k = 0; k < j; k++) {
      if (!weights[k]) continue;
      const b = corners[k]!;
      if (patch.chain[a] !== patch.chain[b] || Math.abs(patch.arc[a]! - patch.arc[b]!) > 2
        || patch.flowX[a]! * patch.flowX[b]! + patch.flowZ[a]! * patch.flowZ[b]! <= 0) blend = false;
    }
  }
  const linear = (values: Float32Array) => {
    let sum = 0;
    for (let j = 0; j < 4; j++) if (weights[j]) sum += weights[j]! * values[corners[j]!]!;
    return sum;
  };
  const local = (values: Float32Array) => blend ? linear(values) : values[nearest]!;
  const distance = linear(patch.distance), ground = linear(patch.ground), level = local(patch.level), depth = level - ground;
  const fx = local(patch.flowX), fz = local(patch.flowZ), length = Math.hypot(fx, fz) || 1;
  if ((distance > 0 && depth < -TOLERANCE) || (distance < 0 && depth > TOLERANCE)) flags |= unknown;
  if (!(distance > 0 && depth > 0) || (flags & unknown)) flags &= ~wet;
  return {
    body: patch.body, version: patch.version, x, z, distance, level, ground, depth, flags,
    chain: patch.chain[nearest]!, arc: local(patch.arc), lateral: local(patch.lateral),
    width: local(patch.width), curvature: local(patch.curvature), flowX: fx / length, flowZ: fz / length,
    multiplier: local(patch.multiplier), calm: local(patch.calm),
  };
}
