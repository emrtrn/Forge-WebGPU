// The off-road test level (plan phase 8, decision F8-I), ported from Forge
// WebGL tools/world/offroadTestWorld.ts @ forge-webgl-final (04b5fb23): a
// 256 × 256 m World Terrain of 2 × 2 tiles with gentle relief. A dirt road
// runs along +Z through a mud, a snow and a sand patch, so one straight drive
// from the start crosses every soft surface; the fields either side are grass.
//
// The road and soft patches are Forge's. A side basin and a World Environment
// give the test route a live water and snow scenario. The level keeps Forge's
// sky and sun through the importer's converters, a Player
// Start and the starter pack's third-person character beside the Doruk K-180
// from the vehicles pack, and Forge's damage test models (plan 8f, F8-O;
// imported into the project's content/forge with their fracture / deformable
// assets): a crate on the road ahead, an anchored wall and a flat dent panel.
// It lives in the samples/offroad project; `npm run world:offroad` rewrites it
// deterministically.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ActorDoc, ActorId, AssetId, LevelDoc, LevelId, Transform } from "../../src/core/index.ts";
import { LEVEL_SCHEMA, TerrainAssetType, dataDocument, stringifyDocument } from "../../src/core/index.ts";
import { environmentActors } from "../../src/engine/forgeImport/environment.ts";
import { stableHex } from "../../src/engine/forgeImport/ids.ts";
import { forgeLightSources, lightActors } from "../../src/engine/forgeImport/lights.ts";
import { playerStartActor, terrainActor } from "../../src/engine/forgeImport/placements.ts";
import { encodeTerrainGlobalMap } from "../../src/engine/terrain/terrainGlobalMapFile.ts";
import { terrainHeightAt } from "../../src/engine/terrain/terrainHeightQuery.ts";
import { buildTerrainGlobalAttributes, worldTerrainRenderSource } from "../../src/engine/terrain/terrainRenderSource.ts";
import { decodeTerrainTile, encodeTerrainTile } from "../../src/engine/terrain/terrainTileCodec.ts";
import {
  terrainGlobalMapPath, terrainTileHeightRange, terrainTilePath, terrainWeightBlockCount, tileKey, TERRAIN_LAYERS_PER_WEIGHT_BLOCK,
  type TerrainTileData, type WorldTerrainDef,
} from "../../src/engine/terrain/terrainTypes.ts";

/** The project the level lives in and its folder, repo-relative. */
export const OFFROAD_TEST_PROJECT = "samples/offroad";
export const OFFROAD_TEST_FOLDER = "content/levels/offroad-test";
/** Folder-relative files: the level and the terrain document (tiles and global map beside it). */
export const OFFROAD_TEST_LEVEL = "level.json";
export const OFFROAD_TEST_TERRAIN = "terrain/offroad.terrain.json";
/** Repo-relative file behind a folder-relative path. */
export function offroadTestFixtureFile(path: string): string {
  return `${OFFROAD_TEST_PROJECT}/${OFFROAD_TEST_FOLDER}/${path}`;
}

const LEVEL_ID: LevelId = "lvl_17261725513648358e28f9653bc52074";
const TERRAIN_ID: AssetId = "ast_642afff99be24d20ac784425b3b3a14a";
/** Starter pack: the third-person game mode and its character. */
const THIRD_PERSON_MODE: AssetId = "ast_e6d05b8d29f1a98eda5845b66230a3af";
const THIRD_PERSON_CHARACTER: AssetId = "ast_51a0892922a0100f47b9531b44f4944c";
/** Vehicles pack: the Doruk K-180. */
const DORUK_K180: AssetId = "ast_3ea5eef6ae5a4f4d8ce74046cebac205";
/** Forge's damage test models in content/forge (unit cubes standing on their base) and their damage assets. */
const DAMAGE_PROPS: readonly {
  readonly key: string; readonly name: string; readonly mesh: AssetId; readonly asset: AssetId;
  readonly component: "fracturable" | "deformable"; readonly at: readonly [number, number]; readonly scale: [number, number, number];
}[] = [
  // On the road, in the truck's path before the mud.
  { key: "crate", name: "Breakable Crate", mesh: "ast_526010fb4eee59119d8659244fe7b520", asset: "ast_49cea438b5db44ea544e5c4384dc0264", component: "fracturable", at: [0.6, -92], scale: [1, 1, 1] },
  { key: "wall", name: "Breakable Wall", mesh: "ast_e7e1f5f661a2328ffe79d0850cc38b82", asset: "ast_2225217e9124c7b8d43e67f53828ee97", component: "fracturable", at: [9, -100], scale: [4, 2.5, 0.3] },
  // Flat, so a drop from above dents its face.
  { key: "panel", name: "Dent Panel", mesh: "ast_ee00bc379ee3899cc05cb7fb9c325fbb", asset: "ast_440f8a5e8025d8d2c2de127e4185f9e4", component: "deformable", at: [-8, -100], scale: [2, 0.12, 2] },
];

const TILES = 2;
const TILE_QUADS = 128;
const SPACING = 1;
const HEIGHT_MIN = -32;
const HEIGHT_MAX = 32;
const ROAD_HALF_WIDTH = 4;
/** Soft patches along the road: [layer index, start Z, end Z]. */
const PATCHES: readonly (readonly [number, number, number])[] = [[2, -70, -30], [3, -10, 30], [4, 50, 90]];
/** Metres a patch edge fades over, so grip blends instead of switching. */
const EDGE = 3;
/** The vehicle's start: on the road, south of the first patch, facing +Z. */
export const OFFROAD_TEST_START: readonly [number, number] = [0, -105];
/** A drive-through bowl beside the road between the crate and the mud patch. */
export const OFFROAD_TEST_PUDDLE = { x: 10, z: -82, size: 12, depth: 0.2 } as const;
const PUDDLE_BOWL_RADIUS = 6;
/** Forge's look for the level, in Forge's level fields (converted by the importer's converters). */
const LOOK = {
  worldSettings: { backgroundColor: "#a9c9df", ambientColor: "#cfdeed", ambientIntensity: 0.55 },
  skyAtmosphere: { rayleigh: 1.4, turbidity: 3, mie: 0.003, mieDirectionalG: 0.8 },
  lights: [{ id: "sun", type: "directional", position: [3, 9, 4], name: "Sun", rotation: [-55, 35, 0], color: "#ffffff", intensity: 2, castShadow: true }],
};

export interface OffroadTestWorld {
  def: WorldTerrainDef;
  tiles: Map<string, TerrainTileData>;
  tileBytes: Map<string, Uint8Array>;
  globalBytes: Uint8Array;
  heightAt(x: number, z: number): number | null;
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** 0..1 inside a patch spanning [start, end] along Z and the road plus a shoulder across X. */
function patchWeight(x: number, z: number, start: number, end: number): number {
  const along = smoothstep(start - EDGE, start, z) * (1 - smoothstep(end, end + EDGE, z));
  return along * (1 - smoothstep(ROAD_HALF_WIDTH + 12, ROAD_HALF_WIDTH + 12 + EDGE, Math.abs(x)));
}

function originalHeightAt(x: number, z: number): number {
  const relief = 1.2 * Math.sin(x / 23) * Math.cos(z / 31) + 0.6 * Math.sin((x + z) / 47);
  // The road corridor flattens out so the drive itself stays level.
  const road = 1 - smoothstep(ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 10, Math.abs(x));
  // Soft patches sit in shallow hollows, which reads as wet ground.
  const hollow = PATCHES.reduce((depth, [, start, end]) => Math.max(depth, patchWeight(x, z, start, end)), 0) * 0.3;
  return relief * (1 - road * 0.9) - hollow;
}

const puddleBed = originalHeightAt(OFFROAD_TEST_PUDDLE.x, OFFROAD_TEST_PUDDLE.z) - .36;

function heightAtWorld(x: number, z: number): number {
  const height = originalHeightAt(x, z);
  const radius = Math.hypot(x - OFFROAD_TEST_PUDDLE.x, z - OFFROAD_TEST_PUDDLE.z);
  if (radius >= PUDDLE_BOWL_RADIUS) return height;
  // Keep the bowl's rim above the water before blending back into the downhill field.
  const blend = 1 - smoothstep(5, PUDDLE_BOWL_RADIUS, radius);
  return height * (1 - blend) + (puddleBed + .014 * radius ** 2) * blend;
}

/** grass, dirt, mud, snow, sand weights at one vertex; they sum to 1. */
function layerWeights(x: number, z: number): number[] {
  const weights = [0, 0, 0, 0, 0];
  let rest = 1;
  for (const [layer, start, end] of PATCHES) {
    const weight = Math.min(rest, patchWeight(x, z, start, end));
    weights[layer] = weight;
    rest -= weight;
  }
  weights[1] = rest * (1 - smoothstep(ROAD_HALF_WIDTH - 1, ROAD_HALF_WIDTH + 1, Math.abs(x)));
  weights[0] = rest - weights[1]!;
  return weights;
}

export function generateOffroadTestWorld(): OffroadTestWorld {
  const extent = TILES * TILE_QUADS * SPACING;
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Offroad Test", tileQuads: TILE_QUADS, spacing: SPACING,
    tilesX: TILES, tilesZ: TILES, origin: [-extent / 2, 0, -extent / 2], heightMin: HEIGHT_MIN, heightMax: HEIGHT_MAX,
    layers: [
      { id: "grass", name: "Grass", color: "#5f9449" },
      { id: "dirt", name: "Dirt Road", color: "#8a6441", weather: { wetPhysicalMaterial: "mud" } },
      { id: "mud", name: "Mud", color: "#4a3626", physicalMaterial: "mud" },
      { id: "snow", name: "Snow", color: "#dce7ec", physicalMaterial: "snow" },
      { id: "sand", name: "Sand", color: "#c9a96b", physicalMaterial: "sand" },
    ],
    tiles: [], collision: true,
  };
  const size = TILE_QUADS + 1;
  const count = size * size;
  const layerCount = def.layers.length;
  const tiles = new Map<string, TerrainTileData>();
  const tileBytes = new Map<string, Uint8Array>();
  for (let tz = 0; tz < TILES; tz += 1) {
    for (let tx = 0; tx < TILES; tx += 1) {
      const heights = new Float32Array(count);
      const weights = new Uint8Array(terrainWeightBlockCount(layerCount) * count * 4);
      for (let z = 0; z < size; z += 1) {
        for (let x = 0; x < size; x += 1) {
          const worldX = def.origin[0] + (tx * TILE_QUADS + x) * SPACING;
          const worldZ = def.origin[2] + (tz * TILE_QUADS + z) * SPACING;
          const vertex = z * size + x;
          heights[vertex] = heightAtWorld(worldX, worldZ);
          // Bytes are capped by what is left so rounding never overflows 255; grass takes the rest.
          let left = 255;
          const bytes = layerWeights(worldX, worldZ).map((weight, layer) => {
            if (layer === 0) return 0;
            const byte = Math.min(Math.round(weight * 255), left);
            left -= byte;
            return byte;
          });
          bytes[0] = left;
          bytes.forEach((byte, layer) => {
            const block = Math.floor(layer / TERRAIN_LAYERS_PER_WEIGHT_BLOCK);
            weights[block * count * 4 + vertex * 4 + (layer % TERRAIN_LAYERS_PER_WEIGHT_BLOCK)] = byte;
          });
        }
      }
      const key = tileKey(tx, tz);
      const bytes = encodeTerrainTile({ x: tx, z: tz, size, heights, layerCount, weights }, { heightMin: HEIGHT_MIN, heightMax: HEIGHT_MAX });
      const tile = decodeTerrainTile(bytes);
      const range = terrainTileHeightRange(tile);
      def.tiles.push({ key, minHeight: range.min, maxHeight: range.max });
      tiles.set(key, { x: tile.x, z: tile.z, size: tile.size, heights: tile.heights, layerCount: tile.layerCount, weights: tile.weights });
      tileBytes.set(key, bytes);
    }
  }
  const globalBytes = encodeTerrainGlobalMap(def, buildTerrainGlobalAttributes(worldTerrainRenderSource(def, tiles)));
  const lookup = { tile: (x: number, z: number) => tiles.get(tileKey(x, z)) };
  return { def, tiles, tileBytes, globalBytes, heightAt: (x, z) => terrainHeightAt(def, lookup, x, z) };
}

const actorId = (key: string): ActorId => `act_${stableHex(`${LEVEL_ID}/actor/${key}`)}`;

function classActor(key: string, name: string, cls: AssetId, p: [number, number, number], r: [number, number, number, number]): ActorDoc {
  return { id: actorId(key), name, class: cls, parent: null, spatiallyLoaded: false, transform: { p, r, s: [1, 1, 1] }, overrides: {} };
}

const LOCAL: Transform = { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] };

function damageProp(prop: (typeof DAMAGE_PROPS)[number], ground: (x: number, z: number) => number): ActorDoc {
  const [x, z] = prop.at;
  return {
    id: actorId(prop.key), name: prop.name, class: null, parent: null, spatiallyLoaded: false,
    transform: { p: [x, ground(x, z), z], r: [0, 0, 0, 1], s: prop.scale },
    components: {
      mesh: { type: "forge.staticMesh@2", parent: null, local: structuredClone(LOCAL), mesh: prop.mesh, castShadow: true, collision: true },
      [prop.component]: { type: `forge.${prop.component}@1`, asset: prop.asset, enabled: true },
    },
  } as ActorDoc;
}

function weatherFixtures(ground: (x: number, z: number) => number): ActorDoc[] {
  const { x, z, size, depth } = OFFROAD_TEST_PUDDLE;
  return [
    {
      id: actorId("worldEnvironment"), name: "World Environment", class: null, parent: null, spatiallyLoaded: false,
      transform: structuredClone(LOCAL),
      components: { environment: { type: "forge.worldEnvironment@3", surface: {
        weatherDrivesSurface: true, snowAccumulationRate: .2, snowDepthRate: .04, snowDepthMeltRate: .035,
        snowMeltRate: .1, puddleFillRate: .1, dryingRate: .08,
      } } },
    },
    {
      id: actorId("wheelPuddle"), name: "Wheel Ripple Puddle", class: null, parent: null, spatiallyLoaded: false,
      transform: { p: [x, ground(x, z) + depth, z], r: [0, 0, 0, 1], s: [1, 1, 1] },
      components: { puddle: { type: "forge.puddle@1", parent: null, local: structuredClone(LOCAL), size, followWeather: false } },
    },
  ];
}

/** The terrain, Forge's look, a Player Start, the third-person character beside the Doruk K-180 on the road and the damage test props. */
export function offroadTestLevel(world: OffroadTestWorld): LevelDoc {
  const [startX, startZ] = OFFROAD_TEST_START;
  const ground = (x: number, z: number) => world.heightAt(x, z)!;
  // Facing -X, towards the truck.
  const towardsTruck: [number, number, number, number] = [0, -Math.SQRT1_2, 0, Math.SQRT1_2];
  const walkerX = startX + 2.8; // inside the 3.5 m vehicle entry radius, clear of the 2.45 m wide body
  const walker: [number, number, number] = [walkerX, ground(walkerX, startZ), startZ];
  const look = structuredClone(LOOK) as unknown as Parameters<typeof environmentActors>[0];
  return {
    schema: LEVEL_SCHEMA,
    id: LEVEL_ID,
    settings: { cellSize: 128, gameMode: THIRD_PERSON_MODE },
    actors: [
      terrainActor(actorId("terrain"), "Offroad Terrain", world.def, TERRAIN_ID),
      ...environmentActors(look, actorId).actors,
      ...lightActors(forgeLightSources(look, []), actorId).actors,
      ...weatherFixtures(ground),
      playerStartActor(actorId("playerStart"), { p: walker, r: towardsTruck, s: [1, 1, 1] }),
      classActor("character", "TPS Character", THIRD_PERSON_CHARACTER, walker, towardsTruck),
      // Wheels just above the road: the suspension settles the truck on the first steps.
      classActor("truck", "Doruk K-180", DORUK_K180, [startX, ground(startX, startZ) + 0.3, startZ], [0, 0, 0, 1]),
      ...DAMAGE_PROPS.map((prop) => damageProp(prop, ground)),
    ],
  } as LevelDoc;
}

/** Folder-relative path → bytes of every file the generator owns. */
export function offroadTestFiles(world: OffroadTestWorld): Map<string, Uint8Array> {
  const text = (value: unknown) => new TextEncoder().encode(stringifyDocument(value));
  const files = new Map<string, Uint8Array>();
  files.set(OFFROAD_TEST_LEVEL, text(offroadTestLevel(world)));
  files.set(OFFROAD_TEST_TERRAIN, text(dataDocument(TerrainAssetType, TERRAIN_ID, world.def as never)));
  for (const [key, bytes] of world.tileBytes) files.set(terrainTilePath(OFFROAD_TEST_TERRAIN, key), bytes);
  files.set(terrainGlobalMapPath(OFFROAD_TEST_TERRAIN), world.globalBytes);
  return files;
}

/** `npm run world:offroad`: rewrites the level from the generator. */
export async function writeOffroadTestWorld(repoRoot: string): Promise<string[]> {
  const written: string[] = [];
  for (const [path, bytes] of offroadTestFiles(generateOffroadTestWorld())) {
    const file = join(repoRoot, offroadTestFixtureFile(path));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
    written.push(offroadTestFixtureFile(path));
  }
  return written;
}
