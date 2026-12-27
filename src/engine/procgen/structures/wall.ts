import type { Vec3 } from "../vector.ts";
import { unit } from "../vector.ts";
import { at, emptyMesh, length, mix, reversed, sample, solid, Surface, variation } from "./geometry.ts";
import type { Ring } from "./geometry.ts";
import type { GroundAt, LinePoint, StructureMesh } from "./structureMesh.ts";

interface WallOptions {
  ground: GroundAt;
  seed: number;
  detail?: "near" | "far";
  /** Omit the returns at internal cuts, retaining the original line distances. */
  ends?: readonly [boolean, boolean];
}

/** The backfill ends within this of the wall's front, metres: past the shelf and the bank behind it (`roadDitch.ts`). */
const REACH = 5;

function bank(p: LinePoint, rear: number, y: number, ground: GroundAt): Vec3 {
  for (let x = rear + 0.125; ; x = Math.min(REACH, x + 0.125)) {
    const edge = at(p, x, y + 0.035 * (x - rear));
    const h = ground(edge[0], edge[2]) ?? p.position[1];
    if (h >= edge[1] || x === REACH) {
      edge[1] = Math.min(h - 0.1, edge[1]);
      return edge;
    }
  }
}

function section(p: LinePoint & { height: number }, options: WallOptions, flip: boolean) {
  const { position: [x, y, z], distance: u } = p;
  const foot = Math.min(y, options.ground(x, z) ?? y) - 0.4;
  const h = Math.min(2.97, Math.max(0, p.height));
  const base = y + h - 0.15;
  const lean = 0.105 * (base - y);
  const rear = lean + 0.5;
  const face = [at(p, 0, foot)];
  // Different clips have different adjacent triangles. Take the relief derivative at
  // the station itself so the road-facing normals agree even at a new cut.
  const [ox, oz] = p.out;
  const normal = (slope: number) => unit([-ox - oz * slope, 0.105, -oz + ox * slope]);
  const normals = [normal(0)];
  if (options.detail !== "far") {
    for (let k = 1; k < 3; k++) {
      const level = mix(foot, base, k / 3);
      const phase = 5.2 * u + k * 2.1 + options.seed;
      const noise = 0.026 * Math.sin(phase);
      normals.push(normal((flip ? -1 : 1) * 0.026 * 5.2 * Math.cos(phase)));
      face.push(at(p, (level - y) * 0.105 + noise, level));
    }
  }
  face.push(at(p, lean, base));
  normals.push(normals[0]!);
  const edge = bank(p, rear, base, options.ground);
  const back = at(p, rear, base);
  const bottom = Math.min(foot, edge[1] - 0.2);
  const root = at(p, rear, bottom);
  const hull: Ring = [face[0]!, at(p, lean, base + 0.15), at(p, rear, base + 0.15), root];
  const step = at(p, lean + 0.25, base + 0.15);
  const top: Ring = [step, edge, edge, step];
  return { p, u, lean, rear, base, face, normals, edge, back, root, hull, top };
}

type Section = ReturnType<typeof section>;

function close(s: Section, stone: Surface, flip: boolean): void {
  // Fan to a buried corner, then carry the return all the way under the bank.
  for (let i = 1; i < s.face.length; i++) {
    stone.panel(s.face[i - 1]!, s.face[i]!, s.root, s.root, flip);
  }
  stone.panel(s.face.at(-1)!, s.back, s.root, s.root, flip);
  const low: Vec3 = [s.edge[0], s.root[1], s.edge[2]];
  stone.panel(s.root, s.back, s.edge, low, flip);
}

function coping(s: Section, height: number, inset: number): Ring {
  return [at(s.p, s.lean - 0.045, s.base), at(s.p, s.lean - 0.045, s.base + height, inset),
    at(s.p, s.rear, s.base + height, inset), s.back];
}

const pitch = 0.72;

export function buildWall(line: readonly LinePoint[], heights: readonly number[], options: WallOptions): StructureMesh {
  const mesh = emptyMesh();
  if (line.length < 2) return mesh;
  const from = line[0]!.distance, to = line.at(-1)!.distance;
  if (to <= from) return mesh;
  const far = options.detail === "far", flip = reversed(line);
  const [start, end] = options.ends ?? [true, true];
  const count = (to - from) / (far ? 1.8 : pitch) + 2;
  const stone = new Surface("stone", count * (far ? 1 : 6) + 12);
  const caps = new Surface("masonry", count * (far ? 4 : 6));
  const fill = new Surface("fill", count);
  const get = (u: number) => section(sample(line, u, heights), options, flip);
  // Jitter joints, not lengths: the nth joint is addressable even after an arbitrary cut.
  const joint = (i: number) => far ? i * 1.8 : i * pitch + (variation(options.seed, i) - 0.5) * 0.17;
  let i = Math.floor(from / (far ? 1.8 : pitch));
  if (joint(i) > from) i--;
  let a = get(from);
  if (start) close(a, stone, flip);
  for (; a.u < to; i++) {
    const left = joint(i), right = joint(i + 1);
    if (right <= a.u + 1e-6 && right < to) continue;
    const b = get(right >= to - 1e-6 ? to : right);
    const mid = (left + right) / 2;
    const sections = !far && mid > a.u + 1e-5 && mid < b.u - 1e-5 ? [a, get(mid), b] : [a, b];
    // The coping bridges one whole panel. Keep its underside welded on bends.
    if (sections.length === 3) {
      const t = (mid - a.u) / (b.u - a.u);
      const edge = sections[1]!.face.at(-1)!;
      for (let k = 0; k < 3; k++) edge[k] = mix(a.face.at(-1)![k]!, b.face.at(-1)![k]!, t);
    }
    for (let k = 1; k < sections.length; k++) {
      const s = sections[k - 1]!, t = sections[k]!;
      for (let j = 1; j < s.face.length; j++) {
        stone.panel(s.face[j - 1]!, t.face[j - 1]!, t.face[j]!, s.face[j]!, flip,
          s.u, t.u, 0, 0, j === 1 ? 1 : 0, 0, true);
        stone.shade(s.normals[j - 1]!, t.normals[j - 1]!, t.normals[j]!, s.normals[j]!);
      }
    }
    const height = far ? 0.15 : 0.12 + 0.06 * variation(options.seed + 71, i);
    const bevel = (flip ? -1 : 1) * Math.min(0.009, (b.u - a.u) * 0.2);
    const first = !far && (a.u !== from || start || a.u === left);
    const last = !far && (b.u !== to || end || b.u === right);
    const c = coping(a, height, first ? bevel : 0), d = coping(b, height, last ? -bevel : 0);
    caps.panel(a.face.at(-1)!, b.face.at(-1)!, d[0], c[0], flip, a.u, b.u);
    for (let j = 0; j < 3; j++) caps.panel(c[j]!, d[j]!, d[j + 1]!, c[j + 1]!, flip,
      a.u, b.u, 0, j === 1 ? 0.545 : height);
    if (first || (a.u === from && start)) caps.panel(...c, flip);
    if (last || (b.u === to && end)) caps.panel(...d, !flip);
    fill.panel(a.back, b.back, b.edge, a.edge, flip, a.u, b.u, 0, length(a.back, a.edge),
      0, 1, false, false, length(b.back, b.edge));
    // The face alone meets what comes from the road: with a top and an underside at its edges a truck along it stops dead
    // at a joint (Rapier, 60 km/h, 2 degrees). One steps on a sheet over the backfill, from a little behind the face.
    solid(mesh, a.hull, b.hull, flip, a.u === from && start, b.u === to && end, 4);
    solid(mesh, a.top, b.top, flip, false, false, 4);
    a = b;
  }
  if (end) close(a, stone, !flip);
  mesh.parts.push(stone.finish(), caps.finish(), fill.finish());
  return mesh;
}
