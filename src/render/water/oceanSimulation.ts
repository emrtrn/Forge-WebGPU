import { HalfFloatType, LinearFilter, RepeatWrapping, StorageBufferAttribute, StorageTexture, type Node, type WebGPURenderer } from "three/webgpu";
import { Fn, cos, exp, float, floor, instanceIndex, max, sin, sqrt, storage, textureStore, uint, uniform, uvec2, vec2, vec4 } from "three/tsl";
import { OCEAN_PERIOD, oceanCascades, oceanInitialSpectrum, type OceanWaves } from "../../engine/water/oceanSpectrum.ts";
import type { CooperativeWork } from "../../engine/work/cooperativeWork.ts";
import { createInverseFft, type InverseFftPath } from "./inverseFft.ts";

const TAU = 2 * Math.PI;

export interface OceanCascadeTexture {
  readonly length: number;
  /** Horizontal X, height, horizontal Z, spare. */
  readonly displacement: StorageTexture;
  /** Slope X, slope Z, displacement Jacobian, crest foam. */
  readonly slopes: StorageTexture;
}

function createCascade(cascade: ReturnType<typeof oceanCascades>[number], waves: OceanWaves, spectrum: Float32Array<ArrayBuffer>, path: InverseFftPath) {
  const { size, length } = cascade;
  const count = size ** 2;
  const initial = new StorageBufferAttribute(spectrum, 2);
  const displacementInput = new StorageBufferAttribute(count, 4);
  const derivativesInput = new StorageBufferAttribute(count, 4);
  const foamHistory = new StorageBufferAttribute(count, 1);
  const makeTexture = () => {
    const output = new StorageTexture(size, size);
    output.type = HalfFloatType;
    output.wrapS = output.wrapT = RepeatWrapping;
    output.minFilter = output.magFilter = LinearFilter;
    return output;
  };
  const displacement = makeTexture();
  const slopes = makeTexture();
  const uTime = uniform(0);
  const uDt = uniform(0);

  const init = storage(initial, "vec2", count).toReadOnly();
  const a = storage(displacementInput, "vec4", count);
  const b = storage(derivativesInput, "vec4", count);
  const pack = (left: Node<"vec2">, right: Node<"vec2">) => vec2(left.x.sub(right.y), left.y.add(right.x));
  const evolve = Fn(() => {
    const x = instanceIndex.mod(size).toVar();
    const z = instanceIndex.div(size).toVar();
    const mirror = uint(size).sub(z).mod(size).mul(size).add(uint(size).sub(x).mod(size));
    const h = init.element(instanceIndex).toVar();
    const negative = init.element(mirror).toVar();
    const kx = float(x.add(size / 2).mod(size)).sub(size / 2).mul(TAU / length).toVar();
    const kz = float(z.add(size / 2).mod(size)).sub(size / 2).mul(TAU / length).toVar();
    const k = sqrt(kx.mul(kx).add(kz.mul(kz))).toVar();
    const angularFrequency = sqrt(k.mul(9.81).add(k.mul(k).mul(k).mul(7.4e-5)));
    const phase = uTime.mul(floor(angularFrequency.mul(OCEAN_PERIOD / TAU))).mul(TAU / OCEAN_PERIOD);
    const c = cos(phase).toVar();
    const s = sin(phase).toVar();
    const real = h.x.add(negative.x).mul(c).sub(h.y.add(negative.y).mul(s)).toVar();
    const imaginary = h.x.sub(negative.x).mul(s).add(h.y.sub(negative.y).mul(c)).toVar();
    const height = vec2(real, imaginary);
    const iHeight = vec2(imaginary.negate(), real);
    const inverseK = float(1).div(max(k, 1e-6));
    a.element(instanceIndex).assign(vec4(
      pack(iHeight.mul(kx.mul(inverseK)), iHeight.mul(kz.mul(inverseK))),
      pack(height, height.mul(kx.mul(kz).mul(inverseK).negate())),
    ));
    b.element(instanceIndex).assign(vec4(
      pack(iHeight.mul(kx), iHeight.mul(kz)),
      pack(height.mul(kx.mul(kx).mul(inverseK).negate()), height.mul(kz.mul(kz).mul(inverseK).negate())),
    ));
  })().compute(count);

  const first = createInverseFft(size, displacementInput, path);
  const second = createInverseFft(size, derivativesInput, path);
  const transformed = storage(first.output, "vec4", count).toReadOnly();
  const derivatives = storage(second.output, "vec4", count).toReadOnly();
  const history = storage(foamHistory, "float", count);
  const assemble = Fn(() => {
    const wave = transformed.element(instanceIndex).toVar();
    const gradient = derivatives.element(instanceIndex).toVar();
    const xx = gradient.z.mul(waves.choppiness).add(1).toVar();
    const zz = gradient.w.mul(waves.choppiness).add(1).toVar();
    const xz = wave.w.mul(waves.choppiness).toVar();
    const jacobian = xx.mul(zz).sub(xz.mul(xz)).toVar();
    const foam = max(history.element(instanceIndex).mul(exp(uDt.mul(-0.85))), float(0.7).sub(jacobian).mul(2).clamp(0, 1)).toVar();
    history.element(instanceIndex).assign(foam);
    const xy = uvec2(instanceIndex.mod(size), instanceIndex.div(size));
    textureStore(displacement, xy, vec4(wave.x.mul(waves.choppiness), wave.z, wave.y.mul(waves.choppiness), 0));
    textureStore(slopes, xy, vec4(gradient.x.div(max(xx, 0.2)), gradient.y.div(max(zz, 0.2)), jacobian, foam));
  })().compute(count);

  return {
    texture: { length, displacement, slopes } satisfies OceanCascadeTexture,
    nodes: [evolve, ...first.nodes, ...second.nodes, assemble],
    run(renderer: WebGPURenderer, seconds: number, dt: number) {
      uTime.value = seconds % OCEAN_PERIOD;
      uDt.value = Math.min(dt, 0.25);
      renderer.compute(evolve);
      first.dispatch(renderer);
      second.dispatch(renderer);
      renderer.compute(assemble);
    },
    dispose() {
      for (const resource of [evolve, assemble, initial, displacementInput, derivativesInput, foamHistory, first, second, displacement, slopes]) resource.dispose();
    },
  };
}

export async function prepareOceanSimulation(quality: "low" | "medium" | "high", waves: OceanWaves, work: CooperativeWork) {
  const configs = oceanCascades(quality);
  const spectra: Float32Array<ArrayBuffer>[] = [];
  for (const cascade of configs) spectra.push(await work.run("ocean-spectrum", oceanInitialSpectrum(waves, cascade)));
  const cascades = configs.map((cascade, i) => createCascade(cascade, waves, spectra[i]!, "workgroup"));
  return {
    textures: cascades.map((cascade) => cascade.texture),
    /** Compiles its passes off the frame, for a simulation that takes over while another is drawn. */
    compile: (renderer: WebGPURenderer) => renderer.compileComputeAsync(cascades.flatMap((cascade) => cascade.nodes)),
    run(renderer: WebGPURenderer, seconds: number, dt: number) {
      for (const cascade of cascades) cascade.run(renderer, seconds, dt);
    },
    dispose() { for (const cascade of cascades) cascade.dispose(); },
  };
}
