import { expect, test, vi } from "vitest";
import { createServices } from "../../core/index.ts";
import { riverObstacles } from "../../engine/water/riverObstacles.ts";
import { RiverSurfaceQuery } from "../../engine/water/riverSurface.ts";
import { createRiverCurrentMap } from "./riverCurrentMap.ts";

vi.mock("../../engine/water/riverCurrent.ts", async (original) => ({
  ...await original<typeof import("../../engine/water/riverCurrent.ts")>(), riverCurrent: () => new Float32Array(4),
}));

const ribbon = {
  positions: [-90, 0, -6, 90, 0, -6, -90, 0, 6, 90, 0, 6], indices: [0, 2, 1, 1, 2, 3], bedDepths: [1, 1, 1, 1],
  flowDirections: [1, 0, 1, 0, 1, 0, 1, 0], flowSpeedMultipliers: [1, 1, 1, 1],
};

test("the current is made again for what changes round the camera, not at once and not for the rest of the world", () => {
  let now = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  try {
    const sources = riverObstacles(createServices()), rock = (x: number) => ({ x, z: 0, bottom: -1, top: 0.4, c: 1, s: 0, a: 0.6, b: 0.4, round: true });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const current = createRiverCurrentMap({ ribbon } as any, new RiverSurfaceQuery(ribbon), sources);
    sources.set("rock", [rock(0)]);
    current.update(0, 0);
    const first = current.map.version;
    now = 5000;
    sources.set("far", [rock(400)]);
    current.update(0, 0);
    expect(current.map.version).toBe(first);
    sources.set("near", [rock(20)]);
    current.update(0, 0);
    expect(current.map.version).toBe(first + 1);
    // Taken away: it leaves the map with the next one, a moment later.
    sources.set("rock", []);
    current.update(0, 0);
    expect(current.map.version).toBe(first + 1);
    now += 1000;
    current.update(0, 0);
    expect(current.map.version).toBe(first + 2);
    // The camera went on: another place, at once.
    current.update(40, 0);
    expect(current.map.version).toBe(first + 3);
  } finally {
    clock.mockRestore();
  }
});
