import { expect, test } from "vitest";
import { Scene } from "three/webgpu";
import { createServices, type ActorId } from "../../core/index.ts";
import { generatedRegions } from "../../engine/terrain/generatedGround.ts";
import { riverGroundSignature, RIVER_BLOCK_CELLS, RIVER_BLOCK_SAMPLES } from "../../engine/terrain/riverGround.ts";
import { createRoadTerrainCollision } from "../../engine/terrain/roadTerrainCollision.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import type { RenderBindingContext } from "../sync/renderBinding.ts";
import { publishTerrainSurface, type TerrainSurface } from "../sync/terrainSurfaces.ts";
import { findWaterTerrain, readWaterBed } from "./terrainWaterSource.ts";

test("a river is cut on the drawn and collided bed, and on the saved tiles where that is not drawn", async () => {
  const { def, tiles } = createFlatWorldTerrain({ name: "Bed", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -10, heightMax: 10 });
  const block = new Int16Array(RIVER_BLOCK_SAMPLES);
  block[5 * (RIVER_BLOCK_CELLS + 1) + 7] = -300;
  const river = { signature: riverGroundSignature(def), spacing: 0.5, blocks: new Map([[0, block]]) };
  const data = { def, tiles, riverSurface: { ground: river } as { ground: typeof river } | undefined,
    openTiles: () => ({ read: async () => tiles.get("0_0")!, dispose() {} }) };
  const scene = new Scene(), actor = "act_1" as ActorId;
  const world = { services: createServices(), componentsOf: () => [{ actor: { id: actor }, key: "terrain", component: { data: "bed" } }] };
  const resources = { terrain: async () => data, release() {} };
  const { signal } = new AbortController();
  const x = def.origin[0] + 3.5, z = def.origin[2] + 2.5;
  const bed = async (computeRenderer: unknown, detail = true) => {
    const source = await findWaterTerrain({ world, resources, scene, computeRenderer } as unknown as RenderBindingContext, null, [x, z], null, signal);
    return (await readWaterBed(source, ["0_0"], signal, detail))(x, z);
  };
  expect(await bed({})).toBeCloseTo(-0.3);
  const patch = createRoadTerrainCollision(def, generatedRegions(def, { river })).patches(tiles.get("0_0")!)[0]!;
  const { heights, quadsX, spacing } = patch.primitive.heightfield!;
  expect(heights[2.5 / spacing * (quadsX + 1) + 3.5 / spacing]).toBeCloseTo(-0.3);
  // Lakes and the ocean read the saved tiles; WebGL2 draws them.
  expect(await bed({}, false)).toBe(0);
  expect(await bed(null)).toBe(0);
  // The terrain on show decides: an edit drops the detail there.
  const surface = { generatedGround: () => undefined } as unknown as TerrainSurface;
  publishTerrainSurface(scene, actor, surface);
  expect(await bed({})).toBe(0);
});
