import assert from "node:assert/strict";
import { test } from "vitest";
import { BRIDGE_PARTS, normalizeRoadStructureSet, roadStructureAssetIds } from "./roadStructureSet.ts";

test("a structure set keeps its assets, and a bridge style needs every part", () => {
  const stone = Object.fromEntries(BRIDGE_PARTS.map((part) => [part, `ast_${part}`]));
  const set = { materials: { stone: "ast_a" }, bridges: { stone } };
  assert.deepEqual(normalizeRoadStructureSet(set, "s"), set);
  assert.equal(roadStructureAssetIds(normalizeRoadStructureSet(set, "s")).length, 10);
  const { Rail: _, ...short } = stone;
  assert.throws(() => normalizeRoadStructureSet({ bridges: { stone: short } }, "s"), /stone\.Rail is missing/);
  assert.throws(() => normalizeRoadStructureSet({ materials: { gold: "ast_a" } }, "s"), /gold/);
  assert.throws(() => normalizeRoadStructureSet({ bridges: { steel: stone } }, "s"), /steel/);
});
