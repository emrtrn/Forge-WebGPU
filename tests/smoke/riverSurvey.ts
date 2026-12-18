// PRE A1/A3. Inspect the saved tiles again, using the same query surface as features/water/render.ts.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { RiverData } from "../../src/features/water/schema.ts";
import { puddleBedHeight } from "../../src/engine/terrain/puddleBed.ts";
import { terrainSplineInLocalFrame } from "../../src/engine/terrain/terrainSplineData.ts";
import { worldTerrainActorPosition } from "../../src/engine/terrain/worldTerrainActor.ts";
import { buildRiverWaterRibbon } from "../../src/engine/water/riverRibbon.ts";
import { RiverSurfaceQuery } from "../../src/engine/water/riverSurface.ts";
import { loadRiverTerrain, RIVER_POSES, RIVER_WORLDS } from "./riverReference.ts";

interface SavedActor { id: string; name: string; folder?: string; components: { water?: RiverData } }
const actors = (path: string): SavedActor[] => JSON.parse(readFileSync(path, "utf8")).actors;

export function surveyRiver(project: string, { seed, level }: typeof RIVER_WORLDS[number]) {
  const folder = join(project, level);
  const river = actors(join(folder, "level.json")).find(a => a.components.water?.spline === "river-1");
  const water = river?.components.water;
  assert(river && water?.enabled, "Missing river-1 in " + level);
  const { def, tiles } = loadRiverTerrain(project, level);
  const source = def.splines?.find(s => s.id === water.spline);
  assert(source);
  const spline = terrainSplineInLocalFrame(def, source);
  const origin = worldTerrainActorPosition(def);
  const bed = puddleBedHeight(def, tiles);
  const ribbon = buildRiverWaterRibbon(spline, {
    surfaceLevel: spline.points[0]!.position[1] + water.surfaceOffset, widthScale: water.widthScale,
    sampleSpacing: Math.min(def.spacing, 1.25),
    ...(water.waterfalls.enabled ? { falls: { width: water.waterfalls.width } } : {}),
    heightAt(x, z) {
      const y = bed(x + origin[0], z + origin[2]);
      return y === null ? null : y - origin[1];
    },
  });
  const query = new RiverSurfaceQuery(ribbon.surface, origin);
  const sample = ([x, z]: [number, number]) => {
    const ground = bed(x, z), hit = query.sampleAt(x, z);
    assert(hit && ground !== null && hit.level > ground, `Expected water at ${x},${z}`);
    return { x, z, ground, level: hit.level, depth: hit.level - ground, flow: [hit.flowX, hit.flowZ] };
  };
  const poses = RIVER_POSES.filter(pose => pose.seed === seed).map(pose => {
    const [x, y, z] = pose.position;
    const base = query.sampleAt(x, z)?.level ?? bed(x, z);
    assert(base !== null && y > base, pose.id + " camera below water or ground");
    const shallow = pose.id === "G2" ? [sample([42, 60])] :
      pose.id === "G3" ? [222, 226, 230].map(z => sample([62, z])) : [];
    for (const point of shallow) {
      assert(point.depth < 0.5 && point.flow[1]! > 0.9, "Expected shallow downstream reach");
    }
    if (pose.id === "G2") {
      for (const z of [54, 66]) assert.equal(query.sampleAt(42, z), null, "Missing dry shelter beside pocket");
    }
    return { ...pose, height: y - base, passage: pose.passage.map(sample), shallow };
  });
  const cells = join(folder, "cells");
  const placed = readdirSync(cells).filter(f => f.endsWith(".json")).flatMap(f => actors(join(cells, f)));
  const count = (folder: string) => placed.filter(a => a.folder === folder || a.folder?.startsWith(folder + "/")).length;
  return { seed, level, actor: river.id, water, falls: ribbon.falls.length, triangles: ribbon.surface.indices.length / 3,
    rocks: count("World/Rocks"), formations: count("World/Geology"), vegetationActors: count("World/Vegetation"),
    riverRocks: placed.filter(a => a.name.startsWith("rock-river-")).length, poses };
}
