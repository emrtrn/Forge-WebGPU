import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { SHELF_PLATFORM_DROP } from "../procgen/rock/strataParams.ts";
import { createFormationSampler } from "../terrain/terrainGeology.ts";
import { formationFootprint, shelfSoilLine } from "./geologyFormationGeometry.ts";
import { seatFormations, type FormationModule } from "./geologyFormations.ts";
import { normalizeGeologyProfile } from "./geologyProfile.ts";

test("a ledge needs adjacent upper slabs to keep its lower bed", () => {
  const plan: FormationModule[] = [
    { center: [0, 0], topLift: 0.05 }, { center: [5, 0], topLift: 0.19 }, { center: [10, 0], topLift: -0.1 },
    { center: [2.5, 2.3], topLift: -0.02, ledgeBed: 1 }, { center: [7.5, 2.3], topLift: -0.01, ledgeBed: 2 },
  ].map(({ center, ...part }, i) => ({
    id: `geo-ledge-1-${i + 1}`, formation: "ledge-1", model: "ledge", kind: "ledge",
    center: [center[0]!, center[1]!], length: 6, depth: 3.2, height: 2.5, yaw: 0, ...part,
  }));
  const ground = (_x: number, z: number) => -0.25 * z;
  const seat = (blocked: number) => seatFormations(plan, ground, ground, (module) => module === plan[blocked]).map(({ id }) => id);
  assert.deepEqual(seat(-1), plan.map(({ id }) => id));
  assert.deepEqual(seat(0), ["geo-ledge-1-2", "geo-ledge-1-3", "geo-ledge-1-5"]);
  assert.deepEqual(seat(1), []);
  assert.deepEqual(seat(3), ["geo-ledge-1-1", "geo-ledge-1-2", "geo-ledge-1-3", "geo-ledge-1-5"]);
  const buried = (x: number, z: number) => ground(x, z) + (z >= 0 && z <= 0.5 ? 0.65 : 0);
  assert.deepEqual(seatFormations(plan, buried, ground, () => false), []);
});

const shelf: FormationModule = {
  id: "geo-shelf-1-1", formation: "shelf-1", model: "shelf", kind: "shelf",
  center: [0, 0], length: 12, depth: 8, height: 3, yaw: 0, topLift: -0.35,
};

const shelfGround = (_x: number, z: number) => -0.23 * z;

test("the shelf box runs from the averaged soil line to the front", () => {
  const seated = { ...shelf, y: 2 };
  const platform = seated.y - SHELF_PLATFORM_DROP;
  const depths = [3.25, 3.75, 4.25, 6.25, 7.75];
  const rear = shelfSoilLine(seated, (x, z) => platform - z - depths[(x + 6) / 3]!);
  assert.ok(Math.abs(rear + 5.05) < 1e-9);
  const box = formationFootprint(seated, rear);
  const sample = createFormationSampler({ formations: [box] });
  assert.equal(sample(0, -5.04), "shelf");
  assert.equal(sample(0, -5.06), undefined);
  assert.equal(sample(0, 0.49), "shelf");
  assert.equal(sample(0, 0.51), undefined);
  assert.equal(shelfSoilLine(seated, () => platform), -3);
  assert.equal(shelfSoilLine(seated, () => platform - 1), -8);
});

test("shelf seating buries the rear and keeps the platform and face open on final ground", () => {
  const ground = shelfGround;
  const seat = (height: typeof ground) => seatFormations([shelf], height, ground, () => false);
  assert.equal(seat(ground).length, 1);
  const raised = (row: number, edge: number, rise: number) =>
    (x: number, z: number) => ground(x, z) + (z === row && x <= edge ? rise : 0);
  assert.equal(seat(raised(-6, 6, 0.75)).length, 1);
  assert.equal(seat(raised(-4.4, -2, 0.3)).length, 1);
  assert.equal(seat(raised(-4.4, 0, 0.3)).length, 0);
  for (const row of [-2.6, -1.2]) assert.equal(seat(raised(row, -5, 1.3)).length, 0);
  const face = (edge: number, rise: number) => (x: number, z: number) => ground(x, z) + (z === 0.3 && x <= edge ? rise : 0);
  assert.equal(seat(face(-5, 0.6)).length, 1);
  assert.equal(seat(face(-2, 0.6)).length, 0);
  assert.equal(seat(face(-5, 0.8)).length, 0);
  assert.equal(seat((_x, z) => -0.05 * z).length, 0);
  assert.equal(seat(raised(-8, -5.3, -0.55)).length, 0);
  assert.equal(seat(raised(-8, -5.3, 1.2)).length, 0);
  assert.equal(seat((x, z) => Math.abs(x) < 1 && z > -4.4 && z < -3.6 ? -4 : ground(x, z)).length, 0);
});

test("shelf seating drops a failed piece and keeps other suitable pieces along the contour", () => {
  const plan: FormationModule[] = [0, 10, 20].map((x, i) => ({
    ...shelf, id: `geo-shelf-1-${i + 1}`, center: [x, 0], topLift: i === 1 ? -0.13 : -0.35,
  }));
  const ground = shelfGround;
  const seat = (blocked: number) => seatFormations(plan, ground, ground, (module) => module === plan[blocked]).map(({ id }) => id);
  assert.deepEqual(seat(-1), plan.map(({ id }) => id));
  assert.deepEqual(seat(1), ["geo-shelf-1-1", "geo-shelf-1-3"]);
  assert.deepEqual(seat(0), ["geo-shelf-1-2", "geo-shelf-1-3"]);
});

test("v4 profiles require platform settings, recipes and character factors", () => {
  const fixture = JSON.parse(readFileSync("content/packs/worldbuilder/profiles/granite-v4.geology.json", "utf8")).data;
  for (const [key, parent] of [["shelf", fixture.formations], ["ledge", fixture.formations.models], ["shelf", fixture.characters.rugged.formations]] as const) {
    const saved = parent[key];
    delete parent[key];
    assert.throws(() => normalizeGeologyProfile(fixture), new RegExp(key));
    parent[key] = saved;
  }
  assert.deepEqual(normalizeGeologyProfile(fixture).formations!.ledge.pieces, [2, 5]);
  fixture.formations.ledge.pieces = [1, 6];
  assert.throws(() => normalizeGeologyProfile(fixture), /formations.ledge.pieces/);
});
