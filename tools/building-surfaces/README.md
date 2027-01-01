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
New worlds made with the editor's ordinary pack selection use the pack's
own models, which have the same rooms.

For a hardware WebGPU check, set `$env:FORGE_PROJECT_ROOT` in PowerShell to
the project path printed above and run
`npx.cmd playwright test -c tests/smoke/pb6/playwright.config.ts`.
Screenshots go under `test-results/pb6`. The default smoke port is 5283.

The rooms are on in the pack: `TownConcrete` and `TownTimber` name
`M_InteriorTrim` as `materials.interiorTrim`. Clear it in a copy of a style
and regenerate the models to go without. The interior material uses
`placementColor: "none"` so the instance can carry a room seed alongside wear.
The room box assumes upright buildings at their authored scale.

### The rooms

`node tools/building-surfaces/interiors.ts` packs the pictures of
`InteriorLibrary/AnatolianTown` (Forge-Assets repository, `../Forge-Assets`;
`FORGE_ASSETS_ROOT` for another place) into `T_Interiors.ktx2` and rewrites
`M_InteriorTrim` (run it too after rebuilding M_BuildingTrim). `--sheet <png>`
writes the atlas with its colour masks for a look instead.

- A row per room, in the script's `ROOMS`; cells of 384 x 224 with an 8-texel
  gutter: back wall, side wall, floor, ceiling, far furniture, near furniture,
  drapes, sheer. The alpha of the walls, floor and ceiling says which texels the
  shader may repaint per room.
- A style's `interiors` name the rows and what they are used as (`home`, `shop`,
  `work`, `stair`: this sets the lamps' hours). Rows of the same name after one
  another are versions of one room.
- A recipe's `rooms` say which kinds go behind the front, the other walls, the
  shop and the staircase. The plan is made once per wall and holds for every
  storey, so a kitchen stands over a kitchen; the version, wall colour and
  furniture colour change with the storey and the building.

To add a room: put its pictures (same names and sizes) and `prompts.md` in the
library, add a row to `ROOMS`, name it in the styles' `interiors` and in the
`rooms` of the recipes that have it, then run the packer.

### The street

The `Street` level of the preview project has every kind of building on both
sides of a street. `node tools/building-surfaces/preview.ts --into <project>`
writes only that, as `content/levels/PB6` and `content/models/pb6`, into a
project that mounts `anatolian-town`; run again, it overwrites both.
