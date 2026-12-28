import { access, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { readdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildAssetIndex, createId, isId, mergeLevelParts, normalizeLevel, normalizeLevelCell, type JsonObject } from "../../src/core/index.ts";
import { WORLD_BUILD_STEPS } from "../../src/engine/worldbuilder/worldBrief.ts";
import { worldGeologySelection, normalizeGeologyProfile } from "../../src/engine/worldbuilder/geologyProfile.ts";
import { naturalLandscape } from "../../src/engine/worldbuilder/briefTerrain.ts";
import { createGeologyPaint } from "../../src/engine/worldbuilder/geologySurface.ts";
import { COVERS, randomWorldBrief } from "../../src/engine/worldbuilder/randomWorld.ts";
import { randomWorldRequest, readRandomWorldChoices } from "../../src/engine/worldbuilder/randomWorldChoices.ts";
import { groundCoverForTerrain, normalizeGroundCover } from "../../src/engine/worldbuilder/groundCover.ts";
import { buildWorldFromBrief } from "../../src/engine/worldbuilder/build/worldBuild.ts";
import { worldLevel } from "../../src/engine/worldbuilder/build/worldLevel.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "../../src/engine/worldbuilder/regionProfileTestFixture.ts";
import { randomWorldPreview } from "../../src/engine/worldbuilder/randomWorldPreview.ts";
import { normalizeWorldBrief } from "../../src/engine/worldbuilder/worldBrief.ts";
import type { GeologyLandform } from "../../src/engine/terrain/terrainGeology.ts";
import { createTerrainSurfaceQuery } from "../../src/engine/terrain/terrainSurface.ts";
import { encodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import { loadWorldTerrain } from "../../src/engine/terrain/terrainLoader.ts";
import { decodeRiverSurfaceFile } from "../../src/engine/terrain/riverSurfaceFile.ts";
import { decodeRoadSurfaceFile } from "../../src/engine/terrain/roadSurfaceFile.ts";
import { TerrainRuntimeStreaming } from "../../src/engine/terrain/terrainRuntimeStreaming.ts";
import { terrainTileLayerWeight, terrainTileWorldSize, type TerrainTileData } from "../../src/engine/terrain/terrainTypes.ts";
import { projectIndexRoots } from "../assets/engineContent.ts";
import { loadEngineRegistry } from "../assets/engineRegistry.ts";
import { scanRoots } from "../assets/scan.ts";
import { createProject } from "../project/create.ts";
import { validateRandomWorldRequest } from "./randomWorldRequest.ts";
import { runRandomWorld, type RandomWorldRunOptions } from "./randomWorldRun.ts";
import { runWorldBrief, type WorldBriefRunResult } from "./worldBriefRun.ts";
import { geologyAnalysisSummary, refuseEngineFixture } from "./worldCli.ts";
import { projectFileRevision } from "./worldWrite.ts";

/** The worldbuilder pack's road recipes, which its profile names (PRI.2). */
const roadRecipes = (): unknown[] => readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
  .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")));

const engineRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
let base: string;
let project: string;

const WORLD: RandomWorldRunOptions["world"] = {
  seed: 5, size: "1km", landform: "plain", mountainHeight: "low",
  settlements: [{ type: "hamlet" }], rivers: 0, lakes: 0, cover: "steppe", densities: {},
};
const run = (out: string, extra: Partial<RandomWorldRunOptions> = {}) =>
  runRandomWorld({ engineRoot, projectRoot: project, out, world: WORLD, ...extra });
/** A random world without its roads, for fixtures that pin the ground and the geology. */
const runBare = async (out: string, world: RandomWorldRunOptions["world"], force = false) => {
  const name = out.slice(out.lastIndexOf("/") + 1);
  const source = randomWorldBrief({ ...world, id: name, name }).brief;
  const brief = `${out}/${name}.worldbrief.json`;
  const result = await runWorldBrief({ engineRoot, projectRoot: project, brief, force, sourceBrief: {
    data: { ...source, roads: { nodes: [], edges: [] } } as JsonObject, id: createId("asset"), base: await projectFileRevision(project, brief),
  } });
  return { ...result, brief };
};
const text = (path: string) => readFile(join(project, path), "utf8");
const exists = (path: string) => access(join(project, path)).then(() => true, () => false);
const hash = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
const fingerprint = ({ build }: Pick<WorldBriefRunResult, "build">) => {
  const tiles = [...build.tileBytes].sort(([a], [b]) => a.localeCompare(b)).map(([key, bytes]) => [key, hash(bytes)]);
  return [hash(JSON.stringify(tiles)), hash(build.globalBytes), hash(JSON.stringify(build.groups)), hash(JSON.stringify(build.foliage))];
};

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "forge-world-"));
  project = join(base, "game");
  await createProject({ engineRoot, target: project, id: "worldgame" });
  const manifestPath = join(project, "forge.project.json");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { contentPacks: string[] };
  manifest.contentPacks.push("worldbuilder");
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

// Only the replay fixtures pin the original studies' rugged geology and seeds, on the generated rocks every machine has.
function study(landform: "hills" | "coast" | "island", version: 1 | 2) {
  const hills = landform === "hills";
  const { terrainVersion, rockFamily, ...world } = randomWorldRequest(readRandomWorldChoices({
    landform, size: "1km", seed: hills ? 91 : 1203, islandForm: "shelteredBay", cover: "meadow",
    settlements: [], forest: hills ? "high" : "medium",
  }));
  return { ...world, geology: worldGeologySelection("rugged", "granite"),
    ...(hills ? { naturalHills: version } : { naturalShore: version }) };
}

test("a river part belongs to its terrain bake and disappears on a legacy rebuild", async () => {
  const out = "content/levels/RegionalRiver";
  const { rockFamily: _family, ...world } = randomWorldRequest(readRandomWorldChoices({
    landform: "valley", size: "1km", seed: 37687, cover: "meadow", rivers: 1, lakes: 0, settlements: [],
  }));
  const first = await runBare(out, world);
  const stem = out + "/terrain/terrain";
  const part = stem + ".rivers.bin";
  const file = decodeRiverSurfaceFile(await readFile(join(project, part)), first.build.def);
  expect(first.build.def.regionalRivers).toBe(1);
  expect(file.globalRevision).toBe(await projectFileRevision(project, stem + ".global.bin"));
  expect(file.tileRevisions["0_0"]).toBe(await projectFileRevision(project, stem + ".tiles/0_0.tile.bin"));
  // The grass pattern and the soil's broken edge come with the new beds and stay off an older brief.
  const patterned = (run: Pick<WorldBriefRunResult, "build">) => run.build.def.layers.filter(({ id, turf, transition }) => turf || (id === "dirt" && transition)).map(({ id }) => id);
  expect(patterned(first)).toEqual(["meadow", "dirt", "meadow-islands"]);
  const doc = JSON.parse(await text(first.brief));
  delete doc.data.riverBeds;
  await writeFile(join(project, first.brief), JSON.stringify(doc));
  const legacy = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
  expect(legacy.build.riverGround).toBeUndefined();
  expect(legacy.build.def.regionalRivers).toBeUndefined();
  expect(patterned(legacy)).toEqual([]);
  expect(await exists(part)).toBe(false);
}, 120_000);

test("a new regional road world persists its exact tile source and replays it from the brief", async () => {
  const { rockFamily: _family, ...world } = randomWorldRequest(readRandomWorldChoices({ landform: "plain", size: "1km", seed: 5, cover: "steppe", settlements: ["hamlet"] }));
  const first = await run("content/levels/RegionalRoad", { world });
  const part = `${first.folder}/terrain/terrain.roads.bin`;
  const bytes = await readFile(join(project, part));
  expect(JSON.parse(await text(first.brief)).data.regionalRoads).toBe(1);
  expect(first.build.def.regionalRoads).toBe(1);
  expect(first.build.def.layers.find(layer => layer.id === first.build.roadGround?.layer)?.weather?.wetPhysicalMaterial).toBe("mud");
  const file = decodeRoadSurfaceFile(bytes, first.build.def);
  expect(file.ground.changes.length).toBeGreaterThan(0);
  expect(file.tileRevisions["0_0"]).toBe(await projectFileRevision(project, `${first.folder}/terrain/terrain.tiles/0_0.tile.bin`));
  const replay = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
  expect(fingerprint(replay)).toEqual(fingerprint(first));
  expect(replay.build.def.layers).toEqual(first.build.def.layers);
  expect(await readFile(join(project, part))).toEqual(bytes);
}, 120_000);

test("Natural Hills 91 reproduces the reviewed terrain, formations and vegetation through the saved brief", async () => {
  const out = "content/levels/Hills";
  const world = study("hills", 1);
  expect(() => validateRandomWorldRequest({ out, world: { ...world, lakes: 1 } })).toThrow(/naturalHills/);
  expect(() => validateRandomWorldRequest({ out, world: { ...world, naturalHills: 3 } })).toThrow(/naturalHills/);
  const first = await run(out, { world: validateRandomWorldRequest({ out, world }).world });
  expect(JSON.parse(await text(first.brief)).data.naturalHills).toBe(1);
  const replay = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
  expect(fingerprint(replay)).toEqual(fingerprint(first));
  expect(fingerprint(first)).toEqual([
    "e26701b7eff5f9d2994bbbad770653b08420429deae35f98a2933f2d66c6b6e2",
    "da4156105e303de4493f4c8590ee58211942fd5e708e171528b2ae53c00134ce",
    "8973c48dbe3aa1c0473695e144fd483eae04b32b9a4ac88c238f8bafdbac0ab6",
    "835dce111f5cd5b89732467b34a8ba5fcd86551b7b201624e4d7837a46a6e5cf",
  ]);
  expect(first.build.def.geology?.formations).toHaveLength(121);
  const layers = new Map(first.build.def.layers.map(layer => [layer.id, layer.material]));
  for (const name of ["meadow", "earth", "rock"]) {
    const path = join(engineRoot, "content/packs/worldbuilder/natural-hills", "lt-" + name + ".material.json");
    const material = JSON.parse(await readFile(path, "utf8"));
    expect(layers.get(name === "earth" ? "dirt" : name)).toBe(material.id);
    expect(material.terrainMetersPerRepeat / material.uvTiling[0]).toBeCloseTo(name === "rock" ? 5.4 : name === "earth" ? 3.3 : 3.8);
  }
  expect(layers.get("meadow-islands")).toBe(layers.get("meadow"));
}, 120_000);

// Hashes from the reviewed E and L projects, independent of the production generator.
test.each([
  { landform: "coast", count: 112, tiles: "5b7cc3fca75580ea96af59801f99f4ac33175b89968c9dd40ea422574d2a5aea",
    formations: "357a9cc40bd11954eb1a359936275f09a99011a5b8833578cd29d9570a197e47" },
  { landform: "island", count: 43, tiles: "60fe699600cad01d8e43691c31273940d3079f055588b98325a4581cedbb3533",
    formations: "16bbdb73acda2a1b348a6e519e009fd6dc8374836fd71ee3b8b403a9295cad45" },
] as const)("Natural shore $landform reproduces the approved terrain and replays its brief", async ({ landform, count, tiles, formations }) => {
  const out = "content/levels/Natural" + landform;
  const world = study(landform, 1);
  expect(() => validateRandomWorldRequest({ out, world: { ...world, naturalShore: 3 } })).toThrow(/naturalShore/);
  const first = await run(out, { world: validateRandomWorldRequest({ out, world }).world });
  const brief = JSON.parse(await text(first.brief)).data;
  expect(brief.naturalShore).toBe(1);
  expect(normalizeWorldBrief({ ...brief, naturalShore: 3 }).brief).toBeNull();
  expect(fingerprint(first)[0]).toBe(tiles);
  expect(first.build.def.geology?.formations).toHaveLength(count);
  expect(hash(JSON.stringify(first.build.def.geology?.formations))).toBe(formations);
  const replay = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
  expect(fingerprint(replay)).toEqual(fingerprint(first));
}, 120_000);

test.each([["coast", 18558], ["island", 12694]] as const)(
  "saved v2 beach %s saves the reviewed population and replays each cell", async (landform, total) => {
    const out = "content/levels/Beach" + landform;
    const world = study(landform, 2);
    const first = await run(out, { world: validateRandomWorldRequest({ out, world }).world });
    expect(JSON.parse(await text(first.brief)).data.naturalShore).toBe(2);
    const index = first.level.painted!.index!;
    expect(JSON.parse(await text(out + "/foliage.json"))).toEqual(index);
    expect(index.level).toBe(first.level.level.id);
    expect(index.types).toHaveLength(16);
    expect(index.cells.flatMap(cell => cell.counts).reduce((sum, v) => sum + v, 0)).toBe(total);
    const { def, tiles } = first.build;
    expect(def.layers.map(l => l.id)).toContainEqual("swash");
    expect(def.layers.map(l => l.id)).toContainEqual("drift");
    expect(def.layers).toHaveLength(8);
    for (const tile of tiles.values()) {
      const next = tiles.get((tile.x + 1) + "_" + tile.z);
      if (!next) continue;
      const border = (t: TerrainTileData, x: number) => def.layers.map((_, layer) =>
        Array.from({ length: t.size }, (_, z) => terrainTileLayerWeight(t, layer, z * t.size + x)));
      expect(border(tile, tile.size - 1)).toEqual(border(next, 0));
    }
    const replay = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
    expect(fingerprint(replay)).toEqual(fingerprint(first));
    const cells = (level: typeof first.level) => [...level.painted!.cells].map(([key, bytes]) => [key, hash(bytes)]);
    expect(cells(replay.level)).toEqual(cells(first.level));
  }, 120_000,
);

test.each(["coast", "island"] as const)("shared terrain builds a sandy %s even at zero geology density", async landform => {
  const out = "content/levels/Shared" + landform;
  const world = randomWorldRequest(readRandomWorldChoices({
    landform, islandForm: "longRidge", seed: 524, size: "1km", cover: "forest",
    geology: false, settlements: [],
  }));
  const first = await run(out, { world: validateRandomWorldRequest({ out, world }).world });
  const brief = JSON.parse(await text(first.brief)).data;
  expect(brief.terrainVersion).toBe(3);
  expect(normalizeWorldBrief({ ...brief, terrainVersion: 4 }).brief).toBeNull();
  const layers = first.build.def.layers;
  expect(layers.length).toBeLessThanOrEqual(8);
  for (const id of ["swash", "drift", "seabed"]) {
    const layer = layers.findIndex(l => l.id === id);
    expect(layer).toBeGreaterThanOrEqual(0);
    expect([...first.build.tiles.values()].some(tile =>
      tile.heights.some((_, i) => terrainTileLayerWeight(tile, layer, i) > 0))).toBe(true);
  }
  expect(first.level.painted!.index!.types.length).toBeGreaterThan(12);
  const replay = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
  expect(fingerprint(replay)).toEqual(fingerprint(first));
  expect(replay.level.painted?.index).toEqual(first.level.painted?.index);
}, 120_000);

describe("TGE.1 surface contract", () => {
  const reference = [
    {
      landform: "coast", seed: 1203, character: "rugged", profile: "granite-v1.geology.json", camera: [-264, 4],
      hashes: ["8e00edb4b87d22b35c34b5600e4e628cac678b1c33b9f8e919955191de031d6c", "7069c30026321dbae7f0a7e449f2fe71985745befccc3df6a891234a24a284ce", "f4ce83fb2b9bbdef21176840b37d7529dee50b5f3043b33e073b05597cb54ac2"],
    },
    {
      landform: "valley", seed: 37687, character: "terraced", profile: "layered-sandstone-v1.geology.json", camera: [132.614, 20.513],
      hashes: ["c63e14655b749421a69874fe44a80d0fee461d17b342419629f54cc37e23de9d", "7d121792d4ec68e52860956d57b362769c7b6f3567942af170c95f748705c99c", "0326fb48ea23ad20dbf409cda3c34530399dafcbe7a6e034f76dc4ada6a16a29"],
    },
  ] as const;

  test.each(reference)("$landform $seed matches TGE.0, then shares TGE.1 candidates and paint with preview", async ({ landform, seed, character, profile, hashes, camera }) => {
    const world: RandomWorldRunOptions["world"] = {
      ...WORLD, landform, seed, mountainHeight: "medium", cover: "meadow", settlements: [],
      ...(landform === "coast" ? { seaSide: "west" as const } : {}),
    };
    const options = { engineRoot, projectRoot: project };
    const name = landform === "coast" ? "Coast" : "Valley";
    const legacy = await runBare(`content/levels/${name}`, world);
    expect(await exists(`${legacy.folder}/terrain/terrain.geology.bin`)).toBe(false);
    const legacyBrief = JSON.parse(await text(legacy.brief)).data;
    expect(normalizeWorldBrief(legacyBrief).brief).not.toHaveProperty("geology");
    const rebuilt = await runWorldBrief({ ...options, brief: legacy.brief, force: true });
    expect(fingerprint(rebuilt)).toEqual([...hashes, "9e5dbb86f62adb0493eb1049309ddf812ef8a52d103fb378f4daec93337ce286"]);

    const geology = {
      character, profile: `engine:content/packs/worldbuilder/profiles/${profile}`, profileVersion: 1, generatorVersion: 1 as const,
    };
    const request = validateRandomWorldRequest({ out: legacy.folder, force: true, world: { ...world, geology } });
    const fromEditor = await runBare(request.out, request.world, request.force);
    const source = normalizeWorldBrief(JSON.parse(await text(fromEditor.brief)).data).brief!;
    const { cover } = normalizeGroundCover(JSON.parse(await readFile(COVERS.meadow.slice(7), "utf8")).data);
    const parameters = normalizeGeologyProfile(JSON.parse(await readFile(geology.profile.slice(7), "utf8")).data);
    const out = `content/levels/${name}-Geology`;

    // Use the CLI comparison build to check that --out preserves a painted source tile.
    let sourceEdit: { path: string; bytes: Uint8Array } | undefined;
    if (landform === "valley") {
      const path = join(project, `${fromEditor.folder}/terrain/terrain.tiles/0_0.tile.bin`);
      const edited = structuredClone(fromEditor.build.tiles.get("0_0")!);
      const pixel = (edited.size + 1) * 4;
      edited.weights[pixel] = edited.weights[pixel] === 255 ? 0 : 255;
      const bytes = encodeTerrainTile(edited, { ...fromEditor.build.def, heightFormat: "f32" });
      await writeFile(path, bytes);
      await expect(runWorldBrief({ ...options, brief: fromEditor.brief })).rejects.toThrow(/editor changes/);
      sourceEdit = { path, bytes };
    }
    const fromCli = await runWorldBrief({ ...options, brief: fromEditor.brief, out });
    if (sourceEdit) expect(await readFile(sourceEdit.path)).toEqual(Buffer.from(sourceEdit.bytes));

    const preview = randomWorldPreview({ id: "preview", name: "Preview", ...request.world }, cover!, 40, parameters);
    expect(preview.geology).toEqual(fromCli.build.def.geology);
    expect(preview.geology!.candidates.length).toBeGreaterThan(20);
    const cliFingerprint = fingerprint(fromCli);
    expect(fingerprint(fromEditor)).toEqual(cliFingerprint);
    expect(cliFingerprint[0]).not.toBe(hashes[0]);

    const { def, tiles, ground, groups } = fromCli.build;
    const baked = createTerrainSurfaceQuery("terrain", def, { tile: (x, z) => tiles.get(`${x}_${z}`) });
    const beforeBake = createGeologyPaint(source, ground, groundCoverForTerrain(cover!, !!ground.ocean), preview.geology!);
    for (const { center: [x, z] } of preview.geology!.candidates) {
      expect(baked("terrain", x, z)).toMatchObject({ status: "ready", weights: beforeBake.weightsAt(x, z), excludesPlacement: true });
    }
    for (const { position: [x, , z] } of groups.flatMap((group) => group.placements)) {
      expect(baked("terrain", x, z)).toMatchObject({ status: "ready", excludesPlacement: false });
    }
    const legacyPlacements = rebuilt.build.groups.flatMap((group) => group.placements);
    const allowed = legacyPlacements.filter(({ position: [x, , z] }) => {
      const sample = baked("terrain", x, z);
      return sample.status === "ready" && !sample.excludesPlacement;
    });
    expect(groups.flatMap((group) => group.placements)).toEqual(allowed);
    if (landform === "valley") expect(allowed.length).toBeLessThan(legacyPlacements.length);

    const terrainPath = `${out}/terrain/terrain.terrain.json`;
    const opened = await loadWorldTerrain(terrainPath, JSON.parse(await text(terrainPath)).data, (path) => readFile(join(project, path)), true);
    const streaming = new TerrainRuntimeStreaming(opened, { id: "terrain", name, collision: false }, {
      fetch: async (key) => tiles.get(key)!, clock: () => 0, warn: (message) => { throw new Error(message); },
      changed: () => {}, addColliders: () => {}, removeColliders: () => {},
    }, 0);
    const tileSize = terrainTileWorldSize(def);
    const seam = def.origin[0] + Math.round((camera[0] - def.origin[0]) / tileSize) * tileSize;
    const getSeam = () => [-0.001, 0, 0.001].map((offset) => streaming.surfaceAt("terrain", seam + offset, camera[1]));
    const baselineSamples = [-0.001, 0, 0.001].map((offset) => baked("terrain", seam + offset, camera[1]));
    for (const sample of baselineSamples) expect(sample.status).toBe("ready");
    const tick = async (position: readonly [number, number]) => {
      for (let frame = 0; frame < 20; frame += 1) {
        streaming.update([{ position }]);
        await Promise.resolve();
      }
    };
    try {
      expect(getSeam().map(({ status }) => status)).toEqual(["unloaded", "unloaded", "unloaded"]);
      expect(streaming.surfaceAt("terrain", def.origin[0] - 1, camera[1])).toEqual({ status: "outside" });
      await tick(camera);
      expect(getSeam()).toEqual(baselineSamples);
      await tick([camera[0] + 60, camera[1]]);
      expect(getSeam()).toEqual(baselineSamples);
      await tick([camera[0] < 0 ? 500 : -500, 500]);
      expect(getSeam().map(({ status }) => status)).toEqual(["unloaded", "unloaded", "unloaded"]);
      await tick(camera);
      expect(getSeam()).toEqual(baselineSamples);
    } finally {
      streaming.dispose();
    }
  }, 60_000); // Four 1 km builds with project scans and writes under the parallel suite.
});

test.each([
  ["coast", 1203, "rugged", "granite",
    "7751f049a2cf72c86a6853f86460bcdde1ee6ec7a22c253cb599bda0580ad851", "307056593b8e910b5308b33bb3220cbaa92f96e074bc7045279ca8830e53acc5"],
  ["valley", 37687, "terraced", "sandstone",
    "dd975f3bb77c1d5d25a18ca206f13d39eaf4bd7de4df47b3d307a11a9da66eed", "8054f45d98f54877cc1e5f6b94cdf69a2ec3ac206f15c6cea465158ec7ed04c5"],
] as const)("frozen v2 %s %i keeps its tile and global bytes", async (landform, seed, character, profileName, tileHash, globalHash) => {
  const geology = worldGeologySelection(character, profileName, undefined, 2);
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    ...WORLD, id: landform, name: landform, landform, seed, mountainHeight: "medium", cover: "meadow", settlements: [],
    ...(landform === "coast" ? { seaSide: "west" } : {}), geology,
  }).brief);
  expect(issues).toEqual([]);
  const data = async (label: string) => JSON.parse(await readFile(label.slice(7), "utf8")).data;
  const [cover, profile, geologyProfile] = await Promise.all([
    data(brief!.cover!.file).then((value) => normalizeGroundCover(value).cover),
    data(brief!.regionProfile!).then((value) => resolvedRegionProfile(value, roadRecipes())),
    data(geology.profile).then(normalizeGeologyProfile),
  ]);
  const build = buildWorldFromBrief({ brief: naturalLandscape(brief!), cover, profile, geologyProfile, assetIdForFile: () => null });
  expect(fingerprint({ build }).slice(0, 2)).toEqual([tileHash, globalHash]);
}, 20_000);

test("Coast v3 keeps its terrain, placement and recipe bytes", async () => {
  const geology = worldGeologySelection("rugged", "granite", undefined, 3);
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    id: "Coast", name: "Coast", size: "1km", landform: "coast", seed: 1203, mountainHeight: "medium", seaSide: "west",
    cover: "meadow", settlements: [], rivers: 0, lakes: 0, geology,
  }).brief);
  expect(issues).toEqual([]);
  const data = async (label: string) => JSON.parse(await readFile(label.slice(7), "utf8")).data;
  const [cover, profile, geologyProfile] = await Promise.all([
    data(brief!.cover!.file).then((value) => normalizeGroundCover(value).cover),
    data(brief!.regionProfile!).then((value) => resolvedRegionProfile(value, roadRecipes())),
    data(geology.profile).then(normalizeGeologyProfile),
  ]);
  const build = buildWorldFromBrief({ brief: naturalLandscape(brief!), cover, profile, geologyProfile, assetIdForFile: () => null });
  const terrain = createHash("sha256");
  for (const bytes of build.tileBytes.values()) terrain.update(bytes);
  expect(terrain.digest("hex")).toBe("fff90f91a4470404402e1501bfaab1e5fc4b07ea9c66fb56d85832ff42a18c09");
  expect(hash(build.globalBytes)).toBe("ce174796fdf473fcc241dcda443b3e13d637d43d1d4b01e31881475a5e40b7a9");
  // The terrain definition includes the Yüzey.4a road, earth, forest floor and meadow material IDs, the road
  // structures' kit (PRI.10) and the cover layers' physical and wet physical materials.
  expect(hash(JSON.stringify([build.def, build.groups, build.recipe]))).toBe("272a74b3785955c63ff9f3b67723123a43aa28623e25514d5e14a4f140cfca67");
  expect(build.def.geology).not.toHaveProperty("formations");
}, 20_000);

test("a v4 level with formations and talus passes strict save normalization", async () => {
  const geology = worldGeologySelection("rugged", "granite", undefined, 4);
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
    ...WORLD, id: "Coast", name: "Coast", landform: "coast", seed: 1203, mountainHeight: "medium", seaSide: "west",
    cover: "meadow", settlements: [], geology,
  }).brief);
  expect(issues).toEqual([]);
  const data = async (label: string) => JSON.parse(await readFile(label.slice(7), "utf8")).data;
  const [cover, geologyProfile, registry] = await Promise.all([
    data(brief!.cover!.file).then((value) => normalizeGroundCover(value).cover),
    data(geology.profile).then(normalizeGeologyProfile),
    loadEngineRegistry(engineRoot),
  ]);
  const build = buildWorldFromBrief({ brief: brief!, cover, profile: null, geologyProfile, assetIdForFile: () => null,
    generated: (recipe) => ({ recipe, name: recipe, state: "built", approval: null, placements: [recipe], foliageTypes: [], youngFoliageTypes: [] }),
  });
  const { level } = worldLevel(build, { levelId: "lvl_0123456789abcdef0123456789abcdef", terrainId: brief!.terrain.id });
  const { resolveClass } = buildAssetIndex([], { strict: true, registry });
  const normalized = normalizeLevel(level, { strict: true, registry, resolveClass });
  expect(normalized.issues).toEqual([]);
  expect(normalized.ok).toBe(true);
  const roles = normalized.value!.actors.flatMap((actor) => actor.class === null ? [actor.components.role] : []);
  expect(roles).toContainEqual(expect.objectContaining({ role: "geology.cliff", stage: expect.stringMatching(/^cliff-\d+$/) }));
  for (const [kind, label] of [["shelf", "Shelf"], ["ledge", "Ledge"]] as const) {
    expect(roles).toContainEqual(expect.objectContaining({ role: `geology.${kind}`, stage: expect.stringMatching(new RegExp(`^${kind}-\\d+$`)) }));
    expect(normalized.value!.actors.some((actor) => actor.folder?.startsWith(`World/Geology/${label} `))).toBe(true);
  }
  expect(roles).toContainEqual(expect.objectContaining({ role: "geology.talus", stage: expect.stringMatching(/^(cliff|outcrop|shelf|ledge)-\d+$/) }));
}, 20_000);

test("published Coast references keep their pre-v5 tile and global bytes", () => {
  const references = [
    [undefined, "a234ef285af9176d5a9c038ef87f2ab548c78f65ac110e591ddfa469c9cba594"],
    [worldGeologySelection("rugged", "granite", undefined, 4), "3dfca5dcbef9d25011f404f3dc27efae2af8f59403ae59a68b34625c6faf1e54"],
  ] as const;
  for (const [geology, expected] of references) {
    const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
      ...WORLD, id: "Coast", name: "Coast", landform: "coast", seed: 1203, mountainHeight: "medium", seaSide: "west",
      cover: "meadow", settlements: [], ...(geology ? { geology } : {}),
    }).brief);
    expect(issues).toEqual([]);
    const data = (label: string) => JSON.parse(readFileSync(label.slice(7), "utf8")).data;
    const build = buildWorldFromBrief({
      brief: naturalLandscape(brief!), cover: normalizeGroundCover(data(brief!.cover!.file)).cover,
      profile: resolvedRegionProfile(data(brief!.regionProfile!), roadRecipes()), assetIdForFile: () => null,
      ...(geology ? { geologyProfile: normalizeGeologyProfile(data(geology.profile)) } : {}),
      generated: (recipe) => ({ recipe, name: recipe, state: "built", approval: null, placements: [recipe], foliageTypes: [recipe], youngFoliageTypes: [] }),
    });
    expect(build.def.geology?.coast).toBeUndefined();
    const bytes = createHash("sha256");
    for (const tile of build.tileBytes.values()) bytes.update(tile);
    expect(bytes.update(build.globalBytes).digest("hex")).toBe(expected);
  }
}, 20_000);

function inLandform(form: GeologyLandform, x: number, z: number): boolean {
  if (form.kind === "bench") {
    const dx = x - form.center[0], dz = z - form.center[1];
    const c = Math.cos(form.downhill), s = Math.sin(form.downhill);
    return ((c * dx + s * dz) / form.radii[1]) ** 2 + ((c * dz - s * dx) / form.radii[0]) ** 2 < 1;
  }
  for (let i = 1; i < form.points.length; i += 1) {
    const a = form.points[i - 1]!, b = form.points[i]!;
    const dx = b.at[0] - a.at[0], dz = b.at[1] - a.at[1];
    const ux = x - a.at[0], uz = z - a.at[1];
    const t = Math.max(0, Math.min(1, (ux * dx + uz * dz) / (dx * dx + dz * dz)));
    const distance = Math.hypot(ux - dx * t, uz - dz * t);
    if (distance < Math.max(a.halfWidth, b.halfWidth) + 16) return true;
  }
  return false;
}

test("TGE.3 preview and builds share deterministic landforms and tile edges", async () => {
  const world: RandomWorldRunOptions["world"] = {
    ...WORLD, landform: "valley", seed: 37687, mountainHeight: "medium", cover: "meadow", settlements: [],
  };
  const geology = worldGeologySelection("terraced", "sandstone", undefined, 3);
  const selection = { ...world, geology };
  const [{ cover }, profile] = await Promise.all([
    readFile(COVERS.meadow.slice(7), "utf8").then((json) => normalizeGroundCover(JSON.parse(json).data)),
    readFile(geology.profile.slice(7), "utf8").then((json) => normalizeGeologyProfile(JSON.parse(json).data)),
  ]);
  const preview = randomWorldPreview({ id: "preview", name: "Preview", ...selection }, cover!, 40, profile);
  const first = await runBare("content/levels/MesoValley", selection);
  const repeat = await runWorldBrief({ engineRoot, projectRoot: project, brief: first.brief, force: true });
  const neutral = await runBare("content/levels/MesoNeutral", world);
  const { def, tiles, tileBytes } = first.build;
  expect(preview.geology).toEqual(def.geology);
  const forms = def.geology!.landforms!;
  expect(forms.map(({ kind }) => kind)).toEqual(expect.arrayContaining(["bench", "gully"]));

  const equalVertex = (a: TerrainTileData, i: number, b: TerrainTileData, j: number): boolean =>
    a.heights[i] === b.heights[j] && def.layers.every((_, layer) => terrainTileLayerWeight(a, layer, i) === terrainTileLayerWeight(b, layer, j));
  let changed = 0, unchanged = 0;
  for (const [key, tile] of tiles) {
    expect(Buffer.compare(tileBytes.get(key)!, repeat.build.tileBytes.get(key)!)).toBe(0);
    const { x, z, size, heights } = tile;
    const east = tiles.get(`${x + 1}_${z}`), south = tiles.get(`${x}_${z + 1}`);
    const original = neutral.build.tiles.get(key)!.heights;
    for (let j = 0; j < size; j += 1) {
      if (east && !equalVertex(tile, j * size + size - 1, east, j * size)) throw new Error(`east edge mismatch at ${key}`);
      if (south && !equalVertex(tile, (size - 1) * size + j, south, j)) throw new Error(`south edge mismatch at ${key}`);
      for (let i = 0; i < size; i += 1) {
        if (heights[j * size + i] === original[j * size + i]) {
          unchanged += 1;
          continue;
        }
        const wx = def.origin[0] + (x * def.tileQuads + i) * def.spacing;
        const wz = def.origin[2] + (z * def.tileQuads + j) * def.spacing;
        if (!forms.some((form) => inLandform(form, wx, wz))) throw new Error(`height changed outside landforms at ${wx}, ${wz}`);
        changed += 1;
      }
    }
  }
  expect(changed).toBeGreaterThan(0);
  expect(unchanged).toBeGreaterThan(changed);
}, 60_000);

describe("world:random", () => {
  test("writes a level folder the project's asset index reads without an issue", async () => {
    const steps: string[] = [];
    const result = await run("content/levels/plain", { onProgress: (step) => steps.push(step) });
    expect(steps).toEqual([...WORLD_BUILD_STEPS]);
    expect(result.folder).toBe("content/levels/plain");
    expect(result.build.warnings.filter((warning) => warning.startsWith("model rows"))).toEqual([]);
    expect(result.build.foliage.length).toBeGreaterThan(0);
    expect(result.brief).toBe("content/levels/plain/plain.worldbrief.json");
    const names = (await readdir(join(project, "content/levels/plain"))).sort();
    expect(names).toEqual(["cells", "cells.json", "level.json", "plain.worldbrief.json", "plain.worldrecipe.json", "terrain"]);
    expect(await exists("content/levels/plain/terrain/terrain.global.bin")).toBe(true);
    expect((await readdir(join(project, "content/levels/plain/terrain/terrain.tiles"))).length).toBe(result.build.tileBytes.size);

    const registry = await loadEngineRegistry(engineRoot);
    const manifest = JSON.parse(await text("forge.project.json")) as { contentRoots: string[]; contentPacks: string[] };
    const scan = await scanRoots(projectIndexRoots(engineRoot, project, manifest));
    const index = buildAssetIndex(scan.files, { strict: true, registry });
    expect(index.issues).toEqual([]);
    const types = [...index.entries.values()].filter((entry) => entry.path.startsWith("levels/plain/")).map((entry) => entry.type).sort();
    expect(types).toEqual(["forge.level", "forge.terrain", "forge.worldBrief", "forge.worldRecipe"]);
    expect(index.levels.get(result.levelId)?.cells.length).toBeGreaterThan(0);

    // The level reads back whole: every actor of the build, the terrain and the greybox look (sky, Sky Light, sun) in the persistent layer.
    const options = { strict: true, registry, resolveClass: index.resolveClass };
    const persistent = normalizeLevel(JSON.parse(await text("content/levels/plain/level.json")), options).value!;
    const cells = await Promise.all(index.levels.get(result.levelId)!.cells.map(async (key) =>
      normalizeLevelCell(JSON.parse(await text(`content/levels/plain/cells/${key}.json`)), options).value!));
    const merged = mergeLevelParts(persistent, cells, options);
    expect(merged.ok).toBe(true);
    expect(merged.ok && merged.value.level.actors.length).toBe(result.level.level.actors.length);
    expect(persistent.actors.map((actor) => actor.name)).toEqual([
      result.build.def.name, "Sky Atmosphere", "Sky Light", "Exponential Height Fog", "Cloud Layer", "World Environment", "Post Process", "Sun",
    ]);
    const recipe = JSON.parse(await text("content/levels/plain/plain.worldrecipe.json")) as { data: { generatedBy: unknown } };
    expect(recipe.data.generatedBy).toEqual({ placements: {}, splines: {} });
  });

  test("an existing level is replaced only with force; the rebuild keeps its ids and bytes", async () => {
    const first = await run("content/levels/again");
    const level = await text("content/levels/again/level.json");
    const brief = await text("content/levels/again/again.worldbrief.json");
    await expect(run("content/levels/again")).rejects.toThrow(/again\.worldbrief\.json exists; rerun with --force/);
    const second = await run("content/levels/again", { force: true });
    expect(second.levelId).toBe(first.levelId);
    expect(await text("content/levels/again/level.json")).toBe(level);
    expect(await text("content/levels/again/again.worldbrief.json")).toBe(brief);

    // Foliage painted on the old terrain and the old actors' HLOD proxies go with it; a file that is not the build's stays.
    await mkdir(join(project, "content/levels/again/foliage"), { recursive: true });
    await writeFile(join(project, "content/levels/again/foliage/0_0.bin"), "x");
    await mkdir(join(project, "content/levels/again/hlod"), { recursive: true });
    await writeFile(join(project, "content/levels/again/hlod/0_0.glb"), "x");
    await writeFile(join(project, "content/levels/again/notes.txt"), "mine");
    // Fewer cells after a smaller world: the stale cell files go, the index follows.
    await run("content/levels/again", { force: true, world: { ...WORLD, settlements: [] } });
    expect(await exists("content/levels/again/foliage/0_0.bin")).toBe(false);
    expect(await exists("content/levels/again/hlod/0_0.glb")).toBe(false);
    expect(await exists("content/levels/again/notes.txt")).toBe(true);
    await rm(join(project, "content/levels/again/notes.txt"));
    const index = JSON.parse(await text("content/levels/again/cells.json")) as { cells: Record<string, string> };
    expect((await readdir(join(project, "content/levels/again/cells"))).map((name) => name.slice(0, -5)).sort())
      .toEqual(Object.keys(index.cells).sort());
  });

  test("built into a level made by hand, its settings and environment stay and its objects go", async () => {
    const id = (n: number) => `act_${String(n).padStart(32, "0")}`;
    const at = { p: [1, 2, 3], r: [0, 0, 0, 1], s: [1, 1, 1] };
    const actor = (n: number, name: string, components: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
      ({ id: id(n), name, class: null, parent: null, spatiallyLoaded: false, transform: at, components, ...extra });
    const shape = { shape: { type: "forge.shape@2", parent: null, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, primitive: "cube" } };
    const sun = { light: { type: "forge.directionalLight@1", parent: null, local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }, intensity: 9 } };
    const levelId = `lvl_${"7".repeat(32)}`;
    await mkdir(join(project, "content/levels/mine/cells"), { recursive: true });
    await writeFile(join(project, "content/levels/mine/level.json"), JSON.stringify({
      schema: "forge.level/1", id: levelId, settings: { cellSize: 64, viewDistance: 1234 },
      actors: [
        actor(1, "My World", { env: { type: "forge.worldEnvironment@2" } }), actor(2, "Lights", {}), actor(3, "Cube", shape),
        actor(4, "My Fog", { fog: { type: "forge.heightFog@1" } }, { parent: id(2) }),
      ],
    }));
    // A sun left spatially loaded stands in a cell.
    await writeFile(join(project, "content/levels/mine/cells/0_0.json"), JSON.stringify({
      schema: "forge.levelCell/1", level: levelId, cell: "0_0", actors: [actor(5, "My Sun", sun, { spatiallyLoaded: true }), actor(6, "Crate", shape, { spatiallyLoaded: true })],
    }));
    const { levelId: built, level } = await run("content/levels/mine", { force: true });
    expect(built).toBe(levelId);
    expect(level.level.settings).toMatchObject({ cellSize: 64, viewDistance: 1234 });
    expect(level.level.actors.filter((one) => /^act_0{20}/.test(one.id)).map((one) => one.name)).toEqual(["My World", "Lights", "My Fog", "My Sun"]);
    // It has a sun of its own: no greybox look.
    expect(level.level.actors.some((one) => one.name === "Sky Atmosphere" || one.name === "Sun")).toBe(false);
    const fog = level.level.actors.find((one) => one.name === "My Fog")!;
    expect(fog.parent).toBe(id(2));
    expect(level.level.actors.filter((one) => one.folder?.startsWith("World/")).length).toBe(level.counts.placements);
  });

  test("a failed build restores the brief it replaced and removes a new one", async () => {
    await mkdir(join(project, "content/levels/broken"), { recursive: true });
    await writeFile(join(project, "content/levels/broken/level.json"), "not json");
    await writeFile(join(project, "content/levels/broken/broken.worldbrief.json"), "previous brief");
    await expect(run("content/levels/broken", { force: true })).rejects.toThrow(/not JSON/);
    expect(await text("content/levels/broken/broken.worldbrief.json")).toBe("previous brief");
    await rm(join(project, "content/levels/broken/broken.worldbrief.json"));
    await expect(run("content/levels/broken", { force: true })).rejects.toThrow(/not JSON/);
    expect(await exists("content/levels/broken/broken.worldbrief.json")).toBe(false);
    await rm(join(project, "content/levels/broken"), { recursive: true });
  });

  test("a project without the worldbuilder pack is told to pick it; a level folder must be inside a content root", async () => {
    const manifestPath = join(project, "forge.project.json");
    const manifest = await readFile(manifestPath, "utf8");
    await writeFile(manifestPath, manifest.replace(', "worldbuilder"', "").replace(',\n    "worldbuilder"', ""));
    try {
      await expect(run("content/levels/nopack")).rejects.toThrow(/add "worldbuilder" to contentPacks/);
      expect(await exists("content/levels/nopack/nopack.worldbrief.json")).toBe(false);
    } finally {
      await writeFile(manifestPath, manifest);
    }
    await expect(run("src/levels/outside")).rejects.toThrow(/Not under a writable root/);
    await expect(run("../elsewhere")).rejects.toThrow(/inside the project/);
  });

  test("the engine's samples and fixtures are not World Builder targets", () => {
    expect(() => refuseEngineFixture(engineRoot, join(engineRoot, "samples/starter"))).toThrow(/read-only/);
    expect(() => refuseEngineFixture(engineRoot, join(engineRoot, "tests/fixtures/projects/x"))).toThrow(/read-only/);
    expect(() => refuseEngineFixture(engineRoot, project)).not.toThrow();
  });
});

// Forge WebGL's request checks (tests/engine/randomWorldRequest.test.ts) with the
// level folder rule of the new format in place of `assets/…/<Name>.level.json`.
describe("random world request", () => {
  const VALID = {
    out: "content/levels/My World",
    world: {
      seed: 48213, size: "2km", landform: "valley", mountainHeight: "high",
      settlements: [{ type: "village" }, { type: "town" }], rivers: 2, lakes: 1,
      cover: "alpine", densities: { forest: "low", rocks: "high" },
    },
  };
  const refuses = (change: (body: Record<string, any>) => void, pattern: RegExp): void => {
    const body = structuredClone(VALID) as Record<string, any>;
    change(body);
    expect(() => validateRandomWorldRequest(body)).toThrow(pattern);
  };

  test("per-settlement layout requests survive the request validator", () => {
    const settlements = [{ type: "village", layout: "contourFollow" }, { type: "town", layout: "grid" }];
    const request = validateRandomWorldRequest({ ...VALID, world: { ...VALID.world, landform: "mountains", settlements } });
    expect(request.world.settlements).toEqual(settlements);
    refuses(body => { body.world.settlements[0].layout = "unknown"; }, /settlements\[0\]\.layout/);
  });

  test("Coast and island budgets and the river-mouth limit reject before writing", () => {
    const coast = { ...VALID, world: { ...VALID.world, landform: "coast", size: "1km", seaSide: "east", rivers: 1 } };
    expect(() => validateRandomWorldRequest({ ...coast, world: { ...coast.world, rivers: 2 } })).toThrow(/world\.rivers/);
    expect(validateRandomWorldRequest(coast).world.seaSide).toBe("east");
    expect(() => validateRandomWorldRequest({ ...coast, world: { ...coast.world, seaSide: "up" } })).toThrow(/seaSide/);
    expect(() => validateRandomWorldRequest({ ...coast, world: { ...coast.world, size: "4km" } })).toThrow(/Ocean terrain budget/);
    const island = { ...VALID, world: { ...VALID.world, landform: "island", size: "1km", rivers: 0 } };
    expect(validateRandomWorldRequest(island).world.landform).toBe("island");
    expect(validateRandomWorldRequest(island).world.islandForm).toBeUndefined();
    for (const islandForm of ["broadBody", "longRidge", "twoRegions", "triangular", "shelteredBay"]) {
      const world = { ...island.world, islandForm, size: "4km" };
      expect(validateRandomWorldRequest({ ...island, world }).world).toMatchObject({ islandForm, size: "4km" });
    }
    expect(() => validateRandomWorldRequest({ ...island, world: { ...island.world, islandForm: "unknown" } })).toThrow(/islandForm/);
    expect(() => validateRandomWorldRequest({ ...island, world: { ...island.world, size: "8km" } })).toThrow(/Ocean terrain budget/);
    expect(() => validateRandomWorldRequest({ ...island, world: { ...island.world, rivers: 1 } })).toThrow(/river-mouth/);
  });

  test("the window's choices pass unchanged", () => {
    const request = validateRandomWorldRequest(VALID);
    expect(request.out).toBe(VALID.out);
    expect(request.force).toBe(false);
    expect(request.world).toEqual(VALID.world);
    expect(validateRandomWorldRequest({ ...VALID, force: true }).force).toBe(true);
    expect(validateRandomWorldRequest({ ...VALID, out: "content\\levels\\A" }).out).toBe("content/levels/A");
    const bare = validateRandomWorldRequest({ ...VALID, world: { ...VALID.world, rivers: undefined, lakes: undefined, densities: undefined } });
    expect(bare.world.rivers).toBe(0);
    expect(bare.world.densities).toEqual({});
  });

  test("v5 Coast choices save the same brief through the window and CLI request", async () => {
    const choices = readRandomWorldChoices({
      landform: "coast", size: "1km", seed: 1203, geology: true, geologyDensity: 0.35,
    });
    const editorWorld = randomWorldRequest(choices);
    const geology = worldGeologySelection("auto", "granite", 0.35, 5);
    expect(editorWorld.geology).toEqual(geology);
    expect(randomWorldRequest({ ...choices, geologyDensity: 0 }).geology?.density).toBe(0);
    expect(randomWorldRequest(readRandomWorldChoices({ ...choices, geologyDensity: 2 })).geology?.density).toBeUndefined();
    const out = "content/levels/Rocky Coast";
    const request = validateRandomWorldRequest({ out, world: { ...editorWorld, geology } });
    const saved = await run(request.out, { world: request.world });
    // The window's preview plans on the profile's shoreline, as Create does.
    const profile = normalizeGeologyProfile(JSON.parse(await readFile(geology.profile.slice(7), "utf8")).data);
    const editorBrief = normalizeWorldBrief(randomWorldBrief({ ...editorWorld, id: "Rocky_Coast", name: "Rocky Coast" }, profile).brief).brief;
    const cliBrief = normalizeWorldBrief(JSON.parse(await text(saved.brief)).data).brief;
    expect(cliBrief).toEqual(editorBrief);
    expect(saved.build.def.geology?.coast?.segments.length).toBeGreaterThan(0);
    const analysis = join(project, out, "terrain/terrain.geology.bin");
    const bytes = await readFile(analysis);
    expect(await geologyAnalysisSummary(project, saved)).toContain("256 x 256, 131100 bytes");
    expect(bytes.equals(saved.build.geologyAnalysisBytes!)).toBe(true);
    await runWorldBrief({ engineRoot, projectRoot: project, brief: saved.brief, force: true });
    expect((await readFile(analysis)).equals(bytes)).toBe(true);
    expect(() => validateRandomWorldRequest({ out, world: { ...editorWorld, geology: { ...geology, density: -0.05 } } })).toThrow(/density/);
  }, 60_000);

  test("a lake ecosystem override accepts a profile ID and still accepts the legacy toggle", () => {
    const profile = `ast_${"7".repeat(32)}`;
    const request = (lakeEcosystem: unknown) => validateRandomWorldRequest({ ...VALID, world: { ...VALID.world, lakeEcosystem } });
    expect(request(profile).world.lakeEcosystem).toBe(profile);
    expect(request(false).world.lakeEcosystem).toBe(false);
    expect(() => request("alpine")).toThrow(/lake ecosystem profile asset id/);
    const river = (riverEcosystem: unknown) => validateRandomWorldRequest({ ...VALID, world: { ...VALID.world, riverEcosystem } });
    expect(river(profile).world.riverEcosystem).toBe(profile);
    expect(() => river("alpine")).toThrow(/river ecosystem profile asset id/);
  });

  test("levels are folders inside a content root with plain names", () => {
    for (const out of ["A", "content/../forge.project.json", "/content/A", "C:/x/A", "content//A", "content/A<b>", "content/A ", "content/.A", 5]) {
      refuses((body) => { body.out = out; }, /out/);
    }
  });

  test("only known choices", () => {
    refuses((body) => { body.extra = 1; }, /unknown field/);
    refuses((body) => { body.world.player = true; }, /unknown field/);
    refuses((body) => { body.world.roads = "exits"; }, /world\.roads/);
    refuses((body) => { body.world.roads = false; }, /need roads/);
    const { world } = validateRandomWorldRequest({ ...VALID, world: { ...VALID.world, settlements: [], roads: false } });
    expect(world.roads).toBe(false);
    refuses((body) => { body.world.size = "huge"; }, /world\.size/);
    refuses((body) => { body.world.rivers = 4; }, /world\.rivers/);
    refuses((body) => { body.world.seed = -1; }, /world\.seed/);
    refuses((body) => { body.world.settlements = Array.from({ length: 9 }, () => ({ type: "hamlet" })); }, /settlements/);
    refuses((body) => { body.world.settlements = [{ type: "village", population: 9000 }]; }, /unknown field/);
    refuses((body) => { body.world.densities = { forest: "extreme" }; }, /densities\.forest/);
    refuses((body) => { body.force = "yes"; }, /force/);
  });
});

test("brief ids are GUIDs of the data document", async () => {
  const brief = JSON.parse(await text("content/levels/plain/plain.worldbrief.json")) as { schema: string; id: string };
  expect(brief.schema).toBe("forge.worldBrief/1");
  expect(isId(brief.id, "asset")).toBe(true);
});
