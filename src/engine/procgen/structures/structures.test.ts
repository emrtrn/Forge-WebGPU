import assert from "node:assert/strict";
import { test } from "vitest";
import { cross, dot, pointAt, sub } from "../vector.ts";
import type { Vec3 } from "../vector.ts";
import { buildBarrier } from "./barrier.ts";
import { buildCulvertMouth, culvertReach } from "./culvert.ts";
import { buildSteps } from "./steps.ts";
import { sideLine } from "./structureMesh.ts";
import type { LinePoint, StructureMesh, StructurePart } from "./structureMesh.ts";
import { buildWall } from "./wall.ts";

const options = { seed: 135, ground: (x: number, z: number) => 0.035 * z + Math.min(5, Math.abs(x) * 1.7) };
const flat = { seed: 17, ground: () => 0 };
const straight = (d: number, side = 1): LinePoint => ({ position: [0, 0, d], distance: d, out: [side, 0] });
const triangles = (m: StructureMesh) => m.parts.reduce((n, p) => n + p.indices.length / 3, 0);

function vertices(part: StructurePart, keep: (p: Vec3, normal: Vec3, i: number) => boolean) {
  const points: Vec3[] = [];
  for (let i = 0; i < part.groundBlend.length; i++) {
    const p = pointAt(part.positions, i);
    if (keep(p, pointAt(part.normals, i), i)) points.push(p);
  }
  return points;
}

function check(mesh: StructureMesh): void {
  assert.ok(mesh.collision.indices.length > 0);
  for (const part of mesh.parts) {
    const n = part.positions.length / 3;
    assert.equal(part.normals.length, 3 * n);
    assert.equal(part.uvs.length, 2 * n);
    assert.ok(part.uvs.every(Number.isFinite));
    assert.equal(part.groundBlend.length, n);
    assert.ok(part.groundBlend.every(x => x >= 0 && x <= 1));
  }
  for (const p of [...mesh.parts, { positions: mesh.collision.points, indices: mesh.collision.indices }]) {
    for (let i = 0; i < p.indices.length; i += 3) {
      const ids = p.indices.slice(i, i + 3);
      const a = pointAt(p.positions, ids[0]!);
      const n = cross(sub(pointAt(p.positions, ids[1]!), a), sub(pointAt(p.positions, ids[2]!), a));
      assert.ok(Math.hypot(...n) > 1e-9, `collapsed triangle ${a}`);
      if ("normals" in p) for (const j of ids) {
        const normal = pointAt(p.normals, j);
        assert.ok(Math.abs(dot(normal, normal) - 1) < 1e-5);
        assert.ok(dot(n, normal) > 0, `${p.material} winding at ${a}`);
      }
    }
  }
}

test("inside offset advances along every chord, including turns tighter than the offset", () => {
  for (const radius of [8, 4]) {
    const centre = Array.from({ length: 61 }, (_, i) => {
      const t = i * Math.PI / 60;
      const position: Vec3 = [radius * Math.cos(t), i * 0.02, radius * Math.sin(t)];
      return { position, offset: 6 };
    });
    const line = sideLine(centre, -1);
    assert.equal(line.length, centre.length);
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!, b = line[i]!;
      const delta = sub(b.position, a.position);
      delta[1] = 0;
      assert.ok(dot(delta, sub(centre[i]!.position, centre[i - 1]!.position)) > 0);
      assert.ok(b.distance > a.distance);
      assert.ok(Math.abs(Math.hypot(...b.out) - 1) < 1e-6);
      if (radius === 8) assert.ok(Math.abs(Math.hypot(b.position[0], b.position[2]) - 2) < 0.02);
    }
  }
});

test("stone faces the road on both sides, with buried feet, relief and a closed return at either end", () => {
  for (const side of [-1, 1]) {
    const line = [straight(0, side), straight(25, side)];
    const m = buildWall(line, [2.5, 3.5], flat);
    check(m);
    const face = m.parts[0]!;
    const front = vertices(face, (_, n) => Math.abs(n[0]) > 0.5);
    assert.ok(front.length > 40);
    assert.equal(vertices(face, (_, n) => side * n[0] > 0.5).length, 0);
    assert.ok(front.some(([x, y]) => y > 0 && Math.abs(x * side - 0.105 * y) > 0.018));
    assert.ok(front.some(([, y]) => y < -0.39));
    assert.ok(vertices(face, (p, n) => p[2] === 0 && n[2] < -0.99).length > 0);
    assert.ok(vertices(face, (p, n) => p[2] === 25 && n[2] > 0.99).length > 0);
    assert.equal(vertices(m.parts[1]!, p => p[1] > 3).length, 0);
  }
});

test("backfill is embedded on low, steep and falling banks, with no exposed free edge", () => {
  for (const h of [2.5, 5, 10, 15, -3]) {
    const ground = (x: number) => h * Math.min(x / 3, 1);
    const m = buildWall([straight(0), straight(21)], [2.2, 2.38], { ground, seed: 4 });
    const fill = m.parts.find(p => p.material === "fill")!;
    const back = vertices(fill, ([x, y], normal, i) => {
      assert.ok(normal[1] > 0);
      if (fill.groundBlend[i] !== 1) return false;
      assert.ok(y <= ground(x) - 0.095);
      if (h < 0) assert.equal(x, 5);
      else assert.ok(x < 3.2);
      return true;
    });
    assert.ok(back.length > 10);
  }
});

function seam(m: StructureMesh, z: number): string[] {
  const matches: string[] = [];
  for (const p of m.parts) vertices(p, (v, normal, i) => {
    if (Math.abs(v[2] - z) < 1e-5) matches.push([p.material, ...v, p.uvs[2 * i], p.uvs[2 * i + 1],
      p.groundBlend[i], ...(p.material === "stone" ? normal : [])].join());
    return false;
  });
  assert.ok(matches.length > 0);
  return matches.sort();
}

test("an arbitrary cut keeps world positions, metre UVs, ground blend and the true steel terminal", () => {
  for (const cut of [8, 17.375]) {
    const a = [straight(0), straight(cut)], b = [straight(cut), straight(20)];
    const left = buildWall(a, [2, 2], { ...options, ends: [true, false] });
    const right = buildWall(b, [2, 2], { ...options, ends: [false, true] });
    assert.deepEqual(seam(left, cut), seam(right, cut));
    for (const style of ["steel", "timber"] as const) {
      const opt = { ...flat, style, extent: [0, 20] as const };
      const l = buildBarrier(a, opt), r = buildBarrier(b, opt);
      assert.deepEqual(seam(l, cut), seam(r, cut));
      const whole = buildBarrier([a[0]!, b[1]!], opt);
      if (cut === 8) assert.equal(triangles(l) + triangles(r), triangles(whole));
    }
  }
});

test("rail supports reach below grade, W has a back and both folds, terminal disappears under grade", () => {
  const line = [straight(0), straight(24)];
  const rail = buildBarrier(line, { ...flat, style: "steel" }).parts[0]!;
  for (const sign of [-1, 1]) {
    const folds = vertices(rail, ([x, , z], n) => z === 3 && x < 0.08 && n[0] * sign > 0);
    assert.ok(new Set(folds.map(p => p[1])).size >= 5);
  }
  assert.ok(vertices(rail, ([, y, z]) => z === 24 && y < 0).length > 0);
  const posts = buildBarrier(line, { ...flat, style: "timber" }).parts[1]!;
  for (let z = 0; z <= 20; z += 2) for (const part of [rail, posts]) {
    assert.ok(vertices(part, (p) => Math.abs(p[2] - z) < 0.09 && p[1] < -0.15).length > 0);
  }
});

test("curved runs are deterministic and fit both distance budgets with the same materials", () => {
  const line = sideLine(Array.from({ length: 161 }, (_, i) => ({
    position: [90 * (1 - Math.cos(i / 150)), i * 0.01, 90 * Math.sin(i / 150)] as Vec3, offset: 4,
  })), 1);
  const ground = (x: number, z: number) => Math.min(5, (86 - Math.hypot(90 - x, z)) * 1.5);
  for (const style of ["wall", "timber", "steel"] as const) {
    const build = (detail: "near" | "far") => style === "wall"
      ? buildWall(line, line.map(p => 2.4 + 0.2 * Math.sin(p.distance)), { ...options, ground, detail })
      : buildBarrier(line, { ...options, ground, detail, style });
    const near = build("near"), far = build("far");
    check(near);
    check(far);
    assert.deepEqual(near, build("near"));
    assert.deepEqual(near.parts.map(p => p.material), far.parts.map(p => p.material));
    assert.ok(triangles(near) <= line.at(-1)!.distance * (style === "wall" ? 45 : 40));
    assert.ok(triangles(far) * 4 <= triangles(near));
  }
});

test("concrete frames a clear aperture with a full dark stop behind it", () => {
  const build = () => buildCulvertMouth({ position: [0, 0, 0], out: [0, 1] },
    { ...flat, width: 2, height: 1.5, depth: 1.2 });
  const m = build();
  check(m);
  assert.deepEqual(m, build());
  const dark = m.parts.find(p => p.material === "dark")!;
  const stop = vertices(dark, (p, n) => n[2] > 0.99 && Math.abs(p[2] + 1.2) < 1e-5);
  assert.equal(stop.length, 4);
  for (const sign of [-1, 1]) assert.ok(stop.some(([x, y]) => x * sign >= 1 && y >= 1.5));
  assert.ok(vertices(m.parts[0]!, p => p[1] < -0.1).length > 0);
});

test("a culvert goes on into its bank to the pipe's other half, and earth covers what stands out of the slope", () => {
  // A bank 2 m high over 3 m behind the opening.
  const ground = (_: number, z: number) => Math.min(2, Math.max(0, -z) * 2 / 3), pipe = { width: 1.5, height: 1.1, depth: 0.8, ground, seed: 1 };
  const mouth = { position: [0, 0.05, 0] as Vec3, out: [0, 1] as const }, reach = culvertReach(mouth, pipe);
  assert.ok(reach > 2 && reach < 3);
  const m = buildCulvertMouth(mouth, { ...pipe, link: [0, -0.4, -9] });
  check(m);
  assert.ok(triangles(m) <= 260);
  const [concrete, , fill] = m.parts as [StructurePart, StructurePart, StructurePart];
  assert.ok(Math.abs(Math.min(...vertices(concrete, () => true).map(p => p[2])) + 9) < 1e-5);
  // Behind the headwall no concrete shows: over the ground there is earth above it.
  const earth = vertices(fill, () => true), side = Math.max(...earth.map(([x]) => x)), back = Math.min(...earth.map(p => p[2]));
  const top = Math.max(...earth.map(p => p[1]));
  for (const [x, y, z] of vertices(concrete, p => p[2] < -0.4 && p[1] > ground(p[0], p[2]) + 0.01)) {
    assert.ok(z > back && Math.abs(x) < 1 && y < top - 0.05, `bare at ${x}, ${y}, ${z}`);
  }
  // Its sides and its back end under the ground.
  assert.ok(earth.filter(([x, , z]) => Math.abs(x) > side - 1e-6 || z < back + 1e-6).every(([x, y, z]) => y < ground(x, z)));
});

test("a barrier's collision has no top: a K-180 sliding along one at 60 km/h was stopped dead at its joints", () => {
  for (const style of ["steel", "timber"] as const) {
    const { points, indices } = buildBarrier([straight(0), straight(4), straight(12)], { ...flat, style }).collision;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => pointAt(points, indices[i + k]!)) as [Vec3, Vec3, Vec3];
      const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
      assert.ok(Math.abs(up) < 1e-6);
    }
  }
});

test("a flight whose path falls away goes on down into the ground, no further than its room", () => {
  const ground = (_: number, z: number) => z < 0.36 ? Math.max(-0.7, z - 0.36) : 0.45 * (z - 0.36);
  const low = (room: number) => Math.min(...buildSteps({ from: [0, 0, 0], to: [0, 1.64, 4], width: 2 }, { style: "stone", seed: 1, ground, room })
    .parts.flatMap(p => vertices(p, (_, n) => n[1] > 0.999)).map(([, y]) => y));
  assert.ok(Math.abs(low(0)) < 1e-6);
  assert.ok(low(3) < -0.55 && low(3) > -0.8);
  assert.ok(Math.abs(low(0.6) + 0.38) < 1e-6);
});

test("ascending and descending flights meet both landings and have equal risers and buried sides", () => {
  for (const style of ["stone", "timber"] as const) for (const rise of [1.64, -1.64, 0.56]) {
    const ground = (x: number, z: number) => 2 + rise * z / 4 + x * 0.25;
    const build = () => buildSteps({ from: [0, 2, 0], to: [0, 2 + rise, 4], width: 2 }, { ...options, style, ground });
    const m = build();
    check(m);
    assert.deepEqual(m, build());
    const tops = m.parts.flatMap(p => vertices(p, (_, n) => n[1] > 0.999));
    const levels = [...new Set(tops.map(p => p[1]))].sort((a, b) => a - b);
    assert.equal(levels.length, m.treads);
    assert.ok(tops.some(([, y, z]) => z === 0 && Math.abs(y - 2) < 0.01));
    assert.ok(tops.some(([, y, z]) => z === 4 && Math.abs(y - 2 - rise) < 0.01));
    for (let i = 1; i < levels.length; i++) {
      const h = levels[i]! - levels[i - 1]!;
      assert.ok(h >= 0.13999 && h <= 0.19001);
      assert.ok(Math.abs(h - Math.abs(rise) / (levels.length - 1)) < 1e-6);
    }
    for (const part of m.parts) {
      const bottoms = vertices(part, (_, n) => n[1] < -0.5);
      assert.ok(bottoms.length > 0 && bottoms.every(([x, y, z]) => y < ground(x, z)));
    }
    assert.ok(triangles(m) <= m.treads * 60);
  }
});
