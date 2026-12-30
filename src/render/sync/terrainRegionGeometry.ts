import { Vector3, type Matrix4 } from "three/webgpu";
import type { GeneratedGround } from "../../engine/terrain/generatedGround.ts";
import { createFootpaths } from "../../engine/terrain/footpaths.ts";
import { emptySnowUse } from "../../engine/terrain/snowUse.ts";
import { createRegionalLod, regionalLodLevels } from "../../engine/terrain/regionalLod.ts";
import type { RoadRenderDetail } from "../../engine/terrain/roadRenderQuality.ts";
import { createRoadTops, ROAD_KERB_STEP, ROAD_SNOW_BANK, ROAD_SNOW_SHOULDER, roadSnowLift, type RoadSnowGround, type RoadTops } from "../../engine/terrain/roadTops.ts";
import { smoothstep } from "../../engine/environment/surfaceResponse.ts";
import { createSurfaceQuery, type SurfaceRegion } from "../../engine/terrain/surfaceRegions.ts";
import { terrainHeightAt } from "../../engine/terrain/terrainHeightQuery.ts";
import type { TerrainLodDetail } from "../../engine/terrain/terrainLod.ts";
import { terrainSourceQueryDef, type TerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import type { WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { TerrainRegional } from "../materials/terrainRegional.ts";

export interface TerrainRegionOptions {
  /** Reconstructible inputs of World Builder's generated profiles only. */
  readonly paintGround?: GeneratedGround;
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
  roadDetail?: RoadRenderDetail, preview = false,
) {
  const select = (from: readonly SurfaceRegion[], bakedSources = options.bakedSources) => {
    const baked = bakedSources ?? new Set(def.splines?.map(s => s.id));
    return from.filter(r => !baked.has(r.source) && r.geometrySpacing !== undefined && r.geometrySpacing < def.spacing);
  };
  const depth = (from: readonly SurfaceRegion[]) => from.reduce((max, r) => Math.max(max, regionalLodLevels(def.spacing, r.geometrySpacing!)), 0);
  let profiles = select(regions);
  // Baked terrains may have no live displacement grid. Give the editor one
  // only while showing traffic, without publishing a new physics surface.
  const previewOnly = preview && !profiles.length;
  if (!profiles.length && !options.fixed?.length && !previewOnly) return null;

  let query = createSurfaceQuery(profiles);
  const local = terrainSourceQueryDef(source);
  const levels = previewOnly ? regionalLodLevels(def.spacing, .25) : depth(profiles);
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
  let roadSnow: RoadSnowGround | null = null;
  const hit = { strip: false, ...emptySnowUse() };
  const edgeHit = { x: 0, z: 0, distance: 0, top: 0, ...emptySnowUse() };
  const kerbHit = { x: 0, z: 0, distance: 0, top: 0 };
  const pathHit = emptySnowUse();
  let paths = createFootpaths(def);
  const roads = !paths.empty || !!def.splines?.some(s => !s.hidden && s.segments.some(segment => segment.mesh?.enabled));
  const displaced = (x: number, z: number) => {
    const height = terrainHeightAt(local, source, x, z);
    if (height === null) return null;
    base.height = height + placed.y;
    return query(x + placed.x, z + placed.z, base).height;
  };
  const grid = levels || previewOnly ? new TerrainRegional({
    roads,
    spacing,
    range,
    intersects: (minX, minZ, maxX, maxZ) => {
      const pad = 2 * spacing;
      return !!lod?.query({ minX: minX - pad, minZ: minZ - pad, maxX: maxX + pad, maxZ: maxZ + pad })
        || !!roadSnow?.tops.intersects(minX + placed.x - ROAD_SNOW_SHOULDER, minZ + placed.z - ROAD_SNOW_SHOULDER,
          maxX + placed.x + ROAD_SNOW_SHOULDER, maxZ + placed.z + ROAD_SNOW_SHOULDER)
        || (!paths.empty && paths.intersects(minX + placed.x - ROAD_SNOW_SHOULDER, minZ + placed.z - ROAD_SNOW_SHOULDER,
          maxX + placed.x + ROAD_SNOW_SHOULDER, maxZ + placed.z + ROAD_SNOW_SHOULDER));
    },
    sampleDelta(x, z, surface) {
      const height = displaced(x, z);
      if (height === null) {
        surface.height = Number.NEGATIVE_INFINITY;
        return 0;
      }
      surface.height = height;
      const delta = height - base.height;
      const wx = x + placed.x, wz = z + placed.z;
      if (roadSnow) {
        const { tops, baseAt } = roadSnow;
        hit.strip = false;
        const top = tops.topAt(wx, wz, hit);
        const lift = roadSnowLift(top, height);
        const edge = top === null || hit.strip ? tops.edgeAt(wx, wz, ROAD_SNOW_SHOULDER, -Infinity, edgeHit) : null;
        const beside = edge && roadSnowLift(edge.top, baseAt(edge.x, edge.z));
        if (edge && beside !== null) {
          surface.mask = 1 - smoothstep(0, ROAD_SNOW_SHOULDER, edge.distance);
          surface.lift = Math.max(lift ?? 0, beside * surface.mask);
        } else if (lift !== null) {
          surface.lift = lift;
          surface.mask = 1;
          const kerb = tops.edgeAt(wx, wz, ROAD_SNOW_BANK, top! + ROAD_KERB_STEP, kerbHit);
          const upper = kerb && roadSnowLift(kerb.top, baseAt(kerb.x, kerb.z));
          if (upper) surface.bank = Math.max(0, upper - lift) * (1 - smoothstep(0, ROAD_SNOW_BANK, kerb.distance));
        }
        if (top !== null && hit.profile && (lift !== null || hit.strip)) {
          surface.use = hit;
        } else if (edge && beside !== null && edgeHit.profile) {
          // Extend the edge frame onto bare ground. At a split track's inner
          // edge, outward from the built strip means towards the centre.
          const centre = tops.profiles[edgeHit.profile]?.centre ?? 0;
          const inner = centre > 0 && Math.abs(edgeHit.across) <= centre / 2 + .001;
          edgeHit.across += (edgeHit.across < 0 ? -1 : 1) * (inner ? -edge.distance : edge.distance);
          edgeHit.traffic = 0;
          surface.use = edgeHit;
        }
      }
      if (!paths.empty && (!surface.use || surface.use === edgeHit)) {
        const path = paths.useAt(wx, wz, ROAD_SNOW_SHOULDER, pathHit);
        if (path && (!surface.use || path.traffic > 0)) surface.use = path;
      }
      return delta;
    },
  }) : null;
  if (roads) grid?.setUseProfiles(paths.profiles);
  const ground = (tops: RoadTops): RoadSnowGround => ({
    tops, get paths() { return paths; },
    mesh: { get x() { return placed.x; }, get z() { return placed.z; }, step: spacing },
    baseAt: (x, z) => displaced(x - placed.x, z - placed.z),
  });
  let pathGround: RoadSnowGround | undefined;
  const refreshSplines = () => {
    paths = createFootpaths(def, roadSnow?.tops.profiles);
    if (grid && (roadSnow || !paths.empty || grid.useProfiles.length)) grid.setUseProfiles(paths.profiles);
  };
  return {
    grid, previewOnly, refreshSplines,
    get profiles() { return paths.profiles; },
    get roadSnow() {
      if (previewOnly || !grid) return null;
      if (roadSnow || paths.empty) return roadSnow;
      return pathGround ??= ground(createRoadTops([], [0, 0, 0]));
    },
    setRoadTops(tops: RoadTops | null) {
      if (!grid || (roadSnow?.tops ?? null) === tops) return;
      roadSnow = tops && ground(tops);
      refreshSplines();
    },
    get lod() { return lod; },
    /** The same sources after an edit: the grid, and the material reading it, stay. False when they need another grid. */
    replace(next: readonly SurfaceRegion[], { bakedSources }: TerrainRegionOptions): boolean {
      const selected = select(next, bakedSources);
      if (!selected.length || depth(selected) !== levels) return false;
      profiles = selected;
      query = createSurfaceQuery(profiles);
      lod = compile();
      grid?.invalidate();
      return true;
    },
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
