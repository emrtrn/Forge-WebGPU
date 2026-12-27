import assert from "node:assert/strict";
import { test } from "vitest";
import { generateGrass } from "./grass.ts";
import { clumpTone } from "./grassClump.ts";
import { meshBounds, validateMesh } from "./mesh.ts";
import { createStream } from "./random.ts";

const shape = { height: 0.42, width: 0.037, bend: 0.62, bladeCount: 13 };

test("each aquatic flower keeps one threshold across its petals, centre and LODs", () => {
  const counts = { crowfoot: 3, "water-mint": 6, iris: 2, "marsh-marigold": 3, "water-lily": 3 };
  for (const form of Object.keys(counts) as (keyof typeof counts)[]) {
    const recipe = { ...shape, form, shoots: 3, patchPlants: form === "water-lily" ? 3 : 1,
      headColor: "#ff00ff", lushColor: "#00ff00", toneColor: "#00ff00", dryBlades: 0, youngShoots: 0 };
    const young = generateGrass({ ...recipe, youngShoots: 1 }, 71);
    const marks = generateGrass(recipe, 71).map(({ mesh }, lod) => {
      const colors = mesh.colors!;
      const heads: number[] = [];
      for (let i = 0; i < colors.length; i += 4) {
        const mark = colors[i + 3]!;
        // Pure green leaves and stems, magenta petals and warm centres. Lily rims also carry red.
        if (form !== "water-lily") assert.equal(mark !== 1, colors[i]! > 0, form);
        if (mark === 1) continue;
        assert.ok(mark >= 0.1 && mark <= Math.fround(0.8), form);
        if (mark !== colors[i - 1]) heads.push(mark);
      }
      if (form === "water-lily") {
        const pads = colors.filter((_, i) => colors[i - i % 4 + 3] === 1);
        assert.deepEqual(pads, young[lod]!.mesh.colors, "removing flowers leaves exactly the pads");
      }
      assert.equal(heads.length, counts[form], form);
      assert.equal(new Set(heads).size, heads.length, form);
      return heads;
    });
    for (const lod of marks.slice(1)) assert.deepEqual(lod, marks[0], form);
    for (const { mesh } of young) {
      assert.ok(mesh.colors!.every((value, i) => i % 4 !== 3 || value === 1), form);
    }
  }
});

test("grass, meadow flowers, seed heads and non-flowering aquatic forms keep unit alpha", () => {
  for (const form of ["ribbon", "clump", "ground-mat", "clover", "wildflower", "seed-head", "rosette", "bellflower", "umbel",
    "reed", "cattail", "sedge", "rush", "horsetail", "butterbur", "duckweed", "hornwort", "milfoil",
    "watercress", "starwort", "pondweed", "eelgrass", "water-moss"] as const) {
    for (const { mesh } of generateGrass({ ...shape, form, shoots: 3 }, 71)) {
      assert.ok(mesh.colors!.every((value, i) => i % 4 !== 3 || value === 1), form);
    }
  }
});

test("grass seeds change the tuft, stay within both budgets and pin ribbons at the root", () => {
  for (const seed of [1, 2, 3]) {
    const lods = generateGrass(shape, seed);
    assert.deepEqual(lods, generateGrass(shape, seed));
    assert.deepEqual(lods, generateGrass({ ...shape, form: "ribbon", shoots: 8 }, seed));
    assert.notDeepEqual(lods[0].mesh.positions, generateGrass(shape, seed + 1)[0].mesh.positions);
    for (const [{ mesh, wind }, vertices, triangles] of [[lods[0], 11, 117], [lods[1], 5, 18]] as const) {
      assert.equal(mesh.indices.length / 3, triangles);
      for (let root = 0; root < mesh.positions.length / 3; root += vertices) {
        assert.equal(mesh.positions[root * 3 + 1], 0);
        assert.equal(mesh.positions[(root + 1) * 3 + 1], 0);
        for (const component of [0, 1, 3]) assert.equal(wind[root * 4 + component], 0);
        assert.equal(wind[(root + vertices - 1) * 4], 1);
      }
    }
    assert.equal(meshBounds(lods[0].mesh).min[1], 0);
  }
});

test("low meadow cover spreads its roots and cuts geometry in both LODs", () => {
  const recipe = { ...shape, form: "ground-mat" as const, height: 0.11, width: 0.018, bend: 0.84, bladeCount: 10 };
  const lods = generateGrass(recipe, 31);
  assert.deepEqual(lods, generateGrass(recipe, 31));
  assert.equal(lods[0].mesh.indices.length / 3, 50);
  assert.equal(lods[1].mesh.indices.length / 3, 15);
  const bounds = meshBounds(lods[0].mesh);
  assert.ok(bounds.max[0] - bounds.min[0] > 0.28);
  assert.ok(bounds.max[1] < 0.14);
  assert.deepEqual(validateMesh(lods[0].mesh), []);
  assert.deepEqual(validateMesh(lods[1].mesh), []);
});

test("meadow forms retain their stems, colour and valid wind data across seeded LODs", () => {
  for (const form of ["clover", "wildflower", "seed-head", "rosette", "bellflower", "umbel"] as const) {
    const recipe = { ...shape, form, height: 0.31, width: 0.014, shoots: 5 };
    const lods = generateGrass(recipe, 23);
    assert.deepEqual(lods, generateGrass(recipe, 23));
    assert.deepEqual(lods, generateGrass({ ...recipe, patchPlants: 1 }, 23));
    assert.notDeepEqual(lods[0].mesh.positions, generateGrass(recipe, 61)[0].mesh.positions);
    assert.ok(lods[0].mesh.indices.length > lods[1].mesh.indices.length);
    const height = meshBounds(lods[0].mesh).max[1];
    assert.ok(Math.abs(height - meshBounds(lods[1].mesh).max[1]) < 0.025);
    for (const { mesh, wind } of lods) {
      assert.deepEqual(validateMesh(mesh), []);
      assert.equal(wind.length, mesh.positions.length / 3 * 4);
      assert.equal(mesh.colors?.length, wind.length);
      assert.equal(meshBounds(mesh).min[1], 0);
      assert.equal(wind[0], 0);
    }
  }
});

test("herb patches retain their roots, wind and triangle budgets at the largest plant and shoot counts", () => {
  const seed = 71, footprint = 0.1, aspect = 3;
  const turn = createStream(seed, "herb-patch").range(0, 2 * Math.PI);
  const rx = footprint * Math.sqrt(aspect), rz = footprint / Math.sqrt(aspect);
  for (const form of ["clover", "wildflower", "seed-head", "rosette", "bellflower", "umbel"] as const) {
    const recipe = { ...shape, form, shoots: 8, patchPlants: 12, footprint, aspect, dome: 1 };
    const lods = generateGrass(recipe, seed);
    assert.deepEqual(lods, generateGrass(recipe, seed));
    assert.notDeepEqual(lods[0].mesh.positions, generateGrass(recipe, seed + 1)[0].mesh.positions);
    const rootPhases: Set<number>[] = [];
    for (const [lod, { mesh, wind }] of lods.entries()) {
      assert.deepEqual(validateMesh(mesh), []);
      assert.ok(mesh.indices.length > 0 && mesh.indices.length / 3 <= (lod === 0 ? 3000 : 400));
      assert.equal(wind.length, mesh.positions.length / 3 * 4);
      const phases = new Set<number>(), roots = new Set<number>();
      for (let vertex = 0; vertex < mesh.positions.length / 3; vertex++) {
        const phase = wind[4 * vertex + 2]!;
        phases.add(phase);
        const [x, y, z] = mesh.positions.subarray(3 * vertex, 3 * vertex + 3);
        if (y !== 0) continue;
        roots.add(phase);
        assert.equal(wind[4 * vertex], 0);
        const localX = x! * Math.cos(turn) + z! * Math.sin(turn);
        const localZ = z! * Math.cos(turn) - x! * Math.sin(turn);
        assert.ok(Math.hypot(localX / rx, localZ / rz) <= 1 + 1e-6);
      }
      assert.deepEqual(roots, phases);
      rootPhases.push(roots);
    }
    assert.equal(rootPhases[0]!.size, 12);
    assert.ok(rootPhases[1]!.size > 1 && [...rootPhases[1]!].every((phase) => rootPhases[0]!.has(phase)));
  }
});

test("a grass clump spreads lit-as-one tufts over its footprint and its seeds' tones run from lush to olive", () => {
  const recipe = { ...shape, form: "clump" as const, height: 0.36, width: 0.008, bend: 0.55, bladeCount: 12, tufts: 18, footprint: 0.45, aspect: 1.6 };
  const lods = generateGrass(recipe, 5, 0.3);
  assert.deepEqual(lods, generateGrass(recipe, 5, 0.3));
  assert.equal(lods[0].mesh.indices.length / 3, 18 * 12 * 5 * 2);
  assert.equal(lods[1].mesh.indices.length / 3, 18 * 2 * 3 * 2);
  const bounds = meshBounds(lods[0].mesh);
  assert.ok(Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]) > 0.8);
  assert.equal(bounds.min[1], 0);
  for (const { mesh, wind } of lods) {
    assert.deepEqual(validateMesh(mesh), []);
    assert.equal(wind.length, mesh.positions.length / 3 * 4);
    // Dome normals: every vertex faces up, never into the ground on a back face.
    for (let vertex = 0; vertex < mesh.normals.length / 3; vertex++) assert.ok(mesh.normals[vertex * 3 + 1]! > 0.7);
  }
  const green = (tone: number) => {
    const { colors } = generateGrass(recipe, 5, tone)[0].mesh;
    let red = 0, g = 0;
    for (let i = 0; i < colors!.length; i += 4) { red += colors![i]!; g += colors![i + 1]!; }
    return red / g;
  };
  assert.ok(green(1) > green(0) * 1.3);
  assert.deepEqual([0, 1, 2, 3].map((index) => Math.round(clumpTone(index, 4, 0.6) * 100) / 100), [0, 0.2, 0.4, 0.6]);
});

test("field crop patches keep their geometry budget and distinct grain and young foliage colors", () => {
  const crop = { ...shape, form: "seed-head" as const, patchPlants: 12, shoots: 8, width: 0.014 };
  const ripe = generateGrass({ ...crop, cropStage: "ripe", height: 0.94 }, 43);
  const green = generateGrass({ ...crop, cropStage: "green", height: 0.71 }, 43);
  for (const lods of [ripe, green]) {
    for (const [index, { mesh, wind }] of lods.entries()) {
      assert.ok(mesh.indices.length / 3 <= (index === 0 ? 1500 : 200));
      assert.deepEqual(validateMesh(mesh), []);
      assert.equal(meshBounds(mesh).min[1], 0);
      assert.equal(new Set(wind.filter((_, i) => i % 4 === 2)).size, 12);
      assert.ok(mesh.colors!.every((value, i) => i % 4 !== 3 || value === 1));
    }
  }
  const ripeHeight = meshBounds(ripe[0].mesh).max[1];
  assert.ok(ripeHeight >= 0.8 && ripeHeight <= 1.1);
  assert.ok(meshBounds(green[0].mesh).max[1] < ripeHeight);
  assert.ok(ripe[0].mesh.colors!.some((c, i) => i % 4 === 0 && c > 0.47));
  assert.ok(green[0].mesh.colors!.every((c, i) => i % 4 !== 0 || c < 0.47));
});

test("herb clumps grow many plants over a leafy base that covers their footprint; single herbs have no base", () => {
  const footprint = 0.42, aspect = 1.5, rx = footprint * Math.sqrt(aspect);
  for (const herb of ["clover", "wildflower", "seed-head", "rosette", "bellflower", "umbel"] as const) {
    const recipe = { ...shape, form: `${herb}-clump` as const, width: 0.009, shoots: 2, patchPlants: 40, tufts: 12, footprint, aspect, baseHeight: 0.45 };
    const lods = generateGrass(recipe, 31, 0.5);
    assert.deepEqual(lods, generateGrass(recipe, 31, 0.5));
    for (const [lod, { mesh, base }] of lods.entries()) {
      assert.ok(base, `${herb}: a clump has a base`);
      assert.deepEqual(validateMesh(mesh), []);
      assert.deepEqual(validateMesh(base.mesh), []);
      assert.ok(mesh.indices.length / 3 <= (lod === 0 ? 3000 : 400));
      const bounds = meshBounds(base.mesh);
      assert.equal(bounds.min[1], 0);
      assert.ok(bounds.max[1] < recipe.height * 0.45 * 1.3, `${herb}: the base stays under the plants`);
      // The base spreads over the footprint rather than one tuft.
      assert.ok(Math.max(bounds.max[0]! - bounds.min[0]!, bounds.max[2]! - bounds.min[2]!) > rx);
    }
    assert.equal(generateGrass({ ...recipe, form: herb, patchPlants: 4 }, 31)[0].base, undefined);
  }
});
