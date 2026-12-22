import { expect, test, vi } from "vitest";
import { createServices } from "../../core/index.ts";
import { riverObstacles } from "../../engine/water/riverObstacles.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { createRiverWakes } from "./riverWakes.ts";

const query = new RiverSurfaceQuery({
  positions: [-90, 0, -6, 90, 0, -6, -90, 0, 6, 90, 0, 6], indices: [0, 2, 1, 1, 2, 3], bedDepths: [1, 1, 1, 1],
  flowDirections: [1, 0, 1, 0, 1, 0, 1, 0], flowSpeedMultipliers: [1, 1, 1, 1],
});

test("a wake map built over several frames is shown whole and matches one built at once", () => {
  const sources = riverObstacles(createServices());
  sources.set("rocks", Array.from({ length: 40 }, (_, i) => ({ x: i * 4 - 78, z: i % 5 - 2, bottom: -1, top: 0.4, c: 1, s: 0, a: 0.6, b: 0.4, round: true })));
  const whole = createRiverWakes(query, sources), sliced = createRiverWakes(query, sources);
  whole.update(0, 0, Infinity);
  expect(whole.map.image.data!.some(Boolean)).toBe(true);
  sliced.update(0, 0, -1);
  expect(sliced.map.image.data!.some(Boolean)).toBe(false);
  for (let i = 0; i < 40; i++) sliced.update(0, 0, -1);
  expect(sliced.map.image.data).toEqual(whole.map.image.data);
});

test("a wake map is made again for what changes on it, not at once and not for the rest of the world", () => {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  try {
    const sources = riverObstacles(createServices()), rock = (x: number) => ({ x, z: 0, bottom: -1, top: 0.4, c: 1, s: 0, a: 0.6, b: 0.4, round: true });
    const wakes = createRiverWakes(query, sources);
    sources.set("rock", [rock(0)]);
    wakes.update(0, 0, Infinity);
    const first = wakes.map.version;
    now = 5000;
    sources.set("far", [rock(400)]);
    wakes.update(0, 0, Infinity);
    expect(wakes.map.version).toBe(first);
    sources.set("near", [rock(20)]);
    wakes.update(0, 0, Infinity);
    expect(wakes.map.version).toBe(first + 1);
    // Taken away: it leaves the map with the next one, a moment later.
    sources.set("rock", []);
    sources.set("near", []);
    wakes.update(0, 0, Infinity);
    expect(wakes.map.version).toBe(first + 1);
    now += 1000;
    wakes.update(0, 0, Infinity);
    expect(wakes.map.version).toBe(first + 2);
    expect(wakes.map.image.data!.some(Boolean)).toBe(false);
  } finally {
    clock.mockRestore();
  }
});
