import type { Vec3 } from "../../../core/index.ts";
import { RIVER_FALL_RUNOUT } from "../riverFalls.ts";
import type { RiverWaterRibbonData } from "../riverRibbon.ts";

export type RiverSpanEnd = "shore" | "ribbon" | "unknown";
export interface RiverSpan {
  /** Signed metres from the centreline. Downstream right is (-tz, tx). */
  readonly left: number;
  readonly right: number;
  readonly leftEnd: RiverSpanEnd;
  readonly rightEnd: RiverSpanEnd;
  readonly maxDepth: number;
}

export interface RiverSection {
  readonly chain: number;
  /** Row number and arc length in metres both restart at each chain. */
  readonly row: number;
  readonly distance: number;
  readonly center: Vec3;
  readonly flow: readonly [number, number];
  readonly multiplier: number;
  readonly spans: readonly RiverSpan[];
  /** Signed inverse metres, positive towards the right bank. */
  readonly curvature: number;
  readonly fall: boolean;
}

export const RiverShoreKind = { shore: 0, ribbon: 1, unknown: 2, end: 3, fall: 4 } as const;
export type RiverShoreKind = typeof RiverShoreKind[keyof typeof RiverShoreKind];
export interface RiverShoreSegments {
  /** Local xyz pairs. Wet side is right (-dz, dx) in XZ for non-degenerate triangles. */
  readonly positions: Float32Array;
  /** One RiverShoreKind per pair. */
  readonly kinds: Uint8Array;
}

export function riverFlow(sample: RiverSection | { flowX: number; flowZ: number; multiplier: number },
  flowSpeed: number): { speed: number; direction: readonly [number, number] | null } {
  const [x, z] = "flow" in sample ? sample.flow : [sample.flowX, sample.flowZ];
  const length = Math.hypot(x, z), speed = flowSpeed * sample.multiplier;
  return { speed, direction: speed && length > 1e-10 ? [x / length, z / length] : null };
}

export function riverInnerBank(section: RiverSection, minCurvature = 1e-4): -1 | 0 | 1 {
  const k = section.curvature;
  return Math.abs(k) <= minCurvature ? 0 : k > 0 ? 1 : -1;
}

interface Row {
  center: Vec3;
  chain: number;
  row: number;
  distance: number;
  fallUntil: number;
}

// U is in repeats. The first sheet supplies a known 3D arc even if the whole
// river is sheet and film. Its authored Y follows shapeRiverFalls, not the bed.
function metresPerRepeat(ribbon: RiverWaterRibbonData, rows: Row[], width: number) {
  const { fall, falls, uvs } = ribbon;
  const shape = falls[0]!;
  let lip = 0;
  while (lip < rows.length && !fall[4 * lip * width + 3]) lip++;
  let length = 0, drop = 0, foot = lip;
  while (fall[4 * (foot + 1) * width + 2]! > 0) {
    const a = rows[foot]!.center, b = rows[++foot]!.center;
    const t = fall[4 * foot * width + 2]! / shape.seconds;
    const next = shape.initialDrop * t + (shape.height - shape.initialDrop) * t * t;
    length += Math.hypot(b[0] - a[0], next - drop, b[2] - a[2]);
    drop = next;
  }
  return length / (uvs[2 * foot * width]! - uvs[2 * lip * width]!);
}

function layout(ribbon: RiverWaterRibbonData) {
  const { surface: { positions: p, flowDirections: flow }, lateralOffsets, uvs, fall } = ribbon;
  let width = 1;
  while (uvs[2 * width + 1]! > 0) width++;
  const rows: Row[] = [];
  let chain = 0, row = 0;
  for (let i = 0; i < lateralOffsets.length; i += width) {
    if (i && uvs[2 * i]! < uvs[2 * (i - width)]!) { chain++; row = 0; }
    // An even or squeezed row need not have a vertex or midpoint at offset zero.
    const offset = lateralOffsets[i]!;
    const x = p[3 * i]! + flow[2 * i + 1]! * offset, z = p[3 * i + 2]! - flow[2 * i]! * offset;
    let y = 0;
    for (let j = i; j < i + width; j++) y += p[3 * j + 1]!;
    rows.push({ center: [x, y / width, z], chain, row: row++, distance: 0, fallUntil: -Infinity });
  }
  const scale = ribbon.falls.length ? metresPerRepeat(ribbon, rows, width) : 0;
  let until = -Infinity;
  for (let r = 0; r < rows.length; r++) {
    const current = rows[r]!, i = r * width;
    if (!current.row) until = -Infinity;
    else if (scale) current.distance = uvs[2 * i]! * scale;
    else {
      const prev = rows[r - 1]!, [x, y, z] = current.center, [a, b, c] = prev.center;
      current.distance = prev.distance + Math.hypot(x - a, y - b, z - c);
    }
    // At column zero the sheet flag includes the lip, whose age and weight are zero.
    if (fall[4 * i + 3]) {
      until = fall[4 * (i + width) + 2] ? Infinity : current.distance + RIVER_FALL_RUNOUT;
    }
    // Match applyFalls' half-open interval despite U roundoff at the foot + run-out.
    if (Math.abs(current.distance - until) < 1e-9) until = current.distance;
    current.fallUntil = until;
  }
  return { width, rows };
}

function spansAt(ribbon: RiverWaterRibbonData, uses: Uint8Array, start: number, width: number) {
  const { surface: { bedDepths: d }, lateralOffsets: offsets } = ribbon;
  const spans: RiverSpan[] = [];
  const crossing = (a: number, b: number) => offsets[a]! + (offsets[b]! - offsets[a]!) * d[a]! / (d[a]! - d[b]!);
  const last = start + width - 1;
  let left = 0, leftEnd: RiverSpanEnd = "unknown", maxDepth = 0;
  for (let a = start; a < last; a++) {
    const b = a + 1;
    if (!uses[a] || (d[a]! <= 0 && d[b]! <= 0)) continue;
    if (!maxDepth) {
      left = d[a]! <= 0 ? crossing(a, b) : offsets[a]!;
      leftEnd = d[a]! <= 0 ? "shore" : a === start ? "ribbon" : "unknown";
    }
    maxDepth = Math.max(maxDepth, d[a]!, d[b]!);
    if (d[b]! > 0 && b < last && uses[b]) continue;
    const right = d[b]! <= 0 ? crossing(a, b) : offsets[b]!;
    const rightEnd = d[b]! <= 0 ? "shore" : b === last ? "ribbon" : "unknown";
    if (right > left) spans.push({ left, right, leftEnd, rightEnd, maxDepth });
    maxDepth = 0;
  }
  return spans;
}

// Three monotone cursors sample equal arc intervals, regardless of row density.
function cursor(rows: Row[], first: number, last: number) {
  let i = first;
  return (distance: number) => {
    while (i < last && rows[i + 1]!.distance <= distance) i++;
    const a = rows[i]!, b = rows[Math.min(i + 1, last)]!;
    const t = i === last ? 0 : (distance - a.distance) / (b.distance - a.distance);
    return { x: a.center[0] + (b.center[0] - a.center[0]) * t, z: a.center[2] + (b.center[2] - a.center[2]) * t };
  };
}

/** Curvature uses a centred 12 m window by default, clipped to this chain. */
export function riverSections(ribbon: RiverWaterRibbonData, options?: { curvatureWindow?: number }): RiverSection[] {
  const { rows, width } = layout(ribbon);
  const { flowDirections, flowSpeedMultipliers, indices } = ribbon.surface;
  // Only supported lateral edges can contain water. Null terrain also has depth zero.
  const uses = new Uint8Array(ribbon.lateralOffsets.length);
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e]!, b = indices[t + (e + 1) % 3]!;
      if (Math.abs(b - a) === 1) uses[Math.min(a, b)] = 1;
    }
  }
  const radius = Math.max(0, options?.curvatureWindow ?? 12) / 2;
  const result: RiverSection[] = [];
  for (let first = 0; first < rows.length;) {
    let last = first;
    while (rows[last + 1]?.chain === rows[first]!.chain) last++;
    const before = cursor(rows, first, last), middle = cursor(rows, first, last), after = cursor(rows, first, last);
    for (let r = first; r <= last; r++) {
      const { center, row, chain, distance, fallUntil } = rows[r]!, i = r * width;
      const lo = Math.max(0, distance - radius), hi = Math.min(rows[last]!.distance, distance + radius);
      const a = before(lo), b = middle((lo + hi) / 2), c = after(hi);
      const ux = b.x - a.x, uz = b.z - a.z, vx = c.x - b.x, vz = c.z - b.z;
      const ab = Math.hypot(ux, uz), bc = Math.hypot(vx, vz), ac = Math.hypot(c.x - a.x, c.z - a.z);
      const cross = ux * vz - uz * vx;
      const flow = [flowDirections[2 * i]!, flowDirections[2 * i + 1]!] as const;
      // Signed inverse circumradius. Reject collapsed chords and roundoff on straight reaches.
      const curvature = Math.min(ab, bc, ac) < 1e-4 || Math.abs(cross) < 1e-9 * ab * bc || (!flow[0] && !flow[1])
        ? 0 : 2 * cross / (ab * bc * ac);
      result.push({ chain, row, center, distance, flow, multiplier: flowSpeedMultipliers[i]!,
        spans: spansAt(ribbon, uses, i, width), curvature, fall: distance < fallUntil });
    }
    first = last + 1;
  }
  return result;
}

interface Point { x: number; y: number; z: number; distance: number }
function interpolate(a: Point, b: Point, t: number): Point {
  if (t === 1) return b;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
    distance: a.distance + (b.distance - a.distance) * t };
}

export function riverShoreSegments(ribbon: RiverWaterRibbonData): RiverShoreSegments {
  const { rows, width } = layout(ribbon);
  const { positions: p, bedDepths: d, indices } = ribbon.surface;
  // One slot per possible edge from the smaller index: across, along, diagonal.
  const strides = [1, width, width - 1], boundary = new Int8Array(3 * d.length);
  const positions: number[] = [], kinds: number[] = [];
  const rowAt = (i: number) => rows[Math.floor(i / width)]!;
  const point = (i: number): Point => ({ x: p[3 * i]!, y: p[3 * i + 1]!, z: p[3 * i + 2]!, distance: rowAt(i).distance });
  // Always interpolate wet to dry so both triangles compute identical bits.
  const cut = (wet: number, dry: number) => interpolate(point(wet), point(dry), d[wet]! / (d[wet]! - d[dry]!));
  function write(a: Point, b: Point, kind: RiverShoreKind) {
    const x = Math.fround(a.x), y = Math.fround(a.y), z = Math.fround(a.z);
    const u = Math.fround(b.x), v = Math.fround(b.y), w = Math.fround(b.z);
    if (x === u && y === v && z === w) return;
    positions.push(x, y, z, u, v, w);
    kinds.push(kind);
  }
  function emit(a: Point, b: Point, kind: RiverShoreKind, until: number) {
    // A run-out may finish between two rows.
    if (Math.min(a.distance, b.distance) < until && Math.max(a.distance, b.distance) > until) {
      const cut = interpolate(a, b, (until - a.distance) / (b.distance - a.distance));
      write(a, cut, a.distance < until ? RiverShoreKind.fall : kind);
      write(cut, b, b.distance < until ? RiverShoreKind.fall : kind);
    } else write(a, b, (a.distance + b.distance) / 2 < until ? RiverShoreKind.fall : kind);
  }
  function openKind(a: number, b: number) {
    const row = rowAt(a);
    if (row === rowAt(b) && (!row.row || rows[Math.floor(a / width) + 1]?.chain !== row.chain)) return RiverShoreKind.end;
    if (Math.abs(a - b) === width && (a % width === 0 || a % width === width - 1)) return RiverShoreKind.ribbon;
    return RiverShoreKind.unknown;
  }
  for (let t = 0; t < indices.length; t += 3) {
    const i = indices[t]!, j = indices[t + 1]!, k = indices[t + 2]!;
    if (d[i]! <= 0 && d[j]! <= 0 && d[k]! <= 0) continue;
    // On tight bends the ribbon can fold. Orient by the actual XZ triangle.
    const det = (p[3 * j]! - p[3 * i]!) * (p[3 * k + 2]! - p[3 * i + 2]!)
      - (p[3 * j + 2]! - p[3 * i + 2]!) * (p[3 * k]! - p[3 * i]!);
    let exit: Point | undefined, enter: Point | undefined, zeroEdge = false;
    for (let e = 0; e < 3; e++) {
      const a = indices[t + e]!, b = indices[t + (e + (det < 0 ? 2 : 1)) % 3]!;
      const slot = 3 * Math.min(a, b) + strides.indexOf(Math.abs(a - b));
      // A second wet triangle cancels the edge, including a shared zero seam.
      boundary[slot] = boundary[slot] ? 0 : a < b ? 1 : -1;
      if (d[a] === 0 && d[b] === 0) zeroEdge = true;
      else if (d[a]! > 0 && d[b]! <= 0) exit = cut(a, b);
      else if (d[b]! > 0 && d[a]! <= 0) enter = cut(b, a);
    }
    if (exit && enter && !zeroEdge) {
      emit(exit, enter, RiverShoreKind.shore, rowAt(Math.min(i, j, k)).fallUntil);
    }
  }
  for (let slot = 0; slot < boundary.length; slot++) {
    const direction = boundary[slot]!;
    if (!direction) continue;
    const lo = Math.floor(slot / 3), hi = lo + strides[slot % 3]!;
    const a = direction > 0 ? lo : hi, b = direction > 0 ? hi : lo;
    const until = rowAt(lo).fallUntil;
    if (d[a] === 0 && d[b] === 0) emit(point(a), point(b), RiverShoreKind.shore, until);
    else if (d[a]! > 0 || d[b]! > 0) {
      emit(d[a]! > 0 ? point(a) : cut(b, a), d[b]! > 0 ? point(b) : cut(a, b), openKind(a, b), until);
    }
  }
  return { positions: new Float32Array(positions), kinds: new Uint8Array(kinds) };
}
