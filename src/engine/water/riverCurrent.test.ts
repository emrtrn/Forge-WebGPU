import { expect, test } from "vitest";
import { packHalfFloats, riverCurrent, type RiverCurrentSource } from "./riverCurrent.ts";
import type { RiverObstacle } from "./riverObstacles.ts";

/** A straight channel along X, 12 m wide: `depth` by metres downstream. */
function channel(depth: (x: number) => number, flowSpeed = 1.5, speed = 1): RiverCurrentSource {
  const positions: number[] = [], bedDepths: number[] = [], flowDirections: number[] = [], indices: number[] = [], state: number[] = [];
  for (let x = -40; x <= 40; x++) for (const z of [-6, 6]) {
    positions.push(x, 0, z); bedDepths.push(depth(x)); flowDirections.push(1, 0); state.push(0, speed, 0, 0);
    const i = positions.length / 3 - 1;
    if (x < 40 && z < 0) indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  return { ribbon: { positions, bedDepths, flowDirections, indices, plunge: [] }, origin: [0, 0, 0], state: Float32Array.from(state), flowSpeed, bankFoam: 1, obstacleFoam: 1 };
}
const window = { size: 128, step: 0.25, left: -16, back: -16 };
const rock: RiverObstacle = { x: 0, z: 0, bottom: -1, top: 0.6, c: 1, s: 0, a: 1.5, b: 1.5, round: true };
const reader = (field: Float32Array) => (x: number, z: number) => {
  const k = (Math.floor((z - window.back) / window.step) * window.size + Math.floor((x - window.left) / window.step)) * 4;
  return { x: field[k]!, z: field[k + 1]!, fresh: field[k + 2]!, thin: field[k + 3]! };
};

test("an even channel runs on undisturbed and makes no foam", () => {
  const at = reader(riverCurrent(channel(() => 1), window, []));
  for (const [x, z] of [[-10, 0], [0, 4], [10, -3]] as const) {
    expect(at(x, z).x).toBeCloseTo(1.5, 1);
    expect(Math.abs(at(x, z).z)).toBeLessThan(0.05);
    expect(at(x, z).fresh).toBeLessThan(0.02);
  }
});

test("water goes round a stone, quicker beside it and slack behind it, and foams there", () => {
  const at = reader(riverCurrent(channel(() => 1), window, [rock]));
  const speed = (x: number, z: number) => Math.hypot(at(x, z).x, at(x, z).z);
  // Upstream of its shoulder the water already turns away from it, on both sides.
  expect(at(-1.4, -1.6).z).toBeLessThan(-0.1);
  expect(at(-1.4, 1.6).z).toBeGreaterThan(0.1);
  expect(speed(0, 2.2)).toBeGreaterThan(1.6);
  expect(speed(2.4, 0)).toBeLessThan(0.7);
  // No more water passes beside the stone than came down the channel.
  const through = (x: number) => { let sum = 0; for (let z = -5.875; z < 6; z += 0.25) sum += at(x, z).x * 0.25; return sum; };
  expect(through(0) / through(-10)).toBeGreaterThan(0.8);
  expect(through(0) / through(-10)).toBeLessThan(1.2);
  const foam = Math.max(...[2, 3, 4].flatMap((x) => [-1.5, 1.5].map((z) => at(x, z).thin)));
  expect(foam).toBeGreaterThan(0.1);
  expect(at(-10, 0).fresh).toBeLessThan(0.02);
});

test("a stone deep under the water leaves it alone", () => {
  const plain = riverCurrent(channel(() => 2), window, []);
  expect(riverCurrent(channel(() => 2), window, [{ ...rock, bottom: 0.5, top: 1 }])).toEqual(plain);
});

test("foam is made over a shallow, carried down and thins out; still water has none", () => {
  const shelf = (x: number) => x > -10 && x < -4 ? 0.15 : 1.5;
  const at = reader(riverCurrent(channel(shelf), window, []));
  expect(at(-6, 0).fresh).toBeGreaterThan(0.3);
  expect(at(-15, 0).thin).toBeLessThan(0.05);
  expect(at(-1, 0).thin).toBeGreaterThan(at(4, 0).thin);
  expect(at(4, 0).thin).toBeGreaterThan(0.01);
  const still = riverCurrent(channel(shelf, 0.2), window, [rock]);
  for (let k = 0; k < still.length; k += 4) expect(still[k + 2]! + still[k + 3]!).toBe(0);
});

test("half floats keep the field", () => {
  const values = new Float32Array([0, 1, -2.5, 0.3, 3.9, 1e-9]);
  const read = (h: number) => (h >> 15 ? -1 : 1) * ((h >> 10) & 31 ? 2 ** (((h >> 10) & 31) - 15) * (1 + (h & 1023) / 1024) : 0);
  [...packHalfFloats(values)].forEach((h, i) => expect(read(h)).toBeCloseTo(values[i]!, 2));
});
