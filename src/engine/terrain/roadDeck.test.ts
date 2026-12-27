import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { generateRoadModule } from "../procgen/road/roadModule.ts";
import type { RoadRecipeInput } from "../procgen/road/roadSection.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";
import { ROAD_MARK_ATTRIBUTE } from "./roadMarkings.ts";
import { buildRoadMeshes, type RoadMeshBuild, type RoadMeshModel } from "./roadMesh.ts";
import { ROAD_HOLLOW_ATTRIBUTE } from "./roadRelief.ts";

function model(carriageway: Partial<RoadRecipeInput["carriageway"]>): RoadMeshModel {
  const { section, parts } = generateRoadModule({
    carriageway: { lanes: 1, laneWidth: 5, centre: 0, crown: 0, material: "surface", ...carriageway },
    left: [], right: [], mirror: true, edge: { width: 0.4, embed: 0.05, lift: 0.02 },
    module: { length: 8, ringSpacing: 1 }, paintMargin: 0.5, groundMargin: 1.5,
  });
  return {
    parts: parts.map(({ mesh, uvs, groundBlend }) => ({
      attributes: { position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs }, _groundblend: { size: 1, values: groundBlend } },
      indices: Uint32Array.from(mesh.indices),
    })),
    roadModule: { section, partOf: parts.map((_, i) => i) },
  };
}
const models = new Map([
  ["track", model({ relief: { ruts: 0.95, width: 0.7, depth: 0.2, centre: 1, bumps: 0.02 }, loose: true })],
  ["paved", model({ lanes: 2, laneWidth: 2.5, markings: { centre: "dashed", edges: true, color: "#ffffff", width: 0.12, inset: 0.2, dash: 3, gap: 4.5, wear: 0 } })],
  ["side", model({ laneWidth: 4 })],
]);

const HEIGHT = 5;
/** A road along x over a valley between x = 21 and 47; `deck` false leaves it on the ground. */
function road(assetId: string, deck: boolean): ForgeLandscapeSpline {
  const xs = [-30, -10, 7, 21, 47, 61, 90];
  return {
    id: assetId, smooth: true, smoothness: 0,
    points: xs.map((x, i) => ({ id: `p${i}`, position: [x, HEIGHT, 0], width: 9, falloff: 3 })),
    segments: xs.slice(1).map((_, i) => ({
      id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, ...(deck && i === 3 ? { deck: { width: 5.8 } } : {}),
      mesh: { enabled: true, assetId, deform: true, alignToTerrain: true },
    })),
  };
}
/** Graded 4 cm low on one bank and 3 cm high and tilted on the other, with the valley's edge 1 m past each. */
const valley = (x: number, z: number): number => (x < 22 ? HEIGHT - 0.04 : x > 46 ? HEIGHT + 0.03 + 0.004 * z : HEIGHT - 6);
const build = (splines: ForgeLandscapeSpline[], heightAt: (x: number, z: number) => number): RoadMeshBuild => buildRoadMeshes({
  splines, normalAt: (): Vec3 => [0, 1, 0], ground: { spacing: 2, originX: 0, originZ: 0, heightAt },
}, models, { cellSize: 1024 });

/** The road's top at a point; null in a hole. */
function topAt({ chunks }: RoadMeshBuild, x: number, z: number): number | null {
  let top: number | null = null;
  for (const { attributes, indices } of chunks) {
    const p = attributes.position!.values;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [3 * indices[i]!, 3 * indices[i + 1]!, 3 * indices[i + 2]!];
      const area = (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!) - (p[c]! - p[a]!) * (p[b + 2]! - p[a + 2]!);
      if (Math.abs(area) < 1e-9) continue;
      const u = ((x - p[a]!) * (p[c + 2]! - p[a + 2]!) - (p[c]! - p[a]!) * (z - p[a + 2]!)) / area;
      const v = ((p[b]! - p[a]!) * (z - p[a + 2]!) - (x - p[a]!) * (p[b + 2]! - p[a + 2]!)) / area;
      if (u < -1e-5 || v < -1e-5 || u + v > 1 + 1e-5) continue;
      top = Math.max(top ?? -Infinity, p[a + 1]! + u * (p[b + 1]! - p[a + 1]!) + v * (p[c + 1]! - p[a + 1]!));
    }
  }
  return top;
}

test("a road runs over its deck in one surface that meets the approaches at the road's own height", () => {
  const built = build([road("paved", true)], valley);
  assert.deepEqual(built.problems, []);
  for (const z of [-2.3, -0.8, 0.8, 2.3]) {
    let last: number | null = null;
    for (let x = 1; x <= 67; x += 0.25) {
      const top = topAt(built, x, z);
      assert.ok(top !== null, `a hole at ${x}, ${z}`);
      if (last !== null) assert.ok(Math.abs(top - last) < 0.015, `a step of ${top - last} m at ${x}, ${z}`);
      if (x >= 21 && x <= 47) assert.ok(Math.abs(top - HEIGHT - 0.02) < 1e-3, `${top} on the deck at ${x}, ${z}`);
      last = top;
    }
    // Past the metres it eases in, the approach lies on its own ground.
    assert.ok(Math.abs(topAt(built, 19, z)! - (HEIGHT - 0.04 + 0.02)) < 1e-3);
  }
});

test("lines and metres along the road do not start again at a deck", () => {
  const attributes = (built: RoadMeshBuild) => new Map(built.chunks.flatMap(({ attributes: { position, uv, [ROAD_MARK_ATTRIBUTE]: marks } }) =>
    (marks ? Array.from({ length: position!.values.length / 3 }, (_, i) => [
      Array.from(position!.values.slice(3 * i, 3 * i + 3), (value) => value.toFixed(3)).join(),
      [...uv!.values.slice(2 * i, 2 * i + 2), ...marks.values.slice(4 * i, 4 * i + 4)].map((value) => value.toFixed(3)).join(),
    ] as const) : [])));
  const [over, plain] = [true, false].map((deck) => attributes(build([road("paved", deck)], () => HEIGHT)));
  assert.ok(over!.size > 100);
  assert.deepEqual(over, plain);
});

test("wheel tracks fade out before a deck and none is worn into it", () => {
  const built = build([road("track", true)], valley);
  let [worn, checked] = [0, 0];
  for (const { attributes } of built.chunks) {
    const p = attributes.position!.values, hollow = attributes[ROAD_HOLLOW_ATTRIBUTE]!.values;
    for (let i = 0; i < hollow.length; i++) {
      const x = p[3 * i]!;
      if (x < 17 && x > 0) worn = Math.max(worn, hollow[i]!);
      if (x < 21 || x > 47 || attributes._groundblend!.values[i]! > 0) continue;
      assert.equal(hollow[i], 0);
      assert.ok(Math.abs(p[3 * i + 1]! - HEIGHT - 0.02) < 1e-3);
      checked++;
    }
  }
  assert.ok(worn > 0.9 && checked > 20);
});

test("a side road finds no mouth on a deck and says so; beside it, it does", () => {
  const side = (x: number): ForgeLandscapeSpline => ({
    ...road("side", false), points: [4.5, 20, 40].map((z, i) => ({ id: `p${i}`, position: [x, HEIGHT, z], width: 7, falloff: 3 })),
    segments: road("side", false).segments.slice(0, 2),
  });
  assert.deepEqual(build([road("paved", true), side(34)], valley).problems, ["side: no room for its mouth on paved"]);
  const beside = build([road("paved", true), side(5)], valley);
  assert.deepEqual([beside.problems, beside.mouths.length], [[], 1]);
});
