// The lines of generated roads before their junctions are built (roadJunctions.ts): ends that continue each other
// become one road, a wider road runs on past its end, a ring road opens away from its side roads.
import type { Vec3 } from "../../core/index.ts";
import type { RoadSection } from "../procgen/road/roadSection.ts";
import type { LandscapeSplineMeshChain, LandscapeSplineMeshChainSegment } from "./landscape.ts";
import { deckGap, roomToDeck } from "./roadDeck.ts";
import { distance, dot, flat, frameAt, nearest, pathSegmentLengths, samplePathAtDistance, unit, type Vec2 } from "./roadPath.ts";

/** A road module as its junctions read it. */
export interface RoadJunctionModule {
  readonly section: RoadSection;
  /** Length of the module and its ring divisions, which the mouth's edge shares. */
  readonly length: number;
  readonly divisions: number;
}

export interface RoadJunctionChain {
  readonly chain: LandscapeSplineMeshChain;
  readonly module: RoadJunctionModule;
  /** Full width of the levelled ground at each end; null where the chain ends inside its spline (an older level's bridge). */
  readonly ends: readonly [number | null, number | null];
  readonly name: string;
}

/** How far the wider road runs on past the node first: round its bend, or past the mouth of a side road there. */
const RUN_ON = [4, 16] as const;
/** Length over which one road's section turns into another's, metres. */
export const CHANGE_LENGTH = 8;
/** How far past a road's levelled edge an end still counts as meeting it, metres. */
export const MEET_REACH = 2;
/** Ends closer than this are one node, metres. */
export const NODE_TOLERANCE = 0.05;
function reversed(chain: LandscapeSplineMeshChain): LandscapeSplineMeshChain {
  return {
    ...chain,
    points: [...chain.points].reverse(),
    segments: [...chain.segments].reverse().map((segment): LandscapeSplineMeshChainSegment => ({
      ...segment, points: [...segment.points].reverse(),
      distanceStart: chain.totalLength - segment.distanceEnd, distanceEnd: chain.totalLength - segment.distanceStart,
    })),
  };
}

const symmetric = ({ meshExtent: [left, right], pieces }: RoadSection): boolean =>
  Math.abs(left + right) < 1e-6 && pieces.every((piece, i) => piece.material === pieces[pieces.length - 1 - i]!.material);

const tipOf = ({ chain }: RoadJunctionChain, end: 0 | 1): Vec3 => (end ? chain.points.at(-1)! : chain.points[0]!);
const flipped = (entry: RoadJunctionChain): RoadJunctionChain => ({ ...entry, chain: reversed(entry.chain), ends: [entry.ends[1], entry.ends[0]] });

/** The second chain's road after the first's, which ends where it starts. */
function appended(chain: LandscapeSplineMeshChain, other: LandscapeSplineMeshChain): LandscapeSplineMeshChain {
  return {
    ...chain, collision: chain.collision || other.collision,
    points: [...chain.points, ...other.points.slice(1)],
    segments: [...chain.segments, ...other.segments.map((segment) => ({
      ...segment, distanceStart: segment.distanceStart + chain.totalLength, distanceEnd: segment.distanceEnd + chain.totalLength,
    }))],
    totalLength: chain.totalLength + other.totalLength,
  };
}

/** A chain in two at a distance from its start. */
function splitChain(chain: LandscapeSplineMeshChain, at: number): [LandscapeSplineMeshChain, LandscapeSplineMeshChain] {
  const halves: LandscapeSplineMeshChainSegment[][] = [[], []];
  for (const segment of chain.segments) {
    if (segment.distanceEnd <= at + 1e-6) halves[0]!.push(segment);
    else if (segment.distanceStart >= at - 1e-6) halves[1]!.push(segment);
    else {
      const path = pathSegmentLengths(segment.points), cut = at - segment.distanceStart;
      const point = samplePathAtDistance(path, cut)!.position;
      const before = path.pieces.filter(({ endDistance }) => endDistance < cut - 1e-6).length + 1;
      halves[0]!.push({ ...segment, points: [...segment.points.slice(0, before), point], distanceEnd: at });
      const rest = segment.points.slice(before).filter((p) => Math.hypot(p[0] - point[0], p[1] - point[1], p[2] - point[2]) > 1e-6);
      halves[1]!.push({ ...segment, points: [point, ...rest], distanceStart: at });
    }
  }
  return halves.map((segments, half) => ({
    ...chain, points: segments.flatMap((segment, i) => (i ? segment.points.slice(1) : segment.points)),
    segments: half ? segments.map((segment) => ({ ...segment, distanceStart: segment.distanceStart - at, distanceEnd: segment.distanceEnd - at })) : segments,
    totalLength: half ? chain.totalLength - at : at,
  })) as [LandscapeSplineMeshChain, LandscapeSplineMeshChain];
}

/** A corner sharper than this at a joined node is turned on a curve, degrees. */
const SHARP_TURN = 40;
/** Two roads continue each other rather than a third one when they are straighter by this much, degrees. */
const STRAIGHTER = 15;

const chainKey = ({ assetId, scale, offset, yawOffset, bank, alignToTerrain }: LandscapeSplineMeshChain): string =>
  JSON.stringify([assetId, scale, offset, yawOffset, bank, alignToTerrain]);

/** Unit direction away from a chain's end, measured over a few metres. */
function leaving({ chain }: RoadJunctionChain, end: 0 | 1): Vec2 {
  const path = pathSegmentLengths(end ? [...chain.points].reverse().slice(0, 64) : chain.points.slice(0, 64));
  const [a, b] = [samplePathAtDistance(path, 0)!.position, samplePathAtDistance(path, 8)!.position];
  return unit([b[0] - a[0], b[2] - a[2]]);
}

interface Tip { readonly index: number; readonly end: 0 | 1 }
const tipKey = ({ index, end }: Tip): string => `${index}/${end}`;

/** A road run on straight to a point past its end. */
function extended(entry: RoadJunctionChain, end: 0 | 1, to: Vec3): RoadJunctionChain {
  const { chain } = end ? entry : flipped(entry);
  const at = chain.points.at(-1)!, length = Math.hypot(at[0] - to[0], at[1] - to[1], at[2] - to[2]);
  const grown: LandscapeSplineMeshChain = {
    ...chain, points: [...chain.points, to], totalLength: chain.totalLength + length,
    segments: [...chain.segments, { ...chain.segments.at(-1)!, points: [at, to], distanceStart: chain.totalLength, distanceEnd: chain.totalLength + length }],
  };
  return { ...entry, chain: end ? grown : reversed(grown) };
}

/** Degrees a road turns from one end into another. */
const turnBetween = (a: RoadJunctionChain, aEnd: 0 | 1, b: RoadJunctionChain, bEnd: 0 | 1): number =>
  180 - Math.acos(Math.max(-1, Math.min(1, dot(leaving(a, aEnd), leaving(b, bEnd))))) * 180 / Math.PI;

/** How far from its node an end may have been cut back (worldbuilder/junctions.ts), metres. */
const cutReach = (entry: RoadJunctionChain, end: 0 | 1): number => (entry.ends[end] ?? 0) + MEET_REACH;

/**
 * Which ends continue each other: at each node the straightest two of the widest road there. An end that was pulled
 * back from the node (worldbuilder/junctions.ts cuts all but two roads) reaches it again where it is the straighter one.
 */
function pairEnds(entries: RoadJunctionChain[]): Map<string, Tip> {
  const tips = entries.flatMap((entry, index): (Tip & { at: Vec3 })[] => (entry.chain.closed ? []
    : ([0, 1] as const).filter((end) => entry.ends[end] !== null).map((end) => ({ index, end, at: tipOf(entry, end) }))));
  const pairs = new Map<string, Tip>();
  const fits = (a: Tip, b: Tip): boolean => a.index !== b.index && chainKey(entries[a.index]!.chain) === chainKey(entries[b.index]!.chain)
    && (a.end !== b.end || symmetric(entries[a.index]!.module.section));
  const done = new Set<string>();
  for (const tip of tips) {
    if (done.has(tipKey(tip))) continue;
    const node = tips.filter(({ at }) => Math.hypot(at[0] - tip.at[0], at[1] - tip.at[1], at[2] - tip.at[2]) < NODE_TOLERANCE);
    for (const one of node) done.add(tipKey(one));
    if (node.length < 2) continue;
    const widest = Math.max(...node.map(({ index }) => entries[index]!.module.section.carriagewayWidth));
    const near = tips.filter((other) => !node.includes(other) && !done.has(tipKey(other))
      && node.some((one) => fits(one, other)) && Math.hypot(other.at[0] - tip.at[0], other.at[2] - tip.at[2]) < cutReach(entries[other.index]!, other.end));
    const options = [...node, ...near].flatMap((one, i, all) => all.slice(i + 1).filter((other) => fits(one, other)
      && (node.includes(one) || node.includes(other)) && entries[one.index]!.module.section.carriagewayWidth === widest)
      .map((other) => ({ one, other, cut: near.includes(one) || near.includes(other), turn: turnBetween(entries[one.index]!, one.end, entries[other.index]!, other.end) })));
    const best = options.sort((x, y) => (x.turn + (x.cut ? STRAIGHTER : 0)) - (y.turn + (y.cut ? STRAIGHTER : 0)))[0];
    if (!best) continue;
    for (const cut of [best.one, best.other]) {
      if (!near.includes(cut)) continue;
      done.add(tipKey(cut));
      entries[cut.index] = extended(entries[cut.index]!, cut.end, tip.at);
    }
    pairs.set(tipKey(best.one), best.other);
    pairs.set(tipKey(best.other), best.one);
  }
  return pairs;
}

/** A sharp corner between two joined roads on an arc the module can follow: its inner edge keeps a radius. */
function curvedJoint(chain: LandscapeSplineMeshChain, at: number, { meshExtent }: RoadSection): LandscapeSplineMeshChain {
  const path = pathSegmentLengths(chain.points);
  const before = frameAt(path, at - 1).tangent, after = frameAt(path, at + 1).tangent;
  const turn = Math.atan2(before[0] * after[1] - before[1] * after[0], dot(before, after));
  if (Math.abs(turn) * 180 / Math.PI < SHARP_TURN) return chain;
  const radius = Math.max(-meshExtent[0], meshExtent[1]) + 1.5;
  const reach = Math.min(radius * Math.tan(Math.abs(turn) / 2), 16, at - 1, chain.totalLength - at - 1, deckGap(chain, at));
  if (reach < 1) return chain;
  const [head, rest] = splitChain(chain, at - reach);
  const [corner, tail] = splitChain(rest, 2 * reach);
  const [a, b] = [head.points.at(-1)!, tail.points[0]!];
  const node = samplePathAtDistance(path, at)!.position;
  // A conic through both cuts with its corner at the node: the arc of a circle where the cuts are even.
  const weight = Math.cos(Math.abs(turn) / 2);
  const points = Array.from({ length: 17 }, (_, i): Vec3 => {
    const t = i / 16, u = 1 - t, [p, q, r] = [u * u, 2 * u * t * weight, t * t];
    return [0, 1, 2].map((k) => (p * a[k]! + q * node[k]! + r * b[k]!) / (p + q + r)) as unknown as Vec3;
  });
  const length = pathSegmentLengths(points).total;
  const curve: LandscapeSplineMeshChain = {
    ...corner, points, totalLength: length, segments: [{ ...corner.segments[0]!, points, distanceStart: 0, distanceEnd: length }],
  };
  return appended(appended(head, curve), tail);
}

/** Chains of one module whose ends continue each other become one chain. */
export function joinRoadChains(chains: readonly RoadJunctionChain[]): RoadJunctionChain[] {
  const entries = [...chains];
  const pairs = pairEnds(entries);
  const used = new Set<number>();
  /** A road and the ends of the chains it was made of. */
  interface Grown { entry: RoadJunctionChain; tips: [Tip, Tip]; closed: boolean }
  const flip = ({ entry, tips, closed }: Grown): Grown => ({ entry: flipped(entry), tips: [tips[1], tips[0]], closed });
  const grow = (seed: Grown): Grown => {
    const grown = { ...seed };
    for (;;) {
      const next = pairs.get(tipKey(grown.tips[1]));
      if (!next) return grown;
      if (used.has(next.index)) return { ...grown, closed: tipKey(next) === tipKey(grown.tips[0]) };
      used.add(next.index);
      const taken = entries[next.index]!;
      const other = next.end ? flipped(taken) : taken;
      const joint = grown.entry.chain.totalLength;
      grown.entry = {
        ...grown.entry, ends: [grown.entry.ends[0], other.ends[1]],
        chain: curvedJoint(appended(grown.entry.chain, other.chain), joint, grown.entry.module.section),
      };
      grown.tips = [grown.tips[0], { index: next.index, end: next.end ? 0 : 1 }];
    }
  };
  return entries.flatMap((entry, index) => {
    if (used.has(index)) return [];
    used.add(index);
    let grown = grow({ entry, tips: [{ index, end: 0 }, { index, end: 1 }], closed: false });
    if (!grown.closed && pairs.has(tipKey(grown.tips[0]))) grown = flip(grow(flip(grown)));
    if (!grown.closed) return [grown.entry];
    // A ring road comes back to its own start.
    const { chain } = grown.entry;
    return [{ ...grown.entry, chain: { ...chain, closed: true, points: chain.points.slice(0, -1) } }];
  });
}

interface SectionChange { readonly wide: number; readonly wideEnd: 0 | 1; readonly narrow: number; readonly narrowEnd: 0 | 1 }

/** Hands the first metres of a road to the wider one it continues; the two ends then meet nothing else. */
export function runWiderRoadsOn(entries: RoadJunctionChain[]): SectionChange[] {
  const changes: SectionChange[] = [];
  const tips = (): { index: number; end: 0 | 1; at: Vec3 }[] => entries.flatMap((entry, index) => (entry.chain.closed ? []
    : ([0, 1] as const).filter((end) => entry.ends[end] !== null).map((end) => ({ index, end, at: tipOf(entry, end) }))));
  const gap = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
  for (const one of tips()) {
    if (entries[one.index]!.ends[one.end] === null) continue;
    const all = tips();
    const node = all.filter(({ at }) => gap(at, one.at) < NODE_TOLERANCE);
    if (node.length !== 2 || node[0]!.index === node[1]!.index) continue;
    const width = ({ index }: Tip): number => entries[index]!.module.section.carriagewayWidth;
    // Of two carriageways of one width, the road with more beside it (a sidewalk) narrows to the other.
    const extent = ({ index }: Tip): number => entries[index]!.module.section.meshExtent[1] - entries[index]!.module.section.meshExtent[0];
    const wide = (width(node[0]!) - width(node[1]!) || extent(node[0]!) - extent(node[1]!)) >= 0 ? node[0]! : node[1]!;
    const main = entries[wide.index]!;
    // It runs on along the straightest of the roads there; one cut back from the node reaches it again.
    const turnOf = (tip: typeof one): number =>
      turnBetween(main, wide.end, entries[tip.index]!, tip.end) + (node.includes(tip) ? 0 : STRAIGHTER);
    const narrow = all.filter((tip) => tip.index !== wide.index && width(tip) <= width(wide)
      && (node.includes(tip) || gap(tip.at, one.at) < cutReach(entries[tip.index]!, tip.end)))
      .sort((a, b) => turnOf(a) - turnOf(b))[0]!;
    const other = node.includes(narrow) ? entries[narrow.index]! : extended(entries[narrow.index]!, narrow.end, one.at);
    if (main.chain.alignToTerrain !== other.chain.alignToTerrain) continue;
    const crowded = all.some((tip) => tip !== wide && tip !== narrow && gap(tip.at, one.at) < RUN_ON[1]);
    const taken = Math.min(RUN_ON[crowded ? 1 : 0], other.chain.totalLength / 2 - CHANGE_LENGTH / 2,
      // The narrower road's bridge keeps its own section: the change ends before it.
      roomToDeck(other.chain, narrow.end) - CHANGE_LENGTH);
    if (taken < 1) continue;
    const [head, tail] = splitChain((narrow.end ? flipped(other) : other).chain, taken);
    const before = (wide.end ? main : flipped(main)).chain;
    const grown = curvedJoint(appended(before, head), before.totalLength, main.module.section);
    const without = (ends: RoadJunctionChain["ends"], end: 0 | 1): RoadJunctionChain["ends"] => (end ? [ends[0], null] : [null, ends[1]]);
    entries[wide.index] = { ...main, chain: wide.end ? grown : reversed(grown), ends: without(main.ends, wide.end) };
    entries[narrow.index] = { ...other, chain: narrow.end ? reversed(tail) : tail, ends: without(other.ends, narrow.end) };
    changes.push({ wide: wide.index, wideEnd: wide.end, narrow: narrow.index, narrowEnd: narrow.end });
  }
  return changes;
}

/** Straight ground run on past a loose end that has a side road, so the mouth has a main road to open. */
const STUB = 6;

/** A road whose loose ends have side roads, with room for their mouths; `start` and `end` are what was added. */
export function stubbed(entry: RoadJunctionChain, others: readonly RoadJunctionChain[]): { entry: RoadJunctionChain; start: number; end: number } {
  const loose = (end: 0 | 1): boolean => {
    if (entry.chain.closed || entry.ends[end] === null) return false;
    const tip = flat(tipOf(entry, end));
    const path = pathSegmentLengths(end ? entry.chain.points.slice(-64) : entry.chain.points.slice(0, 64));
    const meets = others.some(({ chain, module }) => {
      const line = pathSegmentLengths(chain.closed ? [...chain.points, chain.points[0]!] : chain.points);
      const { gap, at } = nearest(line, tip);
      // Another road's end beside this one is its side road, not a road it meets.
      const atEnd = !chain.closed && (at < 0.5 || at > line.total - 0.5);
      return gap < (atEnd ? 0.5 : module.section.groundWidth / 2 + MEET_REACH);
    });
    const { tangent } = frameAt(path, end ? Infinity : 0);
    // The side road leaves across this one's direction; the other way round this is the side road.
    const across = (point: Vec2): boolean => Math.abs(dot(tangent, unit([point[0] - tip[0], point[1] - tip[1]]))) < 0.75;
    return !meets && others.some((other) => !other.chain.closed && ([0, 1] as const).some((side) => other.ends[side] !== null
      && distance(flat(tipOf(other, side)), tip) < 14 && across(flat(tipOf(other, side))) && nearest(path, flat(tipOf(other, side))).gap < entry.module.section.groundWidth / 2 + MEET_REACH));
  };
  const added = ([0, 1] as const).map((end) => (loose(end) ? STUB : 0)) as [number, number];
  let { chain } = entry;
  for (const end of [0, 1] as const) {
    if (!added[end]) continue;
    const forward = end ? chain : reversed(chain);
    const tip = forward.points.at(-1)!, { tangent } = frameAt(pathSegmentLengths(forward.points.slice(-32)), Infinity);
    const far: Vec3 = [tip[0] + tangent[0] * STUB, tip[1], tip[2] + tangent[1] * STUB];
    const grown: LandscapeSplineMeshChain = {
      ...forward, points: [...forward.points, far], totalLength: forward.totalLength + STUB,
      segments: [...forward.segments, { ...forward.segments.at(-1)!, points: [tip, far], distanceStart: forward.totalLength, distanceEnd: forward.totalLength + STUB }],
    };
    chain = end ? grown : reversed(grown);
  }
  return { entry: { ...entry, chain }, start: added[0], end: added[1] };
}

/** A ring road opened where no other road ends: a mouth cannot run over its seam. */
export function reseamed(chain: LandscapeSplineMeshChain, tips: readonly Vec3[]): LandscapeSplineMeshChain {
  if (!chain.closed || tips.length === 0) return chain;
  const room = chain.segments.map(({ points: [start] }) => Math.min(...tips.map((tip) => distance(flat(tip), flat(start!)))));
  const first = room.indexOf(Math.max(...room));
  if (first === 0) return chain;
  let total = 0;
  const segments = [...chain.segments.slice(first), ...chain.segments.slice(0, first)].map((segment) => {
    const distanceStart = total;
    total += segment.distanceEnd - segment.distanceStart;
    return { ...segment, distanceStart, distanceEnd: total };
  });
  const points = segments.flatMap((segment, i) => (i ? segment.points.slice(1) : segment.points));
  return { ...chain, segments, points: points.slice(0, -1) };
}
