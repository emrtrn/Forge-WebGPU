import { linearTint, resolvePlantAppearance, seasonBlend, type PlantResponseProfile, type SeasonState } from "./plantResponse.ts";

type Rgb = readonly [number, number, number];
export interface FarPlantShare {
  readonly weight: number;
  readonly color: Rgb;
  readonly response?: PlantResponseProfile;
  readonly crown?: boolean;
}

/** The atlas already holds the summer colour and coverage. */
export function farPlantProfile(response: PlantResponseProfile): PlantResponseProfile {
  const herb = response.herb;
  return {
    ...response, summer: { tint: "#ffffff", foliage: 1 },
    ...(herb ? { herb: { ...herb, dry: { ...herb.dry, summer: 0 } } } : {}),
  };
}

/** A family contributes its share of the summer tint, scaled by the leaves still visible. */
export function farPlantSeason(base: Rgb, sources: readonly FarPlantShare[]) {
  const parts = sources.map(({ weight, color, response, crown }) => {
    const herb = response?.herb;
    const straw = linearTint(herb?.dryColor ?? "#c2a671");
    const light = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
    const key = Math.min(1.4, Math.max(0.5, light / 0.17));
    const profile = response && farPlantProfile(response);
    return { weight, color, profile, crown, straw, light, key };
  });
  return (state: SeasonState | null): { color: Rgb; strength: number } => {
    const { season, previous, progress } = seasonBlend(state);
    if ((season === "summer" && (previous === season || progress === 1)) || (previous === "summer" && progress === 0)) {
      return { color: base, strength: 1 };
    }
    const rgb: [number, number, number] = [0, 0, 0];
    let strength = 0;
    const environment = state && { season, seasonFrom: previous, seasonProgress: progress, surface: { snowCoverage: 0, wetness: 0 } };
    for (const { weight, color, profile, crown, straw, light, key } of parts) {
      const look = profile ? resolvePlantAppearance(profile, environment) : null;
      const share = weight * (look?.foliage ?? 1);
      strength += share;
      const tint = look?.tint ?? [1, 1, 1];
      const high = Math.max(...tint);
      const saturation = crown ? (high - Math.min(...tint)) / Math.max(0.0001, high) : 0;
      for (const i of [0, 1, 2] as const) {
        const painted = color[i] + (key * straw[i] - color[i]) * (look?.dry ?? 0);
        rgb[i] += share * tint[i] * (painted + (light * 1.7 - painted) * saturation);
      }
    }
    if (strength > 0) for (const i of [0, 1, 2] as const) rgb[i] /= strength;
    return { color: rgb, strength: Math.min(1, strength) };
  };
}
