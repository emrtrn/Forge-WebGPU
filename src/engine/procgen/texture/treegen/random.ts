// ProcThreeTree v2.4.0 (0aaa342b00cbe9ac9fd698a60811272d1f5fe778).
// Copyright (c) 2026 SamG-Coder and contributors. See LICENSE.

export function random(seed: number) {
  return () => {
    let t = (seed = (seed + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
