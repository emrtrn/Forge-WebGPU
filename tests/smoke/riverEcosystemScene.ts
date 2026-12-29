// measure:river-ecosystem's project and levels, shared by its config (which builds them) and its specs.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringifyDocument } from "../../src/core/level/levelParts.ts";
import type { LevelCellDoc, LevelCellIndexDoc, PlainActor } from "../../src/core/level/model.ts";
import { IDENTITY_TRANSFORM } from "../../src/core/schema/fields.ts";
import { WorldEnvironment } from "../../src/features/world-environment/schema.ts";
import { fileRevision } from "../../tools/assets/revision.ts";
import { REPO_ROOT } from "./renderPaths.ts";
import { prepareRiverProject, RIVER_CAMERA, RIVER_WORLDS } from "./riverReference.ts";

/** A copy of the PRE reference project; neither it nor samples/starter is written. */
export const RIVER_PROJECT = join(REPO_ROOT, ".forge-cache", "measure-river-ecosystem", "starter");
export const RIVER_PROFILES = ["ForestCreek", "MountainRiver"] as const;
export type RiverProfile = typeof RIVER_PROFILES[number];
/** The two worlds with a close bank pose (G1, G2). */
export const RIVER_SEEDS = [11, 37687] as const;
export const STREAM_LEVEL = "content/levels/Pre07c";
export const AQUATIC_PROFILES = ["WetlandRiver", "VegetatedStream"] as const;
export const aquaticLevel = (profile: typeof AQUATIC_PROFILES[number]) => "content/levels/Pre11c" + profile;
export const TURBID_LEVEL = "content/levels/Pre11cTurbid";
export const mediterraneanLevel = (seed: number) => "content/levels/Pre11d" + seed;
export const braidedLevel = (seed: number) => "content/levels/Pre14a" + seed;
export const TRANSITIONS = [
  ["MountainRiver", "ForestCreek"],
  ["MediterraneanRiver", "WetlandRiver"],
] as const;
export const transitionLevel = (from: string) => "content/levels/Pre11e" + from;
export const RIVER_SEASON_LEVELS = [
  { profile: "ForestCreek", seed: 11 },
  { profile: "MountainRiver", seed: 11 },
  { profile: "TemperateRiver", seed: 37687 },
  { profile: "WetlandRiver", seed: 37687 },
  { profile: "MediterraneanRiver", seed: 37687 },
  { profile: "BraidedRiver", seed: 37687 },
  { profile: "VegetatedStream", seed: 37687 },
  { profile: "ForestCreek", seed: 37687 },
] as const;
export type RiverSeasonLevel = typeof RIVER_SEASON_LEVELS[number];
export const riverSeasonLevel = ({ profile, seed }: RiverSeasonLevel) => `content/levels/River${seed}${profile}-seasons`;

// A disposable trial, independent of PRE-11c's eventual Vegetated Stream profile.
function streamProfile() {
  const band = (min: number, max: number, falloff = 0.03) => ({ enabled: true, min, max, falloff });
  const layer = (name: string, seed: number, density: number, depth: ReturnType<typeof band>,
    calm: ReturnType<typeof band>, streamHeight = 0) => {
    const type = readJson<{ id: string }>(join(REPO_ROOT, "content/packs/starter/procgen/grass", name,
      name + "_" + seed + ".foliagetype.json"));
    const flowering = name === "RiverCrowfoot";
    return { id: name + "-" + seed, foliageType: type.id, category: "submerged", zone: "margin",
      density, depth, calm, alignToFlow: true, streamHeight,
      distance: band(streamHeight ? 0.55 : 0.08, 8, 0.05),
      cluster: { enabled: true, spacing: flowering ? 3.4 : 2.2, radius: flowering ? 1.17 : 0.78 },
      ...(flowering ? { stand: "crowfoot" } : {}) };
  };
  return { schema: "forge.riverEcosystemProfile/1", id: id("ast", "stream-trial"), layers: [
    ...[7, 19, 31].map(seed => layer("RiverCrowfoot", seed, 0.5, band(0.27, 0.38), band(0, 0.28), 0.32)),
    layer("RiverStarwort", 13, 2.8, band(0.17, 0.23), band(0, 0.6), 0.2),
    layer("RiverWatercress", 13, 4.5, band(0.02, 0.085), band(0, 1)),
    layer("RiverPondweed", 13, 1.5, band(0.4, 0.62), band(0, 0.45)),
    layer("RiverEelgrass", 13, 3, band(0.36, 0.62), band(0.38, 1, 0.09)),
  ] };
}

/**
 * Each stage draws the one before it and more: the bare river, the component with its bank shading only, the
 * boulders, logs and bank trees, the stones, shrubs and branches, then the whole profile.
 */
export const RIVER_STAGES = ["off", "ground", "mass", "middle", "full"] as const;
export type RiverStage = typeof RIVER_STAGES[number];
const MASS = /^(boulder|log|bank-tree|bank-roots|cut-roots)/;
const MIDDLE = /^(stones|bar-cobble|hazel|branch|drift)/;
const STAGE_LAYERS: Record<Exclude<RiverStage, "off">, (layer: string) => boolean> = {
  ground: () => false, mass: (layer) => MASS.test(layer), middle: (layer) => MASS.test(layer) || MIDDLE.test(layer), full: () => true,
};

export const riverLevel = (seed: number, profile: RiverProfile, stage: RiverStage): string =>
  `content/levels/River${seed}${stage === "off" ? "Off" : `${profile}-${stage}`}`;
/** The full stage with the starter pack's third person character in it. */
export const walkLevel = (seed: number, profile: RiverProfile): string => `content/levels/River${seed}${profile}-walk`;
export const WALKER = "act_f013e046136d439d8e24129da7791002";
export const WALK_START = "act_f013e046136d439d8e24129da7791001";

const id = (prefix: string, name: string): string => `${prefix}_${createHash("sha256").update(`measure:${name}`).digest("hex").slice(0, 32)}`;
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const writeJson = (path: string, value: unknown): void => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);

interface Level { id: string; settings: Record<string, unknown>; actors: PlainActor[] }

function seasonEnvironment(level: Level): void {
  const existing = level.actors.flatMap((actor) => Object.values(actor.components ?? {}))
    .find(({ type }) => type.startsWith("forge.worldEnvironment@"));
  const type = `forge.worldEnvironment@${WorldEnvironment.version}` as const;
  const environment = {
    ...existing, type, hour: RIVER_CAMERA.hour, season: "summer",
    weather: { preset: "clear", intensity: 0 },
    autoSeason: { enabled: false }, autoWeather: { enabled: false },
    surface: { ...existing?.surface as object | undefined, weatherDrivesSurface: false, snowCoverage: 0, wetness: 0 },
  };
  if (existing) {
    Object.assign(existing, environment);
    return;
  }
  level.actors.push({
    id: id("act", `${level.id}:environment`) as PlainActor["id"], name: "World Environment",
    class: null, parent: null, spatiallyLoaded: false, transform: structuredClone(IDENTITY_TRANSFORM),
    components: { environment },
  });
}

/** Builds the levels from `FORGE_PRE_PROJECT`, or from a new reference project. */
export function prepareRiverEcosystemProject(): void {
  const base = process.env.FORGE_PRE_PROJECT ?? prepareRiverProject(join(REPO_ROOT, ".forge-cache", "measure-river-ecosystem"));
  rmSync(RIVER_PROJECT, { recursive: true, force: true });
  cpSync(base, RIVER_PROJECT, { recursive: true, filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  addRiverLevels(RIVER_PROJECT);
}

/** Populate a disposable PRE project, keeping each copied cell index in sync with the bytes on disk. */
export function addRiverLevels(project: string): void {
  const profiles = join(project, "content", "ecosystems");
  mkdirSync(profiles, { recursive: true });
  const profileIds = new Map<string, string>();
  for (const profile of RIVER_PROFILES) {
    const source = readJson<{ id: string; layers: { id: string }[] }>(join(REPO_ROOT, "content", "packs", "starter", "ecosystems", `${profile}.riverecosystem.json`));
    for (const [stage, keeps] of Object.entries(STAGE_LAYERS)) {
      const name = `${profile}-${stage}`;
      // The whole profile is the pack's own.
      profileIds.set(name, stage === "full" ? source.id : id("ast", name));
      if (stage !== "full") writeJson(join(profiles, `${name}.riverecosystem.json`), { ...source, id: id("ast", name), layers: source.layers.filter((layer) => keeps(layer.id)) });
    }
  }
  for (const seed of RIVER_SEEDS) {
    const from = join(project, RIVER_WORLDS.find((world) => world.seed === seed)!.level);
    const write = (target: string, change: (level: Level) => void): void => {
      const folder = join(project, target);
      // The terrain is read by its id, from the world it came with.
      cpSync(from, folder, { recursive: true, filter: (path) => !/[\\/]terrain$|\.world(brief|recipe)\.json$/.test(path) });
      const level = readJson<Level>(join(folder, "level.json"));
      level.id = id("lvl", target);
      for (const { components } of level.actors) for (const [key, component] of Object.entries(components ?? {})) {
        if (component.type.startsWith("forge.riverEcosystem@")) delete components[key];
      }
      change(level);
      const save = (file: string, doc: unknown) => {
        const text = stringifyDocument(doc);
        writeFileSync(join(folder, file), text);
        return fileRevision(text);
      };
      const index = readJson<LevelCellIndexDoc>(join(folder, "cells.json"));
      index.level = level.id as LevelCellIndexDoc["level"];
      index.persistent = save("level.json", level);
      for (const key of Object.keys(index.cells)) {
        const file = `cells/${key}.json`;
        const cell = readJson<LevelCellDoc>(join(folder, file));
        index.cells[key] = save(file, { ...cell, level: level.id });
      }
      save("cells.json", index);
    };
    const grow = (profile: RiverSeasonLevel["profile"], stage: string) => (level: Level): void => {
      const river = level.actors.find(({ components }) => Object.values(components ?? {}).some(({ spline }) => spline === "river-1"));
      if (!river) throw new Error(`No river-1 in world ${seed}`);
      const profileId = profileIds.get(`${profile}-${stage}`);
      if (!profileId) throw new Error(`No ${profile}-${stage} profile in world ${seed}`);
      river.components.riverEcosystem = { type: "forge.riverEcosystem@1", profile: profileId };
    };
    write(riverLevel(seed, "ForestCreek", "off"), () => {});
    for (const [name, target] of [["MediterraneanRiver", mediterraneanLevel], ["BraidedRiver", braidedLevel]] as const) {
      const { id } = readJson<{ id: string }>(join(REPO_ROOT, "content/packs/starter/ecosystems", name + ".riverecosystem.json"));
      profileIds.set(name + "-full", id);
      write(target(seed), grow(name, "full"));
    }
    if (seed === 37687) {
      for (const name of AQUATIC_PROFILES) {
        const { id } = readJson<{ id: string }>(join(REPO_ROOT, "content/packs/starter/ecosystems", name + ".riverecosystem.json"));
        profileIds.set(name + "-full", id);
        write(aquaticLevel(name), grow(name, "full"));
      }
      // G2, then downstream past the split at PRE-14a to the calm pocket.
      for (const [from, to] of TRANSITIONS) write(transitionLevel(from), level => {
        grow(from, "full")(level);
        const river = level.actors.find(a => a.components.riverEcosystem)!;
        Object.assign(river.components.riverEcosystem!, {
          reachBlend: 44,
          reaches: [{ id: "lower", from: { x: -72.4, z: -296.8 }, to: { x: -62.9, z: -47.7 },
            side: "both", enabled: true, profile: profileIds.get(to + "-full")! }],
        });
      });
      write(TURBID_LEVEL, level => {
        grow("VegetatedStream", "full")(level);
        const river = level.actors.find(a => a.components.water?.spline === "river-1")!;
        Object.assign(river.components.water!, { absorptionDistance: 0.01 });
      });
      const profile = streamProfile();
      writeJson(join(profiles, "Pre07c.riverecosystem.json"), profile);
      profileIds.set("ForestCreek-stream", profile.id);
      write(STREAM_LEVEL, grow("ForestCreek", "stream"));
    }
    for (const profile of RIVER_PROFILES) {
      for (const stage of RIVER_STAGES) if (stage !== "off") write(riverLevel(seed, profile, stage), grow(profile, stage));
      write(walkLevel(seed, profile), (level) => {
        grow(profile, "full")(level);
        // riverWalk.measure.ts moves both to where its route starts.
        const pilot = readJson<Level>(join(REPO_ROOT, "samples", "starter", "content", "levels", "tps-pilot", "level.json"));
        level.settings.gameMode = pilot.settings.gameMode;
        level.actors.push(...pilot.actors.filter((actor) => actor.id === WALKER || actor.id === WALK_START));
      });
    }
    for (const fixture of RIVER_SEASON_LEVELS.filter((fixture) => fixture.seed === seed)) {
      const { profile } = fixture;
      if (!profileIds.has(profile + "-full")) {
        const { id } = readJson<{ id: string }>(join(REPO_ROOT, "content/packs/starter/ecosystems", profile + ".riverecosystem.json"));
        profileIds.set(profile + "-full", id);
      }
      write(riverSeasonLevel(fixture), (level) => {
        grow(profile, "full")(level);
        seasonEnvironment(level);
      });
    }
  }
}
