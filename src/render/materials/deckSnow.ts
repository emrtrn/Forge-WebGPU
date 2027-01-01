import { MeshStandardNodeMaterial } from "three/webgpu";
import * as TSL from "three/tsl";
import {
  SNOW_BERM_DEPTH_SHARE, SNOW_FULL_GRIP_DEPTH, SNOW_RUT_DEPTH_SHARE, SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE,
} from "../../engine/environment/terrainSnow.ts";
import { placedPosition } from "./displacement.ts";
import { FILM_END, THIN_TRACKS, type RoadSnowBindings } from "./roadSnowFilm.ts";
import { lightSnowMaterial } from "./snowLighting.ts";
import { createSurfaceCover, snowRutShade } from "./surfaceCover.ts";
import { TerrainTracks } from "./terrainTracks.ts";
import { terrainSnowMaterial, type TerrainLayerTextures } from "./terrainComposite.ts";
import { gradientBy, snowWear, trackWearNode } from "./terrainSnowUse.ts";
import { setScreenReflections } from "../pipeline/screenReflections.ts";

export const DECK_FRAME = "deckSnowFrame";

/** Use the road's weather and lane atlas at asphalt height, independently of what lies beneath. */
export function deckSnowMaterial({ maps, records }: RoadSnowBindings, textures?: TerrainLayerTextures) {
  const { Fn, attribute, dFdx, dFdy, float, min, modelWorldMatrix, normalize, positionLocal, positionWorld, smoothstep,
    transformNormalToView, uint, varyingProperty, vec3, vec4 } = TSL as unknown as Record<string, any>;
  const xz = positionWorld.xz;
  const cover = createSurfaceCover(undefined, undefined, textures && terrainSnowMaterial(textures, xz));
  const amount = cover.road.x, weather = cover.roadWeather;
  const frame = varyingProperty("vec4", "vDeckFrame"), code = varyingProperty("uint", "vDeckCode");
  const depth = varyingProperty("vec2", "vDeckDepth");
  const tracks = new TerrainTracks(), rut = varyingProperty("vec3", "vDeckRut");
  const position = Fn(() => {
    const use = attribute(DECK_FRAME, "vec4");
    const base = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    const raw = cover.staticRise(vec3(0, 1, 0), base, float(1)).toVar();
    frame.assign(vec4(use.xyz, 0));
    const foot = use.w.lessThan(0);
    code.assign(uint(TSL.select(foot, use.w.negate().sub(1), use.w)));
    const worn = trackWearNode(maps, records, amount, weather, float(1), raw, frame, code, base.xz, vec3(0), vec3(0));
    depth.assign(TSL.vec2(raw, worn.x));
    const mark = tracks.displacement(base.xz, tracks.bermShare(base.xz)).toVar();
    const blend = smoothstep(SNOW_TRACK_BLEND_START, SNOW_TRACK_MIN_SHARE, smoothstep(0, SNOW_FULL_GRIP_DEPTH, worn.x));
    const berm = min(mark.w, worn.x.mul(SNOW_BERM_DEPTH_SHARE));
    const pressed = min(mark.z, worn.x.mul(SNOW_RUT_DEPTH_SHARE));
    rut.assign(vec3(blend, pressed.sub(berm).mul(blend), berm.mul(blend)));
    return positionLocal.add(vec3(0, TSL.select(foot, float(0), depth.y.sub(rut.y)), 0));
  })();
  const pixel = trackWearNode(maps, records, amount, weather, float(1), depth.x, frame, code, xz,
    vec3(0), vec3(0), { drawn: depth.y, thin: THIN_TRACKS });
  const wear = snowWear(pixel, amount, frame.z);
  const look = cover.roadLook(wear), factors = vec4(0, 1, 0, 0);
  const response = { wetting: float(0), porosity: float(0), snowAccept: float(1), puddleAccept: float(0) };
  const gradient = gradientBy(dFdx(xz), dFdy(xz));
  const relief = tracks.surface(xz, float(0), {
    berm: rut.z, blend: rut.x, blendGradient: gradient(rut.x),
    limit: depth.y.mul(SNOW_RUT_DEPTH_SHARE), limitGradient: gradient(depth.y).mul(SNOW_RUT_DEPTH_SHARE),
  });
  // Replace the triangle's dent slope with the continuous tyre and tread gradient.
  const slope = gradient(positionWorld.y.add(rut.y).sub(depth.y).add(pixel.get("track").x))
    .add(pixel.get("slope")).add(relief.gradient);
  const normal = transformNormalToView(normalize(vec3(slope.x.negate(), 1, slope.y.negate())));
  const material = new MeshStandardNodeMaterial();
  material.name = "bridge snow";
  material.positionNode = placedPosition(position);
  material.maskNode = depth.x.greaterThanEqual(FILM_END).and(pixel.get("cut").lessThanEqual(.5));
  material.colorNode = look.color(vec3(1), factors, response).mul(snowRutShade(relief.snowRut, relief.lumps));
  material.normalNode = look.normal(normal, normal, factors, response, positionWorld);
  material.roughnessNode = look.roughness(float(1), factors, response);
  lightSnowMaterial(material, look.glow(factors, response));
  setScreenReflections(material, wear.mirror);
  return { material, cover, tracks };
}
