/**
 * What a plan's place in the world makes of its roads (roads plan PRI.9): a road to a village may have its own section
 * (the profile's `accessRoads`), and a surface that wears gets its road's condition. A town's own section is new. A
 * road keeps its points and its line. Pure, deterministic.
 */
import type { TerrainSpline, WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { profileRoadSpecs } from "./regionProfile.ts";
import { resolveAccessRoad, type ResolvedRoadClass } from "./roadClass.ts";
import { pavedRoads, roadConditions } from "./roadCondition.ts";
import { roadSurface } from "./roadSpline.ts";
import type { StageInput } from "./stage.ts";

type RoadCareInput = Pick<StageInput, "recipe" | "profile">;

/** The splines of roads that lead to a settlement, with the section the profile gives them; the rest as they are. */
export function withAccessRoads({ recipe, profile }: RoadCareInput, splines: readonly TerrainSpline[]): TerrainSpline[] {
  if (!profile?.accessRoads) return [...splines];
  const sections = new Map<string, ResolvedRoadClass>();
  for (const { road } of pavedRoads(recipe.plan)) {
    const section = road.settlements.map((type) => resolveAccessRoad(profile, road.roadClass, type)).find((found) => found !== null);
    if (section) for (const edge of road.edges) sections.set(edge, section);
  }
  return splines.map((spline) => {
    const section = sections.get(recipe.generatedBy.splines[spline.id]?.edge ?? "");
    if (!section || spline.coordinateSpace !== "world") return spline;
    return {
      ...spline, coordinateSpace: "world",
      points: spline.points.map((point) => ({ ...point, width: Math.max(point.width, section.groundWidth) })),
      segments: spline.segments.map((segment) => (segment.mesh?.enabled ? { ...segment, ...roadSurface(section, segment.paint?.layerId) } : segment)),
    } satisfies WorldTerrainSpline;
  });
}

/** The splines with each road's condition on the segments whose surface wears. */
export function withRoadConditions({ recipe, profile }: RoadCareInput, splines: readonly TerrainSpline[]): TerrainSpline[] {
  if (!profile) return [...splines];
  const wears = new Set(profileRoadSpecs(profile).flatMap(([, { meshAsset, wears: worn }]) => (meshAsset && worn ? [meshAsset] : [])));
  const inTown = new Set(Object.values(profile.settlementRoads?.town?.roads ?? {}).map(({ meshAsset }) => meshAsset));
  const conditions = roadConditions({ ...recipe.plan, seed: recipe.seed });
  return splines.map((spline) => {
    const condition = conditions.get(recipe.generatedBy.splines[spline.id]?.edge ?? "");
    if (!condition || !spline.segments.some(({ mesh }) => mesh && wears.has(mesh.assetId))) return spline;
    return { ...spline, segments: spline.segments.map((segment) => (segment.mesh && wears.has(segment.mesh.assetId)
      ? { ...segment, mesh: { ...segment.mesh, condition: inTown.has(segment.mesh.assetId) ? "new" : condition } } : segment)) };
  });
}
