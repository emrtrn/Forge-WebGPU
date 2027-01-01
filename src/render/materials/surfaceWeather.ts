// A world's surface weather on its static surfaces (plan phase W4,
// architecture §4.9): `forge.material` assets, a GLB's own materials, shapes,
// road meshes, HLOD proxies and foliage without a plant family (rocks) take
// the World Environment's wetness and snow by the same rule as terrain
// (surfaceCover.ts; the CPU twin engine/environment/surfaceResponse.ts).
// Plant families keep their own PG2 response.
//
// - One cover per world: its uniforms follow the World Environment each frame
//   (`update`), its shelter is the world's precipitation cover. Weather
//   changes write uniforms only; nothing compiles.
// - `material(source)` makes a world copy for weather or a terrain contact
//   band, cached until the source or world goes. Ground blend runs first.
// - The colour is weathered after three's diffuse setup, so a placement's
//   instance colour and the mesh's vertex colours tint the surface, never the
//   snow (`setupDiffuseColor`, kept through `clone()` by the class); roughness,
//   metalness and the normal through their node slots. The normal is bound
//   with or without a normal map (plan phase W6: a puddle's ripples bend the
//   geometry's own); a material without water pays one uniform branch.
// - A material's response is read per draw (`materialReference`): every
//   weathered material of a world shares one program shape (two with plan
//   phase W5: a material with ambient occlusion dries late in its hollows,
//   one without by the noise alone).
// - The world's wind reaches a generated building's cloth the same way (clothWind.ts), weather or none.

import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, type Material, type NodeMaterial } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { MATERIAL_WEATHER_DEFAULTS, materialTakesNoWeather, type MaterialWeather } from "../../engine/environment/surfaceResponse.ts";
import { ROAD_HOLLOW_ATTRIBUTE } from "../../engine/terrain/roadRelief.ts";
import { ROAD_WEAR } from "./roadLift.ts";
import { bareRoadLift, createFarSnowRoadMaterial, type FarSnowRoadMaterial } from "./farSnowRoad.ts";
import { roadSnowFilm, roadSnowMaterials, type RoadSnowBindings } from "./roadSnowFilm.ts";
import { roadPavedNode, roadWaterMaterials, type RoadWaterBindings } from "./roadWater.ts";
import { createSnowCapMaterial, type SnowCapMaterial } from "./snowCap.ts";
import { lightSnow } from "./snowLighting.ts";
import { lampSnow } from "./streetLamp.ts";
import { createSurfaceCover, type StaticSurfaceWater, type SurfaceCoverInput, type SurfaceResponseNodes } from "./surfaceCover.ts";
import { offsetPosition } from "./displacement.ts";
import { createClothWind, materialCloth, type ClothWind } from "./clothWind.ts";
import { heightAboveLake } from "./waterLine.ts";
import { bindGroundBlend, createGroundBlend, MATERIAL_GROUND_BLEND_KEY, type GroundBlend, type GroundBlendMask } from "./groundBlend.ts";
import type { SampleTerrainSurface } from "./terrainSurfaceSample.ts";
import { terrainSnowMaterial, type TerrainLayerTextures } from "./terrainComposite.ts";

type Node = any;
/** How hollow a rut's floor counts for the standing water (surfaceCover.ts `cavity`). */
const HOLLOW_CAVITY = 0.85;
const TSL = TSLTyped as unknown as Record<string, any>;

/** Where a built `forge.material` keeps its `weather` group (surfaceMaterial.ts). */
export const MATERIAL_WATERLINE_KEY = "forgeWaterline";
export const MATERIAL_WEATHER_KEY = "forgeWeather";
/** Set where the mesh carries `ROAD_HOLLOW_ATTRIBUTE`: water gathers in those hollows first (roads plan PRI.8d). */
export const MATERIAL_HOLLOW_KEY = "forgeHollow";

const WETTING = "forgeWeatherWetting";
const POROSITY = "forgeWeatherPorosity";
const SNOW_ACCEPT = "forgeWeatherSnowAccept";
const PUDDLE_ACCEPT = "forgeWeatherPuddleAccept";
const RESPONSE_KEYS = [WETTING, POROSITY, SNOW_ACCEPT, PUDDLE_ACCEPT] as const;
const GROUND_KEYS = ["Height", "Strength", "Breakup", "Normal"].map((part) => `${MATERIAL_GROUND_BLEND_KEY}${part}`);

export interface WeatherHook {
  /** The world's cover in the program cache key: the hook's nodes are not node slots three hashes. */
  readonly key: string;
  /** Weathers `diffuseColor` after the material's own diffuse setup. */
  diffuse(): void;
  /** The snow's share of the light (snowLighting.ts); the weather hook's. */
  readonly glow?: Node;
}

type Weathered = NodeMaterial & { forgeWeather: WeatherHook | null; forgeGround: WeatherHook | null } & Record<string, unknown>;
type NodeMaterialClass = new () => NodeMaterial;

const weatheredClasses = new WeakMap<NodeMaterialClass, NodeMaterialClass>();

/** `Base` with the weather hook; `clone()` keeps the class, so the batches' copies stay weathered. */
function weatheredClass(Base: NodeMaterialClass): NodeMaterialClass {
  const existing = weatheredClasses.get(Base);
  if (existing) return existing;
  const Weathered = class extends (Base as new () => NodeMaterial) {
    forgeWeather: WeatherHook | null = null;
    forgeGround: WeatherHook | null = null;
    override setupDiffuseColor(builder: Parameters<NodeMaterial["setupDiffuseColor"]>[0]): void {
      super.setupDiffuseColor(builder);
      this.forgeGround?.diffuse();
      this.forgeWeather?.diffuse();
    }
    override setupLightingModel(): ReturnType<NodeMaterial["setupLightingModel"]> {
      const model = super.setupLightingModel();
      return this.forgeWeather?.glow ? lightSnow(model, this.forgeWeather.glow) : model;
    }
    override customProgramCacheKey(): string {
      return `${super.customProgramCacheKey()}|weather:${this.forgeWeather?.key ?? ""}${this.forgeGround ? `|ground:${this.forgeGround.key}` : ""}`;
    }
    override copy(source: Material): this {
      super.copy(source);
      const from = source as unknown as Record<string, unknown>;
      this.forgeWeather = (from.forgeWeather as WeatherHook | null | undefined) ?? null;
      this.forgeGround = (from.forgeGround as WeatherHook | null | undefined) ?? null;
      for (const key of RESPONSE_KEYS) (this as unknown as Record<string, unknown>)[key] = from[key];
      if (this.forgeGround) for (const key of GROUND_KEYS) (this as unknown as Record<string, unknown>)[key] = from[key];
      return this;
    }
  };
  weatheredClasses.set(Base, Weathered as unknown as NodeMaterialClass);
  return Weathered as unknown as NodeMaterialClass;
}

/** Keys three's node library skips when it turns a plain material into a node material; and so do we. */
const NOT_COPIED = new Set(["uuid", "id", "type", "version", "_listeners"]);

/** A weathered node-material copy of `source`; null when it is unlit or not a standard / physical material. */
function weatheredCopy(source: Material): Weathered | null {
  const s = source as Material & Record<string, unknown>;
  if (s.isNodeMaterial === true) {
    if (s.isMeshStandardNodeMaterial !== true) return null;
    const copy = new (weatheredClass(source.constructor as NodeMaterialClass))() as Weathered;
    copy.copy(source);
    return copy;
  }
  if (s.isMeshStandardMaterial !== true) return null;
  // A plain glTF material (three converts it at draw time; we do it once, as three's NodeLibrary.fromMaterial does).
  const Base = (s.isMeshPhysicalMaterial === true ? MeshPhysicalNodeMaterial : MeshStandardNodeMaterial) as unknown as NodeMaterialClass;
  const copy = new (weatheredClass(Base))() as Weathered;
  for (const key in s) {
    if (NOT_COPIED.has(key) || key.startsWith("is")) continue;
    (copy as Record<string, unknown>)[key] = s[key];
  }
  copy.name = source.name;
  return copy;
}

export interface SurfaceWeather {
  /** Follows the World Environment (null: none; dry, snowless). Uniforms only. */
  update(input: SurfaceCoverInput | null): void;
  /** The last input (`update`): terrain and puddles read the same World Environment, rain and clock. */
  readonly input: SurfaceCoverInput | null;
  /** The world's wind and seconds, for cloth. */
  wind: ClothWind["update"];
  /** `source` as this world draws it, with weather, ground blend and moving cloth where enabled. */
  material(source: Material): Material;
  /** `material` over a part's material or materials. */
  materials<T extends Material | Material[]>(source: T): T;
  /** What the snow shells of static models draw with (snowCap.ts), shared by the whole world. */
  readonly snowCap: SnowCapMaterial;
  /** One per road set. The set owns its material, the world its snow textures. */
  farSnowRoad(bindings: RoadSnowBindings): FarSnowRoadMaterial;
  /** World copies made so far (tests, measurement). */
  readonly size: number;
  dispose(): void;
}

/** The `weather` group a material carries (a built `forge.material`), or the defaults (a glTF material, a shape). */
export function materialWeatherOf(material: Material): MaterialWeather {
  const own = material.userData?.[MATERIAL_WEATHER_KEY] as Partial<MaterialWeather> | undefined;
  return own ? { ...MATERIAL_WEATHER_DEFAULTS, ...own } : MATERIAL_WEATHER_DEFAULTS;
}

export function createSurfaceWeather(sheltered?: (position: Node, sharp?: boolean) => Node, sampleGround?: SampleTerrainSurface,
  snowTextures?: TerrainLayerTextures, water?: StaticSurfaceWater): SurfaceWeather {
  const { diffuseColor, faceDirection, float, materialAO, materialMetalness, materialNormal, materialReference, materialRoughness, normalView, normalWorldGeometry, positionWorld, vec4 } = TSL;
  // World projection keeps the texture continuous across road chunks and independent of mesh UVs.
  const cover = createSurfaceCover(sheltered, undefined, snowTextures && terrainSnowMaterial(snowTextures, positionWorld.xz), water);
  // One graph for every weathered material of the world: the face's normal (both sides), its acceptance by reference.
  const response: SurfaceResponseNodes = {
    wetting: materialReference(WETTING, "float"),
    porosity: materialReference(POROSITY, "float"),
    snowAccept: lampSnow(materialReference(SNOW_ACCEPT, "float")),
    puddleAccept: materialReference(PUDDLE_ACCEPT, "float"),
  };
  const normal = normalWorldGeometry.mul(faceDirection), clothWind = createClothWind();
  /** One ground blend graph per mask, shared by every material of the world that uses it. */
  const blends = new Map<GroundBlendMask, ReturnType<typeof createGroundBlend>>();
  /** The factors and the diffuse hook, without and with the material's ambient occlusion as its hollows. */
  const shapes = new Map<string, ReturnType<typeof build>>();
  const shapeOf = (material: NodeMaterial & { aoNode?: Node | null; aoMap?: unknown }, bindings?: RoadSnowBindings, drain?: RoadWaterBindings) => {
    const aoNode = material.aoNode ?? null;
    const kind = aoNode || material.aoMap ? "ao" : "plain";
    // The old lake band is a fallback for worlds without connected water data.
    const waterline = !water?.snowMask && material.userData[MATERIAL_WATERLINE_KEY] === true;
    const road = material.userData[ROAD_WEAR] === true;
    const shape = kind + (water?.snowMask ? ":water" : waterline ? ":waterline" : "") + (road ? ":road" : "");
    const key = `${cover.key}:${shape}` + (bindings ? `:film:${bindings.records.id}` : "") + (drain ? `:drain:${drain.records.id}` : "");
    if (material.userData[MATERIAL_HOLLOW_KEY] === true) {
      const hollow = TSL.attribute(ROAD_HOLLOW_ATTRIBUTE, "float").mul(HOLLOW_CAVITY);
      return build(() => (aoNode ? TSL.max(float(1).sub(aoNode), hollow) : hollow), `${key}:hollow`, waterline, road, bindings, drain);
    }
    // A forge.material's own AO node is per material: its graph is too (one program shape: textures are bindings).
    if (kind === "ao" && aoNode) return build(() => float(1).sub(aoNode), key, waterline, road, bindings, drain);
    // A rebuilt road set must release its profile table with its materials.
    const cavity = kind === "ao" ? () => float(1).sub(materialAO) : undefined;
    if (bindings || drain) return build(cavity, key, waterline, road, bindings, drain);
    const existing = shapes.get(shape);
    if (existing) return existing;
    const made = build(cavity, key, waterline, road);
    shapes.set(shape, made);
    return made;
  };
  const build = (cavity: (() => Node) | undefined, key: string, waterline: boolean, road: boolean, bindings?: RoadSnowBindings, drain?: RoadWaterBindings) => {
    const use = road ? TSL.attribute(ROAD_WEAR, "vec4") : undefined;
    const paved = drain ? roadPavedNode({ ...drain, use }) : undefined;
    const film = bindings ? roadSnowFilm(bindings, use, cover, paved) : undefined;
    const line = paved && film?.line.mul(paved);
    const look = film || paved ? cover.roadLook(film?.wear, paved, line) : cover.look;
    const factors = cover.factors(normal, positionWorld, cavity, waterline ? () => TSL.smoothstep(0, 0.15, heightAboveLake) : undefined,
      use?.x, film, drain && { ...drain, use, paved, line });
    const hook: WeatherHook = {
      key,
      glow: look.glow(factors, response),
      diffuse() {
        diffuseColor.assign(vec4(look.color(diffuseColor.rgb, factors, response), diffuseColor.a));
      },
    };
    return { factors, hook, look };
  };

  const made = new Map<Material, Material>();
  const onSourceDisposed = (event: { target: Material }): void => {
    const source = event.target;
    source.removeEventListener("dispose", onSourceDisposed as never);
    const copy = made.get(source);
    made.delete(source);
    if (copy && copy !== source) copy.dispose();
  };

  const derive = (source: Material): Material => {
    const derived = source as Partial<Weathered>;
    if (derived.forgeWeather || derived.forgeGround) return source;
    const weather = materialWeatherOf(source);
    const takesWeather = !materialTakesNoWeather(weather);
    const ground = source.userData?.[MATERIAL_GROUND_BLEND_KEY] as GroundBlend | undefined;
    const takesGround = sampleGround && ground?.enabled;
    const cloth = materialCloth(source);
    if (!takesWeather && !takesGround && !cloth) return source;
    const copy = weatheredCopy(source);
    if (!copy) return source;
    if (cloth) clothWind.apply(copy, cloth);
    const lit = copy as unknown as MeshStandardNodeMaterial;
    if (sampleGround && ground?.enabled) {
      const mask = ground.mask ?? "height";
      let blend = blends.get(mask);
      if (!blend) blends.set(mask, (blend = createGroundBlend(sampleGround, mask)));
      copy.forgeGround = { key: `${cover.key}:${mask}`, diffuse: blend.diffuse };
      bindGroundBlend(lit, ground);
      lit.roughnessNode = blend.roughness(lit.roughnessNode ?? materialRoughness);
      lit.metalnessNode = blend.metalness(lit.metalnessNode ?? materialMetalness);
      lit.normalNode = blend.normal(lit.normalNode ?? materialNormal);
    }
    if (!takesWeather) return copy;
    const snow = roadSnowMaterials.get(source);
    if (copy.userData[ROAD_WEAR] === true && snow) {
      const place = (copy.positionNode ?? TSL.positionLocal) as Node;
      copy.positionNode = offsetPosition(place, TSL.vec3(0, bareRoadLift(cover, TSL.modelWorldMatrix.mul(vec4(place, 1)).xyz, snow.maps.corridor), 0));
    }
    const { factors, hook, look } = shapeOf(copy, snow, roadWaterMaterials.get(source));
    copy.forgeWeather = hook;
    copy[WETTING] = weather.wetting;
    copy[POROSITY] = weather.porosity;
    copy[SNOW_ACCEPT] = weather.snowAccept;
    copy[PUDDLE_ACCEPT] = weather.puddleAccept;
    lit.roughnessNode = look.roughness(lit.roughnessNode ?? materialRoughness, factors, response);
    lit.metalnessNode = look.metalness(lit.metalnessNode ?? materialMetalness, factors, response);
    // A fine normal is flattened (`materialNormal` is the map's, or the geometry's without one; `normalView` in the
    // normal's own build is the geometry's); a puddle's ripples bend it.
    lit.normalNode = look.normal(lit.normalNode ?? materialNormal, normalView, factors, response, positionWorld);
    return copy;
  };

  const material = (source: Material): Material => {
    const existing = made.get(source);
    if (existing) return existing;
    const drawn = derive(source);
    made.set(source, drawn);
    if (drawn !== source) source.addEventListener("dispose", onSourceDisposed as never);
    return drawn;
  };

  let snowCap: SnowCapMaterial | null = null;
  const makeSnowCap = (): SnowCapMaterial => {
    const cap = createSnowCapMaterial(weatheredClass(MeshStandardNodeMaterial as unknown as NodeMaterialClass), cover,
      snowTextures && ((xz) => terrainSnowMaterial(snowTextures, xz)), water);
    (cap.material as Weathered).forgeWeather = cap.hook;
    return cap;
  };

  let input: SurfaceCoverInput | null = null;
  return {
    update(next) {
      input = next;
      cover.update(next);
    },
    get input() {
      return input;
    },
    wind: clothWind.update,
    material,
    materials: <T extends Material | Material[]>(source: T): T => (Array.isArray(source) ? source.map(material) : material(source)) as T,
    farSnowRoad(bindings) {
      const road = createFarSnowRoadMaterial(weatheredClass(MeshStandardNodeMaterial as unknown as NodeMaterialClass), cover, bindings,
        snowTextures && ((xz) => terrainSnowMaterial(snowTextures, xz)), water);
      (road.material as unknown as Weathered).forgeWeather = road.hook;
      return road;
    },
    get snowCap() {
      return (snowCap ??= makeSnowCap());
    },
    get size() {
      let count = 0;
      for (const [source, drawn] of made) if (source !== drawn) count += 1;
      return count;
    },
    dispose() {
      for (const [source, drawn] of made) {
        source.removeEventListener("dispose", onSourceDisposed as never);
        if (drawn !== source) drawn.dispose();
      }
      made.clear();
      snowCap?.material.dispose();
    },
  };
}
