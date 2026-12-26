import assert from "node:assert/strict";
import { DirectionalLight, PointLight, SpotLight, type Light } from "three/webgpu";
import { test } from "vitest";
import { BATCHED_LIGHTS, BatchedLightsNode } from "./batchedLights.ts";

const key = (node: BatchedLightsNode, lights: Light[]) => node.setLights(lights).getCacheKey(true);

test("lights without shadows come, go and are replaced without a new material key", () => {
  const node = new BatchedLightsNode(), sun = new DirectionalLight();
  sun.castShadow = true;
  const before = key(node, [sun]);
  assert.equal(key(node, [sun, new SpotLight(), new SpotLight(), new PointLight()]), before);
  assert.equal(key(node, [sun, new SpotLight()]), before);
  assert.deepEqual(node.getBuiltinLights(), [sun]);
  assert.equal(node.getLights().length, 2);
});

test("a shadow-casting light keeps its own node; lights over the capacity grow it", () => {
  const node = new BatchedLightsNode(), sun = new DirectionalLight(), lamp = new SpotLight();
  const before = key(node, [sun]);
  lamp.castShadow = true;
  assert.notEqual(key(node, [sun, lamp]), before);
  assert.deepEqual(node.getBuiltinLights(), [sun, lamp]);
  const many = Array.from({ length: BATCHED_LIGHTS + 1 }, () => new PointLight());
  const grown = key(node, [sun, ...many]);
  assert.notEqual(grown, before);
  assert.equal(key(node, [sun]), grown);
});

test("two scenes never share a key: their arrays are different uniforms", () => {
  const sun = new DirectionalLight();
  assert.notEqual(key(new BatchedLightsNode(), [sun]), key(new BatchedLightsNode(), [sun]));
});
