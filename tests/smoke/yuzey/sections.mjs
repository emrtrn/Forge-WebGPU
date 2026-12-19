// Yüzey.0: pinned XZ cross-sections. Read the saved tiles, independent of cameras, foliage and LOD.
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { roadRecipeSummary } from "../../../src/engine/procgen/road/roadRecipe.ts";
import { TerrainTileMap, terrainHeightAt, terrainLayerWeightsAt } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { terrainTileLayerWeight } from "../../../src/engine/terrain/terrainTypes.ts";
import { createBriefTerrain, naturalLandscape } from "../../../src/engine/worldbuilder/briefTerrain.ts";
import { shapeBriefTerrain } from "../../../src/engine/worldbuilder/geologyLandforms.ts";
import { normalizeGeologyProfile } from "../../../src/engine/worldbuilder/geologyProfile.ts";
import { planTerrainGeology } from "../../../src/engine/worldbuilder/geologySurface.ts";
import { naturalTerrainPass } from "../../../src/engine/worldbuilder/naturalTerrain.ts";
import { normalizeWorldBrief } from "../../../src/engine/worldbuilder/worldBrief.ts";

const read = async (path) => JSON.parse(await readFile(path, "utf8"));
const data = async (path) => (await read(path)).data;

async function terrain(run, level) {
  const dir = join(run, "starter", level, "terrain");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".terrain.json"));
  assert.equal(files.length, 1, `${dir}: expected one terrain`);
  const def = await data(join(dir, files[0]));
  const tileDir = join(dir, files[0].replace(/\.terrain\.json$/, ".tiles"));
  return { def, tileDir };
}

// PRI roads can level a wider strip than they paint. Match the actual module, not just the class.
async function roadModules() {
  const dir = join(import.meta.dirname, "../../../content/packs/worldbuilder/roads");
  const modules = new Map();
  for (const file of await readdir(dir)) {
    if (!file.endsWith(".roadrecipe.json")) continue;
    const recipe = await read(join(dir, file));
    const summary = roadRecipeSummary(recipe.id, recipe);
    if (summary) modules.set(summary.meshAsset, {
      recipe: file.split(".")[0], corridorWidth: Number(summary.corridorWidth.toFixed(3)),
      carriagewayWidth: recipe.carriageway.lanes * recipe.carriageway.laneWidth,
    });
  }
  return modules;
}

// Reproduce buildWorldFromBrief's ground.height before the road bake, using this run's brief.
async function mountainGround(source) {
  const { brief, issues } = normalizeWorldBrief(source);
  assert.ok(brief && !issues.length, issues.join("\n"));
  const path = brief.geology.profile;
  assert.match(path, /^engine:content\/packs\/worldbuilder\/profiles\/[\w-]+\.geology\.json$/);
  const profile = normalizeGeologyProfile(await data(join(import.meta.dirname, "../../..", path.slice("engine:".length))));
  const landscape = naturalLandscape(brief);
  const base = createBriefTerrain(landscape);
  const geology = planTerrainGeology(landscape, base, profile);
  const shaped = shapeBriefTerrain(landscape, base, geology);
  const pass = naturalTerrainPass(brief, profile);
  return (pass && geology ? pass.shape(landscape, shaped, geology) : shaped).height;
}

export async function priSections(run) {
  const modules = await roadModules();
  async function scene(name, selections) {
    const level = "content/levels/" + name;
    const { def } = await terrain(run, level);
    const brief = await data(join(run, "starter", level, name + ".worldbrief.json"));
    function at(id, edge, index, expected, label, extra = {}) {
      const splineId = "wb-road-" + edge;
      const spline = def.splines.find((s) => s.id === splineId);
      const road = brief.roads.edges.find((e) => e.id === edge);
      assert.ok(spline && road, `${name}/${id}: missing ${splineId}`);
      const { points, segments } = spline;
      const point = points[index];
      const [x, y, z] = point.position;
      // Keep an accidental seed/route change from silently changing the point under review.
      assert.deepEqual([x, z], expected, `${name}/${id}: reference moved`);
      const a = (points[index - 1] ?? point).position, b = (points[index + 1] ?? point).position;
      const dx = b[0] - a[0], dz = b[2] - a[2], span = Math.hypot(dx, dz);
      assert.ok(span > 0);
      const segment = segments[index]?.paint?.enabled ? segments[index] : segments[index - 1];
      assert.ok(segment?.paint?.enabled, `${id}: no painted segment`);
      const module = segment.mesh?.enabled ? modules.get(segment.mesh.assetId) : null;
      assert.ok(module || road.roadClass === "path", `${id}: unknown road module`);
      return {
        id, label, center: [x, z], dir: [dx / span, dz / span], layer: segment.paint.layerId,
        splineId, pointId: point.id, segmentId: segment.id, splineHeight: y,
        roadClass: road.roadClass, width: segment.paint.width ?? point.width, pointWidth: point.width,
        falloff: segment.paint.falloff ?? point.falloff, ...module, ...extra,
      };
    }
    const sections = selections(at);
    if (name === "PriMountains") {
      const natural = await mountainGround(brief);
      for (const section of sections) {
        section.referenceNaturalHeight = natural(...section.center);
        assert.ok(Number.isFinite(section.referenceNaturalHeight));
      }
    }
    return { level, sections };
  }
  return {
    PriWild: await scene("PriWild", at => [
      at("trail-bend", "trail-e1", 26, [-124.78, -368.62], "Dar patikada çapraz viraj"),
      at("narrow-trail", "trail-e5", 64, [283.82, 24.04], "Dar orman patikası"),
      at("forest-road", "net-e19", 11, [-335.045, -28.084], "Orman içi yol", {
        note: "Orman örtüsündeki track için üretici MountainTrack seçmiş.",
      }),
    ]),
    PriVillage: await scene("PriVillage", at => [
      at("village-entry", "net-e4", 16, [-569, -420.2], "Köy girişi", { settlement: "settlement-2" }),
      at("junction", "net-e5", 0, [-100.3, -478.6], "Üç kollu kavşak", {
        node: "net-n5", arms: ["net-e20", "net-e5", "net-e15"],
      }),
      at("bridge-end", "net-e6", 15, [412.663, -648.507], "Köprü başlangıcı", {
        bridgeSegment: "s15", note: "Profil araziyi ölçer. Köprü tabliyesi dahil değildir.",
      }),
      at("field-road", "net-e17", 10, [-118.9, 455.8], "Tarlalar arası yerel yol", {
        note: "Bu tohumda track yok. İki yanında field-gold boyası bulunan local yol.",
      }),
    ]),
    PriMountains: await scene("PriMountains", at => [
      at("slope-bend", "net-e13", 41, [-264.202, 135.181], "Yokuşta viraj"),
      at("cut", "net-e8", 9, [-342.122, 569.758], "Kazı"),
      at("fill", "net-e5", 11, [125.6, -73.4], "Dolgu"),
    ]),
  };
}

const radius = 12;
const steps = 120;

function profileAt(scene, section, def, tiles) {
  const { center: [x, z], dir: [dx, dz], layer } = section;
  const { spacing, origin, tileQuads } = def;
  const layers = def.layers.map(l => l.id);
  assert.ok(layers.includes(layer), `${scene}/${section.id}: unknown layer ${layer}`);
  assert.ok(Math.abs(Math.hypot(dx, dz) - 1) < 1e-6);
  const normal = [-dz, dx];
  const samples = [];
  for (let i = -steps; i <= steps; i++) {
    const offset = radius * i / steps;
    const sx = x - dz * offset, sz = z + dx * offset;
    const height = terrainHeightAt(def, tiles, sx, sz);
    const weights = terrainLayerWeightsAt(def, tiles, sx, sz);
    assert.ok(Number.isFinite(height) && weights?.length === layers.length, `${scene}/${section.id}: missing terrain`);
    samples.push({ offset, x: sx, z: sz, height, weights });
  }
  // Both copies of a tile seam belong in the raw data, even if all their samples agree.
  const vertices = [];
  const reach = radius + spacing;
  for (const tile of tiles.values()) {
    const ox = origin[0] + tile.x * tileQuads * spacing;
    const oz = origin[2] + tile.z * tileQuads * spacing;
    const start = d => Math.max(0, Math.ceil((d - reach) / spacing));
    const end = d => Math.min(tileQuads, Math.floor((d + reach) / spacing));
    for (let j = start(z - oz); j <= end(z - oz); j++) {
      for (let i = start(x - ox); i <= end(x - ox); i++) {
        const index = j * tile.size + i;
        vertices.push({
          tile: `${tile.x}_${tile.z}`, x: ox + i * spacing, z: oz + j * spacing,
          height: origin[1] + tile.heights[index],
          bytes: layers.map((_, k) => Math.round(255 * terrainTileLayerWeight(tile, k, index))),
        });
      }
    }
  }
  return {
    scene, section, spacing, layers, normal,
    units: "World metres. Offset along normal. Saved tile vertices: raw bytes 0..255. Samples: triangular height, bilinear weights 0..1.",
    samples, vertices,
  };
}

const fixed = n => n.toFixed(2);
const xml = s => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const text = (x, y, label, align = "start") => `<text x="${x}" y="${y}" text-anchor="${align}">${xml(label)}</text>`;
const line = (x, y, a, b, stroke = "#d8dee6", width = 1) =>
  `<path d="M${x} ${y}L${a} ${b}" stroke="${stroke}" stroke-width="${width}"/>`;

function svg({ scene, section }, title, body, note) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="420" viewBox="0 0 800 420">
  <rect width="800" height="420" fill="#fff"/>
  <g font-family="Segoe UI, sans-serif" font-size="14" fill="#203649">
  <text x="24" y="32" font-size="19" font-weight="bold">${xml(title)}</text>
  ${text(776, 32, scene + " / " + section.id, "end")}
  ${body}
  ${text(24, 402, note)}
  </g></svg>\n`;
}

// The chart samples a line through the grid. The inset shows the original vertices, unfiltered.
function chart(profile, paint) {
  const { samples, layers, section } = profile;
  const channel = layers.indexOf(section.layer);
  const values = samples.map(s => paint ? s.weights[channel] : s.height);
  const low = Math.min(...values), high = Math.max(...values);
  const pad = Math.max(0.05, (high - low) * 0.06);
  const min = paint ? 0 : low - pad, max = paint ? 1 : high + pad;
  const x = d => 296 + 18 * d;
  const y = v => 316 - 240 * (v - min) / (max - min);
  let body = "";
  for (let i = 0; i <= 4; i++) {
    const val = min + i * (max - min) / 4;
    body += line(x(-radius), y(val), x(radius), y(val)) + text(70, y(val) + 5, fixed(val), "end");
  }
  for (let d = -radius; d <= radius; d += 4) {
    body += line(x(d), 76, x(d), 316, d === 0 ? "#e5793f" : "#d8dee6") + text(x(d), 338, String(d), "middle");
  }
  const points = samples.map((s, i) => fixed(x(s.offset)) + "," + fixed(y(values[i]))).join(" ");
  body += `<polyline points="${points}" fill="none" stroke="#086975" stroke-width="2.5"/>`;
  body += text(296, 367, "Merkezden uzaklık (m)", "middle");
  body += grid(profile, paint, 656, 196, 9);
  body += text(656, 338, paint ? "Ham baytlar · 0 → 255" : "Düğüm kotları (m)", "middle");
  body += text(656, 367, "Turuncu çizgi kesiti gösterir", "middle");
  const title = paint ? "Boya ağırlığı · " + section.layer : "Arazi yüksekliği (m)";
  const note = paint
    ? "Grafik kayıtlı boya değerlerini çift doğrusal aradeğerlemeyle örnekler. Sağda açık tonlar yüksek ağırlığı gösterir."
    : "Profil taban üçgenlerini izler. Sağdaki ızgarada açık tonlar yüksek kotları gösterir.";
  return svg(profile, title, body, note);
}

function grid(profile, paint, cx, cy, scale, wire = false) {
  const { section, normal, spacing, vertices, layers } = profile;
  const [x, z] = section.center;
  const channel = layers.indexOf(section.layer);
  const heights = vertices.map(v => v.height);
  const min = Math.min(...heights), span = Math.max(...heights) - min;
  const step = spacing * scale;
  let body = "";
  // Saved XZ grid, +Z down. The terrain height query splits each quad from +X to +Z.
  for (const v of vertices) {
    const a = cx + (v.x - x) * scale, b = cy + (v.z - z) * scale;
    const value = paint ? v.bytes[channel] / 255 : span ? (v.height - min) / span : 0.5;
    const shade = Math.round(24 + value * 220);
    const side = wire ? 6 : step - 1;
    if (wire && v.x + spacing <= x + radius + spacing && v.z + spacing <= z + radius + spacing) {
      body += `<path d="M${a} ${b}h${step}v${step}h-${step}ZM${a + step} ${b}l-${step} ${step}" stroke="#73869a" stroke-width=".8" fill="none"/>`;
    }
    body += `<rect x="${a - side / 2}" y="${b - side / 2}" width="${side}" height="${side}" fill="rgb(${shade},${shade},${shade})"/>`;
  }
  const u = normal[0] * radius * scale, v = normal[1] * radius * scale;
  body += line(cx - u, cy - v, cx + u, cy + v, "#ed6c22", 2.5);
  body += `<circle cx="${cx}" cy="${cy}" r="4" fill="#ed6c22" stroke="white"/>`;
  if (wire) body += text(cx + u + 6, cy + v, "+12 m");
  return body;
}

function wireframe(profile) {
  const { section, spacing, vertices } = profile;
  const heights = vertices.map(v => v.height);
  const labels = [
    "Merkez X, Z (m)", section.center.map(fixed).join(", "), "Izgara aralığı", spacing + " m",
    "Yerel kot aralığı (m)", fixed(Math.min(...heights)) + " – " + fixed(Math.max(...heights)),
    "Sağ +X  ·  Aşağı +Z", "Turuncu çizgi kesiti gösterir",
  ];
  return svg(profile, "Kayıtlı taban ızgarası", grid(profile, false, 260, 212, 11, true)
    + labels.map((s, i) => text(490, 82 + Math.floor(i / 2) * 72 + (i % 2) * 25, s)).join(""),
  "Düğümler kotla aydınlanır. Üçgenler CPU yükseklik sorgusuna aittir. Çizimdeki LOD ve yol ağı gösterilmez.");
}

export async function measureSections(run, scenes) {
  const index = {};
  for (const [name, { level, sections }] of Object.entries(scenes)) {
    const { def, tileDir } = await terrain(run, level);
    const tiles = new TerrainTileMap();
    for (const { key } of def.tiles) {
      tiles.set(decodeTerrainTile(await readFile(join(tileDir, key + ".tile.bin"))));
    }
    index[name] = {};
    for (const section of sections) {
      const profile = profileAt(name, section, def, tiles);
      const center = profile.samples[steps];
      const path = `sections/${name}/${section.id}/`;
      const entry = index[name][section.id] = {
        profile: path + "profile.json", paint: path + "paint.svg", height: path + "height.svg", wire: path + "wire.svg",
        centerHeight: center.height, centerWeight: center.weights[profile.layers.indexOf(section.layer)],
      };
      await mkdir(join(run, path), { recursive: true });
      await writeFile(join(run, entry.profile), JSON.stringify(profile) + "\n");
      await writeFile(join(run, entry.paint), chart(profile, true));
      await writeFile(join(run, entry.height), chart(profile, false));
      await writeFile(join(run, entry.wire), wireframe(profile));
    }
  }
  await writeFile(join(run, "sections/index.json"), JSON.stringify(index, null, 2) + "\n");
  return index;
}
