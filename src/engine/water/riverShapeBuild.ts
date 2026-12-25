import { splineToPolyline, type ForgeLandscapeSpline } from "../terrain/landscape.ts";
import { terrainSplineInLocalFrame, terrainSplineToWorld } from "../terrain/terrainSplineData.ts";
import { parseTileKey, terrainTileWorldBounds, type TerrainSpline, type WorldTerrainDef } from "../terrain/terrainTypes.ts";
import { worldTerrainActorPosition } from "../terrain/worldTerrainActor.ts";
import { buildRiverWaterRibbon, RIVER_BANK_REACH } from "./riverRibbon.ts";
import { RIVER_SURFACE_TRIANGLES } from "./riverSurface.ts";

export function sourceSplines(def: WorldTerrainDef) {
  return (def.splines ?? []).map((spline) => spline.coordinateSpace === "world" ? spline : terrainSplineToWorld(def, spline));
}

/** Tiles under the river's strip and `margin` metres past its widest bank. */
export function riverTiles(def: WorldTerrainDef, spline: ForgeLandscapeSpline, widthScale: number, margin = 0) {
  const reaches = splineToPolyline(spline, 24).map(({ start, end }) => {
    const radius = Math.max(start.width, end.width) * widthScale + RIVER_BANK_REACH + def.spacing + margin;
    return {
      minX: Math.min(start.position[0], end.position[0]) - radius,
      maxX: Math.max(start.position[0], end.position[0]) + radius,
      minZ: Math.min(start.position[2], end.position[2]) - radius,
      maxZ: Math.max(start.position[2], end.position[2]) + radius,
    };
  });
  return def.tiles.filter(({ key }) => {
    const coordinates = parseTileKey(key);
    if (!coordinates) return false;
    const tile = terrainTileWorldBounds(def, coordinates.x, coordinates.z);
    return reaches.some((reach) => reach.maxX >= tile.minX && reach.minX <= tile.maxX && reach.maxZ >= tile.minZ && reach.minZ <= tile.maxZ);
  }).map(({ key }) => key);
}

interface RiverShapeData {
  surfaceOffset: number;
  widthScale: number;
  localFlow: boolean;
  waterfalls: { enabled: boolean; width: number };
}

/** Take the local frame before reading tiles. The bed and the ocean mouth are known after the read. */
export function prepareRiverShape(def: WorldTerrainDef, worldSpline: TerrainSpline, data: RiverShapeData) {
  const spline = terrainSplineInLocalFrame(def, worldSpline);
  const anchor = worldTerrainActorPosition(def);
  return (mouth: boolean, heightAt: (x: number, z: number) => number | null) => {
    const first = spline.points[0];
    if (!first) return null;
    const a = worldSpline.points.at(-2), b = worldSpline.points.at(-1);
    const inlet = !worldSpline.smooth && a && b && a.width === b.width;
    const buildRibbon = (sampleSpacing: number) => buildRiverWaterRibbon(spline, {
      inlet: !!inlet && mouth,
      surfaceLevel: first.position[1] + data.surfaceOffset, widthScale: data.widthScale, localFlow: data.localFlow, sampleSpacing,
      ...(data.waterfalls.enabled ? { falls: { width: data.waterfalls.width } } : {}),
      heightAt: (x, z) => {
        const height = heightAt(x + anchor[0], z + anchor[2]);
        return height === null ? null : height - anchor[1];
      },
    });
    const finest = Math.min(def.spacing, 1.25);
    let ribbon = buildRibbon(finest);
    // A long wide river keeps its water on a coarser ribbon.
    for (let spacing = finest; ribbon.indices.length / 3 > RIVER_SURFACE_TRIANGLES && spacing < 4;) {
      spacing *= 1.05 * Math.sqrt(ribbon.indices.length / 3 / RIVER_SURFACE_TRIANGLES);
      ribbon = buildRibbon(spacing);
    }
    if (!ribbon.indices.length || !ribbon.bedDepths.some((depth) => depth > 0)) return null;
    // The ocean needs the last reach even before it opens the mouth.
    return { ribbon, origin: anchor, inlet: inlet ? { a, b } : null };
  };
}
