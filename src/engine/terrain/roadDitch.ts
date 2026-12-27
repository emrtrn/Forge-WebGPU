// Ditches beside a road's levelled ground (roads plan PRI.7f): a soft trough on the side the land rises from, part of
// the spline's deform. The road's bank starts at the trough's far edge, so it cuts as much deeper into the slope.
import { corridorInfluence, SplineCorridorIndex, type LandscapeSplinePolylineSample, type LandscapeSplineSubSegment, type RoadDitch } from "./landscape.ts";

export interface DitchSample {
  /** 1 in the trough, easing off over the road's falloff beyond it. */
  readonly influence: number;
  /** The road's level beside it, less the trough's depth there. */
  readonly level: number;
  /** Share of the road's paint on the trough's floor, 0 at both its edges. */
  readonly paint: number;
  readonly segment: LandscapeSplineSubSegment["segment"];
}

/** Bare earth on the floor: clear of the 15 % at which trees and shrubs keep off the road's layer. */
const FLOOR_PAINT = 0.4;

/**
 * A spline's ditches; the pieces are those of its corridor, with the share of their segment each covers. A point
 * belongs to the road's nearest piece, ditch or none: beside a ditch's end the wider piece further on must not lay its
 * own level over the ground of the piece the point stands at.
 */
export class DitchIndex {
  private readonly index: SplineCorridorIndex;
  /** The samples of the index's pieces: their own width and falloff, and how far through their segment they are. */
  private readonly at = new Map<LandscapeSplinePolylineSample, { half: number; falloff: number; share: number }>();

  constructor(pieces: readonly LandscapeSplineSubSegment[], cellSize: number) {
    const runs = new Map<unknown, LandscapeSplineSubSegment[]>();
    if (pieces.some(({ segment }) => segment.deform?.ditches?.length)) for (const piece of pieces) {
      const run = runs.get(piece.segment);
      if (run) run.push(piece); else runs.set(piece.segment, [piece]);
    }
    this.index = new SplineCorridorIndex([...runs.values()].flatMap((run) => {
      const lengths = run.map(({ start, end }) => Math.hypot(end.position[0] - start.position[0], end.position[2] - start.position[2]));
      const total = lengths.reduce((sum, length) => sum + length, 0) || 1, beside = Math.max(0, ...(run[0]!.segment.deform?.ditches ?? []).flatMap(({ width }) => width));
      let walked = 0;
      return run.map(({ segment, start, end }, i) => {
        // One hard reach per piece, so the index answers with the nearest one.
        const width = Math.max(start.width, end.width) + 2 * (Math.max(start.falloff, end.falloff) + beside);
        const reaching = (sample: LandscapeSplinePolylineSample, share: number): LandscapeSplinePolylineSample => {
          const copy = { ...sample, width, falloff: 0 };
          this.at.set(copy, { half: sample.width / 2, falloff: sample.falloff, share });
          return copy;
        };
        const from = walked / total;
        walked += lengths[i]!;
        return { segment, start: reaching(start, from), end: reaching(end, walked / total) };
      });
    }), cellSize);
  }

  get reaches(): { minX: number; minZ: number; maxX: number; maxZ: number }[] {
    return this.index.reach ? [this.index.reach] : [];
  }

  /** The ditch at a point; null on the road, on the other side and past the ditch's two ends. */
  sample(x: number, z: number): DitchSample | null {
    const hit = this.index.sample(x, z), ditches = hit?.segment.deform?.ditches;
    if (!hit || !ditches?.length) return null;
    const [a, b] = [hit.start.position, hit.end.position], [from, to] = [this.at.get(hit.start)!, this.at.get(hit.end)!];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]], [ox, oz] = [x - a[0] - dx * hit.t, z - a[2] - dz * hit.t];
    // The sign of the module's +X (roadPath.ts `nearest`).
    const across = ox * dz - oz * dx, ditch = ditches.find(({ side }) => across * side > 0);
    if (!ditch) return null;
    const share = mix([from.share, to.share], hit.t), away = Math.hypot(ox, oz) - mix([from.half, to.half], hit.t), width = mix(ditch.width, share);
    const influence = corridorInfluence(away, width, mix([from.falloff, to.falloff], hit.t));
    if (away <= 1e-6 || width <= 1e-6 || influence <= 0) return null;
    const trough = away < width ? (1 - Math.cos(2 * Math.PI * away / width)) / 2 : 0;
    return {
      influence, level: a[1] + (b[1] - a[1]) * hit.t + (hit.segment.deform!.targetOffset ?? 0) - mix(ditch.depth, share) * trough,
      paint: FLOOR_PAINT * Math.min(1, 2 * trough), segment: hit.segment,
    };
  }
}

const mix = ([a, b]: RoadDitch["width"], t: number): number => a + (b - a) * t;
