// ProcThreeTree v2.4.0 (0aaa342b00cbe9ac9fd698a60811272d1f5fe778).
// Copyright (c) 2026 SamG-Coder and contributors. See LICENSE.

const sat = (x: number) => Math.max(0, Math.min(1, x))

// Both bark and stone use the wood branch of maps.js.
export function surfaceNormals(height: Float32Array, normal: Uint8ClampedArray, n: number) {
  for (let j = 0, i = 0; j < n; j++)
    for (let x = 0; x < n; x++, i++) {
      const dx =
        (height[j * n + ((x + n - 1) % n)]! - height[j * n + ((x + 1) % n)]!) * n * 0.008
      const dy =
        (height[((j + n - 1) % n) * n + x]! - height[((j + 1) % n) * n + x]!) * n * 0.008
      const f = 127 / Math.hypot(dx, dy, 1)
      normal[i * 4] = 128 + dx * f
      normal[i * 4 + 1] = 128 + dy * f
      normal[i * 4 + 2] = 128 + f
      normal[i * 4 + 3] = 255
    }
}

// Compare the height with the surrounding surface at three physical scales.
// The toroidal addressing matches texture wrapping, including the four corners.
export function bakeCavities(height: Float32Array, orm: Uint8ClampedArray, n: number) {
  const mask = n - 1
  const steps = [1, Math.max(2, n >> 8), Math.max(4, n >> 6)]
  for (let y = 0, i = 0; y < n; y++) {
    for (let x = 0; x < n; x++, i++) {
      const h = height[i]!
      let occlusion = 0
      for (let k = 0; k < 3; k++) {
        const d = steps[k]!
        const near =
          (height[y * n + ((x - d) & mask)]! +
            height[y * n + ((x + d) & mask)]! +
            height[((y - d) & mask) * n + x]! +
            height[((y + d) & mask) * n + x]!) *
          0.25
        occlusion += sat(((near - h) * n * 0.013) / d) * 0.22
      }
      orm[4 * i] = orm[4 * i]! * (1 - occlusion)
    }
  }
}
