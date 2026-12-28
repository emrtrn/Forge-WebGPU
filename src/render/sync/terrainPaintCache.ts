// Derived World Builder pages shared by editor and Play on the same origin.
// A cache miss (including a blocked database) always falls through to the page baker.
import type { GeneratedGround } from "../../engine/terrain/generatedGround.ts";
import type { WorldTerrainDef } from "../../engine/terrain/terrainTypes.ts";

const VERSION = 1; // Bump with paint sampling or packing changes.
const STORE = "pages";
const LIMIT = 2048; // <= 132 MiB of RGBA16F data at 64 quads per page.

export async function paintDigest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

export function paintSourceKey(def: WorldTerrainDef, ground: GeneratedGround, quads: number) {
  // River data uses maps of typed arrays. Do not lose those maps to JSON.stringify.
  const text = JSON.stringify([VERSION, quads, def, ground], (_, value: unknown) =>
    value instanceof Map ? [...value] : value);
  return paintDigest(new TextEncoder().encode(text));
}

export async function openPaintCache() {
  if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle) return null;
  const db = await new Promise<IDBDatabase | null>(resolve => {
    const request = indexedDB.open("forge-terrain-paint", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE).createIndex("date", "date");
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => resolve(null);
  });
  if (!db) return null;
  db.onversionchange = () => db.close();
  return {
    read(key: string, length: number) {
      return new Promise<Uint16Array | null>((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(key);
        request.onsuccess = () => {
          const data: unknown = request.result?.data;
          resolve(data instanceof Uint16Array && (!data.length || data.length === length) ? data : null);
        };
        request.onerror = () => reject(request.error);
      });
    },
    write(key: string, data: Uint16Array) {
      // IndexedDB takes its own copy before the worker transfers the result.
      const store = db.transaction(STORE, "readwrite").objectStore(STORE);
      store.put({ date: Date.now(), data }, key);
      const count = store.count();
      count.onsuccess = () => {
        if (count.result <= LIMIT) return;
        // Evict in batches so a long drive does not scan an index for each write.
        let remaining = count.result - LIMIT + 127;
        const cursor = store.index("date").openKeyCursor();
        cursor.onsuccess = () => {
          const entry = cursor.result;
          if (!entry) return;
          store.delete(entry.primaryKey);
          if (--remaining > 0) entry.continue();
        };
      };
    },
  };
}
