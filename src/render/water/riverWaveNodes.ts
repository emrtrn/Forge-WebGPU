import * as TSL from "three/tsl";
import { riverWaveComponents, riverWaveWind, type RiverWaveSettings } from "../../engine/water/riverWaves.ts";
import { waterNoise } from "./inlandWater.ts";

// Mixed TSL expressions do not retain the exact scalar/vector overloads.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ShaderNode = any;
const { dot, float, Fn, min, mix, sin, smoothstep, vec2 } = TSL;
const MAX_NOISE_GAIN = 1.4;

/** Water and floating plants sample the same wave at (travel, lateral metres). */
export function createRiverWaveNodes(settings: RiverWaveSettings, time: ShaderNode) {
  const { flowSpeed, waveHeight } = settings;
  const wind = riverWaveWind(flowSpeed);
  const components = riverWaveComponents(flowSpeed).map(c => {
    const k = vec2(...c.k);
    return { ...c, k, angle: (at: ShaderNode) => dot(at, k).sub(time.mul(c.omega)).add(c.phase) };
  });
  const quick = (speed: ShaderNode) => smoothstep(0.55, 1.5, speed);
  const amplitude = (depth: ShaderNode, quick: ShaderNode) => min(waveHeight * wind, depth.mul(0.25))
    .mul(smoothstep(0, 0.5, depth)).mul(mix(0.45, 1.3, quick));
  const swell = (at: ShaderNode, depth: ShaderNode, quick: ShaderNode) => amplitude(depth, quick)
    .mul(mix(0.5, MAX_NOISE_GAIN, waterNoise(at.mul(0.09).sub(vec2(time.mul(flowSpeed * 0.06), 0)))));
  // The weights sum to one, so peak noise bounds the whole wave.
  const crest = (depth: ShaderNode, quick: ShaderNode) => amplitude(depth, quick).mul(MAX_NOISE_GAIN);

  /** Metres the surface stands over its mean, in the vertex stage. */
  const height = (at: ShaderNode, depth: ShaderNode, quick: ShaderNode): ShaderNode => waveHeight > 0 ? Fn(() => {
    const sum = float(0).toVar();
    for (const c of components) sum.addAssign(sin(c.angle(at)).mul(c.weight));
    return sum.mul(swell(at, depth, quick));
  })() : float(0);

  return { components, wind, quick, swell, crest, height };
}
