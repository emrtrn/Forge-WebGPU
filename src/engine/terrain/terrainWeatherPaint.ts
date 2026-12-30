// Two linear-filtered RGBA8 planes. Premultiplication keeps a painted zero
// distinct from inheritance, even between samples and at soft brush edges.
export const WEATHER_CHANNELS = ["snowCoverage", "wetness", "puddleFill", "snowDepth"] as const;
export type WeatherChannel = typeof WEATHER_CHANNELS[number];

export interface WeatherDab {
  mode: "weather";
  channel: WeatherChannel;
  /** Normalized, including depth (1 = 2 m). Null removes the override. */
  target: number | null;
}

export function paintWeatherSample(data: Uint8Array | undefined, count: number, index: number, dab: WeatherDab, strength: number, previous?: readonly number[]) {
  const channel = WEATHER_CHANNELS.indexOf(dab.channel);
  const offset = index * 4 + channel;
  const old = previous?.[0] ?? data?.[offset] ?? 0, mask = previous?.[1] ?? data?.[offset + count * 4] ?? 0;
  const a = Math.min(1, strength);
  const blend = (from: number, to: number) => from + (to - from) * a;
  // As with material erasing, subtract strength so a soft brush can fully
  // restore inheritance without an asymptotic tail of tiny overrides.
  const alpha = dab.target === null ? Math.max(0, mask - a * 255) : blend(mask, 255);
  const value = dab.target === null ? (mask ? old * alpha / mask : 0) : Math.min(alpha, blend(old, dab.target * 255));
  return { channel, alpha: Math.round(alpha), value: Math.round(value), precise: [value, alpha] };
}

// Monotone cubic Hermite. Adjacent slopes share a harmonic mean, with a
// horizontal tangent at peaks and on plateaus. No overshoot into bare cells.
function snowTangent(a: number, b: number): number {
  return a * b > 0 ? 2 * a * b / (a + b) : 0;
}

function snowCurve(a: number, b: number, c: number, d: number, t: number): number {
  const delta = c - b;
  const slope = (1 - t) * snowTangent(b - a, delta) - t * snowTangent(delta, d - c);
  return b + t * t * (3 - 2 * t) * delta + t * (1 - t) * slope;
}

/** CPU twin of the terrain vertex shader. Coordinates in grid samples. */
export function localWeather<T extends { snowCoverage: number; snowDepth: number; wetness?: number; puddleFill?: number }>(
  state: T, paint: Uint8Array | undefined, width: number, height: number, x: number, z: number, slot = 0, near = true,
): T {
  if (!paint) return state;
  x = Math.min(width - 1, Math.max(0, x));
  z = Math.min(height - 1, Math.max(0, z));
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const size = width * height * 4;
  const origin = slot * size * 2 + (iz * width + ix) * 4;
  const dx = ix + 1 < width ? 4 : 0, dz = iz + 1 < height ? width * 4 : 0;
  const read = (channel: number) => {
    const i = origin + channel;
    const top = paint[i]! * (1 - fx) + paint[i + dx]! * fx;
    const bottom = paint[i + dz]! * (1 - fx) + paint[i + dz + dx]! * fx;
    return (top * (1 - fz) + bottom * fz) / 255;
  };
  // Keep the shared boundary row exact without depending on neighbour residency.
  const curved = (channel: number) => {
    const row = (offset: number) => {
      const i = origin + channel + (Math.max(0, Math.min(height - 1, iz + offset)) - iz) * width * 4;
      if (!fx) return paint[i]!;
      return snowCurve(paint[ix ? i - 4 : i]!, paint[i]!, paint[i + dx]!, paint[ix + 2 < width ? i + 8 : i + dx]!, fx);
    };
    return (fz ? snowCurve(row(-1), row(0), row(1), row(2), fz) : row(0)) / 255;
  };
  const snow = near && (fx || fz) && (read(size) || read(size + 3)) ? curved : read;
  // Independent slopes on the premultiplied planes can put the value above its mask.
  const depthMask = snow(size + 3), depth = Math.min(depthMask, snow(3));
  const coverMask = snow(size), cover = Math.min(coverMask, snow(0));
  const blend = (channel: number, base: number) => read(channel) + base * (1 - read(size + channel));
  // Depth alone supplies snow on bare ground. An explicit coverage mask wins.
  const coverage = state.snowCoverage || (depth > 0 ? depthMask : 0);
  return { ...state, snowCoverage: cover + coverage * (1 - coverMask), wetness: blend(1, state.wetness ?? 0),
    puddleFill: blend(2, state.puddleFill ?? 0), snowDepth: depth * 2 + state.snowDepth * (1 - depthMask) };
}
