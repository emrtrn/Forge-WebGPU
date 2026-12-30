import { expect, test } from "vitest";
import { WORLD_ENVIRONMENT_DEFAULTS } from "../../engine/environment/worldEnvironment.ts";
import { terrainSnowDriftDepth } from "../../engine/environment/snowSurface.ts";
import { createRoadSurfaceSampler } from "../../engine/terrain/roadSurface.ts";
import { wornSnow } from "../../engine/environment/snowTraffic.ts";
import { generateRoadModule } from "../../engine/procgen/road/roadModule.ts";
import type { ForgeLandscapeSpline } from "../../engine/terrain/landscape.ts";
import { buildRoadMeshes, type RoadMeshModel } from "../../engine/terrain/roadMesh.ts";
import { createRoadTops } from "../../engine/terrain/roadTops.ts";
import { emptySnowUse, snowUseProfile, SnowUseProfiles, type SnowUse } from "../../engine/terrain/snowUse.ts";
import { TerrainRegional } from "./terrainRegional.ts";

function junction() {
  const { section, parts } = generateRoadModule({
    carriageway: { lanes: 2, laneWidth: 3, centre: 0, crown: .02, material: "surface" },
    left: [], right: [], mirror: true, edge: { width: .4, embed: .05, lift: .02 },
    module: { length: 8, ringSpacing: 1 }, paintMargin: .5, groundMargin: 1.5,
  });
  const model: RoadMeshModel = {
    parts: parts.map(({ mesh, uvs, groundBlend }) => ({
      attributes: { position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs },
        _groundblend: { size: 1, values: groundBlend } },
      indices: Uint32Array.from(mesh.indices),
    })),
    roadModule: { section, partOf: section.materials.map((_, i) => i) },
  };
  const road = (id: string, points: [number, number][], traffic: "low" | "high"): ForgeLandscapeSpline => ({
    id, smooth: true, smoothness: 0,
    points: points.map(([x, z], i) => ({ id: String(i), position: [x, 0, z], width: 9, falloff: 3 })),
    segments: [{ id, startPointId: "0", endPointId: "1",
      mesh: { enabled: true, assetId: "road", deform: true, alignToTerrain: true, traffic } }],
  });
  const splines = [road("main", [[-60, 0], [60, 0]], "high"), road("side", [[0, 4.5], [0, 60]], "low")];
  const built = buildRoadMeshes({ splines, normalAt: () => [0, 1, 0],
    ground: { spacing: 2, originX: 0, originZ: 0, heightAt: () => 0 } }, new Map([["road", model]]), { cellSize: 4 });
  expect(built.problems).toEqual([]);
  expect(built.mouths).toHaveLength(1);
  const profiles = new SnowUseProfiles(), profile = profiles.add(snowUseProfile(section));
  return createRoadTops(built.chunks.map(({ attributes: a, indices }) => ({
    indices, positions: a.position!.values, blend: a._groundblend!.values, uv: a.uv!.values, use: a.roaduse!.values, profile,
  })), [0, 0, 0], profiles.entries);
}

test("a paved mouth blends into both roads and the outer verge across chunk cuts", () => {
  const tops = junction(), hit = { ...emptySnowUse(), strip: false }, use = emptySnowUse();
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
  const depth = (u: SnowUse, x: number, z: number) =>
    wornSnow(.3, u, tops.profiles[u.profile], x, z, 1, { depth: 0, pressed: 0 }).depth;
  const ground = { tops, baseAt: () => 0 };
  const weather = { surface: { snowCoverage: 1, snowDepth: .3, wetness: 0, puddleFill: 0 }, settings: WORLD_ENVIRONMENT_DEFAULTS.surface };
  const wheels = createRoadSurfaceSampler({ material: "gravel", wet: null, softDepth: 0 }, () => weather, () => ground);
  for (const across of [false, true]) {
    let previous: number | undefined, step = 0, gap = 0;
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
        const rise = wornSnow(terrainSnowDriftDepth(.3, x, z), use, tops.profiles[use.profile], x, z, 1, { depth: 0, pressed: 0 }).depth;
        gap = Math.max(gap, Math.abs(wheel - rise));
      }
      step = Math.max(step, Math.abs(actual - (previous ?? actual)));
      previous = actual;
    }
    expect(step).toBeLessThan(.02);
    expect(gap).toBeLessThan(.02);
  }
  grid.dispose();
});
