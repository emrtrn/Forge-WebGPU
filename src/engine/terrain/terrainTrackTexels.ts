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
// only); A = snow depth. The texels repeat like the field's toroidal storage, so a
// world position maps to `world / windowSize` with no shift on recentre.
// Changes travel as the field's and the trail's dirty rectangles with a
// one-cell filter halo, split at the wrap seam.
//
// The drawn surface is `terrainDeformationDisplacement` over a bilinear read
// of the quantized texels (`offsetAt`): the terrain's vertex stage and the
// CPU twin of the drawn height (terrainVisualHeight.ts) read the same thing.
//
// Puddles fill over that drawn surface (phase 8d, D21): every change of the
// depth texels bumps a bed revision with the world bounds it touched (Forge's
// bedChangesSince), so a puddle rebuilds only when its own ground moved.

import { createServiceKey } from "../../core/index.ts";
import { valueNoise } from "../environment/surfaceResponse.ts";
import { PHYSICAL_MATERIALS } from "../physics/collision.ts";
import { DEFORMATION_DEPTH_SCALE, type DeformationDirtyRect, type DeformationField } from "./deformationField.ts";
import type { TerrainTread } from "./terrainTread.ts";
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
/** The ground piles up unevenly: the berm's share runs between these over this length (m). */
export const TERRAIN_DEFORMATION_BERM_SHARE = [0.25, 1.75] as const;
export const TERRAIN_DEFORMATION_BERM_LENGTH = 0.55;
/** Share of the window, on each side, over which tracks fade out (the window's moving edge never shows a seam). */
export const TERRAIN_DEFORMATION_EDGE_FADE = 0.06;

/** World X/Z rectangle the track texels cover while a field is attached. */
export interface TerrainDeformationWindow {
  readonly minX: number;
  readonly minZ: number;
  readonly size: number;
}

/** World X/Z bounds a bed change touched. */
export interface TerrainBedBounds {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** The drawn track surface at one bed revision (Forge's TerrainRenderedBed). */
export interface TerrainRenderedBed {
  readonly revision: number;
  readonly window: TerrainDeformationWindow | null;
  readonly cellSize: number;
  offsetAt(worldX: number, worldZ: number): number;
}

/** The World's drawn tracks, provided by the terrain's render binding; puddles fill over them (phase 8d). */
export const TerrainTrackTexelsKey = createServiceKey<TerrainTrackTexels>("forge.terrain.trackTexels");

/** Bed changes kept for {@link TerrainTrackTexels.bedChangesSince}; an older revision asks for a full rebuild. */
const BED_HISTORY = 32;

/** A texel rectangle to send to the GPU (texture rows = world Z cells). */
export interface TerrainTrackUpload {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Union after halo expansion: soil, snow and wet prints share one RGBA upload.
 * Sweep only rectangle edges, then join equal spans across adjacent bands. */
function disjointUploads(rects: TerrainTrackUpload[]): TerrainTrackUpload[] {
  if (rects.length < 2) return rects;
  const edges = [...new Set(rects.flatMap(rect => [rect.y, rect.y + rect.height]))].sort((a, b) => a - b);
  rects.sort((a, b) => a.x - b.x);
  const uploads: TerrainTrackUpload[] = [];
  for (let i = 1; i < edges.length; i++) {
    const y = edges[i - 1]!, bottom = edges[i]!;
    const spans: { x: number; end: number }[] = [];
    for (const rect of rects) {
      if (rect.y > y || rect.y + rect.height <= y) continue;
      const last = spans.at(-1);
      const end = rect.x + rect.width;
      if (last && rect.x <= last.end) last.end = Math.max(last.end, end);
      else spans.push({ x: rect.x, end });
    }
    for (const { x, end } of spans) {
      const width = end - x;
      const above = uploads.findIndex(rect => rect.x === x && rect.width === width && rect.y + rect.height === y);
      if (above < 0) uploads.push({ x, y, width, height: bottom - y });
      else uploads[above] = { x, y: uploads[above]!.y, width, height: bottom - uploads[above]!.y };
    }
  }
  return uploads;
}

export class TerrainTrackTexels {
  /** RGBA8 per cell; null until the first attach. */
  data: Uint8Array | null = null;
  /** `data` and, behind it, the tread's cells: the two layers of the drawn texture, one buffer. */
  layers: Uint8Array | null = null;
  /** Cells per side of `data`. */
  size = 0;
  private field: DeformationField | null = null;
  private snow: DeformationField | null = null;
  private trail: TerrainWetTrail | null = null;
  private tread: TerrainTread | null = null;
  private windowKey = "";
  private windowRevision = 0;
  private depthRevision = 0;
  private readonly bedChanges: { revision: number; bounds: TerrainBedBounds | null }[] = [];
  private packedBedBounds: { minX: number; minZ: number; maxX: number; maxZ: number } | null = null;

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

  /** Bumps whenever the drawn depth changes: an update that changed it, attach, detach. */
  get bedRevision(): number {
    return this.depthRevision;
  }

  /**
   * World bounds the depth changed in since `revision`: undefined when it did
   * not change, null when the whole surface may have (attach, detach, a
   * recentre, or history no longer held).
   */
  bedChangesSince(revision: number): TerrainBedBounds | null | undefined {
    if (revision === this.depthRevision) return undefined;
    if (this.bedChanges.length === 0 || revision < this.bedChanges[0]!.revision - 1) return null;
    let result: TerrainBedBounds | undefined;
    for (const change of this.bedChanges) if (change.revision > revision) {
      if (!change.bounds) return null;
      const b = change.bounds;
      result = result
        ? { minX: Math.min(result.minX, b.minX), minZ: Math.min(result.minZ, b.minZ), maxX: Math.max(result.maxX, b.maxX), maxZ: Math.max(result.maxZ, b.maxZ) }
        : { ...b };
    }
    return result;
  }

  /** The drawn surface now, with its revision, unaffected by later updates (Forge's captureBed). */
  captureBed(): TerrainRenderedBed {
    return { revision: this.depthRevision, window: this.window(), cellSize: this.cellSize, offsetAt: this.capture() };
  }

  /**
   * Mirrors `field` (and the wet prints of `trail`, which must share its
   * window) from now on: a full pack now (true: the caller uploads every
   * texel, the size may have changed), then dirty rectangles via {@link update}.
   */
  attach(field: DeformationField, trail: TerrainWetTrail | null = null, snow: DeformationField | null = null, tread: TerrainTread | null = null): void {
    if (tread && tread.cellsPerSide !== field.cellsPerSide) throw new RangeError("Tread must share the deformation field's cells");
    if (trail && (trail.cellsPerSide !== field.cellsPerSide || trail.cellSize !== field.cellSize)) {
      throw new RangeError("Wet trail must share the deformation field's cells");
    }
    if (snow && (snow.cellsPerSide !== field.cellsPerSide || snow.cellSize !== field.cellSize
      || snow.originCell[0] !== field.originCell[0] || snow.originCell[1] !== field.originCell[1])) {
      throw new RangeError("Snow tracks must share the deformation field's window");
    }
    const size = field.cellsPerSide;
    if (!this.data || this.size !== size) {
      this.layers = new Uint8Array(size * size * 8);
      this.data = this.layers.subarray(0, size * size * 4);
      this.size = size;
    }
    this.field = field;
    this.snow = snow;
    this.trail = trail;
    this.tread = tread;
    if (tread) this.layers!.set(tread.cells, this.data.length);
    else this.layers!.fill(0, this.data.length);
    tread?.takeDirty();
    this.pack({ x: 0, y: 0, width: size, height: size });
    this.syncWindow(true);
    this.recordBed(null);
  }

  /** Stops drawing tracks (level unload); the texels are kept for the next attach. */
  detach(): void {
    if (this.field) {
      this.windowRevision += 1;
      this.recordBed(null);
    }
    this.field = null;
    this.snow = null;
    this.trail = null;
    this.tread = null;
    this.windowKey = "";
  }

  /**
   * Packs changed cells (the field's and the trail's `takeDirty()` rectangles)
   * with the filter's one-cell halo, split at the storage seams; returns the
   * texel rectangles to upload.
   */
  update(rects: readonly DeformationDirtyRect[]): TerrainTrackUpload[] {
    if (!this.field) return [];
    const expanded: TerrainTrackUpload[] = [];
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
        expanded.push({ x, y, width, height });
      }
    }
    const uploads = disjointUploads(expanded);
    for (const rect of uploads) this.pack(rect);
    if (this.syncWindow(false)) this.recordBed(null);
    else if (this.packedBedBounds) this.recordBed(this.packedBedBounds);
    return uploads;
  }

  /** Mirrors the tread's changed cells into the second layer; returns the texel rectangles to upload there. */
  updateTread(): readonly TerrainTrackUpload[] {
    const uploads = this.tread?.takeDirty() ?? [];
    for (const { x, y, width, height } of uploads) for (let row = y; row < y + height; row += 1) {
      const start = (row * this.size + x) * 4;
      this.layers!.set(this.tread!.cells.subarray(start, start + width * 4), this.data!.length + start);
    }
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
    return this.captureOffsets().base;
  }

  /** One immutable texel snapshot for both authored ground and weather snow. */
  captureOffsets(): { base: (x: number, z: number) => number; snow: (x: number, z: number) => number; snowBerm: (x: number, z: number) => number } {
    const window = this.window();
    if (!window || !this.data) return { base: () => 0, snow: () => 0, snowBerm: () => 0 };
    const data = this.data.slice(), size = this.size, cellSize = this.cellSize;
    return {
      base: (x, z) => terrainDeformationDisplacement((sx, sz) => trackTexelDepth(data, size, cellSize, sx, sz), window, x, z).offset,
      snow: (x, z) => terrainDeformationDepthAt((sx, sz) => trackTexelDepth(data, size, cellSize, sx, sz, 3), window, x, z),
      snowBerm: (x, z) => terrainDeformationDisplacement((sx, sz) => trackTexelDepth(data, size, cellSize, sx, sz, 3), window, x, z).berm,
    };
  }

  private pack(rect: DeformationDirtyRect): void {
    const field = this.field!;
    const data = this.data!;
    const size = this.size;
    const wet = this.trail?.wet;
    const snow = this.snow?.depth;
    // On a deck the snow field supplies the window itself. Leave soil channels empty.
    const soil = this.snow !== field;
    const scale = 255 / (TERRAIN_DEFORMATION_DEPTH_RANGE * DEFORMATION_DEPTH_SCALE);
    const [ox, oz] = field.originCell;
    const cellSize = field.cellSize;
    // A changed depth texel moves the drawn surface out to its berm ring and the bilinear neighbours.
    const margin = TERRAIN_DEFORMATION_BERM_RADIUS + cellSize * 2;
    for (let y = rect.y; y < rect.y + rect.height; y += 1) {
      for (let x = rect.x; x < rect.x + rect.width; x += 1) {
        const index = y * size + x;
        let depth = 0;
        let disturbance = 0;
        let wetness = 0;
        let snowDepth = 0;
        for (let dz = -1; dz <= 1; dz += 1) for (let dx = -1; dx <= 1; dx += 1) {
          const neighbour = ((y + dz + size) % size) * size + (x + dx + size) % size;
          const weight = (dx === 0 ? 2 : 1) * (dz === 0 ? 2 : 1);
          if (soil) {
            depth += field.depth[neighbour]! * weight;
            disturbance += field.disturbance[neighbour]! * weight;
          }
          if (wet) wetness += wet[neighbour]! * weight;
          if (snow) snowDepth += snow[neighbour]! * weight;
        }
        const nextDepth = Math.min(255, Math.round(depth * scale / 16));
        if (data[index * 4] !== nextDepth) {
          const wx = (ox + (((x - ox) % size) + size) % size) * cellSize;
          const wz = (oz + (((y - oz) % size) + size) % size) * cellSize;
          const b = this.packedBedBounds ??= { minX: wx - margin, minZ: wz - margin, maxX: wx + margin, maxZ: wz + margin };
          b.minX = Math.min(b.minX, wx - margin);
          b.minZ = Math.min(b.minZ, wz - margin);
          b.maxX = Math.max(b.maxX, wx + margin);
          b.maxZ = Math.max(b.maxZ, wz + margin);
        }
        data[index * 4] = nextDepth;
        data[index * 4 + 1] = Math.round(disturbance / 16);
        data[index * 4 + 2] = Math.round(wetness / 16);
        data[index * 4 + 3] = Math.min(255, Math.round(snowDepth * scale / 16));
      }
    }
  }

  /** True when the window moved. */
  private syncWindow(force: boolean): boolean {
    const window = this.window()!;
    const key = `${window.minX},${window.minZ},${window.size},${this.field!.cellSize}`;
    const moved = force || key !== this.windowKey;
    if (moved) this.windowRevision += 1;
    this.windowKey = key;
    return moved;
  }

  private recordBed(bounds: TerrainBedBounds | null): void {
    this.bedChanges.push({ revision: ++this.depthRevision, bounds });
    if (this.bedChanges.length > BED_HISTORY) this.bedChanges.shift();
    this.packedBedBounds = null;
  }
}

/** Bilinear depth (m) of RGBA8 track texels at world X/Z, repeating, as the GPU's linear filter reads them. */
function trackTexelDepth(data: Uint8Array, size: number, cellSize: number, worldX: number, worldZ: number, channel = 0): number {
  const mod = (v: number) => ((v % size) + size) % size;
  const at = (ix: number, iz: number) => data[(mod(iz) * size + mod(ix)) * 4 + channel]! * TERRAIN_DEFORMATION_DEPTH_RANGE / 255;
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

/** How much of the pushed-out ground lies at world X/Z, around 1 (mirrors the shader's). */
export function terrainBermShare(worldX: number, worldZ: number): number {
  const [least, most] = TERRAIN_DEFORMATION_BERM_SHARE;
  return least + (most - least) * valueNoise(worldX / TERRAIN_DEFORMATION_BERM_LENGTH, worldZ / TERRAIN_DEFORMATION_BERM_LENGTH);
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
  const berm = Math.min(TERRAIN_DEFORMATION_BERM_MAX, TERRAIN_DEFORMATION_BERM * Math.max(0, ring - depth) * terrainBermShare(worldX, worldZ))
    * terrainDeformationFade(window, worldX, worldZ);
  return { offset: berm - depth, berm };
}
