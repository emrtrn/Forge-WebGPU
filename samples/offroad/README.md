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

The level is generated. Do not edit it by hand: change
`tools/world/offroadTestWorld.ts` and run `npm run world:offroad`; a test
checks the committed files against the generator.
