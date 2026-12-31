/**
 * Roads by their cross-section (roads plan PRI.7). A spline's width is the ground its road levels; how far the road
 * itself goes is its recipe's corridor. Nothing is stored for it (PRI-K5): a segment names its recipe's module, and
 * the region profile knows that recipe's widths. Roads that meet also share their ground here: which one keeps its
 * level, and how far a pad beside them may pull. Pure, deterministic, dependency-free.
 */
import { SplineCorridorIndex, splineToPolyline, type ForgeLandscapeSpline, type LandscapeSplineSubSegment, type SplineCrossing, type SplineEntrance } from "../terrain/landscape.ts";
import { nearest, pathSegmentLengths, samplePathAtDistance } from "../terrain/roadPath.ts";
import { ROAD_BAKE_PARTS, roadBakeOrder, roadPartOf } from "../terrain/roadBake.ts";
import { splineDecks } from "../terrain/roadGround.ts";
import { PAD_MIN_FALLOFF_SPACINGS } from "../terrain/terrainPads.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import type { WorldRecipe } from "./recipe.ts";
import { profileRoadSpecs, type RegionProfile } from "./regionProfile.ts";
import type { GeneratedSpline, StageInput, StageTerrain } from "./stage.ts";
import { ROAD_CLASSES } from "./vocabulary.ts";

type Height = (x: number, z: number) => number | null;

/** Levelled ground past the corridor on both sides together, metres, by the module a segment carries. */
export function groundMargins(profile: RegionProfile | null): ReadonlyMap<string, number> {
  const margins = new Map<string, number>();
  for (const [, spec] of profile ? profileRoadSpecs(profile) : []) {
    if (spec.meshAsset && spec.groundWidth !== undefined) margins.set(spec.meshAsset, spec.groundWidth - spec.width - 2 * spec.shoulder);
  }
  return margins;
}

/** A spline's pieces at the width of its road: the recipe's corridor, else the authored width. */
export function corridorPieces(spline: ForgeLandscapeSpline, margins: ReadonlyMap<string, number>): LandscapeSplineSubSegment[] {
  return splineToPolyline(spline).map((piece) => {
    const margin = piece.segment.mesh?.enabled ? margins.get(piece.segment.mesh.assetId) ?? 0 : 0;
    if (margin === 0) return piece;
    const { segment, start, end } = piece;
    return { segment, start: { ...start, width: Math.max(0, start.width - margin) }, end: { ...end, width: Math.max(0, end.width - margin) } };
  });
}

/** The smallest corner a side road turns into another on (terrain/roadJunctions.ts), metres. */
const MOUTH_CORNER = 1.2;
const DECK_STEP = 2;

/**
 * What meets a road on one of its bridges: a deck has no room for a side road's mouth or a lot's entrance, so the
 * mesh builder leaves them out there. A road that goes on from the bridge's own road past its end is not one.
 */
export function deckWarnings(splines: readonly ForgeLandscapeSpline[], margins: ReadonlyMap<string, number>): string[] {
  const roads = splines.filter(({ hidden, segments }) => !hidden && segments.some(({ mesh }) => mesh?.enabled));
  /** A road's two ends, each with its direction off the end. */
  const ends = ({ points }: ForgeLandscapeSpline) => [points.slice(0, 2).reverse(), points.slice(-2)].map(([from, at]) => {
    const [a, b] = [from!.position, at!.position], length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    return { at: b, x: (b[0] - a[0]) / length, z: (b[2] - a[2]) / length };
  });
  const goesOn = (road: ForgeLandscapeSpline, other: ForgeLandscapeSpline): boolean => ends(road).some((a) =>
    ends(other).some((b) => Math.hypot(a.at[0] - b.at[0], a.at[2] - b.at[2]) < 0.05 && a.x * b.x + a.z * b.z < -0.5));
  return roads.flatMap((road) => splineDecks([road]).flatMap(({ center, direction: [dx, dz], halfLength, halfWidth }) => {
    const gap = (x: number, z: number): number => {
      const [ox, oz] = [x - center[0], z - center[1]];
      return Math.hypot(Math.max(0, Math.abs(ox * dx + oz * dz) - halfLength), Math.max(0, Math.abs(ox * dz - oz * dx) - halfWidth));
    };
    const where = `road ${road.name || road.id}: at its bridge near ${Math.round(center[0])}, ${Math.round(center[1])}`;
    const met = roads.filter((other) => other !== road && !goesOn(road, other)
      && corridorPieces(other, margins).some(({ segment, start, end }) => {
        const [a, b] = [start.position, end.position], room = Math.max(start.width, end.width) / 2 + MOUTH_CORNER;
        const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / DECK_STEP));
        return segment.mesh?.enabled && Array.from({ length: steps + 1 }, (_, i) => i / steps)
          .some((t) => gap(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) < room);
      }));
    const lots = (road.entrances ?? []).filter(({ position, width }) => gap(position[0], position[2]) < width / 2).length;
    return [
      ...met.map((other) => `${where} road ${other.name || other.id} has no room to join or cross it`),
      ...(lots ? [`${where} ${lots} lot entrance(s) have no kerb to open`] : []),
    ];
  }));
}

/** The order the terrain's roads are baked in: the road of the higher class keeps its level (`roadBakeOrder`). */
export function worldRoadOrder<T extends ForgeLandscapeSpline>(recipe: WorldRecipe, splines: readonly T[]): T[] {
  const classes = new Map(recipe.plan.roadGraph.edges.map((edge) => [edge.id, edge.roadClass]));
  return roadBakeOrder(splines, ({ id }) => {
    const edge = recipe.generatedBy.splines[id]?.edge;
    const roadClass = edge === undefined ? undefined : classes.get(edge);
    // A settlement's own street gives way to every planned local road.
    return -(roadClass === undefined ? ROAD_CLASSES.indexOf("local") + 0.5 : ROAD_CLASSES.indexOf(roadClass));
  });
}

/**
 * How firmly the roads hold their ground at a point, 0..1: 1 on a road and one grid cell past it, easing off over a
 * pad's shortest blend. A road's surface lies on the triangles under it, and those reach to the next vertices.
 */
export function roadHold(splines: readonly ForgeLandscapeSpline[], margins: ReadonlyMap<string, number>, spacing: number): (x: number, z: number) => number {
  const falloff = PAD_MIN_FALLOFF_SPACINGS * spacing;
  const index = new SplineCorridorIndex(splines.flatMap((spline) => corridorPieces(spline, margins))
    .filter(({ segment }) => segment.deform?.enabled && segment.deform.flatten)
    .map(({ segment, start, end }) => ({ segment, start: { ...start, width: start.width + 2 * spacing, falloff }, end: { ...end, width: end.width + 2 * spacing, falloff } })), 8);
  return (x, z) => index.sample(x, z)?.influence ?? 0;
}

/** The terrains' splines with the lots entered from them; each entrance goes to the road it is nearest to. */
export function withEntrances(terrains: readonly StageTerrain[], lines: readonly StreetLine[], entrances: readonly { at: WorldPoint; width: number }[]): GeneratedSpline[] {
  const splines = new Map(terrains.flatMap((terrain) => (terrain.locked ? [] : terrain.splines.flatMap((spline) =>
    (spline.coordinateSpace === "world" ? [[spline.id, { landscapeId: terrain.id, spline: { ...spline, coordinateSpace: "world" as const, entrances: [] as SplineEntrance[] } }] as const] : [])))));
  for (const { at, width } of entrances) {
    let best: { id: string; gap: number; position: SplineEntrance["position"] } | null = null;
    for (const { id, points, halfWidths, heights } of lines) for (let i = 1; heights && i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!], [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * dx + (at[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      const on: WorldPoint = [a[0] + dx * t, a[1] + dz * t], half = halfWidths[i - 1]! + (halfWidths[i]! - halfWidths[i - 1]!) * t;
      const away = Math.hypot(at[0] - on[0], at[1] - on[1]), gap = Math.abs(away - half);
      if (best && gap >= best.gap) continue;
      const out = away > 1e-6 ? half / away : 0;
      best = { id, gap, position: [on[0] + (at[0] - on[0]) * out, heights[i - 1]! + (heights[i]! - heights[i - 1]!) * t, on[1] + (at[1] - on[1]) * out] };
    }
    if (best) splines.get(best.id)?.spline.entrances.push({ position: best.position, width });
  }
  return [...splines.values()].filter(({ spline }) => spline.entrances.length > 0);
}

/** Replace generated crossings, keeping any entrance edits from this pass. */
export function withCrossings(
  terrains: readonly StageTerrain[],
  crossings: readonly { at: WorldPoint; width: number }[],
  splines: GeneratedSpline[] = [],
): GeneratedSpline[] {
  const changed = new Map(splines.map((entry) => [entry.spline.id, entry]));
  const roads = terrains.flatMap((terrain) => terrain.locked ? [] : terrain.splines.flatMap((stored) => {
    if (stored.coordinateSpace !== "world" || stored.hidden) return [];
    const previous = changed.get(stored.id) ?? { landscapeId: terrain.id, spline: stored };
    const spline = { ...previous.spline, coordinateSpace: "world" as const };
    delete spline.crossings;
    const entry = { ...previous, spline };
    if (previous.spline.crossings?.length || changed.has(stored.id)) changed.set(stored.id, entry);
    if (!crossings.length) return [];
    return splineToPolyline(spline).flatMap(({ segment, start, end }) => segment.mesh?.enabled
      ? [{ entry, path: pathSegmentLengths([start.position, end.position]) }] : []);
  }));
  for (const { at, width } of crossings) {
    let best: { entry: GeneratedSpline; gap: number; position: SplineCrossing["position"] } | undefined;
    for (const { entry, path } of roads) {
      const hit = nearest(path, at);
      if (!Number.isFinite(hit.gap) || (best && hit.gap >= best.gap)) continue;
      const sample = samplePathAtDistance(path, hit.at);
      if (sample) best = { entry, gap: hit.gap, position: sample.position };
    }
    if (!best) continue;
    const { entry, position } = best;
    (entry.spline.crossings ??= []).push({ position, width });
    changed.set(entry.spline.id, entry);
  }
  return [...changed.values()];
}

/** The ground after the terrains' roads and streets are baked into it together, by the bake's own rules. */
export function sharedRoadGround({ recipe, terrains }: Pick<StageInput, "recipe" | "terrains">, natural: Height): Height {
  const splines = terrains.flatMap((terrain) => terrain.splines).filter((spline) => spline.coordinateSpace === "world");
  const roads = worldRoadOrder(recipe, splines).flatMap((spline) => {
    const pieces = splineToPolyline(spline).filter(({ segment }) => segment.deform?.enabled && segment.deform.flatten);
    const index = new SplineCorridorIndex(pieces, 8);
    return index.empty ? [] : [{ index, partOf: roadPartOf(pieces) }];
  });
  return (x, z) => {
    let height = natural(x, z);
    if (height === null) return null;
    const hits = roads.flatMap(({ index, partOf }) => {
      const hit = index.sample(x, z);
      return hit ? [{ part: partOf(hit), influence: hit.influence, level: hit.start.position[1] + (hit.end.position[1] - hit.start.position[1]) * hit.t }] : [];
    });
    for (const part of ROAD_BAKE_PARTS) for (const hit of hits) if (hit.part === part) height += (hit.level - height) * hit.influence;
    return height;
  };
}
