import { expect, test } from "vitest";
import { ROAD_STRIP_KINDS as ENGINE_KINDS } from "../../src/engine/procgen/road/roadSection.ts";
import { ROAD_STRIP_KINDS as SCHEMA_KINDS } from "../../src/features/procgen/schema.ts";

// The engine cannot import the schema (layers), so it repeats the strip kinds; the two lists must not drift.
test("the road recipe schema and the section generator know the same strip kinds", () => {
  expect([...ENGINE_KINDS]).toEqual([...SCHEMA_KINDS]);
});
