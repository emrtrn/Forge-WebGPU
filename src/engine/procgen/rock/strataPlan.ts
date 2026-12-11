import { createStream } from "../random.ts";
import { strataShape, type StrataParams, type StrataShape, type Tier } from "./strataParams.ts";

interface Station {
  readonly x: number;
  readonly back: number;
  readonly backX: number;
  readonly fronts: readonly number[];
  readonly tilts: readonly number[];
  readonly detail: number;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
export const mm = (value: number): number => Math.round(value * 1000) / 1000 || 0;

function ledgeFronts(x: number, half: number, seed: number, saw: number[], notch: number, tiers: readonly Tier[]): number[] {
  const u = x / half;
  const variant = (seed - 1) & 3;
  const bias = [-2.15, 2.15, -0.18, 0.14][variant]!;
  const crown = variant === 3 ? -0.8 * u * u : -0.94 * Math.abs(u) + bias * u * (1 - Math.abs(u));
  const nose = crown + saw[0]! * 0.31 * Math.min(1, Math.abs(u) * 5) - notch;
  return tiers.map(({ front }, i) => i === 0 ? nose : nose + clamp(front + saw[i]! * 0.17 -
    Math.max(0, u * (variant === 1 ? -1 : 1)) * 1.25, 0.04, 0.9));
}

type Edge = readonly (readonly [x: number, z: number])[];

// In the 12 × 8 m shelf frame. The remnant's nulls land on the rear strip;
// the apron widths pinch to zero at a joint so the two walls meet flush.
const SHELF_EDGES = [
  {
    main: [[-6, -2.16], [-4.45, -1.23], [-2.26, -1.68], [-1.89, -2.02], [0.82, -0.92], [2.63, -1.43],
      [3.02, -0.92], [5.07, -0.41], [6, 0.30]],
    remnant: [[-6, -5.75], [-4.45, -4.1], [-2.26, -5.10], [-0.33, -3.56], [0.10, null]],
    apron: [[-2.26, 0], [-1.89, 1.68], [0.82, 0.78], [2.63, 1.59], [3.02, 1.14], [3.51, 0]],
  },
  {
    main: [[-6, 0.32], [-4.58, -0.36], [-2.23, -1.31], [-1.91, -0.98], [0.41, -1.36], [2.31, -1.06],
      [2.68, -1.55], [4.85, -1.96], [6, -2.17]],
    remnant: [[-0.62, null], [-0.16, -5.53], [1.37, -4.13], [3.59, -3.13], [4.0, -3.97], [6, -4.89]],
    apron: [[-5.43, 0], [-5.08, 0.53], [-2.23, 1.46], [-1.91, 0.99], [0.41, 1.52], [0.93, 0]],
  },
  {
    main: [[-6, -2.19], [-4.11, -0.67], [-1.57, -0.30], [0.47, -0.66], [0.81, -1.82], [3.24, -1.24],
      [4.98, -0.25], [6, 0.24]],
    remnant: [[-3.15, null], [-2.72, -5.25], [-1.57, -4.06], [0.47, -3.49], [1.55, -4.59], [1.93, -5.41], [2.33, null]],
    apron: [[0.47, 0], [0.81, 1.62], [3.24, 1.04], [4.98, 0.57], [5.47, 0]],
  },
] as const satisfies readonly { main: Edge; remnant: readonly (readonly [number, number | null])[]; apron: Edge }[];

function atEdge(edge: Edge, x: number): number {
  const right = edge.findIndex(([u]) => u > x);
  if (right < 0) return edge.at(-1)![1];
  if (right === 0) return edge[0]![1];
  const [a, za] = edge[right - 1]!, [b, zb] = edge[right]!;
  return mix(za, zb, (x - a) / (b - a));
}

function shelfPlan(seed: number, length: number, depth: number): Station[] {
  const { main, remnant, apron } = SHELF_EDGES[((seed || 1) - 1) % SHELF_EDGES.length]!;
  const rear: Edge = [[-6, -7.1], [-5.08, -7.73], [-2.26, -8], [2.31, -7.84], [5.07, -7.74], [6, -6.94]];
  const strip = 0.24;
  const upper: Edge = remnant.map(([x, z]) => [x, z ?? (atEdge(rear, x) + strip)]);
  const xs = [...new Set([...main, ...remnant, ...apron, ...rear].map(([x]) => x))].sort((a, b) => a - b);
  return xs.map(x => {
    const back = atEdge(rear, x);
    const crest = x < upper[0]![0] || x > upper.at(-1)![0] ? back + strip : atEdge(upper, x);
    const front = atEdge(main, x);
    const toe = front + atEdge(apron, x);
    const at = mm(x * length / 12);
    return { x: at, backX: at, back: mm(back * depth / 8),
      fronts: [crest, front, toe].map(z => mm(z * depth / 8)), tilts: [0, 0, 0], detail: 1 };
  });
}

export function strataPlan(shape: StrataShape, { seed, size: [length, , depth], strata }: StrataParams, tiers: readonly Tier[]): Station[] {
  if (shape === "shelf") return shelfPlan(seed, length, depth);
  const config = strataShape(shape);
  const outcrop = shape === "outcrop";
  const ledge = shape === "ledge";
  const random = createStream(seed, "strata/plan");
  const half = Math.floor(length * 500) / 1000;
  const corners = ([-1, 1] as const).map((side, i) => {
    const closed = config.closed || strata.end === (side < 0 ? "left" : "right");
    const rng = random.fork(`corner/${side}`);
    const [cornerMin, cornerMax] = config.cornerWidth;
    const width = Math.min(half * config.cornerLimit, closed ? rng.range(cornerMin, cornerMax) : 0.5);
    const [endDepth, low, high] = config.endDepth;
    return { side, closed, shoulder: mm(side * (half - width)), end: side * half,
      knee: closed && (ledge || (seed & (1 << i)) !== 0) ? mm(side * (half - width * 0.46)) : undefined,
      depth: Math.min(depth * (ledge ? 0.65 : 0.92), endDepth + rng.range(low, high)) };
  });
  const [left, right] = [corners[0]!, corners[1]!];
  const span = right.shoulder - left.shoulder;
  const { pairs } = config;
  const short = Array.from({ length: pairs }, () => random.range(0.2, 0.38) * Math.min(1, span / 5.5));
  let available = span - short.reduce((sum, run) => sum + run, 0);
  const joints = [left.shoulder];
  for (let run = 0; run < pairs; run++) {
    const remaining = pairs - 1 - run;
    const min = Math.max(strata.jointMin, available - remaining * strata.jointMax);
    const max = Math.min(strata.jointMax, available - remaining * strata.jointMin);
    const long = min <= max ? random.range(min, max) : available / (remaining + 1);
    const start = joints.at(-1)!;
    joints.push(start + long, start + long + short[run]!);
    available -= long;
  }
  joints[joints.length - 1] = right.shoulder;

  const directions = short.map(() => random.next() < 0.5 ? -1 : 1);
  const amplitude = strata.jointDepth / 0.9;
  const fractures = tiers.map((_, tier) => {
    const rng = random.fork(`tier/${tier}`);
    const plan = [0];
    for (let run = 0; run < pairs; run++) {
      const start = plan.at(-1)!;
      const long = joints[2 * run + 1]! - joints[2 * run]!;
      const step = joints[2 * run + 2]! - joints[2 * run + 1]!;
      const sign = directions[run]! * (tier > 0 && run !== seed % pairs && rng.next() < 0.49 ? -1 : 1);
      const reset = run === pairs - 1 ? 0 : rng.range(-0.2, 0.1);
      const tipFor = (direction: number) => {
        const gap = (reset - start) * direction;
        const min = Math.max(long * 0.1764, gap + step * 1.192);
        const max = Math.min(long * 0.4663, gap + step * 3.732, direction > 0 ? 0.5 - start : start + 0.9);
        return min <= max ? start + direction * rng.range(min, max) : undefined;
      };
      const tip = tipFor(sign) ?? tipFor(-sign) ?? clamp(start + sign * long * 0.28, -0.9, 0.5);
      plan.push(tip, reset);
    }
    return plan;
  });

  const notchRng = random.fork("notch");
  const notchSites = joints.slice(1, -1).flatMap(start => joints.slice(1, -1)
    .filter(end => end - start >= 1.6 && end - start <= 2.6 && Math.abs((start + end) / 2) < half * 0.5)
    .map(end => ({ start, end })));
  const notchRoll = notchRng.fork(config.closed ? shape : strata.end === "none" ? "gate" : strata.end).next();
  const sideSites = outcrop ? notchSites.filter(({ start, end }) => (start + end) * (seed & 1 ? -1 : 1) > half * 0.3) : [];
  const sites = sideSites.length ? sideSites : notchSites;
  const notched = ledge ? (seed & 3) === 3 && notchRoll < Math.min(1, strata.notch * 2) : notchRoll < strata.notch;
  const selected = notched && sites.length ? sites[notchRng.int(0, sites.length - 1)] : undefined;
  // Leave the ledge's top-front anchor clear of the notch.
  const site = ledge && selected ? selected.start + selected.end < 0
    ? { start: selected.start, end: Math.min(-0.14, selected.end) }
    : { start: Math.max(0.14, selected.start), end: selected.end } : selected;
  const shoulders = site ? [mix(site.start, site.end, 0.23), mix(site.start, site.end, 0.66)] : undefined;
  const notchDepth = notchRng.range(1, 1.8);
  const notchedTiers = tiers.length > 2 && notchRng.next() < 0.4 ? 2 : 1;
  const ledgeStations = ledge ? [0, ...(site ? [site.start, site.end] : [])] : [];
  const xValues = [left.end, ...joints, right.end, ...(shoulders ?? []), ...ledgeStations,
    ...corners.flatMap(({ knee }) => knee === undefined ? [] : [knee])].sort((a, b) => a - b);
  // Collision millimetres also anchor the rendered LODs.
  const stations = [...new Set(xValues.map(mm))];
  const backs = random.fork("back");
  const rear = ledge ? [backs.range(0.8, 1), backs.range(0.03, 0.2), backs.range(0.3, 0.78),
    backs.range(0, 0.3), backs.range(0.35, 0.72), backs.range(0.75, 1)] : [];
  const rearOffsets = ledge ? stations.map(x => {
    const t = (x / half + 1) * (rear.length - 1) / 2;
    const i = Math.min(Math.floor(t), rear.length - 2);
    return mix(rear[i]!, rear[i + 1]!, t - i);
  }) : [];
  const rearMin = ledge ? Math.min(...rearOffsets) : 0;
  return stations.map((x, station) => {
    const next = joints.findIndex(joint => joint > x);
    const segment = next < 0 ? joints.length - 2 : Math.max(0, next - 1);
    const t = clamp((x - joints[segment]!) / (joints[segment + 1]! - joints[segment]!), 0, 1);
    const { side, shoulder, end, knee, depth: endDepth, closed } = x < 0 ? left : right;
    const along = clamp((x - shoulder) / (end - shoulder), 0, 1);
    const bend = knee === undefined ? 0.29 : (knee - shoulder) / (end - shoulder);
    const chamfer = !closed ? 0 : along <= bend ? mix(0, 0.29, along / bend) : mix(0.29, 1, (along - bend) / (1 - bend));
    const backWear = ledge ? (rearOffsets[station]! - rearMin) * config.backWear * Math.min(1, depth / 3.2)
      : outcrop ? (station % 2 === 0 ? backs.range(0, 0.16) : backs.range(0.29, 0.7)) : 0;
    const back = mm(-depth + backWear);
    const notch = site && shoulders ? clamp(Math.min(
      (x - site.start) / (shoulders[0]! - site.start), (site.end - x) / (site.end - shoulders[1]!),
    ), 0, 1) : 0;
    const detail = closed ? 1 : clamp(side * (shoulder - x) / 0.62, 0, 1);
    const saw = fractures.map(run => mix(run[segment]!, run[segment + 1]!, t) * amplitude);
    const snout = ledge ? ledgeFronts(x, half, seed, saw, notch * notchDepth * 0.67, tiers) : undefined;
    const fronts: number[] = [];
    tiers.forEach((tier, i) => {
      const endFront = back + endDepth + (snout ? snout[i]! - snout[0]! : tier.front - tiers[0]!.front);
      const retreat = i < notchedTiers ? notch * notchDepth * (i === 0 ? 1 : 0.81) : 0;
      const z = mix(snout?.[i] ?? tier.front + saw[i]! - retreat, endFront, chamfer);
      fronts.push(mm(Math.max(z, i === 0 ? back + 0.16 : fronts[i - 1]! + 0.04)));
    });
    const tilts = tiers.map((_, i) => {
      const tilt = (joint: number) => random.fork(`tilt/${i}/${joint}`).range(-0.06, 0.06);
      return mix(tilt(segment), tilt(segment + 1), t);
    });
    const backX = ledge && x === end ? mm(mix(end, knee!, 0.8)) : x;
    return { x, back, backX, fronts, tilts, detail };
  });
}

export function jointKnots(station: Station, seed: number): readonly { x: number; z: number }[] {
  const { x, back, fronts } = station;
  const side = Math.sign(x), front = fronts[0]!;
  const rng = createStream(seed, `strata/joint/${side}`);
  const scale = Math.min(1, Math.abs(x) / 1.25);
  return [0.79, 0.55, 0.24].map((t, i) => ({
    // Outwards, into the neighbour: pulled in, two turned modules would part at the back.
    x: mm(x + side * scale * (i === 1 ? rng.range(0.02, 0.1) : rng.range(0.15, 0.35))),
    z: mm(mix(back, front, t + rng.range(-0.04, 0.04))),
  }));
}

export function subdivideStations(stations: readonly Station[]): Station[] {
  return stations.flatMap((station, i) => {
    const next = stations[i + 1];
    if (!next) return [station];
    const steps = station.detail === 0 && next.detail === 0 ? 1 : Math.ceil((next.x - station.x) / 0.45);
    return Array.from({ length: steps }, (_, j) => {
      const t = j / steps;
      return {
        x: mix(station.x, next.x, t),
        back: mix(station.back, next.back, t),
        backX: mix(station.backX, next.backX, t),
        fronts: station.fronts.map((z, k) => mix(z, next.fronts[k]!, t)),
        tilts: station.tilts.map((tilt, k) => mix(tilt, next.tilts[k]!, t)),
        detail: mix(station.detail, next.detail, t),
      };
    });
  });
}
