/**
 * The gardens of a settlement (PSL.14): what stands in each fenced lot and where. A lot gets a path from its gate
 * to its door, with a few low steps where the ground is steep, and one of a handful of sets: fruit trees, a
 * vegetable bed, an arbour, or nothing but grass. The ground stays as it is; what does not fit is left out, and
 * neighbours never get the same set while another one fits. Pure and deterministic.
 */
import { stepRisers } from "../procgen/structures/steps.ts";
import { sourceDistance, type DistanceSource } from "./field.ts";
import { stablePick } from "./generatedModels.ts";
import type { WorldPoint } from "./normalize.ts";

/** Flat ground of a vegetable bed and of an arbour: across, along, metres. */
export const BED_SIZE = [2, 4] as const;
export const ARBOUR_SIZE = [3, 4] as const;

const PATH_WIDTH = [1.2, 1.5] as const;
/** The path starts this far outside the gate, under the road's own edge. */
const PATH_LEAD = 1;
/** How far a path may swing off the straight line, metres. */
const PATH_BEND = 0.2;
const STONE_SHARE = 0.45;
/** A shorter path would show as a lone patch of stones, metres. */
const STONE_LENGTH = 3;
/** A metre of path steeper than this gets steps. */
const STEEP = 0.25;
/** Clear of the gate's leaves and of the house's own doorstep, metres. */
const FLIGHT_CLEAR = [0.3, 1.4] as const;
const STEP = 0.1;
/** The furthest a flight moves down for a hump, metres. */
const MAX_SHIFT = 0.6;
const GRID = 0.5;
/** Neighbouring gardens' outlines come this close, metres. */
const NEIGHBOUR = 1.5;

/** What a place is searched for; a shade tree belongs to the yard behind a row (`rearYard.ts`). */
type Item = "tree" | "bed" | "arbour" | "shade";
/** Per set its part of the lots on a through road and in an old quarter, whose lots hold one thing at most. */
const SETS: readonly { readonly items: readonly Item[]; readonly share: readonly [number, number] }[] = [
  { items: ["tree"], share: [0.22, 0.5] },
  { items: ["tree", "tree"], share: [0.15, 0] },
  { items: ["bed", "tree"], share: [0.2, 0] },
  { items: ["bed"], share: [0.1, 0.2] },
  { items: ["arbour", "tree"], share: [0.13, 0] },
  { items: ["arbour"], share: [0.05, 0.05] },
  { items: [], share: [0.15, 0.25] },
];
/** Metres to the fence and to everything else on the lot, the steepest ground, and how far it may leave its plane. */
interface Room { readonly fence: number; readonly other: number; readonly slope: number; readonly uneven: number }
const ROOM: Record<Item, Room> = {
  tree: { fence: 1.5, other: 1, slope: 0.35, uneven: Infinity },
  bed: { fence: 0.5, other: 0.4, slope: 0.15, uneven: 0.08 },
  arbour: { fence: 0.4, other: 0.2, slope: 0.12, uneven: 0.15 },
  shade: { fence: 1.8, other: 4, slope: 0.3, uneven: Infinity },
};
/** Between two things of a garden, metres; a tree counts from its trunk. */
const BETWEEN: Record<Item, Record<Item, number>> = {
  tree: { tree: 3.5, bed: 1.8, arbour: 2.5, shade: 6 }, bed: { tree: 1.8, bed: 1, arbour: 0.8, shade: 4 },
  arbour: { tree: 2.5, bed: 0.8, arbour: 1, shade: 5 }, shade: { tree: 6, bed: 4, arbour: 5, shade: 10 },
};

export interface YardLot {
  readonly id: string;
  readonly outline: readonly WorldPoint[];
  /** In an old quarter: a small lot. */
  readonly quarter: boolean;
  /** Towards the street. */
  readonly face: WorldPoint;
  /** The trodden ground round the house. */
  readonly soil: readonly WorldPoint[];
  /** The gate, or the gap left where one could not hang. */
  readonly gate: WorldPoint | null;
  readonly door: WorldPoint;
  /** The house already has steps down to its street, on the way to the door. */
  readonly stairs?: boolean;
  /** Roads, other buildings, street furniture near the lot. */
  readonly obstacles: readonly DistanceSource[];
}

export interface YardFlight { readonly foot: WorldPoint; readonly head: WorldPoint; readonly low: number; readonly high: number; readonly width: number }
export interface YardPath {
  readonly surface: "soil" | "stone";
  readonly outline: WorldPoint[];
  readonly flights: YardFlight[];
  /** The stretches between the flights, side by side from the gate on: left and right points. */
  readonly stretches: (readonly [WorldPoint, WorldPoint])[][];
}
export interface YardItem {
  readonly kind: Item | "bench" | "crates";
  readonly at: WorldPoint;
  /** Unit vector along the longer side; a tree's has no meaning. */
  readonly along: WorldPoint;
  /** Its ground; empty for a tree. */
  readonly polygon: WorldPoint[];
  /** Where it does not stand on the ground itself: on stones. */
  readonly level?: number;
}
/** One `freeGround` found a place for. */
type PlacedItem = YardItem & { readonly kind: Item };
export interface Yard { readonly lot: string; readonly path: YardPath | null; readonly items: YardItem[] }

type Height = (x: number, z: number) => number | null;

export function planYards(lots: readonly YardLot[], seed: number, height: Height): Yard[] {
  const given = [0, 1].map(() => SETS.map(() => 0));
  const counts = [0, 1].map(quarter => lots.filter(lot => Number(lot.quarter) === quarter).length);
  const chosen = new Map<string, number>();
  const taken = [0, 0];
  return lots.map((lot) => {
    const pick = (what: string): number => stablePick(`${seed}/yard/${lot.id}/${what}`);
    const path = lot.gate ? planPath(lot.gate, lot.door, !!lot.stairs, pick, height) : null;
    const garden = freeGround(lot, path, height);
    const kind = Number(lot.quarter), beside = new Set(lots.flatMap((other) => {
      const set = chosen.get(other.id);
      return set !== undefined && outlinesMeet(lot.outline, other.outline) ? [set] : [];
    }));
    // The set furthest behind its part goes first, with a little chance, so the parts hold in a small village too.
    taken[kind]! += 1;
    const order = SETS.map(({ share }, set) => ({ set, due: share[kind]! === 0 ? -Infinity
      : (share[kind]! * taken[kind]! - given[kind]![set]!) + pick(`set/${set}`) * Math.min(0.5, counts[kind]! * 0.05) }))
      .filter(({ due }) => due > -Infinity).sort((a, b) => b.due - a.due || a.set - b.set).map(({ set }) => set);
    for (const set of [...order.filter(set => !beside.has(set)), ...order.filter(set => beside.has(set))]) {
      const items = garden.place(SETS[set]!.items, pick);
      if (!items) continue;
      chosen.set(lot.id, set);
      given[kind]![set]! += 1;
      return { lot: lot.id, path, items };
    }
    return { lot: lot.id, path, items: [] };
  });
}

/** The free ground of a lot on a grid along its house, and places on it. */
export function freeGround(lot: Pick<YardLot, "outline" | "face" | "door" | "soil" | "obstacles">, path: YardPath | null, height: Height) {
  const [fx, fz] = lot.face, [ox, oz] = lot.door;
  const at = (u: number, v: number): WorldPoint => [ox + fz * u - fx * v, oz - fx * u - fz * v];
  const local = lot.outline.map(([x, z]): WorldPoint => [(x - ox) * fz - (z - oz) * fx, -(x - ox) * fx - (z - oz) * fz]);
  const low = [0, 1].map(k => Math.floor(Math.min(...local.map(p => p[k]!)) / GRID)), high = [0, 1].map(k => Math.ceil(Math.max(...local.map(p => p[k]!)) / GRID));
  const columns = high[0]! - low[0]! + 1, rows = high[1]! - low[1]! + 1;
  const inside: DistanceSource = { kind: "polygon", polygon: lot.outline }, fence: DistanceSource = { kind: "polyline", points: [...lot.outline, lot.outline[0]!] };
  const others: DistanceSource[] = [{ kind: "polygon", polygon: lot.soil }, ...lot.obstacles, ...(path ? [{ kind: "polygon" as const, polygon: path.outline }] : [])];
  const cells = Array.from({ length: columns * rows }, (_, i) => {
    const p = at((low[0]! + i % columns) * GRID, (low[1]! + Math.floor(i / columns)) * GRID);
    if (sourceDistance(p, inside) > 0) return null;
    const h = height(p[0], p[1]);
    return h === null ? null : { p, h, fence: sourceDistance(p, fence), other: Math.min(...others.map(source => sourceDistance(p, source))) };
  });
  const cell = (i: number, j: number) => i < 0 || j < 0 || i >= columns || j >= rows ? null : cells[j * columns + i]!;

  /** The ground of half sizes `a`, `b` cells round a cell: its steepness, or null where it is not free. */
  const free = (i: number, j: number, a: number, b: number, room: Room): number | null => {
    for (let v = -b; v <= b; v += 1) for (let u = -a; u <= a; u += 1) {
      const c = cell(i + u, j + v);
      if (!c || c.fence < room.fence || c.other < room.other) return null;
    }
    const [l, r, n, f] = [cell(i - a, j)!, cell(i + a, j)!, cell(i, j - b)!, cell(i, j + b)!];
    const du = (r.h - l.h) / (2 * a), dv = (f.h - n.h) / (2 * b), middle = (l.h + r.h + n.h + f.h) / 4;
    const slope = Math.hypot(du, dv) / GRID;
    if (slope >= room.slope) return null;
    for (let v = -b; v <= b; v += 1) for (let u = -a; u <= a; u += 1) {
      if (Math.abs(cell(i + u, j + v)!.h - middle - du * u - dv * v) > room.uneven) return null;
    }
    return slope;
  };
  const find = (kind: Item, placed: readonly PlacedItem[], pick: (what: string) => number): PlacedItem | null => {
    const trunk = kind === "tree" || kind === "shade";
    const size = kind === "bed" ? BED_SIZE : kind === "arbour" ? ARBOUR_SIZE : [1, 1] as const;
    const halves = [size[0] / GRID / 2, size[1] / GRID / 2] as const;
    let best: PlacedItem | null = null, least = Infinity;
    for (let j = 0; j < rows; j += 1) for (let i = 0; i < columns; i += 1) for (const turned of trunk ? [false] : [false, true]) {
      const [a, b] = turned ? [halves[1], halves[0]] : halves, slope = free(i, j, a, b, ROOM[kind]);
      if (slope === null) continue;
      const centre = cell(i, j)!, { p } = centre, chance = pick(`${kind}/${placed.length}/${i}/${j}/${turned}`);
      // A bed takes the flattest ground, a shade tree leaves level ground for its bench, an arbour stands by the house, a tree anywhere.
      const score = kind === "bed" ? slope + chance * 0.03 : kind === "shade" ? slope * 4 + chance * 0.5 : kind === "arbour" ? sourceDistance(p, others[0]!) + slope * 5 + chance : chance;
      if (score >= least) continue;
      const corner = (u: number, v: number): WorldPoint => [p[0] + fz * u * a * GRID - fx * v * b * GRID, p[1] - fx * u * a * GRID - fz * v * b * GRID];
      const polygon = trunk ? [] : [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
      if (placed.some(other => itemDistance({ at: p, polygon }, other) < BETWEEN[kind][other.kind])) continue;
      least = score;
      best = { kind, at: p, along: turned ? [fz, -fx] : [-fx, -fz], polygon };
    }
    return best;
  };
  return {
    /** Every item of a set, or null when one of them has no place. */
    place(items: readonly Item[], pick: (what: string) => number): PlacedItem[] | null {
      const placed: PlacedItem[] = [];
      for (const kind of items) {
        const item = find(kind, placed, pick);
        if (!item) return null;
        placed.push(item);
      }
      return placed;
    },
  };
}

function itemDistance(a: Pick<YardItem, "at" | "polygon">, b: Pick<YardItem, "at" | "polygon">): number {
  const source = ({ at, polygon }: Pick<YardItem, "at" | "polygon">): DistanceSource => polygon.length ? { kind: "polygon", polygon } : { kind: "point", position: at };
  const points = ({ at, polygon }: Pick<YardItem, "at" | "polygon">) => polygon.length ? [at, ...polygon] : [at];
  return Math.min(...points(a).map(p => sourceDistance(p, source(b))), ...points(b).map(p => sourceDistance(p, source(a))));
}

function outlinesMeet(a: readonly WorldPoint[], b: readonly WorldPoint[]): boolean {
  const near = (points: readonly WorldPoint[], polygon: readonly WorldPoint[]) => points.some(p => sourceDistance(p, { kind: "polygon", polygon }) < NEIGHBOUR);
  return near(a, b) || near(b, a);
}

/** From just outside the gate to the door, in a slight bow. */
function planPath(gate: WorldPoint, door: WorldPoint, stairs: boolean, pick: (what: string) => number, height: Height): YardPath {
  const between = ([from, to]: readonly [number, number], t: number) => from + (to - from) * t;
  const width = between(PATH_WIDTH, pick("width")), bend = between([-PATH_BEND, PATH_BEND], pick("bend"));
  const length = Math.hypot(door[0] - gate[0], door[1] - gate[1]) || 1;
  const [dx, dz] = [(door[0] - gate[0]) / length, (door[1] - gate[1]) / length];
  const at = (along: number, side: number): WorldPoint => {
    const t = Math.min(1, Math.max(0, along / length)), off = Math.sin(t * Math.PI) * bend + side * width / 2;
    return [gate[0] + dx * along - dz * off, gate[1] + dz * along + dx * off];
  };
  // The highest ground across the path, so a hump on one side does not cover the treads.
  const ground = (along: number) => {
    const across = [-1, 0, 1].map(side => height(...at(along, side)));
    return across.includes(null) ? null : Math.max(...across as number[]);
  };
  const first = FLIGHT_CLEAR[0], last = length - FLIGHT_CLEAR[1];
  const runs = (stairs ? [] : steepSpans(ground, first, last)).map(span => flightOn(ground, span, first, last))
    .filter((run, i, all) => i === 0 || run.from >= all[i - 1]!.to);
  const spans = runs.map(({ from, to }): [number, number] => [from, to]);
  const flights = runs.map(({ from, to, start, end }): YardFlight => (start <= end
    ? { foot: at(from, 0), head: at(to, 0), low: start, high: end, width }
    : { foot: at(to, 0), head: at(from, 0), low: end, high: start, width }));
  const sides = (along: number) => [at(along, -1), at(along, 1)] as const;
  const stops = (from: number, to: number, spacing: number) => {
    const count = Math.max(1, Math.ceil((to - from) / spacing));
    return Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);
  };
  const ends = [0, ...spans.flat(), length], whole = stops(-PATH_LEAD, length, 0.8).map(sides);
  return {
    surface: !stairs && length >= STONE_LENGTH && pick("surface") < STONE_SHARE ? "stone" : "soil", flights,
    outline: [...whole.map(([left]) => left), ...whole.map(([, right]) => right).reverse()],
    stretches: Array.from({ length: ends.length / 2 }, (_, i) => [ends[i * 2]!, ends[i * 2 + 1]!] as const)
      .filter(([from, to]) => to - from > 0.3).map(([from, to]) => stops(from, to, 0.4).map(sides)),
  };
}

/**
 * A flight over a steep span: moved down the slope until no ground stands above its line, with its first tread in
 * front of the slope, so every tread ends where the ground reaches it.
 */
function flightOn(ground: (along: number) => number | null, [a, b]: readonly [number, number], first: number, last: number) {
  const start = ground(a)!, end = ground(b)!, slope = (end - start) / (b - a);
  let over = 0;
  for (let along = a; along <= b; along += STEP) over = Math.max(over, (ground(along) ?? -Infinity) - start - slope * (along - a));
  const shift = Math.min(MAX_SHIFT, over / Math.abs(slope)), tread = (b - a) / stepRisers(Math.abs(end - start));
  return slope > 0
    ? { from: Math.max(first, a - shift - tread), to: b - shift, start, end }
    : { from: a + shift, to: Math.min(last, b + shift + tread), start, end };
}

/** Where a metre of the way climbs or falls by more than `STEEP`; spans that touch are one. */
export function steepSpans(height: (along: number) => number | null, from: number, to: number): [number, number][] {
  const spans: [number, number][] = [], count = Math.floor((to - from - 1) / STEP + 1e-9);
  for (let i = 0; i <= count; i += 1) {
    const start = from + i * STEP, a = height(start), b = height(start + 1);
    if (a === null || b === null || Math.abs(b - a) <= STEEP) continue;
    const last = spans.at(-1);
    if (last && start <= last[1]) last[1] = start + 1;
    else spans.push([start, start + 1]);
  }
  return spans;
}
