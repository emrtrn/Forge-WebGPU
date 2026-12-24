# Model Ghost

Modelin yarı saydam, renklendirilmiş önizlemesi: bir şey nerede duracak, durabilir mi.

- `schema.ts`: `forge.modelGhost@1`, uzamsal bileşen: model, renk, rengin payı,
  opaklık. Renk alanları her karede okunur; oyun canlı bileşeni yazarak değiştirir.
- `render.ts`: modelin parçaları, materyallerinin saydam kopyasıyla
  (`render/materials/ghostMaterial.ts`). Önce yalnız derinlik yazılır, içteki yüzler
  görünmez. Çarpışmaz, gölge düşürmez; tek tek çizilir.
- `editor.ts`: Add Actor > Visual Effects > Model Ghost.
