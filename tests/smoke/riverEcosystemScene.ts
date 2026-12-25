// measure:river-ecosystem's project and levels, shared by its config (which builds them) and its specs.
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringifyDocument } from "../../src/core/level/levelParts.ts";
import type { LevelCellDoc, LevelCellIndexDoc } from "../../src/core/level/model.ts";
import { fileRevision } from "../../tools/assets/revision.ts";
import { REPO_ROOT } from "./renderPaths.ts";
import { prepareRiverProject, RIVER_WORLDS } from "./riverReference.ts";

/** A copy of the PRE reference project; neither it nor samples/starter is written. */
export const RIVER_PROJECT = join(REPO_ROOT, ".forge-cache", "measure-river-ecosystem", "starter");
export const RIVER_PROFILES = ["ForestCreek", "MountainRiver"] as const;
export type RiverProfile = typeof RIVER_PROFILES[number];
/** The two worlds with a close bank pose (G1, G2). */
export const RIVER_SEEDS = [11, 37687] as const;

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

interface Level { id: string; settings: Record<string, unknown>; actors: { id: string; name: string; components: Record<string, { type: string; spline?: string }> }[] }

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
      for (const { components } of level.actors) for (const key of Object.keys(components)) {
        if (components[key]!.type.startsWith("forge.riverEcosystem@")) delete components[key];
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
    const grow = (profile: RiverProfile, stage: string) => (level: Level): void => {
      const river = level.actors.find(({ components }) => Object.values(components).some(({ spline }) => spline === "river-1"));
      if (!river) throw new Error(`No river-1 in world ${seed}`);
      Object.assign(river.components, { riverEcosystem: { type: "forge.riverEcosystem@1", profile: profileIds.get(`${profile}-${stage}`)! } });
    };
    write(riverLevel(seed, "ForestCreek", "off"), () => {});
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
  }
}
