import type { Vec3 } from "../../core/schema/fields.ts";
import type { TerrainSpline, WorldTerrainSpline } from "../terrain/terrainTypes.ts";
import { BRIDGE_KERB } from "../terrain/bridgeLayout.ts";
import { DECK_EXTRA_WIDTH } from "../worldbuilder/bridges.ts";
import { foliageObstacleQuery } from "./foliageObstacles.ts";

type Visit = (a: Vec3, b: Vec3, strips: [number, number][]) => void;

// A bridge says so itself (`deck`); in an older level it is the chord World
// Builder left unlevelled and unmeshed. Its two endpoints include both
// approaches, even before the deck actor streams in.
const isSpan = ({ id }: TerrainSpline, { deck, deform }: TerrainSpline["segments"][number]) =>
  !!deck || (deform?.enabled === false && id.startsWith("wb-road-"));

export function hasBridgeSpan(spline: TerrainSpline): boolean {
  return spline.segments.some(s => isSpan(spline, s));
}

export function forEachBridgeSpan(spline: WorldTerrainSpline, visit: Visit): void {
  if (!hasBridgeSpan(spline)) return;
  const points = new Map(spline.points.map(p => [p.id, p]));
  for (const segment of spline.segments) {
    if (!isSpan(spline, segment)) continue;
    const a = points.get(segment.startPointId), b = points.get(segment.endPointId);
    if (!a || !b) continue;
    const half = (segment.deck?.width ?? Math.max(a.width, b.width) + DECK_EXTRA_WIDTH) / 2 + (segment.deck?.style ? BRIDGE_KERB : 0);
    visit(a.position, b.position, [[-half, half]]);
  }
}

/** Swept footprints against the actual mesh strips and bridge chords. Only a
 * river placement pays for the index. A lake or a land rule keeps its original
 * point test, including the strip between two wheel tracks. */
export function riverCrossings(splines: readonly WorldTerrainSpline[],
  forEachClearPiece: (spline: WorldTerrainSpline, visit: Visit) => void) {
  if (!splines.length) return undefined;
  let query: ReturnType<typeof foliageObstacleQuery> | undefined;
  return (x: number, z: number, radius: number) => {
    if (!query) {
      const out: number[] = [];
      const add: Visit = (a, b, strips) => {
        const dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz);
        if (!(length > 0)) return;
        const ux = dx / length, uz = dz / length;
        for (const [from, to] of strips) {
          const mid = (from + to) / 2;
          // The module's +X is cross(up, tangent).
          out.push(a[0] + dx / 2 + mid * uz, a[2] + dz / 2 - mid * ux, ux, uz, length / 2, (to - from) / 2, 0);
        }
      };
      for (const spline of splines) {
        forEachClearPiece(spline, add);
        forEachBridgeSpan(spline, add);
      }
      query = foliageObstacleQuery(Float32Array.from(out));
    }
    return query(x, z, radius);
  };
}
