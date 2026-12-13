import type { AssetId } from "../../../core/id.ts";
import type { PaintedFoliageInstance } from "../../foliage/foliagePaint.ts";
import { TERRAIN_MAX_LAYERS, terrainTileLayerWeight, type TerrainTileData, type WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import { BEACH_TYPES, SAND } from "../beachAssets.ts";
import { beachHabitat, deposits, rotation, sandWeights, vegetation, type BeachHabitat } from "../beachHabitat.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { createClearance } from "../geologyLandforms.ts";
import { briefWorldBounds, type WorldBrief } from "../worldBrief.ts";

export type BeachInstances = Map<AssetId, PaintedFoliageInstance[]>;
type Tiles = ReadonlyMap<string, TerrainTileData>;

// Allocate only spare paint channels. Never replace an active road or freshwater bed.
// Forest has an eighth channel available even when both infrastructure masks are occupied.
function paint(def: WorldTerrainDef, tiles: Tiles, env: BeachHabitat, brief: WorldBrief, warnings: string[]) {
  const { layers, origin, spacing, tileQuads } = def;
  const sand = layers.findIndex(l => l.id === "seabed");
  const grain = layers[sand] = { ...layers[sand]!, material: SAND.grain };
  const free: number[] = [];
  for (const [i, layer] of layers.entries()) {
    if (layer.id === "riverbed" ? brief.water.length > 0
      : layer.id === "road" ? brief.roads.nodes.length > 0 || brief.settlements.length > 0 : true) continue;
    let occupied = false;
    for (const tile of tiles.values()) {
      for (let j = 0; j < tile.size ** 2; j++) {
        if (terrainTileLayerWeight(tile, i, j)) { occupied = true; break; }
      }
      if (occupied) break;
    }
    if (!occupied) free.push(i);
  }
  for (let i = layers.length; i < TERRAIN_MAX_LAYERS && free.length < 2; i++) free.unshift(i);
  const [wet, drift] = free;
  if (wet === undefined) {
    warnings.push("Beach uses dry sand only. All other paint channels are reserved.");
    return;
  }
  layers[wet] = { ...grain, id: "swash", name: "Wet sand", material: SAND.wet };
  if (drift !== undefined) layers[drift] = { ...grain, id: "drift", name: "Wind ripples", material: SAND.drift };
  else warnings.push("Beach ripples omitted to preserve road and water paint.");

  // Decide the split before modifying any tile. Both copies of a border read the same original mask.
  const splits = new Map<TerrainTileData, Uint8Array>();
  for (const t of tiles.values()) {
    const count = t.size ** 2;
    const split = new Uint8Array(count * 2);
    splits.set(t, split);
    for (let i = 0; i < count; i++) {
      const w = Math.round(terrainTileLayerWeight(t, sand, i) * 255);
      if (!w) continue;
      const x = origin[0] + (t.x * tileQuads + i % t.size) * spacing;
      const z = origin[2] + (t.z * tileQuads + Math.floor(i / t.size)) * spacing;
      const amounts = sandWeights(env, x, z, t.heights[i]!, w, true, drift !== undefined);
      split[i * 2] = amounts.wet;
      split[i * 2 + 1] = amounts.drift;
    }
  }
  for (const [t, split] of splits) {
    const count = t.size ** 2;
    // The shipped ocean palettes all occupy two RGBA blocks (7 or 8 channels).
    t.layerCount = layers.length;
    const offset = (k: number) => Math.floor(k / 4) * count * 4 + k % 4;
    for (let i = 0; i < count; i++) {
      const a = split[2 * i]!, b = split[2 * i + 1]!;
      t.weights[offset(sand) + i * 4]! -= a + b;
      t.weights[offset(wet) + i * 4] = a;
      if (drift !== undefined) t.weights[offset(drift) + i * 4] = b;
    }
  }
}

export function buildBeach(brief: WorldBrief, ground: BriefTerrain, def: WorldTerrainDef, tiles: Tiles,
  blocked: (point: [number, number]) => boolean, density: number, warnings: string[]): BeachInstances {
  const { ocean, ...land } = ground;
  if (!ocean) throw Error("Missing ocean for natural shore");
  const protectedLand = brief.settlements.length || brief.roads.nodes.length || brief.water.length || brief.landmarks.length;
  const clear = createClearance(brief, land, briefWorldBounds(brief));
  const env = beachHabitat(def, tiles, brief.seed, ocean.surfaceLevel,
    (x, z) => !!protectedLand && (clear(x, z) <= 0 || blocked([x, z])));
  const groups: BeachInstances = new Map();
  const plants = density > 0 ? vegetation(env, density) : [];
  for (const item of [...plants, ...deposits(env)]) {
    const { name, scale, seed, yaw } = item;
    const x = Math.fround(item.x), z = Math.fround(item.z);
    // Only the shell chips have a mesh base shallower than the 1.2 mm contact depth.
    const sink = name === "chips" ? (.0012 - .0010546603007242084) * scale : 0;
    const id = BEACH_TYPES[name];
    const list = groups.get(id) ?? [];
    list.push({ position: [x, env.h(x, z)! - sink, z], rotation: rotation(env.normal(x, z), yaw), scale, seed });
    groups.set(id, list);
  }
  paint(def, tiles, env, brief, warnings);
  return groups;
}
