# Material

Yüzey materyali: şemalı JSON asset türü (mimari §4.6, §4.9; Faz 3 karar 5).

- `schema.ts`: `forge.material/1` (`*.material.json`). Forge WebGL'in
  `ForgeMaterialDef` alanları birim ve aralıklarıyla; `name` yok (asset adı
  dosya adı), Forge'da null olabilen gruplar (`normalMotion`, `layerBlend`,
  `sway`) `enabled` anahtarıyla, `terrainDetail` normal haritası yoksa kapalı
  (kullanıcı kararı 2026-11-13). Preset'ler saklanmaz: `MATERIAL_PRESET_VALUES`
  editörün yeni materyal şablonu. Doku slotları `forge.texture`; renk uzayını
  slot belirler (`SRGB_TEXTURE_SLOTS`).
- `feature.ts`: yalnız asset türünü kurar.
- `editor.ts`: yeni materyal şablonları ve ortak asset editörü kaydı;
  `editorRender.ts`: tek renderer'da taslağa özel küre önizlemesi (Faz 4 / 7).
  Alanlar Details ile aynı şema kitinden üretilir. Preset, undo / redo ve
  Save ortak belge oturumundadır. Taslak sahneyi değiştirmez; başarılı
  kayıt materyal kullanımlarını ve küçük resmi tazeler. Normal proje
  kipinde motor / paket materyalleri yalnız incelenir.
- Çizim render katmanında (`src/render/materials/`): bir materyal GUID'i ve
  katkı imzasıyla bir node material olur (`material:<guid>:<imza>`).
  `sway` 5c'de, `terrainDetail` 5a'da çizilir.
- `weather` (Faz W4, nötr varsayılanla; eski dosyalar olduğu gibi okunur):
  ıslanma payı, gözeneklilik (sert yüzey ıslanınca parlar, gözenekli koyulaşır),
  kar kabulü, birikinti kabulü (W6 çizer). Kural saf
  `engine/environment/surfaceResponse.ts`'te; çizim dünyanın
  `render/materials/surfaceWeather.ts`'i. Islanma ve kar kabulü 0 ise materyal
  havaya hiç bağlanmaz.
- `groundBlend` (TGE.2, varsayılan kapalı): yüzeyin araziye değdiği bandı zeminin
  renk, pürüzlülük ve normaline yaklaştırır (`render/materials/groundBlend.ts`).
  Rengi arazi yüzey önbelleğinden okur; WebGPU ve arazi yoksa etkisi yoktur.
- Forge level'larının materyalleri içe aktarıcıyla gelir
  (`src/engine/forgeImport/forgeMaterial.ts`: Forge'un normalize'ı okuyucu).
