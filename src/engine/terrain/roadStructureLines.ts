// Where a road's walls, barriers and culverts run and a footpath's steps climb (PRI.10g): the pieces its segments store, laid on the line the road's
// own mesh follows and joined over segment and chain ends. The drawing, the plants and the rocks read the same lines.
import type { Vec3 } from "../../core/index.ts";
import { resolveLandscapeSplineMeshChains, type ForgeLandscapeSpline, type ForgeLandscapeSplineSegment, type RoadCulvert, type RoadSideStructure } from "./landscape.ts";
import { roundedRoadChain } from "./roadCentreline.ts";
import { mix } from "./roadPath.ts";
import { trailFlights } from "./trailFlights.ts";

/** A place on the road's centre line and what stands beside it there. */
export interface StructureSample {
  readonly position: Vec3;
  readonly offset: number;
  /** A wall's height above the road. */
  readonly height: number;
}

export interface StructureRun {
  readonly kind: RoadSideStructure["kind"];
  readonly style: RoadSideStructure["style"];
  /** 1 is the module's +X, seen along the samples. */
  readonly side: -1 | 1;
  readonly samples: readonly StructureSample[];
}

export interface CulvertPlace {
  readonly position: Vec3;
  /** Unit plan direction of the module's +X. */
  readonly right: readonly [number, number];
  /** Negative side first. */
  readonly mouths: RoadCulvert["mouths"];
}

export interface RoadStructureLines {
  readonly runs: StructureRun[];
  readonly culverts: CulvertPlace[];
  readonly flights: ReturnType<typeof trailFlights>;
}

/** Ends of one run closer than this in plan meet, metres. */
const JOIN = 0.05;

export const hasSegmentStructures = ({ structures, culverts, steps }: ForgeLandscapeSplineSegment): boolean => !!(structures?.length || culverts?.length || steps);
export const hasRoadStructures = ({ hidden, segments }: Pick<ForgeLandscapeSpline, "hidden" | "segments">): boolean =>
  !hidden && segments.some(hasSegmentStructures);

const gap = (a: StructureSample, b: StructureSample): number => Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]);
const turned = (run: StructureRun): StructureRun => ({ ...run, side: -run.side as -1 | 1, samples: [...run.samples].reverse() });

/**
 * `b` appended to `a` where the two are one thing: same kind, style and side, ends that touch, one way on. The last
 * tells it from the road's other side: turned round, a run that ends at the same place there would lead back over the road.
 */
function joined(a: StructureRun, b: StructureRun): StructureRun | null {
  if (a.kind !== b.kind || a.style !== b.style || a.side !== b.side) return null;
  const end = a.samples.at(-1)!, start = b.samples[0]!, [p, q] = [a.samples.at(-2)!.position, b.samples[1]!.position];
  const onward = (end.position[0] - p[0]) * (q[0] - start.position[0]) + (end.position[2] - p[2]) * (q[2] - start.position[2]) > 0;
  return onward && gap(end, start) <= JOIN && Math.abs(end.offset - start.offset) <= 0.5 ? { ...a, samples: [...a.samples, ...b.samples.slice(1)] } : null;
}

/** Roads change module along the way (their condition, a street): the runs of their chains join as well. */
function joinRuns(runs: StructureRun[]): StructureRun[] {
  for (let i = 0; i < runs.length; i++) {
    for (let j = i + 1; j < runs.length; j++) {
      const a = runs[i]!, b = runs[j]!;
      const whole = joined(a, b) ?? joined(b, a) ?? joined(a, turned(b)) ?? joined(turned(b), a);
      if (!whole) continue;
      runs[i] = whole;
      runs.splice(j, 1);
      j = i;
    }
  }
  return runs;
}

/** The points of a segment's line between two shares of its plan length. */
function stretch(points: readonly Vec3[], from: number, to: number): { position: Vec3; share: number }[] {
  const along = [0];
  for (let i = 1; i < points.length; i++) along.push(along[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![2] - points[i - 1]![2]));
  const total = along.at(-1)!;
  if (!(total > 0) || !(to > from)) return [];
  const at = (share: number): { position: Vec3; share: number } => {
    const distance = share * total;
    let i = 1;
    while (i < points.length - 1 && along[i]! < distance) i++;
    const a = points[i - 1]!, b = points[i]!, length = along[i]! - along[i - 1]!, t = length > 0 ? Math.min(1, Math.max(0, (distance - along[i - 1]!) / length)) : 0;
    return { position: [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)], share };
  };
  // The road's own points between the ends, less the ones an end would crowd.
  const inside = points.flatMap((position, i) => {
    const share = along[i]! / total;
    return (share - from) * total > 0.02 && (to - share) * total > 0.02 ? [{ position, share }] : [];
  });
  return [at(from), ...inside, at(to)];
}

export function roadStructureLines(spline: ForgeLandscapeSpline): RoadStructureLines {
  if (!hasRoadStructures(spline)) return { runs: [], culverts: [], flights: [] };
  const authored = new Map(spline.segments.map((segment) => [segment.id, segment]));
  const starts = new Map(spline.points.map(({ id, position }) => [id, position]));
  const runs: StructureRun[] = [], culverts: CulvertPlace[] = [];
  for (const chain of resolveLandscapeSplineMeshChains(spline, spline.smooth ? 32 : 1)) {
    if (!chain.segments.some(({ id }) => { const { structures, culverts: pipes } = authored.get(id)!; return structures?.length || pipes?.length; })) continue;
    /** The run each side still goes on with. */
    const open = new Map<string, StructureRun>();
    const close = (run: StructureRun): void => { if (run.samples.length > 1) runs.push(run); };
    const line = roundedRoadChain(chain);
    line.segments.forEach(({ id, points }, index) => {
      const segment = authored.get(id)!, start = starts.get(segment.startPointId)!, first = chain.segments[index]!.points[0]!;
      // A chain may run against its segment's own direction.
      const forward = first[0] === start[0] && first[2] === start[2];
      const pieces = (segment.structures ?? []).map((piece) => (forward ? piece : {
        ...piece, side: -piece.side as -1 | 1, span: [1 - piece.span[1], 1 - piece.span[0]] as const, offset: [piece.offset[1], piece.offset[0]] as const,
        ...(piece.height ? { height: [piece.height[1], piece.height[0]] as const } : {}),
      })).sort((a, b) => a.span[0] - b.span[0]);
      for (const { kind, style, side, span: [from, to], offset, height } of pieces) {
        const samples = stretch(points, from, to).map(({ position, share }) => {
          const t = (share - from) / (to - from);
          return { position, offset: mix(offset[0], offset[1], t), height: height ? mix(height[0], height[1], t) : 0 };
        });
        if (samples.length < 2) continue;
        const run: StructureRun = { kind, style, side, samples }, key = `${kind}|${style}|${side}`, last = open.get(key), whole = last && joined(last, run);
        if (last && !whole) close(last);
        open.set(key, whole ?? run);
      }
      for (const { at, mouths } of segment.culverts ?? []) {
        const share = Math.min(1 - 1e-4, Math.max(1e-4, forward ? at : 1 - at)), ends = stretch(points, Math.max(0, share - 0.01), Math.min(1, share + 0.01));
        const [a, b] = [ends[0]?.position, ends.at(-1)?.position], position = stretch(points, share, 1)[0]?.position;
        if (!a || !b || !position) continue;
        const [x, z] = [b[0] - a[0], b[2] - a[2]], length = Math.hypot(x, z);
        if (length > 0) culverts.push({ position, right: [z / length, -x / length], mouths: forward ? mouths : [mouths[1], mouths[0]] });
      }
    });
    for (const run of open.values()) close(run);
  }
  return { runs: joinRuns(runs), culverts, flights: trailFlights(spline) };
}
