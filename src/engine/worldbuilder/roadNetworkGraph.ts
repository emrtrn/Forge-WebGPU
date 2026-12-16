/** Curve fitting and scoring for closed circuits and their connecting roads. */
import { BRIDGE_BANK_REACH, BRIDGE_MAX_SPAN } from "./bridges.ts";
import type { WorldPoint } from "./normalize.ts";
import { clearance, distance, mix, type Grid } from "./roadNetworkGrid.ts";
import { circumradius } from "./route.ts";
import type { NetworkRoadClass } from "./roadNetwork.ts";

export function length(line: WorldPoint[]) {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distance(line[i - 1]!, line[i]!);
  return total;
}

export function sample(line: WorldPoint[], step: number) {
  const total = length(line), count = Math.ceil(total / step);
  const result = [line[0]!];
  let j = 1, at = 0;
  for (let k = 1; k < count; k++) {
    const target = total * k / count;
    while (at + distance(line[j - 1]!, line[j]!) < target) {
      at += distance(line[j - 1]!, line[j]!);
      j++;
    }
    result.push(mix(line[j - 1]!, line[j]!, (target - at) / distance(line[j - 1]!, line[j]!)));
  }
  result.push(line.at(-1)!);
  return result;
}

function signedArea(line: WorldPoint[]) {
  let a = 0;
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1]!, q = line[i]!;
    a += p[0] * q[1] - p[1] * q[0];
  }
  return a / 2;
}

export function area(line: WorldPoint[]) {
  return Math.abs(signedArea(line));
}

export function smooth(grid: Grid, raw: WorldPoint[], cls: NetworkRoadClass) {
  const { request, step, h, width, index, points, wall } = grid;
  const { min, max } = request.bounds;
  const allowed = ([x, z]: WorldPoint) => Math.min(x - min[0], z - min[1], max[0] - x, max[1] - z) >= grid.band + 1.1;
  const { maxSlopeDeg, minTurnRadius } = request.limits[cls];
  const closed = raw[0] === raw.at(-1);
  const line = sample(raw, Math.max(19.9, step * .85));
  if (line.some(p => !Number.isFinite(h[index(p)]))) return [];
  if (closed && grid.side < 1500 && request.landform === "mountains" && area(raw) < grid.area * .22) {
    for (let i = 0; i < line.length - 1; i++) {
      const p = line[i]!, j = index(p);
      const x = h[j + 1]! - h[j - 1]!, z = h[j + width]! - h[j - width]!;
      const t = 28 / Math.hypot(x, z, 4);
      const q: WorldPoint = [p[0] + x * t, p[1] + z * t];
      if (allowed(q) && wall[index(q)]! >= 7) line[i] = q;
    }
    line[line.length - 1] = line[0]!;
  }
  const grade = Math.tan(maxSlopeDeg * Math.PI / 180);
  const n = line.length - 1;
  const limit = request.landform === "mountains" ? 1.55 : 1.36;
  const mid = new Float64Array(n);
  const y = new Float64Array(n + 1), gx = y.slice(), gz = y.slice();
  const dx = y.slice(), dz = y.slice(), vx = y.slice(), vz = y.slice();
  const value = (i: number, j: number) => Number.isFinite(h[j]) ? h[j]! : h[i]!;
  const pitch = length(line) / n;
  // Relax on the inexpensive grid first. Finish on the actual ground,
  // probing halfway between samples as well to catch short ramps.
  const mountain = request.landform === "mountains";
  const rounds = closed ? mountain ? grid.side < 1500 ? 1300 : 380 : 250 : 85;
  const desired = request.landform === "island" ? .74 : mountain && grid.side < 1500 ? .78 : .82;
  for (let k = 0; k < rounds; k++) {
    const fine = k >= rounds - (closed ? 13 : 5);
    const hard = k > rounds * .8;
    const signed = closed && mountain && !hard ? signedArea(line) : 0;
    const deficit = (grid.side < 1500 ? .22 : .225) - Math.abs(signed) / grid.area;
    const expand = Math.sign(signed) * Math.min(.42, Math.max(0, deficit) * 5);
    dx.fill(0); dz.fill(0);
    for (let i = 0; i <= n; i++) {
      const p = line[i]!, id = index(p);
      const x = (p[0] - points[id]![0]) / step, z = (p[1] - points[id]![1]) / step;
      const ix = Math.sign(x), iz = width * Math.sign(z);
      const u = Math.abs(x), v = Math.abs(z);
      const c = h[id]!, e = value(id, id + ix), f = value(id, id + iz), g = value(id, id + ix + iz);
      y[i] = fine ? grid.roadHeight(p) : (1 - v) * (c + (e - c) * u) + v * (f + (g - f) * u);
      gx[i] = (value(id, id + 1) - value(id, id - 1)) / (2 * step);
      gz[i] = (value(id, id + width) - value(id, id - width)) / (2 * step);
    }
    for (let i = 0; i < n; i++) {
      const j = i + 1, p = line[i]!, q = line[j]!, d = distance(p, q) || .001;
      const x = (q[0] - p[0]) / d, z = (q[1] - p[1]) / d;
      const rise = y[j]! - y[i]!, sign = Math.sign(rise);
      const ratio = Math.abs(rise) / (grade * d);
      const target = hard && ratio > limit ? limit * grade : desired * grade;
      const a = gx[i]! * sign - target * x, b = gz[i]! * sign - target * z;
      const c = gx[j]! * sign - target * x, e = gz[j]! * sign - target * z;
      const pressure = Math.max(0, Math.abs(rise) - target * d) / (.03 + a * a + b * b + c * c + e * e);
      const force = pressure * (hard && ratio <= limit ? .10 : .31);
      const tension = .15 * (d - pitch * 1.02);
      const push = expand / (1 + 35 * (gx[i]! ** 2 + gz[i]! ** 2));
      dx[i]! += force * a + tension * x + push * z; dz[i]! += force * b + tension * z - push * x;
      dx[j]! -= force * c + tension * x; dz[j]! -= force * e + tension * z;
      if (i === 0 && !closed) continue;
      const prev = i === 0 ? n - 1 : i - 1, r = line[prev]!, l = distance(p, r) || .001;
      const tx = x - (p[0] - r[0]) / l, tz = z - (p[1] - r[1]) / l;
      const turn = Math.hypot(tx, tz);
      const excess = Math.max(0, turn - Math.min(.92, Math.min(l, d) / minTurnRadius * .92));
      const bend = (.017 * (hard ? .25 : 1) + .27 * excess / (turn || 1)) * Math.min(l, d);
      dx[i]! += bend * tx; dz[i]! += bend * tz;
      dx[prev]! -= .5 * bend * tx; dz[prev]! -= .5 * bend * tz;
      dx[j]! -= .5 * bend * tx; dz[j]! -= .5 * bend * tz;
    }
    if (fine) {
      for (let j = 0; j < n; j++) mid[j] = grid.roadHeight(mix(line[j]!, line[j + 1]!, .5));
      for (let i = closed ? 0 : 1; i < n; i++) {
        const l = i === 0 ? n - 1 : i - 1, r = i + 1;
        const p = line[i]!, a = line[l]!, b = line[r]!;
        const rise = mid[i]! - mid[l]!;
        const excess = Math.abs(rise) - .5 * (distance(p, a) + distance(p, b)) * grade * 1.12;
        if (excess <= 0) continue;
        const force = .34 * Math.sign(rise) * excess / (.04 + gx[l]! ** 2 + gz[l]! ** 2 + gx[r]! ** 2 + gz[r]! ** 2);
        dx[l]! += force * gx[l]!; dz[l]! += force * gz[l]!;
        dx[r]! -= force * gx[r]!; dz[r]! -= force * gz[r]!;
      }
    }
    if (closed) { dx[0]! += dx[n]!; dz[0]! += dz[n]!; }
    for (let i = closed ? 0 : 1; i < n; i++) {
      const p = line[i]!;
      const momentum = fine ? .67 : .78;
      vx[i] = momentum * vx[i]! + dx[i]!;
      vz[i] = momentum * vz[i]! + dz[i]!;
      const q: WorldPoint = [p[0] + vx[i]!, p[1] + vz[i]!];
      if (allowed(q) && wall[index(q)]! >= 7) line[i] = q;
      else vx[i] = vz[i] = 0;
    }
    if (closed) line[n] = line[0]!;
  }
  for (let pass = 0; pass < 140; pass++) {
    let changed = false;
    for (let i = closed ? 0 : 1; i < n; i++) {
      const a = line[i === 0 ? n - 1 : i - 1]!, b = line[i]!, c = line[i + 1]!;
      const l = distance(a, b), r = distance(b, c);
      if (circumradius(a, b, c) < minTurnRadius * 1.14 || distance(a, c) < (l + r) * .86) {
        const q = mix(b, mix(a, c, .5), .12);
        if (allowed(q) && wall[index(q)]! >= 7) line[i] = q;
        changed = true;
      }
    }
    if (closed) line[n] = line[0]!;
    if (!changed) break;
  }

  return line;
}

// Replace just the bank-to-bank stretch for the grade calculation.
function decks(grid: Grid, line: WorldPoint[]) {
  const { rivers } = grid.request;
  if (!rivers.length) return { line, spans: new Set<number>() };
  const out: WorldPoint[] = [], spans = new Set<number>();
  let first: WorldPoint | undefined, last: WorldPoint | undefined, wet = false, start = 0, next = 0;
  let end = 0;
  const finish = () => {
    if (first && last && wet) {
      if (first === line[0] || distance(first, last) > BRIDGE_MAX_SPAN - 1) return false;
      if (rivers.some(r => distance(mix(first!, last!, .5), r.points[0]!) < 82)) return false;
      for (; next <= start; next++) if (!next || distance(line[next]!, first) >= 1) out.push(line[next]!);
      next = end;
      if (next < line.length - 1 && distance(line[next]!, last) < 1) next++;
      out.push(first, last);
      spans.add(out.length - 1);
    }
    first = last = undefined;
    wet = false;
    return true;
  };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, n = Math.ceil(distance(a, b));

    for (let k = 0; k < n; k++) {
      const p = mix(a, b, k / n), d = grid.past(p);
      if (d <= BRIDGE_BANK_REACH) {
        if (!first) { first = k === 0 ? a : p; start = i - 1; }
        end = i;
        last = p;
        if (d <= 0) wet = true;
      } else if (first && !finish()) return null;
    }
  }
  if (wet || grid.past(line.at(-1)!) < BRIDGE_BANK_REACH) return null;
  if (!spans.size) return { line, spans };
  out.push(...line.slice(next));
  return { line: out, spans };
}

export function fits(grid: Grid, line: WorldPoint[]) {
  const { min, max } = grid.request.bounds;
  // The inset box is convex, so both endpoints certify a whole leg.
  // For a nonlinear shoreline reserve half the spacing between probes.
  for (let i = 0; i < line.length; i++) {
    const p = line[i]!;
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return false;
    if (Math.min(p[0] - min[0], p[1] - min[1], max[0] - p[0], max[1] - p[1]) < grid.band + 1.1) return false;
    if (!i) continue;
    const a = line[i - 1]!, d = distance(a, p), n = Math.ceil(d / 4);
    if (grid.wall[grid.index(a)]! > grid.step + d + 5) continue;
    for (let j = 0; j <= n; j++) if (clearance(grid.request, mix(a, p, j / n)) < 2.5) return false;
  }
  return true;
}

export function assess(grid: Grid, line: WorldPoint[], cls: NetworkRoadClass) {
  const { request } = grid;
  const { maxSlopeDeg, minTurnRadius } = request.limits[cls];
  let steep = 0, peak = 0, tight = 0, invalid = false;
  const closed = line[0] === line.at(-1);
  let y = request.land.height(...line[0]!);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, d = distance(a, b);
    const z = request.land.height(...b);
    const ratio = Math.atan(Math.abs(z - y) / d) * 180 / Math.PI / maxSlopeDeg;
    if (ratio > 1) steep += d;
    peak = Math.max(peak, ratio);
    y = z;
    if (i > 1 || closed) {
      const r = circumradius(line[i - 2] ?? line.at(-2)!, a, b);
      if (r < .91 * minTurnRadius) tight++;
    }
  }
  if (!fits(grid, line) || !decks(grid, line)) invalid = true;
  return { bad: steep / length(line), peak, tight, invalid };
}

export function grade(grid: Grid, points: WorldPoint[], cls: NetworkRoadClass) {
  const { land, limits } = grid.request;
  const route = decks(grid, points);
  if (!route) return { steep: Infinity, peak: Infinity };
  points = route.line;
  let h = land.height(...points[0]!), walked = 0, steep = 0, peak = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!, d = distance(a, b);
    if (route.spans.has(i)) { walked = 0; h = land.height(...b); continue; }
    for (let at = 0; at < d - 1e-7;) {
      const step = Math.min(d - at, 20 - walked);
      at += step;
      walked += step;
      if (walked < 19.999999 && (i < points.length - 1 || at < d - 1e-7)) continue;
      const y = land.height(...mix(a, b, at / d));
      const ratio = Math.atan(Math.abs(y - h) / walked) * 180 / Math.PI / limits[cls].maxSlopeDeg;
      if (ratio > 1) steep += walked;
      peak = Math.max(peak, ratio);
      walked = 0;
      h = y;
    }
  }
  return { steep, peak };
}

// Subdivide the closed curve without introducing corners at the seam.
export function subdivide(line: WorldPoint[]) {
  const out: WorldPoint[] = [];
  for (let i = 1; i < line.length; i++) {
    out.push(mix(line[i - 1]!, line[i]!, .25), mix(line[i - 1]!, line[i]!, .75));
  }
  out.push(out[0]!);
  return out;
}

export function separated(line: WorldPoint[], gap: number) {
  const probes = sample(line, 10);
  let run = 0;
  for (let i = 0; i < probes.length; i++) {
    let near = false;
    for (let j = 0; j < probes.length; j++) {
      const offset = Math.abs(i - j);
      if (offset < 39 || probes.length - 1 - offset < 39) continue;
      const p = probes[i]!, q = probes[j]!;
      if (Math.abs(p[0] - q[0]) < gap && distance(p, q) < gap) { near = true; break; }
    }
    run = near ? run + 10 : 0;
    if (run > 90) return false;
  }
  return true;
}
