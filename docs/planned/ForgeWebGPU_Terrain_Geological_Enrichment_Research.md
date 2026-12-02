# ForgeWebGPU — Terrain & Geological Enrichment (TGE)

## Araştırma, kapsam ve teknik planlama girdisi

| Alan | Bilgi |
|---|---|
| Proje | ForgeWebGPU |
| Modül | World Builder / Landscape |
| Çalışma adı | Terrain & Geological Enrichment (TGE) — Arazi ve Jeolojik Zenginleştirme |
| Tarih | 2 Aralık 2026 |
| Belge durumu | Araştırma ve kapsam önerisi; onaylanmış uygulama planı değildir |
| Hedef okuyucu | Claude, Codex ve ForgeWebGPU geliştiricileri |
| Kaynak depo | https://github.com/emrtrn/Forge-WebGPU — `main` |
| Beklenen çıktı | Mevcut kod ve proje planları incelendikten sonra uygulanabilir, aşamalı bir çalışma planı |

> **Bu belge uygulama emri değildir.** Önce mevcut motor altyapısını ve planları inceleyin; önerileri gerçek kodla karşılaştırın, kapsamı ve bağımlılıkları doğrulayın, ardından bir uygulama planı oluşturun. Kullanıcı planı onaylamadan kod geliştirmeye veya geniş çaplı refactor işlemlerine başlamayın.

## 1. Amaç ve problem tanımı

World Builder ile procedural olarak oluşturulan arazilerin doğal görsel çeşitliliğinin artırılması hedeflenmektedir. Mevcut Forest, Meadow, Desert vb. arazi örtüsü seçenekleri tek başına arazinin fiziksel karakterini belirlememektedir. Plain, Hills, Mountains, Valley, Island ve Coast gibi landform seçenekleri de ağırlıklı olarak büyük ölçekli coğrafi biçimi tanımlamaktadır.

Çalışmanın hedefi, arazinin yalnızca üzerine ağaç, çimen, çalı ve taş ekleyerek zenginleştirilmesi değil, **arazinin kendisinin fiziksel ve jeolojik açıdan zenginleştirilmesidir.**

Başarı ölçütü: bütün bitki örtüsü ve dekoratif çevre nesneleri kapatıldığında bile arazi, makro silüeti, yerel şekilleri, doğal aşınma izleri, jeolojik yapıları ve yüzey geçişleri sayesinde inandırıcı görünmelidir.

Hedef, AAA oyun çevrelerini referans alan doğal bir coğrafya görünümüdür; bunun tarayıcıda gerçek zamanlı çalışma, WebGPU ve Forge'un mevcut kaynak bütçeleriyle birlikte değerlendirilmesi gerekir. Görsel kalite hedefi, ölçülmeden garanti edilmiş bir sonuç değildir.

### 1.1. Kapsam dahilinde

- Büyük, orta ve küçük ölçekli doğal yeryüzü şekilleri.
- Landscape deformasyonu, kontrollü arazi operatörleri ve doğal şekillendirme.
- Hidrolik ve termal erozyon; aşınma, birikme ve drenaj karakteri.
- Jeolojik profiller, ana kaya yüzeyleri ve bunlarla uyumlu materyaller.
- Büyük kaya duvarları, kaya çıkıntıları, kaya basamakları, platformlar ve benzeri yapısal jeolojik mesh'ler.
- Kayalık kıyılar, göl ve nehir çevresinin fiziksel topoğrafyası.
- Heightfield ile mesh'in birlikte kullanıldığı hibrit üretim.
- World Builder entegrasyonu, parametreler, seed, önizleme ve doğrulama.
- Araziye bağlı sistemlerin doğru yüzey bilgisi alabilmesi; fizik, LOD, streaming ve kayıt/yükleme uyumu.

### 1.2. Kapsam dışında

- Ağaç, çimen, çiçek, çalı, yosun vb. bitki üretimi ve dağıtımı.
- Küçük dekoratif taşlar, dallar, mantarlar ve diğer Environment Props scatter çalışmaları.
- Bina, şehir, yol ve yerleşim üretim sistemlerinin yeniden tasarlanması.
- Göl, nehir ve okyanusun su shader'larının, dalga sistemlerinin veya mevcut su görünümünün değiştirilmesi.
- Tam fiziksel jeoloji, tektonik plaka veya uzun dönemli iklim simülasyonu.
- İlk sürümde tüm dünyanın voxel/SDF araziye dönüştürülmesi; büyük ölçekli yeraltı veya mağara ağı.

Diğer modüller ile gerekli arayüzler ve çakışma kontrolleri kapsam içindedir. Önceki göl, nehir ve okyanus ekosistemi zenginleştirme çalışmalarındaki bitki ve prop üretimi kendi kapsamlarında kalmalıdır. TGE bu sistemlere doğal fiziksel zemin sağlamalı, onların görevlerini devralmamalıdır.

## 2. Mevcut ForgeWebGPU altyapısı ve doğrulanacak noktalar

2 Aralık 2026 tarihli araştırmada `main` dalındaki ilgili TypeScript kaynakları ve depo ağacı kısmen incelenmiştir. Aşağıdaki tespitler kaynak incelemesine dayanmaktadır; motor çalıştırılmamış, tüm çağrı zinciri ve güncel performans ölçümleri doğrulanmamıştır. Plan hazırlamadan önce güncel kaynaklar yeniden okunmalıdır.

| Kaynak / bileşen | Araştırmada görülen altyapı | Planlama sırasında doğrulanacak konu |
|---|---|---|
| `src/engine/worldbuilder/randomWorld.ts` | `LANDFORMS`: plain, hills, mountains, valley, island, coast; ayrı `COVERS`; `WORLD_SPACING = 2` | UI ile gerçek üretim seçeneklerinin uyumu; farklı üretim yollarının spacing değerleri |
| `src/engine/worldbuilder/worldBrief.ts` | Sıkı şema doğrulaması; terrain relief, valley, island, coast ve water tanımları | Yeni alanların şema uyumluluğu, varsayılanlar ve eski brief'ler |
| `src/engine/worldbuilder/macroRelief.ts` | Seed tabanlı ridged multifractal, domain warp, yönlü sırtlar, koruma bantları | Meso operatörleriyle entegrasyon, örnekleme ve performans |
| `src/engine/worldbuilder/briefTerrain.ts` | Vadi tabanı, macro relief, nehir ve göl yatağı, su ile ilgili geometri | Mevcut sıralama, yeni deformasyonların suya etkisi, koruma maskeleri |
| `src/engine/worldbuilder/build/worldBuild.ts` | Terrain, paint, planlama aşamaları, yol/bina pad bake ve placements | Entegrasyon noktası; final yüzeyin ne zaman kesinleştiği; aşamalar arası veri paylaşımı |
| `src/engine/worldbuilder/groundCover.ts` ve `content/packs/worldbuilder/covers/` | Arazi örtüsü, materyal rolleri, bitki/taş kuralları; cover katman sınırı | Jeoloji ile ground cover sorumluluğunun ayrılması, katman bütçesi |
| `src/engine/terrain/terrainErosion.ts` | Bölgesel termal/hidrolik erozyon; `erodeTerrainRegion`; çalışma alanı ve iterasyon sınırları | World Builder'da otomatik kullanılıp kullanılmadığı; tile sınırları; deterministik sonuç; yeni çıktı maskeleri |
| `src/engine/terrain/terrainAutoPaint.ts` | Yükselti/eğim/gürültü kuralları | Analiz maskeleri ve üretim boyaması ile uyum |
| `src/features/terrain/README.md` | Heightmap, Landscape Sculpt/Paint/Splines, CDLOD, tile streaming | Arazi çözünürlüğü, render ve runtime davranışı |
| `src/engine/terrain/terrainHeightQuery.ts` ve `src/engine/physics/` | Arazi yüzey sorgusu ve fizik altyapısı için ilgili kaynaklar | Jeolojik mesh üst yüzeyi, delikler, çok katmanlı yüzeyler ve collider sahipliği |
| `src/engine/procgen/rock/rockGenerator.ts` | Procedural kaya mesh'i, LOD, collider ve vertex bütçesi | Ortak altyapının yapısal jeolojik mesh'lerde yeniden kullanım sınırı |
| `src/engine/procgen/rock/rockChunks.ts` | Parçalı kaya üretimi için ilgili altyapı | Katmanlı kaya duvarı, platform ve büyük outcrop için yeterliliği |
| `src/editor/worldBuilder/` ve `src/editor/landscape/` | World Builder ve Landscape editör kodları | UI, preview, undo, regeneration ve kullanıcı kontrolü |

İncelenen kodda erozyon fonksiyonunun bulunması, onun otomatik World Builder üretiminde etkili biçimde kullanıldığını kanıtlamaz. Benzer şekilde rock generator'ın LOD/collider üretmesi, büyük kaya duvarlarını veya mağaraları mevcut haliyle güvenilir biçimde üretebildiği anlamına gelmez.

**Mimari başlangıç kararı önerisi:** Mevcut heightfield, macro relief, terrain streaming ve Landscape düzenleme altyapısı korunmalıdır. Yeni alt sistemler, mevcut kodun gerçekten yetersiz kaldığı noktaları tamamlamalıdır. Sıfırdan terrain motoru yazılması veya mevcut sistemlerin gereksiz yere kopyalanması önerilmemektedir.

## 3. Önerilen arazi sınıflandırması

Mevcut Landform / Ground Cover ayrımı korunmalıdır. Buna üç yeni kavramsal boyut eklenmesi önerilir. Bunların mutlaka ayrı üst düzey UI alanı veya ayrı dosya türü olması gerekmez; nihai şema, mevcut mimariye göre planlanmalıdır.

| Boyut | Sorumluluk | Örnekler |
|---|---|---|
| Landform (mevcut) | Genel coğrafi biçim | Plain, Hills, Mountains, Valley, Island, Coast |
| Ground Cover (mevcut) | Yüzey/bitki örtüsü | Forest, Meadow, Farmland, Steppe, Desert, Alpine |
| Terrain Character (öneri) | Fiziksel arazi karakteri | Smooth, Rugged, Eroded, Terraced, Jagged, Karstic, Wind-shaped, Glacial |
| Geology Profile (öneri) | Kaya türü, katman ve aşınma karakteri | Granite, Limestone, Sandstone, Basalt, Shale, Slate, Volcanic Tuff, Clay/Sediment |
| Terrain Features (öneri) | Belirli yerel oluşumlar | Gullies, terraces, outcrops, cliffs, depressions, rock shelves |

Örnek dünya: Hills + Meadow + Rugged + Limestone + gullies / natural terraces / rock outcrops.

Forest veya Meadow seçimi jeolojik yapıyı tek başına belirlememelidir. Aynı cover farklı jeoloji ve topoğrafya ile kullanılabilmelidir. Öte yandan her kombinasyon aynı derecede doğal değildir; uyumluluk kuralları, önerilen varsayılanlar ve kullanıcı override davranışı planlanmalıdır.

### 3.1. Terrain Character profilleri

| Profil | Görsel ve fiziksel özellik | Uygun işlemler |
|---|---|---|
| Smooth | Yuvarlak yükseltiler, yumuşak geçişler | Smooth, düşük frekanslı relief |
| Rugged | Yerel sırtlar, çöküntüler, düzensiz yamaçlar | Ridge, warp, meso deformasyon |
| Eroded | Aşınma kanalları, yarıntılar ve birikim | Carve, hydraulic/thermal erosion |
| Terraced | Doğal sekiler, katmanlı düz ve dik bölgeler | Terrace, flatten, escarp |
| Jagged | Keskin sırtlar, sivri zirveler ve sarp yüzler | Ridged relief, kontrollü fracture, mesh |
| Karstic | Çözünme çöküntüleri ve çatlaklı yüzeyler | Lower, yerel oyma, limestone mesh |
| Wind-shaped | Yönlü ve asimetrik kumullar | Yönlü yükseltme, warp, birikim |
| Glacial | U biçimli vadi, buzul çanağı ve moren sırtı | Kontrollü carve, ridge, smooth |

Bu sınıflar bilimsel taksonomi değil, gerçek doğal biçimlerden türetilmiş görsel üretim profilleridir. Terrain Character tek bir homojen global gürültü uygulaması anlamına gelmemelidir. Bölgesel geçişler, lokal yoğunluklar ve baskın/ikincil karakterler uzun vadede desteklenebilir.

## 4. Çok ölçekli arazi şekilleri

Önerilen ölçekler yaklaşık fiziksel boyut aralıklarıdır; kesin eşikler değildir. Gerçek üretim kapasitesi terrain spacing, görünürlük, collider ve LOD ölçümlerine bağlıdır.

### 4.1. Macro Terrain — 100 m ile birkaç km

| Oluşum | Önerilen geometrik yaklaşım |
|---|---|
| Plain / Rolling Hills | Mevcut düşük frekanslı relief, yumuşak geçişler |
| Mountains / Massif | Mevcut ridged relief, yön ve bölgesel dağılım |
| Plateau | Bölgesel yükseltme, tepe düzleştirme, kenar geçişi |
| Canyon | Eğrisel koridor boyunca oyma, eğim profilleri ve erosion |
| Basin | Bölgesel çökertme; hidrolojik sonuçların kontrolü |
| Valley | Mevcut vadi altyapısının korunması ve alt tiplerle genişletilmesi |
| Ridge / Mountain Pass | Yönlü sırt, kontrollü alçaltma |
| Foothills | Dağ-ova geçişinde kademeli relief |
| Dune Field | Yönlü ve asimetrik kumul formu |
| Volcanic Crater | Halka biçimli yükselti ve iç çöküntü; ileri kapsam |

### 4.2. Meso Terrain — 5–100 m

Bu ölçek, mevcut büyük relief ile küçük dekoratif nesneler arasındaki boşluğu doldurması nedeniyle önceliklidir.

| Oluşum | Önerilen geometrik yaklaşım |
|---|---|
| Ravine | Eğrisel yerel oyma, kademeli şev |
| Gully | Akış yönüyle uyumlu erozyon yarıntısı |
| Escarpment | Keskin yükseklik geçişi, gerektiğinde cliff mesh |
| Natural Terrace | Yatay/az eğimli seki ve dik geçiş; yönlü katman kontrolü |
| Knoll | Yumuşak yerel yükselti |
| Sinkhole / Depression | Yerel çökertme; sadece açık yüzey çanağı ilk aşamada |
| Landslide Scar | Asimetrik kesme, yamaç altına birikim; gerekirse mesh |
| Dry Wash / Dry Channel | Drenaj koridoru boyunca kuru akış yatağı |
| Spur | Yamaçtan aşağı uzanan yönlü sırt |
| Alluvial Fan | Yamaç ayağında yelpaze biçimli birikim |
| Rock Outcrop | Arazi biçimi + ana kaya mesh'i + yüzey maskesi |

### 4.3. Micro Terrain — 0,2–5 m

| Oluşum | Önerilen yaklaşım |
|---|---|
| Hummocks | Çözünürlüğün desteklediği yerel tümsekler |
| Shallow Depressions | Çözünürlüğün desteklediği küçük çöküntüler |
| Earth Banks | Kontrollü toprak şevleri |
| Rills | Küçük erozyon kanalları; gerekirse lokal mesh/doku |
| Sand Ripples | Çoğunlukla materyal normal/height detayı; silüet gerekiyorsa mesh |
| Micro Ledges | Küçük kaya basamağı; çözünürlüğe göre mesh |

**Önemli çözünürlük sınırı:** Standart random world üretiminde `WORLD_SPACING = 2` görülmüştür. 2 m örnek aralığında 20 cm veya 0,5 m genişliğindeki fiziksel şekiller güvenilir biçimde temsil edilemez. Nyquist sınırı tek başına görsel kalite için yeterli değildir; bir oluşumun genişliği boyunca yeterli sayıda örnek gerekir. Operatörler spacing'e göre asgari boyut/feather sınırı uygulamalıdır.

Bütün dünyanın spacing değerini düşürmek varsayılan çözüm olmamalıdır. Yerel detay mesh'i, materyal normal/roughness detayı ve mevcut altyapı gerçekten destekliyorsa yerel yüksek çözünürlüklü arazi değerlendirilebilir. Sadece görsel shader detayı fiziksel yükseklik değişimi sayılmamalıdır.

## 5. Landscape deformasyon operatörleri

Yüzeyin her yerine aynı noise eklemek yerine, geometrik operatörler belirli bölgelere, yönlere ve ölçeklere göre uygulanmalıdır. Aşağıdaki kavramlar API adı önerisi değil, istenen işlevlerdir.

| Operatör | İşlev |
|---|---|
| Raise / Lower | Bölgesel yükseltme veya çökertme |
| Ridge | Uzun ve yönlü sırt |
| Carve | Hat, spline veya bölge boyunca oyma |
| Terrace | Kontrollü seki ve basamak |
| Flatten | Plato veya doğal düz yüzey |
| Escarp | Keskin ancak heightfield sınırına uygun şev |
| Warp | Düzenli şekillere doğal düzensizlik ekleme |
| Fracture | Yüzeysel kırıklı görünüm; gerçek çatlak/boşluk için mesh |
| Deposit | Birikinti şekli |
| Erode | Termal veya hidrolik aşınma |
| Smooth | Kenar uyumu, doğal geçiş ve kontrollü filtreleme |

Örnek bileşimler: Mesa = Raise + Flatten + Escarp + Erode; Canyon = Carve + yerel Terrace + Erode; doğal seki = yönlü Terrace + kenar kırılması + sınırlı Smooth.

Operatörlerin her biri mümkünse deterministik seed, fiziksel birim, sınır/footprint, yoğunluk, yön, blend bölgesi ve koruma maskesi almalıdır. Çakışan oluşumlarda işlem sırası tanımlanmalı; geçersiz yükseklikler, tile dikişleri, aşırı eğimler ve kontrolsüz deformasyon önlenmelidir.

### 5.1. Yerel oluşum yerleşimi

- Oluşum adayları tüm dünyaya eşit serpiştirilmemeli; bölgesel jeoloji, topoğrafya, su yakınlığı, eğim ve drenaj ile ilişkilendirilmelidir.
- Oluşumlar footprint, etki alanı, yön ve parametreler üzerinden tarif edilmeli; seed aynı iken aynı aday ve seçim sırası elde edilmelidir.
- Korunan yol koridorları, yerleşim alanları, kritik gameplay bölgeleri ve su yapıları dikkate alınmalıdır.
- Terrain Character ve Geology Profile kuralları uygun aday ailelerini belirlemeli; nadir oluşumlar yaygınlaştırılmamalıdır.
- Birbirinin içine geçen veya çelişen adaylar için açık öncelik ve çakışma politikası olmalıdır.

## 6. Hibrit geometri: Heightfield + Geological Meshes

Heightfield, her yatay X–Z konumu için tek bir yükseklik değeri taşır. Dikey/altı boş çıkıntıları, kemerleri ve birden fazla üst üste yüzeyi genel durumda temsil edemez. Paint geometriyi değiştirmez. Bu nedenle gerçek üç boyutlu kaya oluşumları için yapısal mesh'ler kullanılmalıdır.

Temel karar: geniş coğrafi kütle heightfield ile; karmaşık silüet, çıkıntı, boşluk, dik yüzey ve çözünürlük altı fiziksel ayrıntı gerektiğinde mesh ile üretilecektir. Mesh kullanmak her durumda heightfield'ı kaldırmayı gerektirmez; ancak geometrik örtüşme, görünür iç yüzey, collider ve su ile çakışmalar çözülmelidir.

### 6.1. Jeolojik mesh aileleri

| Aile | Görsel hedef | Üretim yaklaşımı önerisi | Öncelik |
|---|---|---|---|
| Rock Outcrop | Zeminden çıkan ana kaya | Yüzeye gömülü, yönlü ve jeolojiyle uyumlu parçalı kütle | İlk kapsam |
| Cliff Face | Sarp kaya duvarı | Spline/bölge boyunca süreklilik; düşey profiller, katmanlar | İlk kapsam |
| Rock Ledge | Çıkıntılı kaya basamağı | Yönlü levhamsı form, kenar kırılması | İlk kapsam |
| Rock Shelf | Yatay veya hafif eğimli ana kaya platformu | Alan/spline tabanlı katmanlı mesh | İlk kapsam |
| Tor Formation | Birleşik kaya kütlesi | Ortak katman/çatlak yönlü blok topluluğu | İkinci kapsam |
| Overhang | Altı boş çıkıntı | Gerçek 3B mesh, açık alan ve collider kontrolü | İkinci kapsam |
| Sea Stack | Denizden yükselen kaya sütunu | Deniz tabanına oturan özgün kütle | Kıyı kapsamı |
| Rock Spire / Hoodoo | Peribacası ve kaya sütunu | Profil, farklı aşınma direnci, katmanlı form | Özel oluşumlar |
| Columnar Basalt | Çokgen bazalt sütunları | Birlikte yönlendirilmiş sütunsal geometri | Özel oluşumlar |
| Rock Arch | Doğal kaya kemeri | Açık geçitli özgün mesh | İleri kapsam |
| Cave Entrance | Mağara girişi | Terrain açıklığı veya bölgesel mesh değiştirme gereksinimi | İleri kapsam, ön koşullu |

Jeolojik mesh'ler, basit kaya scatter'dan farklı olarak silüet, yürünebilirlik, yol planlama ve fizik üzerinde etkili yapısal arazi elemanlarıdır. Küçük kayalar Environment Props sisteminde kalır. Tekil büyük kaya için ayrım boyutundan çok işlevine göre yapılır.

Mevcut `rockGenerator.ts` içindeki ortak mesh, seed, LOD, vertex budget ve collider yardımcıları değerlendirilmeli; uygun parçalar yeniden kullanılmalıdır. Bütün jeolojik aileleri tek bir küresel kaya modelini ölçekleyerek üretmek yeterli değildir. Özellikle cliff/shelf üretiminde süreklilik, katman yönü, taban uyumu ve parçalar arasındaki dikişler temel gereksinimdir.

### 6.2. Yöntem karar matrisi

`A`: ana yöntem; `T`: tamamlayıcı; `—`: normal durumda gerekli değil. Oluşumun gerçek boyutuna ve kameraya göre karar değişebilir. Paint işaretleri yüzey görünümünü ifade eder; geometri üretmez.

| Oluşum | Landscape deformasyonu | Paint / materyal | Jeolojik mesh |
|---|---|---|---|
| Dağ / tepe / vadi / havza | A | A | T (dik kayalık bölgeler) |
| Plato / kanyon | A | A | T |
| Doğal seki / escarpment | A | A | T–A |
| Erozyon yarıntısı / kuru kanal | A | A | T (çözünürlük altı) |
| Heyelan izi / birikinti yelpazesi | A | A | T |
| Kumul | A | A | — |
| Küçük tümsek / toprak şevi | A (spacing uygunsa) | T | T |
| Kaya duvarı | T | T | A |
| Ana kaya çıkıntısı | T | T | A |
| Kaya basamağı / kaya platformu | T | T | A |
| Kayalık sahil | A | A | A (karaktere göre) |
| Mesa / butte | A | A | T–A |
| Peribacası / bazalt sütunu | T | T | A |
| Kaya kemeri / gerçek overhang | T | T | A |
| Mağara girişi | T (açıklık/uyum) | T | A |
| Sea stack | T (taban/bağlantı) | T | A |

### 6.3. Mesh entegrasyonu için vazgeçilmez hususlar

- **Footprint ve ankraj:** Mesh, gerçek arazi yüksekliği ve yerel normale göre oturmalı. Rastgele yüzey üzerine bırakılmış dev dekoratif kaya görünümü oluşmamalı.
- **Birleşim:** Uygun gömme payı veya kontrollü terrain carve/blend; z-fighting, havada kalan parçalar ve aşırı kesişmeler engellenmeli. Mesh tabanının yanlışlıkla görünmesi önlenmeli.
- **Materyal:** Dünya ölçeğinde tutarlı doku, katman yönü, renk, roughness, weathering ve açık kaya geçişleri. Triplanar veya benzeri projeksiyon ihtiyacı mevcut materyal altyapısına göre değerlendirilir.
- **Fizik:** Render geometrisine uygun, bütçeli statik collider. Landscape collider ile birlikte çakışma ve yanlış üst yüzey kontrolü. Altı boş yapılarda convex hull ile geçidi kapatmak kabul edilemez.
- **Yüzey sorguları:** Bare heightfield sorgusuyla gerçek yürünebilir yüzey sorgusu farklı olabilir. Yol, araç, vegetation ve yerleştirme sistemleri için açık yüzey semantiği/engel maskesi gerekir. Çok katmanlı yapılarda hangi yüzeyin sorgulandığı belirlenmelidir.
- **LOD ve streaming:** Büyük oluşumların uzak silüeti korunmalı, yakın kamera yüzeyi bozulmamalı, chunk sınırlarında çatlak olmamalı, collider yaşam döngüsü doğru yönetilmeli.
- **Persistence:** Seed, reçete sürümü, footprint ve üretim parametrelerinin kaydedilmesi veya mevcut asset pipeline üzerinden kalıcı çıktıya dönüştürülmesi. Yeniden üretim ve manuel düzenlemelerin sahipliği açık olmalı.

## 7. Geology Profile — Jeolojik kimlik

Jeoloji profili yalnızca materyal seçimi olmamalıdır. Kaya geometrisini, tabakalanmayı, çatlak yönünü, aşınma direncini, form ailelerini ve yüzey renk/doku paletini birlikte belirlemelidir.

| Profil | Karakteristik biçimler | Uygun oluşum örnekleri |
|---|---|---|
| Granite | İri kristalli, kırıklı veya yuvarlaklaşmış kaya kütleleri | Outcrop, tor, bloklu cliff |
| Limestone | Çözünme, çatlaklı ve yer yer tabakalı açık renkli kaya | Karstik çöküntü, limestone pavement, cliff, shelf |
| Sandstone | Belirgin tortul katmanlar ve farklı aşınma | Canyon, mesa, ledge, rock arch |
| Basalt | Koyu renkli volkanik kaya, akıntı katmanları | Volkanik shelf, bloklu cliff; uygun yerlerde sütunsal bazalt |
| Shale | İnce tabakalı tortul kaya, kırılgan yüzey | İnce katmanlı yamaç, aşınmış şev |
| Slate | Metamorfik yarılma/levhamsı kırılma | Levhamsı outcrop, kırıklı cliff |
| Volcanic Tuff | Değişken aşınma dirençli volkanik tortular | Hoodoo, yumuşak aşınım formu |
| Clay / Loose Sediment | Gevşek tortul yüzey, oyulma ve birikme | Badlands, gullies, alluvial fan |

Bu eşleştirmeler görsel üretim için basitleştirilmiştir; belirli bir kaya türünün her zaman belirli bir formu oluşturacağı anlamına gelmez. İlk sürüm için 2–3 iyi ayrışan profil, tüm profillerin düşük kaliteli uygulanmasından daha değerlidir. Önerilen ilk set: Granite, Limestone ve Sandstone; nötr/legacy varsayılanı da korunmalıdır. Sonraki profiller gereksinim ve referans sahneler doğrultusunda seçilebilir.

Parametre adayları: kaya direnci, katman kalınlığı, katman doğrultusu ve eğimi, çatlak yönleri, blok boyutu, yüzey pürüzlülüğü, weathering, renk paleti, desteklenen feature aileleri ve materyal referansları. Tek bir global profil ilk sürümde yeterli olabilir; bölgesel geçişler ve çoklu tabakalar sonraki kapsamdır.

## 8. Erozyon ve arazi analiz haritaları

### 8.1. Erozyon

Mevcut termal ve hidrolik erozyon altyapısının otomatik üretimde yeniden kullanımı incelenmelidir. Editör fırçası için yazılmış bölgesel bir algoritmayı, büyük dünya üzerinde kontrolsüz biçimde çalıştırmak önerilmez. Çözünürlük, çalışma alanı/iterasyon sınırları, sınır koşulları, tile halo, deterministik random akışı ve bellek/CPU/GPU maliyetleri doğrulanmalıdır.

- Hidrolik erozyon: su akışına bağlı yarıntı, sırt, kanal ve birikim görünümü.
- Termal erozyon: dik yüzeylerde gevşeme, yamaç ayağında malzeme birikmesi.
- Rüzgâr, kıyı, buzul ve karst gibi süreçler: ilk etapta fiziksel simülasyon yerine kontrollü şekil operatörleri ve jeolojik profillerle taklit edilebilir.

Erozyon çıktısı sadece yükseklik olmamalıdır. Mümkünse aşınma, birikim ve akış gibi anlamlı yardımcı veriler elde edilmelidir. Bu verilerin mevcut erozyon kodundan gerçekten çıkarılıp çıkarılamayacağı analiz edilmelidir; türetilmiş yaklaşık maskeler ile simülasyondan çıkan fiziksel veriler birbirinden ayrılmalıdır.

### 8.2. Terrain Analysis Maps

| Harita / alan | Kullanım | Kaynak türü |
|---|---|---|
| Height | Yükselti ve temel geometri | Mevcut terrain verisi |
| Slope | Dik yamaç, cliff adayı, yol uygunluğu | Height türevi |
| Curvature | Dışbükey/içbükey yüzey ve sırt/çanak ayrımı | Height türevi, ölçekte filtreli |
| Roughness | Düzgün/engebeli alanlar | Height türevi, ölçekli |
| Ridge / Depression | Sırt ve doğal çöküntüler | Türetilmiş sınıflandırma |
| Flow Direction / Accumulation | Drenaj, kuru kanal ve yarıntı adayları | Hidrolojik analiz |
| Erosion / Sediment | Aşınma ve birikme bölgeleri | Simülasyon veya açıkça belirtilmiş yaklaşık model |
| Bedrock | Ana kaya görünürlüğü ve mesh adayları | Jeoloji/erozyon/örtü bilgisi, türetilmiş maske |
| Geology | Kaya türü ve bölgesel karakter | Profil ve bölge verileri |
| Protection | Yol, yerleşim, su ve kullanıcı koruma alanları | Plan/brief ve ilgili sistemler |
| Feature Footprint / Obstacle | Yapısal oluşumların etki alanı | Üretim sonucu |

Bütün haritaları tam çözünürlükte saklamak gerekli değildir. Geçici alanlar ile kalıcı runtime verileri ayrılmalı, mevcut `field.ts`, mask ve global terrain map altyapıları değerlendirilmeli, koordinat sistemi ve örnekleme tutarlılığı korunmalıdır. Maskeler farklı birimlerdeyse normalize etme ve anlamları belgelenmelidir.

## 9. Landscape Surface & Paint

Arazi boyaması, deformasyonların doğal jeolojik sonuçlarını ifade etmelidir. Örneğin aşınmış şevde açık toprak/ana kaya, yarıntı tabanında birikinti, platoda ise daha yumuşak yüzey bulunabilir.

Önerilen materyal rolleri: Bedrock, Stratified Rock, Weathered Rock, Scree, Eroded Soil, Sediment, Sand/Gravel (uygun ortamda). Bunlar zorunlu ayrı terrain layer'ları değildir. Mevcut ground cover katman bütçesine göre rollere eşleme, materyal varyantları ve maskeler kullanılabilir.

Mevcut `terrainAutoPaint.ts`, cover tabanlı build boyaması ve render materyal sistemi ayrı ayrı incelenmelidir. Şev, curvature, bedrock, erozyon ve birikim alanlarının boyama üzerindeki etkisi planlanmalıdır. Landscape ile Geological Mesh materyalleri aynı jeolojik paleti ve uygun dünya ölçeğini paylaşmalıdır. Terrain/mesh birleşiminde belirgin yapay renk veya doku çizgileri olmamalıdır.

## 10. Kıyı jeomorfolojisi — Hibrit üretim örneği

Kayalık sahil, sistemin birlikte çalışmasını doğrulamak için temel referans senaryosudur.

```text
Kara / ana relief       Cliff mesh                  Deniz
___________________      █████
                   \____█████─── çıkıntı
                        █████\___ Rock shelf mesh
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ ~~~~~~~~~~ su seviyesi
                          \____________ deniz yatağı
                                  ███  Sea stack (opsiyonel)
```

Bu şema temsili bir kesittir; gerçek yükseklik ve mesh yerleşimi ölçülere göre belirlenir.

Önerilen kıyı karakterleri:

| Karakter | Heightfield görevi | Mesh görevi |
|---|---|---|
| Cliff Coast | Kara yükseltisi, falez tabanı ve kıyı çizgisi | Sarp kaya duvarı, çıkıntı ve tabakalar |
| Rock Platform Coast | Kıyı eğimi ve kıyı sahanlığı | Yatay ana kaya levhaları, basamaklar |
| Rocky Headland | Kıyı burunu silüeti | Açık ana kaya, sarp yüzeyler |
| Sheltered Cove | Girintili kıyı, korunaklı koy ve kumsal tabanı | Yan kaya kütleleri, gerekirse cliff |
| Tidal Rock Pools | Mevcut su sistemiyle uyumlu sığ topoğrafya | Kaya platformundaki geometrik çanaklar; ayrı su davranışı bu kapsamda zorunlu değildir |
| Sea Stack Coast | Deniz yatağı ve kıyı genel biçimi | Deniz tabanına ankrajlı kaya sütunu |

Kıyı boyunca farklı karakterde segmentler bulunabilir. Segmentler seed, kıyı eğriliği, exposure/geometri, jeolojik profil ve mevcut su verisiyle belirlenmeli; kıyı boyunca tamamen aynı kaya modelinin dizilmesi önlenmelidir.

Örnek üretim: kıyı segmentini tanımla → deformasyon ve kaya platformu alanlarını planla → su seviyesini ve yatağını koru → gerekli yapısal mesh'leri üret/ankrajla → ana kaya ve toprak materyallerini eşle → collider, kıyı çizgisi ve dikişleri doğrula.

Su shader'ı değiştirilmez. Fakat terrain değiştikçe gerçek kıyı çizgisi ve mevcut water actor ile uyum tekrar doğrulanmalıdır. Göl ve nehirler için sarp kıyı, kuru şev, doğal seki ve ana kaya çıkıntıları benzer kurallarla ele alınabilir. Önceki PLE ve diğer su ekosistemi sistemlerinin kıyı maskesi/placement girdileri final arazi ile uyumlu olmalıdır.

## 11. World Builder üretim zinciri ve bağımlılıklar

Aşağıdaki sıra kavramsal öneridir; `worldBuild.ts` içindeki mevcut stage sırasını olduğu gibi değiştirme emri değildir. Plan hazırlayan ajan önce mevcut road/settlement/site-selection/pad bake bağımlılıklarını çıkararak gerçek entegrasyon noktasını belirlemelidir.

```text
World Brief / Random World Configuration
  ├── Landform + Ground Cover + Terrain Character + Geology
  ├── Su planı, korunan bölgeler ve kullanıcı kısıtları
  ↓
Macro Relief / Base Terrain
  ↓
Ön analiz + jeolojik bölgeler + feature adayları
  ↓
Meso landforms / kontrollü deformasyon
  ↓
Erozyon ve birikim (koruma maskeleriyle)
  ↓
Su yatağı / kıyı profili ile uyum ve yeniden kontrol
  ↓
Çözünürlüğe uygun micro terrain
  ↓
Yapısal jeolojik mesh planı ve gerekli terrain uyumu
  ↓
Yol / yerleşim / pad bake ile koordinasyon ve gerekli yeniden ankraj
  ↓
Final yüzey, collider, maskeler, materyal paint
  ↓
Final terrain doğrulama ve kalıcı çıktılar
  ↓
Lake / River / Ocean Ecosystem, Vegetation, Environment Props ve diğer sistemler
```

Planlama iki yönlü bağımlılığı çözmelidir: yol/yerleşim planlaması geçerli terrain ve jeolojik engelleri bilmelidir; daha sonra pad veya spline deformasyonu yapılırsa, final mesh ankrajı ve surface paint buna uyum sağlamalıdır. İlk aday planlama ve final mesh üretimi gerektiğinde ayrı aşamalar olabilir. Su seviyeleri ve koruma alanları erken bilinmeli, sonradan geçersiz hale gelmemelidir.

Preview ve final build aynı parametre ve geometrik kaynakları kullanmalıdır. Düşük çözünürlüklü preview kullanılırsa nihai oluşum yerleri ve karakterini yanıltıcı biçimde değiştirmemelidir.

## 12. World Builder kullanıcı deneyimi (kavramsal öneri)

Mevcut Landform ve Ground Cover seçimlerinin korunması önerilir. Yeni seçenekler varsayılan kullanıcı deneyimini karmaşıklaştırmadan sunulmalıdır.

- Terrain Character: Default/Legacy, Smooth, Rugged, Eroded vb.
- Geology Profile: Default/Neutral, Granite, Limestone, Sandstone vb.
- Terrain Complexity: meso yoğunluk, micro yoğunluk, erosion strength, structural geology density. Mevcut macro relief/mountain height kontrolüyle aynı işi yapan yeni slider eklenmemeli.
- Terrain Features: profile göre otomatik öneriler; gelişmiş bölümde seçmeli override.
- Preview: feature alanları, geology mask, slope/erosion ve protection alanları için debug görüntüleri; gerektiğinde vegetation/props kapatılarak çıplak arazi görünümü.
- Regenerate: mevcut seed yaklaşımıyla tutarlı ve mümkünse seçilmiş aşamaları yeniden üretebilen kontrollü işlem. Undo veya mevcut build/persistence semantiği incelenmeli.

İlk sürümde kullanıcı tüm jeolojik oluşumları tek tek seçmek zorunda kalmamalıdır. `Legacy` davranışı mevcut world brief'leri ve seed sonuçlarını gereksiz yere değiştirmemelidir. Yeni bir şema sürümü veya migration gerçekten gerekiyorsa açıkça tanımlanmalıdır. Mevcut editörün kontrol ve komut altyapısı tekrar kullanılmalıdır.

## 13. Önerilen iş paketleri ve öncelikler

TGE-01…TGE-06 kodları geçici araştırma iş paketi adlarıdır. Mevcut Forge PG/faz numaralarıyla otomatik olarak eşitlenmemelidir. Claude/Codex mevcut plan belgelerine bakarak uygun faz numaralarını, bağımlılıkları ve teslim kapsamını önermelidir.

### TGE-00 — Mevcut durum analizi ve test temeli (planlama ön koşulu)

- Mevcut build aşamalarını, terrain şemasını, editör araçlarını, erozyonu, rock generator'ı ve collider/streaming uygulamalarını incele.
- Gerçekten mevcut, kısmi mevcut ve eksik işlevleri ayır. Yeni iş için tekrarlanan sistemleri belirle.
- Bare-terrain baseline sahnelerini, performans ölçümlerini, seed ve uyumluluk testlerini tanımla.
- Su ekosistemi, PG8 meadow ground cover ve diğer aktif planların çakışma noktalarını çıkar.
- Kullanıcı onayına sunulacak uygulama planını oluştur.

### TGE-01 — Terrain Character & Analysis (yüksek öncelik)

- Nötr/legacy ve birkaç karakter profili; mevcut macro relief ile ilişki.
- Gerekli minimum analiz alanları: slope, curvature/roughness, protection, feature adayları.
- Veri sahipliği, koordinatlar, seed ve profil doğrulaması.
- Çıplak arazi önizlemesi ve karşılaştırma fixture'ları.

Çıkış: Aynı landform ve cover ile belirgin biçimde farklı ancak tutarlı fiziksel karakterler üretilebilmesi; eski davranışın korunması.

### TGE-02 — Procedural Landforms (yüksek öncelik)

- Önce meso: gullies/ravines, doğal sekiler, knoll/depressions, ridge/spur ve escarpment.
- Mevcut macro özellikleri genişletmek gerekiyorsa plateau, canyon, basin gibi adaylar.
- Spacing, footprint, falloff, çakışma ve protection kuralları.
- Macro/meso/micro arasındaki ölçek ayrımı ve kontrollü karışım.

Çıkış: Lokal biçimlerin bitki ve prop olmadan okunabilmesi; tile sınırlarında süreklilik ve kritik alanların korunması.

### TGE-03 — Erosion & Geological Surface (yüksek öncelik)

- Mevcut erozyonun offline/build kullanımına uygunluğunu doğrula.
- Sınırlı ve ölçülebilir termal/hidrolik erozyon; tile sınırı ve çalışma bütçesi.
- Erozyon/akış/birikim verileri ve paint entegrasyonu; gerekli materyal rolleri.
- İlk jeoloji profilleri ile aşınma davranışı ve yüzey uyumu.

Çıkış: Erozyonlu alanın okunabilirliği, korunmuş su ve yol kısıtları, tutarlı paint; baseline ile ölçülmüş maliyet.

### TGE-04 — Structural Geological Meshes (yüksek öncelik)

- İlk aileler: Rock Outcrop, Cliff Face, Rock Ledge, Rock Shelf.
- Procedural rock altyapısından uygun ortak parçaları yeniden kullan.
- Footprint/ankraj, mesh–terrain blend, jeolojik materyal uyumu.
- Statik collider, yüzey sorgusu/engel semantiği, LOD, streaming ve kayıt.

Çıkış: Büyük oluşumlar arazinin parçası gibi görünmeli; rastgele kaya scatter etkisi olmamalı. Fizik ve render yüzeyi tutarlı olmalı.

### TGE-05 — Coastal & Water Geomorphology (yüksek öncelik)

- Falez, kaya platformu, rocky headland, sheltered cove.
- Jeolojik kıyı segmentleri, su seviyesi ve yatak entegrasyonu.
- Göl ve nehir şevlerine ortak feature kuralları; mevcut water ecosystem maskeleriyle uyum.
- Uygunsa Sea Stack ve kaya havuzu geometrisi; su görünümünde değişiklik yok.

Çıkış: Aynı kıyı boyunca doğal karakter değişimleri; su ile mesh/terrain birleşiminde görünür dikiş veya yanlış kıyı çizgisi olmaması.

### TGE-06 — Special Geological Formations (ileri kapsam)

- Tor, peribacası, sütunsal bazalt, rock arch ve overhang gibi özel oluşumlar.
- Mağara girişleri yalnızca terrain açıklığı, collider ve çok yüzeyli sorgu problemi çözülürse.
- Bölgesel çoklu jeoloji, ileri rüzgâr/buzul/karst şekillendirme gerekirse sonraki plan.

Çıkış: İlk sistemlerin sağlamlığı bozulmadan özel 3B oluşumların eklenebilmesi.

**Önerilen ilk teslimat (MVP):** TGE-01/02'nin sınırlı kapsamı, temel TGE-03, dört yapısal mesh ailesi ve bir kayalık kıyı dikey kesiti. Her kategorinin tam kapsamını ilk sürüme sıkıştırmak yerine bir uçtan uca kaliteli senaryo oluşturulması tercih edilir. İleri topoğrafyalar ve mağaralar MVP şartı değildir. TGE-03 ve TGE-04 arasında gerekli ortak profil/materyal sözleşmeleri erken tanımlanmalıdır.

## 14. Görsel hedef sahneler ve kabul kriterleri

Bu referans sahneler, geliştirme öncesinde ve her faz sonrasında aynı kamera koşullarında kullanılmalıdır. Önce vegetation/props kapalı, sonra açık hali karşılaştırılır. Sayısal performans eşikleri mevcut motor ve proje bütçelerine göre ölçümle belirlenecektir; araştırma sırasında kesin FPS, vertex veya süre limitleri doğrulanmamıştır.

| Sahne | Hedef | Kontrol |
|---|---|---|
| Meadow / Hills / Limestone | Tümsekler, yerel yarıntılar, açık ana kaya, doğal sekiler | Çimen ve ağaç olmadan fiziksel çeşitlilik |
| Mountain / Rugged | Yönlü sırt, dağ geçidi, yan yarıntılar, dik kaya duvarı | Yakın/uzak silüet ve collider |
| Desert / Sandstone | Katmanlı yamaç, kuru kanal, mesa veya seki, birikinti | Sadece kum boyası olmayan jeolojik karakter |
| Island / Coast | Falez, kayalık burun, shelf ve korunaklı koy | Su görünümünü değiştirmeden doğal kıyı karakteri |
| River/Lake integration | Korunan su seviyesi, doğal şev, ana kaya çıkıntıları | Su ekosistemi placement maskeleri ve yatak uyumu |
| Legacy world | Mevcut seed ve varsayılan ayarlar | Beklenmeyen görünüm veya veri değişikliği olmaması |

### 14.1. Fonksiyonel ve teknik kabul kriterleri

1. Aynı seed, giriş parametreleri, üretim sürümü ve hedef koşullarında deterministik feature seçimi ve çıktı; farklı seed'lerde anlamlı varyasyon.
2. Deformasyon ve mesh aileleri bitki/prop scatter'dan bağımsız olarak çalışır.
3. Bütün biçimler terrain spacing ile uyumludur; çözünürlük altı geometri yanlış biçimde heightfield'a zorlanmaz.
4. Tile sınırları ve farklı LOD geçişlerinde gözle görülür çatlak, dikiş veya anormal yükseklik farkı bulunmaz.
5. Yüzey ve collider tutarlıdır; araç/karakter testinde beklenmedik düşme, görünmez engel, havada duran mesh veya false ground oluşmaz.
6. Jeolojik mesh'ler gömülme/ankraj ve materyal açısından araziyle bütünleşir; geçitlerde veya boşluklarda yanlış collider oluşmaz.
7. Korunan yerleşim/yol/su bölgeleri, kararlaştırılan tolerans içinde korunur. Sonradan bake edilen yollar veya pad'ler oluşumları geçersiz hale getirmez.
8. Su shader ve görünüm altyapısı değişmez; su yüzeyi, yatak ve kıyı maskeleri final terrain ile tutarlıdır.
9. Save/load, preview/final build ve yeniden üretim testleri başarılıdır. Legacy brief'ler ve preset'ler için açık uyumluluk politikası vardır.
10. CPU/GPU süreleri, üretim süresi, bellek, draw call, triangle/vertex, collider sayısı, streaming ve dosya boyutu baseline ile karşılaştırılır. Hedef bütçe aşımları raporlanır.
11. Debug görüntülerinde seçilen feature footprint, geology, protection ve analiz maskelerinin neden-sonuç ilişkisi incelenebilir.
12. Görsel regresyon değerlendirmesi aynı kamera, ışık ve ölçek ile yapılır; texture/prop yoğunluğundaki artış tek başına TGE başarısı sayılmaz.

### 14.2. Test yaklaşımı

- Birim testleri: operatör eğrileri, falloff, yükseklik aralığı, mask örnekleme, seed, şema validasyonu, çakışma.
- Entegrasyon testleri: World Brief → terrain → mesh → paint → final yüzey → save/load; su ve pad bake korumaları.
- Tile/LOD testleri: aynı sınır örnekleri, erosion halo, chunk/mesh dikişleri, yükleme/boşaltma.
- Fizik testleri: araç ve karakter geçişi, eğim, ray/surface query, mesh üstü ve geçilemeyen bölge.
- Görsel testler: wireframe, untextured, bare terrain, debug masks, final materials ve tüm çevre sistemleri açık.
- Performans testleri: küçük/orta/büyük world, düşük ve yüksek yoğunluk, yakın ve uzak kamera, tarayıcı hedef cihazları. Test ortamı ve metrikler kaydedilir.

## 15. Teknik riskler ve planlama kararları

| Risk | Önerilen yaklaşım |
|---|---|
| Noise ile her yerin aynı pürüzlü hale gelmesi | Bölgesel feature yerleşimi, kontrollü yoğunluk, farklı ölçekler ve sakin bölgeler |
| Erozyonun su yatağını/yol koridorunu bozması | Koruma maskeleri, aşama sırası, final doğrulama |
| 2 m spacing ile mikro detay iddiası | Minimum feature boyutu, lokal mesh veya materyal ayrıntısı |
| Dev kaya scatter görünümü | Yapısal mesh aileleri, jeolojik süreklilik ve ankraj |
| Terrain/mesh dikişi ve çift collider | Footprint, blending, uygun collider semantiği |
| Materyal ve katman bütçesinin aşılması | Mevcut cover/layer bütçesini ölç, rolleri paylaş, gereksiz yeni katman açma |
| Üretim süresi ve streaming maliyeti | Deterministik bounded işlem, aşamalı üretim, LOD ve bütçeli asset üretimi |
| Preview ile final dünyada farklı sonuç | Ortak seed ve feature planı; preview çözünürlük etkilerini belgele |
| Yeniden üretimin manuel düzenlemeleri silmesi | Veri sahipliği, regeneration kapsamı, migration ve undo davranışını tanımla |
| Mağara/overhang ile yanlış fizik | İlk sürümde zorunlu değil; gerçek çok katmanlı yüzey ve collider çözümü şart |
| Aktif PLE/PG8/diğer planlarla çakışma | Güncel planları oku, bağımlılık ve iş bölümü oluştur |

Özellikle şu kararlar plan aşamasında açıkça kullanıcıya sunulmalıdır: yeni profil verisinin nerede tutulacağı, mevcut build stage'lerine entegrasyon sırası, erosion çıktılarının kalıcılığı, jeolojik mesh'lerin actor/asset veya mevcut batch modeliyle temsil edilmesi, collider ve surface query sözleşmesi, MVP ölçeği, eski dünyaların davranışı ve hangi özelliklerin erteleneceği.

## 16. Teknik ve görsel araştırma referansları

Aşağıdaki kaynaklar önceki araştırmanın teknik yönünü destekleyen başvuru noktalarıdır. Proje için kullanılan spesifik API'leri ve sürüm davranışlarını güncel dokümantasyonla doğrulayın. Bu belgeye harici fotoğraflar gömülmemiştir; görsel hedefler yukarıdaki sahne tarifleri ile verilmiştir.

- SideFX Houdini Heightfields: https://www.sidefx.com/docs/houdini/heightfields/ — heightfield operatörleri, maskeler ve arazi üretimi.
- SideFX Houdini Terrain Workflow: https://www.sidefx.com/docs/houdini/model/terrain_workflow.html — terrain şekillendirme ve doğal yüzey üretim zinciri.
- SideFX Houdini HeightField Erode: https://www.sidefx.com/docs/houdini/nodes/sop/heightfield_erode.html — erosion, debris/sediment/flow alanları gibi yardımcı sonuçlar.
- IUCN Global Ecosystem Typology: https://global-ecosystems.org/ — ekosistem kimliği ile fiziksel arazi sınıflandırmasının ayrılması.
- National Park Service Geology / Landforms: https://www.nps.gov/subjects/geology/landforms.htm — doğal jeolojik biçimlere referans.
- USGS Desert Features: https://pubs.usgs.gov/gip/deserts/features/ — kumul, kaya, erozyon ve birikim gibi çöl biçimleri.

Görsel referans arama terimleri (fotoğraf/gerçek arazi öncelikli): `limestone grassland exposed bedrock natural terraces`, `eroded mountain ridges gullies`, `stratified sandstone cliff face`, `natural granite tor outcrop`, `rocky coastal headland rock shelf`, `natural alluvial fan mountain foot`, `natural dry wash canyon`, `karst limestone pavement`. Arazi fotoğrafları ve prosedürel üretim örnekleri birbirinden ayrılmalı; motorun hedef kalite karşılaştırmaları için mümkünse lisansı ve kaynağı kayıtlı referanslar kullanılmalıdır.

## 17. Claude/Codex için görev: uygulama planı oluştur

Bu belgeyi inceleyen ajan aşağıdaki görevi yerine getirmelidir.

**Görev:** ForgeWebGPU deposunun güncel durumunu incele ve TGE için mevcut mimariye uygun, kapsamı kontrollü, aşamalı bir uygulama planı hazırla. Bu turda uygulama kodunu değiştirme.

### 17.1. Önce okunacak kaynaklar

1. `docs/planned/FORGE_WEBGPU_ARCHITECTURE.md`
2. `docs/planned/FORGE_WEBGPU_REBUILD_PLAN.md`
3. Güncel plan ve devir notları; özellikle World Builder, Landscape, procedural rock/vegetation, draw bütçesi ve physics/streaming ile ilgili işler.
4. `docs/planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md`, `docs/planned/PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md`, `docs/planned/PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md` ve depoda mevcut güncel nehir/okyanus araştırma veya plan belgeleri.
5. Bölüm 2'de listelenen kaynak dosyaları, ilgili testler, çağıran kodlar ve editör/CLI/asset sözleşmeleri.

Dosya adlarının ve içeriklerinin zamanla değişebileceğini dikkate al; bulunmayan bir belgeyi uydurma. Güncel commit/dal bilgilerini raporla.

### 17.2. Beklenen plan içeriği

- Mevcut durum matrisi: mevcut / kısmi / eksik; gerçek kod kanıtları ve dosya yolları.
- Kapsam ve kapsam dışı maddeler; mevcut su ve foliage işleri ile sınırların korunması.
- Teknik yaklaşım: heightfield deformasyonu + jeolojik yüzey + yapısal mesh; mevcut kodun yeniden kullanımına ilişkin kararlar.
- Veri modeli, şema sürümü, seed/recipe, migration, kayıt ve üretim çıktıları.
- World Builder build sırası ve protection/mask sözleşmeleri; road, settlement, water, collider ve foliage bağımlılıkları.
- Terrain Character ve Geology Profile için ilk preset'ler; macro/meso/micro feature aileleri ve çözünürlük sınırları.
- Erozyon, analiz haritaları, paint ve Geological Mesh sisteminin gerçek uygulanabilirliği; gerekli spike'lar.
- Yapısal mesh LOD, collider, surface query, streaming ve kaynak bütçeleri.
- Uygun editör kontrolleri, preview ve debug görünümleri.
- Bağımlılığa göre sıralanmış küçük iş paketleri; her paket için dosya/sistem etkisi, yapılacaklar, teslimat, test ve kabul kriteri.
- MVP referans sahnesi, regression ve performans test planı; mevcut ölçümler veya ilk ölçüm görevleri.
- Riskler, teknik belirsizlikler, ertelenen özellikler ve kullanıcı onayı gerektiren kararlar.
- Mevcut Forge proje fazlarıyla önerilen eşleştirme; aktif işlerle çakışma ve devir notu.

Mevcut işlevleri yeniden yazmayı önermeden önce neden yetersiz olduğunu kod kanıtıyla göster. Uygulanabilir olmayan bir özellik için alternatif ve ön koşullar sun. Kesin performans rakamlarını ölçmeden verme. Gereksiz mimari genişleme veya tüm dünyayı voxel terrain'e dönüştürme yoluna gitme.

Çıktı önerisi: `docs/planned/TGE_TERRAIN_AND_GEOLOGICAL_ENRICHMENT_PLAN.md` (dosya adı mevcut proje standardına göre değişebilir). Bu bir önerilen plan dosyası yoludur; bu araştırma belgesi depoya eklenmemiştir.

## 18. Sonuç ve karar özeti

Terrain & Geological Enrichment, World Builder altında Landscape'in doğal coğrafi yapısını zenginleştiren, Procedural Vegetation ve Environment Props'tan bağımsız ancak onların kullanacağı fiziksel zemini sağlayan bir çalışma olmalıdır.

Mevcut Forge heightfield altyapısı korunmalı; çok ölçekli kontrollü deformasyon, jeolojik profiller, erozyon, yüzey analizleri ve büyük yapısal mesh'lerle tamamlanmalıdır. Kayalık sahil gibi karmaşık yapılarda terrain + paint + mesh birlikte kullanılmalıdır. Her özellik için en uygun temsil biçimi seçilmeli, shader ile görünen ayrıntı fiziksel arazi olarak sunulmamalıdır.

Bu araştırmada TGE adı, profiller, ölçek aralıkları, MVP ve iş paketleri öneri olarak belirlenmiştir. Gerçek uygulama planı, güncel depoya ve mevcut fazlara göre doğrulanmalı ve kullanıcı tarafından onaylanmalıdır. Kod değişikliği, runtime görsel test veya performans ölçümü bu araştırma kapsamında yapılmamıştır.
