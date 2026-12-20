// node tests/smoke/yuzey/roadGpu.mjs .forge-cache/yuzey5-... [PriWild ...]
import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { SMOKE_VIEWPORT } from "../renderPaths.ts";
import { openSmokeLevel } from "../smokePage.ts";
import { digest, requireWebGpu, setCaptureEnvironment, settle, watchPageErrors, withCaptureBrowser } from "../tge/shared.mjs";
import { roadGroundForLevel } from "./roadGroundForLevel.mjs";

const [dir, ...only] = process.argv.slice(2).filter(a => !a.startsWith("--"));
const geometryOnly = process.argv.includes("--refresh-geometry");
const regionsOnly = process.argv.includes("--refresh-regions");
const contextOnly = process.argv.includes("--refresh-context");
const deckOnly = process.argv.includes("--refresh-deck");
const run = resolve(dir);
const read = async file => JSON.parse(await readFile(join(run, file + ".json"), "utf8"));
const { scenes, fov } = await read("roads");
const review = process.env.FORGE_ROAD_REVIEW ?? "review";
const previousReview = process.env.FORGE_ROAD_PREVIOUS_REVIEW ?? "review";
const out = join(run, review);
await mkdir(out, { recursive: true });
const modes = ["base", "geometry", "paint", "material", "combined"];
const names = ["Mevcut", "Geometri", "Boya", "Materyal", "Birleşik"];

async function capture(browser, baseURL, name) {
  const { level, poses } = scenes[name];
  const page = await browser.newPage({ baseURL, viewport: SMOKE_VIEWPORT, deviceScaleFactor: 1 });
  const errors = watchPageErrors(page), shots = [];
  const info = { errors, shots };
  if (contextOnly) {
    const previous = await read(review + "/" + name);
    assert.deepEqual(previous.errors, []);
    shots.push(...previous.shots.filter(s => !s.pose.endsWith("-context")));
  }
  if (deckOnly) {
    const previous = await read(review + "/" + name);
    assert.deepEqual(previous.errors, []);
    shots.push(...previous.shots.filter(s => !(s.pose.startsWith("bridge-end-") && ["geometry", "combined"].includes(s.mode))));
  }
  if (regionsOnly) {
    const previous = await read(previousReview + "/" + name);
    assert.deepEqual(previous.errors, []);
    for (const shot of previous.shots.filter(s => ["base", "material"].includes(s.mode) && s.pose !== "rain" && !s.pose.startsWith("motion-"))) {
      await copyFile(join(run, previousReview, shot.file), join(out, shot.file));
      shots.push({ ...shot, reusedFrom: previousReview });
    }
  }
  if (geometryOnly) {
    const previous = await read(review + "/" + name);
    assert.deepEqual(previous.errors, []);
    shots.push(...previous.shots.filter(s => s.mode !== "geometry" && s.mode !== "combined" && s.pose !== "rain" && !s.pose.startsWith("motion-")));
  }
  page.on("console", msg => {
    if (/GPUValidationError|Error while parsing WGSL|invalid shader|uncaptured error|not drawn|paints with its colour/i.test(msg.text())) errors.push(msg.text());
  });
  try {
    const canvas = page.locator("canvas[data-forge-ready='1']");
    console.log("Opening", name);
    await openSmokeLevel(page, level, poses[0]);
    info.proof = await requireWebGpu(canvas);
    assert.doesNotMatch(JSON.stringify(info.proof.adapter), /swiftshader|llvmpipe/i);
    info.environment = await setCaptureEnvironment(page);
    await settle(page, true);
    await page.evaluate(async ({ ground, fov }) => {
      const dev = window.__forgeDev;
      dev.cameraFov(fov);
      dev.setWeatherDrivesSurface(false);
      dev.setHour(16);
      dev.pause();
      const { taggedTerrainViews } = await import("/src/render/sync/debugTags.ts");
      const { roadRegions } = await import("/src/engine/terrain/roadRegions.ts");
      const host = dev.host();
      const [{ view, def }] = taggedTerrainViews(host.world.scene);
      const regions = roadRegions(def, ground);
      if (regions.length !== 2 || host.quality.level !== "high" || host.quality.adaptive) throw Error("Unexpected scene");
      const roadLayer = def.layers.findIndex(l => l.id === "road");
      window.roadHeightLayers = view.layerTextures.heightInAlpha;
      if (!window.roadHeightLayers[roadLayer]) throw Error("Road layer has no scan height");
      window.roadMode = mode => view.setSurfaceRegions(regions.filter(r => mode === "combined" ||
        (mode === "geometry" && r.geometrySpacing) || (mode === "paint" && r.paintSpacing)),
        mode === "material" || mode === "combined" ? { roadLayer } : {});
      window.roadFrame = async (pose, wetness) => {
        dev.moveCamera(...pose.position, pose.target);
        dev.setSurface({ wetness, snowCoverage: 0, puddleFill: 0 });
        for (let i = 0; i < 44; i++) await dev.step(0);
        await host.renderer.backend.device.queue.onSubmittedWorkDone();
        return { position: host.camera.position.toArray(), paint: view.regionalPaintStats, environment: dev.environmentState() };
      };
    }, { ground: await roadGroundForLevel(run, name, level), fov });
    info.heightLayers = await page.evaluate(() => window.roadHeightLayers);
    console.log(name, "height layer flags", info.heightLayers);
    async function shoot(mode, pose, suffix = "", wet = 0) {
      const state = await page.evaluate(([pose, wet]) => window.roadFrame(pose, wet), [pose, wet]);
      assert.ok(state.position.every((v, i) => Math.abs(v - pose.position[i]) < 1e-4));
      assert.equal(state.environment.hour, 16);
      assert.equal(state.environment.surface.wetness, wet);
      if (state.paint) assert.equal(state.paint.pending, 0);
      const file = name + "-" + pose.id + suffix + "-" + mode + ".png";
      const bytes = await canvas.screenshot({ path: join(out, file), timeout: 45000 });
      assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1920, 1080]);
      shots.push({ mode, pose: pose.id + suffix, file, hash: digest(bytes), state });
      console.log(file);
      assert.deepEqual(errors, []);
    }
    if (contextOnly || deckOnly) {
      const bridge = scenes[name].sections.find(s => s.bridgeSegment);
      const cells = join(run, "starter", level, "cells");
      const actors = (await Promise.all((await readdir(cells)).filter(f => f.endsWith(".json")).map(async f => JSON.parse(await readFile(join(cells, f), "utf8"))))).flatMap(c => c.actors);
      const bridgeActor = actors.find(a => a.components?.role?.role === "structure.bridge" && a.components.role.stage === "roads");
      assert.ok(bridgeActor);
      const [x, z] = bridge.center, [dx, dz] = bridge.dir, y = bridge.splineHeight;
      const contextual = [poses.find(p => p.id === "bridge-end-top"), poses.find(p => p.id === "junction-top"),
        { id: "bridge-end-oblique", position: [x-dx*12+dz*7, y+5, z-dz*12-dx*7], target: [x+dx*7, y+0.3, z+dz*7] }];
      for (const mode of deckOnly ? ["combined"] : ["base", "combined"]) {
        await page.evaluate(mode => window.roadMode(mode), mode);
        for (const pose of deckOnly ? contextual.filter(p => p.id.startsWith("bridge-")) : contextual) {
          await page.evaluate(p => {
            const dev = window.__forgeDev;
            dev.moveCamera(...p.position, p.target);
            dev.resume();
          }, pose);
          // The bridge actor is stored in a distant streamed cell. Open it
          // with the actual scene rather than the foliage-free terrain pose.
          await settle(page, true);
          if (pose.id.startsWith("bridge-")) {
            await page.waitForFunction(id => window.__forgeDev.actor(id) !== null, bridgeActor.id, { timeout: 60000 });
          }
          await page.evaluate(() => { const dev = window.__forgeDev; dev.pause(); dev.setHour(16); });
          await shoot(mode, pose, "-context");
        }
      }
      if (deckOnly) {
        await page.evaluate(async () => {
          const dev = window.__forgeDev;
          await dev.gpuDriven.levelActive(false);
          await dev.gpuDriven.levelVisible(false);
          dev.host().world.scene.getObjectByName("plants")?.removeFromParent();
        });
        for (const mode of ["geometry", "combined"]) {
          await page.evaluate(mode => window.roadMode(mode), mode);
          await shoot(mode, contextual[0]);
        }
      }
      assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
      return;
    }
    for (const mode of geometryOnly || regionsOnly ? ["combined"] : ["base", "combined"]) {
      await page.evaluate(mode => window.roadMode(mode), mode);
      await shoot(mode, poses[2], "-plants");
    }
    await page.evaluate(async () => {
      const dev = window.__forgeDev;
      await dev.gpuDriven.levelActive(false);
      await dev.gpuDriven.levelVisible(false);
      dev.host().world.scene.getObjectByName("plants")?.removeFromParent();
    });
    for (const mode of regionsOnly ? ["geometry", "paint", "combined"] : geometryOnly ? ["geometry", "combined"] : modes) {
      await page.evaluate(mode => window.roadMode(mode), mode);
      for (const pose of poses) await shoot(mode, pose);
      if (mode === "base" || mode === "combined") await shoot(mode, poses[2], "-wet", 1);
    }
    if (review !== "review") {
      // Actual precipitation and the World Environment's wetting link. Keep
      // the camera and quality identical to the dry/fully wet photographs.
      for (const mode of ["base", "combined"]) {
        await page.evaluate(async ({ mode, pose }) => {
          const dev = window.__forgeDev;
          window.roadMode(mode);
          await window.roadFrame(pose, 0);
          dev.setWeatherDrivesSurface(true);
          dev.setWeather("rain", 1);
          dev.advanceEnvironment(240);
          dev.setHour(16);
          for (let i = 0; i < 40; i++) await dev.step(1000 / 60);
        }, { mode, pose: poses[2] });
        const state = await page.evaluate(() => {
          const dev = window.__forgeDev;
          return { environment: dev.environmentState(), precipitation: dev.host().world.late.root.children
            .filter(child => child.visible && child.count > 0).map(child => ({ name: child.name, count: child.count })) };
        });
        assert.ok(state.precipitation.length > 0 && state.environment.surface.wetness > 0);
        const file = name + "-rain-" + mode + ".png";
        const bytes = await canvas.screenshot({ path: join(out, file) });
        shots.push({ mode, pose: "rain", file, hash: digest(bytes), state });
        await page.evaluate(async () => {
          const dev = window.__forgeDev;
          dev.setWeather("clear", 1);
          dev.setWeatherDrivesSurface(false);
          dev.setHour(16);
        });
        await page.evaluate(pose => window.roadFrame(pose, 0), poses[3]);
        // Walk along the viewing direction, with a fixed eye height above the
        // saved ground. Reproject distant surface points for a temporal review.
        const pose = poses[3];
        const dx = pose.target[0] - pose.position[0], dz = pose.target[2] - pose.position[2];
        const len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
        const trajectory = await page.evaluate(async ({ pose, ux, uz }) => {
          const dev = window.__forgeDev;
          const positions = Array.from({ length: 20 }, (_, i) => [pose.position[0] + ux * i * 0.35, pose.position[2] + uz * i * 0.35]);
          const heights = await dev.terrainHeights(positions);
          const eye = Math.max(1.25, pose.position[1] - (heights[0] ?? pose.position[1] - 1.25));
          const points = [20, 35, 55, 80].flatMap(distance => [-2, 0, 2].map(side => ({ distance,
            x: pose.position[0] + ux * distance - uz * side, z: pose.position[2] + uz * distance + ux * side })));
          const ground = await dev.terrainHeights(points.map(p => [p.x, p.z]));
          return { poses: positions.map(([x, z], i) => {
            const y = (heights[i] ?? heights[0] ?? pose.position[1] - eye) + eye;
            return { position: [x, y, z], target: [x + pose.target[0] - pose.position[0], y + pose.target[1] - pose.position[1], z + pose.target[2] - pose.position[2]] };
          }), points: points.flatMap((p, i) => ground[i] === null ? [] : [{ ...p, y: ground[i] + 0.02 }]) };
        }, { pose, ux, uz });
        for (const [i, camera] of trajectory.poses.entries()) {
          const state = await page.evaluate(async ({ camera, points }) => {
            const dev = window.__forgeDev;
            dev.moveCamera(...camera.position, camera.target);
            await dev.step(1000 / 60);
            await dev.host().renderer.backend.device.queue.onSubmittedWorkDone();
            const rect = dev.host().canvas.getBoundingClientRect();
            const projected = dev.project(points.map(p => [p.x, p.y, p.z]));
            return { camera, points: points.map((p, i) => ({ ...p, pixel: projected[i] && [projected[i][0]-rect.left, projected[i][1]-rect.top] })) };
          }, { camera, points: trajectory.points });
          const file = name + "-motion-" + mode + "-" + String(i).padStart(2, "0") + ".png";
          const bytes = await canvas.screenshot({ path: join(out, file) });
          shots.push({ mode, pose: "motion-" + i, file, hash: digest(bytes), state });
        }
      }
    }
    assert.deepEqual(errors, []);
    assert.equal(await canvas.getAttribute("data-forge-resource-errors"), "0");
  } finally {
    await writeFile(join(out, name + ".json"), JSON.stringify(info, null, 2));
    await page.close();
  }
}

if (!process.argv.includes("--report")) await withCaptureBrowser(run, async (browser, baseURL) => {
  for (const name of only.length ? only : Object.keys(scenes)) await capture(browser, baseURL, name);
});
const rows = [], links = [];
for (const [file, title] of [["sections", "Yol kesitleri"], ["farm", "Çift izli tarla yolu"], ["foliage", "Bitki sınırı"], ["motion", "Hareket ölçümü"]]) {
  if (await readFile(join(out, file + ".html")).catch(() => null)) links.push('<a href="' + file + '.html">' + title + '</a>');
}
if (review !== "review") links.push('<a href="../review/index.html">İlk karşılaştırma</a>');
if (previousReview !== "review") links.push('<a href="../' + previousReview + '/index.html">Önceki iyileştirme</a>');
const views = { top: "Tepeden", side: "Yandan", walk: "Yaya", vehicle: "Araç", plants: "Bitki örtüsü", wet: "Islak zemin", context: "Sahne nesneleriyle" };
for (const name of ["PriWild", "PriVillage", "PriMountains"]) {
  const report = await read(review + "/" + name).catch(() => null);
  if (!report || report.errors.length) continue;
  const scene = scenes[name];
  const poses = [...scene.poses.map(p => p.id), scene.poses[2].id + "-plants", scene.poses[2].id + "-wet",
    ...new Set(report.shots.filter(s => s.pose.endsWith("-context")).map(s => s.pose))];
  for (const pose of poses) {
    const section = scene.sections.find(s => pose.startsWith(s.id + "-"));
    const group = report.shots.filter(s => s.pose === pose).sort((a, b) => modes.indexOf(a.mode) - modes.indexOf(b.mode));
    assert.equal(group.length, pose.endsWith("-wet") || pose.endsWith("-plants") || pose.endsWith("-context") ? 2 : 5);
    for (const shot of group) assert.equal(digest(await readFile(join(out, shot.file))), shot.hash);
    const cards = group.map(s => '<a href="' + s.file + '"><img loading="lazy" src="' + s.file + '">' + names[modes.indexOf(s.mode)] + '</a>');
    if (review !== "review") {
      const previous = group.find(s => s.mode === "combined")?.file;
      if (previous && await readFile(join(run, "review", previous)).catch(() => null)) cards.splice(cards.length - 1, 0,
        '<a href="../review/' + previous + '"><img loading="lazy" src="../review/' + previous + '">İlk birleşik</a>');
    }
    rows.push("<h2" + (pose === poses[0] ? ' id="' + name + '"' : "") + ">" + name + " · " + section.label + " · " + views[pose.split("-").at(-1)] + "</h2><section>" + cards.join("") + "</section>");
  }
  const rain = report.shots.filter(s => s.pose === "rain");
  if (rain.length) rows.push("<h2>" + name + " · Gerçek yağış</h2><section>" + rain.map(s =>
    '<a href="' + s.file + '"><img loading="lazy" src="' + s.file + '">' + names[modes.indexOf(s.mode)] + '</a>').join("") + "</section>");
  const motion = report.shots.filter(s => s.pose.startsWith("motion-"));
  if (motion.length) rows.push(`<h2>${name} · Hareketli kamera</h2><section>${["base", "combined"].map(mode => {
    const frames = motion.filter(s => s.mode === mode).map(s => s.file);
    return `<a><img src="${frames[0]}" data-frames='${JSON.stringify(frames)}'>${names[modes.indexOf(mode)]}</a>`;
  }).join("")}</section><button onclick="const images=this.previousElementSibling.querySelectorAll('img');let i=0;this.disabled=true;const id=setInterval(()=>{for(const img of images){const frames=JSON.parse(img.dataset.frames);img.src=frames[i%frames.length]}if(++i===40){clearInterval(id);this.disabled=false}},150)">Kamera dizisini oynat</button>`);
}
await writeFile(join(out, "index.html"), `<!doctype html><html lang="tr"><meta charset="utf-8">
<title>Yüzey.5 · Yol ve patika</title><style>
body{background:#171b1c;color:#eee;font:16px system-ui;margin:2vw}
section{display:flex;gap:10px;overflow:auto}a{color:#efcc8b;text-decoration:none}
section a{max-width:49%;flex:1;min-width:220px}img{display:block;width:100%;margin-bottom:8px}
h2{margin-top:36px;font-size:20px;scroll-margin-top:96px}nav{position:sticky;top:0;background:#171b1c;padding:12px 0;line-height:2}
button{background:#254945;border:0;padding:10px 18px;color:white;cursor:pointer;margin-right:24px}
.pair section a:not(:first-child):not(:nth-last-child(2)):not(:last-child){display:none}</style>
<body${review !== "review" ? ' class="pair"' : ""}><h1>Yüzey.5 · Yol ve patika kesitleri</h1>WebGPU · High · 16.00 · Tam boyut için görsele tıklayın.
${previousReview !== "review" ? "<p>Kayıtlı ve yalnız materyal çekimleri önceki iyileştirmeden alındı. Geometri, boya ve birleşik görünüm aynı kameralarda tekrar çekildi.</p>" : ""}
<nav><button onclick="this.textContent=document.body.classList.toggle('pair')?'Bütün görünümleri göster':'Önce ve sonra'">${review !== "review" ? "Bütün görünümleri göster" : "Önce ve sonra"}</button>${links.join(" · ")}<br>${Object.keys(scenes).map(name => `<a href="#${name}">${name}</a>`).join(" · ")}</nav>
${rows.join("")}</html>`);
console.log(out);
