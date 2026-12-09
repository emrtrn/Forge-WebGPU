import { describe, expect, test } from "vitest";
import type { PlainActor } from "../../core/index.ts";
import { PhysicsRuntimeKey } from "../../engine/physics/physicsService.ts";
import { bootGame } from "../../runtime/boot.ts";
import { ACTOR_CHUNK, CellStreamingKey } from "../../runtime/streaming/cellStreaming.ts";
import { actor, CELLS, components, harness, ids } from "../../runtime/streaming/cellStreamingKit.ts";
import physics from "./feature.ts";
import shape from "../shape/feature.ts";

describe("cell streaming with colliders", () => {
  test("dense cell collider churn waits for fixed steps and a re-entry preserves resident actors", async () => {
    const root = actor("a", 10, 10);
    const dense: PlainActor[] = [root, ...Array.from({ length: ACTOR_CHUNK * 2 }, (_, index) => {
      const child = actor((256 + index).toString(16), index % 8, 0, "a");
      return { ...child, components: { ...child.components, shape: { type: "forge.shape@1" as const, primitive: "cube", collision: true } } };
    })];
    const h = harness({ ...CELLS, "0_0": dense });
    const game = (await bootGame({ ...h.options, features: [components, physics, shape] }))!;
    try {
      const streaming = game.world.services.require(CellStreamingKey);
      const runtime = game.world.services.require(PhysicsRuntimeKey);
      const count = () => ids(game).filter((name) => name !== "c").length;
      const loadedColliders = () => dense.flatMap(({ id }) => [...runtime.ids(id)]).length;
      await h.run(5, 0);
      expect(count()).toBe(ACTOR_CHUNK);
      expect(loadedColliders()).toBe(ACTOR_CHUNK - 1);
      expect(streaming.isAreaActive([10, 10], 1)).toBe(false);

      await h.run(8);
      expect(count()).toBe(dense.length);
      expect(loadedColliders()).toBe(dense.length - 1);
      expect(streaming.isAreaActive([10, 10], 1)).toBe(true);
      const parent = game.world.context.actor(root.id)!;
      const child = dense.at(-1)!;
      game.world.context.actor(child.id)!.components.c!.hits = 5;

      h.move(950, 10);
      await h.run(1, 0);
      expect(count()).toBe(dense.length - ACTOR_CHUNK);
      expect(loadedColliders()).toBe(dense.length - ACTOR_CHUNK - 1);
      expect(game.world.context.actor(root.id)).toBe(parent);
      expect(streaming.isAreaActive([10, 10], 1)).toBe(false);
      expect(streaming.snapshot().queued).toBeGreaterThan(0);
      await h.run(4, 0);
      expect(count()).toBe(dense.length - ACTOR_CHUNK);

      h.move(0, 0);
      await h.run(8);
      expect(count()).toBe(dense.length);
      expect(game.world.context.actor(root.id)).toBe(parent);
      expect(game.world.context.actor(child.id)?.components.c?.hits).toBe(5);
      expect(loadedColliders()).toBe(dense.length - 1);
      expect(streaming.isAreaActive([10, 10], 1)).toBe(true);

      h.move(950, 10);
      await h.run(10);
      expect(ids(game)).toEqual(["c"]);
      expect(loadedColliders()).toBe(0);
      expect(streaming.snapshot().queued).toBe(0);
      expect(h.holds()).toBe(0);
    } finally {
      game.stop();
    }
  });
});

