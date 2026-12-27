/**
 * `footpaths` stage: short walking paths with steps between street levels that
 * are far apart by street (PSL-K4; `footpaths.ts` plans them).
 *
 * Runs on the finished ground, after the roads and building pads are baked, so
 * a path finds the gaps the buildings left and costs no lot. Only flights
 * level ground. Its splines are in the road masks of the stages after it, so
 * fences open for it and furniture keeps off. A protected settlement gets none.
 */
import { MAX_LANDSCAPE_SPLINES } from "../../terrain/landscapeSplineValidation.ts";
import { sourceDistance } from "../field.ts";
import { planFootpaths } from "../footpaths.ts";
import { oceanLandDistance } from "../island.ts";
import { streetLines, waterSources } from "../masks.ts";
import type { WorldPoint } from "../normalize.ts";
import { resolveRoadClass } from "../roadClass.ts";
import { roadSpline, terrainAt } from "../roadSpline.ts";
import type { GeneratedPlacement, GeneratedSpline, StageInput, StageOutput, WorldStage } from "../stage.ts";
import { WALL_THICKNESS } from "../terraces.ts";
import { stairPlacement } from "./buildings.ts";
import { protectedAreas } from "./parcels.ts";

export const FOOTPATHS_STAGE_ID = "footpaths";

/** At most this many per settlement. */
const MAX_PATHS = 3;
/** Paths keep this far from water, metres. */
const WATER_CLEARANCE = 3;
/** Paint fades out over this beside a path, metres. */
const PAINT_FALLOFF = 1;

export const footpathsStage: WorldStage = {
  id: FOOTPATHS_STAGE_ID,
  label: "Footpaths",
  run(input: StageInput): StageOutput {
    const { recipe, profile } = input;
    const warnings: string[] = [];
    const placements: GeneratedPlacement[] = [];
    const splines: GeneratedSpline[] = [];
    const spec = resolveRoadClass(profile, "path");
    const streets = streetLines(input).lines.filter((line) => line.heights);
    const water = waterSources(input).sources;
    // Every settlement's: a neighbour's pad is in the way too.
    const obstacles = recipe.generated.pads.flatMap((pad) => [
      pad.polygon,
      ...(pad.walls ?? []).map((wall) => strip(wall.from, wall.to, WALL_THICKNESS)),
      ...(pad.stairs ?? []).map((stair) => strip(stair.foot, stair.head, stair.width)),
    ]);
    for (const settlement of recipe.plan.settlements) {
      const site = recipe.generated.sites.find((entry) => entry.settlement === settlement.id);
      if (!site || settlement.protected) continue;
      const guarded = protectedAreas(recipe, settlement);
      const paths = planFootpaths({
        idPrefix: `wb-path-${settlement.id}`,
        core: { center: site.center, radius: site.coreRadius, ...(site.core ? { outline: site.core } : {}) },
        streets, obstacles, width: spec.width, maxPaths: MAX_PATHS, ground: input.sampleHeight,
        blockedAt: (point) => water.some((source) => sourceDistance(point, source) <= WATER_CLEARANCE)
          || (input.ocean !== undefined && oceanLandDistance(input.ocean, ...point) <= WATER_CLEARANCE)
          || guarded.some((test) => test(point)),
      }).filter((path) => {
        const terrain = terrainAt(input.terrains, path.points[0]!);
        if (!terrain || terrain.locked) return false;
        if (terrain.splines.length + splines.filter((entry) => entry.landscapeId === terrain.id).length >= MAX_LANDSCAPE_SPLINES) {
          warnings.push(`settlement ${settlement.id}: no terrain spline left for footpath ${path.id}`);
          return false;
        }
        // The street shortcut has long straight legs. Give the planner the same
        // stations as a rural trail without changing the fitted levels.
        const points: WorldPoint[] = [], heights: number[] = [];
        path.points.forEach(([x, z], i) => {
          const [a, b] = path.points[i - 1] ?? [x, z];
          const count = input.roadSections ? Math.ceil(Math.hypot(x - a, z - b) / 1.5) : 1;
          for (let k = 1; k < count; k++) {
            points.push([a + (x - a) * k / count, b + (z - b) * k / count]);
            heights.push(path.heights[i - 1]! + (path.heights[i]! - path.heights[i - 1]!) * k / count);
          }
          points.push([x, z]);
          heights.push(path.heights[i]!);
        });
        const spline = roadSpline(path.id, path.id, points, heights, spec, terrain, (_key, message) => {
          if (!warnings.includes(message)) warnings.push(message);
        });
        spline.smooth = false;
        for (const point of spline.points) point.falloff = PAINT_FALLOFF;
        for (const segment of spline.segments) segment.deform = { enabled: false, raiseTerrain: false, lowerTerrain: false, flatten: false };
        splines.push({ landscapeId: terrain.id, spline });
        // Sectioned worlds plan flights on the spline just before baking it.
        if (!input.roadSections) path.stairs.forEach((stair, n) => {
          const flight = stairPlacement(`${path.id}-steps-${n}`, "Footpath steps", stair);
          if (flight) placements.push(flight);
        });
        return true;
      });
      if (paths.length === 0) continue;
      const list = paths.map(({ points, stairs, streetLengthM }) => {
        const length = points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - points[i]![0], point[1] - points[i]![1]), 0);
        const flights = input.roadSections ? "" : ` with ${stairs.length} flights`;
        return `${Math.round(length)} m${flights} for ${streetLengthM === null ? "no street link" : `${Math.round(streetLengthM)} m by street`}`;
      });
      warnings.push(`settlement ${settlement.id}: ${paths.length} footpaths (${list.join("; ")})`);
    }
    return { placements, splines, warnings };
  },
};

function strip(a: WorldPoint, b: WorldPoint, width: number): WorldPoint[] {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const x = -(b[1] - a[1]) / length * width / 2, z = (b[0] - a[0]) / length * width / 2;
  return [[a[0] + x, a[1] + z], [b[0] + x, b[1] + z], [b[0] - x, b[1] - z], [a[0] - x, a[1] - z]];
}
