import * as TSL from "three/tsl";
import type { OceanWaves } from "../../engine/water/oceanSpectrum.ts";
import { OCEAN_SHORE_CYCLES, OCEAN_SHORE_OMEGA } from "../../engine/water/shoreSwash.ts";
import { hash12Node } from "../materials/waterRipples.ts";

const { clamp, cos, dot, exp, float, floor, fract, length, max, min, mix, sin, smoothstep, sqrt, vec2, vec3 } = TSL;
const TAU = 2 * Math.PI;
const PERIOD = TAU / OCEAN_SHORE_OMEGA;
// Mixed TSL scalar/vector methods do not retain the result's exact type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

function smoothSlope(low: ShaderNode, high: ShaderNode, x: ShaderNode) {
  const span = high.sub(low);
  const t = clamp(x.sub(low).div(span), 0, 1).toVar();
  return t.mul(t.oneMinus()).mul(6).div(span);
}

/** Share wave strength and group ordering between breakers and the swash. */
export function oceanWaveGroups(waves: Pick<OceanWaves, "windSpeed" | "swellStrength" | "seed">) {
  const seedPhase = (waves.seed % 997) / 997 * TAU;
  const seedGroup = ((waves.seed >>> 10) % 997) + seedPhase;
  const strength = Math.min(1.3, 0.12 + waves.windSpeed * 0.035 + waves.swellStrength * 0.48);
  return {
    seedPhase, strength,
    group(index: ShaderNode) {
      const wrapped = index.sub(floor(index.div(OCEAN_SHORE_CYCLES)).mul(OCEAN_SHORE_CYCLES));
      return mix(0.78, 1.15, hash12Node(vec2(wrapped, seedGroup)));
    },
  };
}

export function createOceanSurf(waves: OceanWaves) {
  const radians = waves.swellDirection * Math.PI / 180;
  const incoming = vec2(Math.cos(radians), Math.sin(radians));
  const { seedPhase, strength, group: waveGroup } = oceanWaveGroups(waves);
  const bearingAt = (xz: ShaderNode) => dot(xz, incoming).mul(0.19).add(seedPhase);
  const refractionAt = (depth: ShaderNode) => smoothstep(0.12, 2.5, depth);
  // The bounded offshore phase lead gives way to the coastal travel-time contours.
  const turnsAt = (travel: ShaderNode, clock: ShaderNode, bearing: ShaderNode, refraction: ShaderNode) =>
    travel.add(clock).mul(OCEAN_SHORE_OMEGA).add(sin(bearing).mul(refraction).mul(0.9)).div(TAU);
  const breaker = (index: ShaderNode, depth: ShaderNode, bedSlope: ShaderNode) => {
    // Match the shore clock even for the previous wave at the start of its cycle.
    const group = waveGroup(index);
    const incident = group.mul(strength).mul(mix(1, 0.58, smoothstep(0.65, 4.5, depth))).toVar();
    const slope = clamp(length(bedSlope), 0, 0.6);
    const breakerDepth = incident.mul(mix(1.65, 1.1, smoothstep(0.025, 0.3, slope))).toVar();
    const broken = smoothstep(breakerDepth.mul(0.38), breakerDepth, depth).oneMinus().toVar();
    const peak = mix(0.25, 0.18, broken).add(group.sub(0.965).mul(0.12));
    return { incident, breakerDepth, broken, peak };
  };
  const geometry = TSL.Fn(([xz, depth, bedSlope, timing, clock, gridStep]: ShaderNode[]) => {
    const travel = timing.x;
    const refraction = refractionAt(depth).toVar();
    const bearing = bearingAt(xz).toVar();
    const turns = turnsAt(travel, clock, bearing, refraction).toVar();
    const cycle = fract(turns).toVar();
    const { incident, breakerDepth, broken, peak } = breaker(floor(turns), depth, bedSlope);
    const tail = mix(0.62, 0.77, broken);
    const crest = smoothstep(0, peak, cycle).sub(smoothstep(peak, tail, cycle));
    const trough = smoothstep(0.58, 0.79, cycle).sub(smoothstep(0.79, 1, cycle)).mul(0.28);
    // Dissipate once depth limits the crest, then blend to the untouched FFT offshore.
    const height = min(incident, depth.div(max(breakerDepth, 1e-3)).mul(incident)).mul(mix(1, 0.62, broken));
    const wavelength = sqrt(max(depth, 0.2).mul(9.81)).mul(PERIOD);
    const resolved = smoothstep(0.19, 0.48, gridStep.div(wavelength)).oneMinus();
    const gain = height.mul(resolved).mul(smoothstep(2, 6, depth).oneMinus())
      .mul(smoothstep(18, 24, travel).oneMinus()).toVar();
    // Interpolate the profile's tangent across the mesh instead of exposing each
    // triangle's constant slope in the reflection of the low sun.
    const profileSlope = smoothSlope(float(0), peak, cycle).sub(smoothSlope(peak, tail, cycle))
      .sub(smoothSlope(float(0.58), float(0.79), cycle).sub(smoothSlope(float(0.79), float(1), cycle)).mul(0.28));
    const phaseSlope = timing.yz.mul(OCEAN_SHORE_OMEGA)
      .add(incoming.mul(cos(bearing).mul(refraction).mul(0.171)))
      .sub(bedSlope.mul(sin(bearing).mul(smoothSlope(float(0.12), float(2.5), depth)).mul(0.9)));
    return vec3(crest.sub(trough).mul(gain), phaseSlope.mul(profileSlope.mul(gain).div(TAU)));
  });
  // Crest whitecap, attached wash, and last pass's residue. Evaluate the previous
  // group's own break depth and arrival so a weak wave cannot erase a stronger one.
  const foam = TSL.Fn(([xz, depth, bedSlope, travel, clock, fadeSeconds]: ShaderNode[]) => {
    const turns = turnsAt(travel, clock, bearingAt(xz), refractionAt(depth)).toVar();
    const index = floor(turns).toVar();
    const cycle = fract(turns).toVar();
    const current = breaker(index, depth, bedSlope);
    const previous = breaker(index.sub(1), depth, bedSlope);
    const age = cycle.sub(current.peak).mul(PERIOD).toVar();
    const previousAge = cycle.add(1).sub(previous.peak).mul(PERIOD);
    const ratio = depth.div(max(current.breakerDepth, 0.001)).toVar();
    const whitecap = exp(age.div(0.20).pow2().negate())
      .mul(smoothstep(0.27, 0.65, ratio)).mul(smoothstep(0.91, 1.35, ratio).oneMinus());
    const wash = smoothstep(-0.06, 0.23, age).mul(exp(max(age, 0).mul(-1.65)))
      .mul(smoothstep(0.79, 1.27, ratio).oneMinus());
    const residue = (seconds: ShaderNode, atBreak: ShaderNode) => smoothstep(0.43, 0.9, seconds)
      .mul(exp(max(seconds, 0).div(fadeSeconds).negate()))
      .mul(smoothstep(PERIOD, PERIOD * 1.24, seconds).oneMinus())
      .mul(smoothstep(0.58, 1.05, depth.div(max(atBreak, 0.001))).oneMinus());
    const left = max(residue(age, current.breakerDepth), residue(previousAge, previous.breakerDepth));
    return vec3(whitecap, wash, left).mul(smoothstep(18, 24, travel).oneMinus());
  });
  return { geometry, foam };
}
