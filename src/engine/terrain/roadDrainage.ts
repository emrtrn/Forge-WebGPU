import type { RoadSection } from "../procgen/road/roadSection.ts";
import type { SnowMouth } from "./snowTurns.ts";

/** Distances from the centre in metres, and how much water the foot retains (0..1). */
export interface RoadDrainSide {
  readonly inner: number;
  readonly low: number;
  readonly kerb: number;
  readonly walk: number;
  readonly foot: number;
}

export type RoadDrainage = readonly [RoadDrainSide, RoadDrainSide];

// Generated sections retain the exact gap in their pieces, while tracks include edge clearance.
export const roadGap = (s: RoadSection) => 2 * (s.pieces.find(p => p.kind === "carriageway" && p.side === 1)?.points[0]?.x ?? 0);

/** A road without a raised kerb sheds part of its water onto the verge. */
const OPEN_FOOT = .97;

export function roadDrainage(section: RoadSection): RoadDrainage | null {
  if (section.loose || section.relief || section.soil || roadGap(section) > 0) return null;
  const edge = section.carriagewayWidth / 2;
  const carriageway = section.pieces.find(p => p.kind === "carriageway")!;
  const side = (sign: -1 | 1): RoadDrainSide => {
    // Pieces and their points run left to right. Read each side from the centre out.
    const pieces = section.pieces.filter(p => p.side === sign);
    if (sign < 0) pieces.reverse();
    const outer = sign < 0 ? 0 : -1;
    let low = edge, height = carriageway.points.at(outer)!.y;
    let kerb = 0, walk = 0, foot = OPEN_FOOT;
    for (const { kind, points } of pieces) {
      const { x, y } = points.at(outer)!;
      if ((kind === "gutter" || kind === "shoulder") && !kerb && !walk) {
        low = Math.abs(x);
        height = y;
      } else if (kind === "kerb") {
        kerb = Math.abs(x);
        foot = y > height + .03 ? 1 : OPEN_FOOT;
      } else if (kind === "sidewalk") {
        walk = Math.abs(x);
        if (!kerb) foot = y > height + .03 ? 1 : OPEN_FOOT;
      }
    }
    return { inner: Math.max(0, Math.min(edge, low - .3)), low, kerb: kerb || low, walk, foot };
  };
  return [side(-1), side(1)];
}

/** Metres over which a road's own water gives way to a mouth's, and the reach of one mouth. */
const MOUTH_FADE = 1.5, PORT_FADE = 3;
export const MOUTH_REACH = 48;

/**
 * How much of a framed road vertex takes the water of an unframed mouth (0..1). An open side has no kerb to hold a
 * gutter: the road's own water fades out before the kerb turns away, and over the side road's first metres.
 */
export function mouthWater(mouths: readonly SnowMouth[], [x, z]: readonly [number, number],
  { across, along, half }: { across: number; along: number; half: number }): number {
  let share = 0;
  for (const { at, bank, from, to, through, approach } of mouths) {
    if (Math.abs(x - at[0]) > MOUTH_REACH || Math.abs(z - at[2]) > MOUTH_REACH) continue;
    const inside = Math.min(along - from, to - along);
    if (through.profile.half === half && across * bank > 0 && inside > -MOUTH_FADE) {
      share = Math.max(share, Math.min(1, 1 + inside / MOUTH_FADE) * Math.min(1, Math.abs(across) / half));
    }
    const { point, tangent } = approach.frames[0]!;
    const d = ((x - point[0]) * tangent[0] + (z - point[1]) * tangent[1]) * approach.sign;
    if (approach.profile.half === half && d > -.01 && d < PORT_FADE && Math.abs((along - approach.along) * approach.sign - d) < .3) {
      share = Math.max(share, 1 - d / PORT_FADE);
    }
  }
  return Math.max(0, Math.min(1, share));
}
