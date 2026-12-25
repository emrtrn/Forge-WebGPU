import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test } from "vitest";
import { RIVER_BLOCK_SAMPLES, riverGrid, riverGroundSignature } from "../../src/engine/terrain/riverGround.ts";
import { encodeRiverSurfaceFile } from "../../src/engine/terrain/riverSurfaceFile.ts";
import {
  RIVER_ECO_LEVEL, RIVER_ECO_RIVER, RIVER_ECO_WALL, riverEcosystemTerrain, writeRiverEcosystemLevel,
} from "../../tests/fixtures/riverEcosystemLevel.ts";
import { fileRevision } from "../assets/revision.ts";
import { loadHlodLevel } from "../world/hlodInput.ts";
import { actorId, encode, fixture as cubeFixture, GREY, inputOf, MODEL } from "../world/hlodTestKit.ts";
import { riverStats } from "./riverStats.ts";

const profile = "ast_c11df84fcf5c4e99a40a8c8f5f90209a";
const missing = "ast_00000000000000000000000000000001";
const stem = "content/terrain/river-ecosystem-smoke";
const source = new Map<string, Uint8Array>();

beforeAll(async () => {
  const root = await mkdtemp(join(tmpdir(), "forge-river-stats-"));
  try {
    writeRiverEcosystemLevel(root, RIVER_ECO_LEVEL, profile);
    for (const path of await readdir(root, { recursive: true })) {
      if (/\.(json|bin)$/.test(path)) source.set(path.replaceAll("\\", "/"), await readFile(join(root, path)));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  for (const path of ["ecosystems/RiverSedge.riverecosystem.json", "procgen/grass/LakeSedge/LakeSedge_3.foliagetype.json"]) {
    source.set("content/" + path, await readFile("content/packs/starter/" + path));
  }
});

async function fixture(files = source) {
  const input = await inputOf(files);
  const level = loadHlodLevel(RIVER_ECO_LEVEL, input);
  const river = level.actors.find(actor => actor.id === RIVER_ECO_RIVER)!;
  const wall = level.actors.find(actor => actor.id === RIVER_ECO_WALL)!;
  if (river.class !== null || wall.class !== null) throw new Error("Expected plain actors");
  const run = () => riverStats(level, input);
  const report = async () => {
    const [row] = await run();
    if (!row || "issue" in row) throw new Error(row?.issue ?? "Missing river");
    return row;
  };
  return { level, river, wall, eco: river.components.riverEcosystem!, run, report };
}

test("the starter river is deterministic, respects the wall's local transform and requires an enabled ecosystem", async () => {
  const { report, run, river, wall, eco } = await fixture();
  const first = await report();
  expect(first).toMatchObject({ actor: RIVER_ECO_RIVER, name: "Test River", profile, seed: 42, notes: [] });
  expect(first.totals.placed).toBeGreaterThan(0);
  expect(first.totals.rejected.obstacle).toBeGreaterThan(0);
  expect(first.cells.length).toBeGreaterThan(0);
  expect(await report()).toEqual(first);
  river.components.water!.terrain = null;
  expect(await report()).toEqual(first);
  wall.components.shape!.local!.p[2] = 20;
  const open = await report();
  expect(open.totals.rejected.obstacle).toBeUndefined();
  expect(open.totals.placed).toBeGreaterThan(first.totals.placed);
  eco.enabled = false;
  expect(await run()).toEqual([]);
  eco.enabled = true;
  river.components.water!.enabled = false;
  expect(await run()).toEqual([]);
});

test("a type without a model or family is skipped", async () => {
  const files = new Map(source);
  const path = "content/procgen/grass/LakeSedge/LakeSedge_3.foliagetype.json";
  const type = JSON.parse(new TextDecoder().decode(files.get(path)));
  files.set(path, encode({ ...type, mesh: null, family: null }));
  const row = await (await fixture(files)).report();
  expect(row.totals.placed).toBe(0);
  expect(row.skipped).toContainEqual({ layer: "sedge", reason: expect.stringContaining("model") });
});

test("class overrides and a static model at the wall's world bounds give the same planting", async () => {
  const baseline = await (await fixture()).report();
  const files = new Map([...source, ...await cubeFixture()]);
  files.set("content/river.actor.json", encode({ schema: "forge.actorClass/1", id: GREY, name: "Brook",
    components: { water: { type: "forge.river@2", spline: "channel" },
      riverEcosystem: { type: "forge.riverEcosystem@1", enabled: false, profile } } }));
  const { level, river, wall, report } = await fixture(files);
  level.actors[level.actors.indexOf(river)] = { ...river, class: GREY,
    overrides: { riverEcosystem: { type: "forge.riverEcosystem@1", enabled: true, seed: 42 } } };
  // A model cube is twice the width of a shape cube.
  wall.components = { mesh: { type: "forge.staticMesh@2", mesh: MODEL,
    local: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [0.5, 0.5, 0.5] } } };
  expect(await report()).toEqual(baseline);
});

test("zero reeds thins only the selected reach and a missing reach profile is diagnosed", async () => {
  const { report, eco } = await fixture();
  const reach = { id: "middle", name: "Middle", enabled: true, side: "both",
    from: { x: 5, z: 40 }, to: { x: 40, z: 40 }, density: { reeds: 1 } };
  eco.reaches = [reach];
  const full = await report();
  expect(full.reaches).toEqual([{ id: "middle", name: "Middle" }]);
  reach.density.reeds = 0;
  const thinned = await report();
  expect(thinned.totals.placed).toBeLessThan(full.totals.placed);
  expect(thinned.rows).toEqual(full.rows.filter(r => r.reach === null));
  expect(thinned.skipped).toContainEqual({ layer: "sedge", reason: "zero density" });
  eco.reaches = [{ ...reach, profile: missing }];
  expect((await report()).reachProblems).toEqual([{ id: reach.id, reason: `missing profile ${missing}` }]);
});

test("locks survive a missing profile and a failed river does not hide the next one", async () => {
  const { report, run, level, river, eco } = await fixture();
  eco.locks = [{ id: "one", layer: "sedge", foliageType: "ast_3474b26c9af28b508686adb41773eb7a",
    position: [10, 15, 44], rotation: [0, 0, 0, 1], scale: [1, 1, 1], ground: 15 }];
  expect((await report()).locks).toBe(1);
  eco.profile = missing;
  const locked = await report();
  expect(locked.skipped).toContainEqual({ layer: "profile", reason: "missing profile" });
  expect(locked.locks).toBe(1);
  expect(locked.totals.placed).toBe(1);
  const bad = structuredClone(river);
  bad.id = actorId(99);
  bad.components.water!.spline = "gone";
  level.actors.unshift(bad);
  expect(await run()).toEqual([expect.objectContaining({ actor: bad.id, issue: expect.stringContaining("gone") }), locked]);
});

test("a missing part is lost alone, a stale tile revision discards all generated detail, and both are explained", async () => {
  const files = new Map(source);
  const saved = await (await fixture()).report();
  const { def } = riverEcosystemTerrain();
  const doc = JSON.parse(new TextDecoder().decode(files.get(stem + ".terrain.json")));
  doc.data.regionalRivers = 1;
  files.set(stem + ".terrain.json", encode(doc));
  const { columns, spacing, cells } = riverGrid(def);
  const block = new Int16Array(RIVER_BLOCK_SAMPLES);
  for (let z = 1; z < cells; z++) block.fill(900, z * (cells + 1) + 1, z * (cells + 1) + cells);
  const blocks = new Map<number, Int16Array>();
  for (let x = 16; x < 28; x++) blocks.set(26 * columns + x, block);
  const tileRevisions = Object.fromEntries(def.tiles.map(({ key }) => [key, fileRevision(files.get(`${stem}.tiles/${key}.tile.bin`)!)]));
  const write = () => files.set(stem + ".rivers.bin", encodeRiverSurfaceFile({
    version: 1, ground: { signature: riverGroundSignature(def), spacing, blocks },
    globalRevision: fileRevision(files.get(stem + ".global.bin")!), tileRevisions,
  }));
  write();
  const { report } = await fixture(files);
  const generated = await report();
  expect(generated.notes).toEqual([]);
  expect(generated.cells).not.toEqual(saved.cells);
  // Outside the habitat strip but needed by the ring's normal probes. The bed must be rebuilt too.
  const original = tileRevisions["1_0"]!;
  tileRevisions["1_0"] = "0000000000000000";
  write();
  const stale = await report();
  expect(stale.notes.join()).toContain("revision mismatch");
  expect(stale.cells).toEqual(saved.cells);
  tileRevisions["1_0"] = original;
  write();
  doc.data.regionalRoads = 1;
  files.set(stem + ".terrain.json", encode(doc));
  const absent = await (await fixture(files)).report();
  expect(absent.notes.join()).toContain(".roads.bin");
  expect(absent.cells).toEqual(generated.cells);
});
