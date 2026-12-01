// A machine-local cache of imported models' baked impostor atlases (modelImpostor.ts). The CPU bake of
// an atlas (8 x 8 views, supersampled) runs on every page that draws far billboards of an imported
// model, and a level's readiness waits for it; the same model gives the same atlas, so the editor's next
// open and every Play tab read it back instead. The key hashes every bake input (geometry, colours,
// textures, the bake options and the cache's version): a changed model or bake misses, never reads a stale
// atlas.
//
// IndexedDB in the page's origin; every failure (no IndexedDB, private mode, quota) is a miss and the
// bake runs as before. At most MAX_ENTRIES atlases are kept, the oldest written dropped first.

import type { ImpostorAtlas, ImpostorBakeOptions } from "../../engine/procgen/bake/impostorAtlas.ts";
import type { BakeSurface } from "../../engine/procgen/bake/rasterizer.ts";

/** Changes when the bake's output changes for the same inputs (a rasterizer change). */
const CACHE_VERSION = 1;
const DB_NAME = "forge-impostor-cache";
const STORE = "atlases";
const MAX_ENTRIES = 64;

interface Entry {
  key: string;
  stored: number;
  atlas: ImpostorAtlas;
}

/** Two 32-bit running hashes (murmur3-style mixing), fed 32-bit words. */
class Hasher {
  private a = 0x9747b28c;
  private b = 0x5bd1e995;

  word(value: number): void {
    let k = Math.imul(value | 0, 0xcc9e2d51);
    k = (k << 15) | (k >>> 17);
    k = Math.imul(k, 0x1b873593);
    this.a ^= k;
    this.a = Math.imul((this.a << 13) | (this.a >>> 19), 5) + 0xe6546b64 | 0;
    this.b = Math.imul(this.b ^ (value | 0), 0x85ebca6b);
    this.b ^= this.b >>> 13;
  }

  bytes(view: ArrayBufferView): void {
    this.word(view.byteLength);
    const words = Math.floor(view.byteLength / 4);
    if (view.byteOffset % 4 === 0) {
      const array = new Uint32Array(view.buffer, view.byteOffset, words);
      for (let i = 0; i < words; i += 1) this.word(array[i]!);
    } else {
      const data = new DataView(view.buffer, view.byteOffset, view.byteLength);
      for (let i = 0; i < words; i += 1) this.word(data.getUint32(i * 4, true));
    }
    const tail = new Uint8Array(view.buffer, view.byteOffset + words * 4, view.byteLength - words * 4);
    for (const byte of tail) this.word(byte);
  }

  value(value: unknown): void {
    if (ArrayBuffer.isView(value)) { this.word(1); this.bytes(value); return; }
    if (typeof value === "number") {
      this.word(2);
      const scratch = new Float64Array([value]);
      this.bytes(scratch);
      return;
    }
    if (typeof value === "string") { this.word(3); this.word(value.length); for (let i = 0; i < value.length; i += 1) this.word(value.charCodeAt(i)); return; }
    if (typeof value === "boolean") { this.word(value ? 5 : 4); return; }
    if (value === null || value === undefined) { this.word(6); return; }
    if (Array.isArray(value)) { this.word(7); this.word(value.length); for (const item of value) this.value(item); return; }
    if (typeof value === "object") {
      const keys = Object.keys(value as object).sort();
      this.word(8);
      this.word(keys.length);
      for (const key of keys) { this.value(key); this.value((value as Record<string, unknown>)[key]); }
    }
  }

  digest(): string {
    return `${(this.a >>> 0).toString(16).padStart(8, "0")}${(this.b >>> 0).toString(16).padStart(8, "0")}`;
  }
}

/** The cache key of a bake: every input, the options and the cache's version. */
export function impostorBakeKey(surfaces: readonly BakeSurface[], options: ImpostorBakeOptions): string {
  const hasher = new Hasher();
  hasher.value(CACHE_VERSION);
  hasher.value(options as unknown);
  hasher.value(surfaces as unknown);
  return hasher.digest();
}

let opened: Promise<IDBDatabase | null> | null = null;

function database(): Promise<IDBDatabase | null> {
  opened ??= new Promise<IDBDatabase | null>((resolve) => {
    try {
      if (typeof indexedDB === "undefined") { resolve(null); return; }
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex("stored", "stored");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return opened;
}

/** The atlas baked earlier for this key; null on a miss or any failure. */
export async function readCachedImpostor(key: string): Promise<ImpostorAtlas | null> {
  const db = await database();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, "readonly").objectStore(STORE).get(key);
      request.onsuccess = () => resolve((request.result as Entry | undefined)?.atlas ?? null);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Keeps an atlas for this key (cloned now); drops the oldest past MAX_ENTRIES. Failures are ignored. */
export async function writeCachedImpostor(key: string, atlas: ImpostorAtlas): Promise<void> {
  const db = await database();
  if (!db) return;
  try {
    const transaction = db.transaction(STORE, "readwrite");
    const store = transaction.objectStore(STORE);
    store.put({ key, stored: Date.now(), atlas } satisfies Entry);
    const count = store.count();
    count.onsuccess = () => {
      let excess = count.result - MAX_ENTRIES;
      if (excess <= 0) return;
      const cursor = store.index("stored").openCursor();
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at || excess <= 0) return;
        at.delete();
        excess -= 1;
        at.continue();
      };
    };
  } catch {
    // A convenience: the next page bakes again.
  }
}
