import { expect, test } from "vitest";
import type { CompressedArrayTexture } from "three/webgpu";
import { snowJunction } from "../materials/snowJunctionFixture.ts";
import { SnowTrackOwner } from "./snowTrackOwner.ts";

test("a junction prepared before the first draw uploads both road strips with it", () => {
  const owner = new SnowTrackOwner(1);
  const ground = { tops: snowJunction(), baseAt: () => 0 };
  try {
    // No renderer consumes the pending layers while the scene is loading.
    const queued = () => (owner.bindings.atlas.value as CompressedArrayTexture).layerUpdates?.size ?? 0;
    for (let i = 0; i < 2000 && !owner.ready; i++) {
      const before = queued();
      owner.update(ground, true, 0, 0);
      expect(queued() - before).toBeLessThanOrEqual(1);
    }
    expect(owner.ready).toBe(true);
    const atlas = owner.bindings.atlas.value as CompressedArrayTexture;
    const pending = [...atlas.layerUpdates];
    expect(pending).toEqual(expect.arrayContaining([0, 1, 2]));
    // Every level of a queued layer is there: the smallest is the layer's mean.
    const levels = atlas.mipmaps as unknown as { data: Uint8Array; width: number }[];
    expect(levels.map(({ width }) => width)).toEqual([512, 256, 128, 64, 32, 16, 8, 4, 2, 1]);
    for (const layer of [0, 2]) {
      const size = 512 * 512 * 4, first = levels[0]!.data.subarray(layer * size, (layer + 1) * size);
      let red = 0;
      for (let i = 0; i < size; i += 4) red += first[i]!;
      expect(Math.abs(levels[9]!.data[layer * 4]! - red / (size / 4))).toBeLessThan(4);
    }
    atlas.clearLayerUpdates();
    owner.update(ground, true, 0, 0);
    expect(atlas.layerUpdates.size).toBe(0);
  } finally {
    owner.dispose();
  }
});
