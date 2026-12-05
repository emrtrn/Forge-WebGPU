// Sidecar fixtures from Forge WebGL @ forge-webgl-final (04b5fb23).
import assert from "node:assert/strict";
import { test } from "vitest";
import { normalizeJsonAsset, type AssetId, type NumberField, type VectorField } from "../../core/index.ts";
import { deformableAssetFromForge, fractureAssetFromForge, type DamageSidecarRefs } from "../../engine/forgeImport/damageSidecars.ts";
import { deformableDefFromAsset, fractureDefFromAsset } from "../../engine/physics/damageAssets.ts";
import {
  DEFORMABLE_DEFAULTS,
  DEFORMABLE_DETACH_DEFAULTS,
  DEFORMABLE_DETACH_LIMITS,
  DEFORMABLE_LIMITS,
  DEFORMABLE_ZONE_COORDINATE,
  normalizeAssetDeformable,
} from "../../engine/physics/deformable/deformableTypes.ts";
import {
  FRACTURE_DEFAULTS,
  FRACTURE_LIMITS,
  FRACTURE_SUPPORT_LIMITS,
  normalizeAssetFracture,
} from "../../engine/physics/fracture/fractureTypes.ts";
import { DeformableAsset, FractureAsset } from "./schema.ts";

// public/assets/starter-content/StaticMeshes/Destructible/SM_BreakableCrate.fracture.json
const crateSidecar = {
  "version": 1,
  "source": "voronoi",
  "enabled": true,
  "seed": 7,
  "cellCount": 10,
  "pattern": "splinter",
  "grainAxis": "y",
  "grainStretch": 6,
  "density": 450,
  "interiorMaterialId": "m-wood-oak-material",
  "interiorUvScale": 1,
  "breakImpulse": 1500,
  "damageToBreak": null,
  "chunkLifetime": 10,
  "maxActiveChunks": 12,
  "breakEffect": "starter-fx-dust-hit",
  "breakSound": "starter-snd-impact-light",
  "crumbleBelow": 0.03,
  "crumbleEffect": "starter-fx-dust-hit",
  "maxSeparation": 30,
  "sourceHash": "fnv1a:7e214c06"
};

// public/assets/starter-content/StaticMeshes/Destructible/SM_BreakableWall.fracture.json
const wallSidecar = {
  "version": 1,
  "source": "voronoi",
  "enabled": true,
  "seed": 21,
  "cellCount": 24,
  "density": 1800,
  "interiorMaterialId": "starter-mat-concrete",
  "interiorUvScale": 1,
  "breakImpulse": 6000,
  "damageToBreak": null,
  "chunkLifetime": 15,
  "maxActiveChunks": 24,
  "breakEffect": "starter-fx-dust-hit",
  "breakSound": "starter-snd-impact-light",
  "crumbleBelow": 0,
  "crumbleEffect": null,
  "maxSeparation": 40,
  "support": {
    "mode": "anchored",
    "anchors": [],
    "worldSupport": true,
    "damageRadius": 0.8,
    "damageRadiusPerImpulse": 0.0001,
    "damageRadiusMax": 2
  },
  "sourceHash": "fnv1a:7e214c06"
};

// public/assets/starter-content/StaticMeshes/Destructible/SM_DentPanel.deformable.json
const panelSidecar = {
  "version": 1,
  "enabled": true,
  "mode": "impact",
  "dentImpulse": 300,
  "fullImpulse": 6000,
  "radius": 0.5,
  "maxDepth": 0.25,
  "plasticity": 0.6,
  "maxDents": 32,
  "collisionPolicy": "visual_only"
};

// public/assets/vehicles/doruk-k180/doruk-k180_base.deformable.json
const dorukSidecar = {
  "version": 1,
  "enabled": true,
  "mode": "impact",
  "dentImpulse": 600,
  "fullImpulse": 40000,
  "radius": 0.5,
  "maxDepth": 0.08,
  "plasticity": 0.6,
  "maxDents": 32,
  "collisionPolicy": "visual_only",
  "parts": [
    {
      "id": "mirror_left",
      "nodes": [
        "Mirror_L"
      ],
      "zone": {
        "min": [
          1.05,
          1.9,
          1.06
        ],
        "max": [
          1.45,
          2.5,
          1.66
        ]
      }
    },
    {
      "id": "mirror_right",
      "nodes": [
        "Mirror_R"
      ],
      "zone": {
        "min": [
          -1.45,
          1.9,
          1.06
        ],
        "max": [
          -1.05,
          2.5,
          1.66
        ]
      }
    },
    {
      "id": "door_left",
      "nodes": [
        "Door_L"
      ],
      "zone": {
        "min": [
          0.975,
          0.46,
          0.07
        ],
        "max": [
          1.45,
          2.49,
          1.28
        ]
      }
    },
    {
      "id": "door_right",
      "nodes": [
        "Door_R"
      ],
      "zone": {
        "min": [
          -1.45,
          0.46,
          0.07
        ],
        "max": [
          -0.975,
          2.49,
          1.28
        ]
      }
    },
    {
      "id": "front_bumper",
      "nodes": [
        "Front_Bumper"
      ],
      "zone": {
        "min": [
          -1.25,
          0.67,
          2.92
        ],
        "max": [
          1.25,
          1.03,
          3.22
        ]
      }
    },
    {
      "id": "hood",
      "nodes": [
        "Hood"
      ],
      "zone": {
        "min": [
          -1.05,
          1.68,
          1.66
        ],
        "max": [
          1.05,
          2.0,
          3.02
        ]
      }
    },
    {
      "id": "headlight_left",
      "nodes": [
        "Headlight_L"
      ],
      "zone": {
        "min": [
          0.68,
          1.06,
          2.85
        ],
        "max": [
          1.12,
          1.44,
          3.22
        ]
      },
      "alsoDents": [
        "front_grille",
        "turn_signal_left"
      ]
    },
    {
      "id": "turn_signal_left",
      "nodes": [
        "Turn_Signal_L"
      ],
      "zone": {
        "min": [
          0.72,
          1.44,
          2.85
        ],
        "max": [
          1.08,
          1.6,
          3.22
        ]
      },
      "alsoDents": [
        "front_grille",
        "headlight_left"
      ]
    },
    {
      "id": "headlight_right",
      "nodes": [
        "Headlight_R"
      ],
      "zone": {
        "min": [
          -1.12,
          1.06,
          2.85
        ],
        "max": [
          -0.68,
          1.44,
          3.22
        ]
      },
      "alsoDents": [
        "front_grille",
        "turn_signal_right"
      ]
    },
    {
      "id": "turn_signal_right",
      "nodes": [
        "Turn_Signal_R"
      ],
      "zone": {
        "min": [
          -1.08,
          1.44,
          2.85
        ],
        "max": [
          -0.72,
          1.6,
          3.22
        ]
      },
      "alsoDents": [
        "front_grille",
        "headlight_right"
      ]
    },
    {
      "id": "front_grille",
      "nodes": [
        "Grille_Panel"
      ],
      "zone": {
        "min": [
          -1.13,
          1.0,
          2.85
        ],
        "max": [
          1.13,
          1.68,
          3.22
        ]
      },
      "alsoDents": [
        "headlight_left",
        "headlight_right",
        "turn_signal_left",
        "turn_signal_right"
      ]
    },
    {
      "id": "fender_left",
      "nodes": [
        "Fender_FL"
      ],
      "zone": {
        "min": [
          0.7,
          0.46,
          1.1
        ],
        "max": [
          1.45,
          1.74,
          2.97
        ]
      }
    },
    {
      "id": "fender_right",
      "nodes": [
        "Fender_FR"
      ],
      "zone": {
        "min": [
          -1.45,
          0.46,
          1.1
        ],
        "max": [
          -0.7,
          1.74,
          2.97
        ]
      }
    },
    {
      "id": "fuel_tank",
      "nodes": [
        "Fuel_Tank"
      ],
      "zone": {
        "min": [
          0.55,
          0.46,
          -1.25
        ],
        "max": [
          1.45,
          1.25,
          -0.2
        ]
      }
    },
    {
      "id": "tail_lamp_left",
      "nodes": [
        "Tail_Lamp_L"
      ],
      "zone": {
        "min": [
          0.72,
          0.87,
          -3.95
        ],
        "max": [
          1.15,
          1.05,
          -3.75
        ]
      },
      "alsoDents": [
        "rear_bumper"
      ]
    },
    {
      "id": "tail_lamp_right",
      "nodes": [
        "Tail_Lamp_R"
      ],
      "zone": {
        "min": [
          -1.15,
          0.87,
          -3.95
        ],
        "max": [
          -0.72,
          1.05,
          -3.75
        ]
      },
      "alsoDents": [
        "rear_bumper"
      ]
    },
    {
      "id": "rear_bumper",
      "nodes": [
        "Rear_Bumper"
      ],
      "zone": {
        "min": [
          -1.15,
          0.46,
          -3.95
        ],
        "max": [
          1.15,
          1.25,
          -3.75
        ]
      },
      "alsoDents": [
        "tail_lamp_left",
        "tail_lamp_right"
      ]
    },
    {
      "id": "tailgate",
      "nodes": [
        "Tailgate",
        "Cargo_Latch_L",
        "Cargo_Latch_R"
      ],
      "zone": {
        "min": [
          -1.2,
          1.25,
          -3.95
        ],
        "max": [
          1.2,
          2.1,
          -3.6
        ]
      }
    },
    {
      "id": "bed_side_left",
      "nodes": [
        "Wood_Side_Panel_L",
        "Cargo_Stake_L1",
        "Cargo_Stake_L2",
        "Cargo_Stake_L3",
        "Cargo_Stake_L4"
      ],
      "zone": {
        "min": [
          1.1,
          0.46,
          -3.86
        ],
        "max": [
          1.45,
          2.1,
          -0.06
        ]
      }
    },
    {
      "id": "bed_side_right",
      "nodes": [
        "Wood_Side_Panel_R",
        "Cargo_Stake_R1",
        "Cargo_Stake_R2",
        "Cargo_Stake_R3",
        "Cargo_Stake_R4"
      ],
      "zone": {
        "min": [
          -1.45,
          0.46,
          -3.86
        ],
        "max": [
          -1.1,
          2.1,
          -0.06
        ]
      }
    },
    {
      "id": "rigid_core",
      "nodes": [
        "Cabin_Interior",
        "Engine_Block",
        "Chassis_Frame",
        "Windshield",
        "Rear_Window",
        "Bed_Base",
        "Inner_Fender_L",
        "Inner_Fender_R"
      ],
      "zone": {
        "min": [
          0,
          -100,
          0
        ],
        "max": [
          0,
          -100,
          0
        ]
      }
    }
  ],
  "wear": {
    "depth": 0.07,
    "color": [
      0.17,
      0.165,
      0.16
    ],
    "roughness": 0.72,
    "materials": [
      "M_Atlas_Exterior"
    ]
  }
};

const ASSET = "ast_00000000000000000000000000000001";
const MODEL = "ast_00000000000000000000000000000002";
const WOOD = "ast_00000000000000000000000000000003";
const CONCRETE = "ast_00000000000000000000000000000004";
const EFFECT = "ast_00000000000000000000000000000005";
const SOUND = "ast_00000000000000000000000000000006";

const assetIds: Partial<Record<string, AssetId>> = {
  "m-wood-oak-material": WOOD,
  "starter-mat-concrete": CONCRETE,
  "starter-fx-dust-hit": EFFECT,
  "starter-snd-impact-light": SOUND,
};
const refs: DamageSidecarRefs = { model: MODEL, asset: (forgeId) => assetIds[forgeId] ?? null };

function assertNumericField(
  path: string,
  field: NumberField | VectorField<3>,
  limits: readonly [number, number],
  defaultValue: number | readonly number[],
): void {
  assert.deepEqual([field.min, field.max], limits, `${path} bounds`);
  assert.deepEqual(field.default, defaultValue, `${path} default`);
}

test("Fracture asset numeric fields match the engine limits and defaults", () => {
  const fields = FractureAsset.json.fields;
  const { damageToBreak, ...limits } = FRACTURE_LIMITS;
  for (const key of Object.keys(limits) as (keyof typeof limits)[]) {
    assertNumericField(key, fields[key], limits[key], FRACTURE_DEFAULTS[key]);
  }

  // Zero is the asset's off value. The engine clamps active thresholds.
  assertNumericField("damageToBreak", fields.damageToBreak, [0, damageToBreak[1]], FRACTURE_DEFAULTS.damageToBreak ?? 0);
  const values = fractureAssetFromForge({}, refs);
  assert.ok(values);
  assert.deepEqual(fractureDefFromAsset(values), FRACTURE_DEFAULTS);
  assert.equal(fractureDefFromAsset({ ...values, damageToBreak: damageToBreak[0] / 2 }).damageToBreak, damageToBreak[0]);

  const support = fields.support.fields;
  const { anchorCoordinate, ...radiusLimits } = FRACTURE_SUPPORT_LIMITS;
  for (const key of Object.keys(radiusLimits) as (keyof typeof radiusLimits)[]) {
    assertNumericField(`support.${key}`, support[key], radiusLimits[key], FRACTURE_DEFAULTS.support[key]);
  }
  for (const corner of ["min", "max"] as const) {
    assertNumericField(`support.anchors.${corner}`, support.anchors.item.fields[corner], anchorCoordinate, [0, 0, 0]);
  }
});

test("Deformable asset numeric fields match the engine limits and defaults", () => {
  const fields = DeformableAsset.json.fields;
  const { wearDepth, unit, ...dentLimits } = DEFORMABLE_LIMITS;
  for (const key of Object.keys(dentLimits) as (keyof typeof dentLimits)[]) {
    assertNumericField(key, fields[key], dentLimits[key], DEFORMABLE_DEFAULTS[key]);
  }

  const part = fields.parts.item.fields;
  for (const corner of ["min", "max"] as const) {
    assertNumericField(`parts.zone.${corner}`, part.zone.fields[corner], DEFORMABLE_ZONE_COORDINATE, [0, 0, 0]);
  }
  for (const key of Object.keys(DEFORMABLE_DETACH_LIMITS) as (keyof typeof DEFORMABLE_DETACH_LIMITS)[]) {
    assertNumericField(`parts.detach.${key}`, part.detach.fields[key], DEFORMABLE_DETACH_LIMITS[key], DEFORMABLE_DETACH_DEFAULTS[key]);
  }

  const wear = fields.wear.fields;
  // Forge defaults depth and roughness, while the schema supplies an authoring color.
  const engineWear = normalizeAssetDeformable({ wear: { color: wear.color.default, materials: ["Paint"] } })?.wear;
  assert.ok(engineWear);
  assertNumericField("wear.depth", wear.depth, wearDepth, engineWear.depth);
  assertNumericField("wear.roughness", wear.roughness, unit, engineWear.roughness);
  assertNumericField("wear.color", wear.color, unit, [0.17, 0.165, 0.16]);

  const values = deformableAssetFromForge({}, refs);
  assert.ok(values);
  assert.deepEqual(deformableDefFromAsset(values), DEFORMABLE_DEFAULTS);
});

for (const { name, sidecar, material, crumbleEffect } of [
  { name: "SM_BreakableCrate", sidecar: crateSidecar, material: WOOD, crumbleEffect: EFFECT },
  { name: "SM_BreakableWall", sidecar: wallSidecar, material: CONCRETE, crumbleEffect: null },
]) {
  test(`${name} converts to a strict fracture asset and round-trips to the engine`, () => {
    const values = fractureAssetFromForge(sidecar, refs);
    assert.ok(values);
    assert.equal(values.model, MODEL);
    assert.equal(values.damageToBreak, 0);

    const raw = { schema: "forge.fracture/1", id: ASSET, ...values };
    const result = normalizeJsonAsset(FractureAsset, raw, { strict: true });
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.value, { ...raw, bake: null });
    assert.ok(result.value);

    const expected = normalizeAssetFracture(sidecar);
    assert.ok(expected);
    assert.deepEqual(fractureDefFromAsset(result.value), {
      ...expected,
      sourceHash: null,
      interiorMaterialId: material,
      breakEffect: EFFECT,
      breakSound: SOUND,
      crumbleEffect,
    });
  });
}

for (const { name, sidecar } of [
  { name: "SM_DentPanel", sidecar: panelSidecar },
  { name: "doruk-k180_base", sidecar: dorukSidecar },
]) {
  test(`${name} converts to a strict deformable asset and round-trips to the engine`, () => {
    const values = deformableAssetFromForge(sidecar, refs);
    assert.ok(values);
    assert.equal(values.model, MODEL);

    const raw = { schema: "forge.deformable/1", id: ASSET, ...values };
    const result = normalizeJsonAsset(DeformableAsset, raw, { strict: true });
    assert.deepEqual(result.issues, []);
    assert.deepEqual(result.value, raw);
    assert.ok(result.value);

    assert.deepEqual(deformableDefFromAsset(result.value), normalizeAssetDeformable(sidecar));
  });
}

test("Fracture import reports each unresolved reference and drops the legacy bake hash", () => {
  const reports: string[] = [];
  const values = fractureAssetFromForge({
    interiorMaterialId: "missing-material",
    breakEffect: "missing-break-effect",
    breakSound: "missing-sound",
    crumbleEffect: "missing-crumble-effect",
    sourceHash: crateSidecar.sourceHash,
  }, { model: MODEL, asset: () => null, report: (message) => reports.push(message) });

  assert.ok(values);
  assert.equal(values.interiorMaterial, null);
  assert.equal(values.breakEffect, null);
  assert.equal(values.breakSound, null);
  assert.equal(values.crumbleEffect, null);
  assert.equal("sourceHash" in values, false);
  assert.equal(reports.length, 5);
  for (const detail of ["missing-material", "missing-break-effect", "missing-sound", "missing-crumble-effect", crateSidecar.sourceHash]) {
    assert.ok(reports.some((message) => message.includes(detail)), detail);
  }
});

test("Damage sidecar converters reject unsupported legacy data", () => {
  assert.equal(fractureAssetFromForge({ version: 2 }, refs), null);
  assert.equal(deformableAssetFromForge({ collisionPolicy: "update" }, refs), null);
});

test("Deformable conversion restores the off defaults and preserves enabled detach", () => {
  const sidecar = {
    parts: [
      { ...dorukSidecar.parts[0], detach: { impulse: 8000 } },
      dorukSidecar.parts[1],
    ],
  };
  const values = deformableAssetFromForge(sidecar, refs);
  assert.ok(values);
  assert.deepEqual(values.parts[0]?.detach, { ...DEFORMABLE_DETACH_DEFAULTS, enabled: true, impulse: 8000 });
  assert.deepEqual(values.parts[1]?.detach, { ...DEFORMABLE_DETACH_DEFAULTS, enabled: false });
  assert.deepEqual(values.parts[1]?.alsoDents, []);
  const wear = DeformableAsset.json.fields.wear.fields;
  assert.deepEqual(values.wear, {
    enabled: wear.enabled.default,
    depth: wear.depth.default,
    color: wear.color.default,
    roughness: wear.roughness.default,
    materials: wear.materials.default,
  });
  assert.deepEqual(deformableDefFromAsset(values), normalizeAssetDeformable(sidecar));

  const withEmptyWear = deformableDefFromAsset({ ...values, wear: { ...values.wear, enabled: true } });
  assert.equal(withEmptyWear.wear, undefined);
  const withDisabledWear = deformableDefFromAsset({ ...values, wear: { ...values.wear, materials: ["Paint"] } });
  assert.equal(withDisabledWear.wear, undefined);
});
