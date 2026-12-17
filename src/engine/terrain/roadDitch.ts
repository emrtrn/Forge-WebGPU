// Ditches beside a road's levelled ground (roads plan PRI.7f): a soft trough on the side the land rises from, part of
// the spline's deform. The road's bank starts at the trough's far edge, so it cuts as much deeper into the slope.
import { SplineCorridorIndex, type LandscapeSplinePolylineSample, type LandscapeSplineSubSegment, type RoadDitch } from "./landscape.ts";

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

/** A spline's ditches; the pieces are those of its corridor, with the share of their segment each covers. */
export class DitchIndex {
  private readonly sides: readonly { side: -1 | 1; index: SplineCorridorIndex; depths: Map<LandscapeSplinePolylineSample, { half: number; width: number; depth: number }> }[];

  constructor(pieces: readonly LandscapeSplineSubSegment[], cellSize: number) {
    this.sides = ([-1, 1] as const).flatMap((side) => {
      const depths = new Map<LandscapeSplinePolylineSample, { half: number; width: number; depth: number }>();
      const runs = new Map<unknown, LandscapeSplineSubSegment[]>();
      for (const piece of pieces) if (piece.segment.deform?.ditches?.some((ditch) => ditch.side === side)) runs.set(piece.segment, [...runs.get(piece.segment) ?? [], piece]);
      const wide = [...runs.values()].flatMap((run) => {
        const ditch = run[0]!.segment.deform!.ditches!.find((one) => one.side === side)!;
        const lengths = run.map(({ start, end }) => Math.hypot(end.position[0] - start.position[0], end.position[2] - start.position[2]));
        const total = lengths.reduce((sum, length) => sum + length, 0) || 1;
        let walked = 0;
        const widened = (sample: LandscapeSplinePolylineSample, t: number): LandscapeSplinePolylineSample => {
          const [width, depth] = [mix(ditch.width, t), mix(ditch.depth, t)], copy = { ...sample, width: sample.width + 2 * width };
          depths.set(copy, { half: sample.width / 2, width, depth });
          return copy;
        };
        return run.map(({ segment, start, end }, i) => {
          const from = walked / total;
          walked += lengths[i]!;
          return { segment, start: widened(start, from), end: widened(end, walked / total) };
        });
      });
      const index = new SplineCorridorIndex(wide, cellSize);
      return index.empty ? [] : [{ side, index, depths }];
    });
  }

  get reaches(): { minX: number; minZ: number; maxX: number; maxZ: number }[] {
    return this.sides.flatMap(({ index }) => (index.reach ? [index.reach] : []));
  }

  /** The ditch at a point; null on the road, on the other side and past the ditch's two ends. */
  sample(x: number, z: number): DitchSample | null {
    for (const { side, index, depths } of this.sides) {
      const hit = index.sample(x, z);
      if (!hit) continue;
      const [a, b] = [hit.start.position, hit.end.position], [from, to] = [depths.get(hit.start)!, depths.get(hit.end)!];
      const [dx, dz] = [b[0] - a[0], b[2] - a[2]], [ox, oz] = [x - a[0] - dx * hit.t, z - a[2] - dz * hit.t];
      const at = (key: "half" | "width" | "depth"): number => from[key] + (to[key] - from[key]) * hit.t;
      const away = Math.hypot(ox, oz) - at("half"), width = at("width");
      // The sign of the module's +X (roadPath.ts `nearest`).
      if (away <= 1e-6 || width <= 1e-6 || (ox * dz - oz * dx) * side <= 0) continue;
      const trough = away < width ? (1 - Math.cos(2 * Math.PI * away / width)) / 2 : 0;
      return {
        influence: hit.influence, level: a[1] + (b[1] - a[1]) * hit.t + (hit.segment.deform!.targetOffset ?? 0) - at("depth") * trough,
        paint: FLOOR_PAINT * Math.min(1, 2 * trough), segment: hit.segment,
      };
    }
    return null;
  }
}

const mix = ([a, b]: RoadDitch["width"], t: number): number => a + (b - a) * t;
