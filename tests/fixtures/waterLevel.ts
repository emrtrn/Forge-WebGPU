import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDocument, stringifyDocument, TerrainAssetType, type AssetId } from "../../src/core/index.ts";
import { encodeTerrainGlobalMap } from "../../src/engine/terrain/terrainGlobalMapFile.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../src/engine/terrain/terrainRenderSource.ts";
import { encodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import { createLakeFixture } from "../../src/engine/water/lakeTestFixture.ts";

export const WATER_LEVEL = "content/levels/water-authoring-smoke";
export const WATER_TERRAIN = "act_00000000000000000000000000007a01";
export const WATER_LAKE = "act_00000000000000000000000000007a02";
export const WATER_RIVER = "act_00000000000000000000000000007a03";
export const WATER_OCEAN = "act_00000000000000000000000000007a04";
const ASSET: AssetId = "ast_00000000000000000000000000007a01";
const STEM = "content/terrain/water-authoring-smoke";
const IDENTITY = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };

export function writeWaterLevel(root: string): void {
  const write = (path: string, bytes: string | Uint8Array) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  };
  const fixture = createLakeFixture();
  fixture.def.splines = [{ id: "river-channel", coordinateSpace: "world", name: "River channel",
    points: [{ id: "a", position: [36, 17, 8], width: 3, falloff: 2 }, { id: "b", position: [54, 16.5, 8], width: 3, falloff: 2 }],
    segments: [{ id: "s", startPointId: "a", endPointId: "b" }] }];
  for (const [key, tile] of fixture.tiles) write(`${STEM}.tiles/${key}.tile.bin`, encodeTerrainTile(tile, { heightMin: -64, heightMax: 64, heightFormat: "f32" }));
  write(`${STEM}.global.bin`, encodeTerrainGlobalMap(fixture.def, buildTerrainGlobalAttributes(worldTerrainRenderSource(fixture.def, fixture.tiles))));
  write(`${STEM}.terrain.json`, stringifyDocument(dataDocument(TerrainAssetType, ASSET, fixture.def as unknown as Record<string, unknown>)));
  const actors = [
    { id: WATER_TERRAIN, name: "Water Terrain", class: null, parent: null, spatiallyLoaded: false,
      transform: { ...IDENTITY, p: [0, 10, 0] }, components: { terrain: { type: "forge.terrain@2", data: ASSET } } },
    { id: WATER_LAKE, name: "Test Lake", class: null, parent: WATER_TERRAIN, spatiallyLoaded: false,
      transform: { ...IDENTITY, p: [-20, 2, -12] }, components: { water: { type: "forge.lake@1", terrain: WATER_TERRAIN, size: 120 } } },
    { id: WATER_RIVER, name: "Test River", class: null, parent: WATER_TERRAIN, spatiallyLoaded: false,
      transform: { ...IDENTITY, p: [36, 7, 8] }, components: { water: { type: "forge.river@1", terrain: WATER_TERRAIN, spline: "river-channel" } } },
    { id: WATER_OCEAN, name: "Test Ocean", class: null, parent: WATER_TERRAIN, spatiallyLoaded: false,
      transform: { ...IDENTITY, p: [0, 0.5, 0] }, components: { water: { type: "forge.ocean@1", terrain: WATER_TERRAIN, offshorePolicy: "all" } } },
  ];
  write(`${WATER_LEVEL}/level.json`, `${JSON.stringify({ schema: "forge.level/1", id: "lvl_00000000000000000000000000007a01", settings: { cellSize: 128 }, actors }, null, 2)}\n`);
}
