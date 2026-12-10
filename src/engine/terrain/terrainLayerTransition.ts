// Visual paint weights (plan TGE.2). The shader twin is terrainComposite.ts.
import { smoothstep } from "../environment/surfaceResponse.ts";
import type { TerrainLayerTransition } from "./terrainTypes.ts";

/** Applies each edge in layer order to a copy of the normalized paint weights. Noise is in layer order. */
export function applyTerrainLayerTransitions(
  weights: readonly number[],
  layers: readonly { readonly id: string; readonly transition?: TerrainLayerTransition }[],
  noise: readonly number[],
): number[] {
  const adjusted = [...weights];
  layers.forEach(({ transition }, i) => {
    const w = adjusted[i]!;
    if (!transition || transition.amount === 0 || w === 0 || w === 1) return;
    const { amount, edgeLayer, edgeWidth } = transition;
    const v = Math.min(1, Math.max(0, w + ((noise[i] ?? 0.5) - 0.5) * amount * 4 * w * (1 - w)));
    const f = 0.5 - 0.4 * amount;
    const core = w * (1 - amount) + smoothstep(0.5 - f, 0.5 + f, v) * amount;
    const edge = layers.findIndex((layer) => layer.id === edgeLayer);
    // The band fades out at the midpoint of the tightened ramp, on the outer side only.
    const band = edge >= 0 && edge !== i && edgeWidth > 0
      ? Math.min(1 - core, amount * smoothstep(0, 1, v / Math.max(0.001, 0.5 * edgeWidth)) * (1 - smoothstep(0.5 - f, 0.5, v)))
      : 0;
    const rest = (1 - core - band) / (1 - w);
    for (let j = 0; j < adjusted.length; j += 1) {
      if (j !== i) adjusted[j] = adjusted[j]! * rest + (j === edge ? band : 0);
    }
    adjusted[i] = core;
  });
  return adjusted;
}
