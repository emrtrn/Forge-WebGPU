import type { SurfaceTextureResult } from "./surfaceTexture.ts";
import { treeGenTint } from "./treegen/color.ts";
import { bakeCavities, surfaceNormals } from "./treegen/maps.ts";
import { paintStone, type StoneInputs } from "./treegen/stone.ts";

export type TreeGenStoneFields = Omit<StoneInputs, "seed">;

export function bakeTreeGenStone(size: number, seed: number, fields: TreeGenStoneFields): SurfaceTextureResult {
  const height = new Float32Array(size * size);
  const albedo = new Uint8ClampedArray(height.length * 4);
  const normal = new Uint8ClampedArray(albedo.length);
  const orm = new Uint8ClampedArray(albedo.length);
  paintStone({ ...fields, seed }, treeGenTint(fields.matrix), { n: size, albedo, orm, height });
  surfaceNormals(height, normal, size);
  bakeCavities(height, orm, size);
  return {
    size, height,
    baseColor: new Uint8Array(albedo.buffer),
    normal: new Uint8Array(normal.buffer),
    orm: new Uint8Array(orm.buffer),
  };
}
