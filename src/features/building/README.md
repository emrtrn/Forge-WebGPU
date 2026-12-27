# Building

Prosedürel bina tarifleri (bina planı PB2).

- `schema.ts`: `forge.buildingRecipe@1` (`*.buildingrecipe.json`): ölçü, cephe
  kuralları, açıklıklar, çıkma, balkon, ahşap iskelet, çatı ve prototip listesi.
  `forge.buildingStyle@1` (`*.buildingstyle.json`): üç materyal ve yüzeylerin
  atlastaki yerleri; tarif yüzeyi adıyla anar.
- Üretici `src/engine/procgen/building/`, çıktı `forge generate`
  (`tools/procgen/buildingOutputs.ts`): prototip başına GLB + meta (collision
  kutusu, girişler). Önizleme `src/render/editor/buildingPreview.ts`.
- Motor stil taşımaz: tarif ve stiller içerik paketinde ya da projede
  (`content/packs/anatolian-town`).
