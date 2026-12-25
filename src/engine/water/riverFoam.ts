import type { RiverWaterRibbonData } from "./riverRibbon.ts";
import type { RiverSurfaceQuery } from "./riverSurface.ts";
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

export interface RiverObstacle {
  x: number; z: number;
  bottom: number; top: number;
  /** Oriented footprint, axis and half extents. */
  c: number; s: number; a: number; b: number; round: boolean;
}

/** Two bytes a texel. Rasterize one waterline footprint and the two shear lines peeling off it. The footprint is
 * fixed in world space; the shader carries bubbles through it. Overlapping wakes use maxima. */
export function stampRiverWake(field: Uint8Array, size: number, step: number, left: number, back: number,
  query: RiverSurfaceQuery, obstacle: RiverObstacle): void {
  const { x, z, a, b, c, s, top, bottom, round } = obstacle;
  const radius = Math.hypot(a, b);
  if (radius < 0.11 || radius > 24 || x < left - radius - 12 || x > left + size * step + radius + 12
    || z < back - radius - 12 || z > back + size * step + radius + 12) return;
  // A log or boulder can stand on a dry bar with one end in the water.
  let hit = query.sampleAt(x, z);
  if (!hit) {
    for (const sign of [-0.8, 0.8]) {
      hit = query.sampleAt(x + sign * a * c, z + sign * a * s) ?? query.sampleAt(x - sign * b * s, z + sign * b * c);
      if (hit) break;
    }
  }
  if (!hit || hit.level < bottom || hit.level > top + 0.045) return;
  const { flowX: fx, flowZ: fz } = hit;
  const strength = saturate((top + 0.045 - hit.level) * 10) * saturate(radius * 3.2);
  // The waterline cuts a smaller section close to the top of a rounded rock.
  const scale = round ? Math.sqrt(saturate((top - hit.level + 0.05) * 2.6 / Math.max(top - bottom, 0.05))) : 1;
  const u = Math.max(0.06, a * scale), v = Math.max(0.06, b * scale);
  const along = Math.abs(c * fx + s * fz), across = Math.abs(c * fz - s * fx);
  const width = round ? Math.hypot(u * across, v * along) : u * across + v * along;
  const run = Math.min(11, 2 + width * 5);
  const draw = (center: number, dir: number, origin: number) => {
    const padding = radius + 0.6 + run * 0.32;
    return [Math.max(0, Math.floor((center - origin - padding + Math.min(0, dir * run)) / step)),
      Math.min(size, Math.ceil((center - origin + padding + Math.max(0, dir * run)) / step))] as const;
  };
  const [x0, x1] = draw(x, fx, left), [z0, z1] = draw(z, fz, back);
  const reach = radius + 0.6, small = Math.min(u, v);
  for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) {
    const dx = left + (i + 0.5) * step - x, dz = back + (j + 0.5) * step - z;
    const downstream = dx * fx + dz * fz, side = Math.abs(dz * fx - dx * fz);
    // Most of the box of a slanting trail is beside it.
    if (downstream < -reach || side > (downstream > 0 ? Math.max(reach, width + 0.6 + downstream * 0.29) : reach)) continue;
    const p = Math.abs(dx * c + dz * s), q = Math.abs(dz * c - dx * s);
    const distance = round ? (Math.sqrt((p / u) ** 2 + (q / v) ** 2) - 1) * small : Math.max(p - u, q - v);
    const bow = saturate(0.5 - downstream / radius);
    const collar = saturate(1 - Math.abs(distance - 0.045) / (0.23 + 0.23 * bow)) * (0.58 + 0.8 * bow);
    const arm = saturate(1 - Math.abs(side - width - downstream * 0.22) / (0.29 + downstream * 0.07));
    const tail = downstream > 0 ? saturate(1 - downstream / run) * saturate(downstream * 4)
      * Math.max(arm, 0.38 * saturate(1 - side / (width + downstream * 0.22))) : 0;
    const index = (j * size + i) * 2;
    field[index] = Math.max(field[index]!, Math.round(255 * saturate(collar * strength)));
    field[index + 1] = Math.max(field[index + 1]!, Math.round(255 * tail * strength));
  }
}
