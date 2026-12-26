/** PSL.6. Cut a rotated lattice or polar streets against the realised road
 * corridors. Only spans growing from a road edge can enter the network. */
import { inCore, lengthInCore, type CoreShape } from "./core.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { slopeGrade } from "./settlementTopography.ts";
import type { InnerStreetRequest, InnerStreetResult, PlannedStreet } from "./streets.ts";

const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint =>
  [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
type Leg = { line: StreetLine; i: number };
function project(p: WorldPoint, { line, i }: Leg) {
  const a = line.points[i]!, b = line.points[i + 1]!;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
  const point = mix(a, b, t);
  const offset = distance(point, p);
  const gap = offset - line.halfWidths[i]! * (1 - t) - line.halfWidths[i + 1]! * t;
  const height = line.heights ? line.heights[i]! * (1 - t) + line.heights[i + 1]! * t : undefined;
  return { offset, point, gap, height, angle: Math.atan2(dz, dx) };
}

export function regularStreets(request: InnerStreetRequest, pattern: "grid" | "radial", outside = 0): InnerStreetResult {
  const { center, coreRadius: radius, width } = request;
  const core: CoreShape = { center, radius, ...(request.coreOutline ? { outline: request.coreOutline } : {}) };
  const before = request.streets.reduce((n, s) => n + 2 * lengthInCore(core, s.points), 0);
  const result: InnerStreetResult = { streets: [], frontage: { before, after: before } };
  const cells = new Map<string, Leg[]>();
  const cell = (x: number) => Math.floor(x / 32);
  let axis: ReturnType<typeof project> | undefined;
  function index(line: StreetLine) {
    for (let i = 0; i + 1 < line.points.length; i++) {
      const a = line.points[i]!, b = line.points[i + 1]!;
      if (distance(a, b) < .01) continue;
      const leg = { line, i };
      const hit = project(center, leg);
      if (!axis || hit.offset < axis.offset) axis = hit;
      const pad = Math.max(line.halfWidths[i]!, line.halfWidths[i + 1]!) + width;
      for (let x = cell(Math.min(a[0], b[0]) - pad); x <= cell(Math.max(a[0], b[0]) + pad); x++) {
        for (let z = cell(Math.min(a[1], b[1]) - pad); z <= cell(Math.max(a[1], b[1]) + pad); z++) {
          const key = x + "," + z;
          const list = cells.get(key) ?? [];
          list.push(leg);
          cells.set(key, list);
        }
      }
    }
  }
  for (const line of request.streets) index(line);
  if (!axis || axis.offset >= radius) return result;
  const origin = axis.point, angle = axis.angle;
  const at = (u: number, v: number): WorldPoint => [
    origin[0] + u * Math.cos(angle) - v * Math.sin(angle),
    origin[1] + u * Math.sin(angle) + v * Math.cos(angle),
  ];
  const hitAt = (p: WorldPoint) => {
    let best: ReturnType<typeof project> | undefined;
    for (const leg of cells.get(cell(p[0]) + "," + cell(p[1])) ?? []) {
      const hit = project(p, leg);
      if (!best || hit.gap < best.gap) best = hit;
    }
    return best;
  };
  // Refine both ends of a crossing to the built road edge. Leaving the
  // full sample interval open can disconnect the road raster at junctions.
  function edge(inside: WorldPoint, outside: WorldPoint) {
    for (let i = 0; i < 10; i++) {
      const mid = mix(inside, outside, .5);
      if ((hitAt(mid)?.gap ?? Infinity) <= 0) inside = mid;
      else outside = mid;
    }
    return inside;
  }
  const grade = slopeGrade(request.maxSlopeDeg);
  const full = () => result.streets.length >= (request.maxStreets ?? Infinity);
  // A sample at most two metres apart catches both a narrow street and a local slope break.
  function trace(length: number, point: (t: number) => WorldPoint) {
    const n = Math.ceil(length / 2);
    let points: WorldPoint[] = [];
    let start: ReturnType<typeof hitAt>;
    let occupied: WorldPoint | undefined;
    let previous: number | null = null;
    function flush(end?: ReturnType<typeof hitAt>) {
      if (points.length > 1 && (start || end) && !full()) {
        const span = points.slice(1).reduce((s, p, i) => s + distance(points[i]!, p), 0);
        if (span >= Math.max(16, width * 1.5)) {
          // Keep bends and junctions, thin straight runs to the ordinary street step.
          const path = points.filter((_, i) => i % 4 === 0 || i === points.length - 1);
          const heights = request.profileStreet?.(path, pattern, start?.height, end?.height);
          if (heights !== null) {
            const id = request.idPrefix + "-" + pattern + "-" + (result.streets.length + 1);
            const street: PlannedStreet = { id, points: path, pattern, joined: !!start && !!end, ...(heights ? { heights } : {}) };
            result.streets.push(street);
            result.frontage.after += 2 * span;
            index({ id, points: path, halfWidths: path.map(() => width / 2), ...(heights ? { heights } : {}) });
          }
        }
      }
      points = [];
      previous = null;
      start = undefined;
      occupied = undefined;
    }
    for (let i = 0; i <= n && !full(); i++) {
      const p = point(i / n);
      const y = request.sampleHeight(...p);
      if (y === null || !inCore(core, p) || request.blockedAt(p) || request.layoutAt(p) === "contourFollow") {
        flush();
        continue;
      }
      const hit = hitAt(p);
      if (hit && hit.gap <= 0) {
        if (points.length) {
          const last = points.at(-1)!;
          const end = edge(p, last);
          if (distance(last, end) > .01) points.push(end);
          flush(hitAt(end));
        }
        occupied = p;
        continue;
      }
      if (occupied) {
        const begin = edge(occupied, p);
        start = hitAt(begin);
        if (distance(begin, p) > .01) points.push(begin);
        occupied = undefined;
      }
      if (previous !== null && Math.abs(y - previous) > grade * distance(p, points.at(-1)!)) flush();
      points.push(p);
      previous = y;
    }
    flush();
  }
  const pitch = Math.max(request.spacing, request.length[0]);
  const reach = radius + distance(center, origin);
  if (pattern === "grid") {
    // Cross the primary road first. Rows then close blocks between the ribs.
    for (const cross of [true, false]) {
      for (let row = cross ? 0 : 1; row * pitch < reach && !full(); row++) {
        for (const side of row ? [-1, 1] : [1]) {
          const fixed = row * pitch * side;
          if (Math.abs(fixed) < outside) continue;
          trace(reach * 2, t => cross ? at(fixed, (2 * t - 1) * reach) : at((2 * t - 1) * reach, fixed));
        }
      }
    }
  } else {
    // Start the ring on the approach, then attach spokes to its outside edge.
    const ring = Math.min(radius * .52, Math.max(36, pitch * .85));
    if (ring >= (request.minTurnRadius ?? 0) && ring > width) {
      trace(2 * Math.PI * ring, t => at(ring * Math.cos(t * 2 * Math.PI), ring * Math.sin(t * 2 * Math.PI)));
      const arms = Math.max(6, Math.min(12, 2 * Math.floor(Math.PI * ring / (pitch * .6))));
      for (let k = 0; k < arms && !full(); k++) {
        const a = 2 * Math.PI * k / arms;
        trace(reach - ring, t => {
          const r = ring + t * (reach - ring);
          return at(r * Math.cos(a), r * Math.sin(a));
        });
      }
    }
  }
  return result;
}
