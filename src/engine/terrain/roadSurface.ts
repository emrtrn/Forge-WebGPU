// What a wheel meets on a generated road (roads plan PRI.8c): a soft road (mud, sand) sinks and takes tracks, an earth
// road turns to mud as the World Environment soaks it or water stands on it. It answers like terrain (terrainSurface.ts), so grip, sinking
// and tracks need nothing of their own. Hard roads keep the collider's material outside snow patches.
import { LAYER_WEATHER_DEFAULTS } from "../environment/layerWeather.ts";
import { wetShare } from "../environment/surfaceResponse.ts";
import { TerrainSurfaceSampler, type TerrainContactWeather } from "./terrainSurface.ts";
import { resolveTerrainPhysicalMaterial, type TerrainPhysicalMaterialOverrides } from "./terrainPhysicalMaterial.ts";
import type { Vec3 } from "../../core/index.ts";
import { snowTrackReader, type SnowWear, type WheelSnow } from "../environment/snowTraffic.ts";
import { createSnowFrame } from "./snowFrame.ts";
import { deckAt } from "./deckSnow.ts";
import { emptySnowUse } from "./snowUse.ts";
import { roadSnowLift, type RoadSnowGround } from "./roadTops.ts";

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
const frame = createSnowFrame();
const a = { depth: 0, packing: 0 }, b = { ...a }, c = { ...a };

const deckHit = { strip: false, ...emptySnowUse() };
function cornerSnow(ground: RoadSnowGround, depth: number, x: number, z: number, weather: SnowWear, out: WheelSnow, deck: boolean): void {
  // The prepared terrain profile is the riverbed's. Read the road itself on the upper level.
  const corner = deck ? (ground.tops.topAt(x, z, deckHit) === null ? null : deckHit) : frame(ground, x, z);
  out.packing = 0;
  out.depth = corner ? wear(ground.tracks, depth, corner, (ground.paths?.profiles ?? ground.tops.profiles)[corner.profile],
    x, z, weather, out) : depth;
}

function blend(a: number, b: number, c: number, u: number, v: number, far: boolean) {
  return far ? a + (c - a) * (1 - u) + (b - a) * (1 - v) : a + (b - a) * u + (c - a) * v;
}

/** Interpolate support and packing on the same drawn triangle. Scratch valid until the next read. */
export function wornGroundSnow(ground: RoadSnowGround | null, depth: number, x: number, z: number, weather: SnowWear, deck = false): WheelSnow | null {
  if (!ground?.tracks || !weather.amount) return null;
  if (!ground.mesh) {
    cornerSnow(ground, depth, x, z, weather, a, deck);
    return a;
  }
  const { x: ox, z: oz, step } = ground.mesh;
  const col = Math.floor((x - ox) / step), row = Math.floor((z - oz) / step);
  const u = (x - ox) / step - col, v = (z - oz) / step - row, far = u + v > 1;
  const x0 = ox + col * step, z0 = oz + row * step;
  cornerSnow(ground, depth, x0 + step, z0, weather, b, deck);
  cornerSnow(ground, depth, x0, z0 + step, weather, c, deck);
  cornerSnow(ground, depth, far ? x0 + step : x0, far ? z0 + step : z0, weather, a, deck);
  a.depth = blend(a.depth, b.depth, c.depth, u, v, far);
  a.packing = blend(a.packing, b.packing, c.packing, u, v, far);
  return a;
}

export function createRoadSurfaceSampler(
  road: RoadSurface, readWeather: () => TerrainContactWeather | null, readGround?: () => RoadSnowGround | null,
): TerrainSurfaceSampler {
  const point = {
    position: UP as Readonly<Vec3>, normal: UP, snowNormalY: 1, hollow: 0, road: 1,
    ground: null as RoadSnowGround | null,
    snowRoad: !roadSurfaceResponds(road),
    snowDeck: undefined as string | undefined,
    snowJoin: false,
    wornSnow(depth: number, weather: SnowWear) {
      return wornGroundSnow(this.ground, depth, this.position[0], this.position[2], weather, !!this.snowDeck);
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
      if (top === null || Math.abs(top - y) > .1) return null;
      const deck = deckAt(ground.tops, x, z);
      const atGrade = roadSnowLift(top, ground.baseAt(x, z)) !== null;
      if (!deck && !atGrade) return null;
      // Start the sweep one tyre length before the first overlapping grid row.
      const approach = deck ?? deckAt(ground.tops, x, z, 2 * (ground.mesh?.step ?? 0) + 1);
      point.snowDeck = approach?.id;
      point.snowJoin = atGrade && !!approach;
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
