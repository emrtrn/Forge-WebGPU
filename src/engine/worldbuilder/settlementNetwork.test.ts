import assert from "node:assert/strict";
import { test } from "vitest";
import type { WorldPoint } from "./normalize.ts";
import { joinSettlement, networkSites, roadDistance, type NetworkSettlement, type RoadGraph } from "./settlementNetwork.ts";

const corners: WorldPoint[] = [[-400, -400], [400, -400], [400, 400], [-400, 400]];
/** An 800 m square ring; its north side has a guide point. */
const ring: RoadGraph = {
  nodes: corners.map((at, i) => ({ id: `net-n${i + 1}`, at })),
  edges: corners.map((_, i) => ({
    id: `net-e${i + 1}`, from: `net-n${i + 1}`, to: `net-n${(i + 1) % 4 + 1}`, roadClass: "collector", guide: i === 0 ? [[0, -400]] : [],
  })),
};
const village: NetworkSettlement = { id: "v", at: [0, 0], roadClass: "local", links: 2 };
const anywhere = (): boolean => true;
const roadsOf = (graph: RoadGraph, id: string) => graph.edges.filter(edge => edge.from === id || edge.to === id);
const end = (graph: RoadGraph, id: string): WorldPoint => graph.nodes.find(node => node.id === id)!.at;

test("sites cover the junctions and the roads between them, never right beside a junction", () => {
  const sites = networkSites(ring);
  assert.ok(sites.length > 4 * 20);
  assert.ok(sites.every(site => site.roadClass === "collector"));
  for (const { at } of sites.slice(4)) assert.ok(corners.every(c => Math.hypot(c[0] - at[0], c[1] - at[1]) > 30));
  assert.equal(roadDistance(ring)([0, 0]), 400);
});

test("a settlement on a road splits it and keeps its guide points", () => {
  const { graph, at } = joinSettlement(ring, { ...village, at: [200, -390] }, anywhere)!;
  assert.deepEqual(at, [200, -400], "it moves onto the road");
  const roads = roadsOf(graph, "v");
  assert.equal(roads.length, 2);
  assert.deepEqual(roads.map(edge => edge.roadClass), ["collector", "collector"]);
  assert.deepEqual(roads.map(edge => edge.guide), [[[0, -400]], []]);
  assert.equal(graph.edges.length, 5);
  assert.equal(new Set(graph.edges.map(edge => edge.id)).size, 5);
  assert.equal(ring.edges.length, 4, "the source network is unchanged");
});

test("a settlement by a junction takes its place", () => {
  const { graph, at } = joinSettlement(ring, { ...village, at: [390, 385] }, anywhere)!;
  assert.deepEqual(at, [400, 400]);
  assert.equal(graph.nodes.length, 4);
  assert.equal(graph.edges.length, 4);
  assert.equal(roadsOf(graph, "v").length, 2);
});

test("a village beside the network gets two roads in, a hamlet one", () => {
  const { graph } = joinSettlement(ring, { ...village, at: [100, 0] }, anywhere)!;
  const roads = roadsOf(graph, "v");
  assert.equal(roads.length, 2);
  const [a, b] = roads.map(edge => end(graph, edge.to));
  const cos = ((a![0] - 100) * (b![0] - 100) + a![1] * b![1]) / (Math.hypot(a![0] - 100, a![1]) * Math.hypot(b![0] - 100, b![1]));
  assert.ok(cos < Math.cos(70 * Math.PI / 180), "they leave in different directions");
  assert.equal(roadsOf(joinSettlement(ring, { ...village, at: [100, 0], links: 1 }, anywhere)!.graph, "v").length, 1);
});

test("links go round water, and a settlement nothing can reach is refused", () => {
  const east = (a: WorldPoint, b: WorldPoint): boolean => a[0] < 250 && b[0] < 250;
  const { graph } = joinSettlement(ring, { ...village, at: [200, 0] }, east)!;
  for (const edge of roadsOf(graph, "v")) assert.ok(end(graph, edge.to)[0] < 250);
  assert.equal(joinSettlement(ring, village, () => false), null);
});

test("a track through a village becomes a local road; an approach ends its limits near it", () => {
  const tracks: RoadGraph = { ...ring, edges: ring.edges.map(edge => ({ ...edge, roadClass: "track" })) };
  const { graph } = joinSettlement(tracks, { ...village, at: [0, 400], approach: 150 }, anywhere)!;
  const roads = roadsOf(graph, "v");
  assert.deepEqual(roads.map(edge => edge.roadClass), ["local", "local"]);
  for (const edge of roads) {
    const other = edge.from === "v" ? edge.to : edge.from;
    assert.match(other, /^v-approach-\d$/);
    assert.ok(Math.abs(Math.abs(end(graph, other)[0]) - 150) < 1e-6);
  }
  assert.equal(graph.edges.filter(edge => edge.roadClass === "track").length, 3, "the other sides of the ring keep their class");
});
