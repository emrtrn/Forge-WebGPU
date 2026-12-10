// CPU layout for the terrain surface atlas. Increasing world Z goes down
// the WebGPU texture; row zero is the top of the render target.

import {
  SURFACE_LEVEL_SPANS, SURFACE_PAGE_SIDE, surfacePageBounds, surfaceWrap,
  type SurfaceBounds, type SurfacePageAddress,
} from "../../engine/terrain/terrainSurfacePages.ts";
import type { TerrainVertexRect } from "../../engine/terrain/terrainRenderData.ts";

export interface SurfaceQuad {
  readonly texels: SurfaceBounds;
  readonly local: SurfaceBounds;
  readonly tileX: number;
  readonly tileZ: number;
  readonly slot: number;
}

export function surfacePageTexels(page: SurfacePageAddress, resolution: number): SurfaceBounds {
  const size = resolution / SURFACE_PAGE_SIDE;
  const minX = page.level * resolution + surfaceWrap(page.x, SURFACE_PAGE_SIDE) * size;
  const minZ = surfaceWrap(page.z, SURFACE_PAGE_SIDE) * size;
  return { minX, minZ, maxX: minX + size, maxZ: minZ + size };
}

/** Atlas address of the nearest texel and the world page expected at its slot. */
export function surfaceTexelAt(level: number, resolution: number, x: number, z: number) {
  const texel = SURFACE_LEVEL_SPANS[level]! / resolution;
  const column = Math.floor(x / texel), row = Math.floor(z / texel);
  const pageTexels = resolution / SURFACE_PAGE_SIDE;
  return {
    page: { level, x: Math.floor(column / pageTexels), z: Math.floor(row / pageTexels) },
    column: level * resolution + surfaceWrap(column, resolution),
    row: surfaceWrap(row, resolution),
  };
}

export function surfaceTileBounds(x: number, z: number, size: number, originX: number, originZ: number): SurfaceBounds {
  return { minX: originX + x * size, minZ: originZ + z * size, maxX: originX + (x + 1) * size, maxZ: originZ + (z + 1) * size };
}

/** Interpolation extends changed vertices one cell on either side within the tile. */
export function surfaceEditBounds(tile: SurfaceBounds, rect: TerrainVertexRect, spacing: number): SurfaceBounds {
  return {
    minX: Math.max(tile.minX, tile.minX + (rect.x0 - 1) * spacing),
    minZ: Math.max(tile.minZ, tile.minZ + (rect.z0 - 1) * spacing),
    maxX: Math.min(tile.maxX, tile.minX + (rect.x1 + 1) * spacing),
    maxZ: Math.min(tile.maxZ, tile.minZ + (rect.z1 + 1) * spacing),
  };
}

export function clipSurfaceTile(
  page: SurfacePageAddress, resolution: number, tile: SurfaceBounds, originX: number, originZ: number, slot: number,
): SurfaceQuad | null {
  const world = surfacePageBounds(page);
  const minX = Math.max(world.minX, tile.minX), minZ = Math.max(world.minZ, tile.minZ);
  const maxX = Math.min(world.maxX, tile.maxX), maxZ = Math.min(world.maxZ, tile.maxZ);
  if (minX >= maxX || minZ >= maxZ) return null;
  const texels = surfacePageTexels(page, resolution);
  const scale = resolution / SURFACE_LEVEL_SPANS[page.level]!;
  return {
    texels: {
      minX: texels.minX + (minX - world.minX) * scale,
      minZ: texels.minZ + (minZ - world.minZ) * scale,
      maxX: texels.minX + (maxX - world.minX) * scale,
      maxZ: texels.minZ + (maxZ - world.minZ) * scale,
    },
    local: { minX: minX - originX, minZ: minZ - originZ, maxX: maxX - originX, maxZ: maxZ - originZ },
    tileX: tile.minX - originX,
    tileZ: tile.minZ - originZ,
    slot,
  };
}
