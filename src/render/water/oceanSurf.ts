import * as TSL from "three/tsl";
import type { OceanWaves } from "../../engine/water/oceanSpectrum.ts";
import { OCEAN_SHORE_OMEGA } from "../../engine/water/shoreSwash.ts";
import { hash12Node } from "../materials/waterRipples.ts";

const { clamp, cos, dot, float, floor, fract, length, max, min, mix, sin, smoothstep, sqrt, vec2, vec3 } = TSL;
const TAU = 2 * Math.PI;
// Mixed TSL scalar/vector methods do not retain the result's exact type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;

function smoothSlope(low: ShaderNode, high: ShaderNode, x: ShaderNode) {
  const span = high.sub(low);
  const t = clamp(x.sub(low).div(span), 0, 1).toVar();
  return t.mul(t.oneMinus()).mul(6).div(span);
}

export function createOceanSurf(waves: OceanWaves) {
  const radians = waves.swellDirection * Math.PI / 180;
  const incoming = vec2(Math.cos(radians), Math.sin(radians));
  const seedPhase = (waves.seed % 997) / 997 * TAU;
  const seedGroup = ((waves.seed >>> 10) % 997) + seedPhase;
  const strength = Math.min(1.3, 0.12 + waves.windSpeed * 0.035 + waves.swellStrength * 0.48);

  return TSL.Fn(([xz, depth, bedSlope, timing, clock, gridStep]: ShaderNode[]) => {
    const travel = timing.x;
    // Offshore waves carry the authored direction. This bounded phase lead turns into
    // the coastal travel-time contours as the wave shoals and rejoins the swash clock.
    const refraction = smoothstep(0.12, 2.5, depth);
    const bearing = dot(xz, incoming).mul(0.19).add(seedPhase).toVar();
    const lead = sin(bearing).mul(refraction).mul(0.9);
    const turns = travel.add(clock).mul(OCEAN_SHORE_OMEGA).add(lead).div(TAU).toVar();
    const cycle = fract(turns).toVar();
    // The cycle counter repeats with the Ocean shore clock. The profile and its
    // derivative vanish at both ends, so the height can change between waves.
    const index = floor(turns).mod(1000);
    const group = mix(0.78, 1.15, hash12Node(vec2(index, seedGroup)));
    const incident = group.mul(strength).mul(mix(1, 0.58, smoothstep(0.65, 4.5, depth))).toVar();
    const slope = clamp(length(bedSlope), 0, 0.6);
    const breakerDepth = incident.mul(mix(1.65, 1.1, smoothstep(0.025, 0.3, slope))).toVar();
    const broken = smoothstep(breakerDepth.mul(0.38), breakerDepth, depth).oneMinus().toVar();
    const peak = mix(0.25, 0.18, broken).add(group.sub(0.965).mul(0.12));
    const tail = mix(0.62, 0.77, broken);
    const crest = smoothstep(0, peak, cycle).sub(smoothstep(peak, tail, cycle));
    const trough = smoothstep(0.58, 0.79, cycle).sub(smoothstep(0.79, 1, cycle)).mul(0.28);
    // Dissipate once depth limits the crest, then blend to the untouched FFT offshore.
    const height = min(incident, depth.div(max(breakerDepth, 1e-3)).mul(incident)).mul(mix(1, 0.62, broken));
    const wavelength = sqrt(max(depth, 0.2).mul(9.81)).mul(TAU / OCEAN_SHORE_OMEGA);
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
}
