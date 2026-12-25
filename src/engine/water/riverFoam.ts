import type { RiverWaterRibbonData } from "./riverRibbon.ts";
import { riverCalmSpeed } from "./riverCalm.ts";

const saturate = (x: number) => Math.max(0, Math.min(1, x));

/** Per vertex: original rapids and speed, impact and its remnant. Keep a separate trail per lane
 * so a bar does not turn the entire width white. A dry lane stops transport. */
export function riverFoamState(ribbon: RiverWaterRibbonData, calm?: Float32Array): Float32Array {
  const { travel, foamMasks, flowSpeedMultipliers: speed, bedDepths: bed, flowDirections: dir, uvs } = ribbon;
  const state = new Float32Array(travel.length * 4);
  let width = 1;
  while (width < travel.length && uvs[2 * width + 1] !== 0) width++;
  for (let i = 0; i < travel.length; i++) {
    state[i * 4] = foamMasks[i]!;
    state[i * 4 + 1] = calm ? riverCalmSpeed(speed[i]!, calm[i]!) : speed[i]!;
    const prev = i - width;
    if (prev < 0 || travel[prev]! >= travel[i]! || ribbon.fall[4 * i] || ribbon.plunge[i]) continue;
    const next = i + width < travel.length && travel[i + width]! > travel[i]! ? i + width : i;
    const side = uvs[i * 2 + 1]! * 2 - 1;
    const bend = dir[2 * prev]! * dir[2 * next + 1]! - dir[2 * prev + 1]! * dir[2 * next]!;
    const outside = saturate(-side * bend * 8);
    const rise = saturate((bed[prev]! - Math.min(bed[i]!, bed[next]!)) * 1.8);
    const squeeze = saturate((speed[i]! - 1.03) * 1.9);
    const shallow = saturate((0.84 - bed[i]!) * 1.55);
    const impact = shallow * Math.max(outside, rise, squeeze * 0.78);
    state[i * 4 + 2] = impact;
    if (bed[i]! <= 0) continue;
    const decay = Math.exp((travel[prev]! - travel[i]!) / 6);
    state[i * 4 + 3] = Math.max(impact, state[prev * 4 + 3]! * decay);
  }
  // Attenuate the drawn trail after transport so the pocket cannot alter a downstream reach.
  if (calm) for (let i = 0; i < travel.length; i++) {
    const j = i * 4, fast = 1 - calm[i]!;
    state[j] = state[j]! * fast;
    state[j + 2] = state[j + 2]! * fast;
    state[j + 3] = state[j + 3]! * fast;
  }
  return state;
}
