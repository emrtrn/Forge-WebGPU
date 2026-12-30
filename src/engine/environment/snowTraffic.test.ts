import { bakeLaneStrips } from "./snowTrackMap.ts";
import assert from "node:assert/strict";
import { test } from "vitest";
import { pathProfile, wheelLines, type SnowUseProfile } from "../terrain/snowUse.ts";
import { freshCover, SNOW_TRAFFIC, snowTrackReader, wornSnowTracks } from "./snowTraffic.ts";
import { walkBand } from "./snowWalk.ts";
import { ploughedSnow, SNOW_PLOUGH_MAX_RISE } from "./snowPlough.ts";

function road(lanes = 2, laneWidth = 3.5, centre = 0): SnowUseProfile {
  return { lanes, laneWidth, centre, half: lanes * laneWidth / 2, path: false, walks: [null, null] };
}
const clear = { amount: 1, fresh: 0, thaw: 0 };
const street = road();
const use = { profile: 1, across: 1, along: 0, framed: true, traffic: .9, churn: 0 };
const read = snowTrackReader(), map = { strips: bakeLaneStrips(), tiles: [] };

test("baked traffic keeps the packed floor, quiet snow, and the three wetness regimes", () => {
  const tracks = { rut: 1, light: 0, grain: .5, side: 0 };
  const out = { depth: 0, pressed: 0, wet: 0, slush: 0, bare: 0 };
  for (const [depth, traffic, amount] of [[.3, .9, 0], [.3, 0, 1], [.03, .9, 1], [.01, .5, 1]] as const) {
    assert.deepEqual(wornSnowTracks(depth, { ...use, traffic }, street, tracks, { ...clear, amount }, out),
      { depth, pressed: 0, wet: 0, slush: 0, bare: 0 });
  }
  for (const [traffic, between] of [[.2, .03], [.5, .33], [.9, .8]] as const) {
    const lane = { ...use, traffic };
    const middle = wornSnowTracks(.3, lane, street, { ...tracks, rut: 0 }, clear, out);
    assert.ok(Math.abs(middle.pressed - between) < .025);
    let wet = 0;
    for (let i = 0; i < 100; i++) {
      wornSnowTracks(.3, lane, street, { ...tracks, grain: i / 100 }, clear, out);
      assert.ok(out.depth >= .03 && out.wet + out.slush <= 1);
      wet += out.wet;
    }
    assert.ok(traffic === .2 ? wet < 10 : traffic === .5 ? wet > 25 && wet < 65 : wet > 85, String(wet));
  }
  assert.equal(wornSnowTracks(.3, use, street, tracks, clear, out).depth, .03);
  const soft = wornSnowTracks(.9, { ...use, traffic: .2 }, street, { ...tracks, rut: -.15 }, clear, out);
  assert.ok(soft.depth > .9 && soft.depth <= .94);
});
function at(across: number, profile = street, depth = .3, along = 0, traffic = .9, wear = clear) {
  return read(map, depth, { ...use, across, along, traffic }, profile, across, along, wear);
}

test("the plough leaves packed grooves and a loose bank only on busy roads", () => {
  const wheel = { depth: 0, packing: 0 };
  const sample = (across: number) => read(map, .3, { ...use, across }, street, across, 0, clear, wheel);
  assert.ok(Math.abs(ploughedSnow(.3, use, street, clear) - .05) < 1e-9);
  assert.ok(Math.abs(ploughedSnow(.3, { ...use, traffic: .45, fade: .5 }, street, clear) - .175) < 1e-9);
  assert.equal(sample(1), .03);
  assert.equal(wheel.packing, 1);
  const crest = sample(3.85);
  assert.ok(crest > .5 && crest < .7);
  assert.equal(wheel.packing, 0);
  const edge = { ...use, across: 3.85 };
  assert.ok(ploughedSnow(.3, { ...edge, churn: 1 }, street, clear) < .051);
  assert.equal(ploughedSnow(.3, edge, street, { ...clear, amount: 0 }), .3);
  for (const point of [use, edge]) {
    assert.equal(ploughedSnow(.3, { ...point, traffic: .5 }, street, { ...clear, amount: 2 }), .3);
    for (const p of [road(1, 2.5, 1), pathProfile(2)]) assert.equal(ploughedSnow(.3, point, p, clear), .3);
  }
  for (const sign of [-1, 1]) for (let i = 0; i < 200; i++) {
    const along = i * .05;
    let last = .3;
    for (let j = 100; j >= 54; j--) {
      const y = at(sign * j * .05, street, .3, along);
      assert.ok(Math.abs(y - last) < .25);
      last = y;
    }
  }
});

test("fresh snow preserves tyre grooves and both sidewalks but still fills standalone paths", () => {
  const paved: SnowUseProfile = { ...street, walks: [[3.8, 5.8], [3.8, 5.8]] };
  for (const traffic of [.2, .5, .9]) for (const x of [1, 1.75, -4.8, 4.8]) {
    for (const depth of [.1, .3, .6]) {
      const worn = at(x, paved, depth, 7, traffic);
      assert.ok(worn < depth);
      for (const fresh of [.65, 1]) {
        const now = at(x, paved, depth, 7, traffic, { ...clear, fresh });
        if (traffic === .9 && x === 1.75) assert.ok(now > worn && now < .05);
        else assert.equal(now, worn);
      }
    }
  }
  const path = pathProfile(1.2);
  const groove = .3 - at(0, path, .3, 7);
  assert.ok(groove > .1 && .3 - at(0, path, .3, 7, .9, { ...clear, fresh: 1 }) <= groove * .1 + 1e-12);
  for (const t of [0, .2, 1]) {
    assert.equal(freshCover(t, 0), 0);
    assert.equal(freshCover(t, 1), 1);
  }
  assert.equal(freshCover(.2, .6), 1);
  assert.ok(freshCover(.9, .6) < .2);
});

test("thaw opens even thin snow along busy lines", () => {
  const thaw = { ...clear, thaw: .6 };
  for (const [profile, x] of [[street, 1], [pathProfile(1.2), 0]] as const) {
    for (const depth of [.025, .3]) assert.equal(at(x, profile, depth, 7, .9, thaw), SNOW_TRAFFIC.bareDepth);
  }
  for (const x of [1.75, 4]) assert.equal(at(x, street, .3, 7, .9, thaw), at(x, street, .3, 7));
  let last = at(-3.6, street, .3, 7, .9, thaw);
  for (let i = -3600; i <= 3600; i++) {
    const depth = at(i / 1000, street, .3, 7, .9, thaw);
    assert.ok(Math.abs(depth - last) < .02);
    last = depth;
  }
});

test("traffic leaves thin snow, unused roads and unpublished maps exactly as found", () => {
  for (const [profile, amount] of [[street, 0], [pathProfile(1.2), 0], [undefined, 1]] as const) {
    assert.equal(read(map, .3, use, profile, 0, 0, { ...clear, amount }), .3);
  }
  assert.equal(at(1, street, .3, 0, 0), .3);
  assert.equal(at(5), .3);
  assert.equal(read(map, .3, { ...use, framed: false, across: 4 }, street, 1, 1, clear), .3);
  for (const depth of [0, .019, .03]) assert.equal(at(1, street, depth), depth);
  assert.equal(read(null, .3, use, street, 1, 1, clear), .3);
});

test("a walking band wanders within both kerbs and grows deeper and wider with use", () => {
  const out = { pressed: 0, slush: 0 };
  const depth = (u: number, along: number, traffic: number) => {
    walkBand(u, .9, along, traffic, false, 0, out);
    return .3 - .27 * out.pressed;
  };
  let alongStep = 0, acrossStep = 0;
  for (let i = 0; i <= 800; i++) {
    const y = i * .05;
    assert.equal(depth(0, y, 0), .3);
    for (const sign of [-1, 1]) {
      assert.equal(depth(sign * .9, y, .9), .3);
      assert.equal(depth(sign, y, .9), .3);
    }
    let quiet = 0, busy = 0;
    for (let j = -18; j <= 18; j++) {
      const x = j * .05, d = depth(x, y, .9);
      if (d < .2) busy++;
      if (depth(x, y, .2) < .2) quiet++;
      alongStep = Math.max(alongStep, Math.abs(d - depth(x, y + .05, .9)));
      // The 8 cm kerb fade is steeper than the band. Resolve it at 2.5 mm.
      let last = d;
      for (let k = 1; k <= 20; k++) {
        const next = depth(x + k * .0025, y, .9);
        acrossStep = Math.max(acrossStep, Math.abs(next - last));
        last = next;
      }
    }
    assert.ok(busy > quiet && depth(0, y, .9) < depth(0, y, .2));
  }
  assert.ok(alongStep < .02 && acrossStep < .02);
});

test("walks leave the lane depths intact and need a map but no tyre data", () => {
  const paved: SnowUseProfile = { ...street, walks: [[3.8, 5.8], [3.8, 5.8]] };
  for (const x of [1, 1.75, 2.83, 3.27]) {
    assert.equal(at(x, paved, .3, 7, .5), at(x, street, .3, 7, .5));
  }
  for (const x of [3.6, 3.8]) assert.ok(at(x, paved) > .5);
  for (const x of [5.8, 6]) assert.equal(at(x, paved), .3);
  assert.ok(Math.abs(at(4.8, paved) - .1056) < 1e-9);
  assert.notEqual(at(5.4, paved), at(-5.4, paved));
  for (const [profile, across] of [[paved, 4.8], [pathProfile(1.2), 0]] as const) {
    const point = { ...use, across };
    assert.equal(read(null, .3, point, profile, 0, 0, clear), .3);
    assert.equal(read(map, .3, point, profile, 0, 0, { ...clear, amount: 0 }), .3);
    assert.equal(at(across, profile, .3, 0, 0), .3);
    const snow = wornSnowTracks(.3, point, profile, { rut: 1, light: 1, grain: 1, side: 0 }, clear,
      { depth: 0, pressed: 0, wet: 0, slush: 0, bare: 0 });
    assert.ok(snow.depth < .2 && snow.slush > 0 && !snow.wet);
    assert.equal(at(across, profile), snow.depth);
  }
});

test("busy lines stay packed through the wander, while quiet lines and lane centres keep more snow", () => {
  for (let z = -45; z <= 45; z += .75) {
    for (const line of wheelLines(street, 1)) {
      const busy = at(line, street, .3, z);
      assert.ok(busy < .06 && at(line, street, .3, z, .2) > busy);
    }
    assert.ok(at(1.75, street, .3, z) > .03 && at(0, street, .3, z) > .03);
  }
  const mouth = read(map, .3, { ...use, framed: false, churn: 1 }, street, 2, 4, clear);
  assert.ok(mouth > .03 && mouth < .05);
});

test("a narrow lane fades at its edges and a split track leaves the centre bare of wear", () => {
  const narrow = road(1, 1.2), farm = road(1, 2.5, 1);
  const quiet = (x: number) => at(x, narrow, .3, 0, .5);
  assert.ok(quiet(.5) < quiet(.36));
  assert.equal(quiet(.6), .3);
  for (const line of wheelLines(farm, 0)) assert.ok(at(line, farm) < .06);
  for (const x of [-.5, 0, .5]) assert.equal(at(x, farm), .3);
});

test("depth is bounded and continuous through lane boundaries, road edges, gaps and first packing", () => {
  for (const p of [street, road(3, 2.25), road(1, 1.2), road(1, 2.5, 1)]) {
    for (const depth of [.02, .03, .3, .9]) {
      let previous = depth;
      for (let x = -p.half - 1.4; x <= p.half + 1.4; x += .001) {
        const y = at(x, p, depth, 7);
        const bank = !p.centre && Math.abs(x) >= p.half - .22;
        assert.ok(y >= Math.min(depth, .03) && y <= depth + .04 + (bank ? SNOW_PLOUGH_MAX_RISE : 0));
        assert.ok(Math.abs(y - previous) < .02 * depth + 1e-9);
        previous = y;
      }
    }
  }
  for (const x of [1, 1.5, 1.75]) {
    assert.ok(Math.abs(at(x, street, .030001) - at(x, street, .029999)) <= .000003);
  }
});
