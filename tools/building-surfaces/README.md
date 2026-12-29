# building-surfaces

Builds the surfaces of `content/packs/anatolian-town` (buildings plan PB2, §6.5). Not part of any gate; run it only to change a texture.

1. Put the 1K PNG maps of these [Poly Haven](https://polyhaven.com) materials (CC0) in one folder outside the repository, named `<id>_Diffuse.png`, `<id>_nor_gl.png`, `<id>_arm.png`: `stone_wall`, `painted_plaster_wall`, `patterned_clay_plaster`, `plastered_wall`, `concrete_wall_008`, `rough_wood`, `weathered_brown_planks`, `clay_roof_tiles_02`, `roof_09`.
2. `python -X utf8 tools/building-surfaces/atlas.py <that folder> <png folder>` composes the atlases (numpy, Pillow). Where each band and plain colour lies is read from the pack's `*.buildingstyle.json`.
3. What weathering uncovers (PB3b): the maps `<id>_Diffuse.png`, `<id>_nor_gl.png`, `<id>_Displacement.png` of `brick_wall_006`, `stone_wall`, `rough_wood`, `rust_coarse_01`, `rough_linen` (the weave of awnings, PB5), and `python -X utf8 tools/building-surfaces/wear.py <that folder> <png folder>`.
4. `node tools/building-surfaces/pack.ts <png folder> [name…]` writes the KTX2 textures and the `M_*` materials. It rewrites the materials: a value tuned in the editor has to be put into `pack.ts`.

`curtains/` holds the four curtain pictures, generated with Codex for this project.

## Interior windows (PB6)

Run `node tools/building-surfaces/preview.ts` from the repository root. It writes a
fresh project in `.forge-cache` and prints the command to open it. In Content,
open **Rooms** or **Shop** and change **Hour** in the recipe preview. In the
Windows level, compare the two placements of Rooms, then look at the shop
on the right. Set the World Environment clock to 12, 20 and 2. Walk past
the windows to see how the furniture moves against the back wall.

`node tools/building-surfaces/preview.ts --town --city` also generates two
World Builder levels under `content/levels`. Either option works alone.
Both use the project's `content/Interiors.regionprofile.json`, which keeps
the Anatolian Town roles and points them at local copies of the recipes.
New worlds made with the editor's ordinary pack selection still use the
pack defaults.

For a hardware WebGPU check, set `$env:FORGE_PROJECT_ROOT` in PowerShell to
the project path printed above and run
`npx.cmd playwright test -c tests/smoke/pb6/playwright.config.ts`.
Screenshots go under `test-results/pb6`. The default smoke port is 5283.

To use this in another project that mounts `anatolian-town`, duplicate
TownConcrete into the project, set `materials.interiorTrim` to
`M_InteriorTrim`, choose the style in a building recipe and regenerate its
models. Keep the ordinary trim assigned for models without open windows.
World Builder needs the regenerated models in its building selection.
Existing GLBs have no `_ROOM` attribute. The interior material uses
`placementColor: "none"` so the instance can carry a room seed alongside wear.
The room box assumes upright buildings at their authored scale.

Run `node tools/building-surfaces/rooms.mjs` to regenerate the original
illustrated atlas, texture metadata and material after changing the artwork
or rebuilding M_BuildingTrim. Rows are living room, kitchen, bedroom and
shop. Columns are back wall, side wall, floor, ceiling, far furniture, near
furniture, drapes and sheers. Each cell contains 224 × 224 pixels plus a
16-pixel extended border on all sides. The last four columns use alpha.
Curtain rows are chosen per opening, independently of the room type.
