import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildAssetIndex, decodeFoliageCell } from "../../src/core/index.ts";
import { forgeAssetId, forgeLevelId } from "../../src/engine/forgeImport/ids.ts";
import { createFlatWorldTerrain } from "../../src/engine/terrain/worldTerrainCreate.ts";
import { projectIndexRoots } from "../assets/engineContent.ts";
import { loadEngineRegistry } from "../assets/engineRegistry.ts";
import { scanRoots } from "../assets/scan.ts";
import { createProject } from "../project/create.ts";
import { materialTextureIds } from "./assetPlan.ts";
import { compareImport, formatComparison, unexplained } from "./compare.ts";
import { openForgeSource } from "./forgeSource.ts";
import { runForgeImport, relabel } from "./importRun.ts";
import { provenanceOf, PROJECT_LICENSE, UNVERIFIED_LICENSE } from "./provenance.ts";
import { formatImportReport } from "./report.ts";

const engineRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const LEVEL = "layouts/Valley.level.json";
let base: string;
let forge: string;
let project: string;

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** A GLB container with only a JSON chunk: enough for the material slot count. */
function glb(gltf: unknown): Uint8Array {
  const body = new TextEncoder().encode(JSON.stringify(gltf));
  const padded = Math.ceil(body.byteLength / 4) * 4;
  const bytes = new Uint8Array(20 + padded).fill(0x20, 20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.byteLength, true);
  view.setUint32(12, padded, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(body, 20);
  return bytes;
}
async function put(path: string, content: string | Uint8Array): Promise<void> {
  await mkdir(dirname(join(forge, path)), { recursive: true });
  await writeFile(join(forge, path), content);
}

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "forge-import-"));
  forge = join(base, "public");
  project = join(base, "game");
  await createProject({ engineRoot, target: project, id: "importgame" });
  const asset = (id: string, assetType: string, path: string, license: string, source?: Record<string, unknown>) =>
    ({ id, assetType, path, license, ...(source ? { source } : {}) });
  const actor = (components: unknown[]) => json({ schema: 1, type: "actor", name: "BP", variables: [], components });
  await put("assets/actors/Hut.actor.json", actor([{ id: "body", component: "StaticMeshComponent", props: { assetId: "fern" }, parent: "root" }]));
  await put("assets/actors/Marker.actor.json", actor([{ id: "root", component: "Transform", props: {} }]));
  await put("assets/manifest.json", json({
    version: 1,
    assets: [
      asset("rock", "staticMesh", "assets/meshes/Rock.glb", "Unknown", { origin: "Low Poly Forest Tree Pack", path: "Tree_Pack.blend" }),
      asset("cabin", "staticMesh", "assets/world-builder/structures/wp-cabin.glb", "Project-local pilot greybox"),
      asset("road", "staticMesh", "assets/meshes/Road.glb", "CC0", { origin: "forge" }),
      asset("m-rock", "material", "assets/materials/Rock.material.json", "Unknown"),
      asset("t-rock", "texture", "assets/textures/T_Rock.png", "AI-generated project asset"),
      asset("t-sand", "texture", "assets/textures/T_Sand.png", "CC0-1.0", { origin: "https://polyhaven.com/a/gravelly_sand" }),
      asset("grass", "staticMesh", "assets/kenney-nature-kit/grass.glb", "CC0", { origin: "Kenney" }),
      asset("beep", "sound", "assets/sounds/Beep.wav", "Project-local placeholder; replace before distribution if needed"),
      asset("bt", "behaviorTree", "assets/ai/Patrol.behavior.json", "Unknown"),
      asset("ft-fern", "foliageType", "assets/foliage/Fern.foliagetype.json", "Project-local pilot data"),
      asset("fern", "staticMesh", "assets/meshes/Fern.glb", "CC0", { origin: "forge" }),
      asset("crate", "staticMesh", "assets/meshes/Crate.test.glb", "CC0", { origin: "forge" }),
      asset("panel", "staticMesh", "assets/meshes/Panel.glb", "CC0", { origin: "forge" }),
      asset("hut", "prefab", "assets/actors/Hut.actor.json", "CC0", { origin: "forge" }),
      asset("marker", "prefab", "assets/actors/Marker.actor.json", "CC0", { origin: "forge" }),
    ],
  }));
  for (const path of ["assets/world-builder/structures/wp-cabin.glb", "assets/meshes/Road.glb",
    "assets/textures/T_Rock.png", "assets/textures/T_Sand.png", "assets/sounds/Beep.wav", "assets/meshes/Fern.glb"]) {
    await put(path, new Uint8Array([1, 2, 3, path.length]));
  }
  // Two materials on two primitives, the second also on a child node: two slots.
  await put("assets/meshes/Rock.glb", glb({
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, children: [1] }, { mesh: 1 }],
    meshes: [{ primitives: [{ material: 1 }, { material: 0 }] }, { primitives: [{ material: 1 }] }],
  }));
  await put("assets/meshes/Rock.materials.json", json({ schema: 1, slots: ["m-rock", "", "m-gone"] }));
  await put("assets/meshes/Rock.uvw.json", json({ schema: 1, mapType: "box", scale: [-2, 1, 1] }));
  await put("assets/meshes/Rock.vertexcolors.json", json({
    schema: 1, type: "vertexColors", target: "asset", meshes: [{ meshName: "Rock", primitiveIndex: 0, vertexCount: 1, colors: [1, 0, 0, 2] }],
  }));
  await put("assets/meshes/Rock.collision.json", json({ schema: 1 }));
  await put("assets/materials/Rock.material.json", json({ schema: 1, type: "material", baseColorTexture: "t-rock", layerBlend: { layer1: { normalTexture: "t-sand" } } }));
  await put("assets/meshes/Crate.test.glb", glb({}));
  await put("assets/meshes/Crate.test.fracture.json", json({
    version: 1, source: "voronoi", seed: 7, interiorMaterialId: "m-gone", breakSound: "beep",
  }));
  await put("assets/meshes/Crate.test.deformable.json", json({ version: 99 }));
  await put("assets/meshes/Panel.glb", glb({}));
  await put("assets/meshes/Panel.fracture.json", json({ version: 1, source: "voronoi", interiorMaterialId: "m-rock" }));
  await put("assets/meshes/Panel.deformable.json", json({ version: 1, mode: "impact", fullImpulse: 6000 }));

  const { def } = createFlatWorldTerrain({ name: "Valley", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -10, heightMax: 10 });
  await put("layouts/Valley.landscapes/valley.terrain.json", json(def));
  for (const tile of def.tiles) await put(`layouts/Valley.landscapes/valley.tiles/${tile.key}.tile.bin`, new Uint8Array([7, 7, tile.key.length]));
  await put("layouts/Valley.landscapes/valley.global.bin", new Uint8Array([9, 9]));
  await put(LEVEL, json({
    schema: 1, name: "Valley", loadGroups: [], characters: [],
    worldSettings: { partition: { enabled: true, grids: { main: { cellSize: 128, loadRange: 384 } } }, viewDistance: 2000 },
    worldCells: ["0_0"],
    lights: [{ type: "directional" }],
    heightFog: { mode: "exp", color: "#80bdff", density: 0.001 },
    landscapes: [{ id: "valley", position: [0, 0, 0], dataRef: "layouts/Valley.landscapes/valley.terrain.json", name: "Valley Terrain", material: "m-rock" }],
    instances: [
      { assetId: "marker:playerStart", placements: [{ position: [1, 2, 3], name: "Player Start" }] },
      { assetId: "shape:cube", placements: [{ id: "house-1", role: "building.house", position: [10, 0, 10], color: "#ff0000" }] },
      { assetId: "grass", placements: [{ position: [3, 0, 3] }] },
      { assetId: "ghost", placements: [{ position: [4, 0, 4] }] },
    ],
  }));
  await put("layouts/Valley.cells/main/0_0.cell.json", json({
    schema: 1, type: "worldCell", grid: "main", key: "0_0",
    instances: [{ assetId: "rock", placements: [
      { id: "rock-1", role: "prop.rock", position: [20, 0, 20], fracture: { enabled: false }, color: "#00FF00", castShadow: true, materialSlot: "m-rock" },
      { id: "rock-2", position: [22, 0, 20], materialSlot: "m-gone" },
    ] }],
  }));
  await put("layouts/Valley.worldbrief.json", json({
    schema: 1, type: "worldBrief", id: "valley", name: "Valley",
    regionProfile: "layouts/Valley.regionprofile.json",
    reference: { image: "layouts/Valley.reference.png", view: "topDown" },
    models: [{ role: "building.cabin", source: "blender", file: "assets/world-builder/structures/wp-cabin.glb" }],
  }));
  await put("layouts/Valley.regionprofile.json", json({ schemaVersion: 1, id: "valley", label: "Valley", roads: { collector: { meshAsset: "road" } } }));
  await put("layouts/Valley.reference.png", new Uint8Array([5, 5]));
  await put("layouts/Valley.worldrecipe.json", json({
    schemaVersion: 1, recipeId: "valley", seed: 3, regionProfile: "layouts/Valley.regionprofile.json",
    ownership: { placements: { "rock-1": { stage: "scatter", outputHash: "abc" } }, splines: {}, foliageRules: {}, protectedRegions: [] },
  }));
  await put("assets/foliage/Fern.foliagetype.json", json({
    schema: 1, type: "foliageType", name: "Fern", meshAssetId: "fern", radius: 1.2, scaleMin: [0.4, 0.4, 0.4], scaleMax: [0.7, 0.7, 0.7],
    alignToNormal: true, slopeMax: 35, castShadow: false, receiveShadow: true, cullEnd: 150, sway: { amplitude: 0.12, height: 1, frequency: 0.8 },
  }));
  // Partitioned: the painted instances sit in the cell files `foliageCells` lists.
  await put("layouts/Valley.foliage.json", json({
    schema: 1, type: "foliage",
    groups: [
      { id: "ferns", foliageTypeId: "ft-fern", target: { kind: "landscape", id: "valley" }, instances: [] },
      { id: "on-rock", foliageTypeId: "ft-fern", target: { kind: "staticMesh", id: "rock" }, instances: [] },
      { id: "ghosts", foliageTypeId: "ft-gone", target: { kind: "landscape", id: "valley" }, instances: [] },
    ],
    landscapeRules: [
      { id: "meadow-fern", landscapeId: "valley", layerId: "meadow", foliageTypeId: "ft-fern", density: 0.02, minWeight: 0.5, seed: 105, slopeMax: 30 },
      { id: "elsewhere", landscapeId: "other", layerId: "meadow", foliageTypeId: "ft-fern" },
    ],
    foliageCells: ["0_0", "1_0"],
  }));
  await put("layouts/Valley.cells/foliage/0_0.foliage.json", json({ schema: 1, type: "foliageCell", key: "0_0", groups: [
    { id: "ferns", instances: [{ position: [3, 0, 4], rotation: [0, 45, 0], scale: [0.5, 0.5, 0.5], seed: 11 }, { position: [6, 0, 4], scale: [0.6, 0.6, 0.6] }] },
    { id: "on-rock", instances: [{ position: [20, 1, 20], rotation: [0, 0, 0], scale: [0.4, 0.4, 0.4], normal: [0, 1, 0], seed: 2 }] },
    { id: "ghosts", instances: [{ position: [1, 0, 1] }] },
  ] }));
  await put("layouts/Valley.cells/foliage/1_0.foliage.json", json({ schema: 1, type: "foliageCell", key: "1_0", groups: [
    { id: "ferns", instances: [{ position: [200, 0, 10], scale: [0.7, 0.7, 0.7], seed: 4 }] },
  ] }));
  await put("layouts/Other.level.json", json({ schema: 1, name: "Other", loadGroups: [], characters: [], instances: [] }));
  await put("layouts/Other.worldbrief.json", json({ schema: 1, type: "worldBrief", id: "other", name: "Other", regionProfile: "layouts/Valley.regionprofile.json" }));
});

afterAll(async () => {
  await rm(base, { recursive: true, force: true });
});

const run = (extra: Partial<Parameters<typeof runForgeImport>[0]> = {}) =>
  runForgeImport({ engineRoot, projectRoot: project, forgeRoot: forge, levels: [LEVEL], ...extra });
const read = async (path: string) => JSON.parse(await readFile(join(project, path), "utf8")) as Record<string, unknown>;

describe("provenance table", () => {
  test("rules decide the licence from the path and the manifest; an unknown licence is imported unverified", () => {
    expect(provenanceOf({ path: "assets/kenney-nature-kit/grass.glb", license: "CC0" }).kind).toBe("excluded");
    expect(provenanceOf({ path: "assets/x/a.glb", license: "Unknown", source: { origin: "Quaternius" } }).kind).toBe("excluded");
    expect(provenanceOf({ path: "assets/vehicles/gaz52/gaz-52_base.glb", license: "CC-BY-4.0" })).toMatchObject({
      rule: "gaz52", provenance: { license: "CC-BY-4.0", source: { origin: "Sketchfab", author: "Vebis_V_stolb_GT" } },
    });
    expect(provenanceOf({ path: "assets/t.png", license: "CC0-1.0", source: { origin: "https://polyhaven.com/a/x" } }))
      .toMatchObject({ provenance: { license: "CC0-1.0", source: { origin: "Poly Haven", url: "https://polyhaven.com/a/x" } } });
    expect(provenanceOf({ path: "assets/t.webp", license: "Project-local Imagen candidate A", source: { origin: "ThreeAges" } }))
      .toMatchObject({ rule: "three-ages", provenance: { license: PROJECT_LICENSE } });
    expect(provenanceOf({ path: "assets/t.png", license: "Project-local generated texture", source: { origin: "OpenAI imagegen" } }))
      .toMatchObject({ rule: "ai-generated", provenance: { source: { origin: "ai-generated" } } });
    expect(provenanceOf({ path: "assets/a.wav", license: "Project-local placeholder" })).toMatchObject({ rule: "project-local", provenance: { source: { origin: "authored" } } });
    expect(provenanceOf({ path: "assets/car.glb", license: "CC0", source: { origin: "Forge" } })).toMatchObject({ provenance: { license: "CC0-1.0", source: { origin: "authored" } } });
    expect(provenanceOf({ path: "assets/d/t.png", license: "Unknown" })).toMatchObject({
      rule: "unverified", provenance: { license: UNVERIFIED_LICENSE, source: { origin: "Forge WebGL manifest: no source (license: Unknown)" } },
    });
  });

  test("materials name textures under any *Texture key; relabel swaps exact strings only", () => {
    expect(materialTextureIds({ baseColorTexture: "a", normalTexture: null, layerBlend: { l: { aoTexture: "b" } }, name: "c" })).toEqual(["a", "b"]);
    expect(relabel({ a: "x", b: ["x", "xy"], c: 1 }, new Map([["x", "y"]]))).toEqual({ a: "y", b: ["y", "xy"], c: 1 });
  });
});

describe("import:forge", () => {
  test("a dry run plans and reports without writing", async () => {
    const result = await run({ dryRun: true });
    expect(result.written).toEqual([]);
    expect(await readdir(join(project, "content")).then((names) => names.includes("forge"))).toBe(false);
    const report = formatImportReport(result);
    expect(report).toContain("lights 1; environment 0; puddles 0); source cells");
    expect(report).not.toContain("| `lights` |");
    expect(report).toContain("| `instances[].fracture` | 1 | 8 |");
    expect(report).not.toContain("`worldSettings.viewDistance`");
    expect(report).not.toContain("| `worldSettings` |");
    expect(report).toContain("| `instances[].materialSlot=m-gone` | 1 |");
    expect(report).toContain("Static shadow switch (`worldSettings.staticObjectsCastShadow`): off");
    expect(report).toContain("converted into the model's import settings: .materials.json 1, .uvw.json 1, .vertexcolors.json 1, .collision.json 1");
    expect(report).toContain("rock materials → m-gone");
    expect(report).not.toContain("Valley.foliage.json → phase");
    expect(report).toContain("- Foliage: landscape rules 1 → `forge.landscapeFoliage`; painted instances 4 → `foliage.json` (on static meshes 1); "
      + "rule elsewhere left out (no landscape other); 1 instances of ft-gone left out (no foliage type in the target); 1 paint-time normals not kept");
    expect(report).toContain("grass (no Kenney or Quaternius content");
  });

  test("writes the level, its terrain, sidecars and the assets it uses; the project's index has no issue", async () => {
    const result = await run();
    const [level] = result.levels;
    expect(level!.folder).toBe("content/levels/Valley");
    expect(level!.report.converted).toMatchObject({
      placements: 3, placeholders: 1, meshes: 2, playerStarts: 1, terrains: 1, heightFog: 1, sourceCells: 1, staticCastShadow: false,
    });
    expect(level!.report.missingAssets).toEqual([{ assetId: "ghost", placements: 1 }, { assetId: "grass", placements: 1 }]);
    expect([...result.plan.imported.keys()].sort()).toEqual(["cabin", "fern", "ft-fern", "m-rock", "road", "rock", "t-rock", "t-sand"]);
    expect([...result.plan.deferred.keys()]).toEqual([]);
    expect([...result.plan.unknownIds].sort()).toEqual(["ft-gone", "ghost", "m-gone"]);
    expect(result.missingReferences).toEqual([{ in: "rock", slot: "materials", id: "m-gone" }]);
    expect(Object.fromEntries(result.plan.sidecars)).toEqual({ ".materials.json": 1, ".uvw.json": 1, ".vertexcolors.json": 1, ".collision.json": 1 });

    expect((await read("content/levels/Valley/level.json")).id).toBe(forgeLevelId(LEVEL));
    const cell = await read("content/levels/Valley/cells/0_0.json");
    type Actor = { name: string; components: Record<string, Record<string, unknown>> };
    const rock = (cell.actors as Actor[]).find((actor) => actor.name === "prop.rock")!;
    const rock2 = (cell.actors as Actor[]).find((actor) => actor.name === "rock-2")!;
    expect(rock.components.mesh).toMatchObject({
      type: "forge.staticMesh@2", mesh: forgeAssetId("rock"), materials: [forgeAssetId("m-rock"), forgeAssetId("m-rock")], color: "#00ff00", castShadow: true,
    });
    // Forge's static shadow switch is off in this level (absent): a placement that does not say casts none.
    expect(rock2.components.mesh).toMatchObject({ materials: [], color: null, castShadow: false });
    expect(rock.components.role).toMatchObject({ role: "prop.rock", stage: "scatter" });
    const persistent = await read("content/levels/Valley/level.json");
    const terrain = (persistent.actors as Actor[]).find((actor) => actor.components.terrain)!;
    expect(terrain.components.terrain).toMatchObject({ type: "forge.terrain@2", material: forgeAssetId("m-rock") });
    expect(terrain.components.foliage).toEqual({
      type: "forge.landscapeFoliage@1",
      rules: [{
        id: "meadow-fern", layer: "meadow", foliageType: forgeAssetId("ft-fern"), density: 0.02, minWeight: 0.5, seed: 105,
        height: { enabled: false, min: -10000, max: 10000, falloff: 0 }, slope: { min: 0, max: 30, falloff: 0 }, noise: { amount: 0, scale: 20 }, edgeScale: 1, groundRadius: 0,
        edge: { fadeIn: 0, maxWeight: 1, fadeOut: 0 }, stand: { enabled: false, from: 0, to: 1, patch: 0, reach: 0, far: 0, tint: 0, detail: 1, speciesFrom: -1, speciesTo: -1 },
        cluster: { enabled: false, spacing: 8, radius: 2, invert: false, maskSeed: -1, oneSpecies: false }, avoidPaint: [],
      }],
    });
    expect(await read("content/forge/foliage/Fern.foliagetype.json")).toMatchObject({
      schema: "forge.foliageType/1", id: forgeAssetId("ft-fern"), mesh: forgeAssetId("fern"), radius: 1.2, scaleMin: 0.4, scaleMax: 0.7,
      slopeMax: 35, castShadow: false, cullEnd: 150, heightLimit: { enabled: false }, sway: { enabled: true, source: "height", amplitude: 0.12, frequency: 0.8 },
      lods: [],
    });
    expect(await read("content/levels/Valley/foliage.json")).toEqual({
      schema: "forge.levelFoliage/1", level: forgeLevelId(LEVEL), cellSize: 128, types: [forgeAssetId("ft-fern")],
      cells: [{ key: "0_0", counts: [3] }, { key: "1_0", counts: [1] }],
    });
    const [ferns] = decodeFoliageCell(await readFile(join(project, "content/levels/Valley/foliage/0_0.bin")), [3]);
    expect([...ferns!.positions]).toEqual([3, 0, 4, 6, 0, 4, 20, 1, 20]);
    expect([...ferns!.scales].map((scale) => Number(scale.toFixed(3)))).toEqual([0.5, 0.6, 0.4]);
    expect(ferns!.seeds[0]).toBe(11);
    expect(await read("content/forge/meshes/Rock.glb.meta.json")).toMatchObject({
      id: forgeAssetId("rock"), type: "forge.model@2", license: UNVERIFIED_LICENSE,
      import: {
        materials: [forgeAssetId("m-rock"), null, null],
        uvw: { mapType: "box", position: [0, 0, 0], rotation: [0, 0, 0], scale: [2, 1, 1] },
        vertexColors: [{ meshName: "Rock", primitiveIndex: 0, vertexCount: 1, colors: [1, 0, 0, 1], positions: [] }],
      },
      source: { origin: "Forge WebGL manifest: Low Poly Forest Tree Pack, Tree_Pack.blend (license: Unknown)" },
    });
    expect(await read("content/forge/textures/T_Sand.png.meta.json")).toMatchObject({
      type: "forge.texture@2", license: "CC0-1.0", import: { anisotropy: 8, mipmaps: true },
    });
    const material = await read("content/forge/materials/Rock.material.json");
    expect(material).toMatchObject({
      schema: "forge.material/1", id: forgeAssetId("m-rock"), baseColorTexture: forgeAssetId("t-rock"), roughness: 0.8,
      layerBlend: { enabled: true, layer1: { normalTexture: forgeAssetId("t-sand") } }, normalMotion: { enabled: false }, sway: { enabled: false },
    });
    expect(material.name).toBeUndefined();
    expect(await readFile(join(project, "content/levels/Valley/terrain/valley.tiles/1_0.tile.bin"))).toEqual(Buffer.from([7, 7, 3]));

    const brief = (await read("content/levels/Valley/Valley.worldbrief.json")).data as Record<string, unknown>;
    expect(brief.regionProfile).toBe("content/levels/Valley/Valley.regionprofile.json");
    expect(brief.models).toEqual([{ role: "building.cabin", source: "blender", file: "content/forge/world-builder/structures/wp-cabin.glb" }]);
    const profile = (await read("content/levels/Valley/Valley.regionprofile.json")).data as { roads: { collector: { meshAsset: string } } };
    expect(profile.roads.collector.meshAsset).toBe(forgeAssetId("road"));
    const recipe = (await read("content/levels/Valley/Valley.worldrecipe.json")).data as Record<string, unknown>;
    expect(recipe).toMatchObject({ regionProfile: "content/levels/Valley/Valley.regionprofile.json", generatedBy: { placements: {}, splines: {} } });
    expect(recipe.ownership).toBeUndefined();

    const registry = await loadEngineRegistry(engineRoot);
    const manifest = await read("forge.project.json") as unknown as { contentRoots: string[]; contentPacks: string[] };
    const scan = await scanRoots(projectIndexRoots(engineRoot, project, manifest));
    expect(buildAssetIndex(scan.files, { strict: true, registry }).issues).toEqual([]);
  });

  test("a content pack takes assets only, into content/packs/<id>/", async () => {
    const pack = { engineRoot, forgeRoot: forge, pack: "starter" };
    await expect(runForgeImport({ ...pack, levels: [LEVEL] })).rejects.toThrow(/assets only/);
    await expect(runForgeImport({ ...pack, projectRoot: project, levels: [] })).rejects.toThrow(/not both/);
    const dry = await runForgeImport({ ...pack, levels: [], assets: ["beep", "m-rock", "bt"], dryRun: true });
    expect([...dry.plan.imported.keys()].sort()).toEqual(["beep", "m-rock", "t-rock", "t-sand"]);
    expect(dry.plan.deferred.get("bt")?.phase).toBe("- (K12)");
    expect(formatImportReport(dry)).toContain("behaviorTree → - (K12) 1");
  });

  test("an actor brings its models and becomes a class; one with nothing to show is reported, not counted", async () => {
    const dry = await runForgeImport({ engineRoot, forgeRoot: forge, projectRoot: project, levels: [], assets: ["hut", "marker"], dryRun: true });
    expect([...dry.plan.imported.keys()].sort()).toEqual(["fern", "hut", "marker"]);
    const report = formatImportReport(dry);
    expect(report).toContain("- Imported: 2 (forge.actorClass 1, forge.model 1)");
    expect(report).toContain("- Actors not converted: marker (nothing to show).");
  });

  test("the acceptance count matches source and target, every difference with its reason", async () => {
    const result = await run({ force: true });
    const tables = compareImport(project, await openForgeSource(forge), result);
    const rows = (await tables).get(`${LEVEL} → content/levels/Valley`)!;
    expect(unexplained(await tables)).toEqual([]);
    expect(rows.find((row) => row.what.startsWith("model placements →"))).toEqual({
      what: "model placements → forge.staticMesh", source: 4, target: 2, note: "no model in the target: ghost 1, grass 1",
    });
    expect(rows.find((row) => row.what.startsWith("placements casting no shadow"))).toMatchObject({ source: 2, target: 2, note: "" });
    expect(rows.find((row) => row.what.startsWith("model placement colours"))).toMatchObject({ source: 1, target: 1, note: "" });
    expect(rows.find((row) => row.what.startsWith("model materialSlot"))).toMatchObject({
      source: 2, target: 1, note: "material or model slots not in the target (report)",
    });
    expect(rows.find((row) => row.what.startsWith("landscape materials"))).toMatchObject({ source: 1, target: 1, note: "" });
    expect(rows.find((row) => row.what === "cells")).toMatchObject({ source: 1, target: 1, note: "" });
    expect(rows.find((row) => row.what.startsWith("painted foliage instances"))).toMatchObject({
      source: 5, target: 4, note: "no foliage type in the target: ft-gone 1",
    });
    expect(rows.find((row) => row.what.startsWith("foliage landscape rules"))).toMatchObject({
      source: 2, target: 1, note: "elsewhere: no landscape other",
    });
    expect(formatComparison(await tables)).toContain("| shape placements → forge.shape | 1 | 1 | = |");
  });

  test("a sidecar two levels share is written once, where it lands first", async () => {
    const dry = await run({ levels: [LEVEL, "layouts/Other.level.json"], dryRun: true });
    expect(dry.levels[0]!.sidecars).toContain("content/levels/Valley/Valley.regionprofile.json");
    expect(dry.levels[1]!.sidecars).toEqual(["content/levels/Other/Other.worldbrief.json"]);
  });

  test("a second run needs --force and writes the same bytes", async () => {
    await expect(run()).rejects.toThrow(/pass --force/);
    const files = ["cells/0_0.json", "level.json", "foliage.json", "foliage/0_0.bin", "foliage/1_0.bin"].map((name) => join(project, "content/levels/Valley", name));
    const before = await Promise.all(files.map((file) => readFile(file)));
    const again = await run({ force: true });
    expect(again.removed).toEqual([]);
    expect(await Promise.all(files.map((file) => readFile(file)))).toEqual(before);
  });

  test("WES v2 imports cover and sparse wind priority; --compare detects lost cover or wind values", async () => {
    const sourcePath = join(forge, LEVEL);
    const before = await readFile(sourcePath, "utf8");
    const layout = JSON.parse(before);
    layout.worldSettings.wind = { directionDeg: 270, strength: .4, gust: .2 };
    layout.worldEnvironment = { surface: { snowCoverage: .45, wetness: .7, snowMinAltitude: 30, snowColor: "#ddeeFF" },
      wind: { strength: .8 }, weather: { preset: "rain", intensity: 1 } };
    await writeFile(sourcePath, json(layout));
    try {
      const result = await run({ force: true });
      const source = await openForgeSource(forge);
      const tables = await compareImport(project, source, result);
      expect(unexplained(tables)).toEqual([]);
      const path = join(project, "content/levels/Valley/level.json");
      const target = JSON.parse(await readFile(path, "utf8"));
      const wes = target.actors.find((actor: { components: { environment?: unknown } }) => actor.components.environment).components.environment;
      expect(wes).toMatchObject({ type: "forge.worldEnvironment@3",
        surface: { snowCoverage: .45, wetness: .7, snowAltitudeEnabled: true, snowMinAltitude: 30, snowColor: "#ddeeff" },
        wind: { useLevelWind: false, directionDeg: 270, strength: .8, gust: .2 } });
      expect(result.levels[0]!.report.notConverted.some((entry) => /worldEnvironment\.(surface|wind)$|worldSettings.wind/.test(entry.field))).toBe(false);
      expect(formatImportReport(result)).toContain("WES v2: surface 1, wind 1; level wind 1");
      target.settings.wind.strength = .01;
      wes.surface.wetness = 0;
      await writeFile(path, json(target));
      const lost = unexplained(await compareImport(project, source, result));
      expect(lost.some((entry) => entry.includes("level wind values"))).toBe(true);
      expect(lost.some((entry) => entry.includes("WES surface values"))).toBe(true);
    } finally {
      await writeFile(sourcePath, before);
    }
  });
});

test("imports damage sidecars next to their models with stable bytes and reports unavailable references", async () => {
  const options = { levels: [], assets: ["crate", "panel", "beep", "m-rock"] };
  const fracturePath = "content/forge/meshes/Crate.test.fracture.json";
  const panelFracturePath = "content/forge/meshes/Panel.fracture.json";
  const deformablePath = "content/forge/meshes/Panel.deformable.json";
  const result = await run(options);
  assert.deepEqual(result.damageSidecars.assets, [fracturePath, panelFracturePath, deformablePath]);
  const crate = await read("content/forge/meshes/Crate.test.glb.meta.json");
  const panel = await read("content/forge/meshes/Panel.glb.meta.json");
  const fracture = await read(fracturePath);
  const deformable = await read(deformablePath);
  assert.equal(crate.id, forgeAssetId("crate"));
  assert.equal(panel.id, forgeAssetId("panel"));
  assert.equal(fracture.schema, "forge.fracture/1");
  assert.equal(fracture.model, crate.id);
  assert.equal(fracture.seed, 7);
  assert.equal(fracture.interiorMaterial, null);
  assert.equal(fracture.breakSound, null);
  assert.equal((await read(panelFracturePath)).interiorMaterial, forgeAssetId("m-rock"));
  assert.equal(deformable.schema, "forge.deformable/1");
  assert.equal(deformable.model, panel.id);
  assert.equal(deformable.fullImpulse, 6000);
  assert.equal(result.written.includes("content/forge/meshes/Crate.test.deformable.json"), false);
  const report = formatImportReport(result);
  assert.match(report, /interiorMaterial: unresolved Forge asset "m-gone"/);
  assert.match(report, /breakSound: expected forge\.audio for "beep", found forge\.sound/);
  assert.match(report, /Crate\.test\.deformable\.json: Forge damage converter rejected the sidecar/);

  const files = result.damageSidecars.assets.map((path) => join(project, path));
  const before = await Promise.all(files.map((file) => readFile(file)));
  await run(options);
  assert.deepEqual(await Promise.all(files.map((file) => readFile(file))), before);
});
