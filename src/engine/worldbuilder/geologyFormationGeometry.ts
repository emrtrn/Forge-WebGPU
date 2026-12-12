import { SHELF_PLATFORM_DROP } from "../procgen/rock/strataParams.ts";
import type { GeologyFormation, GeologyFormationKind } from "../terrain/terrainGeology.ts";
import type { BenchFootprint } from "./geologyBench.ts";
import type { FormationModel } from "./geologyProfile.ts";
import { geologyHash } from "./noise.ts";
import type { WorldPoint } from "./normalize.ts";

export interface FormationModule {
  id: string;
  formation: string;
  kind: GeologyFormationKind;
  model: FormationModel;
  /** Top front centre, in world metres. */
  center: WorldPoint;
  yaw: number;
  length: number;
  depth: number;
  height: number;
  topLift?: number;
  coastal?: { role: "cliff"; toe: WorldPoint; crest: WorldPoint }
    | { role: "lip" | "slab" | "horn" | "bluff"; sea: number };
  /** Lower ledge bed, indexed by the first upper slab it tucks under (one-based). */
  ledgeBed?: number;
}

export type SeatedFormation = FormationModule & { y: number };
export type SampleHeight = (x: number, z: number) => number | null;
export type Site = { at: WorldPoint; yaw: number; relief: number };
export const angleDelta = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));
export const downhill = (yaw: number): WorldPoint => [Math.sin(yaw), Math.cos(yaw)];
export const along = ([x, z]: WorldPoint, [dx, dz]: WorldPoint, metres: number): WorldPoint => [x + dx * metres, z + dz * metres];
export const strike = (yaw: number): WorldPoint => [Math.cos(yaw), -Math.sin(yaw)];
export const roll = (seed: number, i: number, j: number, channel: number): number => geologyHash(seed, i, j, channel) / 2 ** 32;
export const FORMATION_FRONT = 0.5;
const EDGE_SAMPLES = [-1, -0.5, 0, 0.5, 1];

export function formationPoint({ center: [x, z], yaw }: Pick<FormationModule, "center" | "yaw">, u: number, v: number): WorldPoint {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x + c * u + s * v, z - s * u + c * v];
}

export function formationFootprint(module: FormationModule, rear = -module.depth): GeologyFormation {
  return { kind: module.kind, center: formationPoint(module, 0, (FORMATION_FRONT + rear) / 2),
    halfExtents: [module.length / 2, (FORMATION_FRONT - rear) / 2], yaw: module.yaw };
}

/** Average the first uphill crossings of the main platform on the final ground. */
export function shelfSoilLine(module: SeatedFormation, heightAt: SampleHeight): number {
  const platform = module.y - SHELF_PLATFORM_DROP;
  const crossing = (u: number): number => {
    let v = -2.6;
    let ground = heightAt(...formationPoint(module, u, v));
    if (ground === null || ground >= platform) return v;
    while (v > -8) {
      const nextV = Math.max(-8, v - 0.2);
      const nextGround = heightAt(...formationPoint(module, u, nextV));
      if (nextGround === null) return v;
      if (nextGround >= platform) return v + (nextV - v) * (platform - ground) / (nextGround - ground);
      v = nextV;
      ground = nextGround;
    }
    return v;
  };
  const sum = EDGE_SAMPLES.reduce((total, u) => total + crossing(u * module.length / 2), 0);
  return Math.max(-8, Math.min(-3, sum / EDGE_SAMPLES.length));
}

export function formationCorners(module: FormationModule): WorldPoint[] {
  const hx = module.length / 2;
  return [formationPoint(module, -hx, -module.depth), formationPoint(module, hx, -module.depth),
    formationPoint(module, hx, FORMATION_FRONT), formationPoint(module, -hx, FORMATION_FRONT)];
}

export function insideBench({ bench, c, s }: BenchFootprint, [x, z]: WorldPoint, [ox, oz]: WorldPoint): boolean {
  const u = x - ox - bench.center[0], v = z - oz - bench.center[1];
  return ((c * v - s * u) / bench.radii[0]) ** 2 + ((c * u + s * v) / bench.radii[1]) ** 2 <= 1;
}

export function footprintEvery(module: FormationModule, visit: (point: WorldPoint) => boolean): boolean {
  const hx = module.length / 2, depth = module.depth + FORMATION_FRONT;
  const nx = Math.ceil(module.length), nz = Math.ceil(depth);
  for (let i = 0; i <= nx; i += 1) {
    for (let j = 0; j <= nz; j += 1) {
      if (!visit(formationPoint(module, (2 * i / nx - 1) * hx, FORMATION_FRONT - depth * j / nz))) return false;
    }
  }
  return true;
}

const SEATING: Record<Exclude<GeologyFormationKind, "shelf">, {
  face: readonly [number, number]; mid: number; back: readonly [number, number];
  lift: number; foot: number; buryBody: boolean;
}> = {
  cliff: { face: [1.5, 7], mid: 0.35, back: [-Infinity, 2], lift: -0.05, foot: 0.5, buryBody: false },
  outcrop: { face: [1.2, 3.2], mid: -0.1, back: [-Infinity, Infinity], lift: 0.15, foot: 0.5, buryBody: true },
  ledge: { face: [0.5, 1.6], mid: 0.1, back: [-Infinity, Infinity], lift: 0, foot: 0, buryBody: true },
};

type Height = (x: number, z: number) => number;
type ExposureModule = Pick<FormationModule, "center" | "yaw" | "length" | "depth"> & { kind: Exclude<GeologyFormationKind, "shelf"> };

function heightRow(module: Omit<ExposureModule, "kind">, height: Height, v: number): number[] {
  return EDGE_SAMPLES.map((u) => height(...formationPoint(module, u * module.length / 2, v)));
}

export function exposure(module: ExposureModule, height: Height) {
  const rule = SEATING[module.kind];
  const front = heightRow(module, height, FORMATION_FRONT);
  if (module.kind === "ledge") front.push(...heightRow(module, height, 0));
  const mid = Math.max(...heightRow(module, height, -module.depth / 2));
  const back = heightRow(module, height, -module.depth);
  const backMin = Math.min(...back);
  return {
    back: backMin,
    low: Math.max(Math.max(...front) + rule.face[0], mid - rule.mid, Math.max(...back) - rule.back[1]),
    high: Math.min(Math.min(...front) + rule.face[1], backMin - rule.back[0]),
  };
}

export function isPlatform(kind: GeologyFormationKind): kind is "shelf" | "ledge" {
  return kind === "shelf" || kind === "ledge";
}

type HeightRange = readonly [low: number, high: number];
interface FormationSeat {
  base: number;
  top: number;
  ranges: HeightRange[];
  fits: (y: number) => boolean;
}

function bodyGround(module: FormationModule, height: Height): number {
  let bottom = Infinity;
  footprintEvery(module, (point) => { bottom = Math.min(bottom, height(...point)); return true; });
  return bottom;
}

function seatInRanges(base: number, lift: number | undefined, candidates: HeightRange[], foot: number): FormationSeat | null {
  const ranges = candidates.map(([low, high]): HeightRange => [low, Math.min(high, foot)])
    .filter(([low, high]) => low <= high && low < foot);
  return ranges.length ? { base, top: lift === undefined ? (ranges[0]![0] + ranges[0]![1]) / 2 : base + lift, ranges,
    fits: (y) => y < foot && ranges.some(([low, high]) => y >= low && y <= high) } : null;
}

function shelfSeat(module: FormationModule, height: Height): FormationSeat | null {
  const sample = (v: number) => EDGE_SAMPLES.map((u) => height(...formationPoint(module, u * (module.length / 2 - 0.8), v)));
  const back = heightRow(module, height, -8);
  const backMin = Math.min(...back);
  const front = sample(0.3).sort((a, b) => a - b);
  // Solve for the remnant height. The rear must bury it and either four-point window can satisfy the front face.
  const apronDrop = SHELF_PLATFORM_DROP + 0.35;
  const high = backMin - 0.05;
  const low = Math.max(Math.max(...back) - 1.5, front[4]! + apronDrop + 0.1);
  const faceBands = [0, 1].map((i): HeightRange => [
    Math.max(low, front[i + 3]! + apronDrop + 0.3), Math.min(high, front[i]! + apronDrop + 1.8),
  ]).filter(([a, b]) => a <= b);
  if (!faceBands.length) return null;
  const middle = sample(-4.4).sort((a, b) => a - b);
  const open = Math.max(middle[2]!, ...sample(-2.6), ...sample(-1.2)) + SHELF_PLATFORM_DROP + 0.02;
  const ranges = faceBands.map(([a, b]): HeightRange => [Math.max(a, open), b]).filter(([a, b]) => a <= b);
  if (!ranges.length) return null;
  const foot = Math.min(bodyGround(module, height), front[0]!) + module.height;
  return seatInRanges(backMin, module.topLift, ranges, foot);
}

function coastalSeat(module: FormationModule, height: Height): FormationSeat | null {
  const coast = module.coastal!;
  const bottom = bodyGround(module, height);
  const front = heightRow(module, height, FORMATION_FRONT);
  const back = heightRow(module, height, -module.depth);
  const rear = Math.min(...back);
  if (coast.role === "cliff") {
    const crest = height(...coast.crest);
    const foot = Math.min(bottom, height(...coast.toe)) + module.height - 0.5;
    // Keep the open rear inside the face, even where a chain turns round a headland.
    const high = Math.min(crest, rear, foot - 0.01);
    const low = Math.max(crest - 0.98, Math.max(...front) + 1.5);
    return seatInRanges(high, 0, [[low, high]], foot);
  }
  if (coast.role === "lip" || coast.role === "slab") {
    // Closed ledges seat on the dry part of the shelf. The lip overhangs the submerged ramp.
    const low = Math.max(...back) + 0.15;
    const high = (coast.role === "lip" ? rear : bottom) + 0.4;
    if (coast.role === "lip" && Math.min(...front) >= coast.sea) return null;
    return seatInRanges(rear, undefined, [[low, high]], bottom + module.height - 0.1);
  }
  const foot = bottom + module.height - 0.5;
  // A closed horn can stand above a flat beach. Bluff pieces tuck back into the slope.
  const high = Math.min(foot - 0.01, coast.role === "horn" ? coast.sea + 1.8 : rear + 0.3);
  const low = Math.max(coast.sea + 0.3, Math.max(...front) + 0.6);
  return seatInRanges(high, 0, [[low, high]], foot);
}

/** Plan and final ground use the same face, rear and burial limits. */
export function formationSeat(module: FormationModule, height: Height): FormationSeat | null {
  if (module.coastal) return coastalSeat(module, height);
  if (module.kind === "shelf") return shelfSeat(module, height);
  const rule = SEATING[module.kind];
  const { back, low, high } = exposure({ ...module, kind: module.kind }, height);
  if (!(low <= high)) return null;
  const footRows = module.kind === "ledge" ? [0, FORMATION_FRONT] : [0, 0.8, 1.6];
  const footGround = Math.min(...footRows.flatMap((v) => heightRow(module, height, v)));
  const foot = Math.min(footGround - rule.foot, rule.buryBody ? bodyGround(module, height) : Infinity) + module.height;
  const range: HeightRange = module.kind === "ledge" ? [Math.max(low, back - 0.16), Math.min(high, back + 0.25)] : [low, high];
  return seatInRanges(back, module.topLift ?? rule.lift, [range], foot);
}
