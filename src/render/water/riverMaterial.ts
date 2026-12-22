// A river's own part of the inland water (inlandWater.ts): the waves, ripples and foam that ride its current.
//
// Everything is laid out in the current's coordinates: x is how far the water has travelled, in metres of a
// reach that flows at the authored speed (riverTravel), y is metres across. A pattern that moves along x at the
// authored speed then moves at the local speed everywhere, stretches in the narrows and gathers in the pools,
// and never tears between two reaches.

import type { Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { waterMicroSlope, waterNoise, type InlandWaterLook } from "./inlandWater.ts";
import type { createRiverWakes } from "./riverWakes.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { attribute, clamp, cos, dFdx, dFdy, dot, exp, float, Fn, length, max, min, mix, sin, smoothstep, texture, vec2, vec3 } = TSL;

export interface RiverMaterialOptions extends InlandWaterLook {
  readonly flowSpeed: number;
  readonly waveHeight: number;
  readonly bankFoam: number;
  readonly obstacleFoam: number;
  readonly driftFoam: number;
  readonly currentMotion: number;
  readonly wakes: ReturnType<typeof createRiverWakes> | null;
  readonly hasFalls: boolean;
}

/** Wavelength in metres, degrees from the current, weight, and speed over the water in m/s: some run upstream. */
const WAVES = [[4.6, 31, 0.36, 0.5], [3.7, -43, 0.28, -0.4], [6.9, -14, 0.24, 0.3], [5.3, 74, 0.12, 0.6]] as const;
/** The waves' common cycle, seconds: long beside every period, so rounding to it does not show. The clock wraps
 * at ten of them: only the carried noise steps there, once in 100 minutes. */
const WAVE_CYCLE = 600;

export function createRiverNodes(options: RiverMaterialOptions, foamTexture: Texture, worldXZ: ShaderNode) {
  const { flowSpeed, waveHeight } = options;
  const legacy = !options.bankFoam && !options.obstacleFoam && !options.driftFoam && !options.currentMotion;
  const time = TSL.uniform(0);
  const flow: ShaderNode = attribute("waterFlow", "vec4");
  const depth: ShaderNode = attribute("waterDepth", "float");
  // Rapids, speed, local impact, advected impact (riverFoamState).
  const state: ShaderNode = attribute("waterFoam", "vec4");
  const at = vec2(flow.x, flow.y);
  /** The same place on the moving water. */
  const carried = (rate = 1) => vec2(flow.x.sub(time.mul(flowSpeed * rate)), flow.y);
  /** A smooth field, about five noise cells a tile: the foam texture's small mips, far cheaper than noise. */
  const field = (p: ShaderNode) => texture(foamTexture, p).level(float(4)).r;
  const wind = Math.min(1.4, Math.max(0.35, Math.sqrt(flowSpeed / 1.2)));
  // Quick water is rough, a slow pool nearly still; over a shallow bed the quick water breaks up.
  const quick = smoothstep(0.55, 1.5, state.y);
  const riffle = smoothstep(0.95, 1.35, state.y).mul(smoothstep(0.35, 0.8, depth).oneMinus());
  const speed = state.y.mul(flowSpeed);
  const lively = smoothstep(0.35, 1.3, speed);
  const river = options.hasFalls ? smoothstep(0, 0.04, max(attribute("waterFall", "vec4").x,
    attribute("waterPlunge", "float"))).oneMinus() : float(1);
  const wake: ShaderNode = options.wakes ? options.wakes.sample(worldXZ).mul(lively).mul(river) : vec2(0);
  const footprint = max(length(dFdx(at)), length(dFdy(at)));
  const resolved = smoothstep(0.12, 0.55, footprint).oneMinus();
  const broken = max(state.z, smoothstep(0.95, 1.9, speed).mul(smoothstep(0.28, 0.95, depth).oneMinus()));
  // A slowly orbiting patch of upwelling water. The core flattens capillary waves;
  // the expanding rim catches bubbles and bends the surrounding reflections.
  const phase = time.mul(2 * Math.PI * 108 / WAVE_CYCLE).add(flow.x.mul(0.42)).add(flow.y.mul(0.74));
  const orbit = vec2(cos(phase), sin(phase));
  const pool = smoothstep(0.65, 1.6, depth).mul(smoothstep(0.65, 1.55, speed).oneMinus());
  const boil = smoothstep(0.55, 0.87, field(at.mul(vec2(0.054, 0.076)).add(orbit.mul(0.03)))).mul(pool);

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
      for (const [i, c] of components.entries()) {
        const seen = smoothstep(c.wavelength / 7, c.wavelength / 2.5, footprint).oneMinus();
        local.addAssign(c.k.mul(cos(dot(at, c.k).sub(time.mul(c.omega)).add(i * 1.9)).mul(seen).mul(c.weight)));
      }
      local.mulAssign(swell());
    }
    const patches = () => smoothstep(0.25, 0.75, waterNoise(carried().mul(vec2(0.045, 0.13))).mul(0.6)
      .add(waterNoise(at.mul(vec2(0.11, 0.23)).sub(vec2(time.mul(flowSpeed * 0.05), 3.7))).mul(0.4)));
    const fine = waterMicroSlope(carried(), time, options, () => mix(0.35, 1.2, patches()).mul(mix(0.4, 1.15, quick)).add(riffle.mul(0.9)).mul(wind)).toVar();
    if (options.currentMotion > 0) {
      const motion = river.mul(options.currentMotion).mul(smoothstep(0, 0.14, depth)).mul(options.surfaceStrength * 0.5);
      const turbulence = max(broken.mul(lively), wake.x.add(wake.y));
      const capillary = smoothstep(0.035, 0.19, footprint).oneMinus();
      const cross = sin(flow.y.mul(3.2).add(phase)).mul(1.7);
      const crest = sin(flow.x.mul(7.2).add(cross).add(orbit.x.mul(0.55)));
      const chop = sin(carried().x.mul(15.4).add(cross).add(flow.y.mul(4.1)));
      const tilt = vec2(crest, cross.mul(0.24)).mul(turbulence).mul(0.085).mul(resolved)
        .add(vec2(chop, chop.mul(orbit.y).mul(0.48)).mul(capillary).mul(lively.mul(0.018).add(0.008)))
        .add(orbit.mul(boil).mul(boil.oneMinus()).mul(0.09));
      fine.mulAssign(max(0.15, motion.mul(turbulence.mul(0.85).sub(boil.mul(0.82))).add(1)));
      local.addAssign(tilt.mul(motion));
    }
    const total = local.add(fine.mul(smoothstep(0, Math.max(options.shoreBlendDepth, 0.001), depth))).toVar();
    return flow.zw.mul(total.x).add(vec2(flow.w.negate(), flow.z).mul(total.y));
  })();

  /** The white on the water; `edge` is the depth to what is seen below it: the bed or a rock. */
  const foam = (edge: ShaderNode): ShaderNode => Fn(() => {
    // Two layers of streaks at slightly different speeds, so the foam opens and closes as it goes.
    // The streaks bend round slow eddies, and the layers cross at an angle: seen from a hill, straight rows of one
    // small tile would show across the whole river.
    const bend: ShaderNode = legacy ? float(0) : field(at.mul(vec2(0.017, 0.042))).sub(0.5).mul(3.4).toVar();
    const lane = (p: ShaderNode, along: number, across: number, slant: number) => {
      const q = p.add(vec2(bend.mul(0.7), bend));
      return vec2(q.x.mul(along).add(q.y.mul(slant)), q.y.mul(across).sub(q.x.mul(slant * 0.5)));
    };
    const flecks = legacy ? vec3(texture(foamTexture, carried().mul(vec2(0.23, 0.83))).r,
      texture(foamTexture, carried(0.82).mul(vec2(0.71, 2.3)).add(vec2(0.37, 0.61))).r,
      waterNoise(carried(0.82).mul(vec2(0.16, 0.34)).add(vec2(9.1, 2.3))))
      : vec3(texture(foamTexture, lane(carried(), 0.097, 0.23, 0.031)).r,
        texture(foamTexture, lane(carried(0.82), 0.31, 0.67, -0.083).add(vec2(0.37, 0.61))).r,
        field(carried(0.82).add(vec2(0, bend)).mul(vec2(0.026, 0.058)).add(vec2(0.1, 0.3))));
    const grain = mix(flecks.x, flecks.y, 0.5).toVar();
    // Foam gathers in drifts with clear water between them.
    const drift = smoothstep(0.4, 0.72, flecks.z).toVar();
    // A rock under the surface or through it: far shallower than the bed around it.
    const rock = smoothstep(0.03, 0.26, edge).oneMinus().mul(smoothstep(0.12, 0.4, depth.sub(edge))).mul(lively);
    const white = clamp(state.x.mul(mix(0.45, 1, drift)).add(riffle.mul(drift).mul(0.42)).add(rock.mul(0.75)), 0, 1).toVar();
    const streaks = smoothstep(mix(0.98, 0.3, white), mix(1.15, 0.62, white), grain).mul(smoothstep(0.02, 0.1, edge.add(rock.mul(0.1))));
    const lip = exp(edge.sub(0.035).div(0.022).pow2().negate()).mul(smoothstep(0.45, 0.85, grain)).mul(lively).mul(0.35);
    const original = streaks.mul(mix(0.4, 1, white)).add(lip);
    if (legacy) return original;
    const wet = smoothstep(0.008, 0.065, edge);
    const bubbles = smoothstep(0.36, 0.72, grain.add(drift.mul(0.14)).sub(0.07));
    const wash = edge.sub(orbit.y.mul(0.022)).sub(grain.mul(0.045));
    const line = smoothstep(0.04, state.z.mul(0.13).add(0.145), wash).oneMinus();
    const bank = line.mul(smoothstep(0.39, 0.69, flecks.x.mul(0.68).add(flecks.z.mul(0.32))))
      .mul(state.z.mul(0.85).add(0.72)).mul(options.bankFoam);
    const contact = max(wake.x.mul(1.85), rock.mul(1.1)).add(wake.y.mul(1.32))
      .mul(mix(0.25, 1.15, bubbles)).mul(options.obstacleFoam);
    // Narrow, intermittent ropes in open water, strongest in the accelerating thread.
    const thread = smoothstep(0.73, 0.93, flecks.z).mul(smoothstep(0.88, 1.8, speed)).mul(0.47);
    const source = max(broken.mul(0.95), state.w.mul(0.75)).mul(mix(0.08, 1, drift)).add(thread);
    // Where little foam is made only the thickest of it stays together.
    const strands = smoothstep(mix(0.62, 0.42, source), mix(0.86, 0.74, source), flecks.x.mul(0.55).add(flecks.y.mul(0.45)));
    const trapped = smoothstep(0.52, 0.82, grain).mul(boil).mul(boil.oneMinus()).mul(0.9);
    const transported = source.mul(strands).mul(lively).add(trapped).mul(options.driftFoam);
    // Close up the white is a net of bubbles with the water showing through, not a sheet.
    const lace = mix(0.5, 1.12, smoothstep(0.3, 0.66, texture(foamTexture, lane(carried(0.94), 0.83, 1.31, 0.27)).r));
    return original.add(bank.mul(lively).add(contact).add(transported).mul(lace).mul(wet).mul(river).mul(resolved));
  })();
  return { position: vec3(0, height, 0), slope, foam,
    update(seconds: number) { time.value = seconds % (10 * WAVE_CYCLE); } };
}
