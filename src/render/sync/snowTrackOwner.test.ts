import { expect, test } from "vitest";
import type { DataArrayTexture } from "three/webgpu";
import { snowJunction } from "../materials/snowJunctionFixture.ts";
import { SnowTrackOwner } from "./snowTrackOwner.ts";

test("a junction prepared before the first draw uploads both road strips with it", () => {
  const owner = new SnowTrackOwner(1);
  const ground = { tops: snowJunction(), baseAt: () => 0 };
  try {
    // No renderer consumes the pending layers while the scene is loading.
    for (let i = 0; i < 2000 && !owner.ready; i++) owner.update(ground, true, 0, 0);
    expect(owner.ready).toBe(true);
    const atlas = owner.bindings.atlas.value as DataArrayTexture;
    const pending = [...atlas.layerUpdates];
    expect(pending).toEqual(expect.arrayContaining([0, 1, 2]));
    atlas.clearLayerUpdates();
    owner.update(ground, true, 0, 0);
    expect(atlas.layerUpdates.size).toBe(0);
  } finally {
    owner.dispose();
  }
});
