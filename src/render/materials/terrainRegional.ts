// Yüzey.2. A terrain-local grid of signed metres, shared by all terrain passes.
// Keep its lattice aligned to the finest vertices, even as the camera moves.
import * as THREE from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { emptySnowUse, MAX_SNOW_PROFILES, type SnowUse, type SnowUseHit, type SnowUseProfile } from "../../engine/terrain/snowUse.ts";

// Same integer textureLoad coordinates as terrainSlotHeight.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { If, abs, clamp, distance, float, floor, int, ivec2, max, min, mix, select, smoothstep, textureLoad, uniform, vec2, vec3, vec4 } = TSLTyped as unknown as Record<string, any>;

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
/** Share of the range at which the grid starts to fade. */
export const GRID_FADE = 2 / 3;

interface RoadSample { lift: number; mask: number; /** Snow against a kerb, metres above the lift. */ bank: number; /** The mask before the camera's fade. */ pattern?: number }

export interface RoadFrame { frame: AnyNode; x: AnyNode; z: AnyNode; code: AnyNode; /** Codes of the samples beside it. */ around: AnyNode[]; found: AnyNode }
interface Block { data: Float32Array; use: Float32Array | null }
type Surface = RoadSample & { height: number; use: SnowUse | null };

function pages(data: Float32Array, size: number) {
  const texture = new THREE.DataArrayTexture(data, PAGE, PAGE, (size / PAGE) ** 2);
  texture.format = THREE.RGBAFormat;
  texture.type = THREE.FloatType;
  texture.needsUpdate = true;
  return texture;
}

/** Texels of one road differ by about a cell; a wider step is a seam (a closed road's start, a side road's mouth). */
const SEAM_CELLS = 4;

// The integer fits exactly in an f32. Decode before filtering, even on seams.
const TRAFFIC_STEPS = 1000, CHURN_BASE = 16384;
/** R across, G along, B profile x 2 + framed + half the opening, A traffic and churn. */
function writeUse(out: Float32Array, at: number, use: SnowUse | null): void {
  out[at] = use ? use.across : 0;
  out[at + 1] = use ? use.along : 0;
  out[at + 2] = use ? use.profile * 2 + Number(use.framed) + (use.opening ?? 0) * .5 : 0;
  out[at + 3] = use ? Math.round(use.traffic * TRAFFIC_STEPS) * CHURN_BASE + Math.round(use.churn * (CHURN_BASE - 1)) : 0;
}

/** A prepared block into its page; without one its texels clear. */
function copyBlock(out: Float32Array, start: number, block: Float32Array | null | false | undefined): void {
  for (let j = 0; j < BLOCK; j++) {
    const row = start + j * PAGE * CHANNELS;
    if (block) out.set(block.subarray(j * BLOCK * CHANNELS, (j + 1) * BLOCK * CHANNELS), row);
    else out.fill(0, row, row + BLOCK * CHANNELS);
  }
}

interface RegionalGrid {
  /** Finest vertex interval and end of the 3D fade, in metres. */
  readonly spacing: number;
  readonly range: number;
  /** Zero outside all sources. The view owns the terrain-local to world conversion. */
  readonly sampleDelta: (x: number, z: number, surface: Surface) => number;
  readonly roads?: boolean;
  /** Conservative test of inclusive sample bounds to skip empty blocks. */
  readonly intersects?: (minX: number, minZ: number, maxX: number, maxZ: number) => boolean;
}

export function snowProfileTable(profiles: readonly SnowUseProfile[], table = Array.from({ length: 2 * MAX_SNOW_PROFILES }, () => new THREE.Vector4())) {
  for (let i = 1; i < profiles.length; i++) {
    const { lanes, laneWidth, half, centre, walks, path, door } = profiles[i]!;
    table[2 * i - 2]!.set(door ? -2 : path ? -1 : lanes, laneWidth, centre, half);
    table[2 * i - 1]!.set(...(walks[0] ?? [-1, -1] as const), ...(walks[1] ?? [-1, -1] as const));
  }
  return table;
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
  private readonly ahead = new Map<string, Block>();
  private use: Float32Array | null = null;
  private useTexture: THREE.DataArrayTexture | null = null;
  private table: THREE.Vector4[] = [];
  private edge = "";
  private cursor = 0;
  private x0 = 0;
  private z0 = 0;
  private dirty = true;
  private readonly edited = new Set<number>();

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
    this.texture = pages(this.data, this.size);
    if (grid.roads) this.setUseProfiles([]);
  }

  /** Keep uniform objects alive across mesh rebuilds and terrain edits. Two vec4s per nonzero index. */
  setUseProfiles(profiles: readonly SnowUseProfile[]): void {
    if (!this.use) {
      this.use = new Float32Array(this.data.length);
      this.useTexture = pages(this.use, this.size);
      this.useTexture.name = "terrain-snow-use";
    }
    this.table = snowProfileTable(profiles, this.table.length ? this.table : undefined);
    this.invalidate();
  }

  get range() { return this.grid.range; }
  get useProfiles() { return this.table; }

  /** Reuse the deck exclusion at wheel corners without rounding the wheel's metres or traffic to texture precision. */
  profileAt(x: number, z: number): number | undefined {
    const { use, size, x0, z0, grid: { spacing } } = this;
    if (this.dirty || !use) return undefined;
    const i = Math.round(x / spacing), j = Math.round(z / spacing);
    if (i < x0 || j < z0 || i >= x0 + size || j >= z0 + size) return undefined;
    return Math.floor(use[address(i, j, size) + 2]! / 2);
  }

  private prepareBlock(x: number, z: number): Block {
    const data = new Float32Array(BLOCK * BLOCK * CHANNELS);
    const use = this.use && new Float32Array(data.length);
    this.fillBlock(x, z, data, use, 0, BLOCK * CHANNELS);
    return { data, use };
  }

  invalidate(): void {
    this.resetAhead();
    this.dirty = true;
  }

  /** Local sample bounds. Drop predicted copies too, even before the first update. */
  invalidateArea(minX: number, minZ: number, maxX: number, maxZ: number,
    changed?: (x: number, z: number, frame: Pick<SnowUse, "profile" | "across" | "along">) => boolean): void {
    const { size, x0, z0, use, grid: { spacing } } = this;
    const start = (v: number) => Math.floor(v / spacing / BLOCK) * BLOCK;
    const frame = { profile: 0, across: 0, along: 0 };
    for (let z = start(minZ); z * spacing <= maxZ; z += BLOCK) {
      for (let x = start(minX); x * spacing <= maxX; x += BLOCK) {
        this.ahead.delete(x + "/" + z);
        if (this.dirty || x < x0 || z < z0 || x >= x0 + size || z >= z0 + size) continue;
        const slot = address(x, z, size);
        if (!changed || !use) { this.edited.add(slot); continue; }
        // An opening can only change an existing road frame. Test its stored metres before doing any height queries.
        for (let j = 0; j < BLOCK && !this.edited.has(slot); j++) {
          for (let i = 0; i < BLOCK; i++) {
            const at = slot + (j * PAGE + i) * CHANNELS, code = Math.floor(use[at + 2]!);
            if (!(code & 1)) continue;
            frame.profile = code >> 1;
            frame.across = use[at]!;
            frame.along = use[at + 1]!;
            if (changed((x + i) * spacing, (z + j) * spacing, frame)) { this.edited.add(slot); break; }
          }
        }
      }
    }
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

  private fillBlock(gx: number, gz: number, data: Float32Array, use: Float32Array | null, start: number, stride: number): void {
    const { spacing, sampleDelta } = this.grid;
    const surface: Surface = { height: 0, lift: 0, mask: 0, bank: 0, use: null };
    for (let j = 0; j < BLOCK; j++) {
      let at = start + j * stride;
      for (let i = 0; i < BLOCK; i++) {
        surface.lift = surface.mask = surface.bank = 0;
        surface.use = null;
        data[at++] = sampleDelta((gx + i) * spacing, (gz + j) * spacing, surface);
        if (use) writeUse(use, at - 1, surface.use);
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
      this.ahead.set(x + "/" + z, this.prepareBlock(x, z));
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
        this.ahead.set(key, this.prepareBlock(x, z));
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
    if (!this.dirty && !this.edited.size && dx === 0 && dz === 0) return this.prepareEdge(vx, vz);
    // Stable physical slots for the overlapping window. Upload only layers
    // with new samples or old data that needs clearing on reuse.
    let changed = false;
    for (let z = 0; z < size; z += BLOCK) {
      for (let x = 0; x < size; x += BLOCK) {
        const gx = x0 + x, gz = z0 + z;
        if (!this.dirty && x + dx >= 0 && x + dx < size && z + dz >= 0 && z + dz < size
            && (!this.edited.size || !this.edited.has(address(gx, gz, size)))) continue;
        const slot = (wrap(gz, size) / BLOCK) * (size / BLOCK) + wrap(gx, size) / BLOCK;
        const active = !intersects || intersects(gx * spacing, gz * spacing, (gx + BLOCK - 1) * spacing, (gz + BLOCK - 1) * spacing);
        if (!active && !this.occupied[slot]) continue;
        this.occupied[slot] = Number(active);
        const start = address(gx, gz, size);
        const layer = Math.floor(start / (CHANNELS * PAGE * PAGE));
        this.texture.addLayerUpdate(layer);
        this.useTexture?.addLayerUpdate(layer);
        changed = true;
        const block = active && this.ahead.get(gx + "/" + gz);
        if (active && !block) {
          this.fillBlock(gx, gz, this.data, this.use, start, PAGE * CHANNELS);
          continue;
        }
        copyBlock(this.data, start, block && block.data);
        if (this.use) copyBlock(this.use, start, block && block.use);
      }
    }
    this.edited.clear();
    this.resetAhead();
    this.x0 = x0;
    this.z0 = z0;
    this.origin.value.set(x0 * spacing, z0 * spacing);
    this.offset.value.set(wrap(x0, size), wrap(z0, size));
    this.dirty = false;
    if (changed) {
      this.texture.needsUpdate = true;
      if (this.useTexture) this.useTexture.needsUpdate = true;
    }
  }

  private load(texture: THREE.DataArrayTexture, origin: AnyNode, x: number, z: number): AnyNode {
    const local = clamp(ivec2(origin).add(ivec2(x, z)), ivec2(0), ivec2(this.size - 1));
    const uv = local.add(ivec2(this.offset)).mod(ivec2(this.size)).toVar();
    const page = uv.div(ivec2(PAGE));
    const layer = page.y.mul(ivec2(this.size / PAGE).x).add(page.x);
    return textureLoad(texture, uv.mod(ivec2(PAGE))).depth(layer);
  }

  /**
   * The road frame of a pixel between two of them: the nearest sample's, carried on by its slope to neighbours in the
   * same frame. `xz` terrain-local. `x`, `z`: across and along per metre; `found` false where no slope is known.
   */
  frameAt(xz: AnyNode): RoadFrame {
    const { spacing } = this.grid;
    const coord = xz.sub(this.origin).div(spacing), at = floor(coord.add(.5)).toVar();
    const read = (x: number, z: number) => this.load(this.useTexture!, at, x, z).rgb.toVar();
    const own = read(0, 0), code = floor(own.z).toVar();
    const slope = (ahead: AnyNode, behind: AnyNode) => {
      const near = (tap: AnyNode) => floor(tap.z).equal(code)
        .and(max(abs(tap.x.sub(own.x)), abs(tap.y.sub(own.y))).lessThanEqual(spacing * 1.5));
      const on = near(ahead).toVar(), back = near(behind).toVar();
      return { known: on.or(back), value: select(on, ahead.xy.sub(own.xy), own.xy.sub(behind.xy)).div(spacing).toVar() };
    };
    const right = read(1, 0), left = read(-1, 0), below = read(0, 1), above = read(0, -1);
    const x = slope(right, left), z = slope(below, above);
    const offset = coord.sub(at), step = offset.mul(spacing);
    const across = this.load(this.useTexture!, at.add(select(offset.greaterThanEqual(vec2(0)), vec2(1), vec2(-1))), 0, 0);
    return { frame: own.xy.add(x.value.mul(step.x)).add(z.value.mul(step.y)), x: x.value, z: z.value, code: int(code),
      around: [right.z, left.z, below.z, above.z, across.b].map(code => int(floor(code))),
      found: x.known.and(z.known).and(code.greaterThan(0)) };
  }

  /** After CDLOD slides vertices, interpolate between the original samples.
   * RGBA32F textureLoad needs no float32-filterable feature or extra sampler. */
  displacement(xz: AnyNode, baseHeight: AnyNode, camera: AnyNode, roads = false, needUse?: AnyNode) {
    const { spacing, range } = this.grid;
    const coord = xz.sub(this.origin).div(spacing);
    const cell = floor(coord);
    const f = coord.sub(cell);
    const load = (x: number, z: number, origin = cell, texture = this.texture) => this.load(texture, origin, x, z);
    // Materialize before the normal calculation: three otherwise emits these
    // same four loads inside its availability branch and again for height.
    const tap = (x: number, z: number) => roads ? load(x, z).rba : load(x, z).r;
    const sample = mix(mix(tap(0, 0), tap(1, 0), f.x), mix(tap(0, 1), tap(1, 1), f.x), f.y).toVar();
    const delta = roads ? sample.x : sample;
    const d = distance(vec3(xz.x, baseHeight, xz.y), camera);
    const fade = float(1).sub(smoothstep(range * GRID_FADE, range, d)).toVar();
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
    const use = roads && this.useTexture && needUse ? vec4(0).toVar() : null;
    const churn = use ? float(0).toVar() : null;
    const opening = use ? float(0).toVar() : null;
    if (use) If(needUse.and(fade.greaterThan(0)), () => {
      const read = (x: number, z: number) => load(x, z, cell, this.useTexture!).toVar();
      const a = read(0, 0), b = read(1, 0), c = read(0, 1), e = read(1, 1);
      const right = f.x.greaterThanEqual(.5);
      const nearest = select(f.y.greaterThanEqual(.5), select(right, e, c), select(right, b, a)).toVar();
      const codes = vec4(a.b, b.b, c.b, e.b), ids = floor(codes).toVar();
      const same = ids.x.equal(ids.y).and(ids.x.equal(ids.z)).and(ids.x.equal(ids.w));
      const gaps = codes.sub(ids).mul(2).toVar();
      opening.assign(mix(mix(gaps.x, gaps.y, f.x), mix(gaps.z, gaps.w, f.x), f.y));
      const span = max(max(a.rg, b.rg), max(c.rg, e.rg)).sub(min(min(a.rg, b.rg), min(c.rg, e.rg)));
      const smooth = same.and(max(span.x, span.y).lessThanEqual(spacing * SEAM_CELLS));
      const decode = (tap: AnyNode) => {
        const traffic = floor(tap.a.div(CHURN_BASE));
        return vec4(tap.rg, traffic.div(TRAFFIC_STEPS), tap.a.sub(traffic.mul(CHURN_BASE)).div(CHURN_BASE - 1));
      };
      const value = mix(mix(decode(a), decode(b), f.x), mix(decode(c), decode(e), f.x), f.y).toVar();
      use.assign(vec4(select(smooth, value.xy, nearest.rg), floor(nearest.b), value.z.mul(fade)));
      churn.assign(value.w);
    });
    return { delta, fade, slope, weight, use, churn, opening, lift: roads ? sample.y.mul(fade) : null,
      mask: roads ? min(sample.z, 1).mul(fade) : null, pattern: roads ? select(fade.greaterThan(0), min(sample.z, 1), float(0)) : null, bank: roads ? max(sample.z.sub(1), 0).mul(fade) : null };
  }

  /** Frozen CPU twin for comparisons after the GPU readback completes. */
  capture(): (x: number, z: number, baseHeight: number, road?: RoadSample, use?: SnowUseHit) => number {
    const { x0, z0, size, grid: { spacing, range } } = this;
    const { x: cx, y: cy, z: cz } = this.camera;
    const data = this.data.slice(), uses = this.use?.slice();
    const none = emptySnowUse();
    return (x, z, baseHeight, road, use) => {
      if (use) Object.assign(use, none);
      if (road) road.lift = road.mask = road.bank = 0;
      if (road?.pattern) road.pattern = 0;
      const d = Math.hypot(x - cx, baseHeight - cy, z - cz);
      if (d >= range) return 0;
      const t = Math.max(0, (d / range - GRID_FADE) / (1 - GRID_FADE));
      const gx = (x - x0 * spacing) / spacing, gz = (z - z0 * spacing) / spacing;
      const ix = Math.floor(gx), iz = Math.floor(gz);
      const fx = gx - ix, fz = gz - iz;
      const a = address(x0 + ix, z0 + iz, size), b = address(x0 + ix + 1, z0 + iz, size);
      const c = address(x0 + ix, z0 + iz + 1, size), e = address(x0 + ix + 1, z0 + iz + 1, size);
      const fade = 1 - t * t * (3 - 2 * t);
      const sample = (k: number, values = data) => {
        const top = values[a + k]! * (1 - fx) + values[b + k]! * fx;
        const bottom = values[c + k]! * (1 - fx) + values[e + k]! * fx;
        return top * (1 - fz) + bottom * fz;
      };
      if (road) {
        const mask = sample(3);
        road.lift = sample(2) * fade;
        road.mask = Math.min(mask, 1) * fade;
        road.bank = Math.max(mask - 1, 0) * fade;
        if (road.pattern !== undefined) road.pattern = Math.min(mask, 1);
      }
      if (use && uses) {
        const nearest = fz >= .5 ? (fx >= .5 ? e : c) : (fx >= .5 ? b : a);
        const id = (i: number) => Math.floor(uses[i + 2]!);
        const code = id(nearest);
        const span = (k: number) => Math.max(uses[a+k]!, uses[b+k]!, uses[c+k]!, uses[e+k]!)
          - Math.min(uses[a+k]!, uses[b+k]!, uses[c+k]!, uses[e+k]!);
        const smooth = code === id(a) && code === id(b) && code === id(c) && code === id(e)
          && Math.max(span(0), span(1)) <= spacing * SEAM_CELLS;
        const value = (k: number) => smooth ? sample(k, uses) : uses[nearest + k]!;
        use.profile = Math.floor(code / 2);
        use.framed = code % 2 === 1;
        use.across = value(0);
        use.along = value(1);
        const bilinear = (decode: (i: number) => number) =>
          (decode(a) * (1-fx) + decode(b) * fx) * (1-fz) + (decode(c) * (1-fx) + decode(e) * fx) * fz;
        use.fade = fade;
        use.opening = bilinear(i => uses[i+2]! - id(i)) * 2;
        use.traffic = bilinear(i => Math.floor(uses[i+3]! / CHURN_BASE)) / TRAFFIC_STEPS * fade;
        use.churn = bilinear(i => uses[i+3]! % CHURN_BASE) / (CHURN_BASE - 1);
      }
      return sample(0) * fade;
    };
  }

  dispose(): void {
    this.texture.dispose();
    this.useTexture?.dispose();
  }
}
