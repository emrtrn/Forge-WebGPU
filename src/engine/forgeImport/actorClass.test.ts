import { describe, expect, test } from "vitest";
import { convertForgeActorClass, type ActorClassTargets } from "./actorClass.ts";
import { forgeAssetId } from "./ids.ts";

const ID = forgeAssetId("bp");
const TARGETS: ActorClassTargets = {
  model: (id) => (id.startsWith("no-") ? null : forgeAssetId(id)),
  idleClip: (id) => (id === "wolf" ? "Idle" : ""),
};
const mesh = (id: string, assetId: string, props: Record<string, unknown> = {}, parent = "root", component = "StaticMeshComponent") =>
  ({ id, component, props: { assetId, ...props }, parent });
const actor = (components: unknown[], extra: Record<string, unknown> = {}) =>
  ({ schema: 1, type: "actor", name: "BP", variables: [], components: [{ id: "root", component: "Transform", props: {} }, ...components], ...extra });
const convert = (raw: unknown) => convertForgeActorClass(raw, ID, TARGETS);

describe("convertForgeActorClass", () => {
  test("bare transforms fold into the meshes under them; a mesh stays under a mesh", () => {
    const result = convert(actor([
      { id: "pivot", component: "Transform", props: { position: [1, 0, 0], rotation: [0, 90, 0], scale: 2 }, parent: "root" },
      mesh("hut", "hut", { position: [0, 0, 1] }, "pivot"),
      mesh("sign-1", "sign", { position: [0, 3, 0] }, "hut"),
    ]));
    if ("reason" in result) throw new Error(result.reason);
    const { hut, sign_1: sign } = result.document.components as Record<string, any>;
    // The pivot turns +Z to +X and doubles it.
    expect(hut).toMatchObject({ type: "forge.staticMesh@2", parent: null, mesh: forgeAssetId("hut") });
    expect(hut.local.p[0]).toBeCloseTo(3, 5);
    expect(hut.local.p[2]).toBeCloseTo(0, 5);
    expect(hut.local.s).toEqual([2, 2, 2]);
    expect(sign).toMatchObject({ parent: "hut", local: { p: [0, 3, 0], r: [0, 0, 0, 1], s: [1, 1, 1] } });
  });

  test("a skeletal mesh stands in its idle clip; variables are named", () => {
    const result = convert(actor([mesh("body", "wolf", { scale: [0.24, 0.24, 0.24] }, "root", "SkeletalMeshComponent")], { variables: [{ key: "selectionRadius" }] }));
    expect(result).toMatchObject({
      document: { id: ID, name: "BP", components: { body: { type: "forge.skeletalMesh@1", model: forgeAssetId("wolf"), clip: "Idle" } } },
      variables: ["selectionRadius"],
    });
  });

  test("an actor that would come out wrong is refused with its reason", () => {
    expect(convert(actor([]))).toEqual({ reason: "nothing to show" });
    expect(convert(actor([mesh("body", "no-model")]))).toEqual({ reason: "body: no model no-model" });
    expect(convert(actor([mesh("body", "guard", { materialSlot: "m" })]))).toEqual({ reason: "body: materialSlot" });
    expect(convert(actor([{ id: "lamp", component: "LightComponent", props: {} }]))).toEqual({ reason: "component LightComponent" });
    expect(convert(actor([mesh("body", "hut")], { eventBindings: [{}] }))).toEqual({ reason: "script: eventBindings" });
  });
});
