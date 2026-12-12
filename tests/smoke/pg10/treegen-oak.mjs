// Run with node tests/smoke/pg10/treegen-oak.mjs [--prepare-only | --capture-only].
// The pinned upstream archive is extracted under .forge-cache/pg10/treegen-pilot.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import { Matrix4, Quaternion, Vector3 } from "three";
import { writeGlb } from "../../../src/engine/procgen/glb.ts";
import { generatedOutputId } from "../../../src/engine/procgen/recipeOutput.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { compressGlb } from "../../../tools/procgen/glbCompress.ts";
import { encodeRgbaKtx2 } from "../../../tools/procgen/ktx2.ts";
import { GENERATED_MODEL_OPTIMIZE } from "../../../tools/procgen/outputs.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { requireWebGpu, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";

const version = "2.1.0";
const commit = "a9ef045835155df44eb5b3ec6ad1fbef980a5646";
const sourceUrl = `https://github.com/SamG-Coder/ProcThreeTree/tree/${commit}`;
const archiveUrl = `https://codeload.github.com/SamG-Coder/ProcThreeTree/zip/${commit}`;
const archiveSha256 = "e030cc757d765d5caf25b4e1d87e2cfb94f27578d58b01f1c48b6b0f1499eb73";
const out = join(REPO_ROOT, ".forge-cache", "pg10", "treegen-pilot");
const source = join(out, `ProcThreeTree-${commit}`);
const project = join(out, "starter");
const assets = join(project, "content", "trees", "EnglishOak334");
const pilotId = "ast_ce37219e7cd249f6b5247a6318595a81";
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const writeJson = (path, value) => writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
const id = (key) => generatedOutputId(pilotId, key);

const input = { species: "English Oak", seed: 334, height: 10, habit: "natural", detail: "balanced",
  leaf: "#71963a", tips: "#bdd74e", bark: "#84634b", resolution: 512 };
const profiles = [{ name: "balanced", meshProfile: "full" }, { name: "game", meshProfile: "game" }];
const poses = [
  { name: "whole", position: [9, 5.2, 15.7], look: [0, 5.0, 0] },
  { name: "fork", position: [1.25, 2.52, 3.1], look: [-0.15, 2.25, 0] },
  { name: "bark", position: [0.19, 1.42, 0.95], look: [-0.02, 1.4, 0] },
];
const rig = { from: [-6, 10, 8], light: "#fff1d1", intensity: 3.28, ambient: 0.68, background: "#777979", fov: 44 };

function actor(key, name, components, r = [0, 0, 0, 1]) {
  return { id: `act_${key.toString(16).padStart(32, "0")}`, name, class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [0, 0, 0], r, s: [1, 1, 1] }, components };
}

async function levelOf(profile, index, family) {
  const label = `content/levels/treegen-oak-${profile}`;
  const folder = join(project, label);
  await mkdir(folder, { recursive: true });
  const levelPath = join(folder, "level.json");
  const levelId = `lvl_${(index + 1).toString(16).padStart(32, "0")}`;
  const light = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(...rig.from), new Vector3(), new Vector3(0, 1, 0)));
  await writeJson(levelPath, { schema: "forge.level/1", id: levelId,
    settings: { wind: { directionDeg: 0, strength: 0, gust: 0 } }, actors: [
      actor(1, "Ambient", { sky: { type: "forge.skyLight@1", intensity: 0, ambientIntensity: rig.ambient, backgroundColor: rig.background } }),
      actor(2, "Key light", { sun: { type: "forge.directionalLight@1", color: rig.light, intensity: rig.intensity, castShadow: false } }, light.toArray()),
      actor(3, `TreeGen English Oak 334 ${profile}`, { plant: { type: "forge.plant@1", family, prototype: 0, seed: 334, castShadow: false } }),
    ] });
  await writeJson(join(folder, "cells.json"), { schema: "forge.levelCells/1", level: levelId,
    persistent: fileRevision(await readFile(levelPath)), cells: {} });
  return label;
}

async function writeAsset(name, key, type, bytes, settings) {
  const guid = id(key);
  const path = join(assets, name);
  await writeFile(path, bytes);
  await writeJson(`${path}.meta.json`, { schema: "forge.assetMeta/1", id: guid, type, license: "MIT",
    source: { origin: `TreeGen ${version}`, author: "SamG-Coder and contributors", url: sourceUrl }, import: settings });
  return { guid, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

function primitive(mesh, material) {
  const geometry = mesh.geometry;
  const positions = geometry.getAttribute("position").array;
  const sourceColors = geometry.getAttribute("color");
  const colors = new Float32Array(sourceColors.count * 4);
  for (let i = 0; i < sourceColors.count; i++) {
    colors.set([sourceColors.getX(i), sourceColors.getY(i), sourceColors.getZ(i), 1], i * 4);
  }
  const collars = geometry.getAttribute("joint");
  return { material, uvs: geometry.getAttribute("uv").array,
    mesh: { positions, normals: geometry.getAttribute("normal").array, colors, indices: Uint32Array.from(geometry.index.array) },
    ...(collars ? { attributes: { _TREEGEN_JOINT: { data: collars.array, size: 3 } } } : {}) };
}

async function prepare() {
  const pkg = await readJson(join(source, "package.json"));
  assert.equal(pkg.version, version);
  assert.equal(createHash("sha256").update(await readFile(join(out, "source.zip"))).digest("hex"), archiveSha256);
  const { createTree, createMeshLOD, planTreeLODs } = await import(pathToFileURL(join(source, "src", "index.js")).href);
  const tree = createTree(input);
  await mkdir(assets, { recursive: true });
  await mkdir(join(project, "src"), { recursive: true });
  await copyFile(join(REPO_ROOT, "samples", "starter", "tsconfig.json"), join(project, "tsconfig.json"));
  await copyFile(join(source, "LICENSE"), join(project, "TREEGEN-LICENSE"));
  await writeFile(join(project, "src", "game.ts"), 'import { defineGameModule } from "@forge/sdk";\nexport default defineGameModule({ id: "treegen.main" });\n');
  const maps = {};
  const materials = {};
  for (const mesh of tree.children) {
    const kind = mesh.name;
    const slots = {};
    for (const [slot, texture] of Object.entries(tree.maps[kind])) {
      const { data, width, height } = texture.image;
      assert.equal(texture.flipY, false);
      slots[slot] = await writeAsset(`${kind}-${slot}.ktx2`, `${kind}/${slot}`, "forge.texture@2",
        await encodeRgbaKtx2(width, height, data, { srgb: slot === "albedo" }), { anisotropy: 4, mipmaps: true });
    }
    maps[kind] = slots;
    const material = mesh.material;
    materials[kind] = id(`${kind}/material`);
    await writeJson(join(assets, `${kind}.material.json`), { schema: "forge.material/1", id: materials[kind], materialType: "standard",
      baseColor: `#${material.color.getHexString()}`, baseColorTexture: slots.albedo.guid,
      normalTexture: slots.normal.guid, ormTexture: slots.orm.guid, uvTiling: [1, 1], flipY: false,
      side: "double", alphaMode: material.alphaTest > 0 ? "mask" : "opaque", alphaTest: material.alphaTest,
      roughness: material.roughness, metalness: material.metalness, aoIntensity: material.aoMapIntensity });
  }
  const results = [];
  for (const [index, profile] of profiles.entries()) {
    const plan = planTreeLODs(tree, { profile: profile.meshProfile, count: 3, system: "ring" });
    const lods = [];
    for (const info of plan.levels.filter(level => !level.impostor)) {
      const mesh = info.factor === 1 ? tree : createMeshLOD(tree, info.factor);
      const primitives = mesh.children.map(primitive);
      const triangles = primitives.reduce((sum, p) => sum + p.mesh.indices.length / 3, 0);
      const vertices = primitives.reduce((sum, p) => sum + p.mesh.positions.length / 3, 0);
      assert.equal(triangles, info.triangles);
      const name = `${profile.name}-lod${info.level}`;
      const bytes = await compressGlb(writeGlb({ nodes: [{ name, primitives }],
        materials: tree.children.map(child => ({ name: child.name, doubleSided: true })),
        generator: `ProcThreeTree ${version} / Forge pilot`, extras: { sourceUrl, recipe: tree.recipe, profile: profile.meshProfile, factor: info.factor } }));
      const file = await writeAsset(`${name}.glb`, name, "forge.model@2", bytes,
        { materials: [materials.bark, materials.leaf], optimize: GENERATED_MODEL_OPTIMIZE });
      lods.push({ ...info, ...file, vertices });
      if (mesh !== tree) mesh.dispose();
    }
    const family = id(`${profile.name}/family`);
    await writeJson(join(assets, `${profile.name}.plantfamily.json`), { schema: "forge.plantFamily/1", id: family, generatorVersion: 1,
      prototypes: [{ seed: input.seed, height: tree.bounds.max.y, lods: lods.map((lod, i) => ({ mesh: lod.guid, screenSize: [1, 0.42, 0.17][i] })) }],
      materials: { wood: materials.bark, leaf: materials.leaf }, collider: "none", sway: { amplitude: 0 }, response: { habit: "deciduous" } });
    results.push({ ...profile, lods, family, level: await levelOf(profile.name, index, family) });
    console.log(`TreeGen ${profile.name} LOD triangles ${lods.map(lod => lod.triangles).join(" / ")}`);
  }
  await writeJson(join(project, "forge.project.json"), { schema: "forge.project/1", id: "treegenoak", name: "TreeGen Oak Pilot",
    sdkVersion: "0.1", contentRoots: ["content"], contentPacks: [], startLevel: results[1].level, game: { module: "src/game.ts" }, devPort: 5491 });
  const report = { version, commit, archiveUrl, archiveSha256, project, recipe: tree.recipe,
    bounds: { min: tree.bounds.min.toArray(), max: tree.bounds.max.toArray() }, profiles: results, maps, rig, poses };
  await writeJson(join(out, "prepared.json"), report);
  tree.dispose();
  return report;
}

async function capturePrepared(report) {
  return withCaptureBrowser(out, async (browser, baseURL) => {
    const reference = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT });
    await reference.route("**/treegen-reference", route => route.fulfill({ contentType: "text/html", body: '<body style="margin:0;overflow:hidden"></body>' }));
    await reference.goto("/treegen-reference");
    const modulePath = `/${relative(REPO_ROOT, join(source, "src", "index.js")).replaceAll("\\", "/")}`;
    for (const profile of report.profiles) {
      const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
      const errors = watchPageErrors(page);
      const first = poses[0];
      await openSmokeLevel(page, profile.level, { position: first.position, target: first.look });
      const canvas = page.locator("canvas[data-forge-ready='1']");
      profile.backend = await requireWebGpu(canvas);
      await page.evaluate(() => window.__forgeDev.foliageLod(0));
      await page.waitForFunction(() => {
        const host = window.__forgeDev.host();
        return host.gpuDriven.lastDraws > 0 && host.preparingObjects().length === 0 && host.cache.stats().pending === 0;
      }, null, { timeout: 60_000 });
      await reference.evaluate(async ({ modulePath, input, factor, rig }) => {
        const api = await import(modulePath);
        // Vite serves the same Three.js revision to the source renderer.
        const T = await import("/node_modules/three/build/three.module.js");
        window.cleanup?.();
        const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
        renderer.setSize(innerWidth, innerHeight);
        document.body.replaceChildren(renderer.domElement);
        const scene = new T.Scene();
        scene.background = new T.Color(rig.background);
        const sun = new T.DirectionalLight(rig.light, rig.intensity);
        sun.position.fromArray(rig.from);
        scene.add(sun, new T.AmbientLight(0xffffff, rig.ambient));
        const tree = api.createTree(input);
        const mesh = factor === 1 ? tree : api.createMeshLOD(tree, factor);
        scene.add(mesh);
        const camera = new T.PerspectiveCamera(rig.fov, innerWidth / innerHeight, 0.03, 250);
        window.paint = pose => {
          camera.position.fromArray(pose.position);
          camera.lookAt(...pose.look);
          renderer.render(scene, camera);
        };
        window.cleanup = () => {
          if (mesh !== tree) mesh.dispose();
          tree.dispose();
          renderer.dispose();
        };
      }, { modulePath, input: report.recipe, factor: profile.lods[0].factor, rig });
      profile.shots = [];
      for (const pose of poses) {
        await reference.evaluate(pose => window.paint(pose), pose);
        await page.evaluate(async pose => {
          const dev = window.__forgeDev;
          dev.moveCamera(...pose.position, pose.look);
          await new Promise(resolve => {
            let frames = 16;
            function tick() { if (--frames > 0) requestAnimationFrame(tick); else resolve(); }
            requestAnimationFrame(tick);
          });
        }, pose);
        const key = `${profile.name}-${pose.name}`;
        const treegen = join(out, `${key}-treegen.png`), forge = join(out, `${key}-forge.png`), compare = join(out, `${key}-compare.png`);
        const referenceImage = await reference.locator("canvas").screenshot({ path: treegen });
        const forgeImage = await canvas.screenshot({ path: forge });
        const images = await Promise.all([referenceImage, forgeImage].map(input => sharp(input).resize(960, 540).toBuffer()));
        await sharp({ create: { width: 1920, height: 540, channels: 3, background: rig.background } })
          .composite(images.map((input, i) => ({ input, top: 0, left: i * 960 }))).png().toFile(compare);
        profile.shots.push({ pose: pose.name, treegen, forge, compare });
      }
      assert.deepEqual(errors, []);
      await page.close();
      console.log(`TreeGen ${profile.name}: ${poses.length} source / Forge comparisons`);
    }
  });
}

const mode = process.argv[2];
const report = mode === "--capture-only" ? await readJson(join(out, "prepared.json")) : await prepare();
if (mode !== "--prepare-only") {
  await capturePrepared(report);
  await writeJson(join(out, "report.json"), report);
}
