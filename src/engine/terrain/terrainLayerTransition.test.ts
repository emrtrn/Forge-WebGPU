import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeTerrainLayerTransition, normalizeWorldTerrain } from "./terrainDefinition.ts";
import { applyTerrainLayerTransitions } from "./terrainLayerTransition.ts";
import type { TerrainLayerTransition, WorldTerrainDef } from "./terrainTypes.ts";

const EDGE: TerrainLayerTransition = { amount: 0.75, scale: 6, edgeLayer: "soil", edgeWidth: 0.6 };
const LAYERS = [{ id: "rock", transition: EDGE }, { id: "soil" }, { id: "meadow" }];

test("ordered transitions conserve normalized paint, including band paint already present", () => {
  let seed = 2709;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let sample = 0; sample < 500; sample += 1) {
    const layers = LAYERS.map(({ id }, i) => ({
      id, transition: { ...EDGE, amount: random(), edgeWidth: random(), edgeLayer: LAYERS[(i + 1) % LAYERS.length]!.id },
    }));
    const raw = layers.map(() => random());
    const sum = raw.reduce((total, w) => total + w, 0);
    const weights = raw.map((w) => w / sum);
    const noise = layers.map(() => random());
    const adjusted = applyTerrainLayerTransitions(weights, layers, noise);
    assert.ok(adjusted.every((w) => w >= 0 && w <= 1));
    assert.ok(Math.abs(adjusted.reduce((total, w) => total + w, 0) - 1) < 1e-12);
    const sequential = layers.reduce((current, layer, i) => applyTerrainLayerTransitions(
      current, layers.map(({ id }, j) => i === j ? layer : { id }), noise,
    ), weights);
    assert.deepEqual(adjusted, sequential);
  }
});

test("pure paint, zero weight, zero amount and absent transitions are identities", () => {
  const examples = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0.3, 0.7]];
  for (const weights of examples) {
    for (const n of [0, 0.5, 1]) assert.deepEqual(applyTerrainLayerTransitions(weights, LAYERS, [n]), weights);
  }
  const mixed = [0.25, 0.15, 0.60];
  const off = LAYERS.map(({ id }) => ({ id, transition: { ...EDGE, amount: 0 } }));
  assert.deepEqual(applyTerrainLayerTransitions(mixed, off, [1]), mixed);
  assert.deepEqual(applyTerrainLayerTransitions(mixed, LAYERS.map(({ id }) => ({ id })), []), mixed);
});

test("neutral noise gives a monotonic core and the band stays on its outer side", () => {
  const withoutBand = [{ id: "rock", transition: { ...EDGE, edgeWidth: 0 } }, ...LAYERS.slice(1)];
  let previous = 0;
  let peak = { weight: 0, band: 0 };
  for (let i = 0; i <= 100; i += 1) {
    const w = i / 100;
    const weights = [w, (1 - w) * 0.2, (1 - w) * 0.8];
    const [core, soil, meadow] = applyTerrainLayerTransitions(weights, LAYERS, [0.5]);
    assert.ok(core! >= previous);
    previous = core!;
    const band = soil! - meadow! * 0.25;
    if (w >= 0.5 || w === 0) {
      assert.deepEqual([core, soil, meadow], applyTerrainLayerTransitions(weights, withoutBand, [0.5]));
    }
    if (band > peak.band) peak = { weight: w, band };
  }
  assert.ok(peak.weight > 0 && peak.weight < 0.5 && peak.band > 0.3);
  const weights = [0.2, 0.3, 0.5];
  assert.ok(applyTerrainLayerTransitions(weights, LAYERS, [1])[0]! > applyTerrainLayerTransitions(weights, LAYERS, [0])[0]!);
});

test("the terrain definition validates the edge and drops only a missing band layer", () => {
  const def: WorldTerrainDef = {
    schema: 1, type: "worldTerrain", name: "Hill", tileQuads: 64, spacing: 1, tilesX: 1, tilesZ: 1,
    origin: [0, 0, 0], heightMin: -1, heightMax: 1, collision: false, tiles: [],
    layers: LAYERS.map((layer) => ({ ...layer, name: layer.id, color: "#808080" })),
  };
  assert.deepEqual(normalizeWorldTerrain(def).layers[0]?.transition, EDGE);
  const missing = { ...def, layers: def.layers.filter(({ id }) => id !== "soil") };
  assert.deepEqual(normalizeWorldTerrain(missing).layers[0]?.transition, { amount: 0.75, scale: 6, edgeWidth: 0.6 });
  for (const bad of [null, {}, { ...EDGE, amount: -0.1 }, { ...EDGE, amount: 1.1 }, { ...EDGE, amount: "0.7" },
    { ...EDGE, scale: 0.49 }, { ...EDGE, scale: 51 }, { ...EDGE, scale: Infinity },
    { ...EDGE, edgeWidth: -0.1 }, { ...EDGE, edgeWidth: 1.1 }, { ...EDGE, edgeWidth: NaN },
    { ...EDGE, edgeLayer: "rock" }, { ...EDGE, edgeLayer: null }]) {
    assert.throws(() => normalizeTerrainLayerTransition(bad, "rock"), /terrain layer transition/);
  }
});
