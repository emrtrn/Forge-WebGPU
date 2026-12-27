# Forge WebGPU — Dünya Üretimi Mimarisi

**Sürüm:** v0.3 · 2026-12-13 (E9 yerleşim düzeni planı açıldı)
**Durum:** Mimari çerçeve. Kararlar DU1–DU10 kapalı (kullanıcı, 2026-12-12,
öneriler gibi); kayıtları [mimari rapor §8](FORGE_WEBGPU_ARCHITECTURE.md#dünya-üretimi-kararları-du1du10).
Yaşam katmanı (insan, hayvan, trafik) ertelendi, bu belge onun için karar
vermez. Kod, ana plan kutusu ya da faz değişmedi.
**İlgili belgeler:** [yeniden inşa planı](FORGE_WEBGPU_REBUILD_PLAN.md) (faz
sırası), [mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md) (ürün tezi §0.0, asset
modeli A10, ajan komutları A12, kapsam K12),
[oyun üretim akışı](../reference/GAME_PRODUCTION_WORKFLOW.md),
[bitki planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md),
[bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md). Çelişkide
mimari rapor ve ana plan geçerlidir; bir alanın ayrıntısında o alanın planı.
**Yerini aldığı belge:** `Forge-World-Production-Architecture.md` (2026-12-11,
`a5538eaa`; kaldırıldı). Doğru bulunan yönü korundu; projeyle çelişen
kısımlarının neye dönüştüğü §10'da.

> **Hedef:** Ajan, bir oyunun dünyasını (arazi, su, bitki örtüsü, yollar,
> yerleşim) az sayıda görünür onayla kurar. İnsan sonucu istem yazmadan
> editörde düzenler. Her dünya, sonrakinin daha az yeni üretimle kurulmasını
> sağlayan tarifler ve varlıklar bırakır.

---

## 1. Neden ve ne

Mimari §0.0'a göre bu motordaki AI, oyunu kuran **ajandır**. Dünya üretiminde
de üretici ajandır: brief'i yazar, komutları çalıştırır, onaya sunar. Motorun
parçaları (arazi ve jeoloji üreticisi, yol çözücü, yerleşim aşamaları, bitki ve
kaya tarifleri, foliage, `forge edit`) onun aletleridir. Eksik bir alet çıkınca
motora genel parça olarak eklenir.

Görsel üreten, model üreten ya da doku üreten modeller (Codex imagegen, Tripo
gibi) tamamlayıcıdır. Ajan onları yalnız yeniden kullanım ve tarif yetmediğinde
çağırır.

Bu belge şunları tanımlar:

- dünya üretiminin ilkelerini (§2) ve onay noktalarını (§3);
- hangi alanın hangi sistemde ve hangi planda yaşadığını (§4);
- dünya üretiminin hangi veri biçimlerini kullandığını (§5);
- varlık kaynağının nasıl seçildiğini (§6), harici araçların sınırını (§7);
- doğrulamayı (§8), ilk uçtan uca sınamayı (§9) ve bilinen eksikleri (§11).

Plan değildir: adım, kutu ya da faz açmaz. Bir eksik işe dönüşünce kendi
planına ya da ana plana tek satırla bağlanır.

## 2. İlkeler

1. **Ajan üretir, motor alettir (DU2).** Ayrı bir üretim yöneticisi yazılımı
   (iş kuyruğu, iş durumları, bütçe motoru) yok. Sıralamayı ve onayları ajan
   yürütür; neyi hangi komutla yapacağı ajan oyun kitabında yazar (§11 E1).
2. **İki yüzey (DU3).** Dünya üretimine eklenen her parçanın bir editör yüzeyi
   (şemadan form, önizleme) ve bir CLI yüzeyi vardır. CLI çıktısı kısa, `--json`
   verir, yazan komutlarda `--dry-run` vardır. İkisi de olmayan parça motora
   girmez.
3. **Önce yeniden kullanım, sonra tarif.** Uygun bir varlık ya da tarif varsa
   yeniden üretilmez. Tarif de tekrar kullanılan bir varlıktır.
4. **Belirlenimcilik.** Aynı brief, profil, tohum ve üretici sürümü aynı
   GUID'leri ve aynı baytları verir (`world:brief`, `forge generate`).
   Yayımlanmış profil ve üretici sürümü değiştirilmez; yeni çıktı yeni sürüm
   olur. Harici AI çıktısı yeniden üretilmez, onaylı hâli dosya olarak saklanır.
5. **Bir kez üret, sonra sahne kullanıcının (DU4).** Bkz. §3.2.
6. **Üretim oyuna girmez.** Oyun build'ine üretici kodu, üretim servisi ya da
   API anahtarı girmez. Paketlenen dünya çevrimdışı çalışır.
7. **Performans kabulün parçasıdır.** Yükleme, ilk görüş, kare süresi ve
   bellek, görünüşle birlikte ölçülür (§8).
8. **Görsel kabul kullanıcıdadır.** Otomatik kontroller işlevseldir (yerleşim,
   çakışma, erişim, bütçe). Ajanın ya da bir modelin görsel incelemesi yalnız
   raporlar. Işık, renk ve pozlama ayarı kullanıcıdadır.
9. **Motor geneldir.** Kültür, çağ ve bölge oyun verisidir (bölge profili,
   stil kiti). Motor stil ya da kültür sınıflandırması tutmaz.

## 3. Akış

### 3.1 Konseptten sahne: dört onay

Girdi oyun deposundadır: GDD, kroki, ölçüler, referans görseller. Motor
yalnız onun özetini okur: `<Level>.worldbrief.json` ve isteğe bağlı olarak
dünyanın üstüne serilen referans görsel (`worldbuilder/reference.ts`).

Her onayda kullanıcının göreceği bir çıktı vardır. Süreç kullanıcıya iç
terimlerle (aşama, tarif, sahiplik) değil bu dört onayla anlatılır.

| Onay | Kullanıcının gördüğü | Ajanın kullandığı |
|---|---|---|
| 1. Plan | Referans görselin ya da tepeden haritanın üstüne çizilmiş plan; varsayım ve eksik listesi; varlık listesi, her satırda kaynak kararıyla (§6) | Brief, World Recipe `plan` alanı (her öğe `source` / `observed` / `confidence` taşır), bölge profili, `referenceImport` |
| 2. Greybox | Editörde açılan level; konseptin perspektifinden çekim. Yapılar rol renkli yer tutucu, bitki örtüsü kurallarla | `world:brief` / `world:random`, World Builder penceresi, `sceneCheck`, `forge stats` |
| 3. Aile | Tarif ya da model ailesi başına prototip sayfası (bitki planındaki aile sayfası, bina planı §7.4 adım 3); Blender modelleri aile başına | `forge generate`, Blender, gerekirse Tripo ya da hazır model |
| 4. Detay | Yer tutucuların yerine onaylı modeller, materyaller, ortam; oyun kamerasından hedef karelerle karşılaştırma | Rol + GUID ile model takası, `forge edit`, ölçüm komutları (§8) |

Konsepti olmayan dünyada 1. onay World Builder penceresinin önizlemesidir
(`world:random` ile aynı üretim). Işık, sis ve pozlama ayarını 4. onayda
kullanıcı yapar ([oyun üretim akışı](../reference/GAME_PRODUCTION_WORKFLOW.md) §2).

AI'ın önerdiği bir görsel yolu, parseli ya da yapıyı kendiliğinden değiştirmez.
Planın değişmesi 1. onaya dönüştür.

### 3.2 Onaydan sonra (DU4)

4. onaydan sonra sahne kullanıcınındır; editörden ya da `forge edit` ile
devam edilir. Genel bir yeniden üretim, kilit, override ya da sahiplik katmanı
yoktur. Bu, World Builder taşınırken verilen kararla aynıdır (Seçenek B,
2026-11-12: Forge'un Stage Runner'ı, yani dry run, sahiplik, elle düzenlemeyi
koruma ve kilit taşınmadı).

Var olan dar araçlar kalır: yalnız kendi `generated` çıktısını değiştiren ve
kullanıcının nesnesine dokunmayan komutlar (`forge zones`, `forge generate
--force`) ve aynı baytları veren brief yeniden kurulumu. Brief'ten yeniden
üretim, elle düzenlenmiş level'ın bir kopyasında yapılır.

## 4. Alanlar ve sahipleri

Güncel durum her satırın kendi planında ve kodda; bu tablo yalnız yeri
gösterir.

| Alan | Sistem (kod) | Plan / belge |
|---|---|---|
| Gökyüzü, hava, yağış, ıslaklık, kar | World Environment, hava (Faz W) | Ana plan Faz W (kapandı), [ileri WES](FORGE_WEBGPU_ADVANCED_WES_PLAN.md) (araştırma) |
| Gün saati | Olay bazlı zamanlı geçiş; sürekli dönen güneş yok | Ana plan Faz 3; Faz 9 (bake'li GI fırsatı) |
| Makro arazi, jeoloji, erozyon, kaya aileleri | `engine/worldbuilder` (`randomWorld`, `briefTerrain`, `geology*`), `engine/terrain` | Ana plan Faz TGE, [jeoloji araştırması](ForgeWebGPU_Terrain_Geological_Enrichment_Research.md) |
| Arazi yüzeyi ve boya | `groundCover`, terrain katmanları, otomatik boya | Faz TGE, [sanal doku araştırması](FORGEWEBGPU_VIRTUAL_TEXTURING_TERRAIN_SURFACE_RESEARCH.md) |
| Su: göl, nehir, okyanus, kıyı | `engine/water`, su ekosistemi | Ana plan Faz 7, [PLE](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md), [kıyı dalgası](OCEAN_SHORE_SURF_PLAN.md), okyanus ve nehir ekosistemi önerileri |
| Bitki örtüsü, kaya, doğal döküntü | `engine/procgen`, foliage, `forge generate`, `generatedModels` | [Bitki planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md) ve PG3b / PG8 / PG9 planları |
| Uzak görünüm, akış, çizim bütçesi | Hücreler (A11), HLOD, bölgeler, GPU güdümlü çizim, impostor | Faz 5 arşivi, [katmanlı çizim bütçesi](LAYERED_DRAW_BUDGET_PLAN.md), [uyarlanır büyük dünya](FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md) |
| Yollar ve patikalar | `roadProfile`, `roadClass`, `route`, `roadSpline`, `junctions`, `bridges` | [PRI planı](PRI_PROCEDURAL_ROADS_PLAN.md) (kaynağı [yol araştırması](ForgeWebGPU_Procedural_Roads_Research.md)) |
| Yerleşim planı: program, parsel, arazi kullanımı, teras, çit, donatı yeri | `program`, `parcels`, `landUse`, `buildings` (yer tutucu + ped), `terraces`, `fences`, `furniture`, bölge profili | World Builder (taşınmış algoritmalar); yer, rölyef uyumu ve sokak deseni [PSL planı](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) |
| Bina, çit, duvar, sokak donatısı biçimi | Üretici henüz yok; bina rolüne model bağlanabiliyor (`buildingModels`) | [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) (PB0a kapandı) |
| Simgesel yapı, köprü gövdesi, özel prop | Blender ya da hazır model | §6 |
| Yaşam: insan, hayvan, araç trafiği | Motorda yalnız navigasyon (Recast / Detour, yerel kaçınma), algı, karakter hareketi | **Ertelendi** (§4.1) |

### 4.1 Yaşam katmanı (ertelendi)

Kullanıcı kararı (2026-12-12): yaşam katmanı ileride ayrıca planlanır; bu
belge şimdi bir şey önermez. O güne kadar K12 geçerlidir (AI yazım yığını
motora taşınmadı, AI mantığı oyun kodunda). World Builder'ın zaten ürettiği
yol grafı, parsel ve roller ileride girdi olabilir; yaşam için şimdiden alan,
şema ya da veri eklenmez.

## 5. Veri

Dünya üretimi yeni sözleşme ailesi tanımlamaz; var olan biçimleri kullanır.
Eksik alan gerekirse var olan şemaya alan olarak eklenir (DU5, DU6).

| İhtiyaç | Bugünkü biçim | Not |
|---|---|---|
| Dünya özeti (boyut, tohum, coğrafya, su, yerleşimler) | `<Level>.worldbrief.json` (`worldBrief.ts`) | GDD oyun deposunda kalır |
| Mekânsal niyet ve kalıcı aşama çıktısı | `<Level>.worldrecipe.json` (`recipe.ts`: `plan` + `generated`) | Plan öğeleri kaynağını ve güvenini taşır |
| Yerleşim kültürü | `*.regionprofile.json` (`regionProfile.ts`) | Oyun verisi; motor yalnız nötr test profili taşır |
| Jeolojik karakter | `*.geology.json` profilleri, sürümlü (`worldbuilder` paketi) | Yayımlanan sürüm değişmez |
| Stil | Stil kiti: içerik paketi ya da proje içeriği (bina planı §5.5) | Tek, her şeyi kapsayan stil profili yok (DU6) |
| Varlık kimliği, türü, lisansı, kaynağı | JSON asset'te `id`, ikilide `*.meta.json` (A10, `meta.ts`); `source.origin` `authored` / `ai-generated` / site adı | Kütüphane budur (DU5) |
| Üretilmiş varlığın kökeni | Meta `generated`: tarif GUID'i, üretici, sürüm, SHA-256 | Değişmeyen tarif yeniden üretilmez |
| Üretim tarifi | Şemalı JSON asset (A13): bitki, kaya, yüzey dokusu tarifleri | `forge generate` |
| Yerleşim | Aktör + bileşen (A1), GUID, `forge.worldRole` / anlamsal rol | Yer tutucudan modele takas rol + GUID ile |
| Arama dizini | `.forge-cache/asset-index.json` (`assetIndex.ts`) | Commit'lenmez |
| Doğrulama raporu | `sceneCheck`, `forge check`, `verify:assets`, `forge stats` çıktıları | Ayrı rapor biçimi yok |
| Paket kaydı | Proje manifesti (`contentPacks`), `forge build` → `build-record.json` | `verify:build` dosya özetlerini denetler |
| Varlık envanteri (1. onayın listesi) | **Yok** | §11 E2 |

## 6. Varlık kaynağı (DU7)

Her varlık için sıra:

1. **Var olan:** proje içeriği, seçili paketler, motor içeriği. Önce bunlar
   aranır: Content Browser ve asset dizini; level'daki benzer yerleşim için
   `forge edit … find`.
2. **Tarif:** bitki, kaya, yüzey dokusu, ileride bina / çit / donatı (bina
   planı). Yeni dünya için çoğu zaman yalnız yeni ön ayar gerekir, yeni üretici
   değil.
3. **Blender:** statik yapı, köprü, simgesel bina, özel prop. Betiği ajan
   yazar; çıktı asset kapısından ve aile onayından geçer.
4. **Tripo ya da hazır model:** organik ve dekoratif tekil nesne. Topoloji, UV,
   ölçek, pivot ve görünmeyen yüzeyler kontrol edilir; lisans ve kaynak meta'ya
   yazılır.
5. **İnsan:** benzersiz sanat kararı ya da zor düzeltme; ajan eksik olarak
   raporlar.

Sabit kurallar:

- Karakter ve hareketli nesne yalnız hazır modeldir; ajan üretmez.
- Doku için önce starter materyali; yenisi gerekirse Codex imagegen. Gürültü
  tarifi görünür doku için varsayılan yol değildir.
- Kenney / Quaternius asset'i ya da aracı kullanılmaz (tek istisna starter'daki
  `UAL1_TPS.glb`).
- AI görseli konsept, referans ve doku içindir; mekânsal doğruluğun kaynağı
  değildir. Tek görselden ölçü ya da görünmeyen geometri çıkarılmaz.
- Bina kararları değişmez (DU9): bütün mesh + karo doku, parsel başına
  benzersiz bina yerine prototip seti, yalnız dış kabuk. Modüler parça montajı
  ve iç mekân yok.
- Bir dünyada üretilen her onaylı varlık sonraki dünyada yeniden kullanılmak
  üzere projede ya da bir pakette kalır. Varlığın nereye konacağına üretimi
  değil World Builder'ın kuralları karar verir.

## 7. Harici araçlar ve AI (DU8)

- Harici araçlar motorun bağımlılığı değildir. Ajan onları kendi araçlarıyla
  çağırır (Codex, yerel Blender, sağlayıcının sitesi ya da API'si). Motora bir
  adaptör girecekse yeri `tools/` (Node) olur; editör ona dev server ucu
  üzerinden ulaşır. Tarayıcıdan yerel araç çalıştırılmaz.
- Motorda üretim politikası kipi yok. Ücretli ya da harici bir üretimden önce
  ajan kullanıcıya sorar. Proje manifestine `generativeAI: off | ask` gibi bir
  anahtar, ancak ilk harici adaptör motora girerse eklenir.
- API anahtarı depoya, içeriğe ya da build'e girmez. Bir adaptör girerse
  `verify:dist` taraması anahtar biçimlerini de arar.
- Sağlayıcının yeteneği, ücreti ve lisansı kullanılmadan önce doğrulanır.
  Denemede sağlayıcı sürümü, iş kimliği, tekrar sayısı ve düzeltme süresi
  yazılır (oyun üretim akışı §2).
- Lisans (DU10): her ikili asset tür, kaynak ve lisans taşır (`verify:assets`).
  `LicenseRef-forge-unverified` motor içeriğinde, paketlerde ve referans
  projelerde kalabilir. Sınır oyun paketidir: lisansı doğrulanmamış asset
  oyunla dağıtılmaz (§11 E5).

## 8. Doğrulama ve performans

Doğrulama her onayda çalışır, yalnız sonda değil. Yeni araç yazmadan önce
var olanlar kullanılır:

| Ne | Araç |
|---|---|
| Yol, ped ve giriş çakışmaları | `sceneCheck` (World Builder) |
| Asset bütünlüğü: tür, lisans, kaynak, çift GUID, asılı referans, paket yönü | `verify:assets`, proje için `check:projects` |
| Proje sözleşmesi | `forge check` |
| Sahne maliyeti (aktör, üçgen, draw, kaskat, foliage, HLOD) | `forge stats` |
| İç mekân bölgeleri | `forge zones` |
| Açılış, uçuş, Play'in ilk karesi (World Builder dünyası) | `measure:world-builder` |
| İlk kullanım LOD takılması | `measure:lod-hitch` (P0 kapandı, 2026-12-08) |
| Orman, göl, hava, şehir ölçümleri | `measure:forest`, `measure:lake-*`, `measure:weather`, `measure:city` |
| Yayın | `forge build`, `verify:build`, `verify:dist --strict` |

Gerçek WebGPU ölçümü başlıklı tarayıcıda, aynı makinede, başka GPU işi yokken
yapılır. Eşikler hedef cihaz ve sahne ölçeği belli olunca yazılır; ölçülmemiş
bir oran hedef gibi sunulmaz.

## 9. İlk uçtan uca sınama (öneri)

Kullanıcı başlatınca. Küçük bir kıyı arazisi ve tek köy: bir yol, birkaç
sıradan bina, bir simgesel yapı, bitki örtüsü ve birkaç doğal ya da insan
yapımı nesne. Dört onaydan geçer. Bina planı başlamamışsa binalar yer tutucu
kalır ya da Blender'dan gelir.

Kabul:

- [ ] Harici AI olmadan doğa ve yerleşim greybox'ı, var olan tarif ve
      varlıklarla kurulur.
- [ ] Aynı brief ve tohumla `world:brief` aynı baytları verir.
- [ ] Dört onayın her birinde kullanıcının açabileceği bir çıktı vardır
      (plan görseli, greybox çekimi, aile sayfası, hedef kare karşılaştırması).
- [ ] Bir eksik varlık bir harici yolla (Blender ya da Tripo) üretilir,
      meta'sıyla (kaynak, lisans, köken) proje ya da pakete girer ve başka
      tohumlu ikinci bir dünyada yeni üretim olmadan kullanılır.
- [ ] Kayda geçer: ajanın komut sayısı ve harcadığı token, kullanıcının
      yazmak zorunda kaldığı düzeltme istemi sayısı, onay başına süre.
- [ ] Ölçülür: soğuk ve sıcak açılış, ilk görüş, uçuşta p95 kare aralığı,
      50 ms'yi aşan kareler, GPU belleği.
- [ ] `forge build` çıktısı `verify:dist --strict`'ten geçer, üretim servisine
      ya da anahtara ihtiyaç duymaz.

## 10. Eski belgeden ne kaldı

| Eski öneri | Bu belgedeki karşılığı |
|---|---|
| Procedural-first, reuse-first, AI-when-needed | §2 ilke 3, §6 |
| Dört aşama (Nature, Settlement, Life, Finalization) | §3 dört onay ve §4 alan tablosu; Life ertelendi; doğrulama her onayda (§8) |
| World Production Orchestrator, iş durumları | Yok (DU2); ajan + oyun kitabı + var olan `generated` önbelleği |
| Forge Asset Library, yaşam döngüsü, metadata sözleşmesi | Var olan asset modeli (DU5) |
| World Style Profile | Bölge profili + jeoloji profili + stil kiti (DU6) |
| WorldSpec, RegionPlan, PlacementRecord, AssetManifest, WorldManifest, ValidationReport | §5'teki var olan biçimler; ProductionJob ve LifePlan yok |
| Production Policy'nin dört kipi | Ajan sorar; anahtar yalnız adaptörle (DU8) |
| Concept-to-World, onay A / B | §3.1 dört onay; greybox ve aile onayı eklendi |
| Non-destructive iteration, kilit / override, hedefli yeniden üretim | Bir kez üret, sonra sahne kullanıcının (DU4) |
| Modüler montaj, Detailed / Hero sınıfları, iç mekân | Bina planı kararları geçerli (DU9) |
| Image-to-3D ile karakter | Karakter yalnız hazır model (§6) |
| "Yalnız lisansı doğrulanmış varlık yayımlanır" | Sınır oyun paketi (DU10) |
| Gün döngüsü | Olay bazlı gün saati |
| Yerel yardımcı servis | `tools/` + dev server (§7) |
| İlk LOD takılmasının nedeni belirsiz | P0 kapandı; `measure:lod-hitch` (§8) |
| Claude / Codex uygulama talimatı | Bu belge o talimatın çıktısıdır |

## 11. Bilinen eksikler

İş değil, aday listesi. Biri başlayınca kendi planına ya da ana plana tek
satırla bağlanır.

| # | Eksik | Ne zaman |
|---|---|---|
| E1 | Ajan oyun kitabı: her onay için komutlar, girdiler, gösterilecek çıktı (`docs/reference/`) | İlk sınamayla birlikte |
| E2 | Varlık envanteri biçimi: 1. onayın listesi (rol, adet, ölçü, kaynak kararı, referans kırpımı); bina planı §5.5 ② ile ortak | İlk sınamada; önce ajanın tablosu, biçim sonra |
| E3 | ~~Yapı yer tutucusundan modele takas~~ | Kapandı (2026-12-27): binada PB0a, [bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) §7.2. Çit PB4, duvar ve basamak PB1 |
| E4 | Bina, çit, donatı üreticileri | Bina planı (başlama koşulu §2) |
| E5 | Oyun build'inde lisans denetimi: `LicenseRef-forge-unverified` asset oyun paketine girerse hata | İlk oyun sürümünden önce (Faz 10) |
| E6 | Yol araştırmasından onaylı plan | Açıldı (2026-12-13): [PRI planı](PRI_PROCEDURAL_ROADS_PLAN.md) |
| E7 | Meta'da arama alanları (rol, etiket, ölçü), yalnız arama yetmezse | İhtiyaç çıkınca |
| E8 | Yaşam katmanı planı | Ertelendi (§4.1) |
| E9 | Yerleşim yeri, rölyef uyumu ve sokak desenleri | Açıldı (2026-12-13): [PSL planı](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) |

## 12. Kapsam dışı

- Üretim yöneticisi yazılımı, iş kuyruğu, genel bütçe motoru.
- Genel yeniden üretim, kilit ve override katmanı.
- Oyun sırasında üretim; build'e giren üretici kodu.
- Modüler bina montajı, iç mekân üretimi, parsel başına benzersiz bina.
- AI'ın planı (yol, parsel, yapı yeri) kendiliğinden değiştirmesi.
- Tek tıkla fotogerçekçi dünya; harici sağlayıcıların tam otomasyonu.
- Oyun görevleri, anlatı, ekonomi ve oyuna özgü kurallar (oyun deposunda).
- Yaşam katmanı, planlanana kadar.

## İlerleme kaydı

- **v0.1 · 2026-12-12:** İlk sürüm. `Forge-World-Production-Architecture.md`
  incelendi; projeyle çelişen kısımları (üretim yöneticisi, yeni kütüphane ve
  sözleşmeler, yeniden üretim katmanı, modüler bina, karakter üretimi, lisans
  kapısı, gün döngüsü) var olan kararlara ve sistemlere bağlandı. Kararlar
  DU1–DU10 kullanıcı tarafından öneriler gibi kapatıldı; yaşam katmanı ertelendi.
- **v0.2 · 2026-12-13:** E6 açıldı: yol araştırması [PRI planına](PRI_PROCEDURAL_ROADS_PLAN.md)
  dönüştü (kararlar PRI-K1…K12, mimari rapor §8). §4 yol satırı plana bağlandı.
- **v0.3 · 2026-12-13:** E9 açıldı: dağda yerleşimin çukura kurulması ve sokak
  desenleri [PSL planına](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) dönüştü
  (kararlar PSL-K1…K8, mimari rapor §8). §4 yerleşim satırı plana bağlandı.
