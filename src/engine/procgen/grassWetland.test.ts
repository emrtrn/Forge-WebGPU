import assert from "node:assert/strict";
import { test } from "vitest";
import { generateHerbPatch } from "./grassHerbPatch.ts";
import { cattailMesh, irisMesh, marshMarigoldMesh, reedMesh, rushMesh, sedgeMesh } from "./grassWetland.ts";
import { meshBounds, validateMesh } from "./mesh.ts";
import type { ProcMesh } from "./mesh.ts";

const seeds = [7, 19, 23];
const slots = [0, 1] as const;
const reed = { height: 2.4, width: 0.024, bend: 0.4, shoots: 3, bladeCount: 8 };
const forms = [
  { name: "reed", make: reedMesh, shape: reed, checkYoungHeight: true },
  {
    name: "cattail", make: cattailMesh, checkYoungHeight: true,
    shape: { height: 1.8, width: 0.018, bend: 0.35, shoots: 2, bladeCount: 8 },
  },
  {
    name: "sedge", make: sedgeMesh, checkYoungHeight: false,
    shape: { height: 0.6, width: 0.008, bend: 0.7, shoots: 3, bladeCount: 12 },
  },
  {
    name: "rush", make: rushMesh, checkYoungHeight: false,
    shape: { height: 0.9, width: 0.005, bend: 0.4, shoots: 3, bladeCount: 12 },
  },
  {
    name: "iris", make: irisMesh, checkYoungHeight: true,
    shape: { height: 0.9, width: 0.03, bend: 0.3, shoots: 2, bladeCount: 7 },
  },
  {
    name: "marsh marigold", make: marshMarigoldMesh, checkYoungHeight: false,
    shape: { height: 0.3, width: 0.025, bend: 0.5, shoots: 3 },
  },
];

const triangles = (mesh: ProcMesh) => mesh.indices.length / 3;
const vertices = (mesh: ProcMesh) => mesh.positions.length / 3;

function hasColor(mesh: ProcMesh, matches: (r: number, g: number, b: number) => boolean) {
  const rgba = mesh.colors;
  assert.ok(rgba);
  for (let i = 0; i < rgba.length; i += 4) {
    if (matches(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)) return true;
  }
  return false;
}

const isMagenta = (r: number, g: number, b: number) => r > 0.1 && g < 0.1 * r && Math.abs(r - b) < 0.02;

function checkRoots(mesh: ProcMesh, context: string) {
  assert.ok(Math.abs(meshBounds(mesh).min[1] + 0.05) < 1e-6, context);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const y = mesh.positions[i + 1]!;
    if (y < 0.02) assert.ok(Math.hypot(mesh.positions[i]!, mesh.positions[i + 2]!) <= 0.12, context);
  }
}

for (const { name, make, shape, checkYoungHeight } of forms) {
  test(`${name} generates deterministic, rooted and budgeted meshes in both LODs`, () => {
    for (const seed of seeds) {
      const lods = [make(shape, seed, 0), make(shape, seed, 1)] as const;
      assert.ok(triangles(lods[1]) < triangles(lods[0]));
      for (const lod of slots) {
        const mesh = lods[lod];
        const context = `${name}, seed ${seed}, LOD ${lod}`;
        assert.deepEqual(mesh, make(shape, seed, lod), context);
        assert.notDeepEqual(mesh.positions, make(shape, seed + 1, lod).positions, context);
        assert.deepEqual(validateMesh(mesh), [], context);
        assert.equal(mesh.colors?.length, vertices(mesh) * 4, context);
        const flowers = make === irisMesh || make === marshMarigoldMesh;
        assert.equal(mesh.colors?.some((value, index) => index % 4 === 3 && value !== 1), flowers, context);
        checkRoots(mesh, context);
        const top = meshBounds(mesh).max[1];
        assert.ok(top >= 0.75 * shape.height && top <= 1.3 * shape.height, context);
        assert.ok(triangles(mesh) <= (lod === 0 ? 600 : 120), context);
      }
    }
  });

  test(`${name} keeps mature heads in both LODs and changes foliage when shoots dry`, () => {
    for (const seed of seeds) for (const lod of slots) {
      const context = `${name}, seed ${seed}, LOD ${lod}`;
      const mature = make({ ...shape, headColor: "#ff00ff", youngShoots: 0, dryBlades: 0 }, seed, lod);
      assert.ok(hasColor(mature, isMagenta), context);
      const young = make({ ...shape, headColor: "#ff00ff", youngShoots: 1 }, seed, lod);
      assert.ok(!hasColor(young, isMagenta), context);
      assert.deepEqual(validateMesh(young), [], context);
      checkRoots(young, context);
      if (checkYoungHeight) assert.ok(meshBounds(young).max[1] < 0.8 * shape.height, context);

      const dry = make({ ...shape, headColor: "#ff00ff", dryBlades: 0.5 }, seed, lod);
      assert.notDeepEqual(dry.colors, mature.colors, context);
      assert.ok(Math.abs(vertices(dry) - vertices(mature)) <= vertices(mature) * 0.5, context);
      assert.deepEqual(validateMesh(dry), [], context);
      checkRoots(dry, context);
    }
  });
}

test("wetland palette decodes sRGB in linear space and malformed colours use the form defaults", () => {
  const leaf = "#208040";
  const mesh = reedMesh({ ...reed, lushColor: leaf, toneColor: leaf }, 7, 0);
  assert.ok(hasColor(mesh, (r, g, b) =>
    Math.abs(r - 0.01444384) < 1e-6 && Math.abs(g - 0.2158605) < 1e-6 && Math.abs(b - 0.05126946) < 1e-6));
  for (const { make, shape } of forms) {
    const dryShape = { ...shape, tone: 0.5, dryBlades: 0.5 };
    const malformed = { ...dryShape, lushColor: "green", toneColor: "#123", dryColor: "#nope00", headColor: "#ff00ff00" };
    assert.deepEqual(make(malformed, 7, 0), make(dryShape, 7, 0));
  }
});

test("distant reed and cattail cards keep the same patch envelope and wind phases", () => {
  for (const { make, shape } of forms.slice(0, 2)) for (const seed of seeds) {
    const [, near, far] = generateHerbPatch({ ...shape, youngShoots: 0.2 }, seed, 10, make, undefined, true);
    assert.ok(far);
    assert.deepEqual(validateMesh(far.mesh), []);
    assert.ok(triangles(far.mesh) <= triangles(near.mesh) * 0.6);
    const envelope = meshBounds(near.mesh), cards = meshBounds(far.mesh);
    for (const axis of [0, 1, 2]) {
      assert.ok(Math.abs(envelope.min[axis]! - cards.min[axis]!) < 0.12);
      assert.ok(Math.abs(envelope.max[axis]! - cards.max[axis]!) < 0.12);
    }
    const phases = (wind: Float32Array) => new Set(wind.filter((_, i) => i % 4 === 2));
    assert.deepEqual(phases(far.wind), phases(near.wind));
  }
});

test("short, wide sedge and iris leaves stay above the embedded root plane", () => {
  const shape = { height: 0.08, width: 0.12, bend: 1, shoots: 3, bladeCount: 9, youngShoots: 1 };
  for (const make of [sedgeMesh, irisMesh]) for (const lod of slots) {
    const mesh = make(shape, 7, lod);
    assert.deepEqual(validateMesh(mesh), []);
    checkRoots(mesh, `${make.name}, LOD ${lod}`);
  }
});

test("each reed culm remains upright even at maximum bend", () => {
  for (const seed of seeds) {
    const shape = { ...reed, bend: 1 };
    const detailed = reedMesh(shape, seed, 0).positions;
    const { positions } = reedMesh(shape, seed, 1);
    const detailedVertices = new Set(Array.from({ length: detailed.length / 3 }, (_, i) =>
      detailed.subarray(i * 3, i * 3 + 3).join(",")));
    const stride = positions.length / reed.shoots;
    // The first crossed ribbon of each culm has a pair of vertices at the root, middle and top.
    for (let offset = 0; offset < positions.length; offset += stride) {
      const middle = (row: number, axis: number) =>
        (positions[offset + row * 6 + axis]! + positions[offset + row * 6 + axis + 3]!) / 2;
      const height = middle(2, 1) - middle(0, 1);
      const reach = Math.hypot(middle(2, 0) - middle(0, 0), middle(2, 2) - middle(0, 2));
      assert.ok(height > 0 && reach <= 0.25 * height, `seed ${seed}, culm ${offset / stride}`);
      for (const vertex of [0, 1, 4, 5]) {
        const start = offset + vertex * 3;
        assert.ok(detailedVertices.has(positions.subarray(start, start + 3).join(",")));
      }
    }
  }
});

test("reed patches pass the wetland shape through and stay within the patch budgets", () => {
  const shape = { ...reed, footprint: 0.5, aspect: 1.4, dome: 0.3, headColor: "#ff00ff" };
  for (const seed of seeds) {
    const [near, far] = generateHerbPatch(shape, seed, 10, reedMesh);
    const top = meshBounds(near.mesh).max[1];
    assert.ok(top >= 0.75 * reed.height && top <= 1.3 * reed.height);
    for (const [lod, { mesh, wind }] of [near, far].entries()) {
      assert.ok(triangles(mesh) > 0 && triangles(mesh) <= (lod === 0 ? 3000 : 400));
      assert.deepEqual(validateMesh(mesh), []);
      assert.ok(hasColor(mesh, isMagenta));
      assert.equal(wind.length, vertices(mesh) * 4);
    }
  }
});
