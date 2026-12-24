import { expect, test } from "vitest";
import type { ActorId, Vec3 } from "../../core/index.ts";
import { createTerrainEditWorld } from "../../engine/terrain/terrainEdit.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { TerrainEditSession } from "../../engine/terrain/terrainEditSession.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import type { LakeBrushLayer } from "../../engine/water/ecosystem/lakeBrushMask.ts";
import type { RiverReach } from "../../engine/water/ecosystem/riverReaches.ts";
import { createRiverShapeRegistry } from "../../engine/water/ecosystem/riverShapes.ts";
import { buildRiverWaterRibbon } from "../../engine/water/riverRibbon.ts";
import type { SplineOverlayView } from "../../render/editor/splineOverlay.ts";
import { createWaterEcosystemBrush } from "./lakeEcosystemBrush.ts";
import { createRiverReachTool } from "./riverReachTool.ts";

const actor: ActorId = "act_river", land: ActorId = "act_terrain";
const pointer = (clientX: number, clientY = 12) =>
  ({ pointerId: 1, button: 0, ctrlKey: false, shiftKey: false, altKey: false, clientX, clientY });

async function setup() {
  const flat = createFlatWorldTerrain({ name: "land", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
  flat.def.origin = [0, 0, 0];
  const world = createTerrainEditWorld(flat.def, []);
  for (const [key, tile] of flat.tiles) world.tiles.set(key, tile);
  const session = new TerrainEditSession(world, { document: "d", global: "g" });
  const rivers = createRiverShapeRegistry();
  const ribbon = buildRiverWaterRibbon({
    id: "brook", smooth: false,
    points: [0, 64].map(x => ({ id: String(x), position: [x, 0, 12] as Vec3, width: 5, falloff: 0 })),
    segments: [{ id: "s", startPointId: "0", endPointId: "64" }],
  }, { surfaceLevel: 0, widthScale: 1, sampleSpacing: 1, heightAt: () => -1 });
  const build = () => rivers.set({ river: actor, terrain: land, ribbon, origin: [0, 1, 0], ground: async () => () => 0 });
  const shape = build();
  const edits: string[] = [], views: (SplineOverlayView | null)[] = [], warnings: string[] = [];
  const data = { enabled: true, profile: "main", reaches: [] as readonly RiverReach[], brushMask: [] as readonly LakeBrushLayer[] };
  const common = {
    selected: () => [actor], terrain: () => ({ session } as EditableTerrain),
    status(message: string, tone?: string) { if (tone === "warning") warnings.push(message); },
    viewport: {
      pointerRay: (x: number, z: number) => ({ origin: [x, 10, z] as Vec3, direction: [0, -1, 0] as Vec3 }),
      setBrushCursor() {}, project: ([x, , z]: Vec3) => [x, z] as const,
      setSplineOverlay: (view: SplineOverlayView | null) => views.push(view),
    },
  };
  const target = { actor, key: "eco", profile: data.profile, value: () => data };
  const tool = createRiverReachTool({ ...common, rivers, stopBrush: () => brush.stop() });
  const brush = createWaterEcosystemBrush({ ...common, river: tool.habitat, stopReach: tool.stop, shape: () => null, layers: async () => [] });
  tool.bind({ ...target, commit(label, reaches) { edits.push(label); data.reaches = reaches; } });
  const startBrush = () => brush.start({ ...target, kind: "river", radius: 4, layer: "grass", mode: "erase",
    commit(mask) { edits.push("erase"); data.brushMask = mask; } });
  expect(tool.habitat(actor)).toBeNull();
  await rivers.derived(shape);
  return { tool, brush, data, edits, views, warnings, build, startBrush };
}

test("two clicks add one reach, Escape discards the first end, only a valid drop moves it", async () => {
  const { tool, edits, data, views, warnings } = await setup();
  tool.start("add");
  tool.pointerDown(pointer(5));
  tool.update();
  expect(tool.stop()).toBe(true);
  tool.update();
  expect(edits).toEqual([]);
  tool.start("add");
  tool.pointerDown(pointer(6, 61));
  tool.pointerDown(pointer(10));
  tool.pointerDown(pointer(10.5));
  expect(warnings).toHaveLength(2);
  expect(edits).toEqual([]);
  tool.pointerDown(pointer(42));
  expect(edits).toEqual(["Add Reach"]);
  const reach = data.reaches[0]!;
  expect(reach).toMatchObject({ name: "Reach 1", from: { x: 10 }, to: { x: 42 } });
  data.reaches = [];
  tool.changed();
  data.reaches = [reach];
  tool.changed();
  expect(tool.index).toBe(0);
  tool.update();
  expect(views.at(-1)?.points).toHaveLength(2);
  expect(views.at(-1)?.lines.length).toBeGreaterThan(1);
  const drawn = views.length;
  data.reaches = structuredClone(data.reaches);
  tool.update();
  expect(views).toHaveLength(drawn);
  tool.start("move");
  tool.pointerDown(pointer(10));
  tool.pointerUp(pointer(42));
  expect(edits).toHaveLength(1);
  tool.pointerDown(pointer(10));
  tool.pointerMove(pointer(15));
  tool.pointerMove(pointer(18));
  tool.pointerUp(pointer(20));
  expect(edits).toEqual(["Add Reach", "Move Reach End"]);
  expect(data.reaches[0]).toEqual({ ...reach, from: { x: 20, z: 12 } });
  tool.regenerate();
  expect(data.reaches[0]?.variation).toBeGreaterThan(0);
  tool.remove();
  tool.start("add");
  tool.pointerDown(pointer(10));
  tool.pointerDown(pointer(42));
  expect(data.reaches[0]?.id).not.toBe(reach.id);
});

test("the river brush owns one stroke and discards it on shape or profile changes", async () => {
  const { tool, brush, data, edits, build, startBrush } = await setup();
  tool.start("add");
  tool.pointerDown(pointer(4));
  startBrush();
  expect(tool.mode).toBeNull();
  brush.pointerDown(pointer(8));
  brush.pointerMove(pointer(16));
  brush.pointerMove(pointer(28));
  expect(edits).toEqual([]);
  brush.pointerUp(pointer(28));
  expect(edits).toEqual(["erase"]);
  expect(data.brushMask[0]?.erase.split(" ")).toContain("10,6");
  brush.pointerDown(pointer(40));
  build();
  brush.pointerUp(pointer(40));
  expect(edits).toHaveLength(1);
  data.profile = "other";
  expect(brush.active).toBe(false);
});
