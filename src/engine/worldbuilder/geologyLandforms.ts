import {
  MAX_GEOLOGY_LANDFORMS, type GeologyGully, type GeologyLandform, type TerrainGeology, type TerrainGeologySelection,
} from "../terrain/terrainGeology.ts";
import { briefProtectionSources, LAKE_TRANSITION, WATER_BANK, WATER_BED_MARGIN, type BriefTerrain } from "./briefTerrain.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { benchBox, benchFootprint, benchOffset, planBenches, prepareBench, type SampledBench } from "./geologyBench.ts";
import { planDrainage } from "./geologyDrainage.ts";
import { CLEARANCE_FADE, smoothstep, unit, type Box, type Bounds, type Height, type LandformPlanning } from "./geologyLandformMath.ts";
import type { GeologyProfile } from "./geologyProfile.ts";
import { oceanLandDistance } from "./island.ts";
import { fbm } from "./noise.ts";
import { briefWorldBounds, type WorldBrief } from "./worldBrief.ts";

const BUCKET_SIZE = 32;
// Wide enough to separate columns across the stored generation frame.
const BUCKET_STRIDE = 2 ** 24;

function createClearance(brief: WorldBrief, terrain: BriefTerrain, { min, max }: Bounds): Height {
  const { settlements, pads, roads, water, valleyFloors } = briefProtectionSources(brief);
  const courses = new Map(terrain.courses.map((course) => [course.id, course]));
  const sources: Array<{ source: DistanceSource; margin: number }> = [
    ...settlements.map((source) => ({ source, margin: 8 })),
    ...pads.map(({ source, falloff }) => ({ source, margin: falloff })),
    ...roads.map((source) => ({ source, margin: 10 })),
    ...water.map((source, index) => {
      if (source.kind !== "polyline") return { source, margin: LAKE_TRANSITION + 4 };
      const entry = brief.water[index]!;
      return {
        source: { ...source, points: courses.get(entry.id)?.points ?? source.points },
        margin: (entry.width ?? 0) / 2 + WATER_BED_MARGIN + WATER_BANK + 4,
      };
    }),
    ...valleyFloors.map((source) => ({ source, margin: 6 })),
  ];
  const { ocean } = terrain;
  return (x, z) => {
    let distance = Math.min(x - min[0], max[0] - x, z - min[1], max[1] - z) - 16;
    if (ocean) distance = Math.min(distance, oceanLandDistance(ocean, x, z) - 8);
    for (let i = 0; i < sources.length; i += 1) {
      const { source, margin } = sources[i]!;
      distance = Math.min(distance, sourceDistance(x, z, source) - margin);
    }
    return distance;
  };
}

function box(ax: number, az: number, bx: number, bz: number, reach: number): Box {
  return { left: Math.min(ax, bx) - reach, right: Math.max(ax, bx) + reach,
    top: Math.min(az, bz) - reach, bottom: Math.max(az, bz) + reach };
}

function bucketKey(i: number, j: number): number {
  return i + j * BUCKET_STRIDE;
}

function visitBuckets({ left, right, top, bottom }: Box, visit: (key: number) => boolean | void): boolean {
  for (let j = Math.floor(top / BUCKET_SIZE); j <= Math.floor(bottom / BUCKET_SIZE); j += 1) {
    for (let i = Math.floor(left / BUCKET_SIZE); i <= Math.floor(right / BUCKET_SIZE); i += 1) {
      if (visit(bucketKey(i, j))) return true;
    }
  }
  return false;
}

function addToBucket<T>(buckets: Map<number, T[]>, key: number, entry: T): void {
  const list = buckets.get(key);
  if (list) list.push(entry);
  else buckets.set(key, [entry]);
}

interface Segment {
  x: number;
  z: number;
  dx: number;
  dz: number;
  inverseLengthSq: number;
  a: GeologyGully["points"][number];
  b: GeologyGully["points"][number];
}

function segment(a: Segment["a"], b: Segment["b"]): Segment {
  const [x, z] = a.at;
  const dx = b.at[0] - x, dz = b.at[1] - z;
  return { x, z, dx, dz, inverseLengthSq: 1 / (dx * dx + dz * dz), a, b };
}

function gullyOffset(lines: readonly Segment[], x: number, z: number, seed: number): number {
  let closest = Infinity, width = 0, depth = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const { x: ax, z: az, dx, dz, inverseLengthSq, a, b } = lines[i]!;
    const ux = x - ax, uz = z - az;
    const t = unit((ux * dx + uz * dz) * inverseLengthSq);
    const distance = (ux - dx * t) ** 2 + (uz - dz * t) ** 2;
    if (distance < closest) {
      closest = distance;
      width = a.halfWidth + (b.halfWidth - a.halfWidth) * t;
      depth = a.depth + (b.depth - a.depth) * t;
    }
  }
  if (depth === 0 || closest >= width * width) return 0;
  width *= 1 - 0.25 * Math.max(0, fbm(x / 18, z / 18, 3, seed + 227));
  const r2 = closest / (width * width);
  return r2 < 1 ? -depth * (1 - r2) ** 2 : 0;
}

function createLandformHeight(
  height: Height, bounds: Bounds, clearance: Height, seed: number,
  benches: readonly SampledBench[], gullies: readonly GeologyGully[], ox: number, oz: number,
): Height {
  const { min, max } = bounds;
  const buckets = new Map<number, Array<SampledBench | Segment[]>>();
  const visit = (box: Box, insert: (key: number) => void): void => {
    // Only playable ground needs buckets, even if a saved footprint extends beyond it.
    const clipped = {
      left: Math.max(box.left, min[0] - ox), right: Math.min(box.right, max[0] - ox),
      top: Math.max(box.top, min[1] - oz), bottom: Math.min(box.bottom, max[1] - oz),
    };
    if (clipped.left <= clipped.right && clipped.top <= clipped.bottom) visitBuckets(clipped, insert);
  };
  for (const shape of benches) {
    visit(benchBox(shape), (key) => addToBucket(buckets, key, shape));
  }
  for (const gully of gullies) {
    const nearby = new Map<number, Segment[]>();
    const reach = Math.max(...gully.points.map((point) => point.halfWidth));
    for (let i = 1; i < gully.points.length; i += 1) {
      const line = segment(gully.points[i - 1]!, gully.points[i]!);
      // Include all segments that could be the closest while the point is within reach.
      visit(box(...line.a.at, ...line.b.at, reach), (key) => addToBucket(nearby, key, line));
    }
    for (const [key, lines] of nearby) addToBucket(buckets, key, lines);
  }
  if (!buckets.size) return height;
  return (worldX, worldZ) => {
    const h = height(worldX, worldZ);
    const x = worldX - ox, z = worldZ - oz;
    const footprints = buckets.get(bucketKey(Math.floor(x / BUCKET_SIZE), Math.floor(z / BUCKET_SIZE)));
    if (!footprints) return h;
    const distance = clearance(worldX, worldZ);
    if (distance <= 0) return h;
    let bench = 0, gully = 0;
    for (let i = 0; i < footprints.length; i += 1) {
      const shape = footprints[i]!;
      if (Array.isArray(shape)) gully = Math.min(gully, gullyOffset(shape, x, z, seed));
      else bench += benchOffset(shape, x, z, h, seed);
    }
    return h + (bench + gully) * smoothstep(distance / CLEARANCE_FADE);
  };
}

export function planGeologyLandforms(
  brief: WorldBrief, terrain: BriefTerrain, profile: GeologyProfile, selection: TerrainGeologySelection, seed: number,
): GeologyLandform[] {
  if (selection.generatorVersion !== 2) return [];
  const params = profile.characters[selection.character].landforms;
  if (!params) throw new Error(`geology generator 2 requires landforms in profile ${selection.profile} for ${selection.character}`);
  const bounds = briefWorldBounds(brief);
  const clearance = createClearance(brief, terrain, bounds);
  const plan: LandformPlanning = { height: terrain.height, clearance, bounds, spacing: brief.terrain.spacing, seed };
  // The override scales bench frequency and the share of land eligible for dissection.
  const scale = selection.density === undefined ? 1 : selection.density / 0.5;
  const benches = planBenches(plan, params.bench, Math.min(1, params.bench.density * scale));
  const height = createLandformHeight(plan.height, bounds, clearance, seed, benches, [], 0, 0);
  const gullies = planDrainage({ ...plan, height }, params.gully, Math.min(1, params.gully.density * scale),
    MAX_GEOLOGY_LANDFORMS - benches.length);
  return [...benches.map(({ bench }) => bench), ...gullies];
}

export function shapeBriefTerrain(brief: WorldBrief, terrain: BriefTerrain, geology: TerrainGeology | undefined): BriefTerrain {
  if (geology?.selection.generatorVersion !== 2 || !geology.landforms?.length) return terrain;
  const bounds = briefWorldBounds(brief);
  const clearance = createClearance(brief, terrain, bounds);
  const [ox, oz] = geology.offset ?? [0, 0];
  const heightAt = ox === 0 && oz === 0 ? terrain.height : (x: number, z: number) => terrain.height(x + ox, z + oz);
  const benches: SampledBench[] = [], gullies: GeologyGully[] = [];
  for (const form of geology.landforms) {
    if (form.kind === "bench") {
      const shape = benchFootprint(form);
      const box = benchBox(shape);
      if (box.right + ox >= bounds.min[0] && box.left + ox <= bounds.max[0]
        && box.bottom + oz >= bounds.min[1] && box.top + oz <= bounds.max[1]) benches.push(prepareBench(shape, heightAt));
    } else gullies.push(form);
  }
  const height = createLandformHeight(terrain.height, bounds, clearance, geology.seed, benches, gullies, ox, oz);
  return height === terrain.height ? terrain : { ...terrain, height };
}
