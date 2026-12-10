/** Order-space widths shared with the lake shader. */
export const LAKE_ICE_EDGE = 0.04;
export const LAKE_ICE_MATURE = 0.5;
export const LAKE_ICE_STILL = 0.5;

const clamp01 = (x: number) => Math.max(0, Math.min(x, 1));
function smooth(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

export function lakeIceAmount(mode: "never" | "always" | "withSnow", snowDepth: number, fullSnowDepth: number): number {
  if (mode === "never") return 0;
  if (mode === "always") return 1;
  return clamp01(snowDepth / fullSnowDepth);
}

export function lakeIceFront(amount: number, order: number): { frozen: number; age: number } {
  if (amount <= 0) return { frozen: 0, age: 0 };
  if (amount >= 1) return { frozen: 1, age: 1 };
  const passed = amount * (1 + LAKE_ICE_EDGE) - order;
  return { frozen: smooth(passed / LAKE_ICE_EDGE), age: clamp01((amount - order) / LAKE_ICE_MATURE) };
}

export function lakeIceCalm(amount: number): number {
  return 1 - smooth(amount / LAKE_ICE_STILL);
}

export function lakeFreezeOrder(distance: number, depth: number, maxDistance: number, maxDepth: number): number {
  return clamp01((maxDistance > 0 ? 0.75 * distance / maxDistance : 0) + (maxDepth > 0 ? 0.25 * depth / maxDepth : 0));
}
