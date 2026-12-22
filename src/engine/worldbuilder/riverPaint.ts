/**
 * What the ground of a version 2 river bed is made of (Yuzey.8.4b): gravel over the bed and the bars, sand at the
 * waterline and where the water rests, bare earth on a cut bank, turf from a broken edge outwards.
 *
 * One function for the terrain's own 2 m paint, which the distance and the plant rules read, and the 0.5 m paint
 * saved beside the bed's detail.
 */
import type { AssetId } from "../../core/index.ts";
import { RIVER_GRAVEL } from "../terrain/riverGround.ts";
import type { CoverPlantRule } from "./groundCover.ts";
import { gradientNoise } from "./noise.ts";
import type { RiverShapeRow } from "./riverShape.ts";

/** The palette's river gravel. Its sand is the bed layer lakes use, its earth the soil under pads. */
export const RIVER_GRAVEL_LAYER = {
  id: RIVER_GRAVEL, name: "River Gravel", color: "#7e7b75", material: "ast_4d9d8caa4d0c500f982ce8f7422305a3", physicalMaterial: "default",
  // Past the near paint windows the terrain has one sample every 2 m: the layer breaks its own edge there.
  transition: { amount: .85, scale: 2.4, edgeWidth: 0 },
};

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

export interface RiverPaint {
  gravel: number;
  sand: number;
  earth: number;
}

/** Shares of river ground at a point; what is missing from 1 is the land's own paint. `rise` is metres over the water. */
export function riverPaintAt(s: RiverShapeRow, x: number, z: number, across: number, rise: number, seed: number): RiverPaint {
  const right = across >= 0;
  const lip = Math.abs(right ? s.rightLip : s.leftLip), toe = Math.abs(right ? s.rightToe : s.leftToe);
  const out = Math.abs(across), run = lip - toe;
  const noise = (wavelength: number, channel: number): number => 1.4 * gradientNoise(x / wavelength, z / wavelength, seed + channel);

  // Turf ends at the lip of a cut bank and creeps down a gentle one; clumps and bites break the line.
  const gentle = smooth(1.3, 2.6, run);
  const edge = lip - .1 - gentle * .75 * run + (.35 + .5 * gentle) * noise(3.4, 71) + .3 * noise(1.2, 72);
  const river = 1 - smooth(-.2, .2, out - edge);
  if (!river) return { gravel: 0, sand: 0, earth: 0 };

  // Soil shows where the ground climbs out of the bed.
  const earth = smooth(-.35, .35, out - toe + .4 * noise(2.6, 73)) * smooth(.02, .16, rise + .05 * noise(1.7, 74)) * (1 - .35 * gentle);

  const patch = noise(5.2, 75) + .7 * noise(1.9, 76);
  // A broken strip of fines the water has just left, and drifts of it behind the bar's crest.
  const line = (1 - smooth(.03, .13, Math.abs(rise - .02) + .05 * noise(1.5, 77))) * smooth(-.35, -.05, patch);
  const drift = .6 * smooth(.7, 1.05, patch + .35 * smooth(.5, .95, out / toe) - .1) * smooth(0, .06, rise);
  // Fines settle in the pools; the stream keeps the riffles clean.
  const settled = .7 * smooth(.9, 1.6, -rise) * smooth(0, .3, patch);
  const sand = Math.max(line, drift, settled);
  return { gravel: river * (1 - earth) * (1 - sand), sand: river * (1 - earth) * sand, earth: river * earth };
}

/** Shares of the pebble types, commonest first. */
const PEBBLE_SHARES = [.5, .8, 1];
/** Loose stones on the painted gravel, in drifts, near the camera only: beyond it the texture carries the same tone. */
export function riverPebbleRules(types: readonly AssetId[], seed: number): CoverPlantRule[] {
  return types.slice(0, PEBBLE_SHARES.length).map((foliageTypeId, i): CoverPlantRule => ({
    id: `river-pebbles-${i + 1}`, layerId: RIVER_GRAVEL_LAYER.id, foliageTypeId,
    density: 2.6, minWeight: .55, seed: (seed + 8401) >>> 0, edgeScale: .3,
    stand: { from: i ? PEBBLE_SHARES[i - 1]! : 0, to: i === types.length - 1 ? 1 : PEBBLE_SHARES[i]!, patch: 0, reach: 34, far: 0, tint: 0, detail: 1 },
    cluster: { spacing: 6.5, radius: 3.1 },
  }));
}
