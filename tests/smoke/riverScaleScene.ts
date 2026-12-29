// PRE-13d: one large world for the river ecosystem at scale. A 2 km World Builder world with two rivers and lakes,
// its rivers' ecosystems on, and the copies the comparisons need. Shared by the config (which builds
// them) and the spec (which reads the river's course back for its camera).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringifyDocument } from "../../src/core/level/levelParts.ts";
import type { LevelCellDoc, LevelCellIndexDoc } from "../../src/core/level/model.ts";
import { splineToPolyline } from "../../src/engine/terrain/landscape.ts";
import { terrainSplineInLocalFrame } from "../../src/engine/terrain/terrainSplineData.ts";
import { worldTerrainActorPosition } from "../../src/engine/terrain/worldTerrainActor.ts";
import type { RiverData } from "../../src/features/water/schema.ts";
import { fileRevision } from "../../tools/assets/revision.ts";
import type { Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT } from "./renderPaths.ts";
import { loadRiverTerrain } from "./riverReference.ts";
import { riverSurface } from "./riverSurvey.ts";

export const SCALE_PROJECT = join(REPO_ROOT, ".forge-cache", "measure-river-scale", "starter");
export const SCALE_WORLD = { size: "2km", landform: "hills", cover: "forest", rivers: 2, lakes: 2, seed: Number(process.env.FORGE_RIVER_SCALE_SEED ?? 204) } as const;

/**
 * `off`: the world without its rivers' ecosystems (the lakes keep theirs). `one`: the first river's only. `full`: both.
 * `dense`: both, bank plants and reeds twice as thick. `bare`: neither the rivers' nor the lakes'.
 */
export const SCALE_LEVELS = {
  full: "content/levels/Scale", off: "content/levels/ScaleOff", one: "content/levels/ScaleOne", dense: "content/levels/ScaleDense", bare: "content/levels/ScaleBare",
} as const;
export type ScaleStage = keyof typeof SCALE_LEVELS;

export const scaleProfileId = (name: string): string =>
  (JSON.parse(readFileSync(join(REPO_ROOT, "content/packs/starter/ecosystems", `${name}.riverecosystem.json`), "utf8")) as { id: string }).id;
/** The long river is the one PRE-13e tunes, the other the thickest banks a profile has. */
export const SCALE_PROFILES = ["ForestCreek", "WetlandRiver"] as const;

interface Component { type: string; spline?: string; [field: string]: unknown }
export interface ScaleActor { id: string; name: string; components: Record<string, Component> }
interface Level { id: string; actors: ScaleActor[] }
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const stableId = (prefix: string, name: string): string => `${prefix}_${createHash("sha256").update(`measure:scale:${name}`).digest("hex").slice(0, 32)}`;
const componentKey = (actor: ScaleActor, type: string) => Object.keys(actor.components).find((key) => actor.components[key]!.type.startsWith(`${type}@`));

export const scaleLevel = (stage: ScaleStage) => readJson<Level>(join(SCALE_PROJECT, SCALE_LEVELS[stage], "level.json"));
export const riverActors = (level: Level): ScaleActor[] => level.actors.filter((actor) => componentKey(actor, "forge.river"))
  .sort((a, b) => riverLength(b) - riverLength(a) || a.id.localeCompare(b.id));
const lengths = new Map<string, number>();
/** By name: the ids change once while the project is prepared. */
const riverLength = (actor: ScaleActor): number => {
  if (!lengths.has(actor.name)) lengths.set(actor.name, riverCourse(actor).at(-1)!.metres);
  return lengths.get(actor.name)!;
};

export function prepareRiverScaleProject(): void {
  rmSync(SCALE_PROJECT, { recursive: true, force: true });
  cpSync(join(REPO_ROOT, "samples", "starter"), SCALE_PROJECT, { recursive: true, filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  const manifestPath = join(SCALE_PROJECT, "forge.project.json");
  const manifest = readJson<{ contentPacks?: string[] }>(manifestPath);
  manifest.contentPacks = [...new Set([...(manifest.contentPacks ?? []), "starter", "worldbuilder"])];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const { size, landform, cover, rivers, lakes, seed } = SCALE_WORLD;
  execFileSync(process.execPath, ["tools/world-random.ts", "--project", SCALE_PROJECT, "--out", SCALE_LEVELS.full, "--size", size,
    "--landform", landform, "--cover", cover, "--rivers", String(rivers), "--lakes", String(lakes), "--seed", String(seed), "--settlements", ""],
  { cwd: REPO_ROOT, stdio: "inherit" });

  // The plants are seeded by their water's actor: fixed ids, so every run measures the same ones.
  const folder = join(SCALE_PROJECT, SCALE_LEVELS.full);
  let text = readFileSync(join(folder, "level.json"), "utf8");
  for (const { id, name, components } of (JSON.parse(text) as Level).actors) {
    if (Object.values(components).some(({ type }) => /^forge\.(river|lake)@/.test(type))) text = text.replaceAll(id, stableId("act", name));
  }
  const level = JSON.parse(text) as Level;
  const ordered = riverActors(level);
  if (ordered.length !== rivers) throw new Error(`measure:river-scale: ${ordered.length} rivers, expected ${rivers}`);
  for (const [index, actor] of ordered.entries()) {
    const ecosystem = actor.components[componentKey(actor, "forge.riverEcosystem") ?? ""];
    if (!ecosystem) throw new Error(`measure:river-scale: ${actor.name} has no ecosystem`);
    ecosystem.profile = scaleProfileId(SCALE_PROFILES[index]!);
  }
  const drop = (actor: ScaleActor, type: string): void => { const key = componentKey(actor, type); if (key) delete actor.components[key]; };
  const write = (stage: ScaleStage, change: (level: Level) => void): void => {
    const target = join(SCALE_PROJECT, SCALE_LEVELS[stage]);
    if (stage !== "full") cpSync(folder, target, { recursive: true, filter: (path) => !/[\\/]terrain$|\.world(brief|recipe)\.json$/.test(path) });
    const copy = structuredClone(level);
    copy.id = stage === "full" ? level.id : stableId("lvl", stage);
    change(copy);
    const save = (file: string, doc: unknown): string => {
      const bytes = stringifyDocument(doc);
      writeFileSync(join(target, file), bytes);
      return fileRevision(bytes);
    };
    const index = readJson<LevelCellIndexDoc>(join(target, "cells.json"));
    index.level = copy.id as LevelCellIndexDoc["level"];
    index.persistent = save("level.json", copy);
    for (const key of Object.keys(index.cells)) index.cells[key] = save(`cells/${key}.json`, { ...readJson<LevelCellDoc>(join(target, `cells/${key}.json`)), level: copy.id });
    save("cells.json", index);
  };
  write("off", (copy) => { for (const actor of copy.actors) drop(actor, "forge.riverEcosystem"); });
  write("bare", (copy) => { for (const actor of copy.actors) { drop(actor, "forge.riverEcosystem"); drop(actor, "forge.lakeEcosystem"); } });
  write("one", (copy) => { drop(copy.actors.find(({ id }) => id === ordered[1]!.id)!, "forge.riverEcosystem"); });
  write("dense", (copy) => {
    for (const actor of copy.actors) {
      const ecosystem = actor.components[componentKey(actor, "forge.riverEcosystem") ?? ""];
      if (ecosystem) ecosystem.density = { ...ecosystem.density as object, bankPlants: 2, reeds: 2 };
    }
  });
  // Last: the copies read its cells.
  write("full", () => {});
  mkdirSync(join(SCALE_PROJECT, ".forge"), { recursive: true });
}

/** The river's centre line every two metres, downstream: how far along it, where, its water level and heading. */
export interface CoursePoint { metres: number; x: number; z: number; level: number; heading: [number, number] }
export function riverCourse(actor: ScaleActor): CoursePoint[] {
  const water = actor.components[componentKey(actor, "forge.river")!]! as unknown as RiverData;
  const { def } = loadRiverTerrain(SCALE_PROJECT, SCALE_LEVELS.full);
  const spline = def.splines?.find(({ id }) => id === water.spline);
  if (!spline) throw new Error(`${actor.name}: no spline ${water.spline}`);
  const [ox, , oz] = worldTerrainActorPosition(def);
  const { query } = riverSurface(SCALE_PROJECT, SCALE_LEVELS.full, water);
  const line = splineToPolyline(terrainSplineInLocalFrame(def, spline));
  const corners = [line[0]!.start, ...line.map(({ end }) => end)].map(({ position: [x, , z] }) => [x + ox, z + oz] as const);
  const out: CoursePoint[] = [];
  let metres = 0, next = 0, level = Number.NaN;
  for (let i = 1; i < corners.length; i += 1) {
    const [ax, az] = corners[i - 1]!, [bx, bz] = corners[i]!, length = Math.hypot(bx - ax, bz - az);
    if (length === 0) continue;
    for (; next <= metres + length; next += 2) {
      const t = (next - metres) / length, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      level = query.sampleAt(x, z)?.level ?? level;
      if (Number.isFinite(level)) out.push({ metres: next, x, z, level, heading: [(bx - ax) / length, (bz - az) / length] });
    }
    metres += length;
  }
  return out;
}

/** The camera `height` over the ground and the water within 40 m of a course point, looking `ahead` metres downstream. */
export function flightPose(course: readonly CoursePoint[], bed: (x: number, z: number) => number | null, metres: number, height: number, ahead: number): Pose {
  const at = (m: number) => course[Math.max(0, Math.min(course.length - 1, Math.round((m - course[0]!.metres) / 2)))]!;
  // A 40 m running mean, so the camera neither jumps over a fall nor swings with every bend.
  const mean = (m: number, pick: (point: CoursePoint) => number) => { let sum = 0; for (let k = -10; k <= 10; k += 1) sum += pick(at(m + k * 2)); return sum / 21; };
  const x = mean(metres, (p) => p.x), z = mean(metres, (p) => p.z), level = mean(metres, (p) => p.level);
  const ground = Math.max(...[-15, 0, 15].flatMap((dx) => [-15, 0, 15].map((dz) => bed(x + dx, z + dz) ?? level)));
  const to = metres + ahead;
  return { id: `m${Math.round(metres)}`, position: [x, Math.max(level, ground - height / 2) + height, z],
    target: [mean(to, (p) => p.x), mean(to, (p) => p.level), mean(to, (p) => p.z)] };
}

export function scaleGround() {
  const water = riverActors(scaleLevel("full"))[0]!;
  return riverSurface(SCALE_PROJECT, SCALE_LEVELS.full, water.components[componentKey(water, "forge.river")!]! as unknown as RiverData).bed;
}

type Bed = (x: number, z: number) => number | null;

/** Where a course runs flattest, its ends left out: the calm water reeds and wetland plants take. */
function calmest(course: readonly CoursePoint[]): number {
  let best = 30, least = Number.POSITIVE_INFINITY;
  for (let i = 30; i < course.length - 40; i += 1) {
    const drop = course[i - 15]!.level - course[i + 15]!.level;
    if (drop < least - 0.01) { least = drop; best = i; }
  }
  return best;
}

/** From a course point across to where the ground rises out of the water, on one side (1 or -1). */
function bankEdge(point: CoursePoint, bed: Bed, side: number) {
  const across = [-point.heading[1] * side, point.heading[0] * side] as const;
  let metres = 1;
  while (metres < 40 && (bed(point.x + across[0] * metres, point.z + across[1] * metres) ?? Infinity) < point.level) metres += 0.25;
  return { across, metres };
}

/**
 * Fixed views: each river from low over it halfway down, the place where the second
 * river joins it, and the thickest bank (`WetlandRiver` where it runs calmest, from the lower side) at eye height.
 */
export function scaleViews(courses: readonly CoursePoint[][], bed: Bed): Pose[] {
  const wetland = courses[1]!;
  const halfway = (course: readonly CoursePoint[], index: number) => ({ ...flightPose(course, bed, course[course.length >> 1]!.metres, 12, 40), id: `river-${index + 1}` });
  // From 45 m over the far side of the long river, back at where the other comes in.
  const end = wetland.at(-1)!, eye = [end.x + end.heading[0] * 60, end.z + end.heading[1] * 60] as const;
  const point = wetland[calmest(wetland)]!;
  const side = [1, -1].map((sign) => bankEdge(point, bed, sign)).map((edge) => ({ ...edge, ground: bed(point.x + edge.across[0] * (edge.metres + 14), point.z + edge.across[1] * (edge.metres + 14)) ?? Infinity }))
    .sort((a, b) => a.ground - b.ground)[0]!;
  const out = (metres: number) => [point.x + side.across[0] * (side.metres + metres), point.z + side.across[1] * (side.metres + metres)] as const;
  const [ex, ez] = out(14), [tx, tz] = out(0);
  // Over the crest of the bank, if it has one.
  const crest = Math.max(...Array.from({ length: 8 }, (_, i) => bed(...out(2 * i)) ?? point.level));
  return [
    ...courses.map(halfway),
    { id: "confluence", position: [eye[0], Math.max(end.level, bed(...eye) ?? end.level) + 45, eye[1]],
      target: [end.x, end.level, end.z] },
    { id: "thick-bank", position: [ex, Math.max(crest, point.level) + 1.7, ez], target: [tx, point.level, tz] },
  ];
}

/** Across the wetland river at its calmest as on a bridge, bank to bank at 3 m/s, looking half downstream. */
export function bridgeWalk(course: readonly CoursePoint[], bed: Bed): (Pose & { metres: number })[] {
  const point = course[calmest(course)]!, far = bankEdge(point, bed, 1), near = bankEdge(point, bed, -1);
  const from = -(near.metres + 25), to = far.metres + 25, [ax, az] = far.across, [hx, hz] = point.heading;
  return Array.from({ length: Math.floor((to - from) / 0.05) + 1 }, (_, i) => {
    const metres = i * 0.05, x = point.x + ax * (from + metres), z = point.z + az * (from + metres);
    const y = Math.max(point.level + 3, (bed(x, z) ?? point.level) + 1.7);
    return { id: "bridge", metres, position: [x, y, z], target: [x + (ax + hx) * 14, y - 3, z + (az + hz) * 14] };
  });
}
