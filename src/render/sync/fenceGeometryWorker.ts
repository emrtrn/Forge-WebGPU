// Builds a fence off the main thread (`createFenceBuilder`): a lot's planks or tiles take tens of milliseconds.
import { buildFenceParts, type FenceAssets, type FenceLine, type FencePart } from "../../engine/procgen/structures/placedFence.ts";

export interface FenceRequest { readonly line: FenceLine; readonly assets: FenceAssets }
export type FenceResponse = { readonly parts: FencePart[] } | { readonly error: string };

const scope = self as unknown as { onmessage(event: MessageEvent<FenceRequest>): void; postMessage(message: FenceResponse, transfer?: Transferable[]): void };
scope.onmessage = ({ data: { line, assets } }) => {
  try {
    const parts = buildFenceParts(line, assets);
    scope.postMessage({ parts }, parts.flatMap(({ positions, normals, uvs, indices, edges, wear, tint }) =>
      [positions, normals, uvs, indices, edges, wear, tint].flatMap((array) => (array ? [array.buffer as ArrayBuffer] : []))));
  } catch (error) {
    scope.postMessage({ error: String(error) });
  }
};
