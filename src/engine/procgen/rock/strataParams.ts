import { createStream } from "../random.ts";
import type { Vec3 } from "../vector.ts";

const STRATA_SHAPES = {
  cliff: {
    size: [8, 9, 5], closed: false, cornerWidth: [0.68, 1.18], cornerLimit: 0.38, endDepth: [2.16, 0.02, 0.34], bluntEnd: 2,
    pairs: 3, backWear: 0, tierHeight: 7, tread: 0.15, span: [1.06, 1.14],
    triangles: [2600, 900, 300], collision: 260,
  },
  outcrop: {
    size: [7, 4, 4], closed: true, cornerWidth: [0.68, 1.18], cornerLimit: 0.38, endDepth: [1.58, 0.02, 0.34], bluntEnd: 1.4,
    pairs: 4, backWear: 0.7, tierHeight: 4, tread: 0.4, span: null,
    triangles: [2000, 900, 300], collision: 260,
  },
  ledge: {
    size: [6, 2.5, 3.2], closed: true, cornerWidth: [0.85, 1.3], cornerLimit: 0.44, endDepth: [1.40, 0, 0.28], bluntEnd: 1,
    pairs: 2, backWear: 0.47, tread: 0.4, span: [0.65, 0.9],
    triangles: [1400, 600, 220], collision: 160,
  },
  shelf: {
    size: [12, 3, 8], closed: true,
    triangles: [2600, 1000, 400], collision: 320,
  },
} as const;

export type StrataShape = keyof typeof STRATA_SHAPES;
export const SHELF_PLATFORM_DROP = 0.36;
export const strataShape = <Shape extends StrataShape>(shape: Shape) => STRATA_SHAPES[shape];
export function isStrataShape(shape: unknown): shape is StrataShape {
  return typeof shape === "string" && Object.hasOwn(STRATA_SHAPES, shape);
}

const clamp = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function normalizeStrata(shape: StrataShape, input: Readonly<Record<string, unknown>>) {
  const raw = input.strata && typeof input.strata === "object" ? input.strata as Record<string, unknown> : {};
  const dims = strataShape(shape).size;
  const supplied = Array.isArray(input.size) ? input.size : [];
  const size = dims.map((value, i) => clamp(supplied[i], value, 1, 1000)) as Vec3;
  const leastBed = shape === "shelf" ? 0.28 : 0.3;
  const bedMin = clamp(raw.bedMin, 0.9, leastBed, 1000);
  const jointMin = clamp(raw.jointMin, 1, 1, 2.4);
  return {
    seed: clamp(input.seed, 1, -2147483648, 4294967295) >>> 0,
    size, lods: Math.floor(Array.isArray(input.lods) ? clamp(input.lods.length, 3, 1, 3) : clamp(input.lods, 3, 1, 3)),
    strata: {
      seed: clamp(raw.seed, 1, 0, 4294967295) >>> 0,
      bedMin, bedMax: Math.max(bedMin, clamp(raw.bedMax, 2, leastBed, 1000)),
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

function ledgeTiers(seed: number, height: number, depth: number, strata: StrataParams["strata"]): Tier[] {
  const random = createStream(seed, "strata/tiers");
  const bound = (value: number) => clamp(value, 0.6, 0.6, 1);
  const bedMin = bound(strata.bedMin), bedMax = bound(strata.bedMax);
  const thickness = () => random.range(bedMin, bedMax);
  const span = strataShape("ledge").span;
  const fronts = [0, ...(seed % 2 === 0 && height > 1.15 ? [Math.min(depth * 0.29, random.range(span[0], span[1]))] : [])];
  const scale = Math.min(1, height / 2);
  let top = 0;
  return fronts.map((front, i) => {
    const layerBase = top - thickness() * scale;
    const last = i === fronts.length - 1;
    const bottom = last ? -height : layerBase;
    const beds = i === 0 && last
      ? [{ top, bottom: layerBase, setback: 0.025 }, { top: layerBase, bottom, setback: -0.105 }]
      : [{ top, bottom, setback: 0 }];
    const tier = { top, bottom, beds, front, wear: random.next() };
    top = bottom;
    return tier;
  });
}

export function strataTiers(shape: StrataShape, { seed, size: [, height, depth], strata }: StrataParams): Tier[] {
  if (shape === "ledge") return ledgeTiers(seed, height, depth, strata);
  if (shape === "shelf") {
    const main = -SHELF_PLATFORM_DROP;
    const apron = main - clamp((strata.bedMin + strata.bedMax) / 2, 0.29, 0.28, 0.30);
    const levels = [0, main, apron, -height];
    return levels.slice(0, -1).map((top, i) => {
      const bottom = levels[i + 1]!;
      return { top, bottom, beds: [{ top, bottom, setback: 0 }], front: 0, wear: 0 };
    });
  }
  const config = strataShape(shape);
  const outcrop = config.closed;
  const layoutSeed = outcrop ? seed : strata.seed;
  const random = createStream(layoutSeed, "strata/tiers");
  const beds = strataBeds(height, { ...strata, seed: layoutSeed });
  const thin = (strata.bedMin + strata.bedMax) / 2 < 0.85;
  const targets = outcrop ? random.fork("count").next() < 0.55 ? [] : [1.15]
    : !thin ? [1.3, 2.9] : random.next() < 0.35 ? [0.8, 1.8, 3.25] : [0.7, 1.6, 2.6, 4];
  const scale = Math.min(1, height / config.tierHeight);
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
  const min = Math.min(config.tread, depth * 0.46 / starts.length);
  const wanted = config.span ? weights.length ? random.range(config.span[0], config.span[1]) : 0 : min * weights.length + sum;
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
