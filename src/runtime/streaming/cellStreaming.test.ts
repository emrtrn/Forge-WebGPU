import { describe, expect, test } from "vitest";
import { actorId } from "../../core/level/testKit.ts";
import { RenderReadinessKey } from "../../engine/world/renderReadiness.ts";
import { CellStreamingKey } from "./cellStreaming.ts";
import { bootGame } from "../boot.ts";
import { CELLS, harness, ids } from "./cellStreamingKit.ts";

describe("cell streaming in the running game (phase 5b step 4)", () => {
  test("cells near the source join, far ones stay out; readiness is held while they load", async () => {
    const h = harness();
    const game = (await bootGame(h.options))!;
    expect(ids(game)).toEqual([]);
    await h.run(1);
    expect(h.holds()).toBe(1);
    await h.run(4);
    expect(ids(game)).toEqual(["a", "b"]);
    expect(h.holds()).toBe(0);
    expect(game.world.services.require(CellStreamingKey).snapshot()).toMatchObject({ cells: 2, active: 1, actors: 2 });
    game.stop();
  });

  test("HLOD reuses ready cells until render readiness or cell residency changes", async () => {
    const h = harness();
    const game = (await bootGame(h.options))!;
    const streaming = game.world.services.require(CellStreamingKey);
    let revision = 0, checks = 0;
    let ready = false;
    game.world.services.provide(RenderReadinessKey, {
      get revision() { return revision; },
      isActorReady() { checks += 1; return ready; },
    });
    await h.run(5);
    expect(streaming.isCellActive("0_0")).toBe(false);
    ready = true;
    expect(streaming.isCellActive("0_0")).toBe(true);
    expect(streaming.isCellActive("0_0")).toBe(true);
    expect(checks).toBe(3);

    revision += 1;
    ready = false;
    expect(streaming.isCellActive("0_0")).toBe(false);
    expect(checks).toBe(4);
    ready = true;
    expect(streaming.isCellActive("0_0")).toBe(true);

    h.move(950, 10);
    await h.run(5);
    expect(streaming.isCellActive("0_0")).toBe(false);
    h.move(0, 0);
    await h.run(5);
    ready = false;
    expect(streaming.isCellActive("0_0")).toBe(false);
    expect(checks).toBe(7);
    game.stop();
  });

  test("leaving and coming back several times leaves nothing behind; play state comes back from the ledger", async () => {
    const h = harness();
    const game = (await bootGame(h.options))!;
    await h.run(5);
    const a = game.world.context.actor(actorId("a"))!;
    a.components.c!.hits = 7;
    a.transform = { p: [20, 0, 20], r: [0, 0, 0, 1], s: [1, 1, 1] };
    for (let cycle = 0; cycle < 3; cycle += 1) {
      h.move(950, 10);
      await h.run(5);
      expect(ids(game)).toEqual(["c"]);
      h.move(0, 0);
      await h.run(5);
      expect(ids(game)).toEqual(["a", "b"]);
    }
    const back = game.world.context.actor(actorId("a"))!;
    expect(back.components.c!.hits).toBe(7);
    expect(back.transform.p).toEqual([20, 0, 20]);
    expect(game.world.context.actor(actorId("b"))!.parent).toBe(actorId("a"));
    const streaming = game.world.services.require(CellStreamingKey);
    expect(streaming.snapshot().actors).toBe(2);
    game.stop();
    expect(h.holds()).toBe(0);
  });

  test("a headless boot assembles every cell at once", async () => {
    const h = harness();
    const { streamingSources: _sources, ...headless } = h.options.render!;
    const game = (await bootGame({ ...h.options, render: { ...headless } }))!;
    expect(ids(game)).toEqual(["a", "b", "c"]);
    expect(game.world.services.get(CellStreamingKey)).toBeUndefined();
    game.stop();
  });

});

