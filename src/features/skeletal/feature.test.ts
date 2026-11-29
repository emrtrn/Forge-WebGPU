import { expect, test } from "vitest";
import { createSchemaRegistry, installFeatures } from "../../core/index.ts";
import { actorId } from "../../core/level/testKit.ts";
import { SkeletalClipsKey } from "../../engine/animation/skeletalClips.ts";
import { createWorld } from "../../runtime/world.ts";
import feature from "./feature.ts";

test("skeletal playback switches between blends, single clips and authored playback", () => {
  const registry = createSchemaRegistry();
  installFeatures([feature], registry);
  const world = createWorld({ features: [feature], registry, strict: true, resolveClass: () => undefined });
  world.init();
  try {
    const [actor] = world.context.spawnActors([{
      id: actorId("a"), name: "Character", class: null, parent: null, spatiallyLoaded: false,
      transform: { p: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
      components: {},
    }]);
    const id = actor!.id, clips = world.services.require(SkeletalClipsKey);
    const walk = { clip: "Walk", weight: 0.5 };
    clips.play(id, "body", "Idle");
    expect(clips.current(id, "body")).toBe("Idle");
    clips.blend(id, "body", [walk, { clip: "Walk", weight: 0.25 }, { clip: "Run", weight: 0.25 }, { clip: "Jump", weight: NaN }]);
    walk.weight = 1;
    expect(clips.current(id, "body")).toBeUndefined();
    expect(clips.currentBlend(id, "body")).toEqual([{ clip: "Walk", weight: 0.75 }, { clip: "Run", weight: 0.25 }]);

    clips.play(id, "body", "Jump");
    expect(clips.currentBlend(id, "body")).toBeUndefined();
    expect(clips.current(id, "body")).toBe("Jump");
    clips.blend(id, "body", []);
    expect(clips.current(id, "body")).toBeUndefined();
    clips.blend(id, "body", [walk]);
    clips.play(id, "body", null);
    expect(clips.currentBlend(id, "body")).toBeUndefined();
    clips.blend(id, "body", [walk]);
    world.context.destroyActors([id]);
    expect(clips.currentBlend(id, "body")).toBeUndefined();
  } finally {
    world.dispose();
  }
});
