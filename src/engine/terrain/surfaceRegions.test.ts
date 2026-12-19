import { expect, test } from "vitest";
import {
  createBrushRegion, createPolygonRegion, createSplineRegion, createSurfaceQuery,
  type SurfaceRegion,
} from "./surfaceRegions.ts";

const base = { height: 10, weights: [0.75, 0.25, 0, 0], geometrySpacing: 2, paintSpacing: 2 };
const profile = { version: 1, transition: 1, geometrySpacing: 1, paintSpacing: 0.5 };
const path = [{ x: -8, z: 0, width: 2, height: 5 }, { x: 8, z: 0, width: 2, height: 5 }];
const box = [[-4, -4], [4, -4], [4, 4], [-4, 4]] as const;
const brush = { source: "manual", version: 1, priority: 30, x: 0, z: 0, radius: 4, falloff: 2, strength: 1 };

function bothOrders(...regions: SurfaceRegion[]) {
  const forward = createSurfaceQuery(regions), reverse = createSurfaceQuery(regions.reverse());
  return (x: number, z: number) => {
    const result = forward(x, z, base);
    expect(reverse(x, z, base)).toEqual(result);
    return result;
  };
}

test("spline interpolates grade, width and transverse profile, including the outside of a smooth bend", () => {
  const line = {
    ...profile, id: "trail", source: "trail", priority: 2, layer: 2,
    points: [{ x: -5, z: 0, width: 2, height: 2 }, { x: 5, z: 0, width: 6, height: 4 }],
    section: [[0, -0.2], [0.5, 0], [1, 0.1]],
  } as const;
  const sample = createSurfaceQuery([createSplineRegion(line)]);
  expect(sample(0, 0, base).height).toBeCloseTo(2.8);
  expect(sample(0, -1.5, base).height).toBeCloseTo(3.05);
  expect(sample(0, 2.5, base).height).toBeCloseTo(6.55);
  expect(sample(0, 2.5, base).weights).toEqual([0.375, 0.125, 0.5, 0]);
  expect(sample(0, 3, base).effects).toEqual([]);
  const bend = createSplineRegion({ ...line, smooth: true, points: [
    { x: -8, z: 0, width: 1, height: 3 }, { x: 0, z: 0, width: 1, height: 3 }, { x: 0, z: 8, width: 1, height: 3 },
  ] });
  // The smoothed incoming segment bows below z=0. Its transition goes beyond the control hull.
  expect(bend.bounds.minZ).toBeLessThan(-1.5);
  expect(createSurfaceQuery([bend])(-4.5, -1.75, base).effects).toHaveLength(1);
});

test("bridge masks grade and paint up to both abutments and leaves the channel below intact", () => {
  const bridge = createSplineRegion({ ...profile, id: "road", source: "road", priority: 3, layer: 2, points: path, bridges: [[5, 11]] });
  const river = createSplineRegion({
    ...profile, id: "river", source: "river", priority: 1, layer: 3,
    points: path.map(p => ({ ...p, z: p.x, x: 0, height: 1 })),
  });
  const sample = bothOrders(bridge, river);
  for (const z of [-1.5, -1, 0, 1, 1.5]) expect(sample(0, z)).toEqual(createSurfaceQuery([river])(0, z, base));
  for (const sign of [-1, 1]) {
    expect(sample(sign * 2.99, 0).effects).toEqual([]);
    expect(sample(sign * 3, 0)).toMatchObject({ height: 5, weights: [0, 0, 1, 0] });
  }
});

test("river and lake share one bed even at half coverage, and either source can be removed", () => {
  const bed = { version: 1, priority: 2, geometrySpacing: 0.5, transition: 1, bedId: "outlet" };
  const river = createSplineRegion({ ...bed, id: "brook", source: "brook", points: path });
  const lake = createPolygonRegion({
    ...bed, id: "pool", source: "pool", height: 5, polygon: [[0, -1], [6, -1], [6, 1], [0, 1]],
  });
  const sample = bothOrders(river, lake);
  for (const x of [-2, -0.5, 0, 1]) {
    expect(sample(x, 0).height).toBe(5);
    expect(sample(x, 1.5).height).toBe(7.5);
  }
  const deeper = createPolygonRegion({ ...bed, id: "deep", source: "deep", polygon: box, height: 2 });
  const joined = bothOrders(deeper, river);
  expect(joined(0, 0).height).toBeCloseTo(3.5);
  expect(joined(0, 1.5).height).toBeCloseTo(3);
  expect(joined(0, 2).height).toBe(2);
  expect(createSurfaceQuery([river])(0, 1.5, base).height).toBe(7.5);
  expect(createSurfaceQuery([deeper])(0, 1.5, base).height).toBe(2);
  expect(() => createSurfaceQuery([river, { ...lake, priority: 3 }])).toThrow(/shared bed priority/);
});

test("sloped field, road, entrance and foundation resolve spacing separately from content", () => {
  const field = createPolygonRegion({
    ...profile, id: "field", source: "field", polygon: [...box, box[0]], priority: 1,
    height: 7, slopeX: 0.25, layer: 1, geometrySpacing: 0.25,
  });
  const road = createSplineRegion({ ...profile, id: "road", source: "road", points: path, priority: 3, layer: 2, paintSpacing: 0.125 });
  const yard = createPolygonRegion({
    ...profile, id: "yard", source: "yard", polygon: [[-2, 1], [2, 1], [2, 4], [-2, 4]],
    priority: 2, height: 5, slopeZ: 0.5, layer: 3,
  });
  const pad = createPolygonRegion({
    ...profile, id: "pad", source: "pad", polygon: [[-1, 3], [1, 3], [1, 4], [-1, 4]],
    priority: 4, height: 6, layer: 3,
  });
  const sample = bothOrders(yard, field, pad, road);
  expect(sample(0, 1)).toMatchObject({ height: 5, weights: [0, 0, 1, 0], geometrySpacing: 0.25, paintSpacing: 0.125 });
  expect(sample(0, 1.001).height).toBeCloseTo(5, 5);
  expect(sample(0, 3)).toMatchObject({ height: 6, weights: [0, 0, 0, 1] });
  expect(sample(0, -3).effects[0]).toMatchObject({ distance: -1, targetHeight: 8 });
  expect(sample(0, -4.5).height).toBe(9);
  expect(sample(0, -5).effects).toEqual([]);
  expect(createSurfaceQuery([field])(0, 0, base).height).toBe(8);
});

test("brush edits keep channels independent over regeneration, erase to base and leave inputs intact", () => {
  const colour = createBrushRegion({ ...brush, id: "a", operation: "paint", layer: 2, paintSpacing: 0.25 });
  const raise = createBrushRegion({ ...brush, id: "b", operation: "raise", geometrySpacing: 0.5, x: 2, radius: 2 });
  const erase = createBrushRegion({ ...brush, id: "c", operation: "erase", layer: 2, paintSpacing: 1, strength: 0.5 });
  const sample = bothOrders(raise, colour);
  expect(sample(-2, 0)).toMatchObject({ height: 10, geometrySpacing: 2, weights: [0.5625, 0.1875, 0.25, 0] });
  expect(sample(2, 0)).toMatchObject({ height: 11, weights: [0.5625, 0.1875, 0.25, 0] });
  expect(bothOrders(erase, colour)(0, 0).weights).toEqual([0.5, 0, 0.5, 0]);
  const road = createSplineRegion({ ...profile, id: "road", source: "old", points: path, layer: 3, priority: 5 });
  expect(bothOrders(road, raise, colour)(2, 0)).toMatchObject({ height: 6, weights: [0, 0, 0.25, 0.75] });
  expect(createSurfaceQuery([road, raise, colour], new Set(["old"]))(2, 0, base)).toEqual(sample(2, 0));
  expect(base.weights).toEqual([0.75, 0.25, 0, 0]);
});

test("base spacing disables only its own channel, ties use region id and missing sources are a pass-through", () => {
  const a = createPolygonRegion({ ...profile, id: "a", source: "pad", priority: 1, polygon: box, height: 11, layer: 1 });
  const b = createPolygonRegion({ ...profile, id: "b", source: "pad", priority: 1, polygon: box, height: 12, layer: 2 });
  expect(bothOrders(a, b)(0, 0)).toMatchObject({ height: 12, weights: [0, 0, 1, 0] });
  const query = createSurfaceQuery([b]);
  const paint = query(0, 0, { ...base, geometrySpacing: 1 });
  expect(paint.height).toBe(base.height);
  expect(paint.effects[0]).not.toHaveProperty("targetHeight");
  const geometry = query(0, 0, { ...base, paintSpacing: 0.5 });
  expect(geometry.weights).toBe(base.weights);
  expect(geometry.effects[0]).not.toHaveProperty("layer");
  expect(createSurfaceQuery([b, a], new Set(["pad"]))(0, 0, base)).toEqual({ ...base, effects: [] });
  expect(createSurfaceQuery([])(0, 0, base)).toEqual({ ...base, effects: [] });
  expect(() => createSurfaceQuery([a, a])).toThrow(/duplicate id/);
});
