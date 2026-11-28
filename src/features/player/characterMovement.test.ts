import { expect, test } from "vitest";
import type { Vec3 } from "../../core/index.ts";
import { actorId, levelId } from "../../core/level/testKit.ts";
import { CharacterMovementKey, type CharacterMoveInput } from "../../gameplay/character/characterMovement.ts";
import { bootGame } from "../../runtime/boot.ts";
import physicsFeature from "../physics/feature.ts";
import playerFeature from "./feature.ts";

const PAWN = actorId("a");
const FRAME = 1 / 60;

function box(seed: string, p: Vec3, size: Vec3) {
  return {
    id: actorId(seed), name: `Box ${seed}`, transform: { p },
    components: { collider: { type: "forge.collider@1", size } },
  };
}

async function scene(boxes: ReturnType<typeof box>[], start: Vec3 = [0, 0, 0]) {
  const errors: string[] = [];
  const game = await bootGame({
    features: [physicsFeature, playerFeature],
    strict: true,
    loadLevel: async () => ({ level: {
      schema: "forge.level/1", id: levelId("1"), actors: [...boxes, {
        id: PAWN, name: "Player", transform: { p: start },
        components: { locomotion: { type: "forge.characterMovement@1", walkSpeed: 4.7, maxStepHeight: 0.42 } },
      }],
    } }),
    screen: { info() {}, clear() {}, error({ title, message }) { errors.push(`${title}: ${message}`); } },
    scheduler: { request: () => 1, cancel() {} },
  });
  if (!game) throw new Error(errors.join("\n"));
  const service = game.world.services.require(CharacterMovementKey);
  return {
    feet: () => game.world.context.actor(PAWN)!.transform.p,
    move: (input: CharacterMoveInput) => service.move(PAWN, input, FRAME),
    stop: () => game.stop(),
  };
}

test("walking across two flush colliders keeps speed for ten seconds", async () => {
  const game = await scene([
    box("b", [-20, -0.5, 0], [40, 1, 10]),
    box("c", [20, -0.5, 0], [40, 1, 10]),
  ], [-10, 0, 0]);
  try {
    for (let frame = 1; frame <= 600; frame++) {
      expect(game.move({ x: 1, z: 0 })?.grounded).toBe(true);
      const [x, y] = game.feet();
      expect(x).toBeCloseTo(-10 + frame * FRAME * 4.7, 6);
      expect(y).toBe(0);
    }
  } finally {
    game.stop();
  }
});

test.each([
  { height: 0.42, expectedY: 0.42, progress: 1 },
  { height: 0.60, expectedY: 0, progress: 0.18 },
])("a $height m step resolves at $expectedY m with a 0.42 m limit", async ({ height, expectedY, progress }) => {
  const game = await scene([
    box("b", [0, -0.5, 0], [20, 1, 10]),
    box("c", [2, height / 2, 0], [3, height, 3]),
  ]);
  try {
    for (let frame = 0; frame < 35; frame++) expect(game.move({ x: 1, z: 0 })?.grounded).toBe(true);
    const [x, y] = game.feet();
    expect(y).toBeCloseTo(expectedY);
    if (expectedY > 0) expect(x).toBeGreaterThan(progress);
    else expect(x).toBeCloseTo(progress);
  } finally {
    game.stop();
  }
});

test("a 45 degree approach slides along the wall at ground height", async () => {
  const game = await scene([
    box("b", [0, -0.5, 0], [20, 1, 20]),
    box("c", [0.75, 1.5, 0], [0.5, 3, 20]),
  ]);
  try {
    for (let frame = 0; frame < 60; frame++) game.move({ x: 1, z: -1 });
    const [x, y, z] = game.feet();
    expect(x).toBeCloseTo(0.18);
    expect(y).toBe(0);
    expect(z).toBeCloseTo(-4.7 / Math.SQRT2);
  } finally {
    game.stop();
  }
});

test("a pawn can pass under a low ceiling and can stand only after leaving it", async () => {
  const game = await scene([
    box("b", [0, -0.5, 0], [20, 1, 10]),
    box("c", [2.25, 1.5, 0], [3.5, 0.2, 4]),
  ]);
  try {
    for (let frame = 0; frame < 60; frame++) game.move({ x: 1, z: 0, crouch: true });
    expect(game.feet()[0]).toBeCloseTo(2.6);
    expect(game.move({ x: 0, z: 0 })).toEqual({ grounded: true, crouched: true, height: 1.2 });
    for (let frame = 0; frame < 60; frame++) game.move({ x: 1, z: 0, crouch: true });
    expect(game.move({ x: 0, z: 0 })).toEqual({ grounded: true, crouched: false, height: 1.8 });
  } finally {
    game.stop();
  }
});
