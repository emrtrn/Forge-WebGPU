import * as THREE from "three/webgpu";
import type { GeneratedGround } from "../../engine/terrain/generatedGround.ts";
import { REGIONAL_PAINT_QUADS, REGIONAL_PAINT_SPANS } from "../../engine/terrain/regionalPaint.ts";
import { type SurfaceRegion } from "../../engine/terrain/surfaceRegions.ts";
import { SurfaceRegionIndex } from "../../engine/terrain/surfaceRegionIndex.ts";
import { TerrainPaintBaker } from "./terrainPaintBaker.ts";
import type { EditableTerrain } from "../../engine/terrain/terrainEditing.ts";
import { bakeSplinePaint } from "./roadPaintBake.ts";
import { packPaintPage, samplePaintPage } from "./terrainPaintPage.ts";
import { terrainSourceQueryDef, type TerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import {
  SURFACE_PAGES_PER_LEVEL, SURFACE_PAGE_SIDE, TerrainSurfacePages, surfacePageBounds, surfacePageIndex, surfacePageSize,
  surfaceWrap, type SurfaceBounds, type SurfacePage, type SurfacePageAddress,
} from "../../engine/terrain/terrainSurfacePages.ts";
import { TERRAIN_MAX_LAYERS, type WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";
import { PAINT_READINESS_SIDE, type TerrainRegionalPaintInput } from "../materials/terrainRegionalPaint.ts";

const PAGE_BUDGET = 12;
// A 64-quad road page alone has 4,225 samples. Finish a page atomically,
// then leave further uncached pages in the distance-ranked queue.
const FINE_PAINT_BUDGET_MS = 4;
const FADE_FRAMES = 8;
const LOOKAHEAD_FRAMES = 24;

export class TerrainRegionPaint {
  private readonly def: WorldTerrainDef;
  private baker: TerrainPaintBaker | undefined;
  private ground: GeneratedGround | undefined;
  private readonly pages: TerrainSurfacePages;
  private readonly pageCount: number;
  private readonly index: SurfaceRegionIndex<SurfaceRegion>;
  private readonly source: TerrainRenderSource;
  private readonly local: ReturnType<typeof terrainSourceQueryDef>;
  private readonly keys: ReadonlySet<string>;
  private readonly regions = new Map<string, SurfaceRegion>();
  private readonly sample: Float32Array;
  // World addresses, never atlas slots. Speculation only supplies sample data:
  // the normal queue still decides when a page is committed, uploaded and faded.
  private readonly ahead = new Map<string, { painted: boolean; waiting: boolean; samples?: Float32Array }>();
  private readonly atlas: Uint16Array;
  private readonly occupied: Uint8Array;
  private readonly revisions: Float64Array;
  private readonly ages: Uint8Array;
  private readonly availability = new Uint8Array(PAINT_READINESS_SIDE ** 2 * 4);
  private readonly placed = new THREE.Vector2();
  private paintedPages = 0;
  private uploadedPages = 0;
  private prefetchedPages = 0;
  private reusedPages = 0;
  private fading = false;
  readonly input: TerrainRegionalPaintInput;
  private readonly onReady: ((bounds: SurfaceBounds) => void) | undefined;

  constructor(def: WorldTerrainDef, source: TerrainRenderSource, onReady?: (bounds: SurfaceBounds) => void,
    spans: readonly number[] = REGIONAL_PAINT_SPANS, quads = REGIONAL_PAINT_QUADS) {
    this.onReady = onReady;
    this.def = def;
    this.source = source;
    this.index = new SurfaceRegionIndex(def);
    this.local = terrainSourceQueryDef(source);
    this.keys = new Set(source.keys());
    const vertices = quads + 1;
    const pageValues = vertices ** 2 * TERRAIN_MAX_LAYERS;
    this.pageCount = spans.length * SURFACE_PAGES_PER_LEVEL;
    this.pages = new TerrainSurfacePages(quads * SURFACE_PAGE_SIDE, spans);
    this.sample = new Float32Array(pageValues);
    this.atlas = new Uint16Array(pageValues * this.pageCount);
    this.occupied = new Uint8Array(this.pageCount);
    this.revisions = new Float64Array(this.pageCount);
    this.ages = new Uint8Array(this.pageCount);
    const deltas = new THREE.DataArrayTexture(this.atlas, vertices * 2, vertices, this.pageCount);
    deltas.type = THREE.HalfFloatType;
    deltas.magFilter = deltas.minFilter = THREE.LinearFilter;
    deltas.needsUpdate = true;
    const readiness = new THREE.DataTexture(this.availability, PAINT_READINESS_SIDE, PAINT_READINESS_SIDE);
    readiness.magFilter = readiness.minFilter = THREE.LinearFilter;
    readiness.wrapS = readiness.wrapT = THREE.RepeatWrapping;
    readiness.needsUpdate = true;
    this.input = { deltas, readiness, windows: spans.map(() => new THREE.Vector2()), camera: new THREE.Vector2(), spans, quads };
  }

  /** `area`: the new sources differ from the old ones only there. */
  setRegions(profiles: readonly SurfaceRegion[], area?: readonly SurfaceBounds[], ground?: GeneratedGround): void {
    if (ground !== this.ground) {
      this.baker?.dispose();
      this.baker = undefined;
      this.ground = ground;
      if (ground && typeof Worker !== "undefined") {
        try { this.baker = new TerrainPaintBaker({ def: this.def, ground, quads: this.input.quads }, this.source); }
        catch (error) { console.warn("forge render: paint worker failed to start", error); }
      }
    }
    const next = new Map(profiles.map(region => [region.id, region]));
    for (const id of this.regions.keys()) {
      if (next.has(id)) continue;
      for (const bounds of this.index.remove(id).bounds) this.invalidate(bounds);
      this.regions.delete(id);
    }
    for (const region of next.values()) {
      if (region === this.regions.get(region.id)) continue;
      const { bounds: all } = this.index.upsert(region);
      for (const bounds of area && this.regions.has(region.id) ? area : all) this.invalidate(bounds);
      this.regions.set(region.id, region);
    }
  }

  tileChanged(key: string): void { this.baker?.tileChanged(key); }

  async bakeRoad(terrain: EditableTerrain, id: string, signal: AbortSignal, progress: (done: number, total: number) => void) {
    const baker = this.baker;
    if (!baker) throw new Error("Yol boyası için Worker kullanılamıyor.");
    const { spans } = this.input;
    const { x, y: z } = this.placed;
    return bakeSplinePaint(terrain, id, spans, signal, progress, page => {
      if (baker !== this.baker || x !== this.placed.x || z !== this.placed.y) throw new Error("Arazi değişti. Hazırlamayı yeniden başlatın.");
      const bounds = surfacePageBounds(page, spans);
      const regions = this.regionsFor(page, bounds);
      if (!regions.length) return "empty";
      const result = baker.request(this.pageKey(page), bounds, x, z, regions);
      if (result === undefined || result?.waiting) throw new Error("Yol boyasının kaynakları okunamadı.");
      return result ? "ready" : "pending";
    });
  }

  invalidate(bounds: SurfaceBounds): void {
    this.baker?.invalidate(bounds);
    this.ahead.clear();
    this.pages.markDirty(bounds);
  }

  update(x: number, z: number, originX: number, originZ: number): void {
    if (originX !== this.placed.x || originZ !== this.placed.y) {
      this.placed.set(originX, originZ);
      this.baker?.invalidate();
      this.ahead.clear();
      this.pages.markDirty(null);
    }
    const dx = x - this.input.camera.x, dz = z - this.input.camera.y;
    this.input.camera.set(x, z);
    const uploads = this.uploadedPages;
    let changed = this.pages.update(x, z);
    let work = 0;
    const { spans, quads } = this.input;
    const deadline = quads > 16 ? performance.now() + FINE_PAINT_BUDGET_MS : Infinity;
    let sampled = false;
    for (const page of this.pages.take(this.pageCount)) {
      if (work === PAGE_BUDGET) break;
      const bounds = surfacePageBounds(page, spans);
      const regions = this.regionsFor(page, bounds);
      const ready = regions.length ? this.baker?.request(this.pageKey(page), bounds, originX, originZ, regions) : undefined;
      if (ready === null) continue;
      if (regions.length) {
        const cached = this.ahead.get(this.pageKey(page));
        if (!ready && (!cached || cached.waiting)) {
          if (sampled && quads > 16 && performance.now() >= deadline) continue;
          sampled = true;
        }
        work += 1;
      }
      this.draw(page, bounds, regions, ready);
      changed = true;
    }
    if (this.uploadedPages !== uploads) this.input.deltas.needsUpdate = true;
    if (changed || this.fading) this.publish();
    if (!work && (dx || dz)) this.prepareAhead(x, z, dx, dz);
  }

  private regionsFor(page: SurfacePageAddress, bounds: SurfaceBounds) {
    return this.index.forPage(page, this.input.spans).filter(region => !region.intersects || region.intersects(bounds));
  }

  private samplePage(bounds: SurfaceBounds, regions: readonly SurfaceRegion[]) {
    return regions.length ? samplePaintPage(regions, bounds, this.input.quads, this.local,
      this.source, this.keys, this.placed.x, this.placed.y, this.sample) : { painted: false, waiting: false };
  }

  private prepareAhead(x: number, z: number, dx: number, dz: number): void {
    const { spans } = this.input;
    const edges: { level: number; alongX: boolean; step: number; frames: number }[] = [];
    for (const level of spans.keys()) {
      const size = surfacePageSize(level, spans);
      for (const alongX of [true, false]) {
        const delta = alongX ? dx : dz;
        if (!delta || Math.abs(delta) >= size) continue;
        const pos = alongX ? x : z, step = Math.sign(delta);
        const boundary = (Math.floor(pos / size) + Number(step > 0)) * size;
        const frames = (boundary - pos) / delta;
        if (frames <= LOOKAHEAD_FRAMES) edges.push({ level, alongX, step, frames });
      }
    }
    // Keep spare work small even on the finer profiles. A reversal or
    // teleport falls back to the normal same-frame demand path.
    let budget = this.input.quads <= 16 ? 2 : 1;
    for (const { level, alongX, step } of edges.sort((a, b) => a.frames - b.frames)) {
      const win = this.pages.window(level)!;
      const outer = step > 0 ? SURFACE_PAGE_SIDE : -1;
      for (let i = 0; i < SURFACE_PAGE_SIDE; i++) {
        const page = { level, x: win.x + (alongX ? outer : i), z: win.z + (alongX ? i : outer) };
        const key = this.pageKey(page);
        if (this.ahead.has(key)) continue;
        const bounds = surfacePageBounds(page, spans);
        const regions = this.regionsFor(page, bounds);
        if (regions.length && this.baker?.request(key, bounds, this.placed.x, this.placed.y, regions, true) === null) continue;
        const result = this.samplePage(bounds, regions);
        if (this.ahead.size >= 2 * SURFACE_PAGE_SIDE * spans.length) this.ahead.delete(this.ahead.keys().next().value!);
        this.ahead.set(key, result.painted ? { ...result, samples: this.sample.slice() } : result);
        if (regions.length) {
          this.prefetchedPages++;
          if (--budget === 0) return;
        }
      }
    }
  }

  private pageKey({ level, x, z }: SurfacePageAddress): string { return level + ":" + x + ":" + z; }

  private draw(page: SurfacePage, bounds: SurfaceBounds, regions: readonly SurfaceRegion[], ready?: { data: Uint16Array; waiting: boolean }): void {
    const index = surfacePageIndex(page), key = this.pageKey(page);
    const prepared = this.ahead.get(key);
    this.ahead.delete(key);
    if (prepared && !prepared.waiting && regions.length) this.reusedPages++;
    const result = ready ? { painted: ready.data.length > 0, waiting: ready.waiting }
      : prepared && !prepared.waiting ? prepared : this.samplePage(bounds, regions);
    const samples = prepared?.samples ?? this.sample;
    this.pages.commit(page, result.waiting);
    if (result.waiting) return;
    if (regions.length) this.paintedPages += 1;
    if (!result.painted && !this.occupied[index]) return;
    const from = index * this.sample.length;
    if (result.painted) {
      if (ready) this.atlas.set(ready.data, from);
      else packPaintPage(samples, this.input.quads, this.atlas.subarray(from, from + samples.length));
    } else this.atlas.fill(0, from, from + this.sample.length);
    if (!result.painted) this.onReady?.(bounds);
    this.occupied[index] = Number(result.painted);
    this.input.deltas.addLayerUpdate(index);
    this.uploadedPages += 1;
  }

  private publish(): void {
    this.fading = false;
    const { spans } = this.input;
    for (let i = 0; i < this.pageCount; i += 1) {
      const revision = this.pages.readyPage(i)?.revision ?? 0;
      const age = revision === this.revisions[i] ? this.ages[i]! + 1 : this.occupied[i] ? 1 : FADE_FRAMES;
      // Refresh the mesh rim once the terrain's paint has settled, not on every fade frame.
      if (revision && this.occupied[i] && age === FADE_FRAMES && this.onReady) {
        this.onReady(surfacePageBounds(this.pages.readyPage(i)!, spans));
      }
      this.ages[i] = revision ? Math.min(age, FADE_FRAMES) : 0;
      if (revision && age < FADE_FRAMES) this.fading = true;
      this.revisions[i] = revision;
    }
    let changed = false;
    for (const level of spans.keys()) {
      const window = this.pages.window(level)!;
      const size = surfacePageSize(level, spans);
      this.input.windows[level]!.set(window.x * size, window.z * size);
      const ageAt = (x: number, z: number) => {
        const index = surfacePageIndex({ level, x, z });
        const page = this.pages.readyPage(index);
        return page?.x === x && page.z === z ? this.ages[index]! : 0;
      };
      for (let j = 0; j < PAINT_READINESS_SIDE; j += 1) {
        for (let i = 0; i < PAINT_READINESS_SIDE; i += 1) {
          const x = window.x + Math.floor(i / 2), z = window.z + Math.floor(j / 2);
          const west = x - Number(i % 2 === 0), north = z - Number(j % 2 === 0);
          const age = Math.min(ageAt(x, z), ageAt(west, z), ageAt(x, north), ageAt(west, north));
          const u = surfaceWrap(window.x * 2 + i, PAINT_READINESS_SIDE);
          const v = surfaceWrap(window.z * 2 + j, PAINT_READINESS_SIDE);
          const offset = (v * PAINT_READINESS_SIDE + u) * 4 + level;
          const value = Math.round(age * 255 / FADE_FRAMES);
          if (this.availability[offset] !== value) changed = true;
          this.availability[offset] = value;
        }
      }
    }
    if (changed) this.input.readiness.needsUpdate = true;
  }

  get stats() {
    return { ...this.pages.stats, painted: this.paintedPages, uploaded: this.uploadedPages,
      prefetched: this.prefetchedPages + (this.baker?.stats.prefetched ?? 0), reused: this.reusedPages + (this.baker?.stats.reused ?? 0),
      workerPages: this.baker?.stats.workerPages ?? 0, cached: this.baker?.stats.cached ?? 0 };
  }

  dispose(): void {
    this.baker?.dispose();
    this.input.deltas.dispose();
    this.input.readiness.dispose();
  }
}
