import { generateRoadModule } from "../../engine/procgen/road/roadModule.ts";
import type { ForgeLandscapeSpline } from "../../engine/terrain/landscape.ts";
import { buildRoadMeshes, type RoadMeshModel } from "../../engine/terrain/roadMesh.ts";
import { createRoadTops } from "../../engine/terrain/roadTops.ts";
import { snowUseProfile, SnowUseProfiles } from "../../engine/terrain/snowUse.ts";


export function snowJunction(traffic: "low" | "high" = "high") {
  const { section, parts } = generateRoadModule({
    carriageway: { lanes: 2, laneWidth: 3, centre: 0, crown: 0, material: "surface" },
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
  const splines = [road("main", [[-60, 0], [60, 0]], "high"), road("side", [[0, 4.5], [0, 60]], traffic)];
  const built = buildRoadMeshes({ splines, normalAt: () => [0, 1, 0],
    ground: { spacing: 2, originX: 0, originZ: 0, heightAt: () => 0 } }, new Map([["road", model]]), { cellSize: 4 });
  if (built.problems.length || built.mouths.length !== 1) throw new Error("Expected one paved mouth");
  const profiles = new SnowUseProfiles(), profile = profiles.add(snowUseProfile(section));
  return createRoadTops(built.chunks.map(({ attributes: a, indices }) => ({
    indices, positions: a.position!.values, blend: a._groundblend!.values, uv: a.uv!.values, use: a.roaduse!.values, profile,
  })), [0, 0, 0], profiles.entries, built.mouths);
}
