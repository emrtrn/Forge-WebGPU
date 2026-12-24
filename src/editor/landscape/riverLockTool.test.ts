import { expect, test } from "vitest";
import type { ActorId } from "../../core/index.ts";
import { IDENTITY_MAT4 } from "../../engine/math/affine.ts";
import type { RiverLock } from "../../engine/water/ecosystem/riverLocks.ts";
import { createRiverLockTool } from "./riverLockTool.ts";

test("river lock picks a visible instance once per click and rejects a miss or retired result", () => {
  const actor: ActorId = "act_brook";
  const value = { enabled: true, profile: "main", seed: 1, locks: [] as readonly RiverLock[] };
  const edits: string[] = [], warnings: string[] = [];
  let version = 1, cages = 0, solid = 20, change: (() => void) | undefined;
  const tool = createRiverLockTool({
    selected: () => [actor], version: () => version, take() {}, name: id => id,
    status: (message, tone) => { if (tone === "warning") warnings.push(message); },
    viewport: {
      pointerRay: x => ({ origin: [x, 10, 0], direction: [0, -1, 0] }),
      raycast: () => ({ distance: solid, point: [0, 0, 0], actor: "act_wall", normal: null }),
      setFoliageSelection: items => { cages = items.length; },
    },
    near({ visit }) {
      visit({ min: [-1, 0, -1], max: [1, 1, 1], matrix: IDENTITY_MAT4, layer: "tree",
        foliageType: "oak", ground: -1, lock: value.locks[0]?.id });
      change?.();
    },
  });
  tool.bind({ actor, key: "eco", profile: "main", value: () => value, commit(label, locks) {
    edits.push(label);
    value.locks = locks;
  } });
  const event = { pointerId: 1, button: 0, ctrlKey: false, shiftKey: false, altKey: false, clientX: 0, clientY: 0 };
  tool.toggle();
  tool.pointerMove(event);
  expect(cages).toBe(1);
  tool.pointerDown(event);
  expect(value.locks).toMatchObject([{ layer: "tree", foliageType: "oak", ground: -1, position: [0, 0, 0] }]);
  tool.pointerDown(event);
  expect(value.locks).toEqual([]);
  tool.pointerDown({ ...event, clientX: 4 });
  solid = 5;
  tool.pointerDown(event);
  expect(warnings).toHaveLength(2);
  solid = 20;
  change = () => { version++; };
  tool.pointerDown(event);
  change = () => { value.seed++; };
  tool.pointerDown(event);
  expect(edits).toEqual(["Lock Instance", "Unlock Instance"]);
  expect(tool.stop()).toBe(true);
  expect(cages).toBe(0);
});
