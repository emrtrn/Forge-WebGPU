// The tyre tread left in runtime tracks. A cell of the track field (12.5 cm) is wider than a lug, so it keeps no
// pattern: it keeps how the last tyre stood on it (heading, lug phase, place across the tyre, tyre width), and the
// lit pass draws the lugs from that at pixel size (render/materials/trackTread.ts). One layer for soil and snow: a
// tyre presses one of them. Presentation only: never touches the field's depth, physics or save state, so a loaded
// game keeps its ruts without their tread.

import type { DeformationDirtyRect } from "./deformationField.ts";

/** Widest half width (m) a cell holds. */
export const TREAD_HALF_WIDTH_RANGE = 0.64;
/** Length (m) of one lug and its gap along the tyre, per metre of half width. */
export const TREAD_PITCH = 0.62;
/** Rectangles kept until they are taken; past it one takes their place. */
const DIRTY_LIMIT = 16;

const mod = (value: number, size: number): number => ((value % size) + size) % size;

/**
 * Four bytes per cell in the field's toroidal order: heading (a turn over 256, from +Z towards +X), lug phase at the
 * cell's centre (a pitch over 256), place across the tyre (-1..1 over 1..255), half width over
 * {@link TREAD_HALF_WIDTH_RANGE}; a half width of 0 has no tread.
 */
export class TerrainTread {
  /** An upload view: callers must not mutate it. */
  readonly cells: Uint8Array;
  readonly cellsPerSide: number;
  private minX = 0;
  private minZ = 0;
  private dirty: DeformationDirtyRect[] = [];
  /** Stored bounds of the cells printed since the last take. */
  private print: { x0: number; y0: number; x1: number; y1: number } | null = null;

  constructor(cellsPerSide: number) {
    this.cellsPerSide = cellsPerSide;
    this.cells = new Uint8Array(cellsPerSide ** 2 * 4);
  }

  /** Follows the field's window: the cells that enter hold no tread. */
  setOrigin(minX: number, minZ: number): void {
    const size = this.cellsPerSide, dx = minX - this.minX, dz = minZ - this.minZ;
    if (dx === 0 && dz === 0) return;
    // Opposite edges share storage, so the lower edge names the strip in either direction.
    const x = Math.min(minX, this.minX), z = Math.min(minZ, this.minZ);
    this.minX = minX;
    this.minZ = minZ;
    for (let i = 0; i < Math.min(size, Math.abs(dx)); i += 1) this.clearLine(mod(x + i, size), true);
    for (let i = 0; i < Math.min(size, Math.abs(dz)); i += 1) this.clearLine(mod(z + i, size), false);
  }

  /**
   * How a tyre standing at `at` marks a cell of the field, for `stampWheel`'s `onCell`. `rolled`: the metres it has
   * gone along its heading, so the lugs stay put on the ground while it rolls. `clean` false (it spins, or slides
   * sideways) wipes the tread instead.
   */
  tyre(at: readonly [number, number], heading: number, width: number, rolled: number, clean = true): (index: number, x: number, z: number) => void {
    const size = Math.round(Math.min(1, width / 2 / TREAD_HALF_WIDTH_RANGE) * 255);
    if (!clean || !(size > 0) || !Number.isFinite(heading) || !Number.isFinite(rolled)) return this.wipe;
    // The shader knows only the stored width.
    const half = size / 255 * TREAD_HALF_WIDTH_RANGE;
    const turn = Math.round(heading / (2 * Math.PI) * 256) & 255;
    const sin = Math.sin(heading), cos = Math.cos(heading);
    return (index, x, z) => {
      const dx = x - at[0], dz = z - at[1];
      const across = Math.max(-1, Math.min(1, (dx * cos - dz * sin) / half));
      const phase = (rolled + dx * sin + dz * cos) / (half * TREAD_PITCH);
      this.write(index, turn, Math.floor((phase - Math.floor(phase)) * 256) & 255, 128 + Math.round(across * 127), size);
    };
  }

  /** Wipes a cell's tread (an `onCell` too: a crater, a tyre that spins). */
  readonly wipe = (index: number): void => this.write(index, 0, 0, 0, 0);

  /** Texel rectangles changed since the last call. */
  takeDirty(): DeformationDirtyRect[] {
    const rects = this.dirty, print = this.print;
    this.dirty = [];
    this.print = null;
    if (print) rects.push({ x: print.x0, y: print.y0, width: print.x1 - print.x0 + 1, height: print.y1 - print.y0 + 1 });
    return rects;
  }

  private write(index: number, heading: number, phase: number, across: number, width: number): void {
    const { cells } = this, at = index * 4;
    if (cells[at + 3] === width && (width === 0
      || (cells[at] === heading && cells[at + 1] === phase && cells[at + 2] === across))) return;
    cells[at] = heading;
    cells[at + 1] = phase;
    cells[at + 2] = across;
    cells[at + 3] = width;
    const x = index % this.cellsPerSide, y = Math.floor(index / this.cellsPerSide);
    const print = this.print ??= { x0: x, y0: y, x1: x, y1: y };
    print.x0 = Math.min(print.x0, x);
    print.y0 = Math.min(print.y0, y);
    print.x1 = Math.max(print.x1, x);
    print.y1 = Math.max(print.y1, y);
  }

  private clearLine(line: number, column: boolean): void {
    const size = this.cellsPerSide;
    let first = -1, last = -1;
    for (let i = 0; i < size; i += 1) {
      const at = (column ? i * size + line : line * size + i) * 4;
      if (this.cells[at + 3] === 0) continue;
      this.cells[at + 3] = 0;
      if (first < 0) first = i;
      last = i;
    }
    if (first < 0) return;
    const length = last - first + 1;
    this.dirty.push(column ? { x: line, y: first, width: 1, height: length } : { x: first, y: line, width: length, height: 1 });
    if (this.dirty.length > DIRTY_LIMIT) this.dirty = [{ x: 0, y: 0, width: size, height: size }];
  }
}
