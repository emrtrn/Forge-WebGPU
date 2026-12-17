// node tests/smoke/pri/pathCorridor.mjs <project> <level folder>...
//
// What grows or lies in the way of the generated footpaths and roads of built worlds (PRI.4f), from
// the saved level: the cover's foliage rules, the lake ecosystems and the placed models at full
// density. Counts an instance when its stem (trees), its body (shrubs, rocks, reeds) or its centre (low
// plants) is inside the surface; the gap is from the surface edge to the instance, metres. Exits 1
// when a tree, shrub or rock stands in a footpath. Not in the gate or CI.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { effectiveComponents, parseComponentTypeTag } from "../../../src/core/index.ts";
import { foliageRuleParamsOf, foliageStandReach, foliageTypeParamsOf } from "../../../src/engine/foliage/foliageAsset.ts";
import { foliageFormationRegion } from "../../../src/engine/foliage/foliageCellGenerator.ts";
import { foliageRuleDensity, generateFoliageCell, worldTerrainFoliageSurface } from "../../../src/engine/foliage/proceduralFoliage.ts";
import { decodeTerrainTile } from "../../../src/engine/terrain/terrainTileCodec.ts";
import { TerrainTileMap } from "../../../src/engine/terrain/terrainHeightQuery.ts";
import { foliageFullCellSize, foliageRingCellSize } from "../../../src/engine/world/foliageRing.ts";
import { lakeStats } from "../../../tools/stats/lakeStats.ts";
import { readModelInfo } from "../../../tools/stats/sceneStats.ts";
import { createHlodAssets } from "../../../tools/world/hlodAssets.ts";
import { openStatsLevel } from "../../../tools/stats/statsCli.ts";
import { REPO_ROOT } from "../renderPaths.ts";

const TRAIL = /^wb-road-trail-e\d+$/;
const REACH = 6;

/** Signed distance from a point to the nearest surface edge (negative inside), over 8 m buckets. */
function corridorIndex(splines) {
  const cell = 8, buckets = new Map();
  for (const { points, segments } of splines) segments.forEach((segment, i) => {
    if (!segment.deform?.enabled) return; // a bridge span
    const a = points[i], b = points[i + 1];
    const part = { a: [a.position[0], a.position[2]], b: [b.position[0], b.position[2]], w: [(segment.paint?.width ?? a.width) / 2, (segment.paint?.width ?? b.width) / 2] }; // a road may paint less than it levels
    const room = REACH + Math.max(...part.w);
    const [x0, x1] = [Math.min(part.a[0], part.b[0]) - room, Math.max(part.a[0], part.b[0]) + room];
    const [z0, z1] = [Math.min(part.a[1], part.b[1]) - room, Math.max(part.a[1], part.b[1]) + room];
    for (let x = Math.floor(x0 / cell); x * cell <= x1; x++) for (let z = Math.floor(z0 / cell); z * cell <= z1; z++) {
      const key = `${x}_${z}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(part);
    }
  });
  return {
    has: (x0, z0, size) => {
      for (let x = Math.floor(x0 / cell); x * cell < x0 + size; x++) for (let z = Math.floor(z0 / cell); z * cell < z0 + size; z++) if (buckets.has(`${x}_${z}`)) return true;
      return false;
    },
    gap: (x, z) => {
      let best = Infinity;
      for (const { a, b, w } of buckets.get(`${Math.floor(x / cell)}_${Math.floor(z / cell)}`) ?? []) {
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - w[0] - (w[1] - w[0]) * t);
      }
      return best;
    },
  };
}

/** Trees and upright junipers stop a walker at the stem; a shrub, a tall reed or a rock with its whole body. */
function kindOf(name) {
  if (/^(Alnus|Birch|Broadleaf|Conifer|Cypress|Maple|Oak|Pine|Poplar|Salix)_/.test(name)) return "tree";
  if (/^(Dogwood|Hawthorn|Hazel|WildRose|Juniper\w+)_/.test(name)) return "shrub";
  if (/Boulder|Slab|Granite|Limestone|Rock|LakeStone|Log|Stump|BrokenBranch|ShoreRoots/.test(name)) return "rock";
  if (/Cattail|Reed_/.test(name)) return "reed";
  return "low";
}
const STEM = 0.35;

export async function pathCorridor(project, level) {
  const { doc, input } = await openStatsLevel({ project, level }, REPO_ROOT);
  const root = join(project, level, "terrain");
  const def = JSON.parse(await readFile(join(root, "terrain.terrain.json"), "utf8")).data;
  const tiles = new TerrainTileMap();
  for (const { key } of def.tiles) tiles.set(decodeTerrainTile(await readFile(join(root, "terrain.tiles", `${key}.tile.bin`))));
  const roads = def.splines.filter((s) => s.id.startsWith("wb-road-"));
  const indexes = { path: corridorIndex(roads.filter((s) => TRAIL.test(s.id))), road: corridorIndex(roads.filter((s) => !TRAIL.test(s.id))) };
  const nameOf = (id) => input.index.entries.get(id)?.path.split("/").at(-1).split(".")[0] ?? id;
  const result = { path: {}, road: {} };
  const note = (source, name, kind, x, z, radius) => {
    for (const [surface, index] of Object.entries(indexes)) {
      const gap = index.gap(x, z) - (kind === "tree" ? STEM : kind === "low" ? 0 : radius);
      if (gap >= 1) continue;
      const row = (result[surface][`${kind} ${source} ${name.replace(/_\d+/, "")}`] ??= { inside: 0, within1m: 0, worst: Infinity });
      if (gap < 0) row.inside++;
      else row.within1m++;
      if (gap < row.worst) Object.assign(row, { worst: Number(gap.toFixed(2)), at: [Math.round(x), Math.round(z)] });
    }
  };
  const visit = (source, typeId, cell) => {
    const data = input.index.jsonAssets.get(typeId), name = nameOf(typeId), kind = kindOf(name);
    const radius = Math.max(data.radius, ...data.footprint);
    for (let i = 0; i < cell.count * 16; i += 16) {
      const m = cell.matrices;
      note(source, name, kind, m[i + 12], m[i + 14], radius * Math.hypot(m[i], m[i + 1], m[i + 2]));
    }
  };

  const { nodeIO } = await createHlodAssets(input, () => undefined);
  const radii = new Map();
  for (const actor of doc.actors) {
    const { role, mesh } = actor.components ?? {};
    if (role?.role !== "prop.rock" || !mesh?.mesh) continue;
    if (!radii.has(mesh.mesh)) {
      const { bounds, error } = await readModelInfo((path) => nodeIO.read(path), input, mesh.mesh);
      assert.ok(bounds, error);
      radii.set(mesh.mesh, Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2]) / 2);
    }
    const { p, s } = actor.transform;
    note("placed", actor.name.replace(/-\d+$/, ""), "rock", p[0], p[2], radii.get(mesh.mesh) * s[0]);
  }

  const surface = worldTerrainFoliageSurface(def, tiles);
  const components = doc.actors.flatMap((actor) => Object.values(effectiveComponents(actor, actor.class ? input.index.resolveClass(actor.class) : undefined)));
  const rules = components.flatMap((c) => parseComponentTypeTag(c.type)?.name === "forge.landscapeFoliage" ? c.rules : []);
  assert.ok(rules.length, `${level} has no foliage rules`);
  const { minX, maxX, minZ, maxZ } = surface.bounds;
  for (const entry of rules) {
    const rule = foliageRuleParamsOf(entry), data = input.index.jsonAssets.get(entry.foliageType);
    const type = foliageTypeParamsOf(data), reach = foliageStandReach(entry.stand);
    const size = reach ? foliageFullCellSize(reach.cullEnd) : foliageRingCellSize(data.cullEnd, foliageRuleDensity(rule));
    for (let z = Math.floor(minZ / size); z * size < maxZ; z++) for (let x = Math.floor(minX / size); x * size < maxX; x++) {
      if (!indexes.path.has(x * size, z * size, size) && !indexes.road.has(x * size, z * size, size)) continue;
      visit("cover", entry.foliageType, generateFoliageCell(rule, type, surface, { cellX: x, cellZ: z, cellSize: size, keepFraction: 1,
        ...foliageFormationRegion(def.geology, rule, x * size, z * size, size) }));
    }
  }
  const lakes = await lakeStats(doc, input, (_layer, type, cell) => visit("lake", type, cell));
  for (const { issue, name } of lakes) assert.ok(!issue, `${name}: ${issue}`);
  return { level, rules: rules.length, lakes: lakes.map((l) => l.instances), ...result };
}

if (import.meta.main) {
  const [project, ...levels] = process.argv.slice(2);
  let failed = false;
  for (const level of levels) {
    const { path, road, ...rest } = await pathCorridor(project, level);
    console.log(JSON.stringify(rest));
    for (const [surface, rows] of Object.entries({ path, road })) {
      console.log(surface);
      console.table(Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b))));
    }
    failed ||= Object.entries(path).some(([name, row]) => !name.startsWith("low") && row.inside);
  }
  process.exitCode = failed ? 1 : 0;
}
