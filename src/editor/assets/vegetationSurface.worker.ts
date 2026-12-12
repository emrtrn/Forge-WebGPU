import type { JsonObject } from "../../core/index.ts";
import { bakeSurfaceRecipe } from "../../engine/procgen/texture/surfaceRecipe.ts";

export type SurfacePreviewResult = { readonly size: number; readonly maps: readonly Uint8Array[] } | { readonly error: string };

self.onmessage = ({ data }: MessageEvent<JsonObject>) => {
  try {
    const { size, baseColor, normal, orm } = bakeSurfaceRecipe(data);
    self.postMessage({ size, maps: [baseColor, normal, orm] } satisfies SurfacePreviewResult, {
      transfer: [baseColor.buffer, normal.buffer, orm.buffer],
    });
  } catch (error) { self.postMessage({ error: String(error) } satisfies SurfacePreviewResult); }
};
