import type { Vec3 } from "../vector.ts";
import { at, box, emptyMesh, reversed, sample, solid, Surface, variation } from "./geometry.ts";
import type { Ring } from "./geometry.ts";
import type { GroundAt, LinePoint, StructureMesh } from "./structureMesh.ts";

interface BarrierOptions {
  style: "steel" | "timber";
  ground: GroundAt;
  seed: number;
  detail?: "near" | "far";
  /** Physical start/end distances for clipped runs. Both ends turn down over four metres: traffic meets either one. */
  extent?: readonly [number, number];
}

function station(p: LinePoint, options: BarrierOptions, start: number, end: number) {
  const [x, y, z] = p.position;
  const ground = options.ground(x, z) ?? y;
  const steel = options.style === "steel";
  const t = Math.max(0, 1 - Math.min(p.distance - start, end - p.distance) / 4);
  // The rail runs level with the road, whatever the coarse ground does between two posts; its ends go into the ground.
  const grade = y + (Math.min(ground, y) - y) * t * t;
  const centre = grade + 0.6 - 0.83 * t * t;
  const wobble = 0.016 * Math.sin(p.distance * 1.7 + options.seed);
  const top = steel ? centre + 0.13 : grade + 0.95 + wobble;
  const base = Math.min(ground - 0.3, top - 0.1);
  const hull: Ring = [at(p, 0, base), at(p, 0, steel ? centre + 0.155 : top),
    at(p, 0.24, steel ? centre + 0.155 : top), at(p, 0.24, base)];
  return { p, ground, grade, centre, top, base, wobble, hull };
}

type Station = ReturnType<typeof station>;

// A folded sheet, with explicit back faces for single-sided materials.
const profile = [[0.068, -0.155], [0, -0.104], [0, -0.069], [0.078, 0],
  [0, 0.069], [0, 0.104], [0.068, 0.155]] as const;
const flat = [[0.03, -0.155], [0.03, 0.155]] as const;

function beam(surface: Surface, a: Station, b: Station, far: boolean): void {
  let v = 0;
  let prevA: Vec3 | undefined, prevB: Vec3 | undefined;
  for (const [x, y] of far ? flat : profile) {
    const pa = at(a.p, x, a.centre + y), pb = at(b.p, x, b.centre + y);
    if (prevA && prevB) {
      const next = v + Math.hypot(pa[0] - prevA[0], pa[1] - prevA[1], pa[2] - prevA[2]);
      for (const flip of [false, true]) surface.panel(prevA, prevB, pb, pa, flip, a.p.distance, b.p.distance, v, next);
      v = next;
    }
    prevA = pa;
    prevB = pb;
  }
}

function rail(s: Station, h: number): Ring {
  const y = s.grade + h + s.wobble;
  return [at(s.p, 0, y - 0.05), at(s.p, 0, y + 0.05), at(s.p, 0.085, y + 0.05), at(s.p, 0.085, y - 0.05)];
}

function steelPost(surface: Surface, s: Station, foot: number): void {
  const ring = (x: number, y: number, w: number, h: number, z: number): Ring =>
    [at(s.p, x, y, z), at(s.p, x, y + h, z), at(s.p, x + w, y + h, z), at(s.p, x + w, y, z)];
  const leg = (z: number) => ring(0.17, foot, 0.1, s.top - foot, z);
  const spacer = (z: number) => ring(0.075, s.centre - 0.08, 0.095, 0.16, z);
  box(surface, leg(-0.055), leg(0.055));
  box(surface, spacer(-0.045), spacer(0.045));
}

function roundPost(surface: Surface, s: Station, foot: number, seed: number): void {
  const cap: Vec3[] = [];
  const phase = variation(seed, s.p.distance / 2) * Math.PI;
  const point = (i: number, y: number) => {
    const angle = phase + (i % 10) * Math.PI / 5;
    return at(s.p, 0.155 + 0.08 * Math.cos(angle), y, 0.08 * Math.sin(angle));
  };
  for (let i = 0; i < 10; i++) {
    const a = point(i, s.top), b = point(i + 1, s.top);
    const u = i * 0.05;
    surface.panel(point(i, foot), point(i + 1, foot), b, a, true, u, u + 0.05, 0, s.top - foot);
    cap.push(a);
  }
  for (let i = 2; i < cap.length; i++) surface.panel(cap[0]!, cap[i]!, cap[i - 1]!, cap[i - 1]!);
}

function post(surface: Surface, s: Station, options: BarrierOptions): void {
  const steel = options.style === "steel";
  const x = steel ? 0.22 : 0.155, half = steel ? 0.055 : 0.08;
  const centre = at(s.p, x, 0);
  const foot = Math.min(s.base, (options.ground(centre[0], centre[2]) ?? s.ground) - 0.25);
  if (s.top < s.ground) return;
  if (options.detail === "far") {
    // Keep a silhouette along the road as well as across it. The nose intersects the rails.
    const nose = steel ? 0.02 : -0.01;
    const corners = [[nose, 0], [x, half], [x, -half]] as const;
    for (let i = 0; i < corners.length; i++) {
      const [ax, az] = corners[i]!, [bx, bz] = corners[(i + 1) % corners.length]!;
      surface.panel(at(s.p, ax, foot, az), at(s.p, bx, foot, bz),
        at(s.p, bx, s.top, bz), at(s.p, ax, s.top, az));
    }
  } else if (steel) steelPost(surface, s, foot);
  else roundPost(surface, s, foot, options.seed);
}

export function buildBarrier(line: readonly LinePoint[], options: BarrierOptions): StructureMesh {
  const mesh = emptyMesh();
  if (line.length < 2) return mesh;
  const from = line[0]!.distance, to = line.at(-1)!.distance;
  if (to <= from) return mesh;
  const [start, end] = options.extent ?? [from, to];
  const steel = options.style === "steel", far = options.detail === "far";
  const flip = reversed(line), step = far ? 2 : 1;
  const count = to - from + 2;
  const rails = new Surface(steel ? "steel" : "timber", count * (far ? 3 : steel ? 18 : 8));
  const posts = steel ? rails : new Surface("post", count * (far ? 1.5 : 10));
  const get = (u: number) => station(sample(line, u), options, start, end);
  let a = get(from);
  // A joint exactly on a cut belongs to the following piece.
  for (let u = Math.ceil(from / 2) * 2; u < to || (u === to && to === end); u += 2) post(posts, get(u), options);
  for (let u = (Math.floor(from / step) + 1) * step; a.p.distance < to; u += step) {
    const b = get(Math.min(to, u));
    const first = a.p.distance === start, last = b.p.distance === end;
    if (steel) beam(rails, a, b, far);
    else for (const h of [0.37, 0.76]) {
      const c = rail(a, h), d = rail(b, h);
      if (far) {
        for (const side of [false, true]) rails.panel(c[0], d[0], d[1], c[1], side,
          a.p.distance, b.p.distance, 0, 0.1, 0, 0, false, true);
      } else box(rails, c, d, flip, first, last, a.p.distance, b.p.distance, true);
    }
    // Front and back only: a top lower than a truck's side stops it dead at the next joint (Rapier, 60 km/h, 2 degrees).
    solid(mesh, a.hull, b.hull, flip, first, last, 2);
    a = b;
  }
  mesh.parts.push(rails.finish());
  if (!steel) mesh.parts.push(posts.finish());
  return mesh;
}
