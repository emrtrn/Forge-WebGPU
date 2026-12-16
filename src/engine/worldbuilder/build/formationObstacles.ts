import { SplineCorridorIndex, splineToPolyline } from "../../terrain/landscape.ts";
import { padBounds, padWeight, type TerrainPad } from "../../terrain/terrainPads.ts";
import type { WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import type { WorldPoint } from "../normalize.ts";
import { FORMATION_FRONT, formationPoint, type FormationModule } from "../geologyFormations.ts";

export function formationObstacles(splines: NonNullable<WorldTerrainDef["splines"]>, pads: readonly TerrainPad[]) {
  // Extend by the maximum distance from a point on the footprint to its nearest sample.
  const margin = Math.SQRT1_2;
  const roads = new SplineCorridorIndex(splines.filter((spline) => spline.coordinateSpace === "world").flatMap((spline) =>
    splineToPolyline(spline).map(({ segment, start, end }) => ({
      segment, start: { ...start, width: start.width + 2 * margin }, end: { ...end, width: end.width + 2 * margin },
    }))), 16);
  const padded = pads.map((pad) => ({ ...pad, falloff: margin })).map((pad) => ({ pad, box: padBounds(pad, 0) }));
  const pointBlocked = ([x, z]: WorldPoint): boolean =>
    roads.sample(x, z) !== null || padded.some(({ pad, box }) =>
      x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ && padWeight(pad, x, z) > 0);
  const moduleBlocked = (module: FormationModule): boolean => {
    const depth = module.depth + FORMATION_FRONT;
    const nx = Math.ceil(module.length), nz = Math.ceil(depth);
    for (let i = 0; i <= nx; i += 1) {
      for (let j = 0; j <= nz; j += 1) {
        const point = formationPoint(module, (i / nx - 0.5) * module.length, FORMATION_FRONT - depth * j / nz);
        if (pointBlocked(point)) return true;
      }
    }
    return false;
  };
  return { pointBlocked, moduleBlocked };
}
