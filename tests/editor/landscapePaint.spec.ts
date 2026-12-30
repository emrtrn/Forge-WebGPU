// Landscape paint in the editor (plan 5d step 3): a 2 × 2 tile World Terrain
// (it streams, with its far map) and its Auto Paint rules (as an agent would
// write them with `forge edit set`) in this run's temporary project copy
// (D14). Paint a layer with a drag, Apply Auto Paint, Add Layer + Fill Layer
// with undo / redo, the layer's Weather and Surface (8e), each saved in place;
// the view modes (Surface included) stay out of the level;
// the reopened editor reads the new layer back.

import sharp from "sharp";
import { expect, type Page } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { dataDocument, stringifyDocument, TerrainAssetType, type AssetId } from "../../src/core/index.ts";
import { encodeTerrainGlobalMap } from "../../src/engine/terrain/terrainGlobalMapFile.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../src/engine/terrain/terrainRenderSource.ts";
import { decodeTerrainTile, encodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import { terrainTileLayerWeight } from "../../src/engine/terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../../src/engine/terrain/worldTerrainCreate.ts";
import { IDENTITY, named, openEditor, projectPath, shape, testBudget, writeLevel, test } from "./support.ts";

const LEVEL = "content/levels/landscape-paint-smoke";
const TERRAIN: AssetId = `ast_${"7".repeat(31)}b`;
const DOCUMENT = "content/terrain/landscape-paint-smoke.terrain.json";
const TILES = ["0_0", "1_0", "0_1", "1_1"];
const tilePath = (key: string): string => `content/terrain/landscape-paint-smoke.tiles/${key}.tile.bin`;

function write(path: string, bytes: string | Uint8Array): void {
  const file = projectPath(path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

/** Per saved tile: the layer's highest and lowest weight (0..1) over its vertices. */
function savedWeights(layer: number): { max: number; min: number } {
  let max = 0, min = 1;
  for (const key of TILES) {
    const tile = decodeTerrainTile(readFileSync(projectPath(tilePath(key))));
    for (let i = 0; i < tile.size * tile.size; i += 1) {
      const weight = terrainTileLayerWeight(tile, layer, i);
      max = Math.max(max, weight);
      min = Math.min(min, weight);
    }
  }
  return { max, min };
}

const savedLayers = (): string[] =>
  (JSON.parse(readFileSync(projectPath(DOCUMENT), "utf8")) as { data: { layers: { id: string }[] } }).data.layers.map((layer) => layer.id);

test.beforeEach(() => {
  // 2 × 2 tiles of 64 quads at 1 m: 128 m around the origin, flat at 0, all grass.
  const terrain = createFlatWorldTerrain({ name: "landscape-paint-smoke", tilesX: 2, tilesZ: 2, tileQuads: 64, spacing: 1, baseHeight: 0 });
  terrain.def.origin = [-64, 0, -64];
  for (const [key, tile] of terrain.tiles) write(tilePath(key), encodeTerrainTile(tile, { heightMin: terrain.def.heightMin, heightMax: terrain.def.heightMax, heightFormat: "f32" }));
  write("content/terrain/landscape-paint-smoke.global.bin", encodeTerrainGlobalMap(terrain.def, buildTerrainGlobalAttributes(worldTerrainRenderSource(terrain.def, terrain.tiles))));
  write(DOCUMENT, stringifyDocument(dataDocument(TerrainAssetType, TERRAIN, terrain.def as unknown as Record<string, unknown>)));
  const rule = {
    layer: "snow", enabled: true, strength: 1, heightMin: -10000, heightMax: 10000, heightFalloff: 0,
    slopeMin: 0, slopeMax: 90, slopeFalloff: 0, noiseAmount: 0, noiseScale: 20,
  };
  writeLevel(LEVEL, "lvl_0000000000000000000000000000a5c2", [
    {
      id: "act_00000000000000000000000000005d01", name: "Ground", class: null, parent: null, spatiallyLoaded: false, transform: IDENTITY,
      components: {
        terrain: { type: "forge.terrain@2", data: TERRAIN },
        autoPaint: { type: "forge.landscapeAutoPaint@1", baseLayer: "grass", seed: 1, rules: [rule] },
      },
    },
    // Two markers at opposite corners: the camera frames them from above, the terrain's centre in the middle of the view.
    { id: "act_00000000000000000000000000005d02", name: "Marker A", class: null, parent: null, spatiallyLoaded: true, transform: { ...IDENTITY, p: [-40, 0.5, -40] }, components: { shape: shape() } },
    { id: "act_00000000000000000000000000005d03", name: "Marker B", class: null, parent: null, spatiallyLoaded: true, transform: { ...IDENTITY, p: [40, 0.5, 40] }, components: { shape: shape() } },
  ]);
});

/** A drag across the middle of the viewport, over the terrain between the markers. */
async function stroke(page: Page): Promise<void> {
  const box = (await page.getByTestId("forge-canvas").boundingBox())!;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(box.x + box.width * 0.35, y);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) await page.mouse.move(box.x + box.width * (0.35 + step * 0.025), y);
  await page.mouse.up();
}

async function save(page: Page): Promise<void> {
  await page.getByTestId("editor-save").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Saved \d+ files?$/);
  await expect(page.getByTestId("landscape-unsaved-tiles")).toHaveText("0");
}

test("Landscape weather brush saves local snow across tiles and restores inheritance", async ({ page }, info) => {
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Ground").click();
  const field = (name: string) => page.getByTestId(`landscape-${name}`);
  await field("mode").selectOption("paint");
  await field("paint-panel-weather").click();
  await field("weatherChannel").selectOption("snowDepth");
  await expect(field("weatherDepth")).toHaveValue("30");
  await field("strength").fill("1");
  await field("strength").press("Enter");
  const canvas = page.getByTestId("forge-canvas");
  // Count bright neutral pixels against the grass, away from the sky.
  const snowPixels = async () => {
    const { data, info: image } = await sharp(await canvas.screenshot()).raw().toBuffer({ resolveWithObject: true });
    let count = 0;
    for (let y = Math.floor(image.height * .47); y < image.height * .53; y++) {
      for (let x = Math.floor(image.width * .32); x < image.width * .68; x++) {
        const i = (y * image.width + x) * image.channels;
        if (data[i]! > 110 && Math.abs(data[i]! - data[i + 1]!) < 12) count++;
      }
    }
    return count;
  };
  const initial = await snowPixels();
  await canvas.screenshot({ path: info.outputPath("before.png") });
  await stroke(page);
  await expect(field("unsaved-tiles")).not.toHaveText("0");
  await page.getByTestId("editor-undo").click();
  await page.getByTestId("editor-redo").click();
  await save(page);
  const painted = () => TILES.filter(key => decodeTerrainTile(readFileSync(projectPath(tilePath(key)))).weatherPaint);
  expect(painted().length).toBeGreaterThan(1);
  await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Ground").click();
  await field("mode").selectOption("paint");
  await field("paint-panel-weather").click();
  await field("weatherChannel").selectOption("snowDepth");
  await field("weatherAction").selectOption("erase");
  await expect(field("weatherDepth")).toBeHidden();
  await expect.poll(snowPixels, { timeout: 20000 }).toBeGreaterThan(initial + 300);
  await canvas.screenshot({ path: info.outputPath("painted.png") });
  await field("strength").fill("2");
  await field("strength").press("Enter");
  await field("brushSize").fill("18");
  await field("brushSize").press("Enter");
  await stroke(page);
  await expect(field("unsaved-tiles")).not.toHaveText("0");
  await field("weatherChannel").hover();
  await canvas.screenshot({ path: info.outputPath("erased.png") });
  await expect.poll(snowPixels).toBeLessThan(initial + 50);
  await save(page);
  expect(painted()).toEqual([]);
  await field("weatherAction").selectOption("paint");
  for (const channel of ["wetness", "puddleFill", "snowCoverage"]) {
    await field("weatherChannel").selectOption(channel);
    await stroke(page);
    await field("weatherChannel").hover();
    await canvas.screenshot({ path: info.outputPath(channel + ".png") });
  }
  await save(page);
  const tiles = TILES.map(key => decodeTerrainTile(readFileSync(projectPath(tilePath(key)))));
  for (const channel of [0, 1, 2]) {
    expect(tiles.some(t => t.weatherPaint?.subarray(0, t.size ** 2 * 4).some((v, i) => i % 4 === channel && v > 100))).toBe(true);
  }
  expect(errors).toEqual([]);
});

test("Landscape paint: paint, Auto Paint, add and fill a layer, view modes, save in place, reopen", async ({ page }) => {
  testBudget(1_200_000);
  const errors = await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Ground").click();
  await expect(page.getByTestId("landscape-panel")).toBeVisible();
  // A tool actor's Details start with Landscape Mode: no name (Forge).
  await expect(page.getByTestId("detail-name")).toHaveCount(0);
  await page.getByTestId("landscape-mode").selectOption("paint");
  await expect(page.getByTestId("landscape-paint-panel-brush")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("landscape-tool-paint")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("landscape-tool-erase").click();
  await expect(page.getByTestId("landscape-tool-erase")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("landscape-tool-paint").click();
  // Layers: grass, dirt, rock, snow (the default Landscape layers); the first is active.
  await expect(page.getByTestId("landscape-layer-grass-select")).toHaveAttribute("aria-pressed", "true");

  // Paint dirt with a drag.
  await page.getByTestId("landscape-layer-dirt-select").click();
  await expect(page.getByTestId("landscape-layer-dirt-select")).toHaveAttribute("aria-pressed", "true");
  await stroke(page);
  await expect(page.getByTestId("landscape-unsaved-tiles")).not.toHaveText("0");
  await save(page);
  expect(savedWeights(1).max).toBeGreaterThan(0.05);

  // Auto Paint tab: the actor's rules (snow everywhere over the grass base). Add Rule adds a card (a level edit), Remove takes it away.
  await page.getByTestId("landscape-paint-panel-auto").click();
  await expect(page.getByTestId("landscape-auto-rule-0")).toBeVisible();
  await expect(page.getByTestId("landscape-tool-paint")).toHaveCount(0);
  await page.getByTestId("landscape-auto-rule-add").click();
  await expect(page.getByTestId("landscape-auto-rule-1")).toBeVisible();
  await page.getByTestId("landscape-auto-rule-1-remove").click();
  await expect(page.getByTestId("landscape-auto-rule-1")).toHaveCount(0);
  await page.getByTestId("landscape-auto-paint-apply").click();
  await expect(page.getByTestId("editor-status")).toHaveText(/^Auto Paint applied to 4 tiles\.$/);
  await expect(page.getByTestId("landscape-unsaved-tiles")).toHaveText("4");
  await save(page);
  expect(savedWeights(3).min).toBe(1);

  // Back to Brush: Add Layer, then fill it: one undo step each.
  await page.getByTestId("landscape-paint-panel-brush").click();
  await page.getByTestId("landscape-layer-add").click();
  await expect(page.getByTestId("landscape-layer-layer-1-select")).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("landscape-fill-layer").click();
  await expect(page.getByTestId("editor-status")).toHaveText("Filled layer layer-1.");
  await page.getByTestId("editor-undo").click();
  await page.getByTestId("editor-redo").click();
  await save(page);
  expect(savedLayers()).toEqual(["grass", "dirt", "rock", "snow", "layer-1"]);
  expect(savedWeights(4).min).toBe(1);
  expect(savedWeights(3).max).toBe(0);

  // Plan phase W5: the active layer's Weather, one undo step per change, saved in the terrain document.
  const savedWeather = (): unknown =>
    (JSON.parse(readFileSync(projectPath(DOCUMENT), "utf8")) as { data: { layers: { id: string; weather?: unknown }[] } }).data.layers.find((layer) => layer.id === "layer-1")!.weather;
  await expect(page.getByTestId("landscape-layer-weather-snowAccept")).toHaveValue("1");
  await page.getByTestId("landscape-layer-weather-snowAccept").fill("0.25");
  await page.getByTestId("landscape-layer-weather-snowAccept").press("Enter");
  await expect(page.getByTestId("landscape-layer-weather-snowAccept")).toHaveValue("0.25");
  await page.getByTestId("landscape-layer-weather-wetPhysicalMaterial").selectOption("mud");
  await page.getByTestId("editor-undo").click();
  await expect(page.getByTestId("landscape-layer-weather-wetPhysicalMaterial")).toHaveValue("none");
  await save(page);
  expect(savedWeather()).toEqual({ snowAccept: 0.25 });

  // Plan phase 8e: the active layer's Surface, its physical material and a preset value as the layer's override; one undo step per change.
  const savedSurface = (): unknown => {
    const layer = (JSON.parse(readFileSync(projectPath(DOCUMENT), "utf8")) as { data: { layers: { id: string; physicalMaterial?: unknown; physicalMaterialOverrides?: unknown }[] } })
      .data.layers.find((entry) => entry.id === "layer-1")!;
    return [layer.physicalMaterial ?? null, layer.physicalMaterialOverrides ?? null];
  };
  await page.getByTestId("landscape-layer-physics-physicalMaterial").selectOption("mud");
  await expect(page.getByTestId("landscape-layer-physics-maxDepth")).toHaveValue("0.22");
  await page.getByTestId("landscape-layer-physics-maxDepth").fill("0.3");
  await page.getByTestId("landscape-layer-physics-maxDepth").press("Enter");
  await expect(page.getByTestId("landscape-layer-physics-maxDepth")).toHaveValue("0.3");
  await page.getByTestId("landscape-layer-physics-digRate").fill("0.5");
  await page.getByTestId("landscape-layer-physics-digRate").press("Enter");
  await expect(page.getByTestId("landscape-layer-physics-digRate")).toHaveValue("0.5");
  await page.getByTestId("editor-undo").click();
  await expect(page.getByTestId("landscape-layer-physics-digRate")).toHaveValue("0.08");
  await save(page);
  expect(savedSurface()).toEqual(["mud", { maxDepth: 0.3 }]);

  // The view modes are an editor preview: switching them changes nothing to save.
  for (const mode of ["height", "slope", "layer", "surface"]) await page.getByTestId("landscape-viewMode").selectOption(mode);
  // TGE.6: the Geology view and its four overlays; this terrain has no generation analysis, so the hint says so.
  await page.getByTestId("landscape-viewMode").selectOption("geology");
  for (const view of ["protection", "deposition", "paint", "footprint"]) await page.getByTestId("landscape-geologyView").selectOption(view);
  await page.getByTestId("landscape-geologyView").selectOption("protection");
  await expect(page.getByTestId("landscape-geology-hint")).toContainText("üretim analizi yok");
  await page.getByTestId("landscape-viewMode").selectOption("lit");
  await expect(page.getByTestId("landscape-geologyView")).toBeHidden();
  expect(readFileSync(projectPath(`${LEVEL}/level.json`), "utf8")).not.toContain("viewMode");

  await openEditor(page, { level: LEVEL, drawn: true });
  await named(page, "Ground").click();
  await page.getByTestId("landscape-mode").selectOption("paint");
  await expect(page.getByTestId("landscape-layer-layer-1-select")).toBeVisible();
  await expect(page.getByTestId("landscape-unsaved-tiles")).toHaveText("0");
  expect(errors).toEqual([]);
});
