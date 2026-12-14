// node tests/smoke/psl/compare.mjs [baseline psl1]
// Verify both runs and link the original images for user review.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest } from "../tge/shared.mjs";

const root = join(REPO_ROOT, ".forge-cache", "psl");
const runs = [process.argv[2] ?? "baseline", process.argv[3] ?? "psl1"];
for (const run of runs) assert.match(run, /^[a-z0-9_-]+$/i);
const json = async (...path) => JSON.parse(await readFile(join(root, ...path), "utf8"));
const [before, after] = await Promise.all(runs.map(run => json(run, "generation.json")));
assert.deepEqual(before.packs, after.packs);
const worlds = ["PslMountainTowns", "PslHillVillage", "PslValley", "PslPlain"];
const html = [`<!doctype html><html lang="tr"><meta charset="utf-8">
<title>PSL · Yerleşim karşılaştırması</title>
<style>
body{margin:2vw;background:#14191c;color:#eee;font:16px system-ui}
header,section{display:grid;grid-template-columns:1fr 1fr;gap:1vw}
header{position:sticky;top:0;background:#14191c;padding:12px 0;font-weight:bold}
a{color:#a6e1f5;margin-right:1em}img{width:100%;display:block}
h2{scroll-margin-top:60px}h3{margin-top:2em}
</style><h1>PSL · Yerleşim karşılaştırması</h1>
<nav>${worlds.map(id => `<a href="#${id}">${id}</a>`).join("")}</nav>
<p>Aynı tohum ve yerleşim sırası. Kameralar yeni merkezi ve yolları izler. Tam boy için kareye tıklayın.</p>
<header><span>PSL.0 · Taban</span><span>PSL.1 · Yer seçimi ve rölyef uyumu</span></header>`];
for (const id of worlds) {
  const pair = [before.scenes[id], after.scenes[id]];
  assert.deepEqual(pair[0].world, pair[1].world);
  const captures = await Promise.all(runs.map(run => json(run, "shots", id + ".json")));
  for (const c of captures) {
    assert.equal(c.proof.isWebGPUBackend, true);
    assert.equal(c.resourceErrors, 0);
    assert.deepEqual(c.errors, []);
    assert.deepEqual(c.viewport, { width: 1920, height: 1080 });
    assert.equal(c.shots.length, 8);
  }
  html.push(`<h2 id="${id}">${id}</h2>`);
  for (const index of [0, 1]) {
    const sites = pair.map(w => w.settlements[index]);
    const key = sites[0].id;
    assert.equal(key, sites[1].id);
    assert.equal(sites[0].requested, sites[1].requested);
    const [a, b] = sites.map(s => s.ground.pit);
    if (id !== "PslPlain") {
      for (const field of ["meanDeltaM", "meanRiseM"]) {
        assert.ok(a[field] > 0 && b[field] <= .7 * a[field], [id, key, field].join(" "));
      }
    }
    console.log(id, key, a.meanRiseM, "->", b.meanRiseM);
    html.push(`<h3>Yerleşim ${index + 1}</h3><section>`);
    for (const s of sites) {
      const p = s.ground.pit, missing = s.unmet.reduce((n, line) => n + line.missing, 0);
      html.push(`<div>Yüksek pay %${(p.higherShare * 100).toFixed(2)} · Ortalama fark ${p.meanDeltaM} m
        · Pozitif fark ${p.meanRiseM} m · Sığmayan ${missing}/${s.requested}</div>`);
    }
    html.push("</section>");
    for (const [pose, label] of [["overview", "Genel · 150 m"], ["near", "Yakın · 40 m"], ["main", "Ana yol"], ["street", "Sokak"]]) {
      html.push(`<h4>${label}</h4><section>`);
      for (const [i, c] of captures.entries()) {
        const name = key + "-" + pose;
        const shot = c.shots.find(s => s.pose === name || (pose === "street" && s.pose === name + "-frontage"));
        assert.equal(shot.file, id + "-" + shot.pose + ".png");
        const path = runs[i] + "/shots/" + shot.file;
        assert.equal(digest(await readFile(join(root, path))), shot.hash);
        html.push(`<div><a href="${path}"><img loading="lazy" alt="${shot.pose}" src="${path}"></a>
          ${shot.pose === name ? "" : "İç sokak yok. Ana yol cephesinden dışa bakış."}</div>`);
      }
      html.push("</section>");
    }
  }
}
await writeFile(join(root, "compare.html"), html.join("\n") + "</html>");
