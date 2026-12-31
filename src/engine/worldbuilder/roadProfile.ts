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
 * A road that ends at another one's side starts with a landing (`junctionLanding.ts`), as long as its limits leave
 * room for one.
 *
 * First used for the Derekavak greybox (Ridgebound). Pure and deterministic;
 * dependency-free.
 */
import { landedSteps, LANDING_SHARES, landingOn, leadOf, type Landing, type Landings } from "./junctionLanding.ts";
import type { WorldPoint } from "./normalize.ts";
import { selectReachableHeights, tightenProfileBounds, type ProfileBounds } from "./roadProfileBounds.ts";
import { smoothReachableRoadProfile, type SmoothProfileInput } from "./roadProfileSmooth.ts";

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
  const station = roadStations(points);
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
  fixes: readonly ProfileFix[], bridgePins: ReadonlySet<number>, windows: readonly HeightWindow[] = [], landed?: readonly number[]) {
  const lower = ground.map(y => y - earthwork);
  const upper = ground.map(y => y + earthwork);
  const step = landed ?? [0, ...points.slice(1).map(([x, z], i) => grade * Math.hypot(x - points[i]![0], z - points[i]![1]))];
  for (const { index, height } of fixes) {
    if (!bridgePins.has(index) && (height < lower[index]! || height > upper[index]!)) return null;
    lower[index] = upper[index] = height;
  }
  for (const { index, lower: low, upper: high } of windows) {
    lower[index] = Math.max(lower[index]!, low);
    upper[index] = Math.min(upper[index]!, high);
    if (lower[index]! > upper[index]!) return null;
  }
  return tightenProfileBounds(lower, upper, step) ? { lower, upper, step } : null;
}

/** Keep a profile within the grade and earthwork limits while honouring pins.
 * Pins outside the land envelope are allowed only at bridge decks. */
export function boundRoadProfile(points: readonly WorldPoint[], ground: readonly number[],
  profile: RoadProfile, grade: number, earthwork: number, fixes: readonly ProfileFix[],
  bridgePins: ReadonlySet<number> = new Set(), windows: readonly HeightWindow[] = []): RoadProfile | null {
  const reach = reachableHeights(points, ground, grade, earthwork, fixes, bridgePins, windows);
  return reach ? fittedProfile(selectReachableHeights(profile.heights, reach), ground, grade, reach, bridgePins) : null;
}

function fittedProfile(heights: number[], ground: readonly number[], grade: number, { step }: ProfileBounds,
  bridgePins: ReadonlySet<number>): RoadProfile {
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
  smoothM?: number;
  /** Half of the levelled ground and its blend, metres: a road that ends at this one's side starts with a landing. */
  groundReach?: number;
}

export interface NetworkProfile extends RoadProfile {
  id: string;
  /** Heights this road took from roads solved before it. */
  joins: number;
  earthworkExceeded?: boolean;
}

/** Extra reach beyond a road's half width within which another road's end joins it, metres. */
export const JOIN_TOLERANCE = 2;
const CONTINUATION_DISTANCE = 10;
const DIRECTION_EPSILON = 1e-12;

function roadStations(points: readonly WorldPoint[]): number[] {
  const station = [0];
  for (let i = 1; i < points.length; i++) {
    station.push(station[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
  }
  return station;
}

/** Largest change in grade per 10 m, and its interior point index (-1 for no eligible point). */
export function gradeChange(points: readonly WorldPoint[], heights: readonly number[]): { max: number; at: number } {
  let max = 0, at = -1, left = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!, b = points[i + 1]!;
    const right = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (left >= 0.5 && right >= 0.5) {
      const change = Math.abs((heights[i + 1]! - heights[i]!) / right - (heights[i]! - heights[i - 1]!) / left)
        * 20 / (left + right);
      if (at < 0 || change > max) {
        max = change;
        at = i;
      }
    }
    left = right;
  }
  return { max, at };
}

/** Sample along the part of the road that establishes the direction at a node. */
function beyondEnd(points: readonly WorldPoint[], end: number) {
  const direction = end === 0 ? 1 : -1;
  let distance = 0, point = points[end]!, index = end, t = 0;
  for (let i = end + direction; i >= 0 && i < points.length; i += direction) {
    const a = points[i - direction]!, b = points[i]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length === 0) continue;
    index = i - direction;
    t = Math.min(1, (CONTINUATION_DISTANCE - distance) / length);
    point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    distance += length * t;
    if (t < 1 || distance >= CONTINUATION_DISTANCE) break;
  }
  return { point, distance, index, t, direction };
}

function continuation(road: NetworkRoad, end: number, roads: readonly NetworkRoad[],
  solved: readonly (readonly number[] | undefined)[]): SmoothProfileInput["before"] {
  const node = road.points[end]!;
  const own = beyondEnd(road.points, end).point;
  const dx = own[0] - node[0], dz = own[1] - node[1], length = Math.hypot(dx, dz);
  if (length === 0) return undefined;
  let best = Math.SQRT1_2;
  let sample: SmoothProfileInput["before"];
  solved.forEach((heights, j) => {
    if (!heights) return;
    const other = roads[j]!;
    for (const index of [0, other.points.length - 1]) {
      const otherNode = other.points[index]!;
      if (Math.hypot(node[0] - otherNode[0], node[1] - otherNode[1]) > other.width / 2 + JOIN_TOLERANCE) continue;
      const { point, distance, index: a, t, direction } = beyondEnd(other.points, index);
      const ox = point[0] - otherNode[0], oz = point[1] - otherNode[1];
      const dot = -(dx * ox + dz * oz) / (length * Math.hypot(ox, oz));
      if (!(dot >= Math.SQRT1_2 - DIRECTION_EPSILON) || (sample && dot <= best + DIRECTION_EPSILON)) continue;
      best = dot;
      sample = { distance, height: heights[a]! + (heights[a + direction]! - heights[a]!) * t };
    }
  });
  return sample;
}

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
interface Contact { index: number; segment: number; t: number; /** Set for this road's own ends: how far they lie from the earlier road's centre. */ off?: number }

function contactBounds(points: readonly WorldPoint[], first = 0, last = points.length - 1) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = first; i <= last; i++) {
    const [x, z] = points[i]!;
    minX = Math.min(minX, x);
    minZ = Math.min(minZ, z);
    maxX = Math.max(maxX, x);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, minZ, maxX, maxZ };
}

const CONTACT_BLOCK_SIZE = 16;

function contactGeometry({ points }: NetworkRoad) {
  const blocks = [];
  for (let first = 0; first < points.length - 1; first += CONTACT_BLOCK_SIZE) {
    const last = Math.min(points.length - 1, first + CONTACT_BLOCK_SIZE);
    blocks.push({ first, last, ...contactBounds(points, first, last) });
  }
  return { bounds: contactBounds(points), blocks };
}

function contactsWith(road: NetworkRoad, other: NetworkRoad, bounds: ReturnType<typeof contactBounds>,
  { bounds: otherBounds, blocks }: ReturnType<typeof contactGeometry>): Contact[] {
  const contacts: Contact[] = [];
  const inReach = ([x, z]: WorldPoint, b: typeof bounds, reach: number) =>
    x >= b.minX - reach && x <= b.maxX + reach && z >= b.minZ - reach && z <= b.maxZ + reach;
  // This road's ends on the other road.
  const otherReach = other.width / 2 + JOIN_TOLERANCE;
  for (const end of [0, road.points.length - 1]) {
    if (!inReach(road.points[end]!, otherBounds, otherReach)) continue;
    const hit = nearestOnLine(road.points[end]!, other.points);
    if (hit.distance <= otherReach) contacts.push({ index: end, segment: hit.segment, t: hit.t, off: hit.distance });
  }
  // The other road's ends on this road.
  const reach = road.width / 2 + JOIN_TOLERANCE;
  for (const end of [0, other.points.length - 1]) {
    if (!inReach(other.points[end]!, bounds, reach)) continue;
    const hit = nearestOnLine(other.points[end]!, road.points);
    if (hit.distance <= reach) contacts.push({ index: nearestIndex(hit.point, road.points), segment: end, t: 0 });
  }
  // Crossings.
  if (bounds.maxX < otherBounds.minX || bounds.minX > otherBounds.maxX
    || bounds.maxZ < otherBounds.minZ || bounds.minZ > otherBounds.maxZ) return contacts;
  for (let s = 1; s < road.points.length; s += 1) {
    const a = road.points[s - 1]!, b = road.points[s]!;
    const minX = Math.min(a[0], b[0]), maxX = Math.max(a[0], b[0]);
    const minZ = Math.min(a[1], b[1]), maxZ = Math.max(a[1], b[1]);
    for (const block of blocks) {
      if (block.maxX < minX || block.minX > maxX || block.maxZ < minZ || block.minZ > maxZ) continue;
      for (let o = block.first; o < block.last; o++) {
        const cross = segmentCrossing(a, b, other.points[o]!, other.points[o + 1]!);
        if (cross) contacts.push({ index: cross.t < 0.5 ? s - 1 : s, segment: o, t: cross.u });
      }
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
  const geometry = roads.map(contactGeometry);
  const contacts = roads.map((road, i) => roads.slice(0, i).map((other, j) =>
    contactsWith(road, other, geometry[i]!.bounds, geometry[j]!)));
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
  /** Where road `i` ends at the side of a solved one. An end near its centre goes on as that road. */
  const landingAt = (i: number, end: number): Landing | undefined => {
    const road = roads[i]!, from = road.points[end]!, { point } = beyondEnd(road.points, end);
    const length = Math.hypot(point[0] - from[0], point[1] - from[1]);
    let longest: Landing | undefined;
    if (length > 0) contacts[i]!.forEach((meets, j) => {
      const other = roads[j]!, heights = solved[j];
      if (!heights || other.groundReach === undefined) return;
      for (const { index, segment, off } of meets) {
        if (index !== end || off === undefined || off < other.width / 4) continue;
        const a = other.points[segment]!, b = other.points[segment + 1]!, run = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (!(run > 0)) continue;
        const landing = landingOn([(point[0] - from[0]) / length, (point[1] - from[1]) / length], [(b[0] - a[0]) / run, (b[1] - a[1]) / run],
          (heights[segment + 1]! - heights[segment]!) / run, other.groundReach - off, road.width / 2);
        if (landing && landing.length > (longest?.length ?? 0)) longest = landing;
      }
    });
    return longest;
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
    const reach = reachableHeights(road.points, road.ground, road.maxGrade, limit, fixes, pins, windows);
    if (!reach) return { id: road.id, ...profile, joins, earthworkExceeded: true };
    const last = road.points.length - 1;
    const landings: Landings = [pins.has(0) ? undefined : landingAt(i, 0), pins.has(last) ? undefined : landingAt(i, last)];
    let within = reach;
    if (landings.some(Boolean)) {
      const station = roadStations(road.points);
      for (const share of LANDING_SHARES) {
        const landed = reachableHeights(road.points, road.ground, road.maxGrade, limit, fixes, pins, windows, landedSteps(station, road.maxGrade, landings, share));
        if (!landed) continue;
        within = landed;
        break;
      }
    }
    let heights: number[];
    if (road.smoothM && road.smoothM > 0) {
      const before = pins.has(0) ? undefined : leadOf(landings[0], reach.lower[0]!) ?? continuation(road, 0, roads, solved);
      const after = pins.has(last) ? undefined : leadOf(landings[1], reach.lower[last]!) ?? continuation(road, last, roads, solved);
      heights = smoothReachableRoadProfile({ ...within, station: roadStations(road.points), ground: road.ground, smoothM: road.smoothM,
        ...(before ? { before } : {}), ...(after ? { after } : {}) });
    } else {
      heights = selectReachableHeights(profile.heights, within);
    }
    solved[i] = heights;
    return { id: road.id, ...fittedProfile(heights, road.ground, road.maxGrade, reach, pins), joins };
  });
}
