import type { RoadSection } from "../procgen/road/roadSection.ts";

/** One kind of road section, shared by all points on it. Index 0 is "no road". */
export interface SnowUseProfile {
  readonly lanes: number;
  readonly laneWidth: number;
  /** Unbuilt centre strip, metres (a farm track's two wheel lines). */
  readonly centre: number;
  /** Half the carriageway; a footpath's half width. */
  readonly half: number;
  /** Sidewalks [inner, outer] from the centre per side, null without one. Left is -X. */
  readonly walks: readonly [readonly [number, number] | null, readonly [number, number] | null];
  readonly path: boolean;
}

export interface SnowUse {
  readonly profile: number;
  readonly across: number;
  readonly along: number;
  /** False on a junction's paved surface, where the main road supplies the coordinates. */
  readonly framed: boolean;
  readonly traffic: number;
}

export type SnowUseHit = { -readonly [K in keyof SnowUse]: SnowUse[K] };
export const emptySnowUse = (): SnowUseHit => ({ profile: 0, across: 0, along: 0, framed: false, traffic: 0 });
export const DEFAULT_TRAFFIC = { busy: .9, two: .5, one: .25, tracks: .2, path: .4 } as const;
export const MAX_SNOW_PROFILES = 32;
export const WHEEL_OFFSET = .75;

// Old forgeGenerated sections store the total width but no lane divisions.
// Their carriageway pieces do retain the exact gap (tracks include edge clearance).
const laneCount = (s: RoadSection) => s.lanes ?? (s.carriagewayWidth < 4 ? 1 : 2);
const gap = (s: RoadSection) => 2 * (s.pieces.find(p => p.kind === "carriageway" && p.side === 1)?.points[0]?.x ?? 0);

export function defaultTraffic(section: RoadSection): number {
  const { markings } = section;
  if (gap(section) > 0) return DEFAULT_TRAFFIC.tracks;
  if ((markings && (markings.centre !== "none" || markings.edges)) || section.pieces.some(p => p.kind === "sidewalk")) return DEFAULT_TRAFFIC.busy;
  return laneCount(section) > 1 ? DEFAULT_TRAFFIC.two : DEFAULT_TRAFFIC.one;
}

export function snowUseProfile(section: RoadSection): SnowUseProfile {
  const walk = (side: number): readonly [number, number] | null => {
    const edges = section.pieces.filter(p => p.side === side && p.kind === "sidewalk").flatMap(p => p.points.map(pt => Math.abs(pt.x)));
    return edges.length ? [Math.min(...edges), Math.max(...edges)] : null;
  };
  const lanes = laneCount(section);
  return { lanes, laneWidth: section.carriagewayWidth / lanes, half: section.carriagewayWidth / 2,
    centre: gap(section), walks: [walk(-1), walk(1)], path: false };
}

/** Positions of the wheel pair for a lane, left to right from lane zero. Split tracks have just one pair. */
export function wheelLines(profile: SnowUseProfile, lane: number): readonly [number, number] {
  if (profile.centre > 0) {
    const offset = (profile.half + profile.centre / 2) / 2;
    return [-offset, offset];
  }
  const mid = (lane + .5) * profile.laneWidth - profile.half;
  return [mid - WHEEL_OFFSET, mid + WHEEL_OFFSET];
}

export function pathProfile(width: number): SnowUseProfile {
  return { lanes: 0, laneWidth: 0, centre: 0, half: width / 2, walks: [null, null], path: true };
}

let warned = false;

/** Road indices stay stable when the terrain appends its footpaths. Zero needs no uniform slot. */
export class SnowUseProfiles {
  readonly entries: SnowUseProfile[];
  private readonly limit: number;
  constructor(seed: readonly SnowUseProfile[] = [], limit = MAX_SNOW_PROFILES) {
    this.entries = seed.length ? [...seed] : [{ ...pathProfile(0), path: false }];
    this.limit = limit;
  }

  add(p: SnowUseProfile): number {
    let best = 0, distance = Infinity;
    for (let i = 1; i < this.entries.length; i++) {
      const q = this.entries[i]!;
      if (q.path !== p.path) continue;
      let d = Math.abs(p.half - q.half) + Math.abs(p.lanes - q.lanes) + Math.abs(p.centre - q.centre);
      for (let side = 0; side < 2; side++) {
        const a = p.walks[side], b = q.walks[side];
        d += a && b ? Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) : a || b ? 2 : 0;
      }
      if (!d) return i;
      if (d < distance) { best = i; distance = d; }
    }
    if (this.entries.length <= this.limit) return this.entries.push(p) - 1;
    if (!warned) {
      warned = true;
      console.warn("Snow traffic profile limit reached. Using the closest section of the same kind.");
    }
    return best;
  }
}
