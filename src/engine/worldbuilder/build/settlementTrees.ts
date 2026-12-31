// A paved square owns the planting spots and their finished levels. Older
// settlements keep their single tree on clear ground near the centre.

import { padWeight } from "../../terrain/terrainPads.ts";
import type { WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { stablePick } from "../generatedModels.ts";
import { oceanLandDistance } from "../island.ts";
import type { WorldPoint } from "../normalize.ts";
import type { WorldRecipe } from "../recipe.ts";
import { squareFrames, squareLayout } from "../squareLayout.ts";
import { briefToWorld, type WorldBrief } from "../worldBrief.ts";
import type { ScatterPlacement } from "./temporarySteps.ts";

export const SETTLEMENT_TREE_ROLE = "vegetation.tree";

function tree(id: string, at: WorldPoint, y?: number): ScatterPlacement {
  return {
    role: SETTLEMENT_TREE_ROLE, variant: null, id, name: "Tree", at, rotationYDeg: Math.round(stablePick(`${id}/yaw`) * 360),
    scale: Number((0.9 + stablePick(`${id}/scale`) * 0.3).toFixed(2)), collision: true, pick: stablePick(id),
    ...(y === undefined ? {} : { y }),
  };
}

const SQUARE_ROLE = "open.square";
/** Clear of a building's pad (room for an old tree's crown, or at least its trunk), a road's centre line, the water's edge, metres. */
const CLEAR = { pad: [8, 4], road: 8, water: 6 } as const;
const RING = { first: 8, step: 4, last: 80, spots: 16 } as const;

function segmentDistance([x, z]: WorldPoint, a: readonly number[], b: readonly number[]): number {
  const [ax, az, bx, bz] = [a[0]!, a[2]!, b[0]!, b[2]!];
  const length = (bx - ax) ** 2 + (bz - az) ** 2;
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / length));
  return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
}

export function settlementTrees(
  brief: WorldBrief, terrain: BriefTerrain, recipe: WorldRecipe, splines: NonNullable<WorldTerrainDef["splines"]>,
): { placements: ScatterPlacement[]; warnings: string[] } {
  const placements: ScatterPlacement[] = [], warnings: string[] = [];
  if (!brief.models.some((model) => model.role === SETTLEMENT_TREE_ROLE)) return { placements, warnings };
  const padsOf = (falloff: number) => recipe.generated.pads.map((pad) => ({ polygon: pad.polygon, height: pad.height, falloff }));
  const roads = splines.flatMap((spline) => spline.points.slice(1).map((point, i) => [spline.points[i]!.position, point.position] as const));
  const clear = (pads: ReturnType<typeof padsOf>) => (at: WorldPoint): boolean => {
    if (pads.some((pad) => padWeight(pad, at[0], at[1]) > 0)) return false;
    if (roads.some(([a, b]) => segmentDistance(at, a, b) < CLEAR.road)) return false;
    const river = terrain.water(at[0], at[1]), lake = terrain.lake(at[0], at[1]);
    if (river && river.distance < river.halfWidth + CLEAR.water) return false;
    if (lake && lake.inside > -CLEAR.water) return false;
    return !terrain.ocean || oceanLandDistance(terrain.ocean, ...at) > CLEAR.water;
  };
  for (const settlement of brief.settlements) {
    const planted = squareFrames(recipe.generated.pads, settlement.id)
      .flatMap(frame => squareLayout(frame, settlement.type === "village").trees);
    if (planted.length) {
      planted.forEach(({ at, y }, i) => placements.push(tree(`${settlement.id}-tree${i ? "-" + (i + 1) : ""}`, at, y)));
      continue;
    }
    const centre = recipe.generated.sites.find((site) => site.settlement === settlement.id)?.center ?? briefToWorld(brief, settlement.center);
    const square = recipe.generated.parcels.find((parcel) => parcel.settlement === settlement.id && parcel.role === SQUARE_ROLE && parcel.partOf === undefined);
    const spots: WorldPoint[] = [];
    if (square) spots.push([0, 1].map((axis) => square.polygon.reduce((sum, point) => sum + point[axis]!, 0) / square.polygon.length) as unknown as WorldPoint);
    for (let reach: number = RING.first; reach <= RING.last; reach += RING.step) {
      const turn = stablePick(`${settlement.id}/${reach}`) * Math.PI * 2;
      for (let spot = 0; spot < RING.spots; spot += 1) {
        const angle = turn + (spot * Math.PI * 2) / RING.spots;
        spots.push([centre[0] + Math.cos(angle) * reach, centre[1] + Math.sin(angle) * reach]);
      }
    }
    const at = CLEAR.pad.map((room) => spots.find(clear(padsOf(room)))).find((spot) => spot !== undefined);
    if (!at) { warnings.push(`settlement ${settlement.id}: no clear spot for its tree`); continue; }
    placements.push(tree(`${settlement.id}-tree`, at));
  }
  return { placements, warnings };
}
