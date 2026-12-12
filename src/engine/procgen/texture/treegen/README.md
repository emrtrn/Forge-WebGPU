# ProcThreeTree material source

These files use ProcThreeTree v2.4.0, commit `0aaa342b00cbe9ac9fd698a60811272d1f5fe778`. The original MIT notice is in [LICENSE](LICENSE). [Source release](https://github.com/SamG-Coder/ProcThreeTree/releases/tag/v2.4.0)

- `bark.ts` keeps `barkField`, `paintBark` and their local helpers from `src/bark.js`. `noise.ts` keeps `noiseSource` from `src/noise.js`. `random.ts` extracts `random` from `src/rules.js`. The port adds TypeScript types and changes import paths.
- `stoneField.ts` keeps `stoneField` and the six padded charts from `src/rocks/field.js`. `stone.ts` keeps `paintStone` and its inclusion helper from `src/rocks/material.js`. The port uses a plain direction buffer in place of three's vector and keeps the atlas layout.
- `maps.ts` extracts the normal loop and `bakeCavities` from `src/maps.js`. Bark and stone both use the source's wood coefficient, `0.008`. The buffers keep clamped-byte writes and float32 height samples.
- The recipe adapters supply resolved inputs and byte views for Forge's existing encoder. `color.ts` preserves the original sRGB tint round trip.
