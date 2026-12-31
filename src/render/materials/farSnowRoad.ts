import { Vector4, type Vector3, type MeshStandardNodeMaterial, type NodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { ROAD_SNOW_CLEARANCE, ROAD_SNOW_FULL_LIFT_DEPTH } from "../../engine/environment/snowSurface.ts";
import type { SnowUseProfile } from "../../engine/terrain/snowUse.ts";
import { placedPosition } from "./displacement.ts";
import { LIFT_FROM, LIFT_PER_METRE } from "./roadLift.ts";
import type { SnowMaterialSampling, StaticSurfaceWater, SurfaceCover, SurfaceResponseNodes } from "./surfaceCover.ts";
import type { WeatherHook } from "./surfaceWeather.ts";
import { setScreenReflections } from "../pipeline/screenReflections.ts";
import { GRID_FADE, snowProfileTable } from "./terrainRegional.ts";
import { gradientBy, plough, snowTileCode, snowWear, trackWearNode, type SnowBindings } from "./terrainSnowUse.ts";

type Node = any;
const TSL = TSLTyped as unknown as Record<string, Node>;

export const ROAD_FRAME = "snowRoadFrame", ROAD_SHAPE = "snowRoadShape";
export const BANK_START = .69, BANK_END = .78, SURFACE_START = .76;
const SURFACE_END = .83;
/** Metres of the layer above the terrain's snow and above the bare road, and where it lies before it shows. */
const MARGIN = .07, GAP = .05, SUNK = -.5;

export interface FarSnowRoadBindings {
  readonly maps: SnowBindings;
  readonly profiles: readonly SnowUseProfile[];
}

export interface FarSnowRoadMaterial {
  readonly material: MeshStandardNodeMaterial;
  readonly hook: WeatherHook;
  readonly amount: { value: number };
  readonly weather: Vector4;
  /** Shared by the world: the roads under the layer rise with it. */
  readonly far: { readonly on: { value: number }; readonly eye: { value: Vector3 }; readonly range: { value: number } };
}

/** How high the terrain's snow stands on a road, and how whole it is. Its lanes come up from packed snow to the
 * open ground's height while its grid fades. */
function snowOnRoad({ staticRise, farRoads: { eye, range } }: SurfaceCover, base: Node) {
  const { distance, min, mix, smoothstep, vec3 } = TSL;
  const away = distance(base, eye).toVar(), rise = staticRise(vec3(0, 1, 0), base).toVar();
  const height = mix(min(rise, ROAD_SNOW_FULL_LIFT_DEPTH), rise, smoothstep(range.mul(GRID_FADE), range, away));
  return { away, rise, height, full: smoothstep(0, ROAD_SNOW_FULL_LIFT_DEPTH, rise),
    start: (from: Node, to: Node) => smoothstep(range.mul(from), range.mul(to), away) };
}

/** Metres a road rises to lie just under the layer while it thaws: the layer is open where the lanes are bare. */
export const bareRoadLift = (cover: SurfaceCover, base: Node): Node => TSL.Fn(() => {
  const lift = TSL.float(0).toVar();
  TSL.If(cover.farRoads.on.greaterThan(0).and(cover.road.y.greaterThan(0)), () => {
    const { height, full, start } = snowOnRoad(cover, base);
    lift.assign(TSL.mix(SUNK, height.add(MARGIN), start(SURFACE_START, SURFACE_END)).sub(GAP).max(0).mul(full));
  });
  return lift;
})();

export function createFarSnowRoadMaterial(Base: new () => NodeMaterial, cover: SurfaceCover, { maps, profiles }: FarSnowRoadBindings,
  snowAt?: (xz: Node) => SnowMaterialSampling | undefined, water?: StaticSurfaceWater): FarSnowRoadMaterial {
  const { Fn, If, attribute, dFdx, dFdy, diffuseColor, distance, float, int, max, mix, modelWorldMatrix, normalize, normalWorldGeometry,
    positionLocal, positionWorld, select, smoothstep, transformNormalToView, uint, uniform, uniformArray, varyingProperty, vec3, vec4 } = TSL;
  const weather = new Vector4(), state = uniform(weather), amount = uniform(0), { eye: from } = cover.farRoads;
  const records = uniformArray(snowProfileTable(profiles), "vec4");
  const frame = varyingProperty("vec4", "vSnowRoadFrame"), code = varyingProperty("uint", "vSnowRoadCode");
  const surface = varyingProperty("vec4", "vSnowRoadSurface"); // depth, opening, bank, start

  const position = Fn(() => {
    const use = attribute(ROAD_FRAME, "vec4"), shape = attribute(ROAD_SHAPE, "vec4");
    const base = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    const snow = snowOnRoad(cover, base), { away, rise, full } = snow, bank = shape.z.greaterThan(.5);
    const start = snow.start(select(bank, float(BANK_START), float(SURFACE_START)), select(bank, float(BANK_END), float(SURFACE_END))).toVar();
    const platform = snow.height.add(mix(-ROAD_SNOW_CLEARANCE, MARGIN, full)).add(max(0, away.sub(LIFT_FROM)).mul(LIFT_PER_METRE)).toVar();
    const height = float(0).toVar();
    height.assign(platform);
    If(bank.and(start.greaterThan(0)).and(away.lessThan(350)).and(use.w.lessThan(1)), () => {
      const index = int(shape.x).sub(int(3));
      const walks = records.element(index.add(int(1)));
      const walk = select(use.x.lessThan(0), walks.xy, walks.zw);
      const crest = plough(rise, use, records.element(index), bank, walk, amount, state.x, float(1), shape.y, false);
      height.assign(mix(max(platform, crest.x.add(.02)), platform, smoothstep(220, 350, away)));
    });
    frame.assign(use);
    code.assign(uint(shape.x));
    surface.assign(vec4(rise, shape.yz, start));
    return positionLocal.add(vec3(0, mix(SUNK, height.sub(shape.w), start), 0));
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
    vec3(surface.y, 0, 0), vec3(0), surface.x, true);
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
  material.maskNode = surface.w.greaterThan(0).and(surface.x.greaterThanEqual(.005));
  material.normalNode = look.normal(normal, normal, factors, response, positionWorld);
  material.roughnessNode = look.roughness(float(1), factors, response);
  setScreenReflections(material, wear.mirror);
  const hook: WeatherHook = {
    key: `${cover.key}:farRoad`,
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
