import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldPoint } from "./normalize.ts";
import {
  checkRoadNetwork, roadNetworkIssues, type CheckNetworkEdge, type CheckNetworkNode, type RoadNetworkCheckInput,
} from "./roadNetworkCheck.ts";

const bounds = { min: [0, 0] as WorldPoint, max: [1000, 1000] as WorldPoint };
const node = (id: string, x: number, z: number): CheckNetworkNode => ({ id, at: [x, z] });
const road = (id: string, from: CheckNetworkNode, to: CheckNetworkNode,
  roadClass: CheckNetworkEdge["roadClass"] = "collector", via: readonly WorldPoint[] = []): CheckNetworkEdge =>
  ({ id, from: from.id, to: to.id, roadClass, points: [from.at, ...via, to.at] });
const measure = (nodes: readonly CheckNetworkNode[], edges: readonly CheckNetworkEdge[],
  options: Partial<Pick<RoadNetworkCheckInput, "bounds" | "band" | "purposes">> = {}) =>
  checkRoadNetwork({ bounds, band: 100, nodes, edges, ...options });

const a = node("a", 200, 200), b = node("b", 600, 200);
const c = node("c", 600, 600), d = node("d", 200, 600), hub = node("hub", 400, 400);
const ring = [road("ab", a, b), road("bc", b, c), road("cd", c, d), road("da", d, a)];

test("a ring with chords is sound", () => {
  const chords = [a, b, c, d].map(end => road(`hub-${end.id}`, hub, end, "arterial"));
  const report = measure([a, b, c, d, hub], [...ring, ...chords]);
  assert.deepEqual(roadNetworkIssues(report), []);
  assert.equal(report.edges, 8);
  assert.equal(report.components, 1);
  assert.deepEqual(report.lengthKm, { collector: 1.6, arterial: 1.13 });
  assert.equal(report.totalKm, 2.73);
  assert.equal(report.densityKmPerKm2, 2.73);
});

test("a collector spur is a main cut edge even with a local route around it", () => {
  const end = node("end", 800, 200);
  const nodes = [a, b, c, d, end], edges = [...ring, road("spur", b, end)];
  assert.deepEqual(measure(nodes, edges).mainCutEdges, ["spur"]);
  const report = measure(nodes, [...edges, road("local-link", end, c, "local")]);
  assert.deepEqual(report.mainCutEdges, ["spur"]);
  assert.equal(report.components, 1);
});

test("parallel collectors protect each other and the shorter one determines the detour", () => {
  const report = measure([a, b], [road("upper", a, b, "collector", [[400, 400]]), road("direct", a, b)]);
  assert.deepEqual(report.mainCutEdges, []);
  assert.deepEqual(report.detour, { ratio: 1, from: "a", to: "b" });
});

test("a local spur has a purpose when its end is within a settlement radius", () => {
  const end = node("end", 800, 200);
  const nodes = [a, b, c, d, end], edges = [...ring, road("spur", b, end, "local")];
  assert.deepEqual(measure(nodes, edges, { purposes: [{ at: [830, 200], radius: 30 }] }).purposelessEnds, []);
  assert.deepEqual(measure(nodes, edges).purposelessEnds, ["end"]);
});

test("a line crosses the band even when both vertices are beyond the map", () => {
  const left = node("left", -50, 700), right = node("right", 1050, 700);
  const report = measure([right, left], [road("through", left, right)]);
  assert.deepEqual(report.bandEdges, ["through"]);
  assert.deepEqual(report.borderEnds, ["right", "left"]);
});

test("an edge and its ends can lie exactly on the band line", () => {
  const top = node("top", 300, 999.7), bottom = node("bottom", 500, 999.7);
  const report = measure([top, bottom], [road("along", top, bottom)], { band: 0.3 });
  assert.deepEqual(report.bandEdges, []);
  assert.deepEqual(report.borderEnds, []);
});

test("the one-metre border allowance applies when there is no band", () => {
  const near = node("near", 1, 200);
  const report = measure([a, near], [road("access", a, near)], { band: 0 });
  assert.deepEqual(report.borderEnds, ["near"]);
  assert.deepEqual(report.bandEdges, []);
});

test("an X crossing is reported once per edge pair in input order", () => {
  const report = measure([a, b, c, d],
    [road("z-diagonal", a, c), road("a-zigzag", d, b, "local", [[500, 350], [300, 350]])]);
  assert.deepEqual(report.crossings.map(({ first, second }) => [first, second]), [["z-diagonal", "a-zigzag"]]);
  const [x, z] = report.crossings[0]!.at;
  assert.equal(x, z);
  assert.ok([333.3, 350, 418.2].includes(x));
});

test("a T contact without a shared node is a crossing", () => {
  const tip = node("tip", 350, 200);
  const report = measure([a, b, c, tip], [road("bar", a, b), road("stem", c, tip)]);
  assert.deepEqual(report.crossings, [{ first: "bar", second: "stem", at: [350, 200] }]);
});

test("a collinear overlap with opposite directions is a crossing", () => {
  const start = node("start", 700, 200), end = node("end", 400, 200);
  const report = measure([a, b, start, end], [road("east", a, b), road("west", start, end)]);
  assert.deepEqual(report.crossings, [{ first: "east", second: "west", at: [400, 200] }]);
});

test("contact up to 25 m from a shared node is allowed", () => {
  const fork = node("fork", 225, 350);
  assert.deepEqual(measure([a, b, fork],
    [road("main", a, b), road("fork", a, fork, "local", [[225, 200]])]).crossings, []);
});

test("an overlap between two shared nodes can still cross away from both", () => {
  const report = measure([a, b], [road("first", a, b), road("second", b, a)]);
  assert.deepEqual(report.crossings, [{ first: "first", second: "second", at: [400, 200] }]);
});

test("a U-shaped road measures the full trip between ends 200 m apart", () => {
  const end = node("end", 400, 200), corner = node("corner", 400, 600);
  const report = measure([a, d, end], [road("leg", a, d), road("bend", d, end, "local", [corner.at])]);
  assert.deepEqual(report.detour, { ratio: 5, from: "a", to: "end" });
  assert.deepEqual(report.lengthKm, { collector: 0.4, local: 0.6 });
  assert.equal(report.totalKm, 1);
});

test("disconnected roads form two components and isolated nodes do not count", () => {
  const report = measure([a, b, c, d, hub], [road("first", a, b, "local"), road("second", c, d, "local")],
    { purposes: [{ at: hub.at, radius: 300 }] });
  assert.equal(report.components, 2);
  assert.deepEqual(roadNetworkIssues(report), ["The road network has 2 disconnected components."]);
});

test("an empty network reports no roads or detour", () => {
  const report = measure([a], []);
  assert.equal(report.components, 0);
  assert.deepEqual(report.lengthKm, {});
  assert.equal(report.totalKm, 0);
  assert.equal(report.detour, null);
  assert.deepEqual(roadNetworkIssues(report), ["The network has no roads."]);
});

test("missing endpoints leave geometry intact and zero-length loops are safe", () => {
  const missing = node("missing", 50, 600);
  const report = measure([hub, b], [
    road("dangling", b, missing, "local"),
    road("point", hub, hub, "path", [hub.at]),
    { ...road("empty", hub, missing), points: [] },
    road("dangling-cross", node("missing-south", 400, 150), node("missing-north", 400, 550), "track"),
  ]);
  assert.equal(report.edges, 4);
  assert.equal(report.components, 1);
  assert.deepEqual(report.mainCutEdges, []);
  assert.deepEqual(report.purposelessEnds, []);
  assert.deepEqual(report.bandEdges, ["dangling"]);
  assert.deepEqual(report.crossings, [
    { first: "dangling", second: "dangling-cross", at: [400, 345.5] },
    { first: "point", second: "dangling-cross", at: [400, 400] },
  ]);
  assert.deepEqual(report.lengthKm, { local: 0.68, path: 0, collector: 0, track: 0.4 });
  assert.equal(report.detour, null);
});

test("issue messages give a short list of affected ids", () => {
  const report = measure([], []);
  report.borderEnds = ["a", "b", "c", "d", "e", "f", "g"];
  assert.match(roadNetworkIssues(report)[0]!, /\ba, b, c, d, e and 2 more\b/);
});

test("500 roads with 100 points each finish within two seconds", () => {
  const nodes: CheckNetworkNode[] = [], edges: CheckNetworkEdge[] = [];
  for (let i = 0; i < 500; i++) {
    const points: WorldPoint[] = Array.from({ length: 100 }, (_, j) => [200 + j * 10, 200 + i * 5 + j * 10]);
    const from = node(`from-${i}`, ...points[0]!), to = node(`to-${i}`, ...points[99]!);
    nodes.push(from, to);
    edges.push({ id: `road-${i}`, from: from.id, to: to.id, roadClass: "local", points });
  }
  const start = performance.now();
  const report = measure(nodes, edges, { bounds: { min: [0, 0], max: [4000, 4000] } });
  const elapsed = performance.now() - start;
  assert.deepEqual(report.crossings, []);
  assert.equal(report.edges, 500);
  assert.equal(report.detour?.ratio, 1);
  assert.ok(elapsed < 2000, `took ${elapsed.toFixed(1)} ms`);
});
