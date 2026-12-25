/** Wavelength in metres, degrees from the current, weight, and speed over the water in m/s: some run upstream. */
const WAVES = [[4.6, 31, 0.36, 0.5], [3.7, -43, 0.28, -0.4], [6.9, -14, 0.24, 0.3], [5.3, 74, 0.12, 0.6]] as const;
/** The waves' common cycle, seconds: long beside every period, so rounding to it does not show. The clock wraps
 * at ten of them: only the carried noise steps there, once in 100 minutes. */
export const WAVE_CYCLE = 600;

export interface RiverWaveSettings {
  readonly flowSpeed: number;
  readonly waveHeight: number;
}

export function riverWaveComponents(flowSpeed: number) {
  const step = 2 * Math.PI / WAVE_CYCLE;
  return WAVES.map(([wavelength, angle, weight, own], i) => {
    const k = 2 * Math.PI / wavelength, a = angle * Math.PI / 180;
    const kx = Math.cos(a) * k, omega = kx * flowSpeed + k * own;
    return { k: [kx, Math.sin(a) * k] as const, wavelength, weight, omega: Math.round(omega / step) * step, phase: i * 1.9 };
  });
}

export function riverWaveWind(flowSpeed: number): number {
  return Math.min(1.4, Math.max(0.35, Math.sqrt(flowSpeed / 1.2)));
}

export function riverWaveTime(seconds: number): number {
  return seconds % (10 * WAVE_CYCLE);
}
