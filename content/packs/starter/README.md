# Starter pack

A content pack: a project picks it in `forge.project.json` with
`"contentPacks": ["starter"]` and reads it from the engine under
`engine:content/packs/starter/`. Nothing is copied into the game and the
editor does not write here (architecture A9).

A pack may refer to engine content and to the packs its `forge.pack.json`
requires, never to another pack (`npm run verify:assets` checks). The
worldbuilder pack requires this one.

- `classes/exponential-height-fog.json`: a height fog actor class.
- `game-modes/`: the engine's ready Game Modes (plan S11), chosen in World
  Settings > Game Mode: `ThirdPerson`, `FirstPerson`, `TopDown`. Their pawns
  are `classes/third-person-character.json` (the TPS pilot's character with
  `forge.thirdPersonController` and `forge.locomotionAnimation`),
  `classes/first-person-character.json` (FPS Sandbox M1's movement values,
  `forge.firstPersonController`) and `classes/top-down-camera.json`
  (`forge.topDownCamera`). A new project's start level uses `ThirdPerson`.
- `characters/UAL1_TPS.glb`: the third-person pawn's model (Quaternius
  Universal Animation Library, CC0; user decision 2026-11-29, plan S11).
- `procgen/rocks/`: prosedürel kaya ön ayarları (vegetation plan PG1, PK6):
  `Stone.surfacetexturerecipe.json` (taş dokuları), `M_Rock.material.json`
  (triplanar + `variation`), `RockAngular` / `RockRounded.rockrecipe.json`;
  `CliffGranite` ve `CliffSandstone` (sol ve sağ uç tarifleriyle birlikte)
  birleşebilen kaya duvarları, `OutcropGranite` ve `OutcropSandstone` kaya
  çıkıntıları, `LedgeGranite` ve `LedgeSandstone` kaya basamakları,
  `ShelfGranite` ve `ShelfSandstone` kaya platformları üretir. Bu tarifler
  üçgen yüzey çarpışması kullanır.
  çıktıları yanlarındaki klasörlerde, `npm run forge -- generate --pack starter
  --recipe <dosya> --force` ile yeniden üretilir (aynı baytlar).
- `procgen/trees/`: prosedürel ağaç ve çalı ön ayarları (vegetation plan PG5b):
  `Broadleaf`, `Maple`, `Birch`, `Oak`, `Poplar`, `Pine`, `Conifer` (ladin),
  `Cypress` (servi, PG6) ve `Hazel` (çalı) `.treerecipe.json`; kabuklar
  `Bark`, `BarkBirch`, `BarkPine`, `BarkSmooth.surfacetexturerecipe.json` ve
  `M_Bark*.material.json`. LOD GLB'leri meshopt'lu (kullanıcı kararı 2026-11-25).
- `procgen/deadwood/`: `OakStump`, `PineFallenLog` ve `BirchBrokenBranch`
  bağlı ağacın gövde ölçülerini ve kabuk materyalini kullanır. LOD0'da
  dışbükey çarpışma, kesik yüzeyde prosedürel odun dokusu vardır.
- `procgen/litter/`: `OakFallenLeaves`, `PineCones`, `BirchTwigs` ve
  `RoundedPebbleCluster` bağlı ağaç veya kaya tarifinden türer. Çarpışmasız
  LOD modelleri ve tohum başına bir foliage türü üretir.
- `procgen/grass/`: `MeadowGrass.grassrecipe.json` ve çayır tarifleri; göl
  kıyısı tarifleri `Lake*.grassrecipe.json` (PLE-02: kamış, hasır otu, saz,
  kofa, sarı iris, bataklık nergisi, nemli ot).
- `ecosystems/`: göl ekosistemi profilleri (`*.lakeecosystem.json`, PLE):
  `TemperateForestLake` (PLE-02'de kıyı ve sığ su katmanları).
- `starter-content/`, `DevelopmentContent/`: Forge WebGL assets the engine's
  ported code names by id (World Builder's temporary materials and their
  textures, particle flipbooks, water normal, noise, UI / footstep / impact /
  engine sounds),
  imported with `npm run import:forge -- --forge <Forge public/> --pack starter`
  (plan 2b, user decision 2026-11-12). The list and why each is here:
  `tools/import-forge-webgl/starterSeeds.ts`. Folders keep Forge's paths
  without `assets/`; GUIDs come from the Forge ids, so a second run writes the
  same files. Materials (`*.material.json`, `forge.material`) since phase 3
  step 4: converted with Forge's normaliser, their textures by GUID.

Licences are in each `*.meta.json`. `LicenseRef-forge-unverified` means
Forge never recorded where the asset came from (its manifest text is the
`source.origin`): the user keeps it until their own assets replace it, and it
is not meant for a game. `LicenseRef-forge-project` is the user's own work
(Forge placeholders, ThreeAges, AI-generated textures).
