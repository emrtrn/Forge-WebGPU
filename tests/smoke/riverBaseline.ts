import type { Page } from "@playwright/test";
import { evaluate } from "./lakeMeasurePage.ts";
import { RIVER_CAMERA } from "./riverReference.ts";

interface Frame {
  capture: boolean;
  cpuMs: number;
  submitMs: number | null;
  intervalMs: number;
  gpuMs: number | null;
  draws: number;
}

function distribution(values: (number | null)[]) {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const at = (q: number) => sorted[Math.ceil(sorted.length * q) - 1]!;
  return { samples: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

function stats(frames: Frame[]) {
  return {
    count: frames.length, cpuMs: distribution(frames.map(f => f.cpuMs)),
    submitMs: distribution(frames.map(f => f.submitMs)), intervalMs: distribution(frames.map(f => f.intervalMs)),
    gpuMs: distribution(frames.map(f => f.gpuMs)), draws: distribution(frames.map(f => f.draws)),
  };
}

// Empty capture groups are normal for waterfall rivers. Missing timestamp
// support must not turn into zero GPU cost or suppress the other metrics.
export function baselineSummary(rounds: Frame[][]) {
  const group = (capture: boolean) => {
    const blocks = rounds.map(round => stats(round.filter(f => f.capture === capture)));
    const spread = (metric: "cpuMs" | "submitMs" | "gpuMs" | "intervalMs", key: "p50" | "p95") => {
      const values = blocks.flatMap(block => block[metric]?.[key] ?? []);
      return values.length < 2 ? null : Math.max(...values) - Math.min(...values);
    };
    return { blocks, rangeMs: { cpuP50: spread("cpuMs", "p50"), submitP50: spread("submitMs", "p50"),
      gpuP95: spread("gpuMs", "p95"), intervalP95: spread("intervalMs", "p95") } };
  };
  return { plain: group(false), capture: group(true) };
}

export async function riverBaseline(page: Page, timestamps: boolean) {
  const rounds = await evaluate(page, async (dev, { hz, timestamps }) => {
    const { renderer, gpuDriven } = dev.host();
    const info = renderer.info as typeof renderer.info & { compute: { calls: number } };
    const previousReset = info.autoReset;
    const rounds: Frame[][] = [];
    info.autoReset = false;
    try {
      for (let round = 0; round < 3; round++) {
        const frames: Frame[] = [];
        let previous = 0;
        for (let index = -20; index < 240; index++) {
          info.reset();
          const step = await dev.step(1000 / hz, timestamps) as Awaited<ReturnType<typeof dev.step>> & { startedAt: number };
          if (!step.ran) throw new Error(`No frame in block ${round}, step ${index}`);
          const intervalMs = step.startedAt - previous;
          previous = step.startedAt;
          if (index < 0) continue;
          const compute = info.compute.calls ? step.computeMs : 0;
          frames.push({
            capture: gpuDriven.lastViews.some(v => v.role === "camera"),
            cpuMs: step.cpuMs, submitMs: step.submitMs, intervalMs,
            gpuMs: !timestamps || step.gpuMs === null || compute === null ? null : step.gpuMs + compute,
            draws: info.render.drawCalls + gpuDriven.lastDraws,
          });
        }
        rounds.push(frames);
      }
    } finally {
      info.autoReset = previousReset;
    }
    return rounds;
  }, { hz: RIVER_CAMERA.hz, timestamps });
  return { summary: baselineSummary(rounds), rounds };
}
