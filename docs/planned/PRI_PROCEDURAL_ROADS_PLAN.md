# PRI · Prosedürel yollar ve yol altyapısı

**Sürüm:** v0.36 · 27 Aralık 2026
**Durum:** Kararlar kapalı (kullanıcı, 2026-12-13; yol ağı kararları
PRI-K13…K18 v0.4'te). PRI.0 ve PRI.1 uygulandı. PRI.2,
PRI.3–PRI.7 ve PRI.9 görsel kabulle, PRI.8 ve PRI.10 sürüş ve görsel kabulle kapandı. Yol genişlikleri
görsel kabulle kapandı (27 Aralık 2026). Bütün fazlar kapalı. v0.4 iki
faz ekledi, eski PRI.3–PRI.8 şimdi PRI.5–PRI.10.
**Kaynak:** [yol araştırması](ForgeWebGPU_Procedural_Roads_Research.md)
(3 Aralık 2026, `762feb3`) ve kullanıcının referans görselleri
(`C:\Users\emret\Desktop\Referans Görseller\roads`). Araştırma örnek olarak
alındı, şartname olarak değil. Projeyle çelişen önerilerinin neye dönüştüğü
§6'da.
**İlgili belgeler:** [dünya üretimi mimarisi](FORGE_WEBGPU_WORLD_PRODUCTION_ARCHITECTURE.md)
(E6 bu plandır; DU1–DU10), [mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md)
(§8 PRI kararları), [bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md)
(bordür ve kaldırım bu plana geçti), [bitki planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md)
(tarif, bake ve doku kararları burada da geçerli).

> **Hedef:** World Builder, yerleşim seçilsin ya da seçilmesin, araziden
> kapalı ve döngülü bir yol ağı kursun. Ana yollar, arazi yolları ve patikalar
> harita içinde birbirine bağlansın; hiçbiri haritanın kenarında bitmesin.
> Yerleşimler bu ağın üstüne kurulsun. Ağdaki her yol sahnede kullanılabilir
> bir yol olarak çıksın: altında tek bir `road` arazi boyası, üstünde
> prosedürel üretilmiş, kaplamalı ve collision'lı bir yol mesh'i (patikada
> yalnız arazi). Mesh'in kenarı araziye görünür bir dikiş bırakmadan karışsın.
> İlk hedef ağın kendisi, patikalar, köy sokakları ve off-road yollar; kent ve
> otoyol daha sonra gelecek.

---

## 1. Başlangıç durumu (13 Aralık 2026, kodla doğrulandı)

Yol kodu araştırmanın dayandığı revizyondan (`762feb3`) bu yana değişmedi.
Araştırmanın §1'deki dosya bulguları geçerli. Ek olarak:

- **Yol modeli yok.** Hiçbir bölge profilinde ve içerikte `meshAsset` yok.
  Bugünkü yollar yalnız arazi deformasyonu ve boyadan oluşuyor.
  [neutral profil](../../content/packs/worldbuilder/profiles/neutral.regionprofile.json)
- **Boya katmanları dolu.** Arazi en fazla 8 boya katmanı taşıyor. Altı
  cover'ın hepsi 6 ya da 7 katman kullanıyor; bunlardan `asphalt` ve `dirt`
  yolla ilgili. `collector` `Asphalt`'ı, `track` `Dirt`'ü boyuyor; `local`
  hiçbir katmanı boyamıyor. [covers](../../content/packs/worldbuilder/covers/)
- **Çimen boyayla dışlanıyor.** Bitki kuralları katman ağırlığına bağlı
  (`layer` + `minWeight`). Yol boyası çayır ağırlığını düşürdüğü için o noktada
  çimen çıkmıyor. Erozyon boyası `road` rolündeki katmana dokunmuyor
  ([erosionPaint.ts](../../src/engine/worldbuilder/erosionPaint.ts)).
- **`asphalt` kimliği dört yerde sabit yazılı:** `temporarySteps.ts`
  (`PILOT_TUNING.layers`), `erosionPaint.ts` (varsayılan roller),
  `naturalCover.ts` (katman listesi) ve cover dosyaları. `naturalCover.ts`
  2026-12-13'te başka bir oturumda geliştiriliyordu ve henüz commit'lenmemişti.
- **Mesh hattı modül tekrarlıyor.** `roadMesh.ts` modeli kendi boyunda
  güzergâh boyunca tekrarlıyor (kullanıcı kararı 2026-11-25). Ölçek
  güzergâh başına sabit; noktadan noktaya genişlik değişimini izlemiyor. Bu
  yüzden kesitten üretilmiş düz bir modül runtime değişikliği olmadan bu hatta
  girer. Genişlik geçişi ve kavşak yüzeyi ise güzergâha özel geometri ister.
- **Kavşak yalnız kırpma.** `junctions.ts` ana yolu seçip yan kolların ucunu
  kırpıyor; kavşak yüzeyi üretmiyor. Köprü tabliyesi greybox.
- **Decal sistemi yok.** Aşınma, yama ve çizgi materyalle ya da mesh'le gelir.
- **Arazi yüzey önbelleği var (TGE.2).** Kaya ve bitki zeminin rengini,
  normalini ve yüksekliğini `TerrainSurfaceCache.sample` ile okuyor (yalnız
  WebGPU). Yol mesh'inin kenar karışımı aynı kaynağı kullanabilir.
- **Fiziksel materyal.** `RoadSpec.surfaceLayer`'ın fiziksel materyali
  tekerleğin tutuşunu belirliyordu (T27). PRI.2'de tarifin fiziksel materyali
  üretilen modülün `collision.physicalMaterial` alanına yazılır. Yol mesh
  collider'ı bu değeri kullanır.

### 1.1 Yol ağı (v0.4'te eklendi)

- **Ağ yerleşimlerden türüyor.** [randomWorld.ts](../../src/engine/worldbuilder/randomWorld.ts)
  yerleşimleri en kısa ağaçla (Prim) bağlıyor. Ağda döngü yok; iki yerleşim
  arasında tek yol var. Yerleşim seçilmezse hiç yol yok.
- **Yollar haritadan çıkıyor.** `roads: "exits"` iki yolu harita kenarına
  götürüyor. `between` seçiliyken de tek yerleşimli dünya kenara bir yol
  alıyor. Yalnız adada çıkış yok. World Builder penceresinin `Roads` seçimi
  `between` / `exits` (`ROAD_NETWORKS`).
- **`path` sınıfını üreten aşama yok.** Rastgele dünya landmark da üretmiyor
  (`landmarks: []`). Brief'in `landmarks` alanı (`role`, `at`, `pad`) zaten
  var: `planBlockout` işaretçi koyuyor, build model satırını yerleştiriyor.
- **Yerleşim merkezi ağdan önce sabitleniyor.** Aşama sırası
  `roads → settlementSites` ve `siteSelection` yola yakınlığı ödüllendiriyor
  (ağırlık 0,25). Ama rastgele dünya merkezleri önce seçip ağı onlardan
  kuruyor; `settlementSites` plan elemanlarını taşımıyor.
- **PSL.1R öncesi.** `briefTerrain` dağları yol çizgilerinden
  (`clear.roads`) uzak tutuyor; iki köy arasındaki yol bir geçitten geçiyor.
- **Güzergâh çözücüsü serpantin çözüyor.** `route.ts`, dik yamaçta uzun
  traversleri firketelerle bağlıyor. Dağ yolu ve yamaç patikası için yeni
  çözücü gerekmez.
- **Harita kenarı açık (kullanıcı gözlemi).** Ada dışındaki arazi
  biçimlerinde arazinin kenarı ve ötesindeki boşluk görünüyor; kenarı kapatan
  rölyef ya da orman yok.

## 2. Kararlar (kullanıcı, 2026-12-13)

Mimari rapor §8'de "PRI kararları" olarak kayıtlı.

| ID | Konu | Karar |
|---|---|---|
| PRI-K1 | Arazi boyası | Yollar için **tek `road` katmanı** var. Cover'lardaki `asphalt` katmanının yerini alır (rol `road`). Bütün yol sınıfları bu katmanı boyar; yollar artık `dirt` boyamaz, `dirt` yerleşim tabanı ve doğal toprak olarak kalır. Katman, nötr bir yol tabanı görünümü taşır (sıkışmış toprak / ince çakıl). Üstünde çimen çıkmaz, erozyon ona dokunmaz. Yeni yüzey türleri arazi katmanı istemez |
| PRI-K2 | Yüzey | Asfalt, beton, kilit taşı, arnavut kaldırımı, tuğla, çakıl, tahta: hepsi yol mesh'inin kaplamasıdır. Arazi boyası yüzey türü taşımaz. Yalnız-arazi yol (patika) `road` boyası ve deformasyondan oluşur; patikanın basamak ve tahta platform gibi yapılı parçaları doğrusal modüldür (PRI-K7) |
| PRI-K3 | Kenar | Mesh kenarı araziye görsel bir geçişle karışır: opak kenar şeridi, arazi rengine karışım, araziye hafif gömülü kenar. Saydam / dither kenar varsayılan değildir (§5.2) |
| PRI-K4 | Doku kaynağı | Önce starter materyali. Yoksa [Poly Haven](https://polyhaven.com/textures) (CC0; otomatik indirme yalnız `api.polyhaven.com` ile, site kazınmaz) ya da Codex imagegen. Kaynak ve lisans meta'ya yazılır. Gürültü tarifi görünür doku için varsayılan değildir |
| PRI-K5 | Kesit verisi | Kesit `forge.roadRecipe` tarifinde tutulur. Bu, var olan prosedürel tarif ailesinin (A13; kaya, ağaç, çimen) yeni bir türüdür; ayrı kütüphane, override zinciri ya da yeniden üretim katmanı değildir (DU4, DU5). Bölge profili sınıf başına bir tarif seçer; genişlik, banket ve kaldırım tarifin kesitinden türetilir, iki yerde yazılmaz |
| PRI-K6 | Çıktı | İki tür çıktı var. Birincisi tekrar kullanılan düz modül: `forge generate` ile kalıcı GLB + meta + collision, pakette ya da projede durur. İkincisi güzergâha özel geometri: kavşak, genişlik ve yüzey geçişi, yol ucu. Bu saklanmaz; yol mesh'i kurulurken spline uçlarından türetilir (kullanıcı, 2026-12-17; önceki karar level'ın `generated` çıktısıydı) |
| PRI-K7 | Köprü ve tünel | Köprü gövdesi Blender parça takımı: kenar ayağı, tekrarlanan orta açıklık, korkuluk; üstünden yolun kendi kaplaması geçer (dünya üretimi §6; 2026-12-18). Menfez, istinat duvarı, bariyer ve basamak doğrusal modüldür (bina planı PB1 masif duvarla ortak). Duvar, bariyer ve menfezin yeri yolun spline verisindedir. Sığ geçiş, ahşap yürüyüş platformu, çelik köprü ve tünel ertelendi |
| PRI-K8 | Bordür ve kaldırım | Bu planda, kesitin parçası olarak. Bina planı PB6'dan çıktı |
| PRI-K9 | Editör | Ayrı yol editörü yok. Tarif, procgen tarif paneliyle ve Details'ta düzenlenir; önizleme World Builder önizlemesi ve tarif önizleme sahnesiyle yapılır. Her parça bir CLI yüzeyi taşır (DU3) |
| PRI-K10 | Bakım durumu | Üç seviye: `new`, `weathered`, `neglected`. Materyal varyantı ve tohumla gelir |
| PRI-K11 | İlk dilim | Önce kapalı ağ ve patikalar (PRI.3, PRI.4), sonra köy ve off-road. Dört aile: tarla yolu, stabilize çakıl yol, çizgisiz dar asfalt, kilit taşı köy sokağı |
| PRI-K12 | Kapsam dışı | Otoyol, rampa, döner ve katlı kavşak, tünel, bulvar / refüj, bisiklet yolu; trafik ve şerit semantiği (K12); decal sistemi; ızgara ve radyal sokak deseni ([PSL planı](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) PSL.6). Kent büyüyünce ağın ana yolu onun omurgası olur |
| PRI-K13 | Kapalı ağ | Hiçbir yol harita sınırında bitmez. Ağ, sınırdan bir kenar bandı kadar içeride kalır, çünkü arazinin kenarının ötesi boş. `exits` seçeneği kalkar; tek yerleşimli dünya da kenara yol almaz. Geri uyumluluk istenmiyor |
| PRI-K14 | Harita kenarı | Ada dışındaki arazi biçimlerinde kenar bandı rölyefle (dağ, sırt) ve sık ormanla kapanır; sınır ve ötesindeki boşluk görünmez. Ada kıyısıyla zaten kapalı; `coast`'ta okyanus kenarı kıyı olarak kalır. Var olan rölyef ve bitki kurallarıyla yapılır, yeni sistem kurulmaz |
| PRI-K15 | Ağ biçimi | Döngülü ve hiyerarşik, açık dünya oyun haritası gibi. Ana ağda tek kenarı kesilince kopan parça yok; iki nokta arasındaki dolambaç sınırlı. Çıkmaz uç yalnız bir amaçla bulunur: çiftlik, mezra, landmark, bakı noktası, patika sonu. Sınıf ağdaki role göre: ana halka `collector`, bağlantılar `local`, tarla ve orman `track`, landmark'a ve doğaya `path` |
| PRI-K16 | Önce ağ | Ağın iskeleti araziden kurulur, yerleşimden bağımsızdır. İstenen yerleşimler iskeletin uygun düğümlerine (kavşak, köprü başı, vadi ağzı, kıyı düzlüğü) oturur; bağlantıları sonra eklenir. İç sokaklar ana yoldan büyür. Kılavuz çizgileri rölyefi değiştirmez. Kazı ve dolgu gerçek yol kesitiyle sınırlıdır |
| PRI-K17 | Yoğunluk | Yerleşimsiz dünyada da ağ var. Ağın yoğunluğu ve yol türleri arazi biçiminden ve cover'dan kendiliğinden çıkar (§5.4). Pencerede yol seçimi yok; `roads` seçeneği kalkar |
| PRI-K18 | Landmark | Rastgele dünya landmark üretir (tepe, bakı noktası, göl ve nehir kıyısı, orman açıklığı); patikalar bunlara ulaşır. Brief'in var olan `landmarks` alanı kullanılır |
| PRI-K19 | Genişlik | İki yönlü yolda iki kamyon karşılıklı geçer (kullanıcı, 2026-12-27). Banket ve park cebi, kenar çizgisinin dışında kalan asfalttır. `track` tek şerit kalır. Ölçüler [yol genişliklerinde](#yol-genişlikleri-pri10dan-önce) |

## 3. Yol aileleri

Aile, tarif ile bölge profili seçiminin bileşimidir. Her aile için ayrı
üretici yazılmaz. Sınıf (`roadClass`) işlevi belirler, tarif kesiti ve
kaplamayı belirler. Ağdaki yeri (hangi ailenin nerede çıktığı) PRI.3'ün sınıf
ataması ve arazi biçimi / cover belirler.

| Aile | Sınıf | Kip | Kesit (özet) | Faz |
|---|---|---|---|---|
| Doğal patika | `path` | Yalnız arazi | `road` boyası, hafif çukur, düzensiz kenar | PRI.1 (boya), PRI.4 (ağ) |
| Orman patikası | `path` | Yalnız arazi | Dar, kök ve yaprak örtüsü kenarda (foliage) | PRI.4 |
| Dağ ve yamaç patikası | `path` | Yalnız arazi | Serpantin, taşlı kenar (kaya kuralları) | PRI.4 |
| Göl ve nehir kıyısı yürüyüş yolu | `path` | Yalnız arazi | Kıyıyı izler, sıkışmış toprak | PRI.4 |
| Tarla / çiftlik yolu | `track` | Mesh (iki iz) + boya | İki tekerlek izi, ortası çimenli, banketsiz | PRI.5 |
| Stabilize çakıl yol | `track` / `local` | Mesh | Çakıl, hafif bombe, toprak banket | PRI.5 |
| Çizgisiz dar asfalt | `local` / `collector` | Mesh | Asfalt, çimenli banket | PRI.5 |
| Kilit taşı köy sokağı | `local` (sokak) | Mesh | Kilit taşı, kenar taşı, banketsiz | PRI.5 |
| Toprak köy sokağı | `local` (sokak) | Mesh | Sıkışmış toprak, değişken genişlik | PRI.7 |
| Arnavut kaldırımı sokak | `local` (sokak) | Mesh | Doğal taş, oluk | PRI.7 |
| Kaldırımlı mahalle sokağı | `local` / `collector` | Mesh | Asfalt + bordür + kaldırım | PRI.7 |
| Çamurlu / kayalık off-road | `track` | Mesh + makro collision | İz çukuru, taş | PRI.8 |
| Orman araç yolu | `track` | Mesh | Toprak / çakıl, ağaç koridoru | PRI.8 |
| Virajlı toprak dağ yolu | `track` | Mesh | Serpantin, sıkışmış toprak, açık şev | PRI.8 |
| Kumlu çöl yolu | `track` | Mesh + boya | Kum, gevşek kenar (`desert`, `steppe`) | PRI.8 |
| İki şeritli kırsal yol | `collector` | Mesh | Asfalt, çizgi, banket | PRI.9 |
| Beton kırsal yol | `local` | Mesh | Plaka ve derz | PRI.9 |
| Dağ yolu (bariyerli) | `collector` | Mesh | Asfalt, istinat, bariyer | PRI.10 |
| Basamaklı yaya yolu | `path` | Modül + arazi | Dik kesimde taş / ahşap basamak | PRI.10 |
| Ahşap yürüyüş platformu | `path` | Modül | Islak zeminde ve kıyıda tahta tabliye | Ertelendi (PRI.10) |

## 4. Fazlar ve görevler

Doğrulama değişikliğin kapsamıyla orantılıdır (depo `CLAUDE.md`). Her fazın
sonunda kullanıcı görsel kabulü vardır; kabul görsel olduğu için ışık ve renk
ayarı kullanıcıdadır. İş bölümü: kesit → mesh üreticisi, ağ iskeleti ve kavşak
çokgeni gibi saf, iyi tanımlı parçalar imza ve kabul ölçütüyle Codex'e;
tasarım, materyal, World Builder bağlantısı, inceleme, kapılar ve commit
Claude'da.

### PRI.0 · Hazırlık ve taban ölçüm

- [x] Başka oturumda süren `naturalCover` / doğallık işi commit'lenene kadar
      PRI.1 başlamaz, çünkü cover'ların katman listesi orada sabit yazılı.
- [x] Referans dünya seç: `world:random` ile köy + kasaba + nehir içeren,
      tohumu sabit bir dünya; yanında Derekavak. Brief'i depo dışında,
      `.forge-cache/pri/` altında sakla.
- [x] Taban ölçümü al: `forge stats` (aktör, draw, üçgen), `measure:world-builder`
      (açılış, uçuş p95). Sonucu ilerleme kaydına yaz.
- [x] Çekim betiği yaz (`tests/smoke/pri/capture.mjs`). Pozlar: yürüyüş
      yüksekliğinde yakın çekim, araç kamerası, 40 m yükseklikten köy, kavşak,
      yokuş, nehir geçişi. Port 5283 doluysa `FORGE_SMOKE_PORT`.

**Kabul:** Taban sayıları ve çekimler kayıtlı.

### PRI.1 · Tek `road` boya katmanı

- [x] Altı cover'da `asphalt` katmanının yerine `road` gelsin (`id: "road"`,
      `name: "Road"`, nötr yol tabanı materyali, fiziksel materyal); rol
      `road: "road"`.
- [x] Sabit yazılı `asphalt` kimliklerini kaldır: `temporarySteps.ts`,
      `erosionPaint.ts`, `naturalCover.ts`. Bunun yerine `roles.road` okunsun.
- [x] `roadSpline.ts` bütün sınıflarda katmanı cover'ın `road` rolünden alsın.
      `RoadSpec.surfaceLayer` kalksın; profil doğrulaması eski alanı açık bir
      hatayla bildirsin. `neutral` profili güncellensin. Geri uyumluluk
      istenmiyor; brief yeniden kurulumunun baytları bir kez değişir, testlerin
      beklenen değerleri güncellenir.
- [x] Yol tabanı materyalini seç: önce starter (`lt-earth`, `M_Gravel`). Yoksa
      PRI-K4'e göre.
- [x] `path` sınıfı yalnız-arazi yol olarak kalsın: `road` boyası, dar
      deformasyon, kenarı tohumla düzensiz.
- [x] Bitki kurallarının `road` ağırlığında yer vermediğini, yerleşim
      ağaçlarının (`settlementTrees` `CLEAR.road`) aynı koridoru kullandığını
      doğrula.

**Kabul:** Referans dünyada bütün yollar tek katmanı boyuyor ve hiçbir cover
7 katmanı aşmıyor. Yol üstünde çimen ve ağaç yok (çekim). Etkilenen World
Builder testleri geçiyor.

### PRI.2 · Yol tarifi, düz modül ve kenar karışımı

Dikey dilimin çekirdeği. Runtime render hattı değişmez.

- [x] `forge.roadRecipe` şeması (`schema.ts`, Node'da yüklenir). Alanlar:
      sol ve sağ kesit bileşenleri (taşıt yolu, şerit sayısı, banket, oluk,
      bordür, kaldırım, yeşil şerit, hendek); her birinin genişliği,
      yüksekliği ve materyal yuvası; bombe; modül boyu; bakım durumu; tohum.
      Kesitin toplamı koridor genişliğini verir.
- [x] Üretici (`engine/procgen/road/`): kesitten düz modül. Boyuna UV dünya
      metresiyle sürekli olsun; kenar şeridinde karışım ağırlığı (köşe rengi
      ya da ikinci UV) bulunsun; collision kutu / üçgen olsun. Üretici saf ve
      deterministik olmalı: aynı tarif aynı baytları verir.
- [x] `forge generate` tarifi tanısın; çıktı `<ad>/` klasörüne GLB + meta,
      köken `generated`, collision ile. Tarif panelinde düz parça önizlemesi.
- [x] Bölge profili: `roads.<sınıf>.recipe`. Genişlik ve banket tariften
      türetilir; ikisi birden yazılmışsa doğrulama hatası verir.
- [x] `roadSpline.ts`: mesh tariften gelir; deformasyon ve boya genişliği
      kesitin koridorundan alınır. `road` boyası mesh'ten biraz geniş tutulsun
      ki kenar şeridinin altında boşluk kalmasın.
- [x] Kenar karışımı (PRI-K3): kenar şeridi araziye birkaç santim gömülü
      dursun. Renk WebGPU'da arazi yüzey önbelleğinden (`TerrainSurfaceCache`)
      gelip kaplamaya karışsın; WebGL2'de sade kenar kalsın. Materyal opak
      kalsın (GPU güdümlü çizim yolu).
- [x] Yol mesh collider'ı fiziksel materyali tariften alır (T27). L01'de
      `LocalBase` varsayılan materyali kullanır. Çakıl ve asfalt aileleri PRI.5'te.
- [x] Taban sahne: tarif önizlemesinde düz, virajlı, eğimli yol. Referans
      dünyada bir `local` yol.

**Kabul:** Düz, virajlı ve eğimli yolda havada kalan ya da gömülen kenar,
dikiş ve z-fighting yok. Hücre sınırında UV ve geometri sürekli. Aynı tarif
aynı baytları veriyor. `forge stats` taban ölçümüyle karşılaştırılmış.

**L01 regresyonu (15 Aralık 2026):** Tohum 79479 ile üretilmiş sahnede
22 `LocalBase` güzergâhının beşinde arazi taşıt yüzeyini kesiyordu. Tarif
modüllerinin çizimi ve çarpışması, spline eğrisini izlerken son arazinin
üçgenlerine oturuyor. Kesit yüksekliği, metre UV'leri ve kenar ağırlıkları
korunuyor. `LocalBase` v2 kenar rengini görünür şeritte araziye karıştırıp
en dış ucu zemine gömüyor. Sahne dosyaları yeniden üretilmeden, ölçülen
taşıt yüzeyi zeminin 2–6,2 cm üzerinde kaldı. Yerel WebGPU çekimleri ve
ölçüm `.forge-cache/pri/l01-ground-fit/` altında. Yol geometrisi bu sahnede
27.264'ten 137.194 üçgene çıktı. `forge stats` sahne kaynak sayımı
(506.632 üçgen) spline yol geometrisini kapsamıyor. Fizik sorguları
bağlantı ve eğimde yol collider'ına ulaştı. Meydan merdiveni bir örnek
noktada yolun üzerine taşıyor (`open.square settlement-2.p5 steps`).
Kullanıcı 15 Aralık 2026'da güncel L01 görünümünü onayladı. Kavşak
geometrisi PRI.6 kapsamında.

### PRI.3 · Yol ağı

Ağın iskeleti (PRI-K13, K15, K16, K17). Mesh'ten bağımsızdır. Yollar bu
fazda `road` boyası ve deformasyonla görünür; PRI.2'nin tarifi bağlıysa
`local` mesh'iyle de.

İş yedi dilimdir. İlk üçü yeni dosyalardır ve var olan üretimi değiştirmez.
PRI.3d–PRI.3g `randomWorld.ts`, `route.ts` ve yol aşamasına dokunur; PSL.4'ün
açık değişiklikleri commit'lenmeden başlamaz.

| Dilim | İş | Dosyalar | Yapan | Bekler |
|---|---|---|---|---|
| PRI.3a | Ağ üreticisi | `roadNetwork.ts` + test | Codex `gpt-6.3-astra` | — |
| PRI.3b | Ağ ölçütleri | `roadNetworkCheck.ts` + test | Codex `gpt-6.2-sol` | — |
| PRI.3c | Ağın plan görüntüsü | `tests/smoke/pri/networkSheet.mjs` | Codex `gpt-6.2-sol` | 3a, 3b |
| PRI.3d | Rastgele dünya: önce ağ, sonra yerleşim | `randomWorld.ts`, `settlementSite.ts` | Claude | 3a, 3b, PSL.4 |
| PRI.3e | `roads` seçeneğinin kaldırılması | pencere, `randomWorldChoices.ts`, `randomWorldRequest.ts`, CLI, testler, smoke betikleri | Codex `gpt-6.2-sol` | 3d |
| PRI.3f | Kenar bandı duvarı, güzergâh sınırları, kurulan ağın raporu | `route.ts`, `stages/roads.ts`, `worldBuild.ts` | Codex `gpt-6.3-astra` | 3d |
| PRI.3g | Referans dünyalar, ölçüm, çekim | `tests/smoke/pri/` | Claude | 3e, 3f |

Effort her Codex görevinde `high`. Claude her diff'i inceler, testleri
koşar ve commit'i atar.

- [x] **PRI.3a · Ağ üreticisi (`db0474f1`).** `planRoadNetwork(request)` saf ve
      deterministiktir, dünya XZ'sinde çalışır. Girdi: sınırlar, doğal zemin
      (`SiteLandscape`), nehir çizgileri, arazi biçimi, cover, sınıf sınırları
      ve tohum. Çıktı: düğümler, sınıflı kenarlar, kılavuz çizgileri ve
      notlar. Yerleşim girdi değildir (PRI-K16). Landmark bağlantısı PRI.4'te
      eklenir. Uygulanan sıra ilk taslaktan ayrılır, önce düğüm ve ağaç değil
      halka aranır:
      1. Maliyet ızgarası. Kenar bandı, göl ve seti, okyanus ve arazi dışı
         duvardır.
      2. Kapalı ana halka (`collector`) araziye göre aranır. Adaylar biçim,
         eğim ve kapladıkları alanla puanlanır.
      3. Halkayı bölen bağlantılar, dolambacı azaltan kollar eklenir
         (`local`; `local` sınırını aşan dik kollar `track`).
      4. Çizgi sınıfın dönüş yarıçapına göre yuvarlanır. Kesişen, yan yana
         giden ve amaçsız kollar elenir.
- [x] **PRI.3b · Ağ ölçütleri (`e4ad630a`).** Düğüm, kenar ve çizgi alan saf denetim.
      Elle yazılmış brief'te ve kurulmuş sahnede de çalışır:
      - sınıra değen ya da bandın içinde kalan uç sayısı 0,
      - ana ağda tek kenarla kopan parça yok,
      - en büyük dolambaç oranı,
      - amaçsız çıkmaz sayısı 0 (amaç: yerleşim ya da landmark),
      - bağlantısız parça sayısı ve düğüm dışında kesişen kenarlar,
      - km² başına yol uzunluğu, sınıfa göre,
      - yerleşimsiz dünyada yol uzunluğu 0'dan büyük.
- [x] **PRI.3c · Plan görüntüsü (`db0474f1`).** Altı arazi biçimi × üç tohum × 1 ve 2 km
      için gölgeli kabartma, su, bant ve sınıfa göre renkli ağ. Her karede
      ölçütler yazılı. Çıktı `.forge-cache/pri/network/index.html`. Ağın biçimi
      sahne kurulmadan burada incelenir.
- [x] **PRI.3d · Rastgele dünya (`db0474f1`).** Sıra: arazi → su → ağ → yerleşim (PRI-K16).
      Ağ suyu oyulmuş bitmiş zeminden (`BriefTerrain.height`), nehri gerçek
      çizgisinden (`courses`), gölü kurulan kıyısından ve setinden (`lakes`)
      okur. Yol su yerini değiştirmez. Adada yerleşim alçak zemini seçer.
      Yerleşim adayları ağın düğümleri ve kenarları boyunca alınan noktalardır;
      `scoreSettlementSite` ile puanlanır. Kenar üstündeki yerleşim o kenarı
      böler ve içinden geçen yol omurgası olur. Ağda yer yoksa bugünkü ızgara
      adayları kullanılır: kasaba ve köy ağa iki ayrı noktadan, mezra tek
      noktadan bağlanır. Sığmayan yerleşim not olarak raporlanır. Prim adımı,
      `exits` ve `island-access` kalkar.
- [x] **PRI.3e · Seçeneğin kaldırılması (PRI-K13, K17) (`db0474f1`).** `ROAD_NETWORKS`,
      pencerenin `Roads` alanı, `--roads` ve istek doğrulamasındaki alan
      kalkar. Geri uyumluluk istenmiyor.
- [x] **PRI.3f · Yol aşaması (`d3185c38`).** `route.ts` bandı duvar sayar; bir ucu zaten
      bandın içinde olan elle yazılmış kenarda saymaz. Ağ kenarları dönüş
      yarıçapını koruyarak çözülür. Boyuna eğim ve kazı / dolgu sınırını aşan
      kol yeniden çözülür ya da raporlanır. Ölçütler planla birlikte kurulan
      yollarda da koşar, çünkü aşama bir kolu atlayabilir. Sonuç
      `world:random --json` raporuna girer. Kaya oluşumları planlanan çizgiye
      göre yer seçtiği için kurulan yol plana yakın kalır. PSL.1R ile kaldırılan `clear.roads`
      geri gelmez. Yerleşim cephesi PSL.3 ve PSL.4 ile ortak kalır.
- [x] **PRI.3g · Referans dünyalar (`4eafedf1`, `2fb81939`, `0b5346ba`, `71585507`).**
      Kullanıcı 16 Aralık 2026'da görsel olarak kabul etti. `prepare.mjs`
      üç dünya kurar: `PriVillage` (tohum 2, `exits` yok; tohum 1'de köprü
      kalmadı), `PriWild` (tohum 4, yerleşimsiz: `hills`, orman, göl, nehir) ve
      `PriMountains` (tohum 2). `builtNetworks.mjs` kurulan ağları altı arazi
      biçiminde denetler.

**Değerler** (`db0474f1`; PRI.3g'de son kez bakılır). Kenar bandı dünya
kenarının %8'i, 96–320 m arasında. İç yolların aralığı arazi biçimi
(`SPACING_M`), örtü (`COVER_SCALE`) ve dünya boyundan gelir
(`roadNetworkGrid.ts`). Forest örtüsüyle 2 km dünyada, üç
tohumda ölçülen yoğunluk (km / km²): `plain` 2,1–2,3, `hills` 1,8–2,0,
`mountains` 1,4–1,7, `valley` 1,2, `island` 1,5–1,6, `coast` 1,8–1,9.

**Riskler.**

- Yerleşim ucuna bağlı uzun bir kenar, PSL.3'ün yaklaşım sınırlarına (%12–14
  eğim, 4 m kazı / dolgu) uçtan uca girer ve atlanabilir. Atlanan kenar
  halkayı koparır. PRI.3d bu kenarı yerleşimin yakınında böler, PRI.3f kurulan
  ağı denetler.
- Plan makro zemini görür, yol aşaması jeoloji eklenmiş zemini. İkisi
  ayrışırsa güzergâh aşamada yeniden çözülür ve fark raporda görünür.
- Her dünyada yol olduğu için `road` boya kanalı artık boşalmaz. Sekiz katmanı
  dolu örtülerde (ör. Meadow) yerleşimsiz adanın kumsalında rüzgâr dalgası
  katmanı atlanır. Yerleşimli adalarda zaten böyleydi.
- 1 km'lik dar dünyalarda ikinci ya da üçüncü yerleşim sığmayabilir, notlara
  yazılır.
- Yerleşim yerleri değişeceği için PSL karşılaştırma dünyaları yeniden
  kurulur. PSL.4'ün görsel kabulü bundan önce tamamlanırsa karşılaştırma
  kolaylaşır.

**Kabul:** Altı arazi biçiminde (`plain`, `hills`, `mountains`, `valley`,
`island`, `coast`), yerleşimli ve yerleşimsiz dünyalarda ölçütler geçiyor.
40 m'den ve yürüyüş yüksekliğinden çekimlerde ağ dünyanın içinde kapalı.
Kullanıcı görsel kabulü.

### PRI.4 · Doğal yollar: landmark, patika ve harita kenarı

Üretim sırası: arazi (kenar rölyefi dahil) → su → yol ağı → yerleşim →
landmark → patika. Landmark ve patika yerleşimlerden sonra gelir, çünkü
onların çekirdeğinden uzak durur; yol ağını değiştirmez, yalnız ona bağlanır.

| Dilim | İş | Dosyalar | Yapan | Bekler |
|---|---|---|---|---|
| PRI.4a | Harita kenarı: rölyef, nehir kapıları, bant ormanı, kenar görünürlük ölçümü | `edgeRim.ts`, `briefTerrain.ts`, `worldBrief.ts`, `randomWorld.ts`, `groundCover.ts` | Codex `gpt-6.3-astra` | — |
| PRI.4b | Landmark seçimi | `landmarkSites.ts` + test | Codex `gpt-6.3-astra` | — |
| PRI.4c | Patika ağı | `pathNetwork.ts` + test | Codex `gpt-6.3-astra` | 4b |
| PRI.4d | Rastgele dünyaya bağlama, brief, plan görüntüsü | `randomWorld.ts`, `networkSheet.mjs` | Claude | 4a, 4c |
| PRI.4e | Yol aşamasında patika: kazı sınırı, profil, rapor | `stages/roads.ts`, `roadNetworkCheck.ts` | Codex `gpt-6.2-sol` | 4d |
| PRI.4f | Patika kenarı ve bitki koridoru | `groundCover.ts`, foliage / kaya kuralları | Claude | 4e |
| PRI.4g | Referans dünyalar, ölçüm, çekim | `tests/smoke/pri/` | Claude | 4f |

Kenar rölyefi bandın içinde kalır; bandın iç tarafındaki zemin ve dolayısıyla
yol ağının gördüğü arazi değişmez. Nehir haritadan çıkacaksa rölyefte alçak,
kıvrık bir kapıdan geçer. Elle yazılmış ve eski brief'ler alanı vermediği için
aynı baytları üretir.

- [x] Harita kenarı (PRI-K14): ada dışındaki arazi biçimlerinde kenar
      bandında rölyef yükselir (dağ ya da sırt; `macroRelief` ve vadinin
      kapanan uçlarıyla aynı dil) ve band sık ormanla örtülür (var olan
      foliage kuralları, bant maskesi). `coast`'un okyanus kenarı kıyı kalır.
- [x] Landmark üretimi (PRI-K18): rastgele dünya araziden landmark seçer:
      tepe (yerel en yüksek nokta), bakı noktası (açık görüşlü yamaç kenarı ya
      da kıyı yüksekliği), göl ve nehir kıyısı, orman açıklığı. Brief'in
      `landmarks` alanına `role` ve gerekirse `pad` ile yazılır. Sayısı arazi
      biçimine göre değişir.
- [x] Patika ağı: `path` sınıfını üreten adım (PRI.1'de açık kalan boşluk).
      Patikalar ağdan landmark'lara ulaşır, kıyıları izler, ormanda halka
      yapar; çıkmaz ucu bir landmark'tır. Dik yamaçta serpantin `route.ts`'ten
      gelir.
- [x] Patika aileleri (§3): orman patikası, dağ ve yamaç patikası, kıyı
      yürüyüş yolu, doğal yaya patikası. Yalnız arazi (PRI-K2): `road`
      boyası, dar deformasyon, tohumla düzensiz kenar. Kenar ayrıntısı var
      olan foliage ve kaya kurallarıyla gelir.
- [x] Bitki koridoru: patika üstünde ağaç ve çalı yok. Ormanda tepe örtüsü
      patikanın üstünü kapatabilir; gövde patikaya girmez.

**Kabul:** `PriWild`'da patikalar landmark'lara ulaşıyor; ormanda ve kıyıda
doğal görünüyor. Harita kenarı yürüyüş yüksekliğinden ve yollardan
görünmüyor. Kullanıcı görsel kabulü.

### PRI.5 · Kaplamalar ve ilk dört aile

- [x] Dokular: yeni ve eskimiş asfalt, kilit taşı, stabilize çakıl,
      sıkışmış toprak. Starter yoksa Poly Haven ya da Codex imagegen kullan.
      KTX2 + meta (kaynak, lisans). Ölçek ve tekrar kırıcı varyasyon.
- [x] Dört aile tarifi (§3): tarla yolu (iki iz; ortası çimenli, çünkü orta
      `road` boyası almaz), stabilize çakıl, çizgisiz dar asfalt, kilit taşı
      köy sokağı. Tarifler `worldbuilder` ya da `starter` paketinde, öteki
      üretilmiş ön ayarlarla aynı düzende.
- [x] `neutral` profil: `track` tarla yolu, `local` dar asfalt, yerleşim içi
      sokaklar kilit taşı. Bir ikinci profil ya da varyant stabilize çakılı
      seçsin.
- [x] Referans dünyalarda çekim ve ölçüm.

**Kabul:** Dört aile yakın ve araç kamerasından ayırt ediliyor. Tekrar deseni
rahatsız etmiyor. Kullanıcı görsel kabulü.

### PRI.6 · Kavşak ve geçiş

En büyük teknik risk. Önce deneme (spike) yapılır.

- [x] Spike: T, Y ve X kavşağında kolların uç kesitlerinden (port) kavşak
      çokgeni → üçgenleme. Farklı genişlik, 30°'ye kadar dar açı, eğimli
      kavşak. Sahne PRI.3 ağının gerçek kavşak dağılımı. Yöntem v0.19
      kaydında: ana yol kesilmez, yan yol ağızla bağlanır.
- [x] Kavşak yüzeyi güzergâha özel mesh (PRI-K6). Kolların kaplaması,
      bordürü ve banketi kavşakta birleşir; kavşak, en yüksek sınıflı kolun
      kaplamasını alır. `road` boyası kavşağı kapsar.
- [x] `junctions.ts`: kırpma kalır. Port verisi eklenmedi; yollar ve sokaklar
      çizim kurulurken spline uçlarından tek topolojide çözülür.
- [x] Genişlik geçişi (aynı tarif, farklı genişlik) ve yüzey geçişi (toprak →
      asfalt): geçiş boyunca güzergâha özel parça.
- [x] Çıkmaz sokak sonu: yarım daire uç. Geniş dönüş göbeği yapılmadı.
- [x] Kullanıcı: görsel kabul ve PRI-K6 (kavşak saklanmaz, türetilir).

**Kabul:** T / Y / X kavşaklarında boşluk, örtüşme, z-fighting ve çatlak
yok. Bordür ve banket köşeleri bağlı. Kullanıcı görsel kabulü.

### PRI.7 · Kesit ayrıntısı, kenar ve yerleşim

- [x] Bordür, oluk ve kaldırım (PRI-K8). Avlu ve garaj girişinde rampa;
      parsel girişleri yol verisinden.
- [x] Banket ve hendek, kesitten arazi deformasyonu olarak.
- [x] Koridor maskesi: bina setback'i, parsel cephesi ve bitki dışlaması
      tek kesit koridorundan türesin; eski tek `width` anlamı kalksın.
- [x] Yol kenarı yerleşim bandı: `furniture` ve `fences` aşamaları kesitin
      kenar eğrisini kullansın.
- [x] Aileler: toprak köy sokağı, arnavut kaldırımı sokak, kaldırımlı mahalle
      sokağı.

**Kabul:** Köyde sokak, avlu girişi ve meydan bağlantısı doğal görünüyor.
Bina, yol ve bitki çakışması yok (`sceneCheck`). Kullanıcı görsel kabulü.

**Dilimler.** Her dilim kendi başına commit'lenir; sonrakiler öncekine dayanır.

| Dilim | İş | Kim |
|---|---|---|
| 7a | Zemin: bütün yollar tek geçişte işlenir, kavşakta ana yolun kotu korunur; bina pad'i yolun koridoruna girmez | Claude |
| 7b | Koridor: `streetLines` yolun üç genişliğini ayrı verir (taşıt yolu, kesit koridoru, düzlenen zemin); parsel, setback, donatı ve `sceneCheck` koridoru okur | Claude |
| 7c | Kesit: oluk, yükseltilmiş bordür ve kaldırım; köşede ve yol ucunda şerit eşlemesi; üç yeni aile ve dokuları (Poly Haven, CC0) | Claude |
| 7d | Giriş: parselin girişi yol verisine yazılır, mesh orada bordürü ve kaldırımı indirir | Claude |
| 7e | Yerleşim türüne göre sokak; kasabanın içinden geçen ana yolun kesiti | Claude |
| 7f | Banket ve hendek: tarifin `verge` ve `ditch` şeritleri arazi profiline dönüşür | Claude |
| 7g | Kenar bandı: donatı kaldırımın üstünde, çit koridorun dışında; köşe yayları hesaba katılır | Claude |
| 7h | Referans dünyalar, 24 dünyalık denetim, ölçüm, görsel kabul | Claude |

**Kararlar (kullanıcı, 2026-12-17).**

- **Sokak yerleşime göre.** Mezra toprak sokak. Köy kilit taşı; `forest`,
  `alpine` ve `steppe` örtüsünde arnavut kaldırımı. Kasaba kaldırımlı mahalle
  sokağı. Pencereye seçim eklenmez.
- **Ana yol kasabada kaldırımlı.** Kasabanın girişinde bordür ve kaldırım
  kazanır, çıkışında kır kesitine döner. Köyde ve mezrada değişmez.
- **Kaldırım 1,8 m**, bordür 15 cm geniş ve 12 cm yüksek. Lamba kaldırımın
  bordür tarafında durur.
- **Hendek yamaç tarafında.** Ana yol ve çakıl yolda, yalnız arazinin yoldan
  yüksek olduğu yanda; yaklaşık 4 m geniş, 0,4 m derin. Yerleşimde, köprüde ve
  kavşakta yok.

**Kodda bulunanlar (17 Aralık 2026, PRI.6 dünyalarında ölçüldü).**

- **Kırılan yolun nedeni dik yamaç değil.** Yollar araziye sırayla işleniyor ve
  her yolun ucu 4,5 m yarıçaplı düz bir daire basıyor. Sonra işlenen yol,
  öncekinin eğimli zeminini kavşakta bozuyor. Başka bir yola 12 m'den yakın
  mesh örneklerinin %16–24'ü kendi yolunun kotundan 10 cm'den fazla sapıyor,
  en çok 1,7 m. Uzaktakilerin %99'unda bu sapma 1,5 cm'nin altında. Gerçek
  2 m'lik hücre etkisi mesh'in kenarında ve asıl dağda (%6,7; öbür dünyalarda en çok
  %1,6).
- **"Yolun kenarı" iki ayrı yerde.** Spline'ı olan yolda kenar düzlenen zemin
  (4,5 m), yalnız plandaki yolda kesit koridoru (3 m). Parsel bu yüzden kilit
  taşı sokağın kenarından 2 m geride başlıyor.
- **Binaların çoğu sokağa değil ana yola bakıyor.** On iki yerleşimli dünyada
  kasaba binalarının %42–90'ı, köyünkilerin %31–100'ü. Kaldırım yalnız yan
  sokağa konursa kasabanın ana caddesi kaldırımsız kalır.
- **Köşe eşlemesi sıraya bakıyor.** `cornerStrips` şeritleri baştan sırayla
  karşılaştırır: oluklu bir sokak oluksuz bordürlü sokağa bağlanınca iki
  bordür birbirini bulamaz. Ortak şeritleri bulan bir eşleme gerekir.
- **Rampa için yeni geometri gerekmez.** Kavşak ağzının "şeridi aç, köşeyi
  süpür" yolu girişte de çalışır.

### PRI.8 · Off-road

- [x] Kaplama geçişi (PRI.6'dan kaldı): gevşek kaplama sert kaplamanın üstüne
      düzensiz sınırla taşar, iki sert kaplama arasında bordür taşı sırası var.
- [x] İz ve tümsek makro geometrisi, collision'da da (araç için).
- [x] Çamur ve kum: WES ıslaklığı ve su birikintisi var olan hava sisteminden;
      yeni hava sistemi kurulmaz. Fiziksel materyal T27.
- [x] Kayalık off-road: var olan kaya tarifleri yol kenarına ve içine.
- [x] Aileler: çamurlu / kayalık off-road, orman araç yolu, virajlı toprak dağ
      yolu (serpantin `route.ts`'ten), kumlu çöl yolu (`desert`, `steppe`
      cover'ları).
- [x] Üç referans dünyada Doruk K-180 ile sürüş denemesi (kullanıcı sürdü, 2026-12-18).

**Kabul:** Araç izlere oturuyor. Collider görünen yüzeyi temsil ediyor.
Kullanıcı sürüş ve görsel kabulü.

**Dilimler.** Her dilim kendi başına commit'lenir.

| Dilim | İş | Kim |
|---|---|---|
| 8a | Kaplama geçişi: kavşak ağzı ve kesit geçişi iki kaplamayı tek opak yüzeyde karıştırır; sert–sert geçişte taş sırası; collider materyali aynı sınırdan | Claude |
| 8b | Makro kabartma: tarifin `relief` alanı, yan bölünme, dünya konumundan gürültü; çizim ve collider aynı mesh | Codex, inceleme Claude |
| 8c | Yol yüzeyinin fiziği: yol collider'ı arazinin yüzey örnekleyicisini kullanır (yumuşaklık, ıslanınca çamur, iz basma) | Claude |
| 8d | Taze izin ve izlerdeki suyun yol mesh'ine çizimi | Claude |
| 8e | Dört aile: tarif, materyal ve dokular (Poly Haven, CC0) | Claude |
| 8f | Ailenin seçimi: örtü ve arazi; kesit geçişleri PRI.7e'deki gibi | Claude |
| 8g | Yol kenarı ve yol içi kayalar, geçilebilirlik sınırı | Codex, inceleme Claude |
| 8h | Referans dünyalar, çöl dünyası, denetim, ölçüm, K-180 ile sürüş, kabul | Claude |

**Kararlar (kullanıcı, 2026-12-17).**

- **Yol ailesi araziden, parça parça.** Örtü `track` sınıfının ana ailesini
  seçer. Su kenarındaki alçak düzlükte yol çamurlu, dik ve kayalık yamaçta
  kayalık parçaya döner. Pencereye seçim eklenmez.
- **Taze iz yolda da görünür.** Kalıp izler mesh'te ve collider'da; taze iz Faz
  8'in alanında, yolun üstüne çizilir. Mesh'in kendisi çökmez.
- **Toprak yol yağmurda çamura döner** (tarla, dağ, toprak köy sokağı), kuruyunca
  eskiye döner. Çakıl, kum ve sert kaplama dönmez. Çamurlu parça kuruyken de
  yumuşak.
- **Kayalık yol her zaman geçilir:** tekerlek izinde en çok 12 cm, ortada en çok
  18 cm taş.

**Araştırma (17 Aralık 2026, kodla doğrulandı).**

- **Araç izi yol mesh'inde nasıl davranıyor?** Tekerlek yol mesh'ine oturuyor,
  altındaki araziye değil. Yol collider'ının kimliği `road:…`; arazi
  örnekleyicisi (`terrainResidency.samplerFor`) onu tanımıyor. Bu yüzden:
  - batma ve direnç çalışır, ama yalnız tarifin fiziksel materyalinden;
  - hiç iz basılmaz, bu yüzden çizilmez ve sonraki araç ona oturmaz;
  - WES ıslaklığı yolun tutuşunu değiştirmez (arazide değiştiriyor).

  Araziye eskiden basılmış iz yolun altında kalır.
- **Yumuşak yolda mesh mi, arazi mi?** İkisi birlikte, görevleri ayrı. Mesh
  kaplamayı ve kalıp izleri taşır. İz alanı ortaktır: yol collider'ı tek
  katmanlı bir arazi yüzeyi gibi örneklenir ve taze iz aynı alana basılır. Yalnız
  arazi olmaz: boya tek `road` katmanı (PRI-K1), 2 m'lik ızgara da izi taşımaz.
  Taze iz mesh'in köşelerini indirmez, çünkü arazi 2 cm altta; renk, normal ve
  ıslaklıkla çizilir. Yolun tabanı sıkışmıştır, batma arazidekinden sığ tutulur.
- **Makro geometri modülde mi, dünyada mı?** Yalnız enine kesit (izin yeri ve
  genişliği) tariften gelir. İz derinliği, izin kıvrılması, tümsek ve çukur dünya
  konumundan türer ve yol büküldükten sonra eklenir; modül tekrarı görünmez.
  Kabartma taşıt yolunun kenarında, yolun ucunda, kavşak ağzında ve kesit
  geçişinde sıfıra iner. Kavşak üreticisi bu yüzden değişmez. İz tabanı zeminin
  2 cm üstünde kalır, sırtlar yükselir; arazi izin içinden çıkmaz.
- **Yolun içindeki kaya.** Rota çözücüsü, eğim (20°) ve dönüş (8 m) sınırı
  değişmez. Kaya yerleşimi onlara uyar: 14°'den dik ya da 12 m'den dar dönüşte
  yolun içine kaya konmaz. K-180'in tekerleği 0,56 m yarıçaplı, iz ekseni önde
  1,03 m, arkada 0,90 m. Taş tekerlek izinde en çok 12 cm, ortada en çok 18 cm
  çıkar. Büyük kayalar taşıt yolunun dışında durur.
- **Kaplama geçişi.** `forge.material`'in katman karışımı (`layerBlend`) iki
  yüzeyi tek opak çizimde karıştırıyor. Geçiş parçası köşe başına bir kaplama
  payı taşır. Sınır dünya konumundaki gürültüyle kırılır. Ek katman yok, bu yüzden
  z-fighting de yok.

**Uygulama (17 Aralık 2026).** `0c16df04`, `2665c67a`, `93df860e`, `0c15ac53`,
`23dd169d`, `122efdcf`.

- **Aile seçimi** (`worldbuilder/groundRoads.ts`, yalnız `terrainVersion` 3).
  Bölge profilinin `groundRoads` alanı sınıf başına `hillside`, `soft` ve `rocky`
  tarifini verir. Ortalama yamaç 11° ve üstüyse yolun tamamı dağ yolu. Su
  kenarındaki alçak düzlük (9°'ye kadar) ve çukur çamurlu, 20°'den dik yamaç
  kayalık parça. Parçalar en az 30 m, yol uçları 24 m kendi kesitinde. `forest`
  orman yolu, `alpine` dağ yolu, `desert` / `steppe` kum yolu kullanır.
- **Kayalar** (`worldbuilder/build/trackRocks.ts`). Yol içi taş ve kenar kayası
  dünyanın kendi kaya ailesinden, yalnız kayalık parçada.
- **Boya tam güçte.** 0,6 güçle boyanan yeni yolların üstünde eğrelti ve ot
  çıkıyordu. Orman yolunda 0,85; seyrek ot kalır.
- **İnce tabaka kolay yuvarlanır.** Yumuşak katmanın direnci kalınlığıyla
  orantılı. Kum yol önce kumsal gibi davranıyordu: tam gazla 10 km/sa. Şimdi
  16–23 km/sa. Tarifteki `softDepth` bunu ayarlar.
- **Mesh üretimi.** Kabartma üçgen sayısını artırdı (patikası bol dünyada 612 bin
  → 1 milyon). Kaynak ve zemine oturtma hızlandırıldı, çıktı baytları aynı: o
  dünyada 5,3 → 2,5 sn (PRI.7'de 3,1 sn).
- **Sürüş ölçümü** (K-180, Play, otomatik sürücü). Dört yeni parçada yan eğim
  en çok 1,9°, şeritten sapma ortanca 0,04–0,25 m. Çamurda 7–10 km/sa (Faz 8
  pistinde 9–10), kayalık yolda yokuş aşağı 25 km/sa. 15°'lik kayalık yokuşu ve
  sırılsıklam dağ yolunu çıkıyor; ikincisinde 3–7 km/sa.
- **Denetim düzeltmesi.** PRI.6–PRI.7'nin 24 dünyalık denetimi `terrainVersion` 3
  olmayan dünyalar kuruyordu, bu yüzden yalnız v3'te çalışan davranışı
  görmüyordu. Betik artık pencerenin isteğini (`randomWorldRequest`) kullanıyor.
  28 v3 dünyada 349 ağzın 4'ü sorunlu; aynı 4 ağız PRI.7 kodunda da sorunlu.
  En büyüğü ana yola neredeyse paralel sokak (PSL.5).
- **Performans.** Eski ve yeni dünyalar üç tur ölçüldü (sürüş kamerası, 25 m/s).
  GPU ortancası eski / yeni: PriVillage 10,3–11,1 / 10,6–11,1 ms, PriWild
  15,9–17,9 / 16,4–16,7 ms, PriMountains 9,7–10,0 / 9,7–9,9 ms. Kare p95'i 35–48 /
  35–40 ms. Turlar arası oynama farktan büyük; ölçülebilir bir maliyet yok.

### PRI.9 · Aşınma ve yol çizgileri

- [x] Üç bakım seviyesi (PRI-K10): çatlak, yama, kenar bozulması, aşınmış
      çizgi; materyal varyantı ve tohumla. Her yolda aynı desen olmasın.
- [x] Yol çizgileri: yolun kendi kaplamasında, gölgelendiricide. Köy yollarında
      çizgi olmaz.
- [x] Aileler: iki şeritli kırsal yol, beton kırsal yol.

**Kabul:** Yeni / eskimiş / bakımsız yollar anlamlı biçimde ayrışıyor. Uzakta
çizgi titremesi yok. Kullanıcı görsel kabulü.

**Dilimler.** Her dilim kendi başına commit'lenir.

| Dilim | İş | Kim |
|---|---|---|
| 9a | Deneme: çizginin yalnız taşıt yolunda kalması, kavşak yüzeyinde durum, uzakta titreme ölçümü | Claude |
| 9b | Şema: tarifte `markings`, spline parçasında `mesh.condition` | Claude |
| 9c | `engine/terrain/roadMarkings.ts`: zincirin yolundan ve ağızlarından çizgi aralıkları, saf fonksiyon + test | Codex, inceleme Claude |
| 9d | `engine/worldbuilder/roadCondition.ts`: ağdan ve yerleşimlerden yol başına bakım seviyesi, saf fonksiyon + test | Codex, inceleme Claude |
| 9e | Dokular: bakımsız asfalt (Poly Haven, CC0), çatlak ve yama atlası (Codex imagegen); KTX2 + meta | Codex, inceleme Claude |
| 9f | Gölgelendirici: çizgi, aşınma, beton derzi; ayarlar editörde açık | Claude |
| 9g | Bağlama: köşe niteliği, seviyeye göre materyal, iki aile tarifi, profil ve World Builder aşaması | Claude |
| 9h | Referans dünyalar, çekim, titreme ve performans ölçümü, görsel kabul | Claude |

**Kararlar (kullanıcı, 2026-12-18).**

- **Çizgi ayrı mesh değil.** Yolun kendi kaplamasında, gölgelendiricide çizilir.
  Opak çizim yolunda kalır, üst üste binme olmaz, kavşakta kırpma gerekmez.
- **Bakım seviyesi yol başına.** Kasabanın içi ve kasabaya giren ana yol yeni.
  Kırsaldaki ana yol ve köy bağlantıları eskimiş. Çıkmaz uçlar ve yerleşimden uzak
  bağlantılar bakımsız. Üstüne tohumla yaklaşık %20 sapma.
- **Beton yol** `farmland` ve `meadow` örtüsünde köye ve mezraya giden `local`
  bağlantılarda.
- **Çizgi kuralları.** Beyaz; ortada kesik, kenarlarda düz. Kavşak önünde ve dar
  virajda orta çizgi düz. Kasabanın kaldırımlı ana yolunda yalnız orta çizgi. Dar
  asfaltta, sokakta ve köy yolunda çizgi yok.
- **Çatlak ve yama dokudan gelir**, gürültü tarifinden değil. Bakımsız yolda çukur
  (geometri) yok.

**Kodda bulunanlar (18 Aralık 2026).**

- **Yol UV'si metre.** `u` orta çizgiden yana uzaklık, `v` zincir boyunca kesintisiz
  uzaklık. Kesik çizgi modül sınırında kopmaz.
- **Kavşak ve giriş yüzeyleri başka UV kullanır.** Çizgi yalnız UV'den çizilirse
  orada rastgele çizgiler çıkar. Bu yüzden çizgi ve aşınma bir köşe niteliğiyle
  taşınır; `patchPart` bilmediği niteliği sıfırlar, çizgi kavşakta kendiliğinden
  kesilir. Aşınma değeri yamaya ayrıca yazılmalı.
- **Bakım seviyesi bugün tarifte.** Tarif üç seviyenin materyalini biliyor, GLB'ye
  yalnız biri giriyor; `neglected` hiçbir tarifte dolu değil. Seviye yol başına
  seçilince üç materyal de kesite yazılır, çizim parçası seviyesine göre materyal
  alır. Tarif ve GLB çoğalmaz.

**Uygulama (18 Aralık 2026).** `253ec8a1`.

- **Çizim** (`render/materials/roadPaint.ts`, `surfaceDamage.ts`). Çizgi, beton
  derzi ve kırılan kenar yolun kendi materyalinde; ayarları tarifte (`markings`,
  `slabs`, `edge.crumble`). Çatlak, ziftli onarım ve yama materyalin `damage`
  grubunda, maske dokusundan; dünya gürültüsü yalnız yerini seçer.
- **Çizginin yeri** (`engine/terrain/roadMarkings.ts`) köşe niteliğiyle gelir.
  Dördüncü bileşen yüzeyin yolun kendi çerçevesinde olup olmadığını ve hangi
  kenarın kavşağa açıldığını söyler. Onsuz kenar kırılması kavşak ağzını toprak
  rengine boyuyordu.
- **Bakım seviyesi** (`worldbuilder/roadCondition.ts`, `roadCare.ts`) spline
  parçasında `mesh.condition`; Landscape panelinden değiştirilir.
- **Beton yolun tanımı.** Köy ve mezra halka yolun üstünde durur; `local` yollar
  onlara doğrudan değil kavşaktan varır. Bu yüzden "köye giden" yol, bir ucundan
  yol boyunca 700 m içinde en yakın yerleşimi köy ya da mezra olan yoldur
  (kullanıcı onayı, 2026-12-18). Kesit bölge profilinin `accessRoads` alanından gelir.
- **Referans dünyalarda dağılım.** PriVillage: 1,7 km beton; iki şeritli 4,2 km
  eskimiş; dar asfalt 0,5 km bakımsız, 0,35 km eskimiş. PriWild: iki şeritli
  3,6 km eskimiş, 1,2 km bakımsız. PriMountains: iki şeritli 1,2 km yeni, 2,8 km
  eskimiş; 1,2 km beton.
- **Titreme.** Aynı kavşak bakışı eski ve yeni kodda, kamera kare başına 8 cm yana
  kayarken. Uzaktaki yolda değişimin %99'luk dilimi çizgili ve çizgisiz aynı
  (7 / 255). Satır başına çizginin toplam ışığı yakında %0,7, uzakta %4,7 oynuyor:
  çizgi kayıyor, yanıp sönmüyor.
- **Performans.** Eski ve yeni dünya üç tur dönüşümlü. GPU ortancası eski / yeni:
  PriVillage 9,9–10,0 / 10,1 ms, PriWild 10,3–10,5 / 10,0–10,6 ms. Kare p95'i
  PriVillage'da üç turda da yaklaşık 1 ms yüksek (32,1–32,3 / 33,0–33,4 ms),
  PriWild'da 34,9–35,1 / 35,1–35,6 ms. PriMountains ölçülmedi.

### Yol genişlikleri (PRI.10'dan önce)

Yollar iki aracın karşılıklı geçemeyeceği kadar dardı. Köprü, duvar ve bariyer
yol genişliğine göre boyutlanacağı için genişlik PRI.10'dan önce değişti
(`3e76943c`, `ca06ef37`). Kullanıcının görsel kabulüyle kapandı (27 Aralık 2026).

| Tarif | Kaplama (m) | Kesit |
|---|---|---|
| `TwoLaneAsphalt` (kırsal ana yol) | 5,8 → 11 | 2 × 4 m şerit, iki yanda 1,5 m asfalt banket |
| `MountainAsphalt` (dağda kırsal ana yol) | 5,8 → 8 | 2 × 3,5 m şerit, iki yanda 0,5 m asfalt banket |
| `SidewalkRoad` (kasaba ve City ana caddesi) | 5,8 → 11,4 | 2 × 3,5 m şerit, iki yanda 2,2 m park cebi; kaldırım 1,8 → 2,5 m |
| `NarrowAsphalt`, `ConcreteRoad` | 4,6 → 6,5 | İki yön, orta çizgisiz |
| `GravelRoad` | 4,4 → 6,5 | İki yön |
| `SidewalkStreet` (ara sokak) | 4,4 → 6,5 | İki yön, orta çizgisiz |
| `PavedStreet`, `CobbleStreet` | 5 → 6 | İki yön |
| `EarthStreet` | 4,2 → 5,5 | İki yön |
| Altı `track` tarifi | değişmedi | Bilerek tek şerit |

- **Banket ve park cebi** ayrı şerit parçası değildir: kaplama geniştir, kenar
  çizgisi `markings.inset` kadar içeridedir. `inset` üst sınırı 2 → 3 m oldu.
- **Çizgi** kesit değişen yerde artık kesilmiyor, bir yolun kenar çizgisinden
  öbürününkine kayıyor (`roadJunctions.ts`). Kavşak ağzında ve yol ucunda ek iş
  gerekmedi.
- **Sokak budaması.** Boş uç tam kesilince bina kaybolan sokakta ucun bir kısmı
  kesilir. Genişlemenin getirdiği tek yeni ihlal böyle kalktı.
- **Geçiş payı.** İki K-180 (2,45 m) şerit ortalarında: kırsal ana yolda arada
  1,55 m, ana caddede 1,05 m, 6,5 m'lik yollarda 0,80 m. Ara sokakta önceden
  0,25 m iç içe giriyorlardı.

**Karşılaştırma.** 20 dünya, aynı tohumlar. Kural ihlali ve geometri kesişimi
hiçbir dünyada artmadı; ana yolların (`collector`) en büyük eğimi değişmedi. Düz
arazide ve vadide bina kaybı yok. Eğimli arazide bina sayısı:

| Dünya (tohum) | Bina | Eksik |
|---|---|---|
| Tepe City (7) | 127 → 125 | 44 → 46 |
| Tepe City (41) | 52 → 43 | 119 → 128 |
| Tepe kasabası (7) | 37 → 28 | 27 → 36 |
| Dağ köyü (5) | 20 → 17 | 8 → 11 |
| Dağ kasabası (9) | 23 → 22 | 41 → 42 |
| Dağ kasabası (3) | 30 → 27 | 34 → 37 |

Kazı tepede %34–39, vadide %52–54, dağda %21–22 arttı. Yerel yolların en büyük eğimi
en çok 1,1 puan, dağ köyünün sokağında %9,7’den %14’e çıktı.

**Dağda ana yol 8 m** (kullanıcı, 2026-12-27; `ca06ef37`). 11 m'lik yol yamacı derin
kesiyordu. Dağ dünyası ana yolunu `MountainAsphalt`'tan alır: 2 × 3,5 m şerit,
0,5 m banket; iki kamyonun arası 1,05 m. Seçimi bölge profilinin `roadVariants`
alanındaki `landforms` yapar. Kasabanın içindeki cadde değişmez. Kazı 11 m'ye göre
%18–21 azaldı:

| Dağ dünyası (tohum) | Kazı, bin m³ (5,8 / 8 / 11 m) | En derin yarma, m |
|---|---|---|
| Kasaba (3) | 120 / 146 / 179 | 10,6 / 11,2 / 13,1 |
| Köy (5) | 170 / 205 / 260 | 13,1 / 14,7 / 16,8 |
| Kasaba (9) | 97 / 118 / 149 | 14,9 / 17,0 / 18,4 |

**Park cebi kavşaktan önce biter** (kullanıcı, 2026-12-27; `ca06ef37`). Bordür yan yoldan
ve caddenin kendi bittiği kavşaktan önce kenar çizgisine kadar çıkar, arkasındaki
kaldırım genişler (`roadBays.ts`). İki kavşak arasında bir araçlık yer kalmıyorsa
cep hiç açılmaz. Cep ayrı alan değildir: kaldırımlı yolda kenar çizgisi bordürden
1,6 m'den uzaksa aradaki asfalt ceptir. T kavşağın karşı tarafında cep sürer.

### PRI.10 · Yol yapıları

- [x] Yolun kaplaması ve çizgisi köprünün üstünden kesilmeden geçiyor; uçlar
      araziye oturuyor.
- [x] Köprü: üç Blender ailesi (beton tabliye, taş kemer, ahşap) aile onayıyla,
      greybox tabliyenin yerine.
- [x] İstinat duvarı ve bariyer: ortak doğrusal modül, değişken yükseklik; dağ
      yolu ailesi bunlardan oluşur.
- [x] Menfez: yol altındaki kuru çukurlarda.
- [x] Şev boyası: yarmada açık kaya, dolguda toprak ve ot (TGE jeolojisi).
- [x] Basamak: dik patika kesiminde taş / ahşap.
- [x] Kullanıcının görsel ve sürüş kabulü (27 Aralık 2026).

**Kabul:** Köprüde kaplama ve çizgi kesilmiyor, nehir yatağı kapanmıyor, araç
köprüye sıçramadan giriyor. Bariyer ve duvar kavşağı, parsel girişini ve köprü
ağzını kapatmıyor; yapı araziden kopmuyor, içine gömülmüyor. Çözülemeyen geçiş
uyarı veriyor. Basamak patikaya boşluksuz bağlanıyor ve yürünüyor. Performans
eski ve yeni dünyada üç tur dönüşümlü ölçülüyor. Kullanıcı görsel kabulü.

**Dilimler.** Her dilim kendi başına commit'lenir. Codex ayrı worktree'de
çalışır; diff'i Claude inceler, testleri koşar, commit'i atar.

| Dilim | İş | Kim | Önce biten |
|---|---|---|---|
| 10a | Yol kaplamasını köprüden geçirme, uçlarda dikişsiz birleşme, çarpışma | Claude | — |
| 10b | Doğrusal modül (`engine/procgen`): duvar, bariyer, menfez ağzı, basamak; saf geometri + test | Codex astra, inceleme Claude | — |
| 10c | Duvar, bariyer ve menfezin yeri: kavşak, giriş ve köprüde boşluk bırakan saf fonksiyon + test | Codex sol, inceleme Claude | — |
| 10d | Taş duvar, ahşap ve çelik dokuları (Poly Haven, CC0); KTX2 + meta | Codex sol, inceleme Claude | — |
| 10e | Üç köprü ailesi: Blender betiği, parçalar, kontrol çekimleri; **kullanıcının aile onayı** | Codex astra, inceleme Claude | — |
| 10f | Köprü parçalarını açıklığa dizme, greybox'ın yerine bağlama | Claude | 10a, 10e onayı |
| 10g | Duvar, bariyer ve menfezin çizimi, çarpışması, bitki boşluğu; şev boyası | Claude | 10b, 10c, 10d |
| 10h | Basamak: dik patika parçalarını birleştiren planlayıcı (Codex sol), araziye bağlama (Claude) | İkisi | 10b |
| 10i | Referans dünyalar, K-180 ile sürüş, önce / sonra performans, kabul sayfası | Claude | hepsi |

10a–10e aynı anda başlayabilir.

**Kararlar (kullanıcı, 2026-12-18).**

- **Köprü parça takımı.** Kenar ayağı, tekrarlanan orta açıklık ve korkuluk.
  Açıklık 31–51 m arasında değişiyor; tek model esnetilirse bozulur.
- **Köprü türü yol sınıfından.** `collector` beton tabliye, `local` taş kemer,
  `track` ahşap. Çelik köprü sonraya kalır.
- **Uçurum tarafına bariyer, yarma tarafına duvar.** Bariyer `collector`'da çelik,
  `local`'de ahşap dikme. Taş istinat duvarı yarma 2,5 m'yi geçince. Dolgu
  tarafında duvar yok, toprak şev kalır.
- **Veri spline'da.** Duvar, bariyer ve menfez hendek gibi yolun spline verisinde
  durur, geometri çizimde üretilir; yol editörde taşınınca onlar da gelir.
- **Menfez kuru çukurda.** Küçük dere üretilmediği için dere geçişi değil, yol
  altındaki çukur.
- **Sığ su geçişi ertelendi.** Nehir kıyısını yeniden oymak gerekir; ana plandaki
  Yüzey.8 (nehir yatakları) ile çakışır.
- **Ahşap yürüyüş platformu ertelendi.** Önce göl kıyısına inen patika gerekir;
  ana plandaki Yüzey.9 (göl kıyıları) ile birlikte ele alınır.
- **Şevde yalnız boya.** Şevin biçimi ana plandaki Yüzey.5'in işi.

**Ölçüm (18 Aralık 2026).** 31 v3 dünya; 183,8 km kaplamalı yol, 27,7 km patika.
Yol genişlikleri değişmeden önce ölçüldü; ölçüm betikleri önbellek temizliğinde silindi.

| Konu | Bulgu |
|---|---|
| Köprü | 59 geçiş (`collector` 32, `local` 17, `track` 10); açıklık 31–51 m, ortanca 33 m. Küçük açıklık yok: nehirler 8 m geniş, her kıyıya `BRIDGE_BANK_REACH` 12 m ekleniyor |
| Geçiş kesiti | 28 dünyadaki 52 köprüde tabliye yatağın yaklaşık 4 m üstünde, kıyı 32–43° dik; `track` geçişlerinde 35–38° |
| Uçurum tarafı | Düzlenen zeminin 5 m dışında zemin yol kenarlarının %16'sında 2,5 m'den, %8'inde 4 m'den fazla aşağıda. Doğal yamaç da bu sayının içinde |
| Yarma tarafı | Aynı ölçüyle %5'inde 2,5 m'den, %1,6'sında 4 m'den fazla yukarıda |
| Menfez adayı | Yol dibinde çukur olan 28 yer (kaba ölçüm), dünya başına yaklaşık bir |
| Basamak adayı | Patikanın %4'ü 20°'den dik: 209 parça, ortanca 4,3 m. 30°'den dik yalnız 12 m |
| Platform adayı | Hiçbir patika nehre 6 m'den, göle 40 m'den yakın değil |

**Kodda bulunanlar.**

- **Köprü** (`worldbuilder/bridges.ts`, `stages/roads.ts`). Köprü parçasının
  spline segmentinde mesh, deformasyon ve boya yok; tabliye
  `structure.bridge` rolünde küp. Kaplama bu yüzden köprüde kesiliyor. Küpün
  uçları araziye tırtıklı giriyor, köprü nehri eğik geçebiliyor.
- **Hendek örnek alınacak yol.** `worldbuilder/roadDitches.ts` yeri seçer,
  spline'ın `deform.ditches` alanına yazar, `engine/terrain/roadDitch.ts` işler.
  Kavşak, parsel ve su boşluğu da orada.
- **Basamak ve istinat yer tutucuları** küp: `structure.stairs`,
  `structure.retainingWall` (`terraces.ts`, `stairCuts.ts`, `stages/buildings.ts`).
  Patika `stages/roadTrails.ts`'te araziye oturuyor. Bölge profilinde
  `structure.*` rollerinin model eşlemesi yok.
- **Şev boyası** için açık kaya kuralı `erosionPaint.ts`'te hazır.

**Riskler.** Bariyer kilometrelerce tekrar eder; çizim maliyeti 10g'nin başında
ölçülür. Taş kemer en zor aile: 33 m'lik açıklık birkaç kemer ister, orta ayaklar
suya basar.

**Uygulama (27 Aralık 2026).** 10a–10i `main`'de, push yok, tam kapı koşmadı.
Kullanıcı aynı gün görsel sonucu ve sürüşü kabul etti; faz kapandı.

| Dilim | Commit |
|---|---|
| 10a kaplama köprüden geçer | `7286e6c8` |
| 10b, 10c modül ve yer seçimi | `2bce5bb6`, `5186fb91`, `7c3e6f6b` |
| 10d dokular | `db54df49` |
| 10e, 10f köprü aileleri ve dizilişi | `a49cb7bf`, `28f014e8` |
| 10g çizim, çarpışma, bitki boşluğu, şev boyası | `72cc205f`, `f278c9e4`, `4e2e07c7` |
| 10h basamak | `ea8171bc` |
| 10i düzeltmeler | `bf70534a`, `6f3ef152`, `b7b50e6a`, `ec1a0f78` |

**Uygulamada verilen kararlar (kullanıcı).**

- **Taş duvar en çok 3 m.** Yarma daha derinse duvarın üstünde dik şev kalır ve
  açık kaya boyanır.
- **Üç köprü ailesi** (beton, taş, ahşap) onaylandı.

**Uygulamada seçilenler.** Ölçü koda yazılmaz; genişlik yalnız yol tarifinden gelir.

- **Köprü.** Segmentte `deck: { width, style? }`; yol mesh'i üstünden geçer, parçalar
  `bridgeLayout.ts` ile dizilir. `collector` ve üstü beton, `local` taş,
  `track` ahşap. Eski level'ların küp tabliyesi olduğu gibi yüklenir. Bir metreden uzun
  bitkiler köprüden 2 m uzakta. Köprü zeminden 7 m'den yüksekse uyarı.
- **Duvar, bariyer, menfez, basamak** segmentin `structures`, `culverts`, `steps`
  alanlarında; malzeme ve köprü seti arazinin `roadStructures` alanında. Duvar olan
  yerde hendek yok. Bariyer köprüye son 10 m'de korkuluk hizasına girer.
- **Raf.** Duvar ve bariyer tarafında zemin yol kenarından sonra 2,4 m daha yol
  seviyesinde kalır, şev ondan sonra başlar. 2 m'lik arazi ızgarası yoksa duvar dibinde
  toprak tepecik, bariyer dibinde çukur bırakıyordu.
- **Duvarın çarpışması** yalnız ön yüzü ve geriden başlayan üst örtüsüdür. Kapalı
  gövdede sürtünen kamyon ek yerlerinde duruyordu (72 denemede 16; şimdi 2, ikisi de
  karşı bariyere gerçek çarpma).
- **Köprü ucunda eğim** tabliyeye yayılmaz, yol tarafında yumuşar
  (`roadProfileSmooth.ts`).

**Ölçüm (16 dünya: 12 nehirli, 4 nehirsiz dağ / tepe).** Eski dünyalar aynı gün, yapılar
yokken üretildi.

| Konu | Önce | Sonra |
|---|---|---|
| Bina | 514 | 514 |
| Yol kuralı ihlali | 1 | 1 |
| Küp tabliye | 35 | 0 |
| Duvar / bariyer | — | 51,3 km / 46,2 km |
| Menfez / merdiven | — | 31 / 141 |
| Başka yola giren yapı | — | Kavşak ağzında 7 m, en çok 0,4 m derin |

Yapılardan önce `collector` kenarlarının %21'inde yarma, %25'inde uçurum 2,5 m'yi
aşıyordu; `local` yolda %9 ve %12. 3 m'lik duvar `collector` yarmalarının %21'ini,
`local` yarmalarının %38'ini tek başına kapatır.

**Sürüş (K-180, sabit adım).** Köprü girişinde tepe düşey ivme:

| Köprü | Hız | Giriş, m/s² | Eğim yumuşamadan önce |
|---|---|---|---|
| Beton, dağ | 50 km/sa | 5,7 | 7,9 |
| Taş, dağ | 50 km/sa | 6,7 | 11,7 |
| Ahşap `track`, dağ | 50 km/sa | 10,6 | 13,3 |
| Ahşap `track`, dağ | 30 km/sa | 5,9 | — |
| Beton ve taş, ova / vadi | 50 km/sa | 0,7–2,9 | — |

Dağdaki ahşap köprüden sonra yol tepe yapıp iniyor: 50 km/sa'te 26, 30 km/sa'te
8 m/s². Yarma sınırı (4 m) daha fazla yumuşatmaya izin vermiyor.

**Performans** (1080p `high`, eski ve yeni dünya üç tur dönüşümlü, iki dağ dünyası).
Sabit pozlarda GPU farkı −1,1…+0,3 ms (duvar arkasını kapattığı için bazen iner), 25 m/s
sürüşte −0,5…+0,3 ms. Kare CPU'su sabit pozda 0,4–0,7 ms, sürüşte 0,7–1,2 ms artar; hücre 128
m'den 256 m'ye çıkınca yapıların payı 0,7'den 0,4 ms'ye indi.

**Kabulden sonra düzeltilenler (27 Aralık 2026, görsel kabul kullanıcıda).**

- **Yolu kesen duvar** (`1e7ab997`): iki yakada aynı yerde biten duvar ya da bariyer tek
  parça sanılıp yolun üstünden bağlanıyordu; 18 dünyada 13 yer vardı. Yeniden taranan
  altı dünyada ve L01'de 0.
- **Yanıp sönen dolgu** (`fd3e78a2`): arazi yüzey önbelleği, içeriği değişen sayfayı yenisi
  çizilene kadar gösterir; dolgunun yedek rengi o noktadaki boyanın ortalamasıdır. Aynı
  duvar boyunca 360 karede 25'ten fazla parlama vardı, şimdi 0.
- **Menfez** (`d30a1da9`): gövde yolun altından iki ağız arasında kesintisiz geçer, şevden
  taşan kısmı toprak örter, önünde yanlara alçalan alın duvarı durur. Önceden 68 ağzın
  65'inde kutunun arkası açıktaydı.

**Açık kalanlar.**

- Dik yarmada arazi dokusunun düşey uzaması [Yüzey.4d](FORGE_WEBGPU_REBUILD_PLAN.md#yuzey-4d) ile giderildi (`9226820b`, görsel kabul alındı).
- Duvar arkasındaki dolgu örtüsü yakından bulanık.
- Menfezin içi görünmüyor: arazide delik açılamadığı için ağızdan 0,8 m sonra karanlık.
- Editör panelinde köprü ve yapı alanı yok; elle taşınan yolun şev boyası yerinde kalır.
- Köprüde ıslaklık / kar, WebGL2 ve üretim build'i denenmedi.
- İki merdiven bütünüyle zeminde kaldığı için çizilmiyor, planlayıcı uyarmıyor.

### Ertelenenler

Kent ve otoyol ailesi (bulvar, refüj, bisiklet yolu, otoyol, rampa, döner ve
katlı kavşak), tünel. PRI.10'dan: sığ su geçişi, ahşap yürüyüş platformu, çelik
köprü (nedenleri PRI.10 kararlarında). Izgara ve radyal sokak deseni [PSL planında](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md). Bir oyun
isteyince ayrı adım olarak açılır.

## 5. Teknik notlar

### 5.1 Kesit ve koridor

Kesit soldan sağa bileşen listesidir. Toplamı koridordur; parsel, bina
setback'i, bitki dışlaması ve boya genişliği yalnız koridordan türer.
`roadClass`'ın varsayılan genişlikleri yalnız tarif seçilmemiş sınıf için
geçerli kalır (rota çözücünün eğim ve dönüş yarıçapı sınırları
değişmez).

### 5.2 Kenar karışımı

Hedef, mesh kenarının araziye "yapıştırılmış şerit" gibi görünmemesi.
Önerilen sıra, ucuzdan pahalıya:

1. `road` boyası mesh'ten geniş tutulur. Böylece kenarın altında ve çevresinde
   zemin zaten yol tabanı görünür; çimen kenara kadar gelmez.
2. Kenar şeridi araziye birkaç santim gömülüdür; arazi deformasyonu taşıt
   yolunu düzlerken kenarı yumuşatır.
3. Kenar şeridinde kaplama, karışım ağırlığıyla arazi rengine geçer. WebGPU'da
   renk arazi yüzey önbelleğinden okunur (kaya ve bitki de aynı yolu
   kullanıyor). Önbellek yoksa (WebGL2, kapsam dışı) kaplamanın kenar tonu
   kullanılır.
4. Gerekirse kenara gevşek çakıl ya da ot şeridi eklenir. Bu, var olan
   foliage ve kaya kurallarıyla yapılır, yeni sistem gerekmez.

Saydam ya da dither'lı kenar GPU güdümlü çizim yolunun opak kısıtına uymaz.
Yalnız bu dört adım yetmezse ayrı kararla açılır.

### 5.3 Performans

Var olan `roadMeshes.ts`, batch ve statik collision hattı kullanılır. Düz
modül tekrarlandığı için benzersiz geometri yalnız kavşak ve geçişlerde
oluşur. Her faz `forge stats` ve `measure:world-builder` ile taban ölçümle
karşılaştırılır. Ölçülmemiş bir eşik hedef gibi yazılmaz.

### 5.4 Yol ağı

- Ağ brief'e bir kez yazılır (DU: bir kez üret). Build aynı brief'ten aynı
  baytları üretir. Ajan brief'i elle de yazabilir; ağ ölçütleri her brief'te
  çalışır, ağ üreticisi yalnız rastgele dünyanın bir adımıdır.
- İskelet doğal arazi ve su üzerinde seçilir. Plan çizgisi dağları alçaltmaz.
  Yalnız çözülen güzergâhın kesiti ve yerel şevleri zemine işlenir.
- Kenar bandı (PRI-K13) ağın ve rölyefin ortak girdisidir: ağ içine girmez,
  rölyef ve orman onu kapatır (PRI-K14).
- Ağın arazi biçimine göre karakteri (PRI-K17). Sayısal yoğunluk ölçülmeden
  yazılmaz; PRI.3'te seçilip ilerleme kaydına girer.

| Biçim | Ana ağ | Doğal yollar |
|---|---|---|
| `plain` | Gevşek halka ve çapraz bağlantılar | Tarla sınırında tarla yolları, ormanda orman araç yolu |
| `hills` | Tepeler arasındaki düzlüklerden geçen halka | Tepe ve bakı noktası patikaları |
| `mountains` | Vadi tabanında seyrek omurga, geçitlerden serpantin | Yamaç ve zirve patikası; yoğunluk en düşük |
| `valley` | Vadi tabanı boyunca; nehir varsa iki yaka köprülerle halka olur | Yan vadilere arazi yolu, yamaç patikası |
| `island` | Kıyıya paralel halka | İç kesimde tepeye patika, kıyı yürüyüş yolu |
| `coast` | Kıyıya paralel yol ve iç halka | Kıyı yürüyüş yolu, bakı noktası |

Cover türleri sınıfın ailesini seçer: `farmland` tarla yolu, `forest` orman
araç yolu ve orman patikası, `alpine` dağ patikası, `desert` / `steppe` kumlu
ya da toprak yol, `meadow` doğal patika.

## 6. Araştırma önerilerinin karşılığı

| Araştırma önerisi | Bu plandaki karşılığı |
|---|---|
| Beş eksen (işlev, yüzey, kesit, bağlam, bakım) | Sınıf + tarif + profil seçimi; bağlam bölge profilinde (DU6) |
| Planning katmanı (roadGraph, ağ hiyerarşisi) | Ağ üreticisi ve ağ ölçütleri (PRI.3); brief'e bir kez yazılır |
| Terrain / mesh / hybrid kipleri | Yalnız-arazi (patika) ve mesh; yüzey her zaman mesh (PRI-K1, K2) |
| Road Recipe, yerel override zinciri, `generatedBy`, korumalı alan, kısmi yeniden üretim | `forge.roadRecipe` var olan tarif ailesinde; override ve yeniden üretim yok (DU4) |
| Prosedürel PBR doku | Starter → Poly Haven / Codex imagegen (PRI-K4) |
| Decal ile aşınma ve çizgi | Materyal varyantı ve şerit mesh'i; decal sistemi yok |
| Parametrik köprüler (PR7) | Blender parça takımı; menfez, istinat, bariyer ve basamak doğrusal modül (PRI-K7) |
| Procedural Road Editor (8 panel) | Var olan tarif paneli + Details + önizleme (PRI-K9) |
| Altı bakım seviyesi | Üç (PRI-K10) |
| Otoyol, döner kavşak, tünel, kent | Ertelendi (PRI-K12) |
| PR1–PR11 sırası | PRI.0–PRI.10 |

## 7. Referans görseller

`C:\Users\emret\Desktop\Referans Görseller\roads` (depoda değil; lisansı
belirsiz web görselleri, yalnız referans). Kabul çekimlerinde karşılaştırma
için kullanılanlar:

- **Doğal yollar:** `İşlevlerine Göre Yollar/Doğal Yollar/*`: orman
  patikası, dağ ve yamaç patikası, göl ve park yürüyüş yolu, doğal yaya
  patikası, basamaklı yaya yolu, ahşap yürüyüş platformu.
- **Köy:** `Köy Yolları/Toprak köy sokağı`, `Kilit taş döşeli köy yolu`,
  `Evler arası dar geçit`, `Köy içi ana asfalt yol`.
- **Kırsal:** `Kırsal Yollar/Stabilize çakıl yol`, `Çizgisiz dar asfalt yol`,
  `Beton kırsal yol`.
- **Off-road:** `Arazi Yolları/*`: tarla ve çiftlik yolu, çamurlu ve
  tekerlek izli yol, kayalık engebeli araç yolu, orman araç yolu, virajlı dağ
  ulaşım yolu, kumlu çöl yolu.
- **Yapı:** `Özel Yol Yapıları/Menfez`, `İstinat duvarı`, `Sığ su geçişi`.
- **Kavşak ve kesit şemaları:** `Kavşak ve yol bağlantısı.png`,
  `Yol kesiti örnekleri.svg`.
- **Yüzey:** `Yüzey Malzemeleri/*` doku üretiminde ton ve ölçek referansı.
  Doğrudan doku olarak kullanılmaz.

## İlerleme kaydı

27 Aralık 2026 · v0.36. PRI.10'da kabulden sonra bulunan üç hata düzeltildi (`1e7ab997`,
`fd3e78a2`, `d30a1da9`; push yok, tam kapı koşmadı). Görsel kabul kullanıcıda.

27 Aralık 2026 · v0.35. PRI.10 kullanıcının görsel ve sürüş kabulüyle kapandı; açık
kalanlar PRI.10 bölümünde. Yol planının bütün fazları kapalı.

27 Aralık 2026 · v0.34. PRI.10 uygulandı (10a–10i, push yok, tam kapı koşmadı): üç köprü
ailesi, taş duvar, bariyer, menfez, şev boyası, basamak. 16 dünyada bina ve ihlal sayısı
değişmedi. Görsel ve sürüş kabulü kullanıcıda.

27 Aralık 2026 · v0.33. Kullanıcı yol genişliklerini, dağda 8 m ana yolu ve park
cebinin kavşakta bitişini kabul etti. Sırada PRI.10; ilk işler 10a–10e.

27 Aralık 2026 · v0.32. Dağda ana yol 8 m oldu, park cepleri kavşaktan önce bitiyor
(`ca06ef37`, push yok, tam kapı koşmadı). Genel görsel kabul kullanıcıda; sonra PRI.10.

27 Aralık 2026 · v0.31. Yol genişlikleri uygulandı (`3e76943c`, push yok, tam kapı
koşmadı). Görsel kabul, dağda ana yol ölçüsü ve kavşakta park cebi kullanıcıda;
kabulden sonra PRI.10.

18 Aralık 2026 · v0.30. PRI.10 planlandı: 31 dünyalık ölçüm, sekiz karar (kullanıcı
onayı), dokuz dilim. Sığ su geçişi ve ahşap platform ertelendi. Uygulama başlamadı;
ilk işler 10a–10e.

18 Aralık 2026 · v0.29. PRI.9 kullanıcının görsel kabulüyle kapandı; beton yolun
700 m kuralı onaylandı. Sırada PRI.10 (yol yapıları) var.

18 Aralık 2026 · v0.28. PRI.9 uygulandı (`253ec8a1`, push yok, tam kapı koşmadı).
Görsel kabul kullanıcıda.

18 Aralık 2026 · v0.27. PRI.9 başladı: kararlar kapandı, iş sekiz dilime
bölündü. Çizgi ayrı şerit mesh'i yerine yolun kendi kaplamasında çizilir.

18 Aralık 2026 · v0.26. PRI.8 kullanıcının sürüş ve görsel kabulüyle kapandı.
Performansın üçüncü turu ölçüldü, maliyet görünmüyor. Sırada PRI.9 (aşınma ve yol
çizgileri) var.

17 Aralık 2026 · v0.25. PRI.8 uygulandı (`0c16df04` … `122efdcf`, push yok, tam
kapı koşmadı). Sürüş ve görsel kabul kullanıcıda.

17 Aralık 2026 · v0.24. PRI.8 başladı: kod incelendi, araştırma sorularının
cevapları ve sekiz dilim PRI.8 bölümünde. Üretim kodu değişmedi.

17 Aralık 2026 · v0.23. PRI.7 görsel kabulle kapandı. Kullanıcı incelemesinde
bordürün dikey yüzü düzeltildi (`de31b681`).

17 Aralık 2026 · v0.22. PRI.7 uygulandı (`309573c3`, `39104f49`, `0968b9e6`,
`fcb86053`, `49af3884`, `117e69ae`). Görsel kabul kullanıcıda. Yeni davranışlar yalnız
arazi sürümü 3 olan dünyalarda çalışır; eski brief'lerin özetleri değişmedi.

- **Yol zemini.** Bütün yollar tek geçişte işlenir: önce uçlar, sonra gövdeler,
  kavşakta ana yolun kotu kalır (`terrain/roadBake.ts`). Bina pad'i ve teraslar
  yolun düzlüğüne girmez.
- **Koridor.** `roadSections.ts` taşıt yolu, kesit ve düzlenen zemini ayrı verir.
  Parsel, setback, duvar, çit, donatı ve `sceneCheck` kesiti okur.
- **Kesit.** Oluk, bordür ve kaldırım köşede, kesit geçişinde ve parsel girişinde
  bağlı. Basamaksız girişte bordür iner. Giriş spline'ın `entrances` alanında
  durur. Üç sokak ailesi ve kaldırımlı ana yol `content/packs/worldbuilder/roads/`
  altında, dokuları Poly Haven (CC0).
- **Bordür yüzü** (`de31b681`, kullanıcı incelemesi). Dikey yüzün doku koordinatı
  yüksekliği saymıyordu, doku çizgi çizgi sünüyordu. Üst kenarın normali de iki
  yüz arasında yumuşatılıyordu; artık dikey yüzler köşelerini paylaşmaz.
- **Hendek.** Segmentin `deform.ditches` alanında, yalnız arazinin yükseldiği
  yanda. Tabanı yolun boyasını hafifçe taşır; yol boyasından kaçan ağaç ve
  çalılar böylece hendeğe girmez.
- **Giriş basamakları.** Yolla parsel arasındaki toprak basamak çizgisinin
  üstüne çıktığı yerde kazılır (`stairCuts.ts`). Kusur PRI.6 dünyalarında da vardı,
  meydan ve avlu girişinin kabulü için burada giderildi.
- **Ölçüm** (PRI.6 → PRI.7, aynı tohumlar):

  | Ölçüt | `PriVillage` | `PriWild` | `PriMountains` |
  |---|---|---|---|
  | Kavşak yakınında 10 cm'den çok sapan yol ortası | %16,4 → 3,1 | %19,8 → 1,2 | %18,6 → 3,1 |
  | Toprağa gömülü basamak | %43 → 4 | — | %45 → 1 |
  | Sürüşte GPU medyanı (ms) | 10,5 → 10,4 | aşağıda | 9,6 → 9,4 |
  | Sürüşte draw medyanı | 363 → 377 | 464 → 457 | 319 → 320 |
  | Sürüşte kare medyanı / p95 (ms) | 16,5 / 21,4 → 17,6 / 25,1 | 17,1 / 44,6 → 17,0 / 43,1 | 16,2 / 25,0 → 16,3 / 30,7 |

  `PriWild`'ın GPU süresi makinenin o anki yüküyle dalgalanıyor. Eski ve yeni
  dünya üç kez arka arkaya ölçüldü: 11,5 / 11,1, 11,8 / 15,0 ve 16,8 / 12,7 ms.
  Tutarlı bir fark yok. Sürüş ölçümü ve 24 dünya basamak kazısından önceki
  kodla koşuldu.
- **Hendekteki bitkiler.** Boyadan önce ve sonra ağaç sayısı: `PriWild` 207 → 41,
  yerleşimli orman dünyası 202 → 36, `PriMountains` 10 → 1, `PriVillage` 9 → 1.
  Kalanların çoğu hendeğin kıyısında.
- **Çakışma.** Yol mesh'i parsel, pad, bina, duvar, basamak ve çitle hiç
  çakışmıyor; üç yerleşimli dünyada `sceneCheck` uyarısı yok. Yalnız kaldırımdaki
  lambalar yol mesh'inin üstünde, bilerek.
- **24 dünya.** 358 yan yol ucunun 354'ü ağızla bağlandı, en büyük örtüşme
  0,14 m². Bağlanamayan dört sokak PRI.6'dakilerle aynı.
- **Sonraya kalan.** Ana yola neredeyse paralel planlanan sokak açıkta bitiyor
  (PSL.5). Asıl dağda 2 m'lik arazi hücresi mesh'in kenarında %6,4 örnekte 10 cm'yi
  aşıyor. Editörde Apply Pads basamak kazısını yeniden yapmıyor.
- **Çekimler.** `.forge-cache/pri/pri7-son/`, sayfalar `.forge-cache/pri/pri7/`
  (`once-sonra.jpg`, `meydan.jpg`). Tam kapı koşulmadı.

17 Aralık 2026 · v0.21. PRI.7 başladı: kod incelendi, iş sekiz dilime bölündü.

16 Aralık 2026 · v0.13. PRI.3 görsel kabulle kapandı. PRI.4 yedi dilime
bölündü; PRI.4a ve PRI.4b–c başladı.

16 Aralık 2026 · v0.12. Üretilen yolların düşey dalgalanması giderildi (`71585507`).
Kullanıcı L01'de gördü: yol eğim sınırına sığdığı her yerde zemini kopyalıyor,
arazinin her tümseğini gösteriyordu.

- **Çözüm.** `roadProfileSmooth.ts` zemine yakınlık ile eğim değişimini birlikte
  en aza indiren yükseklik çizgisini bulur. Eğim, 4 m kazı / dolgu, köprü ve
  kavşak sınırları aynı kalır. Düz devam eden yolun eğimi düğümde sürer.
  Yumuşaklık sınıfa göredir (`ROAD_SMOOTH_M`, metre): `highway` 45, `arterial`
  40, `collector` 32, `local` 20, `track` 11, `path` 0. Elle yazılan yolların
  kendi profil hesabı değişmez. Rapora kenar başına `gradeChanges` eklendi.
- **Ölçüm.** 150 m'den uzun yollar, dünya başına medyan (önce → sonra):

  | Dünya | 60 m ortalamadan en çok sapma (m) | 100 m'de iniş / çıkış dönüşü | Bir noktada en büyük eğim değişimi (puan) |
  |---|---|---|---|
  | `PriVillage` | 2,0 → 0,4 | 1,8 → 0,35 | 26 → 3 |
  | `PriWild` | 2,1 → 0,4 | 2,0 → 0,35 | 28 → 3 |
  | `PriMountains` | 1,5 → 0,45 | 1,0 → 0,2 | 35 → 4 |

- **Ölçütler.** Aynı 24 dünya yeniden kuruldu, hepsi geçiyor; yarma ve dolgu
  hiçbirinde 4 m'yi aşmıyor.
- **Bilinen sınırlar.** `PriWild`'da köprüden hemen sonra dik yamaca tırmanan bir
  `track` 36 puanlık kırılmayı koruyor: eğim ve kazı sınırı daha yumuşağına izin
  vermiyor. 12 yerleşimli dünyada yerleşemeyen ev toplamı 21 arttı; en çok
  `hills` tohum 3'te (33 → 48). Dağ mezralarında ise azaldı. PSL.5'te bakılır.

16 Aralık 2026 · v0.11. PRI.3g'nin teknik kısmı tamam, görsel kabul kullanıcıda.

- **Ölçütler.** 2 km, altı arazi biçimi, tohum 2 ve 3, yerleşimli ve
  yerleşimsiz 24 dünya: kopuk ağ, atlanan kenar, dar viraj ve sınırı aşan eğim
  yok. `mountains` tohum 3, yerleşimli dünyada iki yol kavşak dışında
  kesişiyordu. Kesişen yol artık öbürünün çevresinden bir kez daha çözülür.
- **Dağda dolgu.** Tohum 2'de en çok dolgu 8,4 m'den 4 m'ye indi. Önce çözülen
  yol kavşağı, sonra katılanın kendi 4 m sınırıyla yetişebileceği yükseklikte
  bırakır (`roadProfile.ts`). Kalan aşımlar: tohum 2'de bir yarma 4,9 m, tohum
  3'te kesişmeden kaçan yolun dolgusu 6,4 m.
- **Nehirler kayboluyordu.** `RiverSurfaceQuery` nehrin sınır kutusunu sabit
  sayıda hücreye bölüyordu. Uzun ya da kıvrımlı nehir hücre sınırını aşıyor ve
  uyarısız çizilmiyordu. Izgara artık hücreler sığana kadar inceliyor,
  çizilemeyen su konsola uyarı yazıyor.
- **Köprü ve yerleşim.** Orman köprü tabliyesinin altını boş bırakıyor.
  Arkasında toprak kalmayan yarma duvarı üretimi durdurmuyor, atlanıyor.
- **PSL.4 ile karşılaştırma.** 24 tek yerleşimli dünyada ağ sorunu yok. Dağ ve
  tepe yerleşimlerinin çoğunda bina sayısı arttı (tepe, tohum 97218: kasaba 14 → 44).
  Azalan üç dünya: `mountains` 97218 köy 12 → 10, `valley` 97218 kasaba 65 → 61,
  `valley` 41 kasaba 65 → 59; sonuncuda bir `entranceStep` uyarısı var.
- **Ölçüm** (sürüş, 1080p `high`, 25 m/s). Dünyalar değiştiği için PRI.0
  tabanıyla doğrudan karşılaştırılmaz; değişmeyen Derekavak aynı kaldı.

  | Dünya | Kare medyan / p95 (ms) | GPU medyan (ms) | Draw medyan | Açılış (sn) |
  |---|---|---|---|---|
  | `PriVillage` | 15,1 / 33,3 | 7,7 | 345 | 31,6 |
  | `PriWild` | 20,8 / 40,9 | 13,4 | 564 | 57,6 |
  | `PriMountains` | 13,4 / 30,4 | 8,4 | 239 | 40,7 |
  | Derekavak | 6,7 / 7,6 | 5,5 | 82 | 9,1 |

Çekimlerde görülen ve sonraki fazlara kalanlar: kavşakta yüzey mesh'i kesiliyor
(PRI.6), greybox tabliyenin uçları araziye tırtıklı giriyor (köprü modeli),
`track` kenarında çalı duruyor (PRI.4 bitki koridoru). Köprü nehri eğik
kestiğinde tabliye uzuyor (`PriWild`: 16 m nehir, 118 m tabliye).

17 Aralık 2026 · v0.20. PRI.6 görsel kabulle kapandı. Kullanıcı iki öneriyi de
onayladı: kavşak saklanmaz, spline uçlarından türetilir (PRI-K6 güncellendi);
çıkmaz sokak sonu yarım daire kalır, geniş dönüş göbeği istenirse PRI.7'de
yapılır.

17 Aralık 2026 · v0.19. PRI.6 uygulandı (`428227a7`). Görsel kabul kullanıcıda.

- **PRI-K6'dan ayrılan yer.** Kavşak level'ın `generated` çıktısı olarak
  saklanmıyor. `engine/terrain/roadChains.ts` ve `roadJunctions.ts` onu çizim ve
  collider kurulurken spline uçlarından türetir. Taşınan spline kavşağını taşır,
  elle çizilen yollar da kavşak alır, eski level'lar yeniden üretilmez. Karar
  metni kullanıcı onaylayınca değişecek.
- **Yöntem.** Aynı modülün birbirini sürdüren uçları tek yoldur; keskin dönüş
  yayla alınır. Ana yol kesilmez. Yan yol, ana yolun kaplamasında iki
  yuvarlatılmış köşeli bir ağızla başlar. Ana yolun kenarı ve bordürü ağızda
  açılır, köşe boyunca yan yolunkine dönüşür. Daha dar bir yolla süren yol
  düğümü 4–16 m geçer ve 8 m'de daralır.
- **Yer yoksa.** Ana yola neredeyse paralel gelen sokak içe döndürülür; o da
  olmazsa ana yoldan açıkta biter ve yol mesh'inin `problems` listesine yazılır.
- **Modül sürümü 3.** Kesit GLB'nin `forgeGenerated.section` alanında. Altı modül
  yeniden üretildi. Eski sürümle üretilmiş modül zemine oturmadan ve
  kavşaksız çizilir, uyarı verir; oyun projesindeki tarif yeniden üretilmeli.
- **24 dünya** (6 arazi biçimi × 2 tohum × yerleşimli / yerleşimsiz): 360 yan yol
  ucunun 356'sı ağızla bağlandı. En büyük örtüşme 0,14 m², en büyük delik
  0,06 m² (tarla yolunun çimenli ortası sayılmaz). Dört yerleşim sokağı
  bağlanamadı (`hills`'te üç, `mountains`'ta bir); bakılan ikisi ana yola
  neredeyse paralel planlanmış. Konu PSL.5'in.
- **Boya değişmedi.** On iki yerleşimli dünyada ağız yüzeyinin %95,5–100'ü
  zaten yarı ağırlığın üstünde `road` boyası taşıyor; eski dünyaların özetleri
  aynı.
- **Ölçüm** (sürüş, 1080p `high`, aynı gün PRI.5 kaydı → PRI.6):

  | Dünya | Kare medyan (ms) | GPU medyan (ms) | Draw medyan | Yol mesh'i kurma (sn) | Üçgen (bin) |
  |---|---|---|---|---|---|
  | `PriVillage` | 15,4 → 16,5 | 10,9 → 10,5 | 368 → 363 | 2,3 → 2,9 | 560 → 614 |
  | `PriWild` | 18,2 → 17,1 | 16,4 → 14,3 | 562 → 464 | 2,3 → 2,5 | 551 → 570 |
  | `PriMountains` | 15,7 → 16,2 | 9,4 → 9,6 | 316 → 319 | 2,2 → 2,6 | 521 → 554 |

- **Kontrol.** Etkilenen 405 test ve yapı denetimleri geçti; gerçek WebGPU'da 89
  çekim: `.forge-cache/pri/pri6-cekim/`, sayfalar `.forge-cache/pri/pri6/`
  (`once-sonra.jpg`, `kavsak.jpg`). Tam kapı koşulmadı.
- **Sonraya kalan.** Dik yamaç kesiğinde düz yol da arazinin 2 m'lik
  üçgenlerini izleyip kırılıyor (PRI.7). Tarla yolunun tekerlek izleri ağızda
  ana yolun kaplamasına düz kesikle giriyor.

17 Aralık 2026 · v0.18. PRI.5 görsel kabulle kapandı. Kullanıcının isteğiyle
yolların yanındaki toprak bandı daraltıldı (`3a974ddc`).

- **Daraltma.** Asfalt, çakıl ve kilit taşı yollarda boya, düzlenen zeminden
  ayrıldı: zemin 9 m + 3 m kalır, boya mesh'in kenarını 0,5 m geçer ve 1,5 m'de
  solar. Boyanın yarı ağırlığı asfaltın kenarından ~3,3 m yerine ~1,25 m
  uzakta. Tarifte `paintMargin`, `paintFalloff` ve `groundMargin`; spline
  segmentinde `paint.width` ve `paint.falloff`. Tarla yolu ve `LocalBase` aynı.
- **Alt sınır.** 2 km dünyada arazi ızgarası 2 m; 1,5 m'den kısa solma boyanın
  kenarını parçalar.
- **Bitki.** Bitkiler yola yaklaştı. Üç dünyada yolda ağaç, çalı ya da kaya yok;
  en yakın ağaç boyanın kenarından 0,74 m, çalı 0,53 m uzakta.
  `pathCorridor.mjs` artık boyanan genişliği ölçer.
- **Ölçüm** (`PriVillage` sürüşü, 1080p `high`, geniş ve dar bant dönüşümlü,
  ikişer tur). Kare ortalaması 16,3–16,6 ms ve p95 33–34 ms, ikisinde aynı. GPU
  medyanı 10,1–10,2'den 10,9 ms'ye çıktı. p95 sabahki kayıttan (20,9 ms) yüksek,
  ama geniş bantta da öyle; fark daraltmadan gelmiyor, nedeni araştırılmadı.
- **Kontrol.** Arazi yükseklikleri ve eski dünyaların özetleri değişmedi.
  Etkilenen testler geçti, gerçek WebGPU'da 74 çekim hatasız:
  `.forge-cache/pri/pri5/`, önce / sonra `.forge-cache/pri/daraltma.jpg`. Tam
  kapı koşulmadı.
- **Sonraya kalan.** Kavşakta yollar kesik bitiyor (PRI.6), köprü tabliyesi
  greybox (PRI.10), `gravel` fiziksel materyalinin sürüş hissi denenmedi.

17 Aralık 2026 · v0.17. PRI.5 uygulandı (`aaf305b5`, `a3b3e64a`, `1b30c01a`,
`81b02aae`). Görsel kabul kullanıcıda.

- **Kararlar (kullanıcı).** `collector` iki şeritli yeni asfalt (5,8 m; koridor ve
  boya 9 m kalır, çizgiler PRI.9). Stabilize çakılı arazi örtüsü seçer: `forest`,
  `alpine`, `steppe` ve `desert`'ta `local` çakıl, `farmland` ve `meadow`'da dar
  asfalt. Pencereye yeni seçim eklenmedi.
- **Kaplamalar.** Beş Poly Haven yüzeyi (CC0), `tools/road-surfaces/bake.ts` ile
  KTX2 + meta. Bake rengi ve pürüzlülüğü hedefe çeker, toprak fotoğrafının yol
  boyunca bant yapan geniş tonlarını düzler. Tekrarı materyalin `variation`'ı
  kırar.
- **Tarifler.** `TwoLaneAsphalt`, `NarrowAsphalt`, `PavedStreet`, `GravelRoad`,
  `FarmTrack`. Tarifte `carriageway.centre` ortası açık iki iz, `weathered` /
  `neglected` bakım materyali, `paintStrength` boya ağırlığı. `LocalBase` aynı
  baytları verir.
- **Tarla yolunun ortası.** Boya ızgarası 2 m olduğu için 0,9 m'lik çimenli orta
  boyayla çizilemez. Yol zayıf boyar (0,35), çim üreticisi tekerlek izlerini
  spline'daki `mesh.clear` şeritlerinden ayıklar.
- **Profil.** `streets` yerleşim içi sokakların, `roadVariants` örtüye göre
  değişen sınıfların tarifi.
- **Dönüşlerde katlanma.** Planlanan yolun spline'ı `smoothness: 0` ile noktada
  10–30° döner; modülün iç kenarı üst üste biniyordu (önceden de vardı, desenli
  kaplama gösterdi). `roadCentreline.ts` mesh'in çizgisini ±3 m'de yuvarlar:
  sapma 0,4 m, uçlar ve kavşaklar yerinde, arazi değişmez. Collider ve çim
  ayıklama aynı çizgiyi okur.
- **Ölçüm** (sürüş, 1080p `high`, 25 m/s). Aynı kodla, aynı gün, PRI.4 dünyalarının
  kopyasıyla karşılaştırıldı. Ana yol ilk kez mesh aldığı için draw önce 375'ten
  517'ye çıktı; araziye oturan modül artık gölge kaskatlarına çizilmiyor.

  | Dünya | Kare medyan / p95 (ms), PRI.4 → PRI.5 | GPU medyan (ms) | Draw medyan |
  |---|---|---|---|
  | `PriVillage` | 14,9 / 17,7 → 15,7 / 20,9 | 9,9 → 10,4 | 375 → 356 |
  | `PriWild` | 16,9 / 42,0 → 17,5 / 45,4 | 15,7 → 16,6 | 516 → 473 |
  | `PriMountains` | 13,9 / 18,5 → 16,0 / 23,8 | 9,5 → 9,7 | 294 → 318 |

- **Kontrol.** Arazi özetleri (`world.test.ts`) değişmedi, etkilenen testler
  geçti. Gerçek WebGPU'da 74 çekim, hata yok: `.forge-cache/pri/pri5/`
  (`aileler.jpg`, `shots/`). Tam kapı koşulmadı.
- **Yeni fiziksel materyal.** `gravel` (çakıl ve tarla yolu): asfalttan az tutuş,
  biraz yuvarlanma direnci. Sürüş hissi denenmedi.
- **Açık kalan.** Asfaltın iki yanında geniş toprak bandı duruyor: boya 9 m, mesh
  5,4–6,6 m. Daraltmak arazi boyasını değiştirir, bu yüzden dokunulmadı (v0.18'de
  daraltıldı).
  Kavşakta yollar kesik bitiyor (PRI.6), köprü tabliyesi greybox (PRI.10).

17 Aralık 2026 · v0.16. PRI.4 görsel kabulle kapandı. Kullanıcının isteğiyle
patikalar daraltıldı (`c961f4d5`).

- **Daraltma.** Üretilen patikanın boya ve zemin geçişi 3 m yerine 1,5 m. Boyanın
  yarı ağırlıktaki genişliği üç referans dünyada 4,5 m'den 3,0 m'ye indi.
  Yarma ya da dolgu 0,6 m'yi aşan yerde (yol başı) geçiş yeniden 3 m'ye açılır,
  yoksa patikanın kenarı duvar olur. Yerleşim patikaları, yollar ve eski dünyalar
  değişmedi.
- **Alt sınır.** 2 km dünyada arazi ızgarası 2 m. Boyanın orta çizgideki en düşük
  ağırlığı 0,86'dan 0,60'a indi, kopma yok. Daha dar patika ızgaraya sığmaz.
- **Bitki koridoru.** Patikada ağaç, çalı ya da kaya yok. En yakın çalı patika
  kenarından 0,8 m uzakta (önce 1 m'den uzaktı).
- **Kontrol.** World Builder testleri 445/445. Gerçek WebGPU'da 54 çekim, hata
  yok: `.forge-cache/pri/pri4g-narrow/`. Sürüş ölçümü ve tam kapı koşulmadı.
- **Çekim tuzağı.** Yol başı pozunda çim öbekleri bazen henüz çizilmeden
  çekiliyor; ikinci koşuda geliyor. Örnek verisi aynı.
- **Açık sınır.** 2 km `coast` tohum 3'te iki `track` 9,4 ve 6,1 m yarıyor
  (sınır 4 m).

17 Aralık 2026 · v0.15. PRI.4d–f uygulandı (`000d74ab`, `1830367b`, `8e0657c9`).
PRI.4g'nin çekimleri hazır, görsel kabul kullanıcıda.

- **Patikalar (4d, 4e):** rastgele dünya landmark'larını ve patikalarını brief'e
  yazar. Patika planlanan çizgide kurulur; suya yol kadar (20 m) değil, yarı
  genişliği + 1 m kadar uzak durur. Yola bağlandığı ilk 25 m'den sonra zemini en
  çok 0,6 m kazar ya da doldurur ve yolla aynı yükseklikte buluşur. Yollar
  patikadan etkilenmez. 24 dünyada (2 km, altı biçim, tohum 2 ve 3) atlanan
  patika yok, bütün landmark'lara ulaşılıyor. Zemin ve bağlantı yüksekliği 30°
  sınırına izin vermezse uyarı yazılır (en dik 35,9°, `hills` tohum 3).
- **Bitki ve kaya koridoru (4f):** foliage kuralına göl kurallarındaki gibi
  `avoidPaint` geldi; örtünün meşceresi `avoidRoad` ile açar (ağaç, çalı,
  devrik odun). Kenarı yola, patikaya ya da pad'e değen serpme kaya
  yerleşmez; bazıları yolun ortasındaydı. `pathCorridor.mjs` kurulan dünyada
  koridoru sayar: beş dünyada 1 m içinde ağaç, çalı ya da kaya yok; öncesinde
  çalı 0,8 m'ye, kaya 5 m'ye kadar giriyordu. `terrainVersion` 3'ten eski
  dünyalar değişmez.
- **Çekimler:** `.forge-cache/pri/pri4g/` (patika pozları `trailPoses`).
- **Açık kalan:** 2 km `coast`, tohum 3'te denize inen iki `track` dik yamaçta 9,4
  ve 6,1 m yarıyor (sınır 4 m). Ağ patikalardan önce de böyleydi; kurulum
  uyarı yazıyor.

17 Aralık 2026 · v0.14. PRI.4a–c uygulandı (`745a53e3`, `cabaacac`).

- **Harita kenarı (4a):** `relief.rim` kenar bandının içinde kıvrılan, ormanlı
  bir sırt kaldırır; nehirler alçak kapılardan çıkar. Sırt `terrainVersion` 3'e
  bağlı, eski ve dondurulmuş dünyalar aynı baytları üretir. Yollardan bakınca
  haritanın açık kalan kenarı 2 km'lik dünyalarda en çok %1,1'e indi (önce
  %2–23), 1 km'de %1,8'e, dar `coast`'ta %2,6'ya.
- **Landmark ve patika (4b, 4c):** 140 dünyada 849 landmark'ın hepsine ulaşıldı;
  en dik patika 28,8°, yolların hiçbiri değişmedi. 1 km'lik dar vadilerde
  yalnız bir landmark sığabiliyor. Planlayıcılar rastgele dünyaya PRI.4d'de
  bağlanır.

16 Aralık 2026 · v0.10. Kıyı halkası düzeldi (`48e430cf`). Yol ağı ve
yerleşim yeri artık kurulan kıyıyı okuyor: jeolojinin koyları ve onları
genişleten kumsal geçişi plana işleniyor (`withBuiltCoast`,
`naturalTerrain.ts`). `randomWorldBrief` jeoloji profilini alır; profil
verilmezse sade kıyıyla planlar. 2 km `coast`, tohum 2'de atlanan kenar 5'ten
0'a indi, yol 5,54 km'den 7,54 km'ye çıktı, halka tam. 1 ve 2 km'de altışar
tohumda atlanan kenar yok. Kıyı dünyalarında yolların ve bazı yerleşimlerin
yeri değişti; diğer beş arazi biçiminde brief aynı (1 km, tohum 2).

16 Aralık 2026 · v0.9. PRI.3f uygulandı (`d3185c38`). Üretilen yollar
(`net-e<n>`) planlanan çizgiyi izler; dar viraj, eğim ya da 4 m kazı / dolgu
aşımı varsa yeniden çözülür. Kenar bandı ve göllerin seti duvardır. Kurulan
ağın raporu `WorldBuild.roadNetwork` alanında ve `world:random --json`
çıktısındadır. On iki 2 km dünyada (altı biçim, tohum 2) dar virajlı yol 98'den
0'a indi, plandan en büyük sapma 220 m'den 27 m'ye. Control dünyasında 12
çıkıntının 6'sı yerleşiyor (önce 4); kalan 6'sı yoldan değil zeminden düşüyor.

PRI.3g'den önce açık kalanlar:

- **Kıyı halkası kopuyordu (v0.10'da kapandı).** 2 km `coast`, tohum 2'de beş kenar atlanıyor. Ağ
  sade kıyıyı okur, kurulum jeolojinin koylarını karaya oyar
  (`planGeologyCoast`). Koyu yol düğümlerinden uzak tutan koruma da kurulumda
  boş kalır, çünkü `naturalLandscape` yolları çıkarır. 3f'den önce de böyleydi.
- **Dağda dolgu (v0.11'de kapandı).** 2 km `mountains`, tohum 2'de en çok 8,4 m dolgu; yerleşimli
  dünyada bir `track` 20° yerine 20,6°.

16 Aralık 2026 · v0.8. PRI.3a–e uygulandı (`e4ad630a`, `db0474f1`). Her
rastgele dünya kapalı bir yol ağıyla kuruluyor, `roads` seçeneği yok. Altı
arazi biçimi × üç tohum × 1 ve 2 km: 36 dünyada ölçüt sorunu 0. World Builder
ve göl testlerinin 514'ü geçti. Control dünyasında kurulan yol planından
saptığı için 12 kaya çıkıntısının 8'i düşüyor. PRI.3f bunu ele alır, Codex'te.

16 Aralık 2026 · v0.7. PRI.3 yedi dilime bölündü (PRI.3a–g), başlangıç
değerleri ve riskler yazıldı. PRI.3a ve PRI.3b Codex'e verildi. Üretim kodu
değişmedi.

15 Aralık 2026 · v0.6. PRI.2 görsel kabulle kapandı. İlk tarif ve üretici
`e6e69695`, L01 arazi uyumu ve `LocalBase` v2 `a0606969` commit'lerinde.
Sırada PRI.3 var.

14 Aralık 2026 · v0.5. PSL.1R ile uyum için PRI-K16 ve PRI.3 güncellendi.
Ağın önce kurulması kararı korunur. PRI.3 uygulaması başlamadı.

| Tarih | Not |
|---|---|
| 2026-12-13 | Plan açıldı (v0.1). Araştırma ve referans görseller değerlendirildi; kararlar PRI-K1…K12 kullanıcı tarafından kapatıldı (tek `road` boya katmanı, yüzey mesh'te, kenar karışımı, Poly Haven / Codex doku). Bordür ve kaldırım bina planı PB6'dan bu plana geçti. Kod değişmedi. |
| 2026-12-13 | PRI.0 (v0.2): `tests/smoke/pri/` — `prepare.mjs` referans dünyayı ve pozları üretir, `poses.mjs` pozları yol verisinden çıkarır (yürüyüş, araç, 40 m'den köy, kavşak, en dik 20 m, nehir geçişi; araç yolunda 600 m sürüş), `capture.mjs` çeker ve sürüşü 25 m/s ölçer (başlıklı Chrome, gerçek WebGPU, `high`, 1080p, 16:00 yaz). Referans dünya `PriVillage`: tohum 1, 2 km `hills`, `farmland`, kasaba + köy + mezra, `exits`, 1 nehir; brief `.forge-cache/pri/baseline/starter/content/levels/PriVillage/`. Köprülü tek tohum buydu (2–9, 12, 23, 41, 2026'da yol nehri geçmiyor). Yanında Derekavak (referans projesi, salt okunur). Başlangıç gözlemi: `collector` `asphalt`, `track` `dirt` boyuyor (köprü açıklığı boyasız), sokaklar (`local`) hiç boyamıyor; çekimde sokak üstü çimenli. **Taban:** `forge stats` PriVillage 3 407 aktör (3 381 greybox küp), 14 statik mesh, görünüm başına 4 draw, 58 492 kaynak üçgen, 72 foliage kuralı; Derekavak 117 aktör, 15 draw, 21 360 üçgen. Sürüş (600 m): PriVillage kare p95 20 ms / medyan 10,5, GPU medyan 7,75 ms, draw medyan 209, açılış 15,7 sn; Derekavak p95 10,3 / 6,6, GPU 5,55 ms, draw 85, açılış 9,0 sn. `measure:world-builder` (pencere varsayılanı, 2 km): editör hazır 6,5 sn, ilk çizim 37,9 sn; uçuş p95 33,4 ms, 50 ms'yi aşan 9 kare, en uzun 100 ms; Play ilk çizim 20,7 sn (kayıt `render-refs/runs/2026-12-13T11-14-14-211Z-world-builder.json`). Taban, World Builder'daki commit'lenmemiş doğallık işinin üstünde alındı (`generation.json` `trackedDiff`); o iş commit'lenince sayılar değişirse PRI.1'den önce `prepare.mjs` yeniden koşulur. |
| 2026-12-13 | PRI.1 (v0.3): altı cover'da ve pilot paletinde `asphalt` yerine `road` (`Road`, starter `lt-earth`, fiziksel materyal `default`), rol `road: "road"`; `TemperateForestLake` `avoidPaint`'i `road`. Yol katmanı `StageTerrain.roadLayer` ile cover'ın `roles.road`'undan geliyor; `roadSpline` bütün sınıflarda onu boyuyor, profil spec'i olmayan sınıf da. `RoadSpec.surfaceLayer` ve `ResolvedRoadClass.surfaceLayer` kalktı; profilde eski alan "was removed (PRI-K1)" sorunu veriyor (test). `path`: mesh yok, genişliği spline kimliğinden tohumlu gürültüyle ±%35 değişiyor (üreten aşama henüz yok). Erozyon varsayılanı ve `naturalCover` palet kontrolü `road`. `M_Gravel` denendi, uygun değil: `T_Ground_Gravel_D` alfası delikli (13 255 saydam piksel), arazide renkli noktalar bıraktı; çakıl dokusu PRI.3'te (v0.4 numarasıyla PRI.5). Etkilenen testler: Coast v3 tanım hash'i bir kez değişti (arazi baytları aynı), yol testleri `road` boyasını bekliyor. Referans dünya (`.forge-cache/pri/pri1`): pozlar tabanla aynı, `collector` / `track` / sokak hepsi `road` boyuyor (köprü açıklığı boyasız), cover'lar 7 katmanda; çekimde sokak ve yol üstünde çimen ve ağaç yok. Yerleşim ağacı `CLEAR.road` (8 m, merkez çizgisinden) collector'ın yarı genişliğinden (4,5 m) büyük. |
| 2026-12-13 | v0.4: yol ağı plana girdi (kullanıcı, 2026-12-13). Yollar yalnız yerleşimleri bağlamayacak: yerleşimsiz dünyada da doğal yollar ve arazi yolları olacak, ağ kapalı ve döngülü olacak (açık dünya oyun haritası gibi), yerleşim ağın üstüne kurulacak. Kararlar PRI-K13…K18 (kapalı ağ ve kenar bandı, harita kenarını rölyef + orman kapatır, döngülü hiyerarşik ağ, önce ağ, yoğunluk arazi biçiminden kendiliğinden, landmark üretimi); PRI-K2, K7, K11, K12 genişledi. §1.1 ağın kod durumu (Prim ağacı, `exits`, `path` üretilmiyor, landmark yok). Yeni fazlar PRI.3 (yol ağı) ve PRI.4 (landmark, patika, harita kenarı) PRI.2'nin ardından; eski PRI.3–PRI.8 → PRI.5–PRI.10. §3'e doğal yol ve arazi yolu aileleri, §5.4 ağ notu. Kod değişmedi. |
