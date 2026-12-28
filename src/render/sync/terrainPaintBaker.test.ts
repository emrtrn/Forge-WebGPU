import { afterEach, expect, test, vi } from "vitest";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { terrainLayerWeightsAt, terrainWeightSampler } from "../../engine/terrain/terrainHeightQuery.ts";
import { worldTerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import { TerrainPaintBaker } from "./terrainPaintBaker.ts";
import { paintSourceKey } from "./terrainPaintCache.ts";
import type { PaintReply, PaintRequest, PaintSetup } from "./terrainPaintWorker.ts";

afterEach(() => { vi.unstubAllGlobals(); });

function terrain() {
  return createFlatWorldTerrain({ name: "Plain", tilesX: 2, tilesZ: 2, tileQuads: 64, spacing: 2, baseHeight: 0 });
}

test("dense paint matches point queries at seams, holes, outer edges and negative coordinates", () => {
  const { def, tiles } = terrain();
  for (const tile of tiles.values()) {
    tile.layerCount = 8;
    tile.weights = Uint8Array.from({ length: tile.size ** 2 * 8 }, (_, i) => (i * 17 + tile.x * 33 + tile.z * 87) % 256);
  }
  const source = worldTerrainRenderSource(def, tiles);
  for (const hole of ["none", "1_1", "0_1"]) {
    tiles.delete(hole);
    const sample = terrainWeightSampler(def, source);
    for (const z of [-129, -128, -0.125, 0, 0.125, 126, 128, 129]) {
      for (const x of [-129, -128, -127.75, -126, -1.75, -0.25, 0, 0.125, 0.75, 1.25, 2, 127, 128, 129]) {
        expect(sample(x, z)).toEqual(terrainLayerWeightsAt(def, source, x, z));
      }
    }
  }
});

test("a delayed page cannot replace a newer edit and unchanged pages reuse their baked bytes", () => {
  const { def, tiles } = terrain();
  const calls: PaintRequest[] = [];
  let worker: FakeWorker;
  class FakeWorker {
    onmessage!: (event: { data: PaintReply }) => void;
    constructor() { worker = this; }
    postMessage(job: PaintRequest | PaintSetup) { if ("id" in job) calls.push(job); }
    terminate() {}
  }
  vi.stubGlobal("Worker", FakeWorker);
  const baker = new TerrainPaintBaker({ def, ground: {}, quads: 64 }, worldTerrainRenderSource(def, tiles));
  const bounds = { minX: 0, maxX: 8, minZ: 0, maxZ: 8 };
  const read = () => baker.request("0:0:0", bounds, -128, -128, [{ id: "road" }]);
  try {
    expect(read()).toBeNull();
    expect(read()).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.changed).toHaveLength(4);
    baker.tileChanged("1_1");
    baker.invalidate(bounds);
    expect(read()).toBeNull();
    expect(calls[1]!.changed).toHaveLength(1);
    const finish = (index: number) => worker!.onmessage({ data: {
      id: calls[index]!.id, data: new Uint16Array([index]), waiting: false, cached: false,
    } });
    finish(1);
    finish(0);
    expect(read()?.data[0]).toBe(1);
    baker.invalidate({ minX: 40, maxX: 48, minZ: 40, maxZ: 48 });
    expect(read()?.data[0]).toBe(1);
    expect(calls).toHaveLength(2);
    worker!.onmessage({ data: { error: "unavailable" } });
    expect(read()).toBeUndefined();
  } finally { baker.dispose(); }
});

test("disk bake identity includes river block data and the detail setting", async () => {
  const { def } = terrain();
  const values = new Int16Array([0, 1]);
  const ground = { river: { signature: def, spacing: 0.5, blocks: new Map([[3, values]]) } };
  const key = await paintSourceKey(def, ground, 64);
  expect(await paintSourceKey(def, structuredClone(ground), 64)).toBe(key);
  expect(await paintSourceKey(def, ground, 16)).not.toBe(key);
  values[0] = 1;
  expect(await paintSourceKey(def, ground, 64)).not.toBe(key);
});
