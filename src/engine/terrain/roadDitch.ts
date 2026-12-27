// Ditches beside a road's levelled ground (roads plan PRI.7f): a soft trough on the side the land rises from, part of
// the spline's deform. The road's bank starts at the trough's far edge, so it cuts as much deeper into the slope.
// Beside a wall or a barrier the ground keeps the road's level a little further in the same way (PRI.10g): the terrain's
// two metre triangles would otherwise climb in front of the wall, or fall away under the barrier's posts.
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
/** Level ground from the road's edge to behind a wall or a barrier: no triangle reaches from its far side to its near side, metres. */
const SHELF = 2.4;
/** The bank past the shelf ends where the road's own would, but is at least this wide, metres. */
const SHELF_BANK = 2;

/** Whether a wall or a barrier stands on this side at `share` of the segment. */
const hasShelf = ({ structures }: Pick<LandscapeSplineSubSegment["segment"], "structures">, side: number, share: number): boolean =>
  !!structures?.some(({ side: own, span: [from, to] }) => own === side && share >= from && share <= to);

/** The furthest a segment's ditches, shelves and banks reach from the road's edge, metres. */
export const roadSideReach = ({ deform, structures }: LandscapeSplineSubSegment["segment"], falloff: number): number =>
  Math.max(structures?.length ? SHELF + SHELF_BANK : 0, falloff + Math.max(0, ...(deform?.ditches ?? []).flatMap(({ width }) => width)));

/** How far the bank reaches from the road's edge, metres. */
export const roadBankReach = (segment: Pick<LandscapeSplineSubSegment["segment"], "structures">, side: -1 | 1, share: number, falloff: number): number =>
  hasShelf(segment, side, share) ? Math.max(falloff, SHELF + SHELF_BANK) : falloff;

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
    if (pieces.some(({ segment }) => segment.deform?.ditches?.length || segment.structures?.length)) for (const piece of pieces) {
      const run = runs.get(piece.segment);
      if (run) run.push(piece); else runs.set(piece.segment, [piece]);
    }
    this.index = new SplineCorridorIndex([...runs.values()].flatMap((run) => {
      const lengths = run.map(({ start, end }) => Math.hypot(end.position[0] - start.position[0], end.position[2] - start.position[2]));
      const total = lengths.reduce((sum, length) => sum + length, 0) || 1, { segment } = run[0]!;
      let walked = 0;
      return run.map(({ start, end }, i) => {
        // One hard reach per piece, so the index answers with the nearest one.
        const width = Math.max(start.width, end.width) + 2 * roadSideReach(segment, Math.max(start.falloff, end.falloff));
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

  /** The ditch or shelf at a point; null on the road and where there is neither. */
  sample(x: number, z: number): DitchSample | null {
    const hit = this.index.sample(x, z), { deform, structures } = hit?.segment ?? {};
    if (!hit || !deform || !(deform.ditches?.length || structures?.length)) return null;
    const [a, b] = [hit.start.position, hit.end.position], [from, to] = [this.at.get(hit.start)!, this.at.get(hit.end)!];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]], [ox, oz] = [x - a[0] - dx * hit.t, z - a[2] - dz * hit.t];
    const away = Math.hypot(ox, oz) - mix([from.half, to.half], hit.t);
    if (away <= 1e-6) return null;
    // The sign of the module's +X (roadPath.ts `nearest`).
    const side = Math.sign(ox * dz - oz * dx), share = mix([from.share, to.share], hit.t), falloff = mix([from.falloff, to.falloff], hit.t);
    const ditch = deform.ditches?.find((one) => one.side === side), width = ditch ? mix(ditch.width, share) : 0;
    const level = a[1] + (b[1] - a[1]) * hit.t + (deform.targetOffset ?? 0);
    if (ditch && width > 1e-6) {
      const influence = corridorInfluence(away, width, falloff), trough = away < width ? (1 - Math.cos(2 * Math.PI * away / width)) / 2 : 0;
      return influence > 0 ? { influence, level: level - mix(ditch.depth, share) * trough, paint: FLOOR_PAINT * Math.min(1, 2 * trough), segment: hit.segment } : null;
    }
    const influence = hasShelf(hit.segment, side, share) ? corridorInfluence(away, SHELF, Math.max(falloff - SHELF, SHELF_BANK)) : 0;
    return influence > 0 ? { influence, level, paint: 0, segment: hit.segment } : null;
  }
}

const mix = ([a, b]: RoadDitch["width"], t: number): number => a + (b - a) * t;
