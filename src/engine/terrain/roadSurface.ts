// What a wheel meets on a generated road (roads plan PRI.8c): a soft road (mud, sand) sinks and takes tracks, an earth
// road turns to mud as the World Environment soaks it or water stands on it. It answers like terrain (terrainSurface.ts), so grip, sinking
// and tracks need nothing of their own. Hard roads keep the collider's material outside snow patches.
import { LAYER_WEATHER_DEFAULTS } from "../environment/layerWeather.ts";
import { wetShare } from "../environment/surfaceResponse.ts";
import { TerrainSurfaceSampler, type TerrainContactWeather } from "./terrainSurface.ts";
import { resolveTerrainPhysicalMaterial, type TerrainPhysicalMaterialOverrides } from "./terrainPhysicalMaterial.ts";
import type { Vec3 } from "../../core/index.ts";
import { snowTrackReader, type SnowWear, type WheelSnow } from "../environment/snowTraffic.ts";
import { emptySnowUse } from "./snowUse.ts";
import { ROAD_SNOW_SHOULDER, roadSnowLift, type RoadSnowGround } from "./roadTops.ts";

export interface RoadSurface {
  readonly material: string | null;
  /** The material it turns into when soaked; null keeps its own. */
  readonly wet: string | null;
  /** Depth of the soft layer over the compacted bed, metres; 0 keeps the material's own. */
  readonly softDepth: number;
}

const UP: Vec3 = [0, 1, 0];

const soft = (id: string | null): boolean => (resolveTerrainPhysicalMaterial(id).deformation?.maxDepth ?? 0) > 0;

/** The material as a thin layer over the road's compacted bed: a wheel rolls as much easier as there is less of it. */
function thinLayer(id: string | null, softDepth: number): TerrainPhysicalMaterialOverrides | undefined {
  const { deformation, vehicle } = resolveTerrainPhysicalMaterial(id), full = deformation?.maxDepth ?? 0;
  if (!(full > 0) || !(softDepth > 0)) return undefined;
  const rolling = vehicle?.rollingResistance;
  return { maxDepth: softDepth, ...(rolling === undefined ? {} : { rollingResistance: rolling * Math.min(1, softDepth / full) }) };
}

/** Whether the road differs from a collider of its material. */
export const roadSurfaceResponds = ({ material, wet }: RoadSurface): boolean => soft(material) || (wet !== null && wet !== material);

const wear = snowTrackReader();
const corner = { ...emptySnowUse(), strip: false };
const a = { depth: 0, packing: 0 }, b = { ...a }, c = { ...a };

function cornerSnow(ground: RoadSnowGround, depth: number, x: number, z: number, weather: SnowWear, out: WheelSnow): void {
  const { tops, paths, tracks } = ground;
  corner.strip = false;
  if (tops.topAt(x, z, corner) !== null && corner.profile) {
    out.depth = wear(tracks, depth, corner, tops.profiles[corner.profile], x, z, weather, out);
    return;
  }
  out.packing = 0;
  out.depth = paths && !paths.empty && paths.useAt(x, z, ROAD_SNOW_SHOULDER, corner)
    ? wear(tracks, depth, corner, paths.profiles[corner.profile], x, z, weather) : depth;
}

/** Interpolate support and packing on the same drawn triangle. Scratch valid until the next read. */
export function wornGroundSnow(ground: RoadSnowGround | null, depth: number, x: number, z: number, weather: SnowWear): WheelSnow | null {
  if (!ground?.tracks || !weather.amount) return null;
  if (!ground.mesh) {
    cornerSnow(ground, depth, x, z, weather, a);
    return a;
  }
  const { x: ox, z: oz, step } = ground.mesh;
  const col = Math.floor((x - ox) / step), row = Math.floor((z - oz) / step);
  const u = (x - ox) / step - col, v = (z - oz) / step - row, far = u + v > 1;
  const x0 = ox + col * step, z0 = oz + row * step;
  cornerSnow(ground, depth, x0 + step, z0, weather, b);
  cornerSnow(ground, depth, x0, z0 + step, weather, c);
  cornerSnow(ground, depth, far ? x0 + step : x0, far ? z0 + step : z0, weather, a);
  const blend = (a: number, b: number, c: number) =>
    far ? a + (c - a) * (1 - u) + (b - a) * (1 - v) : a + (b - a) * u + (c - a) * v;
  a.depth = blend(a.depth, b.depth, c.depth);
  a.packing = blend(a.packing, b.packing, c.packing);
  return a;
}

export function createRoadSurfaceSampler(
  road: RoadSurface, readWeather: () => TerrainContactWeather | null, readGround?: () => RoadSnowGround | null,
): TerrainSurfaceSampler {
  const point = {
    position: UP as Readonly<Vec3>, normal: UP, snowNormalY: 1, hollow: 0,
    ground: null as RoadSnowGround | null,
    wornSnow(depth: number, weather: SnowWear) {
      return wornGroundSnow(this.ground, depth, this.position[0], this.position[2], weather);
    },
  };
  const wet = road.wet !== road.material ? road.wet : null;
  const layers = wet === null ? [road.material] : [road.material, wet];
  const soaked = (point: Readonly<Vec3>): number => {
    const weather = wet === null ? null : readWeather();
    if (weather?.submerged?.(point)) return 1;
    if (!weather || weather.surface.wetness <= 0 || weather.sheltered?.(point, UP)) return 0;
    return weather.surface.wetness * wetShare(UP, weather.wind ?? null, weather.settings);
  };
  return new TerrainSurfaceSampler({
    physicalMaterials: layers,
    physicalMaterialOverrides: layers.map((id) => thinLayer(id, road.softDepth)),
    layerWeather: layers.map(() => LAYER_WEATHER_DEFAULTS),
    weatherPointAt(position) {
      const ground = readGround?.();
      if (!ground) return null;
      const [x, y, z] = position;
      const top = ground.tops.topAt(x, z);
      if (top === null || roadSnowLift(top, ground.baseAt(x, z), y) === null) return null;
      point.ground = ground;
      point.position = position;
      return point;
    },
    weightsAt(point, out) {
      const share = soaked(point);
      out.length = layers.length;
      out[0] = 1 - share;
      if (wet !== null) out[1] = share;
      return true;
    },
  }, readWeather);
}
