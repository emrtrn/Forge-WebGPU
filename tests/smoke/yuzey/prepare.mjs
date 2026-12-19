// Yüzey.0. Start in a NEW run, never in an authored project.
// node tests/smoke/pri/prepare.mjs surface-baseline
// node tests/smoke/yuzey/prepare.mjs .forge-cache/pri/surface-baseline
// node tests/smoke/yuzey/capture.mjs .forge-cache/pri/surface-baseline
// node tests/smoke/yuzey/report.mjs .forge-cache/pri/surface-baseline
// For a new PRI run, reuse the baseline's exact views and drive, including Y:
// node tests/smoke/yuzey/prepare.mjs .forge-cache/pri/candidate --reference=.forge-cache/pri/surface-baseline
import assert from "node:assert/strict";
import { readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { loadTerrain, packHashes, referenceWorlds } from "../pri/prepare.mjs";
import { digest } from "../tge/shared.mjs";
import { prepareControls } from "./controls.mjs";
import { measureSections, priSections } from "./sections.mjs";

// Each primary view aims at the same transverse section, including on a slope.
// The small offset on the top view keeps the camera up vector unambiguous.
function camerasAt(section, sampleHeight, primary) {
  const { id, center: [x, z], dir: [dx, dz], width } = section;
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
  assert.ok(Math.abs(Math.hypot(dx, dz) - 1) < 0.001, id);
  const at = (along, across, lift) => {
    const px = x + along * dx - across * dz, pz = z + along * dz + across * dx;
    const y = sampleHeight(px, pz);
    assert.ok(Number.isFinite(y), `${id} outside the terrain`);
    return [px, y + lift, pz];
  };
  const target = at(0, 0, 0.08);
  const span = Math.max(4.5, Math.min(11, (width ?? 2) * 0.9 + 2));
  const poses = [{ id: id + "-top", position: at(-0.05, 0, Math.max(14, 2.6 * span)), target }];
  if (primary) {
    // Prefer the downhill side. Lift the eye just enough to clear intermediate relief.
    const side = at(0, span, 0)[1] < at(0, -span, 0)[1] ? span : -span;
    const eye = at(0, side, 0.65);
    for (let i = 1; i < 20; i++) {
      const t = i / 20;
      eye[1] = Math.max(eye[1], target[1] + (at(0, t * side, 0.05)[1] - target[1]) / t);
    }
    poses.push({ id: id + "-side", position: eye, target },
      { id: id + "-walk", position: at(-3.5, 0, 1.65), target },
      { id: id + "-vehicle", position: at(-7, 0, 2.6), target });
  }
  return poses;
}

// Keep the new profiles and materials. Only cameras and the drive come from the reference.
export function reuseViews(scenes, fov, bytes) {
  const reference = JSON.parse(bytes);
  assert.equal(reference.fov, fov, "Reference FOV changed");
  assert.deepEqual(Object.keys(reference.scenes).sort(), Object.keys(scenes).sort(), "Reference scenes changed");
  const anchors = scene => scene.sections.map(({ id, center, dir }) => ({ id, center, dir }));
  const vector = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  const valid = view => vector(view.position) && vector(view.target);
  for (const [name, scene] of Object.entries(scenes)) {
    const old = reference.scenes[name];
    assert.equal(old.level, scene.level, name);
    assert.deepEqual(anchors(old), anchors(scene), name + ": reference sections changed");
    assert.deepEqual(old.poses.map(p => p.id), scene.poses.map(p => p.id), name + ": reference poses changed");
    assert.ok(old.poses.every(valid), name + ": invalid reference camera");
    scene.poses = old.poses;
    if (scene.drive) {
      assert.ok(old.drive?.frames?.length > 1 && old.drive.frames.every(valid), name + ": invalid reference drive");
      scene.drive = old.drive;
    }
  }
  return digest(bytes);
}

async function prepare(run, reference) {
  assert.ok(!(await readdir(run)).includes("surface.json"), "Use a fresh PRI run for a new baseline");
  let referenceBytes;
  if (reference !== undefined) {
    assert.ok(reference, "Supply --reference=<previous run directory>");
    const previous = await realpath(reference);
    assert.ok(!((await realpath(run)) + sep).startsWith(previous + sep), "Keep the new run outside the reference");
    referenceBytes = await readFile(join(previous, "surface.json"));
  }
  const project = join(run, "starter");
  const json = async name => JSON.parse(await readFile(join(run, name), "utf8"));
  const generation = await json("generation.json"), pri = await json("cameras.json");
  assert.deepEqual(generation.packs, await packHashes(), "Content changed since PRI preparation");
  const sources = {};
  for (const [name, request] of Object.entries(referenceWorlds())) {
    const { world, brief } = generation.scenes[name];
    assert.deepEqual(world, JSON.parse(JSON.stringify(request)), name);
    assert.equal(world.terrainVersion, 3);
    assert.ok(pri.scenes[name].drive?.frames.length > 1, name);
    const bytes = await readFile(join(project, brief));
    const { data } = JSON.parse(bytes);
    assert.equal(data.terrainVersion, world.terrainVersion, name);
    assert.equal(data.seed, world.seed, name);
    sources[name] = { world, brief, sha256: digest(bytes) };
  }
  const scenes = { ...await priSections(run), ...await prepareControls(run) };
  assert.deepEqual(Object.keys(scenes).sort(), [...Object.keys(sources), "SurfaceFlat", "SurfaceManual"].sort());
  for (const [name, scene] of Object.entries(scenes)) {
    const { def, sampleHeight } = await loadTerrain(project, scene.level);
    assert.equal(def.spacing, 2);
    assert.ok(scene.sections.length, name);
    scene.spacing = def.spacing;
    scene.materials = Object.fromEntries(def.layers.map(l => [l.id, l.material ?? null]));
    scene.poses = scene.sections.flatMap((s, i) => camerasAt(s, sampleHeight, i === 0));
    assert.equal(new Set(scene.poses.map(p => p.id)).size, scene.poses.length);
    if (sources[name]) scene.drive = pri.scenes[name].drive;
    console.log(name, scene.sections.map(s => s.id), scene.poses.length, "poses");
  }
  const referenceHash = referenceBytes && reuseViews(scenes, pri.fov, referenceBytes);
  await measureSections(run, scenes);
  const { commit, trackedDiff, packs } = generation;
  await writeFile(join(run, "surface.json"), JSON.stringify({
    commit, trackedDiff, packs, sources, fov: pri.fov, referenceHash, scenes,
  }, null, 2), { flag: "wx" });
}

if (import.meta.main) {
  const [run, option, ...extra] = process.argv.slice(2);
  assert.ok(run && !extra.length && (option === undefined || option.startsWith("--reference=")),
    "Supply <new run directory> [--reference=<previous run directory>]");
  await prepare(resolve(run), option?.slice("--reference=".length));
}
