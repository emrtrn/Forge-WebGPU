import type { ColliderPrimitive } from "../../physics/colliderTypes.ts";
import { MeshBuilder } from "../mesh.ts";
import { shortenDiagonals, triangulatePolygon } from "../triangulate.ts";
import { cross, dot, sub, unit, type Vec3 } from "../vector.ts";
import type { FencePoint } from "./fenceLine.ts";
import { emptyMesh, length, mix } from "./geometry.ts";
import { boundsOf } from "./placedFence.ts";
import type { StructureMesh } from "./structureMesh.ts";

export const PAVING_SIZE: Readonly<Vec3> = [1, 0.6, 0.15];
const KERB_RISE = 0.02;
const CELL_SIZE = 2;
const EPS = 1e-8;

type Triangle = readonly [Vec3, Vec3, Vec3];
type Strip = readonly [Vec3, Vec3, Vec3, Vec3];

const turn = (a: Vec3, b: Vec3, p: Vec3): number =>
  (b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0]);
const samePlan = (a: Vec3, b: Vec3): boolean => Math.hypot(a[0] - b[0], a[2] - b[2]) <= EPS;
const lift = ([x, y, z]: Vec3, dy: number): Vec3 => [x, y + dy, z];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 =>
  [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const up = ([a, b, c]: Triangle): Vec3 => unit(cross(sub(c, a), sub(b, a)));

function distinctCorners(points: readonly FencePoint[]): FencePoint[] {
  const corners: FencePoint[] = [];
  for (const { at, next } of points) {
    if (!at.every(Number.isFinite)) continue;
    const previous = corners.at(-1);
    // A span of zero length has no kerb. Keep the following span's setting.
    if (previous && samePlan(previous.at, at)) corners[corners.length - 1] = { at: previous.at, next };
    else if (!corners.some((corner) => samePlan(corner.at, at))) corners.push({ at, next });
  }
  return corners;
}

function bilinearGrid([a, b, c, d]: Strip) {
  const cols = Math.ceil(Math.max(length(a, b), length(d, c)) / CELL_SIZE);
  const rows = Math.ceil(Math.max(length(a, d), length(b, c)) / CELL_SIZE);
  const vertices: Vec3[] = [], normals: Vec3[] = [], indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    for (let col = 0; col <= cols; col++) {
      const s = col / cols, i = vertices.length;
      vertices.push(lerp(lerp(a, b, s), lerp(d, c, s), t));
      const ds = lerp(sub(b, a), sub(c, d), t), dt = lerp(sub(d, a), sub(c, b), s);
      normals.push(unit(cross(dt, ds)));
      if (row < rows && col < cols) indices.push(i, i + 1, i + cols + 2, i, i + cols + 2, i + cols + 1);
    }
  }
  return { vertices, normals, indices };
}

function pavingPlan(points: readonly FencePoint[], far = false) {
  const corners = distinctCorners(points);
  if (corners.length < 3) return null;
  const authored = corners.map(({ at }) => at), origin = authored[0]!;
  const area = authored.reduce((sum, a, i) => sum + turn(origin, a, authored[(i + 1) % authored.length]!), 0);
  if (Math.abs(area) <= EPS) return null;
  const edges = area > 0 ? corners : corners.map((_, i) => {
    const at = (corners.length - i) % corners.length, previous = (at + corners.length - 1) % corners.length;
    return { at: corners[at]!.at, next: corners[previous]!.next };
  });
  const outline = edges.map(({ at }) => at);
  const indices = triangulatePolygon(outline, 0, 2);
  if (indices.length === 0) return null;
  if (outline.length > 4) shortenDiagonals(outline, indices, 0, 2);
  const turns = outline.map((b, i) => turn(outline[(i + outline.length - 1) % outline.length]!, b, outline[(i + 1) % outline.length]!));
  const convex = turns.every((value) => value >= 0);
  const normal = up([outline[indices[0]!]!, outline[indices[1]!]!, outline[indices[2]!]!]);
  const planar = outline.every((p) => Math.abs(dot(sub(p, origin), normal)) <= EPS);
  const [a, b, c, d] = outline;
  const patch = !far && outline.length === 4 && turns.every((value) => value > EPS)
    ? bilinearGrid([a!, b!, c!, d!]) : { vertices: outline, indices, normals: undefined };
  return { edges, outline, origin, convex, planar, normal, ...patch };
}

type PavingPlan = NonNullable<ReturnType<typeof pavingPlan>>;

function* triangles({ vertices, indices }: PavingPlan): Generator<Triangle> {
  for (let i = 0; i < indices.length; i += 3) yield [vertices[indices[i]!]!, vertices[indices[i + 1]!]!, vertices[indices[i + 2]!]!];
}

function clearance(p: Vec3, a: Vec3, b: Vec3): number {
  const x = p[0] - a[0], z = p[2] - a[2], dx = b[0] - a[0], dz = b[2] - a[2];
  const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - t * dx, z - t * dz);
}

function validStrips(strips: readonly Strip[]): boolean {
  const separates = (a: Strip, b: Strip) => a.some((p, i) => b.every((q) => turn(p, a[(i + 1) % 4]!, q) <= EPS));
  return strips.every((strip, i) =>
    strip.every((p, j) => turn(p, strip[(j + 1) % 4]!, strip[(j + 2) % 4]!) > EPS) &&
    strips.slice(0, i).every((other) => separates(strip, other) || separates(other, strip)));
}

function kerbStrips(outline: readonly Vec3[], width: number): Strip[] {
  const sides = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length]!;
    return { a, b, inward: unit([a[2] - b[2], 0, b[0] - a[0]]) };
  });
  const mitres = sides.map(({ inward }, i): Vec3 => {
    const previous = sides[(i + sides.length - 1) % sides.length]!.inward;
    const divisor = 1 + dot(previous, inward);
    return [(previous[0] + inward[0]) / divisor, 0, (previous[2] + inward[2]) / divisor];
  });
  const inset = (distance: number): Strip[] => {
    const inner = outline.map(([x, y, z], i): Vec3 => [x + distance * mitres[i]![0], y, z + distance * mitres[i]![2]]);
    return sides.map(({ a, b }, i) => [a, b, inner[(i + 1) % inner.length]!, inner[i]!]);
  };
  const strips = inset(width);
  if (validStrips(strips)) return strips;

  // Acute corners and narrow necks can make opposite mitres cross. Keep the inset
  // within the nearest nonincident edge, reducing the width together at every join.
  let reach = Infinity;
  for (const p of outline) {
    for (const { a, b } of sides) if (p !== a && p !== b) reach = Math.min(reach, clearance(p, a, b));
  }
  width = Math.min(width, 0.24 * reach / Math.max(...mitres.map((m) => Math.hypot(...m))));
  return width > EPS ? inset(width) : [];
}

function clip(points: readonly Vec3[], a: Vec3, b: Vec3): Vec3[] {
  const out: Vec3[] = [];
  let previous = points.at(-1), before = previous ? turn(a, b, previous) : 0;
  for (const p of points) {
    const after = turn(a, b, p);
    if (previous && ((before < 0 && after > 0) || (before > 0 && after < 0))) out.push(lerp(previous, p, before / (before - after)));
    if (after >= 0) out.push(p);
    previous = p;
    before = after;
  }
  return out.length < 2 ? out : out.filter((p, i) => !samePlan(p, out[(i + out.length - 1) % out.length]!));
}

function* kerbTops(plan: PavingPlan, strip: Strip, faces: readonly Triangle[]): Generator<readonly Vec3[]> {
  if (plan.planar) {
    const { origin, normal } = plan;
    yield strip.map(([x, , z]): Vec3 => [x, origin[1] - ((x - origin[0]) * normal[0] + (z - origin[2]) * normal[2]) / normal[1], z]);
    return;
  }
  // Clip the drawn triangles so each kerb sits exactly 2 cm above the same surface,
  // including where it crosses a grid diagonal.
  for (const face of faces) {
    const piece = strip.reduce<readonly Vec3[]>((ring, a, i) => clip(ring, a, strip[(i + 1) % strip.length]!), face);
    if (piece.length >= 3 && piece.some((p, i) => turn(piece[0]!, p, piece[(i + 1) % piece.length]!) > EPS)) yield piece;
  }
}

function textureAxes(origin: Vec3, first: Vec3, normal: Vec3) {
  const u = unit(sub(first, origin)), v = unit(cross(u, normal));
  return (p: Vec3): [number, number] => {
    const offset = sub(p, origin);
    return [dot(offset, u), dot(offset, v)];
  };
}

function stonePart(plan: PavingPlan) {
  // All bays share an actor frame. Courses must survive turns, grade changes and reversed winding.
  const builder = new MeshBuilder();
  plan.vertices.forEach((p, i) => builder.addVertex(p, plan.normals?.[i]));
  for (let i = 0; i < plan.indices.length; i += 3) builder.addTriangle(plan.indices[i]!, plan.indices[i + 2]!, plan.indices[i + 1]!);
  return { ...builder.build(), material: "stone" as const, uvs: new Float32Array(plan.vertices.flatMap(([x, , z]) => [x, z])), groundBlend: new Float32Array(plan.vertices.length) };
}

function touchesSide(strip: Strip, side: number, p: Vec3, q: Vec3): boolean {
  const a = strip[side]!, b = strip[(side + 1) % 4]!;
  return Math.abs(turn(a, b, p)) <= EPS && Math.abs(turn(a, b, q)) <= EPS;
}

function masonryPart(plan: PavingPlan, skirtDepth: number, width: number) {
  const builder = new MeshBuilder(), uvs: number[] = [];
  const hasKerb = (edge: number) => plan.edges[(edge + plan.edges.length) % plan.edges.length]!.next === "panel";
  const strips = plan.edges.some(({ next }) => next === "panel") ? kerbStrips(plan.outline, width) : [];
  const faces = plan.planar ? [] : [...triangles(plan)];
  const face = (ring: readonly Vec3[], texture: (p: Vec3, i: number) => [number, number]) => {
    const start = uvs.length / 2;
    ring.forEach((p, i) => { builder.addVertex(p); uvs.push(...texture(p, i)); });
    for (let i = 1; i + 1 < ring.length; i++) {
      if (Math.hypot(...cross(sub(ring[i]!, ring[0]!), sub(ring[i + 1]!, ring[0]!))) > EPS) builder.addTriangle(start, start + i + 1, start + i);
    }
  };
  for (const [i, { at: a }] of plan.edges.entries()) {
    const b = plan.outline[(i + 1) % plan.outline.length]!, strip = hasKerb(i) ? strips[i] : undefined;
    const rise = strip ? KERB_RISE : 0;
    const distance = length(a, b);
    face([lift(a, -skirtDepth), lift(b, -skirtDepth), lift(b, rise), lift(a, rise)],
      (p, j) => [j === 1 || j === 2 ? distance : 0, p[1]]);
    if (!strip) continue;
    const topUv = textureAxes(a, b, plan.normal);
    const lips = [false, !hasKerb(i + 1), true, !hasKerb(i - 1)];
    for (const top of kerbTops(plan, strip, faces)) {
      face(top.map((p) => lift(p, KERB_RISE)), (_, j) => topUv(top[j]!));
      for (const [j, p] of top.entries()) {
        const q = top[(j + 1) % top.length]!;
        const side = lips.findIndex((shown, side) => shown && touchesSide(strip, side, p, q));
        if (side >= 0) {
          const [u, v] = side === 2 ? [topUv(p)[0], topUv(q)[0]] : [0, length(p, q)];
          face([p, q, lift(q, KERB_RISE), lift(p, KERB_RISE)],
            (_, k) => [k === 1 || k === 2 ? v : u, k < 2 ? 0 : KERB_RISE]);
        }
      }
    }
  }
  return { ...builder.build(), material: "masonry" as const, uvs: new Float32Array(uvs), groundBlend: new Float32Array(uvs.length / 2) };
}

export function buildPaving(points: readonly FencePoint[], skirtDepth: number, width: number, far = false): StructureMesh {
  const mesh = emptyMesh(), plan = pavingPlan(points, far);
  if (!plan) return mesh;
  mesh.parts.push(stonePart(plan));
  if (!far) mesh.parts.push(masonryPart(plan, skirtDepth, width));
  return mesh;
}

export function pavingBounds(points: readonly FencePoint[], skirtDepth: number): { min: Vec3; max: Vec3 } {
  const corners = distinctCorners(points);
  if (corners.length === 0) return { min: [0, 0, 0], max: [0, 0, 0] };
  const [min, max] = boundsOf(corners.map(({ at }) => at));
  min[1] -= skirtDepth;
  if (corners.some(({ next }) => next === "panel")) max[1] += KERB_RISE;
  return { min, max };
}

function prism(top: readonly Vec3[], depth: number): ColliderPrimitive {
  const points = [...top, ...top.map((p) => lift(p, -depth))], [min, max] = boundsOf(points);
  return { shape: "convex", points, size: sub(max, min), center: lerp(min, max, 0.5) };
}

export function pavingColliders(points: readonly FencePoint[], skirtDepth: number, width: number): ColliderPrimitive[] {
  const plan = pavingPlan(points);
  if (!plan) return [];
  const faces = plan.planar && plan.convex ? [] : [...triangles(plan)];
  const colliders = faces.length ? faces.map((face) => prism(face, skirtDepth)) : [prism(plan.outline, skirtDepth)];
  for (const [i, strip] of kerbStrips(plan.outline, width).entries()) {
    if (plan.edges[i]!.next !== "panel") continue;
    for (const top of kerbTops(plan, strip, faces)) colliders.push(prism(top.map((p) => lift(p, KERB_RISE)), 2 * KERB_RISE));
  }
  return colliders;
}
