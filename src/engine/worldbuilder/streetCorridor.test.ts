import assert from "node:assert/strict";
import { test } from "vitest";
import { sourceDistance } from "./field.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { subdivideStreets, type ParcelRequest } from "./parcels.ts";
import { polygonHitsCorridor } from "./streetCorridor.ts";

const rectangle: WorldPoint[] = [[0, 0], [20, 0], [20, 10], [0, 10]];

test("street corridor detects a crossing between parcel sample points", () => {
  const street = { points: [[-5, 3], [25, 3]] satisfies WorldPoint[], halfWidths: [0.5, 0.5] };
  assert.equal(polygonHitsCorridor(rectangle, [street]), true);
  assert.equal(polygonHitsCorridor(rectangle, [street], -1), true);
});

test("street corridor uses the larger segment half width and the requested clearance", () => {
  const street = { points: [[-5, 12], [25, 12]] satisfies WorldPoint[], halfWidths: [1, 1.5] };
  assert.equal(polygonHitsCorridor(rectangle, [street]), false);
  assert.equal(polygonHitsCorridor(rectangle, [street], 0.5), false);
  assert.equal(polygonHitsCorridor(rectangle, [street], 0.75), true);
});

test("street corridor detects a contained street and skips distant streets and segments", () => {
  const inside = { points: [[5, 3], [15, 4]] satisfies WorldPoint[], halfWidths: [1, 1] };
  const far = { points: [[100, 100], [200, 120]] satisfies WorldPoint[], halfWidths: [1, 1] };
  const around = { points: [[-10, 5], [-10, 20], [30, 20], [30, 5]] satisfies WorldPoint[], halfWidths: [1, 1, 1, 1] };
  assert.equal(polygonHitsCorridor(rectangle, [far, around, inside]), true);
  assert.equal(polygonHitsCorridor(rectangle, [far, around]), false);
});

test("negative corridor clearance tolerates an edge graze", () => {
  const street = { points: [[-5, 10.75], [25, 10.75]] satisfies WorldPoint[], halfWidths: [1, 1] };
  assert.equal(polygonHitsCorridor(rectangle, [street]), true);
  assert.equal(polygonHitsCorridor(rectangle, [street], -0.5), false);
});

const straight = streetLine("main", [[-100, 0], [100, 0]], 4.5, "collector");

function streetLine(id: string, points: WorldPoint[], halfWidth: number, roadClass: NonNullable<StreetLine["roadClass"]>): StreetLine {
  return { id, points, halfWidths: points.map(() => halfWidth), roadClass };
}

function parcelRequest(streets: readonly StreetLine[]): ParcelRequest {
  const roads = streets.map(({ points, halfWidths }) => ({ kind: "polyline" as const, points, radii: halfWidths }));
  return {
    settlement: "v1", center: [0, 0], coreRadius: 80, streets,
    frontage: [14, 24], depth: [22, 36], maxSlopeDeg: 14, seed: 9, sampleHeight: () => 0,
    blockedAt: (point) => (roads.some((road) => sourceDistance(point, road) === 0) ? "road" : null),
  };
}

test("subdivision leaves the carriageway clear where a narrow diagonal street crosses deep parcels", () => {
  const diagonal = streetLine("diagonal", [[-75, 10], [10, 16]], 0.6, "local");
  const streets = [straight, diagonal];
  const { parcels } = subdivideStreets({ ...parcelRequest(streets), depth: [34, 34] });
  for (const parcel of parcels) {
    const otherStreets = streets.filter((street) => street.id !== parcel.street);
    assert.equal(polygonHitsCorridor(parcel.polygon, otherStreets, 0), false, `${parcel.id} overlaps another carriageway`);
  }
  const mainParcels = parcels.filter((parcel) => parcel.street === straight.id);
  assert.ok(mainParcels.some((parcel) => parcel.polygon[0]![1] > 0), "parcels remain on the crossed side");
  assert.ok(mainParcels.some((parcel) => parcel.polygon[0]![1] < 0), "parcels remain on the opposite side");
});

test("subdivision preserves the parcel counts along straight and gently curving single streets", () => {
  const curve = streetLine("curve", [[-100, 0], [-60, 0], [-30, 2], [0, 6], [30, 12], [60, 20], [100, 32]], 4.5, "collector");
  // The point-only check produced 16 parcels in each fixture.
  assert.equal(subdivideStreets(parcelRequest([straight])).parcels.length, 16, "straight street");
  assert.equal(subdivideStreets(parcelRequest([curve])).parcels.length, 16, "gently curving street");
});
