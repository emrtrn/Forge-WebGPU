import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "vitest";
import { normalizeComponent, normalizeJsonAsset } from "../../core/index.ts";
import { riverEcosystemRules } from "../../engine/water/ecosystem/riverEcosystemRules.ts";
import { createRiverEcosystemLayers } from "./editorRiver.ts";
import { RiverEcosystem, RiverEcosystemProfileAssetType } from "./schema.ts";

const profileText = (name: string) => readFileSync(`content/packs/starter/ecosystems/${name}.riverecosystem.json`, "utf8");

test("the four starter rivers compile identically with schema defaults and with the original fields alone", () => {
  const original = { enabled: true, seed: 42, bankWidth: 5 };
  const data = normalizeComponent(RiverEcosystem, { type: "forge.riverEcosystem@1", ...original }, { strict: true }).value!;
  for (const name of ["RiverSedge", "MountainRiver", "ForestCreek", "TemperateRiver"]) {
    const profile = normalizeJsonAsset(RiverEcosystemProfileAssetType, JSON.parse(profileText(name)), { strict: true });
    assert.deepEqual(profile.issues, []);
    const layers = profile.value!.layers;
    const old = layers.map(({ category: _category, ...layer }) => layer);
    assert.deepEqual(riverEcosystemRules("brook", data, layers), riverEcosystemRules("brook", original, old), name);
  }
});

test("read-only Details can read a changed profile, retry a broken file and use a legacy layer", async () => {
  const text = profileText("RiverSedge"), { id } = JSON.parse(text);
  let file = text;
  const service = createRiverEcosystemLayers(false, async () => file);
  assert.deepEqual(await service.layers(id), [{ id: "sedge", category: "reeds" }]);
  file = "{";
  service.invalidateProfile(id);
  await assert.rejects(service.layers(id));
  file = JSON.stringify({ schema: "forge.riverEcosystemProfile/1", id, layers: [{ id: "fern" }] });
  assert.deepEqual(await service.layers(id), [{ id: "fern", category: "bankPlants" }]);
});
