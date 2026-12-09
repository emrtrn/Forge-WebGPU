# PG9 · Çalı çeşitliliği ve çalılık dağılımı

**9 Aralık 2026 · ÇE1–ÇE3 ve ÇE4a kullanıcı görsel kabulüyle kapandı. ÇE4 ve ÇE5 isteğe bağlı, açık.**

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

- [x] **ÇE1 · Dört çalı tarifi.** Starter paketinde `procgen/trees/` altında
  dört tarif ve üretilmiş çıktıları. Hazel'e genç tohum eklenir (çıktıları
  yeniden üretilir). İkinci üretim aynı baytları verir. Aynı ışıkta Hazel ve
  dört tür yan yana: her türün tohumları, LOD 0 / 1 / 2, yaz ve kış çekimi.
  *Kabul:* türler biçim ve tonla ayrılıyor (kullanıcı görsel kabulü), üçgen
  bütçesi, `verify:assets`, etkilenen testler.
- [x] **ÇE2 · Öbek, tek ve boy karışımı.** Forest ve Meadow örtülerinde
  `thicket` ve `understory` stand'leri kümeli: öbek başına tek ya da iki tür,
  ortada sık, kenarda küçük (Edge Scale). Öbeklerde genç ve olgun karışık.
  Çayırdaki tek çalı kuralı kalır, yoğunluğu öbeklere göre ayarlanır. Öbeğin
  içinde ve çevresinde çimen `avoidCluster` ile seyrelir. Toplam çalı sayısı
  ve çizim maliyeti bugünkünden belirgin artmaz. `World_3` (tohum 37687)
  deneme kopyasında yürüyüş, orta mesafe ve vadi pozları, önce / sonra.
  *Kabul:* öbekler ve tek çalılar okunuyor (kullanıcı görsel kabulü), GPU p50 /
  p95 ve draw sayısı önce / sonra raporu.

  **Uygulama, 9 Aralık 2026 (`882784e6`).** Beş tarifte olgun tohumlar 1, 2, 3
  ve genç tohumlar 11, 12; üç LOD, çarpışma ve impostor yok. Çalılar artık genç
  tohum taşıyabiliyor (`treePrototypes` shrub istisnası kalktı). Bir tür
  tarifi tohumlar arasında hem alçak hem sütun biçim veremediği için ardıç
  tek, orta dik biçimde. İkinci üretim 210 dosyada aynı baytları verdi.
  Olgun tohumların en çok üçgeni (LOD0 / LOD1 / LOD2):

  | Tür | Tarif boyu → olgun mesh boyu | Olgun | Genç |
  |---|---:|---:|---:|
  | Hazel | 1,65 → 1,97–2,10 m | 3.319 / 504 / 99 | 1.174 / 182 / 53 |
  | Juniper | 1,76 → 2,10–2,20 m | 1.901 / 349 / 85 | 640 / 82 / 29 |
  | Hawthorn | 2,47 → 2,76–2,95 m | 2.875 / 454 / 99 | 883 / 89 / 51 |
  | WildRose | 1,17 → 1,16–1,26 m | 3.094 / 454 / 99 | 1.165 / 117 / 51 |
  | Dogwood | 1,84 → 2,38–2,45 m | 1.708 / 319 / 71 | 642 / 86 / 29 |

  Stand'e `speciesFrom` / `speciesTo` eklendi: `oneSpecies` kümesi önce türü
  (tarifi) seçer, kümenin örnekleri o türün yaşları ve tohumları arasında
  paylaşılır. World Builder bunu genç kuralı olan kümeli stand'lerde kendisi
  yazar ([groundCover.ts](../../src/engine/worldbuilder/groundCover.ts),
  [foliageStand.ts](../../src/engine/foliage/foliageStand.ts)).

  | Örtü / stand | Aralık / yarıçap | Edge Scale | Tür payları |
  |---|---:|---:|---|
  | Forest thicket | 24 / 7,8 m | 0,57 | Alıç %28, fındık %27, kuşburnu %20, kızılcık %18, ardıç %7 |
  | Forest understory | 32 / 10,5 m | 0,64 | Fındık %54, kızılcık %36, ardıç %10 |
  | Meadow thicket | 36 / 12 m | 0,57 | Alıç %31, kuşburnu %30, fındık %24, kızılcık %15 |
  | Meadow understory | 38 / 12,5 m | 0,64 | Fındık %48, kızılcık %27, alıç %16, kuşburnu %9 |

  Öbeklerde %68 olgun, %32 genç. Tek çalılar dört türden, taban yoğunluğu
  Forest'ta 0,00055, Meadow'da 0,00155 / m². Öbek çekirdeğinde çimen beklentisi
  Forest'ta %73, Meadow'da %63 azaldı. Hektar başına çalı Forest'ta 86,5 → 79,9,
  Meadow'da 38,0 → 32,0. Öbek büyüklüğü medyanı 5–9, p95 15–23 çalı; bir
  Meadow öbeği 49'a ulaştı.

  `World_3` (tohum 37687), başlıklı Chrome, gerçek WebGPU, High, 1200 × 800,
  45 kare ısınma, 120 GPU örneği:

  | Örtü / poz | Görünen çalı | GPU p50 / p95 (ms) | Draw |
  |---|---:|---:|---:|
  | Forest yürüyüş | 67 → 78 | 6,488 / 6,619 → 6,160 / 6,357 | 307 → 319 |
  | Forest orta | 61 → 85 | 2,687 / 2,949 → 2,621 / 2,687 | 220 → 236 |
  | Forest vadi | 50 → 43 | 4,522 / 4,915 → 4,325 / 4,456 | 174 → 178 |
  | Meadow yürüyüş | 25 → 68 | 3,867 / 3,932 → 3,867 / 3,932 | 221 → 237 |
  | Meadow orta | 24 → 35 | 1,638 / 1,704 → 1,638 / 1,704 | 157 → 163 |
  | Meadow vadi | 22 → 15 | 2,753 / 2,818 → 2,687 / 2,818 | 139 → 145 |

  Çekimler `.forge-cache/pg9/ce1-lineup/` ve `.forge-cache/pg9/ce2-captures/`
  altında. Bilinen zayıflıklar: ardıç iğne yapraklı yerine geniş yapraklı ve
  donuk mavi-yeşil görünüyor; zorlanmış LOD2'de sprey kartları seçiliyor; taç
  gölgesinde orta mesafedeki bazı tek çalılar kayboluyor.

  **Ardıç düzeltmesi (kullanıcı, 9 Aralık 2026; `1d248acc`).** İlk ardıç
  büyük, kareye yakın sprey kartları (0,43 m, `aspect` 0,91) yüzünden geniş
  yapraklı göründü. İki tarife ayrıldı: `JuniperUpright` (eski GUID; 2–3 m iğne
  yapraklı sütun) ve `JuniperCreeping` (0,5–0,9 m yüksek, 1,5–2,5 m geniş
  yaygın tümsek). Kartlar küçük ve iğneli. Tarife `spray.maxGrowth` eklendi
  (varsayılan 5, önceki davranış); boy, taç genişliği ve kart boyu sınırları
  genişledi. Diğer ağaçların çıktıları değişmedi. Boy, genişlik ve Hazel
  üçgen sınırı `crownTree.test.ts`'te. Çekimler `.forge-cache/pg9/ce1-juniper/`.
  Yakın planda yaygın ardıcın kartları hâlâ biraz kaba.

- [x] **ÇE3 · Örtü başına karışım.** Farmland, Alpine, Steppe ve Desert
  vahasında tür ve öbek ayarları (ör. Alpine'de ardıç ağırlıklı, su kenarında
  kızılcık). Dört örtüde çekim ve ölçüm, kullanıcı görsel kabulü.

  **Uygulama, 9 Aralık 2026 (`1d248acc`).** Farmland: orman içi fındık +
  kızılcık, orman kenarı alıç + kuşburnu + fındık, tarla kenarında seyrek
  öbek ve tek çalı; tarla, nadas, kar ve kaya boyasında çalı yok (yerleşim
  denetimiyle 0). Alpine ardıç ağırlıklı: açık yamaçta yaygın, kenarda dik.
  Steppe seyrek dik ardıç + kuşburnu. Desert vahasında kızılcık + kuşburnu.
  Forest öbekleri iki ardıç biçimini kullanıyor. Hektar başına çalı (tohum
  37687, medium): Farmland 40,3 → 29,2, Alpine 24,9 → 14,7, Steppe 28,2 → 4,8,
  Desert 0 → 0,13. Draw sayısı her pozda ±16 içinde; bu koşuda GPU p95 gürültülü
  (2–17 ms arası), p50 Alpine orta pozda 7,7 → 9,6 ms, diğerlerinde aynı ya da
  düşük. Alpine yürüyüş pozu ladinlerin içine düştü, çalı göstermiyor. Desert
  dünyasında vaha çok küçük, karşılaştırma zayıf. Çekimler
  `.forge-cache/pg9/ce3-captures/2026-12-09T15-25-55-474Z/`.

  **Kabul (kullanıcı, 9 Aralık 2026).** ÇE1–ÇE3 kabul edildi. Steppe çok seyrek
  bulundu; öbek ve tek çalı yoğunlukları ×2,2 (beklenen ≈ 10–11 çalı / ha).
- [x] **ÇE4a · Çiçek ve meyve noktası (kullanıcı, 9 Aralık 2026).** Ağaç
  tarifinin spreyine `blossom` ve `fruit` alanları: renk, boy, yoğunluk.
  Üretici noktaları sprey atlasına yaprakların üstüne çizer ve hangi pikselin
  çiçek, hangisinin meyve olduğunu bir maskede taşır. Materyal maskeyi WES
  mevsimine göre açar: çiçek ilkbahar ve yaz başında, meyve yaz sonundan
  sonbahar sonuna. Kuşburnu meyvesi yaprak döküldükten sonra da kalabilir.
  Görünürlük uniform ile değişir; mevsim geçişi yeni pipeline / shader modülü
  oluşturmaz (P0 kuralı). Mevsim tonu noktayı yaprak gibi boyamaz. Başlangıç
  türleri: alıç (beyaz çiçek, koyu kırmızı meyve), kuşburnu (açık pembe çiçek,
  kırmızı-turuncu kuşburnu), kızılcık (krem çiçek kümesi, koyu kırmızı meyve),
  dik ardıç (çiçeksiz, seyrek mavi-siyah meyve). Fındıkta nokta yok. Alanı
  boş tariflerin çıktıları aynı baytları verir.
  *Kabul:* ilkbahar / yaz / sonbahar / kış dizi çekiminde noktalar doğru
  mevsimde, yürüyüş mesafesinde seçiliyor (kullanıcı görsel kabulü); mevsim
  geçişinde oluşturulan pipeline / modül 0; atlas belleği değişmiyor ya da
  artış raporlanıyor; WebGL2 yolunda da aynı görünüm.

  **Uygulama, 9 Aralık 2026.** Yaprak atlası ve normal haritası değişmedi.
  Noktalar ayrı, yarı çözünürlüklü bir maskede durur (`<ad>_leaf_points.ktx2`:
  R çiçek, G meyve, B ton, A çiçek göbeği;
  [sprayPoints.ts](../../src/engine/procgen/texture/sprayPoints.ts)). Aile
  maskeyi ve renkleri `points` ile, mevsim paylarını `response.blossom` /
  `response.fruit` ile taşır. Görünürlük dalcık başına açılır; yaprağı dökülmüş
  dalcıkta yalnız meyve pikselleri çizilir (gölge düşürmez). Impostor nokta
  çizmez; çalılarda impostor yok. Dört mevsim geçişinde oluşturulan pipeline 0,
  shader modülü 0. WebGPU ve WebGL2 aynı görünüyor; bunun için WebGL2 yolunda
  örnek tohumunu pikselden piksele değiştiren eski bir yuvarlama hatası da
  düzeltildi (`instanceShading.ts`). Maske tür başına
  0,33 MiB GPU belleği ekler (dört türde 1,33 MiB). Noktası olmayan tariflerin
  model ve dokuları aynı baytları verir; yeniden üretilirlerse yalnız
  `plantfamily.json` yeni grupların varsayılanlarını alır. Çekimler
  `.forge-cache/pg9/ce4a/2026-12-09T18-11-03-805Z/`. Bilinen sınır: sonbaharda
  kırmızı meyve alıç ve kızılcığın kırmızı yaprağında az seçiliyor.

  **Kabul (kullanıcı, 9 Aralık 2026).**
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
| 2026-12-09 | ÇE1 ve ÇE2 uygulandı (`882784e6`): beş çalı tarifi genç tohumlarla, kümeli `thicket` / `understory`, tür aralığı (`speciesFrom` / `speciesTo`). Ölçüm ve çekimler alındı; kullanıcı görsel kabulü bekliyor. |
| 2026-12-09 | Ardıç iki biçime ayrıldı ve ÇE3 uygulandı (`1d248acc`). Codex kullanım sınırına takıldığı için Desert çekimi ve kapılar Claude'da tamamlandı. Kullanıcı görsel kabulü bekliyor. |
| 2026-12-09 | ÇE1–ÇE3 kullanıcı görsel kabulü; Steppe çalı yoğunluğu ×2,2. ÇE4 / ÇE5 isteğe bağlı. |
| 2026-12-09 | ÇE4a uygulandı: alıç, kuşburnu, kızılcık ve dik ardıçta mevsimlik çiçek / meyve maskesi. Kullanıcı görsel kabulüyle kapandı. |
