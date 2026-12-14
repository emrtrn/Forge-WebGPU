// node tests/smoke/psl/compareRelief.mjs <natural-run> <town-run> [reference-run]
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest } from "../tge/shared.mjs";

const [natural, town, old = "psl1"] = process.argv.slice(2);
const root = join(REPO_ROOT, ".forge-cache", "psl");
const json = async (...path) => JSON.parse(await readFile(join(root, ...path), "utf8"));
const id = "PslMountainTowns";
const captures = new Map();
for (const run of [natural, town, old]) {
  assert.match(run, /^[a-z0-9_-]+$/i);
  const info = await json(run, "shots", id + ".json");
  assert.equal(info.proof.isWebGPUBackend, true);
  assert.equal(info.resourceErrors, 0);
  assert.deepEqual(info.errors, []);
  assert.deepEqual(info.viewport, { width: 1920, height: 1080 });
  const camera = await json(run, "cameras.json");
  assert.equal(info.fov, camera.fov);
  assert.equal(info.shots.length, camera.scenes[id].poses.length);
  if (run !== natural) assert.deepEqual(info.environment, captures.get(natural).info.environment);
  captures.set(run, { info, poses: camera.scenes[id].poses });
}
const metrics = await json(town, "relief.json");
assert.equal(metrics.outside, 0);
const world = (await json(town, "generation.json")).scenes[id];
const html = [`<!doctype html><html lang="tr"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PSL.1R · Dağ yerleşimleri</title>
<style>
body{margin:3vw;background:#111719;color:#ecf0ec;font:16px/1.5 system-ui}
section{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))}
figure{margin:0}img{width:100%;display:block}figcaption{margin:8px 0;color:#b7decd}
nav{display:flex;gap:24px;flex-wrap:wrap}a{color:#a7d9f2}p{max-width:85ch}h2{margin-top:2.4em}
</style><h1>PSL.1R · Dağ yerleşimleri</h1>
<nav><a href="#old">Eski merkezler</a><a href="#new">Yeni merkezler</a><a href="#walk">Yürüyüş</a></nav>
<p>2 km · Tohum 1 · WebGPU · 1920 × 1080. Kareye tıklayarak tam boy açabilirsiniz.</p>
<p>${metrics.vertices.toLocaleString("tr-TR")} arazi noktasından ${metrics.changed.toLocaleString("tr-TR")} tanesi değişti.
Yol ve temel geçişlerinin dışında değişen nokta sayısı <b>${metrics.outside}</b>.
En büyük kazı ${metrics.maxCutM.toFixed(2)} m, dolgu ${metrics.maxFillM.toFixed(2)} m.</p>
<h2 id="old">PSL.1'in eski kasaba konumları</h2>
<p>Her satırda kamera sabit. Son sütunda eski merkezin nasıl göründüğüne bakın. Kasabalar yeni konumlara taşındı.</p>`];

async function row(entries, fixed = true) {
  let view;
  html.push("<section>");
  for (const [run, key, label] of entries) {
    const { info, poses } = captures.get(run);
    const pose = poses.find(p => p.id === key);
    const shot = info.shots.find(s => s.pose === key);
    assert.equal(shot.file, id + "-" + key + ".png");
    const path = run + "/shots/" + shot.file;
    assert.equal(digest(await readFile(join(root, path))), shot.hash);
    const at = [info.fov, pose.position, pose.target];
    if (fixed && view) assert.deepEqual(at, view);
    view = at;
    html.push(`<figure><figcaption>${label}</figcaption><a href="${path}"><img loading="lazy" alt="${label}" src="${path}"></a></figure>`);
  }
  html.push("</section>");
}
for (const site of world.settlements) {
  for (const pose of ["overview", "near"]) {
    const key = site.id + "-" + pose;
    await row([[natural, key, "Doğal arazi"], [old, key, "PSL.1 · Eski yerleşim"], [town, "previous-" + key, "PSL.1R · Aynı konum"]]);
  }
}
html.push('<h2 id="new">PSL.1R konumlarında arazi ve yerleşim</h2>');
for (const [i, site] of world.settlements.entries()) {
  const missing = site.unmet.reduce((sum, item) => sum + item.missing, 0);
  html.push(`<h3>Kasaba ${i + 1}</h3><p>${site.requested} öğeden ${site.requested - missing} tanesi yerleşti.
  Sığmayan ${missing} öğe var. Çekirdekte ortalama mutlak kot değişimi ${site.ground.reliefLossM.core} m.</p>`);
  for (const pose of ["overview", "near"]) {
    const key = site.id + "-" + pose;
    await row([[natural, "current-" + key, "Doğal arazi"], [town, key, "PSL.1R · Yerleşim"]]);
  }
}
html.push('<h2 id="walk">PSL.1R · Yürüyüş yüksekliğinden</h2>');
for (const [i, site] of world.settlements.entries()) {
  const prefix = "Kasaba " + (i + 1);
  await row([[town, site.id + "-main", prefix + " · Ana yol"], [town, site.id + "-street", prefix + " · Sokak"]], false);
}
await writeFile(join(root, town + ".html"), html.join("\n") + "</html>");
