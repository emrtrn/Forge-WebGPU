import { Color, DataTexture } from "three/webgpu";
import { expect, test } from "vitest";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { terrainLayerMeanColor, terrainPaintColors } from "./terrainPaintColor.ts";

test("a layer's mean colour is its texture's, in linear light, and its flat colour without one", () => {
  const pixels = new Uint8Array(4 * 4 * 4).fill(255);
  for (let i = 0; i < 16; i += 1) if (i % 2) pixels.set([0, 0, 0], 4 * i);
  const mean = terrainLayerMeanColor({ texture: new DataTexture(pixels, 4, 4), flipY: false, color: "#ff0000" });
  expect(mean.r).toBeCloseTo(0.5, 6);
  expect(mean.g).toBeCloseTo(0.5, 6);
  expect(terrainLayerMeanColor({ texture: null, flipY: false, color: "#ff0000" }).toArray()).toEqual([1, 0, 0]);
});

test("vertices take the paint under them, around the terrain's centre", () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "t", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
  const tile = tiles.get("0_0")!, layers = [new Color(1, 0, 0), new Color(0, 0, 1)];
  tile.weights.fill(0);
  // The first layer west of the middle, the second east of it.
  for (let i = 0; i < tile.size ** 2; i += 1) tile.weights[4 * i + (i % tile.size < 32 ? 0 : 1)] = 255;
  const colors = terrainPaintColors({ def, tiles }, layers, new Float32Array([-10, 0, 0, 10, 0, 0]), [def.origin[0] + 32, 0, def.origin[2] + 32]);
  expect([...colors]).toEqual([1, 0, 0, 0, 0, 1]);
});
