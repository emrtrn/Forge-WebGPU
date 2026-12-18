// A river in a carved channel that falls about a metre over 60 m, on ground with grass of its own: what a river
// ecosystem (PRE-11a / PRE-13a) grows on and what it clears.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { dataDocument, stringifyDocument, TerrainAssetType, type AssetId } from "../../src/core/index.ts";
import { encodeTerrainGlobalMap } from "../../src/engine/terrain/terrainGlobalMapFile.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../src/engine/terrain/terrainRenderSource.ts";
import { encodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import { createLakeFixture } from "../../src/engine/water/lakeTestFixture.ts";

export const RIVER_ECO_LEVEL = "content/levels/river-ecosystem-smoke";
export const RIVER_ECO_TERRAIN = "act_00000000000000000000000000007b01";
export const RIVER_ECO_RIVER = "act_00000000000000000000000000007b02";
/** In the level written with `wall`: a block over the near bank (PRE K3). */
export const RIVER_ECO_WALL = "act_00000000000000000000000000007b04";
const ASSET: AssetId = "ast_00000000000000000000000000007b01";
const STEM = "content/terrain/river-ecosystem-smoke";
const GRASS = "ast_a45d5053a1844dbb434c8593f9e21d5c";
const IDENTITY = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };

/** Channel axis z, its ends in x, and the bed's height over the terrain origin. */
const AXIS = 40, FROM = -8, TO = 52;
const bedAt = (x: number): number => 4.4 - (x - FROM) * 0.018;

export function riverEcosystemTerrain() {
  const { def, tiles } = createLakeFixture();
  for (const tile of tiles.values()) for (let z = 0; z <= 64; z += 1) for (let x = 0; x <= 64; x += 1) {
    const wx = tile.x * 64 + x - 64, wz = tile.z * 64 + z - 64, off = Math.abs(wz - AXIS);
    if (off > 12 || wx < FROM - 4 || wx > TO + 4) continue;
    // A flat bed 4 m wide, then banks of 1 in 2.
    tile.heights[z * tile.size + x] = Math.min(6, bedAt(wx) + Math.max(0, off - 2) * 0.5);
  }
  const at = (x: number) => [x, def.origin[1] + bedAt(x) + 0.6, AXIS] as [number, number, number];
  def.splines = [{ id: "channel", coordinateSpace: "world", name: "Channel",
    points: [{ id: "a", position: at(FROM), width: 2.5, falloff: 2 }, { id: "b", position: at(TO), width: 2.5, falloff: 2 }],
    segments: [{ id: "s", startPointId: "a", endPointId: "b" }] }];
  return { def, tiles };
}

/** `planted`: the river already has this ecosystem profile, and a wall stands on its bank. */
export function writeRiverEcosystemLevel(root: string, level = RIVER_ECO_LEVEL, planted?: string): void {
  const write = (path: string, bytes: string | Uint8Array) => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  };
  const { def, tiles } = riverEcosystemTerrain();
  for (const [key, tile] of tiles) write(`${STEM}.tiles/${key}.tile.bin`, encodeTerrainTile(tile, { heightMin: -64, heightMax: 64, heightFormat: "f32" }));
  write(`${STEM}.global.bin`, encodeTerrainGlobalMap(def, buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles))));
  write(`${STEM}.terrain.json`, stringifyDocument(dataDocument(TerrainAssetType, ASSET, def as unknown as Record<string, unknown>)));
  const actors = [
    { id: RIVER_ECO_TERRAIN, name: "River Terrain", class: null, parent: null, spatiallyLoaded: false, transform: { ...IDENTITY, p: [0, 10, 0] },
      components: { terrain: { type: "forge.terrain@2", data: ASSET },
        foliage: { type: "forge.landscapeFoliage@1", rules: [{ id: "grass", layer: "ground", foliageType: GRASS, density: 1, minWeight: 0.5, seed: 7 }] } } },
    { id: RIVER_ECO_RIVER, name: "Test River", class: null, parent: RIVER_ECO_TERRAIN, spatiallyLoaded: false, transform: { ...IDENTITY, p: [FROM, 5, AXIS] },
      components: { water: { type: "forge.river@1", terrain: RIVER_ECO_TERRAIN, spline: "channel" },
        ...(planted ? { riverEcosystem: { type: "forge.riverEcosystem@1", profile: planted, seed: 42 } } : {}) } },
    ...(planted ? [{ id: RIVER_ECO_WALL, name: "Wall", class: null, parent: null, spatiallyLoaded: false, transform: { p: [22, 15, AXIS - 5], r: [0, 0, 0, 1], s: [30, 4, 6] },
      components: { shape: { type: "forge.shape@2", primitive: "cube", color: "#c8c8c8" } } }] : []),
    { id: "act_00000000000000000000000000007b03", name: "Sun", class: null, parent: null, spatiallyLoaded: false,
      transform: { ...IDENTITY, p: [0, 40, 0] }, components: { light: { type: "forge.directionalLight@1" } } },
  ];
  write(`${level}/level.json`, `${JSON.stringify({ schema: "forge.level/1", id: planted ? "lvl_00000000000000000000000000007b02" : "lvl_00000000000000000000000000007b01", settings: { cellSize: 128 }, actors }, null, 2)}\n`);
}
