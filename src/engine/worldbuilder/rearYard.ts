/**
 * The yard behind a row of shops (PSL.14d), entered through the row's passage: trodden ground as far as the lot
 * goes, a strip of flat stones along the back walls level with the passage, a low fence on the lot's line, and on
 * the ground that is flat enough an arbour, a shade tree with its bench, and crates by the walls. The middle stays
 * empty and the ground as it is. Pure and deterministic.
 */
import { sourceDistance, type DistanceSource } from "./field.ts";
import { stablePick } from "./generatedModels.ts";
import type { WorldPoint } from "./normalize.ts";
import { freeGround, type YardItem } from "./yards.ts";

/** Crates, and a bench: along, deep, metres. */
export const CRATES_SIZE = [1.1, 0.4] as const;
export const BENCH_SIZE = [1.8, 0.6] as const;

/** The stones reach this far past the deepest shop; a passage's own paving ends there too (`PAD_MARGIN`). */
const WALK = 1.5;
/** The stones lie this far above the level under them, metres. */
export const WALK_LIFT = 0.03;
const UNDER_WALL = 0.15;
const UNDER_PASSAGE = 0.12;
/** The yard ends at the lot's back edge, at most this far behind the deepest shop, metres. */
const DEEPEST = 15;
/** A shallower lot has no yard, metres. */
const SHALLOWEST = WALK + 4;
/** Grass left along the fence, metres: less here, more there, as feet would leave it. */
const VERGE = [0.4, 2.4] as const;
const VERGE_EVERY = 4;
const STATION = 1;
/** Where two shops' floors meet, the ground steps within this on either side, metres. */
const JOINT = 0.6;
/** The stones fall from the passage's level to the ground at this grade. */
const RAMP = 0.15;
/** Kept open in front of the passage, past the stones, metres. */
const WAY_IN = 5;
const CRATES_EVERY = 18;
const CRATES_APART = 8;
/** From the end of a back wall to the crates, and from the passage, metres. */
const WALL_END = 0.25;
const PASSAGE_CLEAR = 1.2;
const CRATES_RELIEF = 0.1;
const BENCH_FROM_TRUNK = 1.4;
const BENCH_RELIEF = 0.18;

/** A shop, or the passage, from left to right as seen from the street. */
export interface RowPart {
  /** Its front corners. */
  readonly front: readonly [WorldPoint, WorldPoint];
  /** From the front to its back wall, or to the end of the passage's paving, metres. */
  readonly depth: number;
  /** Of the passage: its paving's level on the left and on the right. */
  readonly passage?: readonly [number, number];
}

export interface RearYardRequest {
  readonly id: string;
  /** The lot: its street front, then its back edge in reverse (`mergedPolygon`). */
  readonly outline: readonly WorldPoint[];
  readonly parts: readonly RowPart[];
  /** Roads and whatever else stands on the lot. */
  readonly obstacles: readonly DistanceSource[];
  readonly seed: number;
  readonly height: (x: number, z: number) => number | null;
}

export interface RearYard {
  /** The fence's line: along the back walls, then the lot's sides and back; as many points each way. */
  readonly outline: WorldPoint[];
  readonly soil: WorldPoint[];
  /** The stones, as their edges at the walls and at the yard, and the level under them. */
  readonly walk: (readonly [WorldPoint, WorldPoint])[];
  readonly walkHeight: (x: number, z: number) => number | null;
  /** Where the passage opens into the yard. */
  readonly entrance: WorldPoint;
  readonly items: YardItem[];
}

export function planRearYard({ id, outline, parts, obstacles, seed, height }: RearYardRequest): RearYard | null {
  const at = parts.findIndex(({ passage }) => passage), way = parts[at];
  if (!way?.passage || outline.length % 2 !== 0) return null;
  const pick = (what: string): number => stablePick(`${seed}/rear/${id}/${what}`);
  const half = outline.length / 2, first = parts[0]!.front[0], last = parts.at(-1)!.front[1];
  let sides = Array.from({ length: half }, (_, i) => [outline[i]!, outline[outline.length - 1 - i]!] as const);
  const [from, to] = [sides[0]![0], sides.at(-1)![0]];
  if ((last[0] - first[0]) * (to[0] - from[0]) + (last[1] - first[1]) * (to[1] - from[1]) < 0) sides = [...sides].reverse();
  const wall = Math.max(...parts.filter(({ passage }) => !passage).map(({ depth }) => depth)), walkEnd = Math.max(wall + WALK, way.depth + UNDER_PASSAGE);
  if (Math.min(...sides.map(([a, b]) => distance(a, b))) < wall + SHALLOWEST) return null;

  // Every joint of two fronts, and the direction that halves the bend between them.
  const inward = parts.map(({ front: [a, b] }): WorldPoint => { const span = distance(a, b); return [(b[1] - a[1]) / span, (a[0] - b[0]) / span]; });
  const joints = [...parts.map(({ front }) => front[0]), last].map((point, j) => {
    const [l, r] = [inward[j - 1] ?? inward[j]!, inward[j] ?? inward[j - 1]!];
    const sum: WorldPoint = [l[0] + r[0], l[1] + r[1]], share = 1 / (sum[0] * l[0] + sum[1] * l[1]);
    return { point, back: [sum[0] * share, sum[1] * share] as WorldPoint };
  });
  const behind = (i: number, t: number, depth: number): WorldPoint => {
    const [a, b] = [joints[i]!, joints[i + 1]!], p = lerp(a.point, b.point, t), n = lerp(a.back, b.back, t);
    return [p[0] + n[0] * depth, p[1] + n[1] * depth];
  };

  const walls = parts.flatMap(({ depth }, i): WorldPoint[] => [behind(i, 0, depth), behind(i, 1, depth)]);
  const reach = (k: 0 | -1, depth: number): WorldPoint => { const [a, b] = sides.at(k)!; return lerp(a, b, depth / distance(a, b)); };
  const near = [reach(0, parts[0]!.depth), ...walls, reach(-1, parts.at(-1)!.depth)];
  const far = sides.map(([a, b]) => { const span = distance(a, b); return lerp(a, b, Math.min(span, wall + DEEPEST) / span); });
  const even = (points: readonly WorldPoint[], count: number): WorldPoint[] => Array.from({ length: count }, (_, i) => points[Math.min(points.length - 1, i)]!);
  const count = Math.max(near.length, sides.length);
  const fence = [...even(near, count), ...even(far, count).reverse()];
  const soil = [...walls, ...worn([near.at(-1)!, ...[...far].reverse(), near[0]!], walls[0]!, (i) => VERGE[0] + (VERGE[1] - VERGE[0]) * pick(`verge/${i}`))];

  const walk = parts.flatMap(({ front: [a, b], depth, passage }, i): RearYard["walk"] => {
    const span = distance(a, b), steps = Math.max(1, Math.ceil((span - 2 * JOINT) / STATION)), close = [0, JOINT / 4, JOINT / 2].map(s => s / span);
    const inner = Array.from({ length: steps + 1 }, (_, k) => (JOINT + (span - 2 * JOINT) * k / steps) / span);
    const stations = [...close, ...inner, ...close.map(t => 1 - t).reverse()];
    return stations.map(t => [behind(i, t, depth - (passage ? UNDER_PASSAGE : UNDER_WALL)), behind(i, t, walkEnd)]);
  });
  const passage = [behind(at, 0, 0), behind(at, 1, 0), behind(at, 1, way.depth), behind(at, 0, way.depth)], [left, right] = way.passage;
  const across = inward[at]!, width = distance(...way.front);
  const walkHeight = (x: number, z: number): number | null => {
    const ground = height(x, z);
    if (ground === null) return null;
    const t = clamp(((x - way.front[0][0]) * -across[1] + (z - way.front[0][1]) * across[0]) / width);
    return Math.max(ground, left + (right - left) * t - RAMP * sourceDistance([x, z], { kind: "polygon", polygon: passage }));
  };

  const stones = [...walk.map(([a]) => a), ...walk.map(([, b]) => b).reverse()];
  const entrance = behind(at, 0.5, way.depth), face: WorldPoint = [-across[0], -across[1]];
  const wayIn = [behind(at, 0, way.depth), behind(at, 1, way.depth), behind(at, 1, walkEnd + WAY_IN), behind(at, 0, walkEnd + WAY_IN)];
  const ground = freeGround({ outline: fence, face, door: entrance, soil: stones, obstacles: [...obstacles, { kind: "polygon", polygon: wayIn }] }, null, height);
  const items: YardItem[] = [...ground.place(["arbour", "shade"], pick) ?? ground.place(["shade"], pick) ?? ground.place(["arbour"], pick) ?? []];
  const taken: DistanceSource[] = [{ kind: "polygon", polygon: wayIn }, ...obstacles, ...items.flatMap(({ polygon }): DistanceSource[] => (polygon.length ? [{ kind: "polygon", polygon }] : []))];
  for (const { kind, at: trunk } of [...items]) {
    const bench = kind === "shade" && benchAt(trunk, entrance, fence, [{ kind: "polygon", polygon: stones }, ...taken], height);
    if (bench) items.push(bench);
  }

  // Crates stand at the ends of the back walls, where no window is, far from each other.
  const ends = parts.flatMap(({ front: [a, b], depth, passage: open }, i) => {
    const span = distance(a, b), off = WALL_END + CRATES_SIZE[0] / 2;
    return open || span < 2 * off ? [] : [off, span - off].map((s, k) => ({ i, t: s / span, depth, chance: pick(`crates/${i}/${k}`) }));
  }).map(({ i, t, depth, chance }) => {
    const along: WorldPoint = [inward[i]![1], -inward[i]![0]], item = box("crates", behind(i, t, depth + CRATES_SIZE[1] / 2 + 0.08), along, CRATES_SIZE);
    return { chance, item: { ...item, level: Math.min(...item.polygon.map(([x, z]) => walkHeight(x, z) ?? Infinity)) + WALK_LIFT } };
  }).filter(({ item }) => relief(item, walkHeight) <= CRATES_RELIEF && sourceDistance(item.at, { kind: "polygon", polygon: passage }) >= PASSAGE_CLEAR + CRATES_SIZE[0] / 2)
    .sort((a, b) => a.chance - b.chance);
  const crates: YardItem[] = [], length = distance(first, last);
  for (const { item } of ends) {
    if (crates.length >= Math.max(1, Math.round(length / CRATES_EVERY))) break;
    if (crates.every(other => distance(other.at, item.at) >= CRATES_APART)) crates.push(item);
  }
  return { outline: fence, soil, walk, walkHeight, entrance, items: [...items, ...crates] };
}

/** A line round the yard, drawn in by `verge` towards the side `inside` is on, at points some metres apart; its ends stay out. */
function worn(line: readonly WorldPoint[], inside: WorldPoint, verge: (i: number) => number): WorldPoint[] {
  const points = line.slice(1).flatMap((b, i): { at: WorldPoint; side: WorldPoint }[] => {
    const a = line[i]!, span = distance(a, b), steps = Math.round(span / VERGE_EVERY);
    if (span < 1e-6) return [];
    const turn = Math.sign((b[0] - a[0]) * (inside[1] - a[1]) - (b[1] - a[1]) * (inside[0] - a[0])) / span;
    const side: WorldPoint = [-(b[1] - a[1]) * turn, (b[0] - a[0]) * turn];
    // Between the ends only, so a corner is cut.
    return Array.from({ length: steps }, (_, k) => ({ at: lerp(a, b, (k + 0.5) / steps), side }));
  });
  return points.map(({ at, side }, i): WorldPoint => [at[0] + side[0] * verge(i), at[1] + side[1] * verge(i)]);
}

/** A bench with its back to the trunk, on the flattest side, and sooner one that looks towards the passage. */
function benchAt(trunk: WorldPoint, entrance: WorldPoint, outline: readonly WorldPoint[], taken: readonly DistanceSource[], height: RearYardRequest["height"]): YardItem | null {
  const away = distance(trunk, entrance);
  let best: YardItem | null = null, least = Infinity;
  for (let turn = 0; turn < 24; turn += 1) {
    const angle = turn * Math.PI / 12, out: WorldPoint = [Math.cos(angle), Math.sin(angle)];
    // Local +Z, the seat's front, looks out.
    const item = box("bench", [trunk[0] + out[0] * BENCH_FROM_TRUNK, trunk[1] + out[1] * BENCH_FROM_TRUNK], [out[1], -out[0]], BENCH_SIZE);
    const uneven = relief(item, height);
    if (uneven > BENCH_RELIEF || item.polygon.some(p => sourceDistance(p, { kind: "polygon", polygon: outline }) > 0 || taken.some(source => sourceDistance(p, source) < 0.3))) continue;
    const score = uneven * 4 - ((entrance[0] - trunk[0]) * out[0] + (entrance[1] - trunk[1]) * out[1]) / away;
    if (score < least) { least = score; best = item; }
  }
  return best;
}

function box(kind: YardItem["kind"], at: WorldPoint, along: WorldPoint, [length, deep]: readonly [number, number]): YardItem {
  const corner = (u: number, v: number): WorldPoint => [at[0] + along[0] * u * length / 2 - along[1] * v * deep / 2, at[1] + along[1] * u * length / 2 + along[0] * v * deep / 2];
  return { kind, at, along, polygon: [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] };
}

/** Between the lowest and the highest ground at a box's corners. */
function relief({ polygon }: YardItem, height: RearYardRequest["height"]): number {
  const levels = polygon.map(([x, z]) => height(x, z) ?? Infinity);
  return Math.max(...levels) - Math.min(...levels);
}

const clamp = (t: number): number => Math.min(1, Math.max(0, t));
const distance = (a: WorldPoint, b: WorldPoint): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const lerp = (a: WorldPoint, b: WorldPoint, t: number): WorldPoint => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
