import { expect, test, vi } from "vitest";
import { PerspectiveCamera } from "three/webgpu";
import { createBrushRegion } from "../../engine/terrain/surfaceRegions.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import { terrainVisualSample } from "../../engine/terrain/terrainVisualHeight.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { TerrainView } from "./terrainView.ts";
import { TerrainRegionPaint } from "./terrainRegionPaint.ts";

function fixture() {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 100 });
  def.splines = [{ id: "road", points: [], segments: [] }];
  const global = buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles));
  const view = new TerrainView({ def, tiles, global, layers: [{
    color: "#808080", texture: null, scale: [0.1, 0.1], roughness: 1, flipY: false, normalTexture: null, roughnessTexture: null, detail: null,
  }] });
  const camera = new PerspectiveCamera();
  camera.position.set(30, 112, 18);
  view.mesh.position.set(30, 4, 18);
  const draw = () => {
    view.update(camera, [], false);
    return view.visualSurface();
  };
  return { view, camera, draw, tiles };
}

const brush = { id: "stroke", version: 1, priority: 1, source: "road", x: 30, z: 18, radius: 4, falloff: 1, strength: 1 };
const target = createBrushRegion({ ...brush, operation: "flatten", geometrySpacing: .25, height: 110 });

test("costly fine road pages spread over frames without losing queued paint or changing the atlas", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const source = worldTerrainRenderSource(def, tiles);
  const paint = createBrushRegion({ ...brush, x: 0, z: 0, radius: 60, operation: "paint", paintSpacing: .125, layer: 1 });
  const create = () => new TerrainRegionPaint(def, source, undefined, [32], 64);
  const slow = create(), fast = create();
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now += 6);
  const draw = (view: TerrainRegionPaint) => view.update(0, 0, def.origin[0], def.origin[2]);
  try {
    for (const view of [slow, fast]) view.setRegions([paint]);
    draw(slow);
    expect(slow.stats.painted).toBe(1);
    expect(slow.stats.pending).toBeGreaterThan(0);
    clock.mockReturnValue(0);
    for (let i = 0; i < 16; i++) { draw(slow); draw(fast); }
    expect(slow.stats.pending).toBe(0);
    expect(slow.stats.painted).toBe(fast.stats.painted);
    const expected = fast.input.deltas.image.data!;
    expect(slow.input.deltas.image.data!.every((value, i) => value === expected[i])).toBe(true);
  } finally {
    clock.mockRestore();
    slow.dispose();
    fast.dispose();
  }
});

test("preparing road paint ahead preserves each frame's atlas and readiness through edits and reversals", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Plain", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
  const source = worldTerrainRenderSource(def, tiles);
  const create = () => new TerrainRegionPaint(def, source, undefined, [32], 16);
  const ahead = create(), demand = create();
  const setStroke = (strength: number) => {
    const region = createBrushRegion({ ...brush, x: 0, z: 0, radius: 60, strength, operation: "paint", paintSpacing: .125, layer: 1 });
    for (const view of [ahead, demand]) view.setRegions([region]);
  };
  setStroke(1);
  for (let frame = 0; frame < 120; frame++) {
    const x = frame < 16 ? 0 : frame < 60 ? (frame - 16) * .4 : 20 - (frame - 60) * .4;
    if (frame === 45) setStroke(.35);
    const originX = def.origin[0] + Number(frame >= 80);
    // The reference has the same world windows and no movement prediction.
    demand.input.camera.set(x, 0);
    for (const view of [ahead, demand]) view.update(x, 0, originX, def.origin[2]);
    for (const channel of ["deltas", "readiness"] as const) {
      const a = ahead.input[channel].image.data!, b = demand.input[channel].image.data!;
      const expected = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
      expect(new Uint8Array(a.buffer, a.byteOffset, a.byteLength).every((v, i) => v === expected[i])).toBe(true);
    }
  }
  expect(ahead.stats.reused).toBeGreaterThan(0);
  expect(demand.stats.prefetched).toBe(0);
  ahead.dispose();
  demand.dispose();
});

test("regional paint changes the material without changing topology, and removing geometry detail releases the edge buffer", () => {
  const { view, draw } = fixture();
  const plain = draw(), { geometry, material } = view.mesh;
  const paint = createBrushRegion({ ...brush, id: "paint", source: "paint", operation: "paint", paintSpacing: .125, layer: 0 });
  view.setSurfaceRegions([target]);
  expect(view.mesh.material === material).toBe(true);
  view.setSurfaceRegions([target, paint]);
  expect(draw().nodes).toEqual(plain.nodes);
  expect(view.mesh.geometry).toBe(geometry);
  const paintMaterial = view.mesh.material;
  expect(paintMaterial === material).toBe(false);
  view.setSurfaceRegions([target, createBrushRegion({ ...brush, id: "paint", source: "paint", operation: "paint", paintSpacing: .125, layer: 0, x: 31 })]);
  expect(view.mesh.material === paintMaterial).toBe(true);

  view.setSurfaceRegions([target, paint], { bakedSources: new Set() });
  const detailed = draw();
  expect(detailed.nodes.some(n => n.edgeMorph?.some(v => v !== 0))).toBe(true);
  expect(Math.min(...detailed.nodes.map(n => n.size)) / detailed.surface.patchQuads).toBe(.25);
  const edges = view.mesh.geometry;
  expect(edges.getAttribute("terrainNodeD").count).toBeGreaterThanOrEqual(detailed.nodes.length);
  let released = false;
  edges.addEventListener("dispose", () => { released = true; });
  view.setSurfaceRegions([]);
  expect(released).toBe(true);
  expect(view.mesh.geometry.hasAttribute("terrainNodeD")).toBe(false);
  expect(draw().nodes).toEqual(plain.nodes);
  view.dispose();
});

test("absolute world heights survive base edits, tile reload and a moving datum even if the local camera stays still", () => {
  const { view, camera, draw, tiles } = fixture();
  view.setSurfaceRegions([target], { bakedSources: new Set() });
  const first = draw();
  expect(terrainVisualSample(first.surface, first.nodes, 64, 64)?.height).toBeCloseTo(6);
  expect(view.heightRange().max).toBe(6);
  const tile = tiles.get("0_0")!;
  tile.heights[32 * tile.size + 32] = 2;
  view.updateTile("0_0", { x0: 32, x1: 32, z0: 32, z1: 32 });
  expect(draw().surface.regionalOffset!(64, 64, 2)).toBeCloseTo(4);
  tiles.delete("0_0");
  view.refreshTile("0_0");
  expect(draw().surface.regionalOffset!(64, 64, 0)).toBe(0);
  tiles.set("0_0", tile);
  view.refreshTile("0_0");
  expect(draw().surface.regionalOffset!(64, 64, 2)).toBeCloseTo(4);
  camera.position.set(40, 113, 10);
  view.mesh.position.set(40, 5, 10);
  const moved = draw();
  expect(terrainVisualSample(moved.surface, moved.nodes, 54, 72)?.height).toBeCloseTo(5);
  expect(moved.surface.regionalOffset!(64, 64, 2)).toBe(0);
  expect(first.surface.regionalOffset!(64, 64, 0)).toBeCloseTo(6);
  view.dispose();
});

test("tile streaming retains a generated preview but editing drops its reconstruction and keeps independent strokes", () => {
  const { view, draw, tiles } = fixture();
  const paint = createBrushRegion({ ...brush, source: "paint", operation: "paint", paintSpacing: .125, layer: 0 });
  view.setSurfaceRegions([{ ...target, discardOnEdit: true }, paint], { bakedSources: new Set(), roadLayer: 0 });
  view.refreshTile("0_0");
  expect(draw().surface.regionalOffset!(64, 64, 0)).toBeCloseTo(6);
  const tile = tiles.get("0_0")!;
  tile.heights[32 * tile.size + 32] = 2;
  view.updateTile("0_0", { x0: 32, x1: 32, z0: 32, z1: 32 });
  expect(draw().surface.regionalOffset).toBeUndefined();
  expect(view["surfaceInput"].roadLayer).toBeUndefined();
  expect(view.regionalPaintStats).toBeDefined();
  view.dispose();
});

test("a spline edit clears the generated preview including material-only comparisons", () => {
  const { view, draw } = fixture();
  view.setSurfaceRegions([{ ...target, discardOnEdit: true }], { bakedSources: new Set(), roadLayer: 0 });
  view.discardGeneratedSurface();
  expect(draw().surface.regionalOffset).toBeUndefined();
  expect(view["surfaceInput"].roadLayer).toBeUndefined();
  view.setSurfaceRegions([], { roadLayer: 0 });
  view.discardGeneratedSurface();
  expect(view["surfaceInput"].roadLayer).toBeUndefined();
  view.dispose();
});

test("regional paint waits for missing base weights and retries only affected pages when the tile returns", () => {
  const { view, draw, tiles } = fixture();
  const tile = tiles.get("0_0")!;
  tiles.delete("0_0");
  view.refreshTile("0_0");
  const paint = createBrushRegion({ ...brush, source: "paint", operation: "paint", paintSpacing: .125, layer: 0 });
  view.setSurfaceRegions([paint]);
  for (let i = 0; i < 16; i++) draw();
  const missing = view.regionalPaintStats!;
  expect(missing.missing).toBeGreaterThan(0);
  expect(missing.painted).toBe(0);
  draw();
  expect(view.regionalPaintStats).toEqual(missing);
  tiles.set("0_0", tile);
  view.refreshTile("0_0");
  for (let i = 0; i < 16; i++) draw();
  const ready = view.regionalPaintStats!;
  expect(ready.missing).toBe(0);
  expect(ready.painted).toBe(missing.missing);
  expect(ready.drawn - missing.drawn).toBeLessThan(192);
  view.dispose();
});

test("a fixed world bed without profiles holds its grid from far away and needs no displacement texture", () => {
  const { view, camera, draw } = fixture();
  view.setSurfaceRegions([], { fixed: [{ minX: 32, minZ: 20, maxX: 35, maxZ: 23, levels: 2 }] });
  camera.position.set(1500, 200, 1000);
  const { nodes, surface } = draw();
  const bed = terrainVisualSample(surface, nodes, 67, 67)!.node;
  expect(bed.size / surface.patchQuads).toBe(.5);
  expect(bed.morph[0]).toBeGreaterThan(1e15);
  expect(surface.regionalOffset).toBeUndefined();
  expect(view.mesh.geometry.hasAttribute("terrainNodeD")).toBe(true);
  view.dispose();
});
