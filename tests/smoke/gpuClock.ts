// The GPU's core clock beside the measured frames. The driver moves a warm card between boost steps under a steady
// load (1920 and 1777 MHz here), and the same frame then takes 1 ms more: PRE-13e found most of a "p95 over the
// limit" to be that step. A cost is read between frames of the same clock.
import { spawn } from "node:child_process";
import { pick } from "./measureLength.ts";

/** The reading trails the step by a few frames: a frame this near a change has no clock. */
const GUARD_MS = 350;

export interface ClockWatch {
  /** The clock around `at` (epoch ms): null while it changes or when nothing was read. */
  mhz(at: number): number | null;
  stop(): void;
}

export function watchGpuClock(): ClockWatch {
  const samples: { at: number; mhz: number }[] = [];
  const smi = spawn("nvidia-smi", ["--query-gpu=clocks.gr", "--format=csv,noheader,nounits", "-lms", "50"], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  smi.on("error", () => {}); // Another vendor's card: no clocks, the costs stay unmatched.
  smi.stdout.on("data", (chunk) => {
    const mhz = Number(String(chunk).trim().split(/\s+/).at(-1));
    if (Number.isFinite(mhz)) samples.push({ at: Date.now(), mhz });
  });
  return {
    mhz(at) {
      let low = 0, high = samples.length;
      while (low < high) { const mid = (low + high) >> 1; if (samples[mid]!.at < at - GUARD_MS) low = mid + 1; else high = mid; }
      const first = samples[low];
      if (!first || first.at > at) return null;
      let last = first;
      for (; low < samples.length && samples[low]!.at <= at + GUARD_MS; low += 1) {
        last = samples[low]!;
        if (last.mhz !== first.mhz) return null;
      }
      return last.at > at ? first.mhz : null;
    },
    stop() { smi.kill(); },
  };
}

const at = (values: readonly number[], share: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]!;
const round = (value: number) => Math.round(value * 1000) / 1000;

/** `b` less `a` at every clock both ran at for `least` frames, the most common first. */
export function equalClockCost(a: readonly { at: number; gpuMs: number }[], b: readonly { at: number; gpuMs: number }[], clock: ClockWatch, least = pick(12, 40)) {
  const split = (frames: typeof a) => {
    const byClock = new Map<number, number[]>();
    for (const frame of frames) {
      const mhz = clock.mhz(frame.at);
      if (mhz !== null) byClock.set(mhz, [...byClock.get(mhz) ?? [], frame.gpuMs]);
    }
    return byClock;
  };
  const without = split(a), withIt = split(b);
  return [...without].flatMap(([mhz, base]) => {
    const cost = withIt.get(mhz);
    if (!cost || Math.min(base.length, cost.length) < least) return [];
    return [{ mhz, frames: Math.min(base.length, cost.length), p50: round(at(cost, 0.5) - at(base, 0.5)), p95: round(at(cost, 0.95) - at(base, 0.95)) }];
  }).sort((x, y) => y.frames - x.frames);
}
