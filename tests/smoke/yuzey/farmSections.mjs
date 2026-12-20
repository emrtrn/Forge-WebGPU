// node tests/smoke/yuzey/farmSections.mjs <roadPrepare run>
// One FarmTrack, two saved tiles. Sample rendered triangles, not the collision proxy.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { generateRoadModule } from "../../../src/engine/procgen/road/roadModule.ts";
import { roadRecipeInput, roadRecipeSummary, ROAD_FALLOFF } from "../../../src/engine/procgen/road/roadRecipe.ts";
import { captureRoadGround } from "../../../src/engine/terrain/roadGround.ts";
import { buildRoadMeshes } from "../../../src/engine/terrain/roadMesh.ts";
import { roadRegions } from "../../../src/engine/terrain/roadRegions.ts";
import { createSurfaceQuery } from "../../../src/engine/terrain/surfaceRegions.ts";
import { applyTerrainUndoPatches, createTerrainEditWorld } from "../../../src/engine/terrain/terrainEdit.ts";
import { terrainHeightAt, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { terrainSplineMeshSource } from "../../../src/engine/terrain/terrainSplineMeshes.ts";
import { createTerrainSplinePatches } from "../../../src/engine/terrain/terrainSplines.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { createFlatTerrainTile } from "../../../src/engine/terrain/terrainTypes.ts";
import { createFlatWorldTerrain } from "../../../src/engine/terrain/worldTerrainCreate.ts";
import { captureWorldTerrainSave } from "../../../src/engine/terrain/worldTerrainSave.ts";

const out = join(resolve(process.argv[2]), process.env.FORGE_ROAD_REVIEW ?? "review");
await mkdir(out, { recursive: true });
const recipe = JSON.parse(await readFile(new URL("../../../content/packs/worldbuilder/roads/FarmTrack.roadrecipe.json", import.meta.url)));
const spec = roadRecipeSummary(recipe.id, recipe);
const { section, parts } = generateRoadModule(roadRecipeInput(recipe));
assert.equal(spec.clear.length, 2);
const model = {
  parts: parts.map(({ mesh, uvs, groundBlend }) => ({
    attributes: { position: { size: 3, values: mesh.positions }, uv: { size: 2, values: uvs }, _groundblend: { size: 1, values: groundBlend } },
    indices: mesh.indices,
  })),
  roadModule: { section, partOf: parts.map(p => p.material) },
};
const { def, tiles } = createFlatWorldTerrain({ name: "Farm", tilesX: 2, tilesZ: 1, tileQuads: 64, spacing: 2, baseHeight: 0 });
def.layers = ["meadow", "road"].map(id => ({ id, name: id, color: "#888888" }));
const points = [-80, -60, -40, -20, 0, 20, 40, 60, 80].map((x, i) => ({
  id: String(i), position: [x, 0, x === 40 ? 8 : 0], width: spec.groundWidth, falloff: ROAD_FALLOFF,
}));
const segments = points.slice(1).map((p, i) => ({
  id: "s" + i, startPointId: String(i), endPointId: p.id,
  paint: { enabled: true, layerId: "road", strength: spec.paintStrength, ...spec.paint },
  mesh: { enabled: true, assetId: spec.meshAsset, alignToTerrain: true, deform: true, clear: spec.clear },
  deform: { enabled: true, flatten: true, raiseTerrain: true, lowerTerrain: true },
}));
const line = { id: "farm", points, segments, coordinateSpace: "world", smooth: true };
def.splines = [line];
const world = createTerrainEditWorld(def, Array.from(tiles.values(), t => createFlatTerrainTile(def, t.x, t.z)));
const patches = createTerrainSplinePatches(world, line);
applyTerrainUndoPatches(world, patches);
const saved = captureWorldTerrainSave(world, world.tiles.keys(), new Map([...world.tiles.keys()].map(k => [k, "f32"])));
const decoded = new Map(saved.tiles.map(t => [t.key, decodeTerrainTile(t.bytes)]));
const ground = captureRoadGround(saved.def, [{ id: line.id, patches }]);
const regions = roadRegions(saved.def, ground);
const query = createSurfaceQuery(regions);
const mesh = buildRoadMeshes(terrainSplineMeshSource({ def: saved.def, tiles: decoded }), new Map([[spec.meshAsset, model]]), { cellSize: 64 });
assert.deepEqual(mesh.problems, []);
const lookup = { tile: (x, z) => decoded.get(x + "_" + z) };
function sample(x, z, source = lookup) {
  const height = terrainHeightAt(saved.def, source, x, z), weights = terrainLayerWeightsAt(saved.def, source, x, z);
  const detail = query(x, z, { height, weights, geometrySpacing: 2, paintSpacing: 2 });
  return { saved: { height, paint: weights[1] }, detail: { height: detail.height, paint: detail.weights[1] } };
}

// Intersect the vertical X=constant plane with every drawn triangle. These
// three stations have tangent +X, including the apex of the symmetric curve.
function slices(x, z) {
  const lines = [];
  for (const { attributes, indices } of mesh.chunks) {
    const p = attributes.position.values, uv = attributes.uv.values;
    for (let i = 0; i < indices.length; i += 3) {
      const cuts = [];
      for (let j = 0; j < 3; j++) {
        const a = indices[i+j], b = indices[i+(j+1)%3], ax = p[3*a], bx = p[3*b];
        if ((ax > x) === (bx > x)) continue;
        const mix = (u, v) => u + (v-u) * (x-ax) / (bx-ax);
        cuts.push({ t: z - mix(p[3*a+2], p[3*b+2]), y: mix(p[3*a+1], p[3*b+1]), u: mix(uv[2*a], uv[2*b]) });
      }
      if (cuts.length === 2 && Math.abs(cuts[0].t - cuts[1].t) > 1e-8) lines.push(cuts.sort((a,b) => a.t-b.t));
    }
  }
  return lines;
}
const fmt = n => n.toFixed(4);
const reports = [], rows = [];
for (const [label, index] of [["Düz", 2], ["Viraj", 6], ["Tile birleşimi", 4]]) {
  const [x, , z] = points[index].position;
  const lines = slices(x, z);
  const meshAt = t => {
    const heights = lines.filter(([a,b]) => a.t <= t && b.t >= t).map(([a,b]) => a.y + (b.y-a.y)*(t-a.t)/(b.t-a.t));
    return heights.length ? Math.max(...heights) : null;
  };
  const samples = Array.from({ length: 2401 }, (_, i) => {
    const t = (i-1200)/200;
    return { t, ...sample(x, z-t), mesh: meshAt(t) };
  });
  const tracks = [-1, 1].map(sign => {
    const inner = recipe.carriageway.centre / 2, outer = section.carriagewayWidth / 2;
    const spans = lines.filter(([a,b]) => Math.min(a.u*sign,b.u*sign) >= inner-1e-5 && Math.max(a.u*sign,b.u*sign) <= outer+1e-5);
    const ends = spans.flat().sort((a,b) => a.t-b.t);
    const a = ends[0], b = ends.at(-1);
    assert.ok(b.t - a.t > 0.8);
    const chord = t => a.y + (b.y-a.y) * (t-a.t) / (b.t-a.t);
    const depth = Math.max(...ends.map(p => chord(p.t)-p.y));
    return { left: a.t, right: b.t, axis: (a.t+b.t)/2, depth };
  });
  const spacing = tracks[1].axis - tracks[0].axis;
  const measure = key => {
    const shoulder = [-1,1].map(side => sample(x, z-side*spec.groundWidth/2)[key].height);
    const gap = samples.filter(p => Math.abs(p.t) < 0.9 && p[key].paint < 0.01 && (p.mesh ?? -Infinity) <= p[key].height);
    const grass = gap.length ? gap.at(-1).t - gap[0].t : 0;
    const painted = samples.filter(p => p[key].paint >= 0.01);
    const width = painted.at(-1).t - painted[0].t;
    return { shoulder, grass, width };
  };
  const seam = x === 0 ? ["saved","detail"].map(key => Math.max(...samples.map(p => {
    const from = side => sample(x, z-p.t, { tile: (i,j) => i === side ? lookup.tile(i,j) : undefined })[key].height;
    return Math.abs(from(0)-from(1));
  }))) : null;
  const saved = measure("saved"), detail = measure("detail");
  assert.ok(detail.grass > 0 && detail.width < saved.width);
  if (seam) assert.deepEqual(seam, [0,0]);
  console.log(label, { spacing, depths: tracks.map(t => t.depth), saved, detail, seam });
  reports.push({ label, x, z, spacing, tracks, saved, detail, seam, samples });
  const poly = (fn, color) => '<polyline fill="none" stroke="' + color + '" stroke-width="2" points="' +
    samples.map(p => (500+80*p.t).toFixed(1) + "," + fn(p).toFixed(2)).join(" ") + '"/>';
  const plots = ["saved","detail"].map((k,i) => '<figure>' + (i ? "Bölgesel aday" : "Kayıtlı arazi") +
    '<svg viewBox="0 0 1000 300"><path stroke="#596268" d="M500 0V300M20 145H980M20 270H980"/>' +
    poly(p => 98-2000*p[k].height, "#91c6ff") + poly(p => 98-2000*Math.max(p[k].height,p.mesh ?? -Infinity), "#ffbb61") +
    poly(p => 270-260*p[k].paint, "#45e8b6") + '</svg></figure>');
  rows.push('<h2>' + label + ' · X ' + x + ' m, Z ' + z + ' m</h2><section>' + plots.join("") + '</section><p>İz eksenleri arası ' +
    fmt(spacing) + ' m · Sol ve sağ iz derinliği ' + tracks.map(t => fmt(t.depth*1000)).join(" / ") + ' mm · Orta çim ' +
    fmt(saved.grass) + ' → ' + fmt(detail.grass) + ' m · Boya dış sınırları arası ' + fmt(saved.width) + ' → ' + fmt(detail.width) +
    ' m · Banket kotları ' + saved.shoulder.map(fmt).join(" / ") + ' → ' + detail.shoulder.map(fmt).join(" / ") + ' m' +
    (seam ? ' · Birleşimde en büyük kot farkı ' + seam.map(fmt).join(" / ") + ' m' : '') + '</p>');
}
await writeFile(join(out, "farm.json"), JSON.stringify({ recipe: recipe.id, samplesPerMetre: 200, reports }));
await writeFile(join(out, "farm.html"), '<!doctype html><meta charset="utf-8"><title>FarmTrack</title><style>body{background:#171b1c;color:#ddd;font:16px system-ui;margin:2vw}section{display:flex;gap:16px}figure{margin:0;flex:1}svg{background:#232829;display:block;margin-top:8px}</style><h1>FarmTrack · Çift izli tarla yolu</h1><p>Her kesit −6 m ile +6 m arasında, 5 mm aralıkla örneklendi. Üstte turuncu çizgi görünen yüzeyi, altta yeşil çizgi yol boyasını gösteriyor. Ortadaki dik çizgi yol ekseni.</p><p>Çim genişliği için modelin örtmediği ve yol boyasının %1’in altında kaldığı orta şerit ölçüldü. Reçetede kalıcı oluk yok. Derinlik, her izin iki üst kenarını birleştiren doğruya göre ölçüldü.</p>' + rows.join(""));
