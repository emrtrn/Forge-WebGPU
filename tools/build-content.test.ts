import { expect, test } from "vitest";
import type { AssetIndex, ContentFile } from "../src/core/index.ts";
import { withoutUnusedLibrary } from "./build-content.ts";

test("a build takes from the local library what the project uses, with what that needs", () => {
  const library = "engine:assets";
  const entries = [["level", "content", "levels/a/level.json"], ["rock", library, "rocks/A/a.glb"], ["stone", library, "rocks/A/a.material.json"],
    ["grain", library, "rocks/A/a.ktx2"], ["other", library, "rocks/B/b.glb"], ["otherStone", library, "rocks/B/b.material.json"]] as const;
  const index = {
    entries: new Map(entries.map(([id, root, path]) => [id, { id, root, path, type: "" }])),
    references: ([["level", "rock"], ["rock", "stone"], ["stone", "grain"], ["other", "otherStone"], ["other", "stone"]] as const).map(([from, target]) => ({ from, target })),
  } as unknown as Pick<AssetIndex, "entries" | "references">;
  const files = [...entries.map(([, root, path]) => ({ root, path })), { root: library, path: "rocks/A/a.glb.meta.json" }, { root: library, path: "rocks/A/a.bin" },
    { root: library, path: "rocks/B/b.glb.meta.json" }, { root: library, path: "README.md" }] as ContentFile[];
  expect(withoutUnusedLibrary(files, index).map(({ path }) => path)).toEqual([
    "levels/a/level.json", "rocks/A/a.glb", "rocks/A/a.material.json", "rocks/A/a.ktx2", "rocks/A/a.glb.meta.json", "rocks/A/a.bin",
  ]);
});
