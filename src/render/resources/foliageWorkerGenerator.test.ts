import assert from "node:assert/strict";
import { test, vi } from "vitest";
import type { FoliageWorkerRequest } from "../../engine/world/workers/foliageWorker.ts";
import type { TerrainSpline } from "../../engine/terrain/terrainTypes.ts";
import { WorkerFoliageCellGenerator } from "./foliageWorkerGenerator.ts";

test("worker terrain messages carry only visible clearing splines, in world space", () => {
  const messages: FoliageWorkerRequest[] = [];
  vi.stubGlobal("Worker", class {
    postMessage(message: FoliageWorkerRequest) { messages.push(structuredClone(message)); }
    terminate() {}
  });
  const generator = new WorkerFoliageCellGenerator();
  try {
    const road: TerrainSpline = {
      id: "local", points: [0, 8].map((z, i) => ({ id: String(i), position: [1, 0, z], width: 2, falloff: 1 })),
      segments: [{ id: "s", startPointId: "0", endPointId: "1", mesh: { enabled: true, assetId: "track", clear: [[0.5, 1]] } }],
    };
    const world = { ...road, id: "world", coordinateSpace: "world" as const };
    const def = { tileQuads: 32, spacing: 1, tilesX: 2, tilesZ: 1, origin: [100, 0, -40] as [number, number, number],
      layers: [{ id: "grass", name: "Grass" }] };
    const ignored = [{ ...road, hidden: true }, { ...road, segments: [] }];
    generator.setTerrain("ground", { ...def, splines: [...ignored, road, world] });
    generator.setTerrain("ground", { ...def, splines: ignored });
    const reduced = { ...def, layers: [{ id: "grass" }] };
    assert.deepEqual(messages, [
      { type: "terrain", terrainId: "ground", def: { ...reduced, splines: [
        { ...road, coordinateSpace: "world", points: road.points.map((p) => ({ ...p, position: [133, 0, p.position[2] - 24] })) },
        world,
      ] } },
      { type: "terrain", terrainId: "ground", def: reduced },
    ]);
  } finally {
    generator.dispose();
    vi.unstubAllGlobals();
  }
});
