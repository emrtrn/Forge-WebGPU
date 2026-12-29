import type { DriveFrame, DriveRecord, Parts } from './driveFrames.ts';

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function mean(values: number[]) {
  return values.length ? sum(values) / values.length : 0;
}

function stats(values: number[]) {
  values.sort((a, b) => a - b);
  const rank = (p: number) => values[Math.ceil(values.length * p / 100) - 1] ?? 0;
  return { mean: mean(values), p95: rank(95), max: values.at(-1) ?? 0 };
}

function gpuTotal(frame: DriveFrame) {
  return frame.gpu === null ? null : sum(Object.values(frame.gpu));
}

function costs(frames: DriveFrame[]) {
  const cost: Record<string, ReturnType<typeof stats>> = {
    'cpu.total': stats(frames.map(f => f.cpu.total)),
    'cpu.engine': stats(frames.map(f => f.cpu.engine)),
    'cpu.render': stats(frames.map(f => f.cpu.render)),
    'cpu.other': stats(frames.map(f => f.cpu.total - f.cpu.engine - f.cpu.render)),
    'queue.submitMs': stats(frames.map(f => f.queue.submitMs)),
    'queue.writeMs': stats(frames.map(f => f.queue.writeMs)),
    'made.compileMs': stats(frames.map(f => f.made.compileMs)),
    gpuDone: stats(frames.flatMap(f => f.gpuDone ?? [])),
  };
  function parts(prefix: string, rows: Parts[]) {
    for (const key of new Set(rows.flatMap(row => Object.keys(row)))) {
      cost[`${prefix}.${key}`] = stats(rows.map(row => row[key] ?? 0));
    }
  }
  for (const group of ['systems', 'sync', 'stages', 'passes'] as const) {
    parts(group, frames.map(f => f[group]));
  }
  const gpu = frames.flatMap(f => f.gpu === null ? [] : [f.gpu]);
  if (gpu.length) {
    parts('gpu', gpu);
    cost['gpu.total'] = stats(gpu.map(row => sum(Object.values(row))));
  }
  return cost;
}

function largest(parts: Parts) {
  return Object.entries(parts).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([name, ms]) => `${name} ${ms.toFixed(1)}`).join(', ');
}

function longFrames({ frames, longFrames }: DriveRecord) {
  return frames.flatMap((frame, index) => {
    const { interval, d, at, cpu, gpuDone, queue, made } = frame;
    if (interval === null || interval <= 60) return [];
    const recent = frames.slice(Math.max(0, index - 2), index + 1);
    return [{
      index, d, at, interval, cpu: cpu.total, waited: Math.max(0, interval - cpu.total),
      stages: largest(frame.stages), systems: largest(frame.systems),
      gpu: gpuTotal(frame), gpuDone, submitMs: queue.submitMs, compileMs: made.compileMs,
      modules: made.modules, syncPipelines: made.syncPipelines,
      recentModules: sum(recent.map(f => f.made.modules)),
      recentSyncPipelines: sum(recent.map(f => f.made.syncPipelines)),
      scripts: longFrames.filter(l => l.at <= at + interval && l.at + l.ms >= at).flatMap(l => l.scripts),
    }];
  }).sort((a, b) => b.interval - a.interval);
}

function segments(frames: DriveFrame[]) {
  const groups = new Map<number, DriveFrame[]>();
  for (const frame of frames) {
    const from = Math.floor(frame.d / 50) * 50;
    if (!groups.has(from)) groups.set(from, []);
    groups.get(from)!.push(frame);
  }
  return [...groups].sort(([a], [b]) => a - b).map(([from, rows]) => ({
    from, frames: rows.length,
    interval: mean(rows.flatMap(f => f.interval ?? [])),
    cpu: mean(rows.map(f => f.cpu.total)),
    render: mean(rows.map(f => f.cpu.render)),
    gpu: mean(rows.flatMap(f => gpuTotal(f) ?? [])),
    over60: rows.filter(f => (f.interval ?? 0) > 60).length,
  }));
}

export function summarizeDrive(record: DriveRecord) {
  const { frames } = record;
  const intervals = frames.flatMap(f => f.interval ?? []);
  const interval = stats(intervals);
  const over = Object.fromEntries([34, 50.5, 60, 100, 500].map(ms =>
    [ms, intervals.filter(value => value > ms).length]));
  const bounds = {
    cpu: { count: 0, ms: 0 }, gpu: { count: 0, ms: 0 },
    both: { count: 0, ms: 0 }, neither: { count: 0, ms: 0 },
  };
  for (const frame of frames) {
    if (frame.interval === null || frame.interval <= 17.5) continue;
    const cpu = frame.cpu.total > 16.7;
    const gpu = (gpuTotal(frame) ?? 0) > 16.7;
    const bucket = cpu && gpu ? bounds.both : cpu ? bounds.cpu : gpu ? bounds.gpu : bounds.neither;
    bucket.count++;
    bucket.ms += frame.interval;
  }
  const totals: Parts = {};
  for (const key of ['modules', 'syncPipelines', 'asyncPipelines', 'textures', 'buffers'] as const) {
    totals[key] = sum(frames.map(f => f.made[key]));
  }
  return {
    frames: frames.length, fps: interval.mean ? 1000 / interval.mean : 0,
    interval: { ...interval, p50: intervals[Math.ceil(intervals.length / 2) - 1] ?? 0,
      p99: intervals[Math.ceil(intervals.length * 99 / 100) - 1] ?? 0 },
    over, cost: costs(frames), bounds, totals,
    draws: mean(frames.map(f => f.draws)), triangles: mean(frames.map(f => f.triangles)),
    queue: {
      submits: mean(frames.map(f => f.queue.submits)),
      writes: mean(frames.map(f => f.queue.writes)),
      writeBytes: mean(frames.map(f => f.queue.writeBytes)),
    },
    segments: segments(frames), long: longFrames(record),
  };
}

export type DriveSummary = ReturnType<typeof summarizeDrive>;

export function compareDrives(a: DriveSummary, b: DriveSummary) {
  const keys = new Set([...Object.keys(a.cost), ...Object.keys(b.cost)]);
  const cost = [...keys].map(key => {
    const before = a.cost[key]?.mean ?? 0;
    const after = b.cost[key]?.mean ?? 0;
    return { key, a: before, b: after, delta: after - before };
  }).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));

  const pairs = a.long.flatMap(left => b.long
    .filter(right => Math.abs(right.d - left.d) <= 4)
    .map(right => ({ left, right, distance: Math.abs(right.d - left.d) })));
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  const repeated = [];
  for (const { left, right } of pairs.sort((x, y) => x.distance - y.distance)) {
    if (usedA.has(left.index) || usedB.has(right.index)) continue;
    usedA.add(left.index);
    usedB.add(right.index);
    repeated.push({ dA: left.d, dB: right.d, intervalA: left.interval, intervalB: right.interval });
  }
  return {
    fps: b.fps - a.fps,
    interval: { mean: b.interval.mean - a.interval.mean, p95: b.interval.p95 - a.interval.p95 },
    cost, repeated,
  };
}

export function driveTable(summary: DriveSummary): string {
  const { fps, interval, cost, over, bounds, long } = summary;
  const lines = [`${fps.toFixed(1)} fps`, 'Milliseconds              mean     p95'];
  function row(name: string, value: { mean: number; p95: number }) {
    lines.push(name.padEnd(22) + value.mean.toFixed(2).padStart(8) + value.p95.toFixed(2).padStart(8));
  }
  row('interval', interval);
  for (const key of ['cpu.total', 'cpu.engine', 'systems.forge.render', 'systems.forge.physics',
    'cpu.render', ...Object.keys(cost).filter(k => k.startsWith('stages.')), 'gpu.total',
    ...Object.keys(cost).filter(k => k.startsWith('gpu.') && k !== 'gpu.total'), 'queue.submitMs']) {
    if (cost[key]) row(key.replace('systems.', ''), cost[key]);
  }
  lines.push('Over (ms)  ' + [34, 50.5, 60, 100, 500].map(ms => `>${ms}: ${over[ms]}`).join('  '));
  lines.push('Bounds >17.5 ms  ' + Object.entries(bounds)
    .map(([name, value]) => `${name}: ${value.count} (${value.ms.toFixed(1)} ms)`).join('  '));
  lines.push('Longest frames (ms)   frame   metres   interval    CPU   waited    GPU   stages');
  for (const f of long.slice(0, 10)) {
    lines.push([String(f.index).padStart(27), f.d.toFixed(1).padStart(8), f.interval.toFixed(1).padStart(10),
      f.cpu.toFixed(1).padStart(6), f.waited.toFixed(1).padStart(8), (f.gpu?.toFixed(1) ?? '-').padStart(6),
      f.stages].join(' '));
  }
  return lines.join('\n');
}
