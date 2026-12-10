// Ported from Forge WebGL tests/engine/worldTerrainMove.test.ts @ forge-webgl-final (04b5fb23): checks unchanged, run by
// Vitest. The water move checks exercise the new persistent actor hierarchy.
import assert from "node:assert/strict";
import { createGeologySampler, NEUTRAL_GEOLOGY, normalizeTerrainGeology, type TerrainGeology } from "./terrainGeology.ts";
import type { TerrainSpline } from "./terrainTypes.ts";
import { worldTerrainActorPosition } from "./worldTerrainActor.ts";
import { isZeroMove, moveWorldTerrain, worldTerrainMoveDelta } from "./worldTerrainMove.ts";
import { test } from "vitest";
import type { ActorDoc, ActorId, Vec3 } from "../../core/index.ts";
import { worldMatrixOf } from "../edit/hierarchy.ts";
import { transformPoint } from "../math/affine.ts";
import { waterActor } from "../water/waterActor.ts";
import { terrainActor } from "../forgeImport/placements.ts";

type Check = (label: string, fn: () => void) => void;

const DEF = { origin: [-128, 2, -64] as [number, number, number], tileQuads: 64, spacing: 2, tilesX: 2, tilesZ: 1 };
const GEOLOGY: TerrainGeology = {
  selection: { character: "rugged", profile: "granite.geology.json", profileVersion: 1, generatorVersion: 1 },
  seed: 42,
  cellSize: 32,
  candidates: [{ center: [16, 16], radii: [6, 4], angle: 0, rock: 1, soil: 0.25, exclusion: 0.75 }],
};

function spline(id: string, world: boolean, position: [number, number, number]): TerrainSpline {
  return {
    id, closed: false, ...(world ? { coordinateSpace: "world" as const } : {}),
    points: [{ id: `${id}-p`, position, tangent: [1, 0, 0] }],
  } as unknown as TerrainSpline;
}

/** OPEN_WORLD_PLAN Faz 8 bridge removal K1: moving a World Terrain. */
export function registerWorldTerrainMoveTests(check: Check): void {
  check("world terrain move: the delta is the actor's offset from the definition centre", () => {
    // 2x1 tiles of 64 quads at 2 m: 256 m x 128 m, centred at (0, 2, 0).
    assert.deepEqual(worldTerrainActorPosition(DEF), [0, 2, 0]);
    assert.deepEqual(worldTerrainMoveDelta(DEF, [0, 2, 0]), [0, 0, 0]);
    assert.ok(isZeroMove(worldTerrainMoveDelta(DEF, [0, 2, 0])));
    assert.deepEqual(worldTerrainMoveDelta(DEF, [10.5, 1, -3]), [10.5, -1, -3]);
    assert.equal(isZeroMove([0, 1e-6, 0]), false);
  });

  // This repo's (plan 5d step 4): Forge's second and fourth checks without their lakes.
  check("world terrain move: origin and world-frame splines shift, centre-local splines and the input do not", () => {
    const splines = [spline("road", true, [1, 2, 3]), spline("legacy", false, [5, 6, 7])];
    const before = structuredClone(splines);
    const result = moveWorldTerrain({ origin: DEF.origin, splines }, [10, -1, 0.1]);
    assert.deepEqual(result.origin, [-118, 1, -63.9]);
    assert.deepEqual(result.splines![0]!.points[0]!.position, [11, 1, 3.1], "world spline points move");
    assert.deepEqual((result.splines![0]!.points[0] as unknown as { tangent: unknown }).tangent, [1, 0, 0], "tangents are directions");
    assert.deepEqual(result.splines![1]!.points[0]!.position, [5, 6, 7], "centre-local splines already follow the terrain");
    assert.deepEqual(splines, before, "inputs are never mutated");
    assert.equal(moveWorldTerrain({ origin: DEF.origin }, [1, 0, 0]).splines, undefined);
    assert.equal(moveWorldTerrain({ origin: DEF.origin }, [1, 0, 0]).geology, undefined);
  });

  check("world terrain move: moving origin and splines back restores the exact values", () => {
    const there = moveWorldTerrain({ origin: [0.1, 0.2, 0.3], splines: [spline("road", true, [0.1, 0.2, 0.3])] }, [0.2, 0.1, 0.7]);
    assert.deepEqual(there.origin, [0.3, 0.3, 1], "0.1 + 0.2 is stored as 0.3");
    const back = moveWorldTerrain({ origin: there.origin, splines: there.splines }, [-0.2, -0.1, -0.7]);
    assert.deepEqual(back.origin, [0.1, 0.2, 0.3]);
    assert.deepEqual(back.splines![0]!.points[0]!.position, [0.1, 0.2, 0.3]);
    assert.throws(() => moveWorldTerrain({ origin: [Number.MAX_VALUE, 0, 0] }, [Number.MAX_VALUE, 0, 0]), /overflow/);
  });

  check("world terrain move: geology follows horizontal moves and returns to its generation frame", () => {
    const def = { ...DEF, geology: structuredClone(GEOLOGY) };
    const before = structuredClone(def);
    const first = moveWorldTerrain(def, [14.1, 2, -16]);
    const there = moveWorldTerrain(first, [0.2, 0, 0]);
    assert.deepEqual(first.geology?.offset, [14.1, -16]);
    assert.deepEqual(there.geology?.offset, [14.3, -16]);
    assert.deepEqual(there.geology?.candidates, def.geology.candidates);
    const sample = createGeologySampler(there.geology);
    assert.deepEqual(sample(30.3, 0), createGeologySampler(def.geology)(16, 16));
    assert.deepEqual(sample(16, 16), NEUTRAL_GEOLOGY);
    assert.deepEqual(moveWorldTerrain(there, [0, 5, 0]).geology, there.geology);
    const back = moveWorldTerrain(there, [-14.3, -2, 16]);
    assert.deepEqual(back.geology, GEOLOGY);
    assert.deepEqual(def, before);
  });

  check("terrain geology: normalization preserves a moved offset and omits zero offsets", () => {
    const { geology } = moveWorldTerrain({ ...DEF, geology: GEOLOGY }, [14.3, 0, -16]);
    assert.deepEqual(normalizeTerrainGeology(JSON.parse(JSON.stringify(geology))), geology);
    assert.equal(JSON.stringify(normalizeTerrainGeology({ ...GEOLOGY, offset: [0, 0] })), JSON.stringify(GEOLOGY));
    for (const offset of [null, [1], [0, 0, 0], ["1", 0], [Infinity, 0], [0, -1e8 - 1]]) {
      assert.throws(() => normalizeTerrainGeology({ ...GEOLOGY, offset }), /invalid terrain geology offset/);
    }
  });
}

registerWorldTerrainMoveTests((label, fn) => test(label, fn));

const TERRAIN = "act_a0000000000000000000000000000001";
const DATA = "ast_a0000000000000000000000000000001";
const LAKE = "act_a0000000000000000000000000000002";
const RIVER = "act_a0000000000000000000000000000003";
const check = test;

function worldPoint(actor: ActorDoc, owner: ActorDoc): Vec3 {
  const lookup = (id: ActorId) => id === owner.id ? owner : undefined;
  return transformPoint(worldMatrixOf(lookup, actor), [0, 0, 0]);
}

check("world terrain move: origin, world-frame splines and this terrain's lakes shift; nothing else does", () => {
  const terrain = terrainActor(TERRAIN, "Terrain", DEF, DATA);
  const position = terrain.transform.p;
  const lake = waterActor("lake", LAKE, "Lake", [-2, 3, 4], { id: TERRAIN, position }, {});
  const other = { ...lake, parent: null, transform: { ...lake.transform, p: [7, 8, 9] as Vec3 } };
  const moved = moveWorldTerrain({ ...DEF, splines: [spline("road", true, [2, 3, 4])] }, [10, -1, 5]);
  const after = terrainActor(TERRAIN, "Terrain", { ...DEF, origin: moved.origin }, DATA);
  assert.deepEqual(worldPoint(lake, after), [8, 2, 9]);
  assert.deepEqual(moved.splines![0]!.points[0]!.position, [12, 2, 9]);
  assert.deepEqual(worldPoint(other, after), [7, 8, 9]);
  assert.deepEqual(worldPoint(lake, terrain), [-2, 3, 4]);
});

check("world terrain move: this terrain's world-frame River Waters shift surface height; local ones follow by themselves", () => {
  const terrain = terrainActor(TERRAIN, "Terrain", DEF, DATA);
  const river = waterActor("river", RIVER, "River", [5, 7, 9], { id: TERRAIN, position: terrain.transform.p }, { spline: "river", surfaceOffset: 1 });
  const moved = moveWorldTerrain({ ...DEF, splines: [spline("river", true, [5, 6, 9]), spline("local", false, [5, 6, 9])] }, [5, 3, 2]);
  const after = terrainActor(TERRAIN, "Terrain", { ...DEF, origin: moved.origin }, DATA);
  assert.deepEqual(worldPoint(river, after), [10, 10, 11]);
  assert.equal(moved.splines![0]!.points[0]!.position[1] + 1, worldPoint(river, after)[1]);
  assert.deepEqual(moved.splines![1]!.points[0]!.position, [5, 6, 9]);
});

check("world terrain move: moving back restores the exact values without float noise", () => {
  const terrain = terrainActor(TERRAIN, "Terrain", DEF, DATA);
  const lake = waterActor("lake", LAKE, "Lake", [0.1, 3.2, 2.8], { id: TERRAIN, position: terrain.transform.p }, {});
  const before = structuredClone(lake);
  const moved = moveWorldTerrain(DEF, [0.2, -0.1, 0.7]);
  const undo = moveWorldTerrain(moved, [-0.2, 0.1, -0.7]);
  const restored = terrainActor(TERRAIN, "Terrain", { ...DEF, origin: undo.origin }, DATA);
  assert.deepEqual(undo.origin, DEF.origin);
  assert.deepEqual(worldPoint(lake, restored), worldPoint(before, terrain));
  assert.deepEqual(lake, before);
});
