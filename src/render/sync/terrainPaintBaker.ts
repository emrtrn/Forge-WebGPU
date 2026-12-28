import type { TerrainRenderSource } from "../../engine/terrain/terrainRenderSource.ts";
import type { SurfaceBounds } from "../../engine/terrain/terrainSurfacePages.ts";
import { tileKey, type TerrainTileData } from "../../engine/terrain/terrainTypes.ts";
import type { PaintSetup, PaintRequest, PaintReply } from "./terrainPaintWorker.ts";

const MAX_TILES = 64;
const MAX_PENDING = 12;
const MAX_PAGES = 480; // 31 MiB at 64 quads. Empty pages also count.
type Ready = { data: Uint16Array; waiting: boolean };
interface Page { bounds: SurfaceBounds; ready?: Ready; speculative: boolean }

/** World-space pages, independent of the moving texture slots. A result can only
 * finish its original entry. Edits evict even in-flight entries before reuse. */
export class TerrainPaintBaker {
  private readonly worker: Worker;
  private readonly source: TerrainRenderSource;
  private readonly pages = new Map<string, Page>();
  private readonly sent = new Map<string, TerrainTileData>();
  private readonly pending = new Map<number, Page>();
  private readonly removed = new Set<string>();
  private serial = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  readonly stats = { workerPages: 0, cached: 0, reused: 0, prefetched: 0 };

  constructor(setup: PaintSetup, source: TerrainRenderSource) {
    this.source = source;
    const worker = this.worker = new Worker(new URL("./terrainPaintWorker.ts", import.meta.url), { type: "module" });
    worker.onerror = event => this.fail(event.message);
    worker.onmessageerror = () => this.fail("invalid page");
    worker.onmessage = ({ data }: MessageEvent<PaintReply>) => {
      if ("error" in data) return this.fail(data.error);
      const page = this.pending.get(data.id);
      if (!page) return;
      this.pending.delete(data.id);
      this.watch();
      page.ready = data;
      if (data.cached) this.stats.cached++;
      else this.stats.workerPages++;
    };
    try { worker.postMessage(setup); }
    catch (error) { this.fail(error); }
  }

  private watch() {
    clearTimeout(this.timer);
    if (this.pending.size) this.timer = setTimeout(() => this.fail("page timeout"), 10_000);
  }

  private fail(error: unknown) {
    if (!this.stopped) console.warn("forge render: paint worker unavailable, using local sampler", error);
    this.dispose();
  }

  invalidate(bounds?: SurfaceBounds) {
    if (!bounds) this.pages.clear();
    else for (const [key, page] of this.pages) {
      const b = page.bounds;
      if (bounds.maxX >= b.minX && bounds.minX <= b.maxX && bounds.maxZ >= b.minZ && bounds.minZ <= b.maxZ) this.pages.delete(key);
    }
  }

  tileChanged(key: string) {
    if (this.sent.delete(key)) this.removed.add(key);
  }

  /** undefined: synchronous fallback. null: queued or waiting for capacity. */
  request(key: string, bounds: SurfaceBounds, ox: number, oz: number, regions: readonly { id: string }[], speculative = false): Ready | null | undefined {
    if (this.stopped) return undefined;
    const entry = this.pages.get(key);
    if (entry) {
      if (!entry.ready || speculative) return null;
      this.pages.delete(key);
      if (!entry.ready.waiting) {
        this.pages.set(key, entry);
        if (entry.speculative) this.stats.reused++;
        entry.speculative = false;
      }
      return entry.ready;
    }
    if (this.pending.size >= (speculative ? 3 : MAX_PENDING)) return null;
    const page: Page = { bounds, speculative };
    const job: PaintRequest = { id: ++this.serial, bounds, ox, oz, regions: regions.map(region => region.id),
      tiles: [], changed: [], removed: [...this.removed] };
    this.removed.clear();
    // Include both owners of a seam. Never transfer or detach the live terrain.
    const span = this.source.tileQuads * this.source.spacing;
    const x0 = Math.max(0, Math.ceil((bounds.minX - ox) / span) - 1);
    const z0 = Math.max(0, Math.ceil((bounds.minZ - oz) / span) - 1);
    const x1 = Math.min(this.source.tilesX - 1, Math.floor((bounds.maxX - ox) / span));
    const z1 = Math.min(this.source.tilesZ - 1, Math.floor((bounds.maxZ - oz) / span));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const name = tileKey(x, z), tile = this.source.tile(x, z);
      job.tiles.push(name);
      const old = this.sent.get(name);
      this.sent.delete(name);
      if (!tile) {
        if (old) job.removed.push(name);
        continue;
      }
      if (tile !== old) job.changed.push({ x, z, size: tile.size, layerCount: tile.layerCount, weights: tile.weights });
      this.sent.set(name, tile);
    }
    while (this.sent.size > MAX_TILES) {
      const first = this.sent.keys().next().value!;
      this.sent.delete(first);
      this.removed.add(first);
    }
    if (this.pages.size >= MAX_PAGES) this.pages.delete(this.pages.keys().next().value!);
    this.pages.set(key, page);
    this.pending.set(job.id, page);
    if (speculative) this.stats.prefetched++;
    if (this.pending.size === 1) this.watch();
    try { this.worker.postMessage(job); }
    catch (error) { this.fail(error); return undefined; }
    return null;
  }

  dispose() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.worker.terminate();
    this.pending.clear();
    this.pages.clear();
    this.sent.clear();
    this.removed.clear();
  }
}
