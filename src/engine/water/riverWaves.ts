/** Wavelength in metres, degrees from the current, weight, and speed over the water in m/s: some run upstream. No two
 * come round after the same distance along the river, where they would stand in one even row. */
const WAVES = [[5.9, 12, 0.34, 0.9], [4.3, -58, 0.26, -0.7], [4.1, 38, 0.26, 0.6], [7.7, -81, 0.14, 1]] as const;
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
