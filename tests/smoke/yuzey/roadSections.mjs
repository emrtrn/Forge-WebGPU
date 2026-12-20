// Compare the reconstructed ground, saved triangles and regional CPU targets
// on the very same transects as the headed captures. No camera LOD in this report.
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { roadGroundAt } from "../../../src/engine/terrain/roadGround.ts";
import { roadRegions } from "../../../src/engine/terrain/roadRegions.ts";
import { createSurfaceQuery } from "../../../src/engine/terrain/surfaceRegions.ts";
import { terrainHeightAt, terrainLayerWeightsAt, TerrainTileMap } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { roadGroundForLevel } from "./roadGroundForLevel.mjs";

const run = resolve(process.argv[2]), out = join(run, process.env.FORGE_ROAD_REVIEW ?? "review");
await mkdir(out, { recursive: true });
const json = async file => JSON.parse(await readFile(file, "utf8"));
const { scenes } = await json(join(run, "roads.json"));
const data = {}, html = [];
function graph(points, field, unit) {
  const keys = ["ground", "saved", "detail"];
  const values = points.flatMap(p => keys.map(k => p[k][field]));
  const min = Math.min(...values), max = Math.max(...values);
  const lines = keys.map((key, i) => {
    const plot = points.map((p, j) => [10 + 780 * j / (points.length - 1),
      174 - 154 * (p[key][field] - min) / Math.max(0.001, max - min)].map(v => v.toFixed(2)).join(",")).join(" ");
    return '<polyline points="' + plot + '" fill="none" stroke="' + ["#b5c5c8", "#ffb056", "#34dfc9"][i] + '" stroke-width="2.5"/>';
  });
  return '<figure>' + unit + ' · ' + min.toFixed(3) + ' – ' + max.toFixed(3) +
    '<svg viewBox="0 0 800 190"><path d="M400 0V190" stroke="#666"/>' + lines.join("") + '</svg></figure>';
}
for (const [name, scene] of Object.entries(scenes)) {
  const dir = join(run, "starter", scene.level, "terrain");
  const def = (await json(join(dir, "terrain.terrain.json"))).data;
  const tiles = new TerrainTileMap();
  for (const file of await readdir(join(dir, "terrain.tiles"))) {
    if (file.endsWith(".tile.bin")) tiles.set(decodeTerrainTile(await readFile(join(dir, "terrain.tiles", file))));
  }
  const ground = await roadGroundForLevel(run, name, scene.level);
  const restore = roadGroundAt(def, ground);
  const query = createSurfaceQuery(roadRegions(def, ground));
  const road = def.layers.findIndex(l => l.id === "road");
  const sample = (x, z) => {
    const height = terrainHeightAt(def, tiles, x, z);
    const weights = terrainLayerWeightsAt(def, tiles, x, z);
    assert.ok(height !== null && weights);
    const target = query(x, z, { height, weights, geometrySpacing: def.spacing, paintSpacing: def.spacing });
    const before = [...weights], y = height + restore(x, z, before);
    assert.ok(Math.abs(target.weights.reduce((a,b) => a + b, 0) - 1) < 0.02);
    return { ground: { height: y, paint: before[road] }, saved: { height, paint: weights[road] },
      detail: { height: target.height, paint: target.weights[road] } };
  };
  const deckChecks = [];
  for (const deck of ground.bridgeDecks ?? []) {
    const [cx, cz] = deck.center, [dx, dz] = deck.direction;
    let saved = -Infinity, detail = -Infinity;
    for (let t = -deck.halfLength; t <= deck.halfLength; t += 0.25) {
      for (let u = -deck.halfWidth; u <= deck.halfWidth; u += 0.25) {
        const p = sample(cx + dx*t + dz*u, cz + dz*t - dx*u);
        saved = Math.max(saved, p.saved.height - deck.top);
        detail = Math.max(detail, p.detail.height - deck.top);
      }
    }
    assert.ok(detail <= -0.04, name + " deck clearance " + detail);
    deckChecks.push({ center: deck.center, saved, detail });
  }
  if (deckChecks.length) {
    data[name + "Decks"] = deckChecks;
    console.log(name, "Deck clearance", deckChecks);
    html.push('<h2>' + name + ' · Tabliye altındaki arazi</h2><p>25 cm aralıklı örneklerde tabliye üst kotuna göre en yüksek arazi kotu. Negatif değer arazinin tabliyenin altında olduğunu gösterir.</p><ul>' +
      deckChecks.map(d => '<li>' + d.center.join(', ') + ' · Kayıtlı ' + (100*d.saved).toFixed(1) + ' cm · Aday ' + (100*d.detail).toFixed(1) + ' cm</li>').join('') + '</ul>');
  }
  for (const { id, center: [x, z], dir: [dx, dz], width, splineId, bridgeSegment } of scene.sections) {
    const half = width > 3 ? 16 : 4;
    const points = Array.from({ length: 321 }, (_, i) => {
      const t = (i - 160) / 160 * half;
      return { t, ...sample(x - dz * t, z + dx * t) };
    });
    data[id] = points;
    const mid = points[160];
    console.log(name, id, "centre", mid.saved.height.toFixed(3), "=>", mid.detail.height.toFixed(3),
      "road", mid.saved.paint.toFixed(3), "=>", mid.detail.paint.toFixed(3));
    html.push('<h2>' + name + ' · ' + id + ' · ±' + half + ' m</h2><section>' +
      graph(points, "height", "Kot (m)") + graph(points, "paint", "Yol payı") + '</section>');
    if (bridgeSegment) {
      const r = def.splines.find(s => s.id === splineId);
      const segment = r.segments.find(s => s.id === bridgeSegment);
      const [u, , v] = r.points.find(p => p.id === segment.endPointId).position;
      const opening = Array.from({ length: 19 }, (_, i) => sample(x + (u-x)*(i+1)/20, z + (v-z)*(i+1)/20));
      data.opening = opening;
      console.log("Bridge max", Math.max(...opening.map(p => p.detail.paint)));
      assert.ok(opening.every(p => p.detail.paint < 0.001));
      const length = Math.hypot(u-x, v-z);
      const profile = Array.from({ length: 193 }, (_, i) => {
        const t = (i - 96) / 8;
        return { t, ...sample(x + (u-x)*t/length, z + (v-z)*t/length) };
      });
      data.bridgeApproach = profile;
      const adjacent = (key) => Math.max(...profile.slice(1).map((p, i) => Math.abs(p[key].height - profile[i][key].height)));
      console.log("Bridge approach max 12.5 cm step", "saved", adjacent("saved"), "detail", adjacent("detail"));
      html.push('<h2>' + name + ' · Köprü başı boyuna kesit · ±12 m</h2><section>' +
        graph(profile, "height", "Kot (m)") + graph(profile, "paint", "Yol payı") + '</section>');
    }
  }
}
await writeFile(join(out, "sections.json"), JSON.stringify(data));
await writeFile(join(out, "sections.html"), '<!doctype html><meta charset="utf-8"><style>body{background:#171b1c;color:#b5c5c8;font:16px system-ui;margin:2vw}section{display:flex;gap:20px}figure{margin:0;flex:1}svg{background:#232829;display:block}</style><h1>Yüzey.5 · Enkesitler</h1>Yol etkisi çıkarılmış zemin · <span style="color:#ffb056">Kayıtlı arazi</span> · <span style="color:#34dfc9">Bölgesel hedef</span><p>Ortadaki çizgi yol eksenini gösterir. Eğriler araziyi gösterir, yol ve köprü modelleri hariçtir.</p>' + html.join(""));
