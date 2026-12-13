# ForgeWebGPU — Procedural Ocean Ecosystem (POE)

**World Builder | Araştırma, görsel tasarım ve uygulama şartnamesi**  
**Sürüm:** 1.0 · 02 Aralık 2026 · Durum: Mimari öneri / kod doğrulaması gerekli

## 01 — Amaç ve değişmez kurallar

Ocean sistemini, mevcut su yüzeyine dokunmadan, kıyı ve deniz tabanı ekosistemleriyle zenginleştirmek. Göl (PLE) ve nehir (PRE) araştırmalarının devamı olarak ortak Procedural Aquatic Ecosystem (PAE) koordinasyon katmanı kullanılmalıdır. Hedef, AAA açık dünya oyunlarına yaklaşan kompozisyon kalitesi ve tarayıcıda sürdürülebilir performanstır; AAA kaliteye ulaşıldığı, ölçüm yapılmadan ileri sürülmemelidir.

**Değişmez kapsam:** Mevcut Ocean shader, materyal, dalga, yansıma, kırılma, su yüzeyi geometrisi ve görsel parametreleri korunur. Mevcut davranış ve kayıt formatları geriye uyumlu kalır. Yeni ekosistem katmanı kapatıldığında eski sahne görünümü ve işleyişi korunmalıdır. Su verisine salt okunur adaptör üzerinden erişilir; erişilemiyorsa yaklaşık ekolojik maske kullanılır veya bağımlı özellik devre dışı kalır. Su görünümünü değiştiren bir çözüm uygulanmaz.

**Claude/Codex için başlangıç:** Önce depo talimatlarını, aktif planları ve PLE/PRE araştırmalarını oku. `Ocean`, `Landscape`, `Procedural Vegetation`, `Environment Props`, World Builder editörü, sahne serileştirme, instance/LOD/chunk yaşam döngüsü ve test altyapısının gerçek kod yollarını tespit et. Bu dokümandaki adları mevcut API veya dosya adı sanma. Var olan üreticileri yeniden kullan; eşdeğer altyapıyı ikinci kez yazma. Mevcut kod yeterliyse genişlet, yetersizse gerekçeli ve küçük bir refactor öner. İlgisiz kodu değiştirme.

| Ortam | Yerleşim modeli | Baskın ekolojik etken |
|---|---|---|
| Lake / PLE | Alan ve çevre | Derinlik, durgun su, kıyı |
| River / PRE | Koridor ve reach | Yönlü akıntı, eğrilik, tortu |
| Ocean / POE | Kıyı segmenti ve deniz yamaları | Derinlik, dalga, tuzluluk, zemin |

**Doğrulama sınırı:** Güncel depo kaynak kodu bu araştırma kapsamında incelenmemiştir. Sonsuz düzlem, su altı görünürlüğü, gerçek dalga verisi, taban geometrisi ve mevcut PAE bileşenleri uygulama öncesinde doğrulanacaktır. Tüm örnek değerler, tür ağırlıkları ve isimler tasarım önerisidir.

## 02 — Habitat bölgeleri ve kıyı morfolojisi

Kıyı yalnızca bir su-kara çizgisi değildir. Habitatlar mevcut arazinin yapısına göre seçilir; her bölgede aynı katmanların bulunması zorunlu değildir. Falez örneğinde kumul olmayabilir. Statik gelgit maskesi gerçek zamanlı gelgit simülasyonu anlamına gelmez.

| Bölge | Üretilecek içerik / kural |
|---|---|
| Coastal Hinterland | Tuz serpintisine dayanıklı ağaç, çalı ve yer örtücüler |
| Dune Zone | Kumul otu, kum zambağı ve öncü bitkiler; kuru kum |
| Beach Zone | Kum, çakıl, kabuk, sahile vurmuş organik kalıntı |
| Splash Zone | Islak/kuru kaya geçişi, dayanıklı yüzey örtüsü |
| Intertidal Zone | Alg, midye ve kabuklu kolonileri; gelgit maruziyeti |
| Shallow Subtidal | Deniz çayırları, makroalg, taş ve kum açıklıkları |
| Reef Zone | Kayalık resif ve uygun bölgelerde sabit deniz organizmaları |
| Offshore Zone | Açık deniz; varsayılan olarak seyrek veya sıfır ekosistem geometrisi |

Kıyı tipleri: Sandy Beach (kumlu), Rocky Shore (kayalık), Pebble Beach (çakıllı), Cliff Coast (falez), Salt Marsh (tuzlu bataklık), Mudflat (çamur düzlüğü), Coastal Lagoon (korunaklı lagün), Mangrove Coast (tropikal korunaklı kıyı). Kıyı tipini eğim, zemin, derinlik ve maruziyet verilerinden öner; manuel override destekle. Büyük falez, deniz mağarası, kaya kemeri ve yeni havuz geometrileri ilk kapsamda değildir.

## 03 — Kıyı bitkileri ve prosedürel ağaçlar

| Bitki ailesi / örnek | Görsel karakter ve kullanım |
|---|---|
| Ammophila arenaria / kumul otu | Uzun yeşil-sarı ince yapraklar; kuru kumul kümeleri |
| Pancratium maritimum / kum zambağı | Beyaz çiçekler; uygun Akdeniz tipi kumlu sahil |
| Eryngium maritimum | Mavimsi dikenli yaprak ve çiçek; kumul |
| Cakile maritima | Etli yapraklı alçak öncü bitki; sahil üstü |
| Salicornia / deniz börülcesi | Yeşil-kızıl etli gövdeler; tuzlu bataklık |
| Limonium / deniz lavantası | Mor/pembe çiçek kümeleri; tuzlu kıyı |
| Crithmum maritimum / kaya koruğu | Etli yapraklar; kaya çatlakları |
| Tuzcul bataklık otları | Yoğun çayır kümeleri; uygun korunaklı gelgit alanı |
| Pinus, Tamarix, Juniperus | Kıyı çamları, ılgın ve ardıç; uygun iklim |
| Palmiyeler ve mangrovlar | Yalnız uygun tropikal profiller; mangrovlarda açık destek kökleri |

Tree Generator için önerilen parametreler: Wind Bias, Crown Asymmetry, Trunk Lean, Salt Exposure, Root Exposure, Aerial Roots, Ground Hugging. Bunlar tür ve yaş varyantlarıyla birleştirilmeli. Yüksek, orta ve alçak bitki katmanları birlikte üretilmeli; suya kadar homojen çimen kaplaması yapılmamalı.

## 04 — Deniz çayırları, makroalgler ve yüzey toplulukları

Deniz çayırları çiçekli bitkilerdir; makroalgler farklı bir biyolojik gruptur. Nilüfer, su mercimeği ve tatlı su bitkileri Ocean profillerinde varsayılan olarak bulunmamalıdır. Türlerin coğrafi uygunluğu, ışık, derinlik ve tuzluluk birlikte değerlendirilmelidir.

| Tür / aile | Model ve habitat |
|---|---|
| Posidonia oceanica | Uzun şerit yaprak, yoğun Akdeniz çayırı |
| Zostera marina | İnce şerit yaprak, ılıman korunaklı deniz |
| Cymodocea nodosa | Orta boy yaprak, kumlu uygun deniz tabanı |
| Halophila | Oval küçük yaprak, uygun sıcak deniz |
| Macrocystis / Giant Kelp | Uzun gövde, yüzeye uzanan yapraklar; uygun serin, ışıklı sular |
| Laminaria | Uzun dalgalı kahverengi alg yüzeyleri |
| Ulva | İnce, geniş, yeşil levha biçimli alg |
| Fucus | Dallanan ve kesecikli alg; kayalık gelgit alanları |
| Cystoseira grubu | Çalı benzeri Akdeniz kayalık habitatları |
| Kırmızı algler | İnce, dallanan veya örtü oluşturan varyantlar |
| Halimeda | Segmentli kalkerli alg; uygun sıcak deniz |
| Caulerpa | Alçak yayılan alg; bölgeye uygun tür |
| Pelajik Sargassum | Yüzen kahverengi kümeler; isteğe bağlı bölgesel katman |

Yüzen Sargassum için yüzey yüksekliği erişilebilir değilse yüzeyde hizalanması garanti edilemez; bu katman varsayılan kapalı kalmalıdır. Kelp ve mercanlar her profile eklenmez. Deniz çayırları için yaprak sayısı, genişlik, uzunluk, kıvrım, köklenme yoğunluğu, yaş/kuruma ve hareket tepkisi çeşitlendirilir.

## 05 — Ortak üretici aileleri ve doğal nesneler

| Üretici ailesi | Kullanım |
|---|---|
| Ribbon Plant | Deniz çayırı, Vallisneria benzeri tatlı su bitkileri |
| Kelp / Stem | Uzun makroalgler, gövde ve yaprak deformasyonu |
| Sheet Algae | Ulva benzeri levha yüzeyler |
| Branching Algae | Fucus, Cystoseira, kırmızı algler |
| Floating Cluster | Yüzen yosun kümeleri; su yüzeyine bağlı |
| Encrusting Cover | Kaya yüzeyine tutunan alg örtüsü |
| Coastal Grass | Kumul ve tuzcul otlar; mevcut çimen üreticisini genişlet |
| Coastal Tree Presets | Kıyı ağaçları, mangrov, palmiye |

Environment Props: Büyük kıyı kayaları, çakıl, kıyı kaya platformları, deniz tabanı kaya kümeleri, modüler deniz kaya sütunları, sürüklenmiş ağaç gövdeleri, küçük dallar, kabuklar ve kabuk kırıkları, kurumuş deniz yosunları, Posidonia lif topları ve organik birikim çizgileri. Kayalarla ilişkili küçük taş, alg örtüsü ve kabuk kolonileri oluşturulabilir. Mesh yüzeyine tutunma için yüzey normali ve uygun habitat koşullarını kullan. Falez ve büyük topoğrafik oluşumları mevcut arazi geometrisi izin verdiği ölçüde temsil et.

**Marine Benthic Organisms — ileri paket:** Mercanlar, süngerler, deniz şakayıkları, midye ve kayaya tutunan kabuklular bitki değildir. Sabit veya hafif animasyonlu çevre nesneleri olarak Environment Props altında konumlandırılabilir. Branching Colony, Massive Colony, Plate Colony, Fan, Sponge ve Attached Colony üreticileri önerilir. İklim ve zemin filtreleri zorunludur; hayvan AI'sı bu kapsama girmez.

## 06 — Landscape, kıyı materyalleri ve kompozisyon

Kıyı materyal maskeleri mevcut Landscape sisteminden yönetilmelidir; su shader'ına müdahale edilmez. Islaklık/roughness desteği varsa kıyı zemini üzerinde kullan. Kuru kum, ıslak kum, rüzgâr izli kum, dip kumu, çakıl, aşınmış kaya, alg kaplı kaya, kıyı çamuru, mercan tortusu (uygun profilde) önerilen yüzeylerdir.

Kumlu sahil: kıyı bitkileri → kumul → kuru kum → kesintili organik birikim şeridi → ıslak kum → deniz. Geçişler düşük frekanslı gürültü ve yerel topoğrafya ile yumuşatılmalı. Kumda rastgele ve her yerde yoğun çimen üretimi yapılmamalı. Kayalık kıyıda kaya çatlakları ve yüzey eğimi kullanılarak bitki/alg dağılımı oluşturulmalı. Gerçek gelgit havuzları, mevcut sistem yerel su hacimlerini desteklemiyorsa ileri aşamaya bırakılmalı.

Kompozisyon kuralı: önce büyük kaya ve habitat ankrajları, sonra orta ölçekli bitki toplulukları, en son küçük detaylar. Doğal açıklıklar korunmalı. Kıyı yolları, iskeleler, limanlar, kullanıcı tarafından yerleştirilen nesneler ve geçiş alanları ortak exclusion maskesi ile korunmalı.

## 07 — Marine Habitat Analysis ve dağılım

| Veri / maske | Anlamı |
|---|---|
| Shore Distance / Coastal Elevation | İşaretli kıyı uzaklığı, referans deniz seviyesine göre yükseklik |
| Bathymetry / Water Depth | Gerçek taban yüzeyi ve su yüzeyi farkı |
| Terrain Slope / Substrate | Eğim ve kum, kaya, çamur, çakıl zemini |
| Wave Exposure / Shelter | Dalgaya açıklık ve korunaklı bölgeler |
| Current Direction / Speed | Mevcut veya profil tabanlı akıntı |
| Salinity / Temperature | Türlerin tuzluluk ve sıcaklık uygunluğu |
| Light Availability | Derinlik ve su berraklığına göre tahmini ışık |
| Tidal Exposure / Salt Spray | Açıkta kalma ve tuz serpintisi; statik profil olabilir |
| Wind Exposure / Moisture | Kıyı bitkisi ve materyal uygunluğu |
| Sediment / Wrack Deposition | Tortu ve organik kalıntı birikimi |
| Exclusion Mask | Korunan veya üretim dışı alanlar |

Dağılım skoru: `P = B × D × S × W × L × T × C × M`. B: profil yoğunluğu; D: derinlik; S: zemin; W: dalga; L: ışık; T: sıcaklık/tuzluluk; C: kümelenme; M: bölge ve engel maskeleri. Her ağırlık 0–1 aralığında; habitat uyumsuzluğu ve exclusion kesin ret sebebidir. Skor, aday yoğunluğu ve deterministik örnekleme ile birlikte kullanılır; tek başına fiziksel model değildir.

| İçerik | Sahil | Kayalık kıyı | Sığ kum | Sığ kaya | Açık su |
|---|---|---|---|---|---|
| Kumul otu | Yüksek | Az | — | — | — |
| Deniz çayırı | — | — | Yüksek | Az | — |
| Kelp | — | Az | — | Yüksek | — |
| Fucus / Ulva | — | Yüksek | Az | Orta–yüksek | — |
| Mercan | — | — | — | Yüksek* | — |
| Kabuklar / taş | Yüksek | Yüksek | Orta | Orta | — |
| Yüzen alg | — | Az | Az | Az | Orta* |

\* Yalnız uygun tür, derinlik ve bölgesel profil; değerler sanat yönetimi için örnektir. Bilinmeyen fiziksel veri sıfır sayılmaz; güvenli profil varsayımı, güven düzeyi veya özellik kapatma davranışı seçilir.

Önerilen sıra: habitat örnekleri → uygunluk maskesi → yama/ankraj üretimi → tür filtresi → deterministik aday noktalar → minimum aralık ve çakışma → instance batch → LOD. Sınırda bitişik chunk'lar aynı global örnekleme anahtarını kullanmalı; çift üretim ve dikiş izi önlenmeli.

## 08 — Coastal Segment, Marine Patch ve hareket

**Coastal Segment:** Kıyı boyunca yerel profilleri, habitat geçişlerini, kullanıcı maskelerini ve yeniden üretim kapsamını yönetir. **Marine Patch:** Deniz tabanındaki çayır, kaya, resif ve kum alanlarını 2B dünya koordinatında yönetir. Ekolojik bölge ile render chunk farklı kavramlardır. Bir yama birden çok chunk'ı kapsayabilir. Segment sınırları yumuşak geçişlerle birleştirilir.

Sonsuz/kamera merkezli Ocean varsa, ekosistem koordinatları kamera veya su düzlemi origin'ine bağlanmaz. Dünya koordinatı ve deterministik seed üzerinden sabit kalır; floating-origin kullanılıyorsa uygun dönüşüm yapılır. Sahne yeniden yükleme, kamera ayrılma/dönme ve yerel yeniden üretim aynı instance kimliklerini mümkün olduğunca korumalıdır.

Animasyon: su altı bitkilerinde dalga kaynaklı salınım + yönlü akıntı; kıyı bitkilerinde rüzgâr; derinlikle azalan dalga etkisi için profil tabanlı ağırlık. Root/holdfast sabit, serbest uçlar esnek. `stiffness`, `maxBend`, `flowResponse`, `waveResponse`, `motionPhase`, `rootAnchor` gibi parametreler önerilir. GPU vertex deformasyonu ve instance özellikleri tercih edilir. Sargassum gerçek yüzey yüksekliği ile hizalanabiliyorsa etkinleştirilir. Su verisi yoksa yaklaşık hareket yalnız bitki materyallerinde uygulanır; yeni su shader'ı yapılmaz.

## 09 — Ekosistem profilleri

| Profil | İçerik ve seçim kuralı |
|---|---|
| Mediterranean Coast | Kıyı çamı, ardıç, kaya, kum zambağı, Posidonia, Cystoseira; ilk paket |
| Temperate Rocky Coast | Kayalar, Fucus, Ulva, midye ve uygun ılıman algler; ilk paket |
| Sandy Dune Coast | Kumul otu, kabuk, kuru dallar, kum geçişleri; ilk paket |
| Cold Water Kelp Coast | Kayalık taban, kelp ormanları, makroalg |
| Tropical Reef Coast | Palmiye, sıcak deniz çayırı, mercan ve beyaz kum |
| Mangrove Coast | Tropikal korunaklı çamurlu kıyı, destek/hava kökleri |
| Salt Marsh & Estuary | Tuzcul ot, Salicornia, çamur, değişken tuzluluk |
| Subpolar Coast | Seyrek alçak bitki, büyük kayalar, uygun soğuk su algleri |

Profil, tür beyaz listesi + habitat kısıtları + yoğunluk + varyant ağırlığı + hareket/LOD varsayımları içerir. Profil ismi tek başına gerçek iklim veya biyocoğrafya doğrulaması değildir. Mediterranean, Rocky ve Sandy profilleri ilk uygulama için önerilir; hepsi aynı ekosistem motorunu kullanır.

## 10 — World Builder editör şartnamesi

Ocean Properties > Ecosystem altında aç/kapa, Profile, Seed, kıyı etki genişliği (m), maksimum üretim derinliği (m), ekolojik dalga etkisi ve kalite profili bulunmalı. Aşağıdaki örnek Mediterranean preset değerleri 0–100 göreli yoğunluk kontrolüdür, fiziksel yoğunluk değildir; metre ve nesne/m² dönüşümü üretici bazında kalibre edilir.

| Katman | Örnek yoğunluk | Varsayılan |
|---|---:|---|
| Kıyı otları ve çiçekler | 70 | Açık |
| Kıyı ağaçları ve çalılar | 55 | Açık |
| Kaya ve taşlar | 85 | Açık |
| Kabuk ve organik kalıntılar | 45 | Açık |
| Deniz çayırları | 90 | Görünürlük şartlı |
| Makroalgler | 70 | Görünürlük şartlı |
| Kelp / yüzen alg / mercan | 0 | Kapalı (uygun profilde açılır) |

İleri araçlar: Coastal Segment Editor, Marine Habitat Paint, Seagrass Paint, Reef Paint, Rock Paint, Wrack Density, Exclusion Brush, Depth/Exposure Preview, Regenerate Segment, Lock Instance, Quality Preset. Undo/redo, sahne kaydı, profil ve seed persist, kullanıcı override'larını koruma, yalnız değişen segmenti yeniden üretme. Önizleme ile kalıcı değişiklikler ayrılmalı; slider sürüklenirken debounce veya düşük kaliteli önizleme kullanılmalı. UI mevcut editör kalıplarına uyarlanır.

## 11 — PAE mimarisi ve veri sözleşmesi

Lake, River ve Ocean mevcut su sistemleri olarak kalır. Her biri salt okunur Aquatic Habitat Adapter üzerinden ortak PAE'ye veri sağlar. PAE habitat analizi, profiller, tür kütüphanesi, dağılım, mekânsal üretim ve maskeleri yönetir; gerçek geometrileri Procedural Vegetation ve Environment Props, zemin maskelerini Landscape üretir. Runtime mevcut WebGPU instance, chunk, culling, LOD ve animasyon sistemlerini kullanır.

| Ortak PAE | Nehre özel | Ocean'a özel |
|---|---|---|
| Depth, Shore Distance, Habitat Profile | River Reach | Coastal Segment |
| Species Library, Cluster Distribution | Curvature, Bank Side | Marine Patch |
| Substrate, Exclusion, Seed | Directional Flow | Wave Exposure, Salinity, Tidal Exposure |
| Instancing, LOD, ortak üreticiler | Erosion / Deposition | Wrack, Salt Spray, Marine Organisms |

Örnek sözleşme (gerçek proje tiplerini inceleyerek uyarlanacak):

```typescript
interface AquaticHabitatSample {
  waterBodyId: string;
  waterType: 'lake' | 'river' | 'ocean';
  position: [number, number, number]; // world coordinates, metres
  waterSurfaceHeight: number;
  waterDepth?: number; // non-negative underwater; unknown != 0
  shoreDistance: number; // negative land, positive water
  terrainSlope: number; // degrees
  substrateId?: string;
  habitatProfileId: string;
  flowDirection?: [number, number]; // normalized horizontal vector
  flowSpeed?: number; // m/s, if measured
  moisture?: number; // normalized [0,1]
  erosionPotential?: number;
  depositionPotential?: number;
  reachId?: string;
  bankSide?: 'left' | 'right';
  marine?: {
    salinityPpt?: number;
    temperatureC?: number;
    waveDirection?: [number, number];
    waveExposure?: number;
    waveShelter?: number;
    tidalExposure?: number;
    saltSpray?: number;
    lightAvailability?: number;
    wrackDeposition?: number;
    coastalSegmentId?: string;
    marinePatchId?: string;
  };
  seed: number;
}
```

Normalizasyon, eksen, koordinat, referans seviye ve bilinmeyen veri davranışları adapter testlerinde tanımlanmalı. Kimlik/seed için dünya koordinatına bağlı sürümlü hash önerilir. Gerçek tipler ve mevcut persistence yapısı önceliklidir. Serileştirilen yapı sürümlenmeli; eski sahneler ekosistem yokken hatasız yüklenmeli. Deniz ortamı dışındaki Lake/River davranışı regresyon testleriyle korunmalı.

## 12 — WebGPU performansı ve kabul ölçümleri

| İçerik | Yakın | Orta | Uzak |
|---|---|---|---|
| Kıyı bitkisi | Detaylı instance | Basit mesh | Birleşik örtü |
| Deniz çayırı | Animasyonlu yaprak | Küme temsilcisi | Materyal veya kaldırma |
| Kelp | Tam gövde | Basit hareket | Silüet |
| Kaya | Detaylı mesh | LOD mesh | Düşük poligon |
| Kabuk / çakıl | Instance | Birleşik küme | Materyal detayı |
| Makroalg | Mesh + materyal | Materyal ağırlıklı | Zemin rengi |
| Mercan | Detaylı koloni | Basit koloni | Birleşik resif |

Sonsuz deniz = sonsuz ekosistem değildir. Üretimi yalnız gerekli kıyı ve taban tile'larında gerçekleştir. GPU instancing, geometri/material cache, frustum culling, mesafe LOD, instance bütçesi, yükleme/boşaltma ve dispose zorunludur. Üretim işleri zaman dilimlerine bölünmeli; iptal edilebilir görev ve stale-result kontrolü kullanılmalı. Görünmeyen su altı bölgelerinde içerik kapatılmalı; su altı kamera desteği varsa ayrı kalite bütçesi değerlendirilmeli.

**Ölçüm protokolü:** Mevcut Ocean ile ekosistem kapalı/açık aynı kamera, seed, çözünürlük, kalite, cihaz ve sahne üzerinde kıyaslanır. CPU/GPU frame time (mevcut ölçüm desteği varsa), p50/p95 frame time, draw call, instance, triangle, bellek, üretim süresi ve yeniden üretim gecikmesi kaydedilir. Düşük/orta/yüksek kalite hedefleri ölçülen baseline'a göre kararlaştırılır; donanım bilinmeden sabit FPS garantisi verilmez. En az bir yoğun kıyı sahnesi ve kamera gezinme senaryosu test edilmeli; tekrar üretimden sonra bellek/instance sayısında sürekli büyüme olmamalı.

## 13 — Aşamalı uygulama planı (POE-01–18)

[Kumlu kıyı deneyi](../research/worldbuilder-naturalness/BEACH_1203.md) POE-04’ün küçük taş kısmını, POE-05’in statik yüzeyini ve POE-06’nın kıyı birikimlerini 5.1’de ele alır. 5.2 aynı arazi ve nem bilgisini POE-03’ün kumul örtüsü için kullanır. Coast E’de büyük kaya yok. Island L’nin kayalık burnu korunur. Onaylanan birleşim World Builder’da yeni kıyı ve ada dünyalarının varsayılanıdır. Bu maddelerin diğer habitat, davranış ve performans ölçütleri açık.

| Kod | İş | Paket / öncelik |
|---|---|---|
| POE-01 | Kıyı, derinlik ve taban analizi | 1 / Çok yüksek |
| POE-02 | Coastal Segment ve seed | 1 / Çok yüksek |
| POE-03 | Kıyı bitkileri ve mevcut üreticiler | 1 / Çok yüksek |
| POE-04 | Kaya ve taş dağılımı | 1 / Çok yüksek |
| POE-05 | Landscape kıyı geçişleri | 1 / Çok yüksek |
| POE-06 | Kabuk, dal ve wrack kümeleri | 1 / Yüksek |
| POE-07 | Marine Patch | 2 / Yüksek |
| POE-08 | Deniz çayırı üreticileri | 2 / Yüksek |
| POE-09 | Makroalg üreticileri | 2 / Yüksek |
| POE-10 | Dalga/akıntı duyarlı animasyon | 2 / Yüksek |
| POE-11 | Ekosistem profilleri | 1–2 / Yüksek |
| POE-12 | Ecosystem Editor, kayıt ve override | 1–2 / Yüksek |
| POE-13 | Instancing, chunk, LOD ve ölçüm | 1–2 / Çok yüksek |
| POE-14 | Kelp ormanları | 3 / Orta |
| POE-15 | Yüzen yosunlar | 3 / Orta, yüzey verisine bağlı |
| POE-16 | Mercan ve sabit organizmalar | 3 / İleri |
| POE-17 | Mangrov ekosistemi | 3 / İleri |
| POE-18 | Gelgit havuzu / gelişmiş morfoloji | 4 / İleri |

**Paket 0 (zorunlu keşif):** Kod ve doküman envanteri, bağımlılıklar, salt okunur adapter kabiliyetleri, baseline, mevcut üreticiler. Ortak PAE var mı, PLE/PRE ile çakışma var mı? Uygulanabilirlik raporunu ve gerçek dosya yollarını kaydet.

**Paket 1 (ilk teslim):** Kıyıdan başla. Üç profil, doğal kaya/bitki kümeleri, exclusion, Landscape maskeleri, temel editör ve performans altyapısı. Su altı görünürlüğü olmasa bile görsel iyileşme elde edilmeli.

**Paket 2:** Taban verisi ve görünürlük doğrulandıktan sonra deniz çayırları, makroalgler, marine patch, animasyon, üretim bütçeleri. **Paket 3:** Kelp, Sargassum, mercanlar, mangrov; biyocoğrafya ve su verisi kapıları ile. **Paket 4:** Yeni geometri gerektiren kıyı özellikleri ayrı değişiklik kapsamı olarak değerlendirilecek. Her paket kendi kabul testlerini geçmeden sonraki pakete genişleme yapılmamalı.

## 14 — Kabul kriterleri ve ajan uygulama talimatı

- [ ] Ekosistem kapalıyken mevcut Ocean görüntüsü ve su parametreleri değişmedi; aynı sahne/kamera ile görsel regresyon kontrolü yapıldı.
- [ ] Mevcut sahneler yükleniyor; Lake ve River davranışı korunuyor.
- [ ] Kumlu, kayalık ve Akdeniz kıyısı profilleri birbirinden ayırt ediliyor; kümeler ve doğal boşluklar var.
- [ ] Kıyı bitkileri denizde, tatlı su bitkileri tuzlu habitatta, deniz çayırları karada üretilmiyor.
- [ ] Deniz tabanı ve yüzey verisi eksik olduğunda güvenli fallback var; sahne hata vermiyor.
- [ ] Exclusion alanları, iskele/yol ve kullanıcı nesneleri korunuyor.
- [ ] Aynı seed + profil + arazi aynı yerleşimi üretiyor; kamera hareketinde dünya koordinatları kaymıyor.
- [ ] Chunk sınırlarında kopya instance yok; yerel yeniden üretim diğer bölgeleri değiştirmiyor.
- [ ] Editör ayarları, undo/redo, save/load ve lock/override tutarlı.
- [ ] Yakın/orta/uzak LOD geçişleri kabul edilebilir; bellek ve instance yaşam döngüsü ölçüldü.
- [ ] Mevcut su görünümüyle uyumlu kıyı ve su altı sahne görüntüleri, ölçüm sonuçları ve test çıktıları teslim edildi.

**Claude/Codex'e çalışma talimatı:** Önce Paket 0'ı gerçekleştir ve bulunan gerçek dosyalar, API'ler, riskler, yeniden kullanılacak üreticiler ve test planını raporla. Sonra Paket 1'i mevcut proje planına uygun küçük, doğrulanabilir değişikliklerle uygula. Özellikleri varsayılan olarak geriye uyumlu tut; yeni türleri veri/preset odaklı geliştir. Gerçek bağımlılık eksikse bunu raporla ve güvenli fallback uygula; sahte su derinliği ya da var olmayan API icat etme. Her paket sonunda değişen dosyaları, test komutlarını ve gerçek sonuçlarını, ekran görüntülerini, performans karşılaştırmasını, açık kalan işleri ve riskleri özetle. Tüm paketleri bir defada bitmiş sayma; test edilmemiş özellikleri açıkça belirt.

**Kapsam dışı:** Yeni Ocean renderer/shader, yeni yansıma veya dalga sistemi, fiziksel akışkan/gelgit/erozyon/sediment simülasyonu, su kimyası, gemiler, balık AI ve yeni su altı renderer. Gelecekte Wildlife sistemi PAE habitat verisini tüketebilir. Ortak PAE Architecture & Implementation Plan hazırlanması önerilir; PLE/PRE/POE üç ayrı motor olarak kurulmaz.

## 15 — Referanslar ve görsel kalite hedefleri

Hedef kompozisyonlar: Akdeniz kayalık kıyısı (çam, kaya çatlağı bitkileri, doğal boşluklar), doğal kumul sahili (kumul otu, kabuk, kesintili wrack), deniz çayırı (yoğun şerit yaprak + boş kum), soğuk su kelp ormanı (farklı yükseklikler), tropikal resif (koloni çeşitliliği), mangrov (karmaşık destek kökleri). Bunlar mevcut ForgeWebGPU çıktısı değil, sanat yönetimi hedefleridir. Görsel referanslarda su rengi/renderer değil, habitat kompozisyonu referans alınır.

Önceki araştırmanın kaynakları (uygulama öncesi bağlantı ve tür uygunluğu tekrar kontrol edilmeli):

- [NOAA – Marine Ecosystems](https://sanctuaries.noaa.gov/visit/ecosystems/) — habitatlar.
- [NOAA – Intertidal Zone](https://oceanservice.noaa.gov/facts/intertidal-zone.html) — gelgit bölgeleri.
- [NOAA – Tides](https://www.noaa.gov/education/resource-collections/ocean-coasts/tides) — kıyı ve gelgit.
- [NOAA – Kelp](https://oceanservice.noaa.gov/facts/kelp.html) — makroalg ormanları.
- [NOAA – Coral Reef Ecosystems](https://www.noaa.gov/education/resource-collections/marine-life/coral-reef-ecosystems) — resifler.
- [NOAA – Sargassum](https://oceanexplorer.noaa.gov/ocean-fact/sargassum/) — yüzen makroalgler.
- [Akdeniz Koruma Vakfı – Seagrass](https://akdenizkoruma.org.tr/en/our-work/marine-species/b/seagrass) — Akdeniz çayırları.
- [Mediterranean Fucoid Algae and Seagrasses](https://www.mdpi.com/2077-1312/8/1/19) — makroalg ve deniz çayırları.
- [Marine Wrack – Global Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC9804821/) — kıyı organik kalıntıları.
- [Scottish Seabird Centre – Sand Dunes](https://www.seabird.org/habitats/sand-dunes) — kumul habitatları.
- [UN World Ocean Assessment](https://woa.un.org/third-world-ocean-assessment/changes-second-world-ocean-assessment/habitats/chapter-5-subchapter-5a-intertidal-zone) — gelgit habitatı.

Önceki proje araştırmaları: ForgeWebGPU — Procedural Lake Ecosystem (PLE), Procedural River Ecosystem (PRE). Ana depo: https://github.com/emrtrn/Forge-WebGPU. Bu doküman araştırma ve uygulanabilirlik şartnamesidir; depo üzerinde yapılmış değişiklik veya tamamlanmış özellik raporu değildir.
