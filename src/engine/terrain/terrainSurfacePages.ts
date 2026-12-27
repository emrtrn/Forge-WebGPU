// Camera windows for the visual terrain surface cache (TGE.2).
// World pages are anchored at zero and keep their physical address as a window moves.

export const SURFACE_LEVEL_SPANS = [64, 256] as const;
export const SURFACE_PAGE_SIDE = 8;
export const SURFACE_PAGES_PER_LEVEL = SURFACE_PAGE_SIDE ** 2;

export interface SurfaceBounds {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

export interface SurfacePageAddress {
  readonly level: number;
  readonly x: number;
  readonly z: number;
}

export interface SurfacePage extends SurfacePageAddress {
  readonly revision: number;
}

interface PageState {
  page: SurfacePage;
  drawnRevision: number;
  dirty: boolean;
  waiting: boolean;
}

export function surfacePageSize(level: number, spans: readonly number[] = SURFACE_LEVEL_SPANS): number {
  return spans[level]! / SURFACE_PAGE_SIDE;
}

export function surfaceWrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

/** Index in consecutive 64-entry page tables. */
export function surfacePageIndex({ level, x, z }: SurfacePageAddress): number {
  return level * SURFACE_PAGES_PER_LEVEL + surfaceWrap(z, SURFACE_PAGE_SIDE) * SURFACE_PAGE_SIDE + surfaceWrap(x, SURFACE_PAGE_SIDE);
}

export function surfacePageBounds(page: SurfacePageAddress, spans?: readonly number[]): SurfaceBounds {
  const size = surfacePageSize(page.level, spans);
  return { minX: page.x * size, minZ: page.z * size, maxX: (page.x + 1) * size, maxZ: (page.z + 1) * size };
}

export class TerrainSurfacePages {
  private readonly resolution: number;
  private readonly spans: readonly number[];
  private readonly slots: (PageState | undefined)[];
  private readonly windows: (SurfacePageAddress | undefined)[] = [];
  private centerX = 0;
  private centerZ = 0;
  private revision = 0;
  private drawn = 0;
  private invalidated = 0;

  constructor(resolution: number, spans: readonly number[] = SURFACE_LEVEL_SPANS) {
    this.resolution = resolution;
    this.spans = spans;
    this.slots = Array(spans.length * SURFACE_PAGES_PER_LEVEL).fill(undefined);
  }

  /** Returns whether the page table or either window moved. */
  update(centerX: number, centerZ: number): boolean {
    if (!Number.isFinite(centerX) || !Number.isFinite(centerZ)) return false;
    this.centerX = centerX;
    this.centerZ = centerZ;
    let changed = false;
    for (let level = 0; level < this.spans.length; level += 1) {
      const size = surfacePageSize(level, this.spans);
      const x = Math.floor(centerX / size) - SURFACE_PAGE_SIDE / 2;
      const z = Math.floor(centerZ / size) - SURFACE_PAGE_SIDE / 2;
      const window = this.windows[level];
      if (window?.x === x && window.z === z) continue;
      this.windows[level] = { level, x, z };
      changed = true;
      for (let dz = 0; dz < SURFACE_PAGE_SIDE; dz += 1) {
        for (let dx = 0; dx < SURFACE_PAGE_SIDE; dx += 1) {
          const address = { level, x: x + dx, z: z + dz };
          const index = surfacePageIndex(address);
          const previous = this.slots[index];
          if (previous?.page.x === address.x && previous.page.z === address.z) continue;
          if (previous) this.invalidated += 1;
          this.slots[index] = { page: { ...address, revision: ++this.revision }, drawnRevision: 0, dirty: true, waiting: false };
        }
      }
    }
    return changed;
  }

  /** Dirties pages touching the rect plus a texel of filter reach, including parked pages. */
  markDirty(bounds: SurfaceBounds | null): boolean {
    let changed = false;
    for (const state of this.slots) {
      if (!state) continue;
      const { page } = state;
      const rect = surfacePageBounds(page, this.spans);
      const pad = this.spans[page.level]! / this.resolution;
      if (bounds && (bounds.maxX + pad < rect.minX || bounds.minX - pad > rect.maxX
        || bounds.maxZ + pad < rect.minZ || bounds.minZ - pad > rect.maxZ)) continue;
      if (state.drawnRevision === page.revision) {
        this.invalidated += 1;
        changed = true;
      }
      state.page = { ...page, revision: ++this.revision };
      state.dirty = true;
      state.waiting = false;
    }
    return changed;
  }

  take(budget: number): SurfacePage[] {
    if (budget < 1) return [];
    const ranked: { page: SurfacePage; distance: number }[] = [];
    for (const state of this.slots) {
      if (!state?.dirty || state.waiting) continue;
      const { page } = state;
      const size = surfacePageSize(page.level, this.spans);
      const distance = ((page.x + 0.5) * size - this.centerX) ** 2 + ((page.z + 0.5) * size - this.centerZ) ** 2;
      ranked.push({ page, distance });
    }
    return ranked.sort((a, b) => a.distance - b.distance || a.page.level - b.page.level).slice(0, budget).map(({ page }) => page);
  }

  /** A partial draw is current at its covered texels, and waits for an upload before being taken again. */
  commit(page: SurfacePage, waiting = false): boolean {
    const state = this.slots[surfacePageIndex(page)];
    if (!state || !state.dirty || state.waiting || state.page.revision !== page.revision
      || state.page.x !== page.x || state.page.z !== page.z) return false;
    state.drawnRevision = page.revision;
    state.dirty = waiting;
    state.waiting = waiting;
    this.drawn += 1;
    return true;
  }

  window(level: number): SurfacePageAddress | undefined {
    return this.windows[level];
  }

  validPage(index: number): SurfacePage | undefined {
    const state = this.slots[index];
    return state && state.drawnRevision === state.page.revision ? state.page : undefined;
  }

  /**
   * What the page's slot was last drawn with, its content changed since or not: a slot keeps its address until the
   * window moves on, so a reader sees the old ground until the new draw replaces it.
   */
  shownPage(index: number): SurfacePage | undefined {
    const state = this.slots[index];
    return state?.drawnRevision ? state.page : undefined;
  }

  /** Unlike a partial draw, a complete page can be filtered across its full area. */
  readyPage(index: number): SurfacePage | undefined {
    return this.slots[index]?.waiting ? undefined : this.validPage(index);
  }

  get stats() {
    let pending = 0;
    let missing = 0;
    for (const state of this.slots) {
      if (state?.dirty) pending += 1;
      if (state && (state.drawnRevision !== state.page.revision || state.waiting)) missing += 1;
    }
    return { drawn: this.drawn, pending, invalidated: this.invalidated, missing };
  }
}
