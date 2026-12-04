# Offroad Test

The engine's off-road test project (plan phase 8, decision F8-I): terrain
deformation and vehicle damage are tried here, and the phase 8 gate runs here.

```powershell
npm run forge -- dev --project samples/offroad
```

`content/levels/offroad-test` is Forge WebGL's off-road test world: a
256 × 256 m terrain whose dirt road runs along +Z through a mud, a snow and a
sand patch. The third-person character starts beside the Doruk K-180 from the
`vehicles` pack: walk up, press E to get in, W / S / A / D to drive, Space for
the handbrake, E again to get out.

## Acceptance runs

- For wheel ripples, drive toward +Z from the spawn, then turn toward +X after
  the crate. **Wheel Ripple Puddle** is at X 10, Z −82 and starts full.
- The World Environment starts clear. Run one scenario at a time in a development
  Play tab's browser console. Drive on the dirt road to compare live snow with the
  painted snow patch. As the dirt road gets wet, it blends toward its mud profile.

  | Scenario | Command |
  | --- | --- |
  | Live snow cover | `__forgeDev.setSurface({ snowCoverage: 1, snowDepth: 0.2, wetness: 0 })` |
  | Wet dirt | `__forgeDev.setSurface({ snowCoverage: 0, snowDepth: 0, wetness: 1 })` |
  | Headlights | `__forgeDev.setHour(22)` |

- At night, steer while looking at the ground ahead of the truck. The two
  headlight beams should move and turn with it. The crate on the road, the
  wall and the dent panel provide separate damage cases. [Vehicle contract](../../docs/reference/vehicle/DORUK_K180_V2.md)

The level is generated. Do not edit it by hand: change
`tools/world/offroadTestWorld.ts` and run `npm run world:offroad`; a test
checks the committed files against the generator.
