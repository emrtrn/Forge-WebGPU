import type { SurfaceTextureResult } from "./surfaceTexture.ts";
import { paintBark, type BarkInputs } from "./treegen/bark.ts";
import { treeGenTint } from "./treegen/color.ts";
import { bakeCavities, surfaceNormals } from "./treegen/maps.ts";
import { noiseSource } from "./treegen/noise.ts";

export const TREEGEN_SURFACE_PROVENANCE = {
  license: "MIT",
  author: "SamG-Coder and contributors",
  url: "https://github.com/SamG-Coder/ProcThreeTree/tree/0aaa342b00cbe9ac9fd698a60811272d1f5fe778",
} as const;

export type TreeGenBarkFields = Omit<BarkInputs, "seed"> & { bark: string };

/** The surface recipe schema validates the source parameters and power-of-two size. */
export function bakeTreeGenBark(size: number, seed: number, fields: TreeGenBarkFields): SurfaceTextureResult {
  const height = new Float32Array(size * size);
  const albedo = new Uint8ClampedArray(size * size * 4);
  const normal = new Uint8ClampedArray(albedo.length);
  const orm = new Uint8ClampedArray(albedo.length);
  paintBark({ ...fields, seed }, noiseSource(seed + 13), treeGenTint(fields.bark), { albedo, orm, height, n: size });
  surfaceNormals(height, normal, size);
  bakeCavities(height, orm, size);
  return {
    size, height,
    baseColor: new Uint8Array(albedo.buffer),
    normal: new Uint8Array(normal.buffer),
    orm: new Uint8Array(orm.buffer),
  };
}
