/** Plan contour-following field pads and low retaining walls on farmable hillsides. */
import { padWeight, type TerrainPad } from "../terrain/terrainPads.ts";
import { pointAlong } from "./core.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { round, type WorldPoint } from "./normalize.ts";
import { mulberry32, polygonsOverlap } from "./parcels.ts";
import { sampleLocalTopography, slopeGrade, terrainGradient } from "./settlementTopography.ts";
import type { PadWall } from "./terraces.ts";

const SEED_STEP = 24; // Candidate grid spacing, metres.
const SEED_SLOPES = [9, 17] as const; // Plantable seed slope range, degrees.
const SEED_RELIEF = 0.8; // Maximum local roughness over the topography probe, metres.
const TRACE_GRADES = [slopeGrade(7), slopeGrade(20)] as const; // Grades the contour may traverse.
const TRACE_STEP = 3; // Contour integration step, metres.
const TURN_LIMIT = Math.cos(25 * Math.PI / 180); // Tightest turn over two trace steps.
const LENGTH_RANGE = [40, 90] as const; // Target contour lengths, metres.
const MIN_LENGTH = 30; // Minimum common length, metres.
const TRIM_FRACTION = 0.2; // Shorten a failed common run by this fraction at each end.
const BENCH_PITCH = 10; // Nominal spacing between risers, metres.
const MIN_BENCH = 5; // Minimum nominal space left after the shared blend band, metres.
const RISER_RANGE = [1.2, 2.5] as const; // Nominal vertical rise between flats, metres.
const PITCH_RANGE = [0.6, 1.6] as const; // Allowed fraction of nominal pitch at a column.
const STRIP_RANGE = [3, 6] as const; // Bench count per field.
const GRADIENT_STEP = 1; // Half-span of the local gradient probe, metres.
const MAX_FALLOFF = 8; // Furthest the bank may blend, metres.
const BANK_GRADE = slopeGrade(35); // Steepest outward bank: grassed earth stands at this angle.
const BANK_STEP = 0.5; // Spacing along the outward grade probes, metres.
const BANK_EDGE_STEP = 3; // Spacing of probes along outer edges and ends, metres.
const CLEARANCE_STEP = 0.5; // Spacing of exclusion probes in the footprint, metres.
const WALL_SPAN = 8; // Longest straight wall piece, metres.
const WALL_GAP = 2; // Opening along each riser, metres.
const WALL_GAP_OFFSET = 0.12; // Stagger from the centre as a fraction of run length.
const WALL_CAP = 0.1; // Wall above the baked ground behind it, metres.
const WALL_FOOT = 0.3; // Wall below the baked ground in front, metres.

export interface FarmTerraceRequest {
  idPrefix: string;
  center: WorldPoint;
  /** Search ring around the centre, metres. */
  ring: [number, number];
  ground: (x: number, z: number) => number | null;
  /** Exclusions with their clearance already included. */
  blockedAt: (point: WorldPoint) => boolean;
  /** Minimum bake falloff on this grid, metres. */
  blend: number;
  maxFields: number;
  seed: number;
}
export interface FarmStrip { id: string; polygon: WorldPoint[]; level: number; falloff: number }
export interface FarmTerraceField {
  id: string;
  /** Lowest first. */
  strips: FarmStrip[];
  walls: PadWall[];
  /** Whole field including the riser bands. */
  outline: WorldPoint[];
}

type Ground = FarmTerraceRequest["ground"];
type Line = WorldPoint[];
type Seed = { point: WorldPoint; elevation: number; grade: number; rank: number };
type BoundedPad = TerrainPad & { minX: number; maxX: number; minZ: number; maxZ: number };
const delta = (a: WorldPoint, b: WorldPoint): WorldPoint => [b[0] - a[0], b[1] - a[1]];
const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(...delta(a, b));
const move = ([x, z]: WorldPoint, [dx, dz]: WorldPoint, metres: number): WorldPoint => [x + dx * metres, z + dz * metres];
const mix = (a: WorldPoint, b: WorldPoint, t: number) => move(a, delta(a, b), t);
const unit = ([x, z]: WorldPoint, length = Math.hypot(x, z)): WorldPoint => [x / length, z / length];
const dot = (a: WorldPoint, b: WorldPoint) => a[0] * b[0] + a[1] * b[1];
const rounded = ([x, z]: WorldPoint): WorldPoint => [round(x), round(z)];
const levelRound = (height: number) => Number(height.toFixed(2));
const between = (n: number, min: number, max: number) => n >= min && n <= max;
const areaBetween = (low: Line, high: Line) => [...low, ...high.slice().reverse()].map(rounded);
const lengthOf = (line: Line) => line.reduce((sum, p, i) => i ? sum + distance(line[i - 1]!, p) : sum, 0);

function contourDirection(point: WorldPoint, ground: Ground, sign: number): WorldPoint | null {
  const g = terrainGradient(point, ground, GRADIENT_STEP);
  const grade = g && Math.hypot(...g);
  return g && grade && between(grade, ...TRACE_GRADES)
    ? unit([-sign * g[1], sign * g[0]], grade) : null;
}

function trace(seed: Seed, half: number, sign: number, { ground, blockedAt }: FarmTerraceRequest): Line {
  const points = [seed.point];
  let previous: WorldPoint | undefined;
  let p = seed.point;
  for (let remaining = half; remaining > 0.01; remaining -= TRACE_STEP) {
    const step = Math.min(TRACE_STEP, remaining);
    const start = contourDirection(p, ground, sign);
    if (!start) break;
    const middle = move(p, start, step / 2);
    const tangent = contourDirection(middle, ground, sign);
    if (!tangent || blockedAt(middle)) break;
    let next = move(p, tangent, step);
    for (let correction = 0; correction < 2; correction++) {
      const y = ground(...next), g = terrainGradient(next, ground, GRADIENT_STEP);
      if (y === null || !g || !dot(g, g)) return points;
      next = move(next, g, (seed.elevation - y) / dot(g, g));
    }
    const end = contourDirection(next, ground, sign);
    if (!end || blockedAt(next) || dot(previous ?? start, end) < TURN_LIMIT) break;
    previous = start;
    p = next;
    points.push(p);
  }
  return points;
}

function nextRiser(start: WorldPoint, target: number, pitch: number, { ground, blockedAt }: FarmTerraceRequest): WorldPoint | null {
  let point = start, y = ground(...point);
  if (y === null || blockedAt(point)) return null;
  for (let run = 0; run < pitch * PITCH_RANGE[1]; run += GRADIENT_STEP) {
    const g = terrainGradient(point, ground, GRADIENT_STEP);
    if (!g || !dot(g, g)) return null;
    const next = move(point, unit(g), GRADIENT_STEP);
    const h = ground(...next);
    if (h === null || h <= y) return null;
    if (h >= target) {
      const end = mix(point, next, (target - y) / (h - y));
      return !blockedAt(end) && between(distance(start, end), pitch * PITCH_RANGE[0], pitch * PITCH_RANGE[1]) ? end : null;
    }
    if (blockedAt(next)) return null;
    point = next;
    y = h;
  }
  return null;
}

function simple(polygon: Line): boolean {
  const turn = (a: WorldPoint, b: WorldPoint, c: WorldPoint) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const disjoint = (a: WorldPoint, b: WorldPoint, c: WorldPoint, d: WorldPoint, axis: 0 | 1) =>
    Math.max(a[axis], b[axis]) < Math.min(c[axis], d[axis]) || Math.max(c[axis], d[axis]) < Math.min(a[axis], b[axis]);
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!, b = polygon[(i + 1) % polygon.length]!;
    if (distance(a, b) === 0) return false;
    for (let j = i + 2; j < polygon.length; j++) {
      if (i === 0 && j === polygon.length - 1) continue;
      const c = polygon[j]!, d = polygon[(j + 1) % polygon.length]!;
      if (disjoint(a, b, c, d, 0) || disjoint(a, b, c, d, 1)) continue;
      if (turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0) return false;
    }
  }
  return true;
}

function makeStrips(id: string, rows: Line[], rise: number, { ground, blend }: FarmTerraceRequest): FarmStrip[] {
  const strips: FarmStrip[] = [];
  for (let k = 1; k < rows.length; k++) {
    const low = rows[k - 1]!, high = rows[k]!;
    const middle = low.map((p, i) => mix(p, high[i]!, 0.5));
    const heights = middle.map((p) => ground(...p) ?? NaN);
    const level = levelRound(heights.reduce((sum, y, i) =>
      i ? sum + (y + heights[i - 1]!) * distance(middle[i - 1]!, middle[i]!) / 2 : sum, 0) / lengthOf(middle));
    if (!heights.every((y) => Math.abs(y - level) <= rise / 3)) return [];
    const inset = (a: Line, b: Line) => a.map((p, i) => move(p, unit(delta(p, b[i]!)), blend / 2));
    const polygon = areaBetween(k === 1 ? low : inset(low, high), k === rows.length - 1 ? high : inset(high, low));
    if (low.some((p, i) => distance(p, high[i]!) <= blend) ||
        (k > 1 && Math.abs(level - strips[k - 2]!.level - rise) > rise / 3)) return [];
    strips.push({ id: `${id}-${k}`, polygon, level, falloff: blend });
  }
  return strips;
}

const asPolygon = (polygon: Line): DistanceSource => ({ kind: "polygon", polygon });

function separated(outline: Line, falloff: number, fields: FarmTerraceField[]): boolean {
  const shape = asPolygon(outline);
  for (const field of fields) {
    const reach = falloff + field.strips[0]!.falloff;
    const other = asPolygon(field.outline);
    if (outline.some((p) => sourceDistance(p, other) <= reach) ||
        field.outline.some((p) => sourceDistance(p, shape) <= reach) || polygonsOverlap(outline, field.outline)) return false;
  }
  return true;
}

function clear(outline: Line, falloff: number, request: FarmTerraceRequest): boolean {
  const shape = asPolygon(outline);
  const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
  const margin = falloff + CLEARANCE_STEP * Math.SQRT1_2;
  const x0 = Math.min(...xs) - margin, x1 = Math.max(...xs) + margin;
  const z0 = Math.min(...zs) - margin, z1 = Math.max(...zs) + margin;
  const blocked = (p: WorldPoint) => request.blockedAt(p) || request.ground(...p) === null;
  if (outline.some(blocked)) return false;
  for (let z = z0; z <= z1; z += CLEARANCE_STEP) {
    for (let x = x0; x <= x1; x += CLEARANCE_STEP) {
      if (blocked([x, z]) && sourceDistance(x, z, shape) <= margin) return false;
    }
  }
  return true;
}

function boundedPad({ polygon, level, falloff }: FarmStrip): BoundedPad {
  const xs = polygon.map((p) => p[0]), zs = polygon.map((p) => p[1]);
  return { polygon, height: level, falloff, minX: Math.min(...xs) - falloff, maxX: Math.max(...xs) + falloff,
    minZ: Math.min(...zs) - falloff, maxZ: Math.max(...zs) + falloff };
}

function bakedHeight([x, z]: WorldPoint, pads: BoundedPad[], ground: Ground): number {
  const natural = ground(x, z);
  if (natural === null) return NaN;
  // Divide the pad bake's weights by the ground's share to reuse its normalisation.
  let sum = natural, total = 1;
  for (const pad of pads) {
    if (x < pad.minX || x > pad.maxX || z < pad.minZ || z > pad.maxZ) continue;
    const w = padWeight(pad, x, z);
    if (w >= 1) return pad.height;
    const share = w / (1 - w);
    sum += share * pad.height;
    total += share;
  }
  return sum / total;
}

function gentleBanks(outline: Line, pads: BoundedPad[], ground: Ground, falloff: number): boolean {
  const winding = Math.sign(outline.reduce((sum, a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return sum + a[0] * b[1] - a[1] * b[0];
  }, 0));
  const normal = (a: WorldPoint, b: WorldPoint) => {
    const [dx, dz] = unit(delta(a, b));
    return [winding * dz, -winding * dx] as WorldPoint;
  };
  const gentle = (point: WorldPoint, out: WorldPoint) => {
    let y = bakedHeight(point, pads, ground);
    const steps = Math.ceil(falloff / BANK_STEP);
    for (let i = 1; i <= steps; i++) {
      const h = bakedHeight(move(point, out, i * falloff / steps), pads, ground);
      if (!(Math.abs(h - y) <= BANK_GRADE * falloff / steps)) return false;
      y = h;
    }
    return true;
  };
  return outline.every((a, i) => {
    const b = outline[(i + 1) % outline.length]!, out = normal(a, b);
    const steps = Math.ceil(distance(a, b) / BANK_EDGE_STEP);
    for (let j = 0; j <= steps; j++) if (!gentle(mix(a, b, j / steps), out)) return false;
    const prev = normal(outline[(i + outline.length - 1) % outline.length]!, a);
    if (dot(prev, out) > 0.99) return true;
    return [0.25, 0.5, 0.75].every((t) => gentle(a, unit(mix(prev, out, t))));
  });
}

function wallsFor(rows: Line[], pads: BoundedPad[], { blend, ground }: FarmTerraceRequest): PadWall[] {
  const walls: PadWall[] = [];
  for (let k = 1; k < rows.length - 1; k++) {
    const back = rows[k]!;
    const down = back.map((p, i) => unit(delta(p, rows[k - 1]![i]!)));
    const line = back.map((p, i) => move(p, down[i]!, blend / 4));
    const gap = lengthOf(line) * (0.5 + (k % 2 ? -WALL_GAP_OFFSET : WALL_GAP_OFFSET));
    let at = 0;
    for (let i = 1; i < line.length; i++) {
      const points = line.slice(i - 1, i + 1);
      const span = lengthOf(points);
      for (const [a, b] of [[0, Math.min(span, gap - WALL_GAP / 2 - at)], [Math.max(0, gap + WALL_GAP / 2 - at), span]] as const) {
        const pieces = Math.ceil((b - a) / WALL_SPAN);
        for (let j = 0; j < pieces; j++) {
          const start = a + (b - a) * j / pieces, end = a + (b - a) * (j + 1) / pieces;
          const middle = (start + end) / 2;
          const p = mix(back[i - 1]!, back[i]!, middle / span);
          const front = move(p, unit(mix(down[i - 1]!, down[i]!, middle / span)), blend / 2);
          const from = rounded(pointAlong(points, start)), to = rounded(pointAlong(points, end));
          if (distance(from, to) === 0) continue;
          walls.push({
            from, to,
            bottom: levelRound(bakedHeight(front, pads, ground) - WALL_FOOT),
            top: levelRound(bakedHeight(p, pads, ground) + WALL_CAP),
          });
        }
      }
      at += span;
    }
  }
  return walls;
}

export function planFarmTerraces(request: FarmTerraceRequest): FarmTerraceField[] {
  const { center, ring: [inner, outer], blend, maxFields, ground, blockedAt } = request;
  if (!(maxFields >= 1) || !between(blend, Number.EPSILON, MAX_FALLOFF) || !Number.isFinite(outer)) return [];
  const random = mulberry32(request.seed), seeds: Seed[] = [], fields: FarmTerraceField[] = [];
  for (let z = -outer; z <= outer; z += SEED_STEP) for (let x = -outer; x <= outer; x += SEED_STEP) {
    const point: WorldPoint = [center[0] + x + (random() - 0.5) * SEED_STEP, center[1] + z + (random() - 0.5) * SEED_STEP];
    const radius = distance(center, point);
    if (!between(radius, inner, outer) || blockedAt(point)) continue;
    const topo = sampleLocalTopography(point, ground);
    if (topo && between(topo.slopeDeg, ...SEED_SLOPES) && topo.roughnessM <= SEED_RELIEF) {
      seeds.push({ point, elevation: topo.elevation, grade: slopeGrade(topo.slopeDeg), rank: radius + topo.roughnessM * SEED_STEP + random() * TRACE_STEP });
    }
  }
  seeds.sort((a, b) => a.rank - b.rank);
  const pitch = Math.max(BENCH_PITCH, blend + MIN_BENCH);
  for (const seed of seeds) {
    const half = (LENGTH_RANGE[0] + random() * (LENGTH_RANGE[1] - LENGTH_RANGE[0])) / 2;
    const count = STRIP_RANGE[0] + Math.floor(random() * (STRIP_RANGE[1] - STRIP_RANGE[0] + 1));
    const rise = Math.min(RISER_RANGE[1], Math.max(RISER_RANGE[0], pitch * seed.grade));
    if (fields.some((field) => sourceDistance(seed.point, asPolygon(field.outline)) <= field.strips[0]!.falloff)) continue;
    const contour = [...trace(seed, half, -1, request).reverse(), ...trace(seed, half, 1, request).slice(1)];
    if (lengthOf(contour) < MIN_LENGTH) continue;
    const columns = contour.map((point) => {
      const column = [point];
      for (let k = 1; k <= count; k++) {
        const next = nextRiser(column[k - 1]!, seed.elevation + rise * k, pitch, request);
        if (!next) break;
        column.push(next);
      }
      return column;
    });
    const id = `${request.idPrefix}-${fields.length + 1}`;
    const field = fitField(id, columns, count, rise, request, fields);
    if (field) fields.push(field);
    if (fields.length >= Math.floor(maxFields)) break;
  }
  return fields;
}

function fitField(id: string, columns: Line[], count: number, rise: number, request: FarmTerraceRequest, fields: FarmTerraceField[]): FarmTerraceField | null {
  for (let k = count; k >= STRIP_RANGE[0]; k--) {
    for (let start = 0, end = 0; start < columns.length; start = end + 1) {
      end = start;
      while ((columns[end]?.length ?? 0) > k) end++;
      if (end - start < 2) continue;
      const trim = Math.max(1, Math.floor((end - start) * TRIM_FRACTION));
      for (const [a, b] of [[start, end], [start + trim, end], [start, end - trim], [start + trim, end - trim]] as const) {
        if (b - a < 2) continue;
        const run = columns.slice(a, b);
        const rows = Array.from({ length: k + 1 }, (_, i) => run.map((column) => column[i]!));
        if (lengthOf(rows[0]!) < MIN_LENGTH) break;
        const sides = rows.slice(1, -1);
        const outline = [...rows[0]!, ...sides.map((row) => row.at(-1)!),
          ...rows[k]!.slice().reverse(), ...sides.reverse().map((row) => row[0]!)].map(rounded);
        if (!separated(outline, request.blend, fields)) continue;
        const strips = makeStrips(id, rows, rise, request);
        if (!strips.length) continue;
        for (let falloff = request.blend; ; falloff = Math.min(MAX_FALLOFF, falloff + 1)) {
          const pads = strips.map((strip) => boundedPad({ ...strip, falloff }));
          if (gentleBanks(outline, pads, request.ground, falloff)) {
            if (separated(outline, falloff, fields) && clear(outline, falloff, request) && simple(outline) &&
                strips.every(({ polygon }, i) => simple(polygon) &&
                  strips.slice(0, i).every((other) => !polygonsOverlap(polygon, other.polygon)))) {
              return { id, outline, strips: strips.map((strip) => ({ ...strip, falloff })), walls: wallsFor(rows, pads, request) };
            }
            break;
          }
          if (falloff >= MAX_FALLOFF) break;
        }
      }
    }
  }
  return null;
}
