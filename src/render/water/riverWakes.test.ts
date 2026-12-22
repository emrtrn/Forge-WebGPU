import { expect, test } from "vitest";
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
  // What was taken away leaves the map.
  sources.set("rocks", []);
  whole.update(0, 0, Infinity);
  expect(whole.map.image.data!.some(Boolean)).toBe(false);
});
