// What a wheel meets on a generated road (roads plan PRI.8c): a soft road (mud, sand) sinks and takes tracks, an earth
// road turns to mud as the World Environment soaks it. It answers like terrain (terrainSurface.ts), so grip, sinking
// and tracks need nothing of their own; a road whose surface neither is soft nor turns soft keeps its collider's material.
import { LAYER_WEATHER_DEFAULTS } from "../environment/layerWeather.ts";
import { wetShare } from "../environment/surfaceResponse.ts";
import { TerrainSurfaceSampler, type TerrainContactWeather } from "./terrainSurface.ts";
import { resolveTerrainPhysicalMaterial, type TerrainPhysicalMaterialOverrides } from "./terrainPhysicalMaterial.ts";
import type { Vec3 } from "../../core/index.ts";

export interface RoadSurface {
  readonly material: string | null;
  /** The material it turns into when soaked; null keeps its own. */
  readonly wet: string | null;
  /** Depth of the soft layer over the compacted bed, metres; 0 keeps the material's own. */
  readonly softDepth: number;
}

// A road's snow is a covering on its surface, without depth (surfaceWeather.ts).
const NO_SNOW = Object.freeze({ ...LAYER_WEATHER_DEFAULTS, snowAccept: 0 });
const UP: Vec3 = [0, 1, 0];

const soft = (id: string | null): boolean => (resolveTerrainPhysicalMaterial(id).deformation?.maxDepth ?? 0) > 0;

/** Whether the road differs from a collider of its material. */
export const roadSurfaceResponds = ({ material, wet }: RoadSurface): boolean => soft(material) || (wet !== null && wet !== material);

export function createRoadSurfaceSampler(road: RoadSurface, readWeather: () => TerrainContactWeather | null): TerrainSurfaceSampler {
  const wet = road.wet !== road.material ? road.wet : null;
  const depth: TerrainPhysicalMaterialOverrides | undefined = road.softDepth > 0 ? { maxDepth: road.softDepth } : undefined;
  const layers = wet === null ? [road.material] : [road.material, wet];
  const soaked = (point: Readonly<Vec3>): number => {
    const weather = wet === null ? null : readWeather();
    if (!weather || weather.surface.wetness <= 0 || weather.submerged?.(point) || weather.sheltered?.(point, UP)) return 0;
    return weather.surface.wetness * wetShare(UP, weather.wind ?? null, weather.settings);
  };
  return new TerrainSurfaceSampler({
    physicalMaterials: layers,
    physicalMaterialOverrides: layers.map((id) => (soft(id) ? depth : undefined)),
    layerWeather: layers.map(() => NO_SNOW),
    weightsAt(point, out) {
      const share = soaked(point);
      out.length = layers.length;
      out[0] = 1 - share;
      if (wet !== null) out[1] = share;
      return true;
    },
  });
}
