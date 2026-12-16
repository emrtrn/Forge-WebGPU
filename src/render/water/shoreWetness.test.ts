import { expect, test } from "vitest";
import { buildRiverWaterRibbon } from "../../engine/water/riverRibbon.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { finishWork } from "../../engine/work/cooperativeWork.ts";
import { lakeShoreSegments, riverShoreSegments, shoreFieldSteps } from "./shoreWetness.ts";

test("the distance field follows a diagonal lake contour and ends at the authored width", () => {
  const field = finishWork(shoreFieldSteps([0, 0, 4, 4], 1, lakeShoreSegments([0, 0, 4, 4]), 0, 1, (x, z) => x < z));
  const distance = (x: number, z: number) => field.pixels[(z * field.nx + x) * 4]! * 2 / 255 - 1;
  for (const i of [12, 20, 28]) {
    expect(distance(i, i)).toBeCloseTo(0, 2);
    expect(distance(i + 4, i)).toBeCloseTo(0.5 / Math.SQRT2, 2);
    expect(distance(i - 4, i)).toBeCloseTo(-distance(i + 4, i), 2);
    expect(distance(i + 12, i)).toBe(1);
  }
});

test("a sloped river stamps the water line with local height and leaves the ribbon ends dry", () => {
  const river = new RiverSurfaceQuery({
    positions: [0, 10, -1, 0, 10, 1, 4, 14, -1, 4, 14, 1],
    indices: [0, 1, 2, 1, 3, 2],
    bedDepths: [1, -1, 1, -1],
    flowDirections: [1, 0, 1, 0, 1, 0, 1, 0],
    flowSpeedMultipliers: [1, 1, 1, 1],
  });
  const field = finishWork(shoreFieldSteps([0, -1, 4, 1], 1, riverShoreSegments(river), 10, 4, (x, z) => river.depthAt(x, z) !== null));
  const sample = (x: number, z: number) => {
    const i = (Math.floor((z - field.minZ) * field.nz / field.spanZ) * field.nx
      + Math.floor((x - field.minX) * field.nx / field.spanX)) * 4;
    return { distance: field.pixels[i]! * 2 / 255 - 1, level: 10 + (field.pixels[i + 1]! * 256 + field.pixels[i + 2]!) * 4 / 65535 };
  };
  expect(sample(0.5625, 0.3125).distance).toBeCloseTo(0.3125, 2);
  expect(sample(0.5625, 0.3125).level).toBeCloseTo(10.5625, 3);
  expect(sample(3.5625, 0.3125).level).toBeCloseTo(13.5625, 3);
  expect(sample(-0.0625, -1.1875).distance).toBe(1);
});

test("a long river keeps its surface: the grid follows its triangles, not the area it crosses", () => {
  // 1.0 km across a 1.0 x 0.3 km box: a grid of 16,384 cells held over 64 triangles a cell and dropped the river.
  const ids = ["a", "b", "c", "d"], at = [[0, 0], [480, 150], [500, 160], [990, 300]] as const;
  const ribbon = buildRiverWaterRibbon({
    id: "r", smooth: false,
    points: at.map(([x, z], i) => ({ id: ids[i]!, position: [x, 0, z], width: 8, falloff: 4 })),
    segments: ids.slice(1).map((id, i) => ({ id: `s${i}`, startPointId: ids[i]!, endPointId: id })),
  } as Parameters<typeof buildRiverWaterRibbon>[0], { surfaceLevel: 0, widthScale: 1, sampleSpacing: 0.6, heightAt: () => -2 });
  const river = new RiverSurfaceQuery(ribbon);
  expect(river.depthAt(240, 75)).toBeCloseTo(2);
  expect(river.depthAt(745, 230)).toBeCloseTo(2);
  expect(river.depthAt(240, 150)).toBeNull();
});
