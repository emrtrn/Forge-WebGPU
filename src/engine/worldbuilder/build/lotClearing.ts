/**
 * Open ground in the forest where a settlement really stands (PSL.4 slice C):
 * its used lots, its building pads with their steps, its footpaths and its
 * square's tree. The cover paints the forest as if no settlement was there;
 * this turns the forest floor back into open ground on and just round those,
 * and the wood between them stays. Roads need none, as their own paint keeps the
 * plants off, except the spans of their bridges, which leave the ground unpainted.
 * Changes paint only.
 */
import type { TerrainTileData, WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import { distanceField, gridSpecForBounds, type DistanceSource } from "../field.ts";
import { smoothstep } from "../geologyLandformMath.ts";
import type { WorldPoint } from "../normalize.ts";
import type { WorldRecipe } from "../recipe.ts";

/** Fully open this far past a lot, then fading to the forest over the second, metres. */
const CLEAR = [3, 5] as const;
/** Room for the settlement's own tree, metres. */
const TREE_ROOM = 5;

export function lotClearingSources(
  recipe: WorldRecipe, splines: NonNullable<WorldTerrainDef["splines"]>, trees: readonly WorldPoint[],
): DistanceSource[] {
  const { parcels, pads } = recipe.generated;
  return [
    // A lot nothing was built on keeps its wood.
    ...parcels.filter(({ role, partOf }) => role !== undefined || partOf !== undefined).map(({ polygon }): DistanceSource => ({ kind: "polygon", polygon })),
    ...pads.map(({ polygon }): DistanceSource => ({ kind: "polygon", polygon })),
    ...pads.flatMap(({ stairs }) => stairs ?? []).map(({ foot, head, width }): DistanceSource => ({ kind: "polyline", points: [foot, head], radii: [width / 2, width / 2] })),
    ...splines.filter(({ id }) => id.startsWith("wb-path-")).map(({ points }): DistanceSource => ({
      kind: "polyline", points: points.map(({ position }): WorldPoint => [position[0]!, position[2]!]), radii: points.map(({ width }) => width / 2),
    })),
    ...splines.filter(({ id }) => id.startsWith("wb-road-")).flatMap(({ points, segments }) => segments.filter(({ deform }) => !deform?.enabled).map((segment): DistanceSource => {
      const ends = [segment.startPointId, segment.endPointId].map((id) => points.find((point) => point.id === id)!);
      return { kind: "polyline", points: ends.map(({ position }): WorldPoint => [position[0]!, position[2]!]), radii: ends.map(({ width }) => width / 2) };
    })),
    ...trees.map((position): DistanceSource => ({ kind: "point", position, radius: TREE_ROOM })),
  ];
}

const pointsOf = (source: DistanceSource): readonly WorldPoint[] =>
  source.kind === "point" ? [source.position] : source.kind === "polygon" ? source.polygon : source.points;

/** Moves the `layer`'s paint to `open` on and round the sources: the forest of a lot, the rock under a geology formation. */
export function clearLayer(
  def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, sources: readonly DistanceSource[], layer: string, open: string,
): void {
  const from = def.layers.findIndex(({ id }) => id === layer), to = def.layers.findIndex(({ id }) => id === open);
  if (from < 0 || to < 0 || from === to) return;
  const { origin, spacing, tileQuads } = def;
  const reach = CLEAR[0] + CLEAR[1];
  // Each tile's own vertices are the field's cell centres, so a shared edge reads the same on both sides.
  for (const tile of tiles.values()) {
    const x0 = origin[0] + tile.x * tileQuads * spacing, z0 = origin[2] + tile.z * tileQuads * spacing, span = tileQuads * spacing;
    const near = sources.filter((source) => {
      const points = pointsOf(source), room = reach + TREE_ROOM;
      const xs = points.map(([x]) => x), zs = points.map(([, z]) => z);
      return Math.max(...xs) + room >= x0 && Math.min(...xs) - room <= x0 + span && Math.max(...zs) + room >= z0 && Math.min(...zs) - room <= z0 + span;
    });
    if (!near.length) continue;
    const half = spacing / 2;
    const distance = distanceField(gridSpecForBounds({ min: [x0 - half, z0 - half], max: [x0 + span + half, z0 + span + half] }, spacing), near, reach);
    const offset = (layer: number): number => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4;
    for (let vertex = 0; vertex < tile.size * tile.size; vertex += 1) {
      const cleared = 1 - smoothstep((distance.values[vertex]! - CLEAR[0]) / CLEAR[1]);
      const at = vertex * 4 + offset(from), moved = Math.round(tile.weights[at]! * cleared);
      if (moved === 0) continue;
      tile.weights[at] = tile.weights[at]! - moved;
      tile.weights[vertex * 4 + offset(to)] = tile.weights[vertex * 4 + offset(to)]! + moved;
    }
  }
}
