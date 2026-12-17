import { effectiveComponents, isId, isJsonObject, parseComponentTypeTag, type LevelDoc } from "../../src/core/index.ts";
import { worldMatrixOf } from "../../src/engine/edit/hierarchy.ts";
import { foliageTypeParamsOf } from "../../src/engine/foliage/foliageAsset.ts";
import { foliageRuleDensity, generateFoliageCell, worldTerrainFoliageSurface, type GeneratedFoliageCell } from "../../src/engine/foliage/proceduralFoliage.ts";
import { terrainContainsSeed } from "../../src/engine/terrain/puddleBed.ts";
import { normalizeWorldTerrain } from "../../src/engine/terrain/terrainDefinition.ts";
import { TerrainTileMap } from "../../src/engine/terrain/terrainHeightQuery.ts";
import { validateTerrainTile } from "../../src/engine/terrain/terrainLoader.ts";
import { parseTileKey, terrainTilePath, terrainTileWorldBounds, type TerrainTileData } from "../../src/engine/terrain/terrainTypes.ts";
import { lakeFieldInput, limitLakeEcosystemPlacement } from "../../src/engine/water/ecosystem/lakeEcosystemPlacement.ts";
import { lakeEcosystemRules, resolveLakeEcosystemAround } from "../../src/engine/water/ecosystem/lakeEcosystemRules.ts";
import { buildLakeWaterField } from "../../src/engine/water/ecosystem/lakeWaterField.ts";
import { lakePlacement } from "../../src/engine/water/lakePlacement.ts";
import { buildLakeGeometry, prepareLakeSnapshot } from "../../src/engine/water/terrainLakeWater.ts";
import { foliageFullCellSize, foliageRingCellSize } from "../../src/engine/world/foliageRing.ts";
import type { FoliageTypeData } from "../../src/features/foliage/schema.ts";
import type { LakeData, LakeEcosystemData, LakeEcosystemProfileData } from "../../src/features/water/schema.ts";
import { contentPath, type HlodInput } from "../world/hlodInput.ts";

export interface LakeStats {
  readonly actor: string;
  readonly name: string;
  readonly profile: string;
  readonly instances: number;
  readonly layers: readonly { readonly id: string; readonly category: string; readonly instances: number }[];
  readonly issue?: string;
}

/** Full-density counts over the saved lake field, before camera distance and quality culling. `visit` gets each cell's instances. */
export async function lakeStats(level: LevelDoc, input: HlodInput,
  visit?: (layer: string, foliageType: string, cell: GeneratedFoliageCell) => void): Promise<LakeStats[]> {
  const actors = new Map(level.actors.map((actor) => [actor.id, actor]));
  const components = level.actors.map((actor) => ({ actor, data: Object.values(effectiveComponents(actor, actor.class ? input.index.resolveClass(actor.class) : undefined)) }));
  const files = new Map(input.files.map((file) => [contentPath(file), file.json]));
  const terrains = components.flatMap(({ actor, data }) => data.flatMap((component) => {
    if (parseComponentTypeTag(component.type)?.name !== "forge.terrain" || !isId(component.data, "asset")) return [];
    const entry = input.index.entries.get(component.data);
    return entry?.type === "forge.terrain" ? [{ actor: actor.id, path: contentPath(entry) }] : [];
  }));
  const definitions = new Map<string, ReturnType<typeof normalizeWorldTerrain>>();
  const definition = (path: string) => {
    if (!definitions.has(path)) {
      const document = files.get(path);
      if (!isJsonObject(document)) throw new Error(`Missing terrain: ${path}`);
      definitions.set(path, normalizeWorldTerrain(document.data));
    }
    return definitions.get(path)!;
  };
  const result: LakeStats[] = [];
  for (const { actor, data } of components) {
    const lake = data.find((component) => parseComponentTypeTag(component.type)?.name === "forge.lake") as LakeData | undefined;
    const ecosystem = data.find((component) => parseComponentTypeTag(component.type)?.name === "forge.lakeEcosystem") as LakeEcosystemData | undefined;
    if (!lake?.enabled || !ecosystem?.enabled || !isId(ecosystem.profile, "asset")) continue;
    const row = { actor: actor.id, name: actor.name, profile: ecosystem.profile };
    try {
      const profile = input.index.jsonAssets.get(row.profile) as LakeEcosystemProfileData | undefined;
      if (!profile || input.index.entries.get(row.profile)?.type !== "forge.lakeEcosystemProfile") throw new Error("Lake ecosystem profile is unavailable");
      const matrix = worldMatrixOf((id) => actors.get(id), actor);
      const seed = [matrix[12]!, matrix[14]!] as const;
      const terrain = terrains.find(({ actor, path }) => lake.terrain ? lake.terrain === actor : terrainContainsSeed(definition(path), seed));
      if (!terrain) throw new Error("Lake terrain is unavailable");
      const def = definition(terrain.path);
      const placement = lakePlacement(def, seed, lake.size, matrix[13]!);
      const tiles = new Map<string, TerrainTileData>();
      const load = async (key: string) => {
        const bytes = await input.io.read(terrainTilePath(terrain.path, key));
        if (!bytes) throw new Error(`Missing terrain tile ${key}`);
        const tile = validateTerrainTile(def, key, bytes);
        tiles.set(key, tile);
        return tile;
      };
      const snapshot = await prepareLakeSnapshot({ def, tiles }, placement, load);
      const shape = await buildLakeGeometry(snapshot);
      if (shape.status !== "ready" || !shape.coverage) throw new Error(shape.message);
      const fieldInput = lakeFieldInput(shape.coverage, shape, snapshot);
      const field = buildLakeWaterField(fieldInput);
      // Smooth normals read neighbouring vertices and seating probes can reach across a tile seam.
      const halo = 2 * def.spacing;
      const { min, max } = placement.bounds;
      for (const { key } of def.tiles) {
        if (tiles.has(key)) continue;
        const coordinates = parseTileKey(key);
        if (!coordinates) continue;
        const tile = terrainTileWorldBounds(def, coordinates.x, coordinates.z);
        if (tile.minX <= max[0] + halo && tile.maxX >= min[0] - halo && tile.minZ <= max[1] + halo && tile.maxZ >= min[1] - halo) await load(key);
      }
      const query = new TerrainTileMap();
      for (const tile of tiles.values()) query.set(tile);
      const surface = worldTerrainFoliageSurface(def, query, new Map([[actor.id, field]]));
      const compiled = lakeEcosystemRules(actor.id, ecosystem, profile.layers.map((layer) => ({
        ...layer, foliageType: isId(layer.foliageType, "asset") ? layer.foliageType : null,
      })));
      const types = new Map(compiled.rules.flatMap(({ foliageType }) => {
        if (input.index.entries.get(foliageType)?.type !== "forge.foliageType") return [];
        const data = input.index.jsonAssets.get(foliageType) as FoliageTypeData | undefined;
        return data && (data.mesh || data.family) ? [[foliageType, { ...foliageTypeParamsOf(data), radius: data.radius, collision: data.collision, cullEnd: data.cullEnd }] as const] : [];
      }));
      const { rules } = resolveLakeEcosystemAround(compiled.rules, (id) => types.get(id) ?? null);
      const limited = limitLakeEcosystemPlacement(rules, field, fieldInput.heights, (id) => types.get(id) ?? null, profile.openWater, profile.submergedVisibility, lake);
      const counts = new Map<string, number>();
      for (const { layer, foliageType, rule } of limited.rules) {
        const type = types.get(foliageType);
        if (!type) continue;
        const size = type.collision && !rule.cluster?.centre ? foliageFullCellSize(type.cullEnd) : foliageRingCellSize(type.cullEnd, foliageRuleDensity(rule));
        let count = 0;
        for (let cellZ = Math.floor(min[1] / size); cellZ * size <= max[1]; cellZ++) {
          for (let cellX = Math.floor(min[0] / size); cellX * size <= max[0]; cellX++) {
            const cell = generateFoliageCell(rule, type, surface, { cellX, cellZ, cellSize: size, keepFraction: 1 });
            count += cell.count;
            visit?.(layer, foliageType, cell);
          }
        }
        counts.set(layer, count);
      }
      const layers = profile.layers.map(({ id, category }) => ({ id, category, instances: counts.get(id) ?? 0 }));
      result.push({ ...row, layers, instances: [...counts.values()].reduce((sum, count) => sum + count, 0) });
    } catch (error) {
      result.push({ ...row, layers: [], instances: 0, issue: error instanceof Error ? error.message : String(error) });
    }
  }
  return result;
}
