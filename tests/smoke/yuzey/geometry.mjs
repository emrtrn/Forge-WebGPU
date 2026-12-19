// Yüzey.2: node tests/smoke/yuzey/geometry.mjs (synthetic flat world, no browser).
import assert from "node:assert/strict";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createRegionalLod } from "../../../src/engine/terrain/regionalLod.ts";
import { TerrainLodSelector, TERRAIN_LOD_MAX_DETAIL_LEVELS } from "../../../src/engine/terrain/terrainLod.ts";
import { TERRAIN_PATCH_QUADS } from "../../../src/engine/terrain/terrainRenderData.ts";
import { createBrushRegion, createSurfaceQuery } from "../../../src/engine/terrain/surfaceRegions.ts";
import { terrainDrawnNodeAt, terrainVisualSample, terrainVisualVertex } from "../../../src/engine/terrain/terrainVisualHeight.ts";
import { BASE_SPACING, GEOMETRY_BOUNDS, GEOMETRY_CASES, GEOMETRY_SPACINGS } from "./geometryCases.mjs";

const { minX, minZ, maxX, maxZ } = GEOMETRY_BOUNDS;
const extent = [maxX - minX, maxZ - minZ];
const q = TERRAIN_PATCH_QUADS;
const seed = 0x721a9e3d;
const nearRadius = 24;
const nearSamples = 8192;
const cameraHeight = 6;
const fadeRange = BASE_SPACING * 24;
const acceptanceP95M = 0.02;
const baseSurface = { height: 0, weights: [1, 0], geometrySpacing: BASE_SPACING, paintSpacing: BASE_SPACING };

function rng(initial) {
  let state = initial;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state + 0.5) / 2 ** 32;
  };
}

function makeSelector(spacing) {
  const tileQuads = Math.max(q, 128 / spacing);
  return new TerrainLodSelector({ tileQuads, spacing, tilesX: 2, tilesZ: 1, origin: [minX, 0, minZ] },
    () => ({ min: 0, max: 0 }), { patchQuads: q });
}

const selector = makeSelector(BASE_SPACING);
const zeroTile = { size: selector.world.tileQuads + 1, heights: new Float32Array((selector.world.tileQuads + 1) ** 2) };
const global = { width: 2, height: 2, spacing: extent[0], heights: new Float32Array(4) };

function terrainOffset(region, spacing) {
  if (region?.geometrySpacing === undefined) return undefined;
  const query = createSurfaceQuery([region]);
  const samples = new Map();
  const texel = (ix, iz) => {
    const key = iz * (extent[0] / spacing + 1) + ix;
    if (!samples.has(key)) samples.set(key, Math.fround(query(ix * spacing + minX, iz * spacing + minZ, baseSurface).height));
    return samples.get(key);
  };
  return ([cx, cy, cz]) => (x, z, baseHeight) => {
    const distance = Math.hypot(x - cx, baseHeight - cy, z - cz);
    if (distance >= fadeRange) return 0;
    const t = Math.max(0, (distance - fadeRange * 2 / 3) / (fadeRange / 3));
    const gx = x / spacing, gz = z / spacing;
    const ix = Math.min(Math.floor(gx), extent[0] / spacing - 1);
    const iz = Math.min(Math.floor(gz), extent[1] / spacing - 1);
    const fx = gx - ix, fz = gz - iz;
    const top = texel(ix, iz) * (1 - fx) + texel(ix + 1, iz) * fx;
    const bottom = texel(ix, iz + 1) * (1 - fx) + texel(ix + 1, iz + 1) * fx;
    return (top * (1 - fz) + bottom * fz) * (1 - t * t * (3 - 2 * t));
  };
}

function frameSurface(camera, offset) {
  const localCamera = [camera[0] - minX, camera[1], camera[2] - minZ];
  return {
    ...selector.world, extent, patchQuads: q, tiles: { tile: () => zeroTile },
    global, camera: localCamera, regionalOffset: offset?.(localCamera),
  };
}

function makeFrame(camera, regional, offset) {
  const selection = selector.select(camera, undefined, null, regional);
  const nodes = selection.map(node => ({
    x0: node.offsetX - minX, z0: node.offsetZ - minZ, size: node.size,
    tile: node.tileKey === null ? null : { x: Number(node.tileKey.split("_")[0]), z: 0 },
    morph: node.morphRange, edgeMorph: node.edgeMorph,
  }));
  return { selection, nodes, surface: frameSurface(camera, offset) };
}

function heightAt(frame, x, z) {
  const sample = terrainVisualSample(frame.surface, frame.nodes, x - minX, z - minZ);
  assert(sample, `Missing terrain triangle at (${x}, ${z})`);
  return sample.height;
}

function summarize(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return { points: sorted.length, p95M: sorted[Math.ceil(sorted.length * 0.95) - 1], maxM: sorted.at(-1) };
}

function nearPoints(fixture) {
  const random = rng(seed);
  const points = [];
  const [cx, cz] = fixture.focus;
  while (points.length < nearSamples) {
    const x = cx + (random() * 2 - 1) * nearRadius;
    const z = cz + (random() * 2 - 1) * nearRadius;
    if (Math.hypot(x - cx, z - cz) < nearRadius && fixture.contains(x, z)) points.push({ x, z, expected: fixture.profile(x, z) });
  }
  return points;
}

function countTriangles(frame, contains) {
  let surface = 0;
  let outside = 0;
  function triangle(a, b, c) {
    const area = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
    if (Math.abs(area) < 1e-12) return;
    surface++;
    if (!contains((a.x + b.x + c.x) / 3 + minX, (a.z + b.z + c.z) / 3 + minZ)) outside++;
  }
  for (const node of frame.nodes) {
    const vertices = Array.from({ length: (q + 1) ** 2 }, (_, i) => terrainVisualVertex(frame.surface, node, i % (q + 1), Math.floor(i / (q + 1))));
    for (let z = 0; z < q; z++) {
      for (let x = 0; x < q; x++) {
        const a = z * (q + 1) + x, b = a + 1, c = a + q + 1, d = c + 1;
        triangle(vertices[a], vertices[c], vertices[b]);
        triangle(vertices[b], vertices[c], vertices[d]);
      }
    }
  }
  const submitted = frame.nodes.length * (2 * q ** 2 + 16 * q);
  return { patches: frame.nodes.length, submitted, surface, outside };
}

function lineHeight(line, coordinate) {
  const index = line.findIndex(([at]) => at >= coordinate);
  assert(index >= 0, "Seam coordinate outside the edge");
  const [x, y] = line[index];
  if (coordinate === x || index === 0) return y;
  const [px, py] = line[index - 1];
  return py + (y - py) * ((coordinate - px) / (x - px));
}

function seamGaps({ nodes, surface }, tileOnly = false) {
  const result = { tileM: 0, patchesM: 0, tileEdges: 0, patchEdges: 0 };
  const line = (node, axis, side) => Array.from({ length: q + 1 }, (_, i) => {
    const { x, y, z } = terrainVisualVertex(surface, node, axis === "x" ? side : i, axis === "x" ? i : side);
    return [axis === "x" ? z : x, y];
  });
  for (const axis of tileOnly ? ["x"] : ["x", "z"]) {
    const along = axis === "x" ? "z0" : "x0";
    const across = axis === "x" ? "x0" : "z0";
    for (const a of nodes) {
      const edge = a[across] + a.size;
      const tile = axis === "x" && edge === -minX;
      if (tileOnly && !tile) continue;
      for (const b of nodes) {
        if (edge !== b[across]) continue;
        const start = Math.max(a[along], b[along]);
        const end = Math.min(a[along] + a.size, b[along] + b.size, extent[axis === "x" ? 1 : 0]);
        if (start >= end) continue;
        const first = line(a, axis, q);
        const second = line(b, axis, 0);
        // The maximum of the difference of two linear edges lies at one of their vertices.
        const knots = [start, end, ...[...first, ...second].map(([at]) => at).filter(at => at > start && at < end)];
        const gap = Math.max(...knots.map(at => Math.abs(lineHeight(first, at) - lineHeight(second, at))));
        result.patchesM = Math.max(result.patchesM, gap);
        result.patchEdges++;
        if (tile) {
          result.tileM = Math.max(result.tileM, gap);
          result.tileEdges++;
        }
      }
    }
  }
  return result;
}

function selectionKey(frame) {
  return frame.selection.map(n => `${n.level}/${n.ix}/${n.iz}/${n.morphRange.join(",")}/${(n.edgeMorph ?? []).join(",")}`).join(";");
}

function cameraWalk(fixture, regional, offset, points) {
  const [cx, cz] = fixture.focus;
  const probes = points.filter((_, i) => i % 64 === 0);
  const cameraAt = d => [cx + d, cameraHeight, cz];
  const start = makeFrame(cameraAt(-8), regional, offset);
  const read = frame => probes.map(({ x, z }) => heightAt(frame, x, z));
  const difference = (left, right) => Math.max(...left.map((height, i) => Math.abs(height - right[i])));
  const initial = read(start);
  const checkpoints = [];
  const poses = new Map();
  let previous = initial;
  let previousFrame = start;
  let previousKey = selectionKey(start);
  let peakStep = { m: 0, cameraOffsetX: -8 };
  let peakSelectionDelta = { m: 0, cameraOffsetX: -8, direction: "outbound" };
  let peakTileSeamGapM = 0;
  let peakPatchSeamGapM = 0;
  let maxReturnM = 0;
  let topologyTransitions = 0;
  // Walk across x=0, through the height fade and local CDLOD ranges, then return through every pose.
  const outbound = Array.from({ length: 273 }, (_, i) => i - 8);
  const walk = [...outbound, ...outbound.slice(0, -1).reverse()];
  for (const [index, d] of walk.entries()) {
    const frame = makeFrame(cameraAt(d), regional, offset);
    const heights = read(frame);
    const key = selectionKey(frame);
    const direction = index < outbound.length ? "outbound" : "return";
    const step = difference(heights, previous);
    if (step > peakStep.m) peakStep = { m: step, cameraOffsetX: d };
    const changed = key !== previousKey;
    const seams = seamGaps(frame, !changed && index !== 0);
    peakTileSeamGapM = Math.max(peakTileSeamGapM, seams.tileM);
    if (changed) {
      topologyTransitions++;
      // Compare the two selections at the same new camera pose. Regular movement and the profile fade
      // can change the height even without a topology transition.
      const oldSelectionAtNewCamera = read({ ...previousFrame, surface: frame.surface });
      const delta = difference(heights, oldSelectionAtNewCamera);
      if (delta > peakSelectionDelta.m) peakSelectionDelta = { m: delta, cameraOffsetX: d, direction };
    }
    peakPatchSeamGapM = Math.max(peakPatchSeamGapM, seams.patchesM);
    previous = heights;
    previousFrame = frame;
    previousKey = key;
    if (direction === "outbound") {
      poses.set(d, { key, heights });
      if ([0, 16, 32, 48, 64, 128, 264].includes(d)) {
        checkpoints.push({ cameraOffsetX: d, ...summarize(heights.map((height, i) => Math.abs(height - initial[i]))) });
      }
    } else {
      const first = poses.get(d);
      assert.equal(key, first.key, `Changed selection returning to camera offset ${d} m`);
      maxReturnM = Math.max(maxReturnM, difference(heights, first.heights));
    }
  }
  assert.equal(maxReturnM, 0);
  return { points: probes.length, poses: walk.length, topologyTransitions, peakStep, peakSelectionDelta,
    peakTileSeamGapM, peakPatchSeamGapM, maxReturnM, checkpoints };
}

function compareCase(fixture) {
  const [cx, cz] = fixture.focus;
  const camera = [cx, cameraHeight, cz];
  const base = makeFrame(camera, null, undefined);
  const baseline = countTriangles(base, fixture.contains);
  const points = nearPoints(fixture);
  const calculateError = frame => summarize(points.map(({ x, z, expected }) => Math.abs(heightAt(frame, x, z) - expected)));
  const baseError = calculateError(base);
  const results = GEOMETRY_SPACINGS.map(spacing => {
    const region = fixture.createRegion(spacing);
    const regional = createRegionalLod([region], BASE_SPACING);
    const offset = terrainOffset(region, spacing);
    const frame = makeFrame(camera, regional, offset);
    const triangles = countTriangles(frame, fixture.contains);
    const extra = Object.fromEntries(Object.entries(triangles).map(([key, count]) => [key, count - baseline[key]]));
    const error = calculateError(frame);
    let paintControl;
    if (fixture.id === "paint") {
      const sample = createSurfaceQuery([region])(cx, cz, baseSurface);
      assert.equal(regional, null);
      assert.equal(sample.geometrySpacing, BASE_SPACING);
      assert.equal(sample.paintSpacing, spacing);
      assert(sample.weights[1] > 0);
      assert.deepEqual(triangles, baseline);
      assert.equal(selectionKey(frame), selectionKey(base));
      assert.deepEqual(error, baseError);
      paintControl = { weights: sample.weights, geometrySpacing: sample.geometrySpacing, paintSpacing: sample.paintSpacing };
    }
    const levelCounts = Object.groupBy(frame.selection, node => node.level);
    return {
      spacing, error, meetsP95: error.p95M <= acceptanceP95M,
      triangles, extra, nearSeams: seamGaps(frame),
      patchesByLevel: Object.fromEntries(Object.entries(levelCounts).map(([level, nodes]) => [level, nodes.length])),
      cameraWalk: cameraWalk(fixture, regional, offset, points),
      ...(paintControl && { paintControl }),
    };
  });
  return { case: fixture.id, input: fixture.input, camera, baseline: { error: baseError, triangles: baseline }, results };
}

function reach(spacing) {
  const test = makeSelector(spacing);
  const region = GEOMETRY_CASES[2].createRegion(spacing / 2 ** (TERRAIN_LOD_MAX_DETAIL_LEVELS + 2));
  const regional = createRegionalLod([region], spacing);
  const [x, z] = GEOMETRY_CASES[2].focus;
  const nodes = test.select([x, 0, z], undefined, null, regional);
  const finestLevel = Math.min(...nodes.map(n => n.level));
  const finestSpacing = test.settings.leafSize * 2 ** finestLevel / q;
  assert.equal(finestSpacing, spacing / 2 ** TERRAIN_LOD_MAX_DETAIL_LEVELS);
  return { baseSpacing: spacing, finestLevel, finestSpacing };
}

function separateRegions() {
  const input = GEOMETRY_CASES.find(fixture => fixture.id === "brush").input;
  const sources = [
    { ...input, id: "left", x: -96, z: 0, geometrySpacing: 0.25 },
    { ...input, id: "right", x: 96, z: 0, geometrySpacing: 1 },
  ];
  const regional = createRegionalLod(sources.map(createBrushRegion), BASE_SPACING);
  const observations = sources.map(({ x, z, geometrySpacing }) => {
    const frame = makeFrame([x, cameraHeight, z], regional, undefined);
    const node = terrainDrawnNodeAt(frame.nodes, x - minX, z - minZ);
    assert(node);
    assert.equal(node.size / q, geometrySpacing);
    return { x, z, spacing: node.size / q };
  });
  const gap = makeFrame([0, cameraHeight, 0], regional, undefined);
  const gapNode = terrainDrawnNodeAt(gap.nodes, -minX, -minZ);
  assert(gapNode);
  assert.equal(gapNode.size / q, BASE_SPACING);
  return { sources: observations, betweenSpacing: gapNode.size / q };
}

const cases = GEOMETRY_CASES.map(compareCase);
const finest = [0.5, 1, 2, 4, 8].map(reach);
const report = {
  seed, bounds: GEOMETRY_BOUNDS, tileSeamX: 0, baseSpacing: BASE_SPACING, nearRadius, fadeRange, acceptanceP95M,
  method: {
    near: "Uniform seeded XZ samples in both the 24 m near disk and the source footprint, including inner and outer transitions.",
    error: "Nearest-rank absolute vertical error vs the independent continuous design, at the same off-grid points for each spacing and the base.",
    triangles: "Selected drawn patches from TerrainLodSelector. Submitted counts include skirts and degenerate triangles. Surface excludes both and classifies outside by morphed triangle centroid over the actual footprint.",
    height: "Production terrainVisualSample, including its morphed triangle interpolation. Preview field uses float lattice samples of createSurfaceQuery with bilinear reconstruction and the distance fade on a flat base.",
    walk: "1 m X steps from camera offset -8 to +264 m and the same steps back at Y=6. The step delta includes continuous fading. Selection delta compares previous and current selections at the same new camera pose. Return compares all repeated poses.",
    seams: "Height gaps at shared vertices of both morphed side polylines, plus the ends of their overlap. The tile seam is checked throughout the walk while it is a selected edge. All shared edges are checked in the near frame, the initial walk frame and at selection changes.",
    limits: "Synthetic CPU fixture. Does not measure GPU readback, performance, normals, real terrain, physics, water, snow or tracks. Outside classification is by centroid, so triangles crossing the footprint are not area-weighted.",
  },
  finest, separateRegions: separateRegions(), cases,
};
await mkdir(".forge-cache", { recursive: true });
const dir = await mkdtemp(join(".forge-cache", "yuzey2-geometry-"));
const path = join(dir, "report.json");
await writeFile(path, `${JSON.stringify(report, null, 2)}\n`);
console.table(cases.flatMap(fixture => fixture.results.map(result => ({
  case: fixture.case, spacingM: result.spacing,
  baseP95Cm: +(fixture.baseline.error.p95M * 100).toFixed(3), p95Cm: +(result.error.p95M * 100).toFixed(3),
  maxCm: +(result.error.maxM * 100).toFixed(3), extraSubmitted: result.extra.submitted,
  extraSurface: result.extra.surface, extraOutside: result.extra.outside,
  peakStepCm: +(result.cameraWalk.peakStep.m * 100).toFixed(3),
  selectionDeltaCm: +(result.cameraWalk.peakSelectionDelta.m * 100).toFixed(3),
  peakPatchGapMm: +(Math.max(result.nearSeams.patchesM, result.cameraWalk.peakPatchSeamGapM) * 1000).toFixed(3),
  peakTileGapMm: +(result.cameraWalk.peakTileSeamGapM * 1000).toFixed(3),
  returnCm: result.cameraWalk.maxReturnM * 100,
}))));
console.table(finest);
console.log(path);
