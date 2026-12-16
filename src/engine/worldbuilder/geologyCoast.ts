import {
  COAST_SEGMENT_KINDS, MAX_COAST_SEGMENTS, type CoastSegment, type CoastSegmentKind, type GeologyCoastProfile, type TerrainGeologyCoast,
} from "../terrain/terrainGeologyCoast.ts";
import { bayWeight, createCoastSampler, rocky } from "../terrain/coastSampler.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import { geologyCharacter, type GeologyProfile } from "./geologyProfile.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { CLEARANCE_FADE, DEG, smoothstep } from "./geologyLandformMath.ts";
import { coastFrame, islandHeight, oceanLandDistance, type OceanContext } from "./island.ts";
import { fbm, geologyHash } from "./noise.ts";
import { briefToWorld, briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

export { createCoastSampler } from "../terrain/coastSampler.ts";

export const COAST_ROCK_REACH = 60;
const RIVER_MOUTH_CLEARANCE = 60;
const MIN_COVE_INDENT = 15;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Seed of a world's geology; later generator versions keep the candidates and landforms of version 2. */
export function geologySeed(brief: WorldBrief): number {
  return geologyHash(brief.seed, 0, 0, 0x544745 + Math.min(brief.geology!.generatorVersion, 2));
}

/** The shoreline the brief's geology gives its coast, or undefined when the coast keeps its plain line. */
export function planBriefCoast(brief: WorldBrief, terrain: BriefTerrain, profile: GeologyProfile): TerrainGeologyCoast | undefined {
  const selection = brief.geology;
  if (!selection || selection.generatorVersion < 5 || !brief.terrain.coast || !terrain.ocean) return undefined;
  const params = geologyCharacter(profile, selection.character);
  if (brief.terrainVersion !== 3 && (selection.density ?? params.density ?? 1) <= 0) return undefined;
  if (!params.coast) throw new Error(`geology generator ${selection.generatorVersion} requires coast in profile ${selection.profile}`);
  return planGeologyCoast(brief, terrain, params.coast);
}

export function planGeologyCoast(brief: WorldBrief, terrain: BriefTerrain, profile: GeologyCoastProfile): TerrainGeologyCoast {
  const { seaSide, center } = brief.terrain.coast!;
  const origin = briefToWorld(brief, center);
  const frame = coastFrame(brief.seed, seaSide, origin);
  const ocean = terrain.ocean!;
  const { min, max } = briefWorldBounds(brief);
  const a = frame.along(...min), b = frame.along(...max);
  const [start, end] = [Math.min(a, b), Math.max(a, b)];
  const { blend } = profile;
  const mouths = terrain.courses.filter(({ water }) => water.outlet === "ocean").map(({ points }) => frame.along(...points.at(-1)!));
  const protection = [
    ...brief.settlements.map(({ center: at, radius }) => ({ at, clearance: Math.max(90, (radius ?? 150) * 0.6 + 30) })),
    ...brief.landmarks.map(({ at }) => ({ at, clearance: 90 })),
    ...brief.roads.nodes.map(({ at }) => ({ at, clearance: 90 })),
  ].map(({ at, clearance }) => {
    const p = briefToWorld(brief, at);
    return { s: frame.along(...p), room: Math.max(0, oceanLandDistance(ocean, ...p) - clearance) };
  });
  const roll = (i: number, channel: number) => geologyHash(brief.seed, i, 0, 0x434f4153 + channel) / 2 ** 32;
  const length = (kind: CoastSegmentKind, i: number) => lerp(...profile.segments[kind], roll(i, 1));
  const segment = (kind: CoastSegmentKind, from: number, to: number): CoastSegment => {
    if (rocky(kind) && mouths.some((s) => s + RIVER_MOUTH_CLEARANCE + blend / 2 > from
      && s - RIVER_MOUTH_CLEARANCE - blend / 2 < to)) return { kind: "beach", from, to };
    if (kind !== "cove") return { kind, from, to };
    if (from < start + blend || to > end - blend) return { kind: "beach", from, to };
    let indent = profile.cove.indent;
    for (const { s, room } of protection) {
      const weight = bayWeight(s, from, to);
      if (weight > 0) indent = Math.min(indent, room / weight);
    }
    return indent >= MIN_COVE_INDENT ? { kind, from, to, indent, horn: profile.cove.horn } : { kind: "beach", from, to };
  };

  // First fit a complete run, then use the weighted profile to fill both gaps.
  const forward: CoastSegmentKind[] = ["cliff", "platform", "cove"];
  const reverse = [...forward].reverse();
  const orders = roll(0, 2) < 0.5 ? [forward, reverse] : [reverse, forward];
  const findRun = (): CoastSegment[] => {
    for (const useMinimum of [false, true]) {
      for (const kinds of orders) {
        const widths = kinds.map((kind, index) => useMinimum ? profile.segments[kind][0] : length(kind, -1 - index));
        const room = end - start - 2 * blend - widths.reduce((sum, width) => sum + width, 0);
        if (room < 0) continue;
        const steps = Math.ceil(room / 2);
        const first = Math.floor(roll(0, 3) * (steps + 1));
        for (let i = 0; i <= steps; i += 1) {
          let from = start + blend + room * ((i + first) % (steps + 1)) / Math.max(1, steps);
          const run = kinds.map((kind, index) => {
            const next = segment(kind, from, from + widths[index]!);
            from = next.to;
            return next;
          });
          if (run.every(({ kind }, index) => kind === kinds[index])) return run;
        }
      }
    }
    // Briefs with too little unprotected shore can still use the individual kinds that fit.
    return [];
  };
  const run = findRun();
  const weightedKind = (i: number, allowCove: boolean): CoastSegmentKind => {
    const kinds = allowCove ? COAST_SEGMENT_KINDS : COAST_SEGMENT_KINDS.filter((kind) => kind !== "cove");
    let target = roll(i, 4) * kinds.reduce((total, kind) => total + profile.weights[kind], 0);
    for (const kind of kinds) {
      target -= profile.weights[kind];
      if (target < 0) return kind;
    }
    return "beach";
  };
  const minimumSpan = Math.max(32, (end - start + 2 * blend) / (MAX_COAST_SEGMENTS - 5));
  let index = 1;
  const fill = (from: number, end: number, previous?: CoastSegment, next?: CoastSegment): CoastSegment[] => {
    const result: CoastSegment[] = [];
    while (from < end) {
      const kind = weightedKind(index, previous?.kind !== "cove");
      const wanted = from + Math.max(minimumSpan, length(kind, index));
      const to = wanted + minimumSpan > end ? end : wanted;
      const fitted = segment(kind === "cove" && to === end && next?.kind === "cove" ? "beach" : kind, from, to);
      result.push(fitted);
      index += 1;
      from = to;
      previous = fitted;
    }
    return result;
  };
  const first = run[0], last = run.at(-1);
  const segments = first && last
    ? [...fill(start - blend, first.from, undefined, first), ...run, ...fill(last.to, end + blend, last)]
    : fill(start - blend, end + blend);
  return { seaSide, origin, shoreSeed: brief.seed, segments, blend, cliff: { ...profile.cliff }, platform: { ...profile.platform } };
}

export function createCoastTerrain(
  brief: WorldBrief, base: OceanContext, coast: TerrainGeologyCoast, offset: readonly [number, number] | undefined,
  pads: readonly { source: DistanceSource; margin: number }[],
) {
  const sampler = createCoastSampler(brief.seed, coast, offset);
  const { cliff, platform } = coast;
  const platformRise = Math.tan(platform.tilt * DEG);
  // The crest holds its level until the legacy ramp climbs to it: fading back within the rock reach left a
  // landward dip behind every cliff (the ramp is ~4 m at 60 m, the crest ~12 m).
  const shore = brief.terrain.coast!;
  const uplift = Math.max(COAST_ROCK_REACH, 1.6 * shore.shoreWidth * (shore.beachWidth ?? 25) / 25);
  // The legacy ramp reads the moved distance. Its island-only headland shape is separate from the coast's paint mask.
  const legacyOcean = { ...base, distance: sampler.distance };
  const paintReach = Math.max(COAST_ROCK_REACH, (base.beachWidth ?? 25) * 32 / 25);
  const ocean: OceanContext = {
    ...legacyOcean,
    headlandWeight(x, z) {
      const s = sampler.at(sampler.frame.along(x, z));
      const d = sampler.frame.distance(x, z) - s.shift;
      return (s.cliff + s.platform) * smoothstep((d + 24) / 16) * smoothstep((paintReach + 4 - d) / 4);
    },
  };
  const ground = (x: number, z: number, relief: number): number => {
    const { cliff: cliffWeight, platform: platformWeight, shift } = sampler.at(sampler.frame.along(x, z));
    const d = sampler.frame.distance(x, z) - shift;
    const legacy = islandHeight(brief, legacyOcean, x, z, relief, d);
    const protect = (height: number) => {
      if (!pads.length) return height;
      const distance = pads.reduce((nearest, { source, margin }) => Math.min(nearest, sourceDistance(x, z, source) - margin), Infinity);
      if (distance >= CLEARANCE_FADE) return height;
      const original = shift || offset ? islandHeight(brief, base, x, z, relief) : legacy;
      return lerp(original, height, smoothstep(distance / CLEARANCE_FADE));
    };
    if ((!cliffWeight && !platformWeight) || d >= uplift || d <= -cliff.apron * 3) return shift ? protect(legacy) : legacy;
    const level = ocean.surfaceLevel;
    const toe = level + 0.4;
    const inland = (height: number, back: number) => {
      // Vary the back slope with the existing relief as it rejoins the inland terrain.
      const t = smoothstep((d - back) / (uplift - back));
      return Math.max(legacy, lerp(height + t * relief * 0.15, legacy, t));
    };
    const meetInland = (height: number, back: number) =>
      lerp(height, Math.max(height, legacy), smoothstep((d - back + 4) / 4));
    let result = legacy;
    if (cliffWeight) {
      const back = cliff.faceWidth + cliff.crestWidth;
      const foot = Math.min(legacy, level) - 2.1 * smoothstep((d + 3 * cliff.apron) / (2 * cliff.apron));
      const rock = d < 0 ? lerp(foot, toe, smoothstep((d + Math.min(2, cliff.apron)) / Math.min(2, cliff.apron)))
        : d < cliff.faceWidth ? toe + cliff.face * smoothstep(d / cliff.faceWidth)
        : d < back ? meetInland(toe + cliff.face + cliff.crest * smoothstep((d - cliff.faceWidth) / cliff.crestWidth), back)
        : inland(toe + cliff.face + cliff.crest, back);
      result += (rock - legacy) * cliffWeight;
    }
    if (platformWeight) {
      const noise = 0.2 * fbm(x / 13, z / 17, 2, brief.seed + 619);
      const shelf = level + platform.height + noise;
      const back = platform.width + platform.bluffWidth;
      const bluffBase = shelf + platformRise * platform.width;
      const rock = d < 0 ? lerp(legacy, shelf - platform.lip * smoothstep(-d / 3), smoothstep((d + 6) / 3))
        : d < platform.width ? shelf + platformRise * d
        : d < back ? meetInland(bluffBase + platform.bluff * smoothstep((d - platform.width) / platform.bluffWidth), back)
        : inland(bluffBase + platform.bluff, back);
      result += (rock - legacy) * platformWeight;
    }
    return protect(result);
  };
  return { ocean, ground, rockMask: sampler.rockMask };
}
