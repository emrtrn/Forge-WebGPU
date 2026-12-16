import assert from "node:assert/strict";
import { test } from "vitest";
import { planBuilding, type BuildingRequest } from "./buildings.ts";
import type { WorldPoint } from "./normalize.ts";
import { mulberry32, polygonsOverlap } from "./parcels.ts";
import { polygonHitsCorridor, type CorridorLine } from "./streetCorridor.ts";

/** A strip parcel north of a W–E street: front edge at z = 5 from x0 to x1, `depth` deep. */
function strip(x0: number, x1: number, depth = 30): { polygon: WorldPoint[] } {
  return { polygon: [[x0, 5], [(x0 + x1) / 2, 5], [x1, 5], [x1, 5 + depth], [(x0 + x1) / 2, 5 + depth], [x0, 5 + depth]] };
}

function request(): BuildingRequest {
  return {
    lot: [strip(0, 20)],
    landUse: "residential",
    spec: undefined,
    parcel: { frontage: [20, 20], depth: [30, 30], setback: 3, coverage: 0.5 },
    random: mulberry32(3),
    sampleHeight: (_x, z) => z * 0.2,
  };
}

const frontStreet: CorridorLine = { points: [[0, 0], [20, 0]], halfWidths: [4.5, 4.5] };

test("shrinks to the first clear pad while keeping the entrance and resampling the ground", () => {
  const rearStreet: CorridorLine = { points: [[0, 18], [20, 18]], halfWidths: [1.2, 1.2] };
  const corridors = [frontStreet, rearStreet];
  const plain = planBuilding(request());
  assert.ok(plain);
  assert.equal(polygonHitsCorridor(plain.pad.polygon, corridors), true);
  assert.equal(plain.squeezed, false);

  const building = planBuilding({ ...request(), corridors });
  assert.ok(building);
  assert.equal(polygonHitsCorridor(building.pad.polygon, corridors), false);
  assert.equal(building.width, plain.width * 0.8);
  assert.equal(building.depth, plain.depth * 0.8);
  assert.deepEqual(building.entrance, plain.entrance);
  assert.equal(building.pad.height, 2.25);
  assert.equal(building.grading, 0.65);
  assert.equal(building.squeezed, true);
  assert.deepEqual(planBuilding({ ...request(), corridors }), building);
});

test("skips a lot when the corridor crosses every candidate pad", () => {
  const corridors: CorridorLine[] = [{ points: [[10, 5], [10, 35]], halfWidths: [1, 1] }];
  assert.equal(planBuilding({ ...request(), corridors }), null);
});

test("keeps the plain result when corridors are omitted, empty, or clear of the pad", () => {
  const plain = planBuilding(request());
  assert.ok(plain);
  assert.deepEqual(planBuilding({ ...request(), corridors: [] }), plain);
  assert.deepEqual(planBuilding({ ...request(), corridors: [frontStreet] }), plain);
});

test("stays off a pad already placed, and keeps its building when no size avoids it", () => {
  const corridors = [frontStreet];
  const plain = planBuilding({ ...request(), corridors })!;
  const corner: WorldPoint[] = [[0, 16], [5, 16], [5, 30], [0, 30]];
  assert.equal(polygonsOverlap(plain.pad.polygon, corner), true);
  const building = planBuilding({ ...request(), corridors, taken: [corner] })!;
  assert.equal(polygonsOverlap(building.pad.polygon, corner), false);
  assert.ok(building.width < plain.width);
  const everywhere: WorldPoint[] = [[0, 0], [20, 0], [20, 40], [0, 40]];
  assert.deepEqual(planBuilding({ ...request(), corridors, taken: [everywhere] }), plain);
});
