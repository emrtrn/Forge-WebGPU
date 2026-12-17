import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { generateRoadModule } from "../procgen/road/roadModule.ts";
import type { RoadRelief } from "../procgen/road/roadSection.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";
import { buildRoadMeshes, type RoadMeshModel } from "./roadMesh.ts";
import { ROAD_HOLLOW_ATTRIBUTE, reliefFade, roadReliefAt } from "./roadRelief.ts";

const relief: RoadRelief = { ruts: 0.95, width: 0.7, depth: 0.2, centre: 1, bumps: 0.02 };
const half = 2.3;

test("world relief lifts the ridges around the rut floors and vanishes at the edges", () => {
  const heights = new Set<number>();
  for (let i = 0; i < 64; i++) {
    const x = i * 0.91 - 40, z = 22 - i * 1.67;
    const sample = (u: number) => roadReliefAt(relief, half, u, x, z);
    const centre = sample(0);
    assert.equal(centre.hollow, 0);
    heights.add(centre.height);
    for (const side of [-1, 1]) {
      const floor = sample(side * relief.ruts);
      assert.equal(floor.hollow, 1);
      assert.ok(centre.height - floor.height >= relief.depth * 0.5);
      assert.ok(sample(side * 1.85).height - floor.height >= relief.depth * 0.5);
      assert.deepEqual(sample(side * half), { height: 0, hollow: 0 });
    }
    for (let j = -20; j <= 20; j++) {
      const u = half * j / 20;
      const value = sample(u);
      assert.ok(value.height >= 0 && value.hollow >= 0 && value.hollow <= 1);
      assert.deepEqual(sample(u), value);
    }
  }
  assert.ok(heights.size > 1);
});

test("run relief fades at both ends, including runs too short for full relief", () => {
  assert.deepEqual([4, 5, 6.5, 8, 12, 13.5, 15, 16].map(distance => reliefFade(distance, 5, 15)), [0, 0, 0.5, 1, 1, 0.5, 0, 0]);
  assert.deepEqual([5, 6.5, 8].map(distance => reliefFade(distance, 5, 8)), [0, 0.5, 0]);
});

function model(laneWidth: number, material: string, profile?: RoadRelief): RoadMeshModel {
  const { section, parts } = generateRoadModule({
    carriageway: { lanes: 1, laneWidth, centre: 0, crown: 0, material, ...(profile ? { relief: profile, loose: true } : {}) },
    left: [], right: [], mirror: true, edge: { width: 0.4, embed: 0.05, lift: 0.02 },
    module: { length: 8, ringSpacing: 1 }, paintMargin: 0.5, groundMargin: 1.5,
  });
  return {
    parts: parts.map(({ mesh, uvs, groundBlend }) => ({
      attributes: { position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs }, _groundblend: { size: 1, values: groundBlend } },
      indices: mesh.indices,
    })),
    roadModule: { section, partOf: parts.map(({ material }) => material) },
  };
}

function road(assetId: string, a: Vec3, b: Vec3, alignToTerrain = true): ForgeLandscapeSpline {
  return {
    id: assetId, smooth: true, smoothness: 0,
    points: Array.from({ length: 7 }, (_, i) => ({
      id: `p${i}`, position: [a[0] + (b[0] - a[0]) * i / 6, 0, a[2] + (b[2] - a[2]) * i / 6], width: 9, falloff: 3,
    })),
    segments: Array.from({ length: 6 }, (_, i) => ({
      id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`, mesh: { enabled: true, assetId, deform: true, alignToTerrain },
    })),
  };
}

const models = new Map([["main", model(5.8, "asphalt")], ["side", model(2 * half, "mud", relief)]]);
const build = (splines: ForgeLandscapeSpline[]) => buildRoadMeshes({
  splines, normalAt: () => [0, 1, 0], ground: { spacing: 2, originX: 0, originZ: 0, heightAt: () => 0 },
}, models, { cellSize: 16 });

test("a fitted relief road keeps its port flush and its ruts in the mesh", () => {
  const built = build([road("main", [-48, 0, 0], [48, 0, 0]), road("side", [0, 0, 4.5], [0, 0, 48])]);
  assert.deepEqual(built.problems, []);
  assert.equal(built.mouths.length, 1);
  type TopVertex = readonly [x: number, y: number, z: number, hollow: number];
  const tops: Record<"side" | "main", TopVertex[]> = { side: [], main: [] };
  for (const { assetId, indices, attributes } of built.chunks) {
    const side = assetId === "side";
    const hollow = attributes[ROAD_HOLLOW_ATTRIBUTE];
    const p = attributes.position!.values;
    if (side) {
      assert.equal(hollow?.size, 1);
      assert.equal(hollow?.values.length, p.length / 3);
    } else assert.equal(hollow, undefined);
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
      const blend = attributes._groundblend!.values[i / 3]!;
      const cavity = hollow?.values[i / 3] ?? 0;
      if (blend > 0) assert.equal(cavity, 0);
      if (Math.abs(x) <= half - 0.1 && blend === 0) tops[side ? "side" : "main"].push([x, y, z, cavity]);
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]! * 3, b = indices[i + 1]! * 3, c = indices[i + 2]! * 3;
      const up = (p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!);
      assert.ok(up >= -1e-7, `${assetId} triangle faces down (${up})`);
    }
  }
  const port = Math.min(...tops.side.map(([, , z]) => z));
  const atPort = (vertices: TopVertex[]) => vertices.filter(([, , z]) => Math.abs(z - port) < 1e-4);
  const mainPort = atPort(tops.main), sidePort = atPort(tops.side);
  assert.ok(port > 4.5 && mainPort.length > 1 && sidePort.length > 1);
  for (const [, y, , hollow] of [...mainPort, ...sidePort]) {
    assert.ok(Math.abs(y - mainPort[0]![1]) < 1e-4);
    assert.equal(hollow, 0);
  }
  const row = tops.side.filter(([, , z]) => Math.abs(z - 24) < 1e-4);
  const floor = row.filter(([, , , hollow]) => hollow > 0.99);
  const ridges = row.filter(([x, , , hollow]) => (Math.abs(x) < 0.05 || (Math.abs(x) > 1.8 && Math.abs(x) < 1.91)) && hollow === 0);
  assert.ok(floor.length > 1 && ridges.length > 1);
  const rise = Math.min(...ridges.map(([, y]) => y)) - Math.max(...floor.map(([, y]) => y));
  assert.ok(rise > relief.depth * 0.5 && rise < relief.depth + relief.bumps, `rise over the floor: ${rise}`);
});

test("a bridge of the relief asset keeps its original profile and zero hollow", () => {
  const built = build([road("side", [0, 0, 0], [0, 0, 48], false)]);
  assert.deepEqual(built.problems, []);
  assert.ok(built.chunks.length > 0);
  let checked = 0;
  for (const { attributes } of built.chunks) {
    assert.ok(attributes[ROAD_HOLLOW_ATTRIBUTE]!.values.every(value => value === 0));
    const p = attributes.position!.values;
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i]!) < half - 0.1 && p[i + 2]! > 8 && p[i + 2]! < 40) {
        assert.ok(Math.abs(p[i + 1]! - 0.02) < 1e-6);
        checked++;
      }
    }
  }
  assert.ok(checked > 0);
});
