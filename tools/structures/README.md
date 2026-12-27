# PRI.10e bridge kits

From the repository root with Blender 5.2 and Python 3, run

```powershell
$blender = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe'
& $blender --background --factory-startup --python-exit-code 1 --python tools/structures/bridgeKit.py
python -B tools/structures/bridgeCheck.py
& $blender --background --factory-startup --python-exit-code 1 --python tools/structures/bridgeShots.py
```

The check reads the GLBs and sidecars. The shots need the local 1k PNGs in
`.forge-cache/road-surfaces` and go to `.forge-cache/bridge-shots`.
Append `-- Stone` or `-- timber-water` to render a subset.

## Placement

Use `bridgeKit.layout` as the reference. Units are metres, +Y up, +Z along the
road. The road owns the driving surface. The deck ends at −0.03 and its collision
at −0.085. Supports reach −7. Use positive scales and half-turns about Y.

- Bays are 10 m concrete, 8 m stone and 4 m timber. Divide length minus 6 m
  into equal bays, rounding the nominal count to nearest, ties up. Put unscaled
  piers at internal bay joints. Each abutment runs 3 m inward from its end.
- Mids are 2 m wide. Each edge covers 0.5 m inside the clear line. Outboard
  deck widths are 0.56, 0.56 and 0.44 m respectively. Rotate left edges.
  At the near end use L at −X and R at +X. Swap L/R and rotate at the far end.
- Round (W − 1) / 2 to nearest, ties up. For 3.5 < W < 4 the prescribed
  count gives one strip above 1.25 scale. Two strips would be below 0.75.
  Geometry still joins, but this interval needs a scale exception in PRI.10f.
- Each RailEnd occupies 0.32 m. Fit the 2 m Rail modules in the remaining
  length. Rotate the entire left run. Terminals are symmetric about local
  Z = 0.16, so place at the lower Z of each terminal interval on the right
  and the higher Z on the left. No overlap with the repeating modules.

## Model asset IDs

| Part | Concrete | Stone | Timber |
|---|---|---|---|
| BayMid | ast_61d81a04c9664b46aca3aa8ce2b7d970 | ast_7de76f39e1164f60915a06b4bf61a298 | ast_5e510f65c1e04daca39fa8daeecf95f9 |
| BayEdge | ast_20f3a3117406444bb972f8df4d4f71c0 | ast_55099f528d254b0aab004ac9ae7a1ea8 | ast_31f514e176e243be95c17c5ccb40f4ee |
| PierMid | ast_2692f35534e04783b5ad60c745931d83 | ast_9031e57c0549477d90a37ea10074ae7f | ast_35a1f31061914192b763f2b9ea799191 |
| PierEdge | ast_bef2dba9f25e49c9921162f1d356143b | ast_9604cc23bb254087b5e84e5970eef3e0 | ast_767405547a97406a82367095e4d5a373 |
| EndMid | ast_73698b06e1644c1ebd1f12cc2d86941c | ast_7e92e03cdfaa45ac9d883a051ec552fa | ast_c469f4a18ec842b89bbf0b954295b7b9 |
| EndEdgeL | ast_6cfe1151d2b54570b453dae43deae729 | ast_9bdb90a6ed8d41cd99e3ed1cef41ac30 | ast_fab5e6a06fff4cd09ce6f81defbf62f7 |
| EndEdgeR | ast_b48f0ce733934fbabfb3e10bd64936d9 | ast_939a84c473654888902e8684e00b143c | ast_9b72ecb9097543208fe1a510ebe07f51 |
| Rail | ast_4941a3758737470191cbfa0b04f78943 | ast_f981d99f045d4cc4bd63777399f7c61a | ast_cb496cbe15854f3a876f98511dafde7d |
| RailEnd | ast_8a0bef94f43c4b43b6c4a7c26f6b587b | ast_2c4f84eba9fe4bd3bb8a997e68e612e9 | ast_8af5c4cab2224174aa280743a9354a63 |
