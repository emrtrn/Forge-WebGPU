# PRI · Prosedürel yollar ve yol altyapısı

**Sürüm:** v0.3 · 13 Aralık 2026
**Durum:** Kararlar kapalı (kullanıcı, 2026-12-13). PRI.0'ın referans dünyası,
çekim betiği ve taban ölçümü hazır. PRI.1 (tek `road` boya katmanı) uygulandı;
sıradaki iş PRI.2.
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

> **Hedef:** World Builder'ın planladığı her yol, sahnede kullanılabilir bir
> yol olarak çıksın. Altında tek bir `road` arazi boyası, üstünde prosedürel
> üretilmiş, kaplamalı ve collision'lı bir yol mesh'i olsun. Mesh'in kenarı
> araziye görünür bir dikiş bırakmadan karışsın. İlk hedef köy sokakları ve
> off-road yollar; kent ve otoyol daha sonra gelecek.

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
  tekerleğin tutuşunu belirliyor (T27). Model collider'ları `physicalMaterial`
  taşıyabiliyor. Yol mesh collider'ının bunu nereden alacağı PRI.2'de
  doğrulanacak.

## 2. Kararlar (kullanıcı, 2026-12-13)

Mimari rapor §8'de "PRI kararları" olarak kayıtlı.

| ID | Konu | Karar |
|---|---|---|
| PRI-K1 | Arazi boyası | Yollar için **tek `road` katmanı** var. Cover'lardaki `asphalt` katmanının yerini alır (rol `road`). Bütün yol sınıfları bu katmanı boyar; yollar artık `dirt` boyamaz, `dirt` yerleşim tabanı ve doğal toprak olarak kalır. Katman, nötr bir yol tabanı görünümü taşır (sıkışmış toprak / ince çakıl). Üstünde çimen çıkmaz, erozyon ona dokunmaz. Yeni yüzey türleri arazi katmanı istemez |
| PRI-K2 | Yüzey | Asfalt, beton, kilit taşı, arnavut kaldırımı, tuğla, çakıl, tahta: hepsi yol mesh'inin kaplamasıdır. Arazi boyası yüzey türü taşımaz. Yalnız-arazi yol (patika) `road` boyası ve deformasyondan oluşur |
| PRI-K3 | Kenar | Mesh kenarı araziye görsel bir geçişle karışır: opak kenar şeridi, arazi rengine karışım, araziye hafif gömülü kenar. Saydam / dither kenar varsayılan değildir (§5.2) |
| PRI-K4 | Doku kaynağı | Önce starter materyali. Yoksa [Poly Haven](https://polyhaven.com/textures) (CC0; otomatik indirme yalnız `api.polyhaven.com` ile, site kazınmaz) ya da Codex imagegen. Kaynak ve lisans meta'ya yazılır. Gürültü tarifi görünür doku için varsayılan değildir |
| PRI-K5 | Kesit verisi | Kesit `forge.roadRecipe` tarifinde tutulur. Bu, var olan prosedürel tarif ailesinin (A13; kaya, ağaç, çimen) yeni bir türüdür; ayrı kütüphane, override zinciri ya da yeniden üretim katmanı değildir (DU4, DU5). Bölge profili sınıf başına bir tarif seçer; genişlik, banket ve kaldırım tarifin kesitinden türetilir, iki yerde yazılmaz |
| PRI-K6 | Çıktı | İki tür çıktı var. Birincisi tekrar kullanılan düz modül: `forge generate` ile kalıcı GLB + meta + collision, pakette ya da projede durur. İkincisi güzergâha özel geometri: kavşak, genişlik ve yüzey geçişi. Bu, World Builder build'inde level'ın `generated` çıktısı olarak üretilir |
| PRI-K7 | Köprü ve tünel | Köprü gövdesi Blender ya da hazır model (dünya üretimi §6). Menfez, istinat duvarı ve küçük tahta köprü doğrusal modüldür (bina planı PB1 masif duvarla ortak). Tünel ertelendi |
| PRI-K8 | Bordür ve kaldırım | Bu planda, kesitin parçası olarak. Bina planı PB6'dan çıktı |
| PRI-K9 | Editör | Ayrı yol editörü yok. Tarif, procgen tarif paneliyle ve Details'ta düzenlenir; önizleme World Builder önizlemesi ve tarif önizleme sahnesiyle yapılır. Her parça bir CLI yüzeyi taşır (DU3) |
| PRI-K10 | Bakım durumu | Üç seviye: `new`, `weathered`, `neglected`. Materyal varyantı ve tohumla gelir |
| PRI-K11 | İlk dilim | Köy ve off-road. Dört aile: tarla yolu, stabilize çakıl yol, çizgisiz dar asfalt, kilit taşı köy sokağı |
| PRI-K12 | Kapsam dışı | Otoyol, rampa, döner ve katlı kavşak, tünel, bulvar / refüj, bisiklet yolu; trafik ve şerit semantiği (K12); decal sistemi; ızgara ve radyal sokak deseni (bina planı §7.3) |

## 3. Yol aileleri

Aile, tarif ile bölge profili seçiminin bileşimidir. Her aile için ayrı
üretici yazılmaz. Sınıf (`roadClass`) işlevi belirler, tarif kesiti ve
kaplamayı belirler.

| Aile | Sınıf | Kip | Kesit (özet) | Faz |
|---|---|---|---|---|
| Tarla / çiftlik yolu | `track` | Mesh (iki iz) + boya | İki tekerlek izi, ortası çimenli, banketsiz | PRI.3 |
| Stabilize çakıl yol | `track` / `local` | Mesh | Çakıl, hafif bombe, toprak banket | PRI.3 |
| Çizgisiz dar asfalt | `local` / `collector` | Mesh | Asfalt, çimenli banket | PRI.3 |
| Kilit taşı köy sokağı | `local` (sokak) | Mesh | Kilit taşı, kenar taşı, banketsiz | PRI.3 |
| Doğal patika | `path` | Yalnız arazi | `road` boyası, hafif çukur, düzensiz kenar | PRI.1 |
| Toprak köy sokağı | `local` (sokak) | Mesh | Sıkışmış toprak, değişken genişlik | PRI.5 |
| Arnavut kaldırımı sokak | `local` (sokak) | Mesh | Doğal taş, oluk | PRI.5 |
| Kaldırımlı mahalle sokağı | `local` / `collector` | Mesh | Asfalt + bordür + kaldırım | PRI.5 |
| İki şeritli kırsal yol | `collector` | Mesh | Asfalt, çizgi, banket | PRI.7 |
| Beton kırsal yol | `local` | Mesh | Plaka ve derz | PRI.7 |
| Çamurlu / kayalık off-road | `track` | Mesh + makro collision | İz çukuru, taş | PRI.6 |
| Dağ yolu (bariyerli) | `collector` | Mesh | Asfalt, istinat, bariyer | PRI.8 |

## 4. Fazlar ve görevler

Doğrulama değişikliğin kapsamıyla orantılıdır (depo `CLAUDE.md`). Her fazın
sonunda kullanıcı görsel kabulü vardır; kabul görsel olduğu için ışık ve renk
ayarı kullanıcıdadır. İş bölümü: kesit → mesh üreticisi ve kavşak çokgeni gibi
saf, iyi tanımlı parçalar imza ve kabul ölçütüyle Codex'e; tasarım, materyal,
World Builder bağlantısı, inceleme, kapılar ve commit Claude'da.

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

- [ ] `forge.roadRecipe` şeması (`schema.ts`, Node'da yüklenir). Alanlar:
      sol ve sağ kesit bileşenleri (taşıt yolu, şerit sayısı, banket, oluk,
      bordür, kaldırım, yeşil şerit, hendek); her birinin genişliği,
      yüksekliği ve materyal yuvası; bombe; modül boyu; bakım durumu; tohum.
      Kesitin toplamı koridor genişliğini verir.
- [ ] Üretici (`engine/procgen/road/`): kesitten düz modül. Boyuna UV dünya
      metresiyle sürekli olsun; kenar şeridinde karışım ağırlığı (köşe rengi
      ya da ikinci UV) bulunsun; collision kutu / üçgen olsun. Üretici saf ve
      deterministik olmalı: aynı tarif aynı baytları verir.
- [ ] `forge generate` tarifi tanısın; çıktı `<ad>/` klasörüne GLB + meta,
      köken `generated`, collision ile. Tarif panelinde düz parça önizlemesi.
- [ ] Bölge profili: `roads.<sınıf>.recipe`. Genişlik ve banket tariften
      türetilir; ikisi birden yazılmışsa doğrulama hatası verir.
- [ ] `roadSpline.ts`: mesh tariften gelir; deformasyon ve boya genişliği
      kesitin koridorundan alınır. `road` boyası mesh'ten biraz geniş tutulsun
      ki kenar şeridinin altında boşluk kalmasın.
- [ ] Kenar karışımı (PRI-K3): kenar şeridi araziye birkaç santim gömülü
      dursun. Renk WebGPU'da arazi yüzey önbelleğinden (`TerrainSurfaceCache`)
      gelip kaplamaya karışsın; WebGL2'de sade kenar kalsın. Materyal opak
      kalsın (GPU güdümlü çizim yolu).
- [ ] Yol mesh collider'ının fiziksel materyalini doğrula ve tarifin
      kaplamasından ver (T27; çakıl ile asfalt farklı tutuş).
- [ ] Taban sahne: tarif önizlemesinde düz, virajlı, eğimli yol. Referans
      dünyada bir `local` yol.

**Kabul:** Düz, virajlı ve eğimli yolda havada kalan ya da gömülen kenar,
dikiş ve z-fighting yok. Hücre sınırında UV ve geometri sürekli. Aynı tarif
aynı baytları veriyor. `forge stats` taban ölçümüyle karşılaştırılmış.

### PRI.3 · Kaplamalar ve ilk dört aile

- [ ] Dokular: yeni ve eskimiş asfalt, kilit taşı, stabilize çakıl,
      sıkışmış toprak. Starter yoksa Poly Haven ya da Codex imagegen kullan.
      KTX2 + meta (kaynak, lisans). Ölçek ve tekrar kırıcı varyasyon.
- [ ] Dört aile tarifi (§3): tarla yolu (iki iz; ortası çimenli, çünkü orta
      `road` boyası almaz), stabilize çakıl, çizgisiz dar asfalt, kilit taşı
      köy sokağı. Tarifler `worldbuilder` ya da `starter` paketinde, öteki
      üretilmiş ön ayarlarla aynı düzende.
- [ ] `neutral` profil: `track` tarla yolu, `local` dar asfalt, yerleşim içi
      sokaklar kilit taşı. Bir ikinci profil ya da varyant stabilize çakılı
      seçsin.
- [ ] Referans dünyada çekim ve ölçüm.

**Kabul:** Dört aile yakın ve araç kamerasından ayırt ediliyor. Tekrar deseni
rahatsız etmiyor. Kullanıcı görsel kabulü.

### PRI.4 · Kavşak ve geçiş

En büyük teknik risk. Önce deneme (spike) yapılır.

- [ ] Spike: T, Y ve X kavşağında kolların uç kesitlerinden (port) kavşak
      çokgeni → üçgenleme. Farklı genişlik, 30°'ye kadar dar açı, eğimli
      kavşak. Kabul edilmezse yöntem değişir.
- [ ] Kavşak yüzeyi güzergâha özel mesh (PRI-K6). Kolların kaplaması,
      bordürü ve banketi kavşakta birleşir; kavşak, en yüksek sınıflı kolun
      kaplamasını alır. `road` boyası kavşağı kapsar.
- [ ] `junctions.ts`: kırpma kalır, port verisi eklenir. `roads` ve `streets`
      aşamalarının yolları tek topolojide çözülür.
- [ ] Genişlik geçişi (aynı tarif, farklı genişlik) ve yüzey geçişi (toprak →
      asfalt): geçiş boyunca güzergâha özel parça.
- [ ] Çıkmaz sokak sonu (cul-de-sac).

**Kabul:** T / Y / X kavşaklarında boşluk, örtüşme, z-fighting ve çatlak
yok. Bordür ve banket köşeleri bağlı. Kullanıcı görsel kabulü.

### PRI.5 · Kesit ayrıntısı, kenar ve yerleşim

- [ ] Bordür, oluk ve kaldırım (PRI-K8). Avlu ve garaj girişinde rampa;
      parsel girişleri yol verisinden.
- [ ] Banket ve hendek, kesitten arazi deformasyonu olarak.
- [ ] Koridor maskesi: bina setback'i, parsel cephesi ve bitki dışlaması
      tek kesit koridorundan türesin; eski tek `width` anlamı kalksın.
- [ ] Yol kenarı yerleşim bandı: `furniture` ve `fences` aşamaları kesitin
      kenar eğrisini kullansın.
- [ ] Aileler: toprak köy sokağı, arnavut kaldırımı sokak, kaldırımlı mahalle
      sokağı.

**Kabul:** Köyde sokak, avlu girişi ve meydan bağlantısı doğal görünüyor.
Bina, yol ve bitki çakışması yok (`sceneCheck`). Kullanıcı görsel kabulü.

### PRI.6 · Off-road

- [ ] İz ve tümsek makro geometrisi, collision'da da (araç için).
- [ ] Çamur ve kum: WES ıslaklığı ve su birikintisi var olan hava sisteminden;
      yeni hava sistemi kurulmaz. Fiziksel materyal T27.
- [ ] Kayalık off-road: var olan kaya tarifleri yol kenarına ve içine.
- [ ] `samples/offroad` ya da referans dünyada sürüş denemesi (Faz 8 araç).

**Kabul:** Araç izlere oturuyor. Collider görünen yüzeyi temsil ediyor.
Kullanıcı sürüş ve görsel kabulü.

### PRI.7 · Aşınma ve yol çizgileri

- [ ] Üç bakım seviyesi (PRI-K10): çatlak, yama, kenar bozulması, aşınmış
      çizgi; materyal varyantı ve tohumla. Her yolda aynı desen olmasın.
- [ ] Yol çizgileri: yol ağından ince şerit mesh'i, kesik desen
      gölgelendiricide (bina planı Ek A.3, Slop New York notu). Köy yollarında
      çizgi olmaz.
- [ ] Aileler: iki şeritli kırsal yol, beton kırsal yol.

**Kabul:** Yeni / eskimiş / bakımsız yollar anlamlı biçimde ayrışıyor. Uzakta
çizgi titremesi yok. Kullanıcı görsel kabulü.

### PRI.8 · Yol yapıları

- [ ] Menfez ve sığ su geçişi (ford): `bridges.ts`'in küçük açıklıkları için.
- [ ] İstinat duvarı: kot farkında değişken yükseklik; bina planı PB1'in
      masif duvarıyla ortak doğrusal modül.
- [ ] Köprü: Blender ailesi (tahta, taş kemer, beton tabliye) aile onayıyla;
      `bridges.ts`'in greybox tabliyesinin yerine model.
- [ ] Yol dolgusu ve yarma şevi: TGE jeolojisiyle (açık kaya, şev boyası).
- [ ] Dağ yolu ailesi: istinat + bariyer.

**Kabul:** Nehir geçişi su yatağını kapatmıyor. Çözülemeyen geçiş uyarı
veriyor. Kullanıcı görsel kabulü.

### Ertelenenler

Kent ve otoyol ailesi (bulvar, refüj, bisiklet yolu, otoyol, rampa, döner ve
katlı kavşak), tünel, ızgara ve radyal sokak deseni (bina planı §7.3). Bir oyun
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

## 6. Araştırma önerilerinin karşılığı

| Araştırma önerisi | Bu plandaki karşılığı |
|---|---|
| Beş eksen (işlev, yüzey, kesit, bağlam, bakım) | Sınıf + tarif + profil seçimi; bağlam bölge profilinde (DU6) |
| Terrain / mesh / hybrid kipleri | Yalnız-arazi (patika) ve mesh; yüzey her zaman mesh (PRI-K1, K2) |
| Road Recipe, yerel override zinciri, `generatedBy`, korumalı alan, kısmi yeniden üretim | `forge.roadRecipe` var olan tarif ailesinde; override ve yeniden üretim yok (DU4) |
| Prosedürel PBR doku | Starter → Poly Haven / Codex imagegen (PRI-K4) |
| Decal ile aşınma ve çizgi | Materyal varyantı ve şerit mesh'i; decal sistemi yok |
| Parametrik köprüler (PR7) | Blender ailesi; menfez ve istinat doğrusal modül (PRI-K7) |
| Procedural Road Editor (8 panel) | Var olan tarif paneli + Details + önizleme (PRI-K9) |
| Altı bakım seviyesi | Üç (PRI-K10) |
| Otoyol, döner kavşak, tünel, kent | Ertelendi (PRI-K12) |
| PR1–PR11 sırası | PRI.0–PRI.8 |

## 7. Referans görseller

`C:\Users\emret\Desktop\Referans Görseller\roads` (depoda değil; lisansı
belirsiz web görselleri, yalnız referans). Kabul çekimlerinde karşılaştırma
için kullanılanlar:

- **Köy:** `Köy Yolları/Toprak köy sokağı`, `Kilit taş döşeli köy yolu`,
  `Evler arası dar geçit`, `Köy içi ana asfalt yol`.
- **Kırsal:** `Kırsal Yollar/Stabilize çakıl yol`, `Çizgisiz dar asfalt yol`,
  `Beton kırsal yol`.
- **Off-road:** `Arazi Yolları/Tarla ve çiftlik yolu`, `Çamurlu ve tekerlek
  izli yol`, `Kayalık engebeli araç yolu`.
- **Yapı:** `Özel Yol Yapıları/Menfez`, `İstinat duvarı`, `Sığ su geçişi`.
- **Kavşak ve kesit şemaları:** `Kavşak ve yol bağlantısı.png`,
  `Yol kesiti örnekleri.svg`.
- **Yüzey:** `Yüzey Malzemeleri/*` doku üretiminde ton ve ölçek referansı.
  Doğrudan doku olarak kullanılmaz.

## İlerleme kaydı

| Tarih | Not |
|---|---|
| 2026-12-13 | Plan açıldı (v0.1). Araştırma ve referans görseller değerlendirildi; kararlar PRI-K1…K12 kullanıcı tarafından kapatıldı (tek `road` boya katmanı, yüzey mesh'te, kenar karışımı, Poly Haven / Codex doku). Bordür ve kaldırım bina planı PB6'dan bu plana geçti. Kod değişmedi. |
| 2026-12-13 | PRI.0 (v0.2): `tests/smoke/pri/` — `prepare.mjs` referans dünyayı ve pozları üretir, `poses.mjs` pozları yol verisinden çıkarır (yürüyüş, araç, 40 m'den köy, kavşak, en dik 20 m, nehir geçişi; araç yolunda 600 m sürüş), `capture.mjs` çeker ve sürüşü 25 m/s ölçer (başlıklı Chrome, gerçek WebGPU, `high`, 1080p, 16:00 yaz). Referans dünya `PriVillage`: tohum 1, 2 km `hills`, `farmland`, kasaba + köy + mezra, `exits`, 1 nehir; brief `.forge-cache/pri/baseline/starter/content/levels/PriVillage/`. Köprülü tek tohum buydu (2–9, 12, 23, 41, 2026'da yol nehri geçmiyor). Yanında Derekavak (referans projesi, salt okunur). Başlangıç gözlemi: `collector` `asphalt`, `track` `dirt` boyuyor (köprü açıklığı boyasız), sokaklar (`local`) hiç boyamıyor; çekimde sokak üstü çimenli. **Taban:** `forge stats` PriVillage 3 407 aktör (3 381 greybox küp), 14 statik mesh, görünüm başına 4 draw, 58 492 kaynak üçgen, 72 foliage kuralı; Derekavak 117 aktör, 15 draw, 21 360 üçgen. Sürüş (600 m): PriVillage kare p95 20 ms / medyan 10,5, GPU medyan 7,75 ms, draw medyan 209, açılış 15,7 sn; Derekavak p95 10,3 / 6,6, GPU 5,55 ms, draw 85, açılış 9,0 sn. `measure:world-builder` (pencere varsayılanı, 2 km): editör hazır 6,5 sn, ilk çizim 37,9 sn; uçuş p95 33,4 ms, 50 ms'yi aşan 9 kare, en uzun 100 ms; Play ilk çizim 20,7 sn (kayıt `render-refs/runs/2026-12-13T11-14-14-211Z-world-builder.json`). Taban, World Builder'daki commit'lenmemiş doğallık işinin üstünde alındı (`generation.json` `trackedDiff`); o iş commit'lenince sayılar değişirse PRI.1'den önce `prepare.mjs` yeniden koşulur. |
| 2026-12-13 | PRI.1 (v0.3): altı cover'da ve pilot paletinde `asphalt` yerine `road` (`Road`, starter `lt-earth`, fiziksel materyal `default`), rol `road: "road"`; `TemperateForestLake` `avoidPaint`'i `road`. Yol katmanı `StageTerrain.roadLayer` ile cover'ın `roles.road`'undan geliyor; `roadSpline` bütün sınıflarda onu boyuyor, profil spec'i olmayan sınıf da. `RoadSpec.surfaceLayer` ve `ResolvedRoadClass.surfaceLayer` kalktı; profilde eski alan "was removed (PRI-K1)" sorunu veriyor (test). `path`: mesh yok, genişliği spline kimliğinden tohumlu gürültüyle ±%35 değişiyor (üreten aşama henüz yok). Erozyon varsayılanı ve `naturalCover` palet kontrolü `road`. `M_Gravel` denendi, uygun değil: `T_Ground_Gravel_D` alfası delikli (13 255 saydam piksel), arazide renkli noktalar bıraktı; çakıl dokusu PRI.3'te. Etkilenen testler: Coast v3 tanım hash'i bir kez değişti (arazi baytları aynı), yol testleri `road` boyasını bekliyor. Referans dünya (`.forge-cache/pri/pri1`): pozlar tabanla aynı, `collector` / `track` / sokak hepsi `road` boyuyor (köprü açıklığı boyasız), cover'lar 7 katmanda; çekimde sokak ve yol üstünde çimen ve ağaç yok. Yerleşim ağacı `CLEAR.road` (8 m, merkez çizgisinden) collector'ın yarı genişliğinden (4,5 m) büyük. |
