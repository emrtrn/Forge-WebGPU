/**
 * The passes a river takes through the boundary ridge (`edgeRim.ts`): where it comes into the map and where it
 * leaves. Each bends on its way through, so nobody looks out along it, and its floor falls with the water.
 */
import type { WorldPoint } from "./normalize.ts";
import { briefToWorld, briefWorldBounds, type BriefRimGate, type WorldBrief } from "./worldBrief.ts";
import { worldToMetric } from "./metricFrame.ts";

type Height = (x: number, z: number) => number;

/** Where a pass lies. */
export interface GatePlace {
  /** On the west or east side: the ridge runs north to south there. */
  vertical: boolean;
  /** Where its inner end lies along that side, and how far the outer end stands from it, world metres. */
  along: number;
  bend: number;
  /** The map edge it opens. */
  edge: number;
  /** From the edge to the ridge's inner line, signed. */
  inward: number;
}

export interface Gate extends GatePlace {
  /** Floor at the inner end, and how far it has fallen at the edge: negative where the river comes in. */
  start: number;
  drop: number;
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** Share of its bend a pass has taken at `t`: it turns before the crest and leaves the final reach pointed outward. */
export function gateTurn(t: number): number {
  const s = clamp((t - .13) / .58);
  return s * s * (3 - 2 * s);
}

/** The pass's centre at `t`: 0 at the ridge's inner line, 1 at the map edge; below 0 straight on into the map. */
export function gatePoint({ vertical, along, bend, edge, inward }: GatePlace, t: number): WorldPoint {
  const a = along + bend * gateTurn(t), b = edge + inward * (1 - t);
  return vertical ? [b, a] : [a, b];
}

/** A pass on the ground under the ridge: its floor follows that ground's own fall, as far as a river's grade allows. */
export function openGate(place: GatePlace, ground: Height, inlet: boolean): Gate {
  const width = Math.abs(place.inward), start = ground(...gatePoint(place, 0)), end = ground(...gatePoint(place, 1));
  const fall = Math.max(width * .018, Math.min(width * .16, inlet ? end - start : start - end));
  return { ...place, start, drop: inlet ? -fall : fall };
}

/** Lowest floor its ground would allow without digging, metres: a low saddle needs little of it. */
export function gateScore(gate: Gate, ground: Height): number {
  let score = gate.start;
  for (let i = 1; i <= 6; i += 1) score = Math.max(score, ground(...gatePoint(gate, i / 6)) + gate.drop * i / 6);
  return score;
}

/** Every place a pass can open: on the west (then east) side if `vertical`, otherwise the north (then south) one. */
export function gatePlaces({ min, max }: ReturnType<typeof briefWorldBounds>, width: number, vertical: boolean, far: boolean): GatePlace[] {
  const cross = vertical ? 0 : 1, axis = vertical ? 1 : 0;
  const places: GatePlace[] = [];
  for (let along = min[axis] + 1.5 * width; along <= max[axis] - 1.5 * width; along += 32) {
    for (const bend of [-.38 * width, .38 * width]) {
      places.push({ vertical, along, bend, edge: (far ? max : min)[cross], inward: far ? -width : width });
    }
  }
  return places;
}

/** How a brief writes a pass down. `at` and `bend` are metres east on the north and south sides, north on the others. */
export function briefGate(brief: WorldBrief, { vertical, along, bend, edge, inward }: GatePlace, inlet: boolean): BriefRimGate {
  const side = vertical ? (inward > 0 ? "west" : "east") : inward > 0 ? "north" : "south";
  const at = worldToMetric(vertical ? [edge, along] : [along, edge], brief.frame)[vertical ? 1 : 0];
  const metres = (value: number): number => Math.round(value * 10) / 10;
  return { side, at: metres(at), bend: metres(vertical ? -bend : bend), ...(inlet ? { inlet: true as const } : {}) };
}

/** The passes a brief names, on the ground under its ridge. */
export function briefGates(brief: WorldBrief, gates: readonly BriefRimGate[], width: number, ground: Height): Gate[] {
  const { min, max } = briefWorldBounds(brief);
  return gates.map(({ side, at, bend, inlet }) => {
    const vertical = side === "west" || side === "east", far = side === "east" || side === "south";
    const point = briefToWorld(brief, vertical ? [brief.frame.east, at] : [at, brief.frame.north]);
    return openGate({
      vertical, along: point[vertical ? 1 : 0], bend: vertical ? -bend : bend,
      edge: (far ? max : min)[vertical ? 0 : 1], inward: far ? -width : width,
    }, ground, inlet === true);
  });
}
