import type { GeologyGully } from "../terrain/terrainGeology.ts";
import { benchBox, type BenchFootprint } from "./geologyBench.ts";
import { unit, type Bounds, type Box } from "./geologyLandformMath.ts";

const BUCKET_SIZE = 32;
// Wide enough to separate columns across the stored generation frame.
const BUCKET_STRIDE = 2 ** 24;

function box(ax: number, az: number, bx: number, bz: number, reach: number): Box {
  return { left: Math.min(ax, bx) - reach, right: Math.max(ax, bx) + reach,
    top: Math.min(az, bz) - reach, bottom: Math.max(az, bz) + reach };
}

function bucketKey(i: number, j: number): number {
  return i + j * BUCKET_STRIDE;
}

function visitBuckets({ left, right, top, bottom }: Box, visit: (key: number) => void): void {
  for (let j = Math.floor(top / BUCKET_SIZE); j <= Math.floor(bottom / BUCKET_SIZE); j += 1) {
    for (let i = Math.floor(left / BUCKET_SIZE); i <= Math.floor(right / BUCKET_SIZE); i += 1) {
      visit(bucketKey(i, j));
    }
  }
}

function addToBucket<T>(buckets: Map<number, T[]>, key: number, entry: T): void {
  const list = buckets.get(key);
  if (list) list.push(entry);
  else buckets.set(key, [entry]);
}

export interface Segment {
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

export function nearestGully(lines: readonly Segment[], x: number, z: number) {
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
  return { closest, width, depth };
}

export function createLandformBuckets<T extends BenchFootprint>(
  bounds: Bounds, benches: readonly T[], gullies: readonly GeologyGully[], ox: number, oz: number, gullyMargin = 0,
): ((x: number, z: number) => readonly (T | Segment[])[] | undefined) | null {
  const { min, max } = bounds;
  const buckets = new Map<number, Array<T | Segment[]>>();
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
    const reach = Math.max(...gully.points.map((point) => point.halfWidth)) + gullyMargin;
    for (let i = 1; i < gully.points.length; i += 1) {
      const line = segment(gully.points[i - 1]!, gully.points[i]!);
      // Include all segments that could be the closest while the point is within reach.
      visit(box(...line.a.at, ...line.b.at, reach), (key) => addToBucket(nearby, key, line));
    }
    for (const [key, lines] of nearby) addToBucket(buckets, key, lines);
  }
  if (!buckets.size) return null;
  return (x, z) => buckets.get(bucketKey(Math.floor(x / BUCKET_SIZE), Math.floor(z / BUCKET_SIZE)));
}
