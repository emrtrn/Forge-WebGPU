# ForgeWebGPU — Procedural Roads & Road Infrastructure

**Araştırma, kapsam ve mimari değerlendirme dokümanı**\
**Tarih:** 3 Aralık 2026\
**Sürüm:** 1.0\
**Hedef okuyucu:** Claude / Codex, ForgeWebGPU geliştiricileri\
**Durum:** Araştırma ve öneri; onaylanmış uygulama planı değildir. Onaylı plan [PRI planı](PRI_PROCEDURAL_ROADS_PLAN.md) (2026-12-13). Kararlar orada ve mimari rapor §8'de; bu belgenin projeyle çelişen önerilerinin (Road Recipe override zinciri, decal, parametrik köprü, ayrı yol editörü, hybrid arazi yüzeyi) karşılığı planın §6'sında.\
**Depo:** [emrtrn/Forge-WebGPU](https://github.com/emrtrn/Forge-WebGPU)\
**İnceleme referansı:** `main` — [`762feb3ec11f725b450c11c5e774815ac418093f`](https://github.com/emrtrn/Forge-WebGPU/tree/762feb3ec11f725b450c11c5e774815ac418093f)

## 0. Dokümanın amacı ve ajanlara devir notu

ForgeWebGPU World Builder, procedural arazi üretmekte ve bu araziler üzerinde village, town gibi yerleşimleri, yolları ve yer tutucuları oluşturmaktadır. Hedef, plan doğrultusunda oluşturulan yolların hazır model veya greybox ile sınırlı kalmaması; doğal patikadan köy sokağına, kırsal bağlantı yolundan kentsel caddeye kadar gerekli geometrinin, materyalin ve altyapı bileşenlerinin procedural olarak üretilebilmesidir.

Bu doküman, yol üretiminin literatürünü, mevcut proje altyapısını, üretilecek yol ailelerini, ortak bileşenleri ve önerilen teknik kapsamı bir araya getirir. Hedef, tarayıcıda çalışan WebGPU motorunun sınırları içinde yüksek görsel kaliteye ve tutarlı sahne üretimine ulaşmaktır. Görsel kalite hedefi AAA oyun referanslarıdır; ölçülmeden AAA kalitesine ulaşıldığı varsayılmamalıdır.

**Claude/Codex için:** Bu belge doğrudan kod yazma talimatı veya bağlayıcı mimari karar değildir. Önce güncel depoyu, `docs/planned/FORGE_WEBGPU_ARCHITECTURE.md`, `FORGE_WEBGPU_REBUILD_PLAN.md`, `PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md` ve `PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md` belgelerini oku. Mevcut kararlarla karşılaştır; çakışmaları, açık kararları ve yeniden kullanılabilecek altyapıyı belirle. Ardından iş paketleri, bağımlılıklar, testler ve kabul ölçütleri içeren çalışma planı öner. Sırf bu belgede bir isim önerildi diye yeni bir paralel sistem kurma. Kaynak revizyonundan sonra yapılan değişiklikler varsa güncel kodu esas al.

**Temel öneri:** World Builder yol planlama altyapısını koru; eksik olan parametrik yol modeli, kesit, kavşak, yapı, materyal ve çevre entegrasyonu katmanlarını tamamla. Yol üreticisi tek başına güzergâh planlamaz; planlanan güzergâhı sahnede kullanılabilir bir altyapıya dönüştürür.

## 1. Mevcut ForgeWebGPU altyapısı

### 1.1. İncelenen kaynaklar ve bulgular

| Kaynak (depo köküne göre) | İnceleme bulgusu |
|---|---|
| `src/engine/worldbuilder/recipe.ts` | World Recipe, `plan.roadGraph` altında düğümleri ve kenarları saklar. Kaynak/provenance ve `generatedBy` ilişkileri bulunur. |
| `src/engine/worldbuilder/roadClass.ts` | Altı mevcut yol sınıfını Region Profile veya varsayılan değerlerle çözer. |
| `src/engine/worldbuilder/stages/roads.ts` | Plan kenarlarını terrain spline'a dönüştürür; rotalama, kavşak kırpma, düşey profil ve köprü açıklıklarını ele alır. |
| `src/engine/worldbuilder/route.ts` | Eğim duyarlı güzergâh çözümü; yol aşaması tarafından kullanılır. |
| `src/engine/worldbuilder/roadProfile.ts` | Düşey profil, maksimum eğim, kazı/dolgu, sabit kotlar ve ağ bağlantı kotlarını hesaplar. |
| `src/engine/worldbuilder/stages/streets.ts` | Yerleşim içi organik/eşyükseltiye uyumlu sokakları üretir; hedef cephe uzunluğuna göre büyütür. Izgara ve radyal ağırlıkları henüz uygulamaz. |
| `src/engine/worldbuilder/roadSpline.ts` | Spline noktaları ve mesh, paint, deform parametrelerini oluşturur; mesh kaynağı `meshAsset` alanıdır. |
| `src/engine/worldbuilder/junctions.ts` | Üç veya daha fazla kenarın birleştiği plan düğümünde ana yolları seçer, diğer yol uçlarını kırpar; tam kavşak yüzeyi üreticisi değildir. |
| `src/engine/worldbuilder/bridges.ts` | Nehir geçişi için açıklığı ve köprü kotunu çözer; yol aşaması greybox tabliye yerleştirir. |
| `src/engine/terrain/roadMesh.ts` | Kaynak mesh parçalarını spline boyunca deforme eder ve hücrelere/chunk'lara böler. |
| `src/render/sync/roadMeshes.ts` | Road mesh çıktısını render, batch, kaynak yönetimi ve statik collision altyapısına taşır. Hava durumu yüzey entegrasyonu da bulunur. |
| `src/engine/worldbuilder/build/worldBuild.ts` | Plan aşamaları, spline ve pad bake işlemleri, son zemine göre donatı/çit yerleşimi ve sahne çıktısını yönetir. |
| `src/engine/worldbuilder/regionProfile.ts` | `RoadSpec` genişlik, banket, kaldırım, eğim, dönüş yarıçapı, yüzey katmanı ve mesh asset tanımlarını destekler. |
| `src/engine/worldbuilder/generatedModels.ts` | Mevcut procedural tariflerin çıktılarının World Builder tarafından çözümlenmesine örnek oluşturur; bu hat bugün yol üreticisi olarak varsayılmamalıdır. |
| `content/packs/worldbuilder/profiles/neutral.regionprofile.json` | Collector, local ve track için örnek profil; mesh tanımları yok. |
| `docs/planned/PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md` | Yol yüzeyleri, çizgiler, bordür/kaldırım ve yol çevresi bileşenlerini ele alır; bazı üretim ve yerleşim kararları açıktır. |

### 1.2. Mevcut yol sınıfları

`roadClass.ts` içindeki varsayılanlar:

| RoadClass | İşlev | Toplam genişlik (m) | Maks. eğim (derece) | Min. dönüş yarıçapı (m) |
|---|---|---:|---:|---:|
| `highway` | Üst düzey ulaşım | 12 | 6 | 200 |
| `arterial` | Ana dağıtım yolu | 9 | 8 | 100 |
| `collector` | Toplayıcı yol | 7 | 10 | 30 |
| `local` | Yerel erişim/sokak | 5 | 14 | 12 |
| `track` | Arazi/servis yolu | 3.5 | 20 | 8 |
| `path` | Patika/yaya yolu | 1.5 | 30 | 2 |

Bunlar oyun motorunun varsayılanlarıdır; gerçek karayolu standartları değildir. Eğim derece cinsindendir, yüzde eğim ile karıştırılmamalıdır. Profil tanımlandığında mevcut resolver, `width + 2 * shoulder` değerini kullanır; kaldırım genişliği bu toplama dahil edilmez.

`neutral.regionprofile.json` içinde collector: 7 m yol + iki adet 1 m banket, 1.5 m kaldırım parametresi, Asphalt; local: 5 m yol + iki adet 0.5 m banket, tanımlanmamış yüzey; track: 3.5 m yol, banket yok, Dirt. Üçünün de `meshAsset` alanı tanımlanmamıştır. Kaldırım parametresi mevcut `resolveRoadClass()` tarafından mesh kesitine taşınmamaktadır. Yeni sistemin kesit toplamı ve parsel/bitki maskesi hesapları bu genişlik farkını açıkça ele almalıdır.

### 1.3. Mevcut üretim sırası ve sınırlar

```text
World Recipe / plan.roadGraph
  → roads (rota, bağlantı, kot, köprü açıklığı, spline)
  → settlementSites
  → streets (yerleşim içi spline'lar)
  → parcels
  → landUse
  → buildings
  → yol/sokak spline bake + bina pad bake
  → street furniture / fences (bitmiş zeminde)
  → sahne çıktısı
```

`roads` ve `streets` aşamalarının ürettiği spline verisi doğrudan araziyi değiştirmez; deformasyon ve paint ayarlarını taşır. World Brief build yolu bunları daha sonra bake eder; editörün manuel spline işlemleri de korunmalıdır. Bu ayrım, yeniden üretim ve kullanıcı tarafından düzenlenmiş alanların korunması açısından önemlidir.

Mevcut kavşak kodu öncelikli yolu seçip yan kolların uçlarını kırpar. Bu, mesh örtüşmelerini azaltır ancak yuvarlatılmış köşe, kaldırım birleşimi, farklı yüzey geçişi ve kavşak poligonu üretmez. Mevcut köprü çözümü 90 m üzeri açıklıkları desteklemeyen bir eşik içerir ve çözülemeyen geçişleri uyarı olarak raporlar; köprü tabliyesi greybox seviyesindedir. Bunlar ilk geliştirme için güçlü başlangıç noktalarıdır, tamamlanmış yol altyapısı değildir.

### 1.4. Durum özeti

- **Mevcut:** Yol grafı, sınıflar, slope-aware routing, düşey profil, spline, terrain paint/deform, kaynak modelin spline boyunca deformasyonu, chunk/batch ve collision yolu, organik/eşyükseltiye uyumlu sokaklar.
- **Kısmi:** T/Y bağlantıları, köprüler, yol kenarı donatısı, kesit parametreleri.
- **Eksik veya kararı açık:** Road Recipe tabanlı procedural yol modeli, tam kesit üretimi, gelişmiş kavşaklar, genişlik/yüzey geçişleri, yol yüzeyi ailesi ve aşınma kütüphanesi, grid/radial sokak üretimi ve özel yol yapıları.

Bu bulgular kaynak kodu ve plan incelemesine dayanır; proje çalıştırılmamış, görsel regresyon veya performans testi yapılmamıştır.

## 2. Literatür ve referans sistemler

### 2.1. Yol işlevi ile yüzey malzemesini ayırmak

[FHWA Functional Classification](https://highways.dot.gov/policy/data-programs/hpms/highway-functional-classification-concepts-criteria-and-procedures), yolu ağdaki ulaşım rolüne göre ele alır. [OpenStreetMap highway](https://wiki.openstreetmap.org/wiki/Key:highway) ve [surface](https://wiki.openstreetmap.org/wiki/Key:surface) ayrımı, işlev ve fiziksel yüzeyin bağımsız modellenmesine iyi bir örnektir. Forge bu sınıflandırmaları birebir kopyalamak zorunda değildir; mevcut altı sınıf korunmalı ve bunları tarifler zenginleştirmelidir.

### 2.2. Unreal Engine Landscape Splines

[Landscape Splines](https://dev.epicgames.com/documentation/en-us/unreal-engine/landscape-splines-in-unreal-engine), spline boyunca mesh yerleştirme/deformasyon ile landscape şekillendirme ve katman düzenlemelerini bir araya getirir. Forge'un mevcut yaklaşımıyla uyumludur. Öneri, var olan hattı geliştirmek; farklı bir terrain sistemini kopyalamak değildir.

### 2.3. Unreal Engine City Sample / PCG

[City Sample PCG](https://dev.epicgames.com/documentation/unreal-engine/city-sample-pcg-for-unreal-engine?lang=en-US), birbirini izleyen spline temelli şehir üretim aşamaları için referanstır. [City Sample Houdini Quick Start](https://dev.epicgames.com/documentation/en-us/unreal-engine/city-sample-quick-start-for-generating-a-city-and-freeway-using-houdini) ise ana yollar ve şehir yol ağı üretimi için ayrı bir örnektir. Alınacak ders: yol, kaldırım, bina ve donatı planları aynı mekânsal kaynağı paylaşmalıdır.

### 2.4. Houdini Labs Road Generator

[SideFX Labs Road Generator](https://www.sidefx.com/docs/houdini/nodes/sop/labs--road_generator.html), eğrilerden yol geometrisi ve kesişimler üretir; kesişim yuvarlaklığı, UV, modüler parçalar ve yol kenarı eğrileri gibi çıktılar sunar. Forge için özellikle ortak güzergâhtan hem yol yüzeyi hem kaldırım/prop yerleşim sınırları üretme fikri değerlidir.

### 2.5. Web tabanlı şehir üretimi

[mrdoob — Slop New York](https://mrdoob.github.io/slop-newyork/), önceki Procedural Buildings araştırmasında incelenen web referansıdır. Projenin PB planında yer alan yol raster'ı, ada sınırları, işaret mesh'leri ve uzak mesafe gölgelendirme yaklaşımı ilgili entegrasyon kararları için tekrar okunmalıdır. Düz şehir örneğindeki yöntemlerin engebeli terrain'e doğrudan taşınabileceği varsayılmamalıdır.

## 3. Önerilen sınıflandırma modeli

Yol tarifleri bağımsız beş eksenden oluşturulmalıdır:

| Eksen | Görevi | Örnek |
|---|---|---|
| Function | Ulaşım ağındaki hiyerarşi | local, collector, track |
| Surface | Fiziksel yüzey ailesi | asphalt, gravel, dirt, cobblestone |
| Cross Section | Yolun enine yapısı | 2 şerit, banket, bordür, kaldırım |
| Context | Yerleşim, iklim, kültür, arazi bağlamı | village, mountain, industrial |
| Condition | Aşınma, bakım ve yaş durumu | new, weathered, neglected |

Yolun işlevi, yüzeyi ve kesiti birbirinin yerine geçmemelidir. Örneğin bir `local` yol, köyde toprak veya taş döşeli; kasabada asfalt ve kaldırımlı olabilir. Aynı materyal farklı işlevlerde kullanılabilir. Yol aileleri birer preset/tarif bileşimidir; her satır için farklı jeneratör yazılması gerekmez. Yapı tipi (at-grade, bridge, tunnel vb.) ve üretim modu (terrain, mesh, hybrid) ayrıca belirlenmelidir.

## 4. Üretilmesi gereken yol aileleri

Aşağıdaki katalog, araştırmanın görsel referans kapsamını metinsel olarak korur. Örnekler zorunlu ayrı asset türleri değil, üretici yeteneklerini doğrulayacak tariflerdir.

### 4.1. Doğal patikalar — Natural Paths

| Tip | Görsel ve işlevsel özellik | Uygun üretim |
|---|---|---|
| Footpath | Çayırda dar, düzensiz yaya izi; yumuşak kenarlar | Terrain |
| Forest Trail | Orman zemini, kökler, yaprak örtüsü | Terrain/hybrid |
| Mountain Trail | Yamaca oturan taşlı patika, yer yer basamak | Hybrid |
| Boardwalk | Sulak alanda ahşap yükseltilmiş platform | Mesh |
| Recreational Path | Göl, park veya kıyıda yürüyüş yolu | Terrain/hybrid |
| Stepped Path | Taş/ahşap basamaklı yaya güzergâhı | Mesh/hybrid |

### 4.2. Arazi ve offroad yolları — Offroad & Tracks

| Tip | Görsel ve fiziksel karakter |
|---|---|
| Farm Track | İki tekerlek izi, ortada çimen, tarla kenarına geçiş |
| Forest Road | Sıkıştırılmış toprak/çakıl, orman erişimi |
| Rocky Offroad Track | Açığa çıkmış kaya, taş, düzensiz engebe |
| Muddy Track | Çamur, derin izler, su birikintisi oluşturabilecek çöküntü |
| Desert Track | Kumlu yüzey, lastik izleri, rüzgârla örtülmüş kenarlar |
| Mountain Access Road | Yamaçta çakıl/toprak yol, dar viraj, kazı/dolgu |

Genişlik ve kenar düzensizliği, tekerlek izi derinliği, yol ortası bitkilenmesi, gevşek taşlar, erozyon kanalları ve yüzey fiziksel pürüzlülüğü ayrı kontrol edilmelidir. Ridgebound gibi araç odaklı oyunlarda makro engebeler collision geometrisine yansımalıdır. Çamur veya su birikintisi görseli tek başına fiziksel sürüş davranışı sağlamaz; oyun/physics materyali entegrasyonu gerekiyorsa ayrı karar alınmalıdır.

### 4.3. Kırsal bağlantı yolları — Rural Roads

| Tip | Görsel ve işlevsel karakter |
|---|---|
| Dirt Road | Sıkıştırılmış geniş toprak yol, yumuşak banket |
| Gravel Road | Stabilize yüzey, tane dokusu, kenarda gevşek çakıl |
| Unmarked Asphalt Road | Dar asfalt, şerit çizgisi yok, çimli banket |
| Two Lane Rural Road | Çizgili iki şerit, uygun banket, yer yer bariyer |
| Concrete Road | Beton plakalar, derzler ve yüzey lekeleri |
| Mountain Road | Viraj, eğim, istinat, güvenlik bariyeri ve drenaj |

### 4.4. Köy yolları — Village Roads

| Tip | Görsel ve işlevsel karakter |
|---|---|
| Village Dirt Street | Toprak sokak, ev/avlu girişlerine doğal geçiş |
| Village Paver Street | Kilit taşı döşeme, yerel desen, düzensiz kenar |
| Cobblestone Street | Doğal taş döşeme, tarihi sokak karakteri |
| Village Main Street | Köyün ana asfalt bağlantısı, kaldırım isteğe bağlı |
| Village Alley | Dar ve değişken genişlikli evler arası geçit |
| Village Square | Birden çok yolun açıldığı taş/toprak meydan |

Köyler kusursuz standart kesitlerden ibaret olmamalıdır. Tarihsel gelişim ve binaların cephelerine bağlı genişlik değişimi, yerel malzeme, düzensiz kenarlar, avlu girişleri ve meydan bağlantıları desteklenmelidir. Meydan, normal spline şeridinden ziyade alan geometrisi olarak çözümlenebilir.

### 4.5. Kasaba ve şehir sokakları — Urban Streets

| Tip | Görsel ve işlevsel karakter |
|---|---|
| Residential Street | Konut erişimi, kaldırım, bordür, isteğe bağlı park |
| Commercial Street | Ticari cephe, geniş kaldırım, park/yükleme cepleri |
| Collector Street | Mahalle bağlantısı, iki veya daha fazla şerit |
| Boulevard | Geniş kesit, orta refüj, ağaçlar, kaldırımlar |
| Pedestrian Street | Yaya öncelikli/araçsız sokak, taş döşeme |
| Industrial Street | Geniş araç erişimi, ağır taşıt ve yükleme alanı |
| Service Alley | Bina arkası servis ve yükleme geçidi |
| Cycleway | Ayrı bisiklet güzergâhı veya yol kenarı şeridi |

### 4.6. Ana ulaşım yolları — Highways & Expressways

| Tip | Görsel ve işlevsel karakter |
|---|---|
| Divided Highway | Ayrılmış yönler, refüj veya bariyer |
| Motorway | Çok şeritli erişim kontrollü güzergâh |
| Highway Ramp | Giriş/çıkış ve şerit geçişi |
| Ring Road | Yerleşimi çevreleyen ana bağlantı |

Bu aile uzun vadeli kapsamda tutulmalıdır. İlk sürümün köy ve kasaba odağını çok katlı otoyol kavşakları nedeniyle geciktirmemelidir.

## 5. Yüzeyler ve materyaller

| Yüzey ailesi | Alt varyasyonlar / görsel karakter |
|---|---|
| Asfalt | Yeni, eskimiş, çatlaklı, yamalı, kaba veya ince agregalı |
| Beton | Plaka/derz, renk farkı, kılcal çatlak |
| Kilit taşı | Dikdörtgen/altıgen, şaşırtmalı veya balıksırtı desen |
| Arnavut kaldırımı | Düzensiz doğal taş, derz, aşınmış çıkıntılar |
| Tuğla döşeme | Sıralı veya balıksırtı desen |
| Doğal taş | Düzensiz plakalar, kademeli yükseklik |
| Çakıl/stabilize | Tane boyutu, sıkışma, yol kenarında taş birikimi |
| Toprak | Sıkıştırılmış, kuru, tozlu, tekerlek izli |
| Çamur | Islak zemin, çöküntü, lastik izi |
| Kum | Gevşek yüzey, rüzgâr ve lastik izi |
| Kayalık yüzey | Ana kaya, taşlı yüzey, fiziksel engebe |
| Ahşap | Tahta sırası, derz, aşınma ve renk farklılığı |
| Çimli taş döşeme | Geçirgen taş, aralıklarda bitki |

Asfaltın yeni, eskimiş ve yamalı olması farklı `surface` enum'ları gerektirmez; condition ve detay parametreleriyle üretilmelidir. PBR albedo/normal/roughness, ölçek, UV sürekliliği, tekrar kırıcı makro varyasyon, kenar blend ve mevcut hava durumu sistemi ile uyumluluk hedeflenmelidir. Taş, parke ve çakılın her tanesi ayrı 3D nesne yapılmamalıdır.

Virtual Texturing veya benzer terrain–mesh materyal birleşim teknikleri ileride değerlendirilebilir; ilk yol sistemi bu teknolojinin uygulanmasına bağımlı olmamalıdır.

## 6. Procedural Road Cross Section

Yollar, parametrik kesitin güzergâh boyunca süpürülmesi ile oluşturulabilir. Kesit, yalnız taşıt yolu genişliğini değil, iki taraftaki tüm bileşenleri de tanımlamalıdır.

```text
Kırsal yol:
terrain ~ banket / [şerit | bombe | şerit] \ banket ~ terrain

Kentsel sokak:
cephe | kaldırım | bordür | park | şerit | şerit | bordür | kaldırım | cephe

Offroad:
terrain ~ kenar | teker izi | bitkili orta bölüm | teker izi | kenar ~ terrain
```

| Bileşen | İngilizce | Üretim yaklaşımı |
|---|---|---|
| Araç yolu | Carriageway | Spline mesh / terrain |
| Trafik şeridi | Lane | Kesit parametresi, işaret katmanı |
| Emniyet şeridi | Hard shoulder | Mesh |
| Banket | Shoulder | Mesh veya terrain |
| Bordür | Curb | Süpürülen kesit mesh'i |
| Kaldırım | Sidewalk | Mesh, kavşak dönüşleri ve giriş rampaları |
| Bisiklet şeridi | Cycle lane | Kesit + materyal/işaret |
| Park şeridi | Parking lane | Kesit ve çizgiler |
| Refüj | Median | Mesh/terrain/vegetation |
| Yeşil şerit | Green verge | Terrain/vegetation |
| Su oluğu | Gutter | Kesit mesh'i |
| Drenaj hendeği | Drainage ditch | Terrain deformasyonu veya mesh |
| İstinat duvarı | Retaining wall | Parametrik mesh |
| Bariyer | Guardrail | Süpürülen mesh/modüler instancing |

Sağ ve sol taraf bağımsız yapılandırılmalıdır. Enine bombe ve eğim, bordür yüksekliği, şerit sayısı ve genişliği, kesit değişimleri, virajlarda dever ihtiyacı ve gerçek yol koridoru genişliği parametrik olmalıdır. Genişlik değişimi keskin ölçekleme yerine geçiş uzunluğu boyunca çözülmelidir.

**Önemli entegrasyon:** Taşıt yolu, banket, kaldırım ve yolun bütün etkilediği koridor farklı ölçülerdir. Parsel cepheleri, bina uzaklığı, vegetation exclusion, drenaj ve paint sınırları için tek bir eski `width` değerini farklı anlamlarda kullanmak çakışma yaratabilir. Yetkili kesit verisinden bu sınırları türetin.

## 7. Kavşaklar ve geçişler

| Tür | Beklenen sonuç |
|---|---|
| T Junction | Üç kol, ana yol sürekliliği, temiz yan kol birleşimi |
| Cross Junction | Dört yönlü birleşim, düzgün yüzey ve köşeler |
| Y Junction / Fork | Dar açılı birleşim veya ayrım |
| Roundabout | Dairesel dolaşım, merkez ada ve girişler |
| Cul-de-sac | Çıkmaz sokak ve dönüş alanı |
| Lane/width transition | Şerit veya kesit genişliğinin kademeli değişimi |
| Surface transition | Toprak–asfalt, asfalt–taş vb. sınır |
| Hairpin | Keskin viraj, uygun iç/dış kenar geometrisi |
| Grade-separated interchange | Üst/alt geçiş ve bağlantı rampaları (ileri faz) |

Mevcut `junctions.ts` korunarak veya uyumlu biçimde genişletilerek kavşak topolojisi, portlar (yol uç kesitleri) ve ortak bağlantı yüzeyi üretilmelidir. Giriş kesitlerinin açı, genişlik, kot, materyal ve bordürleri eşleşmelidir. Uygun yöntem poligon oluşturma, kırpma ve triangulation olabilir; uygulamadan önce dar açı, farklı genişlik, 3+ kol ve eğimli kavşak testleri yapılmalıdır. Yol yüzeyleri örtüşmemeli, çatlak veya z-fighting olmamalı; kaldırım ve banket köşeleri birbirine bağlanmalıdır. İki yolun üstten kesişmesi her zaman hemzemin kavşak anlamına gelmez. Köprü/alt geçit gibi farklı kotta kesişimler ayrı sınıflandırılmalıdır.

## 8. Özel yol yapıları — Road Structures

| Yapı | Kullanım | Üretim beklentisi |
|---|---|---|
| Ahşap köprü | Küçük dere, patika, kırsal geçiş | Tabliye, kiriş, ayak, korkuluk |
| Taş kemer köprü | Tarihi köy, taş mimari | Kemer, tabliye, parapet |
| Beton köprü | Kırsal/şehir araç yolu | Tabliye, ayak, kenar bariyeri |
| Çelik köprü | Daha büyük açıklık | Kafes veya kiriş modülleri |
| Menfez | Küçük su yolu | Su akışına açık geçit, başlık, dolgu |
| Sığ su geçişi (ford) | Offroad güzergâh | Kontrollü su geçişi, taşlı zemin |
| İstinat duvarı | Yamaç, yol kenarı kot farkı | Değişken yükseklik, temel, uç bağlantısı |
| Tünel | Büyük arazi engeli | Portal, iç geometri, terrain açıklığı (ileri faz) |
| Yol dolgusu | Düşük terrain üzerinden geçiş | Dolgu şevi, bitki ve paint entegrasyonu |
| Yol yarması | Yüksek terrain içinden geçiş | Kazı şevi, açık kaya, drenaj |

Köprü açıklığı ve yaklaşım profili mevcut koddan türetilmelidir. Köprü segmentlerinde terrain paint/deform kapalı kalmalı, nehir yatağı ve su görünümü korunmalıdır. Başarısız geçişler sessizce su içinden geçen yol olarak kabul edilmemeli; uyarı, yeniden rota veya kullanıcı onayı gerektiren açık durum olmalıdır. Mevcut jeolojik zenginleştirme planıyla şev ve kaya yarmaları ortak çalışmalıdır. Tünel, sadece portal modeli değildir: terrain görünürlük/collision açıklığı ve streaming çözümü olmadan tamamlanmış kabul edilmemelidir.

## 9. Görsel zenginleştirme ve bakım durumu

| Condition | Karakter |
|---|---|
| New | Temiz ve yeni yüzey |
| Maintained | Hafif aşınma, düzenli kenar |
| Weathered | Solmuş renk, yaşlanma, sınırlı çatlak |
| Damaged | Çukur, yama, kırık kenar, aşınmış işaret |
| Neglected | Yoğun bozulma, yer yer bitki |
| Abandoned | Doğanın geri aldığı yüzey, parçalanma |

Detay kataloğu: kılcal/ağ çatlakları, derin çukur, tamir yamaları, lastik izi, silinmiş çizgi, kenar bozulması, toz/çakıl birikimi, yaprak, yosun, çatlakta bitki, ıslak bölgeler ve su birikintileri, rögar, drenaj mazgalı, taş/ahşap derzleri, bordür kırıkları. Aşınma dağılımı yol sınıfına, kullanıma, iklime ve seed'e bağlı olmalıdır; her yolda aynı rastgele çatlak deseni üretilmemelidir.

- Mikro detay: PBR materyal, normal/roughness, decal veya uygun shader katmanı.
- Makro detay: gerçek mesh/terrain şekli ve gerektiğinde collision (çukur, derin iz, büyük kırık).
- Dağınık detay: instancing, procedural vegetation/props.
- Dinamik durum: mevcut wetness/snow altyapısı ile birlikte değerlendir; ayrı hava durumu sistemi kurma.

## 10. İşaretleme ve yol kenarı altyapısı

| Grup | Üretilecek varlıklar |
|---|---|
| Road markings | Sürekli/kesik çizgi, kenar çizgisi, yön oku, stop çizgisi, yaya geçidi, park çizgisi |
| Road safety | Çelik/beton bariyer, reflektör, yol kenarı dikmesi, hız kesici |
| Traffic infrastructure | Trafik levhası, yön tabelası, trafik ışığı, taşıyıcı direk |
| Street furniture | Lamba, bank, durak, duba, çöp kutusu |
| Roadside vegetation | Çimen, çalı, çiçek, ağaç, refüj/yeşil şerit bitkisi |
| Roadside drainage | Hendek, oluk, mazgal, menfez, drenaj çıkışı |
| Road access | Avlu ve garaj girişleri, servis cepleri, otobüs/yükleme alanı |

Varlık üretimi PB/PV/Props ile paylaşılabilir. Yol sistemi, yol kenarı eğrileri, yerleştirme bantları, kavşak dışlama alanları, bordür ve kaldırım sınırları ve yön bilgisini sağlamalıdır. Örneğin lamba modeli PB tarafından üretilir, konumu World Builder yol/kaldırım verisine göre hesaplanır. Aynı varlık için ikinci bir jeneratör oluşturulmamalıdır. Trafik işaretlerinin görsel yerleşimi ile sürülebilir AI trafik ağı ayrı konulardır; ülke/çağ profili ve trafik yönü dikkate alınmalıdır.

## 11. Yerleşim türlerine göre yol seçimi

| Yol ailesi | Farm | Village | Town | City |
|---|:---:|:---:|:---:|:---:|
| Doğal patika | ● | ● | ○ | ○ |
| Tarla yolu | ● | ● | ○ | — |
| Offroad yolu | ● | ● | ○ | — |
| Toprak yol | ● | ● | ○ | — |
| Stabilize yol | ● | ● | ○ | ○ |
| Taş döşeli sokak | ○ | ● | ● | ○ |
| Kırsal asfalt yol | ● | ● | ● | ○ |
| Konut sokağı | — | ○ | ● | ● |
| Ticari cadde | — | ○ | ● | ● |
| Yaya sokağı | — | ○ | ● | ● |
| Bisiklet yolu | — | ○ | ● | ● |
| Bulvar | — | — | ○ | ● |
| Sanayi yolu | ○ | ○ | ● | ● |
| Bölünmüş ana yol | — | ○ | ● | ● |
| Otoyol bağlantısı | — | ○ | ○ | ● |

● yaygın; ○ ihtiyaca bağlı; — varsayılan değil. Bunlar önerilen seçim kurallarıdır, mevcut World Builder tarafından uygulanmış kabul edilmemelidir. Arazi, kültür, iklim, dönem ve oyun tasarımı tabloya göre öncelikli override oluşturabilir. Yerleşim dışı bağlantıların sınıfı, tek bir yerleşim tipine göre değil ağdaki rolüne göre belirlenmelidir.

### 11.1. Yerleşim desenleri

| Desen | Açıklama | Mevcut durum |
|---|---|---|
| Linear | Ana yol boyunca büyüyen yerleşim | Profilde var; iç sokak üretimini sınırlayan davranış mevcut |
| Organic | Düzensiz, tarihsel olarak gelişen sokaklar | Mevcut |
| Contour following | Yamaç boyunca eşyükseltiye uyum | Mevcut |
| Grid | Düzenli/döndürülmüş ızgara, yapı adaları | Profilde var, üretim eksik |
| Radial | Merkezden çevreye yayılan ağ | Profilde var, üretim eksik |
| Hybrid | Farklı bölgelerde farklı desenler | Genişletme önerisi |

Yol model üretimi ile sokak planı üretimi farklı iş paketleridir. Yol tariflerinin tamamlanması grid/radial algoritmaları beklemek zorunda değildir. Ancak Town/City kalite hedefleri açısından bu boşluklar PB/World Builder planında koordineli çözülmelidir.

## 12. Önerilen mimari ve veri akışı

### 12.1. Üretim sorumluluğu

```mermaid
flowchart TD
    A[World Plan / Region Profile] --> B[Mevcut Road Graph / Routing]
    B --> C[Road Recipe Resolver]
    C --> D[Kesit ve koridor verisi]
    D --> E[Kavşak ve geçiş çözümü]
    D --> F[Parseller / Land Use]
    E --> G[Yol ve yapı geometrisi]
    F --> H[Bina pad / girişleri]
    G --> I[Terrain ve yol bake]
    H --> I
    I --> J[Donatı, bitki, yol işaretleri]
    I --> K[Render / Collision / LOD]
    J --> K
```

Bu şema kavramsaldır. Özellikle `roads → settlementSites → streets → parcels` sırası ve mevcut stage sahipliği korunarak hangi yeni çıktının hangi aşamada üretileceği güncel kod üzerinden kararlaştırılmalıdır. Yerleşim içi ve dışı yollar aynı tarif/geometry hattına ulaşmalıdır. Kesit koridoru parsel üretiminden önce bilinmelidir. Son mesh'in, nihai terrain bake sonrasında yeniden örneklenmesi veya tasarlanmış kotu takip etmesi gerekiyorsa açıkça tanımlanmalıdır; gereksiz çift üretimden kaçınılmalıdır.

| Katman | Sorumluluk |
|---|---|
| Planning | World Recipe roadGraph, güzergâh, topoğrafya, ağ hiyerarşisi; mevcut World Builder |
| Recipe resolution | Profil, yol sınıfı, yerleşim bağlamı, yüzey, stil ve override'ları çözmek |
| Cross section | Şeritler, kaldırım, banket, bordür, kesit yükseklikleri, koridor sınırları |
| Junction / structures | Kavşak topolojisi, ortak geometri, geçişler, köprü açıklığı ve yapıları |
| Geometry / material | Parametrik segment, güzergâha özel mesh, UV, materyal ve yüzey detayları |
| Terrain integration | Spline deform/paint, kazı/dolgu, maske, terrain–mesh sınırı |
| Placement | PB/PV/Props çıktılarının yol geometrisine göre konumlandırılması |
| Bake / runtime | Asset kayıtları, sahne çıktısı, chunk, LOD, collision, kaynak yaşam döngüsü |

### 12.2. Üç üretim modu

| Mod | Kullanım | Karar ilkesi |
|---|---|---|
| Terrain-based | Toprak patika, çamur, arazi izi | Zemine doğal birleşim; boyama ve deformasyon; ayrı mesh zorunlu değil |
| Mesh-based | Asfalt, beton, kaldırım, köprü, ahşap platform | Net geometrik kesit, yükseltilmiş eleman, bağımsız collision gerektiğinde |
| Hybrid | Stabilize, taş döşeme, kırsal asfalt, kayalık offroad | Yüzey ve altyapı mesh'i ile doğal kenar/zemin deformasyonunu birleştir |

Terrain-only yol, procedural üretim hedefiyle çelişmez: procedural olarak üretilen şey geometrik güzergâh, terrain şekli ve materyal maskesi olabilir. Buna karşılık asfaltı yalnız boyayarak kaldırım, yol bombesi, gerçek kesit ve köprü gereksinimlerini karşılamak mümkün olmayabilir. Kullanıcıya her iki seçeneği sunan tasarım önerilir.

### 12.3. Road Recipe: önerilen veri yaklaşımı

Aşağıdaki JSON, yalnızca kavramsal örnektir. Mevcut asset şeması değildir; alan isimleri, tipler, sürümleme ve referans mekanizması proje mimarisine göre kararlaştırılmalıdır.

```json
{
  "id": "Village_Old_Paver_Road",
  "roadClass": "local",
  "context": "village",
  "surface": "cobblestone",
  "condition": "weathered",
  "generationMode": "hybrid",
  "carriagewayWidth": 4.5,
  "lanes": 2,
  "left": {
    "shoulder": { "width": 0.5, "surface": "dirt" },
    "sidewalk": { "enabled": false }
  },
  "right": {
    "shoulder": { "width": 0.5, "surface": "dirt" },
    "sidewalk": { "enabled": false }
  },
  "details": {
    "edgeIrregularity": 0.3,
    "vegetation": 0.25,
    "surfaceWear": 0.6
  },
  "seed": 42
}
```

Örnekte toplam taşıt yolu + banket 5.5 m'dir; gerçek profil çözücü, koridor genişliğine kaldırım, bordür, yeşil şerit gibi ekleri de dahil edebilmelidir. Genişlik, rota kısıtları, materyal ve model kaynağının farklı yerlerde çelişen değerler üretmemesi sağlanmalıdır.

Tarif bir yol ailesini tarif eder, sahnedeki belirli yol kenarının geometrisi değildir. Yol instance'ı güzergâh, kimlik, tarif referansı, seed, yerel override ve gerektiğinde kesit geçişlerini saklar. Çözülmüş çıktı, kaynak tarif değiştiğinde yeniden üretilebilir olmalıdır. Yeni veri sözleşmesi mevcut World Recipe ve Region Profile sürümleme davranışına uyumlu olmalıdır.

Önerilen çözüm önceliği (onaylanması gereken karar): yol/segment için açık kullanıcı override'ı → yerleşim/bölgeye özgü tarif → sınıf ve context için profil varsayılanı → mevcut sınıf fallback'i. Mevcut `meshAsset` ile sağlanan hazır modeller geçerliliğini korumalıdır. Tarif referansı bulunamazsa anlamlı uyarı ve mevcut davranışa güvenli dönüş sağlanmalıdır.

### 12.4. Model üretiminin iki seviyesi

1. **Tekrar kullanılabilir tarif çıktıları:** Standart düz kesit modülleri, materyaller, bordür, bariyer, tahta/köprü modülleri. Mevcut procgen asset, bake, GUID ve cache altyapısıyla uyumlu olmalıdır.
2. **Güzergâha özel çıktılar:** Virajlar, asimetrik/genişleyen kesit, kavşak poligonu, köprü açıklığı, terrain ile birleşim ve yerel hasar. Bu çıktılar yol ağı ve sahne verisine bağlıdır; her biri için elle hazırlanmış GLB gerekmemelidir.

Mevcut `roadMesh.ts` kaynak modeli spline boyunca deforme ederek ilk seviyenin sahneye uygulanmasını sağlar. Güzergâha özel kesit üretimi için bu hat genişletilebilir veya onunla aynı mesh/batch sözleşmesini kullanan çözüm kurulabilir. Hangisinin uygun olduğu kaynak mesh eksenleri, UV, normal/tangent, collision, `alignToTerrain` ve chunk sınırları test edilerek belirlenmelidir. Paralel, bağımsız bir runtime render hattı kurmak varsayılan yaklaşım değildir.

### 12.5. Determinizm ve düzenlenebilirlik

- Aynı recipe, seed, terrain ve plan girdisi aynı çözülmüş çıktıyı üretmelidir.
- `generatedBy`, sabit kimlikler ve protected alanlar korunmalı; yeniden üretim elle düzenlenen veya kilitlenen yol/yerleşim öğelerini silmemelidir.
- Tarife bağlı önbellek/çıktı digest'i ve mevcut asset sürümleme yaklaşımı incelenmelidir.
- Yol güzergâhı değiştiğinde yalnız bağımlı kavşaklar, terrain etkisi, parsel/yerleşim ve donatı çıktıları geçersiz kılınmalıdır; kısmi rebuild desteği mevcut stage sözleşmeleriyle değerlendirilmelidir.
- Terrain bake idempotent veya kontrollü kaynak durumuna geri döndürülebilir olmalıdır; tekrar üretim yolun altındaki zemini sürekli bozmasın.
- Yol geometrisi render ön izlemesi ile kayıt/yeniden açma arasında farklılaşmamalıdır.

## 13. Procedural Road Editor

Procedural Vegetation yaklaşımına benzer tarif oluşturma ve ön izleme deneyimi önerilir; mevcut procgen editörü, asset oluşturma ve onay/bake iş akışını inceleyerek ortak UI kullanılmalıdır.

| Panel | İçerik |
|---|---|
| General | Yol sınıfı, context, stil, seed, üretim modu |
| Surface | Materyal ailesi, doku ölçeği, renk, pürüzlülük, desen |
| Cross Section | Şerit sayısı/genişliği, sağ-sol bileşenler, yükseklik, bombe |
| Condition | Bakım, çatlak, çukur, kenar, lastik izi, bitki |
| Structures | Köprü/bariyer/istinat gibi uyumlu tarifler |
| Terrain | Paint, deformasyon, falloff, koridor ve bitki maskesi |
| Preview | Düz yol, viraj, eğim, T/X kavşağı, farklı yüzey geçişi, köprü |
| Diagnostics | Triangle/vertex, draw call/batch, collider, UV/mesh uyarıları, bake durumu |

Tarif editörü ile World Builder'ın belirli bir güzergâhı düzenleme aracı birbirinden ayrılmalıdır. Birinde yeniden kullanılabilir model/parametre ailesi, diğerinde sahne içi rota, tarif seçimi ve yerel override düzenlenir. Basit canlı ön izleme ilk fazlardan itibaren gerekli; kapsamlı editör daha sonra tamamlanabilir.

## 14. WebGPU performansı ve görsel kalite

Yol ağı uzun ve sürekli geometri olduğundan streaming/chunk yönetimi, kaynak yaşam döngüsü ve GPU/CPU maliyeti kritik önemdedir. Var olan `roadMeshes.ts`, `InstanceBatch` ve statik collision entegrasyonu yeniden kullanılmalıdır. Yeni mesh çıktısı mevcut GPU-driven/static mesh hattının kabul koşulları açısından kontrol edilmelidir.

- Güzergâh örnekleme yoğunluğunu eğrilik, eğim ve kesit değişimine göre ayarla; düz bölgelerde gereksiz verteks üretme.
- Hücre sınırlarında geometrik ve UV sürekliliğini koru. Mesh uçları, yüzey normalleri ve collision arasında çatlak oluşmasın.
- Bordür, bariyer ve gerektiğinde yakın makro detay gerçek geometri; uzak küçük detay texture/normal/decal. Çok sayıda ayrı taş veya çizgi mesh'i oluşturma.
- Ortak materyal ve geometri parçalarını batch/cache/instance ile paylaş; uzun yol üzerinde her segmenti bağımsız actor/draw call yapma.
- Görsel mesh, collision ve LOD farklılaştırılabilir; ancak sürülebilir yüzeyde makro detayların eşleşmesi gerekir.
- GPU belleği, CPU mesh üretim süresi, draw call, triangle, chunk ve collision maliyetini mevcut smoke/measure hattı ile ölç. Sabit bir FPS/üçgen hedefi donanım ve sahne ölçümü olmadan dayatılmamalıdır.
- Yağmur/kar ve ıslaklık için mevcut altyapıya bağlan; yeni materyallerin gölge, hava durumu ve ışıklandırma davranışını kontrol et.
- Uzun ağlarda bake/saklama ve yeniden üretim süresini ayrı ölç; işlem ve bellek limitlerine karşı anlaşılır uyarılar üret.

## 15. Önerilen geliştirme fazları

Aşağıdaki `PR1–PR11` etiketleri araştırma için geçici adlardır. Projenin PG/PB veya diğer fazlarıyla çakışmamalı, güncel plan içinde uygun biçimde yeniden isimlendirilmelidir. Bu sıra bir öneridir; kesin uygulama sırası ajanların kod bağımlılık analizinden sonra belirlenmelidir.

| Faz | Çalışma | Öncelik | Beklenen çıktı |
|---|---|---|---|
| PR1 | Ortak tarif ve procedural çekirdek | Çok yüksek | Mevcut sınıf/profil/spline ile uyumlu veri sözleşmesi; basit preview |
| PR2 | Toprak, çakıl, asfalt ve taş döşeme | Çok yüksek | İlk tarif kütüphanesi ve terrain/mesh/hybrid örnekleri |
| PR3 | Parametrik kesit | Çok yüksek | Banket, bordür, kaldırım, asimetri ve koridor sınırı |
| PR4 | Kavşak ve geçiş | Çok yüksek | T/Y/X, farklı genişlik/yüzey, kot ve kenar sürekliliği |
| PR5 | Terrain entegrasyonu ve offroad | Çok yüksek | Kazı/dolgu, izler, kenar blend, collision ve exclusion maskeleri |
| PR6 | Aşınma, materyal, çizgiler | Yüksek | Görsel çeşitlilik, deterministic wear ve uygun LOD |
| PR7 | Köprü, menfez, istinat | Yüksek | Greybox yerine parametrik yapı ve geçiş bağlantıları |
| PR8 | Yol kenarı çevre entegrasyonu | Yüksek | PB/PV/Props ile ortak placement çıktıları |
| PR9 | Road Editor ve tarif kütüphanesi | Yüksek | Tam editör, preview sahneleri, onay/bake akışı |
| PR10 | Gelişmiş kent ve otoyol | Orta | Bulvar, geniş kesit, rampalar; grid/radial koordinasyonu |
| PR11 | Çok katlı kavşak ve tünel | İleri | Kot ayrımı, terrain açıklıkları ve kompleks ağ yapıları |

### İlk dikey dilim (öneri)

Tek bir seed'li kırsal test dünyasında köy, kasaba ve nehir bağlantısı kur. Mevcut roadGraph ve terrain build hattını kullan. İlk dikey dilimde en azından toprak farm track, stabilize kırsal yol, asfalt bağlantı yolu, taş döşeli köy sokağı ve kaldırımlı local street üret; bir T kavşağı, yüzey/genişlik geçişi ve eğimli bir yol ile doğrula. Basit preview, kayıt/yeniden açma, mevcut mesh fallback, collision ve performans ölçümü dahil olsun. Nehir geçişi PR7 için ayrı bir aşama olabilir; o zamana kadar mevcut köprü greybox'ı bozulmamalıdır.

Bu dilimin amacı çok sayıda tarif üretmek değil, uçtan uca doğru mimariyi ve görsel kaliteyi doğrulamaktır. Test sahnesi için mevcut `src/engine/worldbuilder/testWorlds/`, `tests/smoke/worldBuilderScene.ts` ve `samples/offroad` varlıkları incelenmelidir.

## 16. Test ve kabul kriterleri

### 16.1. Fonksiyonel ve geometrik doğrulama

- [ ] Plan kenarları ve yerleşim içi sokaklar uygun tarifleri çözerek sahneye yerleşir; plan topolojisi korunur.
- [ ] Düz, virajlı, eğimli ve değişken genişlikli güzergâhlar geçerli mesh üretir; dejenere üçgen, NaN ve ters yüzler yoktur.
- [ ] En az T/Y/X kavşakları farklı genişlik ve açılarda boşluk/örtüşme olmadan bağlanır; kaldırım ve bordür birleşimleri tutarlıdır.
- [ ] UV ölçeği güzergâh/chunk sınırında süreklidir; asfalt/taş/toprak geçişleri görsel olarak kabul edilebilir.
- [ ] Yol yüzeyi tasarlanan kota ve eğim kısıtlarına uyar; aşılması zorunlu kısıtlar raporlanır.
- [ ] Makro çukur, lastik izi veya engebeli yolun fiziksel olması hedefleniyorsa collider doğru yüzeyi temsil eder.
- [ ] Köprü ve menfez, geçilen suyun yatağını kapatmaz; yapısal çözüm bulunamazsa uyarı verir.
- [ ] Yol koridoru ile bina, parsel, kaldırım ve vegetation maskeleri çakışmaz; offroad orta şeridinde bitkilenme isteniyorsa kontrollüdür.

### 16.2. Uyum ve üretim güvenliği

- [ ] Mevcut `meshAsset` ile manuel spline ve eski world/region recipe açılmaya devam eder; gerekiyorsa migration testi yapılır.
- [ ] Aynı seed ve aynı girdi deterministik çıktı üretir; recipe değişiminde bağımlı çıktılar güncellenir.
- [ ] Protected alanlar ve kullanıcı düzenlemeleri tekrar üretimde korunur; duplicate yol/prop oluşmaz.
- [ ] Terrain deform/paint sonrası yeniden build, kaynak verisini ve su ekosistemini bozmaz.
- [ ] Asset eksikliği, geçersiz kesit, çözülemeyen kavşak veya rota durumları tanımlı fallback/diagnostic üretir.
- [ ] Mevcut World Builder, procedural vegetation, props, PB ve physics testleri regresyonsuz geçer.

### 16.3. Görsel değerlendirme ve performans

- [ ] Yaya/araç kamerası yakın görünümünde asfalt, kilit taşı, toprak ve çakıl ayırt edilebilir; tekrar deseni rahatsız edici değildir.
- [ ] Kuşbakışı görünümde köy ve kasaba yol ağı farklı karaktere sahiptir; her sahne aynı standart yol gibi görünmez.
- [ ] Yol–terrain sınırı sert bir şerit veya havada kalan model izlenimi vermez.
- [ ] Yeni/bakımlı/eskimiş varyantlar anlamlı şekilde farklı görünür; aynı seed tekrarlanabilir.
- [ ] Render/CPU/GPU belleği, draw call, triangle, collision ve bake metrikleri temel sürüm ile karşılaştırılır; hedef donanım ve sahne büyüklüğü kaydedilir.
- [ ] Kamera uzaklaştığında ayrıntı sadeleştirmesi görünür kopma yaratmaz; kaynaklar unload/dispose edildiğinde sızıntı olmaz.

Bunlar önerilen kabul kriterleridir; ölçülebilir eşikler, kullanılacak test donanımı ve görüntü referansları uygulama planında belirlenmelidir.

## 17. Kapsam sınırları ve açık mimari kararlar

İlk sürümün amacı görsel ve geometrik yol altyapısını plan doğrultusunda üretmektir. Tam trafik simülasyonu, sürücü AI, trafik ışığı davranışı, navigasyon/rota bulma, yol mevzuatı doğrulama, gerçek şehir/OSM veri importu ve trafik fiziği bu dokümanın zorunlu kapsamına dahil değildir. Oyun tarafı için yol yüzeyi veya erişim semantiği gerçekten gerekli olduğunda proje mimarisine uygun veri arayüzü ayrı kararla ele alınmalıdır. PB planındaki trafik/yaya semantiği sınırı korunmalıdır.

Claude/Codex uygulama planından önce aşağıdaki soruları güncel kod ve karar belgeleriyle yanıtlamalıdır:

| Karar | İncelenecek seçenekler |
|---|---|
| Recipe asset türü | Mevcut procgen tarif altyapısının genişletilmesi mi, ayrı tip mi? GUID, sürüm, bake ve onay süreci nasıl paylaşılır? |
| Geometry üretim yolu | Mevcut deforme kaynak mesh yaklaşımı mı, doğrudan kesit sweep mi, ikisinin birleşimi mi? |
| Koridor genişliği | Mevcut `RoadSpec.width` + shoulder anlamı nasıl korunur; kaldırım ve tüm etki alanı nasıl eklenir? |
| Kot kaynağı | Tasarlanmış spline profili ve baked terrain hangi aşamada yetkilidir? `alignToTerrain` ile çakışma var mı? |
| Kavşak sahipliği | Mevcut plan node ve üretilmiş iç sokak birleşimleri nasıl tek topolojide çözülür? |
| Asset saklama | Tekrar kullanılabilir modüller ile sahneye özel mesh'ler hangi dosya/asset kimliklerini kullanır? |
| Terrain/mesh geçişi | Kenar blend, paint, maskeler, farklı tile ve materyal çözünürlüğü nasıl uygulanır? |
| PB/PV entegrasyonu | Kaldırım, yol işaretleri, donatı, bariyer, köprü, bitki üretiminde hangi modül yetkilidir? |
| Performans | Cache, chunk, LOD, collision sadeleştirme ve shader detayları için hangi mevcut sözleşmeler kullanılabilir? |
| Editör | Genel recipe editor bileşenleri yeniden kullanılabilir mi, World Builder'da yerel override nasıl yapılır? |

Köprülerin statik yapısal güvenlik tasarımı veya gerçek dünya yol standartlarına uygunluk bir oyun motoru araştırmasının hedefi değildir. Boyutlar gerçekçi görünüm ve oyun ihtiyacına göre belirlenmeli, bu belge mühendislik standardı olarak kullanılmamalıdır.

## 18. Nihai Procedural Roads kapsam önerisi

**Önerilen çalışma adı: Procedural Roads & Road Infrastructure (PRI).** Bu ad henüz projede onaylanmış bir modül veya plan değildir.

| No | Alt alan | Kapsam |
|---:|---|---|
| 01 | Road Network | Mevcut ağ, güzergâh, hiyerarşi, yerleşim bağlantıları |
| 02 | Road Geometry | Kesit, spline mesh, genişlik ve kot |
| 03 | Road Surfaces | Materyal ailesi ve yüzey tarifleri |
| 04 | Junctions & Transitions | Kavşaklar, ayrım, birleşim, geçiş |
| 05 | Pedestrian Infrastructure | Kaldırım, patika, bisiklet, merdiven, platform |
| 06 | Road Structures | Köprü, menfez, istinat, ileri aşamada tünel |
| 07 | Road Markings | Şerit, yaya geçidi, yön ve park işaretleri |
| 08 | Road Weathering | Yaşlanma, aşınma, fiziksel ve görsel hasar |
| 09 | Terrain Integration | Paint, deformasyon, kazı/dolgu, çevre maskeleri |
| 10 | Roadside Environment | Bitkiler, donatı, drenaj ve bariyer entegrasyonu |
| 11 | Procedural Road Editor | Recipe, ön izleme, teşhis ve tarif kütüphanesi |
| 12 | World Builder Integration | Plan doğrultusunda otomatik üretim ve sahne yerleşimi |

World Builder'ın üretim alanları kavramsal olarak Landscape & Geological Enrichment, Procedural Vegetation, Procedural Environment Props, Procedural Buildings & Urban Environment ve Procedural Roads & Road Infrastructure şeklinde değerlendirilebilir. Su ekosistemleri gibi mevcut alt sistemler ve plan kapsamları korunur. Bu sınıflandırma, yeni kod modülleri oluşturmayı veya mevcut PB/PG planlarını otomatik olarak değiştirmeyi gerektirmez.

Sonuç: Yol sistemi, basit bir spline üzerinde hazır modeli çoğaltmaktan parametrik yol altyapısı üretmeye doğru genişletilmelidir. Mevcut planlama ve terrain spline altyapısı güçlü bir başlangıçtır. Yol sınıflarını koruyup yüzey, kesit, context ve condition ile zenginleştiren tarifler; kavşak geometrisi; arazi entegrasyonu ve PB/PV/Props ortak çalışması yol sisteminin temelini oluşturmalıdır. İlk hedef kaliteli köy, kasaba, kırsal bağlantı ve offroad yolları olmalıdır. Gelişmiş kent/otoyol kapsamı daha sonra eklenebilir.

## 19. Kaynaklar ve inceleme sınırı

### Proje kaynakları (sabit revizyon)

- [World Builder kaynak dizini](https://github.com/emrtrn/Forge-WebGPU/tree/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/worldbuilder)
- [roadClass.ts](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/worldbuilder/roadClass.ts)
- [roads.ts](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/worldbuilder/stages/roads.ts)
- [streets.ts](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/worldbuilder/stages/streets.ts)
- [roadSpline.ts](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/worldbuilder/roadSpline.ts)
- [roadMesh.ts](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/terrain/roadMesh.ts)
- [roadMeshes.ts](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/render/sync/roadMeshes.ts)
- [neutral.regionprofile.json](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/content/packs/worldbuilder/profiles/neutral.regionprofile.json)
- [World build](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/src/engine/worldbuilder/build/worldBuild.ts)
- [Procedural Buildings & Urban Environment planı](https://github.com/emrtrn/Forge-WebGPU/blob/762feb3ec11f725b450c11c5e774815ac418093f/docs/planned/PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md)
- [Plan belgeleri dizini](https://github.com/emrtrn/Forge-WebGPU/tree/762feb3ec11f725b450c11c5e774815ac418093f/docs/planned)

### Harici literatür

- [FHWA — Highway Functional Classification: Concepts, Criteria and Procedures (2023)](https://highways.dot.gov/policy/data-programs/hpms/highway-functional-classification-concepts-criteria-and-procedures)
- [OpenStreetMap Wiki — Highway classification](https://wiki.openstreetmap.org/wiki/Highway_classification)
- [OpenStreetMap Wiki — Key:highway](https://wiki.openstreetmap.org/wiki/Key:highway)
- [OpenStreetMap Wiki — Key:surface](https://wiki.openstreetmap.org/wiki/Key:surface)
- [Epic Games — Landscape Splines](https://dev.epicgames.com/documentation/en-us/unreal-engine/landscape-splines-in-unreal-engine)
- [Epic Games — City Sample PCG](https://dev.epicgames.com/documentation/unreal-engine/city-sample-pcg-for-unreal-engine?lang=en-US)
- [Epic Games — City Sample: generating a city and freeway using Houdini](https://dev.epicgames.com/documentation/en-us/unreal-engine/city-sample-quick-start-for-generating-a-city-and-freeway-using-houdini)
- [SideFX — Labs Road Generator](https://www.sidefx.com/docs/houdini/nodes/sop/labs--road_generator.html)
- [mrdoob — Slop New York (önceki PB planındaki referans)](https://mrdoob.github.io/slop-newyork/)

**İnceleme sınırı:** Araştırma, sabit depo revizyonunun seçili kaynak dosyaları ve mevcut plan incelemesi üzerine kurulmuştur. Motor çalıştırılmamış, testler yürütülmemiş ve performans ölçülmemiştir. Harici referanslar fikir ve yöntem karşılaştırması içindir; kodlarının doğrudan alınması önerilmemektedir. Sohbetteki görsel galeriler ve etkileşimli şemalar bu metin tabanlı Markdown dosyasına gömülmemiştir; bunların anlamsal içeriği yol, yüzey, kavşak ve detay kataloglarına dönüştürülmüştür. Mermaid şeması yalnız destekleyen Markdown görüntüleyicilerinde görsel olarak render edilir, diğer ortamlarda metin olarak okunabilir.
