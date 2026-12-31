import assert from "node:assert/strict";
import { beforeAll, test } from "vitest";
import { insidePolygon } from "./field.ts";
import type { StreetLine } from "./masks.ts";
import type { WorldPoint } from "./normalize.ts";
import { planQuarters, type Quarter, type QuarterRequest, type QuarterStreet } from "./quarter.ts";
import { circumradius } from "./route.ts";
import { distance, JOINT_GAP, lineLength, mix, nearestOn, streetProblems } from "./streetRules.ts";

const SEEDS = [11, 37, 81];
const ROAD_HALF_WIDTH = 7;
const HALF_X = 100, HALF_Z = 180;
const DISC_CENTER: WorldPoint = [0, 0];
const DISC_RADIUS = 25;
// Street coordinates are rounded to millimetres before their stations are measured.
const POSITION_TOLERANCE = 0.002;

// The sum of the gradient bounds gives a maximum ground slope of about 7 degrees.
const sampleHeight = (x: number, z: number): number =>
  2.4 * Math.sin(x / 31) + 2.1 * Math.sin(z / 37) + 1.1 * Math.sin((x + z) / 52);

function roadLoop(halfX: number, halfZ: number): StreetLine[] {
  const corners: WorldPoint[] = [[-halfX, -halfZ], [halfX, -halfZ], [halfX, halfZ], [-halfX, halfZ]];
  return corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const steps = Math.ceil(distance(a, b) / 8);
    const points = Array.from({ length: steps + 1 }, (_, step) => mix(a, b, step / steps));
    return { id: `road-${i + 1}`, roadClass: "collector", points,
      halfWidths: points.map(() => ROAD_HALF_WIDTH), heights: points.map(([x, z]) => sampleHeight(x, z)) };
  });
}

const fitProfile: QuarterRequest["profile"] = (points, spec, startHeight, endHeight) => {
  const heights = points.map(([x, z]) => sampleHeight(x, z));
  const stations = [0];
  for (let i = 1; i < points.length; i++) stations.push(stations[i - 1]! + distance(points[i - 1]!, points[i]!));
  const length = stations.at(-1)!;
  const blend = Math.min(16, length / 2);
  const startDelta = (startHeight ?? heights[0]!) - heights[0]!;
  const endDelta = (endHeight ?? heights.at(-1)!) - heights.at(-1)!;
  const fitted = heights.map((height, i) => height
    + startDelta * Math.max(0, 1 - stations[i]! / blend)
    + endDelta * Math.max(0, 1 - (length - stations[i]!) / blend));
  const maxGrade = Math.tan(spec.maxSlopeDeg * Math.PI / 180);
  return fitted.every((height, i) => i === 0 || Math.abs(height - fitted[i - 1]!) <= maxGrade * (stations[i]! - stations[i - 1]!))
    ? fitted : null;
};

const request: QuarterRequest = {
  idPrefix: "old-quarter",
  center: [-HALF_X, 0], reach: 220, homes: 60,
  lines: roadLoop(HALF_X, HALF_Z), bounds: { min: [-140, -220], max: [140, 220] },
  street: { width: 6.2, maxSlopeDeg: 12, minTurnRadius: 12 },
  lane: { width: 4.2, maxSlopeDeg: 14, minTurnRadius: 7 },
  ring: 34, lot: { frontage: [9, 14], depth: [14, 22] }, green: [0.1, 0.2],
  seed: SEEDS[0]!, sampleHeight, blockedAt: () => false, profile: fitProfile,
};

function onlyQuarter(quarters: Quarter[], label: string): Quarter {
  assert.equal(quarters.length, 1, `${label}: expected one populated pool`);
  const quarter = quarters[0]!;
  assert.ok(quarter.streets.length > 0, `${label}: empty street network`);
  return quarter;
}

const specFor = (street: QuarterStreet) => street.kind === "lane" ? request.lane! : request.street;
const lineFor = (street: QuarterStreet): StreetLine => ({
  ...street, halfWidths: street.points.map(() => specFor(street).width / 2),
});

function landingOn(lines: readonly StreetLine[], point: WorldPoint) {
  // A street terminates on the edge of its host, whose height is interpolated on its centre line.
  return lines.flatMap(line => {
    const hit = nearestOn(line, point);
    return hit && hit.beside && hit.gap <= JOINT_GAP ? [{ line, hit }] : [];
  }).sort((a, b) => a.hit.gap - b.hit.gap)[0];
}

let plans: { seed: number; quarter: Quarter }[];
beforeAll(() => {
  plans = SEEDS.map(seed => ({ seed, quarter: onlyQuarter(planQuarters({ ...request, seed }), `seed ${seed}`) }));
});

test("planning is repeatable and independent of road order", () => {
  const { seed, quarter } = plans[0]!;
  assert.deepEqual(planQuarters({ ...request, seed }), [quarter]);
  assert.deepEqual(planQuarters({ ...request, seed, lines: [...request.lines].reverse() }), [quarter]);
});

test("streets keep the street rules and leave at least 25 m between junctions", () => {
  const violations: string[] = [];
  for (const { seed, quarter } of plans) {
    const earlier = [...request.lines];
    // The original four roads connect end to end, so each corner is one junction on each road.
    const junctions = new Map(earlier.map(road => [road.id, [0, lineLength(road.points)]]));
    for (const street of quarter.streets) {
      const line = lineFor(street);
      for (const { rule, other, at } of streetProblems(line, earlier, 28)) {
        violations.push(`seed ${seed} ${street.id}: ${rule} with ${earlier[other]!.id} at (${at.join(", ")})`);
      }
      const ends = street.joined ? [0, street.points.length - 1] : [0];
      junctions.set(street.id, street.joined ? [0, lineLength(street.points)] : [0]);
      for (const end of ends) {
        const landing = landingOn(earlier, street.points[end]!);
        if (landing) junctions.get(landing.line.id)!.push(landing.hit.s);
        else violations.push(`seed ${seed} ${street.id}: point ${end} has no junction host`);
      }
      earlier.push(line);
    }
    for (const [id, stations] of junctions) {
      stations.sort((a, b) => a - b);
      for (let i = 1; i < stations.length; i++) {
        const spacing = stations[i]! - stations[i - 1]!;
        // Keep coincident stations separate. Two branches at one station would create a four-arm junction.
        if (spacing < 25 - POSITION_TOLERANCE) {
          violations.push(`seed ${seed} ${id}: junctions at ${stations[i - 1]!.toFixed(3)} and ${stations[i]!.toFixed(3)} m are ${spacing.toFixed(3)} m apart`);
        }
      }
    }
  }
  assert.deepEqual(violations, []);
});

test("bends keep their radius, dead ends stay short, and IDs identify each street", () => {
  const violations: string[] = [];
  let deadEnds = 0;
  for (const { seed, quarter } of plans) {
    const ids = new Set([quarter.id]);
    assert.ok(quarter.id.startsWith(`${request.idPrefix}-`), `seed ${seed}: ${quarter.id}`);
    for (const street of quarter.streets) {
      const label = `seed ${seed} ${street.id}`;
      assert.ok(street.id.startsWith(`${quarter.id}-`) && !ids.has(street.id), `${label}: invalid or duplicate ID`);
      ids.add(street.id);
      const radius = specFor(street).minTurnRadius;
      for (let i = 1; i < street.points.length - 1; i++) {
        const actual = circumradius(street.points[i - 1]!, street.points[i]!, street.points[i + 1]!);
        if (actual < radius) violations.push(`${label}: bend radius ${actual.toFixed(3)} m at point ${i}, minimum ${radius} m`);
      }
      if (street.kind === "lane" && !street.joined) {
        deadEnds++;
        const length = lineLength(street.points);
        if (length > 48) violations.push(`${label}: dead end is ${length.toFixed(4)} m long, maximum 48 m`);
      }
    }
  }
  assert.ok(deadEnds > 0, "the three plans must exercise the dead-end lane limit");
  assert.deepEqual(violations, []);
});

test("each point has a height and every joined end meets its host at grade", () => {
  const violations: string[] = [];
  for (const { seed, quarter } of plans) {
    const earlier = [...request.lines];
    for (const street of quarter.streets) {
      const label = `seed ${seed} ${street.id}`;
      assert.equal(street.heights.length, street.points.length, `${label}: height count`);
      const ends = street.joined ? [0, street.points.length - 1] : [0];
      for (const end of ends) {
        const landing = landingOn(earlier, street.points[end]!);
        assert.ok(landing?.hit.height !== undefined, `${label}: missing host height at point ${end}`);
        const error = Math.abs(street.heights[end]! - landing.hit.height);
        if (!(error <= 0.02)) violations.push(`${label}: point ${end} differs from ${landing.line.id} by ${error.toFixed(4)} m`);
      }
      earlier.push(lineFor(street));
    }
  }
  assert.deepEqual(violations, []);
});

test("the quarter stays inside its roads and streets keep out of the greens", () => {
  const inPool = ([x, z]: WorldPoint) => Math.abs(x) <= HALF_X - ROAD_HALF_WIDTH + POSITION_TOLERANCE
    && Math.abs(z) <= HALF_Z - ROAD_HALF_WIDTH + POSITION_TOLERANCE;
  const violations: string[] = [];
  let groveCount = 0;
  for (const { seed, quarter } of plans) {
    assert.ok(quarter.outline.length >= 3 && quarter.outline.every(inPool), `seed ${seed}: outline outside road loop`);
    groveCount += quarter.greens.length;
    for (const green of quarter.greens) {
      assert.ok(green.length >= 3, `seed ${seed}: degenerate green`);
      for (const [x, z] of green) {
        if (!insidePolygon(x, z, quarter.outline)) violations.push(`seed ${seed}: green outside outline at (${x}, ${z})`);
      }
    }
    for (const street of quarter.streets) for (const point of street.points) {
      if (!inPool(point)) violations.push(`seed ${seed} ${street.id}: outside the pool at (${point.join(", ")})`);
      if (quarter.greens.some(green => insidePolygon(...point, green))) {
        violations.push(`seed ${seed} ${street.id}: inside a green at (${point.join(", ")})`);
      }
    }
  }
  assert.ok(groveCount > 0, "the three plans must exercise the green reserve");
  assert.deepEqual(violations, []);
});

test("an open loop and a small enclosed pool produce no quarter", () => {
  assert.deepEqual(planQuarters({ ...request, lines: request.lines.slice(0, 3) }), [], "open on the west side");
  assert.deepEqual(planQuarters({ ...request, center: [-50, 0], lines: roadLoop(50, 50) }), [], "100 m by 100 m road loop");
});

test("without a lane spec the long pool gets just a spine and its link", () => {
  const { lane: _lane, ...village } = request;
  const { streets } = onlyQuarter(planQuarters(village), "without lane spec");
  assert.deepEqual(streets.map(street => [street.kind, street.joined]), [["street", true], ["street", true]]);
  const [spine, link] = streets;
  for (const end of [spine!.points[0]!, spine!.points.at(-1)!]) assert.ok(landingOn(request.lines, end), "spine should meet a road at both ends");
  assert.ok(landingOn(request.lines, link!.points[0]!), "link should start on a road");
  assert.ok(landingOn([lineFor(spine!)], link!.points.at(-1)!), "link should end on the spine");
});

test("a blocked disc in the middle keeps every street point out", () => {
  const baseline = plans.find(({ quarter }) => quarter.streets.some(street =>
    street.points.some(point => distance(point, DISC_CENTER) < DISC_RADIUS)));
  assert.ok(baseline, "an unblocked plan must put a street through the disc");
  const blockedAt: QuarterRequest["blockedAt"] = (point, clearance) => distance(point, DISC_CENTER) < DISC_RADIUS + clearance;
  const { streets } = onlyQuarter(planQuarters({ ...request, seed: baseline.seed, blockedAt }), `blocked disc, seed ${baseline.seed}`);
  const intrusions = streets.flatMap(street => street.points.flatMap(point => {
    const offset = distance(point, DISC_CENTER);
    return offset < DISC_RADIUS ? [`${street.id} at (${point.join(", ")}): ${offset.toFixed(3)} m from disc centre`] : [];
  }));
  assert.deepEqual(intrusions, []);
});
