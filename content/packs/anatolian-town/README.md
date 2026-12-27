# anatolian-town

Buildings of an Anatolian mountain town, for World Builder (buildings plan PB2). Add `anatolian-town` to `contentPacks` (with `worldbuilder`): new random worlds then take `profiles/anatolian-town.regionprofile.json`, and every building role is filled from the recipes here. A project without the pack keeps the coloured boxes.

- `styles/`: two building styles (`TownTimber`: stone, plaster, timber, pantiles; `TownConcrete`: render, concrete, flat tiles) and their five materials.
- `recipes/`: seven building recipes and, in the folder beside each, its generated models (19 in all).
- `profiles/`: the region profile, over World Builder's neutral one (`base`): only the roles' recipes and plaster colours.
- `textures/`: made by `tools/building-surfaces`.

After changing a recipe: `npm run forge -- generate --pack anatolian-town --recipe content/packs/anatolian-town/recipes/<name>.buildingrecipe.json --force`.
