# vehicles pack

Reference vehicles of the engine (plan phase 8, decision F8-E: a deliberate
exception to "no game content in the engine repository"). Requires `starter`
(engine sound).

- `doruk-k180/`: the Doruk K-180 truck, model v2 remodelled in Forge WebGL
  (`art/vehicles/doruk-k180-v2`, Forge `c7d5da14`): `DorukK180.glb` (wheel
  nodes `Wheel_FL/FR/RL/RR`, sockets), `DorukK180.vehicle.json` (Forge's
  `DorukK180.vehicle.json` values: 4,500 kg, RWD drivetrain) and the actor
  class `DorukK180.json` (vehicle, driving camera, Forge's three-box chassis).
  Its Blender source is Forge-Assets `art/vehicles/doruk-k180/`.

The actor class includes two forward spotlights and the K-180's limited dent
profile. [Doruk K-180 v2 contract](../../../docs/reference/vehicle/DORUK_K180_V2.md)
