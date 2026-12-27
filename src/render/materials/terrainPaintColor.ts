// The ground's colour on the CPU: each paint layer's mean texture colour, mixed by the paint at a point. What
// continues the ground without the terrain's own material (a road wall's backfill) wears it wherever the surface
// cache has nothing for it: past its window, on a profile or a backend without one.
import { Color } from "three/webgpu";
import { terrainLayerWeightsAt } from "../../engine/terrain/terrainHeightQuery.ts";
import type { WorldTerrainDocument } from "../../engine/terrain/terrainLoader.ts";
import { tileKey } from "../../engine/terrain/terrainTypes.ts";
import type { TerrainLayerInput } from "../resources/terrains.ts";
import { readTerrainLayerPixels } from "./terrainLayerArray.ts";

/** Pixels read for a mean, at most about. */
const SAMPLES = 4096;

/** A layer's mean colour, linear; its flat colour where the texture cannot be read, as the terrain draws it then. */
export function terrainLayerMeanColor({ texture, flipY, color }: Pick<TerrainLayerInput, "texture" | "flipY" | "color">): Color {
  // The same pixels the terrain's layer array read, kept decoded.
  const pixels = texture && readTerrainLayerPixels(texture, flipY);
  if (!pixels) return new Color(color);
  const count = pixels.width * pixels.height, mean = new Color(0, 0, 0), one = new Color();
  // An odd step walks through all columns of an image with an even width.
  const step = Math.max(1, Math.floor(count / SAMPLES)) | 1;
  let samples = 0;
  for (let i = 0; i < count; i += step, samples += 1) {
    mean.add(one.setRGB(pixels.data[4 * i]! / 255, pixels.data[4 * i + 1]! / 255, pixels.data[4 * i + 2]! / 255, "srgb"));
  }
  return mean.multiplyScalar(1 / samples);
}

/** Linear RGB per vertex; `positions` lie around `centre`. */
export function terrainPaintColors(
  { def, tiles }: WorldTerrainDocument, layers: readonly Color[], positions: Float32Array, centre: readonly [number, number, number],
): Float32Array {
  const colors = new Float32Array(positions.length), weights: number[] = [], mixed = new Color(), plain = layers[0] ?? new Color("#808080");
  const lookup = { tile: (x: number, z: number) => tiles.get(tileKey(x, z)) };
  for (let i = 0; i < positions.length; i += 3) {
    const paint = terrainLayerWeightsAt(def, lookup, positions[i]! + centre[0], positions[i + 2]! + centre[2], weights) ?? [];
    let total = 0;
    mixed.setRGB(0, 0, 0);
    for (const [layer, color] of layers.entries()) {
      const weight = paint[layer] ?? 0;
      total += weight;
      mixed.r += color.r * weight; mixed.g += color.g * weight; mixed.b += color.b * weight;
    }
    (total > 0 ? mixed.multiplyScalar(1 / total) : plain).toArray(colors, i);
  }
  return colors;
}
