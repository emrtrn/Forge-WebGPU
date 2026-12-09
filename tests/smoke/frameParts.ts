// Where a stepped frame's submission goes (ALWR-0): the host's `submitMs` split into the GPU-driven cull's
// CPU work (per batch and view), the compute pass it hands three, and the rest (three's scene, shadow and
// output passes); with the batches, views, dispatches and draws of the frame. One wrapper on the page, so the
// split costs every measured variant the same two clock reads.

import type { Page } from "@playwright/test";

export interface FrameParts {
  readonly cpuMs: number;
  readonly gpuMs: number | null;
  /** GPU time of the frame's compute passes (the culls); `gpuMs` is the render passes alone. */
  readonly gpuComputeMs: number | null;
  readonly submitMs: number | null;
  /** The cull without `computeMs`: every batch's views prepared. */
  readonly cullMs: number;
  /** three encoding and submitting the culls' dispatches. */
  readonly computeMs: number;
  /** `submitMs` less the two above: LOD update, render passes. */
  readonly renderMs: number | null;
  readonly dispatches: number;
  readonly batches: number;
  readonly groups: number;
  readonly objects: number;
  readonly views: number;
  /** Draws of every pass, the indirect ones included. */
  readonly draws: number;
}

interface Parts { cull: number; compute: number; dispatches: number; computeCalls: number }
interface Host {
  renderer: { compute(...args: unknown[]): unknown; info: { autoReset: boolean; reset(): void; render: { drawCalls: number } } };
  gpuDriven: { cull(...args: unknown[]): unknown; lastDraws: number; stats(): { batches: number; groups: number; objects: number; views: number } };
}
interface PartsWindow {
  __frameParts?: Parts;
  __forgeDev: {
    host(): Host | null;
    step(ms: number, sampleCompute?: boolean): Promise<{ ran: boolean; cpuMs: number; gpuMs: number | null; computeMs: number | null; submitMs: number | null }>;
  };
}

/** One stepped frame and its parts; the page's loop must be paused. */
export const stepParts = (page: Page, ms = 1000 / 60): Promise<FrameParts> => page.evaluate(async (frameMs) => {
  const win = window as unknown as PartsWindow;
  const host = win.__forgeDev.host();
  if (!host) throw new Error("frame parts: no render host");
  const { renderer, gpuDriven } = host;
  if (!win.__frameParts) {
    const parts: Parts = (win.__frameParts = { cull: 0, compute: 0, dispatches: 0, computeCalls: 0 });
    const { compute } = renderer;
    const { cull } = gpuDriven;
    let culling = false;
    renderer.compute = (...args) => {
      const began = performance.now();
      const result = compute.apply(renderer, args);
      parts.computeCalls += 1;
      if (culling) {
        parts.compute += performance.now() - began;
        parts.dispatches += Array.isArray(args[0]) ? args[0].length : 1;
      }
      return result;
    };
    gpuDriven.cull = (...args) => {
      const began = performance.now();
      culling = true;
      try { return cull.apply(gpuDriven, args); } finally {
        culling = false;
        parts.cull += performance.now() - began;
      }
    };
  }
  const parts = win.__frameParts;
  parts.cull = parts.compute = parts.dispatches = parts.computeCalls = 0;
  const { info } = renderer;
  info.autoReset = false;
  info.reset();
  try {
    const step = await win.__forgeDev.step(frameMs, true);
    if (!step.ran) throw new Error("frame parts: no frame to step");
    const stats = gpuDriven.stats();
    return {
      cpuMs: step.cpuMs, gpuMs: step.gpuMs, // Without a compute pass three would answer with the last one's time.
      gpuComputeMs: parts.computeCalls === 0 ? 0 : step.computeMs, submitMs: step.submitMs,
      cullMs: parts.cull - parts.compute, computeMs: parts.compute,
      renderMs: step.submitMs === null ? null : step.submitMs - parts.cull,
      dispatches: parts.dispatches, batches: stats.batches, groups: stats.groups, objects: stats.objects,
      views: stats.views, draws: info.render.drawCalls + gpuDriven.lastDraws,
    };
  } finally {
    info.autoReset = true;
  }
}, ms);
