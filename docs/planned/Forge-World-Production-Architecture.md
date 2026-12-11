# Forge World Production Architecture

**Proje:** ForgeWebGPU  
**Sürüm:** 1.0 — Mimari vizyon ve tasarım önerisi  
**Tarih:** 11 Aralık 2026  
**Durum:** Öneri / uygulama planı için referans  
**Depo:** https://github.com/emrtrn/Forge-WebGPU

> Procedural-first, AI-assisted World Creation Platform

## 1. Amaç ve vizyon

ForgeWebGPU, mümkün olduğunca az insan müdahalesi ve üretken yapay zekâ kullanımıyla detaylı, tutarlı, performanslı ve yaşayan üç boyutlu dünyalar oluşturabilen bir dünya üretim platformuna dönüşmelidir.

Amaç her varlığı procedural üretmek değildir. Amaç, her içerik için hedef kaliteyi sağlayan en uygun, tekrar kullanılabilir ve ekonomik üretim yöntemini seçmektir. Procedural üretim ana omurga; hazır varlıklar ve AI destekli üretim tamamlayıcı kaynaklardır. Dünya üretimi, varlık üretimi ve çalışma zamanı simülasyonu birbirinden ayrılmalıdır.

Bu belge bir üst seviye mimari referansıdır; mevcut PG fazlarının tamamlandığını veya aşağıdaki bileşenlerin depoda bulunduğunu iddia etmez. Uygulama öncesinde mevcut kod ve `docs/planned` belgeleri incelenerek isimler, bağımlılıklar ve fazlar eşleştirilmelidir.

## 2. Temel ilkeler

- **Procedural-first:** Kurallarla yeterli kalitede üretilebilen içerikler için üretken AI zorunlu olmamalıdır.
- **Reuse-first:** Uygun, doğrulanmış bir varlık mevcutsa yeniden üretim yapılmamalıdır. Procedural tarifler de tekrar kullanılabilir varlıklardır.
- **Quality-driven:** Üretim yönteminin seçimi hedef kalite, işlev, maliyet, performans ve tekrar kullanım potansiyeline bağlıdır.
- **Human-in-the-loop:** İnsan, sanat yönetimi ve istisnai kararları üstlenir; tekrar eden işler otomatikleştirilir.
- **Determinism:** Aynı seed, profil, algoritma sürümü ve sabitlenmiş varlık manifestiyle dünya yeniden kurulabilmelidir. Harici AI çıktılarının birebir yeniden üretilebilirliği varsayılmaz; onaylı çıktılar saklanır.
- **Offline-capable runtime:** Üretilmiş ve paketlenmiş dünya, harici üretken AI servisleri olmadan çalışabilmelidir.
- **Non-destructive iteration:** Bir bölge veya üretim katmanı yeniden oluşturulurken kullanıcı düzenlemeleri, kilitli varlıklar ve ilgisiz katmanlar korunmalıdır.
- **Performance by design:** Kalite yalnızca görsel detay değildir; yükleme, bellek, kare süreleri ve akıcılık da kabul kriteridir.

## 3. Dünya üretiminin dört aşaması

| Aşama | Kapsam | Birincil yaklaşım | Çıktı |
|---|---|---|---|
| I — Nature | Atmosfer, arazi, su, biyom, bitki örtüsü, doğal nesneler | Procedural + kütüphane | Doğal dünya |
| II — Settlement | Yerleşim planı, yollar, yapılar, altyapı, şehir nesneleri | Procedural + modüler + özel varlıklar | İnşa edilmiş çevre |
| III — Life | İnsanlar, hayvanlar, araçlar, rutinler | Kurallı simülasyon + varlıklar | Yaşayan dünya |
| IV — Finalization | Doğrulama, zenginleştirme, optimizasyon, paketleme | Otomatik kontroller + gerektiğinde insan/AI | Kullanıma hazır dünya |

Dördüncü aşama, ilk üç aşamayı tamamlayan önerilen bir kalite kapısıdır. Doğrulama yalnızca en sonda değil, her aşamada çalışmalıdır. Aşamalar mantıksal bağımlılık sırasını gösterir; tüm işlerin katı biçimde ardışık yapılması gerekmez.

```mermaid
flowchart TD
    P[World Style Profile + Seed + Production Policy] --> N[Nature]
    N --> S[Settlement]
    S --> L[Life]
    L --> F[Finalization]
    F --> W[World Package]
    A[Asset Library] <--> N
    A <--> S
    A <--> L
    F -->|Hata veya eksik| R[Hedefli yeniden üretim]
    R --> N
    R --> S
    R --> L
```

## 4. Üretim yöntemleri ve seçim politikası

| Yöntem | Uygun kullanım | Sınırlama |
|---|---|---|
| Procedural | Arazi, dağılım, yol ağı, bitkiler, tekrar eden yapılar | Her benzersiz formu yeterli kalitede veremeyebilir |
| Asset Library / hazır model | Doğrulanmış, tekrar kullanılabilir varlıklar | Lisans, tarz, kalite ve teknik uygunluk |
| Modular assembly | Bina, cephe, çit, yol bileşenleri | Modül seti ve birleşim kuralları gerekir |
| AI + Blender | Kontrollü geometri, mimari ve özel modeller | Üretilen kod ve model doğrulanmalıdır |
| Image-to-3D (ör. Tripo) | Organik ve dekoratif özel nesneler | Topoloji, UV, ölçek ve görünmeyen yüzeyler sorunlu olabilir |
| AI image generation | Konsept, referans, sanat yönetimi | Mekânsal doğruluğun kaynağı değildir |
| Human-assisted | Benzersiz sanat kararları, zor düzeltmeler | Zaman ve uzmanlık maliyeti |

### 4.1. Varlık üretimi ve yerleştirme ayrımı

Bir kaya modeli AI ile üretilmiş olsa bile hangi biyomda, eğimde, yoğunlukta ve ölçekte kullanılacağı procedural kurallarla belirlenir. Bu ayrım binalar, şehir mobilyaları, hayvanlar ve diğer nesneler için de geçerlidir. Her sahne için aynı varlık yeniden üretilmez.

### 4.2. Production Policy

- `procedural-only`: Yalnızca procedural tarifler; karşılanamayan gereksinimler raporlanır.
- `no-generative-ai`: Procedural, modüler ve mevcut onaylı varlıklar; yeni üretken AI çağrısı yoktur.
- `ai-when-needed` (önerilen varsayılan): Kalite açığı başka yöntemlerle kapanmadığında bütçe ve onay kuralları dahilinde AI kullanılır.
- `quality-first`: Daha geniş özel üretim seçenekleri; kalite hedefi ve bütçe yine geçerlidir.

```mermaid
flowchart TD
    A[Varlık ihtiyacı] --> B{Onaylı uygun varlık veya tarif var mı?}
    B -->|Evet| C[Tekrar kullan]
    B -->|Hayır| D{Procedural veya modüler kalite yeterli mi?}
    D -->|Evet| E[Üret ve doğrula]
    D -->|Hayır| F{Yeni AI üretimine izin var mı?}
    F -->|Hayır| G[Hazır varlık / insan / eksik raporu]
    F -->|Evet| H{Kontrollü geometri gerekli mi?}
    H -->|Evet| I[AI + Blender]
    H -->|Hayır| J[Image-to-3D veya özel üretim]
    I --> K[Asset validation]
    J --> K
    E --> K
    K -->|Başarılı| L[Kütüphaneye al ve yerleştir]
    K -->|Başarısız| M[Düzelt veya alternatif seç]
```

Karar motoru kalite, lisans ve işlev gereksinimlerini önce zorunlu filtre olarak uygular; ardından maliyet, süre, performans ve tekrar kullanım potansiyelini değerlendirir. AI çağrısı başarısız olduğunda sınırsız tekrar yapılmaz.

## 5. Aşama I — Nature

Doğal dünyanın mümkün olduğunca harici AI kullanmadan üretilebilmesi hedeflenir. Mevcut Landscape, Procedural Vegetation, su ekosistemleri ve WES çalışmalarının bu katmanın temelini oluşturması öngörülür.

| Alt sistem | İçerik | Üretim yaklaşımı |
|---|---|---|
| Atmosphere / WES | Gökyüzü, bulutlar, yağış, sis, rüzgâr, gün döngüsü | Procedural ve fiziksel/ampirik kurallar |
| Landscape | Makro ve mikro arazi şekilleri, erozyon, vadiler, kıyılar | Heightfield, maskeler, deformasyon; gerektiğinde mesh |
| Terrain Surface | Toprak, kum, kaya, çamur, kar, yüzey geçişleri | Kurallı materyal ve boyama |
| Hydrology | Göl, nehir, okyanus, kıyı ve bağlantılar | Procedural su ağı ve yüzeyleri |
| Aquatic Ecosystems | Sazlık, su altı/üstü bitkileri, kıyı nesneleri | Procedural dağılım + varlıklar |
| Vegetation | Ağaç, çalı, çimen, çiçek, eğrelti, yosun, zemin örtüsü | Procedural geometri/dağılım + tür kütüphanesi |
| Geological Features | Kaya yüzeyleri, falez, kayalık kıyı, bloklar, mağara ağzı | Terrain + procedural/özel mesh |
| Natural Props | Kütük, dal, taş, kuru yaprak, doğal kalıntılar | Kütüphane + procedural yerleştirme |
| Natural Paths | Patika, toprak yol, doğal geçiş | Procedural güzergâh ve yüzey |

### 5.1. Üretim zinciri

1. Seed, coğrafya, iklim, biyom ve ölçek seçimi.
2. Makro arazi, hidrografya ve jeolojik şekillerin oluşturulması.
3. Eğim, yükseklik, nem, su mesafesi, zemin ve biyom maskelerinin hesaplanması.
4. Arazi materyallerinin ve kıyı geçişlerinin uygulanması.
5. Yerleşim rezervasyonları ve doğal geçiş koridorlarının belirlenmesi.
6. Bitki örtüsü, doğal props ve su ekosistemlerinin bölgesel dağıtımı.
7. Çakışma, su sınırı, erişilebilirlik ve performans doğrulaması.

Yerleşim planı sonradan değiştiğinde yalnızca etkilenen doğal alanlar yeniden üretilir. Yollar ve yapı temelleri bitki örtüsü ile çakışmamalıdır. Heightfield ile ifade edilemeyen çıkıntılar ve bazı jeolojik oluşumlar mesh tabanlı çözülmelidir.

## 6. Aşama II — Settlement

World Builder mekânsal ve işlevsel gerçekliğin sahibi olmalıdır. AI görsel üreticisi şehir planlamasının yerine geçmemeli, sanat yönetimini desteklemelidir.

### 6.1. Yerleşim kapsamı

- Yerleşim hiyerarşisi: mezra, köy, kasaba, şehir, çoklu yerleşimler.
- Ana yollar, yerel yollar, patikalar, kaldırımlar, kavşaklar, köprüler ve geçişler.
- Parseller, yapı adaları, kullanım bölgeleri, meydanlar, parklar, kamusal alanlar.
- Binalar, cepheler, çatı sistemleri, girişler, gerekli iç mekânlar.
- Şehir mobilyaları, aydınlatma, tabelalar, çitler, pazar elemanları, altyapı temsilleri.
- Tarihsel dönem ve coğrafyaya bağlı ulaşım ve mimari kurallar.

Yol grafı, bina ayak izleri, yükseklik sınırları, parsel kimlikleri ve erişim noktaları konsept üretiminden önce tanımlanmalıdır. Uygun olmayan eğim, su geçişi ve taşkın riski gibi kurallar yerleşim üretimini yönlendirmelidir.

### 6.2. Bina sınıfları

| Sınıf | İşlev | Tercih edilen yöntem |
|---|---|---|
| Background | Düşük önem taşıyan dolgu yapılar | Procedural |
| Standard | Sıradan konut ve ticari yapı | Procedural / modüler |
| Detailed | Yakın incelemeye açık yapılar | Modüler / AI + Blender |
| Hero | Şehrin kimliğini oluşturan özel yapılar | Özel üretim / AI + Blender / insan |

`Interactive` ayrı bir işlevsel özellik olarak tutulmalıdır: herhangi bir sınıftaki yapı erişilebilir iç mekân, kapı veya oyun etkileşimi gerektirebilir. Bina önem sınıfı LOD seviyesi değildir; her sınıf kendi mesafe temsillerine sahip olabilir.

### 6.3. Concept-to-World Pipeline

1. **Blockout:** Doğal dünya, yol grafı, parseller ve bina yer tutucuları oluşturulur.
2. **Reference Capture:** Seçilmiş kamera açılarından RGB, depth, object ID, gerekirse normal pass ve kamera dönüşümleri dışa aktarılır.
3. **AI Concept Design:** Kullanıcı stili ve sabit mekânsal kısıtlar üzerinden konsept alternatifleri üretilir.
4. **Approval A:** Kullanıcı görsel kimliği, mimariyi ve hedef konsepti onaylar. Onaylı referanslar sürümlenir.
5. **Asset Breakdown:** AI veya insan, konseptteki varlıkları tek tek belirler; referans kırpımları, tahmini ölçüler, kullanım ve kalite gereksinimleri ile liste oluşturur.
6. **Asset Matching:** Mevcut kütüphane ve procedural tarifler aranır; eksik varlıklar ve üretim yöntemleri belirlenir.
7. **Approval B:** Kullanıcı üretim listesini, özel varlıkları ve tahmini AI bütçesini onaylar.
8. **Asset Production:** Yöntem yönlendiricisi işleri procedural, modüler, Blender, Image-to-3D veya insan üretimine gönderir.
9. **Asset Validation:** Teknik uygunluk kontrol edilir; başarısız çıktılar karantinaya alınır veya düzeltilir.
10. **World Assembly:** Onaylı varlıklar parsel, yol ve yerleştirme kuralları ile sahneye eklenir.
11. **Review:** Aynı kamera açılarından yeniden render alınır; hedef konseptle görsel ve mekânsal karşılaştırma yapılır.

AI kullanılmayan modda konsept üretim ve AI analiz adımları atlanır; profil, procedural kurallar ve kütüphane ile üretim devam eder.

```mermaid
flowchart TD
    A[World Builder Blockout] --> B[Reference Capture]
    B --> C[AI Concept Design]
    C --> D{Sanat yönetimi onayı}
    D -->|Revizyon| C
    D -->|Onay| E[Asset Breakdown + Library Matching]
    E --> F{Üretim listesi onayı}
    F -->|Revizyon| E
    F -->|Onay| G[Asset Factory]
    G --> H[Asset Validation]
    H -->|Başarısız| G
    H -->|Başarılı| I[Asset Library]
    I --> J[World Assembly]
    J --> K[Render Comparison + Review]
```

### 6.4. Çoklu kamera tutarlılığı

Farklı AI görselleri aynı binayı farklı gösterebilir. Tek bir onaylı dünya profili, sabit parsel ve nesne kimlikleri, ana referans görünümü, kamera parametreleri ve gerekirse ortografik varlık referansları kullanılmalıdır. AI'ın önerdiği yeni bir yapı otomatik olarak mevcut yolun veya parselin üzerine yazılmamalıdır; mekânsal değişiklik ayrı bir plan revizyonudur.

Depth/normal/ID koşullandırması her sağlayıcı tarafından desteklenmeyebilir. Desteklenen yöntemler adapter yetenekleriyle belirlenmeli, desteklenmeyen durumlarda görsel ve metinsel referanslarla sınırlı kalınmalıdır. Tek görselden görünmeyen geometri veya kesin ölçü çıkarılabileceği varsayılmamalıdır.

## 7. Aşama III — Life

Yaşam katmanı dünyayı yalnızca görünür değil, davranışsal olarak da yaşayan hale getirir. Buradaki oyun AI sistemleri ile üretken AI farklı kavramlardır. Behavior Tree, Utility AI, durum makineleri, navigation ve steering gibi yöntemler harici LLM gerektirmez.

| Sistem | İçerik | Yöntem |
|---|---|---|
| Animal System | Türler, habitat, sürü, beslenme, kaçınma, günlük aktivite | Kurallı davranış + rig/animasyon kütüphanesi |
| Human System | Nüfus, meslek, günlük rutin, yaya akışı, etkileşim | Schedule, navigation, utility/behavior AI |
| Vehicle System | Araç türleri, şeritler, trafik, kavşak, park, toplu taşıma | Yol grafı, trafik simülasyonu, kurallı ajanlar |
| Population Generator | Yerleşim nüfusu, demografi, habitat kapasitesi | Seed tabanlı dağılım ve profil |
| Character/Vehicle Assets | Model, rig, materyal, animasyon, collision | Öncelikle kütüphane; gerektiğinde özel üretim |

### 7.1. Üretim ve çalışma zamanı

World Builder; habitatları, spawn bölgelerini, yaya ve araç ağlarını, iş/ev konumlarını, rutin şablonlarını ve nüfus dağılımını üretir. Life Simulator bu verileri çalışma zamanında yürütür. Ajan simülasyonu görünürlük ve mesafeye göre bütçelenir; uzaktaki ajanlar daha seyrek veya toplulaştırılmış güncellemelerle temsil edilebilir.

Özel karakter veya araç tasarımı gerektiğinde Concept-to-World zincirinin varlık üretim bölümü tekrar kullanılabilir. Image-to-3D çıktısı otomatik olarak animasyona hazır kabul edilmemelidir; rig, skinning ve animasyon uyumluluğu doğrulanmalıdır.

Üretken AI diyalog veya özel anlatı gibi isteğe bağlı özelliklerde kullanılabilir; temel yaşam simülasyonunun bağımlılığı olmamalıdır.

## 8. Aşama IV — World Finalization

| Kontrol | Beklenen sonuç |
|---|---|
| Placement Validation | Havada kalan, iç içe geçen, suya/duvara hatalı yerleşen nesneler tespit edilir |
| Visual Validation | Tarz uyuşmazlığı, tekrar, boşluk, materyal ve ölçek hataları raporlanır |
| Navigation Validation | Gerekli rota, giriş, yaya ve araç bağlantıları erişilebilir olur |
| Asset Validation | Eksik texture, bozuk geometri, rig, pivot, lisans veya LOD sorunları tespit edilir |
| World Enrichment | Düşük detaylı alanlar hedefli kurallarla zenginleştirilir |
| Performance | Instancing, culling, LOD, impostor, streaming ve kaynak bütçeleri doğrulanır |
| Pipeline Warm-up | İlk görünüm ve ilk LOD geçişi kare süreleri ölçülür; gerekli hazırlıklar bütçeli yapılır |
| Packaging | Manifest, varlık bağımlılıkları, profil, seed ve sürümler sabitlenir |

Otomatik geometri ve veri kontrolleri ile görsel değerlendirme ayrı tutulmalıdır. AI görsel incelemesi opsiyoneldir ve teknik testlerin yerine geçmez.

ForgeWebGPU'da daha önce gözlenen ilk LOD karşılaşmalarındaki takılma, soğuk başlangıç testlerini zorunlu kılmak için önemli bir motivasyondur. Shader/pipeline derleme, GPU yükleme ve diğer olası nedenler profil ölçümleriyle ayrıştırılmalıdır; kesin neden bu belgede varsayılmaz. Tüm dünyayı baştan GPU belleğine yüklemek zorunlu bir çözüm değildir.

## 9. Forge Asset Library

Merkezi varlık kütüphanesi, üretim sisteminin zaman içinde yeni AI üretimine daha az ihtiyaç duymasını sağlar. Kütüphane hem mesh varlıkları hem procedural tarifleri, materyalleri, modülleri ve animasyonları kapsamalıdır.

Varlık yaşam döngüsü: `requested → generated/imported → staged → validated → approved → published → deprecated`.

### 9.1. Önerilen metadata sözleşmesi

| Alan | Anlamı |
|---|---|
| assetId, version, contentHash | Kalıcı kimlik ve sürüm |
| category, tags, semanticRole | Sınıflandırma ve arama |
| style, era, region, biome | Dünya profili uyumu |
| dimensions, units, pivot, orientation | Ölçek ve yerleştirme |
| geometry, materials, textures | Teknik kaynaklar ve maliyet |
| lods, impostors, collision | Çalışma zamanı temsilleri |
| rig, animations, sockets | Hareket ve etkileşim |
| placementRules | Eğim, yüzey, yoğunluk ve bağlantılar |
| provenance, license, rights | Kaynak, kullanım ve dağıtım hakları |
| generator, generatorVersion, seed | Varsa procedural üretim bilgisi |
| validationStatus, qualityTier | Teknik ve görsel onay |

Üretim kaynağı, sağlayıcı ve lisans koşulları kayıt altına alınır. Yalnızca kullanım hakkı doğrulanmış varlıklar yayımlanır. Onaylanmamış AI çıktıları doğrudan çalışma zamanı kütüphanesine girmez.

### 9.2. Tekrar kullanım ve varyasyon

Aynı varlığın renk, malzeme, ölçek, parça ve yaşlanma varyasyonları kontrollü biçimde üretilebilir. Varyasyonlar teknik ve sanatsal sınırlar içinde kalmalıdır. Aynı dosyanın gereksiz kopyalanmasını önlemek için içerik hash'i ve sürümlü referanslar kullanılabilir.

## 10. World Style Profile

World Style Profile tüm üretim katmanlarının ortak sanat ve dünya kuralları sözleşmesidir. Kullanıcı profil seçebilir, değiştirebilir veya yeni bir profil oluşturabilir.

Örnekler: Medieval Europe, Modern Mediterranean, American Frontier, Traditional Japan, Futuristic City, Post-Apocalyptic.

```json
{
  "schemaVersion": 1,
  "profileId": "mediterranean-coastal-town",
  "era": "modern",
  "region": "Mediterranean",
  "climate": "mediterranean",
  "biomes": ["coastal", "shrubland"],
  "architecture": {"styles": ["vernacular-stone"], "materials": ["stone", "plaster", "terracotta"]},
  "settlement": {"type": "town", "density": "medium"},
  "mobility": {"modes": ["pedestrian", "car", "bicycle"]},
  "artDirection": {"style": "realistic"},
  "assetConstraints": {"excludeTags": ["futuristic"]},
  "productionPolicy": "ai-when-needed"
}
```

Bu JSON normatif bir mevcut API değil, önerilen bir sözleşme örneğidir. Fiziksel dünya parametreleri, sanatsal tercihler ve üretim bütçeleri gerektiğinde ayrı yapılandırmalar olarak tutulabilir. İklim ve tarihsel dönem gibi zorunlu kısıtlar ile esnek estetik tercihler ayrılmalıdır.

## 11. World Production Orchestrator

Orchestrator dünya üretiminin kontrol katmanıdır. Geometri veya simülasyon kodunu kendi içinde tekrar yazmaz; uzman sistemlerin işlerini planlar ve koordine eder.

Sorumlulukları: ihtiyaç çıkarımı, bağımlılık grafı, yöntem seçimi, kütüphane araması, iş kuyruğu, onaylar, bütçe, hata kurtarma, çıktı doğrulama ve manifest üretimi.

Önerilen iş durumları: `planned`, `ready`, `running`, `awaiting_approval`, `validating`, `completed`, `failed`, `cancelled`, `blocked`.

Her işin sabit kimliği, giriş hash'i, bağımlılıkları, çıktı referansları, deneme sınırı ve hata kaydı bulunmalıdır. Yeniden başlatma ve önbellek kullanımı idempotent olmalı; değiştirilmemiş işler tekrar yürütülmemelidir. Kullanıcı düzenlemeleri kilit veya override katmanında korunmalıdır.

## 12. Önerilen üst seviye mimari

```mermaid
flowchart TD
    UI[Forge World Studio / Editor] --> O[World Production Orchestrator]
    P[World Style Profile + Production Policy] --> O
    O --> WB[World Builder]
    O --> CS[Concept Studio]
    O --> AF[Asset Factory]
    O --> LS[Life Simulator authoring]
    O --> V[World Validator]
    CS --> AF
    AF --> AL[Asset Library]
    AL --> WB
    AL --> LS
    WB --> M[World Manifest / Scene Data]
    LS --> M
    V --> M
    M --> E[ForgeWebGPU Runtime]
    AF --> AD[External Tool Adapters]
    CS --> AD
    AD --> B[Blender]
    AD --> T[Image-to-3D]
    AD --> I[Image Generation]
```

| Bileşen | Sorumluluk |
|---|---|
| Forge World Studio | Kullanıcı arayüzü, profil, preview, onay ve düzenleme |
| World Builder | Procedural doğa, yerleşim ve sahne montajı |
| Concept Studio | Referans yakalama, konsept, asset breakdown |
| Asset Factory | Varlık üretim işleri, import ve teknik hazırlık |
| Asset Library | Sürümlü katalog ve doğrulanmış varlık deposu |
| Life Simulator | Yaşam verisinin hazırlanması ve runtime simülasyonu |
| World Validator | Aşama kapıları, kalite, performans ve raporlar |
| ForgeWebGPU Runtime | Render, sahne, fizik, navigasyon ve simülasyon yürütümü |

Bu bileşen adları mantıksal sorumlulukları belirtir; ayrı uygulama, servis veya mevcut ECS mimarisi zorunluluğu getirmez. Mevcut motorun uygun modülleri yeniden kullanılmalıdır.

### 12.1. Harici araç adaptörleri

Blender, Tripo ve görsel üretim sağlayıcıları motorun doğrudan bağımlılığı olmamalıdır. Adapter arayüzleri capability discovery, submit, status, cancel, fetch result ve hata raporu gibi sözleşmeler sağlayabilir. Tarayıcı güvenlik sınırları nedeniyle yerel Blender çalıştırma için açık kullanıcı yetkisi olan yerel yardımcı servis veya kontrollü dışa/içe aktarma gerekebilir. Sağlayıcı API erişimi, ücret, lisans ve özellikleri entegrasyon öncesinde doğrulanmalıdır.

Harici işlemler editör/üretim katmanında yürütülür; API anahtarları dağıtılan oyun paketine veya istemci varlıklarına konmamalıdır. AI tarafından üretilmiş Blender betikleri güvenli, sınırlandırılmış ortamda incelenip çalıştırılmalıdır.

### 12.2. Veri sözleşmeleri

| Sözleşme | Asgari içerik |
|---|---|
| WorldSpec | Dünya kimliği, seed, ölçek, profil, politikalar, bütçeler |
| RegionPlan | Bölge sınırları, maskeler, yollar, parseller, rezervasyonlar |
| AssetRequirement | Rol, miktar, ölçü, işlev, tarz, kalite, referanslar |
| ProductionJob | Yöntem, girişler, bağımlılıklar, durum, bütçe, çıktı |
| AssetManifest | Kimlik, sürüm, kaynak, lisans, teknik temsiller |
| PlacementRecord | Asset referansı, konum, dönüş, ölçek, sahip katman, override |
| LifePlan | Spawn, nüfus, habitat, rutin, rota ve ajan bütçeleri |
| ValidationReport | Kontrol, önem derecesi, etkilenen kimlik, düzeltme önerisi |
| WorldManifest | Tüm onaylı çıktı sürümleri, bağımlılıklar ve paket bilgisi |

Şemalar sürümlenmeli; dünya kaydı ile procedural üretim algoritmalarının sürümü birlikte takip edilmelidir. Büyük dünyalar bölgesel/chunk bazında işlenebilmelidir.

## 13. Kullanıcı deneyimi ve onay modeli

Önerilen editör akışı:

1. Create World: dünya boyutu, seed, profil, biyom ve üretim politikası seçilir.
2. Production Plan: etkin sistemler, varlık eksikleri, tahmini kaynak ihtiyaçları ve onay gerektiren işler gösterilir.
3. Generate Nature: doğal dünya oluşturulur ve önizlenir.
4. Generate Settlement: plan ve blockout oluşturulur; istenirse konsept üretim süreci başlatılır.
5. Review & Approve: konsept ve yeni varlık üretim listesi onaylanır. Yeni maliyet veya kapsam değişiklikleri ayrı onay gerektirir.
6. Assemble World: doğrulanmış varlıklar yerleştirilir; kullanıcı tekil nesneleri ve bölgeleri kilitleyebilir.
7. Generate Life: nüfus, habitat, trafik ve rutinler hazırlanır.
8. Validate & Publish: sorun listesi, performans profili, düzeltmeler ve paketleme.

Kullanıcı her aşamayı ayrı çalıştırabilmeli, önizleyebilmeli, geri alabilmeli ve etkilenen bölgeyi yeniden üretebilmelidir. AI kullanılmayan üretimde onay kapıları yapılandırılabilir; her procedural nesne için kullanıcı onayı istenmemelidir.

## 14. Geliştirme yol haritası

Bu sıra bir mimari öncelik önerisidir, mevcut PG numaralarının yerine geçmez.

| Öncelik | İş paketi | Teslimat / çıkış kriteri |
|---|---|---|
| P0 | Mevcut Nature sistemleri ve performans | AI olmadan tutarlı doğal dünya; soğuk ve sıcak başlangıç ölçümleri |
| P1 | Asset Library ve temel metadata | Doğrulanmış varlıkların kataloglanması, aranması, sürümlenmesi ve tekrar kullanımı |
| P1 | World Style Profile, Production Policy | Tabiat ve yerleşim sistemlerine ortak profil uygulanması |
| P1 | Orchestrator çekirdeği | Yerel üretim işleri, bağımlılıklar, yeniden çalıştırma ve manifest |
| P1 | Settlement planı ve procedural yollar | Ulaşılabilir yol grafı, parseller, rezervasyonlar ve blockout |
| P2 | Procedural/modüler binalar | Profil uyumlu standart binalar ve LOD temsilleri |
| P2 | Concept Studio | Kamera referansı, konsept onayı, asset breakdown ve üretim listesi |
| P2 | Asset Factory ve adapter pilotu | En az bir harici üretim yolu, güvenli import, validation, katalog kaydı |
| P3 | Life sistemleri | Hayvan, insan ve araç simülasyonu için ayrı dikey dilimler |
| P3 | Gelişmiş World Finalization | Bölgesel kalite kontrol, bütçe raporu ve tekrar üretilebilir paket |

Doğrulama, manifest, performans ve hata yönetiminin asgari sürümleri ilk iş paketlerinden itibaren uygulanır; P3 aşamasına ertelenmez.

### 14.1. İlk uçtan uca pilot

Önerilen pilot, küçük bir doğal arazi ile tek köy veya kasaba merkezidir. Bir yol, çeşitli standart binalar, bir önemli yapı ve birkaç çevre nesnesi içermelidir. Önce AI olmadan üretim çalıştırılır; ardından tek bir eksik özel varlık için onaylı harici üretim gerçekleştirilir. Varlık doğrulanıp kütüphaneye alınır ve farklı seed ile ikinci sahnede yeniden kullanılır. Yaşam katmanı hazır olduğunda aynı pilot temel yaya, hayvan ve araç simülasyonuyla genişletilir.

## 15. Başarı ölçütleri ve kabul testleri

Kesin performans eşikleri hedef cihaz, sahne ölçeği ve mevcut benchmark sonuçları doğrulandıktan sonra belirlenmelidir. Ölçülmemiş oranlar tamamlanmış hedef gibi sunulmamalıdır.

| Ölçüt | Tanım |
|---|---|
| AI-free completion | Yeni üretken AI çağrısı olmadan karşılanan zorunlu gereksinimlerin oranı |
| Asset reuse rate | Mevcut doğrulanmış varlık veya tarif ile karşılanan ihtiyaçların oranı |
| Human intervention | Bir dünya üretimindeki manuel işlem sayısı ve süre |
| AI cost | Yeni üretim çağrılarının toplam maliyeti ve başarısız deneme oranı |
| Generation time | İlk üretim ve hedefli yeniden üretim süreleri |
| Visual/semantic quality | Profil uyumu, görsel inceleme ve kritik hata sayısı |
| Runtime performance | P50/P95/P99 kare süresi, en kötü takılmalar, GPU/RAM ve yükleme bütçeleri |
| Reproducibility | Sabit girdiler ve manifest ile aynı doğrulanmış dünya verisinin yeniden kurulması |

Asgari kabul senaryoları:

- [ ] Harici AI bağlantısı olmadan doğal dünya ve kütüphane tabanlı yerleşim üretilebilir.
- [ ] Üretim politikası yasakladığında hiçbir yeni üretken AI çağrısı yapılmaz.
- [ ] Aynı seed ve sabitlenmiş girdilerle procedural çıktı tekrarlanabilir.
- [ ] Yol ve parsel değişiklikleri yalnızca bağımlı bölgeleri yeniden üretir; kilitli düzenlemeler korunur.
- [ ] Konsept onayı, üretim listesi onayı ve bütçe sınırları birbirinden ayrılır.
- [ ] Harici sağlayıcı hatasında üretim işi durumu korunur ve alternatif yol sunulur.
- [ ] Doğrulanmamış veya kullanım hakkı belirsiz varlık yayımlanmaz.
- [ ] Önceden üretilmiş uygun özel varlık yeni sahnede AI çağrısı olmadan kullanılabilir.
- [ ] Yaya ve araç ağları erişilebilirlik testlerinden geçer; habitat kısıtları korunur.
- [ ] Soğuk başlangıç, ilk LOD geçişi, yoğun sahne ve yeniden giriş ölçülür.
- [ ] Paketlenmiş dünya üretim servislerine veya üretim API anahtarlarına ihtiyaç duymaz.

## 16. Riskler ve kapsam sınırları

| Risk | Yaklaşım |
|---|---|
| Aşırı kapsam ve mevcut sistemlerin gereksiz yeniden yazılması | Mevcut modülleri koru; küçük dikey dilimler, ölçülebilir teslimatlar |
| AI konseptinin planı değiştirmesi | Sabit mekânsal kimlikler, revizyon kapısı ve çoklu kamera kontrolü |
| AI modelinin oyun için uygun olmaması | Teknik kalite kapısı, retopoloji/UV/LOD/collision hazırlığı ve gerektiğinde insan düzeltmesi |
| Kütüphanenin düzensiz büyümesi | Metadata, sürüm, lisans, kalite sınıfı ve deduplikasyon |
| Sağlayıcı bağımlılığı veya maliyet artışı | Adapter sözleşmesi, bütçe sınırı, manuel import ve AI-free mod |
| Performansın detayla birlikte bozulması | Hedef cihaz profili, kaynak bütçesi ve regresyon benchmark'ı |
| Yaşam simülasyonunun pahalı olması | Ajan bütçeleri, simülasyon LOD'u, bölgesel güncelleme |

Bu vizyon, ilk sürümde her tarihsel dönem için kusursuz bir şehir, bütün binalarda iç mekân, tam fiziksel ekosistem, fotogerçekçi tek tık üretim veya harici sağlayıcıların tam otomasyonunu garanti etmez. Oyun görevleri, anlatı, oyun ekonomisi ve özel gameplay tasarımı ayrı sistemler olarak ele alınmalıdır.

## 17. Claude / Codex için uygulama talimatı

Bu belgeyi doğrudan büyük ölçekli bir kodlama görevi olarak değil, mevcut proje planlarını düzenlemek için üst seviye referans olarak kullan.

1. Öncelikle deponun güncel kaynaklarını, paket sürümlerini, mimari belgelerini ve `docs/planned` altındaki PG planlarını oku.
2. Bu belgede belirtilen her mantıksal bileşeni mevcut kodla eşleştir. Mevcut, kısmi, eksik ve uyumsuz olanları kanıtlarıyla ayır.
3. Mevcut sistemleri değiştirmeden veya yeniden yazmadan önce yeniden kullanım imkanlarını değerlendir. Teknik borç veya değişiklik gerekçesi yoksa çalışan kodu koru.
4. Önerilen veri sözleşmelerini mevcut sahne serileştirme ve varlık sistemleriyle uyumlu hale getir. Gerekli migration ve geriye uyumluluk stratejisini belirle.
5. Harici araç entegrasyonları için gerçek sağlayıcı yeteneklerini, erişim yöntemlerini, lisansları ve çalışma ortamını doğrula. Mevcut olmayan API'leri varsayma.
6. PG planlarına bağlanan iş paketleri, bağımlılıklar, çıkış kriterleri, testler ve riskler içeren uygulanabilir bir plan üret.
7. İlk pilot için asgari gerekli kapsamı belirle. İleri aşamaları engellemeden küçük, doğrulanabilir teslimatlar öner.
8. Kullanıcı onayı gerektiren mimari kararları ayrı listele. Bu belgeyi, tüm bileşenlerin hemen uygulanması için verilmiş otomatik onay olarak yorumlama.

Beklenen ilk çıktı: mevcut durum/gap analizi, PG eşleştirmesi, önerilen geliştirme sırası, veri sözleşmesi değişiklikleri ve ilk pilotun kabul testleri. Sonraki kodlama görevleri bu plana göre yürütülmelidir.

## 18. Nihai mimari karar özeti

ForgeWebGPU'nun dünya üretim stratejisi **procedural-first, reuse-first, AI-when-needed** olmalıdır. World Builder doğal ve inşa edilmiş çevrenin mekânsal otoritesi olarak kalır. Concept Studio sanatsal hedefleri, Asset Factory eksik varlıkların üretimini, Asset Library tekrar kullanımı, Life Simulator yaşayan dünyanın davranışlarını ve World Validator kaliteyi yönetir. Orchestrator bu sistemleri tek bir üretim sürecinde birleştirir.

Her başarılı dünya üretimi, doğrulanmış varlıkları ve tekrar kullanılabilir tarifleri sisteme kazandırmalıdır. Uzun vadede başarı, daha fazla AI çağrısıyla değil, giderek daha az yeni AI üretimi ve manuel müdahale ile daha zengin, tutarlı ve performanslı dünyalar inşa edebilmekle ölçülür.
