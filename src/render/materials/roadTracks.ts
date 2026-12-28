// Fresh wheel tracks on a soft road (roads plan PRI.8d). The road's mesh carries its moulded ruts; what a car presses
// into it lives in the World's track field, the one terrain draws (terrainTracks.ts). A road draws the same field on
// its surface: the disturbed ground's tint, its depth's darkening, the wet print, the water film in a wet track, and
// the depth's slope in the normal. The mesh is not dented: the terrain lies two centimetres below it.
import { MeshStandardNodeMaterial, type Material } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { LAYER_WEATHER_DEFAULTS } from "../../engine/environment/layerWeather.ts";
import type { RoadSurface } from "../../engine/terrain/roadSurface.ts";
import { resolveTerrainPhysicalMaterial } from "../../engine/terrain/terrainPhysicalMaterial.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { paintRoad, paintsRoad, type RoadPaint } from "./roadPaint.ts";
import { setSurfaceDamageMasks, surfaceDamageMasks } from "./surfaceDamage.ts";
import { MATERIAL_HOLLOW_KEY } from "./surfaceWeather.ts";
import type { TerrainLayerTracks, TerrainTracks } from "./terrainTracks.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const TSL = TSLTyped as unknown as Record<string, any>;

/** Wetness of a track's profile from which water stands in it. */
const WATER_WETNESS = 0.4;

function look(id: string | null): TerrainLayerTracks | null {
  const profile = resolveTerrainPhysicalMaterial(id).deformation;
  if (!profile || !(profile.maxDepth > 0)) return null;
  return { tint: [profile.tint[0], profile.tint[1], profile.tint[2]], tintStrength: profile.tintStrength, wetness: profile.wetness };
}

export interface RoadTrackLook {
  readonly tracks: TerrainTracks;
  readonly surface: RoadSurface;
  /** The world's live wetness, 0..1 (a uniform). */
  readonly soaked: AnyNode;
}

/**
 * A copy of a road's material as one world draws it; null when nothing is added (not a lit node material, no track
 * field's look, no ruts, no paint). `hollow`: the mesh carries `ROAD_HOLLOW_ATTRIBUTE`, so water gathers in its ruts first.
 */
export function roadWorldMaterial(source: Material, tracked: RoadTrackLook | null, hollow: boolean, paint: RoadPaint | null = null): Material | null {
  if (!(source instanceof MeshStandardNodeMaterial)) return null;
  const dry = tracked && look(tracked.surface.material), wet = tracked && tracked.surface.wet ? look(tracked.surface.wet) : null;
  const painted = paint && paintsRoad(paint) ? paint : null;
  if (!dry && !wet && !hollow && !painted) return null;
  const copy = source.clone() as MeshStandardNodeMaterial & Record<string, AnyNode>;
  copy.name = source.name;
  // The copy holds no textures of its own (surfaceMaterials.ts releases them with the source).
  delete copy.userData.forgeTextureKeys;
  if (hollow) copy.userData[MATERIAL_HOLLOW_KEY] = true;
  if (painted) {
    // The masks stay with the source: cloned with it, they would be lost.
    const damage = surfaceDamageMasks(source);
    if (damage) setSurfaceDamageMasks(copy, damage);
    paintRoad(copy, painted);
  }
  if (tracked && (dry || wet)) drawTracks(copy, tracked, dry, wet);
  return copy;
}

function drawTracks(material: MeshStandardNodeMaterial, { tracks, soaked }: RoadTrackLook, dry: TerrainLayerTracks | null, wet: TerrainLayerTracks | null): void {
  const { cameraViewMatrix, float, materialColor, materialEmissive, materialNormal, materialRoughness, mix, normalize, normalWorldGeometry, positionWorld, select, vec2, vec3, vec4 } = TSL;
  const none = { berm: float(0), blend: float(0), blendGradient: vec2(0, 0), limit: float(0), limitGradient: vec2(0, 0) };
  const at = tracks.surface(positionWorld.xz, float(0), none);
  const layer = { tracks: dry, wetTracks: wet ?? dry, weather: LAYER_WEATHER_DEFAULTS } as unknown as TerrainLayerInput;
  const color: AnyNode = material.colorNode ?? vec4(materialColor, 1);
  const shaded = tracks.shade(at, [layer], () => float(1), float(1), soaked, color.rgb, material.roughnessNode ?? materialRoughness);
  let albedo = shaded.albedo, roughness = shaded.roughness;
  const base: AnyNode = material.normalNode ?? materialNormal;
  const slope = cameraViewMatrix.mul(vec4(at.gradient.x, 0, at.gradient.y, 0)).xyz;
  let normal = select(at.touched, normalize(base.sub(slope)), base);
  if (Math.max(dry?.wetness ?? 0, wet?.wetness ?? 0) > WATER_WETNESS) {
    const water = tracks.rutWater.surface(at.depth, shaded.profileWet, normalWorldGeometry.y, float(0), float(0), (point: AnyNode) => tracks.depthAt(point));
    albedo = mix(albedo, vec3(0.025, 0.029, 0.027), water.mask.mul(0.6));
    roughness = mix(roughness, water.roughness, water.mask);
    normal = normalize(mix(normal, cameraViewMatrix.mul(vec4(water.normal, 0)).xyz, water.mask));
    material.emissiveNode = ((material.emissiveNode as AnyNode) ?? materialEmissive).add(water.light);
  }
  material.colorNode = vec4(albedo, color.a);
  material.roughnessNode = roughness;
  material.normalNode = normal;
}
