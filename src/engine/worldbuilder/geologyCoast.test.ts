import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "vitest";
import { foliageFormationRegion } from "../foliage/foliageCellGenerator.ts";
import { normalizeFoliageTypeParams } from "../foliage/foliageTypeParams.ts";
import { generateFoliageBlock, generateFoliageCell, worldTerrainFoliageSurface } from "../foliage/proceduralFoliage.ts";
import { SplineCorridorIndex, splineToPolyline } from "../terrain/landscape.ts";
import { padWeight } from "../terrain/terrainPads.ts";
import { defaultLakeZones, lakeZoneWeights } from "../water/ecosystem/lakeZones.ts";
import { createFormationSampler, normalizeTerrainGeology } from "../terrain/terrainGeology.ts";
import { createTerrainSurfaceQuery } from "../terrain/terrainSurface.ts";
import { recipeOutputs } from "../procgen/recipeOutputs.ts";
import { createGeologyAnalysisSampler, decodeGeologyAnalysis } from "../terrain/geologyAnalysis.ts";
import { moveWorldTerrain } from "../terrain/worldTerrainMove.ts";
import { createBriefTerrain, naturalLandscape } from "./briefTerrain.ts";
import { buildWorldFromBrief, type WorldBuild } from "./build/worldBuild.ts";
import { coastRoute } from "./coastRoute.ts";
import { formationPoint } from "./geologyFormations.ts";
import { createCoastSampler } from "./geologyCoast.ts";
import { normalizeGeologyProfile, worldGeologySelection, type GeologyProfileName } from "./geologyProfile.ts";
import { createGeologyPaint, planTerrainGeology } from "./geologySurface.ts";
import { groundCoverForTerrain, normalizeGroundCover } from "./groundCover.ts";
import { oceanLandDistance } from "./island.ts";
import { COVERS, randomWorldBrief, type RandomWorldOptions } from "./randomWorld.ts";
import { randomWorldPreview } from "./randomWorldPreview.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "./regionProfileTestFixture.ts";
import { resolveRoadClass } from "./roadClass.ts";
import { naturalTerrainPass } from "./naturalTerrain.ts";
import { siteLandscape } from "./settlementSite.ts";
import { shapeBriefTerrain } from "./geologyLandforms.ts";
import { LAKE_ROAD_CLEARANCE } from "./route.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief, type WorldBrief } from "./worldBrief.ts";

const BASELINE = {
  id: "Coast", name: "Coast", landform: "coast", seed: 1203, size: "1km", mountainHeight: "medium", cover: "meadow",
  settlements: [], lakes: 0, rivers: 0, seaSide: "west",
  geology: worldGeologySelection("rugged", "granite"),
} satisfies RandomWorldOptions;

const pack = (label: string) => JSON.parse(readFileSync(label.slice(7), "utf8"));
const roadRecipes = (): unknown[] => readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
  .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")));
const cover = normalizeGroundCover(pack(COVERS.meadow).data).cover!;
const triangles = new Map<string, number>();
const variants = new Map<string, string[]>();
for (const name of ["CliffGranite", "CliffGraniteLeft", "CliffGraniteRight", "LedgeGranite", "ShelfGranite", "OutcropGranite"]) {
  const folder = "content/packs/starter/procgen/rocks";
  const recipe = JSON.parse(readFileSync(`${folder}/${name}.rockrecipe.json`, "utf8"));
  const outputs = recipeOutputs(recipe.id, "forge.rockRecipe", recipe)!;
  variants.set(recipe.id, outputs.prototypes.map(({ mesh }, i) => {
    const meta = JSON.parse(readFileSync(`${folder}/${name}/${name}_${i + 1}_lod0.glb.meta.json`, "utf8"));
    assert.equal(meta.id, mesh);
    const bodies: { indices: number[] }[] = meta.import.collision.triangles;
    triangles.set(mesh, bodies.reduce((sum, body) => sum + body.indices.length / 3, 0));
    return mesh;
  }));
}

const tilesFor = (world: WorldBuild) => ({ tile: (x: number, z: number) => world.tiles.get(`${x}_${z}`) });
const structural = /^geo-(cliff|ledge|shelf|outcrop)-\d+-\d+$/;

function checkParts(world: WorldBuild, brief: WorldBrief) {
  const saved = world.def.geology!, coast = saved.coast!;
  const sampler = createCoastSampler(coast.shoreSeed, coast);
  const all = { cliff: 0, ledge: 0, shelf: 0, outcrop: 0, triangles: 0 };
  const coastal = { ...all };
  const parts = world.groups.flatMap(({ assetId, placements }) =>
    placements.filter(({ id }) => structural.test(id ?? "")).map((p) => ({ ...p, assetId })));
  assert.equal(parts.length, saved.formations!.length);
  assert.equal(new Set(parts.map(({ id }) => id)).size, parts.length);
  const horns: number[] = [];
  let lip = 0, slabs = 0, bluff = 0;
  for (const { role, assetId, position: [x, , z], id, collision } of parts) {
    const kind = role!.slice(8) as "cliff" | "shelf" | "ledge" | "outcrop";
    const count = triangles.get(assetId)!;
    assert.ok(count > 0 && collision !== false);
    assert.ok(world.recipe.protectedRegions.some((area) => area.id === id));
    all[kind]++;
    all.triangles += count;
    if (sampler.distance(x, z) > 60) continue;
    coastal[kind]++;
    coastal.triangles += count;
    const d = sampler.distance(x, z);
    if (kind === "outcrop" && d < 1) horns.push(sampler.frame.along(x, z));
    if (kind === "outcrop" && d > coast.platform.width) bluff++;
    if (kind === "ledge" && d < 0) lip++;
    if (kind === "ledge" && d > 0) slabs++;
  }
  assert.equal(all.cliff + all.ledge + all.outcrop + all.shelf, parts.length);
  assert.ok(all.triangles > coastal.triangles);
  assert.deepEqual(coastal, brief.seed === 1203
    ? { cliff: 67, ledge: 12, shelf: 0, outcrop: 5, triangles: 10494 }
    : { cliff: 37, ledge: 18, shelf: 0, outcrop: 5, triangles: 6896 });
  assert.ok(coastal.cliff > 0 && lip > 0 && slabs > 0 && bluff > 0);
  for (const { kind, from, to } of coast.segments) {
    if (kind !== "cove") continue;
    assert.ok(horns.some((s) => from - s > 0 && from - s < coast.blend));
    assert.ok(horns.some((s) => s - to > 0 && s - to < coast.blend));
  }
  const partAt = createFormationSampler(saved);
  for (const { placements } of world.groups) {
    for (const { id, position: [x, , z] } of placements) {
      if (id && structural.test(id)) continue;
      assert.ok(!sampler.sample(x, z).rocky && !(sampler.distance(x, z) < 60 && partAt(x, z)), id);
    }
  }
  const profile = resolvedRegionProfile(pack(brief.regionProfile!).data, roadRecipes());
  const roads = world.stages.filter(({ stageId }) => stageId === "roads" || stageId === "streets").flatMap(({ splines }) => splines);
  const pads = world.recipe.generated.pads;
  if (brief.settlements.length) assert.ok(roads.length && pads.length);
  const index = new SplineCorridorIndex(roads.flatMap(({ spline }) => splineToPolyline(spline)), 16);
  for (const { edge, spline } of roads) {
    const roadClass = edge ? brief.roads.edges.find(({ id }) => id === edge)!.roadClass : "local";
    const grade = Math.tan(resolveRoadClass(profile, roadClass).maxSlopeDeg * Math.PI / 180);
    for (let i = 1; i < spline.points.length; i++) {
      const [x, y, z] = spline.points[i]!.position, [px, py, pz] = spline.points[i - 1]!.position;
      assert.ok(Math.abs(y - py) <= grade * Math.hypot(x - px, z - pz) + 0.002, spline.id);
    }
  }
  for (const { position: [x, y, z], role, id } of parts) {
    if (sampler.distance(x, z) > 60) continue;
    if (role === "geology.ledge") {
      const box = saved.formations!.find((box) => {
        if (box.kind !== "ledge") return false;
        const [cx, cz] = formationPoint(box, 0, box.halfExtents[1] - 0.5);
        return Math.hypot(x - cx, z - cz) < 0.001;
      })!;
      const rise = y - world.sampleHeight(...formationPoint(box, 0, -box.halfExtents[1]))!;
      assert.ok(rise >= 0.149 && rise <= 0.401, `${id} ledge rise ${rise}`);
    }
    if (role !== "geology.cliff") continue;
    const s = sampler.frame.along(x, z);
    const crest = world.sampleHeight(...sampler.shore(s, coast.cliff.faceWidth))!;
    const toe = world.sampleHeight(...sampler.shore(s))!;
    assert.ok(Math.abs(y - crest) <= 1 && y - 9 <= toe - 0.499, `${id} at ${y}, toe ${toe}, crest ${crest}`);
  }
  for (const box of saved.formations!) {
    const [hx, hz] = box.halfExtents;
    if (sampler.distance(...box.center) > 60) {
      assert.ok(sampler.distance(...box.center) >= 70);
      continue;
    }
    for (const u of [-hx, 0, hx]) for (const v of [-hz, 0, hz]) {
      const [x, z] = formationPoint(box, u, v);
      const sample = sampler.at(sampler.frame.along(x, z));
      assert.equal(index.sample(x, z), null);
      assert.ok(pads.every(({ polygon, height }) => padWeight({ polygon, height, falloff: 0 }, x, z) === 0));
      assert.ok(sample.kind !== "cove" && !(sample.cliff && sample.platform));
      assert.ok(Math.abs(sampler.distance(x, z) - 15) > 3);
      if (box.kind === "cliff" && v === hz) {
        assert.ok(world.sampleHeight(x, z)! <= world.sampleHeight(...formationPoint(box, u, hz - 0.5))!);
      }
    }
  }
}

function habitat(world: WorldBuild) {
  const lake = world.ground.lakes[0]!;
  const width = world.lakeEcosystem?.shoreWidth ?? 6;
  const zones = defaultLakeZones(width);
  const samples: number[] = [];
  for (let z = lake.min[1] - width; z <= lake.max[1] + width; z++) {
    for (let x = lake.min[0] - width; x <= lake.max[0] + width; x++) {
      const distance = world.ground.lake(x, z)?.inside ?? -Infinity;
      const depth = lake.surface - world.sampleHeight(x, z)!;
      samples.push(...lakeZoneWeights(zones, { depth, distance, slope: 0, shelter: 0 }));
    }
  }
  assert.ok(samples.some((v) => v > 0));
  return new Float32Array(samples);
}

const grass = normalizeFoliageTypeParams({ name: "Grass", meshAssetId: "grass" });

function meadow(world: WorldBuild) {
  const surface = worldTerrainFoliageSurface(world.def, tilesFor(world));
  const coverIds = new Set(cover.plants.filter((plant) => plant.groundVegetation).map(({ id }) => id));
  const geology = world.def.geology!, coast = geology.coast;
  const sampler = coast && createCoastSampler(coast.shoreSeed, coast);
  const partAt = createFormationSampler(geology);
  let count = 0;
  // Sample the same 16 m cells on a 64 m grid for both builds, including the wet edge.
  for (const plant of world.foliage.filter(({ id }) => coverIds.has(id))) {
    const rule = { ...plant, ...plant.edge };
    for (let cellZ = -32; cellZ < 32; cellZ += 4) for (let cellX = -32; cellX < 32; cellX += 4) {
      const region = foliageFormationRegion(geology, rule, cellX * 16, cellZ * 16, 16);
      const cell = generateFoliageCell(rule, grass, surface, { cellX, cellZ, cellSize: 16, keepFraction: 1, ...region });
      for (let i = 0; i < cell.count; i++) {
        const x = cell.matrices[16 * i + 12]!, z = cell.matrices[16 * i + 14]!;
        assert.ok(!sampler?.sample(x, z).rocky && !partAt(x, z));
        if (world.ground.ocean!.distance(x, z) > 70) count++;
      }
    }
  }
  return count;
}

function checkWalk(world: WorldBuild) {
  const route = coastRoute(world);
  assert.ok(route.length > 100);
  const partAt = createFormationSampler(world.def.geology);
  let step = 0, slope = 0;
  for (const [i, [x, y, z]] of route.entries()) {
    // No box covers the path, so the highest walkable surface here is the final mesh.
    assert.equal(partAt(x, z), undefined);
    if (!i) continue;
    const [px, py, pz] = route[i - 1]!;
    step = Math.max(step, Math.abs(y - py));
    slope = Math.max(slope, Math.atan2(Math.abs(y - py), Math.hypot(x - px, z - pz)) * 180 / Math.PI);
  }
  assert.ok(step <= 0.4 && slope <= 35, `step ${step} m, slope ${slope} degrees`);
}

function briefFor(options: RandomWorldOptions) {
  const { brief, issues } = normalizeWorldBrief(randomWorldBrief(options).brief);
  assert.deepEqual(issues, []);
  // Without settlements the shore is checked alone, with no roads on it.
  return options.settlements.length ? brief! : naturalLandscape(brief!);
}

function build(options: RandomWorldOptions) {
  const brief = briefFor(options);
  const geologyProfile = normalizeGeologyProfile(pack(brief.geology!.profile).data);
  return {
    brief, geologyProfile,
    world: buildWorldFromBrief({
      brief, cover, geologyProfile, profile: resolvedRegionProfile(pack(brief.regionProfile!).data, roadRecipes()), assetIdForFile: () => null,
      generated: (recipe) => ({ recipe, name: recipe, state: "built", approval: null, placements: variants.get(recipe) ?? [recipe], foliageTypes: [recipe], youngFoliageTypes: [] }),
    }),
  };
}

test("v5 profiles extend v4 and validate the coast blocks of both characters", () => {
  const ids = new Set();
  for (const rock of ["granite", "sandstone"] satisfies GeologyProfileName[]) {
    for (const version of [1, 2, 3, 4, 5] as const) {
      const asset = pack(worldGeologySelection("rugged", rock, undefined, version).profile);
      assert.match(asset.id, /^ast_[0-9a-f]{32}$/);
      assert.ok(!ids.has(asset.id));
      ids.add(asset.id);
      const profile = normalizeGeologyProfile(asset.data);
      assert.equal(profile.version, version);
      for (const key of ["rugged", "terraced"] as const) assert.equal(!!profile.characters[key].coast, version === 5);
    }
    const v5 = pack(worldGeologySelection("rugged", rock).profile).data;
    const v4 = pack(worldGeologySelection("rugged", rock, undefined, 4).profile).data;
    const oldFields = structuredClone(v5);
    oldFields.version = 4;
    delete oldFields.characters.rugged.coast;
    delete oldFields.characters.terraced.coast;
    assert.deepEqual(oldFields, v4);
    const rejects = (edit: (params: typeof v5.characters.rugged) => void) => {
      const invalid = structuredClone(v5);
      edit(invalid.characters.rugged);
      assert.throws(() => normalizeGeologyProfile(invalid), /coast/);
    };
    rejects((entry) => { delete entry.coast; });
    rejects(({ coast }) => { delete coast.cliff.apron; });
    rejects(({ coast }) => { coast.platform.unused = 3; });
    rejects(({ coast }) => { coast.weights.river = 0; });
    rejects(({ coast }) => { coast.cliff.face = 9.1; });
    rejects(({ coast }) => { coast.segments.cove = [200, 100]; });
  }
});

test("seed 1203 builds a deterministic rocky shore with a walkable descent and matching preview", () => {
  const { brief, geologyProfile, world } = build(BASELINE);
  checkParts(world, brief);
  checkWalk(world);
  const again = build(BASELINE).world;
  const bytes = world.geologyAnalysisBytes!;
  assert.equal(bytes.length, 28 + 256 * 256 * 2);
  assert.deepEqual(bytes, again.geologyAnalysisBytes);
  assert.deepEqual(decodeGeologyAnalysis(bytes).origin, [-510, -510]);
  const analysis = createGeologyAnalysisSampler(world.def, bytes);
  let changed = 0, free = 0;
  for (let z = -510; z < 512; z += 16) for (let x = -510; x < 512; x += 16) {
    const erosion = analysis.erosion(x, z)!;
    const delta = Math.max(-6.4, Math.min(6.35, world.ground.erosion!(x, z)));
    assert.ok(Math.abs(erosion - delta) <= 0.025001);
    if (erosion !== 0) changed++;
    if (analysis.protection(x, z) === 0) free++;
  }
  assert.ok(changed && free);
  assert.deepEqual(world.groups, again.groups);
  assert.deepEqual(world.def.geology, again.def.geology);
  assert.deepEqual(world.tileBytes, again.tileBytes);
  assert.deepEqual(world.globalBytes, again.globalBytes);

  const saved = world.def.geology!;
  const coast = saved.coast!;
  const sampler = createCoastSampler(brief.seed, coast);
  const { min, max } = briefWorldBounds(brief);
  assert.equal(coast.segments[0]!.from, min[1] - coast.blend);
  assert.equal(coast.segments.at(-1)!.to, max[1] + coast.blend);
  const runIndex = coast.segments.findIndex(({ kind, from }, i) => {
    const run = coast.segments.slice(i, i + 3);
    return (kind === "cliff" || kind === "cove") && run[1]?.kind === "platform"
      && run[2]?.kind === (kind === "cliff" ? "cove" : "cliff") && from >= min[1] + coast.blend && run[2].to <= max[1] - coast.blend;
  });
  assert.ok(runIndex >= 0);
  const run = coast.segments.slice(runIndex, runIndex + 3);
  const cliff = run.find(({ kind }) => kind === "cliff")!;
  const platform = run[1]!;
  const cove = run.find(({ kind }) => kind === "cove")!;
  const cliffS = (cliff.from + cliff.to) / 2;
  const platformS = (platform.from + platform.to) / 2;
  const coveS = (cove.from + cove.to) / 2;
  const level = world.ground.ocean!.surfaceLevel;
  for (const s of [platformS, cliffS]) assert.equal(analysis.protection(...sampler.shore(s, 10)), 1);
  const height = (s: number, d: number) => world.ground.height(...sampler.shore(s, d)) - level;
  assert.ok(Math.abs(height(cliffS, 0)) <= 0.6);
  assert.ok(height(cliffS, coast.cliff.faceWidth + 2) - height(cliffS, 0) >= 7);
  assert.ok(height(cliffS, -coast.cliff.apron) <= -2);
  for (let d = 1; d <= 21; d += 1) assert.ok(height(platformS, d) >= 0.4 && height(platformS, d) <= 1.5);
  assert.ok(createBriefTerrain(brief).ocean!.distance(...sampler.shore(coveS)) >= 30);
  assert.ok(Math.abs(world.ground.ocean!.distance(...sampler.shore(coveS))) < 1e-9);

  const cliffJoin = cliff.to === platform.from ? cliff.to : platform.to;
  for (let d = 12; d <= 18; d += 1) {
    for (let s = cliffJoin - coast.blend / 2; s <= cliffJoin + coast.blend / 2; s += 1) {
      const [x, z] = sampler.shore(s, d);
      const h = world.ground.height;
      const grade = Math.hypot(h(x + 0.5, z) - h(x - 0.5, z), h(x, z + 0.5) - h(x, z - 0.5));
      assert.ok(grade <= Math.tan(Math.PI / 6), `grade ${grade} at ${s}, ${d}`);
    }
  }
  const coveJoin = platform.to === cove.from ? platform.to : cove.to;
  for (let d = 2; d <= 20; d += 2) {
    for (let s = coveJoin - coast.blend / 2; s < coveJoin + coast.blend / 2; s += 2) {
      assert.ok(Math.abs(height(s + 2, d) - height(s, d)) <= 0.4);
    }
  }

  for (const source of [groundCoverForTerrain(cover, true), null]) {
    const layers = source?.layers ?? [...world.def.layers];
    const sand = source ? layers.findIndex(({ id }) => id === source.roles.seabed) : 6;
    const rock = layers.findIndex(({ id }) => id === (source?.roles.rock ?? "rock"));
    const paint = createGeologyPaint(brief, world.ground, source, saved);
    for (const s of [cliffS, platformS]) {
      for (let d = 0; d <= 60; d += 2) {
        const weights = paint.weightsAt(...sampler.shore(s, d));
        assert.ok(weights[sand]! < 0.5);
        if (d <= 24) assert.ok(weights[rock]! > 0.9);
      }
    }
    assert.ok(paint.weightsAt(...sampler.shore(coveS, 12))[sand]! > 0.9);
  }
  assert.ok(world.def.layers.length <= 8);

  const resolution = 128;
  const preview = randomWorldPreview(BASELINE, cover, resolution, geologyProfile);
  assert.deepEqual(preview.geology?.coast, coast);
  assert.deepEqual(preview.coast?.map(({ kind }) => kind), coast.segments.map(({ kind }) => kind));
  assert.notDeepEqual(preview.pixels, preview.barePixels);
  const pitch = preview.extent / resolution;
  for (const s of [cliffS, platformS, coveS]) {
    for (const d of [-8, 4, 18, 30]) {
      const [x, z] = sampler.shore(s, d);
      const [i, j] = [Math.floor((x - min[0]) / pitch), Math.floor((z - min[1]) / pitch)];
      const [px, pz] = [min[0] + (i + 0.5) * pitch, min[1] + (j + 0.5) * pitch];
      assert.ok(Math.abs(preview.heights[j * resolution + i]! - world.sampleHeight(px, pz)!) < 1e-5);
    }
  }
  assert.deepEqual(normalizeTerrainGeology(JSON.parse(JSON.stringify(saved))), saved);
  assert.throws(() => normalizeTerrainGeology({ ...saved, selection: { ...saved.selection, generatorVersion: 4 } }), /coast/);
  assert.throws(() => normalizeTerrainGeology({ ...saved, coast: { ...coast, segments: [{ kind: "cove", from: 0, to: 100 }] } }), /coast/);
  const move = moveWorldTerrain(world.def, [17, 0, -23]);
  for (const def of [world.def, { ...world.def, origin: move.origin, geology: move.geology! }]) {
    const query = createTerrainSurfaceQuery("terrain", def, tilesFor(world));
    const shore = createCoastSampler(brief.seed, coast, def.geology!.offset);
    for (const [s, d, kind] of [[platformS, 15, "platform"], [cliffS, 3, "cliff"], [coveS, 12, "cove"]] as const) {
      const result = query("terrain", ...shore.shore(s, d));
      assert.ok(result.status === "ready");
      assert.deepEqual(result.coast, { kind, rocky: kind !== "cove" });
      assert.equal(result.excludesPlacement, kind !== "cove");
    }
  }
  // Remove all other gates so a painted layer or a rock box cannot hide a missing coast exclusion.
  const [px, pz] = sampler.shore(platformS, 15);
  const cellX = Math.floor(px / 4), cellZ = Math.floor(pz / 4);
  const rule = { layerId: "grass", density: 4, seed: 1, minWeight: 0 };
  const surface = { ...worldTerrainFoliageSurface(world.def, tilesFor(world)), layerWeightAt: () => 1 };
  const request = { cellSize: 4, keepFraction: 1, cellX, cellZ };
  const region = foliageFormationRegion({ ...saved, formations: [] }, rule, cellX * 4, cellZ * 4, 4);
  assert.ok(generateFoliageCell(rule, grass, surface, request).count > 0);
  assert.equal(generateFoliageCell(rule, grass, surface, { ...request, ...region }).count, 0);
  assert.equal(generateFoliageBlock(rule, grass, surface, {
    ...request, ...region, blockX: cellX, blockZ: cellZ, cellsPerSide: 1,
  }).count, 0);
  const shifted = createCoastSampler(brief.seed, coast, move.geology!.offset);
  const [x, z] = sampler.shore(coveS);
  assert.deepEqual(shifted.shore(coveS), [x + 17, z - 23]);
  const movedTerrain = createBriefTerrain(brief, { coast, offset: move.geology!.offset! });
  assert.ok(Math.abs(movedTerrain.ocean!.distance(x + 17, z - 23)) < 1e-9);
}, 120_000); // About 8 s alone, four times that under the gate's load.

test("Control keeps the river mouth and protected points clear of coastal rock", () => {
  // Without a road-cut pass, seed 107 has no natural lake basin. Use the
  // same high coast with a lake, river mouth and village as the v4 Control.
  const options = {
    ...BASELINE, id: "Control", name: "Control", seed: 111, mountainHeight: "medium", settlements: [{ type: "village", population: 180 }], lakes: 1, rivers: 1,
  } satisfies RandomWorldOptions;
  const { brief, world } = build(options);
  const { ground } = world;
  assert.equal(brief.settlements.length, 1);
  checkParts(world, brief);
  const v4 = build({ ...options, geology: worldGeologySelection("rugged", "granite", undefined, 4) }).world;
  const before = meadow(v4), after = meadow(world);
  assert.ok(before > 0 && Math.abs(after / before - 1) <= 0.15, `meadow ${before} -> ${after}`);
  const oldZones = habitat(v4), newZones = habitat(world);
  assert.equal(newZones.length, oldZones.length);
  assert.ok(newZones.every((v, i) => v === oldZones[i]));
  const coast = world.def.geology!.coast!;
  const frame = createCoastSampler(brief.seed, coast).frame;
  const river = ground.courses.find(({ water }) => water.outlet === "ocean")!;
  const mouth = frame.along(...river.points.at(-1)!);
  for (const { kind, from, to } of coast.segments) {
    if (to > mouth - 60 && from < mouth + 60) assert.ok(kind === "beach" || kind === "cove");
  }
  assert.ok(river.points.some(([x, z], i) => frame.along(x, z) >= mouth - 60 && frame.along(x, z) <= mouth + 60
    && ground.ground(x, z) - ground.height(x, z) > 0.5 && Math.abs(ground.height(x, z) - river.bed[i]!) < 1e-6));
  assert.ok(ground.height(...river.points.at(-1)!) < ground.ocean!.surfaceLevel);
  for (let i = river.points.length - 1; i > 0; i--) {
    const [x, z] = river.points[i]!, [px, pz] = river.points[i - 1]!;
    if (ground.ocean!.distance(x, z) > 60) break;
    const steps = Math.ceil(Math.hypot(x - px, z - pz));
    for (let j = 0; j < steps; j++) {
      const tx = x + (px - x) * j / steps, tz = z + (pz - z) * j / steps;
      const water = Math.max(ground.ocean!.surfaceLevel, ground.water(tx, tz)!.surface);
      assert.ok(world.sampleHeight(tx, tz)! < water, `river bed at ${tx}, ${tz}`);
    }
  }
  assert.equal(ground.lakes.length, 1);
  const base = createBriefTerrain(brief);
  for (const { center, radius } of brief.settlements) {
    const point = briefToWorld(brief, center);
    assert.ok(oceanLandDistance(ground.ocean!, ...point) >= Math.max(90, (radius ?? 150) * 0.6 + 30));
    assert.equal(ground.ground(...point), base.ground(...point));
  }
  for (const { at } of brief.roads.nodes) assert.ok(oceanLandDistance(ground.ocean!, ...briefToWorld(brief, at)) >= 90);
}, 240_000); // About 35 s alone, four times that under the gate's load.

test("v5 hills keep v4's plan with turf under uneven pieces, and zero density leaves the legacy Coast shore", () => {
  const land = { ...BASELINE, landform: "hills" as const, seed: 283 };
  const { world: v5 } = build(land);
  const { world: v4 } = build({ ...land, geology: worldGeologySelection("rugged", "granite", undefined, 4) });
  assert.ok(v5.geologyAnalysisBytes && !v4.geologyAnalysisBytes);
  assert.ok(v5.foliage.length > 0 && v5.groups.length > 0);
  // Compared as booleans: printing a difference of whole tiles runs out of memory.
  assert.deepEqual(v5.def.geology!.formations, v4.def.geology!.formations);
  assert.ok([...v5.tileBytes.keys()].every((key) => v4.tileBytes.has(key)));
  const pieces = (world: typeof v5) => new Map(world.groups.flatMap(({ assetId, placements }) =>
    placements.filter(({ id }) => /^geo-\w+-\d+-\d+$/.test(id!)).map((placement) => [placement.id!, { assetId, placement }] as const)));
  const before = pieces(v4), after = pieces(v5);
  assert.ok(after.size > 0 && after.size === before.size);
  for (const [id, { assetId, placement }] of after) {
    const planned = before.get(id)!;
    assert.equal(assetId, planned.assetId);
    assert.ok(Math.hypot(...placement.position.map((value, axis) => value - planned.placement.position[axis]!)) < 1.4, id);
    // Neighbours on one level would share a plane again.
    const next = after.get(id.replace(/\d+$/, (n) => String(Number(n) + 1)));
    if (!next || !id.startsWith("geo-cliff-")) continue;
    const shift = (piece: typeof next) => piece.placement.position[1]! - before.get(piece.placement.id!)!.placement.position[1]!;
    assert.ok(Math.abs(shift(next) - shift(after.get(id)!)) > 0.5, id);
  }

  const brief = briefFor({ ...BASELINE, geology: { ...BASELINE.geology, density: 0 } });
  const base = createBriefTerrain(brief);
  const profile = normalizeGeologyProfile(pack(BASELINE.geology.profile).data);
  assert.equal(planTerrainGeology(brief, base, profile)?.coast, undefined);
}, 90_000);

test("roads of a coast are planned on the shoreline the build carves", () => {
  const options: RandomWorldOptions = {
    ...BASELINE, seed: 2, size: "2km", rivers: 1, lakes: 1, terrainVersion: 3, paths: false, geology: worldGeologySelection("auto", "granite"),
  };
  const profile = normalizeGeologyProfile(pack(options.geology!.profile).data);
  const planned = (known?: typeof profile) => normalizeWorldBrief(randomWorldBrief(options, known).brief).brief!;
  const brief = planned(profile), landscape = naturalLandscape(brief);
  const plain = createBriefTerrain(landscape), geology = planTerrainGeology(landscape, plain, profile)!;
  const built = naturalTerrainPass(brief, profile)!.shape(landscape, shapeBriefTerrain(landscape, plain, geology, true), geology);
  const land = siteLandscape(brief, profile);
  const { min, max } = briefWorldBounds(brief);
  let moved = 0;
  for (let x = min[0]; x <= max[0]; x += 64) {
    for (let z = min[1]; z <= max[1]; z += 64) {
      assert.equal(land.shore!(x, z), oceanLandDistance(built.ocean!, x, z));
      moved = Math.max(moved, Math.abs(land.shore!(x, z) - oceanLandDistance(plain.ocean!, x, z)));
    }
  }
  assert.ok(moved >= 15, `coves move the shoreline ${moved} m`);
  const room = LAKE_ROAD_CLEARANCE + resolveRoadClass(null, "collector").width / 2;
  const nearest = ({ roads }: WorldBrief) => Math.min(...roads.nodes.map(({ at }) => oceanLandDistance(built.ocean!, ...briefToWorld(brief, at))));
  assert.ok(nearest(planned()) < room, "the plain shoreline leaves a road node in a cove");
  assert.ok(nearest(brief) >= room);
});
