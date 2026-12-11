// node tests/smoke/tge/erosion.mjs [--prepare-only]
// TGE.4: the same worlds before (geology v2) and after (v3) regional erosion, and the control scene.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT } from "../renderPaths.ts";
import { git } from "../smokePage.ts";
import { buildBareTerrain, captureScenes, landformPoses } from "./landforms.mjs";
import { baselinePoses } from "./poses.mjs";
import { baselineWorld, prepareStarter, tileFingerprint, writeBareLevel } from "./shared.mjs";

const scenes = [
  { name: "Coast", world: baselineWorld("coast", 1203), geology: worldGeologySelection("rugged", "granite", undefined, 3), overview: baselinePoses.Coast[0] },
  { name: "Valley", world: baselineWorld("valley", 37687), geology: worldGeologySelection("terraced", "sandstone", undefined, 3), overview: baselinePoses.Valley[0] },
  // worldErosion.test.ts's scene: an eight-layer cover, sea, river, lake, roads and building pads.
  { name: "Control", geology: worldGeologySelection("rugged", "granite", undefined, 3),
    world: { ...baselineWorld("coast", 91), mountainHeight: "high", settlements: [{ type: "village" }], roads: "exits", lakes: 1, rivers: 1 },
    overview: { id: "overview", position: [-420, 260, 420], target: [60, 20, -40] } },
];
const variants = [{ id: "before", label: "Before erosion" }, { id: "after", label: "After erosion" }];
const beforeErosion = geology => ({ ...geology, profile: geology.profile.replace("-v3", "-v2"), profileVersion: 2, generatorVersion: 2 });

/** The ground that gathered the most soil: a low and an aerial look at each, from downhill. */
function depositPoses({ def, ground, sampleHeight }) {
  const { origin: [minX, , minZ], tilesX, tilesZ, tileQuads, spacing } = def;
  const CELL = 24;
  const cells = [];
  for (let z = minZ + 60; z < minZ + tilesZ * tileQuads * spacing - 60; z += CELL) {
    for (let x = minX + 60; x < minX + tilesX * tileQuads * spacing - 60; x += CELL) {
      let soil = 0;
      for (let dz = 0; dz < CELL; dz += spacing) for (let dx = 0; dx < CELL; dx += spacing) soil += Math.max(0, ground.erosion(x + dx, z + dz));
      cells.push({ x: x + CELL / 2, z: z + CELL / 2, soil });
    }
  }
  const picked = [];
  for (const cell of cells.sort((a, b) => b.soil - a.soil)) {
    if (picked.every(({ x, z }) => Math.hypot(x - cell.x, z - cell.z) > 160)) picked.push(cell);
    if (picked.length === 3) break;
  }
  return picked.flatMap(({ x, z }, index) => {
    const gx = sampleHeight(x + 16, z) - sampleHeight(x - 16, z), gz = sampleHeight(x, z + 16) - sampleHeight(x, z - 16);
    const grade = Math.hypot(gx, gz) || 1;
    const at = metres => [x - gx / grade * metres, z - gz / grade * metres];
    const eye = (metres, above) => {
      const [ex, ez] = at(metres);
      return [ex, Math.max(sampleHeight(ex, ez), ground.ocean?.surfaceLevel ?? -Infinity) + above, ez];
    };
    const target = [x, sampleHeight(x, z) + 2, z];
    return [{ id: `deposit-${index + 1}-near`, position: eye(34, 5), target },
      { id: `deposit-${index + 1}-air`, position: eye(80, 45), target }];
  });
}

/** A road, a building pad, the river bank and the lake shore of the control scene. */
function controlPoses({ def, ground, recipe, sampleHeight }) {
  const water = new Set(ground.courses.map(course => course.id));
  const roadPoints = def.splines.filter(spline => !water.has(spline.id)).flatMap(spline => spline.points.map(point => point.position));
  const nearErosion = ([x, , z]) => {
    let moved = 0;
    for (let dz = -20; dz <= 20; dz += 4) for (let dx = -20; dx <= 20; dx += 4) moved += Math.abs(ground.erosion(x + dx, z + dz));
    return moved;
  };
  const road = roadPoints.sort((a, b) => nearErosion(b) - nearErosion(a))[0];
  const pad = recipe.generated.pads[0].polygon[0];
  const { points } = ground.courses[0];
  const [lake] = ground.lakes;
  const look = (id, [x, z]) => ({ id, position: [x + 30, sampleHeight(x + 30, z + 30) + 22, z + 30], target: [x, sampleHeight(x, z), z] });
  return [look("road", [road[0], road[2]]), look("pad", pad), look("river", points[Math.floor(points.length / 2)]), look("lake", lake.polygon[0])];
}

async function main(args) {
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === "--prepare-only"), "Usage: node tests/smoke/tge/erosion.mjs [--prepare-only]");
  const { run, projectRoot } = await prepareStarter("erosion-");
  const project = await openWorldProject(REPO_ROOT, projectRoot);
  const prepared = [];
  for (const { name, world, geology, overview } of scenes) {
    const builds = {}, levels = {};
    for (const { id } of variants) {
      const start = performance.now();
      builds[id] = buildBareTerrain(project, name, { ...world, geology: id === "after" ? geology : beforeErosion(geology) });
      const generationMs = performance.now() - start;
      const level = `content/levels/${name}-${id}`;
      await writeBareLevel(project, level, builds[id]);
      levels[id] = { level, generationMs, fingerprint: tileFingerprint(builds[id]) };
    }
    const poses = name === "Control" ? [overview, ...controlPoses(builds.after)]
      : [...landformPoses(overview, builds.before, builds.after), ...depositPoses(builds.after)];
    prepared.push({ name, world: { ...world, geology }, levels, poses });
    console.log(name, Object.entries(levels).map(([id, { generationMs }]) => `${id} ${Math.round(generationMs)} ms`).join(", "));
  }
  const record = { commit: git(["rev-parse", "HEAD"]), scenes: prepared };
  const save = () => writeFile(join(run, "erosion.json"), JSON.stringify(record, null, 2));
  await save();
  console.log(run);
  if (args.length === 0) {
    await captureScenes(run, prepared, variants);
    await save();
  }
}

if (import.meta.main) await main(process.argv.slice(2));
