// Ported from Forge WebGL engine/terrain/terrainSplineMeshes.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import { splineToPolyline, type ForgeLandscapeSpline } from "./landscape.ts";
import { hasSegmentStructures } from "./roadStructureLines.ts";
import type { Vec3 } from "../../core/index.ts";
import { terrainFaceNormalAt, terrainHeightAt } from "./terrainHeightQuery.ts";
import type { WorldTerrainDocument } from "./terrainLoader.ts";
import { terrainSplineInLocalFrame, terrainSplineToWorld } from "./terrainSplineData.ts";
import { terrainTileWorldBounds, tileKey, type TerrainTileData, type WorldTerrainDef } from "./terrainTypes.ts";
import { worldTerrainActorPosition } from "./worldTerrainActor.ts";

/** Render/collision coordinates stay near the terrain centre, even in large worlds. */
export interface TerrainSplineMeshSource {
  splines: ForgeLandscapeSpline[];
  normalAt: (localX: number, localZ: number) => Vec3;
  ground?: { spacing: number; originX: number; originZ: number; heightAt: (localX: number, localZ: number) => number | null };
}

/** Walls, culverts and steps read the ground this far from their road's centre line, metres. */
const STRUCTURE_REACH = 14;

/** Only terrain-aligned mesh paths and what stands beside them need resident height data; never the whole grid. */
export function terrainSplineMeshTileKeys(def: WorldTerrainDef, roadModuleRadii?: ReadonlyMap<string, number>): string[] {
  const boxes = (def.splines ?? []).flatMap((stored) => {
    if (stored.hidden) return [];
    const spline = stored.coordinateSpace === "world" ? stored : terrainSplineToWorld(def, stored);
    // Rigid placement uses the default curve sampling; bent chains use 32.
    // Include both polylines so long curved segments cannot miss a normal tile.
    return [...splineToPolyline(spline), ...splineToPolyline(spline, spline.smooth ? 32 : 1)]
      .filter(({ segment }) => (segment.mesh?.enabled && segment.mesh.assetId && segment.mesh.alignToTerrain) || hasSegmentStructures(segment))
      .map(({ start, end, segment }) => {
        const { mesh } = segment;
        const radius = roadModuleRadii?.get(mesh?.assetId ?? "") ?? 0;
        const reach = def.spacing + Math.max(hasSegmentStructures(segment) ? STRUCTURE_REACH : 0, radius > 0 && mesh?.deform
          ? radius * Math.max(Math.abs(mesh.scale?.[0] ?? 1), Math.abs(mesh.scale?.[2] ?? 1))
            + Math.hypot(mesh.offset?.[0] ?? 0, mesh.offset?.[2] ?? 0)
          : 0);
        return {
          minX: Math.min(start.position[0], end.position[0]) - reach,
          maxX: Math.max(start.position[0], end.position[0]) + reach,
          minZ: Math.min(start.position[2], end.position[2]) - reach,
          maxZ: Math.max(start.position[2], end.position[2]) + reach,
        };
      });
  });
  return def.tiles.filter(({ key }) => {
    const [x, z] = key.split("_").map(Number) as [number, number];
    const tile = terrainTileWorldBounds(def, x, z);
    return boxes.some((box) => box.maxX >= tile.minX && box.minX <= tile.maxX && box.maxZ >= tile.minZ && box.minZ <= tile.maxZ);
  }).map(({ key }) => key);
}

/**
 * Capture a build's definition and exact normal data without touching live
 * residency, dirty revisions or files. Missing required tiles fail the build.
 * A runtime may fetch these temporary tiles without activating terrain/colliders.
 */
export async function prepareTerrainSplineMeshSource(
  document: WorldTerrainDocument,
  load?: (key: string) => Promise<TerrainTileData>,
  roadModuleRadii?: ReadonlyMap<string, number>,
): Promise<TerrainSplineMeshSource> {
  return terrainSplineMeshSource(await captureSplineTerrain(document, load, roadModuleRadii));
}

/** The serializable part of a spline build, limited to the aligned tiles. */
export async function captureSplineTerrain(
  document: WorldTerrainDocument,
  load?: (key: string) => Promise<TerrainTileData>,
  roadModuleRadii?: ReadonlyMap<string, number>,
): Promise<WorldTerrainDocument> {
  const def = structuredClone(document.def);
  const keys = terrainSplineMeshTileKeys(def, roadModuleRadii);
  const tiles = new Map<string, TerrainTileData>();
  let cursor = 0;
  let failed = false;
  await Promise.all(Array.from({ length: Math.min(4, keys.length) }, async () => {
    while (!failed && cursor < keys.length) {
      const key = keys[cursor++]!;
      try {
        const tile = document.tiles.get(key) ?? (load ? await load(key) : undefined);
        if (!tile) throw new Error(`Spline mesh requires terrain tile ${key}`);
        tiles.set(key, tile);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }));
  return { def, tiles };
}

export function terrainSplineMeshSource({ def, tiles }: WorldTerrainDocument): TerrainSplineMeshSource {
  const centre = worldTerrainActorPosition(def);
  const lookup = { tile: (tx: number, tz: number) => tiles.get(tileKey(tx, tz)) };
  return {
    splines: (def.splines ?? []).map((spline) => terrainSplineInLocalFrame(def, spline)),
    normalAt: (x, z) => {
      const normal = terrainFaceNormalAt(def, lookup, x + centre[0], z + centre[2]);
      if (!normal) throw new Error(`Spline mesh terrain normal unavailable at ${x + centre[0]}, ${z + centre[2]}`);
      return normal;
    },
    ground: {
      spacing: def.spacing, originX: def.origin[0] - centre[0], originZ: def.origin[2] - centre[2],
      heightAt: (x, z) => {
        const height = terrainHeightAt(def, lookup, x + centre[0], z + centre[2]);
        return height === null ? null : height - centre[1];
      },
    },
  };
}
