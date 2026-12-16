// Ported from Forge WebGL engine/worldbuilder/roadProfile.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Road vertical profiles (World Builder plan v0.4 track step 2b): the height a
 * road runs at along its route, designed for a grade limit instead of copying
 * the ground. Where the ground is steeper the road cuts into it or sits on fill;
 * where it already fits the limit the road keeps to the ground.
 *
 * A profile honours fixed heights (a junction, a bridge deck, a parcel's yard
 * level). When two fixed heights are too far apart for the limit, the grade they
 * need is spread evenly between them rather than piled on one step, and the
 * result reports it (`overLimit`).
 *
 * A network is solved in order (the caller puts the most important roads first):
 * where a later road joins or crosses an earlier one it takes that road's height.
 * Between roads with an earthwork limit the earlier one keeps that height where
 * the later can still meet its own limits from it, when it has the room.
 *
 * First used for the Derekavak greybox (Ridgebound). Pure and deterministic;
 * dependency-free.
 */
import type { WorldPoint } from "./normalize.ts";

export interface ProfileFix {
  index: number;
  height: number;
}

export interface RoadProfile {
  heights: number[];
  /** Steepest step of the result, rise over run. */
  maxGrade: number;
  /** Deepest cut below the ground and highest fill above it, metres. */
  maxCut: number;
  maxFill: number;
  /** The fixed heights force a grade above the limit somewhere. */
  overLimit: boolean;
}

/** Corner softening: the cut/fill offset is averaged over this many points each side. */
const SOFTEN_REACH = 2;
const SOFTEN_PASSES = 3;
const CLAMP_PASSES = 6;

/**
 * One road: `ground` is the terrain height at each route point, `maxGrade` the
 * limit as rise over run (tan of the slope angle).
 */
export function designRoadProfile(
  points: readonly WorldPoint[],
  ground: readonly number[],
  maxGrade: number,
  fixes: readonly ProfileFix[] = [],
): RoadProfile {
  const n = points.length;
  if (n === 0 || ground.length !== n) throw new Error("road profile needs one ground height per route point");
  if (!(maxGrade > 0) || !Number.isFinite(maxGrade)) throw new Error(`road profile grade limit must be positive, got ${maxGrade}`);
  if (!ground.every(Number.isFinite)) throw new Error("road profile ground heights must be finite");
  const station = [0];
  for (let i = 1; i < n; i += 1) station.push(station[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
  const fixed = new Map<number, number>();
  for (const fix of fixes) {
    if (!Number.isInteger(fix.index) || fix.index < 0 || fix.index >= n || !Number.isFinite(fix.height)) {
      throw new Error(`road profile fix out of range: ${fix.index}`);
    }
    if (!fixed.has(fix.index)) fixed.set(fix.index, fix.height);
  }

  // limit[i] bounds the step from i-1 to i: the grade limit, or the grade two
  // neighbouring fixed heights need when the limit cannot join them.
  const limit = new Array<number>(n).fill(maxGrade);
  const pinned = [...fixed.keys()].sort((a, b) => a - b);
  let overLimit = false;
  for (let k = 1; k < pinned.length; k += 1) {
    const i0 = pinned[k - 1]!, i1 = pinned[k]!;
    const run = station[i1]! - station[i0]!;
    const need = run > 1e-9 ? Math.abs(fixed.get(i1)! - fixed.get(i0)!) / run : Infinity;
    if (need > maxGrade * 1.0001) {
      overLimit = true;
      for (let i = i0 + 1; i <= i1; i += 1) limit[i] = Math.max(limit[i]!, need * 1.0001);
    }
  }

  let heights = ground.map((value, index) => fixed.get(index) ?? value);
  const clamp = (): void => {
    for (let i = 1; i < n; i += 1) {
      if (fixed.has(i)) continue;
      const step = limit[i]! * (station[i]! - station[i - 1]!);
      heights[i] = Math.min(heights[i - 1]! + step, Math.max(heights[i - 1]! - step, heights[i]!));
    }
    for (let i = n - 2; i >= 0; i -= 1) {
      if (fixed.has(i)) continue;
      const step = limit[i + 1]! * (station[i + 1]! - station[i]!);
      heights[i] = Math.min(heights[i + 1]! + step, Math.max(heights[i + 1]! - step, heights[i]!));
    }
  };
  for (let pass = 0; pass < CLAMP_PASSES; pass += 1) clamp();
  // Soften the corners where clamping starts and stops. Only the cut/fill offset
  // is averaged, so ground that already fits the limit is left exactly as it is.
  for (let pass = 0; pass < SOFTEN_PASSES; pass += 1) {
    const offset = heights.map((value, index) => value - ground[index]!);
    heights = heights.map((value, index) => {
      if (fixed.has(index)) return value;
      let sum = 0, count = 0;
      for (let k = index - SOFTEN_REACH; k <= index + SOFTEN_REACH; k += 1) {
        sum += offset[Math.max(0, Math.min(n - 1, k))]!;
        count += 1;
      }
      return ground[index]! + sum / count;
    });
    clamp();
  }

  let steepest = 0, maxCut = 0, maxFill = 0;
  for (let i = 1; i < n; i += 1) {
    const run = station[i]! - station[i - 1]!;
    if (run > 1e-9) steepest = Math.max(steepest, Math.abs(heights[i]! - heights[i - 1]!) / run);
  }
  heights.forEach((value, index) => {
    maxCut = Math.max(maxCut, ground[index]! - value);
    maxFill = Math.max(maxFill, value - ground[index]!);
  });
  return { heights, maxGrade: steepest, maxCut, maxFill, overLimit };
}

interface HeightWindow { index: number; lower: number; upper: number }

/** The heights each point can have within the grade and earthwork limits, or null when nothing fits. */
function reachableHeights(points: readonly WorldPoint[], ground: readonly number[], grade: number, earthwork: number,
  fixes: readonly ProfileFix[], bridgePins: ReadonlySet<number>, windows: readonly HeightWindow[] = []) {
  const lower = ground.map(y => y - earthwork);
  const upper = ground.map(y => y + earthwork);
  const step = [0, ...points.slice(1).map(([x, z], i) => grade * Math.hypot(x - points[i]![0], z - points[i]![1]))];
  for (const { index, height } of fixes) {
    if (!bridgePins.has(index) && (height < lower[index]! || height > upper[index]!)) return null;
    lower[index] = upper[index] = height;
  }
  for (const { index, lower: low, upper: high } of windows) {
    lower[index] = Math.max(lower[index]!, low);
    upper[index] = Math.min(upper[index]!, high);
    if (lower[index]! > upper[index]!) return null;
  }
  for (let i = 1; i < points.length; i++) {
    lower[i] = Math.max(lower[i]!, lower[i - 1]! - step[i]!);
    upper[i] = Math.min(upper[i]!, upper[i - 1]! + step[i]!);
    if (lower[i]! > upper[i]! + 1e-8) return null;
  }
  for (let i = points.length - 2; i >= 0; i--) {
    lower[i] = Math.max(lower[i]!, lower[i + 1]! - step[i + 1]!);
    upper[i] = Math.min(upper[i]!, upper[i + 1]! + step[i + 1]!);
  }
  return { lower, upper, step };
}

/** Keep a profile within the grade and earthwork limits while honouring pins.
 * Pins outside the land envelope are allowed only at bridge decks. */
export function boundRoadProfile(points: readonly WorldPoint[], ground: readonly number[],
  profile: RoadProfile, grade: number, earthwork: number, fixes: readonly ProfileFix[],
  bridgePins: ReadonlySet<number> = new Set(), windows: readonly HeightWindow[] = []): RoadProfile | null {
  const reach = reachableHeights(points, ground, grade, earthwork, fixes, bridgePins, windows);
  if (!reach) return null;
  const { lower, upper, step } = reach;
  // Backtracking chooses the preferred height at each section within the feasible interval.
  const heights = [...profile.heights];
  for (let i = heights.length - 1; i >= 0; i--) {
    const next = heights[i + 1];
    const rise = step[i + 1] ?? Infinity;
    const lo = next === undefined ? lower[i]! : Math.max(lower[i]!, next - rise);
    const hi = next === undefined ? upper[i]! : Math.min(upper[i]!, next + rise);
    heights[i] = Math.max(lo, Math.min(hi, heights[i]!));
  }
  let maxGrade = 0, maxCut = 0, maxFill = 0;
  heights.forEach((height, i) => {
    if (step[i]! > 0) maxGrade = Math.max(maxGrade, grade * Math.abs(height - heights[i - 1]!) / step[i]!);
    if (bridgePins.has(i)) return;
    maxCut = Math.max(maxCut, ground[i]! - height);
    maxFill = Math.max(maxFill, height - ground[i]!);
  });
  return { heights, maxGrade, maxCut, maxFill, overLimit: false };
}

export interface NetworkRoad {
  id: string;
  points: readonly WorldPoint[];
  ground: readonly number[];
  maxGrade: number;
  /** Full width, metres: another road's end within half of it (+ tolerance) joins this road. */
  width: number;
  fixes?: readonly ProfileFix[];
  earthworkLimitM?: number;
}

export interface NetworkProfile extends RoadProfile {
  id: string;
  /** Heights this road took from roads solved before it. */
  joins: number;
  earthworkExceeded?: boolean;
}

/** Extra reach beyond a road's half width within which another road's end joins it, metres. */
export const JOIN_TOLERANCE = 2;

interface Nearest { index: number; point: WorldPoint; distance: number; segment: number; t: number }

function nearestOnLine(p: WorldPoint, line: readonly WorldPoint[]): Nearest {
  let best: Nearest = { index: 0, point: line[0]!, distance: Math.hypot(p[0] - line[0]![0], p[1] - line[0]![1]), segment: 0, t: 0 };
  for (let s = 1; s < line.length; s += 1) {
    const a = line[s - 1]!, b = line[s]!;
    const vx = b[0] - a[0], vz = b[1] - a[1], len = vx * vx + vz * vz;
    const t = len > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / len)) : 0;
    const point: WorldPoint = [a[0] + vx * t, a[1] + vz * t];
    const distance = Math.hypot(p[0] - point[0], p[1] - point[1]);
    if (distance < best.distance) best = { index: t < 0.5 ? s - 1 : s, point, distance, segment: s - 1, t };
  }
  return best;
}

function nearestIndex(p: WorldPoint, line: readonly WorldPoint[]): number {
  let best = 0, distance = Infinity;
  line.forEach((q, index) => {
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < distance) { distance = d; best = index; }
  });
  return best;
}

function segmentCrossing(a: WorldPoint, b: WorldPoint, c: WorldPoint, d: WorldPoint): { t: number; u: number } | null {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / denom;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { t, u } : null;
}

/** Where a later road meets an earlier one: its own point, and the place on the earlier road whose height it takes. */
interface Contact { index: number; segment: number; t: number }

function contactsWith(road: NetworkRoad, other: NetworkRoad): Contact[] {
  const contacts: Contact[] = [];
  // This road's ends on the other road.
  for (const end of [0, road.points.length - 1]) {
    const hit = nearestOnLine(road.points[end]!, other.points);
    if (hit.distance <= other.width / 2 + JOIN_TOLERANCE) contacts.push({ index: end, segment: hit.segment, t: hit.t });
  }
  // The other road's ends on this road.
  for (const end of [0, other.points.length - 1]) {
    const hit = nearestOnLine(other.points[end]!, road.points);
    if (hit.distance <= road.width / 2 + JOIN_TOLERANCE) contacts.push({ index: nearestIndex(hit.point, road.points), segment: end, t: 0 });
  }
  // Crossings.
  for (let s = 1; s < road.points.length; s += 1) {
    for (let o = 1; o < other.points.length; o += 1) {
      const cross = segmentCrossing(road.points[s - 1]!, road.points[s]!, other.points[o - 1]!, other.points[o]!);
      if (cross) contacts.push({ index: cross.t < 0.5 ? s - 1 : s, segment: o - 1, t: cross.u });
    }
  }
  return contacts;
}

/** Room left inside a later road's reach, metres: its pin is read back from rounded heights. */
const WINDOW_SLACK = 0.001;

/**
 * Roads in solve order. A later road takes an earlier road's height where its
 * end meets that road, where an earlier road's end meets it, and where the two
 * cross; its own fixes win over those.
 */
export function designRoadNetwork(roads: readonly NetworkRoad[]): NetworkProfile[] {
  const contacts = roads.map((road, i) => roads.slice(0, i).map((other) => contactsWith(road, other)));
  const solved: (readonly number[] | undefined)[] = [];
  /** The heights road `i` has from its own fixes and the roads solved so far. */
  const fixesOf = (i: number) => {
    const fixes: ProfileFix[] = [...(roads[i]!.fixes ?? [])];
    const taken = new Set(fixes.map((fix) => fix.index));
    contacts[i]!.forEach((meets, j) => {
      const heights = solved[j];
      if (!heights) return;
      for (const { index, segment, t } of meets) {
        if (taken.has(index)) continue;
        taken.add(index);
        const h0 = heights[segment]!, h1 = heights[Math.min(segment + 1, heights.length - 1)]!;
        fixes.push({ index, height: h0 + (h1 - h0) * t });
      }
    });
    return { fixes, taken };
  };
  const ownPins = (road: NetworkRoad) => new Set(road.fixes?.map((fix) => fix.index));
  return roads.map((road, i) => {
    const { fixes } = fixesOf(i);
    const profile = designRoadProfile(road.points, road.ground, road.maxGrade, fixes);
    const joins = fixes.length - (road.fixes?.length ?? 0);
    const { earthworkLimitM: limit } = road;
    if (limit === undefined) {
      solved[i] = profile.heights;
      return { id: road.id, ...profile, joins };
    }
    const pins = ownPins(road);
    // Leave each road that joins later a height it can start from, as far as this road can.
    const windows: HeightWindow[] = [];
    for (let k = i + 1; k < roads.length; k += 1) {
      const later = roads[k]!, meets = contacts[k]![i]!;
      if (!meets.length || later.earthworkLimitM === undefined) continue;
      const known = fixesOf(k);
      const reach = reachableHeights(later.points, later.ground, later.maxGrade, later.earthworkLimitM, known.fixes, ownPins(later));
      if (!reach) continue;
      for (const { index, segment, t } of meets) {
        if (known.taken.has(index)) continue;
        const slack = Math.min(WINDOW_SLACK, (reach.upper[index]! - reach.lower[index]!) / 2);
        const lower = reach.lower[index]! + slack, upper = reach.upper[index]! - slack;
        const asked = (t > 0 ? [segment, segment + 1] : [segment]).map((at) => ({ index: at, lower, upper }));
        if (reachableHeights(road.points, road.ground, road.maxGrade, limit, fixes, pins, [...windows, ...asked])) windows.push(...asked);
      }
    }
    const fitted = boundRoadProfile(road.points, road.ground, profile, road.maxGrade, limit, fixes, pins, windows);
    if (fitted) solved[i] = fitted.heights;
    return { id: road.id, ...(fitted ?? profile), joins, ...(fitted ? {} : { earthworkExceeded: true }) };
  });
}
