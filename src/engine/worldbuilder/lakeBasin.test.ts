import assert from "node:assert/strict";
import { test } from "vitest";
import { createBriefTerrain, lakeOutline } from "./briefTerrain.ts";
import { CellHeap } from "./cellHeap.ts";
import { insidePolygon } from "./field.ts";
import { oceanLandDistance } from "./island.ts";
import { BASIN_SHORE_POINTS, basinLake, type BasinLake, type BasinRequest } from "./lakeBasin.ts";
import type { WorldPoint } from "./normalize.ts";
import { randomWorldBrief } from "./randomWorld.ts";
import { briefWorldBounds, normalizeWorldBrief } from "./worldBrief.ts";

const bowl = (x: number, z: number) => (x * x + z * z) / 1000;
const request: BasinRequest = {
  ground: bowl, start: [0, 0], closed: () => false, cell: 4,
  area: Math.PI * 220 ** 2, leastArea: Math.PI * 35 ** 2, leastDepth: 2, span: 660,
};

function checkSimple(line: WorldPoint[]) {
  assert.equal(new Set(line.map(p => p.join(","))).size, line.length);
  for (const [i, [x, z]] of line.entries()) {
    const [bx, bz] = line[(i + 1) % line.length]!;
    const dx = bx - x, dz = bz - z;
    for (let j = i + 2; j < line.length; j++) {
      if (!i && j === line.length - 1) continue;
      const [u, v] = line[j]!, [s, t] = line[(j + 1) % line.length]!;
      const cross = dx * (t - v) - dz * (s - u);
      if (!cross) continue;
      const a = ((u - x) * (t - v) - (v - z) * (s - u)) / cross;
      const b = ((u - x) * dz - (v - z) * dx) / cross;
      assert.ok(a < 0 || a > 1 || b < 0 || b > 1, `edges ${i} and ${j} cross`);
    }
  }
}

function checkLake(options: BasinRequest, lake: BasinLake) {
  assert.ok(lake.polygon.length >= 3 && lake.polygon.length <= BASIN_SHORE_POINTS);
  assert.ok(lake.depth >= options.leastDepth);
  const line = lakeOutline(lake.polygon);
  checkSimple(line);
  const xs = line.map(p => p[0]), zs = line.map(p => p[1]);
  for (const axis of [xs, zs]) assert.ok(Math.max(...axis) - Math.min(...axis) <= options.span);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cz = (Math.max(...zs) + Math.min(...zs)) / 2;
  let area = 0, lowest = Infinity, highest = -Infinity;
  for (const [i, [x, z]] of line.entries()) {
    const [u, v] = line[(i + 1) % line.length]!;
    area += (u - x) * (z + v) / 2;
    // Include the brief's samples and three more between each pair.
    const steps = 4 * Math.ceil(Math.hypot(u - x, v - z) / 4);
    for (let k = 0; k < steps; k++) {
      const px = x + (u - x) * k / steps, pz = z + (v - z) * k / steps;
      const angle = Math.atan2(pz - cz, px - cx);
      for (const reach of [0, 8, 16]) {
        const sx = px + reach * Math.cos(angle), sz = pz + reach * Math.sin(angle);
        assert.ok(!options.closed(sx, sz));
        const h = options.ground(sx, sz);
        lowest = Math.min(lowest, h);
        if (!reach) highest = Math.max(highest, h);
      }
    }
  }
  assert.ok(Math.abs(Math.abs(area) - lake.area) < 1e-6);
  assert.ok(lake.area >= options.leastArea && lake.area <= options.area * 1.1);
  assert.ok(lowest >= lake.shore - 0.75, `ring loses ${lake.shore - lowest} m`);
  assert.ok(highest <= lake.shore + 6, `shore rises ${highest - lake.shore} m`);
}

test("an off-centre start fills an oval bowl just below its 10 m saddle", () => {
  const options: BasinRequest = {
    ...request, start: [24, -16],
    ground: (x, z) => Math.min(x * x / 1000, 10 + (100 - x) * 0.15) + z * z / 640,
  };
  const lake = basinLake(options);
  assert.ok(lake?.full);
  assert.ok(lake.shore > 8.5 && lake.shore < 10);
  assert.equal(lake.depth, lake.shore);
  checkLake(options, lake);
  assert.deepEqual(basinLake(options), lake);
});

test("a large basin fills to the area budget without sampling the whole map", () => {
  const options = { ...request, area: Math.PI * 320 ** 2, cell: 8, span: 960 };
  const grid = new Set<string>();
  let samples = 0;
  const lake = basinLake({ ...options, ground(x, z) {
    samples++;
    if (!(x % 8) && !(z % 8)) {
      const key = `${x},${z}`;
      assert.ok(!grid.has(key), `sampled ${key} twice`);
      grid.add(key);
    }
    return bowl(x, z);
  } });
  assert.ok(lake && !lake.full);
  assert.ok(Math.abs(lake.area / options.area - 1) < 0.03);
  assert.ok(samples < 12000, `${samples} ground samples`);
  checkLake(options, lake);
});

test("two hollows join across their low divide before the outer saddle spills", () => {
  const options: BasinRequest = {
    ...request, start: [-58, 0],
    ground: (x, z) => Math.min(((Math.abs(x) - 58) ** 2 + z * z) / 900, 12 + (162 - x) * 0.18 + z * z / 600),
  };
  const lake = basinLake(options);
  assert.ok(lake?.full && lake.shore > 10 && lake.shore < 12);
  for (const x of [-58, 0, 58]) assert.ok(insidePolygon(x, 0, lakeOutline(lake.polygon)));
  checkLake(options, lake);
});

test("a closed rim leaves room for the bank or rules out the lake", () => {
  const options = { ...request, closed: (x: number, z: number) => Math.hypot(x, z) >= 100 };
  const lake = basinLake(options);
  assert.ok(lake && !lake.full);
  checkLake(options, lake);
  assert.equal(basinLake({ ...options, leastArea: Math.PI * 86 ** 2 }), null);
});

test("the span limits a lake even with area to spare", () => {
  const options = { ...request, span: 170 };
  const lake = basinLake(options);
  assert.ok(lake && !lake.full && lake.area > Math.PI * 80 ** 2);
  checkLake(options, lake);
});

test("a slope has nowhere to hold water", () => {
  assert.equal(basinLake({ ...request, ground: (x, z) => 30 - 0.1 * x + 0.04 * z }), null);
});

// Fill from the map edge on a separate 16 m drainage grid.
function basins(ground: BasinRequest["ground"], min: WorldPoint, max: WorldPoint): WorldPoint[] {
  const side = (max[0] - min[0]) / 16 + 1;
  const at = (i: number): WorldPoint => [min[0] + i % side * 16, min[1] + Math.floor(i / side) * 16];
  const height = Float64Array.from({ length: side * side }, (_, i) => ground(...at(i)));
  const fill = new Float64Array(height.length).fill(Infinity);
  const heap = new CellHeap(fill);
  for (let i = 0; i < height.length; i++) {
    if (i < side || i >= height.length - side || i % side === 0 || i % side === side - 1) {
      fill[i] = height[i]!;
      heap.push(i);
    }
  }
  const steps = [1, -1, side, -side, side + 1, side - 1, 1 - side, -1 - side];
  while (heap.size) {
    const i = heap.pop();
    for (const step of steps) {
      const next = i + step;
      if (fill[next] !== Infinity || Math.abs(next % side - i % side) > 1) continue;
      fill[next] = Math.max(height[next]!, fill[i]!);
      heap.push(next);
    }
  }
  const starts: WorldPoint[] = [];
  const wet = height.map((h, i) => Number(fill[i]! - h > 0.3));
  for (let i = 0; i < height.length; i++) {
    if (!wet[i]) continue;
    const queue = [i];
    wet[i] = 0;
    let bottom = i;
    for (const j of queue) {
      if (height[j]! < height[bottom]!) bottom = j;
      for (const next of [j - 1, j + 1, j - side, j + side]) {
        if (!wet[next]) continue;
        wet[next] = 0;
        queue.push(next);
      }
    }
    if (fill[bottom]! - height[bottom]! >= 4 && queue.length * 16 ** 2 >= Math.PI * 50 ** 2) starts.push(at(bottom));
  }
  return starts;
}

for (const [landform, mountainHeight] of [
  ["hills", "medium"], ["mountains", "medium"], ["mountains", "high"], ["coast", "medium"],
] as const) {
  test(`most deep basins hold lakes in 2 km ${landform} (${mountainHeight})`, () => {
    let tried = 0, lakes = 0;
    for (const seed of [1, 3, 7]) {
      const { brief, issues } = normalizeWorldBrief(randomWorldBrief({
        id: "b", name: "b", seed, size: "2km", landform, mountainHeight, settlements: [], roads: "between", rivers: 0, lakes: 0,
      }).brief);
      assert.deepEqual(issues, []);
      const { min, max } = briefWorldBounds(brief!);
      const { ground, ocean } = createBriefTerrain(brief!);
      const closed = (x: number, z: number) => x <= min[0] || x >= max[0] || z <= min[1] || z >= max[1]
        || (!!ocean && oceanLandDistance(ocean, x, z) <= 0);
      for (const start of basins(ground, min, max)) {
        const options = { ...request, ground, closed, start };
        tried++;
        const lake = basinLake(options);
        if (!lake) continue;
        checkLake(options, lake);
        lakes++;
      }
    }
    assert.ok(tried > 0 && lakes >= 0.8 * tried, `${lakes} lakes in ${tried} deep basins`);
  });
}
