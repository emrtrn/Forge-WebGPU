# ForgeWebGPU — Virtual Texturing ve Terrain Surface System

> **Belge türü:** Teknik araştırma, mimari öneri ve uygulama planı girdisi  
> **Tarih:** 3 Aralık 2026  
> **Hedef:** Claude / Codex / ForgeWebGPU geliştiricileri  
> **Proje:** [emrtrn/Forge-WebGPU](https://github.com/emrtrn/Forge-WebGPU) · `main`  
> **Durum:** Araştırma ve öneri; uygulama veya mevcut kod denetimi değildir.

## 0. Belgenin amacı ve Claude/Codex için çalışma çerçevesi

Bu belge Unreal Engine'in Streaming Virtual Texturing (SVT) ve özellikle Runtime Virtual Texturing (RVT) yaklaşımını inceleyerek ForgeWebGPU'nun Landscape, World Builder, Procedural Vegetation, Environment Props ve gelecekteki Procedural Buildings & Urban Environment sistemlerinde kullanılabilecek ortak yüzey altyapısını tarif eder.

Temel hedef, yalnızca daha büyük dokular kullanmak veya bellek tüketimini azaltmak değil; procedural üretilen arazileri, jeolojik oluşumları, bitki örtüsünü, su ekosistemlerini ve insan yapımı yüzeyleri görsel ve anlamsal açıdan bütünleştirmektir. Nihai kalite hedefi, tarayıcı/WebGPU bütçeleri içinde AAA oyun ortamlarına yaklaşan, doğal ve tutarlı yüzeylerdir.

Bu araştırma bir doğrudan kodlama talimatı değildir. Claude/Codex öncelikle mevcut depo, plan belgeleri ve uygulama durumunu incelemeli; hangi önerilerin zaten karşılandığını, hangilerinin genişletme ve hangilerinin yeni geliştirme gerektirdiğini belirlemelidir. Mevcut mimariyi gereksiz yere yeniden yazmamalı, bu belgeyi otomatik olarak mevcut planların üzerine geçirmemelidir. Araştırmanın sonunda yer alan çalışma çıktıları bir uygulama planı hazırlamak içindir.

### 0.1. Proje bağlamı ve sınırlar

- World Builder ana içerik alanları: Landscape, Vegetation, Environment Props, Buildings & Urban Environment.
- Önceki araştırma alanları: göl/nehir/okyanus ekosistemleri, procedural vegetation ve doğal jeolojik arazi şekilleri. Bunların güncel uygulama durumunu depodan doğrula.
- Su shader'ı ve mevcut su görünümü bu çalışmanın kapsamı dışındadır. Kıyı, su tabanı ve çevre yüzeyleri zenginleştirilebilir; su render sistemine zorunlu müdahale önerilmez.
- Arazi şekli, büyük kayalık geometriler, çıkıntılar ve fiziksel yükseltiler ayrı geometri sistemlerinin sorumluluğunda kalır.
- Hedef platform three.js / WebGPU / TSL'dir. Unreal Engine bağımlılığı veya birebir Unreal portu hedeflenmez.
- Bu belgede kullanılan `Terrain Surface System` (TSS) adı ve alt bileşen adları öneridir; mevcut sınıf, dosya veya API adı olarak kabul edilmemelidir.

## 1. Virtual Texturing: teknoloji özeti

Virtual Texturing, büyük bir sanal doku uzayını daha küçük sayfalara (tile/page) bölerek, gerekli sayfaları ve mip seviyelerini sınırlı bir fiziksel GPU önbelleğinde tutan bir yöntemdir. Bir page table, sanal koordinatlardan fiziksel önbellek konumuna adresleme sağlar. İhtiyaç duyulan ayrıntı henüz mevcut değilse daha düşük çözünürlüklü bir sayfadan örnekleme yapılabilir.

Geleneksel mip streaming bütün mip seviyeleri üzerinden çalışabilirken virtual texturing, bunların içindeki bölgesel sayfaları da yönetir. Bu sayede geniş arazi yüzeylerinde farklı bölgeler farklı çözünürlüklerde tutulabilir.

### 1.1. Unreal Engine'deki iki yaklaşım

| Özellik | Streaming Virtual Texturing (SVT) | Runtime Virtual Texturing (RVT) |
|---|---|---|
| Veri üretimi | Önceden hazırlanmış doku varlıkları | GPU tarafından üretilen yüzey çıktıları |
| Ana işlev | Büyük dokuların sayfa bazında aktarımı | Malzeme verilerinin birleştirilmesi ve önbelleğe alınması |
| Kaynak | Disk / paket / ağ üzerinden yüklenebilen veri | Landscape, mesh, spline ve uygun yüzey üreticileri |
| ForgeWebGPU açısından | Büyük dünyalarda ileri aşama | Arazi bütünleşmesi için öncelikli referans |

SVT ve RVT ortak sanal doku kavramlarını kullanabilir, fakat aynı problemi çözmez. RVT'nin esas değeri, yüzey verisinin başka malzemeler tarafından yeniden kullanılabilmesi ve pahalı yüzey bileşiminin önbelleğe alınabilmesidir. SVT ise büyük hazır doku veri kümelerinin aktarımı ve bellek yönetimi için önemlidir.

### 1.2. RVT veri akışı

```mermaid
flowchart TD
    A[Landscape material] --> C[Surface compositor]
    B[Roads / splines / surface stamps] --> C
    D[Eligible static mesh contributions] --> C
    C --> E[Runtime surface cache]
    E --> F[Landscape rendering]
    E --> G[Rock and prop material sampling]
    E --> H[Vegetation base tint]
```

RVT yapılandırmasına bağlı olarak base color, normal, roughness, specular, mask ve world height gibi veriler saklanabilir. Unreal'da tüm bu verilerin mutlaka tek bir RVT varlığında bulunduğu varsayılmamalıdır; farklı material type ve formatlar kullanılır. ForgeWebGPU'da veri kanalları kullanım amacına göre tasarlanmalıdır.

RVT, genellikle statik veya seyrek değişen yüzey verileri için avantajlıdır. Her karede değişen içerikleri sürekli önbelleğe yazmak, yeniden üretim maliyeti ve bellek trafiği nedeniyle uygun olmayabilir.

## 2. ForgeWebGPU için görsel kullanım alanları

### 2.1. Kaya-arazi birleşimi ve jeolojik oluşumlar

**Problem:** Büyük kaya modelleri, falezler, uçurumlar ve kaya kümeleri, zemine sonradan yerleştirilmiş gibi görünür. Kesişim hattında ani renk, normal ve pürüzlülük farkları oluşur.

**Öneri:** Kaya malzemesinin araziye temas eden bölgeleri, world-space konum üzerinden arazi yüzey verisini örneklesin. Yükseklik farkı, temas mesafesi, eğim, mesh maskesi ve organik noise yardımıyla kaya ile arazi arasında doğal bir geçiş oluşsun. Kayanın üst ve dik yüzeyleri kendi jeolojik karakterini korusun.

- Kıyı falezleri ve büyük kayalık sahiller: kum/toprak/nem geçişleri, yosun ve liken.
- Kanyon duvarları ve anakaya çıkıntıları: yerel kaya malzemesi, tortul katmanlar, tabanda biriken kum ve moloz.
- Dağ yamaçları ve talus/scree alanları: kaya kırıntısı, çakıl ve çıplak zemin dağılımları.
- Küçük kayalar ve çevre propları: zemine yakın renk uyumu ve temas maskesi.

Örnek geçiş mantığı (kavramsal, gerçek shader kodu değildir):

```text
terrainSample = sampleTerrainSurface(worldXZ)
heightDelta   = abs(worldY - terrainHeight(worldXZ))
contactWeight = contactMask * (1 - smoothstep(start, end, heightDelta))
blendWeight   = saturate(contactWeight * authoredMask * noiseModulation)
baseColor     = mix(rockBaseColor, terrainSample.baseColor, blendWeight)
```

Normal verisini birleştirirken ortak koordinat uzayı ve uygun normal blending kullanılmalıdır; doğrudan RGB karıştırmak yeterli değildir. Çok katlı yüzeylerde, mağaralarda, çıkıntılarda ve düşey kaya duvarlarında XZ projeksiyonu tek başına yetersiz kalır. Triplanar mapping, yerel UV, özel kaya malzemesi veya gerektiğinde alternatif projeksiyonlar kullanılmalıdır.

**Görsel kabul hedefi:** Kaya tabanında keskin yapıştırma çizgileri azalmalı; büyük kayaların özgün doku detayları ve siluetleri korunmalı; tüm kayanın arazi rengine boyanması engellenmelidir.

### 2.2. Procedural arazi boyama ve malzeme çeşitliliği

Arazi boyama sistemi, sadece çimen/toprak/kaya dağılımından daha kapsamlı bir yüzey üreticisine dönüşebilir.

| Birincil yüzey | İkincil zenginleştirme |
|---|---|
| Toprak, orman toprağı | Yaprak örtüsü, kök izleri, humus, organik kalıntılar |
| Çimenli zemin | Yosun, kuru ot izleri, çıplak toprak adacıkları |
| Kaya | Mineral izleri, liken, ufak kaya kırıntıları |
| Kum | Deniz kabuğu kırıntıları, tortu, ıslak-kuru geçiş |
| Çakıl | Farklı tane boyutları, tortu, taş kümeleri |
| Kil ve çamur | Çatlaklar, kuruma desenleri, nem maskeleri |
| Kar ve buz | Erime izleri ve örtü sınırları (isteğe bağlı) |

Procedural dağılımı yöneten alanlar:

| Veri | Örnek kullanım |
|---|---|
| Yükseklik, eğim, bakı | Kar kuşağı, dik yamaçlarda kaya, güneş alan kuru bölgeler |
| Curvature / roughness | Sırtlar, çukurlar, pürüzlü kaya yüzeyi |
| Erozyon ve tortu | Aşınmış yamaçlar, vadilerde birikim |
| Nem ve drenaj | Çamur, yosun, kuru toprak |
| Suya işaretli uzaklık / su seviyesi | Kıyı kuşakları, su tabanı ve ıslaklık |
| Biyom ve geoloji | Bölgesel materyal paleti ve dağılım kuralları |
| Noise ve macro variation | Tekrarlama hissinin azaltılması |
| Elle boya ve stamp | Sanatçı kontrolü ve özel yüzey detayları |

Gerekli görsel teknikler: height blending, slope blending, triplanar mapping, makro renk varyasyonu, tiling azaltma, mikro normal ve roughness detayları. Bunlar RVT olmadan da geliştirilebilir; RVT, uygun olan hesaplamaların tekrar kullanılmasını sağlayan altyapıdır. Yakın plandaki mikro detayların tümü düşük çözünürlüklü dünya önbelleğine bake edilmemelidir.

**Görsel kabul hedefi:** Farklı ölçeklerde doğal renk ve malzeme geçişleri, tekrar eden doku desenlerinin azaltılması, elle boyama ile otomatik üretimin birlikte çalışması.

### 2.3. Procedural Vegetation entegrasyonu

İki ayrı işlev vardır:

1. **Görsel bütünleşme:** Çimen ve küçük bitkilerin kök/taban renklerinin araziden örneklenmesi; uzak mesafede çimen örtüsünün zeminle renk uyumu. Etki kök bölgesinde kontrollü kalmalı, bitki kimliğini yok etmemelidir.
2. **Ekolojik dağılım:** Biyom, nem, eğim, yüzey türü, suya uzaklık ve exclusion verilerinin procedural bitki üretiminde kullanılması.

| Yüzey | Üretim davranışı |
|---|---|
| Nemli toprak | Yosun, eğrelti, nem seven bitki türleri |
| Kuru toprak | Sararmış otlar, kurakçıl bitkiler |
| Kayalık bölge | Seyrek bitki, çatlaklar ve taş aralarında otlar |
| Orman zemini | Yaprak örtüsü, mantar, eğrelti, organik kalıntı |
| Göl/nehir kıyısı | Sazlık ve bölgeye uygun kıyı türleri |
| Yol/bina tabanı | Bitki engelleme veya kontrollü seyrelme |

**Kritik mimari kural:** Bitki türü, konumu ve yoğunluğu kamera bağımlı RVT residency durumundan türetilmemelidir. Kalıcı anlamsal maskeler ve deterministic üretim girdileri esas alınmalıdır. RVT, bu verilerin görüntüleme amaçlı türetilmiş bir kopyasını sağlayabilir. Aynı seed ve aynı düzenlemeler, kamera hareketinden bağımsız aynı dağılımı üretmelidir.

### 2.4. Göl, nehir ve okyanus ekosistemleri

Bu çalışma mevcut su görünümünü değiştirmeden kara-su ilişkisinin güçlendirilmesini hedefler.

| Ekosistem | Yüzey zenginleştirme | Diğer sistemlerle ilişki |
|---|---|---|
| Göl | Balçık, ıslak toprak, kıyı çakılı, yosun, organik tortu, sığ su tabanı | Sazlık, su üstü ve su altı bitkileri, kıyı taşları |
| Nehir | Çakıl şeritleri, kum birikimi, nemli yatak, aşınmış kıyı | Akış ve kıyı maskeleri, taş ve bitki dağılımı |
| Okyanus | Islak/kuru kum, gelgit kuşağı, tuz ve yosun izleri, kayalık sahil | Kıyı bitkileri, deniz yosunu kalıntıları, kaya ve kabuk detayları |

Örnek kıyı kuşakları: su altı → sığ su → ıslak kıyı → geçiş/tortu kuşağı → kuru kara ve bitki örtüsü. Kuşaklar sabit birer şerit olmak zorunda değildir; yerel eğim, geoloji ve hidrologi verisi ile değişken olmalıdır. Mevcut su seviyesine, su hacmine veya nehir genişliğine ilişkin otoritatif veriler yeniden kopyalanmamalı; ilgili sistemden alınmalıdır.

Sürekli değişen dalga, köpük ve dinamik ıslaklık gibi etkiler için ayrı dinamik shader katmanı daha uygun olabilir. Büyük ölçekli statik kıyı nemi ise yüzey önbelleğine işlenebilir.

### 2.5. Yollar, patikalar ve şehir yüzeyleri

Spline ve stamp tabanlı yüzey katkıları sayesinde arazi ile yol arasındaki malzeme geçişi ortak bir mekanizmadan üretilebilir.

- Asfalt, toprak yol, çakıl yol, orman patikası ve yol kenarı omuzları.
- Lastik izi, yol kenarı molozu, toprak/çimen geçişi.
- Parklar, bahçeler, meydanlar, bina temeli çevreleri ve kaldırım kenarları.
- Bitki exclusion maskeleri ve kontrollü yol kenarı bitki örtüsü.

Yüzeye oturan bir patika yalnızca boya veya stamp ile temsil edilebilir. Yol geometrisi, fiziksel deformasyon, kaldırım, köprü, istinat duvarı ve collision ayrı sistemlerde kalmalıdır. Geçici lastik izleri gibi dinamik veriler gerektiğinde ayrı bir overlay/clipmap üzerinden yönetilmeli; her iz tüm yüzey önbelleğini geçersiz kılmamalıdır.

### 2.6. Decal, stamp ve mikro yüzey detayları

| Detay | Tercih edilen yaklaşım |
|---|---|
| Toprak çatlağı, mineral izi | PBR doku / normal / roughness overlay |
| Küçük çakıl, kum, kabuk kırıntısı | Yüzey stamp + yakın planda mesh |
| Kuru yaprak, organik kalıntı | Texture overlay + gerektiğinde mesh |
| Yosun ve liken | Material overlay / mask |
| Kurumuş su veya nem izi | Decal / surface stamp |
| Lastik izi | Statik spline stamp veya dinamik overlay |

Düz, küçük ve siluet oluşturmayan ayrıntılar yüzeye işlenebilir. Parallax, gerçek gölge, belirgin siluet veya fiziksel etkileşim gereken nesneler geometri olarak kalmalıdır. Mesh ve texture arasındaki LOD geçişleri görsel olarak tutarlı olmalıdır.

## 3. Önerilen mimari: Terrain Surface System (TSS)

TSS, World Builder'ın beşinci bağımsız içerik üretim modülü değil, mevcut modüllerin ortak yüzey altyapısı olarak değerlendirilmelidir. Mevcut depoda aynı sorumlulukları taşıyan sistemler bulunuyorsa onları genişletmek tercih edilmelidir.

```mermaid
flowchart TD
    L[Landscape / geology] --> S[Canonical terrain surface data]
    H[Hydrology / ecosystems] --> S
    B[Biome / vegetation rules] --> S
    U[Roads / buildings / author edits] --> S
    S --> P[Procedural placement / gameplay queries]
    S --> C[Terrain surface compositor]
    C --> K[Surface render cache: tiled, optional VT]
    K --> R[Landscape material]
    K --> M[Rock / prop material blending]
    K --> V[Vegetation visual tint]
    K --> W[Shore / road rendering]
```

### 3.1. Sorumlulukların ayrılması

| Katman | Sorumluluk |
|---|---|
| Canonical Surface Data | Dünya koordinatları, terrain ID, biyom, material weights/ID, yükseklik, eğim, nem, tortu, exclusion ve authored edits. Kalıcı veya deterministik türetilebilir veri. |
| Surface Rules | Otomatik boyama, jeoloji, kıyı ve biyom kuralları, katman öncelikleri. |
| Surface Compositor | Kuralları, materyal varlıklarını, stamp ve spline katkılarını ortak PBR çıktısına birleştirme. |
| Surface Render Cache | Dünya uzayında örneklenebilir türetilmiş doku verisi; ilk etapta chunk/atlas, gerektiğinde gerçek sanal sayfalama. |
| Consumer API | Görsel örnekleme ve deterministik anlamsal sorgular için açık, farklı sözleşmeler. |
| Editor & Debug | Boyama, katman yönetimi, invalidation, önizleme, performans ve cache durumları. |

Canonical data ile render cache ayrımı zorunlu tasarım ilkesi olmalıdır. Cache silinse veya GPU yeniden başlatılsa dahi sahne verileri kaybolmamalıdır. GPU cache sayfaları varsayılan olarak proje kaydının otoritatif verisi yapılmamalıdır; gerekirse türetilmiş bake varlığı olarak saklanabilir.

### 3.2. Kanal ve veri düzeni

Aşağıdaki tablo önerilen mantıksal alanlardır; kesin GPU formatları, packing ve kanal sayıları platform yetenekleri ve benchmark sonucunda seçilmelidir.

| Veri | Görsel önbellek | Kalıcı/anlamsal veri |
|---|---|---|
| Base color | Evet | Malzeme referansı ve renk düzenlemeleri |
| Normal | Evet, uygun uzay/encoding | Arazi geometrisinden türetilebilir |
| Roughness, AO ve diğer PBR parametreleri | Gerektikçe | Malzeme parametreleri |
| World height | İhtiyaca göre | Landscape heightfield/geometri kaynağı |
| Material ID / layer weights | Gerektikçe | Evet veya deterministik türetilebilir |
| Biome, moisture, sediment | Görsel kullanım için gerekirse | Evet veya deterministik türetilebilir |
| Exclusion / coverage | Görsel kullanım için gerekirse | Evet |

Kategori ID değerleri lineer filtrelenmemelidir. Renk uzayı (sRGB / linear), normal encoding, roughness ve mip üretim yöntemleri ayrı ele alınmalıdır. Dünya yüksekliği için doğruluk aralığı ve quantization test edilmelidir. Arazi malzemesinin PBR kanalları ile ekolojik maskeler aynı saklama formatına zorlanmamalıdır.

### 3.3. Katman bileşimi ve düzenleme

Bir başlangıç bileşim sırası örneği: temel biyom/jeoloji → eğim/yükseklik/erozyon → hidrologi → yol ve yapı katkıları → elle boya → özel yüzey detayları. Bu kesin politika değildir; mevcut editör davranışı ve kullanıcı override gereksinimleri incelenmelidir. Exclusion gibi anlamsal kurallar görsel katmanların opacity değerlerine bağlı bırakılmamalıdır.

Elle boyama düzenlemeleri yeniden procedural üretim sırasında korunabilmeli; undo/redo, silme, katman sırası, opacity ve yerel invalidation desteklenmelidir. Kaynak katmanların hangi sırayla değerlendirildiği açık ve deterministik olmalıdır.

### 3.4. RVT-benzeri cache ve gerçek virtual texturing ayrımı

İlk uygulama için dünya koordinatlarına bağlı chunk texture, texture atlas veya sınırlı çözünürlüklü terrain render target yeterli olabilir. Bu çözüm ortak yüzey verisini mümkün kılar ancak otomatik olarak tam Virtual Texturing sayılmaz.

Gerçek VT aşamasında gerekli bileşenler:

- Sanal adres uzayı ve mip zinciri; dünya koordinatları ile tutarlı page key (terrain ID, mip, tile X/Y, veri seti).
- Fiziksel sayfa havuzu, page table ve geçerli sayfa/residency bilgisi.
- Görünürlük/LOD istekleri: ilk prototipte kamera tabanlı tahmin; gerekiyorsa GPU feedback.
- Sayfa üretim/yükleme kuyruğu; frame başına sınırlı iş ve aktarım bütçesi.
- Önceliklendirme, eviction, pinned coarse pages ve güvenli fallback.
- Tile border/gutter, komşu sayfa verisi, mip geçişi ve filtreleme sürekliliği.
- Brush, spline, hydrology veya terrain değişikliklerinde ilgili sayfaları, gerekli border ve üst mip bağımlılıklarını invalidation.
- Asenkron GPU işlerinde eski isteklerin iptali veya revision kontrolü; page table güncellemesi ile sayfa içeriğinin tutarlılığı.
- Cache bütçesi, hata ayıklama ve kaynak disposal; cihaz kaybından sonra yeniden oluşturma.

Kamera bağımlı önbellek yalnızca görsel örnekleme optimizasyonudur; gameplay, collision, pathfinding veya procedural yerleşim kararı için tek kaynak olmamalıdır.

## 4. Three.js / WebGPU uygulama araştırması

| Yapı taşı | Potansiyel kullanım |
|---|---|
| `WebGPURenderer` | GPU render pass ve compute iş akışları |
| TSL (Three.js Shading Language) | Landscape, rock ve vegetation yüzey örnekleme/malzeme düğümleri |
| Compute shader | Maskeler, bileşim, tile üretimi ve uygun feedback işlemleri |
| `StorageTexture` | GPU üzerinden uygun formatta texture yazma |
| Render target | Raster tabanlı surface bake ve stamp katkıları |
| Texture array / atlas | Fiziksel sayfa havuzu veya materyal kütüphanesi |
| Storage buffer / integer texture | Page table ve metadata adayları |

WebGPU'nun genel API'sinde donanımsal sparse texture residency'nin hazır ve taşınabilir bir özellik olduğu varsayılmamalıdır. Fiziksel atlas/array ve shader tabanlı adresleme, gerçek VT için yazılım kontrollü bir yaklaşım olabilir. TSL'nin kurulu sürümünde gerekli texture sampling, explicit LOD/gradient, compute, storage format ve mip işlevlerinin gerçekten desteklendiği doğrulanmalıdır. Render ve storage kullanım formatları, max texture boyutu, array layer sayısı, binding sınırları ve adapter özellikleri cihaz bazında sorgulanmalıdır. Aynı kaynak üzerinde geçersiz read/write binding çatışmalarından kaçınılmalıdır.

Three.js ekosisteminde Virtual Texture Streaming üzerine öneri/prototip niteliğinde çalışmalar, önceki araştırmada inceleme adayı olarak not edilmişti. Bunlar üretime hazır veya three.js çekirdeğine kabul edilmiş bir RVT sistemi olarak görülmemelidir. Güncel durumları ve bağlantıları ayrıca doğrulanmalıdır (bkz. kaynaklar). Harici prototip kodu kullanılacaksa lisans, sürdürülebilirlik ve mevcut three.js sürümüyle uyum incelenmelidir.

## 5. Bellek ve performans

Sıkıştırılmamış RGBA8 için, tam doku maliyeti yaklaşık `W × H × 4 × kanal-grubu-sayısı` byte'dır. Buradaki kanal grubu bir RGBA8 doku anlamına gelir. Aşağıdaki değerler mip zinciri, page table, geçici buffer, sıkıştırma ve diğer GPU kaynaklarını içermez.

| Tek RGBA8 doku çözünürlüğü | Tam doku belleği | 4 km genişliğindeki arazide texel boyutu |
|---|---:|---:|
| 8.192² | 256 MiB | 48,8 cm |
| 16.384² | 1 GiB | 24,4 cm |
| 32.768² | 4 GiB | 12,2 cm |
| 65.536² | 16 GiB | 6,1 cm |

Örnek fiziksel önbellek: 256×256 iç tile, her kenarda 4 px border (264×264 toplam), 128 slot ve üç RGBA8 doku grubu için `264² × 128 × 4 × 3 / 2²⁰ ≈ 102,1 MiB`. Bu teorik örnektir; bütün GPU maliyeti değildir. Mip zinciri tek tam 2D doku için yaklaşık %33 ek bellek gerektirebilir; VT'deki gerçek mip maliyeti sayfalama tasarımına bağlıdır. 32K/64K burada sanal boyuttur, tek fiziksel WebGPU texture boyutu olarak önerilmez.

VT her durumda daha hızlı değildir. Page lookup, ek texture fetch, tile üretimi, GPU geçişleri, cache miss, komşu sayfa sınırları ve aktarım maliyetleri vardır. Küçük arazilerde klasik katmanlı materyal veya basit chunk cache daha avantajlı olabilir. Önce ölçüm, sonra ölçeklenebilirlik kararı alınmalıdır.

### 5.1. Benchmark planı

Aynı kamera rotası, aynı dünya seed'i, aynı çözünürlük, aynı materyaller ve eşdeğer görsel kaliteyle üç yaklaşım karşılaştırılmalıdır: mevcut baseline, basit tiled surface compositor/cache ve gerçek VT prototipi (uygulanırsa).

| Ölçüm | Amaç |
|---|---|
| Frame time median/p95/p99 | Ortalama ve takılmaları ölçmek |
| GPU pass süresi (destek varsa) | Bileşim, sampling ve feedback maliyeti |
| Tahmini GPU resource allocation | Bellek bütçesi ve kaynak yaşam döngüsü |
| Cache hit/miss, eviction, resident pages | Sayfa yönetimi sağlığı |
| Tile üretim süresi ve kuyruk derinliği | Hareket ve düzenleme tepkisi |
| Brush/spline sonrası güncelleme gecikmesi | Editör kullanılabilirliği |
| Kamera teleport ve hızlı hareket | Fallback ve sayfa yükleme davranışı |
| Görsel karşılaştırma ekran görüntüleri | Malzeme geçişi, seams, pop-in, doku ölçeği |

Tarayıcıdan gerçek GPU VRAM kullanımının kesin ölçülebildiği varsayılmamalıdır. Resource allocation tahmini ile mevcut araçların raporlayabildiği ölçümler ayrı belirtilmelidir. Sayısal performans hedefleri mevcut proje benchmark ve hedef cihaz profillerine göre belirlenmelidir; bu araştırma ölçülmüş FPS veya performans artışı vaat etmez.

## 6. Forge Editor kapsam önerisi

Mevcut Landscape Paint UI ve editor komut yapısı incelendikten sonra aşağıdaki araçlar mevcut panellere entegre edilebilir. Ayrı bir editör açılması zorunlu değildir.

| Araç | İşlev |
|---|---|
| Material Paint / Auto Paint | Elle ve kurala dayalı malzeme dağılımı |
| Surface Layers | Malzeme katmanları, öncelik, opacity, override |
| Height / Slope / Biome Painter | Kural parametreleri ve maske önizleme |
| Surface Stamp / Spline Painter | Yol, patika, tortu, yaprak, iz ve kıyı detayları |
| Mesh Blending | Temas yüksekliği, geçiş mesafesi, tint ve noise kontrolü |
| Ecosystem Masks | Nem, tortu, su uzaklığı ve biyom görüntüleme |
| Vegetation Exclusion | Bitki üretimini engelleyen bölgelerin düzenlenmesi |
| Surface Debugger | Material ID, weight, height, normal ve maske görünümü |
| VT Debugger (ileri aşama) | Page table, tile sınırları, mip, residency, miss, budget |

Editör boya işlemleri yalnızca ekran görüntüsünde kalan geçici GPU değişiklikleri olmamalıdır. Kaydet/yükle, undo/redo, seed ile yeniden üretim, proje dışa aktarma ve runtime sahne yükleme sözleşmeleriyle uyum sağlanmalıdır.

## 7. Geliştirme önceliği ve bağımlılıklar

Bu sıralama yeni bir PG numaralandırması değildir. Mevcut `docs/planned` belgeleriyle eşleştirme Claude/Codex tarafından yapılmalıdır.

| Aşama | Çıktı | Öncelik / geçiş şartı |
|---|---|---|
| A — Mevcut durum denetimi | Terrain material, paint, chunk, mask, vegetation, hydrology, save/load ve performans envanteri | Zorunlu; mevcut işlerin tekrarlanmasını önle |
| B — Ortak yüzey veri sözleşmesi | Kalıcı/anlamsal veri, world-space adresleme, deterministik sorgular ve invalidation | Çok yüksek; mevcut altyapıyı genişlet |
| C — Surface compositor | Otomatik/elle boyama, PBR bileşimi, stamp ve spline; basit tiled cache | Çok yüksek; önce görsel sonuç |
| D — Mesh & terrain blending | Kaya, prop ve bitki kök renklerinin ortak yüzeyle birleşmesi | Çok yüksek; referans sahne ile doğrula |
| E — Ekosistem entegrasyonu | Göl/nehir/okyanus, jeoloji, vegetation ve yolların ortak semantik veri kullanımı | Yüksek; önceki ekosistem çalışmalarını koru |
| F — Runtime Virtual Texture | Page table, fiziksel cache, residency, mip/fallback, feedback ve bütçeleme | Benchmark ile ihtiyaç doğrulanırsa |
| G — Streaming Virtual Texture | Hazır büyük doku sayfaları, disk/ağ yükleme, paketleme | İleri aşama; içerik ölçeği gerektirirse |

İlk görsel kazanımlar için F ve G'nin bitmesi beklenmemelidir. Kademeli geliştirme, gerçek sanal sayfalama gerekli olmasa bile TSS yatırımlarını faydalı kılar. Önceliklerin öneri olduğu ve mevcut proje planı ile çakışma kontrolü gerektirdiği unutulmamalıdır.

## 8. Test sahneleri ve kabul kriterleri

| Referans sahne | Beklenen sonuç |
|---|---|
| Büyük kaya grubu / kayalık sahil | Kaya tabanı araziyle bütünleşir; özgün kaya üst yüzeyleri korunur. |
| Kanyon ve dağ yamacı | Kaya/toprak/tortu ayrımı doğru; düşey yüzeylerde uzama ve hatalı projeksiyon yoktur. |
| Çayır / orman zemini | Çıplak toprak, yaprak, yosun ve bitkiler doğal yamalar oluşturur; kök renkleri uyumludur. |
| Göl ve sazlık | Suya yakın yüzey nem ve tortuya göre değişir; sazlık dağılımı tutarlı; su görünümü değişmez. |
| Nehir yatağı | Çakıl, kum ve ıslak zemin bölgeleri kıyı kurallarına uyar. |
| Okyanus kıyısı | Islak/kuru kum ve kayalık bölgeler keskin yapay sınırlar üretmez. |
| Yol, patika ve bina çevresi | Yol kenarı geçişi ve bitki exclusion tutarlı; yüzey katkısı yerel güncellenir. |
| Büyük arazi ve hızlı kamera | Tile sınırları belirginleşmez; fallback ile geçersiz/boş sayfa görünmez. |

Teknik kabul kriterleri:

- Aynı seed, ayarlar ve authored edits aynı yüzey/yerleşim sonuçlarını üretir; kamera konumu anlamsal üretimi değiştirmez.
- Bir tile yeniden üretildiğinde komşu border ve ilgili mip bağımlılıkları doğru güncellenir; eski GPU işleri yeni düzenlemenin üzerine yazmaz.
- Brush, spline, su seviyesi veya terrain şekli değişiklikleri yalnızca gerekli bölgeleri ve bağımlılıkları geçersiz kılar (küresel değişiklikler istisna).
- Cache boşken/coarse fallback ile geçerli görünüm; tamamlandığında yüksek detay, kabul edilebilir geçiş ve mip tutarlılığı.
- Mevcut sahne kaydetme/yükleme, undo/redo ve procedural üretim iş akışlarında regresyon bulunmaz.
- GPU kaynakları belirlenen bütçeyi aşmaz; hızlı kamera, sahne silme/yükleme ve cache yeniden kurma sırasında kontrolsüz bellek artışı olmaz.
- Kapsam dışı sistemler (özellikle mevcut su render'ı ve collision) gerekçesiz değiştirilmez.
- Görsel kalite ve performans iddiaları karşılaştırmalı test verileriyle belgelenir; hedefler cihaz profiline göre belirlenir.

## 9. Virtual Texturing ile çözülmemesi gereken işler

| İş | Uygun yaklaşım |
|---|---|
| Mağara, çıkıntı, falez geometrisi | Mesh/terrain geometry, gerekiyorsa özel jeolojik model |
| Fiziksel yol yükseltisi, tekerlek çukuru | Geometry/deformation ve collision |
| Ağaç, çimen, kaya modelleri | Procedural geometry, instancing, LOD |
| Su dalgaları ve köpük | Mevcut su shader ve dinamik efekt sistemi |
| Her kare değişen yağış/kar/lastik izi | Dinamik overlay veya yerel güncelleme; ölçümle karar |
| Oyun mantığı, yerleşim ve collision | Kalıcı anlamsal veriler ve ilgili gameplay/fizik sistemi |

TSS yüzey kalitesini ve sistemler arası tutarlılığı geliştirir; gerçek 3B şekil, fiziksel etkileşim ve iyi materyal varlığı ihtiyacını ortadan kaldırmaz.

## 10. Claude/Codex'ten beklenen çalışma çıktısı

Bu belgeyi mevcut depo bağlamında değerlendirerek **uygulanabilir bir çalışma planı** hazırla. Önce envanter ve gap analysis, sonra mimari karar ve uygulama planı. Kullanıcı planı değerlendirmeden büyük kapsamlı bir refactor veya uygulama başlatma.

1. `docs/planned`, ilgili araştırma dokümanları, güncel kaynak kodu ve testleri incele. Mevcut branch/commit ve kurulu three.js sürümünü belirt.
2. Mevcut arazi boyama, terrain chunk/LOD, procedural masks, vegetation, hydrology, geology, asset/material sistemi, serialization ve editor undo/redo mekanizmalarını belirle. Somut dosya yolları ve sembollerle kanıt göster.
3. Her öneriyi `mevcut`, `kısmen mevcut`, `eksik` veya `uygun değil` olarak sınıflandır. Mevcut çalışmaların hangi kısımları yeniden kullanılabilir?
4. Ortak yüzey veri sözleşmesi ve tüketici API'leri için proje yapısına uygun öneri geliştir. Canonical data ile render cache sınırını açıkça göster.
5. Tam VT uygulaması öncesinde basit bir ortak surface cache ile elde edilebilecek görsel kazanımları belirle. Gerekirse alternatifleri ve maliyetlerini karşılaştır.
6. İlk vertical slice olarak mevcut bir arazi üzerinde procedural kaya/toprak boyama, kaya temas blending'i ve bitki kök tint'i çalışmasını değerlendir. Mevcut kod durumuna göre daha uygun bir slice önerilebilir.
7. Göl/nehir/okyanus ekosistemleri ve jeolojik arazi çalışmaları ile entegrasyon bağımlılıklarını çıkar. Su görünümünü koru.
8. WebGPU/TSL yeteneklerini, formatları, GPU bütçesini ve fallback gereksinimlerini doğrula. Ölçüm planı ve doğrulama sahnelerini tanımla.
9. Geliştirme işlerini mevcut PG/plan yapısına eşleştir; milestone, bağımlılık, risk, test ve acceptance criteria içeren sıralı bir plan üret.
10. Hangi tasarım kararlarının henüz kesinleştirilemediğini, hangi konularda prototip/benchmark gerektiğini ve hangi konuların kullanıcı onayı gerektirdiğini belirt.

**Önemli:** Bu araştırmanın ana başarı ölçütü yalnızca 'Virtual Texturing özelliği eklendi' değildir. Procedural olarak üretilen farklı çevre bileşenlerinin tek bir tutarlı yüzey ekosistemi gibi görünmesi ve bunun tarayıcı performans bütçesi içinde sürdürülebilmesi hedeflenmektedir.

## 11. Sonuç ve nihai öneri

RVT'den ilham alan Terrain Surface System, ForgeWebGPU için yüksek öncelikli bir ortak altyapı adayıdır. Özellikle Landscape Paint, kaya-arazi bütünleşmesi, yüzey çeşitliliği, kıyı ekosistemleri ve procedural vegetation arasındaki ilişkilerde yüksek görsel potansiyel taşır. Bununla birlikte gerçek VT sayfalaması, görsel bütünleşmenin zorunlu önkoşulu değildir. Öncelik, ortak anlamsal veri ve malzeme bileşimi; daha sonra ölçümle doğrulanan ölçeklenebilir cache ve gerektiğinde tam virtual texturing olmalıdır.

Araştırmada kullanılan mimari isimler, bileşim sırası, kanal düzenleri ve cache boyutları örnektir. Mevcut ForgeWebGPU kaynak kodu bu belge hazırlanırken yeniden denetlenmemiş, üç yaklaşım karşılaştırmalı olarak benchmark edilmemiş ve third-party prototipler güncel olarak yeniden doğrulanmamıştır. Bu sebeple bu belgeyi kesinleşmiş teknik tasarım, güncel durum raporu veya performans garantisi olarak kullanma.

## 12. Teknik kaynaklar ve görsel referans araştırması

### Unreal Engine — resmi dokümantasyon

- [Virtual Texturing](https://dev.epicgames.com/documentation/en-us/unreal-engine/virtual-texturing-in-unreal-engine) — SVT/RVT ayrımı.
- [Runtime Virtual Texturing](https://dev.epicgames.com/documentation/en-us/unreal-engine/runtime-virtual-texturing-in-unreal-engine) — veri türleri, materyal kullanımı, performans ve sınırlamalar.
- [Runtime Virtual Texturing Quick Start](https://dev.epicgames.com/documentation/en-us/unreal-engine/runtimevirtual-texturing-quick-start-in-unreal-engine) — Landscape, spline/yol örnekleri ve kurulum.
- [Streaming Virtual Texturing](https://dev.epicgames.com/documentation/en-us/unreal-engine/streaming-virtual-texturing-in-unreal-engine) — doku aktarımı, tile ve örnekleme maliyetleri.
- [Using PCG with GPU Processing](https://dev.epicgames.com/documentation/en-us/unreal-engine/using-pcg-with-gpu-processing-in-unreal-engine) — GPU procedural içerik üretimi ve veri örnekleme yaklaşımı.

### Three.js ve WebGPU

- [Three.js StorageTexture](https://threejs.org/docs/pages/StorageTexture.html)
- [Three.js Shading Language (TSL)](https://github.com/mrdoob/three.js/wiki/Three.js-Shading-Language)
- [WebGPU Specification](https://www.w3.org/TR/webgpu/)
- [Three.js GitHub deposu](https://github.com/mrdoob/three.js)
- Önceki araştırmada işaretlenen, bu belge hazırlanırken yeniden doğrulanmamış prototip adayları: [Virtual Texture Streaming issue #34733](https://github.com/mrdoob/three.js/issues/34733), [örnek kaynak kodu](https://github.com/kvnloo/three.js/blob/rfc/virtual-texture-gigapixel/examples/webgpu_virtual_texture.html), [tasarım önerisi](https://github.com/kvnloo/three.js/blob/rfc/virtual-texture-gigapixel/docs/rfcs/virtual-texture-streaming.md). Bağlantıların erişilebilirliğini, durumunu ve içeriğini kullanmadan önce kontrol et.

### Görsel hedefler için arama terimleri

Önceki sohbetin görsel örnekleri bu metin dosyasına fiziksel olarak gömülmemiştir. Aşağıdaki arama terimleri karşılaştırmalı referans görselleri bulmak için kullanılabilir; resim arşivi bu belgenin kapsamı değildir.

| Konu | Arama terimi |
|---|---|
| Kaya blending | `Unreal Engine RVT rock landscape blending before after` |
| Procedural paint | `realistic terrain material height slope blending grass dirt rock` |
| Bitki-zemin bütünleşmesi | `runtime virtual texture grass terrain color matching` |
| Göl | `natural lake shore reeds wet mud pebbles moss` |
| Nehir | `river bank gravel sediment wet stones natural transition` |
| Okyanus | `rocky coastline wet dry sand seaweed tidal rock` |
| Yollar | `Unreal runtime virtual texture landscape spline dirt road` |
| Mikro detaylar | `forest floor leaf litter moss soil ground detail` |
| Jeoloji | `stratified sedimentary rock cliff scree talus slope` |

---

*Belge sonu — ForgeWebGPU teknik araştırma girdisi.*
