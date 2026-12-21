// A river's own part of the inland water (inlandWater.ts): the waves, ripples and foam that ride its current.
//
// Everything is laid out in the current's coordinates: x is how far the water has travelled, in metres of a
// reach that flows at the authored speed (riverTravel), y is metres across. A pattern that moves along x at the
// authored speed then moves at the local speed everywhere, stretches in the narrows and gathers in the pools,
// and never tears between two reaches.

import type { Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { waterMicroSlope, waterNoise, type InlandWaterLook } from "./inlandWater.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { attribute, clamp, cos, dFdx, dFdy, dot, exp, float, Fn, length, max, min, mix, sin, smoothstep, texture, vec2, vec3 } = TSL;

export interface RiverMaterialOptions extends InlandWaterLook {
  readonly flowSpeed: number;
  readonly waveHeight: number;
}

/** Wavelength in metres, degrees from the current, weight, and speed over the water in m/s: some run upstream. */
const WAVES = [[4.6, 31, 0.36, 0.5], [3.7, -43, 0.28, -0.4], [6.9, -14, 0.24, 0.3], [5.3, 74, 0.12, 0.6]] as const;
/** The waves' common cycle, seconds: long beside every period, so rounding to it does not show. */
const WAVE_CYCLE = 600;

export function createRiverNodes(options: RiverMaterialOptions, time: ShaderNode) {
  const { flowSpeed, waveHeight } = options;
  const flow: ShaderNode = attribute("waterFlow", "vec4");
  const depth: ShaderNode = attribute("waterDepth", "float");
  // x the whitewater of the rapids upstream, y the local speed over the authored one.
  const state: ShaderNode = attribute("waterFoam", "vec2");
  const at = vec2(flow.x, flow.y);
  /** The same place on the moving water. */
  const carried = vec2(flow.x.sub(time.mul(flowSpeed)), flow.y);
  const wind = Math.min(1.4, Math.max(0.35, Math.sqrt(flowSpeed / 1.2)));
  // Quick water is rough, a slow pool nearly still; over a shallow bed the quick water breaks up.
  const quick = smoothstep(0.55, 1.5, state.y);
  const riffle = smoothstep(0.95, 1.35, state.y).mul(smoothstep(0.35, 0.8, depth).oneMinus());

  const components = WAVES.map(([wavelength, angle, weight, own]) => {
    const k = 2 * Math.PI / wavelength, a = angle * Math.PI / 180;
    const kx = Math.cos(a) * k, omega = kx * flowSpeed + k * own;
    const step = 2 * Math.PI / WAVE_CYCLE;
    return { k: vec2(kx, Math.sin(a) * k), wavelength, weight, omega: Math.round(omega / step) * step };
  });
  const swell = () => min(waveHeight * wind, depth.mul(0.25)).mul(smoothstep(0, 0.5, depth))
    .mul(mix(0.45, 1.3, quick)).mul(mix(0.5, 1.4, waterNoise(at.mul(0.09).sub(vec2(time.mul(flowSpeed * 0.06), 0)))));

  /** Metres the surface stands over its mean, in the vertex stage. */
  const height: ShaderNode = waveHeight > 0 ? Fn(() => {
    const sum = float(0).toVar();
    for (const [i, c] of components.entries()) sum.addAssign(sin(dot(at, c.k).sub(time.mul(c.omega)).add(i * 1.9)).mul(c.weight));
    return sum.mul(swell());
  })() : float(0);

  /** Slope of waves and ripples in world X/Z. */
  const slope: ShaderNode = Fn(() => {
    const local = vec2(0).toVar();
    if (waveHeight > 0) {
      const footprint = max(length(dFdx(at)), length(dFdy(at))).toVar();
      for (const [i, c] of components.entries()) {
        const seen = smoothstep(c.wavelength / 7, c.wavelength / 2.5, footprint).oneMinus();
        local.addAssign(c.k.mul(cos(dot(at, c.k).sub(time.mul(c.omega)).add(i * 1.9)).mul(seen).mul(c.weight)));
      }
      local.mulAssign(swell());
    }
    const patches = () => smoothstep(0.25, 0.75, waterNoise(carried.mul(vec2(0.045, 0.13))).mul(0.6)
      .add(waterNoise(at.mul(vec2(0.11, 0.23)).sub(vec2(time.mul(flowSpeed * 0.05), 3.7))).mul(0.4)));
    const fine = waterMicroSlope(carried, time, options, () => mix(0.35, 1.2, patches()).mul(mix(0.4, 1.15, quick)).add(riffle.mul(0.9)).mul(wind));
    const total = local.add(fine.mul(smoothstep(0, Math.max(options.shoreBlendDepth, 0.001), depth))).toVar();
    return flow.zw.mul(total.x).add(vec2(flow.w.negate(), flow.z).mul(total.y));
  })();

  /** The white on the water; `edge` is the depth to what is seen below it: the bed or a rock. */
  const foam = (foamTexture: Texture, edge: ShaderNode): ShaderNode => Fn(() => {
    // Two layers of streaks at slightly different speeds, so the foam opens and closes as it goes.
    const slower = vec2(flow.x.sub(time.mul(flowSpeed * 0.82)), flow.y);
    const grain = mix(texture(foamTexture, carried.mul(vec2(0.23, 0.83))).r,
      texture(foamTexture, slower.mul(vec2(0.71, 2.3)).add(vec2(0.37, 0.61))).r, 0.5).toVar();
    // Foam gathers in drifts with clear water between them.
    const drift = smoothstep(0.4, 0.72, waterNoise(slower.mul(vec2(0.16, 0.34)).add(vec2(9.1, 2.3)))).toVar();
    const lively = smoothstep(0.35, 1.3, state.y.mul(flowSpeed));
    // A rock under the surface or through it: far shallower than the bed around it.
    const rock = smoothstep(0.03, 0.26, edge).oneMinus().mul(smoothstep(0.12, 0.4, depth.sub(edge))).mul(lively);
    const white = clamp(state.x.mul(mix(0.45, 1, drift)).add(riffle.mul(drift).mul(0.42)).add(rock.mul(0.75)), 0, 1).toVar();
    const streaks = smoothstep(mix(0.98, 0.3, white), mix(1.15, 0.62, white), grain).mul(smoothstep(0.02, 0.1, edge.add(rock.mul(0.1))));
    const lip = exp(edge.sub(0.035).div(0.022).pow2().negate()).mul(smoothstep(0.45, 0.85, grain)).mul(lively).mul(0.35);
    return streaks.mul(mix(0.4, 1, white)).add(lip);
  })();
  return { position: vec3(0, height, 0), slope, foam };
}
