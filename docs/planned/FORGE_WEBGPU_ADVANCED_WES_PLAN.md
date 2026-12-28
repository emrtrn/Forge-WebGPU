# ForgeWebGPU — Advanced WES: Atmosfer, Hava ve İklim Geliştirme Önerisi

**Sürüm:** v0.1 · 2026-12-04  
**Durum:** Araştırma ve kapsam önerisi; uygulama başlamadı.  
**Hedef:** Claude/Codex ile mevcut mimariye uygun ayrıntılı uygulama planı oluşturmak.  
**İlişkili işler:** Faz W (W0–W9), Faz 7 (su), Faz 8 (yüzey fiziği ve araçlar), World Builder, Procedural Vegetation, PLE ve nehir/okyanus ekosistemleri.  
**Kaynak tabanı:** main, 4 Aralık 2026 tarihli inceleme; Rebuild Plan v2.77.

---

## 1. Amaç ve yaklaşım

World Builder dünyayı inşa eder; World Environment System (WES) bu dünyanın atmosferini ve değişken çevresel koşullarını yönetir. Hedef, yalnızca güneşli/yağmurlu/karlı hava seçimi değil, aynı sahnenin farklı iklim, bulut, ışık, rüzgâr ve yağış kombinasyonlarıyla AAA açık dünya oyunlarındaki gibi tutarlı ve inandırıcı görünmesidir.

Bu araştırma RDR2'nin doğal hava çeşitliliğini, Horizon serisinin Nubis bulut yaklaşımını ve Unreal Engine'in bütünleşik atmosfer sistemlerini görsel/teknik hedef referans olarak alır. Hedef, bu motorların özelliklerini aynen kopyalamak değil, ForgeWebGPU'nun tarayıcı ve GPU bütçesine uygun bir çözüm oluşturmaktır.

**Mevcut WES yeniden yazılmayacak.** Çalışan WES sözleşmeleri, surface model, rüzgâr, vegetation response, geçişler ve test altyapısı korunup genişletilecektir. Bu metin doğrudan kodlama talimatı veya onaylanmış faz sıralaması değildir. AWS etiketleri geçici çalışma paketleridir; mevcut planla birleştirme ve uygulama sırası ayrıca kararlaştırılmalıdır.

## 2. Mevcut proje durumu

İncelenen [Rebuild Plan](FORGE_WEBGPU_REBUILD_PLAN.md) v2.77 ve ilgili kaynaklar, W0–W7'nin tamamlandığını, W8 canlı yüzey fiziğinin henüz açık olduğunu gösteriyor. W9 kapısı mevcut planın parçasıdır. Hacimsel bulutlar Faz W sonrasına ertelenmiştir.

| Altyapı | Mevcut durum |
|---|---|
| World Environment | forge.worldEnvironment@3; zaman, mevsim, hava, rüzgâr ve yüzey durumu |
| Sky Atmosphere / Sky Light | Güneş, ay, yıldızlar, atmosfer, PMREM ortam ışığı |
| Cloud Layer | Procedural fBm tabanlı gökyüzü katmanı; hava profiline bağlı örtü, yoğunluk, renk, gölge ve overcast |
| Weather transition | Zamana bağlı preset payları, kesintide ve save/restore'da devam |
| Precipitation | Kamera çevresinde yakın/uzak yağmur ve kar hacimleri, late layer, instanced çizim |
| Cover | İki kademeli üstten derinlik haritası ile yağış siperi |
| Fog | Exponential Height Fog ve mevcut Ground Mist Setup |
| Surface | wetness, puddleFill, snowCoverage, snowDepth; yamalı ıslanma/kuruma ve kar |
| Puddles | Dinamik doluluk, yağmur halkaları ve rüzgâr dalgaları |
| Vegetation | Ortak bitki ailesi tepkisi: rüzgâr, mevsim, yaprak dökümü, kar, ıslaklık |
| Editor | Preview, Make Default, Reset, Simulate; önizleme kalıcı state'e sızmaz |
| Performance | measure:weather, smoke ve gate altyapısı |

### 2.1. Doğrulanmış temel sınırlamalar

- [worldEnvironment.ts](../../src/engine/environment/worldEnvironment.ts): WeatherPreset yalnızca clear, cloudy, rain, snow, fog seçeneklerine sahip.
- [weatherPresets.ts](../../src/engine/environment/weatherPresets.ts): mevcut preset'ler authored atmosfer üzerine göreli değişimler uyguluyor. Clear identity davranışı korunmalı.
- [precipitation.ts](../../src/engine/environment/precipitation.ts): yağış iki bağımsız normalize kanal (rain ve snow); geçiş sırasında birlikte bulunabiliyor.
- [WorldEnvironmentController](../../src/engine/environment/worldEnvironmentController.ts), [environmentResolve](../../src/engine/environment/environmentResolve.ts) ve [WES schema](../../src/features/world-environment/schema.ts) genişletmenin ilk incelenecek noktalarıdır.
- [Precipitation render](../../src/features/precipitation/render.ts) ve [late layer](../../src/render/pipeline/lateLayer.ts) mevcut yağış çizim stratejisinin sahipleridir.
- Mevcut sürekli gün döngüsü olmaması yönündeki karar değiştirilmemelidir; otomatik hava akışı simülasyon zamanı üzerinden çalışabilir, gün döngüsü ayrı bir karardır.
- Mevcut siper sözleşmesinde ağaçlar yağış siperi sayılmıyor. Değiştirmek ayrı bir karardır. Terrain kar yüksekliğinin collider'ı değiştirmemesi ve W8'in yüzey fiziği sahipliği korunmalıdır.

İlgili commit'ler: [atmosfer/bulut](https://github.com/emrtrn/Forge-WebGPU/commit/f092bc56816f8196952b0542d8da92a1cf578ef1), [W1](https://github.com/emrtrn/Forge-WebGPU/commit/49c76ce42df060b6d2c55dd750d6926bed13f08e), [W2](https://github.com/emrtrn/Forge-WebGPU/commit/f642867193d9ded81c6d2513d877bac54765e131), [W2b](https://github.com/emrtrn/Forge-WebGPU/commit/5c38a8449621676ac8e3b824e6807934abaa1268), [W3](https://github.com/emrtrn/Forge-WebGPU/commit/41247b8da0378f61558de715366dc33d55dad23c), [W5](https://github.com/emrtrn/Forge-WebGPU/commit/ce38ed27d3a80dad5ce3f33dace774590786aad1), [W6](https://github.com/emrtrn/Forge-WebGPU/commit/95e0ae502bdb5e0ccbdc7b65f2b0b3385fd4ddea), [bitki tepkisi](https://github.com/emrtrn/Forge-WebGPU/commit/b9608c878501bbf090bd64bd6a5d1bfcc16f03aa).

## 3. Meteorolojik veri modeli ve hava profilleri

Hava profili bir efekt sınıfı değildir. Atmosfer, bulut, yağış, sis, rüzgâr ve sıcaklık/nem gibi ortak kanalların düzenlenebilir birleşimidir. Bir olay birden fazla kanal içerebilir. Profil kimliği ile canlı çözümlenmiş durum birbirinden ayrılmalıdır.

| Grup | Önerilen profiller | Ayırt edici özellik |
|---|---|---|
| Açık | Clear, Fair, Partly Cloudy | Temiz atmosfer, güneş, değişken küçük bulutlar |
| Bulutlu | Cloudy, Mostly Cloudy, Overcast | Farklı örtü oranları, yumuşak ışık |
| Yağmurlu | Drizzle, Light Rain, Rain, Heavy Rain, Rain Shower | Tane boyu, düşüş hızı, süre ve uzamsal dağılım |
| Fırtına | Thunderstorm, Severe Thunderstorm | Cumulonimbus, şimşek, sağanak ve hamle |
| Karlı | Light Snow, Snow, Heavy Snow, Blizzard | Kar, savrulma, birikme ve görüş kaybı |
| Karışık/don | Rain and Snow, Ice Pellets, Freezing Rain, Hail | Birden fazla yağış kanalı ve farklı yüzey etkileri |
| Sis | Mist, Ground Fog, Fog, Dense Fog | Yükseklik, yerel hacim, görüş mesafesi |
| Rüzgâr | Windy, Gale | Yağış olmadan da güçlü rüzgâr |
| Kuru | Haze, Heat Haze, Dust Storm, Sandstorm | Aerosol, sıcaklık dalgalanması ve toz |

Bu yaklaşık 30 profillik öneri meteorolojik taksonomi değil, editörde kullanılacak görsel/oyun profilleri kütüphanesidir. Ağır yağmur ve sağanak aynı kavram değildir: biri şiddet, diğeri yağışın kesikli/zamansal karakterini belirtir. Tipi de yalnızca ağır kar değildir; kuvvetli rüzgâr ve görüş kaybı gerektirir.

Öncelikle mevcut beş profili kayıpsız temsil eden yeni model oluşturulmalı; sonra yeni profiller eklenmelidir. Fiziksel parametreler (°C, m/s, görüş mesafesi m, gerekiyorsa mm/h) normalize görsel ayarlardan ayrı tutulmalıdır. Gerçek dünya ölçüleri ile görsel katsayıların dönüşümü açık olmalıdır.

## 4. Procedural Cloud System

### 4.1. Bulut çeşitliliği

WMO International Cloud Atlas'ın on bulut cinsi, şekil kütüphanesinin görsel referansıdır. Yükseklik sınıfları iklime göre değişir; aşağıdaki gruplama orta enlemler için yaklaşık üretim sınıflandırmasıdır. Nimbostratus birden fazla yükseklik katmanına yayılabilir.

| Cins | Görsel karakter | Kullanım / önerilen temsil |
|---|---|---|
| Cumulus (Cu) | Pamuksu, belirgin ayrı kütleler | Parçalı bulutlu; 2.5D veya hacimsel |
| Stratus (St) | Alçak, düz gri örtü | Kapalı hava, çiseleme; tabaka |
| Stratocumulus (Sc) | Parçalı geniş, dalgalı örtü | Değişken bulut; tabaka/2.5D |
| Altocumulus (Ac) | Küçük kümeler | Orta katman, procedural desen |
| Altostratus (As) | Güneşi perdeleyen geniş katman | Orta katman, yarı geçirgen örtü |
| Nimbostratus (Ns) | Kalın, koyu, geniş örtü | Sürekli yağış, çok katmanlı |
| Cirrus (Ci) | İnce tüy/şerit biçimleri | Üst katman, 2D procedural |
| Cirrostratus (Cs) | İnce perde, hale olasılığı | Üst katman, 2D |
| Cirrocumulus (Cc) | Küçük dalgalı desenler | Üst katman, 2D |
| Cumulonimbus (Cb) | Büyük dikey gelişim, örs | Fırtına hacmi |

Cumulus congestus, örs, mammatus, lenticular ve benzeri oluşumlar ikinci aşama morfolojik varyasyon olarak ele alınabilir; bunların hepsi ayrı bir bulut cinsi değildir.

### 4.2. Katman modeli ve parametreler

- Yüksek katman: cirrus ve buz kristalli ince bulutlar, procedural 2D.
- Orta katman: altocumulus/altostratus, çok katmanlı 2D/2.5D.
- Alçak katman: cumulus/stratus/stratocumulus; hedef donanıma göre 2.5D veya volumetric ray marching.
- Fırtına: yerel, dikey gelişimli özel hacim ve yağış haritasıyla uyumlu gölge.
- Mevcut fBm Cloud Layer: düşük maliyetli seçenek ve geriye uyumluluk yolu.

Her katman cloud type, base altitude, thickness, coverage, density, shape scale, erosion/detail, wind speed/direction, evolution rate, scattering, self-shadowing ve ground shadow özellikleriyle temsil edilebilir. Dünya koordinatında tutarlı hareket, seed, layer blending, güneş/ay yönü, atmosfer perspektifi ve zamanlı biçim değişimi önemlidir.

### 4.3. Hacimsel bulutlar

Hibrit model tercih edilmeli; tüm bulut katmanları pahalı 3D ray marching kullanmamalıdır. Nubis yaklaşımı referans olarak incelenmeli: procedural yoğunluk, weather map, temel şekil ve erosion noise, yönlü ışık saçılması, gölgelenme, fırtına hacimleri. Forge için doğrudan aynı algoritma veya maliyet varsayılmaz.

İlk teknik prototip tek alçak bulut katmanı, güneş yönüne bağlı ışık, düşük çözünürlüklü render/composite ve sabit sahne ölçümlerinden oluşabilir. Temporal reprojection kullanılırsa kamera kesintisi, hızlı bulut hareketi, şimşek ve geçmiş tamponu invalidation davranışları test edilir. Bulut gölgeleri arazi, bitki, yollar ve yapılarda dünya konumuna göre hareket etmelidir. PMREM/Sky Light capture mevcut hız sınırını korumalıdır.

**Görsel kabul:** Açık/parçalı, kapalı, gün batımı, yüksek bulut, yağışlı nimbostratus ve fırtına ayrı ayrı tanınabilmeli; bulutlar tek bir noise deseninin renk değişimi gibi görünmemelidir.

## 5. Advanced Precipitation

| Tür | Görsel davranış | Çevresel sonuç |
|---|---|---|
| Drizzle | İnce, küçük damla | Yavaş ıslanma |
| Rain | Hızlı uzayan damla, sıçrama | Islaklık, birikinti, halka |
| Snow | Yavaş, düzensiz salınan tanecik | Kar örtüsü ve birikme |
| Rain and Snow | İki kanal eşzamanlı | Islak kar, ıslaklık |
| Hail | Sert, daha büyük tanecik, sekme | Geçici buz taneleri; hasar ayrı karar |
| Ice Pellets | Küçük, sert taneler | Buzlu/karışık yüzey |
| Freezing Rain | Yağmur görünümü | Uygun yüzey sıcaklığında glaze/buz |
| Graupel | Yumuşak kar peletleri | Geçici granüler örtü |
| Ice Crystals | Küçük ışıldayan kristaller | Hafif atmosferik efekt |

İlk aşamada drizzle, yağmur varyasyonları, kar varyasyonları ve karla karışık yağmur mevcut render yolu üzerinde çözülebilir. Dolu, ice pellets, graupel ve freezing rain ayrı görsel/yüzey gerekleri doğrultusunda eklenir.

Yağış profili: intensity, particle size/distribution, fall speed, opacity, wind influence, turbulence, visibility loss, splash, bounce, accumulation ve melting. Fiziksel yağış oranı ile ekranda görünen parçacık yoğunluğu ayrı ayarlanabilir olmalıdır.

Yerde savrulan kar, ağaçtan düşen yaprak ve daldan düşen kar [PG15](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#pg15)'te ayrı denemeler olarak kayıtlıdır; AWS-03 ve AWS-06 bunları yeniden tasarlamaz, oradaki sonucu kullanır.

### 5.1. Mesafe katmanları

1. Yakın: kamera çevresinde detaylı taneler; uygun yüzeylerde seyrek splash/sekme.
2. Orta: mevcut GPU-instanced yağış hacimleri; mesafe ve kalite ile yoğunluk ölçeği.
3. Uzak: dünyaya bağlı yağış perdesi (rain shaft), görüş ve ışık kaybı; uzaktaki fırtınanın görünmesi.

Mevcut yakın/uzak hacimler ve late layer korunur; uzak dünya perdesi ayrı temsil ekler. Kamera hareket ederken parçacıklar dünyaya sabit kalmalı, kamera ile taşınmamalı; shader precompile ve siper davranışı bozulmamalı. Her damla için CPU fizik veya collider testi yapılması hedef değildir.

Donanım açısından uygun yerde Three.js WebGPU compute örnekleri değerlendirilebilir; mevcut buffer gerektirmeyen instancing yolu ölçüm yapılmadan değiştirilmez.

## 6. Fog ve atmosferik parçacıklar

| Tür | Önerilen temsil ve tetikleyici |
|---|---|
| Mist / Ground Fog | Zemine yakın ince tabaka, nem ve uygun soğuma |
| Valley Fog | Vadi tabanı, çukur alanlar, sıcaklık inversiyonu temsili |
| Lake/River Mist | Su yüzeyi ve hava-su sıcaklık farkı / nem |
| Marine Fog | Denizden kıyıya taşınan nemli hava |
| Mountain Fog | Yamaç ve zirvelere tutunan bulut/sis |
| Dense Fog | Genel görüş mesafesini düşüren yoğun sis |
| Volumetric Fog | Yerel ışık saçılması, güneş huzmeleri ve gölgeler |
| Haze/Dust | Su damlası olmayan aerosol ve toz; ayrı optik parametre |

Mevcut Height Fog global temel olarak korunur; Local Fog Volume için dünya koordinatında maske/hacim, yumuşak kenar, yükseklik düşümü, hareket, yoğunluk, scattering ve extinction değerlendirilir. Farklı sis bileşenlerinin birleşiminde opaklık iki kez uygulanmamalıdır.

World Builder mevcut terrain yükseklik, vadi/çukur, su kıyısı, orman ve biome verisini sağlayabilir. Bu verinin gerçekten mevcut olup olmadığı ve sahibi uygulama öncesinde envanterlenmelidir. WES araziyi yeniden üretmez; yalnızca semantik alanları okur.

## 7. Storm System ve gelişmiş rüzgâr

Fırtına çok kanallı hava olayıdır: koyu hacimsel bulutlar, rain shaft, yoğun yağış, rüzgâr hamlesi, yıldırım, bulut içi şimşek, çevresel ışık, gök gürültüsü ve su/bitki tepkisi birlikte çalışmalıdır.

- Yıldırım: seed'li dallanan geometri, bulut içi/dışında ayrı temsil, süre ve parlaklık zarfı.
- Işık: atmosfer, bulut, sis, arazi, nesne ve su aynı olaydan beslenir; her çakmada shader veya PMREM yeniden derlenmez.
- Ses: olay konumuna bağlı gök gürültüsü gecikmesi (yaklaşık mesafe / ses hızı); yakın/uzak ses çeşitleri. Mevcut ses sistemiyle entegre.
- Fırtına yoğunluğu: bulutlanma → yaklaşma → doruk → zayıflama → yağış sonrası. Olaylar simülasyon zamanı ve seed ile tekrarlanabilir.
- Erişilebilirlik: şimşek parlaklığını/sıklığını azaltma, flash efektini kapatma; kapatıldığında hava durumu mantığı değişmemeli.

Rüzgâr bileşenleri: global wind, local wind, gust, turbulence, wind field, altitude wind, terrain influence ve storm wind. Tek ortak rüzgâr sorgusu; çimen, ağaç, yağış, bulut, toz, yaprak ve su yüzeyleri buna tutarlı tepki verir. Bulut katmanları irtifaya göre farklı rüzgâr kullanabilir. Ayrıntılı akışkanlar dinamiği veya CFD hedef değildir.

## 8. Atmosferik optik olaylar

| Olay | Koşul ve yaklaşım |
|---|---|
| Rainbow | Güneş gözlemcinin arkasında, karşı yönde yağış damlaları; kamera/güneş/yağış ilişkisi |
| God Rays | Bulut veya geometriyle kesilen ışığın sis/atmosfer saçılması |
| Sun/Moon Halo | Uygun buz kristalli ince bulut katmanı |
| Silver Lining | Bulut kenarında güneş yönüne bağlı ışık saçılması |
| Aurora | Gece ve uygun iklim/enlem veya sanatsal profil |
| Heat Distortion | Sıcak yüzey üzerinde konumsal optik dalgalanma; kontrollü screen-space efekt |

Bunlar temel hava ve bulut geliştirmesinden sonra ele alınabilir. Optik olaylar koşullu ve kullanıcı tarafından kontrol edilebilir olmalıdır. Gökkuşağı, hale ve aurora aynı fiziksel mekanizmanın varyasyonları değildir. Lens efekti ile dünya atmosferi birbirinden ayrılmalıdır.

## 9. Environment Response

Mevcut dört surface state kanalı korunmalıdır. Yeni kanallar ancak ilgili görsel ve sistem sahibi belli olduktan sonra eklenir.

| Kanal | Öneri |
|---|---|
| wetness / puddleFill | Mevcut yağış birikimi ve kuruma devam |
| snowCoverage / snowDepth | Mevcut kar birikimi, erime ve terrain yükselmesi devam |
| iceCoverage | Donan yağmur veya donma sonucu parlak/buzlu yüzey |
| frostCoverage | Kırağı, ince kristalli örtü |
| dewCoverage | Sabah çiyi, bitki ve yüzey parlaklığı |
| dustCoverage | Kurak hava ve rüzgâr sonrası kum/toz örtüsü |

Sıcaklık ve nemin kuruma/erimeye etkisi için önce mevcut surfaceCondition modeli, W8 sözleşmesi ve fizik örnekleyici incelenir. Geriye uyumlu default'lar ile eski seviyeler aynı kalmalıdır. WES görünür tepki üretir; araç/karakter sürtünmesi, iz, batma, çarpışma ve hasar ilgili fazların sahipliğinde kalır.

Vegetation: ortak plantResponse ve foliage yolu korunur; kırağı, buz, çiy veya güçlü rüzgâr ayrı opt-in tepkiler olabilir. Su: göl, nehir, okyanus ve puddle sistemleri yağış, rüzgâr, atmosfer ışığı ve gerektiğinde sis girdilerini okur. Su görünümünü veya ekosistem üreticilerini bu iş kapsamında baştan yazmak yoktur. Su seviyesi, taşkın, akıntı ve kıyı erozyonu ayrı araştırmadır.

## 10. Climate & Biome

İklim uzun dönem eğilimi, weather kısa dönem durumudur. World Builder'ın biome seçimi ile WES iklim profili arasında isteğe bağlı bağ kurulabilir. İklim profili yalnızca olasılık ve başlangıç koşulları sağlar; kullanıcı preset'i doğrudan seçebilir.

| Profil | Karakteristik hava |
|---|---|
| Temperate | Mevsimsel değişim, yağmur ve sis |
| Mediterranean | Kuru sıcak yaz, yağışlı dönem |
| Tropical | Yüksek nem, yoğun sağanak ve fırtına |
| Arid | Az yağış, sıcaklık dalgalanması, toz |
| Boreal | Soğuk uzun kış, kar |
| Alpine | Yükseklikle sıcaklık ve kar sınırı değişimi |
| Polar | Soğuk, kar ve savrulma |
| Oceanic | Nemli, değişken bulut, rüzgâr, yağmur |

Bu profil listesi Köppen iklim sınıflandırmasının birebir karşılığı değildir; sanatsal/oyun odaklı başlangıç kütüphanesidir. Parametreler: temperature range, humidity range, seasonal curves, weather probability, event duration, precipitation type, wind profile, fog probability, snow line, transition weights.

Otomatik hava seçimi seeded weighted state machine / basit geçiş tablosu ile başlayabilir. Profilin mümkün kıldığı fiziksel koşullarla uyumlu hava seçilmeli; sanatsal override desteklenmelidir. Gerçek zamanlı meteorolojik tahmin veya küresel atmosfer simülasyonu gerekmiyor.

## 11. Spatial Weather ve World Builder

Hedef: aynı dünyada eş zamanlı farklı hava bölgeleri; örneğin kasabada güneş, uzaktaki dağlarda kar, kıyıda sis ve yaklaşan fırtına.

- Weather Region: elle tanımlanan veya World Builder semantiğinden üretilen bölge.
- Weather Volume: yerel sis/yağış gibi hacim etkisi.
- Weather Map: dünya koordinatında yoğunluk, bulut örtüsü ve olay maskeleri.
- Weather Front: ilerleyen hava cephesi, olayın hareketi ve zamanla gelişimi.
- Local Weather Query: konum/zaman ile çevresel koşul sorgusu.
- Region Blending: çakışan bölgelerde deterministik ağırlıklandırma/öncelik ve yumuşak kenarlar.

World Builder iklim/semantik verinin üreticisi; WES canlı hava durumunun sahibi; render, bitki, su, materyal, ses ve fizik tüketicidir. Cell streaming sınırları hava sınırı olmamalı. Kamera dışındaki bölgeler için düşük frekanslı/analitik temsil tercih edilmeli. Yerel yüzey birikimi, oyuncu veya kamera bir hücreye ilk kez girdiğinde sıfırlanmamalı; seyrek bölgesel tarihçe veya deterministik zaman entegrasyonu gibi seçenekler ölçülerek seçilmeli.

İlk sürüm global WES + en az bir bağımsız yerel bölge ile doğrulanabilir. Tam uzamsal durum ve kalıcı yüzey geçmişi ayrı tasarım kapısı gerektirir.

## 12. Önerilen mimari

```mermaid
flowchart TD
    A[World Builder: terrain, biome, hydrology, regions] --> B[Climate profiles]
    B --> C[WES controller and resolved weather state]
    D[Authored weather profile / timeline / script] --> C
    C --> E[Sky and clouds]
    C --> F[Precipitation and fog]
    C --> G[Wind and storm]
    C --> H[Surface and vegetation response]
    C --> I[Water, audio and physics consumers]
    E --> J[WebGPU / TSL render pipeline]
    F --> J
    G --> J
    H --> J
```

Kavramsal TypeScript (mevcut API değildir; isimler ve sürümler tasarım sırasında kesinleştirilir):

```ts
interface AdvancedWeatherState {
  temperature: number;      // °C
  humidity: number;         // 0..1
  visibility: number;       // metres
  atmosphere: AtmosphereState;
  clouds: CloudLayerState[];
  precipitation: PrecipitationState;
  wind: WindState;
  fog: FogState;
  storm: StormState;
  surface: SurfaceCondition;
}
```

- Authored config, live state, resolved render inputs ve save state ayrı kalmalı.
- Mevcut WorldEnvironmentServiceKey ve SDK tüketicileri için uyumluluk adapter'ı düşünülmeli. SDK snapshot, schema migration, import/export ve A7 save/restore sözleşmeleri kontrol edilmeli.
- Eski preset ve intensity davranışı korunur; yeni kanallar nötr varsayılanlarla eklenir. Schema/asset versiyonu mevcut repository politikasıyla belirlenir.
- Geçişlerde tek yetkili resolved state kullanılır. Yağış, ışık, rüzgâr ve sis ayrı eğrilerle ama aynı simülasyon saatiyle çözülür.
- Pause, time jump, editor preview, interruption, save/load, seed ve farklı tick hızları deterministik davranmalı.
- Feature/render bağımlılık sınırları ihlal edilmemeli. Render katmanı feature modüllerini doğrudan import etmek yerine mevcut service/sync yollarını kullanmalı.
- Genişletme gerekmedikçe yeni actor singleton eklenmemeli; mevcut Cloud Layer ve WES sahipliği korunmalı.

## 13. World Environment Studio (editör)

Mevcut Details/Preview üzerine aşamalı geliştirme; ayrı stüdyo paneli gerekip gerekmediği kullanıcıya sunulmalıdır.

| Bölüm | İşlev |
|---|---|
| Weather Profiles | Profil seçme, düzenleme, kopyalama, kaydetme, intensity ve geçiş süresi |
| Time & Climate | Saat, mevsim, sıcaklık, nem, iklim profili, seed |
| Cloud Layer Editor | Katman, tür, yükseklik, kalınlık, coverage, density, erosion, hareket ve gölge |
| Precipitation & Fog | Tür, şiddet, tane, görüş, yerel sis |
| Storm & Wind | Olay süresi, şimşek, hamle, ses ve flash azaltma |
| Weather Timeline | Anahtar noktalar, senaryolar, play/pause/scrub, tekrar |
| Region Editor | Harita üzerinde sınırlar, öncelik, blend, hareket ve debug overlay |
| Surface Simulation | Islaklık/kar/birikinti ve yeni kanalların zamanla gelişimi |
| Performance | CPU/GPU süreleri, kalite profili, pass durumu, kaynak sayısı |

Preview, Make Default, Reset ve Simulate davranışları korunmalı. Önizleme level'ı dirty yapmamalı, authored state ile live state karışmamalı, undo/redo atomik olmalı. UI görünümü gerçek sahne üzerinde test edilmeli. Basitleştirilmiş kontroller ile ileri parametreler ayrılmalı.

## 14. WebGPU performans stratejisi

Öneri tablosu; henüz ölçülmüş sonuç veya var olan kalite profili isimleri değildir. Mevcut qualityProfiles.ts ile eşleştirme yapılır.

| Özellik | Low | Medium | High | Ultra |
|---|---|---|---|---|
| Procedural 2D clouds | Var | Var | Var | Var |
| Çok katman | — | Var | Var | Var |
| Volumetric clouds | — | — | Sınırlı | Gelişmiş |
| Cloud shadows | — | Basit | Var | Gelişmiş |
| Height fog | Var | Var | Var | Var |
| Local fog | — | Var | Var | Var |
| Volumetric fog | — | — | Bütçeli | Gelişmiş |
| Precipitation | Düşük | Orta | Yüksek | Yüksek |
| Splash / bounce | — | Sınırlı | Var | Var |
| Optical effects | — | Seçili | Var | Var |

Önce baseline, sonra özellik başına artımlı ölçüm. Volumetric pass için düşük çözünürlük, adaptif ray steps, empty-space skipping, temporal reprojection ve gerekirse mavi gürültü; tümü test ve ölçüm şartıyla. Gereksiz render target ve texture/sampler kullanımından kaçınılmalı. Daha önce ocean shader'ında texture limiti nedeniyle çizim sorunu yaşandığı göz önünde bulundurulmalı; limitler hedef adaptörlerde sorgulanmalı.

Mevcut WebGL2 yolu destekleniyorsa ortak state davranışı korunmalı, hacimsel/compute özelliklerine açık fallback sağlanmalı. Yeni profillerin ilk etkinleştirilmesinde pipeline compile spike olmaması hedeflenmeli. Shader çeşitleri profil sayısına göre çoğalmamalı.

Mevcut npm run measure:weather; sabit kamera, yürüyüş/sürüş, clear/rain/snow/overcast/storm/volumetric fog, gece, yoğun foliage ve şehir senaryolarıyla genişletilir. DPR/çözünürlük, donanım, backend, median GPU time, p95 frame time, shader/pipeline count, memory peak ve pass count kayıt altına alınır. 60 FPS için 16.67 ms tüm kare bütçesidir; WES'e ayrılacak pay mevcut ölçümlerden sonra kullanıcıyla belirlenmelidir.

## 15. Önerilen çalışma paketleri (geçici AWS numaraları)

W8/W9 mevcut Faz W planında kalır. Yeni işin başlatılması ve paralel yürütülmesi mevcut planın bağımlılıklarıyla birlikte kararlaştırılmalıdır. Her paket kendi test, editör kontrolü, görsel kabul ve performans çıktısını içermelidir.

| Paket | Kapsam | Çıkış / kabul |
|---|---|---|
| AWS-01 Weather Core | Ortak meteorolojik model, preset kütüphanesi, uyum ve API | Eski 5 preset aynı görünür; save/restore ve geçiş testleri |
| AWS-02 Advanced Clouds | Morfoloji, çok katman, bulut gölgeleri, hareket | Referans bulut tipleri ayırt edilir; fBm fallback |
| AWS-03 Precipitation | Çiseleme, karışık yağış, dolu vb.; rain shaft, splash | Tane hareketi, siper ve yüzey tepkisi tutarlı |
| AWS-04 Fog & Atmosphere | Ground/valley/lake/marine fog, haze, yerel hacimler | Semantik maskeler ve yumuşak geçiş |
| AWS-05 Volumetric Atmosphere | Hacimsel bulut ve sis, ışık huzmesi, kalite modları | Görsel prototip ve GPU bütçesi kabulü |
| AWS-06 Storm & Wind | Yıldırım, gök gürültüsü, hamle, fırtına senaryoları | Ortak ışık/rüzgâr olayı, flash azaltma |
| AWS-07 Climate & Spatial | İklim profili, weather region/front, World Builder | Birden fazla bölge, deterministik yerel sorgu |
| AWS-08 Environment Response | Buz, kırağı, çiy, toz; su/bitki entegrasyonu | W8 ve su/bitki sözleşmeleriyle uyum |
| AWS-09 Environment Studio | Bütünleşik editör, timeline, region debug, optik olaylar | Önizleme, undo, save, performans ve son görsel kabul |

Öncelikli ilk üç iş: AWS-01, AWS-02, AWS-03; AWS-04 erken paralel değerlendirilebilir. AWS-05 için önce küçük teknik deney ve donanım ölçümü; AWS-07 için yerel state sahipliği erken tasarım kararı. Editör ve testler son pakete bırakılmamalıdır.

## 16. Kabul kriterleri ve test matrisi

Aşağıdaki etiketler öneridir, mevcut HV test kodlarının yerine geçmez.

| ID | Kabul ölçütü |
|---|---|
| AWV-01 | Eski level'lar, clear identity, beş legacy preset, import ve SDK davranışı korunur |
| AWV-02 | Geçiş kesildiğinde sıçrama olmaz; pause/save/load ve farklı tick hızları aynı mantıksal sonucu verir |
| AWV-03 | Bulut tipleri, katmanlar, rüzgâr ve gölgeler görsel olarak ayırt edilir; kamera çevrilince desen kopmaz |
| AWV-04 | Yağış türleri farklı görünür; çatı altında mevcut siper kuralları sürer; yağış bitince yüzey bir anda kurumaz |
| AWV-05 | Yerel sis arazi/su semantiğine uyar, hacim kenarları ve cell sınırları görünmez |
| AWV-06 | Fırtına ışığı ve sesi tek olaydan gelir; flash azaltma çalışır |
| AWV-07 | Bitki, yağış, bulut ve su ortak rüzgâr alanına tutarlı tepki verir |
| AWV-08 | Aynı sahnede iki hava bölgesi; uzaktan yağış görünür, sınır geçişi yumuşaktır |
| AWV-09 | Preview authored level veya Play state'e sızmaz; Reset, Make Default, undo/redo çalışır |
| AWV-10 | İlk etkinleştirme compile spike oluşturmaz; kaynak/pipeline sızıntısı yok; quality fallback çalışır |
| AWV-11 | Ölçülen GPU/CPU bütçesi kullanıcıyla belirlenen hedef içinde; baseline ile raporlanır |
| AWV-12 | W8 yüzey fiziği, vegetation response, su, terrain collider ve mevcut gate regresyonu yok |

Görsel kabul sahneleri: çayırda parçalı cumulus ve hareketli gölge; dağda yüksek bulut/kar; göl kıyısında sabah sisi; ormanda ışık huzmeleri; şehirde yağmur ve ıslak asfalt; kıyıda marine fog; uzak fırtına ve yaklaşma; gece şimşek; yağış sonrası kuruma; sıcak kurak yol ve toz. Aynı kameradan before/after, yakın/uzak ve düşük/yüksek kalite karşılaştırmaları saklanmalı.

## 17. Kapsam dışı ve karar kapıları

Bu iş kapsamında tam meteorolojik tahmin, Navier–Stokes/CFD, gerçek dünya canlı hava servisleri, doğal afet/yıkım simülasyonu, su basması, kar çığı, fiziksel her damlanın simülasyonu, arazi ve procedural vegetation üreticilerinin yeniden yazımı hedef değildir.

Uygulama planından önce netleştirilecek konular: schema/asset yapısı ve SDK göç stratejisi; global/local state çözümleme; fiziksel birimlerin görsel ölçekle ilişkisi; target donanım/GPU bütçesi; hacimsel bulut tekniği; WebGL2 fallback; otomatik hava ve iklim kontrolünün kapsamı; local surface persistence; editor panel sahipliği; optik ve nadir yağış olaylarının ilk sürüm kapsamı. Var olan W ve diğer faz kararları kendiliğinden değiştirilmemelidir.

## 18. Claude/Codex için çalışma talebi

1. Önce güncel Rebuild Plan, Architecture, Faz W kayıtları, WES runtime/schema/SDK, cloud layer, fog, precipitation, surfaceCondition, render pipeline, kalite profilleri ve testleri okuyun. Bu belgede adı geçen yolları güncel main ile doğrulayın.
2. Mevcut/eksik/çakışan özellik envanteri çıkarın. Mevcut W8/W9 ve Faz 7/8, procedural vegetation, World Builder sahiplik sınırlarını belirleyin.
3. AWS paketlerini mevcut plan diline uygun numaralandırın; bağımlılıkları, veri sözleşmelerini, migration ve fallback kararlarını, dosya sahipliklerini, ölçüm ve kabul kapılarını içeren ayrı bir uygulama planı önerin.
4. Kodlamadan önce açık kararları kullanıcıya sunun. Her teknik deneyin başarı/başarısızlık kriterini belirleyin. Mevcut sistemi sil baştan yazmayı varsaymayın.
5. Onay sonrası küçük dikey dilimler hâlinde uygulayın: her dilimde görsel karşılaştırma, ilgili unit/smoke testleri ve gerçek GPU ölçümü; sonunda mevcut gate.
6. Kullanıcı görsel kabulü olmadan görsel aşamaları tamamlandı işaretlemeyin. İlgili ana plan ve mimari dokümanlarını proje kurallarıyla güncelleyin.

## 19. Araştırma referansları

Dış referanslar mevcut teknolojinin birebir Forge uyarlaması veya ölçülmüş sonuçlar olarak değil, ileri inceleme ve görsel hedef kaynakları olarak kullanılmalıdır.

- [WMO International Cloud Atlas](https://cloudatlas.wmo.int/en/home.html) — bulut cinsleri ve meteorolojik sınıflandırma.
- [Guerrilla Games: Nubis](https://www.guerrilla-games.com/read/nubis-authoring-real-time-volumetric-cloudscapes-with-the-decima-engine) — gerçek zamanlı procedural volumetric cloudscapes.
- [Guerrilla Games: Nubis³](https://www.guerrilla-games.com/read/nubis-cubed) — gelişmiş bulut hacimleri.
- [Unreal Engine: Volumetric Clouds](https://dev.epicgames.com/documentation/en-us/unreal-engine/volumetric-cloud-component-in-unreal-engine) — katman, ışık ve gölge mimarisi.
- [Unreal Engine: Local Fog Volumes](https://dev.epicgames.com/documentation/en-us/unreal-engine/local-fog-volumes-in-unreal-engine) — yerel sis.
- [Unreal Engine: Volumetric Fog](https://dev.epicgames.com/documentation/en-us/unreal-engine/volumetric-fog-in-unreal-engine) — hacimsel ışık saçılması.
- [Three.js WebGPU examples](https://threejs.org/examples/) — compute, TSL ve render tekniği referansları.
- Görsel hedef: Red Dead Redemption 2 (dinamik atmosfer ve doğal geçişler), Horizon Forbidden West (bulut ve fırtına görünümü). Görsel referanslar bu Markdown'a gömülmemiştir.

## 20. Nihai kapsam önerisi

WES; Sky Atmosphere, Cloud System, Precipitation, Fog, Storm, Wind, Climate ve Spatial Weather bileşenlerinin ortak yöneticisi olmalı. Surface, Vegetation, Water, Props, Audio ve Physics sistemleri ortak çözümlenmiş durumu okuyarak kendi sorumluluk alanlarındaki tepkiyi üretmeli. Atmosferik optik olaylar ve Environment Studio, bu çekirdeğin üstünde kontrollü biçimde geliştirilmelidir.

İlk hedef meteorolojik model, bulut çeşitliliği, yağış ve yerel sis; sonraki hedef hacimsel atmosfer, fırtına ve bölgesel hava. Böylece mevcut yatırımlar korunarak gerçekçi ve yaşayan bir procedural dünya elde edilebilir.

**İnceleme sınırı:** Bu belge 4 Aralık 2026 tarihli depo planı, ilgili kaynak kodları ve commit kayıtları üzerinden yapılan araştırmayı dokümante eder. Motor çalıştırılmamış, yeni GPU ölçümü veya görsel kabul testi yapılmamıştır. AWS adları, örnek veri yapıları, kalite seviyeleri, test etiketleri ve kapsam sırası öneridir; onaylanmış proje kararı değildir. Dış kaynaklar ileri okuma bağlantılarıdır; bu dokümantasyon işleminde tekrar açılıp doğrulanmamıştır.
