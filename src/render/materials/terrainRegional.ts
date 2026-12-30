// Yüzey.2. A terrain-local grid of signed metres, shared by all terrain passes.
// Keep its lattice aligned to the finest vertices, even as the camera moves.
import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";

// Same integer textureLoad coordinates as terrainSlotHeight.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { If, abs, clamp, distance, float, floor, ivec2, max, min, mix, select, smoothstep, textureLoad, uniform, vec2, vec3 } = TSLTyped as unknown as Record<string, any>;

const BLOCK = 16;
const CHANNELS = 4;
// Four blocks per upload layer. Even the 416² grid fits in 169 layers.
const PAGE = 2 * BLOCK;
const wrap = (i: number, size: number) => (i % size + size) % size;

function address(x: number, z: number, size: number): number {
  const u = wrap(x, size), v = wrap(z, size);
  const layer = Math.floor(v / PAGE) * (size / PAGE) + Math.floor(u / PAGE);
  return CHANNELS * (layer * PAGE * PAGE + (v % PAGE) * PAGE + u % PAGE);
}
const MAX_RADIUS = 192;
const FADE_START = 2 / 3;

interface RoadSample { lift: number; mask: number; /** Snow against a kerb, metres above the lift. */ bank: number }

interface RegionalGrid {
  /** Finest vertex interval and end of the 3D fade, in metres. */
  readonly spacing: number;
  readonly range: number;
  /** Zero outside all sources. The view owns the terrain-local to world conversion. */
  readonly sampleDelta: (x: number, z: number, surface: RoadSample & { height: number }) => number;
  /** Conservative test of inclusive sample bounds to skip empty blocks. */
  readonly intersects?: (minX: number, minZ: number, maxX: number, maxZ: number) => boolean;
}

export class TerrainRegional {
  private readonly grid: RegionalGrid;
  private readonly size: number;
  private readonly texture: THREE.DataArrayTexture;
  private readonly offset = uniform(new THREE.Vector2());
  private readonly origin = uniform(new THREE.Vector2());
  private readonly camera = new THREE.Vector3();
  private readonly data: Float32Array;
  private readonly occupied: Uint8Array;
  // CPU samples only, for the next strip. GPU slots remain untouched until
  // the snapped window moves. A turn or a missed prediction falls back to
  // the normal synchronous fill in the very same update.
  private readonly ahead = new Map<string, Float32Array>();
  private edge = "";
  private cursor = 0;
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
    // B is lift above G. A identifies roads, including flush ones, and past
    // 1 it holds the bank: only a full road has kerbs.
    this.data = new Float32Array(this.size ** 2 * CHANNELS);
    this.occupied = new Uint8Array((this.size / BLOCK) ** 2);
    this.texture = new THREE.DataArrayTexture(this.data, PAGE, PAGE, (this.size / PAGE) ** 2);
    this.texture.format = THREE.RGBAFormat;
    this.texture.type = THREE.FloatType;
    this.texture.needsUpdate = true;
  }

  invalidate(): void {
    this.resetAhead();
    this.dirty = true;
  }

  /** Include shared tile borders, where either copy can supply the height. */
  invalidateTile(x: number, z: number, span: number): void {
    // A tile just outside the visible window may supply the predicted strip.
    this.resetAhead();
    const { spacing } = this.grid;
    if (x * span <= (this.x0 + this.size - 1) * spacing && (x + 1) * span >= this.x0 * spacing &&
        z * span <= (this.z0 + this.size - 1) * spacing && (z + 1) * span >= this.z0 * spacing) this.invalidate();
  }

  private resetAhead(): void {
    this.ahead.clear();
    this.edge = "";
    this.cursor = 0;
  }

  private fillBlock(gx: number, gz: number, data: Float32Array, start: number, stride: number): void {
    const { spacing, sampleDelta } = this.grid;
    const surface = { height: 0, lift: 0, mask: 0, bank: 0 };
    for (let j = 0; j < BLOCK; j++) {
      let at = start + j * stride;
      for (let i = 0; i < BLOCK; i++) {
        surface.lift = surface.mask = surface.bank = 0;
        data[at++] = sampleDelta((gx + i) * spacing, (gz + j) * spacing, surface);
        data[at++] = Number.isFinite(surface.height) ? surface.height : -1e20;
        data[at++] = surface.lift;
        data[at++] = surface.mask + surface.bank;
      }
    }
  }

  private prepareEdge(vx: number, vz: number): void {
    const { spacing, intersects } = this.grid;
    if (!intersects || (!vx && !vz)) return;
    const until = (v: number, p: number, start: number) => v === 0 ? Infinity
      : ((start + this.size / 2 + Math.sign(v) * BLOCK / 2) * spacing - p) / v;
    const alongX = until(vx, this.camera.x, this.x0) <= until(vz, this.camera.z, this.z0);
    const side = (alongX ? vx : vz) > 0 ? this.size : -BLOCK;
    const edge = alongX ? "x" + side : "z" + side;
    if (edge !== this.edge) { this.resetAhead(); this.edge = edge; }
    // During motion spread the cost of one 4 m High strip over the frames
    // between snaps. Read resident data only, at most one occupied block.
    while (this.cursor < this.size) {
      const x = this.x0 + (alongX ? side : this.cursor);
      const z = this.z0 + (alongX ? this.cursor : side);
      this.cursor += BLOCK;
      if (!intersects(x * spacing, z * spacing, (x + BLOCK - 1) * spacing, (z + BLOCK - 1) * spacing)) continue;
      const block = new Float32Array(BLOCK * BLOCK * CHANNELS);
      this.fillBlock(x, z, block, 0, BLOCK * CHANNELS);
      this.ahead.set(x + "/" + z, block);
      break;
    }
  }

  /** Samples the window around a camera ahead of the first `update`, about `budgetMs` a call (a grid that waits to be drawn). */
  prefill(cameraX: number, cameraZ: number, budgetMs: number): void {
    const { size, grid: { spacing, intersects } } = this;
    const start = (x: number) => Math.round(x / spacing / BLOCK) * BLOCK - size / 2;
    const x0 = start(cameraX), z0 = start(cameraZ), until = performance.now() + budgetMs;
    for (let z = z0; z < z0 + size; z += BLOCK) {
      for (let x = x0; x < x0 + size; x += BLOCK) {
        const key = x + "/" + z;
        if (this.ahead.has(key) || (intersects && !intersects(x * spacing, z * spacing, (x + BLOCK - 1) * spacing, (z + BLOCK - 1) * spacing))) continue;
        if (performance.now() >= until) return;
        const block = new Float32Array(BLOCK * BLOCK * CHANNELS);
        this.fillBlock(x, z, block, 0, BLOCK * CHANNELS);
        this.ahead.set(key, block);
      }
    }
  }

  /** Reuse the intersection on a camera move. A teleport is still at most 416² texels. */
  update(cameraX: number, cameraY: number, cameraZ: number): void {
    const vx = cameraX - this.camera.x, vz = cameraZ - this.camera.z;
    this.camera.set(cameraX, cameraY, cameraZ);
    const { size, grid: { spacing, intersects } } = this;
    const start = (x: number) => Math.round(x / spacing / BLOCK) * BLOCK - size / 2;
    const x0 = start(cameraX), z0 = start(cameraZ);
    const dx = x0 - this.x0, dz = z0 - this.z0;
    if (!this.dirty && dx === 0 && dz === 0) return this.prepareEdge(vx, vz);
    // Stable physical slots for the overlapping window. Upload only layers
    // with new samples or old data that needs clearing on reuse.
    let changed = false;
    for (let z = 0; z < size; z += BLOCK) {
      for (let x = 0; x < size; x += BLOCK) {
        if (!this.dirty && x + dx >= 0 && x + dx < size && z + dz >= 0 && z + dz < size) continue;
        const gx = x0 + x, gz = z0 + z;
        const slot = (wrap(gz, size) / BLOCK) * (size / BLOCK) + wrap(gx, size) / BLOCK;
        const active = !intersects || intersects(gx * spacing, gz * spacing, (gx + BLOCK - 1) * spacing, (gz + BLOCK - 1) * spacing);
        if (!active && !this.occupied[slot]) continue;
        this.occupied[slot] = Number(active);
        const start = address(gx, gz, size);
        this.texture.addLayerUpdate(Math.floor(start / (CHANNELS * PAGE * PAGE)));
        changed = true;
        const block = active && this.ahead.get(gx + "/" + gz);
        if (active && !block) {
          this.fillBlock(gx, gz, this.data, start, PAGE * CHANNELS);
          continue;
        }
        for (let j = 0; j < BLOCK; j++) {
          const row = start + j * PAGE * CHANNELS;
          if (block) this.data.set(block.subarray(j * BLOCK * CHANNELS, (j + 1) * BLOCK * CHANNELS), row);
          else this.data.fill(0, row, row + BLOCK * CHANNELS);
        }
      }
    }
    this.resetAhead();
    this.x0 = x0;
    this.z0 = z0;
    this.origin.value.set(x0 * spacing, z0 * spacing);
    this.offset.value.set(wrap(x0, size), wrap(z0, size));
    this.dirty = false;
    if (changed) this.texture.needsUpdate = true;
  }

  /** After CDLOD slides vertices, interpolate between the original samples.
   * RGBA32F textureLoad needs no float32-filterable feature or extra sampler. */
  displacement(xz: AnyNode, baseHeight: AnyNode, camera: AnyNode, roads = false) {
    const { spacing, range } = this.grid;
    const coord = xz.sub(this.origin).div(spacing);
    const cell = floor(coord);
    const f = coord.sub(cell);
    const load = (x: number, z: number, origin = cell) => {
      const local = clamp(ivec2(origin).add(ivec2(x, z)), ivec2(0), ivec2(this.size - 1));
      const uv = local.add(ivec2(this.offset)).mod(ivec2(this.size)).toVar();
      const page = uv.div(ivec2(PAGE));
      const layer = page.y.mul(ivec2(this.size / PAGE).x).add(page.x);
      return textureLoad(this.texture, uv.mod(ivec2(PAGE))).depth(layer);
    };
    // Materialize before the normal calculation: three otherwise emits these
    // same four loads inside its availability branch and again for height.
    const tap = (x: number, z: number) => roads ? load(x, z).rba : load(x, z).r;
    const sample = mix(mix(tap(0, 0), tap(1, 0), f.x), mix(tap(0, 1), tap(1, 1), f.x), f.y).toVar();
    const delta = roads ? sample.x : sample;
    const d = distance(vec3(xz.x, baseHeight, xz.y), camera);
    const fade = float(1).sub(smoothstep(range * FADE_START, range, d)).toVar();
    // The regional grid stays aligned until after the fade. Average the two
    // slopes at a vertex so the shared edges don't shade as separate facets.
    // Only the weighted slope is consumed, so no normal taps are needed
    // outside the fade. Keep delta itself for the interpolated fade derivative.
    const slope = vec2(0).toVar(), weight = float(0).toVar();
    If(fade.greaterThan(0), () => {
      const at = floor(coord.add(0.5));
      const l = load(-1, 0, at), r = load(1, 0, at), b = load(0, -1, at), t = load(0, 1, at);
      slope.assign(vec2(r.g.sub(l.g), t.g.sub(b.g)).div(2 * spacing));
      const change = max(abs(delta), max(max(abs(l.r), abs(r.r)), max(abs(t.r), abs(b.r))));
      const available = min(min(l.g, r.g), min(b.g, t.g)).greaterThan(-1e19);
      weight.assign(select(available, smoothstep(0, 0.008, change).mul(fade), float(0)));
    });
    return { delta, fade, slope, weight, lift: roads ? sample.y.mul(fade) : null,
      mask: roads ? min(sample.z, 1).mul(fade) : null, bank: roads ? max(sample.z.sub(1), 0).mul(fade) : null };
  }

  /** Frozen CPU twin for comparisons after the GPU readback completes. */
  capture(): (x: number, z: number, baseHeight: number, road?: RoadSample) => number {
    const { x0, z0, size, grid: { spacing, range } } = this;
    const { x: cx, y: cy, z: cz } = this.camera;
    const data = this.data.slice();
    return (x, z, baseHeight, road) => {
      if (road) road.lift = road.mask = road.bank = 0;
      const d = Math.hypot(x - cx, baseHeight - cy, z - cz);
      if (d >= range) return 0;
      const t = Math.max(0, (d / range - FADE_START) / (1 - FADE_START));
      const gx = (x - x0 * spacing) / spacing, gz = (z - z0 * spacing) / spacing;
      const ix = Math.floor(gx), iz = Math.floor(gz);
      const fx = gx - ix, fz = gz - iz;
      const a = address(x0 + ix, z0 + iz, size), b = address(x0 + ix + 1, z0 + iz, size);
      const c = address(x0 + ix, z0 + iz + 1, size), e = address(x0 + ix + 1, z0 + iz + 1, size);
      const fade = 1 - t * t * (3 - 2 * t);
      const sample = (k: number) => {
        const top = data[a + k]! * (1 - fx) + data[b + k]! * fx;
        const bottom = data[c + k]! * (1 - fx) + data[e + k]! * fx;
        return top * (1 - fz) + bottom * fz;
      };
      if (road) {
        const mask = sample(3);
        road.lift = sample(2) * fade;
        road.mask = Math.min(mask, 1) * fade;
        road.bank = Math.max(mask - 1, 0) * fade;
      }
      return sample(0) * fade;
    };
  }

  dispose(): void {
    this.texture.dispose();
  }
}
