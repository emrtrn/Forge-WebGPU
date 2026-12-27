// The ground a road's structures take (PRI.10g): no plant and no rock stands in a wall, on its backfill, in a barrier,
// in a culvert's mouth or on steps. Read from the splines alone, so the foliage worker, Node and World Builder agree.
import { sideLine } from "../procgen/structures/structureMesh.ts";
import { hasRoadStructures, roadStructureLines } from "./roadStructureLines.ts";
import type { WorldTerrainSpline } from "./terrainTypes.ts";

/** Metres taken from a structure's front line, towards the road and away from it. A wall's backfill ends within the cut's own slope. */
const ROOM = { wall: [0.3, 5], barrier: [0.4, 0.65] } as const;
/** Line points per footprint: about two metres of a road. */
const STRIDE = 4;

/** Oriented rectangles (`foliageObstacles.ts`: centre, axis, half length, half width, 0), world space. */
export function roadStructureFootprints(splines: readonly WorldTerrainSpline[]): Float32Array {
  const out: number[] = [];
  /** A rectangle from `a` to `b`, `from`..`to` across along `out`. */
  const strip = (a: readonly [number, number], b: readonly [number, number], across: readonly [number, number], from: number, to: number, ends: number): void => {
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz), middle = (from + to) / 2;
    if (!(length > 0)) return;
    out.push((a[0] + b[0]) / 2 + across[0] * middle, (a[1] + b[1]) / 2 + across[1] * middle, dx / length, dz / length, length / 2 + ends, (to - from) / 2, 0);
  };
  for (const spline of splines) {
    if (!hasRoadStructures(spline)) continue;
    const { runs, culverts, flights } = roadStructureLines(spline);
    for (const { kind, side, samples } of runs) {
      const line = sideLine(samples.map(({ position, offset }) => ({ position, offset })), side), [front, back] = ROOM[kind];
      for (let i = 0; i + 1 < line.length; i += STRIDE) {
        const a = line[i]!, b = line[Math.min(line.length - 1, i + STRIDE)]!, x = b.position[0] - a.position[0], z = b.position[2] - a.position[2], length = Math.hypot(x, z) || 1;
        // Square to the chord, on the side that points away from the road.
        const turn = z * a.out[0] - x * a.out[1] < 0 ? -1 : 1;
        strip([a.position[0], a.position[2]], [b.position[0], b.position[2]], [turn * z / length, -turn * x / length], -front, back, 0.3);
      }
    }
    for (const { position: [x, , z], right, mouths } of culverts) mouths.forEach(({ offset }, index) => {
      const side = index ? 1 : -1, at = (d: number): [number, number] => [x + side * right[0] * d, z + side * right[1] * d];
      // The headwall and the earth over the pipe, back into the bank (culvert.ts).
      strip(at(offset - 4), at(offset + 2.4), [right[1], -right[0]], -3.4, 3.4, 0);
    });
    for (const { from, to, width } of flights) {
      const dx = to[0] - from[0], dz = to[2] - from[2], length = Math.hypot(dx, dz) || 1;
      strip([from[0], from[2]], [to[0], to[2]], [dz / length, -dx / length], -width / 2 - 0.2, width / 2 + 0.2, 0.2);
    }
  }
  return Float32Array.from(out);
}
