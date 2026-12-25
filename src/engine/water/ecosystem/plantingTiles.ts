import { foliageRuleBounds, foliageRuleCellSize, waterRuleArea, waterRuleIsFull } from "../../foliage/foliageRuleCells.ts";
import { terrainTileWorldSize, terrainWorldBounds, tileKey, type WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import { riverSetBounds } from "./riverHabitatSet.ts";
import type { RiverReportInput } from "./riverReport.ts";

/** The ring mirrors whole cells and two extra vertices for normals. Don't check revisions of unrelated tiles. */
export function plantingTiles(def: WorldTerrainDef, { water, rules, typeOf }: Pick<RiverReportInput, "water" | "rules" | "typeOf">) {
  const keys = new Set<string>(), body = riverSetBounds(water);
  if (!body) return keys;
  const bounds = terrainWorldBounds(def), halo = 2 * def.spacing, span = terrainTileWorldSize(def);
  const saved = new Set(def.tiles.map(tile => tile.key));
  for (const { rule, foliageType } of rules) {
    const type = typeOf(foliageType);
    if (!type) continue;
    const box = foliageRuleBounds(bounds, waterRuleArea(rule, body));
    if (box.minX >= box.maxX || box.minZ >= box.maxZ) continue;
    const size = foliageRuleCellSize(rule, type.cullEnd, waterRuleIsFull(rule, type.collision));
    const from = (min: number, origin: number) => Math.max(0, Math.floor((Math.floor(min / size) * size - halo - origin) / span));
    const to = (max: number, origin: number, count: number) =>
      Math.min(count - 1, Math.floor((Math.ceil(max / size) * size + halo - origin) / span));
    const x1 = to(box.maxX, def.origin[0], def.tilesX), z1 = to(box.maxZ, def.origin[2], def.tilesZ);
    for (let z = from(box.minZ, def.origin[2]); z <= z1; z++) {
      for (let x = from(box.minX, def.origin[0]); x <= x1; x++) {
        const key = tileKey(x, z);
        if (saved.has(key)) keys.add(key);
      }
    }
  }
  return keys;
}
