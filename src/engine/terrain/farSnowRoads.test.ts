import { expect, test } from "vitest";
import { buildFarSnowRoads } from "./farSnowRoads.ts";
import { createRoadTops, type RoadChunk } from "./roadTops.ts";
import { SnowUseProfiles, TRAFFIC_AMOUNT, type SnowUseProfile } from "./snowUse.ts";

function strip(from: number, to: number, x = 0, traffic: number = TRAFFIC_AMOUNT.high,
  left = -3, right = 3, y = 2, swapped = false): RoadChunk {
  const uv = (a: number, b: number) => swapped ? [b, a] : [a, b];
  return {
    profile: 1, indices: new Uint32Array([0, 1, 2, 2, 1, 3]),
    positions: new Float32Array([x + left, y, from, x + left, y, to, x + right, y, from, x + right, y, to]),
    uv: new Float32Array([...uv(left, from), ...uv(left, to), ...uv(right, from), ...uv(right, to)]),
    use: new Float32Array(Array(4).fill([swapped ? 2 : 1, traffic]).flat()),
  };
}

function build(chunks: RoadChunk[], paved = false) {
  const profiles = new SnowUseProfiles();
  const walk: SnowUseProfile["walks"][0] = paved ? [3.2, 5] : null;
  profiles.add({ lanes: 2, laneWidth: 3, centre: 0, half: 3, path: false, walks: [walk, walk] });
  const tops = createRoadTops(chunks, [5000, 12, -400], profiles.entries);
  return buildFarSnowRoads(chunks, tops, profiles.entries, 12);
}

for (const paved of [false, true]) test("both banks continue across chunk and cell cuts " + (paved ? "over the kerb" : "onto the verge"), () => {
  const chunks = [strip(124, 128), strip(128, 132, 0, .9, -3, 3, 2, true)];
  if (paved) chunks.push(strip(124, 132, 0, .9, 3.2, 5, 2.15), strip(124, 132, 0, .9, -5, -3.2, 2.15));
  const counts = new Map<number, number>();
  const cells = build(chunks, paved);
  for (const { positions, frame, shape, indices, normals } of cells) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
      if (!shape[a * 4 + 2]) continue;
      const k = Math.min(frame[4 * a + 1]!, frame[4 * b + 1]!, frame[4 * c + 1]!);
      const key = k * Math.sign(frame[4 * a]!);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (let i = 0; i < positions.length / 3; i++) {
      const x = positions[3 * i]!, z = positions[3 * i + 2]!;
      expect(frame[4 * i]).toBeCloseTo(x);
      expect(frame[4 * i + 1]).toBe(z);
      expect(frame[4 * i + 2]).toBeCloseTo(.9);
      expect(shape[4 * i]).toBe(3);
      if (!shape[4 * i + 2]) continue;
      expect(normals[3 * i + 1]).toBe(1);
      expect(frame[4 * i + 3]).toBe(z === 124 || z === 132 ? 1 : 0);
      expect(positions[3 * i + 1]).toBeCloseTo(paved && Math.abs(x) > 3.201 ? 2.15 : 2);
      if (shape[4 * i + 3]) {
        expect(shape[4 * i + 3]).toBeCloseTo(.4);
        expect(Math.abs(x)).toBeCloseTo(paved ? 4.02 : 4.27);
      }
    }
  }
  expect(counts.size).toBe(16);
  for (let k = 124; k < 132; k++) for (const side of [-1, 1]) expect(counts.get(side * k)).toBe(14);
});

test("low traffic keeps just the surface, without banks, underside or unused triangles, its edge strip unworn", () => {
  const road = strip(2, 6, 8, TRAFFIC_AMOUNT.low);
  const cells = build([road, { ...road, blend: new Float32Array([0, 1, 0, 0]) },
    { ...road, indices: new Uint32Array([2, 1, 0]) }, strip(6, 8, 8, 0)]);
  expect(cells).toHaveLength(1);
  expect(cells[0]!.indices).toHaveLength(12);
  expect(cells[0]!.positions).toHaveLength(24);
  expect([...cells[0]!.frame].filter((v, i) => i % 4 === 2 && v === 0)).toHaveLength(4);
});

test("a mixed mouth duplicates the two shared vertices and drops the frame", () => {
  const road = strip(2, 6, 8, TRAFFIC_AMOUNT.low);
  road.use![6] = 0;
  const [cell] = build([road]);
  expect(cell!.positions).toHaveLength(18);
  for (const i of cell!.indices.slice(3)) {
    expect(cell!.shape[i * 4]).toBe(2);
    expect([...cell!.frame.slice(4 * i, 4 * i + 4)]).toEqual([0, 0, Math.fround(.2), 1]);
  }
});

test("a paved mouth cuts the bank on its side only", () => {
  const mouth = strip(4, 8, 10, .9, 2, 6, 2.01);
  for (let i = 0; i < mouth.use!.length; i += 2) mouth.use![i] = 0;
  const [cell] = build([strip(1, 11, 10), mouth]);
  const sides = new Set<number>();
  for (let i = 0; i < cell!.shape.length; i += 4) {
    if (cell!.frame[i + 1] === 6 && cell!.shape[i + 2]) sides.add(Math.sign(cell!.frame[i]!));
    if (cell!.shape[i] === 2) expect(cell!.frame[i + 3]).toBe(1);
  }
  expect([...sides]).toEqual([-1]);
});

test("a 3 km network keeps a single segment per metre and side across 128 m cells", () => {
  const chunks = Array.from({ length: 100 }, (_, i) => strip(i * 30, (i + 1) * 30));
  const cells = build(chunks);
  expect(cells.length).toBe(2 * Math.ceil(3000 / 128));
  const triangles = cells.reduce((sum, cell) => sum + cell.indices.length / 3, 0);
  expect(triangles).toBe(2 * chunks.length + 3000 * 2 * 14);
});

test("two roads sharing a profile and along metres have independent banks", () => {
  const cells = build([strip(2, 6, 10), strip(2, 6, 22)]);
  let triangles = 0;
  for (const { indices, shape, positions } of cells) for (let i = 0; i < indices.length; i += 3) {
    if (!shape[indices[i]! * 4 + 2]) continue;
    const x = Array.from(indices.slice(i, i + 3), v => positions[v * 3]!);
    expect(Math.max(...x) - Math.min(...x)).toBeLessThan(1);
    triangles++;
  }
  expect(triangles).toBe(4 * 4 * 14);
});
