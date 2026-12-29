// PRE A1. Build in a new directory so a second run never replaces an editor session.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeWorldTerrain } from "../../src/engine/terrain/terrainDefinition.ts";
import { decodeRiverSurfaceFile, encodeRiverSurfaceFile } from "../../src/engine/terrain/riverSurfaceFile.ts";
import { decodeRoadSurfaceFile, encodeRoadSurfaceFile } from "../../src/engine/terrain/roadSurfaceFile.ts";
import { applyTerrainBrush, createTerrainEditWorld } from "../../src/engine/terrain/terrainEdit.ts";
import { TerrainEditSession } from "../../src/engine/terrain/terrainEditSession.ts";
import { validateTerrainTile } from "../../src/engine/terrain/terrainLoader.ts";
import { TERRAIN_DEF_SUFFIX, TERRAIN_RIVERS_SUFFIX, TERRAIN_ROADS_SUFFIX, terrainGlobalMapPath, terrainTilePath } from "../../src/engine/terrain/terrainTypes.ts";
import { fileRevision } from "../../tools/assets/revision.ts";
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
  { id: "G0", seed: 11, position: [-276.23, 230.4717520975662, 305.49], target: [-298.94, 145.8, 396.25],
    passage: [[-293.71, 326.08], [-276, 363.02], [-300.28, 393.38]] },
  { id: "G1", seed: 11, position: [-392.14, 116.86, 384.99], target: [-378.17, 117.3, 380.95],
    passage: [[-374.45, 385.59], [-378.98, 384.64], [-387.95, 380.58]] },
  { id: "G2", seed: 37687, position: [-71.95, 21.45, -306.83], target: [-74.57, 18.13, -295.05],
    passage: [[-68.83, -307.82], [-69.45, -296.93], [-71.47, -286.51]] },
  { id: "G3", seed: 37687, position: [-80.69, 21.21, -389.64], target: [-82.76, 20.53, -377.64],
    passage: [[-80.69, -389.64], [-81.76, -377.64], [-82.79, -367.65]] },
  // A long level reach, away from the two worlds above.
  { id: "NoFalls", seed: 1042, position: [-55.57, -3.66, -106.19], target: [-74.8, -5.66, -95.51],
    passage: [[-55.57, -106.19], [-66.21, -102.11], [-74.8, -95.51]] },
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
  const part = (suffix: string) => path.slice(0, -TERRAIN_DEF_SUFFIX.length) + suffix;
  const world = createTerrainEditWorld(def, tiles.values());
  // As the editor saves it: the generated bed gives way only under the dabs.
  const session = new TerrainEditSession(world, { document: null, global: null });
  session.setGenerated({
    ...(def.regionalRoads ? { roadSurface: decodeRoadSurfaceFile(readFileSync(part(TERRAIN_ROADS_SUFFIX)), def) } : {}),
    ...(def.regionalRivers ? { riverSurface: decodeRiverSurfaceFile(readFileSync(part(TERRAIN_RIVERS_SUFFIX)), def) } : {}),
  });
  for (const [key, tile] of tiles) session.recordTile(key, world.tiles.get(key)!, tile.heightFormat, null);
  const flatten = (x: number, z: number, radius: number, height: number) => {
    const { dirty, patches } = applyTerrainBrush(world, { mode: "flatten", x, z, radius, strength: 1, falloff: 0.45,
      flattenTargetHeight: height - def.origin[1] });
    session.markTiles(dirty.keys(), { patches, side: "after" });
  };
  flatten(-78.38, -297.38, 5, 17.81);
  flatten(-78, -302.99, 4.5, 18.8);
  flatten(-79.05, -291.81, 4.5, 18.42);
  for (let i = 0; i <= 6; i++) flatten(-85.76, -385.68 + i * 2, 3, 20.4 - i * 0.048);
  const { snapshot: saved, generated: { roadSurface, riverSurface } } = session.capture()!;
  const revisions = {
    globalRevision: fileRevision(saved.global),
    tileRevisions: { ...(riverSurface ?? roadSurface)?.tileRevisions, ...Object.fromEntries(saved.tiles.map(({ key, bytes }) => [key, fileRevision(bytes)])) },
  };
  if (roadSurface) writeFileSync(part(TERRAIN_ROADS_SUFFIX), encodeRoadSurfaceFile({ ...roadSurface, ...revisions }));
  if (riverSurface) writeFileSync(part(TERRAIN_RIVERS_SUFFIX), encodeRiverSurfaceFile({ ...riverSurface, ...revisions }));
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
