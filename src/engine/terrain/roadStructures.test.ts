import assert from "node:assert/strict";
import { test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { FoliageTerrainStore, foliageClearanceKey, foliageClearSplines, type FoliageRuleParams } from "../foliage/proceduralFoliage.ts";
import { normalizeFoliageTypeParams } from "../foliage/foliageTypeParams.ts";
import type { ForgeLandscapeSplineSegment } from "./landscape.ts";
import { buildRoadStructures, type RoadStructureBuild } from "./roadStructureMesh.ts";
import { roadStructureLines } from "./roadStructureLines.ts";
import { terrainSplineMeshSource } from "./terrainSplineMeshes.ts";
import type { TerrainSpline, TerrainTileData, WorldTerrainDef } from "./terrainTypes.ts";
import { createFlatWorldTerrain } from "./worldTerrainCreate.ts";

type Segment = Partial<ForgeLandscapeSplineSegment>;
/** A bending road over three segments, its second one stored against the chain, its last with another module. */
function road(parts: readonly [Segment, Segment, Segment]): TerrainSpline {
  const at: Vec3[] = [[-60, 0, 0], [-20, 0, 4], [20, 0, 0], [60, 0, -10]];
  return {
    id: "r", coordinateSpace: "world", smooth: false, points: at.map((position, i) => ({ id: `p${i}`, position, width: 10, falloff: 3.6 })),
    segments: parts.map((part, i) => ({ id: `s${i}`, startPointId: `p${i === 1 ? 2 : i}`, endPointId: `p${i === 1 ? 1 : i + 1}`,
      mesh: { enabled: true, assetId: i === 2 ? "ast_b" : "ast_a", deform: true, alignToTerrain: true }, ...part })),
  } as TerrainSpline;
}
const piece = (kind: "wall" | "barrier", side: -1 | 1): Segment => ({ structures: [{ kind, side, style: kind === "wall" ? "stone" : "steel", span: [0, 1], offset: [5, 5], ...(kind === "wall" ? { height: [2, 2] } : {}) }] });
const terrain = createFlatWorldTerrain({ name: "t", tilesX: 2, tilesZ: 2, tileQuads: 64, spacing: 2, baseHeight: 0, heightMin: -50, heightMax: 50 });
const withRoad = (spline: TerrainSpline): { def: WorldTerrainDef; tiles: Map<string, TerrainTileData> } => ({ def: { ...terrain.def, splines: [spline] }, tiles: terrain.tiles });
const build = (spline: TerrainSpline, cellSize = 32): RoadStructureBuild => buildRoadStructures(terrainSplineMeshSource(withRoad(spline)), { cellSize })!;

/** Edges that only one triangle of a surface has, by position. */
function openEdges(positions: ArrayLike<number>, indices: ArrayLike<number>): string[] {
  const seen = new Map<string, number>();
  const name = (i: number): string => [0, 1, 2].map((k) => Math.round(positions[3 * i + k]! * 1000)).join();
  for (let i = 0; i < indices.length; i += 3) for (let k = 0; k < 3; k++) {
    const edge = [name(indices[i + k]!), name(indices[i + (k + 1) % 3]!)].sort().join("|");
    seen.set(edge, (seen.get(edge) ?? 0) + 1);
  }
  return [...seen].filter(([, count]) => count === 1).map(([edge]) => edge);
}

test("a wall and a barrier go on over segments stored backwards and a change of module", () => {
  for (const kind of ["wall", "barrier"] as const) {
    // The backward segment's right side is the road's left.
    const spline = road([piece(kind, 1), piece(kind, -1), piece(kind, 1)]), { runs } = roadStructureLines(spline);
    assert.equal(runs.length, 1);
    assert.equal(runs[0]!.samples.length > 200, true);
    const { colliders } = build(spline);
    assert.ok(colliders.length > 2, "cut into cells");
    const points = colliders.flatMap(({ positions }) => [...positions]), indices: number[] = [];
    let base = 0;
    for (const { positions, indices: own } of colliders) { for (const i of own) indices.push(base + i); base += positions.length / 3; }
    // All cells together leave no upright edge open: no seam to catch a wheel. Neither has a top
    // there, and a wall is a face whose two ends turn into the bank.
    const upright = (edge: string): boolean => { const [a, b] = edge.split("|").map((p) => p.split(",")); return a![0] === b![0] && a![2] === b![2]; };
    assert.equal(openEdges(points, indices).filter(upright).length, kind === "wall" ? 2 : 0);
  }
  assert.equal(roadStructureLines(road([piece("wall", 1), piece("wall", 1), piece("wall", 1)])).runs.length, 3);
});

test("structures on both sides that start or end at the same place stay two runs", () => {
  for (const kind of ["wall", "barrier"] as const) {
    const both: Segment = { structures: [...piece(kind, 1).structures!, ...piece(kind, -1).structures!] };
    for (const parts of [[both, {}, {}], [{}, {}, both], [{}, both, {}]] as const) {
      assert.deepEqual(roadStructureLines(road([...parts])).runs.map(({ side }) => side).sort(), [-1, 1]);
    }
  }
});

test("a road without structures builds none, and its plants keep their key", () => {
  const spline = road([{}, {}, {}]);
  assert.equal(buildRoadStructures(terrainSplineMeshSource(withRoad(spline)), { cellSize: 128 }), null);
  assert.equal(foliageClearSplines(withRoad(spline).def).length, 0);
});

test("no plant grows in a wall, behind it, in a barrier, in a culvert's mouth or on steps", () => {
  const spline = road([piece("wall", 1), { ...piece("barrier", -1), culverts: [{ at: 0.5, mouths: [{ offset: 8.6, level: 0 }, { offset: 8.6, level: 0 }] }] },
    { mesh: { enabled: false, assetId: "" }, steps: { style: "stone" } } as Segment]);
  spline.points[3]!.position[1] = 2;
  const rule: FoliageRuleParams = { layerId: terrain.def.layers[0]!.id, density: 2, minWeight: 0, seed: 5 }, type = normalizeFoliageTypeParams({ name: "g", meshAssetId: "g" });
  const plants = (one: TerrainSpline): [number, number][] => {
    const store = new FoliageTerrainStore(), { def, tiles } = withRoad(one);
    store.setTerrain("t", def);
    for (const tile of tiles.values()) store.setTile("t", tile);
    const out: [number, number][] = [];
    for (let cellX = -4; cellX < 4; cellX++) for (let cellZ = -2; cellZ < 2; cellZ++) {
      const { count, matrices } = store.generate("t", rule, type, { cellX, cellZ, cellSize: 16, keepFraction: 1 });
      for (let i = 0; i < count; i++) out.push([matrices[16 * i + 12]!, matrices[16 * i + 14]!]);
    }
    return out;
  };
  const { chunks } = build(spline, 1000);
  const boxes = chunks.filter(({ detail }) => detail === "near").flatMap(({ attributes: { position }, indices }) => {
    const p = position!.values;
    return Array.from({ length: indices.length / 3 }, (_, i) => {
      const [a, b, c] = [0, 1, 2].map((k) => indices[3 * i + k]!) as [number, number, number], xs = [p[3 * a]!, p[3 * b]!, p[3 * c]!], zs = [p[3 * a + 2]!, p[3 * b + 2]!, p[3 * c + 2]!];
      return [(xs[0]! + xs[1]! + xs[2]!) / 3, (zs[0]! + zs[1]! + zs[2]!) / 3] as const;
    });
  });
  // The culvert's pipe under the road lies in a bank's earth; this ground is flat.
  const cells = new Set(boxes.filter(([x, z]) => Math.hypot(x, z - 2) > 4.6).map(([x, z]) => `${Math.round(5 * x)},${Math.round(5 * z)}`));
  const touching = (list: [number, number][]): string[] => list.filter(([x, z]) => cells.has(`${Math.round(5 * x)},${Math.round(5 * z)}`)).map((at) => at.join());
  const bare = road([{}, {}, {}]), all = plants(bare), kept = plants(spline);
  assert.ok(touching(all).length > 50);
  assert.deepEqual(touching(kept), []);
  assert.ok(kept.length > 0.6 * all.length);
  assert.notEqual(foliageClearanceKey(foliageClearSplines(withRoad(spline).def)), "");
});
