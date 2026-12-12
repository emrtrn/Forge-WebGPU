import type { GlbPrimitive } from "../../src/engine/procgen/glb.ts";
import type { BakeTexture } from "../../src/engine/procgen/bake/rasterizer.ts";

interface Cards {
  readonly primitive: GlbPrimitive;
  readonly wood: GlbPrimitive;
  readonly cards: number;
  readonly clusters: number;
  readonly atlas: BakeTexture;
  readonly normals: Uint8Array;
}

type Model = string | Uint8Array;

export function makeFarOak(
  lod0: Model, lowLod: Model, leafTexture: BakeTexture, alphaTest: number, options?: { pairedFaces?: boolean },
): Promise<Cards & { readonly referenceWood: Omit<GlbPrimitive, "material">; readonly woodError: number }>;

export function makeMiddleOak(
  lod0: Model, nativeLod1: Model, leafTexture: BakeTexture, alphaTest: number,
): Promise<Cards>;
