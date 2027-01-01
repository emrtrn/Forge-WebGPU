import { GROUND_AREA_SPREAD, type GroundArea } from "../../terrain/groundAreas.ts";
import { quantizeTerrainWeights, type TerrainUndoPatch } from "../../terrain/terrainEdit.ts";
import { padWeight, type TerrainPad } from "../../terrain/terrainPads.ts";
import { tileKey, type TerrainTileData, type WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import { type BriefTerrain } from "../briefTerrain.ts";
import { createErosionPaint } from "../erosionPaint.ts";
import { smoothstep } from "../geologyLandformMath.ts";
import type { openGroundSoilTransfer, GroundCover } from "../groundCover.ts";
import { PILOT_TUNING } from "./temporarySteps.ts";

export function writeWeights(tile: TerrainTileData, index: number, weights: number[] | Uint8Array): void {
  const bytes = weights instanceof Uint8Array ? weights : quantizeTerrainWeights(weights);
  bytes.forEach((weight, layer) => {
    tile.weights[Math.floor(layer / 4) * tile.size * tile.size * 4 + index * 4 + layer % 4] = weight;
  });
}

/** Exchange grass and soil after road/pad painting so their blend and the plant masks stay coherent. */
export function applyNaturalSoil(tile: TerrainTileData, transfers: Float32Array, surface: NonNullable<ReturnType<typeof openGroundSoilTransfer>>): void {
  const offset = (layer: number) => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4;
  const open = offset(surface.open), soil = offset(surface.soil);
  const grass = surface.grass.map(offset);
  for (const [index, transfer] of transfers.entries()) {
    if (transfer === 0) continue;
    const vertex = index * 4;
    const grassBytes = grass.reduce((sum, layer) => sum + tile.weights[layer + vertex]!, 0);
    const oldGrass = tile.weights[open + vertex]!, oldSoil = tile.weights[soil + vertex]!;
    const shift = Math.max(-oldSoil, Math.min(oldGrass, Math.round(grassBytes * transfer)));
    tile.weights[open + vertex] = oldGrass - shift;
    tile.weights[soil + vertex] = oldSoil + shift;
  }
}

export function applyErosionPaint(
  def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, ground: BriefTerrain, cover: GroundCover | null,
  slopeAt: (gi: number, gj: number) => number,
): void {
  const { erosion } = ground;
  if (!erosion) return;
  const paint = createErosionPaint(cover, def.geology!.erosion!.talus);
  if (!paint) return;
  const { origin, spacing, tileQuads } = def;
  const bytes = new Uint8Array(def.layers.length);
  for (const tile of tiles.values()) {
    const offsets = def.layers.map((_, layer) => Math.floor(layer / 4) * tile.size * tile.size * 4 + layer % 4);
    for (let j = 0; j < tile.size; j += 1) {
      const z = origin[2] + (tile.z * tileQuads + j) * spacing;
      for (let i = 0; i < tile.size; i += 1) {
        const x = origin[0] + (tile.x * tileQuads + i) * spacing;
        const change = erosion(x, z);
        if (change === 0) continue;
        const index = j * tile.size + i;
        const cutOrFill = Math.abs(tile.heights[index]! - Math.fround(ground.height(x, z)));
        const remaining = change * (1 - smoothstep(cutOrFill / 0.5));
        if (remaining === 0) continue;
        for (let layer = 0; layer < bytes.length; layer += 1) bytes[layer] = tile.weights[index * 4 + offsets[layer]!]!;
        paint(bytes, remaining, slopeAt(tile.x * tileQuads + i, tile.z * tileQuads + j));
        writeWeights(tile, index, bytes);
      }
    }
  }
}

/**
 * Paints the settlement ground under every pad with `PILOT_TUNING.padPaint`
 * (inside the pad, easing out beyond it), blended over the paint already there.
 * Plants grow from the paint, so none stands in a building or its yard.
 */
export function paintPads(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, pads: readonly TerrainPad[], layerId: string, fade = PILOT_TUNING.padPaint.fade): void {
  const layer = def.layers.findIndex((entry) => entry.id === layerId);
  if (layer < 0) return;
  const quads = def.tileQuads;
  for (const pad of pads) {
    const shape: TerrainPad = { polygon: pad.polygon, height: pad.height, falloff: fade };
    const xs = pad.polygon.map(([x]) => x);
    const zs = pad.polygon.map(([, z]) => z);
    const [minI, maxI] = [Math.floor((Math.min(...xs) - fade - def.origin[0]) / def.spacing), Math.ceil((Math.max(...xs) + fade - def.origin[0]) / def.spacing)];
    const [minJ, maxJ] = [Math.floor((Math.min(...zs) - fade - def.origin[2]) / def.spacing), Math.ceil((Math.max(...zs) + fade - def.origin[2]) / def.spacing)];
    for (const tile of tiles.values()) {
      const [baseI, baseJ] = [tile.x * quads, tile.z * quads];
      for (let j = Math.max(minJ, baseJ); j <= Math.min(maxJ, baseJ + quads); j += 1) {
        for (let i = Math.max(minI, baseI); i <= Math.min(maxI, baseI + quads); i += 1) {
          const weight = padWeight(shape, def.origin[0] + i * def.spacing, def.origin[2] + j * def.spacing);
          if (weight <= 0) continue;
          const index = (j - baseJ) * tile.size + (i - baseI);
          const current = Array.from({ length: tile.layerCount }, (_, k) =>
            tile.weights[Math.floor(k / 4) * tile.size * tile.size * 4 + index * 4 + k % 4]! / 255);
          writeWeights(tile, index, current.map((value, k) => value * (1 - weight) + (k === layer ? weight : 0)));
        }
      }
    }
  }
}

/** The 2 m paint of the areas, for the far view, and what it replaced. `narrow` layers spread less: a path is thinner than a cell. */
export function paintGroundAreas(def: WorldTerrainDef, tiles: ReadonlyMap<string, TerrainTileData>, areas: readonly GroundArea[], narrow: string): TerrainUndoPatch[] {
  const before = new Map([...tiles.values()].map((tile) => [tile, tile.weights.slice()]));
  for (const { layer, polygon } of areas) paintPads(def, tiles, [{ polygon, height: 0, falloff: 0 }], layer, layer === narrow ? GROUND_AREA_SPREAD / 3 : GROUND_AREA_SPREAD);
  return [...before].filter(([tile, weights]) => weights.some((weight, i) => weight !== tile.weights[i])).map(([tile, weights]) => ({
    key: tileKey(tile.x, tile.z), rect: { x0: 0, z0: 0, x1: tile.size - 1, z1: tile.size - 1 },
    before: { heights: tile.heights, weights }, after: { heights: tile.heights, weights: tile.weights },
  }));
}
