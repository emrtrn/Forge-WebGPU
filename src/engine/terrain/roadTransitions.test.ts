import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { generateRoadModule } from "../procgen/road/roadModule.ts";
import type { RoadRecipeInput } from "../procgen/road/roadSection.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";
import { coverThreshold, COVER_RANGE, ROAD_COVER_ATTRIBUTE, splitByCover } from "./roadCover.ts";
import { buildRoadMeshes, type RoadMeshBuild, type RoadMeshModel } from "./roadMesh.ts";

function model(laneWidth: number, material: string, loose = false, kerb = false): RoadMeshModel {
  const recipe: RoadRecipeInput = {
    carriageway: { lanes: 1, laneWidth, centre: 0, crown: 0.02, material, ...(loose ? { loose } : {}) },
    left: kerb ? [{ kind: "kerb", width: 0.15, height: 0.1, material: "kerb" }] : [], right: [], mirror: true,
    edge: { width: 0.4, embed: 0.05, lift: 0.02 }, module: { length: 8, ringSpacing: 1 }, paintMargin: 0.5, groundMargin: 1.5,
  };
  const { section, parts } = generateRoadModule(recipe);
  return {
    parts: parts.map(({ mesh, uvs, groundBlend }) => ({
      attributes: { position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs }, _groundblend: { size: 1, values: groundBlend } },
      indices: Uint32Array.from(mesh.indices),
    })),
    roadModule: { section, partOf: section.materials.map((_, i) => i) },
  };
}
const models = new Map([
  ["asphalt", model(5.8, "asphalt")], ["gravel", model(4.4, "gravel", true)], ["gravelMain", model(5.8, "gravel", true)],
  ["cobble", model(4.4, "cobble", false, true)], ["asphaltSide", model(4.4, "asphalt")],
]);
type Point = readonly [number, number];
const road = (id: string, assetId: string, [ax, az]: Point, [bx, bz]: Point): ForgeLandscapeSpline => ({
  id, smooth: true, smoothness: 0,
  points: Array.from({ length: 7 }, (_, i) => ({ id: `p${i}`, position: [ax + (bx - ax) * i / 6, 0, az + (bz - az) * i / 6], width: 9, falloff: 3 })),
  segments: Array.from({ length: 6 }, (_, i) => ({ id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, mesh: { enabled: true, assetId, deform: true } })),
});
const build = (splines: ForgeLandscapeSpline[]): RoadMeshBuild =>
  buildRoadMeshes({ splines, normalAt: (): Vec3 => [0, 1, 0] }, models, { cellSize: 1024 });
const mouth = (main: string, side: string): RoadMeshBuild => build([road("main", main, [-48, 0], [48, 0]), road("side", side, [0, 4.5], [0, 48])]);

/** Cover vertices of a build: where, the share, the covering surface's own UV. */
function coverOf({ chunks }: RoadMeshBuild): { assetId: string; over: string; x: number; z: number; share: number; uv: Point }[] {
  return chunks.flatMap(({ assetId, over, attributes }) => {
    if (!over) return [];
    const p = attributes.position!.values, cover = attributes[ROAD_COVER_ATTRIBUTE]!.values;
    return Array.from({ length: p.length / 3 }, (_, i) => ({
      assetId, over: over.assetId, x: p[3 * i]!, z: p[3 * i + 2]!, share: cover[3 * i]!, uv: [cover[3 * i + 1]!, cover[3 * i + 2]!] as const,
    }));
  });
}

test("a loose side road runs out over the mouth and is gone before the main road", () => {
  for (const reversed of [false, true]) {
    const built = build([road("main", "asphalt", [-48, 0], [48, 0]), reversed ? road("side", "gravel", [0, 48], [0, 4.5]) : road("side", "gravel", [0, 4.5], [0, 48])]);
    const cover = coverOf(built);
    assert.ok(cover.length > 0 && cover.every(({ assetId, over }) => assetId === "asphalt" && over === "gravel"));
    const port = Math.max(...cover.map(({ z }) => z));
    for (const { z, share } of cover) {
      if (z > port - 1e-3) assert.ok(share > 0.999, `${share} at the port`);
      if (z < 2.95) assert.equal(share, 0, `at the main road, z ${z}`);
    }
    // The gravel's own metres run on over the mouth: along the road with z, across it with x.
    const at = (z: number) => cover.filter((one) => Math.abs(one.z - z) < 0.3 && Math.abs(one.x) < 2);
    for (const { x, z, uv } of at(port - 1)) {
      assert.ok(Math.abs(Math.abs(uv[0]) - Math.abs(x)) < 1e-3);
      assert.ok(Math.abs(uv[1] - (reversed ? 48 - z : z - 4.5)) < 0.05, `${uv[1]} at ${z}`);
    }
  }
});

test("a loose main road carries its stones onto the hard side road's first metres", () => {
  const built = mouth("gravelMain", "asphaltSide");
  const cover = coverOf(built);
  assert.ok(cover.length > 0 && cover.every(({ assetId, over }) => assetId === "asphaltSide" && over === "gravelMain"));
  const zs = cover.map(({ z }) => z), port = Math.min(...zs);
  assert.ok(port > 6 && Math.max(...zs) - port > 3 && Math.max(...zs) - port < 4);
  for (const { z, share } of cover) assert.ok(Math.abs(share - (1 - (z - port) / (Math.max(...zs) - port))) < 1e-3);
});

test("two hard surfaces are parted by one row of stones, one kind by nothing", () => {
  const stones = mouth("asphalt", "cobble").chunks.filter(({ assetId, part }) => assetId === "cobble" && part === models.get("cobble")!.roadModule!.section.materials.indexOf("kerb"));
  const across = stones.flatMap(({ attributes }) => {
    const p = attributes.position!.values;
    return Array.from({ length: p.length / 3 }, (_, i) => [p[3 * i]!, p[3 * i + 2]!] as const).filter(([x, z]) => Math.abs(x) < 1.5 && z < 40);
  }).map(([, z]) => z);
  assert.ok(across.length > 0 && Math.abs(Math.max(...across) - Math.min(...across) - 0.2) < 1e-3);
  assert.equal(coverOf(mouth("asphalt", "cobble")).length, 0);
  assert.deepEqual(mouth("asphalt", "asphaltSide").chunks.filter(({ over }) => over), []);
});

test("a change of section strews the loose road over the wider hard one", () => {
  const built = build([road("wide", "asphalt", [-48, 0], [0, 0]), road("narrow", "gravel", [0, 0], [48, 0])]);
  const cover = coverOf(built);
  assert.deepEqual(built.problems, []);
  const byX = [...cover].sort((a, b) => a.x - b.x);
  assert.equal(byX[0]!.share, 0);
  assert.ok(byX.at(-1)!.share > 0.999);
});

test("the collider changes surface where the stones show", () => {
  for (let i = 0; i < 50; i++) {
    const threshold = coverThreshold(i * 1.7, i * -0.9);
    assert.ok(threshold > COVER_RANGE[0] - 1e-9 && threshold < COVER_RANGE[1] + 1e-9);
  }
  const positions = [0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1];
  const split = splitByCover(positions, [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0], [0, 2, 1]);
  assert.deepEqual([split.under.length, split.over.length], [0, 3]);
  assert.deepEqual(splitByCover(positions, new Array(12).fill(0), [0, 2, 1]).over.length, 0);
});
