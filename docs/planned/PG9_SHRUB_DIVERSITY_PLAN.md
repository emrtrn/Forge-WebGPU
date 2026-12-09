# PG9 · Çalı çeşitliliği ve çalılık dağılımı

**9 Aralık 2026 · PG9 açıldı · ÇE1 ve ÇE2 başladı.**

Arazide çimen ve çiçeklerin üstündeki boy aralığını bugün tek bir çalı
dolduruyor. Hedef, bu aralığı birkaç çalı türüyle çeşitlendirmek ve çalıları
tek tek serpmek yerine öbek, tek çalı ve boy karışımıyla yerleştirmek. Yürüyüş
yüksekliğinde türler biçim ve tonla ayrılmalı. Orta mesafede çalılıklar
düzensiz öbekler, aralarında tek çalılar olarak okunmalı.

PG9, PG4'ün çok saplı çalı ön ayarını (`habit: "shrub"`), PG5 / PG5b'nin
World Builder tarif bağlantısını ve genç prototiplerini, PG8'in küme
maskesini (`cluster`, `oneSpecies`, `avoidCluster`) kullanır.
[Prosedürel bitki ve çevre prop'u ana planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md) ·
[PG8 çayır planı](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md)

## Başlangıç durumu (9 Aralık 2026)

- Bütün örtülerde tek çalı türü var: `Hazel` (fındık; 1,65 m, 6 sap, oval
  yaprak, üç tohum, üç LOD, impostor yok).
  [Hazel tarifi](../../content/packs/starter/procgen/trees/Hazel.treerecipe.json)
- Her örtüde üç çalı kuralı var: orman altı (`understory` stand'i, orman
  boyası ≥ 0,5), orman kenarı (`thicket` stand'i, 0,12–0,5) ve çayırda seyrek tek
  çalı. Steppe ve Desert'in vahasında yalnız tek çalı.
  [Örtüler](../../content/packs/worldbuilder/covers/)
- Çalı kurallarının hiçbirinde `cluster` yok; çalılar boyaya eşit dağılıyor.
- Hazel'in genç tohumu yok; çalılar tek boyda.
- Küme maskesi çayırda çalışıyor: `cluster` (aralık, yarıçap), stand'de her
  kümeye tek tür (`oneSpecies`), başka kuralın kümesinden seyrelme
  (`avoidCluster`). [Küme maskesi](../../src/engine/foliage/foliageCluster.ts)

## Kararlar (kullanıcı, 9 Aralık 2026)

- İlk dört yeni tür: **ardıç**, **alıç**, **kuşburnu**, **kızılcık**. Hepsi ağaç
  üreticisinin `shrub` biçiminden, yeni üretici kodu olmadan tarifle üretilir.
  Tarif alanları yetmezse üreticiye yalnız gereken alan eklenir ve bu belgeye
  yazılır.
- Hazel kalır; yeni türler onun yanına eklenir.
- Dağılım üç desenle: çalılık öbeği, öbekler arasında tek çalı, öbekte genç ve
  olgun karışımı. Öbek çevresinde çimenin seyrelmesi `avoidCluster` ile.
- Kenar dizisi (tarla sınırı / çit) yeni yerleşim ister; ÇE5'e bırakıldı.
- Kodlama ve üretim Codex'te; tasarım, inceleme, kapılar ve commit Claude'da.

## Türler

| Tür | Tarif | Hedef görünüm | Mevsim | Ana yeri |
|---|---|---|---|---|
| Ardıç | `Juniper` | Herdem yeşil, iğne yaprak, koyu mavi-yeşil, sık. Tohumlarda alçak yayılan (0,6–1 m) ve dik sütun (2–3 m) biçimi | Herdem yeşil; kar tutar | Alpine, Steppe, kuru yamaç, iğne yapraklı orman kenarı |
| Alıç | `Hawthorn` | 2–3 m, küçük loblu yaprak, sık ve dağınık dallı, düzensiz taç | Yaprak döken; sonbaharda kırmızımsı | Orman kenarı, Farmland tarla kenarı, Meadow öbekleri |
| Kuşburnu | `WildRose` | 1–1,5 m, geniş; kemer gibi dışa ve yere sarkan saplar, küçük oval yaprak | Yaprak döken; sonbaharda turuncu | Açıklık, orman kenarı, Meadow |
| Kızılcık | `Dogwood` | 1,5–2,5 m, geniş oval açık yeşil yaprak, yuvarlak taç, ince düz saplar | Yaprak döken; sonbaharda koyu kırmızı | Orman altı, su kenarı, orman kenarı |

Her türde en az üç olgun ve iki genç tohum, üç LOD (Hazel'inki gibi), impostor
kapalı, çarpışma yok. Üçgen bütçesi Hazel'in LOD'larından fazla olmaz.

## Adımlar

- [ ] **ÇE1 · Dört çalı tarifi.** Starter paketinde `procgen/trees/` altında
  dört tarif ve üretilmiş çıktıları. Hazel'e genç tohum eklenir (çıktıları
  yeniden üretilir). İkinci üretim aynı baytları verir. Aynı ışıkta Hazel ve
  dört tür yan yana: her türün tohumları, LOD 0 / 1 / 2, yaz ve kış çekimi.
  *Kabul:* türler biçim ve tonla ayrılıyor (kullanıcı görsel kabulü), üçgen
  bütçesi, `verify:assets`, etkilenen testler.
- [ ] **ÇE2 · Öbek, tek ve boy karışımı.** Forest ve Meadow örtülerinde
  `thicket` ve `understory` stand'leri kümeli: öbek başına tek ya da iki tür,
  ortada sık, kenarda küçük (Edge Scale). Öbeklerde genç ve olgun karışık.
  Çayırdaki tek çalı kuralı kalır, yoğunluğu öbeklere göre ayarlanır. Öbeğin
  içinde ve çevresinde çimen `avoidCluster` ile seyrelir. Toplam çalı sayısı
  ve çizim maliyeti bugünkünden belirgin artmaz. `World_3` (tohum 37687)
  deneme kopyasında yürüyüş, orta mesafe ve vadi pozları, önce / sonra.
  *Kabul:* öbekler ve tek çalılar okunuyor (kullanıcı görsel kabulü), GPU p50 /
  p95 ve draw sayısı önce / sonra raporu.
- [ ] **ÇE3 · Örtü başına karışım.** Farmland, Alpine, Steppe ve Desert
  vahasında tür ve öbek ayarları (ör. Alpine'de ardıç ağırlıklı, su kenarında
  kızılcık). Dört örtüde çekim ve ölçüm, kullanıcı görsel kabulü.
- [ ] **ÇE4 (isteğe bağlı) · Ek türler.** Sprey atlasına çiçek / meyve noktası
  (alıç çiçeği, kuşburnu meyvesi, katırtırnağı, funda), yaban mersini, çalı
  söğüdü, kartal eğreltisi yamaları, uzun otlar.
- [ ] **ÇE5 (isteğe bağlı) · Kenar dizisi.** Tarla sınırı ve orman kenarı
  boyunca çizgi halinde çalı yerleşimi.

## Deneme düzeni

- Deneme kopyası: `.forge-cache/pg9/` altında, `.forge-cache/pg8/clump-trial`
  (`World_3`, tohum 37687) kopyalanarak. Örtüden yeniden kurma:
  `npm.cmd run world:brief -- --project <kopya> --brief content/levels/World_3/World_3.worldbrief.json --force`.
- Çekim: başlıklı Chrome, gerçek WebGPU, High, 1200 × 800, DPR 1, port 5467
  (5183 / 5283 değil). Örnek betikler `.forge-cache/pg7/capture-fern-final.mjs`,
  `.forge-cache/pg8/capture-clumps.mjs`.
- Tarif üretimi:
  `npm.cmd run forge -- generate --pack starter --recipe content/packs/starter/procgen/trees/<ad>.treerecipe.json --force`.

## İlerleme kaydı

| Tarih | Not |
|---|---|
| 2026-12-09 | PG9 açıldı. Dört tür ve üç dağılım deseni kullanıcı kararı. ÇE1 ve ÇE2 Codex'e verildi. |
