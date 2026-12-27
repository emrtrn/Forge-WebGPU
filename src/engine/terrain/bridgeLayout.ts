// A bridge's parts on a road's deck (PRI.10f): which model stands where, in the rules of the kit that shapes them
// (`tools/structures/bridgeKit.py`, its README). Derived from the spline whenever it is drawn, so a moved road takes
// its bridge along.
import type { Vec3 } from "../../core/index.ts";
import type { Mat4 } from "../math/affine.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";
import type { BridgePart, BridgeStyle } from "./roadStructureSet.ts";

/** Nominal length of a style's bay, metres. */
const BAY: Readonly<Record<BridgeStyle, number>> = { concrete: 10, stone: 8, timber: 4 };
/** Width of a middle strip, and how far an edge strip reaches in from the road's edge, metres. */
const MID = 2, INSET = 0.5;
/** Length of an abutment, a railing module and a railing's end, metres. */
const END = 3, RAIL = 2, TERMINAL = 0.32;
/** Piers and abutments reach this far below the road, metres. */
export const BRIDGE_FOOT = 7;
/** How far a deck reaches past the road's edge, metres: the widest kerb of the kits. */
export const BRIDGE_KERB = 0.56;
/** The middle of the railing stands this far outside the carriageway, metres. */
export const BRIDGE_RAIL = 0.26;
/** A point this near the line through its neighbours does not break a bridge in two, metres. */
const STRAIGHT = 0.02;

/** A run of bridge between two points of a road, which lies at `from` and `to`. */
export interface BridgeRun {
  readonly style: BridgeStyle;
  /** The road's mesh width: the clear width between the kerbs. */
  readonly width: number;
  readonly from: Vec3;
  readonly to: Vec3;
}

/** A part at `x` beside the road's axis and `z` along it from the middle (`BridgeFrame`); `back` is a half turn. */
export interface BridgePartPlacement {
  readonly part: BridgePart;
  readonly x: number;
  readonly z: number;
  readonly scaleX: number;
  readonly scaleZ: number;
  readonly back: boolean;
}

/** The splines' bridges of the styles in `styles`. A point set into a straight bridge (a split segment) leaves it whole. */
export function bridgeRuns(splines: readonly ForgeLandscapeSpline[], styles: Partial<Record<BridgeStyle, unknown>>): BridgeRun[] {
  return splines.flatMap(({ hidden, points, segments }) => {
    if (hidden) return [];
    const at = new Map(points.map(({ id, position }) => [id, position]));
    const runs: (BridgeRun & { end: string })[] = [];
    for (const { deck, startPointId, endPointId } of segments) {
      const from = at.get(startPointId), to = at.get(endPointId);
      if (!deck?.style || !styles[deck.style] || !from || !to) continue;
      const { style, width } = deck, last = runs.at(-1);
      const joined = last?.end === startPointId && last.style === style && last.width === width && between(last.from, from, to);
      if (joined) runs.pop();
      runs.push({ style, width, from: joined ? last.from : from, to, end: endPointId });
    }
    return runs.map(({ end: _, ...run }) => run);
  });
}

function between(a: Vec3, p: Vec3, b: Vec3): boolean {
  const along = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], length2 = along.reduce((sum, d) => sum + d * d, 0);
  const t = along.reduce((sum, d, i) => sum + d * (p[i]! - a[i]!), 0) / length2;
  return t > 0 && t < 1 && Math.hypot(...along.map((d, i) => a[i]! + d * t - p[i]!)) < STRAIGHT;
}

const nearest = (value: number): number => Math.floor(value + 0.5);

/**
 * The parts of a bridge `length` long. A road of 3.5 to 4 m takes one strip up to half as wide again as it was made,
 * since two would be squeezed further. None when there is no room for a bay between the abutments.
 */
export function bridgeLayout(style: BridgeStyle, width: number, length: number): BridgePartPlacement[] {
  const strips = Math.max(1, nearest((width - 2 * INSET) / MID)), step = (width - 2 * INSET) / strips;
  const clear = length - 2 * END;
  if (!(step > 0) || !(clear > 0)) return [];
  const bay = BAY[style], bays = Math.max(1, Math.ceil(clear / (1.25 * bay)), nearest(clear / bay)), pitch = clear / bays;
  const rails = nearest((length - 2 * TERMINAL) / RAIL), rail = (length - 2 * TERMINAL) / rails;
  const sides = [-1, 1] as const;
  const row = (kind: "Bay" | "Pier" | "End", z: number, scaleZ = 1, back = false): BridgePartPlacement[] => [
    ...Array.from({ length: strips }, (_, i): BridgePartPlacement => ({ part: `${kind}Mid`, x: (i - (strips - 1) / 2) * step, z, scaleX: step / MID, scaleZ, back })),
    ...sides.map((side): BridgePartPlacement => ({
      part: kind === "End" ? (side < 0) !== back ? "EndEdgeL" : "EndEdgeR" : `${kind}Edge`,
      x: side * width / 2, z, scaleX: 1, scaleZ, back: kind === "End" ? back : side < 0,
    })),
  ];
  return [
    ...Array.from({ length: bays }, (_, i) => {
      const z = i * pitch - clear / 2;
      return [...row("Bay", z + pitch / 2, pitch / bay), ...(i ? row("Pier", z) : [])];
    }).flat(),
    ...sides.flatMap((side): BridgePartPlacement[] => {
      const x = side * width / 2, back = side < 0;
      return [
        ...row("End", side * length / 2, 1, side > 0),
        ...Array.from({ length: rails }, (_, i): BridgePartPlacement => ({ part: "Rail", x, z: (i - (rails - 1) / 2) * rail, scaleX: 1, scaleZ: rail / RAIL, back })),
        ...sides.map((end): BridgePartPlacement => ({ part: "RailEnd", x, z: end * length / 2 - (end + side) * TERMINAL / 2, scaleX: 1, scaleZ: 1, back })),
      ];
    }),
  ];
}

/** The road's frame on a bridge: +Z along it, +Y up, +X their cross, as in a road module. */
export interface BridgeFrame {
  readonly centre: Vec3;
  /** Horizontal direction of travel. */
  readonly direction: readonly [number, number];
  readonly length: number;
  /** Rise per metre along the road; the parts are sheared with it, so piers stay plumb. */
  readonly slope: number;
}

export function bridgeFrame({ from, to }: BridgeRun): BridgeFrame {
  const [dx, dz] = [to[0] - from[0], to[2] - from[2]], length = Math.hypot(dx, dz);
  return {
    centre: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
    direction: length ? [dx / length, dz / length] : [0, 1], length, slope: length ? (to[1] - from[1]) / length : 0,
  };
}

/** Where a part's model stands, in the spline's own space. */
export function bridgePartMatrix({ centre, direction: [dx, dz], slope }: BridgeFrame, { x, z, scaleX, scaleZ, back }: BridgePartPlacement): Mat4 {
  const turn = back ? -1 : 1, sx = turn * scaleX, sz = turn * scaleZ;
  return [
    dz * sx, 0, -dx * sx, 0,
    0, 1, 0, 0,
    dx * sz, slope * sz, dz * sz, 0,
    centre[0] + dz * x + dx * z, centre[1] + slope * z, centre[2] - dx * x + dz * z, 1,
  ];
}
