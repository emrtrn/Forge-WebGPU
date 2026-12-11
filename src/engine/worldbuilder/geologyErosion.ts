import { DEFAULT_TERRAIN_EROSION_SETTINGS, EROSION_MAX_SAMPLES, erodeTerrainPatch, thermalErosionReach } from "../terrain/terrainErosion.ts";
import type { GeologyErosion, GeologyGully, TerrainGeology } from "../terrain/terrainGeology.ts";
import type { BenchFootprint } from "./geologyBench.ts";
import { createLandformBuckets, nearestGully } from "./geologyFootprints.ts";
import { CLEARANCE_FADE, smoothstep, type Bounds, type Height } from "./geologyLandformMath.ts";
import { geologyLattice } from "./geologyLattice.ts";
import { fbm } from "./noise.ts";
import type { WorldBrief } from "./worldBrief.ts";

type Lattice = ReturnType<typeof geologyLattice>;
type LatticeWindow = { i0: number; j0: number; width: number; depth: number };

export function createGeologyErosionMask(
  bounds: Bounds, clearance: Height, geology: TerrainGeology,
  benches: readonly BenchFootprint[], gullies: readonly GeologyGully[],
): Height {
  const [ox, oz] = geology.offset ?? [0, 0];
  const footprintsAt = createLandformBuckets(bounds, benches, gullies, ox, oz, 16);
  if (!footprintsAt) return () => 0;
  return (worldX, worldZ) => {
    const x = worldX - ox, z = worldZ - oz;
    const footprints = footprintsAt(x, z);
    if (!footprints) return 0;
    const distance = clearance(worldX, worldZ);
    if (distance <= 0) return 0;
    let region = 0;
    for (const shape of footprints) {
      if (Array.isArray(shape)) {
        const { closest, width } = nearestGully(shape, x, z);
        region = Math.max(region, 1 - smoothstep((Math.sqrt(closest) - width - 4) / 12));
      } else {
        const { c, s, bench: { center: [cx, cz], radii: [contour, across] } } = shape;
        const dx = x - cx, dz = z - cz;
        const r = Math.hypot((-s * dx + c * dz) / contour, (c * dx + s * dz) / across);
        region = Math.max(region, smoothstep((1 - r) * Math.min(contour, across) / 20));
      }
    }
    if (region === 0) return 0;
    const patchiness = 0.35 + 0.65 * smoothstep(0.5 + 1.6 * fbm(x / 40, z / 40, 2, geology.seed + 241));
    return region * patchiness * smoothstep(distance / CLEARANCE_FADE);
  };
}

/** Sample a window by global lattice indices so overlapping simulations start with identical inputs. */
export function sampleGeologyErosionWindow(
  { x0, z0, spacing }: Lattice, { i0, j0, width, depth }: LatticeWindow, height: Height, maskAt: Height,
): { heights: Float64Array; mask: Float64Array } {
  const heights = new Float64Array(width * depth).fill(NaN);
  const mask = new Float64Array(heights.length);
  for (let j = 0; j < depth; j += 1) {
    const z = z0 + (j0 + j) * spacing;
    for (let i = 0; i < width; i += 1) {
      const x = x0 + (i0 + i) * spacing;
      const k = j * width + i;
      const weight = maskAt(x, z);
      if (weight <= 0) continue;
      mask[k] = weight;
      heights[k] = height(x, z);
    }
  }
  return { heights, mask };
}

export function createRegionalErosion(
  brief: WorldBrief, bounds: Bounds, height: Height, clearance: Height, geology: TerrainGeology, params: GeologyErosion,
  benches: readonly BenchFootprint[], gullies: readonly GeologyGully[],
): Height {
  const lattice = geologyLattice(brief);
  const { x0, z0, spacing, lastI, lastJ } = lattice;
  const maskAt = createGeologyErosionMask(bounds, clearance, geology, benches, gullies);
  const halo = thermalErosionReach(params.iterations);
  const quads = Math.min(384, Math.floor(Math.sqrt(EROSION_MAX_SAMPLES)) - 1 - 2 * halo);
  const columns = Math.ceil(lastI / quads), rows = Math.ceil(lastJ / quads);
  const blocks = new Map<number, Float32Array | null>();
  const settings = { ...DEFAULT_TERRAIN_EROSION_SETTINGS, erosionIterations: params.iterations, erosionTalus: params.talus };
  const buildBlock = (left: number, top: number, right: number, bottom: number): Float32Array | null => {
    const i0 = Math.max(0, left - halo), j0 = Math.max(0, top - halo);
    const width = Math.min(lastI, right + halo) - i0 + 1, depth = Math.min(lastJ, bottom + halo) - j0 + 1;
    const { heights, mask } = sampleGeologyErosionWindow(lattice, { i0, j0, width, depth }, height, maskAt);
    const stride = right - left + 1;
    let before: Float64Array | undefined;
    for (let j = top; j <= bottom; j += 1) {
      for (let i = left; i <= right; i += 1) {
        const k = (j - j0) * width + i - i0;
        if (mask[k]! > 0) {
          before ??= new Float64Array(stride * (bottom - top + 1));
          before[(j - top) * stride + i - left] = heights[k]!;
        }
      }
    }
    if (!before) return null;
    erodeTerrainPatch({ x0: i0, z0: j0, width, depth, spacing, heights, mask, strength: params.strength, settings });
    const change = new Float32Array(before.length);
    for (let j = top; j <= bottom; j += 1) {
      for (let i = left; i <= right; i += 1) {
        const k = (j - j0) * width + i - i0;
        const at = (j - top) * stride + i - left;
        if (mask[k]! > 0) change[at] = heights[k]! - before[at]!;
      }
    }
    return change;
  };
  return (x, z) => {
    const gx = (x - x0) / spacing, gz = (z - z0) / spacing;
    if (gx < 0 || gx > lastI || gz < 0 || gz > lastJ) return 0;
    const i = Math.floor(gx), j = Math.floor(gz);
    const bi = Math.min(columns - 1, Math.floor(i / quads)), bj = Math.min(rows - 1, Math.floor(j / quads));
    const key = bj * columns + bi;
    const left = bi * quads, top = bj * quads;
    const right = Math.min(lastI, left + quads), bottom = Math.min(lastJ, top + quads);
    let block = blocks.get(key);
    if (block === undefined) {
      block = buildBlock(left, top, right, bottom);
      blocks.set(key, block);
    }
    if (!block) return 0;
    const stride = right - left + 1;
    const k = (j - top) * stride + i - left, fx = gx - i, fz = gz - j;
    const a = block[k]!;
    if (fx === 0 && fz === 0) return a;
    const b = block[k + Number(i < right)]!;
    const down = k + (j < bottom ? stride : 0);
    const c = block[down]!, d = block[down + Number(i < right)]!;
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  };
}
