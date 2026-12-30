import { TRAFFIC_AMOUNT, type SnowUse, type SnowUseProfile } from "../terrain/snowUse.ts";
import { ROAD_SNOW_FULL_LIFT_DEPTH } from "./snowSurface.ts";
import { ploughedSnow } from "./snowPlough.ts";
import { smoothstep } from "./surfaceResponse.ts";
import { sampleSnowTracks, type SnowTrackMap, type SnowTracks } from "./snowTrackMap.ts";
import { SNOW_WALK, walkBand, walkFrame } from "./snowWalk.ts";

/** Shared with terrainSnowUse.ts. Distances in metres, colours linear, other coefficients unitless. */
export const SNOW_TRAFFIC = {
  packed: ROAD_SNOW_FULL_LIFT_DEPTH, edge: .8, narrowHalf: 2, narrowShare: .2, centreEdge: .15,
  ridgeMax: .04,
  freshShift: .55, freshBand: .45, buried: .9,
  thawFrom: 1.02, thawTo: .74, thawBand: .14, bareDepth: .02,
  // Pixel relief in metres, fade distances in metres, dirt multiplier in linear RGB.
  fineHeight: .009, fineFade: [14, 34], fineLight: .32, trackDirt: [1.07, .94, .81],
  // snow-tracks.png: metres it covers across and along a wheel line, and of trampled snow. How much its light lines dry a groove.
  tyreSize: [.6, 1.4], crumbSize: 1.5, tyreDry: .3,
  slushTint: [.56, .52, .47], wetColor: [.13, .104, .082], wetLight: .8, wetNoise: .4,
  slushRoughness: .6, wetRoughness: .35,
  // Baked tracks. Traffic range for general compaction, peak fraction and grain modulation.
  blanket: [.1, 1, .83], blanketVariation: .2,
  // Fractions of the remaining loose snow displaced at zero and full traffic.
  rutStrength: [.61, 1], lightStrength: [.24, .79], fullRut: .88,
  // Exposed asphalt needs both repeated passes and a deep groove. Grain breaks up the water film.
  wetTraffic: [.24, .88], wetGrain: .65, wetGroove: [.55, .98],
  slushTraffic: [.08, .68], slushGroove: [.02, .55], slushBetween: .19,
} as const;

export interface SnowWear { amount: number; fresh: number; thaw: number }

export function snowWear(state: { freshSnow?: number; snowThaw?: number }, settings: { snowTraffic?: number },
  out: SnowWear = { amount: 0, fresh: 0, thaw: 0 }): SnowWear {
  out.amount = settings.snowTraffic ?? 0;
  out.fresh = out.amount ? state.freshSnow ?? 0 : 0;
  out.thaw = out.amount ? state.snowThaw ?? 0 : 0;
  return out;
}

export interface WornSnow { depth: number; pressed: number }
export interface TrackSnow extends WornSnow { wet: number; slush: number; bare: number }
/** Load-bearing snow under a tyre. Foot traffic changes height only. */
export interface WheelSnow { depth: number; packing: number }

const c = SNOW_TRAFFIC;
const frame = { u: 0, half: 0, at: 0, calm: 0, bank: 0 };

export function freshCover(t: number, fresh: number): number {
  const start = c.freshShift * t;
  return smoothstep(start, start + c.freshBand, fresh);
}

export function bareShare(press: number, thaw: number): number {
  const start = c.thawFrom + (c.thawTo - c.thawFrom) * thaw;
  return thaw > 0 ? smoothstep(start, start + c.thawBand, press) : 0;
}

function finish(out: TrackSnow, depth: number, excess: number, ridge: number, thaw: number, pressure: number) {
  const worn = Math.max(Math.min(c.packed, depth), depth - excess * out.pressed + ridge);
  out.bare = bareShare(out.pressed / pressure, thaw);
  out.depth = worn * (1 - out.bare) + Math.min(worn, c.bareDepth) * out.bare;
  return out;
}

/** How deep a wheel line is pressed at this traffic, as a share of the loose snow. */
export const rutStrength = (t: number) => c.rutStrength[0] + (c.rutStrength[1] - c.rutStrength[0]) * Math.min(1, t / c.fullRut);
export const lightStrength = (t: number) => c.lightStrength[0] + (c.lightStrength[1] - c.lightStrength[0]) * t;

/** CPU counterpart for the baked map: the depth of the drawn vertices. Secondary tracks and grain are finer than
 * the 25 cm grid and would only make it bumpy, so like the fine relief they show in pixel shading alone. */
export function wornSnowTracks(depth: number, use: SnowUse, profile: SnowUseProfile | undefined,
  tracks: SnowTracks, wear: SnowWear, out: TrackSnow, wheel?: WheelSnow): TrackSnow {
  const { amount, fresh, thaw } = wear;
  if (wheel) wheel.packing = 0;
  out.depth = depth;
  out.pressed = out.wet = out.slush = out.bare = 0;
  if (depth <= 0 || (!wheel && depth <= c.packed && !thaw) || amount <= 0 || !use.profile || !profile || use.traffic <= 0) return out;
  out.depth = depth = ploughedSnow(depth, use, profile, wear, frame);
  const t = Math.min(1, use.traffic * amount);
  const excess = Math.max(0, depth - c.packed);
  const a = Math.abs(use.across), gap = profile.centre / 2;
  if (profile.path || (use.framed && (profile.walks[use.across < 0 ? 0 : 1]?.[0] ?? Infinity) <= a)) {
    if (walkFrame(use, profile, frame)) {
      walkBand(frame.u, frame.half, frame.at, t, profile.path, frame.calm, out);
      out.pressed *= 1 - frame.bank;
      out.slush *= 1 - frame.bank;
      // Lanes, sidewalks and the walks from doors stay open.
      if (profile.path && !profile.door) {
        const cover = freshCover(t, fresh);
        out.pressed *= 1 - c.buried * cover;
        out.slush *= 1 - cover;
      }
      return finish(out, depth, excess, 0, thaw, SNOW_WALK.pressure[1]);
    }
    return out;
  }
  if (use.framed && a < gap) return out;
  const edge = profile.half < c.narrowHalf ? Math.min(c.edge, profile.half * c.narrowShare) : c.edge;
  const lane = use.framed ? (1 - smoothstep(profile.half - edge, profile.half, a))
    * (gap ? smoothstep(gap, gap + c.centreEdge, a) : 1) : 0;
  // Where the lanes fade into an opening both are partial: together they leave no loose band.
  const inside = (lane + use.churn * (1 - lane)) * (1 - frame.bank);
  if (!inside) return out;
  const between = c.blanket[2] * smoothstep(c.blanket[0], c.blanket[1], t);
  const rut = tracks.rut * rutStrength(t);
  // Repeated passes firm the whole lane, including the space between grooves.
  // On quiet roads the tyre needs to follow a groove.
  if (wheel) {
    const lanePack = smoothstep(0, TRAFFIC_AMOUNT.medium, t);
    const groovePack = smoothstep(0, TRAFFIC_AMOUNT.low, t) * smoothstep(0, .65, rut);
    if (!frame.bank) wheel.packing = inside * Math.max(lanePack, groovePack);
    // A thin film still rolls like packed snow even when too shallow to cut a groove.
    if (depth <= c.packed && !thaw) return out;
  }
  out.pressed = inside * (between + (1 - between) * Math.max(0, rut));
  const ridge = Math.min(c.ridgeMax, Math.max(0, -rut) * excess) * inside;
  out.wet = inside * smoothstep(...c.wetGroove, tracks.rut)
    * smoothstep(...c.wetTraffic, t + (tracks.grain - .5) * c.wetGrain);
  out.slush = (inside - out.wet) * smoothstep(...c.slushTraffic, t)
    * (c.slushBetween * between + (1 - c.slushBetween * between) * smoothstep(...c.slushGroove, Math.max(tracks.rut, tracks.light)));
  return finish(out, depth, excess, ridge, thaw, 1);
}

/** Per-reader scratch, reused for every wheel or vertex. An unpublished map is untouched snow. */
export function snowTrackReader() {
  const tracks = { rut: 0, light: 0, grain: .5, side: 0 };
  const out = { depth: 0, pressed: 0, wet: 0, slush: 0, bare: 0 };
  return (map: SnowTrackMap | null | undefined, depth: number, use: SnowUse, profile: SnowUseProfile | undefined,
    x: number, z: number, wear: SnowWear, wheel?: WheelSnow) => {
    if (!map || !wear.amount || depth <= 0 || (!wheel && depth <= c.packed && !wear.thaw) || !use.traffic) {
      if (wheel) wheel.packing = 0;
      return depth;
    }
    sampleSnowTracks(map, use, profile, x, z, tracks);
    return wornSnowTracks(depth, use, profile, tracks, wear, out, wheel).depth;
  };
}
