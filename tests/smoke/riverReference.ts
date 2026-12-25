// PRE A1. Build in a new directory so a second run never replaces an editor session.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeWorldTerrain } from "../../src/engine/terrain/terrainDefinition.ts";
import { applyTerrainBrush, createTerrainEditWorld } from "../../src/engine/terrain/terrainEdit.ts";
import { validateTerrainTile } from "../../src/engine/terrain/terrainLoader.ts";
import { terrainGlobalMapPath, terrainTilePath } from "../../src/engine/terrain/terrainTypes.ts";
import { captureWorldTerrainSave } from "../../src/engine/terrain/worldTerrainSave.ts";
import type { Pose } from "./lakeMeasurePage.ts";
import { REPO_ROOT } from "./renderPaths.ts";

export const RIVER_WORLDS = [
  { seed: 11, landform: "mountains", cover: "forest", level: "content/levels/Pre11" },
  { seed: 37687, landform: "valley", cover: "meadow", level: "content/levels/Pre37687" },
  { seed: 1042, landform: "hills", cover: "forest", level: "content/levels/Pre1042" },
] as const;

export const RIVER_CAMERA = { hour: 12, fov: 60, hz: 60 } as const;
export interface RiverPose extends Pose {
  id: "G0" | "G1" | "G2" | "G3" | "NoFalls";
  seed: typeof RIVER_WORLDS[number]["seed"];
  /** Upstream, open channel, downstream. World XZ, never the waterfall sheet. */
  passage: [number, number][];
}
export const RIVER_POSES: RiverPose[] = [
  { id: "G0", seed: 11, position: [100, 200, -105], target: [120, 119, -175],
    passage: [[109, -128], [114, -166], [138, -206]] },
  { id: "G1", seed: 11, position: [184, 98.83, -279.5], target: [185, 99.3, -265],
    passage: [[180, -261], [183, -265], [190, -274]] },
  { id: "G2", seed: 37687, position: [38, 12.06, 50], target: [40, 8.9, 62],
    passage: [[38, 50], [38, 60], [38, 70]] },
  { id: "G3", seed: 37687, position: [67, 5.81, 216], target: [65, 5.22, 228],
    passage: [[67, 216], [66, 228], [65, 238]] },
  // Both main worlds have waterfalls.
  { id: "NoFalls", seed: 1042, position: [-422, -2.818, 204], target: [-424, -4.818, 184],
    passage: [[-422, 204], [-423, 194], [-424, 184]] },
];

export function loadRiverTerrain(project: string, level: string) {
  const path = join(project, level, "terrain", "terrain.terrain.json");
  const document = JSON.parse(readFileSync(path, "utf8"));
  const def = normalizeWorldTerrain(document.data);
  const tiles = new Map(def.tiles.map(({ key }) => [key, validateTerrainTile(def, key, readFileSync(terrainTilePath(path, key)))]));
  return { path, document, def, tiles };
}

// Recorded Landscape Flatten dabs on the disposable valley only. Two short
// headlands flank the G2 shelf. G3 has a submerged ledge alongside the run.
function prepareShallows(project: string, level: string) {
  const { path, document, def, tiles } = loadRiverTerrain(project, level);
  const world = createTerrainEditWorld(def, tiles.values());
  const dirty = new Set<string>();
  const flatten = (x: number, z: number, radius: number, height: number) => {
    const changes = applyTerrainBrush(world, { mode: "flatten", x, z, radius, strength: 1, falloff: 0.45,
      flattenTargetHeight: height - def.origin[1] });
    for (const key of changes.dirty.keys()) dirty.add(key);
  };
  flatten(44, 60, 5, 8.55);
  flatten(44, 54, 4.5, 9.45);
  flatten(44, 66, 4.5, 9.25);
  for (let z = 220; z <= 232; z += 2) flatten(62, z, 3, 5.02 - (z - 220) * 0.014);
  const saved = captureWorldTerrainSave(world, dirty, new Map([...tiles].map(([key, tile]) => [key, tile.heightFormat])));
  // As in TerrainEditSession.capture, the generated overlays predate these edits.
  delete saved.def.regionalRoads;
  delete saved.def.regionalRivers;
  for (const { key, bytes } of saved.tiles) writeFileSync(terrainTilePath(path, key), bytes);
  writeFileSync(terrainGlobalMapPath(path), saved.global);
  writeFileSync(path, JSON.stringify({ ...document, data: saved.def }, null, 2) + "\n");
}

export function prepareRiverProject(root = join(REPO_ROOT, ".forge-cache", "river-reference")) {
  mkdirSync(root, { recursive: true });
  const project = join(mkdtempSync(join(root, "run-")), "starter");
  cpSync(join(REPO_ROOT, "samples", "starter"), project, { recursive: true,
    filter: (path) => !/[\\/](\.forge|node_modules)([\\/]|$)/.test(path) });
  const manifest = join(project, "forge.project.json");
  const data = JSON.parse(readFileSync(manifest, "utf8"));
  data.contentPacks = [...new Set([...data.contentPacks, "worldbuilder"])];
  writeFileSync(manifest, JSON.stringify(data, null, 2) + "\n");
  console.log("PRE project", project);
  for (const { seed, landform, cover, level } of RIVER_WORLDS) {
    execFileSync(process.execPath, ["tools/world-random.ts", "--project", project, "--out", level,
      "--size", "1km", "--landform", landform, "--mountains", landform === "hills" ? "low" : "high", "--rivers", "1", "--lakes", "0",
      "--cover", cover, "--seed", String(seed), "--settlements", "", "--rocks", "high"],
    { cwd: REPO_ROOT, stdio: "inherit" });
    if (landform === "valley") prepareShallows(project, level);
  }
  return project;
}
