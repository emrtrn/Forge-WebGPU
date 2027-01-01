import { expect, test } from "vitest";
import { finishBake } from "../environment/snowTrackMap.ts";
import { CORRIDOR_REACH, snowCorridorSteps } from "./snowCorridor.ts";
import { SnowUseProfiles } from "./snowUse.ts";

test("the corridor map measures from the road's edge and leaves quiet roads and footpaths their snow", () => {
  const profiles = new SnowUseProfiles();
  const street = profiles.add({ lanes: 2, laneWidth: 3, half: 3, centre: 0, path: false, walks: [null, null] });
  const trail = profiles.add({ lanes: 1, laneWidth: 2, half: 1, centre: 0, path: true, walks: [null, null] });
  const strip = (profile: number, x: number, half: number, traffic: number) => ({
    profile, positions: new Float32Array([x - half, 0, 0, x + half, 0, 0, x - half, 0, 40, x + half, 0, 40]),
    uv: new Float32Array([-half, 0, half, 0, -half, 40, half, 40]), use: new Float32Array([1, traffic, 1, traffic, 1, traffic, 1, traffic]),
    indices: new Uint32Array([0, 2, 1, 1, 2, 3]),
  });
  const origin = { originX: 100, originZ: -50 };
  const map = finishBake(snowCorridorSteps([strip(street, 0, 3, .9), strip(trail, 8, 1, .9)], origin, profiles.entries))!;
  const at = (x: number, z: number) => {
    const i = 2 * (Math.floor((z - map.z) / map.texel) * map.width + Math.floor((x - map.x) / map.texel));
    return { beside: map.data[i]! / 255 * CORRIDOR_REACH, share: map.data[i + 1]! / 255 };
  };
  expect(at(100.5, -30)).toEqual({ beside: 0, share: 1 });
  for (const side of [-1, 1]) for (const d of [.5, 2.5, 8.5]) {
    const seen = at(100 + side * (3 + d), -30);
    expect(seen.beside).toBeCloseTo(d, 1);
    expect(seen.share).toBe(1);
  }
  const quiet = finishBake(snowCorridorSteps([strip(street, 0, 3, .5)], origin, profiles.entries))!;
  expect(Math.max(...quiet.data.filter((_, i) => i % 2)) / 255).toBeLessThan(.5);
  expect(finishBake(snowCorridorSteps([strip(trail, 0, 1, .9)], origin, profiles.entries))).toBeNull();
});
