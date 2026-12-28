// Shared pieces of `forge generate`'s generators (tools/procgen/generate.ts):
// output records, derived GUIDs and the meta of a generated binary.

import { createHash } from "node:crypto";
import { ASSET_META_SCHEMA, stringifyDocument, type JsonObject } from "../../src/core/index.ts";
import { meshBounds, type ProcMesh } from "../../src/engine/procgen/mesh.ts";
export { generatedOutputId as outputId, srgbTriple } from "../../src/engine/procgen/recipeOutput.ts";
import { PROJECT_LICENSE } from "../import-forge-webgl/provenance.ts";

/** Bumped with every change to a generator that alters its output (written to the recipe's outputs). */
export const GENERATOR_VERSIONS = { rock: 3, surfaceTexture: 3, tree: 7, grass: 1, frond: 1, deadwood: 2, litter: 2, treegen: 1, road: 4, building: 2, prop: 1 } as const;
export type GeneratorName = keyof typeof GENERATOR_VERSIONS;

export interface Output {
  readonly path: string;
  readonly id: string;
  readonly bytes?: Uint8Array;
  readonly text?: string;
}

export interface GeneratedRecord { readonly recipe: string; readonly generator: string; readonly generatorVersion: number }
interface GeneratedProvenance { readonly license: string; readonly author: string; readonly url: string }

/** Model import settings of a generated GLB: no editor optimisation (the generator wrote it as it should be). */
export const GENERATED_MODEL_OPTIMIZE = { enabled: false, maxTextureSize: 1024, keepNormals: true, meshopt: false, stripTextures: false } as const;

export const sha256 = (bytes: Uint8Array | string): string => createHash("sha256").update(bytes).digest("hex");
export const round = (value: number): number => Math.round(value * 1e5) / 1e5;

export function binaryWithMeta(
  outputs: Output[], path: string, id: string, type: string, bytes: Uint8Array,
  importSettings: JsonObject, generated: GeneratedRecord, provenance?: GeneratedProvenance,
): void {
  outputs.push({ path, id, bytes });
  const meta = {
    schema: ASSET_META_SCHEMA,
    id,
    type,
    license: provenance?.license ?? PROJECT_LICENSE,
    source: { origin: "generated", author: provenance?.author ?? "", url: provenance?.url ?? "" },
    import: importSettings,
    generated: { ...generated, contentHash: sha256(bytes) },
  };
  outputs.push({ path: `${path}.meta.json`, id, text: stringifyDocument(meta) });
}

/** A JSON output (no meta). */
export function documentOutput(outputs: Output[], path: string, document: JsonObject & { id: string }): void {
  outputs.push({ path, id: document.id, text: stringifyDocument(document) });
}

/** Placement overrides from a recipe's `foliage` group that differ from the type's defaults. */
export function placementFoliageFields(raw: unknown): JsonObject {
  const foliage = (raw ?? {}) as JsonObject, out: JsonObject = {};
  for (const [key, fallback] of [["scaleMin", 1], ["scaleMax", 1], ["cullStart", 0], ["cullEnd", 0]] as const) {
    const value = foliage[key];
    if (typeof value === "number" && Number.isFinite(value) && value !== fallback) out[key] = round(value);
  }
  return out;
}

/** The recipe's sink share as the type's `sink`: metres of this prototype's own height (absent at 0). */
export function placementSinkField(raw: unknown, mesh: Pick<ProcMesh, "positions">): JsonObject {
  const share = ((raw ?? {}) as JsonObject).sink;
  if (typeof share !== "number" || !(share > 0)) return {};
  const { min, max } = meshBounds(mesh);
  return { sink: round(share * (max[1] - min[1])) };
}
