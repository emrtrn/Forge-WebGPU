// World Environment: runtime subsystem.
//
// The level's singleton becomes the live World Environment (Forge WebGL's
// WorldEnvironmentController, ported as it is): the hour, season, weather and
// surface state started from the level defaults, which gameplay changes
// through the controller (`WorldEnvironmentService`). The component is only
// read: the live state is never written back (WES §4.4). The hour stays where
// it is set; there is no day length (phase 3 decision 8). A timed transition
// (`transitionTo`, plan phase 3 step 7) runs on the world's tick, before
// physics, so the frame drawn after it sees the hour it reached.

import { defineSubsystem } from "../../core/index.ts";
import { normalizeWorldEnvironment, resolveWorldEnvironment, type ResolvedWorldEnvironment } from "../../engine/environment/worldEnvironment.ts";
import { WorldEnvironmentController, type SavedAutoSeason, type SavedAutoWeather } from "../../engine/environment/worldEnvironmentController.ts";
import { WorldEnvironmentKey, WorldEnvironmentServiceKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { WorldEnvironment, type WorldEnvironmentData } from "./schema.ts";

/** The component in Forge's layout shape, which the ported controller and resolver read. */
export function forgeWorldEnvironment(data: WorldEnvironmentData) {
  return {
    time: { hour: data.hour, dayLengthMinutes: 0 },
    sunPath: { ...data.sunPath },
    night: { ...data.night },
    season: data.season,
    weather: { ...data.weather },
    surface: {
      snowCoverage: data.surface.snowCoverage, wetness: data.surface.wetness,
      snowDepth: data.surface.snowDepth, puddleFill: data.surface.puddleFill, snowAge: data.surface.snowAge,
      snowColor: data.surface.snowColor, snowSlopeStartDeg: data.surface.snowSlopeStartDeg,
      snowSlopeEndDeg: data.surface.snowSlopeEndDeg,
      snowMinAltitude: data.surface.snowAltitudeEnabled ? data.surface.snowMinAltitude : null,
      snowAltitudeBlend: data.surface.snowAltitudeBlend,
      verticalWetting: data.surface.verticalWetting, windwardWetting: data.surface.windwardWetting,
      puddleMaxSlopeDeg: data.surface.puddleMaxSlopeDeg, wetGloss: data.surface.wetGloss, puddleCore: data.surface.puddleCore,
      wetSpread: data.surface.wetSpread, snowSpread: data.surface.snowSpread, patchSize: data.surface.patchSize,
      snowTraffic: data.surface.snowTraffic ? data.surface.trafficAmount : 0, snowDirt: data.surface.snowDirt,
      rippleStrength: data.surface.rippleStrength, rippleSize: data.surface.rippleSize,
      rippleDensity: data.surface.rippleDensity, windRippleStrength: data.surface.windRippleStrength,
      snowGrain: data.surface.snowGrain, snowGrainSize: data.surface.snowGrainSize, snowGlow: data.surface.snowGlow,
      snowClumps: data.surface.snowClumps,
    },
    weatherSky: { cloudy: { ...data.weatherSky.cloudy }, rain: { ...data.weatherSky.rain }, snow: { ...data.weatherSky.snow }, fog: { ...data.weatherSky.fog } },
    ...(!data.wind.useLevelWind ? { wind: { directionDeg: data.wind.directionDeg, strength: data.wind.strength, gust: data.wind.gust } } : {}),
  };
}

export const WorldEnvironmentSubsystem = defineSubsystem({
  id: "forge.worldEnvironment",
  // The editor's viewport shows it as the game does (plan phase 4).
  inEditor: true,
  tickGroups: ["prePhysics"],
  create(ctx) {
    const controller = new WorldEnvironmentController();
    const runtime: { controller: WorldEnvironmentController; environment: ResolvedWorldEnvironment | null } = { controller, environment: null };
    let loaded: unknown = null;
    let record: Record<string, unknown> | null = null;
    const stop = controller.onChanged((state) => {
      if (record) record.liveEnvironment = { initialized: true, ...structuredClone(state), surfaceTarget: controller.getSurfaceTarget(), autoWeather: controller.getAutoWeather(), autoSeason: controller.getAutoSeason() };
    });
    const refresh = (): void => {
      const component = ctx.componentsOf(WorldEnvironment.name)[0]?.component ?? null;
      if (component === loaded) return;
      loaded = component;
      record = component;
      if (component === null) {
        controller.clear();
        runtime.environment = null;
        return;
      }
      const layout = forgeWorldEnvironment(component as unknown as WorldEnvironmentData);
      const saved = structuredClone(component.liveEnvironment) as ({ initialized?: boolean } & Parameters<typeof controller.restore>[0]) | undefined;
      const { surface, autoWeather, autoSeason } = component as unknown as WorldEnvironmentData;
      // The editor's viewport keeps the authored season and weather; its preview starts the automatic ones itself.
      const game = ctx.mode === "game";
      controller.load(layout, surface, { ...autoWeather, enabled: game && autoWeather.enabled }, { ...autoSeason, enabled: game && autoSeason.enabled });
      if (saved?.initialized) controller.restore(saved);
      runtime.environment = resolveWorldEnvironment(normalizeWorldEnvironment(layout).environment);
    };
    ctx.services.provide(WorldEnvironmentKey, runtime);
    ctx.services.provide(WorldEnvironmentServiceKey, controller);
    return {
      actorsAdded: refresh,
      actorsRemoved: refresh,
      tick: (_group, dt) => {
        controller.advance(dt);
        // The countdown alone is no change of state: only what a save reads follows it.
        const live = record?.liveEnvironment as { autoWeather?: SavedAutoWeather; autoSeason?: SavedAutoSeason } | undefined;
        if (live && controller.autoWeather) live.autoWeather = controller.getAutoWeather();
        if (live && controller.autoSeason) live.autoSeason = controller.getAutoSeason();
      },
      dispose: () => {
        stop();
        record = null;
        controller.clear();
        runtime.environment = null;
        loaded = null;
      },
    };
  },
});
