import assert from "node:assert/strict";
import { test } from "vitest";
import { checkPaths } from "../../../tests/smoke/pri/pathCheck.ts";
import { sourceDistance } from "./field.ts";
import { planLandmarks, type LandmarkRequest } from "./landmarkSites.ts";
import { planningCore } from "./macroRelief.ts";
import { planPathNetwork, type PathNetworkRequest } from "./pathNetwork.ts";
import { randomWorldBrief, type Landform, type WorldSize } from "./randomWorld.ts";
import { DEFAULT_RANDOM_WORLD_CHOICES, randomWorldRequest } from "./randomWorldChoices.ts";
import { resolveRoadClass } from "./roadClass.ts";
import { roadEdgeBand, type NetworkRoadClass } from "./roadNetwork.ts";
import { length } from "./roadNetworkGraph.ts";
import { line } from "./settlementNetwork.ts";
import { siteLandscape } from "./settlementSite.ts";
import { briefToWorld, briefWorldBounds, normalizeWorldBrief } from "./worldBrief.ts";

const limits = resolveRoadClass(null, "path");

function world(size: WorldSize, landform: Landform, seed: number): LandmarkRequest {
  const cover = landform === "island" ? "meadow" : "forest";
  const water = landform === "island" ? 0 : 1;
  const choices = randomWorldRequest({ ...DEFAULT_RANDOM_WORLD_CHOICES, seed, size, landform, cover,
    settlements: size === "2km" ? ["village"] : [], rivers: water, lakes: water });
  const raw = randomWorldBrief({ id: "test", name: "Test", ...choices, paths: false });
  const { brief, issues } = normalizeWorldBrief(raw.brief);
  assert(brief, issues.join(", "));
  const bounds = briefWorldBounds(brief), land = siteLandscape(brief), { terrain } = land;
  return { seed, landform, cover, bounds, band: roadEdgeBand(bounds),
    land: { ...land, height: terrain.height, ...(terrain.ocean && { shore: terrain.ocean.distance }) },
    lakes: terrain.lakes, rivers: terrain.courses.map(r => ({ points: r.points, halfWidth: r.width / 2 })),
    settlements: brief.settlements.map(s => ({ at: briefToWorld(brief, s.center), core: planningCore(s) })),
    graph: {
      nodes: brief.roads.nodes.map(n => ({ id: n.id, at: briefToWorld(brief, n.at) })),
      edges: brief.roads.edges.map(({ id, from, to, roadClass, corridor }) => ({
        id, from, to, roadClass: roadClass as NetworkRoadClass, guide: (corridor ?? []).map(p => briefToWorld(brief, p)),
      })),
    },
  };
}

test("random walks reach dry destinations and preserve network topology", () => {
  const rows = [];
  for (const [size, form, seed] of [["1km", "island", 2], ["2km", "hills", 1], ["1km", "plain", 2]] as const) {
    const q = world(size, form, seed);
    const start = performance.now();
    const landmarks = planLandmarks(q);
    const request = { ...q, landmarks, limits };
    const paths = planPathNetwork(request);
    const ms = Math.round(performance.now() - start);
    const { decks, baseline, issues, ...stats } = checkPaths(request, paths);
    rows.push({ size, form, seed, ...stats, ms });
    assert(landmarks.length >= (size === "1km" ? 2 : 4), form);
    assert.deepEqual(issues, [], form);
  }
  console.table(rows);
});

function flat(): LandmarkRequest {
  return { bounds: { min: [0, 0], max: [1000, 1000] }, band: 96, landform: "plain", cover: "forest", seed: 23,
    land: { height: () => 1 }, rivers: [], lakes: [], settlements: [],
    graph: { nodes: [{ id: "a", at: [100, 200] }, { id: "b", at: [900, 200] }],
      edges: [{ id: "net-e12", from: "a", to: "b", roadClass: "local", guide: [[500.4, 200.1]] }] } };
}

test("both stages are repeatable and leave the source network alone", () => {
  const q = flat(), before = structuredClone(q.graph);
  const landmarks = planLandmarks(q);
  assert(landmarks.length > 0);
  const plan = () => planPathNetwork({ ...q, landmarks, limits });
  const first = plan();
  assert.deepEqual(planLandmarks(q), landmarks);
  assert.deepEqual(plan(), first);
  assert.deepEqual(q.graph, before);
});

test("neither inundated land nor treeless featureless ground offers a destination", () => {
  const q = flat();
  assert.deepEqual(planLandmarks({ ...q, land: { ...q.land, floods: () => true } }), []);
  assert.deepEqual(planLandmarks({ ...q, cover: "desert" }), []);
  assert.deepEqual(planPathNetwork({ ...q, limits, landmarks: [] }), { graph: q.graph, notes: [] });
});

test("a mid-road trailhead keeps even a nearby bend and the original from-side id", () => {
  const q = flat();
  const original = line(q.graph, q.graph.edges[0]!);
  const { graph, notes } = planPathNetwork({ ...q, limits, landmarks: [{ id: "landmark-1", kind: "clearing", at: [500, 370] }] });
  assert.deepEqual(notes, []);
  const [a, b] = graph.edges;
  assert.equal(a!.from, "a");
  assert.equal(a!.id, "net-e12");
  assert.equal(b!.id, "net-e13");
  assert.equal(a!.to, b!.from);
  assert.equal(b!.to, "b");
  const joined = [...line(graph, a!), ...line(graph, b!).slice(1)];
  assert(joined.includes(original[1]!));
  assert(Math.abs(length(joined) - length(original)) < 1e-8);
  for (const p of joined) assert(sourceDistance(p, { kind: "polyline", points: original }) < 1e-8);
});

test("two woodland destinations can share a round walk", () => {
  const q = flat();
  const request: PathNetworkRequest = { ...q, landmarks: [
    { id: "landmark-1", kind: "clearing", at: [350, 390] },
    { id: "landmark-2", kind: "clearing", at: [610, 390] },
  ], limits };
  const result = checkPaths(request, planPathNetwork(request));
  assert.deepEqual(result.issues, []);
  assert.equal(result.loop, 1);
});

test("a sustained climb uses a traverse and a hairpin with separated arms", () => {
  const q = flat();
  q.land.height = (_x, z) => .42 * z;
  q.graph.nodes[0]!.at = [450, 200];
  q.graph.nodes[1]!.at = [550, 200];
  q.graph.edges[0]!.guide = [];
  const request: PathNetworkRequest = { ...q, limits,
    landmarks: [{ id: "landmark-1", kind: "viewpoint", facingDeg: 0, at: [500, 400] }] };
  const result = checkPaths(request, planPathNetwork(request));
  assert.deepEqual(result.issues, []);
  assert(result.km > .30);
});

test("a long approach reuses a nearby node and splits only the trail", () => {
  const q = flat();
  q.bounds.max[1] = 3200;
  const request: PathNetworkRequest = { ...q, limits, landmarks: [{ id: "landmark-1", kind: "clearing", at: [115, 2940] }] };
  const result = planPathNetwork(request);
  const paths = result.graph.edges.filter(e => e.roadClass === "path");
  assert.deepEqual(result.graph.edges.filter(e => e.roadClass !== "path"), q.graph.edges);
  assert.equal(paths.length, 2);
  assert.equal(paths[0]!.from, "a");
  assert.equal(paths[0]!.to, paths[1]!.from);
  assert(paths.every(e => e.guide.length <= 118));
  assert.deepEqual(checkPaths(request, result).issues, []);
});

test("an impassable river cannot be crossed even to reach a supplied site", () => {
  const q = flat();
  const result = planPathNetwork({ ...q, limits, rivers: [{ points: [[0, 350], [1000, 350]], halfWidth: 4 }],
    landmarks: [{ id: "landmark-1", kind: "clearing", at: [520, 480] }] });
  assert.equal(result.notes.length, 1);
  assert.deepEqual(result.graph, q.graph);
});
