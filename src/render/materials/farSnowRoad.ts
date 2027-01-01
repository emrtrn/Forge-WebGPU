import { Vector4, type Vector3, type MeshStandardNodeMaterial, type NodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { ROAD_SNOW_CLEARANCE, ROAD_SNOW_FULL_LIFT_DEPTH } from "../../engine/environment/snowSurface.ts";
import { FILM_END, THIN_TRACKS, type RoadSnowBindings } from "./roadSnowFilm.ts";
import { placedPosition } from "./displacement.ts";
import { LIFT_FROM, LIFT_PER_METRE } from "./roadLift.ts";
import type { SnowMaterialSampling, StaticSurfaceWater, SurfaceCover, SurfaceResponseNodes } from "./surfaceCover.ts";
import type { WeatherHook } from "./surfaceWeather.ts";
import { setScreenReflections } from "../pipeline/screenReflections.ts";
import { CORRIDOR_END, openedSnow, type CorridorBindings } from "./snowCorridor.ts";
import { GRID_FADE } from "./terrainRegional.ts";
import { gradientBy, plough, snowTileCode, snowWear, trackWearNode } from "./terrainSnowUse.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, Node>;

export const ROAD_FRAME = "snowRoadFrame", ROAD_SHAPE = "snowRoadShape";
/** Metres of the layer above the terrain's snow and above the bare road. */
const MARGIN = .07, GAP = .05;

export interface FarSnowRoadMaterial {
  readonly material: MeshStandardNodeMaterial;
  readonly hook: WeatherHook;
  readonly amount: { value: number };
  readonly weather: Vector4;
  /** Shared by the world: the roads under the layer rise with it. */
  readonly far: { readonly on: { value: number }; readonly eye: { value: Vector3 }; readonly range: { value: number } };
}

/** How high the terrain's snow stands on a road, and how whole it is. */
function snowOnRoad({ staticRise, farRoads: { eye, range }, road, roadWeather }: SurfaceCover, base: Node, corridor: CorridorBindings) {
  const { distance, float, max, smoothstep, vec3 } = TSL;
  const up = vec3(0, 1, 0), away = distance(base, eye).toVar(), rise = staticRise(up, base, float(1)).toVar();
  // Past its grid the terrain does not know the road: its patches stand as on open ground.
  const clear = max(rise, staticRise(up, base)).toVar();
  const height = openedSnow(corridor, clear, base.xz, away, road.x, roadWeather.x);
  return { away, rise, height, full: smoothstep(0, ROAD_SNOW_FULL_LIFT_DEPTH, clear),
    start: smoothstep(range.mul(GRID_FADE), range, away).toVar() };
}

/** Metres a road rises to lie just under the layer while that is open: before it covers the road, and where lanes thaw bare. */
export const bareRoadLift = (cover: SurfaceCover, base: Node, corridor: CorridorBindings): Node => TSL.Fn(() => {
  const lift = TSL.float(0).toVar();
  TSL.If(cover.farRoads.on.greaterThan(0).and(cover.road.y.greaterThan(0).or(cover.amount.x.lessThan(1))), () => {
    const { height, full, start } = snowOnRoad(cover, base, corridor);
    lift.assign(height.add(MARGIN).mul(start).sub(GAP).max(0).mul(full));
  });
  return lift;
})();

export function createFarSnowRoadMaterial(Base: new () => NodeMaterial, cover: SurfaceCover, { maps, records }: RoadSnowBindings,
  snowAt?: (xz: Node) => SnowMaterialSampling | undefined, water?: StaticSurfaceWater): FarSnowRoadMaterial {
  const { Fn, If, attribute, dFdx, dFdy, diffuseColor, distance, float, int, max, min, mix, modelWorldMatrix, normalize, normalWorldGeometry,
    positionLocal, positionWorld, select, smoothstep, transformNormalToView, uint, uniform, varyingProperty, vec3, vec4 } = TSL;
  const weather = new Vector4(), state = uniform(weather), amount = uniform(0), { eye: from } = cover.farRoads;
  const frame = varyingProperty("vec4", "vSnowRoadFrame"), code = varyingProperty("uint", "vSnowRoadCode");
  const surface = varyingProperty("vec4", "vSnowRoadSurface"); // depth, opening, bank, start

  const position = Fn(() => {
    const use = attribute(ROAD_FRAME, "vec4"), shape = attribute(ROAD_SHAPE, "vec4");
    const base = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    const snow = snowOnRoad(cover, base, maps.corridor), { away, rise, full, start } = snow, bank = shape.z.greaterThan(.5);
    const platform = snow.height.add(mix(-ROAD_SNOW_CLEARANCE, MARGIN, full)).add(max(0, away.sub(LIFT_FROM)).mul(LIFT_PER_METRE)).toVar();
    // The terrain tends to the platform. Keep this copy below it until the tracks flatten,
    // but carry the bank's relief across the overlap so the two crests never both disappear.
    const height = platform.mul(start).toVar();
    If(bank.and(start.greaterThan(0)).and(away.lessThan(CORRIDOR_END[1])).and(use.w.lessThan(1)), () => {
      const index = int(shape.x).sub(int(3));
      const walks = records.element(index.add(int(1)));
      const walk = select(use.x.lessThan(0), walks.xy, walks.zw);
      const crest = plough(rise, use, records.element(index), bank, walk, amount, state.x, float(1), shape.y, false);
      const relief = max(0, crest.x.add(.02).sub(platform));
      // Bring up the coarse strip while the near crest still retains at least 94% of its relief.
      height.addAssign(relief.mul(smoothstep(0, .06, start)).mul(smoothstep(...CORRIDOR_END, away).oneMinus()));
    });
    frame.assign(use);
    code.assign(uint(shape.x));
    // The bank's last row closes its back down to the lowered snow behind it.
    If(shape.w.greaterThan(0), () => { height.assign(min(height, platform).sub(shape.w)); });
    surface.assign(vec4(rise, shape.yz, start));
    return positionLocal.add(vec3(0, height, 0));
  })();

  const xz = positionWorld.xz;
  // A single triangle can cover several junction tiles.
  const packed = Fn(() => {
    const result = uint(0).toVar();
    result.assign(code);
    If(distance(positionWorld, from).lessThan(90), () => { result.assign(snowTileCode(maps, code, xz)); });
    return result;
  })();
  const pixel = trackWearNode(maps, records, amount, state, float(1), surface.x, frame, packed, xz,
    vec3(surface.y, 0, 0), vec3(0), { drawn: surface.x, thin: THIN_TRACKS, far: true });
  const wear = snowWear(pixel, amount, frame.z), look = cover.lookAt(xz, snowAt?.(xz), wear);
  const factors = vec4(0, 1, 0, 0);
  const response: SurfaceResponseNodes = { wetting: float(0), porosity: float(0), snowAccept: float(1), puddleAccept: float(0) };
  const gradient = gradientBy(dFdx(xz), dFdy(xz));
  const slope = gradient(pixel.get("track").x.sub(surface.x)).add(gradient(positionWorld.y).mul(surface.z));
  const base = normalWorldGeometry;
  const normal = transformNormalToView(normalize(base.sub(vec3(slope.x, 0, slope.y).mul(base.y))));
  const material = new Base() as MeshStandardNodeMaterial;
  material.name = "far snow road";
  material.metalness = 0;
  // About a pixel towards the eye: the terrain's grid cuts through at a kerb's step. By slope alone, or it would
  // cover what stands on a distant road.
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.positionNode = placedPosition(position);
  material.maskNode = surface.w.greaterThan(0).and(surface.x.greaterThanEqual(FILM_END));
  material.normalNode = look.normal(normal, normal, factors, response, positionWorld);
  material.roughnessNode = look.roughness(float(1), factors, response);
  setScreenReflections(material, wear.mirror);
  const hook: WeatherHook = {
    key: `${cover.key}:farRoad:${records.id}`,
    glow: look.glow(factors, response),
    diffuse() {
      const mask = water?.snowMask;
      if (mask) mask().lessThan(.5).discard();
      pixel.get("cut").greaterThan(.5).discard();
      diffuseColor.assign(vec4(look.color(diffuseColor.rgb, factors, response), 1));
    },
  };
  return { material, hook, amount, weather, far: cover.farRoads };
}
