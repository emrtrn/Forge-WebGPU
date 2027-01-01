import { sectionLanes, type RoadSection } from "../procgen/road/roadSection.ts";
import { roadDrainage, roadGap, type RoadDrainage } from "./roadDrainage.ts";

/** One kind of road section, shared by all points on it. Index 0 is "no road". */
export interface SnowUseProfile {
  readonly lanes: number;
  readonly laneWidth: number;
  /** Unbuilt centre strip, metres (a farm track's two wheel lines). */
  readonly centre: number;
  /** Half the width vehicles drive on: up to the edge lines, so neither a parking bay nor a paved shoulder; a footpath's half width. */
  readonly half: number;
  /** Sidewalks [inner, outer] from the centre per side, null without one. Left is -X. */
  readonly walks: readonly [readonly [number, number] | null, readonly [number, number] | null];
  readonly drainage?: RoadDrainage;
  readonly path: boolean;
  /** A threshold still in use during snowfall. */
  readonly door?: boolean;
}

export interface SnowUse {
  readonly profile: number;
  readonly across: number;
  readonly along: number;
  /** False on a junction's paved surface, where the main road supplies the coordinates. */
  readonly framed: boolean;
  readonly traffic: number;
  /** Regional capture only. Traffic already includes this camera fade. */
  readonly fade?: number;
  /** A bank gap continues over the kerb without straightening the walk. */
  readonly opening?: number;
  /** Share of churned snow at a junction, including the outline fade. On a sidewalk: how straight its trodden band runs. */
  readonly churn: number;
}

export type SnowUseHit = { -readonly [K in keyof SnowUse]: SnowUse[K] };
export const emptySnowUse = (): SnowUseHit => ({ profile: 0, across: 0, along: 0, framed: false, traffic: 0, churn: 0, opening: 0, fade: 1 });

export const ROAD_TRAFFIC = ["none", "low", "medium", "high"] as const;
export type RoadTraffic = typeof ROAD_TRAFFIC[number];
export const TRAFFIC_AMOUNT = { none: 0, low: .2, medium: .5, high: .9 } as const;
export const DEFAULT_TRAFFIC = { busy: TRAFFIC_AMOUNT.high, two: TRAFFIC_AMOUNT.medium, one: .25, tracks: TRAFFIC_AMOUNT.low, path: .4 } as const;
export const MAX_SNOW_PROFILES = 32;
export const WHEEL_OFFSET = .75;

export function defaultTraffic(section: RoadSection): number {
  const { markings } = section;
  if (roadGap(section) > 0) return DEFAULT_TRAFFIC.tracks;
  if ((markings && (markings.centre !== "none" || markings.edges)) || section.pieces.some(p => p.kind === "sidewalk")) return DEFAULT_TRAFFIC.busy;
  return sectionLanes(section) > 1 ? DEFAULT_TRAFFIC.two : DEFAULT_TRAFFIC.one;
}

export function snowUseProfile(section: RoadSection): SnowUseProfile {
  const walk = (side: number): readonly [number, number] | null => {
    const edges = section.pieces.filter(p => p.side === side && p.kind === "sidewalk").flatMap(p => p.points.map(pt => Math.abs(pt.x)));
    return edges.length ? [Math.min(...edges), Math.max(...edges)] : null;
  };
  const lanes = sectionLanes(section), { markings } = section;
  const half = section.carriagewayWidth / 2 - (markings?.edges ? markings.inset : 0);
  const drainage = roadDrainage(section);
  return { lanes, laneWidth: 2 * half / lanes, half, centre: roadGap(section),
    walks: [walk(-1), walk(1)], path: false, ...(drainage ? { drainage } : {}) };
}

export function wheelOffset(profile: SnowUseProfile): number {
  return profile.centre > 0 ? (profile.half + profile.centre / 2) / 2 : WHEEL_OFFSET;
}

/** Positions of the wheel pair for a lane, left to right from lane zero. Split tracks have just one pair. */
export function wheelLines(profile: SnowUseProfile, lane: number): readonly [number, number] {
  const offset = wheelOffset(profile);
  const mid = profile.centre > 0 ? 0 : (lane + .5) * profile.laneWidth - profile.half;
  return [mid - offset, mid + offset];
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
      if (q.path !== p.path || q.door !== p.door) continue;
      let d = Math.abs(p.half - q.half) + Math.abs(p.lanes - q.lanes) + Math.abs(p.centre - q.centre);
      if (!!p.drainage !== !!q.drainage) d += 2;
      for (let side = 0; side < 2; side++) {
        const a = p.walks[side], b = q.walks[side];
        d += a && b ? Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) : a || b ? 2 : 0;
        const u = p.drainage?.[side], v = q.drainage?.[side];
        if (u && v) for (const key of ["inner", "low", "kerb", "walk", "foot"] as const) d += Math.abs(u[key] - v[key]);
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
