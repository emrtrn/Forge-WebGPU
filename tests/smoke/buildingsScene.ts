// The buildings measurement's worlds (PB3, `measure:buildings`): one town and one city that World Builder makes from
// the same seed, each with the anatolian-town pack, without it (cubes), without buildings, and without the walls and
// steps too; and the town with its fences, with a cube a panel for them, and without them (PB4). Shared by the config (which builds them) and the spec (which reads the buildings back for its cameras).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { distanceToWorldCell } from "../../src/core/grid/worldGrid.ts";
import { stringifyDocument } from "../../src/core/level/levelParts.ts";
import type { LevelCellDoc, LevelCellIndexDoc } from "../../src/core/level/model.ts";
import { puddleBedHeight } from "../../src/engine/terrain/puddleBed.ts";
import { fileRevision } from "../../tools/assets/revision.ts";
import type { Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "./renderPaths.ts";
import { loadRiverTerrain } from "./riverReference.ts";

export const BUILDINGS_PROJECT = join(REPO_ROOT, ".forge-cache", "measure-buildings", "starter");
export const BUILDINGS_WORLD = { size: "2km", landform: "hills", cover: "forest", seed: 11 } as const;
export const SETTLEMENTS = ["town", "city"] as const;
export type SettlementName = (typeof SETTLEMENTS)[number];
/**
 * `full`: the pack's buildings. `cubes`: the same seed without the pack. `none`: `full` without its buildings. `bare`:
 * without its walls and steps either. `near`, `nearNone`: `full` and `none` with every cell in view loaded.
 */
export const VARIANTS = ["full", "cubes", "none", "bare", "near", "nearNone"] as const;
/** The town's fences (PB4). `cubeFences`: `full` with a cube a panel, as before PB4; `noFences`: without them; `noStreet`: without the street furniture either. */
export const FENCE_VARIANTS = ["full", "cubeFences", "noFences", "noStreet"] as const;
export type Variant = (typeof VARIANTS)[number] | (typeof FENCE_VARIANTS)[number];
export const buildingsLevel = (settlement: SettlementName, variant: Variant): string => `content/levels/${settlement}-${variant}`;

/** The level's own Load Range: its cells past it draw their HLOD. */
export const LOAD_RANGE = 384;
/** Past every handover view: `near` keeps the real buildings there. */
const NEAR_LOAD_RANGE = 1400;
const PACK = "anatolian-town";

type Triple = [number, number, number];
interface Component { type: string; role?: string; [field: string]: unknown }
interface Actor { id: string; name: string; transform: { p: Triple; r?: number[]; s?: Triple }; components: Record<string, Component> }
const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8")) as T;
const roleOf = (actor: Actor): string => Object.values(actor.components).find(({ type }) => type.startsWith("forge.worldRole@"))?.role ?? "";
const folderOf = (settlement: SettlementName, variant: Variant) => join(BUILDINGS_PROJECT, buildingsLevel(settlement, variant));

function node(...args: string[]): void {
  execFileSync(process.execPath, args, { cwd: REPO_ROOT, stdio: ["ignore", "ignore", "inherit"] });
}

/** Six minutes, mostly the four worlds; `fences`: only the town and its `FENCE_VARIANTS`, two minutes. */
export function prepareBuildingsProject(fences = false): void {
  rmSync(BUILDINGS_PROJECT, { recursive: true, force: true });
  cpSync(join(REPO_ROOT, "samples", "starter"), BUILDINGS_PROJECT, { recursive: true, filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  const manifestPath = join(BUILDINGS_PROJECT, "forge.project.json");
  const manifest = readJson<{ contentPacks?: string[] }>(manifestPath);
  const pick = (packs: string[]) => writeFileSync(manifestPath, `${JSON.stringify({ ...manifest, contentPacks: packs }, null, 2)}\n`);
  const { size, landform, cover, seed } = BUILDINGS_WORLD;
  const packs = ["starter", "worldbuilder"];
  for (const variant of fences ? ["full"] as const : ["cubes", "full"] as const) {
    // The style is the selected pack's: `cubes` is made before it is picked.
    pick(variant === "full" ? [...packs, PACK] : packs);
    for (const settlement of fences ? ["town"] as const : SETTLEMENTS) {
      console.log(`measure:buildings: making ${settlement}-${variant}`);
      node("tools/world-random.ts", "--project", BUILDINGS_PROJECT, "--out", buildingsLevel(settlement, variant), "--size", size,
        "--landform", landform, "--cover", cover, "--settlements", settlement, "--seed", String(seed));
    }
  }
  const hlod = (settlement: SettlementName, variant: Variant) => node("tools/forge.ts", "hlod", "--project", BUILDINGS_PROJECT, "--level", buildingsLevel(settlement, variant));
  if (fences) {
    const fence = (actor: Actor) => roleOf(actor).startsWith("prop.fence.");
    copyLevel("town", "cubeFences", (actor) => (fence(actor) ? cubePanels(actor) : [actor]));
    copyLevel("town", "noFences", (actor) => (fence(actor) ? [] : [actor]));
    copyLevel("town", "noStreet", (actor) => (/^prop\.(?!rock)/.test(roleOf(actor)) ? [] : [actor]));
    for (const variant of FENCE_VARIANTS) hlod("town", variant);
    return;
  }
  const only = (keep: (actor: Actor) => boolean) => (actor: Actor) => (keep(actor) ? [actor] : []);
  for (const settlement of SETTLEMENTS) {
    const building = (actor: Actor) => roleOf(actor).startsWith("building.");
    copyLevel(settlement, "none", only((actor) => !building(actor)));
    copyLevel(settlement, "bare", only((actor) => !building(actor) && !roleOf(actor).startsWith("structure.")));
    copyLevel(settlement, "near", only(() => true), NEAR_LOAD_RANGE);
    copyLevel(settlement, "nearNone", only((actor) => !building(actor)), NEAR_LOAD_RANGE);
    for (const variant of VARIANTS) hlod(settlement, variant);
  }
}

/** A cube for each panel of a fence, leaning with the ground no more than World Builder's did: not at all. */
function cubePanels(actor: Actor): Actor[] {
  const fence = Object.values(actor.components).find(({ kind }) => kind === "fence")!, role = Object.values(actor.components).find(({ type }) => type.startsWith("forge.worldRole@"))!;
  const points = fence.points as { at: Triple; next: string }[], [, height, depth] = fence.size as Triple, { p } = actor.transform;
  return points.flatMap(({ at: a, next }, i): Actor[] => {
    if (next !== "panel") return [];
    const b = points[(i + 1) % points.length]!.at, dx = b[0] - a[0], dz = b[2] - a[2], tall = height + Math.abs(b[1] - a[1]) + 0.3, turn = Math.atan2(-dz, dx) / 2;
    return [{
      ...actor, id: `act_${createHash("sha256").update(`${actor.id}:${i}`).digest("hex").slice(0, 32)}`,
      transform: { p: [p[0] + (a[0] + b[0]) / 2, p[1] + Math.min(a[1], b[1]) - 0.3 + tall / 2, p[2] + (a[2] + b[2]) / 2], r: [0, Math.sin(turn), 0, Math.cos(turn)], s: [Math.hypot(dx, dz), tall, depth] },
      components: {
        shape: { type: "forge.shape@2", parent: null, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, primitive: "cube", color: "#f5cf3a", castShadow: true, collision: true, landmark: false },
        role,
      },
    }];
  });
}

function copyLevel(settlement: SettlementName, variant: Variant, change: (actor: Actor) => Actor[], loadRange?: number): void {
  const source = folderOf(settlement, "full"), target = folderOf(settlement, variant);
  cpSync(source, target, { recursive: true, filter: (path) => !/\.world(brief|recipe)\.json$/.test(path) });
  const id = `lvl_${createHash("sha256").update(`measure:buildings:${settlement}:${variant}`).digest("hex").slice(0, 32)}`;
  const save = (file: string, document: unknown): string => {
    const bytes = stringifyDocument(document);
    writeFileSync(join(target, file), bytes);
    return fileRevision(bytes);
  };
  const level = readJson<{ id: string; settings: Record<string, unknown>; actors: Actor[] }>(join(source, "level.json"));
  level.id = id;
  level.actors = level.actors.flatMap(change);
  if (loadRange !== undefined) level.settings.loadRange = loadRange;
  const index = readJson<LevelCellIndexDoc>(join(source, "cells.json"));
  index.level = id as LevelCellIndexDoc["level"];
  index.persistent = save("level.json", level);
  for (const key of Object.keys(index.cells)) {
    const cell = readJson<Omit<LevelCellDoc, "actors"> & { actors: Actor[] }>(join(source, `cells/${key}.json`));
    const actors = cell.actors.flatMap(change);
    if (actors.length > 0) index.cells[key] = save(`cells/${key}.json`, { ...cell, level: id, actors });
    else {
      delete index.cells[key];
      rmSync(join(target, `cells/${key}.json`));
    }
  }
  save("cells.json", index);
}

function actorsOf(settlement: SettlementName, variant: Variant): Actor[] {
  const cells = join(folderOf(settlement, variant), "cells");
  if (!existsSync(cells)) throw new Error(`measure:buildings: ${settlement}-${variant} is not prepared (run without FORGE_BUILDINGS_PREPARED)`);
  return readdirSync(cells).flatMap((file) => readJson<{ actors: Actor[] }>(join(cells, file)).actors);
}

/** Actors by role: what the world holds. */
export function roleCounts(settlement: SettlementName, variant: Variant): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const actor of actorsOf(settlement, variant)) {
    const role = roleOf(actor);
    if (/^(building|structure|prop|geology)\./.test(role)) counts[role] = (counts[role] ?? 0) + 1;
  }
  return counts;
}

const FOV = 44;
type XZ = readonly [number, number];
const DIRECTIONS = Array.from({ length: 24 }, (_, i) => [Math.cos(i * Math.PI / 12), Math.sin(i * Math.PI / 12)] as const);

export interface BuildingPose extends Pose {
  /** Buildings in the picture: real ones, and in cells that draw their HLOD. */
  readonly real: number;
  readonly hlod: number;
}

/**
 * Four views found from `full`'s buildings, so they are the same after every preparation:
 * - `street`: at eye height on a street, down it where the most buildings stand;
 * - `square`: at eye height on the square, towards the most buildings;
 * - `overview`: 60 m up, where the most real buildings (loaded cells) are in the picture;
 * - `far`: 60 m up, every building of the picture past the Load Range, the most in view.
 * `handover` (not measured, photographed) looks at `far`'s nearest building through a long lens.
 */
export function buildingPoses(settlement: SettlementName): { poses: BuildingPose[]; handover: Pose & { fov: number; metres: number } } {
  const actors = actorsOf(settlement, "full");
  const buildings = actors.filter((actor) => roleOf(actor).startsWith("building.")).map(({ transform }) => transform.p);
  const { def, tiles } = loadRiverTerrain(BUILDINGS_PROJECT, buildingsLevel(settlement, "full"));
  const ground = puddleBedHeight(def, tiles);
  const cellSize = readJson<{ settings: { cellSize: number } }>(join(folderOf(settlement, "full"), "level.json")).settings.cellSize;
  const cellDistance = ([x, , z]: readonly [number, number, number], eye: XZ) =>
    distanceToWorldCell({ cellSize }, Math.floor(x / cellSize), Math.floor(z / cellSize), eye[0], eye[1]);
  const halfWidth = Math.atan(Math.tan(FOV * Math.PI / 360) * SMOKE_VIEWPORT.width / SMOKE_VIEWPORT.height) * 0.95;
  const inPicture = (eye: XZ, heading: XZ, [x, , z]: readonly number[]) => {
    const dx = x! - eye[0], dz = z! - eye[1], along = dx * heading[0] + dz * heading[1];
    return along > 6 && Math.abs(Math.atan2(dx * heading[1] - dz * heading[0], along)) < halfWidth;
  };
  const clear = (eye: readonly [number, number, number], [x, y, z]: readonly [number, number, number]) => {
    for (let t = 0.05; t < 0.97; t += 0.02) {
      const level = ground(eye[0] + (x - eye[0]) * t, eye[2] + (z - eye[2]) * t);
      if (level !== null && level > eye[1] + (y + 6 - eye[1]) * t) return false;
    }
    return true;
  };
  const best = <T>(items: readonly T[], score: (item: T) => number): T => {
    let top: T | null = null, most = 0;
    for (const item of items) { const value = score(item); if (value > most) { most = value; top = item; } }
    if (top === null) throw new Error(`measure:buildings: no view for ${settlement}`);
    return top;
  };
  const pose = (id: string, eye: XZ, heading: XZ, height: number, down: number): BuildingPose => {
    const y = (ground(eye[0], eye[1]) ?? 0) + height;
    const seen = buildings.filter((at) => inPicture(eye, heading, at));
    const real = seen.filter((at) => cellDistance(at, eye) <= LOAD_RANGE).length;
    return { id, position: [eye[0], y, eye[1]], target: [eye[0] + heading[0] * 100, y - down, eye[1] + heading[1] * 100], real, hlod: seen.length - real };
  };
  /** Near buildings count more: eye level sees the first rows. */
  const nearby = (eye: XZ, heading: XZ) => buildings.reduce((sum, at) => {
    const metres = Math.hypot(at[0] - eye[0], at[2] - eye[1]);
    return inPicture(eye, heading, at) && metres < 200 ? sum + 1 / (1 + metres / 40) : sum;
  }, 0);

  const streets = (def.splines ?? []).filter(({ id }) => id.startsWith("wb-street-")).flatMap(({ points }) => points.slice(1, -1).flatMap((point, i) => {
    const before = points[i]!.position, after = points[i + 2]!.position, eye = [point.position[0], point.position[2]] as const;
    const dx = after[0] - before[0], dz = after[2] - before[2], length = Math.hypot(dx, dz) || 1;
    return [1, -1].map((side) => ({ eye, heading: [dx / length * side, dz / length * side] as const }));
  })).filter(({ eye }) => buildings.every((at) => Math.hypot(at[0] - eye[0], at[2] - eye[1]) > 9));
  const street = best(streets, ({ eye, heading }) => nearby(eye, heading));

  const squares = actors.filter((actor) => roleOf(actor) === "open.square").map(({ transform }) => transform.p);
  const middle = [0, 2].map((axis) => squares.reduce((sum, at) => sum + at[axis]!, 0) / squares.length) as unknown as XZ;
  const square = best(DIRECTIONS, (heading) => nearby(middle, heading));

  const centre = [0, 2].map((axis) => buildings.map((at) => at[axis]!).sort((a, b) => a - b)[buildings.length >> 1]!) as unknown as XZ;
  const around = (metres: readonly number[]) => metres.flatMap((distance) => DIRECTIONS.map(([dx, dz]) => ({
    eye: [centre[0] + dx * distance, centre[1] + dz * distance] as const, heading: [-dx, -dz] as const,
  }))).filter(({ eye }) => Math.max(Math.abs(eye[0]), Math.abs(eye[1])) < 960);
  const overview = best(around([160, 200, 240, 280, 320]), ({ eye, heading }) => buildings.filter((at) => inPicture(eye, heading, at) && cellDistance(at, eye) <= LOAD_RANGE).length);
  const HIGH = 60;
  const seenFar = ({ eye, heading }: { eye: XZ; heading: XZ }) => {
    const from = [eye[0], (ground(eye[0], eye[1]) ?? 0) + HIGH, eye[1]] as const;
    return buildings.filter((at) => inPicture(eye, heading, at) && clear(from, at));
  };
  const far = best(around([450, 500, 550, 600, 650, 700, 750, 800]), (view) => {
    const seen = seenFar(view);
    return seen.some((at) => cellDistance(at, view.eye) <= LOAD_RANGE) ? 0 : seen.length;
  });
  const farPose = pose("far", far.eye, far.heading, HIGH, 10);
  const metresTo = (at: readonly number[]) => Math.hypot(at[0]! - far.eye[0], at[2]! - far.eye[1]);
  const nearest = [...seenFar(far)].sort((a, b) => metresTo(a) - metresTo(b))[0]!;
  return {
    poses: [
      pose("street", street.eye, street.heading, 1.7, 0),
      pose("square", middle, square, 3, 0),
      pose("overview", overview.eye, overview.heading, HIGH, 25),
      farPose,
    ],
    handover: { id: "handover", position: farPose.position, target: [nearest[0], nearest[1] + 5, nearest[2]], fov: 12, metres: Math.round(metresTo(nearest)) },
  };
}
