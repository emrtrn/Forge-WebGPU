import assert from "node:assert";
import { test } from "vitest";
import { writeGlb } from "../glb.ts";
import { cross, pointAt, sub } from "../vector.ts";
import { generateRoadModule } from "./roadModule.ts";
import type { RoadModule } from "./roadModule.ts";
import { roadPreviewStrips } from "./roadPreview.ts";
import { roadRecipeInput } from "./roadRecipe.ts";
import type { RoadRecipeInput } from "./roadSection.ts";

const recipe: RoadRecipeInput = {
  carriageway: { lanes: 1, laneWidth: 4, centre: 0, crown: 0.02, material: "road" },
  left: [{ kind: "kerb", width: 0.2, height: 0.15, material: "K" }],
  right: [],
  mirror: true,
  edge: { width: 0.4, embed: 0.05, lift: 0.02 },
  module: { length: 8, ringSpacing: 1 },
  paintMargin: 0.5,
};

const splitRecipe: RoadRecipeInput = {
  ...recipe, carriageway: { ...recipe.carriageway, centre: 1.5 }, left: [], edge: { ...recipe.edge, width: 0.25 },
};

test("split modules and their collision keep the centre gap open with upward faces", () => {
  const { parts, collision, triangles, rings } = generateRoadModule(splitRecipe);
  assert.strictEqual(triangles, 20 * (rings - 1));
  for (const { points, indices } of [...parts.map(({ mesh }) => ({ points: mesh.positions, indices: mesh.indices })), collision]) {
    for (let i = 0; i < indices.length; i += 3) {
      const a = pointAt(points, indices[i]!);
      const b = pointAt(points, indices[i + 1]!);
      const c = pointAt(points, indices[i + 2]!);
      const xs = [a[0], b[0], c[0]];
      assert.ok(xs.every(x => x <= -0.5) || xs.every(x => x >= 0.5));
      assert.ok(cross(sub(b, a), sub(c, a))[1] > 0);
    }
  }
});

test("straight, curved and sloped previews join copies and keep split tracks apart", () => {
  const road = generateRoadModule(splitRecipe);
  const strips = roadPreviewStrips(road);
  assert.deepStrictEqual(strips.map(strip => strip.name), ["Straight", "Curve", "Slope"]);
  const vertices = road.vertices;
  const ring = vertices / road.rings;
  for (const { name, copies, parts, triangles } of strips) {
    assert.strictEqual(triangles, copies * road.triangles, name);
    const { mesh, uvs } = parts[0]!;
    assert.strictEqual(mesh.positions.length / 3, copies * vertices - (copies - 1) * ring, name);
    for (let i = 0; i < mesh.indices.length; i += 3) {
      // The lateral UV still measures X after the track bends.
      const xs = [uvs[2 * mesh.indices[i]!]!, uvs[2 * mesh.indices[i + 1]!]!, uvs[2 * mesh.indices[i + 2]!]!];
      assert.ok(xs.every(x => x <= -0.5) || xs.every(x => x >= 0.5), name);
    }
  }
});

test("rings include exact ends and divide the length evenly for each part", () => {
  for (const [ringSpacing, count] of [[1, 9], [3, 4], [12, 2]] as const) {
    const road = generateRoadModule({ ...recipe, module: { length: 8, ringSpacing } });
    assert.strictEqual(road.rings, count);
    assert.strictEqual(road.length, 8);
    for (const { mesh } of road.parts) {
      const zs = new Set<number>();
      for (let i = 2; i < mesh.positions.length; i += 3) zs.add(mesh.positions[i]!);
      const rings = [...zs];
      assert.strictEqual(rings.length, count);
      assert.strictEqual(rings[0], -4);
      assert.strictEqual(rings.at(-1), 4);
      for (let i = 1; i < count; i++) {
        assert.ok(Math.abs(rings[i]! - rings[i - 1]! - 8 / (count - 1)) < 1e-6);
      }
    }
  }
});

test("tops face up and both kerbs own separate vertical faces toward the carriageway", () => {
  const road = generateRoadModule(recipe);
  assert.deepStrictEqual(road.parts.map(p => road.section.materials[p.material]), ["K", "road"]);
  // Two edge strips, two kerbs, the three-point crown and two separate vertical faces.
  assert.strictEqual(road.vertices, 17 * road.rings);
  assert.strictEqual(road.triangles, 20 * (road.rings - 1));
  const steps: number[] = [];
  for (const { material, mesh } of road.parts) {
    const { positions, indices, normals } = mesh;
    assert.strictEqual(mesh.colors, undefined);
    assert.strictEqual(normals.length, positions.length);
    let seenStep = false;
    for (let i = 0; i < indices.length; i += 3) {
      const a = pointAt(positions, indices[i]!);
      const b = pointAt(positions, indices[i + 1]!);
      const c = pointAt(positions, indices[i + 2]!);
      const [nx, ny, nz] = cross(sub(b, a), sub(c, a));
      if (ny !== 0) {
        assert.ok(ny > 0);
        assert.ok(!seenStep);
        for (let j = i; j < i + 3; j++) assert.ok(normals[3 * indices[j]! + 1]! > 0);
        continue;
      }
      seenStep = true;
      assert.strictEqual(road.section.materials[material], "K");
      assert.ok(nx * a[0] < 0 && nz === 0);
      for (let j = i; j < i + 3; j++) {
        const normal = pointAt(normals, indices[j]!);
        assert.strictEqual(normal[0], -Math.sign(a[0]));
        assert.ok(normal[1] === 0 && normal[2] === 0);
      }
      steps.push(a[0]);
    }
  }
  const perSide = 2 * (road.rings - 1);
  assert.deepStrictEqual(steps, [...Array(perSide).fill(-2), ...Array(perSide).fill(2)]);
});

test("sub-micrometre differences skip the step and a deeper gutter gives it to the road", () => {
  function gutter(height: number) {
    return generateRoadModule({
      ...recipe, mirror: false, left: [],
      right: [{ kind: "gutter", width: 0.25, height, material: "drain" }],
    });
  }
  const shallow = gutter(-0.5e-6);
  const deep = gutter(-0.05);
  assert.strictEqual(shallow.triangles, 14 * (shallow.rings - 1));
  assert.strictEqual(deep.triangles - shallow.triangles, 2 * (deep.rings - 1));
  assert.strictEqual(deep.parts[1]!.mesh.indices.length, shallow.parts[1]!.mesh.indices.length);
  assert.strictEqual(deep.parts[0]!.mesh.normals.at(-3), 1);
});

test("UVs are in metres and edge blending reaches full weight above ground and at the buried rim", () => {
  const road = generateRoadModule({ ...recipe, module: { length: 8, ringSpacing: 3 } });
  const blendedXs = road.section.pieces.filter(piece => piece.kind === "edge")
    .flatMap(piece => piece.points.filter(point => point.groundBlend === 1).map(point => Math.fround(point.x)));
  const steps = road.section.pieces.slice(1).map(({ points }, i) => Math.abs(points[0]!.y - road.section.pieces[i]!.points.at(-1)!.y));
  let blended = 0;
  for (const { mesh, uvs, groundBlend } of road.parts) {
    const count = mesh.positions.length / 3;
    assert.strictEqual(uvs.length, count * 2);
    assert.strictEqual(groundBlend.length, count);
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < count; i++) {
      const [x, , z] = pointAt(mesh.positions, i);
      const v = uvs[2 * i + 1]!;
      // A step's low edge lies its height further along the texture.
      const past = Math.abs(uvs[2 * i]! - x);
      assert.ok(past === 0 || steps.some((height) => Math.abs(past - height) < 1e-6), `${past}`);
      assert.ok(Math.abs(v - (z + road.length / 2)) < 1e-6);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
      assert.strictEqual(groundBlend[i], blendedXs.includes(x) ? 1 : 0);
      blended += groundBlend[i]!;
    }
    assert.strictEqual(minV, 0);
    assert.strictEqual(maxV, road.length);
  }
  assert.strictEqual(blended, 4 * road.rings);
});

test("collision concatenates the part vertices and offsets each triangle", () => {
  const { collision, parts, vertices, triangles } = generateRoadModule(recipe);
  assert.deepStrictEqual(collision.points, parts.flatMap(p => [...p.mesh.positions]));
  assert.strictEqual(collision.points.length, vertices * 3);
  assert.strictEqual(collision.indices.length, triangles * 3);
  assert.ok(collision.indices.every(i => Number.isInteger(i) && i >= 0 && i < vertices));
  let offset = 0;
  let cursor = 0;
  for (const { mesh } of parts) {
    for (const index of mesh.indices) assert.strictEqual(collision.indices[cursor++], offset + index);
    offset += mesh.positions.length / 3;
  }
  assert.strictEqual(cursor / 3, triangles);
});

function roadGlb(road: RoadModule): Uint8Array {
  return writeGlb({
    nodes: [{
      name: "Road",
      primitives: road.parts.map(({ mesh, material, uvs, groundBlend }) => ({
        mesh, material, uvs, attributes: { _GROUNDBLEND: { data: groundBlend, size: 1 } },
      })),
    }],
    materials: road.section.materials.map(name => ({ name: name ?? "Default" })),
  });
}

test("repeated generation gives identical arrays and GLB bytes", () => {
  const first = generateRoadModule(recipe);
  const second = generateRoadModule(recipe);
  assert.deepStrictEqual(first, second);
  assert.deepStrictEqual(roadGlb(first), roadGlb(second));
});

test("disabled relief preserves both unsplit and split section and module bytes", () => {
  const relief = { ruts: 0.95, width: 0.7, depth: 0, centre: 0.6, bumps: 0 };
  for (const input of [recipe, splitRecipe]) {
    const carriageway = { ...input.carriageway, relief };
    const base = generateRoadModule(input);
    const disabled = generateRoadModule({ ...input, carriageway });
    assert.ok(!("relief" in disabled.section));
    assert.deepStrictEqual(base, disabled);
    assert.deepStrictEqual(roadGlb(base), roadGlb(disabled));
    const parsed = roadRecipeInput({ ...input, carriageway: { ...carriageway, physicalMaterial: "default" } });
    assert.ok(!("relief" in parsed.carriageway));
  }
});

test("a kerb's upright faces carry the texture at its own scale", () => {
  const road = generateRoadModule({
    ...recipe, mirror: true, left: [{ kind: "gutter", width: 0.3, height: 0, material: "kerb" }, { kind: "kerb", width: 0.15, height: 0.12, material: "kerb" }],
  });
  let faces = 0;
  for (const { mesh, uvs } of road.parts) for (let i = 0; i < mesh.indices.length; i += 3) {
    const corners = [0, 1, 2].map((k) => mesh.indices[i + k]!);
    const [a, b, c] = corners.map((corner) => [...pointAt(mesh.positions, corner)]) as [number[], number[], number[]];
    if (a[0] !== b[0] || b[0] !== c[0]) continue;
    const [p, q, r] = corners.map((corner) => [uvs[2 * corner]!, uvs[2 * corner + 1]!]) as [number[], number[], number[]];
    const face = Math.abs((b[1]! - a[1]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[1]! - a[1]!));
    const drawn = Math.abs((q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!));
    assert.ok(Math.abs(face - drawn) < 1e-5, `${face} m² carries ${drawn} m² of texture`);
    faces += 1;
  }
  assert.ok(faces > 0);
});
