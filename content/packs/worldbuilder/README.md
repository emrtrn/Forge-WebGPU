# World Builder pack

World Builder's default content (plan 2b `tools/world`, user decision
2026-11-12). A project that builds random worlds picks it in
`forge.project.json` with `"contentPacks": ["worldbuilder"]`; a brief refers
to these files by their asset index label, `engine:content/packs/worldbuilder/…`.

The pack requires the starter pack (`forge.pack.json`: its terrain layer
materials, trees and rocks live there), so a project picks both:
`"contentPacks": ["starter", "worldbuilder"]`; `forge check` reports one
that does not, and the editor's World Builder window adds them.

- `structures/`: materials and packed textures for bridges, walls, barriers, culverts and steps.
- `covers/*.cover.json`: the six ground cover presets of Forge WebGL (forest,
  meadow, farmland, steppe, desert, alpine), as `forge.groundCover` data
  documents. The content is Forge's but for the paint layers' materials,
  which are the starter pack's material GUIDs (phase 3 step 8, user decision
  2026-11-13), and their plants. A plant can name a starter recipe
  (`plants[].recipe`) or a foliage type (`plants[].foliageType`).
  Forest scatters mature and young cypresses, oak stumps, fallen pine logs,
  broken birch branches, leaves, cones, twigs and pebble clusters from PG6.
  A cover's
  `lakeEcosystem.profile` is the starter lake ecosystem profile World Builder
  gives every lake it makes (PLE-08; forest: `TemperateForestLake`); a brief's
  `cover.lakeEcosystem` names another or `"none"`.
  `riverEcosystem.profile` does the same for every river with bars and cut banks
  (a brief with `riverBeds: 2`, which new worlds write): Forest Creek, Mountain
  River or Temperate River, unless `cover.riverEcosystem` says otherwise.
  A brief with `lakeShores: 1` (new worlds write it) gives its lakes small bays
  along the shore; without it a rebuild keeps the outline as it was.
- `profiles/neutral.regionprofile.json`: a culture-neutral region profile,
  the random world's default. Region profiles of a game live in the game's
  repository.
  Its `roadVariants` swap road sections by ground cover (`covers`) and landform
  (`landforms`): mountain worlds take the narrower `MountainAsphalt`.
- `profiles/*-v1.geology.json` defines candidate spacing, footprint, rock and
  soil weights, and placement exclusion for Rugged and Terraced. A brief with
  geology records the profile file, profile version, generator version and
  character. Keep released profile files and versions available for rebuilds.
  Neutral uses the existing brief and build path.
  Version 2 profiles terrace the heightfield along broad strata belts and cut
  branching gullies that widen downstream. Both run before roads are routed,
  with clearance around water and reserved ground.

World Builder previews the same base paint lattice as the build. Its geology
overlay shows paint ellipses, bench footprints and gully centrelines. The build
adds road and pad paint over that lattice and queries the CPU exclusion mask for
automatic scatter. In an existing level, recorded heights and paint are the
source for surface queries.

Use `world:brief -- --project <project> --brief <brief> --out <fresh-level-folder>`
to compare a regeneration while preserving the source level and its edits.
World Builder also defaults to a separate level when a geology build would
replace terrain or objects in the open level.
