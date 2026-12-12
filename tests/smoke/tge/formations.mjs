// node tests/smoke/tge/formations.mjs [--prepare-only] [--shots|--checks] [--only=Coast,Valley,Control] [--kinds=ledge,shelf]
// --shots: after shots only, no checks or cost. --checks: after checks only, no shots or cost. --kinds: the families to shoot and check (the cost is always all of them).
// TGE.5: the same worlds before (geology v3) and after (v4) the structural rock formations, plants included:
// shots, physics against the drawn rock at the edges, cells unloading and returning, and the cost.
import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import RAPIER from "@dimforge/rapier3d-compat";
import { createId } from "../../../src/core/index.ts";
import { worldLevel } from "../../../src/engine/worldbuilder/build/worldLevel.ts";
import { generatedSources } from "../../../src/engine/worldbuilder/generatedModels.ts";
import { worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { writeWorld } from "../../../tools/world/worldWrite.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { buildBareTerrain } from "./landforms.mjs";
import { baselinePoses } from "./poses.mjs";
import {
  baselineWorld, moveAndSettle, prepareStarter, requireWebGpu, setCaptureEnvironment, tileFingerprint, watchPageErrors,
  withCaptureBrowser, writeComparison,
} from "./shared.mjs";

const LENGTH = { cliff: 8, outcrop: 7, ledge: 6, shelf: 12 };
/** How far behind the front edge the tops are probed. */
const TOP_ROWS = { cliff: [-1.2], outcrop: [-1.2], ledge: [-0.5, -1.2, -2.2], shelf: [-0.4, -1.5, -3, -5, -7] };
const scenes = [
  { name: "Coast", world: baselineWorld("coast", 1203), geology: worldGeologySelection("rugged", "granite", undefined, 4), overview: baselinePoses.Coast[0] },
  { name: "Valley", world: baselineWorld("valley", 37687), geology: worldGeologySelection("terraced", "sandstone", undefined, 4), overview: baselinePoses.Valley[0] },
  { name: "Control", geology: worldGeologySelection("rugged", "granite", undefined, 4),
    world: { ...baselineWorld("coast", 91), mountainHeight: "high", settlements: [{ type: "village" }], roads: "exits", lakes: 1, rivers: 1 },
    overview: { id: "overview", position: [-420, 260, 420], target: [60, 20, -40] } },
];
const variants = [{ id: "before", label: "Before formations" }, { id: "after", label: "After formations" }];
const beforeFormations = geology => ({ ...geology, profile: geology.profile.replace("-v4", "-v3"), profileVersion: 3, generatorVersion: 3 });

/** The generated pieces by formation, longest first: model frame (+Z downhill) at the top front centre. */
export function formationsOf(build) {
  const found = new Map();
  for (const { assetId, placements } of build.groups) for (const placement of placements) {
    const match = /^geo-(cliff|outcrop|ledge|shelf)-(\d+)-(\d+)$/.exec(placement.id);
    if (!match) continue;
    const yaw = placement.rotationYDeg * Math.PI / 180;
    const piece = { id: placement.id, kind: match[1], order: Number(match[3]), assetId, at: placement.position,
      out: [Math.sin(yaw), Math.cos(yaw)], along: [Math.cos(yaw), -Math.sin(yaw)] };
    const key = build.recipe.generatedBy.placements[piece.id].stage;
    found.set(key, [...found.get(key) ?? [], piece]);
  }
  return [...found].map(([id, pieces]) => ({ id, kind: pieces[0].kind, pieces: pieces.sort((a, b) => a.order - b.order) }))
    .sort((a, b) => b.pieces.length - a.pieces.length || a.id.localeCompare(b.id));
}

export const place = ({ at: [x, y, z], out, along }, right, up, forward) =>
  [x + along[0] * right + out[0] * forward, y + up, z + along[1] * right + out[1] * forward];

function formationPoses(overview, build, formations) {
  const poses = [overview];
  const add = (pieces, ...list) => poses.push(...list.map(pose => ({ ...pose, pieces })));
  const onGround = (point, eye) => [point[0], (build.sampleHeight(point[0], point[2]) ?? point[1]) + eye, point[2]];
  // A pedestrian in front of the piece, from where the ground does not hide it.
  const walker = (piece, reach) => {
    const target = place(piece, 0, -0.4, -1);
    const spots = [1, 0.7, 1.4, 1.8].flatMap(far => [0.7, -0.7, 0.2, -0.2].map(side => onGround(place(piece, side * reach * far, 0, reach * far), 1.7)));
    const clear = eye => [0.2, 0.35, 0.5, 0.65, 0.8].every(t => {
      const at = eye.map((value, axis) => value + (target[axis] - value) * t);
      return (build.sampleHeight(at[0], at[2]) ?? -Infinity) < at[1] - 0.3;
    });
    return { position: spots.find(clear) ?? spots[0], target };
  };
  const cliffs = formations.filter(({ kind }) => kind === "cliff").slice(0, 2);
  for (const [index, { pieces }] of cliffs.entries()) {
    const middle = pieces[Math.floor(pieces.length / 2)], first = pieces[0];
    const reach = Math.max(40, pieces.length * 5);
    add(pieces,
      { id: `cliff-${index + 1}-air`, position: place(middle, 18, 24, reach), target: place(middle, 0, -2, 0) },
      { id: `cliff-${index + 1}-walk`, position: onGround(place(middle, 10, 0, 17), 1.7), target: place(middle, -2, -1.5, 0) },
      { id: `cliff-${index + 1}-end`, position: onGround(place(first, -8, 0, 13), 1.7), target: place(first, 1, -1.5, -1) },
      { id: `cliff-${index + 1}-edge`, position: place(middle, 4.5, 1.7, -2.2), target: place(middle, -9, -0.4, 0) },
      { id: `cliff-${index + 1}-seam`, position: onGround(place(middle, 3.6, 0, 6), 1.7), target: place(middle, 3.6, -1.6, 0) },
    );
  }
  for (const [index, { pieces }] of formations.filter(({ kind }) => kind === "outcrop").slice(0, 2).entries()) {
    const centre = pieces[0];
    add(pieces, { id: `outcrop-${index + 1}-walk`, position: onGround(place(centre, 6, 0, 10), 1.7), target: place(centre, 0, -0.5, -1) },
      { id: `outcrop-${index + 1}-air`, position: place(centre, 14, 14, 24), target: place(centre, 0, -0.5, -1) });
  }
  for (const [index, { pieces }] of formations.filter(({ kind }) => kind === "ledge").slice(0, 3).entries()) {
    const top = pieces[0], foot = pieces.at(-1);
    add(pieces,
      { id: `ledge-${index + 1}-air`, position: place(foot, 12, 13, 18), target: place(top, 0, -1, -1) },
      { id: `ledge-${index + 1}-walk`, ...walker(top, 9) },
      { id: `ledge-${index + 1}-edge`, position: place(top, -2.2, 1.7, -1.8), target: place(foot, 1, 0, 0) },
    );
  }
  for (const [index, { pieces }] of formations.filter(({ kind }) => kind === "shelf").slice(0, 3).entries()) {
    const middle = pieces[Math.floor(pieces.length / 2)];
    add(pieces,
      { id: `shelf-${index + 1}-air`, position: place(middle, 16, 16, 22), target: place(middle, 0, -1, -3) },
      { id: `shelf-${index + 1}-walk`, ...walker(middle, 11) },
      { id: `shelf-${index + 1}-edge`, position: place(middle, 4.5, 1.7, -3), target: place(middle, -4, -0.6, -1) },
      { id: `shelf-${index + 1}-rear`, position: onGround(place(middle, 3, 0, -14), 1.7), target: place(middle, 0, 0, -4) },
    );
  }
  return poses;
}

/** At the pieces: a ray and a capsule from physics against the drawn triangles, along the top and the face. */
export async function checkPieces(page, pieces, assets) {
  return page.evaluate(async ({ pieces, assets, lengths, rows }) => {
    const { Raycaster, Vector3 } = await import("/@id/three/webgpu");
    const dev = window.__forgeDev;
    const physics = await dev.physics();
    const scene = dev.host().world.scene;
    const all = [];
    const rocks = new Set(assets);
    scene.traverse(object => { if (object.isInstancedMesh && rocks.has(/ast_[0-9a-f]{32}/.exec(object.name)?.[0])) all.push(object); });
    const drawn = (origin, direction, far) => {
      const caster = new Raycaster(new Vector3(...origin), new Vector3(...direction), 0, far);
      caster.layers.enableAll();
      return caster.intersectObjects(all, false)[0]?.distance ?? null;
    };
    const heights = await dev.terrainHeights(pieces.flatMap(({ at, out }) => [[at[0] - out[0], at[2] - out[1]], [at[0] + out[0] * 3, at[2] + out[1] * 3]]));
    return pieces.map(({ id, kind, at, out, along }, index) => {
      const point = (right, up, forward) => [at[0] + along[0] * right + out[0] * forward, at[1] + up, at[2] + along[1] * right + out[1] * forward];
      const tops = rows[kind].flatMap(forward => [-0.35, 0, 0.35].map(share => {
        const origin = point(share * lengths[kind], 3, forward);
        const hit = physics.ray(origin, [0, -1, 0], 12);
        const seen = drawn(origin, [0, -1, 0], 12);
        const capsule = physics.capsule([origin[0], origin[1] + 1, origin[2]], [0, -1, 0], 12, 0.3, 0.6);
        return { physics: hit && origin[1] - hit.distance - at[1], terrain: hit?.component === "terrain", drawn: seen === null ? null : origin[1] - seen - at[1],
          capsule: capsule && origin[1] + 1 - capsule.distance - 0.9 - at[1], ground: heights[index * 2] - at[1] };
      }));
      const faces = [-0.3, 0, 0.3].flatMap(share => [-0.4, -1].map(up => {
        const origin = point(share * lengths[kind], up, 6), direction = [-out[0], 0, -out[1]];
        const hit = physics.ray(origin, direction, 9);
        const seen = drawn(origin, direction, 9);
        const capsule = physics.capsule(origin, direction, 9, 0.3, 0.2);
        return { physics: hit && 6 - hit.distance, terrain: hit?.component === "terrain", drawn: seen === null ? null : 6 - seen, capsule: capsule && 6 - capsule.distance - 0.3 };
      }));
      return { id, kind, tops, faces };
    });
  }, { pieces, assets, lengths: LENGTH, rows: TOP_ROWS });
}

/** The streaming queue can read empty before a jump's models are asked for, so wait for the pieces in the picture. */
export const waitForPieces = (page, pieces) => page.waitForFunction(pieces => {
  const meshes = new Map();
  window.__forgeDev.host().world.scene.traverse(object => {
    const id = object.isInstancedMesh && /ast_[0-9a-f]{32}/.exec(object.name)?.[0];
    if (id) meshes.set(id, [...meshes.get(id) ?? [], object]);
  });
  return pieces.every(({ assetId, at }) => (meshes.get(assetId) ?? []).some(({ count, instanceMatrix: { array } }) =>
    Array.from({ length: count }, (_, i) => i * 16 + 12).some(i => Math.hypot(array[i] - at[0], array[i + 2] - at[2]) < 0.1)));
}, pieces, { timeout: 120000 });

const blockersAt = (page, pieces) => page.evaluate(async pieces => {
  const physics = await window.__forgeDev.physics();
  return pieces.map(({ at }) => physics.blockersNear(at[0], at[2], 6));
}, pieces);

/** A Rapier world with nothing but the pieces: what their colliders add when the whole level is resident. */
export async function physicsCost(build) {
  await RAPIER.init();
  const folder = join(REPO_ROOT, "content/packs/starter/procgen/rocks");
  const meshes = new Map();
  for (const name of (await readdir(folder, { recursive: true })).filter(name => /_lod0\.glb\.meta\.json$/.test(name))) {
    const { id, import: settings } = JSON.parse(await readFile(join(folder, name), "utf8"));
    if (settings?.collision?.triangles?.length) meshes.set(id, settings.collision.triangles);
  }
  const bytes = pieces => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    let colliders = 0, triangles = 0;
    for (const { assetId, at, yaw } of pieces) for (const { points, indices } of meshes.get(assetId)) {
      world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(points), new Uint32Array(indices)).setTranslation(...at)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }));
      colliders += 1;
      triangles += indices.length / 3;
    }
    world.step();
    const snapshotBytes = world.takeSnapshot().byteLength;
    world.free();
    return { colliders, triangles, snapshotBytes };
  };
  const pieces = formationsOf(build).flatMap(({ pieces }) => pieces.map(({ assetId, at, out }) => ({ assetId, at, yaw: Math.atan2(out[0], out[1]) })));
  return { before: bytes([]), after: bytes(pieces) };
}

export async function frameCost(page) {
  return page.evaluate(async () => {
    const dev = window.__forgeDev;
    dev.pause();
    const samples = [];
    for (let index = 0; index < 90; index++) samples.push(await dev.step(1000 / 60));
    const { renderer, gpuDriven } = dev.host();
    const { info } = renderer;
    info.autoReset = false;
    info.reset();
    await dev.step(1000 / 60);
    const cost = { draws: info.render.drawCalls + gpuDriven.lastDraws, triangles: info.render.triangles + gpuDriven.uncountedTriangles(),
      geometries: info.memory.geometries, textures: info.memory.textures };
    info.autoReset = true;
    dev.resume();
    const median = key => samples.slice(30).map(sample => sample[key]).filter(Number.isFinite).sort((a, b) => a - b)[Math.floor(samples.slice(30).length / 2)] ?? null;
    return { ...cost, gpuMs: median("gpuMs"), cpuMs: median("cpuMs"), submitMs: median("submitMs") };
  });
}

async function captureScene(run, browser, baseURL, scene, { shots, checks }) {
  const { name, poses, levels, pieces } = scene;
  for (const { id: variant } of shots || checks ? variants.slice(1) : variants) {
    const { level } = levels[variant];
    const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
    const errors = watchPageErrors(page);
    try {
      await openSmokeLevel(page, level, poses[0]);
      const canvas = page.locator("canvas[data-forge-ready='1']");
      levels[variant].proof = await requireWebGpu(canvas);
      await setCaptureEnvironment(page);
      levels[variant].cost = {};
      for (const pose of checks ? [] : poses) {
        await moveAndSettle(page, pose, true);
        if (variant === "after" && pose.pieces) {
          await waitForPieces(page, pose.pieces);
          await page.waitForTimeout(1500);
        }
        const stem = join(run, `${name}-${pose.id}`);
        const screenshot = await canvas.screenshot({ path: `${stem}-${variant}.png`, timeout: 45000 });
        if (!shots && variant === "after") {
          await writeComparison(page, `${stem}.png`, [await readFile(`${stem}-before.png`), screenshot], variants.map(({ label }) => label), 960, 540);
        }
        if (!shots && /overview|air|walk/.test(pose.id)) levels[variant].cost[pose.id] = await frameCost(page);
      }
      if (!shots && variant === "after" && pieces.length) {
        const look = piece => moveAndSettle(page, { position: place(piece, 0, 12, 16), target: piece.at }, true);
        scene.edges = [];
        // The pieces around each stop are resident; the whole list would need the level loaded.
        const stops = Object.keys(LENGTH).flatMap(kind => {
          const own = pieces.filter(piece => piece.kind === kind);
          return own.filter((_, index) => index % Math.ceil(own.length / 3) === 0);
        });
        for (const stop of stops) {
          await look(stop);
          const around = pieces.filter(({ at }) => Math.hypot(at[0] - stop.at[0], at[2] - stop.at[2]) < 25);
          await waitForPieces(page, around);
          const checked = new Set(scene.edges.map(({ id }) => id));
          scene.edges.push(...(await checkPieces(page, around, pieces.map(({ assetId }) => assetId))).filter(({ id }) => !checked.has(id)));
        }
        await look(pieces[0]);
        const near = pieces.slice(0, 4);
        scene.cells = { blockers: await blockersAt(page, near), rounds: [] };
        for (let round = 0; round < 3; round++) {
          await moveAndSettle(page, { position: [pieces[0].at[0] + 6000, 400, pieces[0].at[2]], target: pieces[0].at });
          const away = await blockersAt(page, near);
          await look(pieces[0]);
          scene.cells.rounds.push({ away, back: await blockersAt(page, near), memory: await page.evaluate(() => window.__forgeDev.streaming().gpu) });
        }
      }
      assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0", level);
      assert.deepEqual(errors, [], level);
    } finally {
      await page.close();
    }
  }
}

async function main(args) {
  const only = args.find(arg => arg.startsWith("--only="))?.slice(7).split(",");
  const kinds = args.find(arg => arg.startsWith("--kinds="))?.slice(8).split(",");
  const { run, projectRoot } = await prepareStarter("formations-");
  const project = await openWorldProject(REPO_ROOT, projectRoot);
  const generated = generatedSources(project.index, []);
  const prepared = [];
  for (const { name, world, geology, overview } of scenes.filter(scene => !only || only.includes(scene.name))) {
    const builds = {}, levels = {};
    for (const { id } of variants) {
      const start = performance.now();
      builds[id] = buildBareTerrain(project, name, { ...world, geology: id === "after" ? geology : beforeFormations(geology) }, { generated });
      const generationMs = performance.now() - start;
      const folder = `content/levels/${name}-${id}`;
      const build = builds[id];
      await writeWorld(project, { folder, level: worldLevel(build, { levelId: createId("level"), terrainId: "terrain" }),
        tileBytes: build.tileBytes, globalBytes: build.globalBytes });
      levels[id] = { level: folder, generationMs, warnings: build.warnings, deferred: build.deferred, fingerprint: tileFingerprint(build) };
    }
    const formations = formationsOf(builds.after).filter(({ kind }) => !kinds || kinds.includes(kind));
    prepared.push({ name, world: { ...world, geology }, levels, formations, pieces: formations.flatMap(({ pieces }) => pieces), physics: await physicsCost(builds.after), poses: formationPoses(overview, builds.after, formations) });
    console.log(name, formations.map(({ id, pieces }) => `${id}:${pieces.length}`).join(" "), builds.after.warnings);
  }
  const record = { commit: git(["rev-parse", "HEAD"]), scenes: prepared };
  const save = () => writeFile(join(run, "formations.json"), JSON.stringify(record, null, 2));
  await save();
  console.log(run);
  if (args.includes("--prepare-only")) return;
  await withCaptureBrowser(run, async (browser, baseURL) => {
    for (const scene of prepared) {
      await captureScene(run, browser, baseURL, scene, { shots: args.includes("--shots"), checks: args.includes("--checks") });
      await save();
    }
  });
}

if (import.meta.main) await main(process.argv.slice(2));
