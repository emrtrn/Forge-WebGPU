export type TyreLoopKind = "mud" | "snow";

export interface TyreLoopOptions {
  readonly sampleRate?: number;
  readonly seconds?: number;
  readonly seed?: number;
}

const DEFAULT_SAMPLE_RATE = 44_100;
const DEFAULT_SEED = { mud: 1801, snow: 1802 };
const PEAK = 0.708;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

function lowPass(sampleRate: number, cutoff: number): (sample: number) => number {
  const coefficient = 1 - Math.exp(-2 * Math.PI * cutoff / sampleRate);
  let previous = 0;
  return (sample) => {
    previous += coefficient * (sample - previous);
    return previous;
  };
}

function bandPass(sampleRate: number, center: number): (sample: number) => number {
  const angle = 2 * Math.PI * Math.min(center / sampleRate, 0.45);
  const alpha = Math.sin(angle) / (2 * 1.15);
  const feed = alpha / (1 + alpha);
  const feedback1 = 2 * Math.cos(angle) / (1 + alpha);
  const feedback2 = (alpha - 1) / (1 + alpha);
  let delay1 = 0;
  let delay2 = 0;
  return (sample) => {
    const filtered = feed * sample + delay1;
    delay1 = feedback1 * filtered + delay2;
    delay2 = feedback2 * filtered - feed * sample;
    return filtered;
  };
}

function addBed(
  mix: Float64Array, sampleRate: number, random: () => number, lowHz: number, highHz: number, gain: number,
): void {
  const belowBand = lowPass(sampleRate, lowHz);
  const lowPass1 = lowPass(sampleRate, highHz);
  const lowPass2 = lowPass(sampleRate, highHz);
  for (let i = 0; i < mix.length; i++) {
    const noise = 2 * random() - 1;
    mix[i] = gain * lowPass2(lowPass1(noise - belowBand(noise)));
  }
}

interface NoiseBurst {
  readonly center: number;
  readonly seconds: number;
  readonly attack: number;
  readonly gain: number;
}

function addBurst(
  mix: Float64Array, sampleRate: number, random: () => number, start: number, burst: NoiseBurst,
): void {
  const filter = bandPass(sampleRate, burst.center);
  const length = Math.max(1, Math.round(burst.seconds * sampleRate));
  const attackSamples = Math.max(1, burst.attack * sampleRate);
  const end = Math.min(length, mix.length - start);
  for (let i = 0; i < end; i++) {
    const decay = 1 - i / length;
    const envelope = Math.min(1, (i + 1) / attackSamples) * decay * decay;
    mix[start + i] = mix[start + i]! + burst.gain * envelope * filter(2 * random() - 1);
  }
}

function renderMud(mix: Float64Array, sampleRate: number, random: () => number): void {
  addBed(mix, sampleRate, random, 80, 360, 0.65);
  const duration = mix.length / sampleRate;
  for (let time = 0.04 * random(); time < duration; time += 0.12 + 0.23 * random()) {
    addBurst(mix, sampleRate, random, Math.floor(time * sampleRate), {
      center: 220 + 220 * random(), seconds: 0.06 + 0.09 * random(), attack: 0.003,
      gain: 0.45 + 0.65 * random(),
    });
  }
  for (let time = 0.25 * random(); time < duration; time += 0.28 + 0.65 * random()) {
    addBurst(mix, sampleRate, random, Math.floor(time * sampleRate), {
      center: 1_400 + 1_300 * random(), seconds: 0.002 + 0.004 * random(), attack: 0.0005,
      gain: 0.06 + 0.09 * random(),
    });
  }
}

function renderSnow(mix: Float64Array, sampleRate: number, random: () => number): void {
  addBed(mix, sampleRate, random, 1_200, 5_500, 0.17);
  const duration = mix.length / sampleRate;
  for (let time = 0; time < duration; time += 0.006 + 0.014 * random()) {
    const start = Math.floor(time * sampleRate);
    addBurst(mix, sampleRate, random, start, {
      center: 800 + 3_200 * random(), seconds: 0.002 + 0.01 * random(), attack: 0.0008,
      gain: 0.23 + 0.62 * random(),
    });
    if (random() < 0.2) {
      addBurst(mix, sampleRate, random, start, {
        center: 100 + 100 * random(), seconds: 0.02 + 0.015 * random(), attack: 0.004,
        gain: 0.1 + 0.12 * random(),
      });
    }
  }
}

function checkSampleRate(sampleRate: number): void {
  if (!Number.isInteger(sampleRate) || sampleRate < 1 || sampleRate > 0x7fff_ffff) {
    throw new RangeError("Sample rate must be a positive integer that fits the WAV header");
  }
}

function findLoopStart(samples: Float32Array, sampleRate: number): number {
  const count = samples.length;
  const window = Math.min(Math.round(0.05 * sampleRate), Math.floor(count / 2));
  if (window === 0) return 0;

  const powerRatio = 10 ** (3 / 10);
  const powerAt = (i: number): number => samples[i]! ** 2;
  let before = 0;
  let after = 0;
  for (let i = 0; i < window; i++) {
    before += powerAt(count - window + i);
    after += powerAt(i);
  }
  for (let start = 0; start < count; start++) {
    const previous = (start + count - 1) % count;
    if (Math.abs(samples[start]! - samples[previous]!) < 0.05
      && after < before * powerRatio && before < after * powerRatio) return start;

    const leaving = powerAt(start);
    before += leaving - powerAt((start + count - window) % count);
    after += powerAt((start + window) % count) - leaving;
  }
  return 0;
}

/** Mono samples in [-1, 1], seamless loop. Defaults to 44,100 Hz, 4 s and a seed per kind. */
export function synthTyreLoop(kind: TyreLoopKind, options: TyreLoopOptions = {}): Float32Array {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  checkSampleRate(sampleRate);
  const sampleCount = Math.round((options.seconds ?? 4) * sampleRate);
  if (!Number.isSafeInteger(sampleCount) || sampleCount < 1) {
    throw new RangeError("Duration must yield at least one sample and a safe integer sample count");
  }

  const preRoll = Math.round(0.15 * sampleRate);
  const tail = Math.max(1, Math.round(0.25 * sampleRate));
  const mix = new Float64Array(preRoll + sampleCount + tail);
  const random = mulberry32(options.seed ?? DEFAULT_SEED[kind]);
  if (kind === "mud") renderMud(mix, sampleRate, random);
  else renderSnow(mix, sampleRate, random);

  const head = mix.subarray(preRoll, preRoll + sampleCount);
  const fadeSamples = Math.min(tail, sampleCount);
  // At the splice the tail continues directly from the last sample of the head.
  const fadeStep = (Math.PI / 2) / Math.max(1, fadeSamples - 1);
  for (let i = 0; i < fadeSamples; i++) {
    const angle = i * fadeStep;
    head[i] = mix[preRoll + sampleCount + i]! * Math.cos(angle) + head[i]! * Math.sin(angle);
  }

  let sum = 0;
  for (const sample of head) sum += sample;
  const mean = sum / sampleCount;
  let peak = 0;
  for (const sample of head) peak = Math.max(peak, Math.abs(sample - mean));
  const gain = peak === 0 ? 0 : PEAK / peak;
  const samples = Float32Array.from(head, (sample) => (sample - mean) * gain);
  // Move the time origin if an ordinary transient lands on the playback seam.
  const start = findLoopStart(samples, sampleRate);
  if (start === 0) return samples;
  const rotated = new Float32Array(sampleCount);
  rotated.set(samples.subarray(start));
  rotated.set(samples.subarray(0, start), sampleCount - start);
  return rotated;
}

/** RIFF/WAVE, PCM 16-bit little-endian, mono. Clamps and rounds. */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  checkSampleRate(sampleRate);
  const dataSize = samples.length * 2;
  if (dataSize + 36 > 0xffff_ffff) throw new RangeError("Samples exceed the RIFF size limit");

  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  const ascii = new TextEncoder();
  bytes.set(ascii.encode("RIFF"), 0);
  view.setUint32(4, 36 + dataSize, true);
  bytes.set(ascii.encode("WAVEfmt "), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set(ascii.encode("data"), 36);
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + 2 * i, Math.round(sample * (sample < 0 ? 32_768 : 32_767)), true);
  }
  return bytes;
}
