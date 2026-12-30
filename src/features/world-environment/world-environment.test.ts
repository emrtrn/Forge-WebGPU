import { describe, expect, test } from "vitest";
import { createComponent, createSchemaRegistry, formOf, installFeatures, normalizeLevel } from "../../core/index.ts";
import { AUTO_SEASON_DEFAULTS } from "../../engine/environment/autoSeason.ts";
import { AUTO_WEATHER_DEFAULTS } from "../../engine/environment/autoWeather.ts";
import { SEASON_MELT } from "../../engine/environment/surfaceCondition.ts";
import { normalizeWorldEnvironment, SEASONS as FORGE_SEASONS, WEATHER_PRESETS as FORGE_WEATHER, WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { WorldEnvironmentKey } from "../../engine/environment/worldEnvironmentRuntime.ts";
import { assembleLevel } from "../../runtime/assembler.ts";
import { createWorld } from "../../runtime/world.ts";
import worldEnvironmentFeature from "./feature.ts";
import { forgeWorldEnvironment } from "./runtime.ts";
import { SEASONS, WEATHER_PRESETS, WorldEnvironment } from "./schema.ts";

describe("world environment schema", () => {
  test("defaults preserve Forge's lighting and neutral cover; wind inherits the level", () => {
    const d = WORLD_ENVIRONMENT_DEFAULTS;
    expect(createComponent(WorldEnvironment)).toMatchObject({
      type: "forge.worldEnvironment@3", hour: d.time.hour, season: d.season, weather: d.weather, sunPath: d.sunPath, night: d.night,
      surface: { snowCoverage: 0, wetness: 0 }, wind: { useLevelWind: true },
    });
    expect(createComponent(WorldEnvironment).autoWeather).toEqual(AUTO_WEATHER_DEFAULTS);
    expect(createComponent(WorldEnvironment).autoSeason).toEqual(AUTO_SEASON_DEFAULTS);
    expect(createComponent(WorldEnvironment).surface.seasonMelt).toEqual(SEASON_MELT);
    expect(SEASONS).toEqual(FORGE_SEASONS);
    expect(WEATHER_PRESETS).toEqual(FORGE_WEATHER);
  });

  test("the component in Forge's layout shape passes Forge's normalizer untouched, with the clock stopped", () => {
    const layout = forgeWorldEnvironment(createComponent(WorldEnvironment));
    const { environment, warnings } = normalizeWorldEnvironment(layout);
    expect(warnings).toEqual([]);
    expect(environment).toEqual(layout);
    expect(layout.time.dayLengthMinutes).toBe(0);
  });

  test("every row has an English name and a Turkish hint", () => {
    const rows = formOf(WorldEnvironment).fields;
    expect(rows.map((field) => field.key)).toEqual(["hour", "season", "autoSeason", "surface", "wind", "weather", "autoWeather", "precipitation", "weatherSky", "sunPath", "night"]);
    const flat = (fields: typeof rows): typeof rows =>
      fields.flatMap((field) => (field.kind === "object" ? [field, ...flat(field.fields)] : [field]));
    for (const field of flat(rows)) {
      expect(field.hint, field.path).toBeTruthy();
      expect(field.label, field.path).toMatch(/^[A-Z]/);
    }
  });
});

describe("world environment end to end: level -> world -> service", () => {
  const registry = createSchemaRegistry();
  installFeatures([worldEnvironmentFeature], registry);
  const options = { strict: true, registry, resolveClass: () => undefined };
  const actor = "act_dddddddddddddddddddddddddddddddd";

  function play(actors: unknown[]) {
    const level = normalizeLevel({ schema: "forge.level/1", id: "lvl_33333333333333333333333333333333", actors }, options);
    expect(level.issues).toEqual([]);
    const world = createWorld({ ...options, features: [worldEnvironmentFeature] });
    world.init();
    assembleLevel(world, level.value!, options);
    world.beginPlay();
    return world;
  }

  test("an older level gets traffic by default and the switch overrides the amount", () => {
    for (const [surface, expected] of [[{}, 1], [{ trafficAmount: 1.75 }, 1.75], [{ snowTraffic: false, trafficAmount: 2 }, 0]] as const) {
      const world = play([{ id: actor, name: "World Environment", components: { environment: {
        type: "forge.worldEnvironment@3", surface,
      } } }]);
      expect(world.services.require(WorldEnvironmentKey).environment?.surface.snowTraffic).toBe(expected);
      world.dispose();
    }
  });

  test("the level's hour and weather start the live state; the hour stays where it is", () => {
    const world = play([{ id: actor, name: "World Environment", components: { environment: {
      type: "forge.worldEnvironment@1", hour: 21.5, weather: { preset: "rain", intensity: 0.5 }, sunPath: { azimuthDeg: 96 },
    } } }]);
    const runtime = world.services.require(WorldEnvironmentKey);
    expect(runtime.controller.active).toBe(true);
    expect(runtime.controller.running).toBe(false);
    expect(runtime.controller.current()).toMatchObject({ hour: 21.5, season: "summer", weather: { preset: "rain", intensity: 0.5 } });
    expect(runtime.environment?.sunPath.azimuthDeg).toBe(96);
    world.tick(10);
    expect(runtime.controller.current()?.hour).toBe(21.5);
    runtime.controller.setHour(6);
    expect(runtime.controller.current()?.hour).toBe(6);
    world.dispose();
    expect(runtime.controller.active).toBe(false);
    expect(runtime.environment).toBeNull();
  });

  test("a timed transition runs on the world's tick, then the hour stands still", async () => {
    const world = play([{ id: actor, name: "World Environment", components: { environment: { type: "forge.worldEnvironment@1", hour: 20 } } }]);
    const controller = world.services.require(WorldEnvironmentKey).controller;
    const reached = controller.transitionTo({ hour: 6, seconds: 2 });
    expect(controller.transitioning).toBe(true);
    // The world clamps a step to MAX_TICK_SECONDS (0.1): ten steps are one second.
    for (let i = 0; i < 10; i += 1) world.tick(0.1);
    expect(controller.current()?.hour).toBeCloseTo(1, 9);
    for (let i = 0; i < 11; i += 1) world.tick(0.1);
    expect(controller.current()?.hour).toBe(6);
    expect(controller.transitioning).toBe(false);
    await expect(reached).resolves.toBe(true);
    world.tick(0.1);
    expect(controller.current()?.hour).toBe(6);
    // Ending the level cuts a running transition short.
    const cut = controller.transitionTo({ hour: 12, seconds: 5 });
    world.dispose();
    await expect(cut).resolves.toBe(false);
  });

  test("automatic weather and seasons run in the game; the editor's viewport keeps the authored ones; a save sees the countdowns", () => {
    const actors = [{ id: actor, name: "World Environment", components: { environment: { type: "forge.worldEnvironment@3", autoWeather: { enabled: true, minMinutes: 0.1, maxMinutes: 0.1, seed: 3 }, autoSeason: { enabled: true, seasonMinutes: 0.1, transitionSeconds: 10 } } } }];
    const world = play(actors);
    const controller = world.services.require(WorldEnvironmentKey).controller;
    expect(controller.getAutoWeather().remaining).toBeCloseTo(6, 9);
    for (let i = 0; i < 20; i += 1) world.tick(0.1);
    const live = world.context.componentsOf("forge.worldEnvironment")[0]!.component.liveEnvironment as { autoWeather: { remaining: number }; autoSeason: { remaining: number } };
    expect(live.autoWeather.remaining).toBeCloseTo(4, 9);
    expect(live.autoSeason.remaining).toBeCloseTo(4, 9);
    for (let i = 0; i < 41; i += 1) world.tick(0.1);
    expect(controller.getState().weather.preset).not.toBe("clear");
    expect(controller.getState()).toMatchObject({ seasonFrom: "summer", season: "autumn" });
    world.dispose();

    const level = normalizeLevel({ schema: "forge.level/1", id: "lvl_33333333333333333333333333333333", actors }, options);
    const editor = createWorld({ ...options, features: [worldEnvironmentFeature], mode: "editor" });
    editor.init();
    assembleLevel(editor, level.value!, options);
    editor.beginPlay();
    const preview = editor.services.require(WorldEnvironmentKey).controller;
    expect(preview.autoWeather).toBe(false);
    expect(preview.autoSeason).toBe(false);
    preview.setAutoWeather(true);
    expect(preview.autoWeather).toBe(true);
    editor.dispose();
  });

  test("no World Environment: inactive; one spawned or destroyed at runtime follows", () => {
    const world = play([]);
    const runtime = world.services.require(WorldEnvironmentKey);
    expect(runtime.controller.active).toBe(false);
    world.context.spawnActors([{ id: actor, components: { environment: { type: "forge.worldEnvironment@1", hour: 9 } } }]);
    expect(runtime.controller.current()?.hour).toBe(9);
    world.context.destroyActors([actor]);
    expect(runtime.controller.active).toBe(false);
    expect(runtime.environment).toBeNull();
  });
});
