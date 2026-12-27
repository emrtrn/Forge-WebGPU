import assert from "node:assert/strict";
import { test } from "vitest";
import { linearTint, resolvePlantAppearance, seasonBlend, type PlantResponseProfile } from "./plantResponse.ts";
import { farPlantSeason } from "./farPlantSeason.ts";

const PROFILE: PlantResponseProfile = {
  habit: "deciduous",
  spring: { foliage: 0.8, tint: "#9ccf6a" },
  summer: { foliage: 1, tint: "#ffffff" },
  autumn: { foliage: 0.7, tint: "#d98b3a" },
  winter: { foliage: 0, tint: "#ffffff" },
  windFlex: 1.2,
  snow: { wood: 0.6, leaf: 0.8 },
  wetness: 0.5,
};
const dry = { snowCoverage: 0, wetness: 0 };

test("no WES: the summer target, dry and snowless (the base look)", () => {
  assert.deepEqual(resolvePlantAppearance(PROFILE, null), { foliage: 1, blossom: 0, fruit: 0, dry: 0, tint: [1, 1, 1], snowWood: 0, snowLeaf: 0, wet: 0, windFlex: 1.2, translucency: 1, crownDepth: 1 });
});

test("a season change mixes the two targets by WES progress; reached, it is the target", () => {
  const half = resolvePlantAppearance(PROFILE, { season: "winter", seasonFrom: "autumn", seasonProgress: 0.5, surface: dry });
  assert.equal(half.foliage, 0.35);
  const autumn = linearTint("#d98b3a");
  half.tint.forEach((channel, i) => assert.ok(Math.abs(channel - (autumn[i]! + 1) / 2) < 1e-12));
  assert.equal(resolvePlantAppearance(PROFILE, { season: "winter", surface: dry }).foliage, 0);
  // The same state gives the same answer: nothing is drawn at random per frame.
  assert.deepEqual(
    resolvePlantAppearance(PROFILE, { season: "spring", seasonFrom: "winter", seasonProgress: 0.25, surface: dry }),
    resolvePlantAppearance(PROFILE, { season: "spring", seasonFrom: "winter", seasonProgress: 0.25, surface: dry }),
  );
});

test("evergreen keeps its leaves in winter; snow and wetness are independent of the season", () => {
  const evergreen = resolvePlantAppearance({ ...PROFILE, habit: "evergreen" }, { season: "winter", surface: { snowCoverage: 0.5, wetness: 1 } });
  assert.equal(evergreen.foliage, 1);
  assert.equal(evergreen.snowWood, 0.3);
  assert.equal(evergreen.snowLeaf, 0.4);
  assert.equal(evergreen.wet, 0.5);
  // A snowless winter and spring with snow left (PV-WES-04).
  assert.equal(resolvePlantAppearance(PROFILE, { season: "winter", surface: dry }).snowLeaf, 0);
  assert.ok(resolvePlantAppearance(PROFILE, { season: "spring", surface: { snowCoverage: 0.6, wetness: 0 } }).snowWood > 0);
});

test("blossom and fruit follow season progress even on evergreens and are absent without targets", () => {
  const state = { season: "summer", seasonFrom: "spring", seasonProgress: 0.5, surface: dry } as const;
  const profile = {
    ...PROFILE, habit: "evergreen",
    blossom: { spring: 1, summer: 0.25, autumn: 0, winter: 0 },
    fruit: { spring: 0, summer: 0.5, autumn: 1, winter: 0.25 },
  } as const;
  const { foliage, blossom, fruit } = resolvePlantAppearance(profile, state);
  assert.deepEqual([foliage, blossom, fruit], [1, 0.625, 0.25]);
  const old = resolvePlantAppearance(PROFILE, state);
  assert.deepEqual([old.blossom, old.fruit], [0, 0]);
});

test("herb drying follows season progress and uses summer without WES", () => {
  const herb = { enabled: true, dryColor: "#c2a671", dry: { spring: 0, summer: 0.25, autumn: 0.75, winter: 1 } };
  const profile = { ...PROFILE, herb };
  for (const season of ["spring", "summer", "autumn", "winter"] as const) {
    assert.equal(resolvePlantAppearance(profile, { season, surface: dry }).dry, herb.dry[season]);
  }
  assert.equal(resolvePlantAppearance(profile, { season: "winter", seasonFrom: "autumn", seasonProgress: 0.5, surface: dry }).dry, 0.875);
  assert.equal(resolvePlantAppearance(profile, null).dry, 0.25);
  const winter = { season: "winter", surface: dry } as const;
  assert.equal(resolvePlantAppearance(PROFILE, winter).dry, 0);
  assert.equal(resolvePlantAppearance({ ...profile, herb: { ...herb, enabled: false } }, winter).dry, 0);
});

test("linearTint decodes sRGB and refuses anything else", () => {
  assert.deepEqual(linearTint("#ffffff"), [1, 1, 1]);
  assert.deepEqual(linearTint("#000000"), [0, 0, 0]);
  assert.deepEqual(linearTint("red"), [1, 1, 1]);
});

test("paint and herbs use the same season clock, including clamped and missing progress", () => {
  const herb = { enabled: true, dryColor: "#a8935f", dry: { spring: 0.12, summer: 0, autumn: 0.45, winter: 0.8 } };
  for (const [seasonProgress, expected] of [[-1, 0.45], [0.5, 0.625], [2, 0.8], [NaN, 0.45]] as const) {
    const state = { season: "winter", seasonFrom: "autumn", seasonProgress, surface: dry } as const;
    assert.equal(seasonBlend(state).amount(herb.dry), expected);
    assert.equal(resolvePlantAppearance({ ...PROFILE, herb }, state).dry, expected);
  }
  assert.equal(seasonBlend({ season: "winter", seasonFrom: "summer" }).amount(herb.dry), 0.8);
  assert.equal(seasonBlend(null).amount(herb.dry), 0);
});

test("far tint keeps its summer colour, loses bare crowns and dries herbs without changing rock", () => {
  const color = [0.17, 0.17, 0.17] as const;
  const herb = { enabled: true, dryColor: "#ff0000", dry: { spring: 0, summer: 0, autumn: 0.5, winter: 1 } };
  const resolve = farPlantSeason(color, [
    { weight: 0.5, color, response: PROFILE, crown: true },
    { weight: 0.25, color, response: { ...PROFILE, habit: "evergreen", herb } },
    { weight: 0.25, color },
  ]);
  assert.deepEqual(resolve(null), { color, strength: 1 });
  assert.deepEqual(resolve({ season: "summer" }), resolve(null));
  assert.equal(resolve({ season: "winter", seasonFrom: "summer", seasonProgress: 0.5 }).strength, 0.75);
  const winter = resolve({ season: "winter" });
  assert.equal(winter.strength, 0.5);
  assert.ok(Math.abs(winter.color[0] - 0.585) < 1e-6);
  assert.equal(winter.color[1], 0.085);
});
