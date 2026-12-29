import { expect, test } from 'vitest';
import type { DriveFrame, DriveRecord } from './driveFrames.ts';
import { compareDrives, driveTable, summarizeDrive } from './driveReport.ts';

function frame(interval: number | null, d = 0): DriveFrame {
  return {
    interval, d, at: 0, speed: 0, x: 0, z: 0,
    cpu: { total: 10, engine: 4, render: 5 },
    systems: {}, sync: {}, stages: {}, passes: {}, gpu: null, gpuDone: null,
    queue: { submits: 1, submitMs: 1, writes: 2, writeMs: 0, writeBytes: 32 },
    made: { modules: 0, syncPipelines: 0, asyncPipelines: 0, textures: 0, buffers: 0, compileMs: 0 },
    draws: 10, triangles: 100,
  };
}

function record(...frames: DriveFrame[]): DriveRecord {
  return {
    schema: 1, date: '', commit: '', dirty: false, world: '', profile: '', viewport: [1, 1],
    frames, longFrames: [], compiles: [], errors: [],
  };
}

test('intervals, sparse costs and GPU samples have separate denominators', () => {
  const first = frame(30, 49);
  first.gpu = { sky: 8, scene: 2 };
  first.gpuDone = 4;
  const last = frame(null, 50);
  last.cpu.total = 19;
  last.gpu = { scene: 4 };
  last.systems['forge.physics'] = 6;
  last.made.textures = 3;
  const report = summarizeDrive(record(first, frame(10), last));
  expect(report.fps).toBe(50);
  expect(report.interval).toEqual({ mean: 20, p50: 10, p95: 30, p99: 30, max: 30 });
  expect(report.cost['cpu.other']).toEqual({ mean: 4, p95: 10, max: 10 });
  expect(report.cost['systems.forge.physics']?.mean).toBe(2);
  expect(report.cost['gpu.total']?.mean).toBe(7);
  expect(report.cost['gpu.sky']?.mean).toBe(4);
  expect(report.cost.gpuDone?.mean).toBe(4);
  expect(report.totals.textures).toBe(3);
  expect(report.segments).toEqual([
    { from: 0, frames: 2, interval: 20, cpu: 10, render: 5, gpu: 10, over60: 0 },
    { from: 50, frames: 1, interval: 0, cpu: 19, render: 5, gpu: 4, over60: 0 },
  ]);
  expect(driveTable(report)).toContain('forge.physics');
});

test('bounds and interval counts use strict thresholds', () => {
  const cpu = frame(34);
  cpu.cpu.total = 17;
  const gpu = frame(50.5);
  gpu.gpu = { a: 10, b: 7 };
  const both = frame(60);
  both.cpu.total = 20;
  both.gpu = gpu.gpu;
  const waiting = frame(100);
  waiting.cpu.total = 16.7;
  waiting.gpu = { scene: 16.7 };
  const report = summarizeDrive(record(frame(17.5), cpu, gpu, both, waiting, frame(500)));
  expect(report.over).toEqual({ 34: 4, 50.5: 3, 60: 2, 100: 1, 500: 0 });
  expect(report.bounds).toEqual({
    cpu: { count: 1, ms: 34 }, gpu: { count: 1, ms: 50.5 },
    both: { count: 1, ms: 60 }, neither: { count: 2, ms: 600 },
  });
});

test('long frames include the previous two frames and scripts from overlapping long animations', () => {
  const frames = [frame(10), frame(10), frame(10), frame(70), frame(90)];
  frames.forEach((f, i) => {
    f.made.modules = i + 1;
    f.made.syncPipelines = i;
  });
  const slow = frames[3]!;
  slow.at = 30;
  slow.cpu.total = 75;
  slow.stages = { tiny: 1, draw: 12, pipeline: 32.1, finish: 2 };
  frames[4]!.at = 100;
  const run = record(...frames);
  run.longFrames = [25, 95, 101].map(at => ({
    at, ms: 55, blocking: 0, scripts: [{ at, ms: 10, invoker: '', source: '' }],
  }));
  const { long } = summarizeDrive(run);
  expect(long.map(f => f.index)).toEqual([4, 3]);
  expect(long[1]).toMatchObject({
    waited: 0, modules: 4, syncPipelines: 3, recentModules: 9, recentSyncPipelines: 6,
    stages: 'pipeline 32.1, draw 12.0, finish 2.0', scripts: [{ at: 25 }, { at: 95 }],
  });
});

test('closest pairs win across the two runs and cannot be reused', () => {
  const a = summarizeDrive(record(frame(100, 0), frame(80, 3), frame(70, 20)));
  const changed = frame(90, 3);
  changed.stages = { pipeline: 30 };
  const b = summarizeDrive(record(changed, frame(110, 24), frame(65, 35)));
  const diff = compareDrives(a, b);
  expect(diff.cost[0]).toEqual({ key: 'stages.pipeline', a: 0, b: 10, delta: 10 });
  expect(diff.repeated).toEqual([
    { dA: 3, dB: 3, intervalA: 80, intervalB: 90 },
    { dA: 20, dB: 24, intervalA: 70, intervalB: 110 },
  ]);
});
