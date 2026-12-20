// node tests/smoke/yuzey/materialReview.mjs <old run> <1k run> <2k run>
// Offline contact sheets and full-size comparisons from materialGpu.mjs.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import sharp from "sharp";
import { REPO_ROOT } from "../renderPaths.ts";
import { digest } from "../tge/shared.mjs";

const variants = ["old", "1k", "2k"];
const labels = ["Önceki", "1K", "2K"];
const groups = {
  PathGround: "Sıkışmış yol tabanı · 3 m",
  Earth: "Doğal toprak · 3,3 m",
  ForestFloor: "Orman zemini · 1,6 m",
  Meadow: "Çayır · 3,8 m",
  "trail-bend": "PriWild · Orman virajı",
};
const poses = {
  tiles: "4 × 4", walk: "Yaya", raking: "Eğik ışık", far: "Uzak",
  top: "Tepeden", side: "Yandan", vehicle: "Araç",
};
const runs = process.argv.slice(2).map(arg => resolve(arg));
assert.equal(runs.length, 3);
const root = join(REPO_ROOT, ".forge-cache/yuzey/material-review");
await mkdir(root, { recursive: true });
const output = await mkdtemp(join(root, "review-"));
console.log(output);
const url = (run, file) => relative(output, join(run, file)).split(/[\\/]/).map(encodeURIComponent).join("/");
const data = await Promise.all(runs.map(async run => JSON.parse(await readFile(join(run, "capture.json"), "utf8"))));
const shots = data.map((capture, i) => {
  assert.equal(capture.key, variants[i]);
  assert.ok(!capture.failure, capture.failure);
  assert.equal(capture.reference, data[0].reference);
  assert.equal(capture.commit, data[0].commit);
  assert.deepEqual(capture.scenes.map(s => s.shots.length), [32, 8]);
  for (const scene of capture.scenes) {
    assert.ok(scene.proof.isWebGPUBackend);
    assert.deepEqual(scene.proof.adapter, data[0].scenes[0].proof.adapter);
    assert.deepEqual(scene.errors, []);
  }
  return new Map(capture.scenes.flatMap(scene => scene.shots.map(shot => [shot.file, shot])));
});
assert.deepEqual(data[1].materials, data[2].materials);

// Centre crop of the same pixels. Report 8-bit luma differences as a scale
// indicator only. Motion, AA and shadow variation can contribute in PriWild.
const crop = { left: 704, top: 396, width: 512, height: 288 };
const luma = async bytes => {
  const rgb = await sharp(bytes).extract(crop).removeAlpha().raw().toBuffer();
  return Float32Array.from({ length: crop.width * crop.height }, (_, i) =>
    rgb[3 * i] * 0.2126 + rgb[3 * i + 1] * 0.7152 + rgb[3 * i + 2] * 0.0722);
};
const mean = l => l.reduce((s, v) => s + v, 0) / l.length;
const mad = (a, b) => mean(a.map((v, i) => Math.abs(v - b[i])));
const measurements = {};
const nav = Object.entries(groups).map(([key, title]) => '<a href="#' + key + '">' + title + '</a>').join(" · ");
const reports = runs.map((run, i) => '<a href="' + url(run, "capture.json") + '">' + labels[i] + '</a>').join(" · ");
let html = `<!doctype html><html lang="tr"><meta charset="utf-8">
<title>Yüzey.4a · Arazi materyalleri</title>
<style>
body{color:#e8ebed;background:#171b1e;font:16px system-ui;margin:1.5rem}
h2{padding-top:1.2em;border-top:1px solid #48545b}a{color:#9ad8c2}p{line-height:1.55}
article,header{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));text-align:center;gap:8px}
header{position:sticky;top:0;background:#263139;padding:.6em;font-weight:bold}
img{width:100%;display:block}img.square{width:min(100%,480px);margin:auto}
</style><h1>Yüzey.4a · Arazi materyalleri</h1>
<p>${nav}</p>
<p>Çekimler başlıklı Chrome'da WebGPU ile alındı. Yüksek kalite, 1920 × 1080, DPR 1, 60° görüş açısı.
Güneş eğik ışık çekimlerinde 17.15, diğerlerinde 16.00 konumunda. Hava açık, mevsim yaz.
Kuru ve ıslak çekimlerde yalnız yüzey ıslaklığı değişiyor. Düz alanda bitki ve orman rengi yaması kapalı.
Virajda ikisi de korunuyor.</p>
<p>Görüntüye tıklayarak özgün PNG'yi açabilirsiniz. Çekim kayıtları ${reports} ·
<a href="measurements.json">Merkezdeki 512 × 288 pikselde parlaklık farkı</a></p>
<header>${labels.map(l => "<span>" + l + "</span>").join("")}</header>`;

for (const [group, title] of Object.entries(groups)) {
  const wild = group === "trail-bend";
  const views = wild ? ["top", "side", "walk", "vehicle"] : ["tiles", "walk", "raking", "far"];
  html += `<h2 id="${group}">${title} · <a href="${group}.png">Yan yana özet</a></h2>`;
  const collage = [];
  let top = 0;
  for (const view of views) {
    const square = view === "tiles";
    const height = square ? 512 : 288;
    const centre = view === "raking";
    for (const wet of [false, true]) {
      const file = group + "-" + view + (wet ? "-wet.png" : "-dry.png");
      const row = poses[view] + (wet ? " · Islak" : " · Kuru");
      const images = await Promise.all(runs.map(async (run, i) => {
        const shot = shots[i].get(file);
        assert.deepEqual(shot.pose, shots[0].get(file).pose);
        assert.deepEqual(shot.state, shots[0].get(file).state);
        const bytes = await readFile(join(run, file));
        assert.equal(digest(bytes), shot.hash);
        const meta = await sharp(bytes).metadata();
        assert.deepEqual([meta.width, meta.height], [square ? 1080 : 1920, 1080]);
        return bytes;
      }));
      html += "<h3>" + row + "</h3><article>" + runs.map((run, i) => {
        const path = url(run, file);
        return `<a href="${path}"><img loading="lazy" class="${square ? "square" : ""}" src="${path}" alt="${row} ${labels[i]}"></a>`;
      }).join("") + "</article>";
      if (!square) {
        const [old, one, two] = await Promise.all(images.map(luma));
        measurements[file] = { mean: { old: mean(old), "1k": mean(one), "2k": mean(two) },
          oldVs1kMad: mad(old, one), "1kVs2kMad": mad(one, two) };
      }
      if (wet && view !== "walk") continue;
      for (const [i, image] of images.entries()) {
        const left = i * 512;
        const label = labels[i] + " · " + row + (centre ? " · %100" : "");
        const svg = `<svg width="512" height="32" xmlns="http://www.w3.org/2000/svg"><text x="12" y="22" font-family="Arial" font-size="17" fill="white">${label}</text></svg>`;
        collage.push({ input: Buffer.from(svg), left, top });
        const img = sharp(image);
        collage.push({ input: await (centre ? img.extract(crop) : img.resize(512, height)).png().toBuffer(), left, top: top + 32 });
      }
      top += 32 + height;
    }
  }
  await sharp({ create: { width: 1536, height: top, channels: 3, background: "#242e36" } })
    .composite(collage).png().toFile(join(output, group + ".png"));
}
await writeFile(join(output, "measurements.json"), JSON.stringify({ crop, measurements }, null, 2));
await writeFile(join(output, "index.html"), html + "</html>");
console.log("120 captures checked");
