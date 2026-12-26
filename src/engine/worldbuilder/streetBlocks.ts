import { distanceField, gridSpecForBounds } from "./field.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";

/** PSL.6. Label open ground between the outer edges of the road sections
 * (including walks). The exact corridor test still guards each final lot. */
export function streetBlocks(center: WorldPoint, reach: number, streets: readonly StreetLine[]) {
  const [x, z] = center;
  const spec = gridSpecForBounds({ min: [x - reach, z - reach], max: [x + reach, z + reach] }, Math.max(1, reach / 400));
  const { cellSize, width, depth, origin } = spec;
  const roads = distanceField(spec, streets.map(line => ({
    kind: "polyline", points: line.points, radii: line.halfWidths,
  })), cellSize);
  const labels = new Int32Array(roads.values.length);
  const queue = new Uint32Array(labels.length);
  let count = 0;
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] || roads.values[i]! <= 0) continue;
    count++;
    let tail = 0;
    const visit = (n: number) => {
      if (!labels[n] && roads.values[n]! > 0) {
        labels[n] = count;
        queue[tail++] = n;
      }
    };
    visit(i);
    for (let head = 0; head < tail; head++) {
      const n = queue[head]!;
      if (n % width) visit(n - 1);
      if (n % width < width - 1) visit(n + 1);
      if (n >= width) visit(n - width);
      if (n < labels.length - width) visit(n + width);
    }
  }
  return {
    count,
    at([a, b]: WorldPoint) {
      const col = Math.floor((a - origin[0]) / cellSize), row = Math.floor((b - origin[1]) / cellSize);
      return col >= 0 && col < width && row >= 0 && row < depth ? labels[row * width + col]! : 0;
    },
  };
}
