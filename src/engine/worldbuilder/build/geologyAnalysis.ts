import { ANALYSIS_SPACING, encodeGeologyAnalysis } from "../../terrain/geologyAnalysis.ts";
import { createFormationSampler, createGeologySampler } from "../../terrain/terrainGeology.ts";
import type { WorldTerrainDef } from "../../terrain/terrainTypes.ts";
import { worldTerrainExtent } from "../../terrain/worldTerrainActor.ts";
import type { BriefTerrain } from "../briefTerrain.ts";
import { CLEARANCE_FADE, smoothstep, unit } from "../geologyLandformMath.ts";
import { createClearance } from "../geologyLandforms.ts";
import type { WorldPoint } from "../normalize.ts";
import { briefWorldBounds, type WorldBrief } from "../worldBrief.ts";

/** Capture the generator's regional erosion field before any future editor strokes.
 * Include the final road corridors and pads as well as the brief's reserved ground. */
export function buildGeologyAnalysis(
  brief: WorldBrief, ground: BriefTerrain, def: WorldTerrainDef, blocked: (point: WorldPoint) => boolean,
): Uint8Array {
  const spacing = ANALYSIS_SPACING;
  const [spanX, spanZ] = worldTerrainExtent(def);
  const width = Math.ceil(spanX / spacing), height = Math.ceil(spanZ / spacing);
  const data = new Uint8Array(width * height * 2);
  const [ox, oz] = def.geology?.offset ?? [0, 0];
  const x0 = def.origin[0] + spacing / 2, z0 = def.origin[2] + spacing / 2;
  const clearance = createClearance(brief, ground, briefWorldBounds(brief));
  const influence = createGeologySampler(def.geology);
  const formation = createFormationSampler(def.geology);
  const protection = (x: number, z: number) => {
    const distance = clearance(x, z);
    if (distance <= 0 || formation(x, z) || blocked([x, z])
      || (ground.ocean && ground.height(x, z) < ground.ocean.surfaceLevel)) return 1;
    return Math.max(1 - smoothstep(distance / CLEARANCE_FADE), influence(x, z).exclusion, ground.coastRockMask?.(x, z) ?? 0);
  };
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const x = x0 + i * spacing, z = z0 + j * spacing;
    const at = (j * width + i) * 2;
    data[at] = Math.max(0, Math.min(255, Math.round(128 + 20 * (ground.erosion?.(x, z) ?? 0))));
    data[at + 1] = Math.round(unit(protection(x, z)) * 255);
  }
  return encodeGeologyAnalysis({ width, height, origin: [x0 - ox, z0 - oz], data });
}
