// Compare deterministic land-plant placement on the saved and regional paint.
// No runtime or authored foliage edits: the last variant isolates the effect
// of keeping the road's core clear while letting the bank's paint thin plants.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { normalizeJsonAsset } from "../../../src/core/index.ts";
import { foliageRuleParamsOf, foliageStandReach, foliageTypeParamsOf } from "../../../src/engine/foliage/foliageAsset.ts";
import { foliageClearance, foliageClearSplines, foliageRuleDensity, generateFoliageCell, worldTerrainFoliageSurface } from "../../../src/engine/foliage/proceduralFoliage.ts";
import { foliageFullCellSize, foliageRingCellSize } from "../../../src/engine/world/foliageRing.ts";
import { roadCorridor, roadRegions } from "../../../src/engine/terrain/roadRegions.ts";
import { createSurfaceQuery } from "../../../src/engine/terrain/surfaceRegions.ts";
import { terrainLayerWeightsAt, TerrainTileMap } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { FoliageTypeAssetType } from "../../../src/features/foliage/schema.ts";
import { roadGroundForLevel } from "./roadGroundForLevel.mjs";

const run = resolve(process.argv[2]), out = join(run, process.env.FORGE_ROAD_REVIEW ?? "review");
const json = async path => JSON.parse(await readFile(path, "utf8"));
const { scenes } = await json(join(run, "roads.json"));
const types = new Map();
for (const root of ["content/packs", join(run, "starter/content")]) {
  for (const file of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".foliagetype.json")) continue;
    const raw = await json(join(file.parentPath, file.name));
    types.set(raw.id, normalizeJsonAsset(FoliageTypeAssetType, raw, { strict: false }).value);
  }
}
const report = [];
for (const [scene, { level, sections }] of Object.entries(scenes)) {
  const dir = join(run, "starter", level);
  const def = (await json(join(dir, "terrain/terrain.terrain.json"))).data;
  const tiles = new TerrainTileMap();
  for (const file of await readdir(join(dir, "terrain/terrain.tiles"))) {
    if (file.endsWith(".tile.bin")) tiles.set(decodeTerrainTile(await readFile(join(dir, "terrain/terrain.tiles", file))));
  }
  const rules = (await json(join(dir, "level.json"))).actors.flatMap(a => a.components?.foliage?.rules ?? []);
  const base = worldTerrainFoliageSurface(def, tiles);
  const clear = foliageClearance(foliageClearSplines(def));
  const query = createSurfaceQuery(roadRegions(def, await roadGroundForLevel(run, scene, level)));
  const sample = (x, z) => {
    const height = base.heightAt(x, z), weights = terrainLayerWeightsAt(def, tiles, x, z);
    return height === null || !weights ? null : query(x, z, { height, weights, geometrySpacing: def.spacing, paintSpacing: def.spacing });
  };
  // Short local transects, using the same candidate seeds and cell sizes in each variant.
  for (const section of sections.filter(s => !s.bridgeSegment && s.id !== "junction")) {
    const road = def.splines.find(s => s.id === section.splineId);
    const corridor = roadCorridor(road, 3);
    const [cx, cz] = section.center, [dx, dz] = section.dir;
    const distance = (x, z) => {
      if (Math.abs((x-cx)*dx + (z-cz)*dz) > 12) return null;
      const hit = corridor.sample(x, z);
      if (!hit?.segment.paint?.enabled) return null;
      return hit.distance - (section.carriagewayWidth ?? hit.paintWidth) / 2;
    };
    const inArea = (x, z) => {
      const edge = distance(x, z);
      return edge !== null && edge < 3;
    };
    const variants = {};
    for (const mode of ["saved", "regional", "coreClearance"]) {
      const counts = { core: 0, bank: 0, outside: 0, rim: 0, missingTypes: [] };
      const regional = mode !== "saved";
      const surface = {
        ...base,
        excludesPlacement: (x, z) => !inArea(x, z) || !!clear?.(x, z) || (mode === "coreClearance" && distance(x, z) <= 0),
        layerWeightAt: (layer, x, z) => regional ? sample(x, z)?.weights[def.layers.findIndex(l => l.id === layer)] ?? null : base.layerWeightAt(layer, x, z),
      };
      for (const rule of rules) {
        const data = types.get(rule.foliageType);
        if (!data) { counts.missingTypes.push(rule.foliageType); continue; }
        const params = foliageRuleParamsOf(rule), type = foliageTypeParamsOf(data);
        if (mode === "coreClearance" && params.avoidPaint) params.avoidPaint = params.avoidPaint.filter(l => l !== "road");
        const stand = foliageStandReach(rule.stand);
        const size = stand ? foliageFullCellSize(stand.cullEnd) : foliageRingCellSize(data.cullEnd, foliageRuleDensity(params));
        const reach = 17 + section.width / 2;
        for (let j = Math.floor((cz-reach)/size); j <= Math.floor((cz+reach)/size); j++) {
          for (let i = Math.floor((cx-reach)/size); i <= Math.floor((cx+reach)/size); i++) {
            const { matrices, count } = generateFoliageCell(params, type, surface, { cellX: i, cellZ: j, cellSize: size, keepFraction: 1 });
            for (let k = 0; k < count; k++) {
              const o = k * 16, x = matrices[o+12], z = matrices[o+14], edge = distance(x, z);
              if (edge === null || edge >= 3) continue;
              if (edge <= 0) counts.core++;
              else if (edge < 1) counts.bank++;
              else counts.outside++;
              const scale = Math.hypot(matrices[o], matrices[o+1], matrices[o+2]);
              const radius = (params.groundRadius ?? (type.footprint ? Math.max(...type.footprint) : Math.min(data.radius, 0.7))) * scale;
              if (edge > 0 && edge < radius) counts.rim++;
            }
          }
        }
      }
      variants[mode] = counts;
    }
    report.push({ scene, section: section.id, ...variants });
    console.log(scene, section.id, JSON.stringify(variants));
  }
}
await writeFile(join(out, "foliage.json"), JSON.stringify(report, null, 2));
const rows = report.map(r => `<tr><th>${r.scene} · ${r.section}</th>${["saved", "regional", "coreClearance"].map(mode => {
  const v = r[mode];
  return `<td>${v.core} / ${v.bank} / ${v.outside} / ${v.rim}${v.missingTypes.length ? ` (${v.missingTypes.length} eksik tür)` : ""}</td>`;
}).join("")}</tr>`);
await writeFile(join(out, "foliage.html"), `<!doctype html><meta charset="utf-8"><title>Yüzey.5 · Bitki sınırı</title><style>body{background:#171b1c;color:#eee;font:16px system-ui;margin:3vw}table{border-collapse:collapse}td,th{padding:12px;border:1px solid #596664;text-align:left}</style><h1>Bitki sınırı · 24 m örnek kesit</h1><p>Her hücrede sırasıyla yol gövdesindeki, ilk 1 m banketteki, sonraki 2 m'deki bitki kökleri ve yaklaşık gövde taşması sayıları. Aynı tohumlar, kayıtlı kot ve normal, tam yoğunluk. Son sütun aday boya üzerinde yol gövdesini ayrıca dışlar ve %15 yol boyası eşiğini kaldırır. Bu CPU denemesi yeni yerleşimleri sahneye kaydetmez.</p><table><tr><th>Kesit</th><th>Kayıtlı boya</th><th>Bölgesel boya</th><th>Gövde sınırı ve katman ağırlığı</th></tr>${rows.join("")}</table>`);
