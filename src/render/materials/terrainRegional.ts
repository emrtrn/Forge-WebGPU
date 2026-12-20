// Yüzey.2. A terrain-local grid of signed metres, shared by all terrain passes.
// Keep its lattice aligned to the finest vertices, even as the camera moves.
import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";

// Same integer textureLoad coordinates as terrainSlotHeight.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, clamp, distance, float, floor, ivec2, max, min, mix, select, smoothstep, textureLoad, uniform, vec2, vec3 } = TSLTyped as unknown as Record<string, any>;

const BLOCK = 16;
const MAX_RADIUS = 192;
const FADE_START = 2 / 3;

interface RegionalGrid {
  /** Finest vertex interval and end of the 3D fade, in metres. */
  readonly spacing: number;
  readonly range: number;
  /** Zero outside all sources. The view owns the terrain-local to world conversion. */
  readonly sampleDelta: (x: number, z: number, surface: { height: number }) => number;
  /** Conservative test of inclusive sample bounds to skip empty blocks. */
  readonly intersects?: (minX: number, minZ: number, maxX: number, maxZ: number) => boolean;
}

export class TerrainRegional {
  private readonly grid: RegionalGrid;
  private readonly size: number;
  private readonly texture: THREE.DataTexture;
  private readonly origin = uniform(new THREE.Vector2());
  private readonly camera = new THREE.Vector3();
  private data: Float32Array;
  private spare: Float32Array;
  private x0 = 0;
  private z0 = 0;
  private dirty = true;

  constructor(grid: RegionalGrid) {
    const { spacing, range } = grid;
    if (!Number.isFinite(spacing) || spacing <= 0 || !Number.isFinite(range) || range <= 0 || range > spacing * MAX_RADIUS) {
      throw new Error("Regional terrain needs positive spacing and a range of at most 192 cells");
    }
    this.grid = grid;
    // One extra block on each side for snapping the centre and for bilinear taps.
    this.size = (Math.ceil(range / spacing / BLOCK) + 1) * BLOCK * 2;
    // R is the displacement. G is the reconstructed height for normals. A
    // displacement alone contains the inverse facets of the coarse grid.
    this.data = new Float32Array(this.size ** 2 * 2);
    this.spare = new Float32Array(this.data.length);
    this.texture = new THREE.DataTexture(this.data, this.size, this.size, THREE.RGFormat, THREE.FloatType);
  }

  invalidate(): void {
    this.dirty = true;
  }

  /** Reuse the intersection on a camera move. A teleport is still at most 416² texels. */
  update(cameraX: number, cameraY: number, cameraZ: number): void {
    this.camera.set(cameraX, cameraY, cameraZ);
    const { size, grid: { spacing, sampleDelta, intersects } } = this;
    const start = (x: number) => Math.round(x / spacing / BLOCK) * BLOCK - size / 2;
    const x0 = start(cameraX), z0 = start(cameraZ);
    const dx = x0 - this.x0, dz = z0 - this.z0;
    if (!this.dirty && dx === 0 && dz === 0) return;
    const next = this.spare;
    next.fill(0);
    if (!this.dirty && Math.abs(dx) < size && Math.abs(dz) < size) {
      const left = Math.max(0, -dx), count = size - Math.abs(dx);
      for (let z = Math.max(0, -dz); z < Math.min(size, size - dz); z++) {
        const src = (z + dz) * size + left + dx;
        next.set(this.data.subarray(src * 2, (src + count) * 2), (z * size + left) * 2);
      }
    }
    const surface = { height: 0 };
    for (let z = 0; z < size; z += BLOCK) {
      for (let x = 0; x < size; x += BLOCK) {
        if (!this.dirty && x + dx >= 0 && x + dx < size && z + dz >= 0 && z + dz < size) continue;
        const gx = x0 + x, gz = z0 + z;
        if (intersects && !intersects(gx * spacing, gz * spacing, (gx + BLOCK - 1) * spacing, (gz + BLOCK - 1) * spacing)) continue;
        for (let j = 0; j < BLOCK; j++) {
          const row = (z + j) * size + x;
          for (let i = 0; i < BLOCK; i++) {
            next[(row + i) * 2] = sampleDelta((gx + i) * spacing, (gz + j) * spacing, surface);
            next[(row + i) * 2 + 1] = Number.isFinite(surface.height) ? surface.height : -1e20;
          }
        }
      }
    }
    this.x0 = x0;
    this.z0 = z0;
    this.origin.value.set(x0 * spacing, z0 * spacing);
    this.dirty = false;
    this.spare = this.data;
    this.data = next;
    this.texture.image.data = next;
    this.texture.needsUpdate = true;
  }

  /** After CDLOD slides vertices, interpolate between the original samples.
   * RG32F textureLoad needs no float32-filterable feature or extra sampler. */
  displacement(xz: AnyNode, baseHeight: AnyNode, camera: AnyNode) {
    const { spacing, range } = this.grid;
    const coord = xz.sub(this.origin).div(spacing);
    const cell = floor(coord);
    const f = coord.sub(cell);
    const load = (x: number, z: number, origin = cell) => textureLoad(this.texture,
      clamp(ivec2(origin).add(ivec2(x, z)), ivec2(0), ivec2(this.size - 1))).rg;
    const delta = mix(mix(load(0, 0).r, load(1, 0).r, f.x), mix(load(0, 1).r, load(1, 1).r, f.x), f.y);
    const d = distance(vec3(xz.x, baseHeight, xz.y), camera);
    const fade = float(1).sub(smoothstep(range * FADE_START, range, d));
    // The regional grid stays aligned until after the fade. Average the two
    // slopes at a vertex so the shared edges don't shade as separate facets.
    const at = floor(coord.add(0.5));
    const l = load(-1, 0, at), r = load(1, 0, at), b = load(0, -1, at), t = load(0, 1, at);
    const slope = vec2(r.g.sub(l.g), t.g.sub(b.g)).div(2 * spacing);
    const change = max(abs(delta), max(max(abs(l.r), abs(r.r)), max(abs(t.r), abs(b.r))));
    const available = min(min(l.g, r.g), min(b.g, t.g)).greaterThan(-1e19);
    const weight = select(available, smoothstep(0, 0.008, change).mul(fade), float(0));
    return { delta, fade, slope, weight };
  }

  /** Frozen CPU twin for comparisons after the GPU readback completes. */
  capture(): (x: number, z: number, baseHeight: number) => number {
    const { x0, z0, size, grid: { spacing, range } } = this;
    const { x: cx, y: cy, z: cz } = this.camera;
    const data = this.data.slice();
    return (x, z, baseHeight) => {
      const d = Math.hypot(x - cx, baseHeight - cy, z - cz);
      if (d >= range) return 0;
      const t = Math.max(0, (d / range - FADE_START) / (1 - FADE_START));
      const gx = (x - x0 * spacing) / spacing, gz = (z - z0 * spacing) / spacing;
      const ix = Math.floor(gx), iz = Math.floor(gz);
      const fx = gx - ix, fz = gz - iz;
      const i = (iz * size + ix) * 2;
      const top = data[i]! * (1 - fx) + data[i + 2]! * fx;
      const bottom = data[i + size * 2]! * (1 - fx) + data[i + size * 2 + 2]! * fx;
      return (top * (1 - fz) + bottom * fz) * (1 - t * t * (3 - 2 * t));
    };
  }

  dispose(): void {
    this.texture.dispose();
  }
}
