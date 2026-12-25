import { packHalfFloats, riverCurrent, type RiverCurrentSource, type RiverCurrentWindow } from "../../water/riverCurrent.ts";
import type { RiverObstacle } from "../../water/riverObstacles.ts";

export type RiverCurrentRequest = { source: RiverCurrentSource } | { window: RiverCurrentWindow; obstacles: readonly RiverObstacle[] };
/** The field as half floats, for a texture; null when it could not be made. */
export type RiverCurrentResponse = { field: Uint16Array<ArrayBuffer> | null; error?: string };

const scope = globalThis as unknown as {
  addEventListener?(type: "message", listener: (event: { data: RiverCurrentRequest }) => void): void;
  postMessage(message: RiverCurrentResponse, transfer?: ArrayBuffer[]): void;
};
let source: RiverCurrentSource | undefined;

scope.addEventListener?.("message", ({ data }) => {
  if ("source" in data) { source = data.source; return; }
  try {
    if (!source) throw new Error("The river current worker needs a river");
    const field = packHalfFloats(riverCurrent(source, data.window, data.obstacles));
    scope.postMessage({ field }, [field.buffer]);
  } catch (error) {
    scope.postMessage({ field: null, error: error instanceof Error ? error.message : String(error) });
  }
});
