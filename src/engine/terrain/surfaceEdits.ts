// Yüzey.1 prototype. Only authored dabs belong here. Generated surfaces and
// raster pages are rebuilt. These dependency stamps are NOT file revisions:
// integrating this record into a terrain save still requires the revision
// read from disk and TerrainEditSession's capture/acknowledge checks.
import { createBrushRegion, type SurfaceBrush } from "./surfaceRegions.ts";

/** Scoped to one editable surface. Include the layer order in the paint stamp. */
export interface SurfaceEditBase {
  readonly height: string;
  readonly paint: string;
}

export interface SurfaceEditConflict {
  readonly source: SurfaceBrush;
  readonly channel: keyof SurfaceEditBase;
  readonly expected: string;
  readonly actual: string;
}

function revisions(base: SurfaceEditBase): SurfaceEditBase {
  if (typeof base?.height !== "string" || !base.height.trim() || typeof base.paint !== "string" || !base.paint.trim()) {
    throw new Error("Missing surface base revision");
  }
  return { height: base.height, paint: base.paint };
}

// Whitelist persisted fields in a fixed order. Never serialize objects from
// the caller verbatim (e.g. editor selections, caches or generated data).
function history(sources: readonly SurfaceBrush[]): SurfaceBrush[] {
  if (!Array.isArray(sources)) throw new Error("Missing surface brush history");
  const ids = new Set<string>();
  return sources.map((brush: SurfaceBrush) => {
    const { id, source, version, priority, x, z, radius, strength, falloff, operation } = brush;
    const common = { id, source, version, priority, x, z, radius, strength, falloff };
    let dab: SurfaceBrush;
    switch (operation) {
      case "paint":
      case "erase":
        dab = { ...common, operation, layer: brush.layer, paintSpacing: brush.paintSpacing };
        break;
      case "flatten":
        dab = { ...common, operation, height: brush.height, geometrySpacing: brush.geometrySpacing };
        break;
      case "raise":
      case "lower":
        dab = { ...common, operation, geometrySpacing: brush.geometrySpacing };
        break;
      default:
        throw new Error("Unknown surface brush operation");
    }
    createBrushRegion(dab); // Same validation as the live query.
    if (ids.has(id)) throw new Error(`Duplicate surface brush id: ${id}`);
    ids.add(id);
    return dab;
  });
}

/** Keep authoring order for undo. Query precedence is independent of this order. */
export function encodeSurfaceEdits(sources: readonly SurfaceBrush[], base: SurfaceEditBase): string {
  return JSON.stringify({ version: 1, base: revisions(base), sources: history(sources) });
}

/**
 * Preview against a regenerated surface. Only compatible dabs enter the query.
 * Keep the original record until conflicts are resolved. Never re-save just
 * the compatible subset over it.
 */
export function restoreSurfaceEdits(text: string, base: SurfaceEditBase): {
  sources: SurfaceBrush[];
  conflicts: SurfaceEditConflict[];
} {
  const record = JSON.parse(text);
  if (record?.version !== 1) throw new Error("Unsupported surface edit version");
  const saved = revisions(record.base);
  const current = revisions(base);
  const sources: SurfaceBrush[] = [];
  const conflicts: SurfaceEditConflict[] = [];
  for (const source of history(record.sources)) {
    const channel = "paintSpacing" in source ? "paint" : "height";
    if (saved[channel] === current[channel]) sources.push(source);
    else conflicts.push({ source, channel, expected: saved[channel], actual: current[channel] });
  }
  return { sources, conflicts };
}
