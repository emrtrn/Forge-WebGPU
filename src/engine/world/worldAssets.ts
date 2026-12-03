import { createServiceKey, normalizeJsonAsset, type AssetId, type FieldMap, type JsonAssetDoc, type JsonAssetTypeDef, type SchemaRegistry } from "../../core/index.ts";

export type WorldJsonLoader = (asset: string) => Promise<unknown>;
export const WorldJsonAssetsKey = createServiceKey<WorldJsonLoader>("forge.world.assets");

export interface DataAssetDirectory {
  type(id: AssetId): string | null;
  idsOfType(type: string): readonly AssetId[];
}

export interface DataAssets {
  /** Reads saved content with its registered schema. Returns null for a missing id. */
  get<M extends FieldMap>(type: JsonAssetTypeDef<M>, id: AssetId): Promise<JsonAssetDoc<M> | null>;
  /** Reads every saved asset of this type, ordered by asset id. */
  list<M extends FieldMap>(type: JsonAssetTypeDef<M>): Promise<readonly JsonAssetDoc<M>[]>;
}

export const DataAssetsKey = createServiceKey<DataAssets>("forge.dataAssets");

export function createDataAssets(registry: SchemaRegistry, directory: DataAssetDirectory, load: WorldJsonLoader): DataAssets {
  const requireRegistered = (type: JsonAssetTypeDef): void => {
    if (registry.getAssetType(type.name) !== type) throw new Error(`Data asset type "${type.name}" is not registered with this definition.`);
  };
  const read = async <M extends FieldMap>(type: JsonAssetTypeDef<M>, id: AssetId): Promise<JsonAssetDoc<M>> => {
    const result = normalizeJsonAsset(type, await load(id), { strict: true });
    if (!result.ok || !result.value) {
      const issues = result.issues.map(({ path, message }) => path ? `${path}: ${message}` : message).join("\n");
      throw new Error(`Invalid data asset "${id}" for "${type.name}": ${issues}`);
    }
    if (result.value.id !== id) throw new Error(`Expected data asset "${id}", but the file contains "${result.value.id}".`);
    return result.value;
  };
  return {
    async get(type, id) {
      requireRegistered(type);
      const actual = directory.type(id);
      if (actual === null) return null;
      if (actual !== type.name) throw new Error(`Expected data asset "${id}" of type "${type.name}", found "${actual}".`);
      return read(type, id);
    },
    async list(type) {
      requireRegistered(type);
      return Promise.all([...directory.idsOfType(type.name)].sort().map((id) => read(type, id)));
    },
  };
}
