// node tests/smoke/yuzey/report.mjs <prepared-run>
// Self-contained offline index. Verify the expected evidence before claiming
// completeness; keep the index browsable even when a capture is missing.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const html = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const url = path => String(path).replaceAll("\\", "/").split("/").map(encodeURIComponent).join("/");
const number = value => Number.isFinite(value) ? value.toLocaleString("tr-TR", { maximumFractionDigits: 3 }) : "—";
const vector = values => (values ?? []).map(number).join(" / ");
const link = (path, label) => `<a href="${url(path)}">${html(label)}</a>`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const titles = {
  PriWild: "Orman", PriVillage: "Köy ve tarım", PriMountains: "Dağlık arazi",
  SurfaceFlat: "Kontrollü düz arazi", SurfaceManual: "World Builder kullanılmayan arazi",
};
const sectionTitles = {
  diagonal: "Çapraz patika", "between-rows": "Örnekler arası patika",
  axis: "Izgaraya paralel patika", "off-path": "Yol dışı kontrol noktası",
  "farm-track": "Tarla yolu", overlap: "Örtüşen üç kaynak", polygon: "Çokgen", brush: "Fırça",
};
const viewTitles = { top: "Tepeden", side: "Yüzeye yakın yandan", walk: "Yaya", vehicle: "Araç" };
const kinds = { bare: "Bitki kapalı", plants: "Bitki açık", wire: "WebGPU tel kafes" };

export async function report(run) {
  const sourceBytes = await readFile(join(run, "surface.json"));
  const source = JSON.parse(sourceBytes);
  const issues = [];
  const available = new Set(["surface.json"]);
  let validPngs = 0;
  let validSections = 0;
  const check = (passed, detail) => {
    if (!passed) issues.push(detail);
    return Boolean(passed);
  };
  async function bytes(path) {
    try {
      const data = await readFile(join(run, path));
      available.add(path);
      return data;
    } catch (error) {
      issues.push(`${path} · ${error.code ?? error.message}`);
      return null;
    }
  }
  async function json(path) {
    const data = await bytes(path);
    if (!data) return null;
    try {
      return JSON.parse(data);
    } catch {
      issues.push(path + " · JSON okunamadı");
      return null;
    }
  }
  const generation = await json("generation.json");
  const controls = await json("controls.json");
  const index = await json("sections/index.json");
  const pri = await json("cameras.json");
  let sunlight;
  if (generation) check(same(generation.packs, source.packs), "Üretim ve yüzey paket özetleri uyuşmuyor");
  const widthSweeps = [];
  for (const key of ["widthSweep", "widthSweepNarrow"]) {
    const sweep = controls?.SurfaceFlat?.[key];
    if (!check(sweep?.angles?.length && sweep?.offsetsM?.length &&
      sweep.angles.every(angle => angle.widthsM?.length === sweep.offsetsM.length),
      key + " · açı ve konum örnekleri eksik")) continue;
    const widths = sweep.angles.flatMap(angle => angle.widthsM);
    if (!check(widths.every(width => Number.isFinite(width) && width >= 0) &&
      Number.isFinite(sweep.trailWidth) && Number.isFinite(sweep.fade) && Number.isFinite(sweep.targetM),
      key + " · geçersiz genişlik değeri")) continue;
    const count = widths.length;
    const targetM = sweep.trailWidth + sweep.fade;
    const minM = Math.min(...widths), maxM = Math.max(...widths);
    const missing = widths.filter(width => width === 0).length;
    const meanAbsoluteErrorM = widths.reduce((sum, width) => sum + Math.abs(width - targetM), 0) / count;
    const close = (a, b) => Math.abs(a - b) < 1e-9;
    check(close(targetM, sweep.targetM) && close(minM, sweep.minM) && close(maxM, sweep.maxM) &&
      close(meanAbsoluteErrorM, sweep.meanAbsoluteErrorM) && count === sweep.count && missing === sweep.missing,
      key + " · ham genişliklerden hesaplanan özet uyuşmuyor");
    widthSweeps.push({ trailWidth: sweep.trailWidth, fade: sweep.fade, targetM, minM, maxM, meanAbsoluteErrorM,
      missing, count });
  }
  const records = {};
  const expectedScenes = Object.keys(titles);
  check(same(Object.keys(source.scenes).sort(), expectedScenes.sort()), "Beş referans sahne eksik veya farklı");

  for (const [name, scene] of Object.entries(source.scenes)) {
    const recordPath = `surface-shots/${name}.json`;
    const record = records[name] = await json(recordPath);
    const shotRows = Array.isArray(record?.shots) ? record.shots : [];
    if (record) {
      check(record.commit === source.commit && record.trackedDiff === source.trackedDiff,
        recordPath + " · çekim ve üretim kaynakları farklı");
      check(record.scene === name && record.level === scene.level, recordPath + " · sahne farklı");
      check(record.surfaceHash === hash(sourceBytes), recordPath + " · surface.json özeti farklı");
      check(same(record.packs, source.packs), recordPath + " · paket özetleri farklı");
      check(record.proof?.isWebGPUBackend === true, recordPath + " · WebGPU kanıtı yok");
      check(record.resourceErrors === 0, recordPath + " · kaynak hatası veya eksik hata sayacı");
      check(Array.isArray(record.errors) && record.errors.length === 0, recordPath + " · tarayıcı hatası");
      if (Array.isArray(record.errors)) for (const error of record.errors) issues.push(name + " · " + error);
      if (record.failure) issues.push(name + " · " + record.failure);
      check(record.environment?.hour === 16 && record.environment?.season === "summer" &&
        record.environment?.weather === "clear" && record.environment?.wetness === 0 &&
        record.environment?.snowCoverage === 0, recordPath + " · sabit ortam farklı");
    }
    const generated = source.sources?.[name];
    if (generated) {
      check(scene.drive?.frames?.length > 1 && (source.referenceHash || same(pri?.scenes?.[name]?.drive, scene.drive)),
        name + " · sürüş rotası eksik veya farklı");
      const brief = await bytes("starter/" + generated.brief);
      try {
        const data = JSON.parse(brief).data;
        check(data.seed === generated.world.seed && data.terrainVersion === 3, name + " · brief tohum/sürüm farklı");
      } catch {
        issues.push(name + " · brief okunamadı");
      }
      if (brief) check(hash(brief) === generated.sha256, name + " · brief özeti farklı");
    } else {
      check(Boolean(controls?.[name]), name + " · kontrollü arazi kaydı eksik");
    }
    const expectedPoses = scene.sections.flatMap((section, i) => (i === 0 ? Object.keys(viewTitles) : ["top"])
      .map(view => section.id + "-" + view));
    check(same(scene.poses.map(pose => pose.id), expectedPoses), name + " · kamera listesi farklı");
    const expectedShots = [];
    for (const [i, pose] of scene.poses.entries()) {
      const planted = shotRows.find(row => row.pose === pose.id && row.kind === "plants");
      for (const kind of i === 0 ? ["bare", "plants", "wire"] : ["bare", "plants"]) {
        const file = `${name}-${pose.id}-${kind}.png`;
        const path = "surface-shots/" + file;
        expectedShots.push(file);
        const image = await bytes(path);
        const rows = shotRows.filter(row => row.file === file);
        check(rows.length === 1, path + " · çekim kaydı eksik veya birden fazla");
        const row = rows[0];
        if (!row || !image) continue;
        const before = issues.length;
        check(image.length >= 24 && image.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
          image.readUInt32BE(16) === 1920 && image.readUInt32BE(20) === 1080, path + " · PNG boyutu/başlığı farklı");
        check(hash(image) === row.hash, path + " · SHA-256 uyuşmuyor");
        check(row.pose === pose.id && row.kind === kind && same(row.position, pose.position) && same(row.target, pose.target),
          path + " · kamera kaydı farklı");
        const state = row.state;
        const sun = state?.lights?.find(light => light.name === "Sun/light");
        sunlight ??= sun;
        check(sun && same(sun, sunlight), path + " · güneş ayarları farklı veya eksik");
        check(state?.camera?.quaternion?.length === 4 && same(state.camera.quaternion, planted?.state?.camera?.quaternion),
          path + " · kamera yönü farklı veya eksik");
        if (kind === "plants") check(row.vegetation?.foliage?.attached && row.vegetation.foliage.visible,
          path + " · bitki örtüsü görünür değil");
        check(state?.quality?.level === "high" && state.quality.adaptive === false && state.quality.renderScale === 1 &&
          state.dpr === 1 && state.renderPixelRatio === 1 && same(state.pixels, [1920, 1080]) &&
          state.camera?.fov === source.fov && state.camera.position?.length === 3 &&
          state.camera.position.every((v, j) => Math.abs(v - pose.position[j]) < 1e-4),
          path + " · gerçek profil, çözünürlük veya kamera farklı");
        check(state?.environment?.hour === 16 && state.environment.season === "summer" &&
          state.environment.weather?.preset === "clear" && state.environment.surface?.wetness === 0 &&
          state.environment.surface?.snowCoverage === 0, path + " · gerçek ortam farklı");
        if (kind !== "plants") check(row.vegetation?.foliage?.attached === false &&
          row.vegetation?.plants?.attached === false && row.vegetation.ring === null, path + " · bitki kapatma kanıtı yok");
        if (kind === "wire") check(row.wireframe?.enabled === true && row.wireframe.materials > 0,
          path + " · çizilen tel kafes kanıtı yok");
        if (issues.length === before) validPngs++;
      }
    }
    if (record) check(same(shotRows.map(row => row.file).sort(), expectedShots.sort()), recordPath + " · beklenen çekim listesi farklı");
    for (const section of scene.sections) {
      const base = `sections/${name}/${section.id}/`;
      const before = issues.length;
      const profile = await json(base + "profile.json");
      if (profile) {
        check(profile.scene === name && profile.section?.id === section.id && same(profile.section.center, section.center) &&
          profile.spacing === scene.spacing && profile.samples?.length > 0 && profile.vertices?.length > 0,
          base + "profile.json · kesit veya örnekleme kaydı farklı");
      }
      for (const file of ["paint.svg", "height.svg", "wire.svg"]) {
        const image = await bytes(base + file);
        if (image) check(/<svg[\s>]/.test(image.toString()) && /<\/svg>/.test(image.toString()), base + file + " · SVG okunamadı");
      }
      const entry = index?.[name]?.[section.id];
      check(entry && ["profile", "paint", "height", "wire"].every(key =>
        entry[key]?.replaceAll("\\", "/") === base + key + (key === "profile" ? ".json" : ".svg")),
        base + " · kesit dizininde bağlantı eksik veya farklı");
      if (name === "PriMountains") {
        const center = profile?.samples?.find(sample => sample.offset === 0);
        check(Number.isFinite(section.referenceNaturalHeight) && Number.isFinite(center?.height) &&
          Number.isFinite(entry?.centerHeight) && Math.abs(center.height - entry.centerHeight) < 1e-9,
          base + " · doğal ve kayıtlı merkez kotu doğrulanamadı");
        if (section.id === "cut") check(entry?.centerHeight < section.referenceNaturalHeight, base + " · kazı kotu tutarsız");
        if (section.id === "fill") check(entry?.centerHeight > section.referenceNaturalHeight, base + " · dolgu kotu tutarsız");
      }
      if (issues.length === before) validSections++;
    }
  }

  const expectedPngs = Object.values(source.scenes).reduce((n, scene) => n + 2 * scene.poses.length + 1, 0);
  const expectedSections = Object.values(source.scenes).reduce((n, scene) => n + scene.sections.length, 0);
  function image(path, title, note = "") {
    return `<figure>${available.has(path)
      ? `<a href="${url(path)}" title="Tam boy aç"><img loading="lazy" src="${url(path)}" alt="${html(title)}"></a>`
      : '<div class="missing">Dosya eksik</div>'}
      <figcaption>${html(title)}${note ? `<small>${html(note)}</small>` : ""}</figcaption></figure>`;
  }
  const fileLink = (path, label) => available.has(path) ? link(path, label) : `<span class="bad">${html(label)} · eksik</span>`;

  function sectionMarkup(name, scene, section, i) {
    const base = `sections/${name}/${section.id}/`;
    const details = index?.[name]?.[section.id];
    const views = i === 0 ? Object.keys(viewTitles) : ["top"];
    const delta = details?.centerHeight - section.referenceNaturalHeight;
    return `<article>
      <h3>${html(section.label ?? sectionTitles[section.id] ?? section.id)}</h3>
      <p class="facts">Merkez XZ (${vector(section.center)}) m · Doğrultu (${vector(section.dir)})${section.id === "polygon" || !section.width ? "" : " · Genişlik " + number(section.width) + " m"} · Katman ${html(section.layer)}
        ${section.falloff === undefined ? "" : " · Geçiş " + number(section.falloff) + " m"}
        ${section.recipe ? " · Modül " + html(section.recipe) : ""}</p>
      ${section.note ? `<p class="note">${html(section.note)}</p>` : ""}
      <div class="measurement">
        ${image(base + "height.svg", "Yükseklik profili", "Kaydedilmiş arazi verisi (dünya Y)")}
        ${image(base + "paint.svg", "Ham boya ağırlığı", "Kaydedilmiş katman örnekleri")}
        ${image(base + "wire.svg", "Taban üçgenleri", "Kaydedilmiş 2 m taban ızgarasının kesiti")}
      </div>
      <p class="facts">Merkez Y ${number(details?.centerHeight)} m · Merkez katman ağırlığı ${number(details?.centerWeight)} ·
        ${fileLink(base + "profile.json", "Ham profil ve köşe verisi (JSON)")}</p>
      ${Number.isFinite(section.referenceNaturalHeight) && Number.isFinite(delta) ? `<p class="note">Yol öncesi doğal kot ${number(section.referenceNaturalHeight)} m ·
        Kaydedilmiş merkez kotu ${number(details.centerHeight)} m · Kot farkı (kayıtlı − doğal) ${delta > 0 ? "+" : ""}${number(delta)} m</p>` : ""}
      ${views.map(view => {
        const pose = scene.poses.find(p => p.id === section.id + "-" + view);
        const shot = kind => `surface-shots/${name}-${section.id}-${view}-${kind}.png`;
        return `<div class="view"><h4>${viewTitles[view]}</h4>
          <p class="facts">Kamera XYZ (${vector(pose?.position)}) · Hedef (${vector(pose?.target)})</p>
          <div class="pair">${image(shot("bare"), kinds.bare)}${image(shot("plants"), kinds.plants)}</div>
          ${i === 0 && view === "top" ? `<div class="wire">${image(shot("wire"), kinds.wire, "Canlı arazinin GPU'da çizilen LOD ağı")}</div>` : ""}
        </div>`;
      }).join("")}
    </article>`;
  }
  const sweepTable = `<div class="width-sweep">
    <h2>Kontrollü patika genişliği</h2>
    <p class="facts">Ölçümde boya ağırlığı en az %50 olan kesit aralıklarının toplam genişliği kullanılır. Kaybolan kesitler ortalama hataya 0 m genişlikle dahil edilir.</p>
    <div class="table-scroll"><table><thead><tr>
      <th scope="col">Patika / geçiş (m)</th><th scope="col">Hedef (m)</th><th scope="col">Ölçülen aralık (m)</th>
      <th scope="col">Ort. mutlak hata (cm)</th><th scope="col">Kaybolan kesit</th><th scope="col">Örnek sayısı</th>
    </tr></thead><tbody>${widthSweeps.map(row => `<tr>
      <th scope="row">${number(row.trailWidth)} / ${number(row.fade)}</th><td>${number(row.targetM)}</td>
      <td>${number(row.minM)} – ${number(row.maxM)}</td><td>${number(row.meanAbsoluteErrorM * 100)}</td>
      <td>${number(row.missing)}</td><td>${number(row.count)}</td>
    </tr>`).join("")}</tbody></table></div>
  </div>`;
  function sceneMarkup(name, scene) {
    const generated = source.sources?.[name];
    const record = records[name];
    const prefix = generated ? `Tohum ${generated.world.seed} · Arazi sürümü ${generated.world.terrainVersion} · ${html(generated.world.size)}`
      : "Sabit kontrollü düzen";
    const control = controls?.[name];
    return `<section id="${html(name)}">
      <h2>${html(name)} <span>${html(titles[name])}</span></h2>
      <p>${prefix} · Taban örnek aralığı ${number(scene.spacing)} m · ${scene.sections.length} kesit · ${scene.poses.length} kamera</p>
      <p class="facts">${fileLink(`surface-shots/${name}.json`, "Çekim kanıtları (JSON)")}
        ${generated ? " · " + fileLink("starter/" + generated.brief, "Sabit brief") : " · " + fileLink("controls.json", "Kontrol adımları")}
        ${record ? ` · Sahnenin tepe GPU belleği ${number(record.gpuPeakBytes / 1048576)} MiB · Tarayıcı ${html(record.browser)} · ${record.warnings.length} uyarı` : ""}
      </p>
      ${control ? `<p class="facts">Tile sınırı X=${number(control.seam?.x)} m · ${number(control.seam?.matchedRows)} eşleşen sıra</p>` : ""}
      ${control?.undoRedoEditsExact !== undefined ? `<p class="note">Geri alıp yeniden uyguladıktan sonra iki parçanın arazi verileri ${control.undoRedoEditsExact ? "birebir eşleşti" : "farklı çıktı"}.
        Silgi sonrası yol boyası ${control.eraseRestoredRoad ? "geri geldi" : "eski değere dönmedi"}.
        Spline silme kapsamı ve kalıcı kaynak durumları controls.json'da kayıtlı.</p>` : ""}
      ${scene.sections.map((section, i) => sectionMarkup(name, scene, section, i)).join("")}
    </section>`;
  }
  const issueList = issues.length ? `<details open><summary>${issues.length} kanıt sorunu</summary><ul>${issues.map(issue => `<li>${html(issue)}</li>`).join("")}</ul></details>` : "";
  const document = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Yüzey.0 · Referans ve ölçüm</title><style>
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0; background: #f2f3ef; color: #202922;
  font: 16px/1.5 system-ui, Segoe UI, sans-serif;
}
main, header { max-width: 1680px; margin: auto; padding: clamp(16px, 3vw, 42px); }
header { padding-bottom: 5px; }
h1 { margin: 0; font-size: clamp(28px, 4vw, 52px); letter-spacing: -.03em; }
h2 { font-size: 27px; margin: 0 0 5px; color: #213f31; }
h2 span { font-weight: 500; color: #54665c; }
h3 { font-size: 22px; margin: 0 0 5px; }
h4 { margin: 0; font-size: 18px; }
p { margin: 8px 0; }
.facts { color: #425449; font-size: 14px; overflow-wrap: anywhere; }
a { color: #225f48; text-decoration-thickness: 1px; text-underline-offset: 3px; }
nav { display: flex; flex-wrap: wrap; gap: 8px 18px; padding: 16px 0; border-top: 1px solid #d3ddd4; }
nav a { font-weight: 650; }
.summary {
  padding: 14px 18px; border: 1px solid #95bea5; background: #e7f3e8;
  border-radius: 8px; margin: 16px 0;
}
.bad, .missing { color: #943b20; }
.summary.bad { background: #fdf0e4; border-color: #dca27f; }
.summary strong { display: block; }
.width-sweep { background: white; border: 1px solid #d8ded8; border-radius: 8px; padding: 16px 18px; margin-bottom: 16px; }
.table-scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
th, td { border-bottom: 1px solid #d8ded8; padding: 10px 12px; text-align: left; white-space: nowrap; }
thead th { background: #e7f3e8; }
section { margin-bottom: 40px; scroll-margin-top: 20px; }
article {
  margin: 18px 0; padding: clamp(12px, 2vw, 24px);
  border: 1px solid #d8ded8; border-radius: 9px; background: #fff;
}
.note { background: #f6f1df; padding: 10px 12px; border-radius: 5px; }
.measurement, .pair {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 14px 0;
}
.pair { grid-template-columns: repeat(2, minmax(0, 1fr)); }
figure { margin: 0; min-width: 0; }
figure a { display: block; }
img {
  display: block; width: 100%; height: auto; border: 1px solid #c5d2c8;
  border-radius: 5px; background: #eceeea;
}
.pair img, .wire img { aspect-ratio: 16/9; }
figcaption { padding: 6px 0; font-weight: 600; font-size: 14px; }
figcaption small { display: block; color: #536658; font-weight: 400; }
.wire { max-width: 720px; margin: 10px 0; }
.view { padding-top: 16px; border-top: 1px solid #e0e7df; margin-top: 14px; }
.missing { display: grid; place-items: center; min-height: 150px; background: #f8eee6; border-radius: 5px; }
details { margin: 12px 0; }
li, code { overflow-wrap: anywhere; }
footer { font-size: 14px; color: #43564a; }
@media (max-width: 850px) {
  .measurement, .pair { grid-template-columns: 1fr; }
}
</style></head><body><header><h1>Yüzey.0</h1><p>Sabit kamera ve kesitlerde yol ile zemin referansı</p>
<div class="summary ${issues.length ? "bad" : ""}"><strong>${validPngs}/${expectedPngs} PNG ve ${validSections}/${expectedSections} ham kesit doğrulandı</strong>
Gerçek WebGPU · High · 1920 × 1080 · DPR 1 · FOV ${number(source.fov)}° · 16.00 yaz, açık hava, kuru zemin
<p>Her sahnenin ilk kesiti dört açıdan, diğer kesitler tepeden gösterilir. Bitki kapalıyken bitki sistemiyle dağıtılan kayalar da gizlenir. Yol kaplaması ve sabit nesneler görünür kalır. Görselleri tam çözünürlükte açabilirsiniz.</p>${issueList}</div>
${sweepTable}
<nav>${Object.keys(source.scenes).map(name => `<a href="#${html(name)}">${html(name)}</a>`).join("")}</nav>
<p class="facts">${fileLink("surface.json", "Kamera, sürüş rotası ve kaynak ayarları")} · ${fileLink("sections/index.json", "Kesit dizini")} · ${fileLink("generation.json", "Üretim")} · ${fileLink("cameras.json", "PRI kameraları")} · ${fileLink("controls.json", "Kontrollü düzenler")}</p>
<details><summary>Tekrar üretim bilgileri</summary><p>Üretim commit'i <code>${html(source.commit)}</code></p><p>Üretim fark özeti <code>${html(source.trackedDiff)}</code></p>
${Object.entries(source.packs ?? {}).map(([name, value]) => `<p>${html(name)} · ${number(value.files)} dosya · <code>${html(value.hash)}</code></p>`).join("")}
<p>Çekimlerin motor commit'i, kaynak fark özeti, ortam ışıkları, görüntü SHA-256 değerleri ve bellek kayıtları sahne JSON dosyalarındadır.</p></details>
</header><main>${Object.entries(source.scenes).map(([name, scene]) => sceneMarkup(name, scene)).join("")}
<footer>Görsel kusur incelemesi ve kabul kararı ayrıca kaydedilir. Sürüş rotasının kare ölçümü bu çekim kaydına dahil değildir.</footer></main></body></html>`;
  await writeFile(join(run, "index.html"), document);
  console.log(`${validPngs}/${expectedPngs} PNG, ${validSections}/${expectedSections} kesit doğrulandı · ${join(run, "index.html")}`);
  if (issues.length) {
    console.error(issues.join("\n"));
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  assert.ok(process.argv[2], "Hazırlanmış run dizinini belirt");
  await report(resolve(process.argv[2]));
}
