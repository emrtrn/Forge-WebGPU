// Yüzey.0. Two ordinary multi-tile levels in the temporary PRI starter. No
// world recipe or builder stages. All edits go through the existing terrain tools.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LEVEL_CELL_INDEX_SCHEMA, LEVEL_SCHEMA, TerrainAssetType, dataDocument, stringifyDocument } from "../../../src/core/index.ts";
import { fileRevision } from "../../../tools/assets/revision.ts";
import { NEW_LEVEL_LOOK, NEW_LEVEL_VIEW_DISTANCE } from "../../../src/engine/environment/newLevelLook.ts";
import { convertLandscapeFoliageRule, LANDSCAPE_FOLIAGE_TAG } from "../../../src/engine/forgeImport/foliage.ts";
import { stableHex } from "../../../src/engine/forgeImport/ids.ts";
import { playerStartActor, terrainActor } from "../../../src/engine/forgeImport/placements.ts";
import { eulerDegreesToQuaternion } from "../../../src/engine/math/euler.ts";
import { ROAD_FALLOFF, roadRecipeSummary } from "../../../src/engine/procgen/road/roadRecipe.ts";
import { deleteLandscapeSpline } from "../../../src/engine/terrain/landscapeSplineEdit.ts";
import {
  applyTerrainBrush, applyTerrainUndoPatches, createTerrainEditWorld, revertTerrainUndoPatches,
} from "../../../src/engine/terrain/terrainEdit.ts";
import { terrainHeightAt, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { loadWorldTerrain } from "../../../src/engine/terrain/terrainLoader.ts";
import { createTerrainPadPatches } from "../../../src/engine/terrain/terrainPads.ts";
import { createTerrainSplinePatches } from "../../../src/engine/terrain/terrainSplines.ts";
import { createFlatTerrainTile, terrainGlobalMapPath, terrainTileLayerWeight, terrainTilePath } from "../../../src/engine/terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../../../src/engine/terrain/worldTerrainCreate.ts";
import { captureWorldTerrainSave } from "../../../src/engine/terrain/worldTerrainSave.ts";
import { REPO_ROOT } from "../renderPaths.ts";

const pack = async file => JSON.parse(await readFile(join(REPO_ROOT, "content/packs", file), "utf8"));
const diagonal = [0.8, 0.6];
const alongX = [1, 0];
const trailWidth = 1.5, fade = 1;
const section = (id, label, center, dir, width, details) => ({ id, label, center, dir, width, layer: "road", ...details });

function terrain(name, layers) {
  // x=0 is the only shared edge. Keep the primary section far from all four outer edges.
  const { def, tiles } = createFlatWorldTerrain({ name, tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  def.layers = layers;
  def.splines = [];
  return createTerrainEditWorld(def, Array.from(tiles.values(), t => createFlatTerrainTile(def, t.x, t.z)));
}

function spline(id, route, width, falloff, strength = 1, mesh) {
  const points = route.map(([x, z], i) => ({ id: "p" + i, position: [x, 0, z], width, falloff }));
  const segments = points.slice(1).map((point, i) => ({
    id: "s" + i, startPointId: points[i].id, endPointId: point.id,
    paint: { enabled: true, layerId: "road", strength },
    ...(mesh && { mesh, deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true } }),
  }));
  return { id, name: id, points, segments, smooth: route.length > 2, coordinateSpace: "world" };
}

function bake(world, line) {
  world.def.splines.push(line);
  const patches = createTerrainSplinePatches(world, line);
  applyTerrainUndoPatches(world, patches);
  return patches;
}

function sample(world, [x, z]) {
  const weights = terrainLayerWeightsAt(world.def, world, x, z);
  assert.ok(weights);
  return { y: terrainHeightAt(world.def, world, x, z), ...Object.fromEntries(world.def.layers.map(({ id }, i) => [id, weights[i]])) };
}

// Move a fresh straight path along its normal. Measure the entire transect
// (not just the centre, which can fall below half weight). Interpolate each
// crossing of 0.5 and count only the intervals actually painted above it.
function widthSweep(world, fade) {
  const road = world.def.layers.findIndex(l => l.id === "road");
  const targetM = trailWidth + fade, stepM = 0.005, offsetsM = Array.from({ length: 33 }, (_, i) => i / 16);
  const angles = [];
  let split = 0, missing = 0;
  for (let degrees = 0; degrees <= 45; degrees += 7.5) {
    const dx = Math.cos(degrees * Math.PI / 180), dz = Math.sin(degrees * Math.PI / 180);
    const widthsM = offsetsM.map(offset => {
      const at = (s, t) => [s * dx - (offset + t) * dz, s * dz + (offset + t) * dx];
      const path = spline("sweep", [at(-12, 0), at(12, 0)], trailWidth, fade);
      const patches = createTerrainSplinePatches(world, path);
      applyTerrainUndoPatches(world, patches);
      const weights = [];
      const weight = t => terrainLayerWeightsAt(world.def, world, ...at(0, t), weights)[road];
      let prev = weight(-5), width = 0, start, intervals = 0;
      assert.ok(prev < 0.5);
      for (let i = 1; i <= 10 / stepM; i++) {
        const t = i * stepM - 5, next = weight(t);
        if ((prev >= 0.5) !== (next >= 0.5)) {
          const crossing = t - stepM + stepM * (0.5 - prev) / (next - prev);
          if (next >= 0.5) start = crossing;
          else { width += crossing - start; intervals++; }
        }
        prev = next;
      }
      assert.ok(prev < 0.5);
      if (intervals === 0) missing++;
      if (intervals > 1) split++;
      revertTerrainUndoPatches(world, patches);
      return width;
    });
    angles.push({ degrees, widthsM });
  }
  const widths = angles.flatMap(a => a.widthsM);
  return {
    trailWidth, fade, targetM, stepM, offsetsM, angles, count: widths.length, missing, split,
    minM: Math.min(...widths), maxM: Math.max(...widths),
    meanAbsoluteErrorM: widths.reduce((sum, width) => sum + Math.abs(width - targetM), 0) / widths.length,
  };
}

async function flat(world) {
  const sweep = widthSweep(world, fade), widthSweepNarrow = widthSweep(world, 0.25);
  bake(world, spline("diagonal", [[-32, -24], [32, 24]], trailWidth, fade));
  bake(world, spline("axis", [[-32, -44], [32, -44]], trailWidth, fade));

  // The two tracks are in the actual FarmTrack module. Its one weak paint band
  // leaves meadow underneath; the two mesh clearance strips spare the centre.
  const recipe = await pack("worldbuilder/roads/FarmTrack.roadrecipe.json");
  const track = roadRecipeSummary(recipe.id, recipe);
  assert.equal(track?.clear?.length, 2);
  const { meshAsset, paintStrength, clear } = track;
  const width = Number(track.groundWidth.toFixed(3));
  bake(world, spline("farm-track", [[-40, 44], [40, 44]], width, ROAD_FALLOFF, paintStrength, {
    enabled: true, assetId: meshAsset, alignToTerrain: true, deform: true, collision: true, clear,
  }));
  const trail = { roadClass: "path", falloff: fade };
  const sections = [
    section("diagonal", "Tile sınırında çapraz patika", [0, 0], diagonal, trailWidth, trail),
    section("between-rows", "Izgara sıraları arasındaki patika", [4, 3], diagonal, trailWidth, trail),
    section("axis", "Izgaraya paralel patika", [0, -44], alongX, trailWidth, trail),
    section("off-path", "Yol dışı kontrol", [-28, 8], diagonal, 0),
    section("farm-track", "İki izli tarla yolu", [0, 44], alongX, width, {
      roadClass: "track", recipe: "FarmTrack", corridorWidth: width, falloff: ROAD_FALLOFF,
      carriagewayWidth: recipe.carriageway.lanes * recipe.carriageway.laneWidth,
    }),
  ];
  const samples = Object.fromEntries(sections.map(({ id, center }) => [id, sample(world, center)]));
  assert.equal(samples["off-path"].road, 0);
  assert.ok(samples["farm-track"].meadow > 0 && samples["farm-track"].road > 0);
  return { sections, samples, widthSweep: sweep, widthSweepNarrow, track: { recipe: recipe.id, meshAsset, paintStrength, clear, centre: recipe.carriageway.centre } };
}

function manual(world) {
  const line = spline("curve", [[-40, -10], [-16, -12], [0, 0], [16, 12], [40, 10]], 3, 1.5);
  const pad = { polygon: [[-12, -6], [10, -4], [14, 8], [-8, 14]], height: 0.35, falloff: 4 };
  const brush = { mode: "paint", layer: world.def.layers.findIndex(l => l.id === "rock"), x: 0, z: 0, radius: 6, strength: 0.55, falloff: 1 };
  const overlap = [0, 0];
  const sections = [
    section("overlap", "Eğri, çokgen ve fırça kesişimi", overlap, diagonal, 3, { falloff: 1.5 }),
    section("polygon", "Çokgen tesviyesi", [0, 10], alongX, 16, { falloff: pad.falloff }),
    section("brush", "Kaya boyası", overlap, alongX, brush.radius * 2, { layer: "rock", falloffExponent: brush.falloff }),
  ];
  const samples = {};
  const record = (id, patches) => {
    assert.deepEqual(patches.map(p => p.key).sort(), ["0_0", "1_0"], id);
    samples[id] = sample(world, overlap);
  };
  const before = structuredClone(world.tiles);
  const curve = bake(world, line);
  record("curve", curve);
  const polygon = createTerrainPadPatches(world, [pad]);
  applyTerrainUndoPatches(world, polygon);
  record("polygon", polygon);
  const stroke = applyTerrainBrush(world, brush).patches;
  record("paint", stroke);
  assert.ok(samples.paint.road > 0 && samples.paint.rock > 0 && samples.paint.y > 0);
  const painted = structuredClone(world.tiles);

  // Erase transfers weight to the base layer. Whether that recovers the road
  // is a measurement, separate from reverting the actual undo patches.
  const erase = applyTerrainBrush(world, { ...brush, mode: "erase" }).patches;
  record("erase", erase);
  assert.ok(samples.erase.rock < samples.paint.rock);
  revertTerrainUndoPatches(world, erase);
  assert.deepEqual(world.tiles, painted);
  samples.undoErase = sample(world, overlap);
  const history = [...curve, ...polygon, ...stroke];
  revertTerrainUndoPatches(world, history);
  assert.deepEqual(world.tiles, before);
  applyTerrainUndoPatches(world, history);
  assert.deepEqual(world.tiles, painted);

  // Delete is an edit of the spline list only. Read a copy with the returned
  // list, retaining the original in the captured scene. Pads and brush dabs
  // have no corresponding persistent source to delete on this baseline.
  const deleted = deleteLandscapeSpline(world.def.splines, line.id);
  assert.ok(deleted.ok && !deleted.splines.length);
  samples.deletedSpline = sample({ ...world, def: { ...world.def, splines: deleted.splines } }, overlap);
  return {
    sections, pad, brush, samples, undoEraseExact: true, undoRedoEditsExact: true,
    eraseRestoredRoad: samples.erase.road === samples.polygon.road,
    splineDeleteScope: "definition only", persistentPadOrBrushDelete: "unavailable",
  };
}

function levelDoc(name, def, asset) {
  const actor = key => "act_" + stableHex(name + "/" + key);
  const landscape = terrainActor(actor("terrain"), name, def, asset);
  const grass = convertLandscapeFoliageRule({
    id: "meadow-base-grass", layerId: "meadow", density: 2, minWeight: 0.5, seed: 210,
  }, "ast_1f23add5abe87b72b3cef5225ccfd638"); // starter MeadowBaseGrass_31
  landscape.components.foliage = { type: LANDSCAPE_FOLIAGE_TAG, rules: [grass] };
  const look = NEW_LEVEL_LOOK.map(({ component, type, name, fields, position, rotation }) => ({
    id: actor(component), name, class: null, parent: null, spatiallyLoaded: false,
    transform: { p: position ?? [0, 0, 0], r: eulerDegreesToQuaternion(rotation ?? [0, 0, 0]), s: [1, 1, 1] },
    components: { [component]: { type, ...fields } },
  }));
  return {
    schema: LEVEL_SCHEMA, id: "lvl_" + stableHex(name),
    settings: { cellSize: 128, viewDistance: NEW_LEVEL_VIEW_DISTANCE, wind: { directionDeg: 45, strength: 0.3, gust: 0.3 } },
    actors: [landscape, ...look, playerStartActor(actor("start"), { p: [-40, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] })],
  };
}

async function save(dir, world) {
  const { def, tiles, global } = captureWorldTerrainSave(world, world.tiles.keys(), new Map());
  const asset = "ast_" + stableHex(def.name + "/terrain");
  const path = "terrain/" + def.name + ".terrain.json";
  await mkdir(dir);
  await mkdir(join(dir, "terrain", def.name + ".tiles"), { recursive: true });
  const put = (file, bytes) => writeFile(join(dir, file), bytes, { flag: "wx" });
  await put(path, stringifyDocument(dataDocument(TerrainAssetType, asset, def)));
  for (const tile of tiles) await put(terrainTilePath(path, tile.key), tile.bytes);
  await put(terrainGlobalMapPath(path), global);
  const level = levelDoc(def.name, def, asset);
  assert.ok(level.actors.every(a => a.spatiallyLoaded === false));
  const persistent = stringifyDocument(level);
  await put("level.json", persistent);
  await put("cells.json", stringifyDocument({
    schema: LEVEL_CELL_INDEX_SCHEMA, level: level.id, persistent: fileRevision(persistent), cells: {},
  }));

  const read = file => readFile(join(dir, file));
  const loaded = await loadWorldTerrain(path, JSON.parse(await read(path)).data, read);
  const a = loaded.tiles.get("0_0"), b = loaded.tiles.get("1_0");
  for (let row = 0; row < a.size; row++) {
    const left = row * a.size + def.tileQuads, right = row * b.size;
    assert.equal(a.heights[left], b.heights[right]);
    for (let i = 0; i < def.layers.length; i++) assert.equal(terrainTileLayerWeight(a, i, left), terrainTileLayerWeight(b, i, right));
  }
  return { x: 0, matchedRows: a.size, layers: def.layers.map(l => l.id) };
}

export async function prepareControls(run) {
  const setups = { SurfaceFlat: flat, SurfaceManual: manual };
  const output = join(run, "controls.json");
  for (const path of [output, ...Object.keys(setups).map(name => join(run, "starter/content/levels", name))]) {
    assert.ok(!existsSync(path), "Refusing to overwrite " + path);
  }
  const { data: cover } = await pack("worldbuilder/covers/meadow.cover.json");
  const scenes = {}, report = {};
  for (const [name, setup] of Object.entries(setups)) {
    const level = "content/levels/" + name;
    const world = terrain(name, [...cover.layers, cover.beach]);
    const measurements = await setup(world);
    const seam = await save(join(run, "starter", level), world);
    scenes[name] = { level, sections: measurements.sections };
    report[name] = { level, seam, ...measurements };
  }
  await writeFile(output, JSON.stringify(report, null, 2), { flag: "wx" });
  return scenes;
}
