// Measure the display luminance of the same projected terrain patches during
// the headed WebGPU camera walk. A screen-space diagnostic, not a visibility
// or optical-flow proof: occlusion and viewing angle can change the sample.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import sharp from "sharp";

const run = resolve(process.argv[2]), out = join(run, process.env.FORGE_ROAD_REVIEW ?? "review");
const json = async name => JSON.parse(await readFile(join(out, name + ".json"), "utf8"));
const { scenes } = JSON.parse(await readFile(join(run, "roads.json"), "utf8"));
function luma(data, width, channels, x, y) {
  const i = (Math.floor(y) * width + Math.floor(x)) * channels;
  return data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
}
function patch(data, info, x, y) {
  if (x < 4 || y < 4 || x >= info.width - 4 || y >= info.height - 4) return null;
  const fx = x - Math.floor(x), fy = y - Math.floor(y);
  let sum = 0;
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const at = (a, b) => luma(data, info.width, info.channels, x + dx + a, y + dy + b);
    sum += (1-fy) * ((1-fx)*at(0, 0) + fx*at(1, 0)) + fy*((1-fx)*at(0, 1) + fx*at(1, 1));
  }
  return sum / 25;
}
function stats(values) {
  const sorted = [...values].sort((a, b) => a-b);
  return { n: sorted.length, mean: sorted.reduce((a,b) => a+b, 0) / sorted.length,
    p95: sorted[Math.ceil(sorted.length*0.95)-1], max: sorted.at(-1) };
}
const records = [];
async function foreground(file) {
  const { data, info } = await sharp(join(out, file)).extract({ left: 672, top: 648, width: 576, height: 324 }).raw().toBuffer({ resolveWithObject: true });
  const values = [];
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) values.push(luma(data, info.width, info.channels, x, y));
  values.sort((a, b) => a-b);
  return { p95: values[Math.ceil(values.length * 0.95)-1], p99: values[Math.ceil(values.length * 0.99)-1], above220: values.filter(v => v > 220).length / values.length };
}
for (const name of Object.keys(scenes)) {
  const report = await json(name);
  assert.deepEqual(report.errors, []);
  const runs = {};
  for (const mode of ["base", "combined"]) {
    const frames = report.shots.filter(s => s.mode === mode && s.pose.startsWith("motion-"));
    assert.equal(frames.length, 20);
    const samples = new Map();
    for (const frame of frames) {
      const { data, info } = await sharp(join(out, frame.file)).raw().toBuffer({ resolveWithObject: true });
      for (const point of frame.state.points) {
        if (!point.pixel) continue;
        const value = patch(data, info, ...point.pixel);
        if (value === null) continue;
        const key = `${point.x},${point.z}`;
        let entry = samples.get(key);
        if (!entry) samples.set(key, entry = { distance: point.distance, values: [] });
        entry.values.push(value);
      }
    }
    runs[mode] = { frames, samples };
  }
  // Same camera positions and comparable ground patches in the two variants.
  for (let i = 0; i < runs.base.frames.length; i++) assert.deepEqual(runs.base.frames[i].state.camera, runs.combined.frames[i].state.camera);
  const common = [...runs.base.samples].filter(([key, p]) => p.values.length === 20 && runs.combined.samples.get(key)?.values.length === 20);
  const groups = [];
  for (const distance of [20, 35, 55, 80]) {
    const points = common.filter(([, p]) => p.distance === distance);
    if (!points.length) continue;
    const measure = mode => stats(points.flatMap(([key]) => {
      const { values } = runs[mode].samples.get(key);
      return values.slice(1).map((v, i) => Math.abs(v - values[i]));
    }));
    groups.push({ distance, points: points.length, base: measure("base"), combined: measure("combined") });
  }
  const weather = report.shots.filter(s => s.pose === "rain").map(s => ({ mode: s.mode,
    wetness: s.state.environment.surface.wetness, puddleFill: s.state.environment.surface.puddleFill,
    particles: s.state.precipitation.reduce((sum, p) => sum+p.count, 0) }));
  const lighting = [];
  for (const mode of ["base", "combined"]) for (const condition of ["dry", "wet", "rain"]) {
    const pose = condition === "rain" ? "rain" : scenes[name].poses[2].id + (condition === "wet" ? "-wet" : "");
    const shot = report.shots.find(s => s.mode === mode && s.pose === pose);
    lighting.push({ mode, condition, ...await foreground(shot.file) });
  }
  records.push({ name, groups, weather, lighting });
  console.log(name, JSON.stringify(groups), JSON.stringify(weather));
}
const values = s => `${s.mean.toFixed(2)} / ${s.p95.toFixed(2)} / ${s.max.toFixed(2)}`;
const rows = records.flatMap(r => r.groups.map(g => `<tr><th>${r.name}</th><td>${g.distance} m</td><td>${g.points}</td><td>${values(g.base)}</td><td>${values(g.combined)}</td></tr>`));
const rain = records.flatMap(r => r.weather.map(w => `<tr><th>${r.name}</th><td>${w.mode === "base" ? "Kayıtlı" : "Aday"}</td><td>${w.wetness}</td><td>${w.puddleFill}</td><td>${w.particles}</td></tr>`));
const highlights = records.flatMap(r => r.lighting.map(s => `<tr><th>${r.name}</th><td>${s.mode === "base" ? "Kayıtlı" : "Aday"}</td><td>${({ dry: "Kuru", wet: "Islak", rain: "Yağış" })[s.condition]}</td><td>${s.p95.toFixed(1)}</td><td>${s.p99.toFixed(1)}</td><td>${(100*s.above220).toFixed(3)}%</td></tr>`));
await writeFile(join(out, "motion.json"), JSON.stringify(records, null, 2));
await writeFile(join(out, "motion.html"), `<!doctype html><meta charset="utf-8"><title>Yüzey.5 · Kamera hareketi</title><style>body{background:#171b1c;color:#eee;font:16px system-ui;margin:3vw}table{border-collapse:collapse}td,th{padding:12px;border:1px solid #596664;text-align:left}</style><h1>Kamera hareketi · 6,65 m</h1><p>Her iki görünümde aynı konumlar. 20 kare boyunca ekranda kalan referans noktalarının 5 × 5 piksel çevresinde kareden kareye parlaklık değişimi (0–255). Ortalama / p95 / maksimum. Uzaklıklar başlangıç kamerasına göre. Örtülme, bakış açısı ve LOD değişimi de ölçümü etkileyebilir. Gözle inceleme için ana galerideki kamera dizisini oynatın.</p><table><tr><th>Sahne</th><th>Uzaklık</th><th>Nokta</th><th>Kayıtlı</th><th>Aday</th></tr>${rows.join("")}</table><h2>Gerçek yağış</h2><table><tr><th>Sahne</th><th>Görünüm</th><th>Islaklık</th><th>Su birikintisi</th><th>Çizilen yağış parçacığı</th></tr>${rain.join("")}</table><h2>Ön planda parlaklık</h2><p>Aynı yaya kamerasında x=672–1247, y=648–971 piksel bölgesi. Görüntünün parlaklık dağılımı, ıslak zemindeki yansıma ve yağış da dahil.</p><table><tr><th>Sahne</th><th>Görünüm</th><th>Hava</th><th>p95</th><th>p99</th><th>220 üstü</th></tr>${highlights.join("")}</table>`);
