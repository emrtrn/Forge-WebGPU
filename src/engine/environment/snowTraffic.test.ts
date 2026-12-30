import assert from "node:assert/strict";
import { test } from "vitest";
import { pathProfile, wheelLines, type SnowUseProfile } from "../terrain/snowUse.ts";
import { wornSnow } from "./snowTraffic.ts";

function road(lanes = 2, laneWidth = 3.5, centre = 0): SnowUseProfile {
  return { lanes, laneWidth, centre, half: lanes * laneWidth / 2, path: false, walks: [null, null] };
}
const street = road();
const use = { profile: 1, across: 1, along: 0, framed: true, traffic: .9, churn: 0 };
const scratch = { depth: 0, pressed: 0 };
function at(across: number, profile = street, depth = .3, along = 0, traffic = .9) {
  return wornSnow(depth, { ...use, across, along, traffic }, profile, across, along, 1, scratch).depth;
}

test("traffic leaves thin snow, walks, paths and unused roads exactly as found", () => {
  for (const [profile, amount] of [[street, 0], [pathProfile(5), 1], [undefined, 1]] as const) {
    assert.deepEqual(wornSnow(.3, use, profile, 0, 0, amount, scratch), { depth: .3, pressed: 0 });
  }
  assert.equal(at(1, street, .3, 0, 0), .3);
  assert.equal(at(4), .3);
  assert.equal(wornSnow(.3, { ...use, framed: false, across: 4 }, street, 1, 1, 1, scratch).depth, .3);
  for (const depth of [0, .019, .03]) assert.equal(at(1, street, depth), depth);
  assert.equal(scratch.pressed, 0);
});

test("busy lines stay packed through the wander, while quiet lines and lane centres keep more snow", () => {
  for (let z = -45; z <= 45; z += .75) {
    for (const line of wheelLines(street, 1)) {
      const busy = at(line, street, .3, z);
      assert.ok(busy < .06 && at(line, street, .3, z, .2) > busy);
    }
    assert.ok(at(1.75, street, .3, z) > .15 && at(0, street, .3, z) > .15);
  }
  const mouth = wornSnow(.3, { ...use, framed: false, churn: 1 }, street, 2, 4, 1, scratch);
  assert.ok(mouth.depth > .09 && mouth.depth < .23);
});

test("a narrow lane fades at its edges and a split track leaves the centre bare of wear", () => {
  const narrow = road(1, 1.2), farm = road(1, 2.5, 1);
  assert.ok(at(.42, narrow) < at(0, narrow));
  assert.equal(at(.6, narrow), .3);
  for (const line of wheelLines(farm, 0)) assert.ok(at(line, farm) < .06);
  for (const x of [-.5, 0, .5]) assert.equal(at(x, farm), .3);
});

test("depth is bounded and continuous through lane boundaries, road edges, gaps and first packing", () => {
  for (const p of [street, road(3, 2.25), road(1, 1.2), road(1, 2.5, 1)]) {
    for (const depth of [.02, .03, .3, .9]) {
      let previous = depth;
      for (let x = -p.half - .01; x <= p.half + .01; x += .001) {
        const y = at(x, p, depth, 7);
        assert.ok(y >= Math.min(depth, .03) && y <= depth + .04);
        assert.ok(Math.abs(y - previous) < .012);
        previous = y;
      }
    }
  }
  for (const x of [1, 1.5, 1.75]) {
    assert.ok(Math.abs(at(x, street, .030001) - at(x, street, .029999)) <= .000003);
  }
});
