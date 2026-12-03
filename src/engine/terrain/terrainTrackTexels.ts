// The runtime track field as the terrain draws it (plan phase 8b, INV-G15;
// decision F8-B), without three. Ported from Forge WebGL
// engine/render-three/terrain/terrainDeformation.ts @ forge-webgl-final
// (04b5fb23): its TerrainDeformationTexture's packing, window and bed queries,
// and the CPU mirrors of its shader functions. The DataTexture, its partial
// uploads and the TSL live in render/materials/terrainTracks.ts.
//
// The CPU DeformationField stays authoritative (physics and gameplay read it);
// this mirrors it into RGBA8 texels: R = depth over
// TERRAIN_DEFORMATION_DEPTH_RANGE, G = disturbance, B = wet tyre prints
// (terrainWetTrail.ts), all softened by a one-cell tent filter (rendering
// only); A unused. The texels repeat like the field's toroidal storage, so a
// world position maps to `world / windowSize` with no shift on recentre.
// Changes travel as the field's and the trail's dirty rectangles with a
// one-cell filter halo, split at the wrap seam.
//
// The drawn surface is `terrainDeformationDisplacement` over a bilinear read
// of the quantized texels (`offsetAt`): the terrain's vertex stage and the
// CPU twin of the drawn height (terrainVisualHeight.ts) read the same thing.

import { PHYSICAL_MATERIALS } from "../physics/collision.ts";
import { DEFORMATION_DEPTH_SCALE, type DeformationDirtyRect, type DeformationField } from "./deformationField.ts";
import type { TerrainWetTrail } from "./terrainWetTrail.ts";

/** Deepest depth the 8-bit channel encodes: the deepest built-in soft preset (≈1.2 mm steps at 0.3 m). */
export const TERRAIN_DEFORMATION_DEPTH_RANGE = Math.max(
  0.05, ...Object.values(PHYSICAL_MATERIALS).map((material) => material.deformation?.maxDepth ?? 0),
);
/** Berm (raised rim) gain: the share of the surrounding ring's extra depth lifted beside a track (visual only). */
export const TERRAIN_DEFORMATION_BERM = 0.6;
/** Ring radius (m) the berm looks across: about a tyre's half-width plus its rim. */
export const TERRAIN_DEFORMATION_BERM_RADIUS = 0.3;
/** Highest berm (m). */
export const TERRAIN_DEFORMATION_BERM_MAX = 0.06;
/** Share of the window, on each side, over which tracks fade out (the window's moving edge never shows a seam). */
export const TERRAIN_DEFORMATION_EDGE_FADE = 0.06;

/** World X/Z rectangle the track texels cover while a field is attached. */
export interface TerrainDeformationWindow {
  readonly minX: number;
  readonly minZ: number;
  readonly size: number;
}

/** A texel rectangle to send to the GPU (texture rows = world Z cells). */
export interface TerrainTrackUpload {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export class TerrainTrackTexels {
  /** RGBA8 per cell; null until the first attach. */
  data: Uint8Array | null = null;
  /** Cells per side of `data`. */
  size = 0;
  private field: DeformationField | null = null;
  private trail: TerrainWetTrail | null = null;
  private windowKey = "";
  private windowRevision = 0;

  /** The attached field (null while detached). */
  attached(): DeformationField | null {
    return this.field;
  }

  /** Bumps whenever {@link window} changes (attach, detach, recentre): the terrain re-selects its detail nodes only then. */
  get revision(): number {
    return this.windowRevision;
  }

  /** The covered world rectangle, or null while no field is attached. */
  window(): TerrainDeformationWindow | null {
    if (!this.field) return null;
    const [cx, cz] = this.field.originCell;
    return { minX: cx * this.field.cellSize, minZ: cz * this.field.cellSize, size: this.field.windowSize };
  }

  get cellSize(): number {
    return this.field?.cellSize ?? 1;
  }

  /**
   * Mirrors `field` (and the wet prints of `trail`, which must share its
   * window) from now on: a full pack now (true: the caller uploads every
   * texel, the size may have changed), then dirty rectangles via {@link update}.
   */
  attach(field: DeformationField, trail: TerrainWetTrail | null = null): void {
    if (trail && (trail.cellsPerSide !== field.cellsPerSide || trail.cellSize !== field.cellSize)) {
      throw new RangeError("Wet trail must share the deformation field's cells");
    }
    const size = field.cellsPerSide;
    if (!this.data || this.size !== size) {
      this.data = new Uint8Array(size * size * 4);
      this.size = size;
    }
    this.field = field;
    this.trail = trail;
    this.pack({ x: 0, y: 0, width: size, height: size });
    this.syncWindow(true);
  }

  /** Stops drawing tracks (level unload); the texels are kept for the next attach. */
  detach(): void {
    if (this.field) this.windowRevision += 1;
    this.field = null;
    this.trail = null;
    this.windowKey = "";
  }

  /**
   * Packs changed cells (the field's and the trail's `takeDirty()` rectangles)
   * with the filter's one-cell halo, split at the storage seams; returns the
   * texel rectangles to upload.
   */
  update(rects: readonly DeformationDirtyRect[]): TerrainTrackUpload[] {
    const uploads: TerrainTrackUpload[] = [];
    if (!this.field) return uploads;
    const size = this.size;
    // The filter reads one neighbouring cell. Refresh that halo too, splitting
    // it at either storage seam so retained neighbours never keep stale edges.
    const spans = (start: number, length: number): [number, number][] => {
      if (length + 2 >= size) return [[0, size]];
      const first = (start - 1 + size) % size;
      const count = length + 2;
      return first + count <= size ? [[first, count]] : [[first, size - first], [0, first + count - size]];
    };
    for (const rect of rects) {
      for (const [y, height] of spans(rect.y, rect.height)) for (const [x, width] of spans(rect.x, rect.width)) {
        this.pack({ x, y, width, height });
        uploads.push({ x, y, width, height });
      }
    }
    this.syncWindow(false);
    return uploads;
  }

  /**
   * The drawn height change at world X/Z: the displacement over a bilinear read
   * of the quantized depth texels, repeating, as the GPU's linear filter reads
   * them (Forge's currentBedOffsetAt). 0 while detached.
   */
  offsetAt(worldX: number, worldZ: number): number {
    const window = this.window();
    if (!window || !this.data) return 0;
    const { data, size } = this, cellSize = this.cellSize;
    return terrainDeformationDisplacement((x, z) => trackTexelDepth(data, size, cellSize, x, z), window, worldX, worldZ).offset;
  }

  /** Track depth (m) the texels hold at world X/Z, bilinear and unfaded. */
  depthAt(worldX: number, worldZ: number): number {
    return this.data && this.field ? trackTexelDepth(this.data, this.size, this.field.cellSize, worldX, worldZ) : 0;
  }

  /**
   * The drawn height change as it is now, unaffected by later updates (Forge's
   * captureBed): a GPU readback's twin, read after the frames that follow it.
   */
  capture(): (worldX: number, worldZ: number) => number {
    const window = this.window();
    if (!window || !this.data) return () => 0;
    const data = this.data.slice(), size = this.size, cellSize = this.cellSize;
    return (worldX, worldZ) => terrainDeformationDisplacement((x, z) => trackTexelDepth(data, size, cellSize, x, z), window, worldX, worldZ).offset;
  }

  private pack(rect: DeformationDirtyRect): void {
    const field = this.field!;
    const data = this.data!;
    const size = this.size;
    const wet = this.trail?.wet;
    const scale = 255 / (TERRAIN_DEFORMATION_DEPTH_RANGE * DEFORMATION_DEPTH_SCALE);
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      for (let x = rect.x; x < rect.x + rect.width; x += 1) {
        const index = y * size + x;
        let depth = 0;
        let disturbance = 0;
        let wetness = 0;
        for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const neighbour = ((y + dz + size) % size) * size + (x + dx + size) % size;
          const weight = (dx === 0 ? 2 : 1) * (dz === 0 ? 2 : 1);
          depth += field.depth[neighbour]! * weight;
          disturbance += field.disturbance[neighbour]! * weight;
          if (wet) wetness += wet[neighbour]! * weight;
        }
        data[index * 4] = Math.min(255, Math.round(depth * scale / 16));
        data[index * 4 + 1] = Math.round(disturbance / 16);
        data[index * 4 + 2] = Math.round(wetness / 16);
      }
    }
  }

  private syncWindow(force: boolean): void {
    const window = this.window()!;
    const key = `${window.minX},${window.minZ},${window.size},${this.field!.cellSize}`;
    if (force || key !== this.windowKey) this.windowRevision += 1;
    this.windowKey = key;
  }
}

/** Bilinear depth (m) of RGBA8 track texels at world X/Z, repeating, as the GPU's linear filter reads them. */
function trackTexelDepth(data: Uint8Array, size: number, cellSize: number, worldX: number, worldZ: number): number {
  const mod = (v: number) => ((v % size) + size) % size;
  const at = (ix: number, iz: number) => data[(mod(iz) * size + mod(ix)) * 4]! * TERRAIN_DEFORMATION_DEPTH_RANGE / 255;
  const gx = worldX / cellSize - 0.5, gz = worldZ / cellSize - 0.5;
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  return (at(ix, iz) * (1 - fx) + at(ix + 1, iz) * fx) * (1 - fz) + (at(ix, iz + 1) * (1 - fx) + at(ix + 1, iz + 1) * fx) * fz;
}

/** Edge fade at world X/Z (mirrors the shader's): 1 inside, smoothly 0 on and past the window's edge. */
export function terrainDeformationFade(window: TerrainDeformationWindow, worldX: number, worldZ: number): number {
  const tx = (worldX - window.minX) / window.size;
  const tz = (worldZ - window.minZ) / window.size;
  if (!(tx >= 0 && tx <= 1 && tz >= 0 && tz <= 1)) return 0;
  const smooth = (edge0: number, edge1: number, value: number): number => {
    const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };
  const fade = (t: number): number => smooth(0, TERRAIN_DEFORMATION_EDGE_FADE, t) * (1 - smooth(1 - TERRAIN_DEFORMATION_EDGE_FADE, 1, t));
  return fade(tx) * fade(tz);
}

/**
 * Track depth (m) at world X/Z from a bilinear sampler of the render-filtered
 * field, faded toward the window's edge exactly as the shader fades it: 0 on
 * and past the edge.
 */
export function terrainDeformationDepthAt(
  depthAt: (worldX: number, worldZ: number) => number,
  window: TerrainDeformationWindow,
  worldX: number,
  worldZ: number,
): number {
  const fade = terrainDeformationFade(window, worldX, worldZ);
  return fade > 0 ? Math.max(0, depthAt(worldX, worldZ)) * fade : 0;
}

/**
 * Vertex height change at world X/Z (mirrors the shader's): down by the track
 * depth, up by a berm where the ring at {@link TERRAIN_DEFORMATION_BERM_RADIUS}
 * around it is deeper than the point itself (just outside a rut's edge),
 * faded like the depth so the edge stays at exactly 0. Visual only: physics
 * reads the field.
 */
export function terrainDeformationDisplacement(
  depthAt: (worldX: number, worldZ: number) => number,
  window: TerrainDeformationWindow,
  worldX: number,
  worldZ: number,
): { offset: number; berm: number } {
  const at = (x: number, z: number) => terrainDeformationDepthAt(depthAt, window, x, z);
  const r = TERRAIN_DEFORMATION_BERM_RADIUS;
  const depth = at(worldX, worldZ);
  const ring = (at(worldX + r, worldZ) + at(worldX - r, worldZ) + at(worldX, worldZ + r) + at(worldX, worldZ - r)) / 4;
  const berm = Math.min(TERRAIN_DEFORMATION_BERM_MAX, TERRAIN_DEFORMATION_BERM * Math.max(0, ring - depth))
    * terrainDeformationFade(window, worldX, worldZ);
  return { offset: berm - depth, berm };
}
