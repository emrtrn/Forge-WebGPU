// Where a river's water ends on its bank. A steep bank passes through the last centimetres of depth within a hand's
// width, and the bed is smooth: the water, and the foam on it, would stop at a ruled line. Both the bays along the line
// and its fade are therefore measured along the ground, in metres.
import * as TSL from "three/tsl";
import { waterNoise } from "./inlandWater.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { abs, clamp, dFdx, dFdy, Fn, length, mix, select, smoothstep, vec2 } = TSL;

/** How far the water draws back from its level line, metres along the ground, and the most it may bare in depth. */
const BAY = 0.45, BAY_DEPTH = 0.13;
/** Metres along the ground over which the water clears, and its limits in depth. */
const FADE = 0.4, FADE_DEPTH = [0.065, 0.18] as const;

/**
 * x the depth below the bent line (0 at it), y the depth at which the water is whole. `depth` is the water over the bed,
 * `seen` over what shows through it, `edge` the lesser. Where they part it is no bank that shows: a stone or a stem in
 * the water, or deep water behind the brow of a bar. There the line stays sharp.
 */
export const riverBankEdge = (xz: ShaderNode, depth: ShaderNode, edge: ShaderNode, seen: ShaderNode): ShaderNode => (Fn as ShaderNode)(() => {
  // The depth's slope over the ground, from the pixel's own neighbours.
  const px: ShaderNode = dFdx(xz).toVar(), py: ShaderNode = dFdy(xz).toVar();
  const across: ShaderNode = dFdx(depth).toVar(), down: ShaderNode = dFdy(depth).toVar();
  const area = px.x.mul(py.y).sub(px.y.mul(py.x)).toVar();
  const flat = abs(area).lessThan(1e-9);
  const slope = clamp(length(vec2(across.mul(py.y).sub(down.mul(px.y)), down.mul(px.x).sub(across.mul(py.x))))
    .div(select(flat, 1, abs(area))), 0, 1);
  const steep = select(flat, 0, slope).toVar();
  const bay = smoothstep(0.2, 0.8, mix(waterNoise(xz.mul(0.7).add(17.3)), waterNoise(xz.mul(2.6).add(vec2(5.1, 41.7))), 0.45));
  const bank = smoothstep(0.01, 0.03, depth.sub(edge)).oneMinus().mul(smoothstep(0.1, 0.3, seen.sub(depth)).oneMinus()).toVar();
  return vec2(edge.sub(bay.mul(steep.mul(BAY).min(BAY_DEPTH)).mul(bank)),
    mix(FADE_DEPTH[0], clamp(steep.mul(FADE), ...FADE_DEPTH), bank));
})().toVar();
