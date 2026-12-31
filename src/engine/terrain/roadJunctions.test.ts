import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { generateRoadModule } from "../procgen/road/roadModule.ts";
import type { RoadRecipeInput } from "../procgen/road/roadSection.ts";
import type { ForgeLandscapeSpline } from "./landscape.ts";
import { ROAD_MARK_ATTRIBUTE } from "./roadMarkings.ts";
import { createRoadTops } from "./roadTops.ts";
import { snowTrackReader, wornSnowTracks } from "../environment/snowTraffic.ts";
import { bakeLaneStrips, sampleLaneStrip, sampleSnowTracks, TRACK_ZERO } from "../environment/snowTrackMap.ts";
import { bakeSnowTrackTile, trackWorkspace } from "../environment/snowTrackTile.ts";
import { snowTurns } from "./snowTurns.ts";
import { distance, dot, unit } from "./roadPath.ts";
import { validateLandscapeSplines } from "./landscapeSplineValidation.ts";
import { emptySnowUse, snowUseProfile, SnowUseProfiles, wheelLines } from "./snowUse.ts";
import { buildRoadMeshes, type RoadMeshBuild, type RoadMeshModel } from "./roadMesh.ts";

function model(laneWidth: number, kerb = false, gutter = false, sidewalk = false, lanes = 1, centre = 0): RoadMeshModel {
  const recipe: RoadRecipeInput = {
    carriageway: { lanes, laneWidth, centre, crown: 0.02, material: "surface" },
    left: [
      ...(gutter ? [{ kind: "gutter" as const, width: 0.3, height: 0, material: "kerb" }] : []),
      ...(kerb ? [{ kind: "kerb" as const, width: 0.15, height: 0.1, material: "kerb" }] : []),
      ...(sidewalk ? [{ kind: "sidewalk" as const, width: 1.8, height: 0.1, material: "slabs" }] : []),
    ], right: [], mirror: true,
    edge: { width: 0.4, embed: 0.05, lift: 0.02 }, module: { length: 8, ringSpacing: 1 }, paintMargin: 0.5, groundMargin: 1.5,
  };
  const { section, parts } = generateRoadModule(recipe);
  return {
    parts: parts.map(({ mesh, uvs, groundBlend }) => ({
      attributes: {
        position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs }, _groundblend: { size: 1, values: groundBlend },
      },
      indices: Uint32Array.from(mesh.indices),
    })),
    roadModule: { section, partOf: section.materials.map((_, i) => i) },
  };
}
const models = new Map([["main", model(5.8)], ["side", model(4.4)], ["street", model(5, true)], ["town", model(5.8, true, true)], ["walk", model(5, true, true, true)]]);

type Point = readonly [number, number];
const ray = (degrees: number, from: number, to: number): Point[] => {
  const [x, z] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)];
  return Array.from({ length: 7 }, (_, i) => [x * (from + (to - from) * i / 6), z * (from + (to - from) * i / 6)]);
};
const spline = (id: string, assetId: string, points: readonly Point[], bridged = -1): ForgeLandscapeSpline => ({
  id, smooth: true, smoothness: 0,
  points: points.map(([x, z], i) => ({ id: `p${i}`, position: [x, 0, z], width: 9, falloff: 3 })),
  segments: points.slice(1).map((_, i) => ({
    id: `s${i}`, startPointId: `p${i}`, endPointId: `p${i + 1}`,
    ...(i === bridged ? {} : { mesh: { enabled: true, assetId, deform: true } }),
  })),
});
/** Two roads of one kind that meet at the origin, the second turned by `bend`. */
const mainRoad = (bend = 0): ForgeLandscapeSpline[] => [spline("west", "main", ray(180, 0, 48)), spline("east", "main", ray(bend, 0, 48))];
const build = (splines: ForgeLandscapeSpline[]): RoadMeshBuild =>
  buildRoadMeshes({ splines, normalAt: (): Vec3 => [0, 1, 0] }, models, { cellSize: 1024 });

function snowRoads(kind: "street" | "crossing" | "bend" | "farm") {
  const bay = kind === "street";
  const street = model(bay ? 5.6 : 3.3, bay, false, bay, 2);
  const through = bay ? { ...street, roadModule: { ...street.roadModule!, section: { ...street.roadModule!.section,
    markings: { centre: "dashed", edges: true, color: "#fff", width: .12, inset: 2.2, dash: 4, gap: 8, wear: 0 } as const } } } : street;
  const branch = kind === "farm" ? model(2.6, false, false, false, 1, 1) : bay ? model(3.2, true, false, true, 2) : street;
  const local = new Map([["main", through], ["side", branch]]);
  const main = Array.from({ length: 17 }, (_, i): Point => {
    const x = (i - 8) * 8;
    return [x, kind === "bend" ? -x * x / 145 : 0];
  });
  const splines = [spline("through", "main", main), spline("side", "side", ray(kind === "bend" ? 55 : 90, bay ? 7 : 5.5, 60))];
  if (kind === "crossing") splines.push(spline("opposite", "side", [[2.35, -60], [2.35, -5.5]]));
  for (const road of splines) for (const segment of road.segments) segment.mesh!.alignToTerrain = true;
  const built = buildRoadMeshes({ splines, normalAt: () => [0, 1, 0],
    ground: { spacing: 2, originX: 0, originZ: 0, heightAt: () => 0 } }, local, { cellSize: 8 });
  assert.deepEqual(built.problems, []);
  const profiles = new SnowUseProfiles();
  const chunks = built.chunks.map(({ assetId, attributes: a, indices }) => ({
    indices, positions: a.position!.values, blend: a._groundblend!.values, uv: a.uv!.values, use: a.roaduse!.values,
    profile: profiles.add(snowUseProfile(local.get(assetId)!.roadModule!.section)),
  }));
  return { chunks, mouths: structuredClone(built.mouths), tops: createRoadTops(chunks, [0, 0, 0], profiles.entries, built.mouths) };
}

test("snow turns reach both lanes, tangent to the actual mesh wheel lines, without tight bends", () => {
  for (const kind of ["street", "bend", "farm", "crossing"] as const) {
    const { mouths, tops } = snowRoads(kind);
    const turns = mouths.flatMap(m => snowTurns(m, mouths));
    for (const movement of ["near", "far", "straight"] as const) {
      const paths = turns.filter(t => t.movement === movement);
      const count = movement === "straight" ? (kind === "crossing" ? 2 : 0) : mouths.length * 2;
      assert.equal(paths.filter(t => !t.light).length, count, kind + " " + movement);
      assert.ok(paths.length >= count * 4 && paths.length <= count * 6, kind + " " + movement);
    }
    for (const { points, start, end } of turns) {
      for (let i = 1; i < points.length - 1; i++) {
        const a = points[i - 1]!, b = points[i]!, c = points[i + 1]!;
        const twiceArea = Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
        const radius = distance(a, b) * distance(a, c) * distance(b, c) / (2 * twiceArea);
        assert.ok(radius >= 4.5, kind + " radius " + radius);
      }
      for (const [frame, i] of [[start, 0], [end, points.length - 2]] as const) {
        const a = points[i]!, b = points[i + 1]!, dir = unit([b[0] - a[0], b[1] - a[1]]);
        assert.ok(dot(dir, frame.tangent) >= Math.cos(5 * Math.PI / 180));
        const p = frame === start ? a : b;
        for (const sign of [-1, 1]) {
          const hit = { ...emptySnowUse(), strip: false };
          const x = p[0] + sign * frame.gauge * dir[1], z = p[1] - sign * frame.gauge * dir[0];
          assert.notEqual(tops.topAt(x, z, hit), null);
          const profile = tops.profiles[hit.profile]!;
          const lines = Array.from({ length: profile.lanes }, (_, lane) => wheelLines(profile, lane)).flat();
          assert.ok(hit.framed && lines.some(line => Math.abs(hit.across - line) <= .05), kind + " " + hit.across);
          const next = { ...emptySnowUse(), strip: false };
          tops.topAt(x + dir[0] * .25, z + dir[1] * .25, next);
          assert.ok(Math.abs(next.across - hit.across) < .25 * Math.sin(5 * Math.PI / 180), kind + " tangent");
        }
      }
    }
  }
});

test("baked layers repeat, agree across borders and overlaps, and leave the kerbs clear", () => {
  const strips = bakeLaneStrips(), work = trackWorkspace();
  assert.deepEqual(bakeLaneStrips(), strips);
  const fresh = () => ({ rut: 0, light: 0, grain: .5, side: 0 });
  for (const kind of ["crossing", "street", "farm"] as const) {
    const { mouths, chunks, tops } = snowRoads(kind);
    const bake = (m: typeof mouths[number]) => bakeSnowTrackTile(m, mouths, chunks, tops.profiles, strips, work);
    const tiles = mouths.map(bake), tile = tiles[0]!, map = { strips, tiles };
    assert.deepEqual(bake(mouths[0]!).data, tile.data);
    if (tiles[1]) {
      const skip = Math.round(16 * (tiles[1].x - tile.x)) * 4;
      for (let j = 0; j < 512; j++) {
        const row = j * 2048;
        assert.deepEqual(tile.data.subarray(row + skip, row + 2048), tiles[1].data.subarray(row, row + 2048 - skip));
      }
    }
    const use = { ...emptySnowUse(), strip: false };
    const at = (x: number, z: number) => {
      assert.notEqual(tops.topAt(x, z, use), null);
      const p = tops.profiles[use.profile]!;
      return sampleSnowTracks(map, use, p, x, z, fresh());
    };
    const profile = tops.profiles[1]!;
    if (kind === "farm") {
      const [x, z] = mouths[0]!.approach.frames[0]!.point;
      const depth = (offset: number) => {
        const tracks = at(x + .9, z + offset);
        return wornSnowTracks(.3, use, tops.profiles[use.profile], tracks, { amount: 1, fresh: 0, thaw: 0 },
          { depth: 0, pressed: 0, wet: 0, slush: 0, bare: 0 }).depth;
      };
      assert.ok(Math.abs(depth(-.025) - depth(.025)) < .02, "traffic step at the farm port");
    }
    for (let lane = 0; lane < 2; lane++) for (const line of wheelLines(profile, lane)) {
      for (let x = -16; x < 16; x += .052) assert.ok(at(x, -line).rut >= .6, kind + " rut " + x + " " + line);
      const left = sampleLaneStrip(strips, 1, profile, line, -1e-6, fresh());
      const right = sampleLaneStrip(strips, 1, profile, line, 1e-6, fresh());
      for (const key of Object.keys(left) as (keyof typeof left)[]) assert.ok(Math.abs(left[key] - right[key]) < .001);
      assert.deepEqual(sampleLaneStrip(strips, 1, profile, line, -1, fresh()), sampleLaneStrip(strips, 1, profile, line, 63, fresh()));
    }
    for (let z = -3; z <= 3; z += .037) {
      const border = at(-15.96, z), lane = sampleLaneStrip(strips, use.profile, profile, use.across, use.along, fresh());
      for (const key of Object.keys(lane) as (keyof typeof lane)[]) assert.ok(Math.abs(border[key] - lane[key]) <= .02);
    }
    if (kind === "street") {
      // Two distinct tyres per turn across the whole bay, wherever their turn-in falls.
      for (let z = 3.5; z <= 5.6; z += .15) for (const sign of [-1, 1]) {
        const ruts: number[] = [];
        for (let x = .5; x < 6.5; x += .075) {
          if (at(sign * x, z).rut * use.churn > .65) ruts.push(x);
        }
        assert.ok(ruts.at(-1)! - ruts[0]! > 1.25, "gap at " + z);
      }
      for (const [x, z] of [[0, -6], [7, 5], [4, 12], [3.3, 12], [0, -7.8]] as const) {
        const tracks = at(x, z);
        const j = (Math.floor(z * 16 + 256) * 512 + Math.floor(x * 16 + 256)) * 4;
        assert.equal(tile.data[j], TRACK_ZERO);
        assert.equal(tile.data[j + 1], 0);
        const section = tops.profiles[use.profile]!, walk = section.walks[use.across < 0 ? 0 : 1];
        const snow = wornSnowTracks(.3, use, section, tracks, { amount: 1, fresh: 0, thaw: 0 }, { depth: 0, pressed: 0, wet: 0, slush: 0, bare: 0 });
        assert.equal(snow.wet, 0);
        if (walk && use.framed && Math.abs(use.across) > walk[0] && Math.abs(use.across) < walk[1]) {
          assert.ok(snow.depth < .3 && snow.slush > 0, x + " " + z);
        } else if (x === 3.3) assert.ok(snow.depth > .4); // The kerb carries a bank, not a tyre line.
        else assert.equal(snow.depth, .3, x + " " + z);
      }
    }
  }
});

/** A build's surface triangles by 4 m cell, the embedded edges aside: x and z of the three corners. */
const surfaces = new WeakMap<RoadMeshBuild, Map<string, number[][]>>();
function surfaceCells(built: RoadMeshBuild): Map<string, number[][]> {
  const known = surfaces.get(built);
  if (known) return known;
  const cells = new Map<string, number[][]>();
  for (const { attributes, indices } of built.chunks) {
    const p = attributes.position!.values, blend = attributes._groundblend!.values;
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
      if (corners.some((corner) => blend[corner]! > 0)) continue;
      const triangle = corners.flatMap((corner) => [p[3 * corner]!, p[3 * corner + 2]!]);
      const [xs, zs] = [0, 1].map((axis) => [0, 2, 4].map((k) => triangle[k + axis]! / 4)) as [number[], number[]];
      for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) for (let z = Math.floor(Math.min(...zs)); z <= Math.max(...zs); z++) {
        const key = `${x}_${z}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key)!.push(triangle);
      }
    }
  }
  surfaces.set(built, cells);
  return cells;
}

/** How many surface triangles lie over a point; a point on a shared edge is in neither. */
function covers(built: RoadMeshBuild, [x, z]: Point): number {
  return (surfaceCells(built).get(`${Math.floor(x / 4)}_${Math.floor(z / 4)}`) ?? []).filter((triangle) => {
    const turns = [0, 2, 4].map((a) => {
      const b = (a + 2) % 6;
      return (triangle[b]! - triangle[a]!) * (z - triangle[a + 1]!) - (triangle[b + 1]! - triangle[a + 1]!) * (x - triangle[a]!);
    });
    return turns.every((turn) => turn < -1e-6) || turns.every((turn) => turn > 1e-6);
  }).length;
}

/** Triangles of more than 10 cm² that face down. */
function downward({ chunks }: RoadMeshBuild): number {
  let count = 0;
  for (const { attributes, indices } of chunks) {
    const p = attributes.position!.values;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3] as const;
      if ((p[b + 2]! - p[a + 2]!) * (p[c]! - p[a]!) - (p[b]! - p[a]!) * (p[c + 2]! - p[a + 2]!) < -2e-3) count++;
    }
  }
  return count;
}

test("a side road meets the main road at any angle without a fold, a gap or a surface drawn twice", () => {
  for (const asset of ["side", "street"]) for (const bend of [0, 20, -20]) for (const angle of [30, 45, 60, 90, 120, 150]) {
    if (angle - bend < 30) continue; // sharper than World Builder plans
    const label = `${asset} at ${angle}°, main road turned ${bend}°`;
    const start = 4.5 / Math.max(0.5, Math.sin(Math.min(90, angle - bend, 180 - angle) * Math.PI / 180)); // as junctions.ts trims it
    const built = build([...mainRoad(bend), spline("branch", asset, ray(angle, start, 48))]);
    assert.deepEqual(built.problems, [], label);
    assert.equal(built.mouths.length, 1, label);
    assert.equal(downward(built), 0, label);
    for (let x = -14; x <= 14; x += 0.737) for (let z = -5; z <= 14; z += 0.737) assert.ok(covers(built, [x, z]) <= 1, `${label}: twice at ${x}, ${z}`);
    const [dx, dz] = ray(angle, 0, 1).at(-1)!;
    // On shared edges a point lies in no triangle, so a gap is three uncovered points in a row.
    let bare = 0;
    for (let along = 0; along < 30; along += 0.117) {
      bare = covers(built, [dx * along - dz * 0.31, dz * along + dx * 0.31]) ? 0 : bare + 1;
      assert.ok(bare < 3, `${label}: bare ${along} m from the node`);
    }
  }
});

test("automatic, unused and busy farm segments share a chunk without sharing traffic", () => {
  const farm = model(2.5, false, false, false, 1, 1);
  const road = spline("path", "farm", [[4, 4], [4, 20], [4, 36], [4, 52]]);
  for (const segment of road.segments) segment.mesh!.alignToTerrain = true;
  road.segments[1]!.mesh!.traffic = "none";
  road.segments[2]!.mesh!.traffic = "high";
  const splines = validateLandscapeSplines([road]) as unknown as ForgeLandscapeSpline[];
  const built = buildRoadMeshes({ splines, normalAt: () => [0, 1, 0],
    ground: { spacing: 2, originX: 0, originZ: 0, heightAt: () => 0 } }, new Map([["farm", farm]]), { cellSize: 128 });
  assert.deepEqual(built.problems, []);
  const profiles = new SnowUseProfiles();
  const profile = profiles.add(snowUseProfile(farm.roadModule!.section));
  const tops = createRoadTops(built.chunks.map(({ attributes: a, indices }) => ({
    indices, positions: a.position!.values, blend: a._groundblend!.values, uv: a.uv!.values, use: a.roaduse!.values, profile,
  })), [0, 0, 0], profiles.entries);
  const read = snowTrackReader(), map = { strips: bakeLaneStrips(), tiles: [] };
  const depths = [12, 28, 44].map(z => {
    const hit = { ...emptySnowUse(), strip: false };
    assert.notEqual(tops.topAt(4.875, z, hit), null);
    return read(map, .3, hit, tops.profiles[hit.profile], 4.875, z, { amount: 1, fresh: 0, thaw: 0 });
  });
  assert.equal(depths[1], .3);
  assert.ok(depths[2]! < .06 && depths[0]! > depths[2]! && depths[0]! < .3);
});

test("snow follows both lanes and walks through ground fitting, with a separate paved mouth and framed corner", () => {
  const street = model(3, true, false, true, 2);
  const splines = [spline("main", "street", [[-60, 0], [60, 0]]), spline("side", "street", [[0, 4.5], [0, 60]])];
  for (const road of splines) for (const segment of road.segments) segment.mesh!.alignToTerrain = true;
  const built = buildRoadMeshes({ splines, normalAt: () => [0, 1, 0],
    ground: { spacing: 2, originX: 0, originZ: 0, heightAt: () => 0 } }, new Map([["street", street]]), { cellSize: 32 });
  assert.deepEqual(built.problems, []);
  assert.equal(built.mouths.length, 1);
  const profiles = new SnowUseProfiles();
  const profile = profiles.add(snowUseProfile(street.roadModule!.section));
  const chunks = built.chunks.map(({ attributes: a, indices }) => ({
    indices, positions: a.position!.values, blend: a._groundblend!.values, uv: a.uv!.values, use: a.roaduse!.values, profile,
  }));
  const tops = createRoadTops(chunks, [100, 10, 50], profiles.entries);
  const original = createRoadTops(chunks.map(({ positions, indices, blend }) => ({ positions, indices, blend })), [100, 10, 50]);
  function at(x: number, z: number) {
    const hit = { ...emptySnowUse(), strip: false };
    const y = tops.topAt(100 + x, 50 + z, hit);
    assert.notEqual(y, null);
    assert.equal(tops.topAt(100 + x, 50 + z), original.topAt(100 + x, 50 + z));
    assert.equal(y, original.topAt(100 + x, 50 + z));
    assert.equal(hit.profile, profile);
    return hit;
  }
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-5, a + " vs " + b);
  for (const z of [-4, -1.5, 1.5, 4]) {
    const hit = at(-10, z);
    near(hit.across, -z);
    near(hit.along, 50);
    near(hit.traffic, .9);
    const [inner, outer] = tops.profiles[profile]!.walks[z > 0 ? 0 : 1]!;
    assert.equal(Math.abs(hit.across) >= inner && Math.abs(hit.across) <= outer, Math.abs(z) === 4);
  }
  const strip = at(-10, 5.15);
  assert.ok(strip.strip && strip.framed);
  near(strip.across, -5.15);
  near(strip.traffic, .9);
  const edge = tops.edgeAt(90, 55.5, 1)!;
  near(edge.across!, -4.95);
  near(edge.along!, 50);
  near(edge.traffic!, .9);
  const mouth = at(.1, 4), corner = at(5, 5);
  assert.equal(mouth.framed, false);
  near(mouth.across, -4);
  near(mouth.along, 60.1);
  assert.ok(corner.framed && corner.across < -3.15 && corner.across > -4.95);
  const main = at(4, 0), side = at(.1, 8);
  assert.ok(main.framed && side.framed);
  near(main.along, 64);
  near(side.along, 3.5);
  near(side.across, .1);
});

test("the mouth is the main road's surface and the side road starts behind it", () => {
  const built = build([...mainRoad(), spline("branch", "side", ray(90, 4.5, 48))]);
  const zs = (assetId: string): number[] => built.chunks.filter((chunk) => chunk.assetId === assetId)
    .flatMap(({ attributes }) => Array.from(attributes.position!.values).filter((_, i) => i % 3 === 2));
  const port = Math.min(...zs("side"));
  assert.ok(port > 6 && port < 9, `port at ${port}`);
  assert.ok(Math.abs(Math.max(...zs("main")) - port) < 1e-4);
});

test("only a road's own surface has a frame for lines and a worn edge, open where a side road comes in", () => {
  const look = { markings: { centre: "dashed", edges: true, color: "#fff", width: 0.12, inset: 0.25, dash: 4, gap: 8, wear: 0 } } as const;
  const lined = new Map(models);
  const main = models.get("main")!;
  lined.set("main", { ...main, roadModule: { ...main.roadModule!, section: { ...main.roadModule!.section, ...look } } });
  const { chunks } = buildRoadMeshes({ splines: [...mainRoad(), spline("branch", "side", ray(90, 4.5, 48))], normalAt: (): Vec3 => [0, 1, 0] }, lined, { cellSize: 1024 });
  const frames = { beside: new Set<number>(), mouth: new Set<number>(), far: new Set<number>() };
  for (const { attributes } of chunks) {
    const marks = attributes[ROAD_MARK_ATTRIBUTE]?.values, p = attributes.position!.values;
    for (let i = 0; marks && i < marks.length / 4; i++) {
      const [x, z, frame] = [Math.abs(p[3 * i]!), p[3 * i + 2]!, marks[4 * i + 3]!];
      if (z > 3.4) frames.mouth.add(frame); // past the edge strip
      else if (x < 1 && frame) frames.beside.add(frame);
      else if (x > 30 && x < 40) frames.far.add(frame); // before the rounded end
    }
  }
  assert.deepEqual([...frames.mouth], [0]);
  assert.deepEqual([...frames.far], [1]);
  assert.equal(frames.beside.size, 1);
  assert.ok([2, 3].includes([...frames.beside][0]!), `the mouth's side is open: ${[...frames.beside]}`);
});

test("roads of one kind run through their node as one: no gap where they turn", () => {
  const built = build(mainRoad(30));
  assert.deepEqual([built.problems, downward(built)], [[], 0]);
  for (const [x, z] of [[0.01, 2.2], [0.01, -2.2], [0.3, -2.4], [-0.3, 2.3]] as const) assert.equal(covers(built, [x, z]), 1, `${x}, ${z}`);
});

test("a ring road carries a side road at the point where its splines begin", () => {
  const corner = (degrees: number): Point => ray(degrees, 0, 40).at(-1)!;
  const arc = (from: number, to: number): Point[] => Array.from({ length: 13 }, (_, i) => corner(from + (to - from) * i / 12));
  const built = build([spline("a", "main", arc(0, 180)), spline("b", "main", arc(180, 360)), spline("branch", "side", ray(0, 44.5, 90))]);
  assert.deepEqual(built.problems, []);
  assert.deepEqual(built.mouths.map(({ main, side }) => [main, side]), [["a", "branch"]]);
  assert.equal(covers(built, [40.1, 0.05]), 1);
});

test("a road continues as a narrower one, past a side road at the node", () => {
  for (const branch of [false, true]) for (const turned of [false, true]) {
    const east = ray(15, 0, 60);
    const built = build([
      spline("west", "main", ray(180, 0, 48)), spline("east", "side", turned ? east.reverse() : east),
      ...(branch ? [spline("branch", "street", ray(95, 4.5, 48))] : []),
    ]);
    const label = `${branch ? "with" : "without"} a side road${turned ? ", turned" : ""}`;
    assert.deepEqual([built.problems, built.mouths.length, downward(built)], [[], branch ? 1 : 0, 0], label);
    // The wider surface runs on; its width goes from 5.8 m to 4.4 m without a step or a gap.
    const [dx, dz] = ray(15, 0, 1).at(-1)!;
    for (let along = 1.013; along < 40; along += 0.317) for (const side of [-2, 2]) {
      assert.equal(covers(built, [dx * along - dz * side, dz * along + dx * side]), 1, `${label}: ${along} m, ${side}`);
    }
  }
});

test("a road changes its section inside one spline, both ways", () => {
  const through = spline("main", "main", Array.from({ length: 13 }, (_, i): Point => [i * 8 - 48, 0]));
  through.segments.slice(4, 8).forEach((segment) => { segment.mesh!.assetId = "town"; });
  const built = build([through]);
  assert.deepEqual([built.problems, downward(built)], [[], 0]);
  for (let x = -47.9; x < 48; x += 0.317) for (const z of [-2.7, 0.3, 2.7]) assert.equal(covers(built, [x, z]), 1, `${x}, ${z}`);
  // The kerb runs on past the town's last segment and sinks into the road's edge.
  const top = (from: number, to: number): number => Math.max(...built.chunks.flatMap(({ attributes }) => {
    const p = attributes.position!.values;
    return Array.from({ length: p.length / 3 }, (_, i) => (p[3 * i]! >= from && p[3 * i]! <= to && Math.abs(p[3 * i + 2]!) > 3 ? p[3 * i + 1]! : -1));
  }));
  assert.ok(top(-10, 10) > 0.08 && top(17, 23) > 0.04 && top(26, 40) < 0.03, `${top(-10, 10)} ${top(17, 23)} ${top(26, 40)}`);
});

test("an edge line leads from one section's place to the other's where a road changes its width", () => {
  const line = { centre: "dashed", edges: true, color: "#fff", width: 0.12, dash: 4, gap: 8, wear: 0 } as const;
  const lined = new Map(([["country", 11, 1.5], ["street", 11.4, 2.2]] as const).map(([name, width, inset]) => {
    const { parts, roadModule } = model(width, name === "street");
    return [name, { parts, roadModule: { ...roadModule!, section: { ...roadModule!.section, markings: { ...line, inset } } } }] as const;
  }));
  const through = spline("road", "country", Array.from({ length: 13 }, (_, i): Point => [i * 8 - 48, 0]));
  through.segments.slice(6).forEach((segment) => { segment.mesh!.assetId = "street"; });
  const built = buildRoadMeshes({ splines: [through], normalAt: (): Vec3 => [0, 1, 0] }, lined, { cellSize: 1024 });
  assert.deepEqual([built.problems, downward(built)], [[], 0]);
  // The shader draws it at the drawn section's own distance across, read from the UV.
  const at = built.chunks.flatMap(({ assetId, attributes }) => {
    const marks = attributes[ROAD_MARK_ATTRIBUTE]?.values, p = attributes.position!.values, uv = attributes.uv!.values;
    return marks ? Array.from({ length: marks.length / 4 }, (_, i) => i).filter((i) => p[3 * i + 2]! > 1 && marks[4 * i + 1]! + marks[4 * i + 2]! === 2)
      .map((i) => [p[3 * i]!, p[3 * i + 2]! * (assetId === "street" ? 3.5 : 4) / Math.abs(uv[2 * i]!)] as const) : [];
  }).filter(([x]) => Math.abs(x) < 40).sort(([a], [b]) => a - b);
  assert.ok(at.slice(1).every(([x, z], i) => x - at[i]![0] < 1.5 && Math.abs(z - at[i]![1]) < 0.12), "the line has no gap and no step");
  assert.ok(Math.abs(at[0]![1] - 4) < 1e-3 && Math.abs(at.at(-1)![1] - 3.5) < 1e-3);
});

test("a kerb turns into the other road's kerb past a gutter only one of them has", () => {
  for (const [main, side] of [["town", "street"], ["street", "town"]] as const) {
    const built = build([spline("west", main, ray(180, 0, 48)), spline("east", main, ray(0, 0, 48)), spline("branch", side, ray(90, 4.5, 48))]);
    assert.deepEqual([built.problems, downward(built)], [[], 0]);
    // Round every corner the kerb keeps its full height and the gutter stays down: nothing sinks or climbs between.
    for (const turn of [-1, 1]) {
      const corner = built.chunks.flatMap(({ attributes }) => {
        const p = attributes.position!.values;
        return Array.from({ length: p.length / 3 }, (_, i) => [p[3 * i]! * turn, p[3 * i + 2]!, p[3 * i + 1]!] as const);
      }).filter(([x, z]) => x > 2.4 && z > 2.4 && x < 12 && z < 12);
      assert.deepEqual(corner.filter(([, , y]) => y > 0.04 && y < 0.1), [], `${main} / ${side}`);
      const along = corner.filter(([, , y]) => y > 0.1).map(([x, z]) => x - z).sort((a, b) => a - b);
      const gap = Math.max(...along.slice(1).map((at, i) => at - along[i]!));
      assert.ok(along[0]! < -7 && along.at(-1)! > 7 && gap < 1.5, `${main} / ${side}: ${gap} m without a kerb`);
    }
  }
});

/** Heights of a build's surface over a point, and the steps' triangles that face away from the lower side. */
function heightsAt(built: RoadMeshBuild, [x, z]: Point): number[] {
  return built.chunks.flatMap(({ attributes, indices }) => {
    const p = attributes.position!.values, found: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((axis) => p[3 * indices[i + k]! + axis]!)) as [number[], number[], number[]];
      const whole = (b[0]! - a[0]!) * (c[2]! - a[2]!) - (b[2]! - a[2]!) * (c[0]! - a[0]!);
      if (Math.abs(whole) < 1e-6) continue;
      const u = ((x - a[0]!) * (c[2]! - a[2]!) - (z - a[2]!) * (c[0]! - a[0]!)) / whole, v = ((b[0]! - a[0]!) * (z - a[2]!) - (b[2]! - a[2]!) * (x - a[0]!)) / whole;
      if (u > 1e-6 && v > 1e-6 && u + v < 1 - 1e-6) found.push(a[1]! + u * (b[1]! - a[1]!) + v * (c[1]! - a[1]!));
    }
    return found;
  });
}

test("kerbs drop and the sidewalk slopes at a lot's entrance, on its side only", () => {
  const street = { ...spline("street", "walk", [[-40, 0], [0, 0], [40, 0]]), entrances: [
    { position: [10, 0, 4.9] as Vec3, width: 4 }, { position: [13, 0, 4.9] as Vec3, width: 3 },
    { position: [-39.5, 0, 4.9] as Vec3, width: 3 }, { position: [0, 0, 60] as Vec3, width: 3 },
  ] };
  const built = build([street]);
  assert.deepEqual([built.problems, downward(built)], [[], 0]);
  const at = (x: number, z: number): number => {
    const heights = heightsAt(built, [x, z]);
    assert.equal(heights.length, 1, `${x}, ${z}`);
    return heights[0]!;
  };
  // Gutter 2.5-2.8, kerb 2.8-2.95, sidewalk to 4.75. Two entrances side by side are one.
  for (const x of [8.6, 11.013, 12.3, 14.1]) {
    assert.ok(at(x, 2.871) < 0.045, `kerb at ${x}: ${at(x, 2.871)}`);
    assert.ok(Math.abs(at(x, 4.74) - 0.12) < 0.005 && at(x, 3.51) < 0.08, `sidewalk at ${x}`);
  }
  // Elsewhere, across the road, too near the road's end and too far from it the kerb stands.
  for (const [x, z] of [[6.3, 2.871], [16.4, 2.871], [11.013, -2.871], [-39.013, 2.871], [0.313, 2.871]] as const) assert.ok(Math.abs(at(x, z) - 0.12) < 1e-3, `${x}, ${z}`);
  // Kerb faces look at the carriageway, in the opening as beside it.
  for (const { attributes, indices } of built.chunks) {
    const p = attributes.position!.values;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3] as const;
      if (![a, b, c].every((v) => Math.abs(Math.abs(p[v + 2]!) - 2.8) < 1e-3)) continue;
      const nz = (p[b]! - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[b + 1]! - p[a + 1]!) * (p[c]! - p[a]!);
      assert.ok(nz * p[a + 2]! <= 1e-9, `a kerb face looks away from the road at ${p[a]}`);
    }
  }
});

test("a parking bay ends before a side road and before the junction its own road ends at", () => {
  const line = { centre: "dashed", edges: true, color: "#fff", width: 0.12, inset: 2.2, dash: 4, gap: 8, wear: 0 } as const;
  const { parts, roadModule } = model(11.4, true, true, true);
  const bayed = new Map(models).set("avenue", { parts, roadModule: { ...roadModule!, section: { ...roadModule!.section, markings: line } } });
  const avenue = (id: string, points: readonly Point[]): ForgeLandscapeSpline => spline(id, "avenue", points);
  const main = { ...avenue("main", Array.from({ length: 9 }, (_, i): Point => [i * 15 - 60, 0])), entrances: [{ position: [14, 0, 8.2] as Vec3, width: 3 }] };
  const built = buildRoadMeshes({ splines: [main, avenue("branch", ray(90, 7, 60)), spline("lane", "side", [[-30, -7], [-30, -25], [-30, -50]])], normalAt: (): Vec3 => [0, 1, 0] }, bayed, { cellSize: 1024 });
  assert.deepEqual([built.problems, downward(built)], [[], 0]);
  const top = (x: number, z: number): number => Math.max(...heightsAt(built, [x, z]));
  const kerbed = (x: number, z: number): boolean => top(x, z) > 0.11;
  // The kerb is 5.7 m from the middle; the bay's 2.2 m lie inside it. The mouths' corners start some 10 m from their middles.
  for (const [x, z] of [[38.1, 5], [38.1, -5], [-8.1, -5], [5, 38.1], [-5, 38.1]] as const) assert.ok(!kerbed(x, z), `a bay at ${x}, ${z}`);
  for (const [x, z] of [[11.6, 4.6], [-11.6, 4.6], [4.6, 11.6], [-4.6, 11.6], [-36.3, -4.6], [-23.7, -4.6]] as const) assert.ok(kerbed(x, z), `the sidewalk at ${x}, ${z}: ${top(x, z)}`);
  // Across from the lane the bay runs on, the travel lanes stay clear, and an entrance crosses the end's sidewalk.
  for (const [x, z] of [[-30, 5], [11.6, 3.2], [3.2, 11.6], [-23.7, -3.2]] as const) assert.ok(!kerbed(x, z), `road at ${x}, ${z}`);
  // A foot crosses from the end's kerb to the old one without a step.
  for (let z = 4.2; z < 7.5; z += 0.1) assert.ok(Math.abs(top(11.613, z) - top(11.613, z + 0.1)) < 0.03, `level at ${z}`);
  assert.ok(top(14.013, 6) < 0.11, "the entrance's kerb is down");
  // At any angle, with side roads close together, no kerb folds over.
  for (const asset of ["avenue", "side", "street", "walk"]) for (const angle of [45, 60, 90, 120, 135]) {
    const splines = [avenue("west", ray(180, 0, 60)), avenue("east", ray(0, 0, 60)), spline("branch", asset, ray(angle, 10, 60)),
      spline("next", "side", [[-24, 7], [-24, 25], [-24, 50]]), spline("across", "walk", [[-8, -7], [-8, -25], [-8, -50]])];
    const one = buildRoadMeshes({ splines, normalAt: (): Vec3 => [0, 1, 0] }, bayed, { cellSize: 1024 });
    assert.equal(downward(one), 0, `${asset} at ${angle}°`);
  }
});

test("a loose end is rounded; an end at a bridge is not", () => {
  const reach = (built: RoadMeshBuild): number => Math.max(...built.chunks.flatMap(({ attributes }) =>
    Array.from(attributes.position!.values).filter((_, i) => i % 3 === 0)));
  const points: Point[] = [[0, 0], [10, 0], [20, 0]];
  assert.ok(Math.abs(reach(build([spline("street", "side", points)])) - (20 + 2.2 + 0.4)) < 1e-3);
  assert.ok(Math.abs(reach(build([spline("street", "side", [...points, [30, 0]], 2)])) - 20) < 1e-3);
});

test("side roads whose mouths overlap keep one mouth and say so", () => {
  const { mouths, problems } = build([...mainRoad(), spline("one", "side", ray(80, 4.5, 48)), spline("two", "side", ray(100, 4.5, 48))]);
  assert.equal(mouths.length, 1);
  assert.deepEqual(problems, ["two: its mouth on west overlaps that of one"]);
});

/** No surface lies over another around the origin, and none is folded. */
function assertFlat(built: RoadMeshBuild, label: string): void {
  assert.equal(downward(built), 0, label);
  for (let x = -24; x <= 24; x += 0.737) for (let z = -24; z <= 24; z += 0.737) assert.ok(covers(built, [x, z]) <= 1, `${label}: twice at ${x}, ${z}`);
}

test("two roads that meet in a sharp corner turn it on a curve", () => {
  for (const bend of [60, 100, 125]) assertFlat(build(mainRoad(bend)), `${bend}°`);
});

test("a wide road that ends among narrower ones runs on along the straightest, cut back or not", () => {
  const built = build([
    spline("wide", "main", ray(180, 0, 48)), spline("left", "side", ray(90, 0, 48)), spline("right", "side", ray(-90, 3, 48)), spline("ahead", "side", ray(4, 3, 60)),
  ]);
  assert.deepEqual(built.problems, []);
  assert.deepEqual(built.mouths.map(({ main, side }) => [main, side]), [["wide", "left"], ["wide", "right"]]);
  assertFlat(built, "crossing");
  assert.equal(covers(built, [6.03, 2.6]), 1);
});

test("a road that ends at a side road's start is run on far enough to open its mouth", () => {
  const built = build([spline("street", "main", ray(180, 0, 48)), spline("branch", "side", ray(90, 4.5, 48))]);
  assert.deepEqual([built.problems, built.mouths.length], [[], 1]);
  assertFlat(built, "loose end");
});

test("a side road that runs alongside the main one turns in or stops clear of it", () => {
  for (const gap of [3, 5, 7, 9]) {
    const points: Point[] = [0, 6, 12, 18, 24, 30].map((x): Point => [x, 4.5 + (x / 30) * (gap - 4.5)]);
    const built = build([...mainRoad(), spline("branch", "side", points)]);
    assertFlat(built, `${gap} m apart`);
    assert.ok(built.mouths.length + built.problems.length >= 1, `${gap} m apart`);
  }
});

test("kerb faces keep their texture and a sharp edge through corners and section changes", () => {
  const built = build([spline("west", "town", ray(180, 0, 48)), spline("east", "main", ray(0, 0, 48)), spline("in", "town", ray(180, 48, 96)), spline("side", "walk", ray(90, 0, 40).map(([x, z]): Point => [x - 24, z]))]);
  let faces = 0;
  for (const { attributes, indices } of built.chunks) for (let i = 0; i < indices.length; i += 3) {
    const corners = [0, 1, 2].map((k) => indices[i + k]!), p = attributes.position!.values, uv = attributes.uv!.values;
    const edge = (from: number, to: number): number[] => [0, 1, 2].map((axis) => p[3 * corners[to]! + axis]! - p[3 * corners[from]! + axis]!);
    const [u, v] = [edge(0, 1), edge(0, 2)] as [number[], number[]];
    const cross = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const area = Math.hypot(...cross), normals = corners.map((corner) => attributes.normal!.values[3 * corner + 1]!);
    if (area < 1e-3) continue;
    if (Math.abs(cross[1]!) > 0.95 * area && corners.every((corner) => attributes._groundblend!.values[corner] === 0)) assert.ok(normals.every((up) => up > 0.9), `a top leans: ${normals.join(", ")}`);
    if (Math.abs(cross[1]!) > 0.05 * area) continue;
    assert.ok(normals.every((up) => Math.abs(up) < 0.1), `a face leans: ${normals.join(", ")}`);
    const at = (k: number, axis: number): number => uv[2 * corners[k]! + axis]!;
    const drawn = Math.abs((at(1, 0) - at(0, 0)) * (at(2, 1) - at(0, 1)) - (at(1, 1) - at(0, 1)) * (at(2, 0) - at(0, 0)));
    assert.ok(drawn > 0.5 * area, `${area.toFixed(4)} m² carries ${drawn.toFixed(4)} m² of texture`);
    faces += 1;
  }
  assert.ok(faces > 100, `${faces}`);
});

test("a crossing carries exact paint limits and drops both kerbs only on a marked street", () => {
  const street = spline("street", "walk", [[-40, 0], [0, 0], [40, 0]]);
  street.crossings = [{ position: [10.25, 0, 0], width: 3 }, { position: [-38, 0, 0], width: 3 }];
  const lined = new Map(models);
  const walk = models.get("walk")!.roadModule!;
  const markings = { centre: "dashed", edges: true, color: "#fff", width: 0.12, inset: 0.25, dash: 4, gap: 8, wear: 0 } as const;
  lined.set("walk", { ...models.get("walk")!, roadModule: { ...walk, section: { ...walk.section, markings } } });
  const built = buildRoadMeshes({ splines: [street], normalAt: (): Vec3 => [0, 1, 0] }, lined, { cellSize: 1024 });
  assert.deepEqual(built.problems, []);
  const plain = build([street]);
  for (const z of [-2.871, 2.871]) {
    assert.ok(heightsAt(built, [10.16, z])[0]! < 0.045);
    assert.ok(heightsAt(built, [-38.1, z])[0]! > 0.1);
    assert.ok(heightsAt(plain, [10.16, z])[0]! > 0.1);
  }
  const ends = new Set<number>();
  for (const { attributes } of built.chunks) {
    const marks = attributes[ROAD_MARK_ATTRIBUTE]?.values;
    if (!marks) continue;
    for (let i = 0; i < marks.length; i += 4) {
      if (marks[i] !== -1) continue;
      assert.deepEqual([marks[i + 1], marks[i + 2]], [48.75, 51.75]);
      ends.add(attributes.uv!.values[i / 2 + 1]!);
    }
  }
  assert.equal(Math.min(...ends), 48.25);
  assert.equal(Math.max(...ends), 52.25);
});
