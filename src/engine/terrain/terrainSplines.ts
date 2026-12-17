// Ported from Forge WebGL engine/terrain/terrainSplines.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import { SplineCorridorIndex, splineToPolyline, type LandscapeSplineSubSegment, type RoadDitch } from "./landscape.ts";
import { roadPartOf, type RoadBakePart } from "./roadBake.ts";
import { DitchIndex } from "./roadDitch.ts";
import { validateLandscapeSplines } from "./landscapeSplineValidation.ts";
import { normalizeLandscapeBrushWeights } from "./landscapeBrush.ts";
import { createTerrainRegionPatches, splitTerrainRegion, terrainRegionGridBounds, type TerrainEditWorld, type TerrainUndoPatch, type TerrainVertexEdit } from "./terrainEdit.ts";
import { terrainTileWorldBounds, type WorldTerrainDef, type WorldTerrainSpline } from "./terrainTypes.ts";
export type { WorldTerrainSpline } from "./terrainTypes.ts";
export { terrainSplineToWorld, terrainSplineToLocal } from "./terrainSplineData.ts";
export type TerrainSplineEffect = "deform" | "paint" | "both";

/** A piece with the width and fade its paint covers. */
export function paintedPiece(piece: LandscapeSplineSubSegment): LandscapeSplineSubSegment {
  const { width, falloff } = piece.segment.paint ?? {};
  if (width === undefined && falloff === undefined) return piece;
  const own = { ...(width === undefined ? {} : { width }), ...(falloff === undefined ? {} : { falloff }) };
  return { ...piece, start: { ...piece.start, ...own }, end: { ...piece.end, ...own } };
}

const segmentDitches = ({ segment }: LandscapeSplineSubSegment): readonly RoadDitch[] => segment.deform?.ditches ?? [];

/** Declared corridor tiles plus seam neighbours, without requiring residency. */
export function terrainSplineTileKeys(def: WorldTerrainDef, spline: WorldTerrainSpline, effect: TerrainSplineEffect = "both"): string[] {
  const boxes = splineToPolyline(spline).filter(({ segment }) =>
    (effect !== "paint" && segment.deform?.enabled && (segment.deform.flatten || segment.deform.raiseTerrain || segment.deform.lowerTerrain))
    || (effect !== "deform" && segment.paint?.enabled && segment.paint.strength > 0 && def.layers.some((layer) => layer.id === segment.paint!.layerId)))
    .map((piece) => {
    const { start, end } = piece, painted = paintedPiece(piece);
    const reach = Math.max(...[piece, painted].map((one) =>
      Math.max(one.start.width, one.end.width) / 2 + Math.max(one.start.falloff, one.end.falloff)))
      + Math.max(0, ...(segmentDitches(piece).flatMap(({ width }) => width))) + def.spacing;
    return { minX: Math.min(start.position[0], end.position[0]) - reach, maxX: Math.max(start.position[0], end.position[0]) + reach,
      minZ: Math.min(start.position[2], end.position[2]) - reach, maxZ: Math.max(start.position[2], end.position[2]) + reach };
  });
  if (boxes.length === 0) return [];
  // Reject oversized synchronous transactions before they fetch a whole world.
  terrainRegionGridBounds(def, { minX: Math.min(...boxes.map((box) => box.minX)), maxX: Math.max(...boxes.map((box) => box.maxX)),
    minZ: Math.min(...boxes.map((box) => box.minZ)), maxZ: Math.max(...boxes.map((box) => box.maxZ)) });
  return def.tiles.filter(({ key }) => {
    const [x, z] = key.split("_").map(Number) as [number, number];
    const tile = terrainTileWorldBounds(def, x, z);
    return boxes.some((box) => box.maxX >= tile.minX && box.minX <= tile.maxX && box.maxZ >= tile.minZ && box.minZ <= tile.maxZ);
  }).map(({ key }) => key);
}

/**
 * Prepare one road/river-bed bake, sharing legacy corridor evaluation and paint
 * rules. Apply the returned patches as one terrain undo command. No render,
 * collider, streaming or persistence work happens here.
 */
export function createTerrainSplinePatches(
  world: TerrainEditWorld,
  spline: WorldTerrainSpline,
  effect: TerrainSplineEffect = "both",
  /**
   * Prepare a bake larger than one editor transaction allows in pieces
   * (`splitTerrainRegion`), for offline builders; the patches are the same.
   * Without it an oversized bake throws, as the editor wants. `pieceVertices`
   * sets the piece size (the transaction limit by default). `part` deforms only
   * the corridor's end caps or only its body, for roads baked together
   * (`roadBake.ts`). `hold` keeps that share of the ground, 0..1, where a
   * road already lies.
   */
  options: { split?: boolean; pieceVertices?: number; part?: RoadBakePart; hold?: (x: number, z: number) => number } = {},
): TerrainUndoPatch[] {
  if (spline.coordinateSpace !== "world") throw new Error("Terrain spline must use world coordinates");
  if (!["deform", "paint", "both"].includes(effect)) throw new Error("Invalid terrain spline effect");
  // Check without using the validator's rounded output: curve coordinates retain
  // their authored precision. Persistence migration will choose its own encoding.
  validateLandscapeSplines([spline]);
  const pieces = splineToPolyline(spline);
  const levelled = pieces.filter(({ segment }) =>
    segment.deform?.enabled && (segment.deform.flatten || segment.deform.raiseTerrain || segment.deform.lowerTerrain));
  const ground = new SplineCorridorIndex(levelled, world.def.spacing * 4);
  const partOf = roadPartOf(levelled), { part } = options;
  const deformAt = (x: number, z: number): ReturnType<SplineCorridorIndex["sample"]> => {
    const hit = effect === "paint" ? null : ground.sample(x, z);
    return hit && part && partOf(hit) !== part ? null : hit;
  };
  // The ends carry no ditch: it lies beside the road.
  const ditches = new DitchIndex(part === "ends" ? [] : levelled, world.def.spacing * 4);
  const layers = new Map(world.def.layers.map((layer, index) => [layer.id, index]));
  const paint = new SplineCorridorIndex(effect === "deform" ? [] : pieces.filter(({ segment }) =>
    segment.paint?.enabled && segment.paint.strength > 0 && layers.has(segment.paint.layerId)).map(paintedPiece), world.def.spacing * 4);
  const reaches = [effect === "paint" ? null : ground.reach, paint.reach, ...ditches.reaches].filter((reach) => reach !== null);
  if (reaches.length === 0) return [];
  const bounds = {
    minX: Math.min(...reaches.map((reach) => reach.minX)), minZ: Math.min(...reaches.map((reach) => reach.minZ)),
    maxX: Math.max(...reaches.map((reach) => reach.maxX)), maxZ: Math.max(...reaches.map((reach) => reach.maxZ)),
  };
  const edit: TerrainVertexEdit = {
    affects: (x, z) => deformAt(x, z) !== null || ditches.sample(x, z) !== null || paint.sample(x, z) !== null,
    sample: (x, z, height, weights) => {
      let nextHeight: number | undefined;
      let nextWeights: number[] | undefined;
      const terrain = deformAt(x, z), beside = ditches.sample(x, z);
      // Where the road itself holds the ground more firmly (past a ditch's end, round a bend) the ditch gives way.
      const ditch = beside && beside.influence >= (ground.sample(x, z)?.influence ?? 0) ? beside : null;
      if (ditch && effect !== "paint") {
        const share = ditch.influence * (1 - (options.hold?.(x, z) ?? 0)), target = ditch.level - world.def.origin[1];
        if (share > 0 && target !== height) nextHeight = Number((height + (target - height) * share).toFixed(4));
      } else if (terrain) {
        const config = terrain.segment.deform!;
        const target = terrain.start.position[1] + (terrain.end.position[1] - terrain.start.position[1]) * terrain.t
          + (config.targetOffset ?? 0) - world.def.origin[1];
        const delta = target - height;
        if ((delta > 0 && (config.flatten || config.raiseTerrain)) || (delta < 0 && (config.flatten || config.lowerTerrain))) {
          const share = terrain.influence * (1 - (options.hold?.(x, z) ?? 0));
          if (share > 0) nextHeight = Number((height + delta * share).toFixed(4));
        }
      }
      const raise = (layer: number, target: number): void => {
        const from = nextWeights ?? weights;
        if (target <= from[layer]! + 1e-6) return;
        const otherTotal = from.reduce((sum, value, index) => sum + (index === layer ? 0 : value), 0);
        nextWeights = from.map((value, index) => index === layer ? target : otherTotal > 0 ? value / otherTotal * (1 - target) : 0);
        normalizeLandscapeBrushWeights(nextWeights);
      };
      const colour = paint.sample(x, z);
      if (colour) {
        const config = colour.segment.paint!, layer = layers.get(config.layerId)!;
        raise(layer, Math.min(1, weights[layer]! + Math.min(1, colour.influence * config.strength)));
      }
      const earth = effect === "deform" ? undefined : ditch?.segment.paint;
      if (earth?.enabled && layers.has(earth.layerId)) raise(layers.get(earth.layerId)!, ditch!.paint * earth.strength);
      return { ...(nextHeight === undefined ? {} : { height: nextHeight }), ...(nextWeights === undefined ? {} : { weights: nextWeights }) };
    },
  };
  return options.split
    ? splitTerrainRegion(world.def, bounds, options.pieceVertices).flatMap((piece) => createTerrainRegionPatches(world, piece, edit))
    : createTerrainRegionPatches(world, bounds, edit);
}
