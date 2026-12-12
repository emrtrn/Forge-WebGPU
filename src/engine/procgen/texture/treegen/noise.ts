// ProcThreeTree v2.4.0 (0aaa342b00cbe9ac9fd698a60811272d1f5fe778).
// Copyright (c) 2026 SamG-Coder and contributors. See LICENSE.

import { random } from './random.ts'
const { floor } = Math
const smooth = (x: number) => x * x * (3 - 2 * x)
const mix = (a: number, b: number, k: number) => a + (b - a) * k
// Most calls are within the tile. Only wrap samples outside its boundary.
const wrap = (i: number, size: number) => (i >= 0 && i < size ? i : i - floor(i / size) * size)
export function noiseSource(seed: number) {
  const rng = random(seed),
    data = Float32Array.from({ length: 65536 }, rng)
  // Precompute the nine neighbour offsets for each cell of a repeating
  // pattern. A 2K map queries the same small set of sites millions of times.
  const grids = new Map<number, Float64Array>()
  function neighbours(w: number, h: number) {
    const points = new Float64Array(w * h * 18)
    let offset = 0
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) {
            const k = wrap(y + j, h) * 256 + wrap(x + i, w)
            points[offset++] = i + data[k]!
            points[offset++] = j + data[(k + 8117) & 65535]!
          }
      }
    grids.set(w * 256 + h, points)
    return points
  }
  function cells(u: number, v: number, w: number, h: number) {
    const x = u * w,
      y = v * h,
      ix = floor(x),
      iy = floor(y),
      fx = x - ix,
      fy = y - iy
    const points = grids.get(w * 256 + h) || neighbours(w, h)
    const start = (wrap(iy, h) * w + wrap(ix, w)) * 18
    let first = 8,
      second = 8
    for (let j = start; j < start + 18; j += 2) {
      const dx = points[j]! - fx,
        dy = points[j + 1]! - fy,
        d = dx * dx + dy * dy
      if (d < first) {
        second = first
        first = d
      } else if (d < second) second = d
    }
    return Math.sqrt(second) - Math.sqrt(first)
  }
  function noise(u: number, v: number, w: number, h: number) {
    const x = u * w,
      y = v * h,
      i = floor(x),
      j = floor(y),
      a = smooth(x - i),
      b = smooth(y - j)
    const l = wrap(i, w),
      r = l + 1 === w ? 0 : l + 1,
      d = wrap(j, h) * 256,
      t = d + 256 === h * 256 ? 0 : d + 256
    return mix(mix(data[d + l]!, data[d + r]!, a), mix(data[t + l]!, data[t + r]!, a), b)
  }
  return { noise, cells }
}
