# anatolian-town

Buildings, fences and street furniture of an Anatolian mountain town, for World Builder (buildings plan PB2, PB4). Add `anatolian-town` to `contentPacks` (with `worldbuilder`): new random worlds then take `profiles/anatolian-town.regionprofile.json`, and every building role is filled from the recipes here. A project without the pack keeps the coloured boxes.

- `styles/`: two building styles (`TownTimber`: stone, plaster, timber, pantiles; `TownConcrete`: render, concrete, flat tiles) and their five materials.
- `recipes/`: twelve building recipes and, in the folder beside each, its generated models (28 in all): houses, flats, shops, workshops, a hall and a school, on rectangular, L, T and U plans, with shop fronts, awnings and porches. One settlement draws at most 20 of them. A recipe's `rooms` say which rooms show behind its windows (a school's classrooms, a barn's hay); the pictures come from Forge-Assets `InteriorLibrary/AnatolianTown` through `textures/T_Interiors.ktx2`.
- `fences/`: fence styles (`forge.fenceStyle`): how a fence is built, while its points and height stand in its actor. Three rails, planks, a rendered or a stone base with an iron railing, a stone wall under pantiles; `Handrail` is for steps. Pick one in a Structure's Fence Style, or Add Actor > Shapes > Fence.
- `props/`: street furniture recipes (`forge.propRecipe`) and their models: lantern post, settlement and street signs (blank), power pole, bollard, litter bin, bench, electric cabinet, a garden arbour (4 × 3 m) and a stack of crates. World Builder places the lamp, the signs and the bin; the rest are placed by hand.
- `plants/`: what grows in the gardens: apple and plum trees and the grape vine over the arbour (`forge.treeRecipe`), vegetable beds of cabbage, pole beans and leeks (`forge.grassRecipe`, one plant is the whole 4 × 2 m bed). The vine stands at the arbour's own place and turn.
- `styles/TownStreet*` with `M_Street*`: the buildings' own surfaces with a higher wear limit, for fences and furniture: the buildings' limit does not show on a 2 cm bar.
- `profiles/`: the region profile, over World Builder's neutral one (`base`): the roles' recipes, plaster colours, fence styles and street furniture. `housing` lists a settlement type's homes from the centre outwards with their share: a town has timber houses in its centre and flats round them.
- `textures/`: made by `tools/building-surfaces`.

After changing a recipe: `npm run forge -- generate --pack anatolian-town --recipe content/packs/anatolian-town/recipes/<name>.buildingrecipe.json --force` (furniture: `props/<name>.proprecipe.json`; plants: `plants/<name>.treerecipe.json` or `.grassrecipe.json`). Fences are made when they are drawn; they have no models.
