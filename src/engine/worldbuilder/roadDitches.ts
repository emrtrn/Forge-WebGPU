/**
 * Which stretches of the generated roads get their recipe's ditch (roads plan PRI.7f): where the land rises from the
 * road on that side, clear of other roads, settlements, water and whatever else asks for its ground. The result is
 * spline data (`deform.ditches`), so the road's deform digs the same ditch again in the editor. Pure, deterministic.
 */
import type { RoadDitch } from "../terrain/landscape.ts";
import type { TerrainSpline } from "../terrain/terrainTypes.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { streetLines, waterSources, type MaskInput } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { profileRoadSpecs } from "./regionProfile.ts";

/** The ground stands at least this far above the road past the ditch, and not below it inside, metres. */
const RISE = 0.5;
/** Ditches shorter than this are not dug, and each end runs out over one segment, metres. */
const MIN_LENGTH = 30;
/** Clear ground between a ditch and another road, a settlement's lots or water, metres. */
const CLEARANCE = 4;
const SAMPLE_STEP = 3;

export interface DitchRequest extends MaskInput {
  /** The ground before any road is baked into it. */
  natural: (x: number, z: number) => number | null;
}

/** The splines with their ditches; those without one are returned as they are. */
export function withRoadDitches(input: DitchRequest, splines: readonly TerrainSpline[]): TerrainSpline[] {
  const byMesh = new Map((input.profile ? profileRoadSpecs(input.profile) : []).flatMap(([, { meshAsset, ditch }]) => (meshAsset && ditch ? [[meshAsset, ditch] as const] : [])));
  if (byMesh.size === 0) return [...splines];
  const { lines } = streetLines(input);
  const boxed = (id: string, source: DistanceSource & { kind: "polyline" | "polygon" }) => {
    const points = source.kind === "polygon" ? source.polygon : source.points;
    const room = CLEARANCE + (source.kind === "polyline" ? Math.max(0, ...source.radii ?? []) : 0);
    const [xs, zs] = [points.map(([x]) => x), points.map(([, z]) => z)];
    return { id, source, minX: Math.min(...xs) - room, maxX: Math.max(...xs) + room, minZ: Math.min(...zs) - room, maxZ: Math.max(...zs) + room };
  };
  const { generated, protectedRegions } = input.recipe;
  const taken = [
    ...lines.map((line) => boxed(line.id, { kind: "polyline", points: line.points, radii: line.halfWidths })),
    ...waterSources(input).sources.flatMap((source) => (source.kind === "point" ? [] : [boxed("", source)])),
    ...[...generated.parcels, ...generated.pads].map(({ polygon }) => boxed("", { kind: "polygon", polygon })),
    ...protectedRegions.map(({ min, max }) => boxed("", { kind: "polygon", polygon: [min, [max[0], min[1]], max, [min[0], max[1]]] })),
  ];
  const free = ([x, z]: WorldPoint, own: string): boolean => !taken.some(({ id, source, minX, maxX, minZ, maxZ }) =>
    id !== own && x >= minX && x <= maxX && z >= minZ && z <= maxZ && sourceDistance(x, z, source) < CLEARANCE);

  return splines.map((spline) => {
    if (spline.coordinateSpace !== "world" || !input.recipe.generatedBy.splines[spline.id]) return spline;
    const points = new Map(spline.points.map((point) => [point.id, point]));
    const legs = spline.segments.map((segment) => {
      const a = points.get(segment.startPointId)!, b = points.get(segment.endPointId)!;
      const [dx, dz] = [b.position[0] - a.position[0], b.position[2] - a.position[2]], length = Math.hypot(dx, dz);
      return { segment, a, b, length, across: [dz / (length || 1), -dx / (length || 1)] as WorldPoint, ditch: segment.mesh?.enabled && !segment.deck ? byMesh.get(segment.mesh.assetId) : undefined };
    });
    const ditches = new Map<number, RoadDitch[]>();
    for (const side of [1, -1] as const) {
      const fits = legs.map(({ segment, a, b, length, across, ditch }) => {
        if (!ditch || length === 0 || segment.structures?.some(s => s.kind === "wall" && s.side === side)) return false;
        const steps = Math.max(1, Math.ceil(length / SAMPLE_STEP));
        return Array.from({ length: steps + 1 }, (_, i) => i / steps).every((t) => {
          const level = a.position[1] + (b.position[1] - a.position[1]) * t, half = (a.width + (b.width - a.width) * t) / 2;
          const beside = (out: number): WorldPoint => [0, 1].map((axis) => a.position[2 * axis]! + (b.position[2 * axis]! - a.position[2 * axis]!) * t + across[axis]! * side * out) as WorldPoint;
          const [middle, far] = [beside(half + ditch.width / 2), beside(half + ditch.width)];
          const [inner, outer] = [input.natural(...middle), input.natural(...far)];
          return inner !== null && outer !== null && inner >= level && outer >= level + RISE && free(middle, spline.id) && free(far, spline.id);
        });
      });
      for (let from = 0; from < legs.length; from += 1) {
        if (!fits[from]) continue;
        let to = from;
        while (fits[to + 1] && legs[to + 1]!.segment.startPointId === legs[to]!.segment.endPointId && legs[to + 1]!.ditch === legs[from]!.ditch) to += 1;
        const total = legs.slice(from, to + 1).reduce((sum, { length }) => sum + length, 0);
        if (to - from >= 2 && total >= MIN_LENGTH) for (let i = from; i <= to; i += 1) {
          const { width, depth } = legs[i]!.ditch!, ends = [i === from ? 0 : 1, i === to ? 0 : 1] as const;
          ditches.set(i, [...ditches.get(i) ?? [], { side, width: [width * ends[0], width * ends[1]], depth: [depth * ends[0], depth * ends[1]] }]);
        }
        from = to;
      }
    }
    if (ditches.size === 0) return spline;
    return { ...spline, segments: spline.segments.map((segment, i) => (ditches.has(i) && segment.deform ? { ...segment, deform: { ...segment.deform, ditches: ditches.get(i)! } } : segment)) };
  });
}
