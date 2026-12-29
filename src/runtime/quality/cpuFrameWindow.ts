/** Rolling main-thread time for adaptive quality. */
export function createCpuFrameWindow(size = 120) {
  const samples = new Float64Array(size);
  let next = 0;
  let count = 0;
  let sum = 0;

  return {
    push(ms: number): void {
      if (!Number.isFinite(ms) || ms < 0) return;
      sum -= samples[next]!;
      samples[next] = ms;
      sum += ms;
      next = (next + 1) % size;
      count = Math.min(count + 1, size);
    },
    averageMs(): number | null {
      return count < 30 ? null : sum / count;
    },
    clear(): void {
      samples.fill(0);
      next = count = sum = 0;
    },
  };
}
