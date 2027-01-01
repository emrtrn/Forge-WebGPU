// Ported from Forge WebGL engine/worldbuilder/workers/randomWorldPreviewWorker.ts @ forge-webgl-final (04b5fb23); docs/PORT_LOG.md §2.
/**
 * Draws the World Builder window's random world preview off the editor's main
 * thread. The draft and detailed picture share a request id.
 */
import { normalizeGroundCover } from "../../engine/worldbuilder/groundCover.ts";
import type { RandomWorldOptions } from "../../engine/worldbuilder/randomWorld.ts";
import { randomWorldPreview, type PreviewTerrainCache, type RandomWorldPreview } from "../../engine/worldbuilder/randomWorldPreview.ts";
import { normalizeGeologyProfile } from "../../engine/worldbuilder/geologyProfile.ts";

export interface RandomWorldPreviewRequest {
  id: number;
  options: RandomWorldOptions;
  /** The `options.cover` file, as fetched JSON. */
  cover: unknown;
  geologyProfile?: unknown;
  resolution?: number;
}

export type PreviewStage = "draft" | "ready";
export type RandomWorldPreviewResponse =
  | { id: number; stage: PreviewStage; preview: RandomWorldPreview; milliseconds: number }
  | { id: number; error: string };

// A local scope type avoids mixing DOM and WebWorker library declarations.
const scope = globalThis as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<RandomWorldPreviewRequest>) => void): void;
  postMessage(message: RandomWorldPreviewResponse, transfer?: ArrayBuffer[]): void;
};

const terrainCache: PreviewTerrainCache = {};
scope.addEventListener("message", ({ data }) => {
  const id = typeof data?.id === "number" ? data.id : -1;
  try {
    const started = performance.now();
    const { cover, issues } = normalizeGroundCover(data.cover);
    if (!cover) throw new Error(`ground cover: ${issues.join("; ")}`);
    const profile = data.options.geology ? normalizeGeologyProfile(data.geologyProfile) : undefined;
    const send = (stage: PreviewStage, preview: RandomWorldPreview): void => {
      scope.postMessage({ id, stage, preview, milliseconds: Math.round(performance.now() - started) },
        [preview.pixels.buffer, preview.barePixels.buffer, preview.heights.buffer] as ArrayBuffer[]);
    };
    const preview = randomWorldPreview(data.options, cover, data.resolution, profile, draft => send("draft", draft), terrainCache);
    send("ready", preview);
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
