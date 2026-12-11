import { createStream } from "../random.ts";
import type { StrataParams, StrataShape, Tier } from "./strataParams.ts";

interface Station { readonly x: number; readonly back: number; readonly fronts: readonly number[]; readonly tilts: readonly number[]; readonly detail: number }

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value));
export const mm = (value: number): number => Math.round(value * 1000) / 1000 || 0;

export function strataPlan(shape: StrataShape, { seed, size: [length, , depth], strata }: StrataParams, tiers: readonly Tier[]): Station[] {
  const outcrop = shape === "outcrop";
  const random = createStream(seed, "strata/plan");
  const half = Math.floor(length * 500) / 1000;
  const corners = ([-1, 1] as const).map((side, i) => {
    const closed = outcrop || strata.end === (side < 0 ? "left" : "right");
    const rng = random.fork(`corner/${side}`);
    const width = Math.min(half * 0.38, closed ? rng.range(0.68, 1.18) : 0.5);
    return { side, closed, shoulder: mm(side * (half - width)), end: side * half,
      knee: closed && (seed & (1 << i)) !== 0 ? mm(side * (half - width * 0.46)) : undefined,
      depth: Math.min(depth * 0.92, (outcrop ? 1.58 : 2.16) + rng.range(0.02, 0.34)) };
  });
  const [left, right] = [corners[0]!, corners[1]!];
  const span = right.shoulder - left.shoulder;
  const pairs = outcrop ? 4 : 3;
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
  const notchRoll = notchRng.fork(outcrop ? "outcrop" : strata.end === "none" ? "gate" : strata.end).next();
  const sideSites = outcrop ? notchSites.filter(({ start, end }) => (start + end) * (seed & 1 ? -1 : 1) > half * 0.3) : [];
  const sites = sideSites.length ? sideSites : notchSites;
  const site = notchRoll < strata.notch && sites.length ? sites[notchRng.int(0, sites.length - 1)] : undefined;
  const shoulders = site ? [mix(site.start, site.end, 0.23), mix(site.start, site.end, 0.66)] : undefined;
  const notchDepth = notchRng.range(1, 1.8);
  const notchedTiers = tiers.length > 2 && notchRng.next() < 0.4 ? 2 : 1;
  const xValues = [left.end, ...joints, right.end, ...(shoulders ?? []),
    ...corners.flatMap(({ knee }) => knee === undefined ? [] : [knee])].sort((a, b) => a - b);
  // Collision millimetres also anchor the rendered LODs.
  const stations = [...new Set(xValues.map(mm))];
  const backs = random.fork("back");
  return stations.map((x, station) => {
    const next = joints.findIndex(joint => joint > x);
    const segment = next < 0 ? joints.length - 2 : Math.max(0, next - 1);
    const t = clamp((x - joints[segment]!) / (joints[segment + 1]! - joints[segment]!), 0, 1);
    const { side, shoulder, end, knee, depth: endDepth, closed } = x < 0 ? left : right;
    const along = clamp((x - shoulder) / (end - shoulder), 0, 1);
    const bend = knee === undefined ? 0.29 : (knee - shoulder) / (end - shoulder);
    const chamfer = !closed ? 0 : along <= bend ? mix(0, 0.29, along / bend) : mix(0.29, 1, (along - bend) / (1 - bend));
    const back = mm(-depth + (outcrop ? (station % 2 === 0 ? backs.range(0, 0.16) : backs.range(0.29, 0.7)) : 0));
    const notch = site && shoulders ? clamp(Math.min(
      (x - site.start) / (shoulders[0]! - site.start), (site.end - x) / (site.end - shoulders[1]!),
    ), 0, 1) : 0;
    const detail = closed ? 1 : clamp(side * (shoulder - x) / 0.62, 0, 1);
    const fronts: number[] = [];
    tiers.forEach((tier, i) => {
      const run = fractures[i]!;
      const endFront = back + endDepth + tier.front - tiers[0]!.front;
      const saw = mix(run[segment]!, run[segment + 1]!, t) * amplitude;
      const retreat = i < notchedTiers ? notch * notchDepth * (i === 0 ? 1 : 0.81) : 0;
      const z = mix(tier.front + saw - retreat, endFront, chamfer);
      fronts.push(mm(Math.max(z, i === 0 ? back + 0.16 : fronts[i - 1]! + 0.04)));
    });
    const tilts = tiers.map((_, i) => {
      const tilt = (joint: number) => random.fork(`tilt/${i}/${joint}`).range(-0.06, 0.06);
      return mix(tilt(segment), tilt(segment + 1), t);
    });
    return { x, back, fronts, tilts, detail };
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
        fronts: station.fronts.map((z, k) => mix(z, next.fronts[k]!, t)),
        tilts: station.tilts.map((tilt, k) => mix(tilt, next.tilts[k]!, t)),
        detail: mix(station.detail, next.detail, t),
      };
    });
  });
}
