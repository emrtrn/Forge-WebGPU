import { Vector3, type Matrix4 } from "three/webgpu";
import { createRegionalLod, regionalLodLevels } from "../../engine/terrain/regionalLod.ts";
import type { RoadRenderDetail } from "../../engine/terrain/roadRenderQuality.ts";
import { createSurfaceQuery, type SurfaceRegion } from "../../engine/terrain/surfaceRegions.ts";
import { terrainHeightAt } from "../../engine/terrain/terrainHeightQuery.ts";
import type { TerrainLodDetail } from "../../engine/terrain/terrainLod.ts";
import { terrainSourceQueryDef, type TerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import type { WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { TerrainRegional } from "../materials/terrainRegional.ts";

export interface TerrainRegionOptions {
  /** Apply the experimental path material to this terrain layer only. */
  readonly roadLayer?: number;
  /** Defaults to the saved spline IDs, as in createRegionalTerrain. */
  readonly bakedSources?: ReadonlySet<string>;
  /** World-space XZ rectangles where a water bed requires a fixed topology. */
  readonly fixed?: TerrainLodDetail["fixed"];
  /** Extra vertical culling margin in metres for custom profiles without height metadata. */
  readonly margin?: number;
}

/** Terrain vertices are local to the datum. Profiles and their target heights stay fixed in the world. */
export function terrainRegionGeometry(
  def: WorldTerrainDef, source: TerrainRenderSource, regions: readonly SurfaceRegion[], options: TerrainRegionOptions,
  roadDetail?: RoadRenderDetail,
) {
  const baked = options.bakedSources ?? new Set(def.splines?.map(s => s.id));
  const profiles = regions.filter(r => !baked.has(r.source) && r.geometrySpacing !== undefined && r.geometrySpacing < def.spacing);
  if (!profiles.length && !options.fixed?.length) return null;

  const query = createSurfaceQuery(profiles);
  const local = terrainSourceQueryDef(source);
  const levels = profiles.reduce((max, r) => Math.max(max, regionalLodLevels(def.spacing, r.geometrySpacing!)), 0);
  const spacing = def.spacing / 2 ** levels;
  const range = Math.min(roadDetail?.geometryRange ?? 24 * def.spacing, 24 * def.spacing);
  const placed = new Vector3();
  const position = new Vector3();
  const compile = () => {
    const lod = createRegionalLod(profiles, def.spacing, placed.x, placed.z, placed.y, options.margin);
    return lod && { ...lod, range: range + 2 * def.spacing };
  };
  let lod = compile();
  const beds = () => options.fixed?.map(b => ({
    minX: b.minX - placed.x, minZ: b.minZ - placed.z,
    maxX: b.maxX - placed.x, maxZ: b.maxZ - placed.z, levels: b.levels,
  }));
  let fixed = beds();
  // No paint work here, even for a mixed source. The triangle lookup uses
  // the same base as the material and falls back to either copy on a seam.
  const base = { height: 0, geometrySpacing: def.spacing, paintSpacing: 0, weights: [] };
  const grid = levels ? new TerrainRegional({
    spacing,
    range,
    intersects: (minX, minZ, maxX, maxZ) => {
      const pad = 2 * spacing;
      return !!lod?.query({ minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad });
    },
    sampleDelta(x, z, surface) {
      const height = terrainHeightAt(local, source, x, z);
      if (height === null) {
        surface.height = Number.NEGATIVE_INFINITY;
        return 0;
      }
      base.height = height + placed.y;
      surface.height = query(x + placed.x, z + placed.z, base).height;
      return surface.height - base.height;
    },
  }) : null;
  return {
    grid,
    get lod() { return lod; },
    place(matrix: Matrix4, origin: Vector3) {
      position.setFromMatrixPosition(matrix).add(origin);
      if (position.equals(placed)) return false;
      placed.copy(position);
      lod = compile();
      fixed = beds();
      grid?.invalidate();
      return true;
    },
    detail(detail: TerrainLodDetail | null): TerrainLodDetail | null {
      if (!fixed?.length) return detail;
      const [maxX, maxZ] = source.extent;
      return { ...(detail ?? { minX: 0, minZ: 0, maxX, maxZ, levels: 0 }), fixed };
    },
    range(base: { min: number; max: number }) {
      const [maxX, maxZ] = source.extent;
      const bounds = lod?.query({ minX: 0, minZ: 0, maxX, maxZ });
      return bounds ? {
        min: Math.min(base.min, bounds.min) + bounds.lower,
        max: Math.max(base.max, bounds.max) + bounds.raise,
      } : base;
    },
  };
}
