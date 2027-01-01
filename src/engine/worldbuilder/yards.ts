/**
 * Painted ground round the buildings of a settlement (PSL.14), from its outlines instead of 2 m vertices. Every
 * pad keeps its soil; a house in a fenced garden gets a narrower trodden edge and a path from its gate to its door.
 * Runs after the fences. Pure and deterministic.
 */
import type { GroundArea } from "../terrain/groundAreas.ts";
import { buildingFootprint } from "./furniture.ts";
import { modelsByAsset } from "./buildingModels.ts";
import { stablePick } from "./generatedModels.ts";
import type { WorldPoint } from "./normalize.ts";
import type { StageInput } from "./stage.ts";
import { fencePlacementPrefix, lotObstacles } from "./stages/fences.ts";

const PATH_WIDTH = [1.2, 1.5] as const;
/** Trodden soil along a garden house's walls, metres. */
const HOUSE_EDGE = [0.8, 1.2] as const;
/** The path starts this far outside the gate, under the road's own edge. */
const PATH_LEAD = 1;
/** How far a path may swing off the straight line, metres. */
const PATH_BEND = 0.2;
const SOIL_FADE = 0.5;
const PATH_FADE = 0.35;

export interface YardLayers { readonly soil: string; readonly path: string }

export function planYardGround(input: StageInput, layers: YardLayers): GroundArea[] {
  const { recipe, profile, layout } = input;
  const { pads, parcels } = recipe.generated;
  const models = modelsByAsset(input.buildingModels), { entrances } = lotObstacles(input);
  const placed = new Map(layout.instances.flatMap(({ assetId, placements }) => placements.flatMap(placement =>
    placement.id === undefined ? [] : [[placement.id, { assetId, placement }] as const])));
  const soil: GroundArea[] = [], paths: GroundArea[] = [], own = new Set<string>();
  for (const host of parcels) {
    if (host.partOf !== undefined || host.role === undefined || host.placement === undefined || !profile?.roles[host.role]?.fence) continue;
    const pick = (what: string, [from, to]: readonly [number, number]): number => from + (to - from) * stablePick(`${recipe.seed}/yard/${host.id}/${what}`);
    const house = placed.get(host.placement), pad = pads.filter(({ id, building }) => (building ?? id) === host.placement);
    // Terraces and walled pads fill the ground their walls hold.
    if (house && pad.length === 1 && !pad[0]!.walls?.length) {
      const { center, face, footprint } = buildingFootprint(house.assetId, house.placement, models.get(house.assetId));
      own.add(pad[0]!.id);
      soil.push({ id: `soil-${host.id}`, layer: layers.soil, fade: SOIL_FADE, polygon: grown(footprint, center, face, pick("edge", HOUSE_EDGE)) });
    }
    const gate = gateOf(placed.get(`${fencePlacementPrefix(host.id)}-1`)?.placement), door = entrances.get(host.placement);
    if (!gate || !door) continue;
    paths.push({ id: `path-${host.id}`, layer: layers.path, fade: PATH_FADE,
      polygon: pathOutline(gate, door, pick("width", PATH_WIDTH), pick("bend", [-PATH_BEND, PATH_BEND])) });
  }
  return [
    ...pads.filter(({ id }) => !own.has(id)).map(({ id, polygon }): GroundArea => ({ id: `pad-${id}`, layer: layers.soil, polygon: rounded(polygon), fade: SOIL_FADE })),
    ...soil, ...paths,
  ];
}

/** The corners of a footprint pushed out along its own sides. */
function grown(footprint: readonly WorldPoint[], [cx, cz]: WorldPoint, [fx, fz]: WorldPoint, by: number): WorldPoint[] {
  return rounded(footprint.map(([x, z]): WorldPoint => {
    const along = Math.sign((x - cx) * fx + (z - cz) * fz) * by, across = Math.sign((x - cx) * fz - (z - cz) * fx) * by;
    return [x + fx * along + fz * across, z + fz * along - fx * across];
  }));
}

/** The middle of a fence's gate; null without one. */
function gateOf(fence: StageInput["layout"]["instances"][number]["placements"][number] | undefined): WorldPoint | null {
  const points = fence?.points, at = points?.findIndex(({ next }) => next === "gate") ?? -1;
  if (!fence || !points || at < 0) return null;
  const [a, b] = [points[at]!.at, points[(at + 1) % points.length]!.at], [x, , z] = fence.position;
  return [x + (a[0] + b[0]) / 2, z + (a[2] + b[2]) / 2];
}

/** A strip from just outside the gate to the door, in a slight bow. */
export function pathOutline(gate: WorldPoint, door: WorldPoint, width: number, bend: number): WorldPoint[] {
  const length = Math.hypot(door[0] - gate[0], door[1] - gate[1]) || 1;
  const [dx, dz] = [(door[0] - gate[0]) / length, (door[1] - gate[1]) / length];
  const at = (along: number, side: number): WorldPoint => {
    const t = Math.min(1, Math.max(0, along / length)), off = Math.sin(t * Math.PI) * bend + side * width / 2;
    return [gate[0] + dx * along - dz * off, gate[1] + dz * along + dx * off];
  };
  const stops = [-PATH_LEAD, 0, ...[0.25, 0.5, 0.75].map(t => t * length), length];
  return rounded([...stops.map(along => at(along, -1)), ...stops.reverse().map(along => at(along, 1))]);
}

const rounded = (polygon: readonly (readonly [number, number])[]): WorldPoint[] => polygon.map(([x, z]) => [Number(x.toFixed(3)), Number(z.toFixed(3))]);
