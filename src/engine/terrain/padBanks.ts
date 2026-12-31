/**
 * Soft banks round levelled ground (settlement plan PSL.12): how far the ground may rise above or fall below a pad's
 * level at a distance from its edge. The ground stays as it is wherever it already lies between the two, so a small
 * difference is taken up in a few metres and a large one runs on until it meets the hillside; no width is chosen.
 *
 * A bank starts level, eases into a grade a person can walk and mow, and steepens far out so that it still meets a
 * hillside almost as steep. The foot and the crown are rounded and the grade drifts a little from place to place.
 * Where two pads leave no room between them their levels meet in one ramp. Pure and deterministic; world metres.
 */
import { edgeDistance, insidePolygon, type TerrainPad } from "./terrainPads.ts";

export interface PadBank {
  /** Metres past the pad's front edge (its first two corners) to the road, whose other side is not the pad's. */
  readonly front?: number;
}

export type BankedPad = TerrainPad & { readonly bank: PadBank };

/** A bank ends within this distance, metres. */
export const BANK_REACH = 36;
/** From here on it gives way to the ground, for a mountainside it would never meet. */
const FADE_FROM = 24;
/** Rise per metre: about 22 degrees. */
export const BANK_GRADE = 0.4;
/** Level ground round the pad, and the length over which the bank eases in, metres. */
const APRON = 2, EASE = 3;
/** From here on the bank steepens by `STEEPER` of its grade, eased over `STEEPER_EASE`, metres. */
const STEEPER_FROM = 14, STEEPER = 0.5, STEEPER_EASE = 6;
/** Rounding where the bank meets the ground, metres of height. */
const CROWN = 0.8;
/** Share the grade drifts by, and the length of that drift, metres. */
const DRIFT = 0.15, DRIFT_LENGTH = 23;
/** Past a pad's own road the bank opens this fast, so it is gone within the road. */
const ACROSS_ROAD = 3;

/** 0 up to 0, a parabola over `ease`, then a line of slope 1. */
const eased = (x: number, ease: number): number => (x <= 0 ? 0 : x < ease ? (x * x) / (2 * ease) : x - ease / 2);

/** Two crossing waves: smooth and the same in every tile, -1..1. */
const drift = (x: number, z: number): number =>
  Math.sin((x + 0.37 * z) * (2 * Math.PI / DRIFT_LENGTH)) * Math.sin((z - 0.29 * x) * (2 * Math.PI / (DRIFT_LENGTH * 1.31)));

/** How far the ground may stand off the pad's level, `distance` metres from its edge. */
export function bankRise(distance: number, grade = BANK_GRADE): number {
  return grade * (eased(distance - APRON, EASE) + STEEPER * eased(distance - STEEPER_FROM, STEEPER_EASE));
}

function softMin(a: number, b: number, k: number): number {
  const h = k > 0 ? Math.max(k - Math.abs(a - b), 0) / k : 0;
  return Math.min(a, b) - (h * h * k) / 4;
}

/** The ground at (x, z) once these pads have their banks; `ground` where none reaches. */
export function bankLevels(pads: readonly BankedPad[]): (x: number, z: number, ground: number) => number {
  const indexed = pads.map((pad) => {
    const xs = pad.polygon.map(([x]) => x), zs = pad.polygon.map(([, z]) => z);
    const [a, b] = [pad.polygon[0]!, pad.polygon[1]!], span = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const along = [(b[0] - a[0]) / span, (b[1] - a[1]) / span] as const;
    let out: readonly [number, number] = [along[1], -along[0]];
    const back = pad.polygon[2]!;
    if ((back[0] - a[0]) * out[0] + (back[1] - a[1]) * out[1] > 0) out = [-out[0], -out[1]];
    return { pad, a, out, along, span, minX: Math.min(...xs) - BANK_REACH, maxX: Math.max(...xs) + BANK_REACH, minZ: Math.min(...zs) - BANK_REACH, maxZ: Math.max(...zs) + BANK_REACH };
  });
  return (x, z, ground) => {
    const grade = BANK_GRADE * (1 + DRIFT * drift(x, z));
    let low = -Infinity, high = Infinity, sum = 0, total = 0, nearest = BANK_REACH;
    for (const { pad, a, out, along, span, minX, maxX, minZ, maxZ } of indexed) {
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue;
      if (insidePolygon(x, z, pad.polygon)) return pad.height;
      const distance = edgeDistance(x, z, pad.polygon);
      if (distance >= BANK_REACH) continue;
      const dx = x - a[0], dz = z - a[1];
      // To the side the road may bend away: the limit opens out from the pad's corners.
      const side = dx * along[0] + dz * along[1], aside = Math.max(0, -side, side - span);
      const past = pad.bank.front === undefined ? 0 : Math.max(0, dx * out[0] + dz * out[1] - pad.bank.front - aside);
      const rise = bankRise(distance, grade) + ACROSS_ROAD * past;
      nearest = Math.min(nearest, distance);
      low = Math.max(low, pad.height - rise);
      high = Math.min(high, pad.height + rise);
      const share = 1 / Math.max(distance * distance, 1e-6);
      sum += share * pad.height;
      total += share;
    }
    if (total === 0) return ground;
    // Two pads too close for their banks: one ramp between their levels.
    if (low >= high) return Math.max(high, Math.min(low, sum / total));
    const k = Math.min(CROWN, (high - low) / 2);
    const bank = -softMin(-softMin(ground, high, k), -low, k);
    if (bank === ground || nearest <= FADE_FROM) return bank;
    const t = (nearest - FADE_FROM) / (BANK_REACH - FADE_FROM);
    return bank + (ground - bank) * t * t * (3 - 2 * t);
  };
}
