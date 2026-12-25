import assert from "node:assert/strict";
import { test } from "vitest";
import { RIPPLE_TILE, riverRippleFilter, riverRippleLevels, riverRippleOffset, RIVER_CALM_LAYER, RIVER_RIPPLE_LAYERS } from "./riverRipples.ts";

const levels = riverRippleLevels();
const rms = (data: Float32Array, channel: number) => {
  let sum = 0;
  for (let i = channel; i < data.length; i += 4) sum += data[i]! ** 2;
  return Math.sqrt(sum / (data.length / 4));
};

test("the ripple tile is level, even in strength and meets itself at its edges", () => {
  const { data } = levels[0]!, size = RIPPLE_TILE;
  for (let c = 0; c < 4; c++) {
    assert.ok(Math.abs(rms(data, c) - 1) < 1e-3);
    assert.ok(Math.abs(levels.at(-1)!.data[c]!) < 1e-3, "no overall tilt");
    let inside = 0, seam = 0;
    for (let y = 0; y < size; y++) {
      seam += (data[(y * size + size - 1) * 4 + c]! - data[y * size * 4 + c]!) ** 2;
      inside += (data[(y * size + 100) * 4 + c]! - data[(y * size + 101) * 4 + c]!) ** 2;
    }
    assert.ok(seam < inside * 2, "a seam no steeper than any other column");
  }
});

test("no single wave carries the tile: that is what drew equal teeth in a reflection", () => {
  const { data } = levels[0]!, size = RIPPLE_TILE;
  for (let c = 0; c < 4; c++) {
    let strongest = 0;
    // Waves straight along the flow, over the whole tile.
    for (let n = 1; n <= 48; n++) {
      let re = 0, im = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const v = data[(y * size + x) * 4 + c]!, a = 2 * Math.PI * n * x / size;
        re += v * Math.cos(a); im += v * Math.sin(a);
      }
      strongest = Math.max(strongest, 2 * (re * re + im * im) / size ** 4);
    }
    assert.ok(strongest < 0.06, `channel ${c}: ${strongest}`);
  }
});

test("the filter says how much slope the averaged levels lost", () => {
  for (const [layer, channel] of [[RIVER_RIPPLE_LAYERS[0]!, 0], [RIVER_RIPPLE_LAYERS[2]!, 2]] as const) {
    const { power, gain, offset } = riverRippleFilter(layer);
    for (let level = 1; level < 6; level++) {
      const { size, data } = levels[level]!;
      const kept = Math.min(1, Math.max(0, (size / 2.5) ** power * gain - offset));
      const real = (rms(data, channel) ** 2 + rms(data, channel + 1) ** 2) / 2;
      assert.ok(Math.abs(kept - real) < 0.2, `level ${level}: ${kept} / ${real}`);
    }
  }
});

test("a layer's place stays inside its tile and moves at its speed", () => {
  for (const layer of [...RIVER_RIPPLE_LAYERS, RIVER_CALM_LAYER]) {
    const a = riverRippleOffset(layer, 1.2, 5999), b = riverRippleOffset(layer, 1.2, 5999.01);
    assert.ok([...a, ...b].every((v) => v >= 0 && v < 1));
    const step = (i: number) => { const d = b[i as 0 | 1] - a[i as 0 | 1]; return (d - Math.round(d)) * layer.size / 0.01; };
    const speed = Math.hypot(step(0), step(1)), wanted = Math.hypot(layer.carried * 1.2 + layer.own, layer.across);
    assert.ok(layer.carried ? Math.abs(speed - wanted) < 0.02 : speed < 0.15);
  }
});
