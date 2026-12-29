# building-surfaces

Builds the surfaces of `content/packs/anatolian-town` (buildings plan PB2, §6.5). Not part of any gate; run it only to change a texture.

1. Put the 1K PNG maps of these [Poly Haven](https://polyhaven.com) materials (CC0) in one folder outside the repository, named `<id>_Diffuse.png`, `<id>_nor_gl.png`, `<id>_arm.png`: `stone_wall`, `painted_plaster_wall`, `patterned_clay_plaster`, `plastered_wall`, `concrete_wall_008`, `rough_wood`, `weathered_brown_planks`, `clay_roof_tiles_02`, `roof_09`.
2. `python -X utf8 tools/building-surfaces/atlas.py <that folder> <png folder>` composes the atlases (numpy, Pillow). Where each band and plain colour lies is read from the pack's `*.buildingstyle.json`.
3. What weathering uncovers (PB3b): the maps `<id>_Diffuse.png`, `<id>_nor_gl.png`, `<id>_Displacement.png` of `brick_wall_006`, `stone_wall`, `rough_wood`, `rust_coarse_01`, `rough_linen` (the weave of awnings, PB5), and `python -X utf8 tools/building-surfaces/wear.py <that folder> <png folder>`.
4. `node tools/building-surfaces/pack.ts <png folder> [name…]` writes the KTX2 textures and the `M_*` materials. It rewrites the materials: a value tuned in the editor has to be put into `pack.ts`.

`curtains/` holds the four curtain pictures, generated with Codex for this project.
