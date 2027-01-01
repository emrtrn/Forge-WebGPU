// Which way each part of an `auto` world leans, from the shape of its bare ground: broad even slopes are
// terraced; steep or broken ground (ridges, hollows, drainage lines) is rugged. Decided per region of a few
// hundred metres and interpolated between region centres, so the two never patch into each other.

import type { TerrainGeologySelection } from "../terrain/terrainGeology.ts";
import type { BriefTerrain } from "./briefTerrain.ts";
import { DEG, smoothstep, type Bounds, type Height } from "./geologyLandformMath.ts";
import { blendSettings, type GeologyCharacterProfile, type GeologyProfile } from "./geologyProfile.ts";
import { oceanLandDistance } from "./island.ts";

const REGION = 224;
const MAX_REGIONS = 24;
const SAMPLE = 32;
const REACH = 24;

/** 0 rugged .. 1 terraced at a world point. */
export function createTerracedField(bounds: Bounds, terrain: Pick<BriefTerrain, "height" | "ocean">): Height {
  const { min, max } = bounds;
  const { height, ocean } = terrain;
  const count = (axis: 0 | 1): number => Math.max(1, Math.min(MAX_REGIONS, Math.round((max[axis] - min[axis]) / REGION)));
  const cols = count(0), rows = count(1);
  const width = (max[0] - min[0]) / cols, depth = (max[1] - min[1]) / rows;
  const acrossSamples = Math.ceil(width / SAMPLE), downSamples = Math.ceil(depth / SAMPLE);
  const share = new Float64Array(cols * rows);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      let sumX = 0, sumZ = 0, length = 0, angle = 0, samples = 0;
      for (let b = 0; b < downSamples; b += 1) {
        for (let a = 0; a < acrossSamples; a += 1) {
          const x = min[0] + (i + (a + 0.5) / acrossSamples) * width;
          const z = min[1] + (j + (b + 0.5) / downSamples) * depth;
          if (ocean && oceanLandDistance(ocean, x, z) <= REACH) continue;
          const gx = (height(x + REACH, z) - height(x - REACH, z)) / (2 * REACH);
          const gz = (height(x, z + REACH) - height(x, z - REACH)) / (2 * REACH);
          const grade = Math.hypot(gx, gz);
          sumX += gx;
          sumZ += gz;
          length += grade;
          angle += Math.atan(grade) / DEG;
          samples += 1;
        }
      }
      if (length === 0) continue;
      // 1 when the whole region leans one way, towards 0 across ridges, valleys and broken ground.
      const evenness = Math.hypot(sumX, sumZ) / length;
      share[j * cols + i] = smoothstep((evenness - 0.35) / 0.4) * (1 - smoothstep((angle / samples - 22) / 12));
    }
  }
  return (x, z) => {
    const u = Math.max(0, Math.min(cols - 1, (x - min[0]) / width - 0.5));
    const v = Math.max(0, Math.min(rows - 1, (z - min[1]) / depth - 0.5));
    const i = Math.floor(u), j = Math.floor(v);
    const right = Math.min(cols - 1, i + 1), down = Math.min(rows - 1, j + 1);
    const fx = smoothstep(u - i), fz = smoothstep(v - j);
    const top = share[j * cols + i]! * (1 - fx) + share[j * cols + right]! * fx;
    const bottom = share[down * cols + i]! * (1 - fx) + share[down * cols + right]! * fx;
    return top * (1 - fz) + bottom * fz;
  };
}

/**
 * A selection's settings by world point: `rugged` and `terraced` read their own profile everywhere,
 * `auto` mixes both by the ground's shape.
 */
export function createCharacterSampler(
  profile: GeologyProfile, selection: TerrainGeologySelection, bounds: Bounds, terrain: Pick<BriefTerrain, "height" | "ocean">,
): <T>(pick: (character: GeologyCharacterProfile) => T, blend?: (a: T, b: T, t: number) => T) => (x: number, z: number) => T {
  if (selection.character !== "auto") {
    const own = profile.characters[selection.character];
    return (pick) => {
      const value = pick(own);
      return () => value;
    };
  }
  const terraced = createTerracedField(bounds, terrain);
  const { rugged, terraced: layered } = profile.characters;
  return (pick, blend = blendSettings) => {
    const from = pick(rugged), to = pick(layered);
    return (x, z) => blend(from, to, terraced(x, z));
  };
}
