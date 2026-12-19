// Compare the actual paint raster on a 2 m base, without changing the mesh.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DataUtils } from "three/webgpu";
import { writeRegionalPaint } from "../../../src/engine/terrain/regionalPaint.ts";
import { createBrushRegion, createPolygonRegion, createSplineRegion } from "../../../src/engine/terrain/surfaceRegions.ts";

const spacings = [2, 0.5, 0.25, 0.125];
const offsets = Array.from({ length: 33 }, (_, i) => i / 16);
const base = [1, 0, 0, 0, 0, 0, 0, 0];
const identity = { id: "paint", source: "paint", version: 1, priority: 0, paintSpacing: 0.125, layer: 6 };
const bounds = { minX: -8, minZ: -8, maxX: 8, maxZ: 8 };
const step = 0.005;

function raster(region, spacing) {
  const side = Math.round(16 / spacing) + 1;
  const values = new Float32Array(side ** 2 * 8);
  const result = writeRegionalPaint([region], bounds, spacing, spacing === 2 ? 4 : 2, () => base, values);
  assert.equal(result.waiting, false);
  const samples = Float32Array.from({ length: side ** 2 }, (_, i) => {
    const value = values[i * 8 + identity.layer];
    return spacing === 2 ? Math.round(value * 255) / 255 : DataUtils.fromHalfFloat(DataUtils.toHalfFloat(value));
  });
  return ([x, z]) => {
    const fx = (x - bounds.minX) / spacing, fz = (z - bounds.minZ) / spacing;
    const i = Math.floor(fx), j = Math.floor(fz);
    const t = fx - i, u = fz - j;
    const at = (dx, dz) => samples[(j + dz) * side + i + dx];
    return (at(0, 0) * (1 - t) + at(1, 0) * t) * (1 - u) + (at(0, 1) * (1 - t) + at(1, 1) * t) * u;
  };
}

function crossings(sample, from, to) {
  const edges = [];
  let previous = sample(from);
  const count = Math.round((to - from) / step);
  for (let i = 1; i <= count; i += 1) {
    const t = from + i * step, next = sample(t);
    if ((previous >= 0.5) !== (next >= 0.5)) edges.push(t - step + step * (0.5 - previous) / (next - previous));
    previous = next;
  }
  return edges;
}

function summary(values, target) {
  const errors = values.map(value => Math.abs(value - target));
  return { count: values.length, target, min: Math.min(...values), max: Math.max(...values),
    meanAbsoluteError: errors.reduce((sum, value) => sum + value, 0) / values.length, maxError: Math.max(...errors) };
}

function widthSweep(spacing, transition) {
  const widths = [];
  let missing = 0, split = 0;
  for (let degrees = 0; degrees <= 45; degrees += 7.5) {
    const dx = Math.cos(degrees * Math.PI / 180), dz = Math.sin(degrees * Math.PI / 180);
    for (const offset of offsets) {
      const at = (s, t) => [s * dx - (offset + t) * dz, s * dz + (offset + t) * dx];
      const points = [-12, 12].map(s => {
        const [x, z] = at(s, 0);
        return { x, z, height: 0, width: 1.5 };
      });
      const field = raster(createSplineRegion({ ...identity, points, transition, smooth: false }), spacing);
      const edges = crossings(t => field(at(0, t)), -4, 4);
      assert.equal(edges.length % 2, 0);
      if (edges.length === 0) missing += 1;
      if (edges.length > 2) split += 1;
      widths.push(edges.reduce((sum, edge, i) => sum + edge * (i % 2 ? 1 : -1), 0));
    }
  }
  return { spacing, transition, ...summary(widths, 1.5 + transition), missing, split };
}

function shapeErrors(spacing) {
  const polygon = createPolygonRegion({ ...identity, transition: 0.5, polygon: [[-8, -2], [8, 2], [8, 6], [-8, 6]] });
  const polygonField = raster(polygon, spacing);
  const polygonErrors = offsets.map(offset => {
    const x = offset * 2 - 2;
    const [edge] = crossings(z => polygonField([x, z]), -4, 4);
    return edge - (x / 4 - 0.25 * Math.hypot(1, 0.25));
  });
  const radius = 2.25, x = 0.37, z = -0.27;
  const brush = createBrushRegion({ ...identity, x, z, radius, falloff: 1, strength: 1, operation: "paint" });
  const brushField = raster(brush, spacing);
  const brushRadii = offsets.map(offset => {
    const angle = offset * Math.PI;
    const [edge] = crossings(t => brushField([x + Math.cos(angle) * t, z + Math.sin(angle) * t]), 0, 4);
    return edge ?? 0;
  });
  return { spacing, polygon: summary(polygonErrors, 0), brush: summary(brushRadii, radius / 2) };
}

const widths = spacings.flatMap(spacing => [1, 0.25].map(transition => widthSweep(spacing, transition)));
const shapes = spacings.map(shapeErrors);
await mkdir(".forge-cache", { recursive: true });
const run = await mkdtemp(resolve(".forge-cache/yuzey3-paint-"));
await writeFile(join(run, "paint.json"), JSON.stringify({ widths, shapes }, null, 2));
console.log(run);
console.table(widths);
const fine = widths.filter(row => row.spacing === 0.125);
assert.ok(fine.every(row => row.meanAbsoluteError <= 0.02 && !row.missing && !row.split));
assert.ok(shapes.slice(-1).every(({ polygon, brush }) => polygon.maxError <= 0.02 && brush.maxError <= 0.02));
