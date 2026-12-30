import { describe, expect, test } from "vitest";
import { buildSnowCap, sharedSnowCapPlacement, SNOW_CAP_STRIDE, snowCapPlacement, type SnowCapMesh, type SnowCapPart } from "./snowCap.ts";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const upright = { scale: [1, 1, 1], up: [0, 1, 0], mirrored: false } as const;

/** A closed box from `min` to `max`. */
function box(min: number[], max: number[], accept = 1): SnowCapPart {
  const positions: number[] = [];
  for (let i = 0; i < 8; i += 1) positions.push((i & 1 ? max : min)[0]!, (i & 2 ? max : min)[1]!, (i & 4 ? max : min)[2]!);
  return { positions, indices: [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5], local: IDENTITY, accept };
}

const vertex = ({ vertices }: SnowCapMesh, i: number) => {
  const [x, y, z, nx, ny, nz, ox, oy, oz, lift, accept, limit] = vertices.subarray(i * SNOW_CAP_STRIDE, (i + 1) * SNOW_CAP_STRIDE);
  return { p: [x!, y!, z!] as const, n: [nx!, ny!, nz!] as const, out: [ox!, oy!, oz!] as const, lift: lift!, accept: accept!, limit: limit! };
};
const all = (cap: SnowCapMesh) => Array.from({ length: cap.vertices.length / SNOW_CAP_STRIDE }, (_, i) => vertex(cap, i));

/** Each triangle as drawn under `depth` of snow, skirts pushed out: its normal and centre. */
function drawn(cap: SnowCapMesh, depth: number) {
  const at = (i: number) => {
    const { p, out, lift } = vertex(cap, i), bulge = lift * (1 - lift);
    return [p[0] + out[0] * bulge, p[1] + lift * depth, p[2] + out[2] * bulge] as const;
  };
  return Array.from({ length: cap.indices.length / 3 }, (_, t) => {
    const [a, b, c] = [0, 1, 2].map((k) => at(cap.indices[t * 3 + k]!)) as [ReturnType<typeof at>, ReturnType<typeof at>, ReturnType<typeof at>];
    const e = b.map((v, k) => v - a[k]!), f = c.map((v, k) => v - a[k]!);
    const n = [e[1]! * f[2]! - e[2]! * f[1]!, e[2]! * f[0]! - e[0]! * f[2]!, e[0]! * f[1]! - e[1]! * f[0]!];
    return { n, centre: a.map((v, k) => (v + b[k]! + c[k]!) / 3) };
  });
}

describe("snow cap", () => {
  test("a box takes a closed shell over its top alone", () => {
    const cap = buildSnowCap([box([-2, 0, -2], [2, 1, 2])], upright)!;
    expect(all(cap).every(({ p }) => p[1] === 1)).toBe(true);
    // Closed but for the skirt's foot: every other edge has its opposite.
    const edges = new Set<string>();
    for (let i = 0; i < cap.indices.length; i += 1) edges.add(`${cap.indices[i]}>${cap.indices[i % 3 === 2 ? i - 2 : i + 1]}`);
    for (const edge of edges) {
      const [a, b] = edge.split(">").map(Number) as [number, number];
      if (!edges.has(`${b}>${a}`)) expect([vertex(cap, a).lift, vertex(cap, b).lift]).toEqual([0, 0]);
    }
    for (const { n, centre } of drawn(cap, 0.4)) {
      if (centre[1]! > 1.399) expect(n[1]).toBeGreaterThan(0);
      else expect(n[0]! * centre[0]! + n[2]! * centre[2]!).toBeGreaterThan(0);
    }
  });

  test("drawing the edge back folds no triangle of the top over, however thin", () => {
    // A wall's top, whose split diagonals leave points centimetres behind the edge, and a disc's finely cut outline.
    const wall = box([-0.15, 0, -2.5], [0.15, 1, 2.5]);
    const rim = Array.from({ length: 48 }, (_, i) => [Math.sin((i * Math.PI) / 24), 0, Math.cos((i * Math.PI) / 24)]).flat();
    const disc: SnowCapPart = { positions: [...rim, 0, 0, 0], indices: Array.from({ length: 48 }, (_, i) => [i, (i + 1) % 48, 48]).flat(), local: IDENTITY, accept: 1 };
    for (const part of [wall, disc]) {
      const cap = buildSnowCap([part], upright)!;
      const at = (i: number) => {
        // The most the shader draws back (materials/snowCap.ts `RADIUS`).
        const { p, out, limit, lift } = vertex(cap, i), back = Math.min(0.18, 0.27 * limit);
        return { x: p[0] - out[0] * back, z: p[2] - out[2] * back, lift };
      };
      for (let i = 0; i < cap.indices.length; i += 3) {
        const [a, b, c] = [at(cap.indices[i]!), at(cap.indices[i + 1]!), at(cap.indices[i + 2]!)];
        if (a.lift + b.lift + c.lift === 3) expect((b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z)).toBeGreaterThan(0);
      }
    }
  });

  test("long edges split at the placed size and corners reach out both ways", () => {
    const cap = buildSnowCap([box([-1, 0, -1], [1, 1, 1])], { ...upright, scale: [8, 1, 2] })!;
    const top = all(cap).filter(({ lift }) => lift === 1);
    expect(top.length).toBeGreaterThan(33 * 9 - 1);
    const corner = top.find(({ p }) => p[0] === 1 && p[2] === 1)!;
    expect(corner.out[0]).toBeCloseTo(1);
    expect(corner.out[2]).toBeCloseTo(1);
    expect(top.find(({ p }) => p[0] === 0 && p[2] === 0)!.out).toEqual([0, 0, 0]);
  });

  test("snow piles no higher than its footing is wide", () => {
    const limit = (cap: SnowCapMesh | null) => cap && vertex(cap, 0).limit;
    expect(limit(buildSnowCap([box([0, 0, 0], [1, 0.3, 1])], upright))).toBeCloseTo(0.75);
    expect(limit(buildSnowCap([box([0, 0, 0], [10, 1, 0.1])], upright))).toBeCloseTo(0.15, 2);
    expect(buildSnowCap([box([0, 0, 0], [10, 1, 0.01])], upright)).toBeNull();
    expect(buildSnowCap([box([0, 0, 0], [1, 1, 1], 0)], upright)).toBeNull();
  });

  test("a gable's ridge lies flat, its eaves lean", () => {
    const roof: SnowCapPart = { positions: [-2, 0, 0, 2, 0, 0, 2, 1, 2, -2, 1, 2, 2, 0, 4, -2, 0, 4], indices: [0, 2, 1, 0, 3, 2, 3, 4, 2, 3, 5, 4], local: IDENTITY, accept: 1 };
    const top = all(buildSnowCap([roof], upright)!).filter(({ lift }) => lift === 1);
    for (const { p, n } of top) expect(n[1]).toBeCloseTo(p[2] === 2 ? 1 : 2 / Math.sqrt(5), 2);
  });

  test("a turned or mirrored placement keeps the faces that look up in the world", () => {
    // A quarter turn about Z: the box's +X side is its top.
    const turned = snowCapPlacement([0, 2, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 5, 5, 5, 1]);
    expect(turned).toEqual({ scale: [2, 1, 1], up: [1, 0, 0], mirrored: false });
    const cap = buildSnowCap([box([0, 0, 0], [1, 1, 1])], sharedSnowCapPlacement(turned))!;
    expect(all(cap).every(({ p }) => p[0] === 1)).toBe(true);

    const mirrored = snowCapPlacement([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(mirrored.mirrored).toBe(true);
    const part = box([0, 0, 0], [1, 1, 1]);
    const plain = buildSnowCap([part], upright)!, flipped = buildSnowCap([part], mirrored)!;
    expect([...flipped.indices.subarray(0, 3)]).toEqual([plain.indices[0], plain.indices[2], plain.indices[1]].map((i) => all(flipped).findIndex(({ p, lift }) =>
      lift === vertex(plain, i!).lift && p.every((v, k) => v === vertex(plain, i!).p[k]))));
    expect(sharedSnowCapPlacement(mirrored).key).not.toBe(sharedSnowCapPlacement(upright).key);
  });

  test("a yawed placement shares its shell", () => {
    const yaw = (a: number) => sharedSnowCapPlacement(snowCapPlacement([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 9, 9, 9, 1])).key;
    expect(yaw(0.3)).toBe(yaw(2.1));
  });
});
