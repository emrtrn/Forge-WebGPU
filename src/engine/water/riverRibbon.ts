// Pure ribbon geometry ported from Forge WebGL engine/render-three/riverWater.ts @ forge-webgl-final.
import type { Vec3 } from "../../core/index.ts";
import { splineToPolyline, type ForgeLandscapeSpline, type LandscapeSplinePolylineSample } from "../terrain/landscape.ts";
import { RIVER_FALL_RUNOUT, riverFallSegments, shapeRiverFalls, type RiverFallShape } from "./riverFalls.ts";
import type { RiverFall } from "./riverFallSpray.ts";
import { riverFlowMultipliers, riverTravel } from "./riverFlow.ts";
import type { RiverSurfaceData } from "./riverSurface.ts";

export interface RiverSegmentProfile {
  readonly splineSegmentRef: string;
  readonly flowSpeedMultiplier?: number;
  readonly rapidness?: number;
}

export interface RiverWaterRibbonData {
  bedDepths: number[];
  positions: number[];
  uvs: number[];
  flowDirections: number[];
  shoreDistances: number[];
  waterDepths: number[];
  rapidness: number[];
  /** Build-time downstream whitewater trail (rapidness carried with decay). */
  foamMasks: number[];
  /** Signed metres from the centreline, for flow-aligned foam sampling. */
  lateralOffsets: number[];
  flowSpeedMultipliers: number[];
  /** How far the current has come, in metres of a reach at the authored speed (riverTravel). */
  travel: number[];
  indices: number[];
  falls: RiverFall[];
  /** Weight, lateral metres, age in seconds and normalized distance from the centre. */
  fall: number[];
  plunge: number[];
  /** Half-open row range of the ocean inlet, including its shared upstream row. */
  inletRows?: readonly [number, number];
  surface: RiverSurfaceData;
}

export interface BuildRiverWaterRibbonOptions {
  /** Height at the first authored point; the ribbon follows spline Y from there. */
  surfaceLevel: number;
  widthScale: number;
  /** Maximum centreline spacing in world units. */
  sampleSpacing?: number;
  /** World units represented by one U repeat of the normal texture. */
  normalTileLength?: number;
  /** Optional Landscape data used to bake shallow/deep water into the ribbon. */
  /** Exact bed height in ribbon-local coordinates; null clips real terrain holes. */
  heightAt?: (x: number, z: number) => number | null;
  /** Per-segment flow/rapid overrides keyed by the Landscape spline segment id. */
  segmentProfiles?: readonly RiverSegmentProfile[];
  /** Scale flow by the wetted cross-section along each chain. */
  localFlow?: boolean;
  falls?: { readonly width: number };
  /** The last segment is an ocean inlet: the ocean is cut to its authored width, so it is never widened. */
  inlet?: boolean;
}

interface RiverPolylineSample extends LandscapeSplinePolylineSample {
  segmentId: string;
}

interface RiverSample extends RiverPolylineSample {
  distance: number;
  fallAge?: number;
  sheet?: RiverFallShape;
  spans?: { left: number; right: number };
  /** Just below a fall: the terrain's ramp can end past the foot, and the water runs over it this far from the centre. */
  runout?: { left: number; right: number };
  plunge?: number;
}

const EPSILON = 1e-5;
/** Below a fall the ground is read this far to either side of a vertex as well: the ramp has edges between two of them. */
const RUNOUT_PROBES = [0.6, -0.6] as const;
/** Water that is still over its bed at the authored width runs on to a bank this far out, metres. */
export const RIVER_BANK_REACH = 6;
const BANK_STEP = 0.25;
const DRY_RISE = 0.25;
const DEFAULT_SAMPLE_SPACING = 1.25;
const DEFAULT_NORMAL_TILE_LENGTH = 3;
const MAX_RIVER_VERTICES = 1_048_576;
/** Metres over which rapid whitewater thins out downstream. */
export const RIVER_FOAM_TRAIL_LENGTH = 25;

/** Rapidness carried downstream with exponential decay: whitewater below a
 * rapid thins into trailing streaks. One pass per chain at build time; each
 * chain (including independent branches) starts without inherited foam. */
export function riverFoamTrail(distances: readonly number[], rapidness: readonly number[], length = RIVER_FOAM_TRAIL_LENGTH): number[] {
  const trail: number[] = [];
  for (let i = 0; i < rapidness.length; i += 1) {
    const carried = i > 0 ? trail[i - 1]! * Math.exp(-Math.max(0, distances[i]! - distances[i - 1]!) / Math.max(length, EPSILON)) : 0;
    trail.push(Math.max(rapidness[i]!, carried));
  }
  return trail;
}

/**
 * Resolves the common directed Landscape-spline case into continuous chains.
 * Branches become independent strips in the same geometry until the dedicated
 * junction/flow-map phase supplies a junction patch.
 */
function riverChains(spline: ForgeLandscapeSpline, sampleSpacing: number, fallSegments: ReadonlySet<string>) {
  const piecesBySegment = new Map<string, RiverPolylineSample[]>();
  for (const sub of splineToPolyline(spline, 24)) {
    const pieces = piecesBySegment.get(sub.segment.id) ?? [];
    if (pieces.length === 0) pieces.push({ ...sub.start, segmentId: sub.segment.id });
    const dx = sub.end.position[0] - sub.start.position[0];
    const dy = sub.end.position[1] - sub.start.position[1];
    const dz = sub.end.position[2] - sub.start.position[2];
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / sampleSpacing));
    if (pieces.length + steps > MAX_RIVER_VERTICES) throw new Error("River Water exceeds the ribbon vertex budget");
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      pieces.push({
        position: [sub.start.position[0] + dx * t, sub.start.position[1] + dy * t, sub.start.position[2] + dz * t],
        width: sub.start.width + (sub.end.width - sub.start.width) * t,
        falloff: sub.start.falloff + (sub.end.falloff - sub.start.falloff) * t,
        segmentId: sub.segment.id,
      });
    }
    piecesBySegment.set(sub.segment.id, pieces);
  }

  const outgoing = new Map<string, typeof spline.segments>();
  const incoming = new Set<string>();
  for (const segment of spline.segments) {
    const list = outgoing.get(segment.startPointId) ?? [];
    list.push(segment);
    outgoing.set(segment.startPointId, list);
    incoming.add(segment.endPointId);
  }
  const starts = spline.segments.filter((segment) => !incoming.has(segment.startPointId));
  const pending = [...starts, ...spline.segments];
  const used = new Set<string>();
  const chains: { samples: RiverSample[]; falls: RiverFallShape[] }[] = [];
  for (const seed of pending) {
    if (used.has(seed.id)) continue;
    const samples: RiverPolylineSample[] = [];
    let segment: typeof spline.segments[number] | undefined = seed;
    while (segment && !used.has(segment.id)) {
      used.add(segment.id);
      const piece = piecesBySegment.get(segment.id) ?? [];
      samples.push(...(samples.length === 0 ? piece : piece.slice(1)));
      segment = (outgoing.get(segment.endPointId) ?? []).find((next) => !used.has(next.id));
    }
    if (samples.length < 2) continue;
    const shaped = shapeRiverFalls(samples, fallSegments);
    let distance = 0;
    const rows = shaped.samples.map((sample, index) => {
      if (index > 0) {
        const previous = shaped.samples[index - 1]!.position;
        distance += Math.hypot(sample.position[0] - previous[0], sample.position[1] - previous[1], sample.position[2] - previous[2]);
      }
      return { ...sample, distance };
    });
    chains.push({ samples: rows, falls: shaped.falls });
  }
  return chains;
}

function rowFlow(chain: RiverSample[], index: number) {
  const previous = chain[Math.max(0, index - 1)]!.position;
  const next = chain[Math.min(chain.length - 1, index + 1)]!.position;
  let dx = next[0] - previous[0];
  let dz = next[2] - previous[2];
  const sheet = chain[index]!.sheet;
  if (dx === 0 && dz === 0 && sheet) {
    // A vertical sheet still needs a horizontal axis for its width.
    const a = chain[Math.max(0, sheet.row - 1)]!.position;
    const b = chain[Math.min(chain.length - 1, sheet.foot + 1)]!.position;
    dx = b[0] - a[0];
    dz = b[2] - a[2];
    if (dx === 0 && dz === 0) dz = 1;
  }
  const length = Math.hypot(dx, dz) || 1;
  return { flowX: dx / length, flowZ: dz / length, length };
}

/** Half widths of one row. A side without a bank in reach keeps the authored width. */
function bankSpans(chain: RiverSample[], index: number, options: BuildRiverWaterRibbonOptions, referenceHeight: number) {
  const sample = chain[index]!;
  const full = sample.width * options.widthScale;
  const { heightAt } = options;
  if (!heightAt) return { left: full, right: full };
  const { flowX, flowZ } = rowFlow(chain, index);
  const [x, y, z] = sample.position;
  const surface = options.surfaceLevel + (y - referenceHeight);
  const reach = (side: number) => {
    for (let out = 0; out <= RIVER_BANK_REACH; out += BANK_STEP) {
      const offset = side * (full + out);
      const ground = heightAt(x - flowZ * offset, z + flowX * offset);
      if (ground === null) break;
      if (ground >= surface) return full + out;
    }
    return full;
  };
  return { left: reach(-1), right: reach(1) };
}

function sheetSpans(
  chain: RiverSample[], row: number, options: BuildRiverWaterRibbonOptions, referenceHeight: number,
) {
  const lip = chain[row]!;
  const full = lip.width * options.widthScale;
  const { heightAt } = options;
  let left = Infinity, right = Infinity;
  for (let i = row - 1; heightAt && i >= 0; i--) {
    const sample = chain[i]!;
    const distance = lip.distance - sample.distance;
    if (distance > 10) break;
    if (distance < 1.5 || sample.sheet) continue;
    const { flowX, flowZ } = rowFlow(chain, i);
    const [x, y, z] = sample.position;
    const surface = options.surfaceLevel + (y - referenceHeight);
    const span = (side: number) => {
      let wet = 0;
      for (let offset = 0; offset <= sample.width * options.widthScale; offset += 0.25) {
        const ground = heightAt(x - flowZ * side * offset, z + flowX * side * offset);
        if (ground === null || ground >= surface) break;
        wet = offset;
      }
      return wet < 0.5 ? Infinity : wet;
    };
    left = Math.min(left, span(-1));
    right = Math.min(right, span(1));
  }
  const scaled = (span: number) =>
    Math.min(full, Math.max(0.5, (Number.isFinite(span) ? span : full / 2) * options.falls!.width));
  return { left: scaled(left), right: scaled(right) };
}

function applyFalls(
  chain: RiverSample[], falls: RiverFallShape[], options: BuildRiverWaterRibbonOptions, referenceHeight: number,
  banks: readonly { left: number; right: number }[],
) {
  for (const [index, fall] of falls.entries()) {
    const { row, foot, height } = fall;
    const spans = sheetSpans(chain, row, options, referenceHeight);
    for (let i = row; i <= foot; i++) {
      chain[i]!.sheet = fall;
      chain[i]!.spans = spans;
    }
    for (let i = row - 1; i >= 0; i--) {
      const sample = chain[i]!;
      const distance = chain[row]!.distance - sample.distance;
      if (distance >= 4 || sample.sheet) break;
      const t = Math.max(0, (distance - 1) / 3);
      const blend = t * t * (3 - 2 * t);
      const bank = banks[i]!;
      sample.spans = {
        left: spans.left + (bank.left - spans.left) * blend,
        right: spans.right + (bank.right - spans.right) * blend,
      };
    }
    const end = falls[index + 1]?.row ?? chain.length;
    for (let i = foot; i < end; i++) {
      const sample = chain[i]!;
      const past = sample.distance - chain[foot]!.distance;
      if (past < RIVER_FALL_RUNOUT) {
        sample.runout = spans;
        const t = past / RIVER_FALL_RUNOUT, blend = t * t * (3 - 2 * t), bank = banks[i]!;
        if (i > foot) sample.spans = { left: spans.left + (bank.left - spans.left) * blend, right: spans.right + (bank.right - spans.right) * blend };
      }
      const plunge = Math.exp(-past / (1.5 + 0.35 * height));
      if (plunge < 0.01) break;
      sample.plunge = plunge;
    }
  }
}

function wettedArea(depths: number[], offsets: number[], valid: boolean[], start: number, width: number): number {
  // Every arm between dry bars and islands carries its share.
  let area = 0;
  for (let i = start; i + 1 < start + width; i++) {
    if (!valid[i] || !valid[i + 1]) continue;
    const a = depths[i]!, b = depths[i + 1]!, wet = Math.max(a, b), other = Math.min(a, b);
    if (wet <= 0) continue;
    const span = Math.abs(offsets[i + 1]! - offsets[i]!);
    // Integrate only up to the interpolated shore. Holes have no shore sample.
    area += other <= 0 ? span * (wet / (wet - other)) * wet / 2 : span * (wet + other) / 2;
  }
  return area;
}

/**
 * Low ground behind a bank lies under the river's level too, but no water gets there: vertices whose water runs out of
 * the ribbon's side and never joins the river's middle.
 */
function strayWater(depths: readonly number[], valid: readonly boolean[], start: number, rows: number, width: number): Set<number> {
  const stray = new Set<number>(), seen = new Set<number>();
  const middle = (width - 1) / 4;
  for (let row = 0; row < rows; row++) for (const side of [0, width - 1]) {
    const seed = row * width + side;
    if (seen.has(seed) || !valid[start + seed] || !(depths[start + seed]! > 0)) continue;
    const arm = [seed];
    let river = false;
    seen.add(seed);
    for (const at of arm) {
      const lateral = at % width, r = (at - lateral) / width;
      if (lateral >= middle && lateral <= width - 1 - middle) river = true;
      // The edges of the triangles, their diagonal included.
      for (const [dr, dl] of [[0, -1], [0, 1], [-1, 0], [1, 0], [1, -1], [-1, 1]] as const) {
        const next = at + dr * width + dl;
        if (r + dr < 0 || r + dr >= rows || lateral + dl < 0 || lateral + dl >= width || seen.has(next)) continue;
        if (!valid[start + next] || !(depths[start + next]! > 0)) continue;
        seen.add(next);
        arm.push(next);
      }
    }
    if (!river) for (const at of arm) stray.add(start + at);
  }
  return stray;
}

/** Builds a spline ribbon with arc-length UVs and per-vertex flow data. */
export function buildRiverWaterRibbon(
  spline: ForgeLandscapeSpline,
  options: BuildRiverWaterRibbonOptions,
): RiverWaterRibbonData {
  const bedDepths: number[] = [];
  const positions: number[] = [];
  const uvs: number[] = [];
  const flowDirections: number[] = [];
  const shoreDistances: number[] = [];
  const waterDepths: number[] = [];
  const rapidness: number[] = [];
  const foamMasks: number[] = [];
  const lateralOffsets: number[] = [];
  const flowSpeedMultipliers: number[] = [];
  const travel: number[] = [];
  const indices: number[] = [];
  const valid: boolean[] = [];
  // Strip Foam has been retired. Keep the legacy data loadable, but do not
  // allocate mask resolution or render it into newly built river ribbons.
  const sampleSpacing = Math.max(options.heightAt ? 0.001 : 0.25, options.sampleSpacing ?? DEFAULT_SAMPLE_SPACING);
  const width = options.heightAt ? Math.max(5, Math.ceil(spline.points.reduce((max, point) => Math.max(max, point.width), 0)
    * options.widthScale * 2 / sampleSpacing) + 1) : 5;
  const tileLength = Math.max(EPSILON, options.normalTileLength ?? DEFAULT_NORMAL_TILE_LENGTH);
  const profiles = new Map((options.segmentProfiles ?? []).map((profile) => [profile.splineSegmentRef, profile]));
  const referenceHeight = spline.points[0]?.position[1] ?? 0;
  const chains = riverChains(spline, sampleSpacing, options.falls ? riverFallSegments(spline) : new Set<string>());
  const hasFalls = chains.some(chain => chain.falls.length > 0);
  const falls: RiverWaterRibbonData["falls"] = [];
  const fall: number[] = [];
  const plunge: number[] = [];
  const surfacePositions = hasFalls ? [] : positions;
  const surfaceDepths = hasFalls ? [] : bedDepths;
  const localPosition = ({ position: [x, y, z] }: RiverSample): Vec3 => [x, options.surfaceLevel + (y - referenceHeight), z];
  const lastSegment = spline.segments.at(-1)?.id;
  let inletRows: readonly [number, number] | undefined;
  let vertexBase = 0;
  for (const { samples: chain, falls: shapes } of chains) {
    if (options.inlet) {
      const first = chain.findIndex(sample => sample.segmentId === lastSegment);
      if (first >= 0) {
        let end = first + 1;
        while (end < chain.length && chain[end]!.segmentId === lastSegment) end++;
        inletRows = [vertexBase / width + Math.max(0, first - 1), vertexBase / width + end];
      }
    }
    if (positions.length / 3 + chain.length * width > MAX_RIVER_VERTICES) throw new Error("River Water exceeds the ribbon vertex budget");
    const banks = chain.map((sample, index) => {
      if (options.inlet && sample.segmentId === lastSegment) {
        const full = sample.width * options.widthScale;
        return { left: full, right: full };
      }
      return bankSpans(chain, index, options, referenceHeight);
    });
    for (const [index, sample] of chain.entries()) sample.spans = banks[index]!;
    applyFalls(chain, shapes, options, referenceHeight, banks);
    for (const { row, foot, height, seconds, initialDrop } of shapes) {
      falls.push({ height, lip: localPosition(chain[row]!), foot: localPosition(chain[foot]!), ...chain[row]!.spans!, seconds, initialDrop });
    }
    const chainRapidness: number[] = [];
    for (let index = 0; index < chain.length; index += 1) {
      const sample = chain[index]!;
      const { sheet, spans, runout, fallAge = 0 } = sample;
      const interior = sheet && index > sheet.row && index < sheet.foot;
      const weight = sheet ? Math.min(1, 4 * fallAge / sheet.seconds) : 0;
      const previous = chain[Math.max(0, index - 1)]!;
      const next = chain[Math.min(chain.length - 1, index + 1)]!;
      const { flowX, flowZ, length } = rowFlow(chain, index);
      const previousDx = sample.position[0] - previous.position[0];
      const previousDz = sample.position[2] - previous.position[2];
      const nextDx = next.position[0] - sample.position[0];
      const nextDz = next.position[2] - sample.position[2];
      const previousLength = Math.hypot(previousDx, previousDz) || 1;
      const nextLength = Math.hypot(nextDx, nextDz) || 1;
      // Endpoints have only one tangent: a missing neighbour is not a 90-degree
      // bend. Otherwise every calm ribbon ends in a false whitewater strip.
      const turn = index === 0 || index === chain.length - 1 ? 0
        : 1 - Math.max(-1, Math.min(1, (previousDx * nextDx + previousDz * nextDz) / (previousLength * nextLength)));
      const slope = Math.abs(next.position[1] - previous.position[1]) / Math.max(length, EPSILON);
      const localRapidness = Math.min(1, turn * 1.5 + slope * 0.75);
      const profile = profiles.get(sample.segmentId);
      const segmentRapidness = interior ? 1 : Math.max(localRapidness, profile?.rapidness ?? 0);
      chainRapidness.push(segmentRapidness);
      const flowSpeedMultiplier = profile?.flowSpeedMultiplier ?? 1;
      const sideX = -flowZ;
      const sideZ = flowX;
      // Keep the saved start height while preserving the spline's elevation
      // changes, including curved samples and independently chained branches.
      const surfaceHeight = options.surfaceLevel + (sample.position[1] - referenceHeight);
      for (let lateral = 0; lateral < width; lateral += 1) {
        const v = lateral / (width - 1);
        const lateralScale = (v - 0.5) * 2;
        const offset = spans ? lateralScale * (v < 0.5 ? spans.left : spans.right) : lateralScale * sample.width * options.widthScale;
        const x = sample.position[0] + sideX * offset;
        const z = sample.position[2] + sideZ * offset;
        const terrainHeight = options.heightAt ? options.heightAt(x, z) : surfaceHeight - 1;
        const sheetGround = interior ? terrainHeight : null;
        const over = runout && terrainHeight !== null && offset >= -runout.left && offset <= runout.right;
        const level = over ? RUNOUT_PROBES.reduce((most, aside) =>
          Math.max(most, (options.heightAt?.(x + sideX * aside, z + sideZ * aside) ?? -Infinity) + 0.12), Math.max(surfaceHeight, terrainHeight + 0.12)) : surfaceHeight;
        const depth = terrainHeight === null ? 0 : level - terrainHeight;
        positions.push(x, sheetGround === null ? level : Math.max(surfaceHeight, sheetGround + 0.12), z);
        uvs.push(sample.distance / tileLength, v);
        flowDirections.push(flowX, flowZ);
        shoreDistances.push(Math.abs(lateralScale));
        valid.push(terrainHeight !== null);
        bedDepths.push(sheetGround === null ? depth : 0.5);
        waterDepths.push(sheetGround === null ? Math.max(0, depth) : 0.5);
        if (hasFalls) {
          fall.push(weight, offset, fallAge, sheet ? Math.abs(lateralScale) : 0);
          plunge.push(sample.plunge ?? 0);
          // Queries see only the wet film on the rock behind a falling sheet.
          surfacePositions.push(x, sheetGround === null ? level : sheetGround + 0.1, z);
          surfaceDepths.push(sheetGround === null ? depth : 0.1);
        }
        rapidness.push(segmentRapidness);
        lateralOffsets.push(offset);
        flowSpeedMultipliers.push(flowSpeedMultiplier);
      }
    }
    const distance = chain.map((sample) => sample.distance);
    if (options.localFlow) {
      const held = chain.map((sample) => Boolean(sample.sheet || sample.runout || (options.inlet && sample.segmentId === lastSegment)));
      const area = chain.map((_, row) => held[row] ? 0 : wettedArea(bedDepths, lateralOffsets, valid, vertexBase + row * width, width));
      const local = riverFlowMultipliers({ distance, area, held });
      for (let row = 0; row < chain.length; row++) {
        const start = vertexBase + row * width;
        for (let i = start; i < start + width; i++) flowSpeedMultipliers[i] = flowSpeedMultipliers[i]! * local[row]!;
      }
    }
    const rowSpeed = chain.map((_, row) => Math.max(0.05, flowSpeedMultipliers[vertexBase + row * width]!));
    for (const value of riverTravel(distance, rowSpeed)) {
      for (let lateral = 0; lateral < width; lateral += 1) travel.push(value);
    }
    for (const value of riverFoamTrail(distance, chainRapidness)) {
      for (let lateral = 0; lateral < width; lateral += 1) foamMasks.push(value);
    }
    const stray = strayWater(bedDepths, valid, vertexBase, chain.length, width);
    // No wave reaches ground this far over the level: bars and banks take no triangles.
    const reached = (a: number, b: number, c: number) => valid[a] && valid[b] && valid[c] && !stray.has(a) && !stray.has(b) && !stray.has(c) && Math.max(bedDepths[a]!, bedDepths[b]!, bedDepths[c]!) > -DRY_RISE;
    for (let row = 0; row < chain.length - 1; row += 1) {
      for (let lateral = 0; lateral < width - 1; lateral += 1) {
        const a = vertexBase + row * width + lateral;
        const b = a + width;
        if (reached(a, b, a + 1)) indices.push(a, b, a + 1);
        if (reached(b, b + 1, a + 1)) indices.push(b, b + 1, a + 1);
      }
    }
    vertexBase += chain.length * width;
  }
  const surface = { positions: surfacePositions, bedDepths: surfaceDepths, indices, flowDirections, flowSpeedMultipliers };
  return {
    bedDepths, positions, uvs, flowDirections, shoreDistances, waterDepths, rapidness, foamMasks, lateralOffsets,
    flowSpeedMultipliers, travel, indices, falls, fall, plunge, surface, ...(inletRows ? { inletRows } : {}),
  };
}
