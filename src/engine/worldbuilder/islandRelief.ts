import { cellCenter, fieldAt, gridSpecForBounds, heightField, sourceDistance, type DistanceSource } from "./field.ts";
import type { OceanContext } from "./island.ts";
import type { IslandFamily, IslandForm } from "./islandShape.ts";
import { blurField } from "./macroRelief.ts";
import type { BriefPoint } from "./worldBrief.ts";

/** Major axis of the filled polygon, not of the sample points (their density
 * varies around capes). A triangular island instead points at its longest tip.
 * All inputs are east/north metres, output is clockwise from north. */
export function islandBearing(outline: BriefPoint[], form: IslandFamily): number {
  let area2 = 0, east = 0, north = 0, xx = 0, yy = 0, xy = 0;
  for (const [i, [x, y]] of outline.entries()) {
    const [u, v] = outline[(i + 1) % outline.length]!;
    const cross = x * v - u * y;
    area2 += cross;
    east += cross * (x + u);
    north += cross * (y + v);
    xx += cross * (x * x + x * u + u * u);
    yy += cross * (y * y + y * v + v * v);
    xy += cross * (2 * x * y + x * v + u * y + 2 * u * v);
  }
  east /= 3 * area2;
  north /= 3 * area2;
  const difference = (xx - yy) / (6 * area2) - east * east + north * north;
  const covariance = xy / (12 * area2) - east * north;
  let angle = Math.PI / 2 - .5 * Math.atan2(2 * covariance, difference);
  if (form === "triangular") {
    const distance = ([x, y]: BriefPoint) => (x - east) ** 2 + (y - north) ** 2;
    const tip = outline.reduce((a, b) => distance(a) > distance(b) ? a : b);
    angle = Math.atan2(tip[0] - east, tip[1] - north);
  }
  return Math.round(angle * 1800 / Math.PI) / 10 || 0;
}

function smooth(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

/** A low-frequency mountain envelope. The exact shoreline and the macro
 * protections for settlements, roads and water are applied independently. */
export function islandMountainWeight(form: IslandForm, directionDeg: number, seed: number,
  bounds: { min: BriefPoint; max: BriefPoint }, ocean: OceanContext, settlements: readonly DistanceSource[], clearance: number) {
  const span = Math.max(bounds.max[0] - bounds.min[0], bounds.max[1] - bounds.min[1]);
  const spec = gridSpecForBounds(bounds, span / 96);
  // Blurring the inland distance softens the sharp divides where distances
  // to two different banks coincide. Narrow peninsulas naturally stay low.
  const inland = blurField(heightField(spec, ocean.distance), 2);
  const angle = directionDeg * Math.PI / 180, dx = Math.sin(angle), dz = -Math.cos(angle);
  const cx = (bounds.min[0] + bounds.max[0]) / 2, cz = (bounds.min[1] + bounds.max[1]) / 2;
  const along = new Float32Array(inland.values.length);
  const across = new Float32Array(inland.values.length);
  let left = 0, right = 0;
  for (let k = 0; k < along.length; k++) {
    const [x, z] = cellCenter(spec, k % spec.width, Math.floor(k / spec.width));
    along[k] = ((x - cx) * dx + (z - cz) * dz) / span;
    across[k] = ((z - cz) * dx - (x - cx) * dz) / span;
    // A lake is placed after the initial terrain pass. Its clearance must
    // never flip the mountain range to the other side of the island.
    if (form === "broadBody" && inland.values[k]! > 0 && !settlements.some(site => sourceDistance(x, z, site) <= clearance)) {
      const room = inland.values[k]! ** 2;
      if (across[k]! < 0) left += room;
      else right += room;
    }
  }
  let pass = 0;
  if (form === "twoRegions") {
    // Find the thinnest crossing in the middle quarter, allowing the neck
    // to move off centre. Measure the deepest land in each transverse slice.
    let best = Infinity;
    for (let i = -6; i <= 6; i++) {
      let depth = 0;
      for (let k = 0; k < along.length; k++) {
        if (Math.abs(along[k]! - i / 48) <= 1 / 64) depth = Math.max(depth, inland.values[k]!);
      }
      if (depth < best || (depth === best && Math.abs(i / 48) < Math.abs(pass))) {
        best = depth;
        pass = i / 48;
      }
    }
  }
  // Prefer the side with usable hinterland, breaking near-ties by seed.
  const side = right > left * 1.2 ? 1 : left > right * 1.2 ? -1 : seed % 2 ? 1 : -1;
  for (let k = 0; k < along.length; k++) {
    const d = inland.values[k]! / span, u = along[k]!, v = across[k]!;
    switch (form) {
      case "shelteredBay":
        // The cross-ridge axis points at the cape. Wrap the high ground
        // around the rear shore, tapering to low foothills along the arm.
        inland.values[k] = smooth(d / .155) * (1 - .94 * smooth((v + .22 + .8 * u * u) / .32));
        break;
      case "broadBody":
        // Lift one flank, leaving a rolling plain on the other.
        inland.values[k] = smooth(d / .19) * (.14 + .86 * smooth(.59 + side * v / .25));
        break;
      case "longRidge":
        // Follow the curved interior through bends instead of a straight line.
        inland.values[k] = smooth(d / .16);
        break;
      case "twoRegions":
        inland.values[k] = smooth(d / .17) * (.1 + .9 * smooth(Math.abs(u - pass) / .135));
        break;
      case "triangular":
        inland.values[k] = smooth(d / .175) * (1 - .9 * smooth((u + .04) / .42));
        break;
    }
  }
  const weight = blurField(inland, 1);
  return (x: number, z: number) => fieldAt(weight, x, z) || 0;
}
