// The far map's GPU textures: filled heights, normals with a hole flag, and paint.

import * as THREE from "three/webgpu";
import type { TerrainGlobalAttributes } from "../../engine/terrain/terrainRenderSource.ts";
import { TERRAIN_WEIGHT_BLOCKS, type TerrainVertexRect } from "../../engine/terrain/terrainRenderData.ts";

/**
 * Global map heights for the GPU: a hole (NaN) takes its nearest valid
 * neighbour's height, so triangles reaching into a discarded hole stay level
 * instead of dropping to the datum where the cut is visible (Forge's fillHoles).
 */
export function fillTerrainHoles(heights: Float32Array, width: number, height: number, fallback: number): Float32Array {
  const out = Float32Array.from(heights);
  for (let pass = 0; pass < width + height; pass += 1) {
    let missing = 0;
    const previous = Float32Array.from(out);
    for (let z = 0; z < height; z += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = z * width + x;
        if (!Number.isNaN(previous[index]!)) continue;
        let sum = 0;
        let count = 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nx = x + dx;
          const nz = z + dz;
          if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
          const value = previous[nz * width + nx]!;
          if (Number.isNaN(value)) continue;
          sum += value;
          count += 1;
        }
        if (count > 0) out[index] = sum / count;
        else missing += 1;
      }
    }
    if (missing === 0) return out;
  }
  for (let index = 0; index < out.length; index += 1) if (Number.isNaN(out[index]!)) out[index] = fallback;
  return out;
}

export function createTerrainFarTextures(global: TerrainGlobalAttributes, fallback: number) {
  const { map } = global;
  const globalHeights = fillTerrainHoles(map.heights, map.width, map.height, fallback);
  const globalHeightTex = new THREE.DataTexture(globalHeights, map.width, map.height, THREE.RedFormat, THREE.FloatType);
  globalHeightTex.magFilter = globalHeightTex.minFilter = THREE.NearestFilter;
  globalHeightTex.needsUpdate = true;
  // Normal X, normal Z, hole flag; alpha spare (Forge keeps the far foliage tint there, 5c).
  const gn = new Uint16Array(map.width * map.height * 4);
  for (let i = 0; i < map.width * map.height; i += 1) {
    gn[i * 4] = THREE.DataUtils.toHalfFloat(global.normals[i * 3]!);
    gn[i * 4 + 1] = THREE.DataUtils.toHalfFloat(global.normals[i * 3 + 1]!);
    gn[i * 4 + 2] = THREE.DataUtils.toHalfFloat(global.normals[i * 3 + 2]!);
    gn[i * 4 + 3] = 0;
  }
  const globalNormalTex = new THREE.DataTexture(gn, map.width, map.height, THREE.RGBAFormat, THREE.HalfFloatType);
  globalNormalTex.magFilter = globalNormalTex.minFilter = THREE.LinearFilter;
  globalNormalTex.needsUpdate = true;
  const globalWeightTex = new THREE.DataArrayTexture(global.weights, map.width, map.height, TERRAIN_WEIGHT_BLOCKS);
  globalWeightTex.format = THREE.RGBAFormat;
  globalWeightTex.type = THREE.UnsignedByteType;
  globalWeightTex.magFilter = globalWeightTex.minFilter = THREE.LinearFilter;
  globalWeightTex.generateMipmaps = false;
  globalWeightTex.needsUpdate = true;
  return {
    heights: globalHeights,
    holes: map.heights.some(Number.isNaN),
    textures: [globalHeightTex, globalNormalTex, globalWeightTex] as const,
  };
}

/** The far map's textures inside `rect` (map samples); holes are filled again over the whole map. */
export function writeTerrainFarTextures(
  global: TerrainGlobalAttributes, far: ReturnType<typeof createTerrainFarTextures>, rect: TerrainVertexRect, fallback: number,
): void {
  const [heightTex, normalTex, weightTex] = far.textures;
  const { map, normals } = global;
  if (far.holes) {
    far.heights.set(fillTerrainHoles(map.heights, map.width, map.height, fallback));
  } else {
    for (let z = rect.z0; z <= rect.z1; z += 1) {
      const start = z * map.width + rect.x0;
      far.heights.set(map.heights.subarray(start, z * map.width + rect.x1 + 1), start);
    }
  }
  const halves = (normalTex.image as { data: Uint16Array }).data;
  for (let z = rect.z0; z <= rect.z1; z += 1) {
    for (let x = rect.x0; x <= rect.x1; x += 1) {
      const sample = z * map.width + x;
      halves[sample * 4] = THREE.DataUtils.toHalfFloat(normals[sample * 3]!);
      halves[sample * 4 + 1] = THREE.DataUtils.toHalfFloat(normals[sample * 3 + 1]!);
      halves[sample * 4 + 2] = THREE.DataUtils.toHalfFloat(normals[sample * 3 + 2]!);
    }
  }
  // The weight array texture reads the far map's own weights (updated in place).
  heightTex.needsUpdate = true;
  normalTex.needsUpdate = true;
  weightTex.needsUpdate = true;
}
