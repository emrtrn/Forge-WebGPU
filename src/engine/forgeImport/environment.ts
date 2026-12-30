/**
 * Forge WebGL's environment singletons as singleton actors (plan phase 3 step
 * 5, importer table; phase 3 decisions 7 and 8, user decision 2026-11-13):
 *
 * - `skyAtmosphere` -> `forge.skyAtmosphere` (exposure as authored; the
 *   renderer applies Forge's 0.2 scale);
 * - its `skyLightCapture` (else the older `reflection` actor's intensity),
 *   with `worldSettings.backgroundColor / ambientColor / ambientIntensity`
 *   -> `forge.skyLight`. Forge captured the sky whenever a level had one, so a
 *   level with a sky, a `reflection` or any of those settings gets a Sky Light;
 * - `cloudLayer` -> `forge.cloudLayer`;
 * - `worldEnvironment` -> `forge.worldEnvironment`, through Forge's own
 *   normalizer (clamps, sunrise / sunset rule) and defaults. There is no day
 *   cycle (decision 8): a `dayLengthMinutes` above 0 is reported as not
 *   converted, the hour stays. V2 brings visual cover and wind (5a step 7):
 *   independent targets/rates, WES -> settings -> default wind priority;
 * - `postProcess` -> `forge.postProcess` (phase 3 step 6), Forge's
 *   `resolvePostProcess` rule: each field or group member left out takes
 *   Forge's default. `antialias` keeps its value (`none | smaa`; TRAA is new),
 *   `reflection` is written `off` (Forge had no SSR).
 *
 * Forge's defaults are written out where a field is left out, as for lights,
 * so an imported level looks the same if a component default changes later.
 * `hidden` is reported (editor, phase 4), as for Height Fog. Each singleton
 * sits in the persistent layer at the origin.
 */
import type { ActorDoc, ActorId, ComponentMap, JsonObject } from "../../core/index.ts";
import { isJsonObject } from "../../core/index.ts";
import { normalizeWorldEnvironment, resolveWorldEnvironment } from "../environment/worldEnvironment.ts";
import { normalizeLayoutWind, resolveWind } from "../environment/wind.ts";
import { SURFACE_RATES } from "../environment/surfaceAccumulation.ts";

export const SKY_ATMOSPHERE_TAG = "forge.skyAtmosphere@1";
export const SKY_LIGHT_TAG = "forge.skyLight@1";
export const CLOUD_LAYER_TAG = "forge.cloudLayer@1";
export const WORLD_ENVIRONMENT_TAG = "forge.worldEnvironment@3";
export const POST_PROCESS_TAG = "forge.postProcess@1";

/** Forge's `SKY_ATMOSPHERE_DEFAULTS` (engine/scene/skyAtmosphere.ts). */
const FORGE_SKY = { rayleigh: 2, turbidity: 10, mie: 0.005, mieDirectionalG: 0.8, exposure: 1 } as const;
/** Forge's `CLOUD_LAYER_DEFAULTS` (engine/scene/cloudLayer.ts). */
const FORGE_CLOUD = { color: "#ffffff", coverage: 0.5, density: 0.85, softness: 0.3, scale: 2, speed: 0 } as const;
/** Forge's `POST_PROCESS_DEFAULTS` (engine/scene/postProcess.ts), without `name` / `hidden`. */
const FORGE_POST = {
  exposure: 1,
  toneMapping: "aces",
  antialias: "none",
  bloom: { enabled: false, threshold: 1, intensity: 1, radius: 1 },
  vignette: { enabled: false, intensity: 0.35, offset: 1 },
  chromaticAberration: { enabled: false, amount: 0.5 },
  grain: { enabled: false, intensity: 0.5 },
  dof: { enabled: false, focusDistance: 10, aperture: 1, maxBlur: 1 },
  ao: { enabled: false, radius: 1, intensity: 1 },
  saturation: 1,
  contrast: 1,
  temperature: 0,
  tint: 0,
} as const;
const POST_GROUPS = ["bloom", "vignette", "chromaticAberration", "grain", "dof", "ao"] as const;
const POST_SCALARS = ["exposure", "saturation", "contrast", "temperature", "tint"] as const;
/** Forge's world settings defaults (`SceneRuntimeCore`) and its sky light capture intensity. */
const FORGE_SKY_LIGHT = { intensity: 1, ambientColor: "#ffffff", ambientIntensity: 0, backgroundColor: "#d7d7c7" } as const;

/** The `worldSettings` fields `forge.skyLight` takes. */
export const SKY_LIGHT_WORLD_SETTINGS = ["backgroundColor", "ambientColor", "ambientIntensity"] as const;

/** Fields beside the converted ones, with the phase that takes them. */
export const ENVIRONMENT_FIELD_PHASES: Readonly<Record<string, string>> = {
  hidden: "4",
  "worldEnvironment.time.dayLengthMinutes": "- (sürekli gün döngüsü yok, kullanıcı kararı)",
};

const CONVERTED: Readonly<Record<string, readonly string[]>> = {
  skyAtmosphere: ["name", "rayleigh", "turbidity", "mie", "mieDirectionalG", "exposure", "skyLightCapture"],
  reflection: ["name", "source", "intensity"],
  cloudLayer: ["name", ...Object.keys(FORGE_CLOUD)],
  worldEnvironment: ["name", "time", "sunPath", "night", "season", "weather", "surface", "wind"],
  postProcess: ["name", ...Object.keys(FORGE_POST)],
};

const NAMES = {
  skyAtmosphere: "Sky Atmosphere",
  skyLight: "Sky Light",
  cloudLayer: "Cloud Layer",
  worldEnvironment: "World Environment",
  postProcess: "Post Process",
} as const;

export interface EnvironmentNote {
  readonly field: string;
  readonly count: number;
  readonly phase: string;
}

export interface EnvironmentActors {
  readonly actors: ActorDoc[];
  readonly notes: readonly EnvironmentNote[];
  readonly counts: {
    readonly skyAtmosphere: number;
    readonly skyLight: number;
    readonly cloudLayer: number;
    readonly worldEnvironment: number;
    readonly postProcess: number;
  };
}

const num = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const oneOf = <V extends string>(value: unknown, values: readonly V[], fallback: V): V =>
  (typeof value === "string" && (values as readonly string[]).includes(value) ? (value as V) : fallback);
const hex = (value: unknown, fallback: string): string =>
  typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : fallback;

function singleton(id: ActorId, name: string, key: string, component: JsonObject): ActorDoc {
  return {
    id,
    name,
    class: null,
    parent: null,
    spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    components: { [key]: component as unknown as ComponentMap[string] },
  };
}

/** Base wind only: weather/season are applied once, by the live resolver. */
export function forgeLevelWind(layout: JsonObject) {
  const settings = isJsonObject(layout.worldSettings) ? layout.worldSettings : {};
  const wind = resolveWind(undefined, normalizeLayoutWind(settings.wind, "worldSettings.wind", []), null);
  return { directionDeg: wind.directionDeg, strength: wind.strength, gust: wind.gust };
}

export function environmentActors(layout: JsonObject, actorId: (key: string) => ActorId): EnvironmentActors {
  const actors: ActorDoc[] = [];
  const notes: EnvironmentNote[] = [];
  const counts = { skyAtmosphere: 0, skyLight: 0, cloudLayer: 0, worldEnvironment: 0, postProcess: 0 };
  const name = (actor: JsonObject, fallback: string): string => (typeof actor.name === "string" && actor.name !== "" ? actor.name : fallback);
  const noteRest = (field: keyof typeof CONVERTED, actor: JsonObject): void => {
    for (const key of Object.keys(actor)) {
      if (CONVERTED[field]!.includes(key)) continue;
      if (key === "hidden") {
        if (actor.hidden === true) notes.push({ field: `${field}.hidden`, count: 1, phase: ENVIRONMENT_FIELD_PHASES.hidden! });
        continue;
      }
      const phase = ENVIRONMENT_FIELD_PHASES[`${field}.${key}`] ?? "?";
      notes.push({ field: `${field}.${key}`, count: 1, phase });
    }
  };

  const sky = isJsonObject(layout.skyAtmosphere) ? layout.skyAtmosphere : null;
  if (sky) {
    actors.push(singleton(actorId("skyAtmosphere"), name(sky, NAMES.skyAtmosphere), "sky", {
      type: SKY_ATMOSPHERE_TAG,
      rayleigh: num(sky.rayleigh, FORGE_SKY.rayleigh),
      turbidity: num(sky.turbidity, FORGE_SKY.turbidity),
      mie: num(sky.mie, FORGE_SKY.mie),
      mieDirectionalG: num(sky.mieDirectionalG, FORGE_SKY.mieDirectionalG),
      exposure: num(sky.exposure, FORGE_SKY.exposure),
    }));
    counts.skyAtmosphere = 1;
    noteRest("skyAtmosphere", sky);
  }

  const reflection = isJsonObject(layout.reflection) ? layout.reflection : null;
  if (reflection) noteRest("reflection", reflection);
  const settings = isJsonObject(layout.worldSettings) ? layout.worldSettings : {};
  const hasSettings = SKY_LIGHT_WORLD_SETTINGS.some((field) => settings[field] !== undefined);
  if (sky || reflection || hasSettings) {
    const capture = sky && isJsonObject(sky.skyLightCapture) ? sky.skyLightCapture : null;
    actors.push(singleton(actorId("skyLight"), NAMES.skyLight, "skyLight", {
      type: SKY_LIGHT_TAG,
      intensity: num(capture?.intensity, num(reflection?.intensity, FORGE_SKY_LIGHT.intensity)),
      ambientColor: hex(settings.ambientColor, FORGE_SKY_LIGHT.ambientColor),
      ambientIntensity: num(settings.ambientIntensity, FORGE_SKY_LIGHT.ambientIntensity),
      backgroundColor: hex(settings.backgroundColor, FORGE_SKY_LIGHT.backgroundColor),
    }));
    counts.skyLight = 1;
  }

  const cloud = isJsonObject(layout.cloudLayer) ? layout.cloudLayer : null;
  if (cloud) {
    actors.push(singleton(actorId("cloudLayer"), name(cloud, NAMES.cloudLayer), "clouds", {
      type: CLOUD_LAYER_TAG,
      color: hex(cloud.color, FORGE_CLOUD.color),
      coverage: num(cloud.coverage, FORGE_CLOUD.coverage),
      density: num(cloud.density, FORGE_CLOUD.density),
      softness: num(cloud.softness, FORGE_CLOUD.softness),
      scale: num(cloud.scale, FORGE_CLOUD.scale),
      speed: num(cloud.speed, FORGE_CLOUD.speed),
    }));
    counts.cloudLayer = 1;
    noteRest("cloudLayer", cloud);
  }

  const wes = isJsonObject(layout.worldEnvironment) ? layout.worldEnvironment : null;
  if (wes) {
    const env = resolveWorldEnvironment(normalizeWorldEnvironment(wes).environment);
    const authoredWind = normalizeLayoutWind(wes.wind, "worldEnvironment.wind", []);
    const baseWind = resolveWind(authoredWind, forgeLevelWind(layout), null);
    const { winterSnowCoverage: _winterSnow, snowTraffic: _traffic, snowDirt: _dirt, snowMinAltitude, ...surface } = env.surface;
    actors.push(singleton(actorId("worldEnvironment"), name(wes, NAMES.worldEnvironment), "environment", {
      type: WORLD_ENVIRONMENT_TAG,
      hour: env.time.hour,
      season: env.season,
      weather: { ...env.weather },
      sunPath: { ...env.sunPath },
      night: { ...env.night },
      surface: { ...surface, ...SURFACE_RATES, snowAltitudeEnabled: snowMinAltitude !== null, snowMinAltitude: snowMinAltitude ?? 0 },
      wind: { useLevelWind: !authoredWind || Object.keys(authoredWind).length === 0,
        directionDeg: baseWind.directionDeg, strength: baseWind.strength, gust: baseWind.gust },
    }));
    counts.worldEnvironment = 1;
    noteRest("worldEnvironment", wes);
    if (isJsonObject(wes.surface) && wes.surface.winterSnowCoverage !== undefined) {
      notes.push({ field: "worldEnvironment.surface.winterSnowCoverage", count: 1, phase: "- (mevsim örtü hedefini değiştirmez; kullanıcı kararı 2026-11-15)" });
    }
    if (env.time.dayLengthMinutes > 0) {
      notes.push({ field: "worldEnvironment.time.dayLengthMinutes", count: 1, phase: ENVIRONMENT_FIELD_PHASES["worldEnvironment.time.dayLengthMinutes"]! });
    }
  }

  const post = isJsonObject(layout.postProcess) ? layout.postProcess : null;
  if (post) {
    const group = (key: (typeof POST_GROUPS)[number]): JsonObject => {
      const authored = isJsonObject(post[key]) ? post[key] : {};
      const values: JsonObject = {};
      for (const [field, fallback] of Object.entries(FORGE_POST[key])) {
        values[field] = typeof fallback === "boolean" ? bool(authored[field], fallback) : num(authored[field], fallback);
      }
      return values;
    };
    const scalar = (key: (typeof POST_SCALARS)[number]): number => num(post[key], FORGE_POST[key]);
    // The schema's field order.
    const component: JsonObject = {
      type: POST_PROCESS_TAG,
      exposure: scalar("exposure"),
      toneMapping: oneOf(post.toneMapping, ["aces", "neutral", "none"], FORGE_POST.toneMapping),
      antialias: oneOf(post.antialias, ["none", "smaa"], FORGE_POST.antialias),
      reflection: "off",
      bloom: group("bloom"),
      saturation: scalar("saturation"),
      contrast: scalar("contrast"),
      temperature: scalar("temperature"),
      tint: scalar("tint"),
      vignette: group("vignette"),
      dof: group("dof"),
      ao: group("ao"),
      chromaticAberration: group("chromaticAberration"),
      grain: group("grain"),
    };
    actors.push(singleton(actorId("postProcess"), name(post, NAMES.postProcess), "post", component));
    counts.postProcess = 1;
    noteRest("postProcess", post);
  }

  return { actors, notes, counts };
}
