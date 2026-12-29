// The measured world of measure:drive, shared by its config (which copies the project) and its spec: the island
// L01 of Games/ForgeEditor as it is now, and the 950 m from its parked Doruk K-180 along the coast road.
import { createHash } from "node:crypto";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { splineToPolyline, type ForgeLandscapeSpline } from "../../src/engine/terrain/landscape.ts";
import { REPO_ROOT } from "./renderPaths.ts";

const SOURCE = resolve(REPO_ROOT, "../Games/ForgeEditor");
export const DRIVE_ROOT = join(REPO_ROOT, ".forge-cache", "measure-drive");
export const DRIVE_PROJECT = join(DRIVE_ROOT, "project");
export const DRIVE_LEVEL = "content/levels/L01";
export const DRIVE_VEHICLE = "act_2d9dd0a44f593f8ab8c96a1434022dbe";
/** The ring road's pieces from the parking place, each driven from its end to its start. */
const ROAD = ["net-e5", "net-e17", "net-e4", "net-e3", "net-e2", "net-e1", "net-e21"];

/** A fresh copy (the user edits L01): the project with this one level. */
export function copyDriveProject(): void {
  if (existsSync(DRIVE_PROJECT)) rmSync(DRIVE_PROJECT, { recursive: true, force: true });
  const levels = join(SOURCE, "content", "levels");
  cpSync(SOURCE, DRIVE_PROJECT, {
    recursive: true,
    filter: (path) => !/^(\.forge.*|\.git|node_modules)$/.test(basename(path)) && !(dirname(path) === levels && basename(path) !== basename(DRIVE_LEVEL)),
  });
  const file = join(DRIVE_PROJECT, "forge.project.json");
  writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")) as object, startLevel: DRIVE_LEVEL }, null, 2)}\n`);
}

/** The measured level's identity: two records of different worlds are not compared. */
export function driveWorldHash(): string {
  const root = join(DRIVE_PROJECT, DRIVE_LEVEL), hash = createHash("sha256");
  const files = readdirSync(root, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name)).sort();
  for (const file of files) hash.update(relative(root, file)).update(readFileSync(file));
  return hash.digest("hex").slice(0, 16);
}

export function driveRoad(): [number, number][] {
  const terrain = JSON.parse(readFileSync(join(DRIVE_PROJECT, DRIVE_LEVEL, "terrain", "terrain.terrain.json"), "utf8")) as { data: { splines: (ForgeLandscapeSpline & { name: string })[] } };
  return ROAD.flatMap((name) => {
    const spline = terrain.data.splines.find((entry) => entry.name === name);
    if (!spline) throw new Error(`measure:drive: L01 has no road ${name}; choose the route again in driveScene.ts`);
    return splineToPolyline(spline).reverse().map((piece): [number, number] => [piece.end.position[0], piece.end.position[2]]);
  });
}
