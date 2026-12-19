// Yüzey.1. node tests/smoke/yuzey/storage.mjs
// Compare two persistence candidates on the same sampled, quantized output.
// The binary candidate and its optional one-step undo patch live only here.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeSurfaceEdits, restoreSurfaceEdits } from "../../../src/engine/terrain/surfaceEdits.ts";
import { createBrushRegion, createSurfaceQuery } from "../../../src/engine/terrain/surfaceRegions.ts";

const grid = { minX: -64, minZ: -32, width: 257, depth: 129, spacing: 0.5, layers: 8 };
const { minX, minZ, width, depth, spacing, layers } = grid;
const size = width * depth;
const base = { height: "bed-7", paint: "layers-3" };
const changed = { ...base, height: "bed-8" };
const weights = [1, 0, 0, 0, 0, 0, 0, 0];
mkdirSync(".forge-cache", { recursive: true });
const out = mkdtempSync(".forge-cache/yuzey-storage-");

function brushes(count, radius, step) {
  return Array.from({ length: count }, (_, i) => {
    const common = {
      id: `dab-${i}`, source: "manual", version: 1, priority: i,
      x: Math.floor(i / 2) * step - (count / 2 - 1) * step / 2,
      z: 0, radius, strength: 0.75, falloff: 2,
    };
    return i % 2
      ? { ...common, x: common.x + radius, operation: "raise", geometrySpacing: spacing }
      : { ...common, operation: "paint", layer: 1 + (i / 2) % 7, paintSpacing: spacing };
  });
}

function terrain(revisions) {
  const height = new Float32Array(size).fill(revisions.height === base.height ? 7 : 8);
  const paint = Buffer.alloc(size * layers, Buffer.from([255, 0, 0, 0, 0, 0, 0, 0]));
  return { height, paint };
}

// One shared column at X=0. Re-evaluate the union of affected rectangles once.
function raster(target, sources, dirty = sources, original = target) {
  const query = createSurfaceQuery(sources.map(createBrushRegion));
  const indices = new Set();
  for (const { x, z, radius } of dirty) {
    const x0 = Math.max(0, Math.ceil((x - radius - minX) / spacing));
    const z0 = Math.max(0, Math.ceil((z - radius - minZ) / spacing));
    const x1 = Math.min(width - 1, Math.floor((x + radius - minX) / spacing));
    const z1 = Math.min(depth - 1, Math.floor((z + radius - minZ) / spacing));
    for (let row = z0; row <= z1; row++) {
      for (let col = x0; col <= x1; col++) indices.add(row * width + col);
    }
  }
  for (const index of indices) {
    const x = minX + index % width * spacing;
    const z = minZ + Math.floor(index / width) * spacing;
    const point = query(x, z, { height: original.height[index], weights, geometrySpacing: 2, paintSpacing: 2 });
    target.height[index] = point.height;
    point.weights.forEach((value, i) => { target.paint[index * layers + i] = Math.round(value * 255); });
  }
  return target;
}

// Sparse v1: header length and JSON header, then uint32 index + float32 metres
// or uint32 index + eight weight bytes, no per-dab identity or history.
function difference(before, after) {
  const height = [], paint = [];
  for (let i = 0; i < size; i++) {
    if (before.height[i] !== after.height[i]) height.push(i);
    for (let j = i * layers; j < (i + 1) * layers; j++) {
      if (before.paint[j] === after.paint[j]) continue;
      paint.push(i);
      break;
    }
  }
  const header = Buffer.from(JSON.stringify({ version: 1, grid, base, heights: height.length, paints: paint.length }));
  const bytes = Buffer.alloc(4 + header.length + height.length * 8 + paint.length * (4 + layers));
  bytes.writeUInt32LE(header.length);
  let cursor = 4 + header.copy(bytes, 4);
  for (const i of height) {
    cursor = bytes.writeUInt32LE(i, cursor);
    cursor = bytes.writeFloatLE(after.height[i], cursor);
  }
  for (const i of paint) {
    cursor = bytes.writeUInt32LE(i, cursor);
    cursor += after.paint.copy(bytes, cursor, i * layers, (i + 1) * layers);
  }
  return bytes;
}

function applyCells(bytes, target, revisions) {
  let cursor = 4 + bytes.readUInt32LE();
  const header = JSON.parse(bytes.toString("utf8", 4, cursor));
  assert.equal(header.version, 1);
  assert.deepEqual(header.grid, grid);
  assert.equal(cursor + header.heights * 8 + header.paints * (4 + layers), bytes.length);
  const conflicts = [];
  if (header.base.height !== revisions.height && header.heights) {
    conflicts.push("height");
    cursor += header.heights * 8;
  } else {
    for (let n = 0; n < header.heights; n++, cursor += 8) {
      target.height[bytes.readUInt32LE(cursor)] = bytes.readFloatLE(cursor + 4);
    }
  }
  if (header.base.paint !== revisions.paint && header.paints) conflicts.push("paint");
  else {
    for (let n = 0; n < header.paints; n++, cursor += 4 + layers) {
      bytes.copy(target.paint, bytes.readUInt32LE(cursor) * layers, cursor + 4, cursor + 4 + layers);
    }
  }
  return { heights: header.heights, paints: header.paints, conflicts };
}

function replay(text, target, revisions) {
  const { sources, conflicts } = restoreSurfaceEdits(text, revisions);
  raster(target, sources);
  return conflicts;
}

// Target buffers and reference checks outside the timer. Load includes a
// warm filesystem read. Regeneration starts from encoded data in memory.
function median(setup, run, expected) {
  const times = [];
  for (let i = -3; i < 11; i++) {
    const target = setup();
    const start = performance.now();
    run(target);
    const elapsed = performance.now() - start;
    assert.deepEqual(target, expected);
    if (i >= 0) times.push(elapsed);
  }
  return Number(times.sort((a, b) => a - b)[5].toFixed(4));
}

function compare(name, sources) {
  const historyPath = join(out, name + ".json");
  const cellsPath = join(out, name + ".bin");
  const original = terrain(base);
  const full = raster(terrain(base), sources);
  const previous = sources.slice(0, -1);
  const undone = raster(terrain(base), previous);
  const regenerated = raster(terrain(changed), sources.filter(s => s.operation === "paint"));
  writeFileSync(historyPath, encodeSurfaceEdits(sources, base));
  writeFileSync(cellsPath, difference(original, full));
  const text = readFileSync(historyPath, "utf8");
  const bytes = readFileSync(cellsPath);
  const patch = difference(full, undone);
  const counts = applyCells(bytes, terrain(changed), changed);
  assert.deepEqual(counts.conflicts, ["height"]);
  assert.ok(counts.heights && counts.paints);
  const conflicts = replay(text, terrain(changed), changed);
  assert.deepEqual(conflicts.map(c => c.source), sources.filter(s => s.operation === "raise"));
  const fresh = () => terrain(base);
  const rebuilt = () => terrain(changed);
  const copy = () => ({ height: full.height.slice(), paint: Buffer.from(full.paint) });
  return {
    name, dabs: sources.length, heightCells: counts.heights, paintCells: counts.paints,
    history: {
      bytes: statSync(historyPath).size,
      loadMs: median(fresh, target => replay(readFileSync(historyPath, "utf8"), target, base), full),
      undoMs: median(copy, target => raster(target, sources.slice(0, -1), [sources.at(-1)], original), undone),
      regenerateMs: median(rebuilt, target => replay(text, target, changed), regenerated),
    },
    sparse: {
      bytes: statSync(cellsPath).size, extraUndoBytes: patch.length,
      loadMs: median(fresh, target => applyCells(readFileSync(cellsPath), target, base), full),
      undoMs: median(copy, target => applyCells(patch, target, base), undone),
      regenerateMs: median(rebuilt, target => applyCells(bytes, target, changed), regenerated),
    },
  };
}

const cases = [
  compare("seam", brushes(2, 6, 0)),
  compare("path", brushes(32, 5, 6)),
  compare("overlap", brushes(96, 2, 0)),
];
const result = { node: process.version, grid, base, changed, warmups: 3, samples: 11, cases };
writeFileSync(join(out, "report.json"), JSON.stringify(result, null, 2));
console.log(out, JSON.stringify(cases, null, 2));
