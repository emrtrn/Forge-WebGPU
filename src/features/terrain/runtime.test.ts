import { expect, test } from "vitest";
import { actorId, assetId, levelId } from "../../core/level/testKit.ts";
import { NavigationServiceKey } from "../../engine/navigation/worldNavigation.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { TerrainGroundKey } from "../../engine/terrain/terrainGround.ts";
import { createFlatWorldTerrain } from "../../engine/terrain/worldTerrainCreate.ts";
import { bootGame } from "../../runtime/boot.ts";
import navigationFeature from "../navigation/feature.ts";
import physicsFeature from "../physics/feature.ts";
import terrainFeature from "./feature.ts";

test("ground an actor changes is where bodies and paths find it, until the actor goes", async () => {
  const lot = actorId("2"), stander = actorId("3");
  let step = (_time: number): void => {};
  const game = await bootGame({
    strict: true,
    features: [physicsFeature, terrainFeature, navigationFeature],
    screen: { info() {}, clear() {}, error({ message }) { throw new Error(message); } },
    scheduler: { request(frame) { step = frame; return 1; }, cancel() {} },
    headlessTerrain: async () => createFlatWorldTerrain({ name: "Flat", tilesX: 1, tilesZ: 1, tileQuads: 64, spacing: 1, baseHeight: 0 }),
    loadLevel: async () => ({ level: { schema: "forge.level/1", id: levelId("1"), actors: [
      { id: actorId("1"), name: "Terrain", components: { terrain: { type: "forge.terrain@2", parent: null, data: assetId("1") } } },
      { id: lot, name: "Lot", components: {} },
      { id: stander, name: "Stander", transform: { p: [3, 0, 3] }, components: { agent: { type: "forge.crowdAgent@1" } } },
    ] } }),
  });
  try {
    const { context, services } = game!.world;
    const ground = services.require(TerrainGroundKey), physics = services.require(PhysicsServiceKey), navigation = services.require(NavigationServiceKey);
    const below = () => physics.castRay({ origin: [0, 50, 0], direction: [0, -1, 0], distance: 100 })!.point[1];
    let time = 0;
    // The mesh is made on workers in a page and in the frame here: the way is asked for until it answers.
    const way = () => {
      let path = navigation.path([-20, 0, 0], [20, 0, 0]);
      for (let i = 0; i < 200 && path.status === "pending"; i += 1) {
        step(time += 16);
        path = navigation.path([-20, 0, 0], [20, 0, 0]);
      }
      return Math.max(...path.points.map(([, , z]) => Math.abs(z)));
    };
    const standsAt = () => context.actor(stander)!.transform.p[1];
    expect(await navigation.ready()).toBe(true);
    expect(way()).toBeLessThan(1);

    // A lot with gentle sides is walked over.
    ground.change(lot, [{ outline: [[-6, -6], [6, -6], [6, 6], [-6, 6]], height: 1, falloff: 4 }]);
    for (let i = 0; i < 120; i += 1) step(time += 16);
    expect(way()).toBeLessThan(1);
    expect(navigation.path([-20, 0, 0], [0, 1, 0]).points.at(-1)![1]).toBeCloseTo(1, 0);
    expect(standsAt()).toBeCloseTo(1, 2);

    // A block with sides nobody climbs.
    ground.change(lot, [{ outline: [[-6, -6], [6, -6], [6, 6], [-6, 6]], height: 8 }]);
    expect([ground.heightAt(0, 0), below()]).toEqual([8, 8]);
    for (let i = 0; i < 120; i += 1) step(time += 16);
    expect(way()).toBeGreaterThan(6);

    context.destroyActors([lot]);
    expect([ground.heightAt(0, 0), below()]).toEqual([0, 0]);
    expect(ground.heightAt(500, 0)).toBeNull();
    for (let i = 0; i < 120; i += 1) step(time += 16);
    expect(standsAt()).toBeCloseTo(0, 2);
    expect(way()).toBeLessThan(1);
  } finally {
    game?.stop();
  }
});
