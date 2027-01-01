import { expect, test } from "vitest";
import { roadSection, type RoadRecipeInput } from "../procgen/road/roadSection.ts";
import { mouthWater, roadDrainage } from "./roadDrainage.ts";
import type { SnowMouth } from "./snowTurns.ts";
import { snowUseProfile, SnowUseProfiles } from "./snowUse.ts";

const street: RoadRecipeInput = {
  carriageway: { lanes: 2, laneWidth: 3.25, centre: 0, crown: .02, material: "asphalt" },
  left: [
    { kind: "gutter", width: .3, height: 0, material: "stone" },
    { kind: "kerb", width: .15, height: .12, material: "stone" },
    { kind: "sidewalk", width: 1.8, height: .12, material: "paving" },
  ],
  right: [], mirror: false, edge: { width: .35, embed: .05, lift: .02 },
  module: { length: 8, ringSpacing: 1 }, paintMargin: .5,
};

test("a shared stone slot still has a gutter and kerb, and the opposite edge has neither", () => {
  const [left, right] = roadDrainage(roadSection(street))!;
  expect(left).toEqual({ inner: 3.25, low: 3.55, kerb: expect.closeTo(3.7), walk: 5.5, foot: 1 });
  expect(right).toEqual({ inner: 2.95, low: 3.25, kerb: 3.25, walk: 0, foot: .97 });
  const direct = roadSection({ ...street, right: [street.left[2]!] });
  expect(roadDrainage(direct)![1]).toEqual({ ...right, walk: 5.05, foot: 1 });
});

test("loose, rutted, soft and split carriageways keep world-space water", () => {
  for (const change of [{ loose: true }, { relief: { ruts: 0, width: 0, depth: 0, centre: 0, bumps: .1 } },
    { soil: { wet: null, softDepth: .1 } }, { centre: 1 }]) {
    const section = roadSection({ ...street, carriageway: { ...street.carriageway, ...change } });
    expect(roadDrainage(section)).toBeNull();
    expect(snowUseProfile(section)).not.toHaveProperty("drainage");
  }
});

test("a gutter change alone gets a separate profile", () => {
  const profiles = new SnowUseProfiles();
  const plain = snowUseProfile(roadSection({ ...street, left: [] }));
  const gutter = snowUseProfile(roadSection({ ...street, left: street.left.slice(0, 1) }));
  expect(profiles.add(plain)).toBe(1);
  expect(profiles.add(gutter)).toBe(2);
  expect(profiles.add(plain)).toBe(1);
});

test("a gutter gives way to the mouth's water beside the opening only", () => {
  // The through road runs along z, the side road leaves it along x.
  const approach = (half: number, sign: number, along: number, point: readonly [number, number], tangent: readonly [number, number]) =>
    ({ profile: { half }, along, sign, frames: [{ point, tangent }] });
  const mouth = { at: [0, 0, 50], bank: 1, from: 44, to: 56, half: 3.25,
    through: approach(3.25, 0, 50, [0, 50], [0, 1]), approach: approach(2.5, 1, 8, [8, 50], [1, 0]) } as unknown as SnowMouth;
  const share = (across: number, along: number) => mouthWater([mouth], [across, along], { across, along, half: 3.25 });
  expect([share(3.25, 42.5), share(3.25, 43.25), share(3.25, 50), share(4, 57.5)]).toEqual([0, .5, 1, 0]);
  expect([share(-3.25, 50), share(0, 50), share(3.25, 40)]).toEqual([0, 0, 0]);
  const side = (d: number) => mouthWater([mouth], [8 + d, 50], { across: 0, along: 8 + d, half: 2.5 });
  expect([side(0), side(3)]).toEqual([1, 0]);
});
