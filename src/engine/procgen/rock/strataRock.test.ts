import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { CharacterMovementSolver, type CharacterStepInput } from "../../movement/characterMovementSolver.ts";
import type { Aabb3 } from "../../movement/characterCollision.ts";
import { classifyStaticTriangle } from "../../physics/staticTriangles.ts";
import { validateMesh, weldVertices, type ProcMesh } from "../mesh.ts";
import { cross, dot, pointAt, sub, unit, type Vec3 } from "../vector.ts";
import { generateRockRecipe } from "./rockRecipe.ts";
import { strataShape, type StrataShape } from "./strataParams.ts";

type Triangle = [Vec3, Vec3, Vec3];
type Recipe = { shape: StrataShape; variants: number[]; size: Vec3; strata: { seed?: number; notch?: number; end?: "left" | "right" | "none" } };
const families = ["Granite", "Sandstone"];
const recipes = families.flatMap(family => [`Cliff${family}`, `Cliff${family}Left`, `Cliff${family}Right`, `Outcrop${family}`, `Ledge${family}`, `Shelf${family}`]);

function recipeOf(name: string): Recipe {
  const file = new URL(`../../../../content/packs/starter/procgen/rocks/${name}.rockrecipe.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf-8")) as Recipe;
}

function generate(recipe: Recipe, seed: number) {
  const result = generateRockRecipe(recipe, seed);
  if (!result.ok) throw new Error(result.report.message);
  if (!("collision" in result) || !result.collision) throw new Error("Missing structural collision");
  return { ...result, collision: result.collision };
}

function tris(positions: ArrayLike<number>, indices: ArrayLike<number>): Triangle[] {
  return Array.from({ length: indices.length / 3 }, (_, i) =>
    [pointAt(positions, indices[i * 3]!), pointAt(positions, indices[i * 3 + 1]!), pointAt(positions, indices[i * 3 + 2]!)]);
}

function assertClosed(lod: ProcMesh): void {
  const mesh = weldVertices(lod, 0);
  expect(mesh.indices.length).toBe(lod.indices.length);
  const neighbours = Array.from({ length: mesh.positions.length / 3 }, () => new Set<number>());
  const edges = new Map<string, { count: number; direction: number }>();
  for (let i = 0; i < mesh.indices.length; i += 3) for (let j = 0; j < 3; j++) {
    const a = mesh.indices[i + j]!, b = mesh.indices[i + (j + 1) % 3]!;
    neighbours[a]!.add(b);
    neighbours[b]!.add(a);
    const key = a < b ? `${a}/${b}` : `${b}/${a}`;
    const edge = edges.get(key) ?? { count: 0, direction: 0 };
    edge.count++;
    edge.direction += a < b ? 1 : -1;
    edges.set(key, edge);
  }
  expect([...edges.values()].every(edge => edge.count === 2 && edge.direction === 0)).toBe(true);
  const reachable = new Set([0]);
  for (const i of reachable) for (const neighbour of neighbours[i]!) reachable.add(neighbour);
  expect(reachable.size).toBe(neighbours.length);
}

const atJoint = (tri: Triangle, half: number, side: number) => tri.every(([x]) => side * x >= half - 1e-5);

function inspectCollision(points: number[], indices: number[], { shape, size: [length, height], strata }: Recipe) {
  const surface = tris(points, indices), tops: Triangle[] = [];
  const fronts = new Map<number, Map<number, number>>();
  const ends = strataShape(shape).closed ? [] : [-1, 1].filter(side => strata.end !== (side < 0 ? "left" : "right"));
  expect(points.every(value => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-8)).toBe(true);
  for (const tri of surface) {
    const [a, b, c] = tri;
    const n = cross(sub(b, a), sub(c, a));
    expect(Math.hypot(...n)).toBeGreaterThan(0);
    if (shape === "shelf" && tri.every(p => p[1] === -height)) {
      expect(n[1]).toBeLessThan(0);
      continue;
    }
    expect(tri.some(p => p[1] > -height)).toBe(true);
    if (n[1] > 0) {
      expect(a[1] === b[1] && b[1] === c[1]).toBe(true);
      tops.push(tri);
      continue;
    }
    expect(Math.abs(n[1])).toBe(0);
    if (tri.every(p => p[0] === a[0]) || ends.some(side => atJoint(tri, length / 2, side))) continue;
    const edge = ([[a, b], [b, c], [c, a]] as const).find(([p, q]) => p[0] === q[0] && p[2] === q[2]);
    expect(edge).toBeDefined();
    if (n[2] < 0) continue;
    expect(n[2]).toBeGreaterThan(0);
    const [p, q] = edge!;
    const column = fronts.get(p[0]) ?? new Map<number, number>();
    const top = Math.max(p[1], q[1]);
    if (column.has(top)) expect(column.get(top)).toBe(p[2]);
    column.set(top, p[2]);
    fronts.set(p[0], column);
  }
  expect(fronts.size).toBeGreaterThanOrEqual(9);
  expect(fronts.size).toBeLessThanOrEqual(shape === "shelf" ? 24 : 16);
  const topCount = new Set(tops.map(tri => tri[0][1])).size;
  for (const station of fronts.values()) {
    expect(station.size).toBe(topCount);
    const ordered = [...station].sort(([a], [b]) => b - a);
    for (let i = 1; i < ordered.length; i++) {
      expect(ordered[i]![1] - ordered[i - 1]![1]).toBeGreaterThanOrEqual(shape === "shelf" ? 0 : 0.04 - 1e-9);
    }
  }
  return { surface, tops, fronts };
}

function shelfColumn(fronts: Map<number, Map<number, number>>, x: number): number[] {
  const columns = [...fronts].sort(([a], [b]) => a - b);
  const right = Math.max(1, columns.findIndex(([at]) => at >= x));
  const [a, left] = columns[right - 1]!, [b, next] = columns[right]!;
  return [...left].sort(([y], [z]) => z - y).map(([y, za]) => za + (next.get(y)! - za) * (x - a) / (b - a));
}

function endDepth(positions: ArrayLike<number>, x: number): number {
  const cap = Array.from({ length: positions.length / 3 }, (_, i) => pointAt(positions, i))
    .filter(p => Math.abs(p[0] - x) < 1e-5 && p[1] >= -0.10001).map(p => p[2]);
  return Math.max(...cap) - Math.min(...cap);
}

function segmentDistanceSq(p: Vec3, a: Vec3, b: Vec3): number {
  const ap = sub(p, a), ab = sub(b, a);
  const t = Math.min(1, Math.max(0, dot(ap, ab) / dot(ab, ab)));
  const d: Vec3 = [ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t];
  return dot(d, d);
}

function nearestDistance(triangles: readonly Triangle[]) {
  const faces = triangles.map(triangle => {
    const [a, b, c] = triangle;
    const n = unit(cross(sub(b, a), sub(c, a)));
    const min = a.map((v, i) => Math.min(v, b[i]!, c[i]!));
    const max = a.map((v, i) => Math.max(v, b[i]!, c[i]!));
    return { a, b, c, n, min, max };
  });
  return (p: Vec3) => {
    let best = Infinity;
    for (const { a, b, c, n, min, max } of faces) {
      const dx = Math.max(0, min[0]! - p[0], p[0] - max[0]!);
      const dy = Math.max(0, min[1]! - p[1], p[1] - max[1]!);
      const dz = Math.max(0, min[2]! - p[2], p[2] - max[2]!);
      if (dx * dx + dy * dy + dz * dz >= best) continue;
      const ap = sub(p, a);
      const plane = dot(ap, n);
      if (plane * plane >= best) continue;
      const inside = dot(cross(sub(b, a), ap), n) >= 0 &&
        dot(cross(sub(c, b), sub(p, b)), n) >= 0 && dot(cross(sub(a, c), sub(p, c)), n) >= 0;
      best = Math.min(best, inside ? plane * plane
        : Math.min(segmentDistanceSq(p, a, b), segmentDistanceSq(p, b, c), segmentDistanceSq(p, c, a)));
    }
    return Math.sqrt(best);
  };
}

function samples([a, b, c]: Triangle): Vec3[] {
  const average = (points: Vec3[]): Vec3 => [0, 1, 2].map(axis =>
    points.reduce((sum, p) => sum + p[axis]!, 0) / points.length) as Vec3;
  return [a, b, c, average([a, b]), average([a, c]), average([b, c]), average([a, b, c])];
}

function sampledDistance(from: readonly Triangle[], to: readonly Triangle[]): number {
  const distance = nearestDistance(to);
  let max = 0;
  const seen = new Set<string>();
  for (const tri of from) for (const p of samples(tri)) {
    const key = p.join("/");
    if (seen.has(key)) continue;
    seen.add(key);
    max = Math.max(max, distance(p));
  }
  return max;
}

test.each(recipes)("%s is deterministic, closed, and within its triangle and surface distance budgets", name => {
  const recipe = recipeOf(name);
  const [, height, depth] = recipe.size;
  const { shape, strata } = recipe;
  const config = strataShape(shape);
  const { triangles, collision: collisionCap, closed } = config;
  const terrace = shape === "ledge" || shape === "shelf";
  for (const seed of recipe.variants) {
    const built = generate(recipe, seed);
    const { lods, collision, stats } = built;
    expect(generate(recipe, seed)).toEqual(built);
    if (terrace) expect(generate({ ...recipe, strata: { ...strata, seed: (strata.seed ?? 1) + 1 } }, seed)).toEqual(built);
    const counts = stats.map(lod => lod.triangles);
    counts.forEach((count, i) => expect(count).toBeLessThanOrEqual(triangles[i]!));
    expect(counts[0]!).toBeGreaterThan(counts[1]!);
    expect(counts[1]!).toBeGreaterThan(counts[2]!);
    for (const lod of lods) {
      expect(validateMesh(lod)).toEqual([]);
      assertClosed(lod);
    }
    expect(collision).toHaveLength(1);
    expect(collision[0]!.indices.length / 3).toBeLessThanOrEqual(collisionCap);
    const { surface, tops, fronts } = inspectCollision(collision[0]!.points, collision[0]!.indices, recipe);
    const tiers = [...fronts.values()][0]!.size;
    if (shape === "shelf") {
      expect(tiers).toBe(3);
      const [upper, main, apron] = [...new Set(tops.map(([p]) => p[1]))].sort((a, b) => b - a);
      expect(upper).toBe(0);
      expect(main).toBe(-0.36);
      expect(main! - apron!).toBeGreaterThanOrEqual(0.25);
      expect(main! - apron!).toBeLessThanOrEqual(0.30 + 1e-9);
      assertClosed({ positions: Float32Array.from(collision[0]!.points), indices: Uint32Array.from(collision[0]!.indices),
        normals: new Float32Array(collision[0]!.points.length) });
      const area = (y: number) => tops.filter(([p]) => p[1] === y)
        .reduce((sum, [a, b, c]) => sum + cross(sub(b, a), sub(c, a))[1] / 2, 0);
      expect(area(main!) / (recipe.size[0] * depth)).toBeGreaterThanOrEqual(0.55);
      const samples = Array.from({ length: 120 }, (_, i) => {
        const x = (i + 0.5) / 10 - 6;
        const [crest, front, toe] = shelfColumn(fronts, x) as [number, number, number];
        expect(front).toBeGreaterThanOrEqual(-2.2);
        expect(front).toBeLessThanOrEqual(0.4);
        expect(toe - front).toBeLessThanOrEqual(2);
        return { x, patch: crest >= -6.5 && crest <= -2.8, apron: toe - front >= 0.5 };
      });
      const patch = samples.filter(p => p.patch), tread = samples.filter(p => p.apron);
      const centre = (group: typeof samples) => group.reduce((sum, p) => sum + p.x, 0) / group.length;
      for (const band of [patch, tread]) {
        expect(band.length / samples.length).toBeGreaterThanOrEqual(0.35);
        expect(band.length / samples.length).toBeLessThanOrEqual(0.60);
      }
      expect(samples.filter(p => p.patch && p.apron).length).toBeLessThan(tread.length / 2);
      expect(Math.sign(centre(patch) - centre(tread))).toBe(seed === 2 ? 1 : -1);
      expect(seed === 3 ? Math.abs(centre(patch)) < 1 : Math.abs(centre(patch)) > 2).toBe(true);
      const difference = shelfColumn(fronts, 6)[1]! - shelfColumn(fronts, -6)[1]!;
      expect(Math.abs(difference)).toBeGreaterThanOrEqual(2);
      expect(Math.abs(difference)).toBeLessThanOrEqual(3);
      expect(Math.sign(difference)).toBe(seed === 2 ? -1 : 1);
    } else if (shape === "ledge") {
      expect([1, 2]).toContain(tiers);
      expect(fronts.get(0)?.get(0)).toBe(0);
    } else if (shape === "outcrop") expect([1, 2]).toContain(tiers);
    else if (name.includes("Granite")) expect(tiers).toBe(3);
    else expect([4, 5]).toContain(tiers);

    const bluntEnds = closed ? [-1, 1] : strata.end === "none" ? [] : [strata.end === "left" ? -1 : 1];
    if ("bluntEnd" in config) for (const side of bluntEnds) for (const positions of [...lods.map(mesh => mesh.positions), collision[0]!.points]) {
      expect(endDepth(positions, side * recipe.size[0] / 2)).toBeGreaterThanOrEqual(config.bluntEnd);
    }

    const render = lods.map(mesh => tris(mesh.positions, mesh.indices));
    const lod0 = render[0]!.filter(tri => tri.some(p => p[1] > -height));
    const heights = [...new Set(tops.map(tri => tri[0][1]))];
    const tops0 = lod0.filter(tri => heights.some(y => tri.every(p => p[1] <= y + 0.00051 && p[1] >= y - 0.10051)) &&
      cross(sub(tri[1], tri[0]), sub(tri[2], tri[0]))[1] > 0);
    expect(sampledDistance(lod0, surface), `seed ${seed}: collision`).toBeLessThanOrEqual(0.18);
    if (terrace) expect(sampledDistance(surface, shape === "shelf" ? render[0]! : lod0), `seed ${seed}: render`).toBeLessThanOrEqual(0.18);
    expect(sampledDistance(tops0, tops), `seed ${seed}: caps`).toBeLessThanOrEqual(0.1);
    for (const [a, b] of [[0, 1], [1, 2], [0, 2]] as const) {
      expect(sampledDistance(render[a]!, render[b]!), `seed ${seed}: LOD${a} to LOD${b}`).toBeLessThanOrEqual(0.18);
      expect(sampledDistance(render[b]!, render[a]!), `seed ${seed}: LOD${b} to LOD${a}`).toBeLessThanOrEqual(0.18);
    }
  }
});

test("a character climbs from the apron to the shelf remnant and stops at a one metre ledge face", () => {
  const walk = (recipe: Recipe, seed: number, start: Vec3, travel: number, floor?: Aabb3) => {
    const { points, indices } = generate(recipe, seed).collision[0]!;
    const classified = tris(points, indices).map(triangle => classifyStaticTriangle(...triangle, undefined));
    const blockers = classified.flatMap(triangle => "blocker" in triangle ? [triangle.blocker] : []);
    const surfaces = classified.flatMap(triangle => "surface" in triangle ? [triangle.surface] : []);
    if (floor) blockers.push(floor);
    const solver = new CharacterMovementSolver<string>({
      staticBlockerAabbsNear: () => blockers,
      staticSurfaceTrianglesNear: () => surfaces,
      hasStaticGround: () => true,
    });
    const input: CharacterStepInput<string> = {
      actor: "pawn", feet: start, direction: [0, -1], speed: 3, jumpSpeed: 5, gravity: 20,
      capsule: { radius: 0.32, height: 1.8 }, maxStepHeight: 0.45, maxStepDown: 0.5, maxSlopeAngleDeg: 45,
    };
    const visited = new Set([start[1]]);
    let feet = start;
    for (let i = 0; i < Math.round(travel * 20); i++) {
      const state = solver.step({ ...input, feet }, 1 / 60);
      expect(state.grounded).toBe(true);
      if (!floor) expect(state.feet[2]).toBeLessThan(feet[2]);
      feet = [...state.feet];
      visited.add(Math.round(feet[1] * 1000) / 1000);
    }
    return { feet, visited };
  };
  for (const family of families) {
    const recipe = recipeOf(`Shelf${family}`);
    for (const seed of recipe.variants) {
      const { points, indices } = generate(recipe, seed).collision[0]!;
      const { fronts, tops } = inspectCollision(points, indices, recipe);
      const x = [-1.45, 0.26, 1.25][seed - 1]!;
      const levels = [...new Set(tops.map(([p]) => p[1]))].sort((a, b) => a - b);
      const [, front, toe] = shelfColumn(fronts, x);
      const z = (front! + toe!) / 2;
      const { feet, visited } = walk(recipe, seed, [x, levels[0]!, z], z + 7.1);
      expect(feet[1]).toBeCloseTo(0);
      expect([...visited]).toEqual(expect.arrayContaining([...new Set(tops.map(triangle => triangle[0][1]))]));
    }
  }
  const ledge = walk(recipeOf("LedgeGranite"), 1, [0, -1, 1.25], 3, { min: [-4, -2, -3], max: [4, -1, 3] });
  expect(ledge.feet[1]).toBe(-1);
  expect(ledge.feet[2]).toBeGreaterThan(0);
  expect(ledge.feet[2]).toBeLessThan(0.5);
});

test("a crest notch opens a platform while the joint flats stay in place", () => {
  const recipe = recipeOf("CliffGranite"), seed = 3;
  const front = (notch: number) => {
    const [surface] = generate({ ...recipe, strata: { ...recipe.strata, notch } }, seed).collision;
    const { fronts } = inspectCollision(surface!.points, surface!.indices, recipe);
    return [...fronts].sort(([a], [b]) => a - b);
  };
  const plain = front(0), notched = front(1);
  for (const x of [-4, -3.5, 3.5, 4]) {
    expect(notched.find(([at]) => at === x)).toEqual(plain.find(([at]) => at === x));
  }
  const retreat = notched.map(([x, column]) => {
    const j = plain.findIndex(([at]) => at >= x);
    if (j === 0) return 0;
    const [left, a] = plain[j - 1]!, [right, b] = plain[j]!;
    const z = a.get(0)! + (b.get(0)! - a.get(0)!) * (x - left) / (right - left);
    return z - column.get(0)!;
  });
  expect(Math.max(...retreat)).toBeGreaterThanOrEqual(1);
  expect(Math.max(...retreat)).toBeLessThanOrEqual(1.801);
});

test.each(families)("%s cliff joints reach into the neighbour, vertical in collision, and identical across variants", family => {
  const mid = recipeOf(`Cliff${family}`), left = recipeOf(`Cliff${family}Left`), right = recipeOf(`Cliff${family}Right`);
  const half = mid.size[0] / 2;
  const section = (rock: ReturnType<typeof generate>, side: number) => {
    const meshes = [...rock.lods.map(mesh => ({ points: mesh.positions, indices: mesh.indices })), rock.collision[0]!];
    return meshes.map(({ points, indices }) => {
      const walls = tris(points, indices).filter(tri => {
        const [a, b, c] = tri;
        return atJoint(tri, half, side) && side * cross(sub(b, a), sub(c, a))[0] > 0;
      });
      return { walls, outline: [...new Map(walls.flat().filter(p => p[1] === 0)
        .map(([x, , z]) => [z, [Math.round(x * 1000) / 1000, Math.round(z * 1000) / 1000] as const])).values()]
        .sort((a, b) => b[1] - a[1]) };
    });
  };
  const rock = generate(mid, 1);
  const baselines = new Map([-1, 1].map(side => [side, section(rock, side)]));
  const outlines = [...baselines.values()].map(meshes => meshes[0]!.outline);
  expect(outlines[0]!.map(([x]) => Math.abs(x))).not.toEqual(outlines[1]!.map(([x]) => Math.abs(x)));
  for (const [recipe, sides] of [[mid, [-1, 1]], [left, [1]], [right, [-1]]] as const) {
    for (const seed of [...recipe.variants, 15]) {
      const candidate = generate(recipe, seed);
      for (const side of sides) {
        const baseline = baselines.get(side)!;
        const outline = baseline[0]!.outline;
        expect(outline.length).toBeGreaterThanOrEqual(4);
        expect(outline.length).toBeLessThanOrEqual(5);
        expect(outline[0]![0]).toBe(side * half);
        expect(outline.every(([x]) => side * x >= half && side * x <= half + 0.35)).toBe(true);
        for (const [i, mesh] of section(candidate, side).entries()) {
          expect(mesh.outline).toEqual(outline);
          expect(mesh.walls).toEqual(baseline[i]!.walls);
          if (i === 3) for (const tri of mesh.walls) {
            const [a, b, c] = tri;
            expect(tri.every(([x]) => side * x >= half)).toBe(true);
            expect(Math.abs(cross(sub(b, a), sub(c, a))[1])).toBe(0);
            if (a[0] !== b[0] || b[0] !== c[0]) {
              expect(([[a, b], [b, c], [c, a]] as const).some(([p, q]) => p[0] === q[0] && p[2] === q[2])).toBe(true);
            }
          }
        }
      }
    }
  }
});
