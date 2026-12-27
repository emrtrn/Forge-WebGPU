import { expect, test } from "vitest";
import { createLakeFixture } from "../../engine/water/lakeTestFixture.ts";
import { LakeSurfaceQuery } from "../../engine/water/lakeInteraction.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "../../engine/water/terrainLakeWater.ts";
import { finishWork } from "../../engine/work/cooperativeWork.ts";
import { lakeSnowLine, riverSnowLine } from "./waterLineSnow.ts";

test("a shifted sloping ribbon keeps local levels, dry triangles and holes in the snow lookup", () => {
  const query = new RiverSurfaceQuery({
    positions: [-2, 3, -1, 2, 1, -1, -2, 3, 3, 2, 1, 3, 3, 0, 3],
    indices: [0, 1, 2, 1, 3, 4],
    bedDepths: [1, 0, 1, 0, 0], flowDirections: new Float32Array(10), flowSpeedMultipliers: new Float32Array(5),
  }, [102, -5, 21]);
  const line = finishWork(riverSnowLine(query));
  expect(line.origin).toEqual([100, 20]);
  const { data, width, spacing } = line;
  const candidates = (x: number, z: number) => {
    const cell = Math.floor((z - 20) / spacing) * width + Math.floor((x - 100) / spacing);
    return data.slice(data[cell], data[cell + 1]);
  };
  for (const x of [100.25, 101.5, 103]) {
    const refs = candidates(x, 20.25);
    expect(refs).toHaveLength(1);
    const start = refs[0]! * 4;
    const [a, b, c] = [0, 4, 8].map(i => data.slice(start + i, start + i + 4)) as [Float32Array, Float32Array, Float32Array];
    expect([...a]).toEqual([0, 0, -2, 1]);
    expect([...b]).toEqual([4, 0, -4, 0]);
    expect([...c]).toEqual([0, 4, -2, 1]);
    const fraction = (x - 100) / b[0]!;
    expect(a[2]! * (1 - fraction) + b[2]! * fraction).toBeCloseTo(query.sampleAt(x, 20.25)!.level);
  }
  expect(candidates(104.5, 23.5)).toHaveLength(0);
  expect(query.sampleAt(103, 23)).toBeNull();
  expect(candidates(103, 23)).toHaveLength(1); // Inside the box, outside the triangle.
});

test("lake snow follows the clipped mesh through an island, a narrow channel and a disconnected basin", async () => {
  const fixture = createLakeFixture();
  const snapshot = await prepareLakeSnapshot(fixture, { ...fixture.lake, surfaceLevel: 12.13 });
  const shape = await buildLakeGeometry(snapshot);
  const query = new LakeSurfaceQuery(shape);
  const line = finishWork(lakeSnowLine(shape.coverage!, snapshot));
  expect(line.level).toBe(12.13);
  const { data, width, origin, spacing } = line;
  for (const [x, z] of [[0, 0], [15, 0], [30, 0], [-20, -12], [16.1, 0.1], [16.2, 0.95], [16.4, 0.1]] as const) {
    const u = (x - origin[0]) / spacing, v = (z - origin[1]) / spacing;
    const i = (Math.floor(v) * width + Math.floor(u)) * 4;
    const fx = u % 1, fz = v % 1;
    const depth = fx + fz <= 1
      ? data[i]! * (1 - fx - fz) + data[i + 1]! * fx + data[i + 2]! * fz
      : data[i + 3]! * (fx + fz - 1) + data[i + 1]! * (1 - fz) + data[i + 2]! * (1 - fx);
    expect(Math.max(0, depth)).toBeCloseTo(query.depthAt(x, z) ?? 0, 5);
  }
});
