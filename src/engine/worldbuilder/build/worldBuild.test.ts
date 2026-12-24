import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { isId, type AssetId } from "../../../core/index.ts";
import { plantAssetId } from "../../forgeImport/placements.ts";
import { SplineCorridorIndex, splineToPolyline } from "../../terrain/landscape.ts";
import { riverGroundAt } from "../../terrain/riverGround.ts";
import { riverBedAt, riverDistances } from "../riverBed.ts";
import { bakeRiverGround } from "./bakeRiverGround.ts";
import { padWeight } from "../../terrain/terrainPads.ts";
import { terrainTileLayerWeight } from "../../terrain/terrainTypes.ts";
import type { GeneratedSources } from "../generatedModels.ts";
import type { TerrainGeologySelection } from "../../terrain/terrainGeology.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "../geologyProfile.ts";
import { normalizeGroundCover } from "../groundCover.ts";
import { randomWorldBrief } from "../randomWorld.ts";
import { PACK_ROAD_RECIPES, resolvedRegionProfile } from "../regionProfileTestFixture.ts";
import { normalizeWorldBrief, type WorldBrief, type WorldBuildStep } from "../worldBrief.ts";
import { buildWorldFromBrief, PLACEHOLDER_ASSET_ID, WORLD_BRIEF_GROUND_STAGES, WORLD_BRIEF_STAGES, type WorldBuild } from "./worldBuild.ts";
import { worldLevel } from "./worldLevel.ts";

/** A pack file by its asset index label; the data document's content. */
function packData(label: string): unknown {
  return (JSON.parse(readFileSync(label.replace(/^engine:/, ""), "utf8")) as { data: unknown }).data;
}

/** The worldbuilder pack's road recipes, which its profile names (PRI.2). */
const roadRecipes = (): unknown[] => readdirSync(PACK_ROAD_RECIPES).filter((file) => file.endsWith(".roadrecipe.json"))
  .map((file) => JSON.parse(readFileSync(`${PACK_ROAD_RECIPES}/${file}`, "utf8")));

function smallBrief(): WorldBrief {
  const { brief: raw } = randomWorldBrief({
    id: "trial", name: "Trial", seed: 11, size: "1km", landform: "hills", mountainHeight: "low",
    settlements: [{ type: "hamlet" }], rivers: 1, lakes: 0, cover: "meadow", densities: {},
  });
  const { brief, issues } = normalizeWorldBrief(raw);
  expect(issues).toEqual([]);
  return brief!;
}

/** Every recipe named is built: two prototypes each, plants as family prototypes. */
const PLANTS = new Set(["ast_1cc830feab66656728f8bf965079b68a", "ast_93f1a5bbde4c4435a2080582620faf3d", "ast_5322d2eb85d37fe9fdcff8321a57b180", "ast_a839e8dd91327f16890b5cff658bfeed"]);
const GENERATED: GeneratedSources = (recipe) => ({
  recipe, name: "Recipe", state: "built", approval: null,
  placements: [0, 1].map((index) => (PLANTS.has(recipe) ? plantAssetId(recipe, index) : `ast_${"0".repeat(31)}${index + 1}`)),
  foliageTypes: [0, 1].map((index): AssetId => `ast_${"f".repeat(31)}${index + 1}`),
  youngFoliageTypes: [0, 1].map((index): AssetId => `ast_${"e".repeat(31)}${index + 1}`),
});

function build(brief: WorldBrief, generated: GeneratedSources = () => null, onProgress?: (step: WorldBuildStep) => void): WorldBuild {
  return buildWorldFromBrief({
    generated,
    brief,
    profile: resolvedRegionProfile(packData(brief.regionProfile!), roadRecipes()),
    cover: normalizeGroundCover(packData(brief.cover!.file)).cover,
    assetIdForFile: () => null,
    ...(onProgress ? { onProgress } : {}),
  });
}

describe("buildWorldFromBrief", () => {
  test("a random world builds from the pack's cover and profile, the same every time", () => {
    const brief = smallBrief();
    const steps: WorldBuildStep[] = [];
    const first = build(brief, GENERATED, (step) => steps.push(step));
    const again = build(brief, GENERATED);
    expect(steps).toEqual(["terrain", "paint", "settlements", "roads", "ground", "placements"]);
    expect(JSON.stringify(first.groups)).toBe(JSON.stringify(again.groups));
    expect(JSON.stringify(first.recipe)).toBe(JSON.stringify(again.recipe));
    expect(first.settlements).toEqual(again.settlements);
    const [site] = first.settlements;
    expect(site!.ground!.ringSamples).toBeGreaterThan(0);
    expect(site!.requested).toBe(10);
    const missing = site!.unmet.reduce((sum, line) => sum + line.missing, 0);
    const hosts = first.recipe.generated.parcels.filter(parcel => parcel.placement);
    expect(missing + hosts.length).toBe(site!.requested);
    expect([...first.tileBytes.values()].map((bytes) => bytes.length)).toEqual([...again.tileBytes.values()].map((bytes) => bytes.length));
    expect(Buffer.from(first.globalBytes).equals(Buffer.from(again.globalBytes))).toBe(true);
    expect(first.def.tiles.length).toBe(first.tileBytes.size);
    expect(first.def.layers.map((layer) => layer.id)).toContain("meadow");
    expect(first.def.layers.find(({ id }) => id === "meadow-islands")?.material)
      .toBe(first.def.layers.find(({ id }) => id === "meadow")?.material);
    expect(first.def.layers.every((layer) => layer.transition === undefined)).toBe(true);
  });

  test("2 km river detail recovers the analytic bed, preserving holds and later grading", () => {
    const geology = worldGeologySelection("auto", "granite");
    const { brief } = normalizeWorldBrief({ ...randomWorldBrief({
      id: "r", name: "r", seed: 4, landform: "valley", size: "2km", mountainHeight: "low", settlements: [],
      rivers: 1, lakes: 0, paths: false, terrainVersion: 3, cover: "meadow", geology,
    }).brief, riverBeds: 1 });
    const { riverGround, def, ground, tiles, sampleHeight, riverEcosystem } = buildWorldFromBrief({
      brief: brief!, cover: normalizeGroundCover(packData(brief!.cover!.file)).cover, profile: null,
      geologyProfile: normalizeGeologyProfile(packData(geology.profile)), assetIdForFile: () => null,
    });
    expect(def.regionalRivers).toBe(1);
    // The banks of a version 1 bed stay bare: the cover's river profile is for the bars and cut banks of version 2.
    expect(riverEcosystem).toBeNull();
    const at = riverGroundAt(riverGround!);
    const course = ground.courses[0]!, arc = riverDistances(course.points);
    // Road fills are intentionally different from the analytic channel.
    const changed = new Map<number, boolean>();
    function gradedNode(x: number, z: number) {
      const key = (z - def.origin[2]) * (def.tilesX * def.tileQuads * def.spacing + 1) + x - def.origin[0];
      if (!changed.has(key)) {
        const graded = sampleHeight(x, z) !== Math.fround(ground.height(x, z));
        if (graded) expect(at(x, z)).toBe(0);
        changed.set(key, graded);
      }
      return changed.get(key);
    }
    let old = 0, fine = 0, depth = Infinity, held = 0, heldCount = 0, samples = 0, gradedSamples = 0;
    for (let i = 1; i + 1 < arc.length; i++) {
      const [x, z] = course.points[i]!, a = course.points[i - 1]!, b = course.points[i + 1]!;
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      const s = riverBedAt(course.sections!, arc[i]!);
      const u = x - dz * s.axis / length, v = z + dx * s.axis / length;
      if (s.hold === 1) {
        held = Math.max(held, Math.abs(at(x, z)));
        heldCount++;
        continue;
      }
      depth = Math.min(depth, course.surface[i]! - sampleHeight(u, v)! - at(u, v));
      if (s.hold > 0) continue;
      for (let d = -s.left - s.leftBank; d < s.right + s.rightBank; d += 0.5) {
        const px = x - dz * d / length, pz = z + dx * d / length;
        const base = sampleHeight(px, pz);
        if (base === null) continue;
        const x0 = def.origin[0] + Math.floor((px - def.origin[0]) / 2) * 2;
        const z0 = def.origin[2] + Math.floor((pz - def.origin[2]) / 2) * 2;
        if (gradedNode(x0, z0) || gradedNode(x0 + 2, z0) || gradedNode(x0, z0 + 2) || gradedNode(x0 + 2, z0 + 2)) {
          expect(at(px, pz)).toBe(0);
          gradedSamples++;
          continue;
        }
        const error = base - ground.height(px, pz);
        old += error ** 2;
        fine += (error + at(px, pz)) ** 2;
        samples++;
      }
    }
    expect(gradedSamples).toBeGreaterThan(0);
    expect(samples).toBeGreaterThan(10000);
    expect(Math.sqrt(fine / samples)).toBeLessThan(0.65 * Math.sqrt(old / samples));
    expect(depth).toBeGreaterThanOrEqual(0.3);
    expect(heldCount).toBeGreaterThan(10);
    expect(held).toBe(0);
    const again = bakeRiverGround(def, ground, tiles, tiles, brief!.seed)!;
    expect(again.blocks.size).toBe(riverGround!.blocks.size);
    for (const [key, block] of again.blocks) {
      expect(Buffer.from(block.buffer).equals(Buffer.from(riverGround!.blocks.get(key)!.buffer))).toBe(true);
    }
    // Grade a pad at a previously detailed node. Its entire incident triangles must stay clear.
    const graded = new Map(tiles);
    for (const [key, tile] of tiles) {
      for (let j = 2; j < def.tileQuads - 1; j++) for (let i = 2; i < def.tileQuads - 1; i++) {
        const x = def.origin[0] + (tile.x * def.tileQuads + i) * def.spacing;
        const z = def.origin[2] + (tile.z * def.tileQuads + j) * def.spacing;
        if (Math.abs(at(x, z)) < 0.01) continue;
        const heights = tile.heights.slice();
        const index = j * tile.size + i;
        heights[index] = heights[index]! + 1;
        graded.set(key, { ...tile, heights });
        const changed = riverGroundAt(bakeRiverGround(def, ground, tiles, graded, brief!.seed)!);
        expect(changed(x, z)).toBe(0);
        expect(changed(x + 0.5, z - 1)).toBe(0);
        return;
      }
    }
    throw new Error("Expected gravel relief at a terrain node");
    // A minute alone, over three among the whole suite.
  }, 420_000);

  test("geology v2 and v3 author a visual rock edge with the cover's soil", () => {
    const brief = smallBrief();
    const cover = normalizeGroundCover(packData(brief.cover!.file)).cover!;
    const v3 = worldGeologySelection("rugged", "granite", undefined, 3);
    const v2 = { ...v3, profile: v3.profile.replace("-v3", "-v2"), profileVersion: 2, generatorVersion: 2 as const };
    const v1 = { ...v2, profile: v2.profile.replace("-v2", "-v1"), profileVersion: 1 as const, generatorVersion: 1 as const };
    const buildWith = (geology: TerrainGeologySelection) => buildWorldFromBrief({
      brief: { ...brief, geology }, cover, profile: null, assetIdForFile: () => null,
      geologyProfile: normalizeGeologyProfile(packData(geology.profile)),
    }).def.layers;
    expect(buildWith(v1).every((layer) => layer.transition === undefined)).toBe(true);
    const v2Layers = buildWith(v2);
    expect(buildWith(v3)).toEqual(v2Layers);
    const edges = v2Layers.filter((layer) => layer.transition !== undefined);
    expect(edges).toEqual([expect.objectContaining({
      id: cover.roles.rock, transition: { amount: 0.75, scale: 6, edgeLayer: cover.roles.pad, edgeWidth: 0.6 },
    })]);
  });

  test("terrain v3 takes updated cover materials and keeps the hills rock", () => {
    const geology = worldGeologySelection("rugged", "granite", undefined, 5);
    const { brief, issues } = normalizeWorldBrief({
      ...smallBrief(), terrainVersion: 3, geology,
      cover: { file: "engine:content/packs/worldbuilder/covers/forest.cover.json" },
    });
    expect(issues).toEqual([]);
    const cover = normalizeGroundCover(packData(brief!.cover!.file)).cover!;
    const { def } = buildWorldFromBrief({
      brief: brief!, cover, profile: null, assetIdForFile: () => null,
      geologyProfile: normalizeGeologyProfile(packData(geology.profile)),
    });
    const materialId = (path: string): string =>
      JSON.parse(readFileSync(`content/packs/worldbuilder/${path}.material.json`, "utf8")).id;
    expect(Object.fromEntries(def.layers.map(({ id, material }) => [id, material]))).toMatchObject({
      meadow: materialId("surfaces/Meadow"),
      forest: materialId("surfaces/ForestFloor"),
      dirt: materialId("surfaces/Earth"),
      road: materialId("surfaces/PathGround"),
      rock: materialId("natural-hills/lt-rock"),
    });
    expect(def.layers.find(({ id }) => id === "forest")?.forestFloorPatchSeed).toBe(brief!.seed);
  });

  test("every stage runs once, in order, and the recipe records what each placed", () => {
    const result = build(smallBrief());
    const order = [...WORLD_BRIEF_STAGES, ...WORLD_BRIEF_GROUND_STAGES].map((stage) => stage.id);
    expect(result.stages.map((run) => run.stageId)).toEqual(order);
    expect(result.recipe.generation.stages).toEqual(order);
    for (const run of result.stages) {
      for (const { placement } of run.placements) expect(result.recipe.generatedBy.placements[placement.id]).toEqual({ stage: run.stageId });
      for (const { spline } of run.splines) expect(result.recipe.generatedBy.splines[spline.id]?.stage).toBe(run.stageId);
    }
    const roads = result.stages.find((run) => run.stageId === "roads")!;
    expect(roads.splines.length).toBeGreaterThan(0);
    expect(result.def.splines!.map((spline) => spline.id)).toEqual(expect.arrayContaining(roads.splines.map(({ spline }) => spline.id)));
  });

  test("a world with more than 64 roads retains all its terrain splines", () => {
    const brief = smallBrief();
    delete brief.terrain.relief;
    brief.settlements = [];
    brief.water = [];
    brief.landmarks = [];
    brief.roads = { nodes: [], edges: [] };
    for (let i = 0; i < 72; i++) {
      const east = -320 + (i % 9) * 80;
      const north = -280 + Math.floor(i / 9) * 80;
      brief.roads.nodes.push(
        { id: `start-${i}`, at: [east, north], kind: "end", source: "generated" },
        { id: `end-${i}`, at: [east + 30, north], kind: "end", source: "generated" },
      );
      brief.roads.edges.push({ id: `road-${i}`, from: `start-${i}`, to: `end-${i}`, roadClass: "local", source: "generated" });
    }
    const result = build(brief);
    expect(result.def.splines?.map(({ id }) => id)).toEqual(brief.roads.edges.map(({ id }) => `wb-road-${id}`));
  });

  test("a single Plain town grows across the centre and builds all 60 homes", () => {
    const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
      id: "Main", name: "Main", seed: 97218, size: "2km", landform: "plain", mountainHeight: "medium",
      settlements: [{ type: "town" }], rivers: 0, lakes: 0, cover: "forest", densities: {},
    }).brief);
    expect(issues).toEqual([]);
    // A road that ends in the centre: only then does the town extend it as its avenue.
    const center = brief!.settlements[0]!.center;
    brief!.roads = {
      nodes: [{ id: "settlement-1", at: center, kind: "junction", source: "generated" }, { id: "away", at: [center[0], center[1] > 0 ? 1000 : -1000], kind: "end", source: "generated" }],
      edges: [{ id: "access", from: "settlement-1", to: "away", roadClass: "collector", source: "generated" }],
    };
    const result = build(brief!);
    const [town] = result.settlements;
    expect(town!.dwellings).toEqual({ requested: 60, built: 60 });
    expect(town!.requested).toBe(65);
    expect(town!.unmet).toEqual([]);
    expect(town!.collisions).toEqual({ roadPad: 0, entranceStep: 0, entrances: 0, padPairs: 0, buildingPairs: 0 });
    expect(town!.capacity!.avenueLengthM).toBeGreaterThan(0);
    expect(result.recipe.plan.roadGraph.edges).toHaveLength(1);
  }, 45_000);

  test("v4 formations keep the Control world's roads and building pads clear", () => {
    const geology = worldGeologySelection("rugged", "granite", undefined, 4);
    const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
      id: "Control", name: "Control", seed: 111, size: "1km", landform: "coast", seaSide: "west", mountainHeight: "medium",
      cover: "meadow", settlements: [{ type: "village", population: 180 }], rivers: 1, lakes: 1, geology,
    }).brief);
    expect(issues).toEqual([]);
    const rock = brief!.models.find((model) => model.role === "prop.rock" && model.variant === "high");
    const build = buildWorldFromBrief({
      brief: brief!, cover: normalizeGroundCover(packData(brief!.cover!.file)).cover,
      profile: resolvedRegionProfile(packData(brief!.regionProfile!), roadRecipes()),
      geologyProfile: normalizeGeologyProfile(packData(geology.profile)), assetIdForFile: () => null,
      generated: (recipe) => rock?.source === "generated" && recipe === rock.recipe ? GENERATED(recipe) : null,
    });
    const roadSplines = build.stages.filter(({ stageId }) => stageId === "roads" || stageId === "streets").flatMap(({ splines }) => splines);
    expect(roadSplines.length).toBeGreaterThan(0);
    expect(build.recipe.generated.pads.length).toBeGreaterThan(0);
    const index = new SplineCorridorIndex(roadSplines.flatMap(({ spline }) => splineToPolyline(spline)), 16);
    const boxes = build.def.geology!.formations!;
    expect(boxes.length).toBeGreaterThan(0);
    expect(boxes.map(({ kind }) => kind)).toEqual(expect.arrayContaining(["shelf", "ledge"]));
    for (const { center: [x, z], halfExtents: [hx, hz], yaw } of boxes) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      for (const u of [-hx, -hx / 2, 0, hx / 2, hx]) for (const v of [-hz, -hz / 2, 0, hz / 2, hz]) {
        const px = x + c * u + s * v, pz = z - s * u + c * v;
        expect(index.sample(px, pz)).toBeNull();
        expect(build.recipe.generated.pads.some(({ polygon, height }) => padWeight({ polygon, height, falloff: 0 }, px, pz) > 0)).toBe(false);
      }
    }
    const placements = build.groups.flatMap(({ placements }) => placements);
    const talus = placements.filter(({ role }) => role === "geology.talus");
    expect(talus.length).toBeGreaterThan(0);
    for (const { position: [x, y, z] } of talus) {
      const river = build.ground.water(x, z), lake = build.ground.lake(x, z);
      expect(index.sample(x, z)).toBeNull();
      expect(build.recipe.generated.pads.some(({ polygon, height }) => padWeight({ polygon, height, falloff: 0 }, x, z) > 0)).toBe(false);
      expect(river === null || river.distance > river.course.width / 2).toBe(true);
      expect(lake === null || lake.inside < 0).toBe(true);
      expect(y).toBeGreaterThan(build.ground.ocean!.surfaceLevel);
    }
    expect(build.groups.find(({ assetId }) => assetId === PLACEHOLDER_ASSET_ID)?.placements.some(({ role }) => role === "geology.cliff")).toBe(true);
    expect(build.deferred).toContainEqual(expect.stringMatching(/^geology formations placed as placeholders/));
  }, 60_000);

  test("natural Meadow soil trades only grass and dirt bytes in the baked world", () => {
    const brief = smallBrief();
    const cover = normalizeGroundCover(packData(brief.cover!.file)).cover!;
    delete cover.soilPattern;
    const before = buildWorldFromBrief({
      brief,
      profile: resolvedRegionProfile(packData(brief.regionProfile!), roadRecipes()),
      cover,
      assetIdForFile: () => null,
    });
    const after = build(brief);
    expect(after.def.splines).toEqual(before.def.splines);
    const grass = cover.layers.findIndex(({ id }) => id === cover.roles.open);
    const soil = cover.layers.findIndex(({ id }) => id === cover.roles.pad);
    const fixed = cover.layers.map((_, index) => index).filter((index) => index !== grass && index !== soil);
    let changed = false;
    for (const [key, tile] of after.tiles) {
      const original = before.tiles.get(key)!;
      expect(tile.heights).toEqual(original.heights);
      for (let vertex = 0; vertex < tile.size ** 2; vertex++) {
        for (const layer of fixed) {
          if (terrainTileLayerWeight(tile, layer, vertex) !== terrainTileLayerWeight(original, layer, vertex)) {
            throw new Error(`Unexpected change in ${cover.layers[layer]!.id} at tile ${key}, vertex ${vertex}`);
          }
        }
        changed ||= terrainTileLayerWeight(tile, soil, vertex) !== terrainTileLayerWeight(original, soil, vertex);
      }
    }
    expect(changed).toBe(true);
  });

  test("a generated row without output is a role-coloured placeholder; one with output shares its prototypes", () => {
    const brief = smallBrief();
    const without = build(brief);
    const rocks = without.groups.find((group) => group.assetId === PLACEHOLDER_ASSET_ID)!.placements.filter((placement) => placement.role === "prop.rock");
    expect(rocks.length).toBeGreaterThan(0);
    expect(rocks.every((rock) => rock.color === "#f5cf3a")).toBe(true);
    expect(without.deferred.some((line) => line.startsWith("generated models with no output, placed as placeholders: prop.rock"))).toBe(true);

    const withModels = build(brief, GENERATED);
    const groups = [1, 2].map((digit) => withModels.groups.find((group) => group.assetId === `ast_${"0".repeat(31)}${digit}`)!.placements);
    expect(groups.flat().map((placement) => placement.id).sort()).toEqual(rocks.map((placement) => placement.id).sort());
    expect(groups.every((group) => group.length > 0 && group.every((placement) => placement.color === undefined))).toBe(true);
    const rejected = build(brief, (recipe) => ({ ...GENERATED(recipe)!, state: "rejected", approval: "rejected", placements: [], foliageTypes: [], youngFoliageTypes: [] }));
    expect(rejected.deferred.some((line) => line.startsWith("generated models rejected on a family sheet, placed as placeholders: prop.rock"))).toBe(true);
    expect(rejected.foliage).toEqual([]);
    expect(rejected.review).toEqual([]);
    const pending = build(brief, (recipe) => ({ ...GENERATED(recipe)!, approval: "changed" }));
    expect(pending.review).toContain("Recipe (changed)");
  });

  test("each settlement gets one generated tree near its centre, clear of the buildings and roads", () => {
    const brief = smallBrief();
    const result = build(brief, GENERATED);
    const trees = result.groups.filter((group) => group.assetId.startsWith("plant:")).flatMap((group) => group.placements);
    expect(trees.map((tree) => tree.id)).toEqual(brief.settlements.map((settlement) => `${settlement.id}-tree`));
    for (const tree of trees) {
      const [x, , z] = tree.position;
      expect(result.recipe.generated.pads.every((pad) => padWeight({ polygon: pad.polygon, height: 0, falloff: 3 }, x, z) === 0)).toBe(true);
      const site = result.recipe.generated.sites[0]!;
      expect(Math.hypot(x - site.center[0], z - site.center[1])).toBeLessThan(120);
    }
    // Species share the trees by their ids: the same ones every build, more than one kind over many settlements.
    const many = { ...brief, props: Array.from({ length: 40 }, (_, index) => ({ id: `tree-${index}`, role: "vegetation.tree", at: [index, 0] as [number, number], rotationDeg: 0, scale: 1, collision: true })) } as WorldBrief;
    const kinds = build(many, GENERATED).groups.filter((group) => group.assetId.startsWith("plant:"));
    expect(kinds.length).toBeGreaterThan(5);
    expect(kinds).toEqual(build(many, GENERATED).groups.filter((group) => group.assetId.startsWith("plant:")));
    const bare = { ...brief, models: brief.models.filter((model) => model.role !== "vegetation.tree") };
    expect(build(bare, GENERATED).groups.some((group) => group.assetId.startsWith("plant:"))).toBe(false);
  });

  test("the cover's plants become foliage rules; a plant without a foliage type is reported", () => {
    const brief = smallBrief();
    const cover = normalizeGroundCover(packData(brief.cover!.file)).cover!;
    const result = build(brief, GENERATED);
    const grown = cover.plants.filter((plant) => plant.recipe !== undefined);
    expect(grown.length).toBeGreaterThan(3);
    expect(result.foliage.map((rule) => rule.id)).toEqual(grown.flatMap((plant) => (plant.prototypes === 1 ? [plant.id] : [plant.id, `${plant.id}-2`])));
    for (const rule of result.foliage) {
      const plant = grown.find((entry) => rule.id === entry.id || rule.id === `${entry.id}-2`)!;
      const type = plant.age === "young" ? "e" : "f";
      expect(rule.foliageTypeId.startsWith(`ast_${type.repeat(31)}`)).toBe(true);
      // Its own density, whole or as its share of the stand's.
      expect(rule.stand ? rule.density * (rule.stand.to - rule.stand.from) : rule.density).toBeCloseTo(plant.density / (plant.prototypes === 1 ? 1 : 2), 6);
    }
    // A stand: one seed and density, its shares end to end; the other rules' seeds differ.
    const wood = result.foliage.filter((rule) => rule.seed === cover.stands[0]!.seed);
    expect(wood.length).toBeGreaterThan(6);
    expect(new Set(wood.map((rule) => rule.density)).size).toBe(1);
    expect([wood[0]!.stand!.from, wood.at(-1)!.stand!.to]).toEqual([0, 1]);
    wood.slice(1).forEach((rule, index) => expect(rule.stand!.from).toBe(wood[index]!.stand!.to));
    expect(wood.some((rule) => rule.stand!.far > 0 && rule.stand!.tint > 0)).toBe(true);
    expect(wood.every((rule) => rule.stand!.far > 0 || rule.stand!.tint === 0)).toBe(true);
    const alone = result.foliage.filter((rule) => !rule.stand);
    expect(new Set(alone.map((rule) => rule.seed)).size).toBe(alone.length);
    expect(result.foliage.every((rule) => cover.layers.some((layer) => layer.id === rule.layerId) && isId(rule.foliageTypeId, "asset"))).toBe(true);
    const without = build(brief);
    expect(without.foliage).toEqual([]);
    expect(without.deferred).toContain(`foliage: no foliage type yet for ${cover.plants.map((plant) => plant.id).join(", ")}`);
  });

  test("the river becomes a terrain-linked actor while missing foliage is reported", () => {
    const result = build(smallBrief());
    expect(result.ground.courses).toHaveLength(1);
    const { level } = worldLevel(result, { levelId: "lvl_0123456789abcdef0123456789abcdef", terrainId: "trial" });
    const terrain = level.actors[0]!;
    expect(level.actors).toContainEqual(expect.objectContaining({
      parent: terrain.id,
      spatiallyLoaded: false,
      components: { water: { type: "forge.river@2", terrain: terrain.id, spline: result.ground.courses[0]!.id } },
    }));
    expect(result.deferred).toContainEqual(expect.stringMatching(/^foliage: /));
    expect(result.deferred.some((line) => line.startsWith("light and sky"))).toBe(false);
  });
});
