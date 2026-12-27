import { Vector4 } from "three/webgpu";
import * as TSLTyped from "three/tsl";
import { linearTint, seasonBlend, type SeasonState } from "../../engine/plant/plantResponse.ts";
import { terrainLayerSeason } from "../../engine/terrain/terrainDefinition.ts";
import { TERRAIN_RENDER_LAYERS } from "../../engine/terrain/terrainRenderData.ts";
import type { WorldTerrainLayerDef } from "../../engine/terrain/terrainTypes.ts";
import { dryTarget } from "../plant/herbShading.ts";
import type { terrainComposite } from "./terrainComposite.ts";

// Same untyped TSL boundary as terrainComposite.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { Fn, If, float, max, uniform, vec4 } = TSLTyped as unknown as Record<string, any>;
type Paint = ReturnType<typeof terrainComposite>;
export type TerrainSeason = ReturnType<typeof createTerrainSeason>;

/** RGB is premultiplied by the current dry fraction. The cache has one average per terrain. */
export function createTerrainSeason(layers: readonly Pick<WorldTerrainLayerDef, "season" | "turf">[]) {
  const entries = layers.slice(0, TERRAIN_RENDER_LAYERS).flatMap((layer, index) => {
    const profile = terrainLayerSeason(layer);
    if (!profile) return [];
    const color = new Vector4(...linearTint(profile.dryColor), 1);
    const value = new Vector4(0, 0, 0, 0);
    return [{ index, profile, color, value, node: uniform(value) }];
  });
  const active = uniform(0);
  const mean = new Vector4(0, 0, 0, 0);
  function update(state: SeasonState | null) {
    if (!entries.length) return;
    const blend = seasonBlend(state);
    mean.set(0, 0, 0, 0);
    for (const { profile, value, color } of entries) {
      value.copy(color).multiplyScalar(state ? blend.amount(profile.dry) : 0);
      mean.add(value);
    }
    mean.divideScalar(entries.length);
    active.value = mean.w > 0 ? 1 : 0;
  }
  const paletteKey = entries.length ? JSON.stringify(entries.map(entry => entry.profile)) : null;
  return { entries, active, mean, update, paletteKey };
}

/** The cache records only how much seasonal paint was drawn, independent of the clock. */
export function seasonalWeight(season: TerrainSeason | undefined, paint: Paint) {
  if (!season?.entries.length) return float(0);
  const sum = season.entries.reduce((w, { index }) => w.add(paint.visualWeights[index]), float(0));
  return sum.div(max(paint.total, 0.0001)).clamp(0, 1);
}

export function seasonalAlbedo(season: TerrainSeason | undefined, paint: Paint) {
  if (!season?.entries.length) return paint.albedo;
  return Fn(() => {
    // Hoist straw above the painted / unpainted choice so both paths reuse the same reads.
    for (const { index } of season.entries) paint.straw[index]?.toStack();
    const rgb = paint.albedo.toVar();
    If(season.active.greaterThan(0), () => {
      let sum = vec4(0);
      for (const { index, node } of season.entries) {
        // Reuse the turf sample where available. The two endpoints stay fixed.
        const straw = paint.straw[index];
        const weight = paint.visualWeights[index];
        const biased = straw ? weight.mul(straw.mul(0.4).mul(node.w.oneMinus()).add(1)) : weight;
        sum = sum.add(node.mul(biased));
      }
      const dry = sum.div(max(paint.total, 0.0001)).toVar();
      rgb.assign(rgb.mul(dry.w.oneMinus()).add(dryTarget(rgb, dry.rgb)));
    });
    return rgb;
  })().toVar();
}
