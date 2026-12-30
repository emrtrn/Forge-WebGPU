import { exponentialFogDensityFor } from "../world/viewDistance.ts";

/**
 * The look of a new level: the scene settings actors the editor's New Level
 * writes (sky, Sky Light, fog, clouds, World Environment, Post Process, sun).
 * One source: the editor's new level template and World Builder's built level
 * (a level with no look of its own) both read it, so a world starts as a new
 * level looks. Pure data; values tuned in content/levels/test (2026-11-16),
 * World Environment surface as saved in the reference project's level L01 (2026-12-10), the rest as in L03, with TRAA and SSR
 * (2026-11-27). Only new levels use these overrides; schema defaults also serve
 * existing levels.
 */

/** A new level's View Distance (m; user, 2026-11-27); the fog is fitted to it (Fit to View Distance). */
export const NEW_LEVEL_VIEW_DISTANCE = 6000;

export interface NewLevelLookActor {
  /** The editor's Add Actor entry key. */
  readonly entry: string;
  readonly name: string;
  /** The component's id in the actor and its type tag. */
  readonly component: string;
  readonly type: string;
  /** Fields over the schema's defaults. */
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly position?: readonly [number, number, number];
  /** Euler degrees (X, Y, Z). */
  readonly rotation?: readonly [number, number, number];
}

export const NEW_LEVEL_LOOK: readonly NewLevelLookActor[] = [
  { entry: "forge.sky:atmosphere", name: "Sky Atmosphere", component: "sky", type: "forge.skyAtmosphere@1", fields: { rayleigh: 1, turbidity: 2, mie: 0.002, mieDirectionalG: 0.7 } },
  { entry: "forge.sky:light", name: "Sky Light", component: "skyLight", type: "forge.skyLight@1", fields: { intensity: 0.8 } },
  {
    entry: "forge.heightFog", name: "Exponential Height Fog", component: "fog", type: "forge.heightFog@1",
    // Fit to View Distance: exponential, 98 % opaque at the view distance.
    fields: { mode: "exp", density: Number(exponentialFogDensityFor(NEW_LEVEL_VIEW_DISTANCE).toFixed(6)), heightFalloff: 0, startDistance: 0, maxOpacity: 1 },
  },
  { entry: "forge.cloudLayer", name: "Cloud Layer", component: "clouds", type: "forge.cloudLayer@1", fields: { coverage: 0.4, density: 0.4, scale: 8, speed: 0.2 } },
  {
    entry: "forge.worldEnvironment", name: "World Environment", component: "environment", type: "forge.worldEnvironment@3",
    fields: {
      hour: 9,
      surface: {
        weatherDrivesSurface: true,
        snowAccumulationRate: 0.05,
        snowMeltRate: 0.025,
        wettingRate: 0.05,
        dryingRate: 0.025,
        puddleFillRate: 0.01,
        puddleDrainRate: 0.025,
        snowDepthRate: 0.05,
        snowDepthMeltRate: 0.025,
        snowAgingRate: 0.02,
        snowMaxDepth: 0.5,
        wetSpread: 0.2,
        patchSize: 1.5,
      },
    },
  },
  {
    entry: "forge.postProcess", name: "Post Process", component: "post", type: "forge.postProcess@1",
    fields: { antialias: "traa", reflection: "ssr", bloom: { enabled: true, threshold: 1, intensity: 1, radius: 1 }, ao: { enabled: true, radius: 1, intensity: 1 } },
  },
  {
    entry: "forge.light:directional", name: "Sun", component: "light", type: "forge.directionalLight@1",
    fields: { intensity: 10, atmosphereSun: true, castShadow: true, cascadedShadows: true },
    position: [3, 9, 4], rotation: [-55, 35, 0],
  },
];
