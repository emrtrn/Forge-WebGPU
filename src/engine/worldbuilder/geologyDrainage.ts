import { MAX_GULLY_POINTS, type GeologyGully } from "../terrain/terrainGeology.ts";
import { CellHeap } from "./cellHeap.ts";
import { CLEARANCE_FADE, DEG, smoothstep, type LandformPlanning } from "./geologyLandformMath.ts";
import type { GullyProfile } from "./geologyProfile.ts";
import { fbm, geologyHash, gradientNoise } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";

const DIRECTIONS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const;
const MIN_LENGTH = 45;
const BED_GRADE = 0.02;
const LINE_STEP = 5;
type GullyPoint = GeologyGully["points"][number];
type LocalGully = (x: number, z: number) => { profile: GullyProfile; density: number };

function drainageGrid(plan: LandformPlanning, profile: GullyProfile, local: LocalGully) {
  const { bounds: { min, max }, spacing, seed, height, clearance } = plan;
  const cell = Math.max(2.5 * spacing, Math.max(max[0] - min[0], max[1] - min[1]) / 384);
  const cols = Math.ceil((max[0] - min[0]) / cell) + 1;
  const rows = Math.ceil((max[1] - min[1]) / cell) + 1;
  const count = cols * rows;
  const xAt = (i: number): number => min[0] + (i % cols) * cell;
  const zAt = (i: number): number => min[1] + Math.floor(i / cols) * cell;
  const ground = new Float64Array(count);
  const mask = new Float64Array(count);
  const land = new Float64Array(count);
  let landCount = 0;
  const open = new Uint8Array(count);
  const filled = new Float64Array(count).fill(Infinity);
  const order = new Int32Array(count);
  const receiver = new Int32Array(count).fill(-1);
  const area = new Float64Array(count).fill(cell * cell);
  const margin = Math.max(CLEARANCE_FADE, 1.4 * profile.halfWidth);
  const heap = new CellHeap(filled);

  for (let i = 0; i < count; i += 1) {
    const x = xAt(i), z = zAt(i);
    ground[i] = height(x, z);
    if (clearance(x, z) >= margin) {
      open[i] = 1;
      mask[i] = fbm(x / 280, z / 280, 2, seed + 217);
      land[landCount++] = mask[i]!;
    }
    if (i < cols || i >= count - cols || i % cols === 0 || i % cols === cols - 1) {
      filled[i] = ground[i]!;
      heap.push(i);
    }
  }

  let next = 0;
  while (heap.size > 0) {
    const i = heap.pop();
    order[next++] = i;
    const col = i % cols, row = Math.floor(i / cols);
    for (const [dx, dz] of DIRECTIONS) {
      if (col + dx < 0 || col + dx >= cols || row + dz < 0 || row + dz >= rows) continue;
      const j = i + dz * cols + dx;
      if (filled[j] !== Infinity) continue;
      filled[j] = Math.max(ground[j]!, filled[i]! + 0.0001 * cell);
      heap.push(j);
    }
  }

  for (let k = count - 1; k >= 0; k -= 1) {
    const i = order[k]!, col = i % cols, row = Math.floor(i / cols);
    if (col === 0 || col === cols - 1 || row === 0 || row === rows - 1) continue;
    let best = 0;
    for (let d = 0; d < DIRECTIONS.length; d += 1) {
      const [dx, dz] = DIRECTIONS[d]!;
      const j = i + dz * cols + dx;
      const drop = filled[i]! - filled[j]!;
      if (drop <= 0) continue;
      // Rho8 perturbs diagonal distances while the strict drop keeps the graph acyclic.
      const distance = dx === 0 || dz === 0 ? 1 : 1 + geologyHash(seed, col, row, 190 + d) / 2 ** 32;
      if (drop / distance > best) {
        best = drop / distance;
        receiver[i] = j;
      }
    }
    const j = receiver[i]!;
    if (j >= 0) area[j] = area[j]! + area[i]!;
  }

  const sorted = land.subarray(0, landCount).sort();
  const channel = new Uint8Array(count);
  const hasUpstream = new Uint8Array(count);
  const reach = 12 / cell;
  const minGrade = Math.tan(5 * DEG);
  const sample = (u: number, v: number): number => {
    const x = Math.floor(u), z = Math.floor(v);
    const index = z * cols + x;
    const a = ground[index]! + (ground[index + 1]! - ground[index]!) * (u - x);
    const b = ground[index + cols]! + (ground[index + cols + 1]! - ground[index + cols]!) * (u - x);
    return a + (b - a) * (v - z);
  };
  for (let i = 0; i < count; i += 1) {
    if (!open[i] || receiver[i]! < 0) continue;
    const here = local(xAt(i), zAt(i));
    if (mask[i]! < (sorted[Math.floor((1 - here.density) * landCount)] ?? Infinity) || area[i]! < here.profile.areaMin) continue;
    const x = i % cols, z = Math.floor(i / cols);
    const gx = sample(x + reach, z) - sample(x - reach, z);
    const gz = sample(x, z + reach) - sample(x, z - reach);
    if (Math.hypot(gx, gz) < 24 * minGrade) continue;
    channel[i] = 1;
    hasUpstream[receiver[i]!] = 1;
  }
  return { cell, cols, count, xAt, zAt, ground, open, receiver, area, channel, hasUpstream };
}

type Grid = ReturnType<typeof drainageGrid>;

function trace(grid: Grid, head: number, local: LocalGully) {
  const { channel, receiver, open, ground, area, cell, cols } = grid;
  const cells = [head];
  let distance = 0, runout = 0, outlet = -1, outletDrop = 0;
  for (let a = head, b = receiver[a]!; b >= 0 && open[b]; a = b, b = receiver[a]!) {
    const delta = Math.abs(a - b);
    const step = cell * (delta === 1 || delta === cols ? 1 : Math.SQRT2);
    if (channel[b]) {
      outlet = -1;
      runout = 0;
    } else if (outlet < 0) {
      outlet = a;
      outletDrop = channelDepth(local(grid.xAt(a), grid.zAt(a)).profile, area[a]!);
    }
    if (outlet >= 0) {
      runout += step;
      if (runout > 120) break;
    }
    cells.push(b);
    distance += step;
    if (outlet >= 0 && ground[outlet]! - ground[b]! >= outletDrop) break;
  }
  return { cells, distance };
}

interface LinePoint {
  at: WorldPoint;
  area: number;
}

function channelDepth(profile: GullyProfile, area: number): number {
  return profile.depth * Math.min(1.3, (area / profile.areaRef) ** 0.4);
}

function moveLine(points: LinePoint[], seed: number): LinePoint[] {
  return points.map((point, i) => {
    const from = points[i - 1], to = points[i + 1];
    if (!from || !to) return point;
    const dx = to.at[0] - from.at[0], dz = to.at[1] - from.at[1];
    const [x, z] = point.at;
    const noise = 4 * gradientNoise(x / 38, z / 38, seed + 211) / (Math.hypot(dx, dz) || 1);
    return { ...point, at: [x - dz * noise, z + dx * noise] };
  });
}

function channelLine(grid: Grid, cells: number[], seed: number, join?: GullyPoint) {
  const raw = cells.map((i): LinePoint => ({ at: [grid.xAt(i), grid.zAt(i)], area: grid.area[i]! }));
  if (join) raw[raw.length - 1]!.at = join.at;
  let smoothed = raw;
  // A binomial filter across adjacent cells rounds D8 corners before resampling.
  for (let pass = 0; pass < 3; pass += 1) {
    smoothed = smoothed.map((point, i, path): LinePoint => {
      const prev = path[i - 1], next = path[i + 1];
      if (!prev || !next) return point;
      return { ...point, at: [(prev.at[0] + 2 * point.at[0] + next.at[0]) / 4,
        (prev.at[1] + 2 * point.at[1] + next.at[1]) / 4] };
    });
  }
  smoothed = moveLine(smoothed, seed);
  const distances = [0];
  for (let i = 1; i < smoothed.length; i += 1) {
    const [x, z] = smoothed[i]!.at, [px, pz] = smoothed[i - 1]!.at;
    distances.push(distances[i - 1]! + Math.hypot(x - px, z - pz));
  }
  const length = distances.at(-1)!;
  const segments = Math.ceil(length / LINE_STEP);
  const points: LinePoint[] = [smoothed[0]!];
  let i = 1;
  for (let j = 1; j < segments; j += 1) {
    const at = length * j / segments;
    while (distances[i]! < at) i += 1;
    const t = (at - distances[i - 1]!) / (distances[i]! - distances[i - 1]!);
    const a = smoothed[i - 1]!, b = smoothed[i]!;
    points.push({ at: [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t],
      area: a.area + (b.area - a.area) * t });
  }
  points.push(smoothed.at(-1)!);
  return { points, distances, length, segments };
}

function refineBed(plan: LandformPlanning, line: LinePoint[]) {
  const points = line.map((point) => ({ ...point, height: plan.height(...point.at) }));
  const refined = [points[0]!];
  // Add bed samples where a straight segment crosses a small ridge or a bench riser.
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!, b = points[i]!;
    const interior = [0.25, 0.5, 0.75].map((t) => {
      const at: WorldPoint = [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t];
      return { at, area: a.area + (b.area - a.area) * t, height: plan.height(...at) };
    });
    if (interior.some((p, k) => Math.abs(p.height - (a.height + (b.height - a.height) * (k + 1) / 4)) > 0.075)) {
      refined.push(...interior);
    }
    refined.push(b);
  }
  return refined;
}

function cutBranch(plan: LandformPlanning, local: LocalGully, line: ReturnType<typeof refineBed>, join?: GullyPoint): GullyPoint[] {
  const distance = [0];
  for (let i = 1; i < line.length; i += 1) {
    const [x, z] = line[i]!.at, [px, pz] = line[i - 1]!.at;
    distance.push(distance[i - 1]! + Math.hypot(x - px, z - pz));
  }
  const profiles = line.map(({ at }) => local(...at).profile);
  const target = line.map(({ area, height }, i) => height - channelDepth(profiles[i]!, area) * smoothstep(distance[i]! / 25));
  const bed = new Float64Array(line.length);
  let end = line.length - 1;
  while (distance[end]! >= MIN_LENGTH) {
    const joins = end === line.length - 1 && join !== undefined;
    const toe = line[end]!.height - (joins ? join.depth : 0);
    bed[end] = toe;
    for (let i = end - 1; i >= 0; i -= 1) {
      bed[i] = Math.max(target[i]!, bed[i + 1]! + BED_GRADE * (distance[i + 1]! - distance[i]!));
    }
    let deepest = 0, outlet = 0, i = 0;
    for (; i <= end; i += 1) {
      const height = line[i]!.height;
      bed[i] = Math.min(bed[i]!, height);
      const depth = height - bed[i]!;
      if (depth > 2 * profiles[i]!.depth) break;
      if (depth < 0.15) outlet = i;
      deepest = Math.max(deepest, depth);
      if (i < end) bed[i + 1] = Math.min(bed[i + 1]!, bed[i]! - BED_GRADE * (distance[i + 1]! - distance[i]!));
    }
    if (i > end) {
      // A stem daylights into the ground. A tributary may only enter a stem at its bed.
      if ((!joins && outlet !== end) || (joins && bed[end]! < toe - 1e-8)) {
        if (outlet === end) outlet -= 1;
        end = outlet;
        continue;
      }
      if (deepest < 1.2) return [];
      return line.slice(0, end + 1).map(({ at, area, height }, i) => ({
        at, depth: height - bed[i]!,
        halfWidth: Math.max(2.5 * plan.spacing, profiles[i]!.halfWidth * Math.max(0.55, Math.min(1.4, (area / profiles[i]!.areaRef) ** 0.3))),
      }));
    }
    end = i - 1;
  }
  return [];
}

export function planDrainage(
  plan: LandformPlanning, profile: GullyProfile, density: number, limit: number,
  local: LocalGully = () => ({ profile, density }),
): GeologyGully[] {
  if (limit <= 0 || density <= 0 || profile.halfWidth < 2.5 * plan.spacing || profile.depth < 0.6) return [];
  const grid = drainageGrid(plan, profile, local);
  const heads = [];
  for (let i = 0; i < grid.count; i += 1) {
    if (!grid.channel[i] || grid.hasUpstream[i]) continue;
    const path = trace(grid, i, local);
    if (path.distance >= MIN_LENGTH) heads.push(path);
  }
  heads.sort((a, b) => b.distance - a.distance || a.cells[0]! - b.cells[0]!);
  const junctions = new Map<number, GullyPoint>();
  const gullies: GeologyGully[] = [];
  for (const { cells } of heads) {
    if (gullies.length === limit) break;
    const cut = cells.findIndex((cell) => junctions.has(cell));
    if (cut === 0) continue;
    const route = cut < 0 ? cells : cells.slice(0, cut + 1);
    const join = cut < 0 ? undefined : junctions.get(route.at(-1)!);
    const { points: line, distances, length, segments } = channelLine(grid, route, plan.seed, join);
    if (length < MIN_LENGTH) continue;
    const safe = line.findIndex(({ at }) => plan.clearance(...at) < CLEARANCE_FADE + LINE_STEP / 2);
    if (safe === 0 || safe === 1) continue;
    const refined = refineBed(plan, safe < 0 ? line : line.slice(0, safe));
    const points = cutBranch(plan, local, refined, safe < 0 ? join : undefined);
    if (!points.length) continue;
    const sections = Math.ceil((points.length - 1) / (MAX_GULLY_POINTS - 1));
    if (gullies.length + sections > limit) continue;
    for (let i = 0; i < points.length - 1; i += MAX_GULLY_POINTS - 1) {
      gullies.push({ kind: "gully", priority: 1, points: points.slice(i, i + MAX_GULLY_POINTS) });
    }
    const byCoordinate = new Map(points.map((point) => [point.at, point]));
    for (let i = 0; i < route.length; i += 1) {
      const sample = Math.round(distances[i]! * segments / length);
      const point = byCoordinate.get(line[sample]!.at);
      if (!point) break;
      if (!junctions.has(route[i]!)) junctions.set(route[i]!, point);
    }
  }
  return gullies;
}
