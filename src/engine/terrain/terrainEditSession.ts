// The edit state of one World Terrain in the editor (plan 5d step 2, decision
// 3). Adapted from Forge WebGL src/editor/terrainStore.ts
// (WorldTerrainEditSession) @ forge-webgl-final (04b5fb23): the bookkeeping,
// without the IO (the editor writes through the save service).
//
// - `world` holds the editable tiles. In the editor a terrain still streams
//   (5a step 2): the render binding's stream writes `world.tiles`; a tile
//   edited this session is pinned there (`touched`) and its edited data kept
//   in `edited`, so a rebuilt binding or a reload from disk never replaces it.
// - Each tile remembers the height format and the revision it was read with
//   (`files`), the document and the far map theirs: a save writes a tile in
//   its own format and names the revision it read (a 409 when another writer
//   changed it since).
// - Revisions per tile count edits (dabs, undo, redo): a save acknowledges
//   only the tiles not edited again while it was writing.
// - A tile the stream filled in after a failed read (a flat stand-in) is not
//   the one on disk: `readable` refuses it, so it is never sculpted or saved.
// - The grid may change (5d step 4, Expand and its undo): `replaceTerrain`
//   swaps the definition and every tile. A tile with no file yet is `created`
//   (a save writes it as new); a file the session read whose tile the
//   definition no longer lists is stale (a save deletes it).
// - The generated river bed and road surface (Yuzey.8) outlive an edit: where a
//   vertex differs from the tile as read they give way to the saved ground
//   (editedGround.ts), so an undo brings them back. They belong to one grid,
//   layer list and set of splines: another definition leaves them out, and a
//   tile changed without its patches, or read at another revision, ends them.

import { editedRiverGround, editedRoadGround, editedTileVertices } from "./editedGround.ts";
import type { RiverGround } from "./riverGround.ts";
import type { RiverSurfaceFile } from "./riverSurfaceFile.ts";
import { roadGroundSignature, type RoadGround } from "./roadGround.ts";
import type { RoadSurfaceFile } from "./roadSurfaceFile.ts";
import { captureTerrainTileRect, writeTerrainTileRect, type TerrainEditWorld, type TerrainPatchValues, type TerrainUndoPatch } from "./terrainEdit.ts";
import type { TerrainGlobalAttributes } from "./terrainRenderSource.ts";
import type { TerrainHeightFormat } from "./terrainTileCodec.ts";
import type { TerrainTileData } from "./terrainTypes.ts";
import { captureWorldTerrainSave, type WorldTerrainSaveSnapshot } from "./worldTerrainSave.ts";

/** A tile as it was read from disk. */
export interface TerrainTileFile {
  readonly format: TerrainHeightFormat;
  /** The revision the file had when read; null when the reader could not tell (then a save is refused). */
  revision: string | null;
  /** The object read: a different one in the world is a stand-in, not this file. */
  tile: TerrainTileData;
  /** Made here, not on disk yet: a save writes it as a new file. */
  created?: boolean;
}

/** The generated detail saved beside the tiles. */
export interface GeneratedSurface {
  readonly roadSurface?: RoadSurfaceFile | undefined;
  readonly riverSurface?: RiverSurfaceFile | undefined;
}

const NO_SURFACE: GeneratedSurface = {};

/** What one save writes, captured before any await. */
export interface TerrainSaveCapture {
  readonly snapshot: WorldTerrainSaveSnapshot;
  /** Tile key -> its edit revision at capture. */
  readonly tiles: ReadonlyMap<string, number>;
  readonly definition: number;
  /** Files on disk whose tiles the definition no longer lists (an undone Expand): key -> revision read. */
  readonly deletes: ReadonlyMap<string, string>;
  /** The generated detail left by the edits, with the tile revisions known before this save. */
  readonly generated: GeneratedSurface;
}

export class TerrainEditSession {
  readonly world: TerrainEditWorld;
  /** Tiles as read from disk, by key. */
  readonly files = new Map<string, TerrainTileFile>();
  /** Tiles edited this session, by key: their live data (kept across binding rebuilds). */
  readonly edited = new Map<string, TerrainTileData>();
  /** Revision of the definition document when read; null when unknown. */
  documentRevision: string | null;
  /** Revision of the far map part when read; null when it did not exist or is unknown. */
  globalRevision: string | null;
  /** Immutable generation snapshot. Landscape saves never write or delete this part. */
  geologyAnalysis: { bytes: Uint8Array; revision: string | null } | null = null;
  roadSurfaceRevision: string | null = null;
  riverSurfaceRevision: string | null = null;
  /** The far map the editor keeps current per dab; null until a view gives one. */
  global: TerrainGlobalAttributes | null = null;
  private readonly revisions = new Map<string, number>();
  private readonly saved = new Map<string, number>();
  private definitionRevision = 0;
  private savedDefinitionRevision = 0;
  private generated: GeneratedSurface | null = null;
  private generatedSignature = 0;
  /** Revisions the generated detail belongs to, by tile; `accepted` also has those of a save on its way. */
  private readonly generatedTiles = new Map<string, string>();
  private readonly accepted = new Set<string>();
  /** Edited tiles as they were read, while there is generated detail to compare them for. */
  private readonly originals = new Map<string, TerrainPatchValues>();
  private readonly masks = new Map<string, { readonly revision: number; readonly mask: Uint8Array | null }>();
  private shown: { revision: number; surface: GeneratedSurface } | null = null;
  private fits = { definition: 0, value: true };

  constructor(world: TerrainEditWorld, revisions: { readonly document: string | null; readonly global: string | null }) {
    this.world = world;
    this.documentRevision = revisions.document;
    this.globalRevision = revisions.global;
  }

  /** A tile read from disk (by the stream or at once). */
  recordTile(key: string, tile: TerrainTileData, format: TerrainHeightFormat, revision: string | null): void {
    this.files.set(key, { format, revision, tile });
    if (this.generated && revision !== null && !this.accepted.has(`${key}@${revision}`)) this.dropGenerated();
  }

  /** The generated detail read with the definition; asked for once, before any edit. */
  setGenerated({ roadSurface, riverSurface }: GeneratedSurface): void {
    const part = riverSurface ?? roadSurface;
    if (!part) return;
    this.generated = { roadSurface, riverSurface };
    this.generatedSignature = roadGroundSignature(this.world.def);
    for (const [key, revision] of Object.entries(part.tileRevisions)) {
      this.acceptTile(key, revision);
      this.generatedTiles.set(key, revision);
    }
  }

  /** A save is about to write tile `key` at `revision`: reading it back does not end the generated detail. */
  acceptTile(key: string, revision: string): void {
    this.accepted.add(`${key}@${revision}`);
  }

  private dropGenerated(): void {
    this.generated = null;
    this.originals.clear();
    this.masks.clear();
  }

  /** The definition is still the one the generated detail was made for (a stroke never changes that). */
  get keepsGenerated(): boolean {
    if (!this.generated) return false;
    if (this.fits.definition !== this.definitionRevision) {
      this.fits = { definition: this.definitionRevision, value: roadGroundSignature(this.world.def) === this.generatedSignature };
    }
    return this.fits.value;
  }

  /** The generated detail the live tiles leave. Parts keep their identity until an edit changes them. */
  generatedSurface(): GeneratedSurface {
    const { generated } = this;
    if (!generated) return NO_SURFACE;
    if (this.shown?.revision === this.geometryRevision) return this.shown.surface;
    let surface = NO_SURFACE;
    if (this.keepsGenerated) {
      const edited = new Map<string, Uint8Array>();
      for (const [key, original] of this.originals) {
        const revision = this.revisions.get(key)!, tile = this.edited.get(key)!;
        let entry = this.masks.get(key);
        if (entry?.revision !== revision) this.masks.set(key, entry = { revision, mask: editedTileVertices(original, tile) });
        if (entry.mask) edited.set(key, entry.mask);
      }
      const { roadSurface: road, riverSurface: river } = generated, last = this.shown?.surface;
      const bed = river && editedRiverGround(river.ground, edited);
      const roads = road && editedRoadGround(this.world.def, road.ground, edited);
      const parts = {
        roadSurface: !roads ? undefined : last?.roadSurface && sameRoads(last.roadSurface.ground, roads) ? last.roadSurface : { ...road!, ground: roads },
        riverSurface: !bed ? undefined : last?.riverSurface && sameBed(last.riverSurface.ground, bed) ? last.riverSurface : { ...river!, ground: bed },
      };
      surface = last && parts.roadSurface === last.roadSurface && parts.riverSurface === last.riverSurface ? last : parts;
    }
    this.shown = { revision: this.geometryRevision, surface };
    return surface;
  }

  /**
   * Replaces the definition and every tile (Expand, its undo / redo): all of
   * them become edited, dirty and pinned; a tile with no file is recorded as
   * created in `format`. Files the session read keep their revisions.
   */
  replaceTerrain(def: TerrainEditWorld["def"], tiles: ReadonlyMap<string, TerrainTileData>, format: TerrainHeightFormat): void {
    this.world.def = def;
    this.world.tiles.clear();
    this.edited.clear();
    for (const [key, tile] of tiles) {
      this.world.tiles.set(key, tile);
      const file = this.files.get(key);
      if (!file) this.files.set(key, { format, revision: null, tile, created: true });
      else file.tile = tile;
    }
    this.markTiles(tiles.keys());
    this.markDefinitionDirty();
  }

  /** Files the definition no longer lists, on disk: key -> revision read. */
  staleFiles(): Map<string, string> {
    const listed = new Set(this.world.def.tiles.map((tile) => tile.key));
    const stale = new Map<string, string>();
    for (const [key, file] of this.files) if (!listed.has(key) && !file.created && file.revision !== null) stale.set(key, file.revision);
    return stale;
  }

  /** The tile in the world is the one read from disk, or one edited here: it may be sculpted and saved. */
  readable(key: string): boolean {
    const tile = this.world.tiles.get(key);
    if (!tile) return false;
    return this.edited.get(key) === tile || this.files.get(key)?.tile === tile;
  }

  /** Edited this session (saved or not): its data lives only here or in the undo history. */
  touched(key: string): boolean {
    return this.revisions.has(key);
  }

  /**
   * Tiles changed (a dab, an undo): they become dirty and pinned. `change` is
   * what was written to them; without it the tile's former ground is unknown
   * and the generated detail ends.
   */
  markTiles(keys: Iterable<string>, change?: { readonly patches: readonly TerrainUndoPatch[]; readonly side: "before" | "after" }): void {
    for (const key of keys) {
      if (this.generated && !this.originals.has(key)) this.keepOriginal(key, change);
      this.geometryRevision += 1;
      this.revisions.set(key, (this.revisions.get(key) ?? 0) + 1);
      const tile = this.world.tiles.get(key);
      if (tile) this.edited.set(key, tile);
    }
  }

  /** The tile as it was before `change`, undone on a copy. */
  private keepOriginal(key: string, change: Parameters<TerrainEditSession["markTiles"]>[1]): void {
    const tile = this.world.tiles.get(key);
    const patches = change?.patches.filter((patch) => patch.key === key) ?? [];
    if (!tile || patches.length === 0) return this.dropGenerated();
    const copy = { ...tile, ...captureTerrainTileRect(tile, { x0: 0, z0: 0, x1: tile.size - 1, z1: tile.size - 1 }, !!tile.weatherPaint) };
    const written = change!.side === "after";
    for (const patch of written ? patches.reverse() : patches) writeTerrainTileRect(copy, patch.rect, written ? patch.before : patch.after);
    this.originals.set(key, { heights: copy.heights, weights: copy.weights });
  }

  markDefinitionDirty(): void {
    this.definitionRevision += 1;
    this.geometryRevision += 1;
  }

  private geometryRevision = 0;

  /** The live bed and spline generation, including undo and unsaved edits. */
  get waterRevision(): number { return this.geometryRevision; }

  /** Edited tiles not saved since, among those the definition lists. */
  dirtyKeys(): string[] {
    const listed = new Set(this.world.def.tiles.map((tile) => tile.key));
    return [...this.revisions].filter(([key, revision]) => listed.has(key) && this.saved.get(key) !== revision).map(([key]) => key);
  }

  get dirty(): boolean {
    return this.definitionRevision !== this.savedDefinitionRevision || this.dirtyKeys().length > 0 || this.staleFiles().size > 0;
  }

  /** Height formats of the tiles read (a save keeps each tile's own). */
  formats(): Map<string, TerrainHeightFormat> {
    return new Map([...this.files].map(([key, file]) => [key, file.format]));
  }

  /** Snapshot now (before any await): the dirty tiles, the far map and the definition; null when clean. */
  capture(): TerrainSaveCapture | null {
    const keys = this.dirtyKeys();
    const deletes = this.staleFiles();
    if (keys.length === 0 && deletes.size === 0 && this.definitionRevision === this.savedDefinitionRevision) return null;
    const snapshot = captureWorldTerrainSave(this.world, keys, this.formats(), this.global ?? undefined);
    // The definition names only the generated parts this save writes again for its tiles.
    const { roadSurface, riverSurface } = this.generatedSurface();
    const tileRevisions = Object.fromEntries(this.generatedTiles);
    if (!roadSurface) delete snapshot.def.regionalRoads;
    if (!riverSurface) delete snapshot.def.regionalRivers;
    const generated = {
      ...(roadSurface ? { roadSurface: { ...roadSurface, tileRevisions } } : {}),
      ...(riverSurface ? { riverSurface: { ...riverSurface, tileRevisions } } : {}),
    };
    return { generated, snapshot, tiles: new Map(keys.map((key) => [key, this.revisions.get(key)!] as const)), definition: this.definitionRevision, deletes };
  }

  /**
   * The capture's files are on disk with these revisions (tile key, `document`,
   * `global`, the generated parts; a missing one is unchanged). Later tile headers use the saved
   * height range; tiles edited again since the capture stay dirty.
   */
  acknowledge(capture: TerrainSaveCapture, revisions: { readonly document?: string | null; readonly global?: string | null; readonly roads?: string; readonly rivers?: string; readonly tiles?: ReadonlyMap<string, string | null> }): void {
    this.world.def.heightMin = capture.snapshot.def.heightMin;
    this.world.def.heightMax = capture.snapshot.def.heightMax;
    if (revisions.document !== undefined) this.documentRevision = revisions.document;
    if (revisions.global !== undefined) this.globalRevision = revisions.global;
    if (revisions.roads !== undefined) this.roadSurfaceRevision = revisions.roads;
    if (revisions.rivers !== undefined) this.riverSurfaceRevision = revisions.rivers;
    for (const [key, revision] of revisions.tiles ?? []) {
      if (revision !== null && this.generated) {
        this.acceptTile(key, revision);
        this.generatedTiles.set(key, revision);
      }
      const file = this.files.get(key);
      if (file) {
        file.revision = revision;
        delete file.created;
      }
    }
    for (const key of capture.deletes.keys()) this.files.delete(key);
    if (this.definitionRevision === capture.definition) this.savedDefinitionRevision = capture.definition;
    for (const [key, revision] of capture.tiles) {
      if (this.revisions.get(key) === revision) this.saved.set(key, revision);
    }
  }
}

/** The rows follow from the vertices the edits hold. */
function sameRoads(a: RoadGround, b: RoadGround): boolean {
  return a === b || JSON.stringify(a.protectedVertices) === JSON.stringify(b.protectedVertices);
}

function sameBed(a: RiverGround, b: RiverGround): boolean {
  if (a === b) return true;
  const same = <T extends Int16Array | Uint16Array>(x: ReadonlyMap<number, T> | undefined, y: ReadonlyMap<number, T> | undefined) =>
    x?.size === y?.size && [...x ?? []].every(([key, block]) => {
      const other = y!.get(key);
      return other === block || (other !== undefined && block.every((value, i) => value === other[i]));
    });
  return same(a.blocks, b.blocks) && same(a.paint?.blocks, b.paint?.blocks);
}
