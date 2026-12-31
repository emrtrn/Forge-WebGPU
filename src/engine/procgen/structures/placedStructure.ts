// A wall, a flight of steps, a fence or a paved area as an actor of its own (`forge.structure`, buildings plan PB1): the same
// stones, copings and treads as a road's (wall.ts, steps.ts), but made from its measures alone, without the ground.
// Local metres: X runs along a wall and across a flight, Y is up from its foot, +Z is a wall's face and a flight's way
// up. A wall stands around its origin, a flight begins at it. Every UV is in metres, so a texture has one size on every
// wall however long it is; a fence is made by placedFence.ts, of its style's own surfaces. That is why an actor's scale multiplies the measures (`placedStructureOf`) and not the mesh.
import type { Vec3 } from "../../../core/index.ts";
import type { ColliderPrimitive } from "../../physics/colliderTypes.ts";
import { pointAt } from "../vector.ts";
import type { FencePoint } from "./fenceLine.ts";
import { boundsOf, fenceColliders, type FenceLine } from "./placedFence.ts";
import { box, emptyMesh, Surface, variation } from "./geometry.ts";
import type { Ring } from "./geometry.ts";
import { buildPaving, pavingBounds, pavingColliders } from "./paving.ts";
import { buildSteps, stepRisers } from "./steps.ts";
import type { StructureMesh } from "./structureMesh.ts";

export const PLACED_STRUCTURES = ["wall", "steps", "fence", "paving"] as const;
export type PlacedStructureKind = (typeof PLACED_STRUCTURES)[number];

export interface PlacedStructure {
  readonly kind: PlacedStructureKind;
  /** Wall length/height/depth, step width/rise/run, fence height/depth in Y/Z, or paving skirt depth/kerb width in Y/Z. Metres. */
  readonly size: Vec3;
  /** From a wall's top down to the earth behind it. */
  readonly fillTop: number;
  /** How far that earth falls to the wall's rear. */
  readonly fillDrop: number;
  readonly seed: number;
  /** Fence posts or paving corners in order around the lot. */
  readonly points?: readonly FencePoint[];
  /** The `forge.fenceStyle` of a fence, or of the railings of a flight; null: a plain fence, a bare flight. */
  readonly fence?: string | null;
}

/** Without a material asset; the earth also where the terrain's surface is not at hand. */
export const STRUCTURE_COLORS = { stone: "#8b857a", cap: "#9a948a", earth: "#6d6350", fence: "#8a7355" } as const;

/** The stone part of a wall that holds earth. */
export const WALL_BODY = 0.5;
/** A wall no deeper than this is stone through and through, with two faces. */
const FREE_STANDING = 0.75;
const COPING = 0.15, OVERHANG = 0.045, STONE = 0.72;
/** Treads lie this far above their heights, so the two never share a plane. */
const TREAD_LIFT = 0.02;
const LEAST = 0.05;
/** A flight's railings: over its slope, and in from its sides. */
const RAILING = 0.9, RAILING_INSET = 0.06;
/** The roof of a courtyard gate stays under this, metres over its posts. */
const GATE_TOP = 3;

/** What a component describes at an actor's scale. Fields are read as the schema leaves them. */
export function placedStructureOf(data: Readonly<Record<string, unknown>>, scale: Readonly<Vec3>): PlacedStructure {
  const size = data.size as Vec3;
  const kind = data.kind as PlacedStructureKind, points = data.points as readonly FencePoint[] | undefined;
  const scaledPoints = kind === "fence" || kind === "paving" ? (points ?? []).map(({ at, next, post }): FencePoint => ({
    at: [at[0] * Math.abs(scale[0]), at[1] * Math.abs(scale[1]), at[2] * Math.abs(scale[2])],
    next, ...(kind === "fence" && post === false ? { post } : {}),
  })) : undefined;
  return {
    kind,
    size: [0, 1, 2].map((axis) => Math.max(LEAST, Math.abs(size[axis]! * scale[axis]!))) as Vec3,
    fillTop: data.fillTop as number, fillDrop: data.fillDrop as number, seed: data.seed as number,
    ...(scaledPoints ? { points: scaledPoints } : {}),
    ...((kind === "fence" || kind === "steps") && data.fence ? { fence: data.fence as string } : {}),
  };
}

/** The runs of posts of a fence, or of the railings a flight has at its sides; null for anything else. */
export function placedFenceLine({ kind, size: [width, height, depth], seed, points, fence }: PlacedStructure): FenceLine | null {
  if (kind === "fence") return points && points.length > 1 ? { runs: [points], height, depth, seed } : null;
  if (kind !== "steps" || !fence) return null;
  const first = height / Math.max(1, stepRisers(height)) + TREAD_LIFT, x = width / 2 - RAILING_INSET, end = Math.min(0.12, depth / 4);
  const side = (at: number): FencePoint[] => [{ at: [at, first, end], next: "panel" }, { at: [at, height + TREAD_LIFT, depth - end], next: "open" }];
  return { runs: [side(-x), side(x)], height: RAILING, depth: 0.04, seed };
}

/** What two structures share when they are the same solid. */
export const placedStructureKey = ({ kind, size, fillTop, fillDrop, seed, points, fence }: PlacedStructure): string =>
  JSON.stringify(kind === "paving" ? [kind, size[1], size[2], points?.map(({ at, next }) => [at, next === "panel"]) ?? []]
    : [kind, size, fillTop, fillDrop, seed, ...(points || fence ? [fence ?? null, points ?? []] : [])]);

function wallSection({ size: [length, height, depth], fillTop, fillDrop }: PlacedStructure) {
  const holds = depth > FREE_STANDING;
  const front = depth / 2, back = holds ? front - WALL_BODY : -front;
  const base = height - Math.min(COPING, height / 2);
  const fill = Math.max(LEAST, height - Math.max(0, fillTop));
  return { x: length / 2, height, front, back, rear: -front, base, holds, fill, rearFill: Math.max(LEAST, fill - Math.max(0, fillDrop)) };
}

function buildPlacedWall(wall: PlacedStructure, far: boolean): StructureMesh {
  const mesh = emptyMesh();
  const { x, height, front, back, rear, base, holds, fill, rearFill } = wallSection(wall);
  // Walls side by side do not begin with the same stone.
  const from = 4 * variation(wall.seed, 7), to = from + 2 * x;
  const stone = new Surface("stone", 8), caps = new Surface("masonry", 6 * (far ? 1 : Math.ceil(2 * x / STONE) + 1));
  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, u: number, end: number) => stone.panel(a, b, c, d, false, u, end, 0, 0, 0, 0, true);
  face([-x, 0, front], [x, 0, front], [x, base, front], [-x, base, front], from, to);
  // A return as deep as the wall, so an open end shows stone and not the earth's cut.
  for (const side of [1, -1] as const) {
    const end = (z: number, y: number): Vec3 => [side * x, y, z];
    if (side > 0) face(end(front, 0), end(back, 0), end(back, base), end(front, base), to, to + front - back);
    else face(end(back, 0), end(front, 0), end(front, base), end(back, base), from - front + back, from);
    if (!holds) continue;
    const width = back - rear, low = Math.min(base, fill), rearLow = Math.min(low, rearFill);
    if (side > 0) face(end(back, 0), end(rear, 0), end(rear, rearLow), end(back, low), to + front - back, to + front - back + width);
    else face(end(rear, 0), end(back, 0), end(back, low), end(rear, rearLow), from - front + back - width, from - front + back);
  }
  const bare = holds ? Math.min(base, fill, rearFill) : 0;
  if (bare < base) face([x, bare, back], [-x, bare, back], [-x, base, back], [x, base, back], from, to);

  const section = (at: number, top: number): Ring => [[at, base, front + OVERHANG], [at, top, front + OVERHANG],
    [at, top, holds ? back : back - OVERHANG], [at, base, holds ? back : back - OVERHANG]];
  const count = far ? 1 : Math.max(1, Math.round(2 * x / STONE));
  const joint = (i: number) => i === 0 ? -x : i === count ? x : -x + 2 * x / count * (i + (variation(wall.seed, i) - 0.5) * 0.24);
  for (let i = 0; i < count; i++) {
    const top = far ? height : height - 0.05 * Math.min(1, height) * variation(wall.seed + 71, i);
    const a = joint(i), b = joint(i + 1);
    box(caps, section(a, top), section(b, top), false, true, true, from + a + x, from + b + x);
  }
  mesh.parts.push(stone.finish(), caps.finish());
  if (holds) {
    const earth = new Surface("fill", 2);
    earth.panel([-x, fill, back], [x, fill, back], [x, rearFill, rear], [-x, rearFill, rear], false, from, to, 0, back - rear, 1, 1);
    // Where the ground behind lies lower than the earth.
    earth.panel([x, 0, rear], [-x, 0, rear], [-x, rearFill, rear], [x, rearFill, rear], false, from, to, 0, rearFill, 1, 1);
    mesh.parts.push(earth.finish());
  }
  return mesh;
}

/** It begins with a riser, so every tread lies above the straight ramp of earth it is built on. */
function flightOf({ size: [width, rise, run], seed }: PlacedStructure) {
  const first = rise / Math.max(1, stepRisers(rise));
  return buildSteps({ from: [0, first + TREAD_LIFT, 0], to: [0, rise + TREAD_LIFT, run], width }, { style: "stone", ground: () => 0, seed });
}

/** Without its fence or railings (placedFence.ts). `far`: for a proxy seen from a distance; the coping is one stone. Its `collision` is not filled in: `placedStructureColliders`. */
export function buildPlacedStructure(structure: PlacedStructure, detail: "near" | "far" = "near"): StructureMesh {
  if (structure.kind === "fence") return emptyMesh();
  if (structure.kind === "paving") return buildPaving(structure.points ?? [], structure.size[1], structure.size[2], detail === "far");
  return structure.kind === "wall" ? buildPlacedWall(structure, detail === "far") : flightOf(structure);
}

/** Walking uses the drawn triangles: a convex prism's AABB would flatten its slope. */
export function placedStructureMovementMesh(structure: PlacedStructure): { vertices: Vec3[]; indices: number[] } | undefined {
  if (structure.kind !== "paving") return undefined;
  const vertices: Vec3[] = [], indices: number[] = [];
  for (const part of buildPlacedStructure(structure).parts) {
    const base = vertices.length;
    for (let i = 0; i < part.positions.length / 3; i++) vertices.push(pointAt(part.positions, i));
    for (const index of part.indices) indices.push(base + index);
  }
  return { vertices, indices };
}

/** Local bounds. */
export function placedStructureBounds({ kind, size: [x, y, z], points, fence }: PlacedStructure): { min: Vec3; max: Vec3 } {
  if (kind === "paving") return pavingBounds(points ?? [], y);
  if (kind === "fence") {
    if (!points?.length) return { min: [-0.5, 0, -0.5], max: [0.5, y, 0.5] };
    const [min, max] = boundsOf(points.map(({ at }) => at)), out = z / 2 + 0.3;
    const top = Math.max(y + 0.3, points.some(({ next }) => next === "gate") ? GATE_TOP : 0);
    return { min: [min[0] - out, min[1] - 0.4, min[2] - out], max: [max[0] + out, max[1] + top, max[2] + out] };
  }
  if (fence) return { min: [-x / 2 - 0.05, -0.4, -0.05], max: [x / 2 + 0.05, y + RAILING + 0.2, z + 0.05] };
  return kind === "wall"
    ? { min: [-x / 2, 0, -z / 2 - OVERHANG], max: [x / 2, y, z / 2 + OVERHANG] }
    : { min: [-x / 2, -0.25, -0.03], max: [x / 2, y + TREAD_LIFT, z] };
}

/** The solids a body meets: a wall's stone and the earth behind it, one block per tread. */
export function placedStructureColliders(structure: PlacedStructure): ColliderPrimitive[] {
  if (structure.kind === "paving") return pavingColliders(structure.points ?? [], structure.size[1], structure.size[2]);
  const line = placedFenceLine(structure), railings = line ? fenceColliders(line) : [];
  if (structure.kind === "fence") return railings;
  if (structure.kind === "steps") {
    const { points } = flightOf(structure).collision;
    const blocks: ColliderPrimitive[] = [...railings];
    // `solid` keeps eight corners per tread.
    for (let i = 0; i < points.length; i += 24) {
      const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
      for (let k = i; k < i + 24; k++) {
        const axis = (k - i) % 3;
        min[axis] = Math.min(min[axis]!, points[k]!);
        max[axis] = Math.max(max[axis]!, points[k]!);
      }
      blocks.push({ shape: "box", size: [0, 1, 2].map((a) => max[a]! - min[a]!) as Vec3, center: [0, 1, 2].map((a) => (max[a]! + min[a]!) / 2) as Vec3 });
    }
    return blocks;
  }
  const { x, height, front, back, rear, holds, fill, rearFill } = wallSection(structure);
  const body: ColliderPrimitive = { shape: "box", size: [2 * x, height, front - back], center: [0, height / 2, (front + back) / 2] };
  if (!holds) return [body];
  const points = [-x, x].flatMap((at): Vec3[] => [[at, 0, back], [at, fill, back], [at, rearFill, rear], [at, 0, rear]]);
  const top = Math.max(fill, rearFill);
  return [body, { shape: "convex", points, size: [2 * x, top, back - rear], center: [0, top / 2, (back + rear) / 2] }];
}
