import { describe, expect, test } from "vitest";
import * as sdk from "./index.ts";

describe("@forge/sdk", () => {
  test("the runtime surface is exactly the listed names", () => {
    expect(Object.keys(sdk).sort()).toEqual([
      "ActorMotionKey",
      "AudioServiceKey",
      "CameraServiceKey",
      "CharacterMovementKey",
      "CheckpointKey",
      "CrowdServiceKey",
      "DamageServiceKey",
      "DataAssetsKey",
      "InputServiceKey",
      "InteractionKey",
      "LocomotionAnimationKey",
      "NavigationServiceKey",
      "PerceptionServiceKey",
      "PhysicsServiceKey",
      "PlayerServiceKey",
      "PlayerViewKey",
      "SDK_VERSION",
      "SkeletalClipsKey",
      "SkeletalMeshServiceKey",
      "TICK_GROUPS",
      "TerrainGroundKey",
      "TimeControlKey",
      "UiServiceKey",
      "VehicleEntryKey",
      "VehicleServiceKey",
      "WorldEnvironmentServiceKey",
      "actorRef",
      "array",
      "assetRef",
      "bool",
      "color",
      "createId",
      "createServiceKey",
      "defineAssetType",
      "defineBehavior",
      "defineComponent",
      "defineFeature",
      "defineGameModule",
      "defineJsonAssetType",
      "defineSaveState",
      "defineSubsystem",
      "enumOf",
      "isId",
      "num",
      "object",
      "resolveBlendSpaceWeights",
      "text",
      "transform",
      "vec2",
      "vec3",
      "vec4",
    ]);
  });

  test("a game can define a component, a feature and its module with it alone", () => {
    const Cargo = sdk.defineComponent("mygame.cargo", 1, { mass: sdk.num({ min: 0, default: 100 }) });
    const feature = sdk.defineFeature({ id: "mygame.cargo", components: [Cargo] });
    const module = sdk.defineGameModule({ id: "mygame.main", features: [feature] });
    expect(module.features[0]?.components[0]?.name).toBe("mygame.cargo");
  });

  test("a game can define a JSON asset type with an optional colour", () => {
    const Recipe = sdk.defineJsonAssetType("mygame.recipe", 1, {
      suffix: ".recipe.json",
      fields: { tint: sdk.color({ default: null }), yield: sdk.num({ min: 1, default: 1 }) },
    });
    const feature = sdk.defineFeature({ id: "mygame.recipes", assetTypes: [Recipe] });
    expect(feature.assetTypes[0]?.name).toBe("mygame.recipe");
    expect(Recipe.schema).toBe("mygame.recipe/1");
  });
});
