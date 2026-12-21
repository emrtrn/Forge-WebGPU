import { regionalLodLevels } from "./regionalLod.ts";
import { createSurfaceQuery, type SurfaceRegion } from "./surfaceRegions.ts";
import { terrainHeightAt, type TerrainQueryDef } from "./terrainHeightQuery.ts";
import { terrainTileWorldBounds, type TerrainTileData, type TerrainWorldBounds, type WorldTerrainDef } from "./terrainTypes.ts";
import { terrainHeightfield } from "./worldTerrainActor.ts";

const BLOCK_QUADS = 8;

export type RoadTerrainPatch = ReturnType<typeof terrainHeightfield> & { readonly suffix: string };

/** Compile the same fixed detail grid that the renderer reaches near the road. */
export function createRoadTerrainCollision(def: WorldTerrainDef, regions: readonly SurfaceRegion[]) {
  const profiles = regions.filter(r => r.geometrySpacing !== undefined && r.geometrySpacing < def.spacing);
  const scales = profiles.map(r => 2 ** regionalLodLevels(def.spacing, r.geometrySpacing!));
  const sample = createSurfaceQuery(profiles);
  function division(box: TerrainWorldBounds) {
    let scale = 1;
    for (let i = 0; i < profiles.length; i++) {
      if (scales[i]! <= scale) continue;
      const region = profiles[i]!, b = region.bounds;
      if (box.minX <= b.maxX && box.maxX >= b.minX && box.minZ <= b.maxZ && box.maxZ >= b.minZ
        && (region.intersects?.(box) ?? true)) scale = scales[i]!;
    }
    return scale;
  }
  const affects = (tile: TerrainTileData) => division(terrainTileWorldBounds(def, tile.x, tile.z)) > 1;

  return {
    affects,
    patches(tile: TerrainTileData): RoadTerrainPatch[] {
      const cornerX = (x: number) => def.origin[0] + (tile.x * def.tileQuads + x) * def.spacing;
      const cornerZ = (z: number) => def.origin[2] + (tile.z * def.tileQuads + z) * def.spacing;
      const blocks = Math.ceil(def.tileQuads / BLOCK_QUADS);
      const edge = (i: number) => Math.min(i * BLOCK_QUADS, def.tileQuads);
      const resolution = new Uint8Array(blocks ** 2);
      // Closed rectangles give both sides of a seam at least the resolution
      // of every profile crossing it, even across tiles.
      for (let j = 0; j < blocks; j++) for (let i = 0; i < blocks; i++) {
        resolution[j * blocks + i] = division({
          minX: cornerX(edge(i)), minZ: cornerZ(edge(j)),
          maxX: cornerX(edge(i + 1)), maxZ: cornerZ(edge(j + 1)),
        });
      }
      const local: TerrainQueryDef = { tileQuads: def.tileQuads, spacing: 1, tilesX: 1, tilesZ: 1, origin: [0, def.origin[1], 0] };
      const localLookup = { tile: () => tile };
      const base = { height: 0, weights: [], geometrySpacing: def.spacing, paintSpacing: 0 };
      const patches = [];
      // Merge contiguous blocks of equal resolution before registering bodies.
      for (let j = 0; j < blocks; j++) for (let i = 0; i < blocks; i++) {
        const scale = resolution[j * blocks + i]!;
        if (!scale) continue;
        let right = i + 1, bottom = j + 1;
        while (right < blocks && resolution[j * blocks + right] === scale) right++;
        while (bottom < blocks && resolution.subarray(bottom * blocks + i, bottom * blocks + right).every(v => v === scale)) bottom++;
        for (let row = j; row < bottom; row++) resolution.fill(0, row * blocks + i, row * blocks + right);
        const x = edge(i), z = edge(j);
        const quadsX = (edge(right) - x) * scale, quadsZ = (edge(bottom) - z) * scale;
        const spacing = def.spacing / scale;
        const heights = new Float32Array((quadsX + 1) * (quadsZ + 1));
        if (scale === 1) {
          for (let row = 0; row <= quadsZ; row++) {
            const from = (z + row) * tile.size + x;
            heights.set(tile.heights.subarray(from, from + quadsX + 1), row * (quadsX + 1));
          }
        } else {
          for (let row = 0; row <= quadsZ; row++) for (let col = 0; col <= quadsX; col++) {
            const gx = x + col / scale, gz = z + row / scale;
            base.height = terrainHeightAt(local, localLookup, gx, gz)!;
            const worldX = cornerX(gx), worldZ = cornerZ(gz);
            heights[row * (quadsX + 1) + col] = sample(worldX, worldZ, base).height - def.origin[1];
          }
        }
        patches.push({ suffix: `@${x}_${z}`, ...terrainHeightfield(cornerX(x), def.origin[1], cornerZ(z),
          { quadsX, quadsZ, spacing, heights }) });
      }
      return patches;
    },
  };
}
