// node tests/smoke/tge/landforms.mjs [--prepare-only]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { GeologyProfileAssetType, GroundCoverAssetType, RegionProfileAssetType } from "../../../src/core/index.ts";
import { WORLD_ENVIRONMENT_TAG } from "../../../src/engine/forgeImport/environment.ts";
import { buildWorldFromBrief } from "../../../src/engine/worldbuilder/build/worldBuild.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { normalizeGroundCover } from "../../../src/engine/worldbuilder/groundCover.ts";
import { randomWorldBrief } from "../../../src/engine/worldbuilder/randomWorld.ts";
import { normalizeRegionProfile } from "../../../src/engine/worldbuilder/regionProfile.ts";
import { normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";
import { openWorldProject } from "../../../tools/world/worldProject.ts";
import { REPO_ROOT, SMOKE_VIEWPORT } from "../renderPaths.ts";
import { git, openSmokeLevel } from "../smokePage.ts";
import { baselinePoses } from "./poses.mjs";
import {
  baselineWorld, moveAndSettle, prepareStarter, requireWebGpu,
  tileFingerprint, watchPageErrors, withCaptureBrowser, writeBareLevel,
} from "./shared.mjs";

const scenes = [
  { name: "Coast", world: baselineWorld("coast", 1203), geology: worldGeologySelection("rugged", "granite") },
  { name: "Valley", world: baselineWorld("valley", 37687), geology: worldGeologySelection("terraced", "sandstone") },
];
const variants = ["neutral", "geology"];

const offset = ([x, z], [dx, dz], distance) => [x + dx * distance, z + dz * distance];
const perpendicular = ([x, z]) => [-z, x];

function gullyPath({ points }) {
  const segments = [];
  let length = 0;
  for (let index = 1; index < points.length; index++) {
    const from = points[index - 1].at;
    const to = points[index].at;
    const dx = to[0] - from[0], dz = to[1] - from[1];
    const distance = Math.hypot(dx, dz);
    if (distance === 0) continue;
    segments.push({ from, to, direction: [dx / distance, dz / distance], start: length });
    length += distance;
  }
  return { segments, length, score: length * Math.max(...points.map(point => point.depth)) };
}

function pointAlong(path, fraction) {
  const distance = path.length * fraction;
  const { from, direction, start } = path.segments.findLast(segment => segment.start <= distance);
  return { at: offset(from, direction, distance - start), direction };
}

function groundHeight(build, x, z) {
  const height = build.sampleHeight(x, z);
  assert.ok(Number.isFinite(height), `No terrain height at ${x}, ${z}`);
  return height;
}

/** Shared world-space poses for both variants. Targets follow the geology terrain. */
export function landformPoses(overview, neutral, geology) {
  const poses = [overview];
  const { origin: [minX, , minZ], tilesX, tilesZ, tileQuads, spacing } = geology.def;
  const maxX = minX + tilesX * tileQuads * spacing;
  const maxZ = minZ + tilesZ * tileQuads * spacing;
  const clampInside = (value, min, max) => Math.max(min + 5, Math.min(max - 5, value));
  const addPose = (id, at, eye, [tx, tz], targetOffset = 0) => {
    const x = clampInside(at[0], minX, maxX);
    const z = clampInside(at[1], minZ, maxZ);
    if (id.endsWith("-walk") && [neutral, geology].some(build => build.ground.ocean?.distance(x, z) <= 0)) return;
    const ground = Math.max(groundHeight(neutral, x, z), groundHeight(geology, x, z));
    poses.push({ id, position: [x, ground + Math.max(1.6, eye), z],
      target: [tx, groundHeight(geology, tx, tz) + targetOffset, tz] });
  };

  const landforms = geology.def.geology?.landforms ?? [];
  const benchScore = bench => bench.step * bench.radii[0];
  const benches = landforms.filter(form => form.kind === "bench")
    .sort((a, b) => benchScore(b) - benchScore(a)).slice(0, 2);
  for (const [index, { center, radii, downhill: angle }] of benches.entries()) {
    const id = `bench-${index + 1}`;
    const downhill = [Math.cos(angle), Math.sin(angle)];
    const contour = perpendicular(downhill);
    addPose(id + "-walk", offset(center, downhill, radii[1] + 10), 1.8, center, 1);
    addPose(id + "-side", offset(center, contour, radii[0] * 0.9), 5, center);
    addPose(id + "-air", offset(offset(center, downhill, 110), contour, 50), 45, center);
  }

  const gullies = landforms.filter(form => form.kind === "gully").map(gullyPath)
    .filter(path => path.length > 0).sort((a, b) => b.score - a.score).slice(0, 2);
  for (const [index, path] of gullies.entries()) {
    const id = `gully-${index + 1}`;
    const last = path.segments.at(-1);
    const middle = pointAlong(path, 0.5);
    addPose(id + "-walk", offset(last.to, last.direction, 12), 1.8, pointAlong(path, 0.4).at, 1);
    const air = offset(offset(middle.at, perpendicular(middle.direction), 55), middle.direction, 25);
    addPose(id + "-air", air, 35, middle.at);
  }
  return poses;
}

function buildBareTerrain(project, name, world) {
  const source = randomWorldBrief({ ...world, id: name, name });
  const { brief, issues } = normalizeWorldBrief(source.brief);
  assert.ok(brief && issues.length === 0, issues.join("; "));
  const { profile } = normalizeRegionProfile(project.readData(brief.regionProfile, RegionProfileAssetType, "region profile"));
  const { cover } = normalizeGroundCover(project.readData(brief.cover.file, GroundCoverAssetType, "ground cover"));
  assert.ok(profile && cover, "Expected the baseline region profile and meadow cover");
  const geologyProfile = brief.geology
    ? normalizeGeologyProfile(project.readData(brief.geology.profile, GeologyProfileAssetType, "geology profile"))
    : undefined;
  return buildWorldFromBrief({ brief, profile, cover, geologyProfile, assetIdForFile: file => project.assetIdOf(file) });
}

async function prepareScenes(project) {
  const prepared = [];
  for (const { name, world, geology: selection } of scenes) {
    const builds = {};
    const levels = {};
    for (const variant of variants) {
      const isGeology = variant === "geology";
      const level = `content/levels/${name}${isGeology ? "Geology" : "Neutral"}Bare`;
      const start = performance.now();
      const build = buildBareTerrain(project, name, isGeology ? { ...world, geology: selection } : world);
      const generationMs = performance.now() - start;
      await writeBareLevel(project, level, build);
      builds[variant] = build;
      levels[variant] = { level, generationMs, fingerprint: tileFingerprint(build) };
    }
    const landforms = builds.geology.def.geology?.landforms ?? [];
    assert.ok(landforms.length, `${name} did not generate any geology landforms`);
    const poses = landformPoses(baselinePoses[name][0], builds.neutral, builds.geology);
    prepared.push({ name, world: { ...world, geology: selection }, levels, landforms, poses });
    console.log(`${name} poses: ${poses.map(pose => pose.id).join(", ")}`);
  }
  return prepared;
}

async function setCaptureEnvironment(page) {
  const settings = { hour: 16, season: "summer", weather: "clear", snowCoverage: 0, wetness: 0 };
  const state = await page.evaluate(({ type, settings }) => {
    const dev = window.__forgeDev;
    if (!dev.environmentState()) {
      // The generated greybox look has a sun and sky but no environment controller.
      dev.spawn([{
        id: "act_ffffffffffffffffffffffffffffffa7",
        spatiallyLoaded: false,
        components: { environment: { type, hour: settings.hour } },
      }]);
    }
    dev.setHour(settings.hour);
    dev.setSeason(settings.season);
    dev.setWeather(settings.weather);
    dev.setSurface({ snowCoverage: settings.snowCoverage, wetness: settings.wetness });
    const current = dev.environmentState();
    return current && { hour: current.hour, season: current.season, weather: current.weather.preset,
      snowCoverage: current.surface.snowCoverage, wetness: current.surface.wetness };
  }, { type: WORLD_ENVIRONMENT_TAG, settings });
  assert.deepEqual(state, settings);
}

async function writeComparison(page, path, neutral, geology) {
  const encoded = await page.evaluate(async sources => {
    const images = await Promise.all(sources.map(async source => {
      const img = new Image();
      img.src = "data:image/png;base64," + source;
      await img.decode();
      return img;
    }));
    const canvas = document.createElement("canvas");
    const width = 960, height = 540;
    canvas.width = 2 * width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.font = "bold 20px sans-serif";
    for (const [index, label] of ["Neutral", "Geology"].entries()) {
      const x = index * width;
      ctx.drawImage(images[index], x, 0, width, height);
      ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
      ctx.fillRect(x + 12, 12, ctx.measureText(label).width + 20, 34);
      ctx.fillStyle = "white";
      ctx.fillText(label, x + 22, 36);
    }
    return canvas.toDataURL("image/png").split(",")[1];
  }, [neutral, geology].map(png => png.toString("base64")));
  await writeFile(path, Buffer.from(encoded, "base64"));
}

async function captureScenes(run, prepared) {
  await withCaptureBrowser(run, async (browser, baseURL) => {
    for (const { name, poses, levels } of prepared) {
      for (const variant of variants) {
        const { level } = levels[variant];
        const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
        const errors = watchPageErrors(page);
        try {
          await openSmokeLevel(page, level, poses[0]);
          const canvas = page.locator("canvas[data-forge-ready='1']");
          levels[variant].proof = await requireWebGpu(canvas);
          await setCaptureEnvironment(page);
          assert.equal(await page.evaluate(() => devicePixelRatio), 1);
          for (const pose of poses) {
            await moveAndSettle(page, pose);
            const stem = join(run, `${name}-${pose.id}`);
            const screenshot = await canvas.screenshot({ path: `${stem}-${variant}.png`, timeout: 45000 });
            if (variant === "geology") {
              await writeComparison(page, stem + ".png", await readFile(stem + "-neutral.png"), screenshot);
            }
          }
          assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0", level);
          assert.equal(await page.evaluate(() => window.__forgeDev.streaming().cache?.failed), 0, level);
          assert.deepEqual(errors, [], level);
        } finally {
          await page.close();
        }
      }
    }
  });
}

async function main(args) {
  assert.ok(args.length === 0 || (args.length === 1 && args[0] === "--prepare-only"),
    "Usage: node tests/smoke/tge/landforms.mjs [--prepare-only]");
  const { run, projectRoot } = await prepareStarter("landforms-");
  const project = await openWorldProject(REPO_ROOT, projectRoot);
  const record = { commit: git(["rev-parse", "HEAD"]), scenes: await prepareScenes(project) };
  const manifest = join(run, "landforms.json");
  await writeFile(manifest, JSON.stringify(record, null, 2));
  console.log(run);
  if (args.length === 0) {
    await captureScenes(run, record.scenes);
    await writeFile(manifest, JSON.stringify(record, null, 2));
  }
}

if (import.meta.main) await main(process.argv.slice(2));
