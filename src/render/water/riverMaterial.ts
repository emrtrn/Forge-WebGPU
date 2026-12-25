// A river's own part of the inland water (inlandWater.ts): the waves, ripples and foam that ride its current.
//
// Everything is laid out in the current's coordinates: x is how far the water has travelled, in metres of a
// reach that flows at the authored speed (riverTravel), y is metres across. A pattern that moves along x at the
// authored speed then moves at the local speed everywhere, stretches in the narrows and gathers in the pools,
// and never tears between two reaches.

import type { Texture } from "three/webgpu";
import * as TSL from "three/tsl";
import { riverWaveTime, WAVE_CYCLE, type RiverWaveSettings } from "../../engine/water/riverWaves.ts";
import { riverCalmSpeed } from "../../engine/water/riverCalm.ts";
import { RIVER_CALM_LAYER, RIVER_RIPPLE_LAYERS } from "../../engine/water/riverRipples.ts";
import type { InlandWaterLook } from "./inlandWater.ts";
import { createRiverRipples } from "./riverRippleNodes.ts";
import { createRiverWaveNodes } from "./riverWaveNodes.ts";
import type { createRiverCurrentMap } from "./riverCurrentMap.ts";
import { foamAmount, riverFoam } from "./riverFoamNodes.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { attribute, clamp, cos, dFdx, dFdy, float, Fn, length, max, mix, sin, smoothstep, texture, vec2, vec3, vec4 } = TSL;

const Surface = TSL.struct({ slope: "vec2", variance: "float", bend: "vec2" });

export interface RiverMaterialOptions extends InlandWaterLook, RiverWaveSettings {
  /** createRiverRippleTile, shared by every river. */
  readonly ripples: Texture;
  readonly bankFoam: number;
  readonly obstacleFoam: number;
  readonly driftFoam: number;
  readonly currentMotion: number;
  readonly foamPattern: Texture;
  readonly current: ReturnType<typeof createRiverCurrentMap> | null;
  readonly hasFalls: boolean;
  readonly hasCalm?: boolean;
}

export function createRiverNodes(options: RiverMaterialOptions, foamTexture: Texture, worldXZ: ShaderNode) {
  const { flowSpeed, waveHeight } = options;
  const time = TSL.uniform(0);
  const flow: ShaderNode = attribute("waterFlow", "vec4");
  const depth: ShaderNode = attribute("waterDepth", "float");
  // Rapids, speed, local impact, advected impact (riverFoamState).
  const state: ShaderNode = attribute("waterFoam", "vec4");
  const calm: ShaderNode = options.hasCalm ? attribute("waterCalm", "float") : null;
  const at = vec2(flow.x, flow.y);
  /** The same place on the moving water. */
  const carried = (rate = 1) => vec2(flow.x.sub(time.mul(flowSpeed * rate)), flow.y);
  /** A smooth field, about five noise cells a tile: the foam texture's small mips, far cheaper than noise. */
  const field = (p: ShaderNode) => texture(foamTexture, p).level(float(4)).r;
  const waves = createRiverWaveNodes(options, time);
  const { wind } = waves;
  const ripples = createRiverRipples(options.ripples, flowSpeed, options.normalScale, at);
  // Quick water is rough, a slow pool nearly still; over a shallow bed the quick water breaks up.
  const quick = waves.quick(state.y);
  const riffle = smoothstep(0.95, 1.35, state.y).mul(smoothstep(0.35, 0.8, depth).oneMinus());
  const speed = state.y.mul(flowSpeed);
  const lively = smoothstep(0.35, 1.3, speed);
  const river = options.hasFalls ? smoothstep(0, 0.04, max(attribute("waterFall", "vec4").x,
    attribute("waterPlunge", "float"))).oneMinus() : float(1);
  // Current in world X/Z, fresh foam, thin foam: from the map round the camera, further off from the vertices alone.
  const away = vec4(flow.zw.mul(speed), max(state.x.mul(0.8), max(riffle.mul(0.45), state.w.mul(0.45))).mul(lively),
    max(state.x, state.w).mul(lively).mul(0.45));
  const near = options.current?.sample(worldXZ);
  const water: ShaderNode = (near ? mix(away, near.field, near.seen) : away).toVar();
  const footprint = max(length(dFdx(at)), length(dFdy(at)));
  const broken = max(state.z, smoothstep(0.95, 1.9, speed).mul(smoothstep(0.28, 0.95, depth).oneMinus()));
  // A slowly orbiting patch of upwelling water. The core flattens capillary waves;
  // the expanding rim catches bubbles and bends the surrounding reflections.
  const phase = time.mul(2 * Math.PI * 108 / WAVE_CYCLE).add(flow.x.mul(0.42)).add(flow.y.mul(0.74));
  const orbit = vec2(cos(phase), sin(phase));
  const pool = smoothstep(0.65, 1.6, depth).mul(smoothstep(0.65, 1.55, speed).oneMinus());
  const boil = smoothstep(0.55, 0.87, field(at.mul(vec2(0.054, 0.076)).add(orbit.mul(0.03)))).mul(pool);

  const height = waves.height(at, depth, quick);

  /** Slope of waves and ripples in world X/Z, and the slope variance finer than a pixel. */
  const surface: ShaderNode = (Fn as ShaderNode)(() => {
    const local = vec2(0).toVar();
    if (waveHeight > 0) {
      for (const c of waves.components) {
        const seen = smoothstep(c.wavelength / 7, c.wavelength / 2.5, footprint).oneMinus();
        local.addAssign(c.k.mul(cos(c.angle(at)).mul(seen).mul(c.weight)));
      }
      local.mulAssign(waves.swell(at, depth, quick));
    }
    // Broad lazy patches: one drifts with the water, one belongs to the bed. They bend the tiles out of line and
    // leave slick water between ruffled water.
    const drifting = field(carried(0.5).mul(vec2(0.0063, 0.012))).toVar();
    const resting = field(at.mul(vec2(0.0086, 0.0142)).add(vec2(0.37, 0.19))).toVar();
    const p = at.add(vec2(drifting, resting).sub(0.5).mul(1.6)).toVar();
    const pixel = ripples.footprint().toVar();
    const gust = smoothstep(0.3, 0.7, drifting.mul(0.65).add(resting.mul(0.35))).mul(1.1).add(0.45);
    // Fast and shallow water is rough; upwelling water is slick inside and ruffled round its rim.
    const motion = river.mul(options.currentMotion);
    const turbulence = max(broken.mul(lively), water.z.mul(river));
    const rough = mix(0.55, 1.15, quick).add(riffle.mul(0.7)).add(motion.mul(turbulence).mul(0.6))
      .mul(max(0.2, motion.mul(boil).mul(boil.oneMinus().mul(2.4).sub(0.7)).add(1)));
    const strength = rough.mul(gust).mul(0.5 * options.surfaceStrength * wind)
      .mul(smoothstep(0, Math.max(options.shoreBlendDepth, 0.001), depth)).toVar();
    const open = calm ? calm.oneMinus() : float(1);
    // The bed holds its waves only under running water, most where it is shallow.
    const held = smoothstep(0.2, 0.6, speed).mul(mix(1.4, 0.7, smoothstep(0.3, 1.2, depth)));
    const fine = vec2(0).toVar(), broad = vec2(0).toVar(), lost = float(0).toVar();
    const lay = (layer: typeof RIVER_CALM_LAYER, share: ShaderNode) => {
      const ripple = ripples.sample(layer, p, pixel), gain = strength.mul(share).toVar();
      fine.addAssign(ripple.slope.mul(gain));
      lost.addAssign(ripple.lost.mul(gain.mul(gain)));
    };
    RIVER_RIPPLE_LAYERS.forEach((layer, i) => {
      lay(layer, i ? open : open.mul(held));
      if (i === 1) broad.assign(fine);
    });
    if (calm) lay(RIVER_CALM_LAYER, calm.mul(0.9));
    // Travel runs slower than the bank where the water is fast: a wave drawn out along it is flatter there.
    const stretch = clamp(state.y.div(calm ? calm.mul(1 - riverCalmSpeed(1, 1)).oneMinus() : 1), 0.5, 1.8);
    const turned = (total: ShaderNode) => flow.zw.mul(total.x.div(stretch)).add(vec2(flow.w.negate(), flow.z).mul(total.y));
    return Surface(turned(local.add(fine).toVar()), lost, turned(local.add(broad).toVar()));
  })().toVar();

  /** The white on the water; `edge` is the depth to what is seen below it: the bed or a rock. */
  const foam = (edge: ShaderNode): ShaderNode => {
    // The map knows the water round what stands in it to a step of its grid; the pixel knows where that thing is.
    const rock = smoothstep(0.03, 0.2, edge).oneMinus().mul(smoothstep(0.12, 0.4, depth.sub(edge))).mul(0.6 * options.obstacleFoam);
    const bank = smoothstep(0.02, 0.09, edge.sub(orbit.y.mul(0.02))).oneMinus().mul(0.35 * options.bankFoam);
    // Foam comes in drifts with clearer water between them.
    const drift = mix(0.45, 1.15, smoothstep(0.32, 0.66, field(carried(0.85).mul(vec2(0.043, 0.071)).add(vec2(0.1, 0.3)))));
    const fresh = max(water.z, max(rock, bank).mul(lively)).mul(drift);
    const amount = foamAmount(fresh, water.w.mul(0.62 * options.driftFoam).mul(drift)).mul(smoothstep(0.004, 0.03, edge)).mul(river);
    // Even a fast authored river must lose its foam in a calm pocket.
    return riverFoam(options.foamPattern, worldXZ, water.xy, calm ? amount.mul(calm.oneMinus()) : amount,
      field(worldXZ.mul(vec2(0.031, 0.027))), time);
  };
  return { position: vec3(0, height, 0), foam,
    slope: surface.get("slope"), variance: surface.get("variance"),
    /** What bends the view of the bed: the fine ripples would scratch it. */
    bend: surface.get("bend"),
    update(seconds: number) { time.value = riverWaveTime(seconds); ripples.update(seconds); } };
}
