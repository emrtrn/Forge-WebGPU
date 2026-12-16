export interface ProfileBounds {
  lower: readonly number[];
  upper: readonly number[];
  step: readonly number[];
}

/** Tighten the intervals to the heights reachable from either end. */
export function tightenProfileBounds(lower: number[], upper: number[], step: readonly number[]): boolean {
  for (let i = 1; i < lower.length; i++) {
    lower[i] = Math.max(lower[i]!, lower[i - 1]! - step[i]!);
    upper[i] = Math.min(upper[i]!, upper[i - 1]! + step[i]!);
    if (lower[i]! > upper[i]! + 1e-8) return false;
  }
  for (let i = lower.length - 2; i >= 0; i--) {
    lower[i] = Math.max(lower[i]!, lower[i + 1]! - step[i + 1]!);
    upper[i] = Math.min(upper[i]!, upper[i + 1]! + step[i + 1]!);
  }
  return true;
}

/** Choose preferred heights backwards through the tightened intervals. */
export function selectReachableHeights(preferred: ArrayLike<number>, { lower, upper, step }: ProfileBounds): number[] {
  const heights = Array.from(preferred);
  for (let i = heights.length - 1; i >= 0; i--) {
    const next = heights[i + 1];
    const rise = step[i + 1] ?? Infinity;
    const lo = next === undefined ? lower[i]! : Math.max(lower[i]!, next - rise);
    const hi = next === undefined ? upper[i]! : Math.min(upper[i]!, next + rise);
    heights[i] = Math.max(lo, Math.min(hi, heights[i]!));
  }
  return heights;
}
