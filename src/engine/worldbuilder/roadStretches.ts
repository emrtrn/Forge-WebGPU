/**
 * Stretches of a generated road that take another section (roads plan PRI.7e, PRI.8f): whole spline segments, none
 * too short to be worth two changes, none at a bridge. Pure, deterministic.
 */
import type { TerrainSpline } from "../terrain/terrainTypes.ts";

/** A stretch of either section shorter than this is not worth two changes, metres. */
const MIN_STRETCH = 30;
/** The road keeps its section this far either side of a bridge: its deck is that wide, metres. */
const BRIDGE_ROOM = 14;

export interface RoadChain {
  /** Distance of each point along the road, metres. */
  readonly at: readonly number[];
  /** Per segment, whether it may change its section. */
  readonly free: readonly boolean[];
}

/** A road as one chain in order, as generated roads are; null for anything else, which keeps its section. */
export function roadChain({ points, segments }: TerrainSpline): RoadChain | null {
  if (segments.length !== points.length - 1 || segments.some(({ startPointId, endPointId }, i) => startPointId !== points[i]!.id || endPointId !== points[i + 1]!.id)) return null;
  const at = [0];
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1]!.position, points[i]!.position];
    at.push(at[i - 1]! + Math.hypot(b[0] - a[0], b[2] - a[2]));
  }
  const bridges = segments.flatMap((segment, i) => (segment.mesh?.enabled && !segment.deck ? [] : [[at[i]! - BRIDGE_ROOM, at[i + 1]! + BRIDGE_ROOM] as const]));
  return { at, free: segments.map((_, i) => !bridges.some(([from, to]) => at[i]! < to && at[i + 1]! > from)) };
}

/** Turns the runs of `value` in `flags` that are too short into the other, unless `keep` says otherwise. */
export function settleStretches({ at, free }: RoadChain, flags: boolean[], value: boolean, keep: (from: number, to: number) => boolean = () => false): void {
  for (let i = 0; i < flags.length; i += 1) {
    if (flags[i] !== value) continue;
    let end = i;
    while (end + 1 < flags.length && flags[end + 1] === value) end += 1;
    if (!keep(i, end) && at[end + 1]! - at[i]! < MIN_STRETCH) for (let k = i; k <= end; k += 1) flags[k] = !value && free[k]!;
    i = end;
  }
}
