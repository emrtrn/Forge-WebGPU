export interface OceanWaves {
  readonly windSpeed: number;
  readonly windDirection: number;
  readonly fetchKm: number;
  readonly swellStrength: number;
  readonly swellDirection: number;
  readonly choppiness: number;
  readonly seed: number;
}

export const OCEAN_PERIOD = 300;
const GRAVITY = 9.81;
const TAU = 2 * Math.PI;
const CAPILLARY = 7.4e-5;

export function oceanCascades(quality: "low" | "medium" | "high") {
  const lengths = [600, 85, 12];
  const count = quality === "high" ? 3 : quality === "medium" ? 2 : 1;
  const size = quality === "high" ? 256 : 128;
  return lengths.slice(0, count).map((length, index) => ({
    size, length,
    minWaveNumber: index === 0 ? 0 : TAU * 6 / length,
    maxWaveNumber: index + 1 < count ? TAU * 6 / lengths[index + 1]! : Infinity,
  }));
}

/** Seeded Gaussian JONSWAP amplitudes for the wind sea and a separate swell. */
export function* oceanInitialSpectrum(waves: OceanWaves, cascade: ReturnType<typeof oceanCascades>[number]): Generator<void, Float32Array<ArrayBuffer>> {
  const { size, length, minWaveNumber, maxWaveNumber } = cascade;
  const amplitudes = new Float32Array(size * size * 2);
  let state = (waves.seed ^ Math.imul(Math.round(length), 0x9e3779b9)) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return (((bits ^ (bits >>> 14)) >>> 0) + 0.5) / 2 ** 32;
  };
  const fetch = GRAVITY * waves.fetchKm * 1000 / (waves.windSpeed ** 2);
  const alpha = 0.076 * fetch ** -0.22;
  const peak = 22 * fetch ** -0.33 * GRAVITY / waves.windSpeed;
  const directions = [waves.windDirection, waves.swellDirection].map((angle) => angle * Math.PI / 180);
  const bandStep = TAU / length;
  const density = (omega: number, omegaPeak: number, difference: number, spread: number, weight: number) => {
    const sigma = omega < omegaPeak ? 0.07 : 0.09;
    const peakShape = Math.exp(-0.5 * ((omega - omegaPeak) / (sigma * omegaPeak)) ** 2);
    const directional = Math.abs(Math.cos(difference * 0.5)) ** spread;
    return weight * directional * alpha * GRAVITY ** 2 / omega ** 5
      * Math.exp(-1.25 * (omegaPeak / omega) ** 4) * 3.3 ** peakShape;
  };

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      // The Nyquist bins cannot carry the sign of a directional derivative.
      if (x === size / 2 || z === size / 2) continue;
      const kx = (x < size / 2 ? x : x - size) * bandStep;
      const kz = (z < size / 2 ? z : z - size) * bandStep;
      const k = Math.hypot(kx, kz);
      if (k === 0 || k < minWaveNumber || k >= maxWaveNumber) continue;
      const omega = Math.sqrt(GRAVITY * k + CAPILLARY * k ** 3);
      const direction = Math.atan2(kz, kx);
      const spectrum = density(omega, peak, direction - directions[0]!, 6, 0.55)
        + density(omega, peak * 0.64, direction - directions[1]!, 18, waves.swellStrength * 0.2);
      const derivative = (GRAVITY + 3 * CAPILLARY * k ** 2) / (2 * omega);
      const amplitude = Math.sqrt(spectrum * derivative / k) * bandStep * size ** 2;
      const radius = Math.sqrt(-2 * Math.log(random())) * amplitude;
      const angle = TAU * random();
      const index = 2 * (z * size + x);
      amplitudes[index] = radius * Math.cos(angle);
      amplitudes[index + 1] = radius * Math.sin(angle);
    }
    yield;
  }
  return amplitudes;
}
