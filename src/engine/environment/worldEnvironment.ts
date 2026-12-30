// Ported from Forge WebGL engine/environment/worldEnvironment.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
import type { LayoutWorldEnvironment } from "./worldEnvironmentSettings.ts";
import { PATCH_SIZE_RANGE, PUDDLE_MAX_SLOPE_DEG, SURFACE_PATTERN_DEFAULTS, WET_GLOSS } from "./surfaceResponse.ts";
import { WATER_RIPPLE_DEFAULTS, WATER_RIPPLE_RANGES } from "./rainRipples.ts";
import { SNOW_LOOK_DEFAULTS, SNOW_LOOK_RANGES } from "./snowLook.ts";
import { WEATHER_SKY_DEFAULTS, type WeatherSkyResponses } from "./weatherPresets.ts";
import { normalizeLayoutWind } from "./wind.ts";

/**
 * World Environment (WES) data contract: the season / weather / time-of-day
 * singleton actor's types, defaults and the one normalizer both the loader and
 * the save validator use (WES v0.3 §5.1–5.2).
 *
 * Kept free of three.js so editor core, the save validator and node tests can
 * read it. The actor stores **level defaults** only; the live clock, weather
 * and season are runtime state (editor preview or the Play capability) and are
 * never written back here.
 *
 * Identity rule: `season: "summer"`, `weather.preset: "clear"` and a zero
 * `surface` leave the authored look untouched, so an actor at its defaults only
 * places the sun by the clock.
 */

export type Season = "spring" | "summer" | "autumn" | "winter";
export type WeatherPreset = "clear" | "cloudy" | "rain" | "snow" | "fog";

export const SEASONS: readonly Season[] = ["spring", "summer", "autumn", "winter"];
export const WEATHER_PRESETS: readonly WeatherPreset[] = ["clear", "cloudy", "rain", "snow", "fog"];

export interface ResolvedWorldEnvironment {
  name: string;
  hidden: boolean;
  time: { hour: number; dayLengthMinutes: number };
  sunPath: { azimuthDeg: number; noonElevationDeg: number; sunriseHour: number; sunsetHour: number };
  night: { moonIntensity: number; moonShadowStrength: number; moonColor: string; moonAngularDiameterDeg: number; moonBrightness: number; moonHaloIntensity: number; moonHaloSize: number; starBrightness: number; starDensity: number; starSize: number; ambientFloor: number; ambientIntensity: number };
  season: Season;
  weather: { preset: WeatherPreset; intensity: number };
  surface: {
    snowCoverage: number;
    wetness: number;
    snowDepth: number;
    puddleFill: number;
    snowAge: number;
    winterSnowCoverage: number;
    snowColor: string;
    snowSlopeStartDeg: number;
    snowSlopeEndDeg: number;
    snowMinAltitude: number | null;
    snowAltitudeBlend: number;
    /** Plan phase W4 (surfaceResponse.ts): a standing face's share of the wetness, 0..1. */
    verticalWetting: number;
    /** Plan phase W4: the extra share on the side the wind comes from, at wind strength 1, 0..1. */
    windwardWetting: number;
    /** Steepest slope (degrees) that holds standing water's gloss; steeper ground only looks wet (user decision 2026-11-26). */
    puddleMaxSlopeDeg: number;
    /** The wet patches' gloss, 0..1 (roughness 1 - gloss at the default porosity; user decision 2026-11-26). */
    wetGloss: number;
    /** W5 refinement (surfaceResponse.ts `SurfacePattern`): how far the wet patches reach, 0..1 (the darkening is even). */
    wetSpread: number;
    /** The share of a wet patch that is a puddle (its inner part), 0..1. */
    puddleCore: number;
    /** How far the snow patches reach, 0..1. */
    snowSpread: number;
    snowTraffic?: number;
    snowDirt?: number;
    /** Multiplier on the patch noise sizes. */
    patchSize: number;
    /** Plan phase W6 (rainRipples.ts): the rain rings' strength, cell size (m) and share of falling cells in full rain. */
    rippleStrength: number;
    rippleSize: number;
    rippleDensity: number;
    /** Plan phase W6: the wind's crests on a material's puddle. */
    windRippleStrength: number;
    /** The snow up close (snowLook.ts): its grain, the grain's size, and the light it throws onward. */
    snowGrain: number;
    snowGrainSize: number;
    snowGlow: number;
    /** Snow on plants in pads (1) or even (0). */
    snowClumps: number;
  };
  /** Plan phase W2b: the clouds and the sky under each weather. */
  weatherSky: WeatherSkyResponses;
}

export const WORLD_ENVIRONMENT_DEFAULTS: ResolvedWorldEnvironment = {
  name: "World Environment",
  hidden: false,
  time: { hour: 12, dayLengthMinutes: 0 },
  sunPath: { azimuthDeg: 180, noonElevationDeg: 60, sunriseHour: 6, sunsetHour: 18 },
  night: { moonIntensity: 0.08, moonShadowStrength: 0.45, moonColor: "#9fb4ff", moonAngularDiameterDeg: 1.2, moonBrightness: 1, moonHaloIntensity: 0.5, moonHaloSize: 4, starBrightness: 1, starDensity: 0.5, starSize: 1, ambientFloor: 0.15, ambientIntensity: 1.5 },
  season: "summer",
  weather: { preset: "clear", intensity: 1 },
  surface: {
    snowCoverage: 0,
    wetness: 0,
    snowDepth: 0,
    puddleFill: 0,
    snowAge: 0,
    winterSnowCoverage: 0.6,
    snowColor: "#f2f5fa",
    snowSlopeStartDeg: 30,
    snowSlopeEndDeg: 55,
    snowMinAltitude: null,
    snowAltitudeBlend: 20,
    verticalWetting: 0.35,
    windwardWetting: 0.5,
    puddleMaxSlopeDeg: PUDDLE_MAX_SLOPE_DEG,
    wetGloss: WET_GLOSS,
    wetSpread: 1,
    puddleCore: SURFACE_PATTERN_DEFAULTS.puddleCore!,
    snowSpread: 1,
    snowTraffic: 1,
    snowDirt: 1,
    patchSize: 1,
    ...WATER_RIPPLE_DEFAULTS,
    ...SNOW_LOOK_DEFAULTS,
  },
  weatherSky: WEATHER_SKY_DEFAULTS,
};

/** Fills every field with its default; `null`/`undefined` reads all defaults. */
export function resolveWorldEnvironment(
  actor: LayoutWorldEnvironment | null | undefined,
): ResolvedWorldEnvironment {
  const d = WORLD_ENVIRONMENT_DEFAULTS;
  const a = actor ?? {};
  return {
    name: a.name ?? d.name,
    hidden: a.hidden ?? d.hidden,
    time: { ...d.time, ...a.time },
    sunPath: { ...d.sunPath, ...a.sunPath },
    night: { ...d.night, ...a.night },
    season: a.season ?? d.season,
    weather: { ...d.weather, ...a.weather },
    surface: { ...d.surface, ...a.surface },
    weatherSky: {
      cloudy: { ...d.weatherSky.cloudy, ...a.weatherSky?.cloudy },
      rain: { ...d.weatherSky.rain, ...a.weatherSky?.rain },
      snow: { ...d.weatherSky.snow, ...a.weatherSky?.snow },
      fog: { ...d.weatherSky.fog, ...a.weatherSky?.fog },
    },
  };
}

export interface WorldEnvironmentNormalization {
  /** The sparse, canonical actor; null when the input was not an object. */
  environment: LayoutWorldEnvironment | null;
  /** Fields that were repaired (unknown enum, clamped number, bad color). The level still loads. */
  warnings: string[];
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * The single source of field shape for `layout.worldEnvironment` (loader and
 * `/__save-layout` both run it). Only authored fields survive, so an actor at
 * its defaults stays `{}`; numbers are clamped and rounded, an unknown enum
 * falls back to its default (dropped) and every repair is reported as a
 * warning instead of failing the load. Unknown keys are simply not copied — the
 * save path reports them through `dropped[]`.
 */
export function normalizeWorldEnvironment(value: unknown): WorldEnvironmentNormalization {
  const warnings: string[] = [];
  if (!isRecord(value)) {
    return { environment: null, warnings: ["worldEnvironment must be an object"] };
  }
  const out: LayoutWorldEnvironment = {};
  if (typeof value.name === "string" && value.name.length > 0) out.name = value.name;
  if (value.hidden === true) out.hidden = true;

  const num = (input: unknown, label: string, min: number, max: number, decimals = 3): number | undefined => {
    if (input === undefined) return undefined;
    const n = Number(input);
    if (typeof input === "boolean" || input === null || !Number.isFinite(n)) {
      warnings.push(`worldEnvironment.${label}: ${String(input)} is not a number; using the default`);
      return undefined;
    }
    const clamped = Math.min(max, Math.max(min, n));
    if (clamped !== n) warnings.push(`worldEnvironment.${label}: ${n} clamped to ${clamped}`);
    return Number(clamped.toFixed(decimals));
  };
  const color = (input: unknown, label: string): string | undefined => {
    if (input === undefined) return undefined;
    if (typeof input === "string" && HEX_COLOR.test(input)) return input.toLowerCase();
    warnings.push(`worldEnvironment.${label}: ${String(input)} is not a #rrggbb color; using the default`);
    return undefined;
  };
  const group = (key: string): Record<string, unknown> | null => {
    const raw = value[key];
    if (raw === undefined) return null;
    if (!isRecord(raw)) {
      warnings.push(`worldEnvironment.${key} must be an object; using the defaults`);
      return null;
    }
    return raw;
  };
  const assign = <T extends object>(target: T, key: keyof T, v: unknown): void => {
    if (v !== undefined) (target as Record<string, unknown>)[key as string] = v;
  };

  const time = group("time");
  if (time) {
    const next: NonNullable<LayoutWorldEnvironment["time"]> = {};
    const hour = num(time.hour, "time.hour", 0, 24);
    assign(next, "hour", hour === undefined ? undefined : hour >= 24 ? 0 : hour);
    assign(next, "dayLengthMinutes", num(time.dayLengthMinutes, "time.dayLengthMinutes", 0, 1440));
    if (Object.keys(next).length > 0) out.time = next;
  }

  const sunPath = group("sunPath");
  if (sunPath) {
    const next: NonNullable<LayoutWorldEnvironment["sunPath"]> = {};
    const azimuth = num(sunPath.azimuthDeg, "sunPath.azimuthDeg", -360, 360);
    assign(next, "azimuthDeg", azimuth === undefined ? undefined : Number(wrapDegrees(azimuth).toFixed(3)) % 360);
    assign(next, "noonElevationDeg", num(sunPath.noonElevationDeg, "sunPath.noonElevationDeg", 5, 90));
    assign(next, "sunriseHour", num(sunPath.sunriseHour, "sunPath.sunriseHour", 0, 23.5));
    assign(next, "sunsetHour", num(sunPath.sunsetHour, "sunPath.sunsetHour", 0.5, 24));
    const sunrise = next.sunriseHour ?? WORLD_ENVIRONMENT_DEFAULTS.sunPath.sunriseHour;
    const sunset = next.sunsetHour ?? WORLD_ENVIRONMENT_DEFAULTS.sunPath.sunsetHour;
    if (sunset - sunrise < 0.5) {
      warnings.push(`worldEnvironment.sunPath: sunset ${sunset} must be at least 0.5 h after sunrise ${sunrise}; using the default day`);
      delete next.sunriseHour;
      delete next.sunsetHour;
    }
    if (Object.keys(next).length > 0) out.sunPath = next;
  }

  const night = group("night");
  if (night) {
    const next: NonNullable<LayoutWorldEnvironment["night"]> = {};
    assign(next, "moonIntensity", num(night.moonIntensity, "night.moonIntensity", 0, 2));
    assign(next, "moonShadowStrength", num(night.moonShadowStrength, "night.moonShadowStrength", 0, 1));
    assign(next, "moonColor", color(night.moonColor, "night.moonColor"));
    assign(next, "moonAngularDiameterDeg", num(night.moonAngularDiameterDeg, "night.moonAngularDiameterDeg", 0.1, 10));
    assign(next, "moonBrightness", num(night.moonBrightness, "night.moonBrightness", 0, 10));
    assign(next, "moonHaloIntensity", num(night.moonHaloIntensity, "night.moonHaloIntensity", 0, 5));
    assign(next, "moonHaloSize", num(night.moonHaloSize, "night.moonHaloSize", 0.5, 12));
    assign(next, "starBrightness", num(night.starBrightness, "night.starBrightness", 0, 5));
    assign(next, "starDensity", num(night.starDensity, "night.starDensity", 0, 1));
    assign(next, "starSize", num(night.starSize, "night.starSize", 0.5, 3));
    assign(next, "ambientFloor", num(night.ambientFloor, "night.ambientFloor", 0, 1));
    assign(next, "ambientIntensity", num(night.ambientIntensity, "night.ambientIntensity", 0, 10));
    if (Object.keys(next).length > 0) out.night = next;
  }

  if (value.season !== undefined) {
    if (SEASONS.includes(value.season as Season)) out.season = value.season as Season;
    else warnings.push(`worldEnvironment.season: unknown season ${String(value.season)}; using "${WORLD_ENVIRONMENT_DEFAULTS.season}"`);
  }

  const weather = group("weather");
  if (weather) {
    const next: NonNullable<LayoutWorldEnvironment["weather"]> = {};
    if (weather.preset !== undefined) {
      if (WEATHER_PRESETS.includes(weather.preset as WeatherPreset)) next.preset = weather.preset as WeatherPreset;
      else warnings.push(`worldEnvironment.weather.preset: unknown preset ${String(weather.preset)}; using "${WORLD_ENVIRONMENT_DEFAULTS.weather.preset}"`);
    }
    assign(next, "intensity", num(weather.intensity, "weather.intensity", 0, 1));
    if (Object.keys(next).length > 0) out.weather = next;
  }

  const surface = group("surface");
  if (surface) {
    const next: NonNullable<LayoutWorldEnvironment["surface"]> = {};
    assign(next, "snowCoverage", num(surface.snowCoverage, "surface.snowCoverage", 0, 1));
    assign(next, "wetness", num(surface.wetness, "surface.wetness", 0, 1));
    assign(next, "snowDepth", num(surface.snowDepth, "surface.snowDepth", 0, 2));
    assign(next, "puddleFill", num(surface.puddleFill, "surface.puddleFill", 0, 1));
    assign(next, "snowAge", num(surface.snowAge, "surface.snowAge", 0, 1));
    assign(next, "winterSnowCoverage", num(surface.winterSnowCoverage, "surface.winterSnowCoverage", 0, 1));
    assign(next, "snowColor", color(surface.snowColor, "surface.snowColor"));
    assign(next, "snowSlopeStartDeg", num(surface.snowSlopeStartDeg, "surface.snowSlopeStartDeg", 0, 90));
    assign(next, "snowSlopeEndDeg", num(surface.snowSlopeEndDeg, "surface.snowSlopeEndDeg", 0, 90));
    if (surface.snowMinAltitude === null) next.snowMinAltitude = null;
    else assign(next, "snowMinAltitude", num(surface.snowMinAltitude, "surface.snowMinAltitude", -100000, 100000));
    assign(next, "snowAltitudeBlend", num(surface.snowAltitudeBlend, "surface.snowAltitudeBlend", 0, 10000));
    assign(next, "verticalWetting", num(surface.verticalWetting, "surface.verticalWetting", 0, 1));
    assign(next, "windwardWetting", num(surface.windwardWetting, "surface.windwardWetting", 0, 1));
    assign(next, "puddleMaxSlopeDeg", num(surface.puddleMaxSlopeDeg, "surface.puddleMaxSlopeDeg", 0, 45));
    assign(next, "wetGloss", num(surface.wetGloss, "surface.wetGloss", 0, 1));
    assign(next, "puddleCore", num(surface.puddleCore, "surface.puddleCore", 0, 1));
    assign(next, "wetSpread", num(surface.wetSpread, "surface.wetSpread", 0, 1));
    assign(next, "snowSpread", num(surface.snowSpread, "surface.snowSpread", 0, 1));
    assign(next, "snowTraffic", num(surface.snowTraffic, "surface.snowTraffic", 0, 2));
    assign(next, "snowDirt", num(surface.snowDirt, "surface.snowDirt", 0, 2));
    assign(next, "patchSize", num(surface.patchSize, "surface.patchSize", PATCH_SIZE_RANGE[0], PATCH_SIZE_RANGE[1]));
    for (const key of ["rippleStrength", "rippleSize", "rippleDensity", "windRippleStrength"] as const) {
      assign(next, key, num(surface[key], `surface.${key}`, WATER_RIPPLE_RANGES[key][0], WATER_RIPPLE_RANGES[key][1]));
    }
    for (const key of ["snowGrain", "snowGrainSize", "snowGlow", "snowClumps"] as const) {
      assign(next, key, num(surface[key], `surface.${key}`, SNOW_LOOK_RANGES[key][0], SNOW_LOOK_RANGES[key][1]));
    }
    if (Object.keys(next).length > 0) out.surface = next;
  }

  const weatherSky = group("weatherSky");
  if (weatherSky) {
    const next: NonNullable<LayoutWorldEnvironment["weatherSky"]> = {};
    for (const preset of ["cloudy", "rain", "snow", "fog"] as const) {
      const raw = weatherSky[preset];
      if (raw === undefined) continue;
      if (!isRecord(raw)) {
        warnings.push(`worldEnvironment.weatherSky.${preset} must be an object; using the defaults`);
        continue;
      }
      const entry: NonNullable<NonNullable<LayoutWorldEnvironment["weatherSky"]>["rain"]> = {};
      for (const key of ["cloudCoverage", "cloudDensity", "cloudColorMix", "cloudShade", "skyOvercast"] as const) {
        assign(entry, key, num(raw[key], `weatherSky.${preset}.${key}`, 0, 1));
      }
      assign(entry, "cloudColor", color(raw.cloudColor, `weatherSky.${preset}.cloudColor`));
      if (Object.keys(entry).length > 0) next[preset] = entry;
    }
    if (Object.keys(next).length > 0) out.weatherSky = next;
  }

  // Not default-filled by resolveWorldEnvironment: an absent group falls back
  // to worldSettings.wind (see resolveWind in ./wind).
  const wind = normalizeLayoutWind(value.wind, "worldEnvironment.wind", warnings);
  if (wind && Object.keys(wind).length > 0) out.wind = wind;

  return { environment: out, warnings };
}

/** Wraps degrees into [0, 360). */
export function wrapDegrees(degrees: number): number {
  const wrapped = ((degrees % 360) + 360) % 360;
  return wrapped >= 360 ? 0 : wrapped;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
