import { createStream } from "../random.ts";
import type { Vec3 } from "../vector.ts";

export type StrataShape = "cliff" | "outcrop";

const clamp = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function normalizeStrata(shape: StrataShape, input: Readonly<Record<string, unknown>>) {
  const raw = input.strata && typeof input.strata === "object" ? input.strata as Record<string, unknown> : {};
  const dims = shape === "cliff" ? [8, 9, 5] as const : [7, 4, 4] as const;
  const supplied = Array.isArray(input.size) ? input.size : [];
  const size = dims.map((value, i) => clamp(supplied[i], value, 1, 1000)) as Vec3;
  const bedMin = clamp(raw.bedMin, 0.9, 0.3, 1000);
  const jointMin = clamp(raw.jointMin, 1, 1, 2.4);
  return {
    seed: clamp(input.seed, 1, -2147483648, 4294967295) >>> 0,
    size, lods: Math.floor(Array.isArray(input.lods) ? clamp(input.lods.length, 3, 1, 3) : clamp(input.lods, 3, 1, 3)),
    strata: {
      seed: clamp(raw.seed, 1, 0, 4294967295) >>> 0,
      bedMin, bedMax: Math.max(bedMin, clamp(raw.bedMax, 2, 0.3, 1000)),
      relief: clamp(raw.relief, 0.06, 0, 0.06),
      jointMin, jointMax: Math.max(jointMin, clamp(raw.jointMax, 2.4, 1, 2.4)),
      jointDepth: clamp(raw.jointDepth, 0.9, 0, 0.9),
      notch: clamp(raw.notch, 0.5, 0, 1),
      end: raw.end === "left" || raw.end === "right" ? raw.end : "none" as const,
    },
  };
}

export type StrataParams = ReturnType<typeof normalizeStrata>;

export interface Bed {
  readonly top: number;
  readonly bottom: number;
  readonly setback: number;
}

function strataBeds(height: number, strata: StrataParams["strata"]): Bed[] {
  const { seed, bedMin, bedMax, relief } = strata;
  const random = createStream(seed, "strata/beds");
  const beds: Bed[] = [];
  const fewest = Math.ceil(height / bedMax), most = Math.floor(height / bedMin);
  const count = Math.min(4000, Math.max(1, fewest, Math.min(most, Math.round(height / (bedMin + (bedMax - bedMin) * 0.72)))));
  let top = 0;
  for (let i = 0; i < count; i++) {
    const remaining = count - i - 1, available = top + height;
    const min = Math.max(bedMin, available - remaining * bedMax);
    const max = Math.min(bedMax, available - remaining * bedMin);
    const thickness = min <= max ? random.range(min, max) : available / (remaining + 1);
    const bottom = remaining === 0 ? -height : top - thickness;
    const setback = random.range(-relief, relief);
    beds.push({ top, bottom, setback });
    top = bottom;
  }
  return beds;
}

export interface Tier {
  readonly beds: readonly Bed[];
  readonly top: number;
  readonly bottom: number;
  readonly front: number;
  readonly wear: number;
}

export function strataTiers(shape: StrataShape, { seed, size: [, height, depth], strata }: StrataParams): Tier[] {
  const outcrop = shape === "outcrop";
  const layoutSeed = outcrop ? seed : strata.seed;
  const random = createStream(layoutSeed, "strata/tiers");
  const beds = strataBeds(height, { ...strata, seed: layoutSeed });
  const thin = (strata.bedMin + strata.bedMax) / 2 < 0.85;
  const targets = outcrop ? random.fork("count").next() < 0.55 ? [] : [1.15]
    : !thin ? [1.3, 2.9] : random.next() < 0.35 ? [0.8, 1.8, 3.25] : [0.7, 1.6, 2.6, 4];
  const scale = Math.min(1, height / (outcrop ? 4 : 7));
  const starts = [0];
  for (const target of targets) {
    const wanted = -(target + random.range(-0.13, 0.13)) * scale;
    const start = starts.at(-1)!;
    const next = beds.findIndex((bed, i) => i > start && bed.top >= -height * 0.85 &&
      (beds[i + 1] === undefined || Math.abs(bed.top - wanted) <= Math.abs(beds[i + 1]!.top - wanted)));
    if (next >= 0 && Math.abs(beds[next]!.top - wanted) <= Math.max(0.4, strata.bedMax * 0.55)) starts.push(next);
  }
  const weights = starts.slice(1).map(() => random.range(0.08, 0.7));
  const sum = weights.reduce((total, weight) => total + weight, 0);
  const min = Math.min(outcrop ? 0.4 : 0.15, depth * 0.46 / starts.length);
  const wanted = outcrop ? min * weights.length + sum : weights.length ? random.range(1.06, 1.14) : 0;
  const span = Math.min(depth * 0.46, wanted);
  const ledges = weights.map(weight => min + (span - min * weights.length) * weight / sum);
  let front = -span;
  return starts.map((start, i) => {
    const group = beds.slice(start, starts[i + 1]);
    const tier = { beds: group, top: group[0]!.top, bottom: group.at(-1)!.bottom, front, wear: random.next() };
    front += ledges[i] ?? 0;
    return tier;
  });
}
