import assert from "node:assert/strict";
import { test } from "vitest";
import { createCharacterSampler, createTerracedField } from "./geologyRegions.ts";
import { normalizeGeologyProfile, worldGeologySelection } from "./geologyProfile.ts";
import { readFileSync } from "node:fs";

const bounds = { min: [-1024, -1024] as [number, number], max: [1024, 1024] as [number, number] };
// One even hillside in the west, short ridges and hollows in the east.
const height = (x: number, z: number): number => (x < 0 ? 0.18 * x : 14 * Math.sin(x / 25) * Math.sin(z / 25));
const profile = normalizeGeologyProfile(
  JSON.parse(readFileSync("content/packs/worldbuilder/profiles/granite-v5.geology.json", "utf8")).data,
);

test("even slopes lean terraced, broken ground rugged, with a continuous change between", () => {
  const field = createTerracedField(bounds, { height });
  assert.ok(field(-600, 0) > 0.95);
  assert.ok(field(600, 0) < 0.05);
  for (let x = -600; x < 600; x += 8) assert.ok(Math.abs(field(x + 8, 0) - field(x, 0)) < 0.1);
});

test("auto mixes both profiles by place, a fixed character reads its own everywhere", () => {
  const auto = createCharacterSampler(profile, worldGeologySelection("auto", "granite"), bounds, { height });
  const fixed = createCharacterSampler(profile, worldGeologySelection("rugged", "granite"), bounds, { height });
  const density = auto((character) => character.landforms!.bench.density);
  const { rugged, terraced } = profile.characters;
  assert.ok(Math.abs(density(-600, 0) - terraced.landforms!.bench.density) < 0.01);
  assert.ok(Math.abs(density(600, 0) - rugged.landforms!.bench.density) < 0.01);
  assert.equal(fixed((character) => character.landforms!.bench)(-600, 0), rugged.landforms!.bench);
});
