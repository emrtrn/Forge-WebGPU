import type { SaveClient } from "../../core/index.ts";
import { getAtPath, type FormPath } from "../../engine/edit/formPath.ts";
import type { AssetDocument } from "./assetDocument.ts";
import type { AssetSession } from "./assetSession.ts";

export function createAssetTableHistory(client: SaveClient) {
  const baselines = new Map<string, AssetDocument | null>();
  const pending = new Map<string, Promise<void>>();
  const load = async (session: AssetSession) => {
    const path = session.adapter.path;
    const text = await client.readCommitted?.(path) ?? null;
    const result = text === null ? null : session.adapter.normalize(JSON.parse(text));
    baselines.set(path, result?.ok && result.value?.id === session.asset.id ? result.value : null);
  };
  return {
    async refresh(session: AssetSession, force = false) {
      const path = session.adapter.path;
      if (!force && baselines.has(path)) return;
      let request = pending.get(path);
      if (!request) {
        request = load(session).finally(() => pending.delete(path));
        pending.set(path, request);
      }
      await request;
    },
    has(session: AssetSession) { return baselines.get(session.adapter.path) != null; },
    at(session: AssetSession, path: FormPath) { return getAtPath(baselines.get(session.adapter.path), path); },
  };
}

export type AssetTableHistory = ReturnType<typeof createAssetTableHistory>;
