// Worker-local access to road networks shared by the editor and Play tabs.
// Bump when fitting, junctions, geometry or the output format changes.
import { separateRoadCollision, type RoadGeometry, type RoadGeometryJob } from "./roadGeometry.ts";

const VERSION = 3; // The marking attribute tells a road's own surface from a junction's.
const STORE = "networks";
const MAX_ENTRIES = 4;
const MAX_BUFFER_BYTES = 64 * 1024 * 1024;

/** Tile and model loads settle in arbitrary order. Geometry looks them up
 * by id, but the order of points, segments and model parts is significant. */
function ordered<T>(map: ReadonlyMap<string, T>): [string, T][] {
  return [...map].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}

export async function roadGeometryKey(job: RoadGeometryJob): Promise<string> {
  const buffers: Uint8Array[] = [];
  const metadata = JSON.stringify([
    VERSION, job.cellSize, separateRoadCollision(job), job.terrain.def, ordered(job.terrain.tiles), ordered(job.models),
  ], (_, value: unknown) => {
    if (!ArrayBuffer.isView(value)) return value;
    buffers.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return [value.constructor.name, value.byteLength];
  });
  // Include the exact bytes of height fields, attributes and indices without
  // expanding millions of floats to JSON. Zero separates UTF-8 JSON from data.
  const header = new TextEncoder().encode(metadata);
  let offset = header.length + 1;
  const bytes = new Uint8Array(offset + buffers.reduce((sum, view) => sum + view.byteLength, 0));
  bytes.set(header);
  for (const view of buffers) {
    bytes.set(view, offset);
    offset += view.byteLength;
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** An unavailable or stalled browser store must never hold up a road build. */
function optional<T>(run: (done: (value: T | null) => void) => void): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const timeout = setTimeout(() => resolve(null), 1000);
    const done = (value: T | null): void => { clearTimeout(timeout); resolve(value); };
    try { run(done); } catch { done(null); }
  });
}

export async function openRoadCache(job: RoadGeometryJob) {
  if (!globalThis.crypto?.subtle || typeof indexedDB === "undefined") return null;
  const db = await optional<IDBDatabase>((done) => {
    const request = indexedDB.open("forge-road-cache", 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE).createIndex("stored", "stored");
    };
    request.onsuccess = () => done(request.result);
    request.onerror = request.onblocked = () => done(null);
  });
  if (!db) return null;
  const key = await roadGeometryKey(job);
  return {
    async read(): Promise<RoadGeometry | null> {
      const result = await optional<RoadGeometry>((done) => {
        const request = db.transaction(STORE).objectStore(STORE).get(key);
        request.onsuccess = () => done(request.result?.geometry ?? null);
        request.onerror = () => done(null);
      });
      if (!result || ![result.visible, result.collision].every((build) =>
        Array.isArray(build?.instances) && Array.isArray(build.problems) && Array.isArray(build.chunks)
        && build.chunks.every((chunk) => chunk?.indices instanceof Uint32Array && chunk.attributes?.position?.values instanceof Float32Array)
      )) return null;
      return result;
    },
    async write(geometry: RoadGeometry, bytes: number): Promise<void> {
      if (bytes > MAX_BUFFER_BYTES || !geometry.visible.chunks.length || geometry.visible.problems.length || geometry.collision.problems.length) return;
      // The caller terminates the worker on reply. Finish the transaction
      // before transferring (and detaching) the geometry buffers.
      await optional<null>((done) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.oncomplete = tx.onabort = () => done(null);
        const store = tx.objectStore(STORE);
        store.put({ stored: Date.now(), geometry }, key);
        const count = store.count();
        count.onsuccess = () => {
          let excess = count.result - MAX_ENTRIES;
          if (excess <= 0) return;
          const cursor = store.index("stored").openKeyCursor();
          cursor.onsuccess = () => {
            const next = cursor.result;
            if (!next) return;
            store.delete(next.primaryKey);
            if (--excess > 0) next.continue();
          };
        };
      });
    },
  };
}
