import assert from "node:assert/strict";
import { test } from "vitest";
import { encodeWavPcm16, synthTyreLoop } from "./tyreLoops.ts";

const SAMPLE_RATE = 44_100;

function rms(samples: Float32Array): number {
  const energy = samples.reduce((sum, sample) => sum + sample ** 2, 0);
  return Math.sqrt(energy / samples.length);
}

function assertSeam(samples: Float32Array, sampleRate: number): void {
  const step = Math.abs(samples[0]! - samples[samples.length - 1]!);
  const window = Math.round(sampleRate * 0.05);
  const first = rms(samples.subarray(0, window));
  const last = rms(samples.subarray(-window));
  const deltaDb = Math.abs(20 * Math.log10(first / last));
  assert.ok(step < 0.05, `Loop sample step is ${step}`);
  assert.ok(deltaDb < 3, `Loop window RMS differs by ${deltaDb} dB`);
}

for (const kind of ["mud", "snow"] as const) {
  test(`${kind} loop meets the default length, peak, DC and seam targets`, () => {
    const samples = synthTyreLoop(kind);
    assert.equal(samples.length, 4 * SAMPLE_RATE);
    const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
    const mean = samples.reduce((sum, sample) => sum + sample, 0) / samples.length;
    assert.ok(Math.abs(peak - 0.708) < 1e-6, `Peak is ${peak}`);
    assert.ok(Math.abs(mean) < 1e-7, `DC offset is ${mean}`);
    assertSeam(samples, SAMPLE_RATE);
  });

  test(`${kind} loop has a mono PCM16 WAV header and deterministic bytes`, () => {
    const samples = synthTyreLoop(kind);
    const wav = encodeWavPcm16(samples, SAMPLE_RATE);
    const defaultSeed = kind === "mud" ? 1801 : 1802;
    assert.deepEqual(wav, encodeWavPcm16(synthTyreLoop(kind, { seed: defaultSeed }), SAMPLE_RATE));

    const header = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const tag = (offset: number): string => String.fromCharCode(...wav.subarray(offset, offset + 4));
    assert.equal(tag(0), "RIFF");
    assert.equal(header.getUint32(4, true), wav.byteLength - 8);
    assert.equal(tag(8), "WAVE");
    assert.equal(tag(12), "fmt ");
    assert.equal(header.getUint32(16, true), 16);
    assert.equal(header.getUint16(20, true), 1);
    assert.equal(header.getUint16(22, true), 1);
    assert.equal(header.getUint32(24, true), SAMPLE_RATE);
    assert.equal(header.getUint32(28, true), SAMPLE_RATE * 2);
    assert.equal(header.getUint16(32, true), 2);
    assert.equal(header.getUint16(34, true), 16);
    assert.equal(tag(36), "data");
    assert.equal(header.getUint32(40, true), samples.length * 2);
    assert.equal(wav.byteLength, 44 + samples.length * 2);
  });
}

test("custom duration, sample rate and seed produce a different seamless loop", () => {
  const sampleRate = 32_000;
  const seconds = 1.25;
  const first = synthTyreLoop("snow", { sampleRate, seconds, seed: 42 });
  const second = synthTyreLoop("snow", { sampleRate, seconds, seed: 43 });
  assert.equal(first.length, sampleRate * seconds);
  assert.notDeepEqual(first, second);
  assertSeam(first, sampleRate);
  assertSeam(synthTyreLoop("snow", { seed: 42 }), SAMPLE_RATE);
});

test("PCM16 clamps overshoot and rounds signed samples", () => {
  const wav = encodeWavPcm16(Float32Array.of(-2, -0.5, 0, 0.5, 2), SAMPLE_RATE);
  const data = new DataView(wav.buffer, wav.byteOffset + 44, wav.byteLength - 44);
  const decoded = Array.from({ length: 5 }, (_, i) => data.getInt16(i * 2, true));
  assert.deepEqual(decoded, [-32_768, -16_384, 0, 16_384, 32_767]);
});

function spectralCentroid(samples: Float32Array): number {
  const size = 2_048;
  let totalPower = 0;
  let weightedPower = 0;
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1)));
  for (const fraction of [0.13, 0.37, 0.61, 0.85]) {
    const offset = Math.floor(fraction * samples.length);
    const frame = window.map((weight, i) => samples[offset + i]! * weight);
    for (let bin = 1; bin <= size / 2; bin++) {
      const angle = 2 * Math.PI * bin / size;
      let real = 0;
      let imaginary = 0;
      for (let i = 0; i < size; i++) {
        real += frame[i]! * Math.cos(i * angle);
        imaginary += frame[i]! * Math.sin(i * angle);
      }
      const power = real ** 2 + imaginary ** 2;
      totalPower += power;
      weightedPower += power * bin * SAMPLE_RATE / size;
    }
  }
  return weightedPower / totalPower;
}

test("mud has a distinctly lower spectral centroid than snow", () => {
  const mud = spectralCentroid(synthTyreLoop("mud"));
  const snow = spectralCentroid(synthTyreLoop("snow"));
  assert.ok(mud < snow / 3, `Centroids are ${mud} Hz for mud and ${snow} Hz for snow`);
});
