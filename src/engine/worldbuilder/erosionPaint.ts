import { PILOT_TUNING } from "./build/temporarySteps.ts";
import { smoothstep } from "./geologyLandformMath.ts";
import type { CoverRoles, GroundCover } from "./groundCover.ts";

/** The natural layers paint may be moved between; beds, roads, shores, snow and fields are never among them. */
export function naturalPaintLayers(cover: GroundCover | null) {
  const layers = cover?.layers ?? PILOT_TUNING.layers;
  const roles: CoverRoles = cover?.roles ?? {
    pad: PILOT_TUNING.padPaint.layerId, rock: "rock", open: "meadow", forest: "forest",
    bed: "riverbed", road: PILOT_TUNING.roadLayer,
  };
  const { pad, rock, open, forest, bed, road, seabed, snow, waterside, fields } = roles;
  const protectedLayers = new Set([bed, road, seabed, snow, waterside, ...(fields ?? [])]);
  const soilLayer = layers.findIndex(({ id }) => id === pad);
  const rockLayer = layers.findIndex(({ id }) => id === rock);
  const sources = [...new Set([open, forest, rock, cover?.meadowPatches?.island, cover?.meadowPatches?.dry])]
    .flatMap((id) => {
      const index = layers.findIndex((layer) => layer.id === id);
      return index < 0 || id === pad || protectedLayers.has(id) ? [] : [index];
    });
  return { soilLayer, rockLayer, openLayer: layers.findIndex(({ id }) => id === open), roadLayerId: road, sources,
    canDeposit: !protectedLayers.has(pad), canWear: !protectedLayers.has(rock), canGrow: !protectedLayers.has(open) };
}

/**
 * Paints erosion's height change into one vertex's weights, in place: soil where it gathered, rock where it wore.
 * Ground steeper than the talus angle (degrees) sheds its soil, so it keeps its own paint.
 * Null when the palette has no soil or rock layer to trade with.
 */
export function createErosionPaint(cover: GroundCover | null, talus: number): ((bytes: Uint8Array, change: number, slopeDeg: number) => void) | null {
  const { soilLayer, rockLayer, sources, canDeposit, canWear } = naturalPaintLayers(cover);
  if (soilLayer < 0 || rockLayer < 0 || soilLayer === rockLayer || (!canDeposit && !canWear)) return null;
  return (bytes, change, slopeDeg) => {
    const deposit = change > 0;
    if (deposit ? !canDeposit : !canWear) return;
    const share = deposit
      ? 0.85 * smoothstep((change - 0.1) / 0.6) * (1 - smoothstep((slopeDeg - talus) / 8))
      : 0.9 * smoothstep((-change - 0.08) / 0.4);
    if (share === 0) return;
    let moved = 0;
    for (const layer of sources) {
      if (!deposit && layer === rockLayer) continue;
      const taken = Math.round(bytes[layer]! * share);
      bytes[layer] = bytes[layer]! - taken;
      moved += taken;
    }
    const target = deposit ? soilLayer : rockLayer;
    bytes[target] = bytes[target]! + moved;
  };
}
