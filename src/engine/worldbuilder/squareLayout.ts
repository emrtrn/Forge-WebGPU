/** Coordinates shared by the pad bake, the paving and the later planting and furniture passes. */
import { round, type WorldPoint } from "./normalize.ts";
import type { GeneratedPad } from "./recipe.ts";
import type { StreetFurnitureRule } from "./regionProfile.ts";

export const BED = 0.02;
export const PIT = 1.8;
export const PIT_LIFT = 0.02;
export const isSquareStrip = (pad: GeneratedPad) => !!pad.building && pad.id.startsWith(`${pad.building}-strip-`);

const distance = (a: WorldPoint, b: WorldPoint) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Strip order follows the frontage, regardless of which side of the street the lot is on. */
export function squareFrame(pads: readonly GeneratedPad[]) {
  const first = pads[0]!, last = pads.at(-1)!;
  const a = first.polygon[0]!, b = last.polygon[1]!, d = first.polygon[3]!;
  const width = distance(a, b), depth = distance(a, d);
  const along: WorldPoint = [(b[0] - a[0]) / width, (b[1] - a[1]) / width];
  const side = Math.sign((d[1] - a[1]) * along[0] - (d[0] - a[0]) * along[1]);
  const inward: WorldPoint = [-side * along[1], side * along[0]];
  // Both heights are sampled at the downhill end of their strip, one strip less than a width apart.
  const slope = Math.max(-0.03, Math.min(0.03, (last.height - first.height) / (width * (1 - 1 / pads.length) || 1)));
  const y = first.height + BED - Math.min(0, slope * width / pads.length);
  const at = (x: number, z: number): WorldPoint => [
    round(a[0] + x * along[0] + z * inward[0]), round(a[1] + x * along[1] + z * inward[1]),
  ];
  return { id: first.building!, polygon: [a, b, last.polygon[2]!, d], width, depth, along, inward, side, at, slope, y,
    level: (x: number) => y + slope * x };
}
export type SquareFrame = ReturnType<typeof squareFrame>;

export function squareFrames(pads: readonly GeneratedPad[], settlement?: string): SquareFrame[] {
  const lots = new Map<string, GeneratedPad[]>();
  for (const pad of pads) {
    if (!isSquareStrip(pad) || (settlement && pad.settlement !== settlement)) continue;
    const group = lots.get(pad.building!) ?? [];
    group.push(pad);
    lots.set(pad.building!, group);
  }
  return [...lots.values()].map(squareFrame);
}

/** Paved ground this small is a widening in an old quarter's lanes, not a square, m². */
const CORNER_AREA = 200;
export const isCorner = ({ width, depth }: Pick<SquareFrame, "width" | "depth">): boolean => width * depth < CORNER_AREA;

interface Spot { x: number; z: number; radius: number }

/** Reserve the middle and a straight approach to it. Circle bounds also cover rotated bench corners. */
export function squareLayout(frame: SquareFrame, village: boolean, rules: readonly StreetFurnitureRule[] = []) {
  const { width, depth, at, level, along, inward } = frame;
  // A widening in a lane is one tree in its middle with a seat on either side.
  const area = width * depth, corner = isCorner(frame), small = village || area < 250;
  const count = small ? 1 : area < 500 ? 2 : 3;
  const taken: Spot[] = [];
  const free = (x: number, z: number, r: number) =>
    Math.min(x, width - x, z, depth - z) >= r + 0.15
    && (corner || Math.abs(x - width / 2) >= 6 + r || z >= depth / 2 + 5 + r)
    && taken.every(p => Math.hypot(p.x - x, p.z - z) >= r + p.radius + 0.2);
  const sides = (z: number, margin: number): WorldPoint[] => [[margin, z], [width - margin, z]];
  const trees: Array<{ x: number; z: number; at: WorldPoint; y: number }> = [];
  const back = depth - 1.6;
  const candidates: WorldPoint[] = corner ? [[width / 2, depth * 0.6]] : [...sides(depth * 0.46, 1.65), [width / 2, back], ...sides(back, 1.65), ...sides(depth - 1.1, 1.1)];
  for (const [x, z] of candidates) {
    if (trees.length === count) break;
    if (!free(x, z, PIT / 2)) continue;
    trees.push({ x, z, at: at(x, z), y: round(level(x) + PIT_LIFT) });
    taken.push({ x, z, radius: PIT / Math.SQRT2 });
  }

  const benches: WorldPoint[] = trees.flatMap(({ x, z }): WorldPoint[] => corner || z >= depth - 2
    ? [[x - 2.6, z], [x + 2.6, z]] : [[x, z + 2.6], [x, z - 2.6]]);
  const corners = [...sides(depth - 1.2, 1.2), ...sides(2.6, 1.2)];
  // The low end can be stepped. Keep the bin on the high side, behind even a six-riser flight.
  const bins = sides(2.7, 3);
  if (frame.slope > 0) bins.reverse();
  const edge: WorldPoint[] = [];
  for (let x = 1.5; x < width - 1; x += 2.5) edge.push([x, depth - 1.3]);
  for (let z = 3.5; z < depth - 1; z += 2.5) edge.push(...sides(z, 1.3));
  const props: Array<{ rule: number; center: WorldPoint; base: number; yawDeg: number }> = [];
  let seats = small ? 2 : 12;
  const family = (role: string) => ["seat", "bin", "light"].find(f => role.startsWith("prop." + f));
  const order = rules.map(({ role, placement }, rule) => ({ rule, placement, kind: family(role) }))
    .filter(r => r.placement === "square").sort((a, b) => Number(!a.kind) - Number(!b.kind));
  for (const { rule, kind } of order) {
    const { size, count = 0 } = rules[rule]!;
    const radius = Math.hypot(size[0], size[2]) / 2;
    const preferred = kind === "seat" ? benches : kind === "bin" ? bins : kind === "light" ? corners : [];
    const spots = [...preferred, ...edge];
    for (let i = 0; i < count && (kind !== "seat" || seats > 0); i++) {
      const spot = spots.find(([x, z]) => free(x, z, radius));
      if (!spot) break;
      const [x, z] = spot;
      if (kind === "seat") seats--;
      taken.push({ x, z, radius });
      const dx = width / 2 - x, dz = depth / 2 - z;
      const yawDeg = Math.atan2(dx * along[0] + dz * inward[0], dx * along[1] + dz * inward[1]) * 180 / Math.PI;
      props.push({ rule, center: at(x, z), base: round(level(x)), yawDeg });
    }
  }
  return { trees, props };
}
