import { MAX_GEOLOGY_FORMATIONS, type GeologyFormation } from "../terrain/terrainGeology.ts";
import { SHELF_PLATFORM_DROP } from "../procgen/rock/strataParams.ts";
import type { BenchFootprint } from "./geologyBench.ts";
import {
  FORMATION_FRONT, along, angleDelta, downhill, footprintEvery, formationCorners, formationFootprint, formationPoint,
  formationSeat, insideBench, roll, strike, type FormationModule, type SeatedFormation,
} from "./geologyFormationGeometry.ts";
import { DEG, type Bounds, type Height } from "./geologyLandformMath.ts";
import type { FormationProfile } from "./geologyProfile.ts";
import type { WorldPoint } from "./normalize.ts";

type PlatformKind = "shelf" | "ledge";
const SHELF_TURN = 10 * DEG, LEDGE_TURN = 12 * DEG;
const clamp = (x: number, low: number, high: number): number => Math.max(low, Math.min(high, x));
const dot = ([x, z]: WorldPoint, [dx, dz]: WorldPoint): number => x * dx + z * dz;

function orientedBox({ center, yaw, halfExtents }: GeologyFormation) {
  return { center, axes: [strike(yaw), downhill(yaw)] as const, halfExtents, radius: Math.hypot(...halfExtents) };
}

type OrientedBox = ReturnType<typeof orientedBox>;
function boxesWithin(a: OrientedBox, b: OrientedBox, gap: number): boolean {
  const delta: WorldPoint = [a.center[0] - b.center[0], a.center[1] - b.center[1]];
  if (dot(delta, delta) >= (a.radius + b.radius + gap) ** 2) return false;
  const reach = (box: OrientedBox, axis: WorldPoint) => Math.abs(dot(axis, box.axes[0])) * box.halfExtents[0]
    + Math.abs(dot(axis, box.axes[1])) * box.halfExtents[1];
  return [...a.axes, ...b.axes].every((axis) => Math.abs(dot(delta, axis)) < reach(a, axis) + reach(b, axis) + gap);
}

function stepFits(a: number, b: number, low: number, high: number): boolean {
  const difference = Math.abs(a - b);
  return difference >= low - 1e-9 && difference <= high + 1e-9;
}

export function shelfStepFits(part: SeatedFormation, group: readonly SeatedFormation[], adjacent: boolean): boolean {
  const box = orientedBox(formationFootprint(part));
  return group.every((other, i) => (!(adjacent && i === group.length - 1) && !boxesWithin(box, orientedBox(formationFootprint(other)), 0))
    || stepFits(part.y, other.y, 0.12, 0.4));
}

export function ledgeStepFits(y: number, row: readonly SeatedFormation[]): boolean {
  return row.every((part) => stepFits(part.y, y, 0.08, 0.35));
}

interface PlatformPlanning {
  bounds: Bounds;
  seed: number;
  h: Height;
  offset: WorldPoint;
  clearance: Height;
  benchAt: (p: WorldPoint) => BenchFootprint | undefined;
  benchYaw: (bench: BenchFootprint, p: WorldPoint) => number;
  gullyDistance: (p: WorldPoint) => number;
  profile: FormationProfile;
  factorsAt: (x: number, z: number) => Partial<Record<PlatformKind, number>> | undefined;
  density: number;
}

export function planPlatforms(result: FormationModule[], context: PlatformPlanning): void {
  const { bounds, seed, h, offset, clearance, benchAt, benchYaw, gullyDistance, profile, factorsAt, density } = context;
  const occupancy = (parts: readonly FormationModule[]) => parts.map((part) => orientedBox(formationFootprint(part)));
  const occupied = occupancy(result);
  const cliffs = result.filter(({ kind }) => kind === "cliff");
  const cliffFronts = cliffs.map((part) => orientedBox({
    ...formationFootprint(part), center: formationPoint(part, 0, FORMATION_FRONT + 7), halfExtents: [part.length / 2, 7],
  }));
  const cliffEnds = cliffs.flatMap((part) => part.model === "cliff" ? [] : [11.5, 14.5].flatMap((u) =>
    [-1.5, 0, 1.5].map((v) => formationPoint(part, part.model === "cliffLeft" ? -u : u, v))));
  const localYaw = ([x, z]: WorldPoint): number => Math.atan2(h(x - 4, z) - h(x + 4, z), h(x, z - 4) - h(x, z + 4));
  const contour = (p: WorldPoint, bench = benchAt(p)): number => bench ? benchYaw(bench, p) : localYaw(p);
  const relief = (part: Pick<FormationModule, "center" | "yaw">, rear: number, front: number) =>
    h(...formationPoint(part, 0, rear)) - h(...formationPoint(part, 0, front));

  const shelfOpening = (part: SeatedFormation): number => {
    let score = 0;
    for (const v of [-7, -6, -5, -4.4]) {
      for (const side of [-0.8, -0.4, 0, 0.4, 0.8]) {
        score += clamp(part.y - SHELF_PLATFORM_DROP - h(...formationPoint(part, side * part.length / 2, v)), -0.5, 0.5);
      }
    }
    return score;
  };

  const search = (kind: PlatformKind): FormationModule[] => {
    const modules: FormationModule[] = [];
    const shelf = kind === "shelf";
    const { length, depth, height, cellSize: cell, density: chance, relief: minRelief, maxRelief, pieces } = profile[kind];
    const [minPieces, maxPieces] = pieces;
    const reach = Math.hypot(length / 2, depth) + 2, channel = shelf ? 210 : 220;
    const gullyGap = shelf ? 4 : 0.5;
    const shifts = shelf ? [0, -2, 2, -4, 4] : [0, -2, 2];
    const samples = Math.ceil(cell / (shelf ? 10 : 5)), step = cell / samples;
    const turn = shelf ? SHELF_TURN : LEDGE_TURN;
    let count = 0;
    const fit = (at: WorldPoint, heading: number, group: readonly SeatedFormation[], ledgeBed?: number) => {
      const formation = `${kind}-${count + 1}`;
      const part: FormationModule = { id: `geo-${formation}-${group.length + 1}`, formation, kind, model: kind,
        center: at, yaw: angleDelta(heading, 0), length, depth, height, ...(ledgeBed ? { ledgeBed } : {}) };
      const r = relief(part, -depth, shelf ? 0.3 : FORMATION_FRONT);
      if (r < (shelf ? minRelief : 0.35) || r > maxRelief
        || clearance(...at) < reach || gullyDistance(at) < gullyGap) return undefined;
      if (shelf) {
        const bench = benchAt(at);
        if (!bench || !formationCorners(part).every((p) => insideBench(bench, p, offset) && gullyDistance(p) >= gullyGap)) return undefined;
      }
      const box = orientedBox(formationFootprint(part));
      if (occupied.some((other) => boxesWithin(box, other, 4))
        || cliffFronts.some((front) => boxesWithin(box, front, 0))) return undefined;
      const seat = formationSeat(part, h);
      if (!seat) return undefined;
      const last = group.at(-1);
      const ceiling = ledgeBed ? Math.min(...group.filter((p) => !p.ledgeBed).map((p) => p.y)) - 0.45 : Infinity;
      const targets = last && !ledgeBed ? [0.2, -0.2, 0.28, -0.28, 0.11, -0.11].map((dy) => last.y + dy) : [];
      for (const [low, high] of seat.ranges) {
        const hi = Math.min(high, ceiling);
        if (low > hi) continue;
        const margin = Math.min(shelf ? 0.075 : 0.025, (hi - low) / 2);
        for (const target of [shelf ? hi - margin : (low + hi) / 2, ...targets]) {
          const y = clamp(target, low + margin, hi - margin);
          const placed = { ...part, topLift: y - seat.base, y };
          if (seat.fits(y) && (shelf ? shelfStepFits(placed, group, true) : ledgeBed || ledgeStepFits(y, group))
            && (!shelf || footprintEvery(part, (p) => gullyDistance(p) >= gullyGap))) return placed;
        }
      }
      return undefined;
    };
    const grow = (group: readonly SeatedFormation[], side: number) => {
      const first = group[0]!, last = group.at(-1)!;
      const frame = shelf ? last : first;
      const drift = dot([last.center[0] - frame.center[0], last.center[1] - frame.center[1]], downhill(frame.yaw));
      for (const u of shelf ? [10, 9.5, 10.5] : [4.9, 4.4, 5.4]) {
        for (const v of shelf ? [0, -0.75, 0.75, -1.5, 1.5] : [0, -0.4, 0.4, -0.8, 0.8]) {
          if (!shelf && Math.abs(v - drift) > 0.8 + 1e-9) continue;
          const at = formationPoint({ center: last.center, yaw: frame.yaw }, side * u, v - drift);
          const preferred = clamp(angleDelta(shelf ? localYaw(at) : contour(at), frame.yaw), -turn, turn);
          for (const delta of new Set([preferred, 0, -turn / 2, turn / 2, -turn, turn])) {
            const yaw = frame.yaw + delta;
            if (Math.abs(angleDelta(yaw, last.yaw)) > turn + 1e-9 || Math.abs(delta - preferred) > turn) continue;
            const part = fit(at, yaw, group);
            if (part) return part;
          }
        }
      }
      return undefined;
    };
    for (let j = Math.floor(bounds.min[1] / cell); j < bounds.max[1] / cell; j += 1) {
      for (let i = Math.floor(bounds.min[0] / cell); i < bounds.max[0] / cell; i += 1) {
        if (occupied.length + maxPieces > MAX_GEOLOGY_FORMATIONS) return modules;
        if (roll(seed, i, j, channel) >= chance * (factorsAt((i + 0.5) * cell, (j + 0.5) * cell)?.[kind] ?? 1) * density) continue;
        const share = roll(seed, i, j, channel + 1), side = roll(seed, i, j, channel + 2) < 0.5 ? -1 : 1;
        const rowSize = shelf ? minPieces + Math.floor(share * (maxPieces - minPieces + 1)) : Math.min(maxPieces, share < 0.5 ? 2 : 3);
        const nextBed = !shelf && roll(seed, i, j, channel + 3) < 0.55;
        const lowerSize = nextBed ? Math.min(maxPieces - rowSize, rowSize - 1, roll(seed, i, j, channel + 6) < 0.5 ? 1 : 2) : 0;
        const inCell = ([x, z]: WorldPoint) => Math.floor(x / cell) === i && Math.floor(z / cell) === j;
        const dx = roll(seed, i, j, channel + 4) * step, dz = roll(seed, i, j, channel + 5) * step;
        const grid = Array.from({ length: samples ** 2 }, (_, k): WorldPoint => {
          const row = Math.floor(k / samples);
          return [i * cell + ((k % samples + 3 * row) % samples) * step + dx, j * cell + row * step + dz];
        });
        const ends = shelf ? [] : cliffEnds.filter(inCell);
        let best: SeatedFormation[] = [];
        let bestOpening = -Infinity;
        let fullRows = 0;
        search: for (const point of [...ends, ...grid]) {
          const bench = benchAt(point), shoulder = gullyDistance(point);
          if (shoulder < gullyGap || (!bench && (shelf || shoulder > 7)) || clearance(...point) < reach - 4) continue;
          const heading = shelf ? localYaw(point) : contour(point, bench);
          for (const shift of shifts) {
            const at = along(point, downhill(heading), shift);
            if (!inCell(at)) continue;
            const yaw = shelf ? localYaw(at) : contour(at);
            if (!shelf) {
              const r = relief({ center: at, yaw }, -5, 2);
              if (r < minRelief || r > maxRelief || (gullyDistance(at) > 7 && (!benchAt(at) || r >= profile.cliff.relief))) continue;
            }
            const headings = shelf ? [yaw, yaw - 6 * DEG, yaw + 6 * DEG] : [yaw];
            for (const angle of headings) {
              const first = fit(at, angle, []);
              if (!first) continue;
              let fullRow = false;
              for (const direction of rowSize === 1 ? [side] : [side, -side]) {
                const group = [first];
                while (group.length < rowSize) {
                  const next = grow(group, direction);
                  if (!next) break;
                  group.push(next);
                }
                const upper = group.length;
                for (let k = 0; k < upper - 1 && group.length < upper + lowerSize; k += 1) {
                  const frame = { center: group[k]!.center, yaw: first.yaw };
                  for (const p of [2.5, 2, 3.2].flatMap((u) => [2.3, 2, 2.6].map((v) => formationPoint(frame, direction * u, v)))) {
                    const yaw = first.yaw + clamp(angleDelta(contour(p), first.yaw), -turn, turn);
                    const piece = fit(p, yaw, group, k + 1);
                    if (piece) { group.push(piece); break; }
                  }
                }
                if (group.length >= best.length) {
                  const opening = shelf ? group.reduce((sum, part) => sum + shelfOpening(part), 0) : 0;
                  if (group.length > best.length || opening > bestOpening) {
                    best = group;
                    bestOpening = opening;
                  }
                }
                if (!shelf && best.length === rowSize + lowerSize) break search;
                fullRow ||= group.length === rowSize;
              }
              if (shelf && fullRow && ++fullRows === 6) break search;
            }
          }
          if (ends.includes(point) && best.length >= minPieces) break;
        }
        if (best.length < minPieces) continue;
        count += 1;
        const group = best.map(({ y: _y, ...part }) => part);
        modules.push(...group);
        occupied.push(...occupancy(group));
      }
    }
    return modules;
  };
  for (const kind of ["ledge", "shelf"] as const) result.push(...search(kind));
}
