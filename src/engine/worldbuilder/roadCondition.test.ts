import assert from "node:assert/strict";
import { test } from "vitest";
import type { RoadEdge, RoadNode } from "./recipe.ts";
import { roadConditions, type RoadConditionInput } from "./roadCondition.ts";

const node = (id: string, x: number, z = 0, settlement?: string): RoadNode => ({
  id, position: [x, z], kind: "junction", source: "manual", ...(settlement === undefined ? {} : { settlement }),
});
const edge = (id: string, from: string, to: string, roadClass: RoadEdge["roadClass"] = "local"): RoadEdge => ({
  id, from, to, roadClass, source: "manual",
});

test("main roads receive town upkeep and local dead ends follow settlement boundaries", () => {
  const input: RoadConditionInput = {
    seed: 4,
    settlements: [
      { id: "t", type: "town", center: [0, 0] },
      { id: "v", type: "village", center: [300, 0] },
      { id: "h", type: "hamlet", center: [400, 0] },
    ],
    roadGraph: {
      nodes: [
        node("town", 0, 0, "t"), node("middle", 100), node("fork", 200),
        node("village", 300, 0, "v"), node("hamlet", 400, 0, "h"),
        node("tip", 200, 50, "unknown"), node("out", 100, 50), node("town-tip", 0, 50),
      ],
      edges: [
        edge("town-highway", "town", "out", "highway"),
        edge("town-arterial", "out", "town", "arterial"),
        edge("b-town-collector", "fork", "middle", "collector"),
        edge("a-town-collector", "town", "middle", "collector"),
        edge("village-collector", "fork", "village", "collector"),
        edge("town-village", "village", "town", "collector"),
        edge("stub", "fork", "tip"),
        edge("town-stub", "town", "town-tip"),
        edge("village-local", "town", "hamlet"),
        edge("track", "middle", "out", "track"),
        edge("path", "tip", "middle", "path"),
      ],
    },
  };
  assert.deepEqual(Object.fromEntries(roadConditions(input)), {
    "town-highway": "new", "town-arterial": "new",
    "a-town-collector": "new", "b-town-collector": "new", "village-collector": "weathered",
    "town-village": "new", stub: "neglected", "town-stub": "weathered", "village-local": "weathered",
  });

  const { nodes, edges } = input.roadGraph;
  const varied = roadConditions({ ...input, seed: 91 });
  assert.equal(varied.get("a-town-collector"), "weathered");
  assert.equal(varied.get("b-town-collector"), "weathered", "the whole road shares the smallest edge's draw");
  assert.deepEqual([...roadConditions({
    ...input, seed: 91, settlements: [...input.settlements].reverse(),
    roadGraph: { nodes: [...nodes].reverse(), edges: [...edges].reverse() },
  })], [...varied]);
  for (let seed = 0; seed < 64; seed++) {
    const conditions = roadConditions({ ...input, seed });
    assert.equal(conditions.get("town-stub"), "weathered");
    assert.notEqual(conditions.get("village-local"), "neglected");
    assert.notEqual(conditions.get("stub"), "new");
  }
});

test("local roads are remote only when both ends lack a paved route within 700 metres", () => {
  const roadGraph: RoadConditionInput["roadGraph"] = {
    nodes: [
      node("v", 0, 0, "v"), node("turn", 300), node("a", 700), node("b", 800),
      node("c", 0, 100), node("d", 0, 200), node("w", 0, 300),
      node("x", 20, 100), node("y", 20, 200),
    ],
    edges: [
      { ...edge("detour", "v", "a", "collector"), guide: [[0, -400]] },
      edge("first-leg", "v", "turn", "collector"), edge("second-leg", "turn", "a", "collector"),
      edge("near", "a", "b"), edge("near-link", "b", "c", "collector"),
      { ...edge("winding", "v", "c", "collector"), guide: [[0, -400]] },
      edge("far", "c", "d"), edge("far-link", "d", "w", "collector"),
      edge("disconnected", "x", "y"), edge("other-paved", "x", "y", "collector"),
      edge("shortcut", "v", "x", "track"),
    ],
  };
  const input: RoadConditionInput = {
    seed: 4, settlements: [{ id: "v", type: "village", center: [1000, 1000] }], roadGraph,
  };
  const conditions = roadConditions(input);
  assert.equal(conditions.get("near"), "weathered", "one end is exactly 700 m away via the shorter route");
  assert.equal(conditions.get("far"), "neglected", "the guide makes the nearby road distant by pavement");
  assert.equal(conditions.get("disconnected"), "neglected", "the track provides no paved connection");

  const straight = roadGraph.edges.map(e => e.id === "winding" ? edge(e.id, e.from, e.to, e.roadClass) : e);
  assert.equal(roadConditions({ ...input, roadGraph: { ...roadGraph, edges: straight } }).get("far"), "weathered");
});

test("cycles, parallel edges and self-loops have no dead end in a world without settlement nodes", () => {
  const roadGraph = {
    nodes: [
      node("a", 0, 0, "missing"), node("b", 100), node("c", 0, 100),
      node("d", 200), node("e", 300), node("f", 400), node("isolated", 500),
    ],
    edges: [
      edge("cycle-a", "a", "b"), edge("cycle-b", "b", "c"), edge("cycle-c", "c", "a"),
      edge("parallel-a", "d", "e"), edge("parallel-b", "e", "d"),
      edge("self", "f", "f"), edge("broken", "b", "absent"),
    ],
  };
  const input: RoadConditionInput = { seed: 4, settlements: [], roadGraph };
  const expected = {
    "cycle-a": "weathered", "cycle-b": "weathered", "cycle-c": "weathered",
    "parallel-a": "weathered", "parallel-b": "weathered", self: "weathered",
  };
  assert.deepEqual(Object.fromEntries(roadConditions(input)), expected);
  const settlements: RoadConditionInput["settlements"] = [{ id: "absent-village", type: "village", center: [500, 0] }];
  assert.deepEqual(Object.fromEntries(roadConditions({ ...input, settlements })), expected);
  const mapped = {
    ...roadGraph,
    nodes: roadGraph.nodes.map(n => n.id === "isolated" ? { ...n, settlement: "absent-village" } : n),
  };
  const remote = roadConditions({ ...input, settlements, roadGraph: mapped });
  assert.equal(remote.get("cycle-a"), "neglected");
  assert.equal(remote.get("parallel-a"), "neglected");
  assert.equal(remote.get("self"), "neglected");
  const varied = roadConditions({ ...input, seed: 0 });
  assert.notEqual(varied.get("cycle-a"), "weathered");
  assert.equal(varied.get("cycle-b"), varied.get("cycle-a"));
  assert.equal(varied.get("cycle-c"), varied.get("cycle-a"));
  assert.equal(roadConditions({ ...input, roadGraph: { nodes: [], edges: [] } }).size, 0);
});

test("about one in five roads varies and adding an unrelated road preserves existing draws", () => {
  const count = 4096;
  const tips = Array.from({ length: count }, (_, i) => node(`n-${i}`, i + 1));
  const roadGraph = {
    nodes: [node("hub", 0), ...tips],
    edges: tips.map(({ id }, i) => edge(`road-${i}`, "hub", id, "collector")),
  };
  const input: RoadConditionInput = { seed: 52, settlements: [], roadGraph };
  const conditions = roadConditions(input);
  assert.equal(conditions.size, count);
  const values = [...conditions.values()];
  const improved = values.filter(condition => condition === "new").length;
  const worn = values.filter(condition => condition === "neglected").length;
  const share = (improved + worn) / count;
  const improvedShare = improved / (improved + worn);
  assert.ok(share > 0.15 && share < 0.25, `deviation share was ${share}`);
  assert.ok(improvedShare > 0.4 && improvedShare < 0.6, `improvement share was ${improvedShare}`);

  const extended = roadConditions({
    ...input,
    roadGraph: {
      nodes: [node("extra-a", 0, 1), node("extra-b", 1, 1), ...roadGraph.nodes],
      edges: [edge("extra", "extra-a", "extra-b", "collector"), ...roadGraph.edges],
    },
  });
  assert.equal(extended.size, count + 1);
  for (const [id, condition] of conditions) assert.equal(extended.get(id), condition);
});
