import type { LayoutWind } from "./wind.ts";
import type { WeatherSkyResponse } from "./weatherPresets.ts";

/**
 * Singleton environment actor: World Environment (WES) — time of day, season,
 * weather and the (K2) visual snow/wetness cover. It stores **level defaults**
 * only: the editor preview and the Play clock are runtime state and never write
 * here, and WES never writes the Sun/Sky/Fog/Cloud actors either — it overrides
 * their render objects. All fields are optional; absent reads the defaults in
 * `engine/environment/worldEnvironment.ts`, which also holds the normalizer the
 * loader and the save validator share.
 */
export interface LayoutWorldEnvironment {
  /** Display name in the Outliner. Absent means "World Environment". */
  name?: string;
  /** true turns WES off: the authored sky/fog/sun render exactly as without the actor. */
  hidden?: boolean;
  time?: {
    /** Level default hour, 0 ≤ h < 24. */
    hour?: number;
    /** Play: real minutes per 24 game hours; 0 stops the clock. */
    dayLengthMinutes?: number;
  };
  sunPath?: {
    /** Compass direction of the noon sun in degrees (0 = +Z). */
    azimuthDeg?: number;
    /** Noon sun elevation, 5..90 degrees. */
    noonElevationDeg?: number;
    sunriseHour?: number;
    sunsetHour?: number;
  };
  night?: {
    /** Intensity multiplier of the directional light while it is the moon. */
    moonIntensity?: number;
    /** 0..1 multiplier of the authored shadow strength at night; 0 disables moon shadows. */
    moonShadowStrength?: number;
    moonColor?: string;
    /** Visible full-moon diameter in degrees (art-directed, not an astronomical calendar). */
    moonAngularDiameterDeg?: number;
    /** Visible disc brightness, independent of direct light intensity; 0 hides it. */
    moonBrightness?: number;
    /** Independent soft glow outside the lunar disc (0..5; 0 disables). */
    moonHaloIntensity?: number;
    /** Halo extent beyond the limb, in moon radii (0.5..12). */
    moonHaloSize?: number;
    /** Live sky star radiance, 0 disables stars (0..5). */
    starBrightness?: number;
    /** Fraction of the deterministic star population (0..1). */
    starDensity?: number;
    /** Angular size multiplier (0.5..3). */
    starSize?: number;
    /** Lower bound of the night ambient as a fraction of the authored ambient. */
    ambientFloor?: number;
    /** Independent night fill in moonColor (absolute AmbientLight intensity); 0 disables it. Fades out by day. */
    ambientIntensity?: number;
  };
  season?: "spring" | "summer" | "autumn" | "winter";
  weather?: {
    preset?: "clear" | "cloudy" | "rain" | "snow" | "fog";
    /** 0..1 blend from `clear` to the preset. */
    intensity?: number;
  };
  /** Initial surface amounts and appearance. Snow depth is in metres. */
  surface?: {
    snowCoverage?: number;
    wetness?: number;
    snowDepth?: number;
    puddleFill?: number;
    snowAge?: number;
    winterSnowCoverage?: number;
    snowColor?: string;
    snowSlopeStartDeg?: number;
    snowSlopeEndDeg?: number;
    /** World Y; null = no altitude limit. */
    snowMinAltitude?: number | null;
    snowAltitudeBlend?: number;
    /** Plan phase W4: a standing face's share of the wetness, and the extra on the side the wind comes from. */
    verticalWetting?: number;
    windwardWetting?: number;
    /** Steepest slope (degrees) that holds standing water's gloss. */
    puddleMaxSlopeDeg?: number;
    /** The wet patches' gloss, and the share of a wet patch that is a puddle. */
    wetGloss?: number;
    puddleCore?: number;
    /** W5 refinement: how far the wet and snow patches reach, and the patch size multiplier. */
    wetSpread?: number;
    snowSpread?: number;
    snowTraffic?: number;
    snowDirt?: number;
    patchSize?: number;
    /** Plan phase W6: rain rings and the puddles' wind ripples. */
    rippleStrength?: number;
    rippleSize?: number;
    rippleDensity?: number;
    windRippleStrength?: number;
    /** The snow up close: its grain, the grain's size, and the light it throws onward. */
    snowGrain?: number;
    snowGrainSize?: number;
    snowGlow?: number;
    /** Snow on plants in pads (1) or even (0). */
    snowClumps?: number;
  };
  /** Faz 6 sway wind; absent falls back to `worldSettings.wind`. Weather and season scale it. */
  wind?: LayoutWind;
  /** Plan phase W2b: how each weather changes the clouds and the sky; absent fields take the defaults. */
  weatherSky?: Partial<Record<"cloudy" | "rain" | "snow" | "fog", Partial<WeatherSkyResponse>>>;
}
