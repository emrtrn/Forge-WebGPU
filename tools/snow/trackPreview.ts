// node tools/snow/trackPreview.ts .forge-cache/iz2c/preview
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeRgbaPng } from "../procgen/png.ts";
import { generateRoadModule } from "../../src/engine/procgen/road/roadModule.ts";
import { buildRoadMeshes, type RoadMeshModel } from "../../src/engine/terrain/roadMesh.ts";
import type { ForgeLandscapeSpline } from "../../src/engine/terrain/landscape.ts";
import { createRoadTops } from "../../src/engine/terrain/roadTops.ts";
import { snowTurns } from "../../src/engine/terrain/snowTurns.ts";
import { emptySnowUse, SnowUseProfiles, snowUseProfile } from "../../src/engine/terrain/snowUse.ts";
import { bakeLaneStrips, sampleSnowTracks, type SnowTrackMap } from "../../src/engine/environment/snowTrackMap.ts";
import { bakeSnowTrackTile, trackWorkspace } from "../../src/engine/environment/snowTrackTile.ts";
import { wornSnowTracks } from "../../src/engine/environment/snowTraffic.ts";

const out = process.argv[2];
if (!out) throw new Error("Expected output directory");
mkdirSync(out, { recursive: true });

function model(laneWidth: number, walk = false, inset = 0, farm = false): RoadMeshModel {
  const { section, parts } = generateRoadModule({
    carriageway: { lanes: farm ? 1 : 2, laneWidth, centre: farm ? 1 : 0, crown: .02, material: "surface",
      ...(inset ? { markings: { centre: "dashed", edges: true, color: "#fff", width: .12, inset, dash: 4, gap: 8, wear: 0 } } as const : {}) },
    left: walk ? [{ kind: "kerb", width: .15, height: .12, material: "kerb" },
      { kind: "sidewalk", width: 1.8, height: .12, material: "walk" }] : [], right: [], mirror: true,
    edge: { width: .4, embed: .05, lift: .02 }, module: { length: 8, ringSpacing: 1 }, paintMargin: .5, groundMargin: 1.5,
  });
  return {
    parts: parts.map(({ mesh, uvs, groundBlend }) => ({
      attributes: { position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs }, _groundblend: { size: 1, values: groundBlend } },
      indices: Uint32Array.from(mesh.indices),
    })),
    roadModule: { section, partOf: section.materials.map((_, i) => i) },
  };
}
const models = new Map([["street", model(5.6, true, 2.2)], ["branch", model(3.2, true)], ["road", model(3.3)], ["farm", model(2.6, false, 0, true)]]);
function spline(id: string, assetId: string, points: number[][]): ForgeLandscapeSpline {
  return { id, smooth: true, smoothness: 0,
    points: points.map(([x, z], i) => ({ id: "p" + i, position: [x!, 0, z!], width: 9, falloff: 3 })),
    segments: points.slice(1).map((_, i) => ({ id: "s" + i, startPointId: "p" + i, endPointId: "p" + (i + 1),
      mesh: { enabled: true, assetId, deform: true, alignToTerrain: true } })),
  };
}

const strips = bakeLaneStrips(), workspace = trackWorkspace();
function scene(name: string, main: string, side: string, angle = 90, facing = false) {
  const theta = angle * Math.PI / 180;
  const line = Array.from({ length: 17 }, (_, i) => {
    const x = (i - 8) * 8;
    return [x, angle === 90 ? 0 : -x * x / 145];
  });
  const arm = [main === "street" ? 7 : 5.5, 18, 36, 60].map(d => [d * Math.cos(theta), d * Math.sin(theta)]);
  const splines = [spline("through", main, line), spline("side", side, arm)];
  if (facing) splines.push(spline("opposite", side, arm.map(([, z]) => [2.35, -z!]).reverse()));
  const built = buildRoadMeshes({ splines, normalAt: () => [0, 1, 0],
    ground: { originX: 0, originZ: 0, spacing: 2, heightAt: () => 0 } }, models, { cellSize: 32 });
  if (built.problems.length || built.mouths.length !== (facing ? 2 : 1)) throw new Error(name + " " + built.problems);
  const profiles = new SnowUseProfiles();
  const chunks = built.chunks.map(({ assetId, attributes: a, indices }) => ({
    indices, positions: a.position!.values, blend: a._groundblend!.values, uv: a.uv!.values, use: a.roaduse!.values,
    profile: profiles.add(snowUseProfile(models.get(assetId)!.roadModule!.section)),
  }));
  const tops = createRoadTops(chunks, [0, 0, 0], profiles.entries, built.mouths);
  const mouths = structuredClone(built.mouths);
  const bake = () => bakeSnowTrackTile(mouths[0]!, mouths, chunks, profiles.entries, strips, workspace);
  const times: number[] = [];
  for (let i = 0; i < 13; i++) {
    const start = performance.now();
    bake();
    times.push(performance.now() - start);
  }
  const cold = times[0]!, warm = times.slice(4).sort((a, b) => a - b);
  const tiles = mouths.map(m => bakeSnowTrackTile(m, mouths, chunks, profiles.entries, strips, workspace));
  const turns = mouths.flatMap(m => snowTurns(m, mouths));
  console.log(name, "first / warm median ms", cold.toFixed(2), warm[4]!.toFixed(2), "bytes/layer", tiles[0]!.data.length,
    "mouth JSON bytes", Buffer.byteLength(JSON.stringify(mouths[0])), "paths", turns.length,
    "primary", turns.filter(p => !p.light).map(p => p.movement).join(" "));
  const first = tiles[0]!;
  const use = { ...emptySnowUse(), strip: false };
  function picture(file: string, map: SnowTrackMap, cx: number, cz: number, size: number, strip = false) {
    const n = 1024, height = new Float32Array(n * n), color = new Uint8ClampedArray(n * n * 4);
    const tracks = { rut: 0, light: 0, grain: .5, side: 0 };
    const wear = { amount: 1, fresh: 0, thaw: 0 };
    const snow = { depth: .3, wet: 0, pressed: 0, slush: 0, bare: 0 };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = cx + ((i + .5) / n - .5) * size, z = cz + ((j + .5) / n - .5) * size;
      if (strip) {
        use.profile = 1; use.framed = true; use.across = z; use.along = x; use.churn = 0; use.traffic = .9;
      } else if (tops.topAt(x, z, use) === null || use.strip) use.profile = 0;
      const profile = profiles.entries[use.profile];
      sampleSnowTracks(map, use, profile, x, z, tracks);
      wornSnowTracks(.3, use, profile, tracks, wear, snow);
      const k = j * n + i, grain = tracks.grain - .5;
      height[k] = snow.depth;
      const wet = snow.wet, dirty = snow.slush, white = 1 - dirty - wet;
      const speckle = 1 + grain * .53;
      color[k * 4] = white * 191 + dirty * 136 * speckle + wet * 83 * speckle;
      color[k * 4 + 1] = white * 205 + dirty * 136 * speckle + wet * 81 * speckle;
      color[k * 4 + 2] = white * 226 + dirty * 143 * speckle + wet * 82 * speckle;
      color[k * 4 + 3] = 255;
    }
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      const dx = (height[k + 1]! - height[k - 1]!) * n / (2 * size), dz = (height[k + n]! - height[k - n]!) * n / (2 * size);
      const sun = .63 + .37 * Math.max(0, (1 + dx * .85 + dz * .63) / Math.sqrt(1 + dx * dx + dz * dz));
      for (let c = 0; c < 3; c++) color[k * 4 + c]! *= sun;
    }
    writeFileSync(join(out!, file + ".png"), encodeRgbaPng(n, n, new Uint8Array(color.buffer)));
  }
  picture(name, { strips, tiles }, first.x, first.z, 32);
  if (main === "street") {
    picture("seam", { strips, tiles }, first.x + 16, first.z, 13);
    picture("strip", { strips, tiles: [] }, 0, 0, 10, true);
  }
}
scene("street", "street", "branch");
scene("bend", "road", "road", 55);
scene("farm", "road", "farm");
scene("crossing", "road", "road", 90, true);
