// Ported from Forge WebGL engine/terrain/riverSurface.ts @ forge-webgl-final.
import type { Vec3 } from "../../core/index.ts";

/** The rendered mean ribbon, in a fixed local frame. Dry bed and real holes stay excluded. */
export interface RiverSurfaceData {
  positions: ArrayLike<number>; indices: ArrayLike<number>; bedDepths: ArrayLike<number>;
  flowDirections: ArrayLike<number>; flowSpeedMultipliers: ArrayLike<number>;
}
/** The terrain's water effects read the whole surface from one texture. */
export const RIVER_SURFACE_TRIANGLES = 131072;
/** Triangles a cell should hold at most: the terrain shader walks them per pixel. */
const CELL_TRIANGLES = 64;
/** The grid starts this coarse and doubles until 99% of the river's cells fit, up to 16 MB in the water data texture. */
const GRID_CELLS = [16384, 1048576] as const;

export class RiverSurfaceQuery {
  readonly min: [number, number] = [Infinity, Infinity];
  readonly max: [number, number] = [-Infinity, -Infinity];
  readonly levels: [number, number] = [Infinity, -Infinity];
  readonly spacing: number;
  readonly nx: number;
  readonly nz: number;
  readonly offsets: Uint32Array;
  readonly triangles: Uint32Array;
  readonly data: RiverSurfaceData;
  readonly origin: Vec3;
  constructor(data: RiverSurfaceData, origin: Vec3 = [0, 0, 0]) {
    this.data = data;
    this.origin = origin;
    const p = data.positions;
    if (data.indices.length / 3 > RIVER_SURFACE_TRIANGLES) throw new Error(`over-budget: River effects exceed ${RIVER_SURFACE_TRIANGLES} surface triangles`);
    for (let i = 0; i < p.length; i += 3) {
      this.min[0] = Math.min(this.min[0], p[i]!); this.min[1] = Math.min(this.min[1], p[i + 2]!);
      this.max[0] = Math.max(this.max[0], p[i]!); this.max[1] = Math.max(this.max[1], p[i + 2]!);
      this.levels[0] = Math.min(this.levels[0], p[i + 1]!); this.levels[1] = Math.max(this.levels[1], p[i + 1]!);
    }
    if (!p.length || ![...this.min, ...this.max, ...this.levels].every(Number.isFinite)) throw new Error("River effects require a finite surface");
    const { indices, bedDepths } = data, spanX = this.max[0] - this.min[0], spanZ = this.max[1] - this.min[1];
    // A long river crosses few cells of its bounds, so the cells follow the triangles, not the area. The ribbon
    // folds on the inside of a sharp bend and piles triangles there at any size; those few cells stay full.
    for (let budget = GRID_CELLS[0]; ; budget *= 2) {
      const spacing = Math.max(.25, Math.sqrt(spanX * spanZ / budget));
      const nx = Math.max(1, Math.ceil(spanX / spacing)), nz = Math.max(1, Math.ceil(spanZ / spacing));
      const counts = new Uint32Array(nx * nz);
      const visit = (fn: (cell: number, triangle: number) => void) => {
        for (let t = 0; t < indices.length / 3; t++) {
          const ids = [indices[t * 3]!, indices[t * 3 + 1]!, indices[t * 3 + 2]!];
          if (ids.every(i => bedDepths[i]! <= 0)) continue;
          const xs = ids.map(i => p[i * 3]!), zs = ids.map(i => p[i * 3 + 2]!);
          const x0 = Math.max(0, Math.floor((Math.min(...xs) - this.min[0]) / spacing));
          const x1 = Math.min(nx - 1, Math.floor((Math.max(...xs) - this.min[0]) / spacing));
          const z0 = Math.max(0, Math.floor((Math.min(...zs) - this.min[1]) / spacing));
          const z1 = Math.min(nz - 1, Math.floor((Math.max(...zs) - this.min[1]) / spacing));
          for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) fn(z * nx + x, t);
        }
      };
      let references = 0, used = 0, full = 0;
      visit(cell => { counts[cell] = counts[cell]! + 1; references++; });
      for (const count of counts) { if (count) used++; if (count > CELL_TRIANGLES) full++; }
      if (full > used / 100 && budget < GRID_CELLS[1]) continue;
      this.spacing = spacing; this.nx = nx; this.nz = nz;
      this.offsets = new Uint32Array(counts.length + 1);
      for (let i = 0; i < counts.length; i++) this.offsets[i + 1] = this.offsets[i]! + counts[i]!;
      this.triangles = new Uint32Array(references); counts.fill(0);
      visit((cell, triangle) => { this.triangles[this.offsets[cell]! + counts[cell]!] = triangle; counts[cell] = counts[cell]! + 1; });
      break;
    }
  }
  barycentric(t: number, x: number, z: number): [number, number, number] | null {
    const { positions: p, indices } = this.data;
    const a = indices[t * 3]! * 3, b = indices[t * 3 + 1]! * 3, c = indices[t * 3 + 2]! * 3;
    const bx = p[b]! - p[a]!, bz = p[b + 2]! - p[a + 2]!, cx = p[c]! - p[a]!, cz = p[c + 2]! - p[a + 2]!;
    const det = bx * cz - bz * cx; if (Math.abs(det) < 1e-12) return null;
    const u = ((x - p[a]!) * cz - (z - p[a + 2]!) * cx) / det;
    const v = (bx * (z - p[a + 2]!) - bz * (x - p[a]!)) / det;
    return [1 - u - v, u, v];
  }
  candidates(minX: number, minZ: number, maxX: number, maxZ: number): number[] {
    const result = new Set<number>();
    const x0 = Math.max(0, Math.floor((minX - this.min[0]) / this.spacing)), x1 = Math.min(this.nx - 1, Math.floor((maxX - this.min[0]) / this.spacing));
    const z0 = Math.max(0, Math.floor((minZ - this.min[1]) / this.spacing)), z1 = Math.min(this.nz - 1, Math.floor((maxZ - this.min[1]) / this.spacing));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const cell = z * this.nx + x;
      for (let i = this.offsets[cell]!; i < this.offsets[cell + 1]!; i++) result.add(this.triangles[i]!);
    }
    return [...result];
  }
  sampleAt(x: number, z: number) {
    x -= this.origin[0]; z -= this.origin[2];
    const { data } = this;
    for (const t of this.candidates(x, z, x, z)) {
      const weights = this.barycentric(t, x, z); if (!weights || weights.some(w => w < -1e-7)) continue;
      let depth = 0, level = this.origin[1], flowX = 0, flowZ = 0, multiplier = 0;
      for (let k = 0; k < 3; k++) {
        const i = data.indices[t * 3 + k]!, w = weights[k]!;
        depth += data.bedDepths[i]! * w; level += data.positions[i * 3 + 1]! * w;
        flowX += data.flowDirections[i * 2]! * w; flowZ += data.flowDirections[i * 2 + 1]! * w;
        multiplier += data.flowSpeedMultipliers[i]! * w;
      }
      if (depth > 1e-5) {
        const [ia, ib, ic] = [0, 1, 2].map((k) => data.indices[t * 3 + k]! * 3);
        const a = ia!, b = ib!, c = ic!, p = data.positions;
        const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
        const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const norm = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1);
        const normal: Vec3 = [nx / norm, ny / norm, nz / norm];
        return { depth, level, flowX, flowZ, multiplier, normal };
      }
    }
    return null;
  }
  depthAt(x: number, z: number): number | null { return this.sampleAt(x, z)?.depth ?? null; }
}
