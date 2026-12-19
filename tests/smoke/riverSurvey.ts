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

interface SavedComponent { type: string; wind?: unknown; antialias?: string; rules?: unknown[] }
interface SavedActor {
  id: string; name: string; folder?: string;
  components: Record<string, SavedComponent> & { water?: RiverData & SavedComponent };
}
const actors = (path: string): SavedActor[] => JSON.parse(readFileSync(path, "utf8")).actors;

/** The drawn surface of a world's river-1 and its ground, from the saved terrain. */
export function riverSurface(project: string, level: string, water: RiverData) {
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
  return { ribbon, bed, query };
}

export function surveyRiver(project: string, { seed, level }: typeof RIVER_WORLDS[number]) {
  const folder = join(project, level);
  const levelActors = actors(join(folder, "level.json"));
  const components = levelActors.flatMap(actor => Object.values(actor.components));
  const river = levelActors.find(a => a.components.water?.spline === "river-1");
  const wind = components.find(c => c.type.startsWith("forge.worldEnvironment@"))?.wind;
  const antialias = components.find(c => c.type.startsWith("forge.postProcess@"))?.antialias;
  const foliageRules = components.filter(c => c.type.startsWith("forge.landscapeFoliage@"))
    .reduce((n, c) => n + (c.rules?.length ?? 0), 0);
  const water = river?.components.water;
  // The prepared project is bare; a copy with the component on its river is the "on" side of a comparison.
  const ecosystem = Object.values(river?.components ?? {}).some(c => c.type.startsWith("forge.riverEcosystem@"));
  assert(river && water?.enabled, "Missing river-1 in " + level);
  const { ribbon, bed, query } = riverSurface(project, level, water);
  const sample = ([x, z]: [number, number]) => {
    const ground = bed(x, z), hit = query.sampleAt(x, z);
    assert(hit && ground !== null && hit.level > ground, `Expected water at ${x},${z}`);
    return { x, z, ground, level: hit.level, depth: hit.level - ground, flow: [hit.flowX, hit.flowZ] };
  };
  const poses = RIVER_POSES.filter(pose => pose.seed === seed).map(pose => {
    if (pose.id === "Planar") {
      assert.equal(water.reflectionMode, "planar");
      assert.equal(ribbon.falls.length, 0, "Planar reference must have no falls");
    }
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
    const passage = pose.passage.map(sample);
    // First wet-to-dry crossing on either side of the middle section. Never
    // label the back of a waterfall or a missing terrain tile as a bank.
    const mid = passage[1]!;
    const [fx, fz] = mid.flow as [number, number];
    const banks = [-1, 1].map(side => {
      const scale = side / Math.hypot(fx, fz);
      const at = (d: number): [number, number] => [mid.x - fz * scale * d, mid.z + fx * scale * d];
      let d = 0;
      while (d <= 16 && query.sampleAt(...at(d))) d += 0.05;
      assert(d <= 16, pose.id + " missing edge");
      const [x, z] = at(d - 0.025);
      const ground = bed(x, z);
      assert(ground !== null);
      return { x, z, ground, level: query.sampleAt(...at(d - 0.05))!.level };
    });
    return { ...pose, height: y - base, passage, shallow, banks };
  });
  const cells = join(folder, "cells");
  const placed = readdirSync(cells).filter(f => f.endsWith(".json")).flatMap(f => actors(join(cells, f)));
  const count = (folder: string) => placed.filter(a => a.folder === folder || a.folder?.startsWith(folder + "/")).length;
  return { seed, level, actor: river.id, ecosystem, wind, antialias, foliageRules, water, falls: ribbon.falls.length, triangles: ribbon.surface.indices.length / 3,
    rocks: count("World/Rocks"), formations: count("World/Geology"), vegetationActors: count("World/Vegetation"),
    riverRocks: placed.filter(a => a.name.startsWith("rock-river-")).length, poses };
}
