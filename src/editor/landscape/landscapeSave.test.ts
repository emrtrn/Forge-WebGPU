import { describe, expect, test } from "vitest";
import type { SaveClient, SaveRequestBody, SaveResponseBody } from "../../core/index.ts";
import { riverGroundAt, riverGroundSignature, RIVER_BLOCK_CELLS, RIVER_BLOCK_SAMPLES } from "../../engine/terrain/riverGround.ts";
import { decodeRiverSurfaceFile } from "../../engine/terrain/riverSurfaceFile.ts";
import { applyTerrainBrush, createTerrainEditWorld, revertTerrainUndoPatches } from "../../engine/terrain/terrainEdit.ts";
import { createTerrainEditing } from "../../engine/terrain/terrainEditing.ts";
import { TerrainEditSession } from "../../engine/terrain/terrainEditSession.ts";
import { decodeTerrainTile } from "../../engine/terrain/terrainTileCodec.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { expandSingleTileWorldTerrain } from "../../engine/terrain/worldTerrainExpand.ts";
import { createLandscapeSave } from "./landscapeSave.ts";
import { createLandscapeEditing } from "./landscapeViewSettings.ts";

const GUID = `ast_${"3".repeat(32)}`;
const DOCUMENT = "content/terrain/hill.terrain.json";

/** A 2 × 1 terrain read from "disk" with revisions; tile 1_0 stands in for a failed read when `failed`. */
function session(failed = false) {
  const flat = createFlatWorldTerrain({ name: "hill", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
  const world = createTerrainEditWorld(flat.def, []);
  const edit = new TerrainEditSession(world, { document: "d000000000000000", global: "g000000000000000" });
  for (const [key, tile] of flat.tiles) {
    world.tiles.set(key, tile);
    if (!(failed && key === "1_0")) edit.recordTile(key, tile, "f32", `t${key}`);
  }
  edit.global = null;
  return edit;
}

function client(answer: (request: SaveRequestBody) => SaveResponseBody, saves: SaveRequestBody[], staged: Uint8Array[]): SaveClient {
  return {
    stageBinary: async (bytes: Uint8Array) => { staged.push(bytes); return { id: `s${staged.length}`, size: bytes.length, revision: "x" }; },
    save: async (request: SaveRequestBody) => { saves.push(request); return answer(request); },
  } as unknown as SaveClient;
}

/** A `readFile` over the revisions a test puts on "disk". */
const onDisk = (files: Map<string, string>) => async (path: string) => {
  const revision = files.get(path);
  return revision === undefined ? null : { bytes: new Uint8Array(), revision };
};

describe("saving edited terrains (plan 5d step 2)", () => {
  test("the level remembers both preview choices across reloads without persisting brush edits", () => {
    const saved = new Map<string, string>();
    const storage = { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) };
    createLandscapeEditing(storage, "A").update({ viewMode: "geology", geologyView: "deposition", brushSize: 42 });
    const next = createLandscapeEditing(storage, "A");
    expect(next.settings).toMatchObject({ viewMode: "geology", geologyView: "deposition", brushSize: 6 });
    expect(createLandscapeEditing(storage, "B").settings.viewMode).toBe("lit");
  });
  test("a stroke saves its tiles, the far map and the definition with the revisions they were read with", async () => {
    const edit = session();
    edit.geologyAnalysis = { bytes: new Uint8Array([1, 2]), revision: "original" };
    edit.world.def.regionalRoads = 1;
    edit.world.def.regionalRivers = 1;
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    const [ox, , oz] = edit.world.def.origin;
    const result = applyTerrainBrush(edit.world, { mode: "raise", x: ox + 10, z: oz + 10, radius: 3, strength: 0.5, falloff: 1 });
    edit.markTiles(result.dirty.keys());
    const saves: SaveRequestBody[] = [];
    const staged: Uint8Array[] = [];
    const saved = (request: SaveRequestBody): SaveResponseBody => ({ status: "saved", warnings: [], files: request.writes.map((write) => ({ path: write.path, revision: `n${write.path.length}`.padEnd(16, "0") })) });
    const save = createLandscapeSave({ editing, client: client(saved, saves, staged), documentPath: () => DOCUMENT, writable: () => true, readFile: async () => null });
    expect(save.dirty()).toBe(1);
    const report = await save.save();
    expect(report).toEqual({ ok: true, files: 3, message: "Saved 3 terrain files" });
    expect(saves[0]!.deletes).toEqual([]);
    const data = JSON.parse(saves[0]!.writes.find(write => write.path === DOCUMENT)!.text!).data;
    expect(data.regionalRoads).toBeUndefined();
    expect(data.regionalRivers).toBeUndefined();
    expect(edit.geologyAnalysis.revision).toBe("original");
    expect(saves[0]!.writes.map((write) => [write.path, write.base])).toEqual([
      ["content/terrain/hill.tiles/0_0.tile.bin", "t0_0"],
      ["content/terrain/hill.global.bin", "g000000000000000"],
      [DOCUMENT, "d000000000000000"],
    ]);
    expect(Math.max(...decodeTerrainTile(staged[0]!).heights)).toBeGreaterThan(0.4);
    expect(save.dirty()).toBe(0);
    // The next save names the revisions this one wrote.
    edit.markTiles(["0_0"]);
    await save.save();
    expect(saves[1]!.writes[0]!.base).toBe(`n${"content/terrain/hill.tiles/0_0.tile.bin".length}`.padEnd(16, "0"));
  });

  test("a stroke gives up the river's detail under itself alone, an undo brings it back", async () => {
    const edit = session();
    const { def } = edit.world, revision = (n: number) => String(n).padStart(16, "0");
    def.regionalRivers = 1;
    // A trench all along both tiles, zero on the outer block edges.
    const stride = RIVER_BLOCK_CELLS + 1, columns = 2 * def.tileQuads / 4, blocks = new Map<number, Int16Array>();
    for (let x = 0; x < columns; x++) {
      const block = new Int16Array(RIVER_BLOCK_SAMPLES);
      for (let z = 1; z < RIVER_BLOCK_CELLS; z++) for (let i = 0; i < stride; i++) {
        if ((x || i) && (x < columns - 1 || i < stride - 1)) block[z * stride + i] = -301;
      }
      blocks.set(4 * columns + x, block);
    }
    edit.setGenerated({ riverSurface: { version: 1, ground: { signature: riverGroundSignature(def), spacing: def.spacing / 4, blocks },
      globalRevision: revision(9), tileRevisions: { "0_0": revision(1), "1_0": revision(2) } } });
    edit.riverSurfaceRevision = "river";
    const whole = edit.generatedSurface();
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    const saves: SaveRequestBody[] = [], staged: Uint8Array[] = [];
    const saved = (request: SaveRequestBody): SaveResponseBody => ({ status: "saved", warnings: [], files: request.writes.map((write) => ({ path: write.path, revision: revision(7) })) });
    const files = client(saved, saves, staged);
    files.stageBinary = async (bytes) => { staged.push(bytes); return { id: String(staged.length - 1), size: bytes.length, revision: revision(100 + staged.length) }; };
    const save = createLandscapeSave({ editing, client: files, documentPath: () => DOCUMENT, writable: () => true, readFile: async () => null });
    const [ox, , oz] = def.origin, z = oz + 18, seam = ox + def.tileQuads;
    const dab = (x: number) => {
      const { dirty, patches } = applyTerrainBrush(edit.world, { mode: "raise", x, z, radius: 3, strength: 0.5, falloff: 1 });
      edit.markTiles(dirty.keys(), { patches, side: "after" });
      return patches;
    };
    // On the seam of the two tiles.
    const patches = dab(seam);
    await save.save();
    const write = (n: number) => saves[n]!.writes.find(({ path }) => path === "content/terrain/hill.rivers.bin")!;
    expect(write(0).base).toBe("river");
    const read = (n: number) => decodeRiverSurfaceFile(staged[Number(write(n).staged)]!, def);
    const file = read(0), at = riverGroundAt(file.ground);
    const stagedAs = (path: string) => revision(101 + Number(saves[0]!.writes.find((entry) => entry.path.endsWith(path))!.staged));
    expect(file.tileRevisions).toEqual({ "0_0": stagedAs("0_0.tile.bin"), "1_0": stagedAs("1_0.tile.bin") });
    expect(file.globalRevision).toBe(stagedAs(".global.bin"));
    // Untouched ground is as it was, two cells from the dab and at the far ends; the fade between is continuous.
    for (const x of [ox + 1, seam - 4, seam + 4, ox + 126]) expect(at(x, z)).toBeCloseTo(-0.301, 6);
    expect([seam - 1, seam, seam + 1].map((x) => Math.abs(at(x, z)))).toEqual([0, 0, 0]);
    for (let x = seam - 5; x < seam + 5; x += 0.25) expect(Math.abs(at(x + 0.25, z) - at(x, z))).toBeLessThan(0.08);
    // A stroke off the river leaves the very same ground: nothing is built again for it.
    const live = edit.generatedSurface();
    const { dirty, patches: aside } = applyTerrainBrush(edit.world, { mode: "raise", x: ox + 30, z: oz + 45, radius: 3, strength: 0.5, falloff: 1 });
    edit.markTiles(dirty.keys(), { patches: aside, side: "after" });
    expect(edit.generatedSurface()).toBe(live);
    // The undo, after a save, restores the generated bed whole.
    edit.markTiles(revertTerrainUndoPatches(edit.world, patches).keys(), { patches, side: "before" });
    expect(edit.generatedSurface().riverSurface!.ground).toEqual(whole.riverSurface!.ground);
    await save.save();
    expect(read(1).ground.blocks).toEqual(blocks);
    expect(write(1).base).toBe(revision(7));
    // A tile read back as this editor wrote it is no surprise; another writer's is.
    edit.recordTile("1_0", edit.world.tiles.get("1_0")!, "f32", file.tileRevisions["1_0"]!);
    expect(edit.generatedSurface().riverSurface).toBeDefined();
    edit.recordTile("1_0", edit.world.tiles.get("1_0")!, "f32", "f".repeat(16));
    expect(edit.generatedSurface().riverSurface).toBeUndefined();
  });

  test("Expand (5d step 4): new tiles are written as new files; after its undo, Save deletes them", async () => {
    const flat = createFlatWorldTerrain({ name: "hill", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 });
    const world = createTerrainEditWorld(flat.def, []);
    const edit = new TerrainEditSession(world, { document: "d000000000000000", global: "g000000000000000" });
    const tile = flat.tiles.get("0_0")!;
    world.tiles.set("0_0", tile);
    edit.recordTile("0_0", tile, "f32", "t0_0");
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    const before = { def: structuredClone(world.def), tiles: new Map(world.tiles) };
    const expanded = expandSingleTileWorldTerrain({ def: structuredClone(world.def), tiles: new Map(world.tiles) }, { tilesX: 2, tilesZ: 1, originalX: 1, originalZ: 0 });
    if (!expanded.ok) throw new Error(expanded.reasons.join(" "));
    edit.replaceTerrain(expanded.document.def, expanded.document.tiles, "f32");
    const saves: SaveRequestBody[] = [];
    const saved = (request: SaveRequestBody): SaveResponseBody => ({ status: "saved", warnings: [], files: request.writes.map((write) => ({ path: write.path, revision: "r".padEnd(16, "0") })) });
    const save = createLandscapeSave({ editing, client: client(saved, saves, []), documentPath: () => DOCUMENT, writable: () => true, readFile: async () => null });
    expect((await save.save()).ok).toBe(true);
    expect(saves[0]!.writes.filter((write) => write.path.endsWith(".tile.bin")).map((write) => [write.path, write.base])).toEqual([
      ["content/terrain/hill.tiles/0_0.tile.bin", "t0_0"],
      ["content/terrain/hill.tiles/1_0.tile.bin", null],
    ]);
    expect(save.dirty()).toBe(0);
    // Undo: one tile again; the written 1_0 goes on the next Save.
    edit.replaceTerrain(before.def, before.tiles, "f32");
    expect(await save.save()).toMatchObject({ ok: true });
    expect(saves[1]!.deletes).toEqual([{ path: "content/terrain/hill.tiles/1_0.tile.bin", base: "r".padEnd(16, "0") }]);
    expect(save.dirty()).toBe(0);
  });

  test("a late event of an earlier own save does not drop the clean session (5d step 4)", async () => {
    const edit = session();
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    let round = 0;
    const saved = (request: SaveRequestBody): SaveResponseBody => {
      round += 1;
      return { status: "saved", warnings: [], files: request.writes.map((write) => ({ path: write.path, revision: `${round}`.padEnd(16, "0") })) };
    };
    const disk = new Map<string, string>();
    const save = createLandscapeSave({ editing, client: client(saved, [], []), documentPath: () => DOCUMENT, writable: () => true, readFile: onDisk(disk) });
    edit.markTiles(["0_0"]);
    await save.save();
    edit.markTiles(["0_0"]);
    await save.save();
    // The first save's document event arrives after the second save: still this editor's.
    expect(await save.diskChanged([{ path: DOCUMENT, revision: "1".padEnd(16, "0") }])).toEqual([]);
    expect(editing.sessions().has(GUID)).toBe(true);
    // Another writer's revision drops it.
    disk.set(DOCUMENT, "x".padEnd(16, "0"));
    expect(await save.diskChanged([{ path: DOCUMENT, revision: "x".padEnd(16, "0") }])).toEqual([GUID]);
  });

  test("a late event naming what the session read before its save does not drop it while the disk holds the save", async () => {
    const edit = session();
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    const tile = "content/terrain/hill.tiles/0_0.tile.bin";
    const disk = new Map<string, string>();
    const saved = (request: SaveRequestBody): SaveResponseBody => {
      const files = request.writes.map((write) => ({ path: write.path, revision: "n".padEnd(16, "0") }));
      for (const file of files) disk.set(file.path, file.revision);
      return { status: "saved", warnings: [], files };
    };
    const save = createLandscapeSave({ editing, client: client(saved, [], []), documentPath: () => DOCUMENT, writable: () => true, readFile: onDisk(disk) });
    edit.markTiles(["0_0"]);
    await save.save();
    expect(await save.diskChanged([{ path: tile, revision: "t0_0" }])).toEqual([]);
    expect(editing.sessions().get(GUID)).toBe(edit);
    // The same event when another writer did put those bytes back: the disk differs from the save.
    disk.set(tile, "t0_0");
    expect(await save.diskChanged([{ path: tile, revision: "t0_0" }])).toEqual([GUID]);
  });

  test("a conflict writes nothing and keeps the tiles dirty; a read-only terrain is refused", async () => {
    const edit = session();
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    edit.markTiles(["1_0"]);
    const saves: SaveRequestBody[] = [];
    const conflict = (): SaveResponseBody => ({ status: "conflict", conflicts: [{ path: DOCUMENT, base: "d000000000000000", current: "e000000000000000" }] });
    const save = createLandscapeSave({ editing, client: client(conflict, saves, []), documentPath: () => DOCUMENT, writable: () => true, readFile: async () => null });
    expect(await save.save()).toMatchObject({ ok: false, conflict: true });
    expect(save.dirty()).toBe(1);
    const readOnly = createLandscapeSave({ editing, client: client(conflict, saves, []), documentPath: () => DOCUMENT, writable: () => false, readFile: async () => null });
    expect((await readOnly.save()).message).toContain("read only");
    expect(saves.length).toBe(1);
  });

  test("a stand-in for a failed read is not readable; a clean session goes when its files change on disk, a dirty one stays", async () => {
    const edit = session(true);
    expect([edit.readable("0_0"), edit.readable("1_0")]).toEqual([true, false]);
    const editing = createTerrainEditing();
    editing.session(GUID, () => edit);
    const save = createLandscapeSave({ editing, client: client(() => ({ status: "saved", warnings: [], files: [] }), [], []), documentPath: () => DOCUMENT, writable: () => true, readFile: async () => null });
    // Its own revisions coming back change nothing.
    expect(await save.diskChanged([{ path: DOCUMENT, revision: "d000000000000000" }])).toEqual([]);
    edit.markTiles(["0_0"]);
    expect(await save.diskChanged([{ path: DOCUMENT, revision: "f000000000000000" }])).toEqual([]);
    expect(editing.sessions().has(GUID)).toBe(true);
    const clean = session();
    const other = createTerrainEditing();
    other.session(GUID, () => clean);
    const changed = new Map([["content/terrain/hill.tiles/0_0.tile.bin", "f000000000000000"]]);
    const watcher = createLandscapeSave({ editing: other, client: client(() => ({ status: "saved", warnings: [], files: [] }), [], []), documentPath: () => DOCUMENT, writable: () => true, readFile: onDisk(changed) });
    expect(await watcher.diskChanged([{ path: "content/terrain/hill.tiles/0_0.tile.bin", revision: "f000000000000000" }])).toEqual([GUID]);
    expect(other.sessions().has(GUID)).toBe(false);
  });
});
