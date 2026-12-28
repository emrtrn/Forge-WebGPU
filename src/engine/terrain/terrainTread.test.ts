import { expect, test } from "vitest";
import { DeformationField } from "./deformationField.ts";
import { TerrainTread, TREAD_HALF_WIDTH_RANGE, TREAD_PITCH } from "./terrainTread.ts";

const stamp = { width: 0.4, contactLength: 0.3, targetDepth: 0.1, compaction: 1, disturbance: 255 } as const;

function setup() {
  const field = new DeformationField({ windowSize: 8, cellSize: 0.125 });
  const tread = new TerrainTread(field.cellsPerSide);
  tread.setOrigin(...field.originCell);
  const cell = (x: number, z: number) => {
    const at = (v: number) => ((Math.floor(v / 0.125) % 64) + 64) % 64;
    return [...tread.cells.subarray((at(z) * 64 + at(x)) * 4, (at(z) * 64 + at(x)) * 4 + 4)];
  };
  /** Rolls along +Z in `step` metres; `from` and `to` the way. */
  const roll = (from: number, to: number, step: number, x = 0) => {
    for (let z = from; z < to - 1e-9; z += step) {
      field.stampWheel({ ...stamp, from: [x, z], to: [x, z + step], heading: 0, onCell: tread.tyre([x, z + step], 0, stamp.width, z + step - from) });
    }
  };
  return { field, tread, cell, roll };
}

test("the lugs stay put on the ground, whatever the step", () => {
  const coarse = setup(), fine = setup();
  coarse.roll(0, 2, 0.5);
  fine.roll(0, 2, 0.05);
  const half = coarse.cell(0.06, 1.06)[3]! / 255 * TREAD_HALF_WIDTH_RANGE;
  expect(half).toBeCloseTo(0.2, 2);
  for (const z of [0.4375, 0.9375, 1.4375]) {
    const a = coarse.cell(0.0625, z), b = fine.cell(0.0625, z);
    expect([a[0], a[2], a[3]]).toEqual([b[0], b[2], b[3]]);
    const off = Math.abs(a[1]! - b[1]!);
    expect(Math.min(off, 256 - off)).toBeLessThanOrEqual(1);
    const phase = z / (half * TREAD_PITCH) % 1 * 256;
    expect(Math.abs(a[1]! - Math.floor(phase))).toBeLessThanOrEqual(1);
  }
  expect(coarse.cell(0.6, 1)[3]).toBe(0);
});

test("a second pass takes over a rut that no longer deepens, and only then is there something to send", () => {
  const { field, tread, cell, roll } = setup();
  roll(0, 1, 0.1);
  field.takeDirty();
  expect(tread.takeDirty()).toHaveLength(1);
  const first = cell(0.0625, 0.5625);
  roll(0.03, 1.03, 0.1);
  expect(cell(0.0625, 0.5625)).not.toEqual(first);
  expect(tread.takeDirty()).toHaveLength(1);
  field.stampWheel({ ...stamp, from: [0, 1], to: [0, 1], heading: 0, onCell: tread.tyre([0, 1], 0, stamp.width, 1) });
  tread.takeDirty();
  field.stampWheel({ ...stamp, from: [0, 1], to: [0, 1], heading: 0, onCell: tread.tyre([0, 1], 0, stamp.width, 1) });
  expect(tread.takeDirty()).toEqual([]);
});

test("a spinning tyre wipes the tread, and cells that enter the window have none", () => {
  const { field, tread, cell, roll } = setup();
  roll(0, 1, 0.1);
  field.stampWheel({ ...stamp, from: [0, 0.5], to: [0, 0.5], heading: 0, onCell: tread.tyre([0, 0.5], 0, stamp.width, 1, false) });
  expect(cell(0.0625, 0.5625)[3]).toBe(0);
  expect(cell(0.0625, 0.8125)[3]).not.toBe(0);
  tread.takeDirty();
  field.recenter(0, 5.4);
  tread.setOrigin(...field.originCell);
  expect([...tread.cells].some((value, i) => i % 4 === 3 && value > 0)).toBe(false);
  expect(tread.takeDirty().length).toBeGreaterThan(0);
});
