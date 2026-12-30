import { expect, test } from "vitest";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { terrainSnowDriftDepth } from "../../engine/environment/snowSurface.ts";
import { createRoadSurfaceSampler } from "../../engine/terrain/roadSurface.ts";
import { snowTrackReader, snowWear } from "../../engine/environment/snowTraffic.ts";
import { bakeLaneStrips } from "../../engine/environment/snowTrackMap.ts";
import { bakeSnowTrackTile, trackWorkspace } from "../../engine/environment/snowTrackTile.ts";
import { emptySnowUse, type SnowUse } from "../../engine/terrain/snowUse.ts";
import { snowJunction } from "./snowJunctionFixture.ts";
import { TerrainRegional } from "./terrainRegional.ts";

test("a paved mouth blends into both roads and the outer verge across chunk cuts", () => {
  const tops = snowJunction("low"), hit = { ...emptySnowUse(), strip: false }, use = emptySnowUse();
  const grid = new TerrainRegional({
    spacing: .25, range: 24, roads: true, intersects: () => true,
    sampleDelta(x, z, out) {
      out.height = 0;
      if (tops.topAt(x, z, hit) !== null) out.use = hit;
      return 0;
    },
  });
  grid.update(0, 0, 0);
  const sample = grid.capture();
  const strips = bakeLaneStrips(), read = snowTrackReader();
  const tiles = [bakeSnowTrackTile(tops.mouths[0]!, tops.mouths, tops.chunksIn(0, 0, 17), tops.profiles, strips, trackWorkspace())];
  const tracks = { strips, tiles };
  const ground = { tops, tracks, baseAt: () => 0 };
  const weather = { surface: { snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0, freshSnow: 0, snowAge: 0, snowThaw: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface };
  const wear = snowWear(weather.surface, weather.settings);
  const depth = (u: SnowUse, x: number, z: number) => read(tracks, .3, u, tops.profiles[u.profile], x, z, wear);
  const wheels = createRoadSurfaceSampler({ material: "gravel", wet: null, softDepth: 0 }, () => weather, () => ground);
  for (const across of [false, true]) {
    let step = 0, gap = 0;
    for (let i = across ? 0 : 40; i <= 200; i++) {
      const x = across ? i / 20 : .75, z = across ? 5.5 : i / 20;
      const y = tops.topAt(x, z, hit);
      const actual = y === null ? .3 : depth(hit, x, z);
      sample(x, z, 0, undefined, use);
      const drawn = depth(use, x, z);
      // Main seam at z=3, side seam at z=7.75. Halfway out of the
      // mouth, traffic has fallen halfway from high to low.
      if (!across && i === 100) expect(hit.framed).toBe(false);
      if (!across && (i === 60 || i === 155)) expect(hit.churn).toBeCloseTo(1);
      if (!across && i === 170) expect(hit.traffic).toBeCloseTo(.55);
      if (!across && i === 200) expect(hit.traffic).toBeCloseTo(.2);
      if (across && i === 0) expect(actual).toBeLessThan(.2);
      if (across && i === 200) expect(actual).toBe(.3);
      gap = Math.max(gap, Math.abs(drawn - actual));
      if (y !== null && !hit.strip) {
        const wheel = wheels.contactAt([x, y, z])!.terrain!.snowDepth;
        const rise = read(tracks, terrainSnowDriftDepth(.3, x, z), use, tops.profiles[use.profile], x, z, wear);
        gap = Math.max(gap, Math.abs(wheel - rise));
      }
    }
    // A rut's wall is steep, a seam is a jump: tell them apart in millimetres.
    let previous: number | undefined;
    for (let q = across ? 0 : 2; q <= 10; q += .001) {
      const x = across ? q : .75, z = across ? 5.5 : q;
      const actual = tops.topAt(x, z, hit) === null ? .3 : depth(hit, x, z);
      step = Math.max(step, Math.abs(actual - (previous ?? actual)));
      previous = actual;
    }
    expect(step).toBeLessThan(.002);
    expect(gap).toBeLessThan(.02);
  }
  const x = .75, z = 5.5, y = tops.topAt(x, z, hit)!;
  for (const [freshSnow, snowThaw] of [[1, 0], [0, .5]] as const) {
    Object.assign(weather.surface, { freshSnow, snowThaw });
    const rise = read(tracks, terrainSnowDriftDepth(.3, x, z), hit, tops.profiles[hit.profile], x, z, snowWear(weather.surface, weather.settings));
    expect(wheels.contactAt([x, y, z])!.terrain!.snowDepth).toBeCloseTo(rise, 6);
  }
  grid.dispose();
});
