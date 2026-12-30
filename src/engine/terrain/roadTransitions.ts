// Where one road surface meets another (roads plan PRI.8a). A loose surface (gravel, earth, mud, sand) runs out over
// the one it meets with a ragged, thinning edge (roadCover.ts); two hard surfaces are parted by a row of kerb stones
// laid flush. What lies on the side road's own metres is a lead: its first stretch, built as a patch of its own section.
import type { Vec3 } from "../../core/index.ts";
import type { RoadJunctionModule } from "./roadChains.ts";
import { COVER_LENGTH } from "./roadCover.ts";
import { carriagewayHeight, carriagewayMaterial, cornerStrips, grid, patch, sweepStrips, type CurvePoint, type RoadCoverField, type RoadPatch, type RoadSide, type RoadSurfaceRef } from "./roadPatches.ts";
import { add, dot, frameAt, rightOf, type SampledPath, type Vec2 } from "./roadPath.ts";

/** Depth of the row of kerb stones between two hard surfaces, metres. */
const SILL = 0.2;
/** A lead leaves at least this much of its road, metres. */
const LEAD_ROOM = 2;
const ROW_STEP = 0.5;

/** A road as its transitions read it. */
export interface TransitionRoad {
  readonly assetId: string;
  readonly module: RoadJunctionModule;
  readonly path: SampledPath;
}

/** `over` / `under`: the second road's surface runs out over the first one's, or takes the first one's on it. */
export type RoadTransition = "none" | "over" | "under" | "sill";

const surfaceOf = ({ assetId, module }: Pick<TransitionRoad, "assetId" | "module">): RoadSurfaceRef => ({ assetId, material: carriagewayMaterial(module) });
const materialId = ({ module }: Pick<TransitionRoad, "module">): string | null => module.section.materials[carriagewayMaterial(module)] ?? null;

/** What parts the surface of a road from that of the road that goes on from it. */
export function roadTransition(first: Pick<TransitionRoad, "module">, second: Pick<TransitionRoad, "module">): RoadTransition {
  if (materialId(first) === materialId(second)) return "none";
  if (second.module.section.loose) return "over";
  return first.module.section.loose ? "under" : "sill";
}

/** A road's surface at a distance along it as a plane: its middle, the way the road runs and its own metres. */
export interface SurfacePlane { readonly point: Vec2; readonly along: Vec2; readonly at: number }

export function surfacePlane(path: SampledPath, at: number): SurfacePlane {
  const { point, tangent } = frameAt(path, at);
  return { point, along: tangent, at };
}

const uvOn = ({ point, along, at }: SurfacePlane, p: Vec2): Vec2 => {
  const offset: Vec2 = [p[0] - point[0], p[1] - point[1]];
  return [dot(offset, rightOf(along)), at + dot(offset, along)];
};

/**
 * `over`'s surface over `under`'s: whole up to the line across `line.point`, gone `length` past it. `away` is the
 * way it runs out; the stones keep the metres of their own road, so its surface has no seam at the line.
 */
export function coverField(over: TransitionRoad, under: Pick<TransitionRoad, "assetId" | "module">, line: SurfacePlane, away: Vec2, length = COVER_LENGTH, uv: (p: Vec2) => Vec2 = (p) => uvOn(line, p)): RoadCoverField {
  return {
    over: surfaceOf(over), under: surfaceOf(under),
    at(p): Vec3 {
      const past = dot([p[0] - line.point[0], p[1] - line.point[1]], away);
      return [Math.max(0, Math.min(1, 1 - past / length)), ...uv(p)];
    },
  };
}

/** The kerb stones of either road, for the row between two hard surfaces. */
function sillSurface(...roads: readonly TransitionRoad[]): RoadSurfaceRef | null {
  for (const { assetId, module } of roads) {
    const kerb = module.section.pieces.find(({ kind }) => kind === "kerb");
    if (kerb) return { assetId, material: kerb.material };
  }
  return null;
}

export interface RoadLead {
  readonly patches: RoadPatch[];
  readonly length: number;
}

/**
 * The first stretch of `road` from `at` towards its far end (`end` 1: it runs back from there), where `before` ends:
 * its surface under `before`'s spill, or a row of stones first. `uv` gives the metres of `before`'s surface there.
 */
export function buildLead(road: TransitionRoad, end: 0 | 1, at: number, room: number, before: TransitionRoad, uv: (p: Vec2) => Vec2): RoadLead | null {
  const kind = roadTransition(before, road);
  if (kind !== "under" && kind !== "sill") return null;
  const sill = kind === "sill" ? sillSurface(road, before) : null;
  if (kind === "sill" && !sill) return null;
  const length = sill ? SILL : COVER_LENGTH;
  if (room < length + LEAD_ROOM) return null;
  const { assetId, module, path } = road, sign = end ? -1 : 1, half = module.section.carriagewayWidth / 2;
  const start = surfacePlane(path, at);
  const field = sill ? undefined : coverField(before, road, start, [start.along[0] * sign, start.along[1] * sign], length, uv);
  const rows = Math.max(1, Math.ceil(length / ROW_STEP));
  const ring = Array.from({ length: rows + 1 }, (_, row) => {
    const distance = at + sign * length * row / rows, { point, y, tangent } = frameAt(path, distance);
    return { distance, point, y, right: rightOf(tangent) };
  });
  const surface = sill ? { ...patch(sill.assetId, sill.material), swappedUv: true } : patch(assetId, carriagewayMaterial(module), field);
  surface.lanes = !sill;
  const patches = [surface];
  grid(surface, rows, 4, (row, column) => {
    const { point, y, right, distance } = ring[row]!, x = (column / 2 - 1) * half;
    // The stones of a sill stand side by side across the road.
    return { p: add(point, right, x), y, lift: carriagewayHeight(module, x), uv: sill ? [distance, x] : [x, distance], blend: 0 };
  }, undefined, field);
  for (const side of [-1, 1] as const) {
    const own = { asset: assetId, module, side: side as RoadSide };
    const curve = ring.map(({ point, right, y, distance }): CurvePoint =>
      ({ p: add(point, right, side * half), outward: [right[0] * side, right[1] * side], y, along: Math.abs(distance - at) }));
    sweepStrips(cornerStrips(own, own), curve, (along, d) => [side * (half + d), at + sign * along], patches, field);
  }
  return { patches, length };
}
