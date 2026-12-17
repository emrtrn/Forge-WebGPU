import assert from "node:assert";
import { test } from "vitest";
import { roadRecipeInput } from "./roadRecipe.ts";
import { roadSection } from "./roadSection.ts";
import type { RoadRecipeInput, RoadStripInput } from "./roadSection.ts";

const shoulder: RoadStripInput = { kind: "shoulder", width: 0.5, height: 0, material: null };
const verge: RoadStripInput = { kind: "verge", width: 1, height: 0, material: "grass" };
const kerb: RoadStripInput = { kind: "kerb", width: 0.2, height: 0.15, material: "K" };
const recipe: RoadRecipeInput = {
  carriageway: { lanes: 1, laneWidth: 4, centre: 0, crown: 0.02, material: "road" },
  left: [shoulder, verge],
  right: [kerb],
  mirror: true,
  edge: { width: 0.4, embed: 0.05, lift: 0.02 },
  module: { length: 8, ringSpacing: 1 },
  paintMargin: 0.5,
};

test("mirrors the shoulder and verge, with paint inside the ground corridor", () => {
  const section = roadSection(recipe);
  assert.strictEqual(section.carriagewayWidth, 4);
  assert.deepStrictEqual(section.meshExtent, [-2.9, 2.9]);
  assert.strictEqual(section.paintWidth, 6.8);
  assert.strictEqual(section.corridorWidth, 7.8);
  assert.deepStrictEqual(section.materials, ["road"]);
  assert.deepStrictEqual(section.tracks, []);
  const { pieces } = section;
  assert.deepStrictEqual(pieces.map(p => p.kind), ["edge", "shoulder", "carriageway", "shoulder", "edge"]);
  assert.deepStrictEqual(pieces.map(p => p.side), [-1, -1, 0, 1, 1]);
  assert.deepStrictEqual(pieces[2]!.points, [
    { x: -2, y: 0.02, groundBlend: 0 },
    { x: 0, y: 0.02 + 0.02 * 2, groundBlend: 0 },
    { x: 2, y: 0.02, groundBlend: 0 },
  ]);
  assert.deepStrictEqual(pieces[0]!.points[0], { x: -2.9, y: -0.05, groundBlend: 1 });
  assert.deepStrictEqual(pieces[4]!.points.at(-1), { x: 2.9, y: -0.05, groundBlend: 1 });
  for (const rim of [pieces[0]!.points[1]!, pieces[4]!.points[1]!]) {
    assert.ok(rim.y > 0);
    assert.strictEqual(rim.groundBlend, 1);
  }
  for (const [i, { points }] of pieces.entries()) {
    if (i > 0) assert.strictEqual(points[0]!.x, pieces[i - 1]!.points.at(-1)!.x);
    for (let j = 1; j < points.length; j++) assert.ok(points[j]!.x > points[j - 1]!.x);
  }
});

test("levels more ground than it paints only when the ground margin is larger", () => {
  const { paintWidth, meshExtent: [, right] } = roadSection({ ...recipe, right: [] });
  assert.strictEqual(roadSection({ ...recipe, right: [], groundMargin: 0.2 }).groundWidth, paintWidth);
  const wide = roadSection({ ...recipe, right: [], groundMargin: 1.5 });
  assert.strictEqual(wide.paintWidth, paintWidth);
  assert.strictEqual(wide.groundWidth, 2 * (right + 1.5));
});

test("splits the carriageway into flat tracks with embedded inner edges", () => {
  const section = roadSection({
    ...recipe, carriageway: { ...recipe.carriageway, lanes: 2, laneWidth: 2, centre: 1.5 },
    edge: { ...recipe.edge, width: 0.25 },
  });
  assert.strictEqual(section.carriagewayWidth, 4);
  assert.deepStrictEqual(section.tracks, [[-2.125, -0.625], [0.625, 2.125]]);
  assert.deepStrictEqual(section.pieces.map(p => p.kind), ["edge", "shoulder", "carriageway", "edge", "edge", "carriageway", "shoulder", "edge"]);
  assert.deepStrictEqual(section.pieces.map(p => p.side), [-1, -1, -1, -1, 1, 1, 1, 1]);
  const [, , left, leftInner, rightInner, right] = section.pieces;
  assert.deepStrictEqual(left!.points, [
    { x: -2, y: 0.02, groundBlend: 0 }, { x: -0.75, y: 0.02, groundBlend: 0 },
  ]);
  assert.deepStrictEqual(leftInner!.points, [
    { x: -0.75, y: 0.02, groundBlend: 0 }, { x: -0.5375, y: 0.01, groundBlend: 1 }, { x: -0.5, y: -0.05, groundBlend: 1 },
  ]);
  for (const [lhs, rhs] of [[left!, right!], [leftInner!, rightInner!]] as const) {
    assert.deepStrictEqual(rhs.points, lhs.points.map(point => ({ ...point, x: -point.x })).reverse());
  }
});

test("allows touching inner edges and tracks exactly 0.2 m wide", () => {
  const section = roadSection({ ...recipe, left: [], carriageway: { ...recipe.carriageway, laneWidth: 1.2, centre: 0.8 } });
  assert.strictEqual(section.pieces[2]!.points.at(-1)!.x, 0);
  assert.strictEqual(section.pieces[3]!.points[0]!.x, 0);
});

test("centres paint on the larger reach and lets a sidewalk inherit the carriageway material", () => {
  const sidewalk: RoadStripInput = { kind: "sidewalk", width: 1.5, height: 0.15, material: null };
  const section = roadSection({ ...recipe, mirror: false, right: [kerb, sidewalk] });
  assert.ok(Math.abs(section.meshExtent[0] + 2.9) < 1e-12);
  assert.ok(Math.abs(section.meshExtent[1] - 4.1) < 1e-12);
  assert.ok(Math.abs(section.paintWidth - 9.2) < 1e-12);
  // The corridor is the section's own reach (the right side, 4.1 m); the paint margin runs past it.
  assert.ok(Math.abs(section.corridorWidth - 8.2) < 1e-12);
  assert.deepStrictEqual(section.materials, ["road", "K"]);
  assert.deepStrictEqual(section.pieces.map(p => p.material), [0, 0, 0, 1, 0, 0]);
  const inner = section.pieces.at(-1)!.points[0]!;
  assert.deepStrictEqual(inner, { x: 3.7, y: 0.02 + 0.15, groundBlend: 0 });
});

test("slots start at the left edge; a verge only adds reach and a ditch lies beyond it", () => {
  const section = roadSection({
    ...recipe, mirror: false, carriageway: { ...recipe.carriageway, material: null },
    left: [shoulder, kerb, verge, { ...verge, kind: "ditch", width: 2, height: -0.4 }], right: [],
  });
  assert.deepStrictEqual(section.materials, ["K", null]);
  assert.deepStrictEqual(section.pieces.map(p => p.material), [0, 0, 1, 1, 1]);
  assert.deepStrictEqual(section.pieces[0]!.points.at(-1), section.pieces[1]!.points[0]);
  assert.ok(Math.abs(section.corridorWidth - 8.2) < 1e-12);
  assert.deepStrictEqual(section.ditch, { width: 2, depth: 0.4 });
});

test("identifies the side, index and kind of a misplaced mesh strip", () => {
  assert.throws(() => roadSection({ ...recipe, left: [verge, shoulder] }), /left.*1.*shoulder/);
  assert.throws(() => roadSection({ ...recipe, mirror: false, right: [verge, kerb] }), /right.*1.*kerb/);
});

test("rejects invalid dimensions and non-finite values with the field name", () => {
  const { carriageway, edge, module } = recipe;
  const cases: [Partial<RoadRecipeInput>, RegExp][] = [
    [{ carriageway: { ...carriageway, lanes: 1.5 } }, /lanes/],
    [{ carriageway: { ...carriageway, lanes: 0 } }, /lanes/],
    [{ carriageway: { ...carriageway, laneWidth: 0 } }, /laneWidth/],
    [{ carriageway: { ...carriageway, crown: -0.01 } }, /crown/],
    [{ carriageway: { ...carriageway, centre: -0.01 } }, /carriageway\.centre.*finite/],
    [{ carriageway: { ...carriageway, centre: Infinity } }, /carriageway\.centre.*finite/],
    [{ carriageway: { ...carriageway, centre: 0.79 } }, /carriageway\.centre.*edge\.width/],
    [{ carriageway: { ...carriageway, centre: 1, laneWidth: 1.39 } }, /carriageway\.centre.*0\.2 m/],
    [{ left: [{ ...verge, width: -1 }] }, /left.*width/],
    [{ left: [{ ...shoulder, height: NaN }] }, /left.*height/],
    [{ edge: { ...edge, width: 0 } }, /edge.width/],
    [{ edge: { ...edge, embed: -0.01 } }, /embed/],
    [{ edge: { ...edge, lift: Infinity } }, /lift/],
    [{ module: { ...module, length: NaN } }, /length/],
    [{ module: { ...module, ringSpacing: 0 } }, /ringSpacing/],
    [{ paintMargin: -1 }, /paintMargin/],
    [{ groundMargin: -1 }, /groundMargin/],
  ];
  for (const [change, message] of cases) assert.throws(() => roadSection({ ...recipe, ...change }), message);
});

const relief = { ruts: 0.95, width: 0.7, depth: 0.2, centre: 0.6, bumps: 0.04 };
const withRelief = { ...recipe.carriageway, laneWidth: 4.6, relief };

test("a recipe's relief subdivides the original linear crown evenly", () => {
  const input = roadRecipeInput({ ...recipe, carriageway: { ...withRelief, physicalMaterial: "mud" } });
  const section = roadSection(input);
  assert.deepStrictEqual(section.relief, relief);
  const { points } = section.pieces.find(({ kind }) => kind === "carriageway")!;
  const half = withRelief.laneWidth / 2;
  assert.deepStrictEqual([points[0]!.x, points[(points.length - 1) / 2]!.x, points.at(-1)!.x], [-half, 0, half]);
  const step = points[1]!.x - points[0]!.x;
  assert.ok(step <= 0.22);
  for (const [i, { x, y, groundBlend }] of points.entries()) {
    assert.strictEqual(groundBlend, 0);
    assert.ok(Math.abs(y - (recipe.edge.lift + withRelief.crown * (half - Math.abs(x)))) < 1e-12);
    if (i > 0) assert.ok(Math.abs(x - points[i - 1]!.x - step) < 1e-12);
  }
});

test("relief parameters are finite and leave room for both wandering walls and the edge fade", () => {
  const cases = [
    [{ ruts: NaN }, /relief.ruts.*finite/], [{ width: 0 }, /relief.width.*> 0/],
    [{ depth: -0.1 }, /relief.depth/], [{ centre: 1.1 }, /relief.centre.*<= 1/], [{ bumps: Infinity }, /relief.bumps/],
    [{ ruts: 0.75 }, /centre line/], [{ ruts: 1.1 }, /edge fade/],
  ] as const;
  for (const [change, error] of cases) {
    assert.throws(() => roadSection({ ...recipe, carriageway: { ...withRelief, relief: { ...relief, ...change } } }), error);
  }
  assert.throws(() => roadSection({ ...recipe, carriageway: { ...withRelief, centre: 1.5 } }), /relief.*carriageway.centre/);
  const bumpsOnly = { ...relief, width: 0, ruts: 0, depth: 0 };
  assert.deepStrictEqual(roadSection({ ...recipe, carriageway: { ...withRelief, relief: bumpsOnly } }).relief, bumpsOnly);
});
