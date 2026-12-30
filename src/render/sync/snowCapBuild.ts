// One snow shell from plain data, on the worker (snowCapWorker.ts) or the main thread (snowCapBuilder.ts).
import { buildSnowCap, SNOW_CAP_STRIDE, type SnowCapMesh, type SnowCapPart, type SnowCapPlacement } from "../../engine/environment/snowCap.ts";

export interface SnowCapRequest { readonly parts: readonly SnowCapPart[]; readonly placement: SnowCapPlacement }
/** `radius`: of the shell around the template's origin at size 1; `mesh` null: nothing faces up. */
export interface BuiltSnowCap { readonly mesh: SnowCapMesh | null; readonly radius: number }
export type SnowCapResponse = BuiltSnowCap | { readonly error: string };

export function buildSnowCapRequest({ parts, placement }: SnowCapRequest): BuiltSnowCap {
  const mesh = buildSnowCap(parts, placement);
  if (!mesh) return { mesh: null, radius: 0 };
  let radius = 0;
  const { vertices } = mesh, [sx, sy, sz] = placement.scale;
  for (let i = 0; i < vertices.length; i += SNOW_CAP_STRIDE) radius = Math.max(radius, Math.hypot(vertices[i]! * sx, vertices[i + 1]! * sy, vertices[i + 2]! * sz));
  return { mesh, radius: radius / Math.max(sx, sy, sz) };
}
