# ForgeWebGPU — Prosedürel nehir ekosistemi (PRE)

**v2.13 · 29 Aralık 2026 · Uygulama planı**

**Dünyalar değişti (29.12.2026)** · World Builder’da nehir artık haritayı bir kenardan karşı kenara geçiyor ve göle girmiyor, Coast kalktı. Ölçüm dünyaları (11, 37687, 1042 ve 2 km’lik ölçek dünyası 204) ile sabit kamera noktaları yenilendi. Bu tarihten önceki ölçüm ve çekimler eski dünyalara aittir, yeni koşularla sayı sayı karşılaştırılamaz. PRE-13e yeni bir taban ölçümüyle başlar.

**Teknik ilerleme** · A–G fazlarında 30/32 kutu (%93,8). Faz A–F tamamlandı. Kullanıcı Faz E’nin son görsellerini, PRE-14a’yı, PRE-06c / PRE-11e boyuna geçişlerini ve PRE-15 mevsimlerini 27.12.2026’da onayladı. Genel performans değerlendirmesi ve son kabul açık.

Kullanıcı 27.12.2026’da o ana kadar tamamlanan tüm nehir çalışmalarının görsel kabulünü verdi. Bu onay Faz A–D’yi, organik yatağı, sakin cep bitkilerini, dalga ve köpüğü ve 26 Aralık’taki nehir su çizgisi düzeltmelerini kapsar. Önceki satırlardaki bekleyen görsel onaylar bu tarihte kapandı. PRE-13e ve son kabul açık.

**Sıradaki iş** · PRE-13e · Kalite ayarı, ardından kapanış. PRE-13d 29.12.2026’da kapandı; kalan aşımlar ilerleme kaydının son satırında. [Faz çizelgesi](#fazlar) · [Kabul listesi](#kabul) · [İlerleme kaydı](#ilerleme-kaydı) · [Görsel dizini](#referanslar)

## 01 — Hedef ve kapsam

Oyuncu kıyıda yürürken suyun nereden aktığını, karşı kıyının nasıl değiştiğini ve hangi bölgelerin sığ olduğunu çevreden okuyabilmeli. Önce yatağın büyük şekilleri ve açık su, sonra ağaç ve kaya kümeleri, en son yaprak, çiçek, çakıl ve dal ayrıntısı kurulur. Her aşama farklı mesafelerden görülür. Tek bir güzel yakın çekim, bütün koridorun kabulüne yetmez.

### Dört ana kadraj

Görsel numaraları §16’daki yerel dosyalara aittir. Aşağıdaki yükseklikler çekim için başlangıç önerisidir. Faz A’da konum, bakış, FOV, saat ve çözünürlük sabitlenir. Ekosistem karşılaştırmalarında ışık ve su görünümü sabit tutulur. Su görünümü adayları §06.2’de aynı çevre koşullarıyla karşılaştırılır.

| Kod ve kaynak | Bakış ve sahne düzeni | Kabulde aranacak ayrıntı | Ret örneği |
|---|---|---|---|
| G0 · 00 · orman vadisi | Yaklaşık 50–100 m yukarıdan kıvrıma eğik bakış. Ön planda açık dönüş, uzakta ağaçların arasında daralan yatak. | İki yaka farklı derinlikte ağaç kütleleri oluşturur. Su koridoru dönüş boyunca izlenir. Açıklıklar uzakta da kalır. | Eş kalınlıkta iki ağaç sırası, aralıksız yeşil bant, uzak halkada aniden çıplaklaşan yaka. |
| G1 · 03 · kayalık orman deresi | Kıyıdan 1,6 m, yatağa çapraz. İri anakaya bir yanda baskın, karşıda alçak bitki ve kırık kaya grubu. | Ana kütleden tekil kayaya, gömülü taşa ve çakıl diline ölçek geçişi. Ortada kesintisiz akış, geride aralıklı iğne yapraklı silueti. | İki yana eşit saçılmış aynı boy taş, havada kaya, her yüzü kaplayan yosun, dar yatağı kapatan gövde. |
| G2 · 01 · botanik açıdan zengin sığ akarsu | Suyun 2–4 m üstünden akış boyunca. Yakın solda yaprak adaları, sağda derine uzanan saz lobu, geride kuru ot ve tekil ağaçlar. | Farklı boydaki saz kümeleri içeri girip çıkar. Yüzen yapraklar arasında su görünür. Açık geçit kıvrılarak sürer. | Simetrik çit, ana akışı örten nilüfer halısı, suyun üzerinden kopan yapraklar. |
| G3 · 02 · geniş doğal nehir vadisi | Su hizasının 0,25–0,5 m üstünden, vadi eksenine doğru. Yakında tekil beyaz çiçek, ortada kesik çiçek adaları, uzakta yamaç açıklığı. | Suyun altındaki yapraklar akışa uzanır. Çiçek başları yüzeyin üzerinde, aralarında çıplak taşlar ve açık bir akış yolu kalır. | Kuru çayır çiçeği görünümü, eş aralıklı beyaz noktalar, ters yatan yapraklar, uzakta parlayan tek renk şerit. |

G1’in açık, kayalık düzeni ile **14** numaralı gölgeli, yosunlu Forest Creek ayrı testlerdir. G2’deki sakin cep ile G3’teki yönlü akarsu aynı dağılım ayarıyla çözülmez. İç ve dış kıyı farkı **17, 21 ve 26** üzerinden ayrıca değerlendirilir.

### Değişmezler

- **Ekosistem ve su bağımsız ayarlanır.** Profil, katman, aç/kapat ve bitki yoğunluğu değişiklikleri mevcut yatağı ve su parametrelerini korur. Kullanıcının 20.12.2026 kararıyla doğal yatak geometrisi ve su görünümü, §06.1 ve §06.2’de ayrı uygulama işleri olarak kapsama alındı. Yeni yatak ekosistem kapalıyken de çalışır. Eski kayıtlar kendi verileriyle açılır ve yeni üretim davranışı açık bir yeniden üretim veya düzenleme işlemiyle uygulanır.
- **Mevcut dünya korunur.** Yüzey.8 kapsamında mevcut nehir koridorunun genişliği, derinliği ve kıyı biçimi geliştirilebilir. Mevcut kol bağlantıları, şelaleler, korunan geçişler ve kullanıcı düzenlemeleri üretime girdi olur. Yeni ada veya yan kanal topolojisi Faz H kapsamındadır. Dinamik taşkın, tortu ve fiziksel akış simülasyonu ayrı kapsamdır. Göl, okyanus, ışık, sis ve kamera ayarları hedefe benzetmek için değiştirilmez.
- **Tek üretim yolu.** [PLE](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md), [bitki ve nesne üretimi](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md) ve mevcut foliage sistemi temel alınır. PAE ortak veri ve kural paylaşımını ifade eder. Ayrı bir dağıtım motoru, kayıt servisi veya Ocean uygulaması açılmaz.
- **Kanıt ayrımı.** §12’deki kod tespitleri `2edab45f` çalışma tabanına aittir. Yeni alanlar, eşikler ve dosya önerileri uygulama kararı bekler. [Mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md), [ana plan](FORGE_WEBGPU_REBUILD_PLAN.md) ve [depo kuralları](../../CLAUDE.md) geçerlidir. A–H harfleri bu belgenin çalışma sırasıdır.

## 02 — Ekolojik bölgeler ve nehir morfolojisi

Kanal genişliği, derinlik, akıntı, eğim, gölge, zemin ve nem nehir boyunca değişir. Yeni World Builder yatakları bu çeşitliliğin fiziksel karşılığını §06.1’deki yerel genişlik, derinlik ve enkesitlerle üretir. İki kıyıyı ayrı değerlendir. Bölgeler arasında türe göre değişen, yumuşak geçişli uygunluk maskeleri kullan.

| Bölge | Üretilecek içerik / kural |
|---|---|
| Riparian Zone | Söğüt, kızılağaç, çalı, eğrelti, çiçek ve yer örtücüler |
| Bank Zone | Nemli kıyı otları, açık kökler, kaya, organik kalıntı |
| Shallow Water Zone | Sazlık, su teresi, sığ su bitkileri |
| Submerged Zone | Akıntıya uygun su altı bitkileri, yosun, taban taşları |
| Main Channel | Açık akış koridoru · yalnız uygun koşullarda bitki ve kaya |
| Deposition Zone | Kum/çakıl bankı, öncü bitki ve dal birikimi |
| Backwater Zone | Korunaklı durgun ceplerde yüzen bitkiler ve sazlık |
| Floodplain Zone | Mevcut topoğrafya uygun olduğunda taşkın düzlüğü bitkileri |

### Yerel habitat türleri

- **Riffle** · Sığ, taşlık, görece hızlı akış. Çakıl, kaya ve dayanıklı su bitkileri.
- **Pool** · Derin ve genellikle görece sakin su cebi. Açık su ve kıyıya yakın topluluklar.
- **Run** · Sürekli yönlü akış. Akıntıyla hizalanan bitkiler ve açık kanal.
- **Backwater** · Durgun veya yavaş su cebi. Nilüfer ve su mercimeği için aday.
- **Point Bar** · İç kıvrımda oluşabilen kum/çakıl bankı. Öncü bitkiler.
- **River Island** · Mevcut nehir geometrisinde varsa adacık, çakıl ve genç kıyı bitkileri.

İç kıyıda birikim, dış kıyıda aşınma eğilimini yalnız uygun alüvyal kesimlerde kullan. Mevcut topoğrafya, kaya zemini ve kullanıcı ayarları önceliklidir.

## 03 — Su bitkileri ve yerleşim koşulları

§16’daki mevcut üreticilerden başla. Benzer gövde ve yaprak biçimleri için aynı üreticide farklı tarifler kullan. Tür, ışık, akıntı, derinlik ve zemini birlikte değerlendir.

| Tür / aile | Görsel karakter ve habitat |
|---|---|
| Ranunculus fluitans / akarsu düğün çiçeği | Akıntıyla uzanan ince, parçalı yapraklar · uygun bölgelerde beyaz yüzey çiçekleri |
| Fontinalis ve su yosunları | Taş yüzeyine tutunan küçük dallı yosunlar · taşlık akarsular |
| Callitriche / su yıldızı | Küçük yapraklı, yer yer yıldız biçimli yüzey rozetleri · sığ uygun akış |
| Potamogeton / su otu | Türüne göre uzun veya geniş yapraklar · uygun derinlik ve akıntı |
| Vallisneria / şerit yapraklı bitkiler | Taban köklü, akıntıyla eğilen uzun yaprak · görece sakin bölgeler |
| Nasturtium officinale / su teresi | Sığ su ve kıyıda alçak, yoğun yeşil örtü |
| Nuphar, Nymphaea / nilüfer | Yavaş, korunaklı su cepleri · hızlı ana kanalda varsayılan kapalı |
| Lemna / su mercimeği | Durgun ceplerde küçük yüzen kümeler · ana akışta varsayılan kapalı |

Kökleri gerçek tabana oturt. Taban bilinmiyorsa köklü bitki üretme. Yüzen yaprak ve çiçeklerde dalga takibini §12’deki K5 deneyiyle doğrula. Görünür taşma veya gömülme varsa katmanı kapat.

## 04 — Kıyı bitkileri, ağaçlar ve çalılar

| Bitki ailesi / örnek | Görsel karakter ve kullanım |
|---|---|
| Phragmites / kamış | Uzun gövde, yaprak, başak · uygun sığ kıyı kümeleri |
| Typha / hasır otu | Kahverengi silindirik başak · sakin sığ su |
| Carex ve Juncus / saz ve nemli zemin otları | Farklı yüksekliklerde kavisli yaprak kümeleri |
| Equisetum / atkuyruğu | Segmentli ince gövdeler · nemli uygun zemin |
| Eğrelti otları | Gölgeli dere ve orman kıyıları |
| Caltha palustris / bataklık çiçeği | Sarı çiçekler · nemli kıyı |
| Mentha aquatica / su nanesi | Alçak çiçekli kümeler |
| Iris pseudacorus / su süseni | Yüksek yaprak ve sarı çiçekler · uygun sulak kıyı |
| Petasites / geniş yapraklı kıyı bitkileri | Geniş yapraklar ve yoğun örtü |
| Salix, Alnus, Populus | Söğüt, kızılağaç, kavak · biyoma uygun ağaç profilleri |
| Kıyı çalıları | Genç söğütler ve uygun yerel çalı türleri |

Yer örtücülerden geniş yapraklı bitkilere, sazlığa, çalılara ve ağaçlara doğru katmanlar kur. Her seviyede boy, renk, yaş, yaprak yoğunluğu, çiçeklenme, kuruma, rastgele faz ve gövde eğimi çeşitlendirilmeli. Kıyı boyunca aynı boydaki kamışların düzenli sıralanması önlenmeli.

Mevcut Tree Generator için yalnız gerekli olduğunda suya eğilen gövde, asimetrik taç, sarkan dallar, nem toleransı ve açık kök parametreleri ekle. Açık kökleri zemine uyumlu üret. Tüm ağacı yüzdürme veya mevcut ağaç sistemini değiştirme.

## 05 — Ortak üretici aileleri ve Environment Props

| Üretici ailesi (kavramsal) | İçerik / yeniden kullanım |
|---|---|
| Reed / Rush | PLE saz ve kamış üreticilerini kullan · akıntı ve kıyı maskesi ekle |
| Ribbon Plant | Vallisneria, şerit yapraklı akarsu bitkileri · POE deniz çayırıyla ortak morfoloji |
| Branching Aquatic Plant | Ranunculus, Potamogeton ve benzeri dallı gövdeler |
| Surface Leaf / Floating Cluster | PLE nilüfer ve su mercimeği üreticilerini yeniden kullan |
| Attached Moss / Cover | Kaya yüzeyine tutunan yosun ve ince örtüler |
| Riparian Ground Cover | Mevcut çimen, eğrelti, çiçek ve geniş yapraklı üreticiler |
| Riparian Tree Presets | Mevcut ağaç/çalı sistemiyle kıyı varyantları |
| Rock / Pebble | Mevcut rock üreticisi · yuvarlaklık, aşınma, tabana oturma varyantları |

Ana kütleleri iri kayalar ve devrilmiş gövdelerle kur. Yuvarlak taşlar, çakıl yatakları, yosun, sürüklenmiş odun, açık kökler, küçük dallar ve yaprak birikintileri çevrelerindeki geçişi tamamlar.

Önce ana nesneleri seç. Uygun zemin ve akış varsa kayaların korunaklı tarafında dal veya tortu birikimine daha fazla ağırlık ver. Bu görsel kural su akışını değiştirmez. Her grubun minimum mesafesini, ayak izi çakışmalarını, yüzey normalini, gömülme oranını ve korunan alanları kontrol et.

## 06 — Landscape ve nehir morfolojisi

Kıyı materyalleri mevcut Landscape üzerinden yönetilir. Islak toprak, aşınmış kil, yuvarlak nehir çakılı, nemli kum, yosunlu kaya, dip tortusu, açık toprak katmanları, organik zemin ve ana kaya yüzeyi önerilen malzemelerdir. Materyaller arasındaki geçişler kıyı mesafesi, eğim, nem, zemin ve düşük frekanslı gürültüyle yumuşatılır. Islaklık/roughness desteği varsa zemin üzerinde kullan. Su materyali adayları §06.2’de ayrıca incelenir.

Spline üzerindeki işaretli eğriliği §12.2’ye göre hesapla. Düz kesimde maske nötr kalır. Yalnız uygun zeminde dış kıyıda çıplak toprak ve açık kök, iç kıyıda kum, çakıl ve seyrek öncü bitkiler kullan. Maskeler arazi yüksekliğini değiştirmez.

Yol, köprü, araç geçişi, iskele, bina, kullanıcı tarafından yerleştirilen nesne ve korunan alanlar için ortak exclusion maskesi kullanılmalı. Ekosistem navigasyon, fizik veya araç geçişini istenmeden engellememeli. Büyük topoğrafik değişiklik, gerçek tortu simülasyonu ve dinamik taşkın ayrı kapsamdır.

<a id="dogal-nehir-yatagi"></a>

### 06.1 Organik yatak geometrisi ve değişken kanal genişliği (Yüzey.8 / PRE-06d)

**Başlangıç durumu · 20.12.2026.** [randomWater.ts](../../src/engine/worldbuilder/randomWater.ts) dünya boyutuna göre nehir başına tek `width`, `bedDepth` ve `surfaceDepth` seçiyor. [briefTerrain.ts](../../src/engine/worldbuilder/briefTerrain.ts) normal tabanı `surface - (bedDepth - surfaceDepth)` ile oluşturuyor. Göl ağzında sığ eşik istisnası var. [temporarySteps.ts](../../src/engine/worldbuilder/build/temporarySteps.ts) bütün spline noktalarına aynı `course.width` değerini yazıyor. [riverCourse.ts](../../src/engine/worldbuilder/riverCourse.ts) boyuna kotu ve şelaleleri, K6 gerçek ıslak sınırı çözüyor. Bu altyapı uzun kesimlerde benzer genişlikte, düz tabanlı bir kanal üretebiliyor. §02’nin habitat sınıfları ve PRE-06c’nin profil karışımı kendi başlarına yatak şekli üretmiyor.

**Hedef.** [Ana planın Yüzey.8 işi](FORGE_WEBGPU_REBUILD_PLAN.md#yuzey-8) ortak bölgesel arazi detaylandırmasını kullanarak makro nehir hattını doğal bir yatağa dönüştürür. Nehir boyunca geniş ve dar kesimler, derin cepler, sığ taşlık geçişler, değişken kıyı eğimleri ve su altında devam eden çakıl rafları birbirine bağlanır. Su kotu akış yönünde tutarlıdır. Derinlik, gerçek taban kotuyla değişir.

| Kesim | Enkesit ve boyuna şekil | Su ve ekosisteme yansıması |
|---|---|---|
| Run / akış koridoru | Daralıp genişleyebilen, derin ekseni ötelenebilen devamlı kanal | Açık akış çizgisi, taş ve bitkiler için yeterli geçiş |
| Riffle / sığ geçiş | Genişleyebilen, tabanı yükselen düzensiz çakıl ve taş rafı, aralarında ıslak oluklar | Okunur sığlık, yerel hızlı akış etkisi, taşla ilişkili yüzey hareketi |
| Pool / derin cep | Boyuna kademeli çukurlaşma, kıvrıma uygun derin eksen ve yan sığlıklar | Derin merkezde açık su, kıyılarda sığ habitat |
| İç / dış kıvrım | Uygun alüvyal iç kıyıda su altında süren alçak Point Bar, dışta daha derin kesit ve daha dik kıyı | Açık çakıl dili, asimetrik su çizgisi, dış kıyıda kökler |
| Geniş sakin kesim / Backwater | Ana kanala bağlı yanal girinti ve raf, uygun düşük eğimde kontrollü genişleme | Sakin yüzey ve saz kümeleri, ana kanalın açıklığı |

**Üretim sırası ve ortak veri.**

1. Var olan hat, boyuna kot çözümü, yerel topoğrafya, eğim, jeoloji, kıvrım, kol birleşimi ve seed’den fiziksel yay mesafesine bağlı bir kesit dizisi türet. Başlangıç `width` ve `bedDepth` değerlerini nominal ölçek olarak kullan. Her kesitte sol/sağ genişliği, yerel derin ekseninin yeri ve kotu, sığ raflar, kıyı kotu ve şev geçişini tanımla. Daralma ve genişlemeyi birbiriyle ilişkili, yumuşak geçişlerle üret. Referans 20, 21, 22, 23, 25 ve 26’daki çeşitlilik profil ve topoğrafyaya göre değişir. İlk denemeden önce profil başına anlamlı genişlik/derinlik aralığı, geçiş uzunluğu ve korunan asgari kanal açıklığını metre cinsinden kaydet.
2. Makro kazı ve yerel ince ayrıntıyı aynı kesit dizisinden hesapla. Bölgesel örnekleme aralığı yatak çukurlarını, çakıl rafını, küçük sığ olukları ve kıyı kırıklarını çözebilsin. Düşük eğimde geniş sığlık, uygun kaya yatağında dar ve dik kenarlar kullanılabilir. En ince ayrıntı taş, materyal ve normal haritasının ölçeğine göre paylaşılır. Kesitler arası ve tile sınırında tek, kesintisiz taban üret.
3. Yerel genişlik ve kot bilgisi mevcut terrain, spline, River şeridi ve su sorgusuna ulaşsın. Islak sınır ve derinlik, son tabanın su kotuyla kesişiminden örneklensin. K6’nın kıyı düzeltmesi, düşü perdesi ve göl eşiği davranışını yeni kesitlerle doğrula. Sabit `course.width` kullanan yol/köprü açıklığı, yerleşim, örtü, kaya, erozyon koruması ve ağız kararlarını yerel koridorla karşılaştırarak güncelle.
4. Geometri, boya, kıyı ıslaklığı, kostik, fizik, su altı görünürlüğü ve habitat aynı nihai taban ve yerel su kotunu okusun. Kamera LOD’u suyun fiziksel derinliğini, kıyı sınırını ve bitki kökünü değiştiremez. Habitat, yeni ıslak/kuru sınır ve derinliklerden yeniden hesaplanır. Görsel akışın mevcut nehir yönüyle uyumunu koru, daralma ve sığlık için yerel hız etkisini doğrula. Ekolojik hız tahmini fiziksel debi ölçümü olarak kullanılmaz.
5. Şelale dudağı ve ayağında, yan kol birleşiminde, göl/deniz ağzında, köprü ve geçitlerde kesitleri mevcut bağlantılara uydur. Kuru eşik, havada su, ters boyuna kot, üst üste su, yol dolgusuyla kapanan yatak ve istenmeyen geçiş kaybı kontrol edilir. Eski brief ve kayıtların davranışı, yeniden üretim, editör Undo/Redo ve yerel değişikliklerin kayıt biçimi uygulamada doğrulanır.

**Karşılaştırma.** İlk World Builder örneği Temperate River 37687 olsun. Yüzey.8’in PriWild kıvrımı, PriVillage köprüsü ve şelaleli kontrolüyle birlikte ikinci bir seed/profilde de dene. Her örnekte önce/sonra üstten kıyı çizgisi, boyuna kot ve derinlik grafiği, daralma, genişleme, sığlık, derin cep ve iç/dış kıvrım enkesitleri kaydedilir. Gerçek ıslak genişlik, maksimum/ortalama derinlik, sığ alan payı, derin eksen konumu ve çizilen taban–fizik farkı ölçülür. Tekrarlayan düzenli sinüs biçimi, kesitler arası sıçrama ve yapay paralel kıyılar görsel incelemede düzeltilir. Seed, profil ve arazi aynıyken yeniden üretim aynı sonucu verir. Kamera yürüyüşü, su hizası ve üstten görüntü ile §13’ün maliyet ölçümleri birlikte değerlendirilir.

<a id="su-gorunumu"></a>

### 06.2 Su yüzeyi ve kıyı geçişi (PRE-09c)

**Görsel referans · EnglandRPG.** Kullanıcının 20.12.2026’da paylaştığı dört kare ile [galeri göleti](https://github.com/SamG-Coder/EnglandRPG/blob/236f2631158f401035e35ee2c0189b66885bfe17/docs/images/pond.webp) sakin, geniş bir nehir kıvrımı için görsel hedef oluşturuyor. Yansımada gökyüzü ve karşı yaka okunuyor, dalgacıklar farklı ölçeklerde kırılıyor ve sığda görünür taban, nemli tortu ile saz kökleri su çizgisine bağlanıyor. Kaynak yerleşim bir gölettir. [Su tekniği](https://github.com/SamG-Coder/EnglandRPG/blob/236f2631158f401035e35ee2c0189b66885bfe17/docs/engineering/holding/pond.md) üç dalga eğim bandı, sığda azalan dalga eğimi, yaklaşık ilk 11,5 cm’de dip görünürlüğüne doğru yansıma ağırlığı geçişi ve ışın izlemeli yansıma/kırılmayı anlatıyor. [Kıyı çalışması](https://github.com/SamG-Coder/EnglandRPG/blob/236f2631158f401035e35ee2c0189b66885bfe17/docs/engineering/holding/pond-edge.md) ıslak zemin, tortu, ince kök ve kırık sapların gerçek su çizgisine oturmasını doğruluyor. Bu değerler görsel deney için referanstır. Forge’un akarsuyunda uygun geçiş mesafesi ve dalga ölçeği ölçülerek seçilir.

Forge’da [waterMaterial.ts](../../src/render/water/waterMaterial.ts) River için boyuna analitik dalga, derinlikten türetilen optik kalınlık, ekran görüntüsünden kırılma ve mevcut yansıma yollarını kullanıyor. [37687 Temperate River çekiminde](../../.forge-cache/pre04b-review/shots/37687-TemperateRiver-gravel-bank.png) daha homojen açık mavi yüzey, düzenli dalga çizgileri ve keskin kıyı geçişi dikkat çekiyor. Yansıma karşılaştırmasında [waterSsr.ts](../../src/render/water/waterSsr.ts) ekran dışındaki nesneleri kaybeder. Planar yansıma 21.12.2026’da nehirden kaldırıldı ([Y8-K8](FORGE_WEBGPU_REBUILD_PLAN.md#yuzey-8)).

**Uygulama temeli · mevcut Forge göl suyu.** 20.12.2026 tarihli kullanıcı kararıyla PRE-09c, görsel kabulü alınmış gölün [su materyalini](../../src/render/water/lakeMaterial.ts) ve [dalga hesabını](../../src/engine/water/lakeWaves.ts) ortaklaştırarak başlar. EnglandRPG, suyun doğallığı ve kıyı kompozisyonu için görsel hedef olarak kullanılır. Gölün çalışan görünümü ve ayarları, ortak parçaların çıkarılması öncesi ve sonrası aynı sahnede karşılaştırılır. Göl ve nehir aynı su optiği, dalga ayrıntısı ve filtreleme işlevlerinden yararlanır. Her su türü kendi geometri, hareket ve çevre verisini bu işlevlere sağlar.

| Mevcut göl işlevi | Nehre uyarlama |
|---|---|
| `waterColumn` (eski adı `lakeWaterColumn`) | Derinliğe ve optik yol uzunluğuna bağlı RGB soğurulma, saçılma, dip görünürlüğü ve kırılma. Kırılan ekran örneğini gerçek nehir kapsamı ve o noktadaki su kotuyla denetle. Kıyının kuru tarafı, su üstündeki nesne ve başka su gövdesi yanlışlıkla dip örneği olmasın. |
| `createLakeWaveNodes` | Farklı ölçekli geometrik dalgalar, derinliğe bağlı genlik sınırı ve kıyıda sönüm. Dalga fazını nehir şeridinin boyuna konumu, yerel yönü ve hızıyla ilişkilendir. Gölün buz hareketi göle özgü çağrıda kalır. |
| `waterMicroSlope` (gölde `lakeMicroSlope`) ve `filteredRoughness` | Döndürülmüş, bozulmuş ince dalga bantları, rüzgâr değişkenliği ve ekran piksel boyutuna göre filtreleme. Nehirde yerel akıntıya bağlı yön ve taşıma, farklı fazlar ve korunaklı sığlık etkisi ekle. |
| `waterPlanarColor` (eski adı `lakePlanarColor`, yalnız göl) | Uygun düzlemli kesimde açıya, dalga normaline, pürüzlülüğe ve kıyı derinliğine bağlı Fresnel yansıması. Environment / SSR / Planar yollarında aynı normal ve su sütunu hesabını kullan. Eğimli ve şelaleli kesimler kendi geçerli yansıma yollarını kullanır. |

Nehre özgü hareket için [riverRibbon.ts](../../src/engine/water/riverRibbon.ts) tarafından üretilen akış yönü, hız çarpanı, derinlik, hızlı su ve köpük verilerini incele. Mevcut şeritteki boyuna dalga fazı ile ortak dalga modelini uyumlu kıl. PRE-06d’nin yerel enkesitleri hazır olduğunda daralmada daha yönlü ve hızlı yüzey hareketi, geniş ve derin ceplerde daha sakin dalgalar, sığ taşlık geçişte düzensiz küçük dalgacıklar ve uygun kaya çevresinde yerel türbülans/köpük etkisi oluştur. Bu hareket mevcut akıntı yönüne ve gerçek zemin şekline dayanır. Yerel hız etkisi görsel bir yaklaşımdır. Su yüzeyindeki dalga takibi, kıyı ıslaklığı, kostik ve yüzen bitkilerin fazı ortak değerlendirilir. Su ve optik parametrelerin göl ve nehir için uygun aralıkları gerçek WebGPU karşılaştırmasında seçilir.

- **Mevcut (A0).** 37687 Temperate River kıvrımının aynı yatak, profil, saat, rüzgâr, FOV, yansıma modu ve kalite ayarlarıyla başlangıç kaydını al.
- **Aday A.** Gölün ortaklaştırılan su sütunu, derinlik ve yansıma/kırılma hesabını River’ın yerel su kotu ve ıslak sınırıyla kullan. Sığlıkta dip görünürlüğünü ve kıyı geçişini iyileştir. Kıyıya yaklaşan dalganın geometrik yüksekliği ve ince eğimleri yumuşakça sönsün. Açık suyun mevcut akışı sürsün. Kıyıda renk, geçirgenlik ve nem geçişini gerçek zeminle karşılaştır.
- **Aday B.** Aday A’ya gölden ortaklaştırılan çok ölçekli geometrik dalgaları, mikro dalgacıkları ve uzak mesafe filtrelemesini ekle. Bunları nehrin yerel akış yönü, hızı ve derinliğine uyarla. Korunaklı ceplerde yüzey hareketini azalt. Uzakta düzenli şerit ve titreşimi azaltmayı dene.
- **Yeni yatak kontrolü.** Seçilen adayı PRE-06d’nin daralan, genişleyen, derinleşen ve sığlaşan kesitlerine taşı. Daralma ve taş çevresindeki yerel akış hareketi ile sakin cep farkını önce tek başına, sonra tam kıyı ekosistemiyle karşılaştır. Şelale geçişi, taş çevresi köpüğü ve yüzen bitki hareketi uyumlu olsun.
- **Yansıma kontrolü.** Aynı su adayını, mümkün olan şelalesiz kontrol kesiminde Environment / SSR / Planar ile ayrı karşılaştır. Kamera aşağı döndüğünde ağaç ve kıyı yansımasının kaybını, hareketli ve sabit durumda yansıma kararlılığını ve GPU maliyetini kaydet. Şelaleli sahnede mevcut yansıma kısıtını ayrıca değerlendir.

İlk çekimlerde yatak ve çevre sabit tutulur. Su hizasında ve yukarıdan kıyıya eğik bakan iki açı ile sabit kamera ve kıyı yürüyüşünde karşılaştır. Sığda görünen taban, doğal dalga ölçeği, kıyıya oturan su çizgisi, açık sudaki yansıma, köpük ve kostik görsel olarak değerlendirilir. Görüntü kararlılığı ve §13 GPU maliyeti kayıt altına alınır. [EnglandRPG hareket deneyi](https://github.com/SamG-Coder/EnglandRPG/blob/236f2631158f401035e35ee2c0189b66885bfe17/tools/studio/check_pond_motion.py) karşılaştırılabilir su maskeleri ve eşleşen kamera koşulları için yöntem örneğidir. Ortaklaştırılan işlevler için gölün kabul edilmiş sabit ve hareketli çekimlerini aynı ayarlarla yeniden al. Açık su, buzlu görünüm, sığlık, yansıma ve kıyı hareketi gibi etkilenen göl davranışlarını kontrol et. Okyanusla paylaşılan kod değişirse ilgili okyanus karşılaştırmasını da yap. Kullanıcı aday görüntüyü değerlendirdikten sonra seçilen ayarlar ve ölçümler kaydedilir.

## 07 — River Habitat Analysis / Flow Awareness

| Veri / maske | Anlamı |
|---|---|
| River Distance | Merkez çizgisi boyunca yay uzunluğu / konum |
| Flow Direction | Akış yönündeki normalize yatay vektör |
| Flow Speed | Şemada ayarlanmış hız (m/s) ve varsa segment çarpanı |
| Water Depth | Gerçek su yüzeyi ve taban arasındaki fark |
| Bank Distance / Bank Side | İşaretli kıyı uzaklığı · akışa göre sağ/sol |
| River Width | Yerel kanal genişliği |
| Curvature | İşaretli merkez çizgisi eğriliği |
| Terrain Slope | Kıyı ve taban eğimi |
| Erosion / Deposition Potential | Görsel aşınma/birikim uygunluğu |
| Flow Shelter | Korunaklı su ceplerine uygunluk |
| Substrate | Kum, çakıl, kil, kaya veya mevcut zemin tanımı |
| Moisture / Light Availability | Nem ve gölgelenme/ışık uygunluğu |
| Exclusion Mask | Üretim dışı korunan alan |

Akış ve kot için §12.2 uygulanır. Önizlemede ayarlanmış hızı (m/s), yönü ve türetilmiş göreli etkiyi ayrı göster. Akış yönünü değiştiren ekolojik bir ayarla su görüntüsüne ters hareket üretme. Eksik taban verisi bilinmeyen derinliktir.

Aşağıdaki örnek matriste 0 kapalı, 1 az, 2 orta ve 3 yüksek uygunluğu gösterir. Değerler görsel tasarım için başlangıç ağırlıklarıdır.

| Aile | Durgun | Yavaş | Orta | Hızlı |
|---|---:|---:|---:|---:|
| Nilüfer | 3 | 2 | 0 | 0 |
| Su mercimeği | 3 | 1 | 0 | 0 |
| Kamış | 3 | 3 | 1 | 0 |
| Su teresi | 2 | 3 | 2 | 0 |
| Ranunculus | 1 | 2 | 3 | 2 |
| Şerit yapraklı bitki | 3 | 3 | 1 | 0 |
| Kaya yosunu | 2 | 3 | 3 | 3 |

Uygunluklar tür, ışık, zemin ve derinlik ile filtrelenir. Çok hızlı akışın tüm yosunlar için uygun olduğu varsayılmaz. Ana kanal tamamen doldurulmaz. Backwater ve diğer uygun sakin alanlar, yüzen bitki yerleşimi için önceliklidir.

### Dağılım algoritması

Önce gerçek örnek yoğunluğunu hesapla. `ρ = profil örneği/m² × kategori çarpanı × katman çarpanı`. §10’daki 0–100 değerleri yazar ayarıdır. Kural varlığı, yüzdeyi fiziksel yoğunluğa çeviren aralığı taşır. Ardından `uygunluk = D × F × S × M` hesaplanır. D derinlik, F akıntı, S zemin/eğim/ışık/nem, M yerel habitat ve boyama etkisidir. Her çarpan 0–1 aralığındadır. Tablodaki 0–3 ağırlıkları önce normalize edilir. Kümeleme aynı ortalama yoğunluğu mekânda yeniden dağıtır. Aynı çarpanı ikinci kez uygulama.

**Öncelik sırası** · Geçersiz veri, korunan alan, çarpışma güvenliği ve türe kesin yasak habitatlar her zaman önce gelir. Ardından kilitli örneklerin ayak izi, kullanıcı dışlaması ve silme, yerel boya, kıyı ve reach ayarları, profil varsayılanı değerlendirilir. Boya kesin yasağı aşamaz. Kilit ile dışlama çelişirse istisnayı sakla, üretimi durdur ve kullanıcıya göster. Bütçe yalnız kalan uygun adaylara uygulanır.

1. Habitat verisini ve exclusion maskelerini örnekle/cache'le.
2. Büyük ölçekli habitat yamaları oluştur. Düşük frekanslı gürültüyle doğal geçişler ve boşluklar tanımla.
3. Kaya, gövde ve ağaç gibi ana nesnelerin adaylarını deterministik olarak belirle. Çevre kuralları aynı adayları bağımsız hesaplayabilmeli, worker tamamlama sırasını beklememeli.
4. Tür/aile başına uygunluk ve kümelenme ağırlıklarını hesapla. Seeded aday noktaları oluştur.
5. Mesafe ve çakışma filtrelerini uygula. Akıntı yönünde uzanan kümeler için anizotropik dağılım kullan. Sağ/sol kıyı profillerini ayrı değerlendir.
6. Geometri/preset kimliği ve transform üret, tabana veya yüzeye oturt, instance gruplarına aktar.
7. Bütçeyi deterministik seçimle uygula. Ekosistem kapalıysa yalnız kendi ürettiği kaynakları kaldır.

Yoğun kümeler, seyrek geçişler, açık su ve tamamen boş bölgeler birlikte bulunmalı. Kıyıdan uzaklığa göre yoğunluk eğrisini her tür için ayrı tanımla.

## 08 — River Reach ve mekânsal üretim

**Reach**, kendine özgü profil, seed, zemin, akıntı etkisi ve iki yaka için ayrı ayarlar taşıyabilen nehir kesimidir. Örneğin taşlık üst bölge, gölgeli dere ve geniş sulak bölge farklı uzunluklarda olabilir. Sınırda profil ağırlıkları karışır. Dışlamalar ve kilitler korunur. Çizim hücresi ise görünürlüğü ve belleği yönetir. Reach birden fazla hücreye uzanabilir.

**Yerel güncelleme sözleşmesi** · Aday anahtarı için algoritma sürümü, nehir kimliği, kalıcı reach, katman veya stand, seed ve dünya ızgarası yuvasını kullan. Genişlik ve eğrilik seçimi etkileyebilir, sabit kalan adayın anahtarını değiştirmez. World Builder’ın ürettiği `p0/s0` gibi sıra tabanlı etiketler tek başına kalıcı bağ değildir. Bir kavşakta her kolun yay mesafesi ayrı izlenir.

- Değişen eski ve yeni sınırların birleşimini al. Kıyı genişliği, karışım mesafesi, küme ve nesne etki yarıçapı için gerekli komşuluk payını ekle. Kirlenen alanın dışındaki kimlik ve dönüşüm özetleri aynı kalır.
- Hücre sınırları yarı açık tutulur. Komşu adayları oku, yalnız sahip hücreye yaz. Eşitliği kalıcı anahtarla çöz. Dağıtım, aktör silinmesi ve yeniden yükleme farklı sıralarda denenir.
- Yeniden hesaplama aynı seed ile aynı sonucu verir. Yeni desen yalnız açık seed değişikliğinde oluşur. Profil değişiminde ilgili stand, bağlı çevre katmanları ve geçiş komşuları güncellenir. Eski şerit, maske veya profil sürümüyle dönen iş atılır.
- Kıyı fırçası verisi ile hat üzerindeki reach bağını ayrı sakla. Kaydırma, bölme, birleştirme ve ters çevirmede hangi bağların geçersiz kaldığını önizle. Hat değişince güncellenemeyen veriyi sessizce başka kıyıya aktarma.

### Boyuna profil geçişi · PRE-06c / PRE-11e

Nehirde ana profili seç, **Reaches** içinde alt kesimin uçlarını ve profilini belirle. **Reach Blend** iki uçta da uygulanan toplam geçiş uzunluğudur. Varsayılan 12 m, 0 keskin geçiştir. **Variation** 0 iken ortak katman ve stand tohumları korunur. Aynı dağılım tarifine sahip türler iki tarafta aynı adayları kullanır. Farklı yoğunluk veya aralık kullanan profiller kendi öbek düzenlerini korur.

[Kesim sahipliği](../../src/engine/water/ecosystem/riverReaches.ts) yalnız uçtan yarım geçiş uzunluğu içindeki adaylarda, 2,4 m ölçekli dünya koordinatı gürültüsünü (%58) ve konuma özgü çekilişi (%42) birleştirir. Bu değer yalnız sahip seçimi için yay mesafesini kaydırır. Bütün katmanlar, bağlı kökler, kilitler, yüzen örtü bütçesi ve önizleme aynı seçimi kullanır. Yarım açık aralıkta son etkin kesim önceliklidir. Komşu kesimlerin çizim hücreleri üst üste gelse de bir konumun tek sahibi vardır. Üretici rapor sürümü 2 oldu. Önceki sürümle karşılaştırma için tek profil raporlarını yeniden üret.

Derinlik, akış, kıyı uzaklığı, göreli kot, eğim, korunak, ada ve zemin boyası seçilen profilin gerçek aday konumunda değerlendirilir. İki profilin uygunluk aralıkları birleştirilmez. Nemli kıyı koşulları mevcut kot, mesafe ve zemin kurallarıyla korunur. Yatak, su, ışık ve GPU çizim yolu değişmez.

37687 deneme vadisinde üst sınır yay üzerinde 258,88 m, alt sınır 538,58 m, karışım 44 m. Aşağıdaki sıra Yüzey.8 kesitlerinden okunur. İlk kesit karışım alanında, devamı alt profildedir. Sıra sabit aralıklarla başka nehirlere uygulanmaz.

| Yay mesafesi | Kesit | En büyük derinlik | Yerel hız çarpanı |
|---:|---|---:|---:|
| 246 m | Taşlık sığlık | 0,70 m | 1,80 |
| 335 m | Derin cep | 1,73 m | 0,84 |
| 352 m | Açık akış | 1,05 m | 1,31 |
| 375 m | İki kol arasında çakıl bankı | 0,52 m | 1,80 |
| 387 m | Ana akışın yanında korunaklı cep | 0,80 m | 1,46 |

**Gidiş ve dönüş denetimi.** İlk ölçümde tüm sahnenin yüklü örnek sayıları eşleşmedi. [Foliage halkası](../../src/engine/world/foliageRing.ts) dönüşte uzak hücreleri bir süre tutuyor. Bu yüzden üç eş konumda 16 m çevredeki GPU gruplarını tür ve hücre bazında karşılaştırdık. Sabit yoğunlukta dönüşüm özetleri bire bir eşleşmeli. Seyreltme bandında yalnız aynı dönüşümlerin alt kümesine izin verilir. İki rota da geçti. Altı karşılaştırmada eşleşmeyen konum veya dönüşüm yok. Başlangıçta iki çiftte sırasıyla 29 ve 28 örnek, sınırda yalnız Mountain → Forest için iki eğrelti seyreldi. Son durakta sayı farkı yok. Yerel kayıt `.forge-cache/pre11e/stations.json`. Bu sayımlar yakındaki arazi örtüsünü de içeriyor.

## 09 — Bitki animasyonu

Nehirde su altı bitkileri akıntıyla yönlü eğilmeli, su üstündeki bitkiler rüzgâr ve uygun ölçüde akıntıya tepki vermeli. Su yosunları düşük genlikli hareket etmeli. Yüzen yapraklar mevcut yüzeyle uyumlu olmalı. Hareket bitki geometrisine veya materyaline uygulanır.

| Parametre | Kullanım |
|---|---|
| Stem Stiffness | Gövde sertliği |
| Leaf Flexibility | Yaprak esnekliği |
| Flow Alignment | Akıntı yönüne hizalanma |
| Root Anchoring | Kök noktasını sabit tutma |
| Max Bend | Tür başına maksimum eğilme |
| Flow Response | Akıntı etkisi katsayısı |
| Motion Phase | Instance başına farklı faz |
| Wind Influence | Su üstü rüzgâr etkisi |

Mevcut TSL/WebGPU yolunda yönlü eğilme, düşük genlikli salınım ve örnek başına fazı birleştir. Kökte yer değiştirme sıfırdır, etki uca doğru artar. Yaprak ters dönmemeli, komşu bitkiler aynı anda aynı açıyı almamalı. Görünürlük sınırlarına en büyük eğilmeyi dahil et. CPU’da her karede tek tek bitki güncelleme.

## 10 — Nehir ekosistemi profilleri

| Profil | Karakter ve ana içerik |
|---|---|
| Mountain River | Büyük kaya, taşlık yatak, yosun, seyrek kıyı bitkisi, hızlı akış |
| Forest Creek | Eğrelti, gölgeli kıyı, yosunlu kaya, gövde ve açık kök |
| Temperate River | Söğüt/kızılağaç, karma kıyı bitkisi, çakıl ve su altı bitkileri |
| [Mediterranean River](../../content/packs/starter/ecosystems/MediterraneanRiver.riverecosystem.json) | Kireçtaşı çıkıntıları, geniş çakıl bankları, zakkum, ardıç ve kuru otlar, dar nemli kıyı, sakin ceplerde sınırlı su altı bitkisi |
| Wetland River | Yoğun saz, bataklık çiçekleri, sakin ceplerde yüzen yapraklar |
| Braided River | Mevcut çok kanallı geometri destekleniyorsa çakıl adası ve seyrek öncü bitki |
| Vegetated Stream | Ranunculus, su teresi, su altı çayırları ve zengin kıyı örtüsü |

İlk üç profil Mountain River, Forest Creek ve Temperate River olarak Faz D’de birlikte değerlendirilir. Vegetated Stream ve Wetland River Faz E’de, Mediterranean ve uygun geometride Braided Faz F’de tamamlanır. Çok kollu geometri yoksa Braided için uygunluk uyarısı göster.

Aşağıdaki 0–100 değerleri editör için önerilen başlangıç ayarlarıdır. Gerçek yoğunluk hesabı §07’de açıklanır.

| Profil | Kıyı | Saz | Su altı | Yüzen | Ağaç | Kaya | Çakıl | Odun | Yosun |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Mountain | 30 | 10 | 25 | 0 | 20 | 95 | 85 | 20 | 45 |
| Forest | 95 | 25 | 45 | 5 | 90 | 80 | 35 | 80 | 95 |
| Temperate | 85 | 65 | 75 | 20 | 70 | 85 | 60 | 35 | 45 |
| Mediterranean | 45 | 35 | 20 | 5 | 30 | 90 | 95 | 20 | 15 |
| Wetland | 95 | 95 | 85 | 80 | 45 | 15 | 15 | 25 | 65 |
| Braided | 35 | 20 | 20 | 0 | 20 | 85 | 95 | 20 | 15 |
| Vegetated | 95 | 45 | 95 | 20 | 35 | 25 | 45 | 15 | 50 |

Profil geçişleri reach bazlı olabilir. Kullanıcı override'ı ile profil varsayılanı ayrılmalı. Yoğunluk 100 olsa dahi tür/habitat kısıtları ve runtime bütçesi geçerlidir. Tatlı su profillerine POE deniz yosunları veya mercanlar yanlışlıkla eklenmemeli.

**Mediterranean River · PRE-11d** · Starter paketinde World Builder → River Ecosystem veya nehrin Details → River Ecosystem → Profile alanından seçilir. Aşağıdaki aralıklar tam ağırlık alanlarıdır. Kenarlarda uygunluk azalır. Kıyı uzaklığı ile suya göre kot birlikte değerlendirilir.

- Dış kıvrımda iri kireçtaşı ve alçak kaya rafları, iç kıvrımda küçük taş ve çakıl öbekleri kullanılır. `rivergravel` boyası olan bankların kendi kaya, taş, çakıl ve kuru ot katmanları vardır. Çakıl öbeği 28 küçük taş içerir.
- Su kotunun 0,04–0,48 m üstünde, kıyıdan karaya doğru ilk 1,85 m’de nemli otlar yetişir. Saz ve kofa korunaklı kenarla sınırlıdır. Şerit yaprak 0,36–0,58 m derinlikte, sakinlik 0,57 ve üzerindeyken tam ağırlıktadır. Yüzen katman yoktur.
- Zakkum 0,21–2,35 m yukarıda kümelenir. Kuru otlar taş diplerine de iner. Ardıç daha yukarıda, çam ve meşe kıyıdan 5,2–13 m içeride tekil yerleşir. Profil, vadinin önceden var olan örtüsünü değiştirmez.

**Braided River · PRE-14a** · [Starter profili](../../content/packs/starter/ecosystems/BraidedRiver.riverecosystem.json) World Builder ve River Ecosystem profil seçicisinde yer alır. Mevcut su şeridini kullanır. Yeni kol veya ada çizmez.

- [Ada denetimi](../../src/engine/water/ecosystem/riverIslands.ts) gerçek kıyı parçalarından kapalı kuru sınır arar. Aynı akış zincirinde en az 2 m aralıklı kesitlerde iki ıslak kol ve arada kuru zemin doğrulanır. Her kol ve kuru aralık en az 1 m genişlikte olmalı. Kol örneklerinde su derinliği, orta örnekte suya göre yükseklik 2 cm’yi aşmalı. Kıyıya bağlı çıkıntı ve iki ucu açık şerit elenir.
- `requiresIsland` koşulu sağlanmazsa ana profil üretim yapmaz. Details gerekçeyi gösterir, başka profil seçilebilir. Yalnız bir kesime atamada o kesim ve seçilen taraf denetlenir. Uygun olmayan yerel atamada ana profil korunur.
- `landform` alanı kuru zeminleri `island` ve `mainland` olarak ayırır. Ada iki koldan ayrı ayrı üretilmez. Diğer profillerde varsayılan `any` kısıt getirmez. Adada açık taş ve çakıl, suya yakın kesintili ot öbekleri, içte seyrek kızılcık ve ardıç vardır. Ana karada kavak, çalı, ot ve boyalı çakıl bankları kullanılır.

## 11 — World Builder, editör ve kalıcı kayıt

World Builder’da nehir varsa profil seçimi, mevcut River aktörünün Details alanında River Ecosystem paneli sun. Göl editörünün bileşenlerini ve tasarım dilini kullan. Ekosistem ayarları mevcut su görsel parametrelerinden ayrı olmalı.

| Kontrol | Görev |
|---|---|
| Enable Procedural Ecosystem | Ekosistemi aç/kapat · eski sahneler varsayılan olarak korunur |
| Profile / Seed | Ekosistem profili, deterministik seed |
| Bank Width | Kıyı etki genişliği (örnek 1–50 m) |
| Ecological Flow Influence | Göreli ekolojik akıntı etkisi · su görünümünü değiştirmez |
| Curvature Mask | Kıvrıma göre aşınma/birikim ağırlığı |
| Shelter Mask | Korunaklı akıntı bölgelerini kullan |
| Layer Enable / Density | Kıyı, saz, su altı, yüzen bitki, ağaç, kaya, çakıl, odun ve yosun |
| Reach Editor | Seçili segmentin profil ve yoğunluk override'ı |
| Left / Right Bank | Akış yönüne göre kıyıları ayrı düzenleme |
| Ecosystem / Vegetation / Rock Paint | Mevcut brush altyapısı varsa bölgesel override |
| Exclusion Brush | Otomatik üretim dışı alanlar |
| Regenerate Reach / Lock Instance | Yerel yeniden üretim ve kullanıcı nesnesini koruma |
| Mask Preview | Derinlik, akış, eğrilik, shelter, dağılım ve exclusion gösterimi |
| Quality Preset | Mevcut kalite sistemi ve instance bütçeleri |

Faz B’de temel paneli, Faz D’de yerel düzenlemeyi aç. Kaydırıcı sürüklenirken önizleme güncellenir. Düzenleme tamamlandığında yalnız etkilenen kurallar ve hücreler yeniden üretilir.

Sürümlü kayıtta profil, seed, katmanlar, reach ayarları, dışlamalar ve kilitli istisnalar bulunur. Yeniden hesaplanabilen örnek listesi sahneye yazılmaz. Kapatma, silme, geri alma ve yeniden yüklemede yalnız PRE’ye ait geçersiz kaynaklar serbest bırakılır.

**Ajan ve editör aynı sonucu görmeli.** World Builder seçimi → brief → üretim → aktör → Details → kayıt → yeniden açma → Play zincirinde profil kimliği ve seed karşılaştırılır. Otomatik üretim kapalı, açık ve eksik profil durumları ayrı denenir. Kullanıcının elle yerleştirdiği içerik üretimden bağımsız kalır.

`forge stats` her nehir için kesim, kıyı ve katman bazında aday, uygun, yerleştirilen, bütçeyle elenen ve reddedilen örnek sayılarını, ret nedenleri, alan sınırı, seed ve üretici sürümüyle yazar. Yerleştirilen sayı bütün nehrin tam yoğunluktaki tahminidir ve öyle etiketlenir. Editörde Details’teki Placement Counts aynı raporun yanında kamera çevresinde üretilen ve o karede çizilen sayıları ayrı gösterir. Bir düzenlemenin farkı için ajan önce `--save-rivers <dosya>`, sonra `--compare-rivers <dosya>` kullanır; editörde ikinci sayım bunu Since last count altında verir.

## 12 — Mevcut kod ve uygulanacak veri akışı

### 12.1 Kodda doğrulanan başlangıç noktaları

| Alan | Bugün çalışan yol | PRE için sonuç |
|---|---|---|
| Nehir kaydı ve üretimi | [Water şeması](../../src/features/water/schema.ts) `forge.river@1` içinde terrain, spline, surfaceOffset, widthScale, flowSpeed ve waveHeight tutar. [worldLevel.ts](../../src/engine/worldbuilder/build/worldLevel.ts) nehir aktörünü üretir. Ekosistem ekleme örneği göldedir. | Mevcut nehir verisini zorunlu alanlarla büyütme. Aynı aktörde isteğe bağlı ekosistem ve ayrı profil varlığı önerilir. |
| Geometri | [riverRibbon.ts](../../src/engine/water/riverRibbon.ts) yönlü segment zincirlerinden değişken kotlu şerit üretir. [Water render bağlantısı](../../src/features/water/render.ts) terrain yerel çerçevesi, gerçek yatak okuması ve dünya orijini kullanır. | Yüzey kurulduğunda yalnız gereken salt okunur veriyi yayımla. İkinci bir su ağı, GPU geri okuması veya her kare spline taraması kurma. |
| Sorgu | [RiverSurfaceQuery.sampleAt](../../src/engine/water/riverSurface.ts) dünya XZ’de ortalama kot, derinlik, yüzey normali, akış bileşenleri ve çarpan verir. Kuru bölge ve delikte sonuç `null`. | Kıyıdaki kara için ayrı mesafe alanı gerekir. Islak örneği olmayan noktaya su üretme. Şeridin normali kaya oturtmak için kullanılmaz. |
| Göl | [PLE kayıtları](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md) PLE-12’ye dek kabulü ve 9 Aralık’ta ayrı dip örgüsünün kaldırılmasını içerir. [lakeWaterField.ts](../../src/engine/water/ecosystem/lakeWaterField.ts) tek su kotu, işaretli mesafe ve açıklığa bağlı korunaklılık tutar. | Sabit göl kotu, dalga takibi, buz ve açıklık hesabı eğimli nehre doğrudan taşınamaz. Eski PLE-06a dip örgüsü yeniden açılmaz. |
| Kurallar | [lakeEcosystemRules.ts](../../src/engine/water/ecosystem/lakeEcosystemRules.ts) yoğunluk, ortak yerleşim ızgarası (`stand`), küme merkezi, `packing` ve `around` bağı kurar. [proceduralFoliage.ts](../../src/engine/foliage/proceduralFoliage.ts) zemin, su bandı, yön ve gömülme uygular. | Bu davranışları küçük ortak işlevler üzerinden kullan. Nehirde yerel kot, yön ve ek maske gerekir. Bir stand üyesi değişince ilgili stand birlikte güncellenir. |
| Yaşam döngüsü | [Foliage bağlantısı](../../src/features/foliage/render.ts), [worker gönderimi](../../src/render/resources/foliageWorkerGenerator.ts), [worker](../../src/engine/world/workers/foliageWorker.ts) ve [hücre üreticisi](../../src/engine/foliage/foliageCellGenerator.ts) göl alanını taşır. [Çarpışma](../../src/engine/foliage/foliageCollision.ts) halka çıktısından beslenir. | Mevcut yol göle özgü tipler kullanıyor. Alanı taşıyan tüm uçlarda uyum, iptal, silme ve yeniden kayıt birlikte ele alınır. |
| Dünya örtüsü | [groundCover.ts](../../src/engine/worldbuilder/groundCover.ts) yatak ve kıyı örtüsünü, [temporarySteps.ts](../../src/engine/worldbuilder/build/temporarySteps.ts) nehir boyunca `rock-river-*` yerleşimlerini içerir. [randomWater.ts](../../src/engine/worldbuilder/randomWater.ts) başka nehre, göle veya okyanusa ulaşan hat üretebilir. | Mevcut kaya, ağaç ve boyalı örtü envanteri ilk sahneye dahildir. Birleşimlerde iki kez doldurma riski vardır. |
| Düzenleme ve rapor | [Water Details](../../src/features/water/editor.ts), [göl fırçası](../../src/editor/landscape/lakeEcosystemBrush.ts), [maske](../../src/engine/water/ecosystem/lakeBrushMask.ts), [lakeStats.ts](../../tools/stats/lakeStats.ts) ve [World Builder testi](../../tests/editor/worldBuilder.spec.ts) mevcut örneklerdir. | Aynı editör işlemleri ve kayıt servisi kullanılır. Ajanın okuyacağı sayımlar da aynı kurallardan hesaplanır. |

**Önerilen veri akışı** · Terrain ve nehir şeridi → sürümlü habitat parçaları → profil ve reach kuralları → mevcut foliage hücreleri → çizim, çarpışma ve sayım. Editör maskeleri aynı girdileri okur. `schema.ts` yalnız core’a dayanır. Saf hesaplar engine’de kalır, Three ve TSL mevcut render sınırında çalışır. Node araçları render kodunu yüklemez.

Ortak su örneği gövde kimliği, dünya XZ, geçerlilik, yerel kot, kıyı mesafesi ve varsa derinlik ile zemin bilgisi taşır. Kol, reach, yay mesafesi, taraf, genişlik, eğrilik, akış vektörü, hız, korunak ve habitat sınıfı yalnız nehir uzantısında yer alır. Alanlar arası aktarımda gövde ve sürüm birlikte doğrulanır. Göl ve okyanus şemaları nehir verisi taşımak zorunda kalmaz.

### 12.2 Nehir örneği ve sınır durumları

1. **Çerçeve.** Dünya XZ yatay, +Y yukarı, uzunluk metre. Şerit yerelden dünyaya yalnız bir kez çevrilir. `sampleAt` dünya, `candidates` yerel XZ alır. Taşınmış terrain, negatif koordinat ve tile sınırı test edilir. Şeritteki `shoreDistances` merkezden kenara 0–1 değeridir. `sample.width × widthScale` geometrik yarı açıklığı verir. Gerçek ıslak genişlik ve kıyı mesafesi kesitten ölçülür.
2. **Kıyı.** Geçerli üçgenleri pozitif yatak derinliğinde kırp. Islak/kuru sınırını ve gerçek dış kenarı çıkar. İç üçgen kenarını, tile kesimini, eksik veriyi ve açık uçları kıyı sanma. Yakın kıyı uzaklığı suda pozitif, karada negatif, sınırda sıfırdır. Komşu kuru zemine en yakın geçerli kesitin kotunu yalnız kıyı hesabı için taşı. Islaklık, bilinmeyen ve geçersiz alanlar ayrı kalır.
3. **Yatak.** Su altı yerleşimi için hem geçerli ıslak üçgen hem gerçek terrain yüksekliği gerekir. `level − ground` işaretli farkı korunur. Suyun altındaki derinlik yalnız pozitif farkta kullanılır. Şerit ve terrain sınıflaması uyuşmazsa örneği atla ve say. `heightAt` verilmediğindeki yapay 1 m varsayımı üretime giremez.
4. **Yön.** Şerit teğetini normalize et. Akışa bakarken sağ vektör `(-tz, tx)`, sol bunun tersidir. +X yönünde sağ +Z olur. Kıyı tarafı noktanın yanal izdüşümünden, iç/dış kıyı yumuşatılmış teğet dönüşünden gelir. Düz, çok kısa veya çelişkili kesimde kıvrım nötrdür. Sıfır hızda akış hareketi durur, yön belirsizse yön isteyen kurallar devre dışı kalır.
5. **Hız.** Ham sorguda tasarlanan hız `flowSpeed × multiplier` (m/s). Render bağlantısında `sampleWithFlow` bunu bileşenlere zaten uygular. İkinci kez çarpma. Bugünkü çağrı `segmentProfiles` geçmez, varsayılan çarpan 1’dir. Ölçülmüş yerel hız alanı yoktur. `flowInfluence` ve `flowShelter` 0–1 ekolojik tahminlerdir. Sığlık ya da iç kıvrım tek başına durgun cep kanıtı olamaz.
6. **Korunak.** Önce kesitte ana akış yolunu ve açık su payını ayır. Yanal genişleme, akışa karşı engel, kıyı girintisi ve düşük göreli etki birlikte sağlanırsa cep adayı üret. Belirsizlikte yüzücüler kapalı kalır. Dinamik gölgeyi her kare örnekleme. Zemin, nem ve ışık verisinin kaynağını veya yokluğunu önizlemede göster.
7. **Birleşim.** Aynı XZ’ye birden fazla kol düşüyorsa bağlı kesit ve su sahibi doğrulanır. İlk üçgenin dönüş sırasıyla habitat seçilmez. Çelişen kot, çift sahiplik veya bilinmeyen uçta tartışmalı bölgeyi boş bırak ve raporla. Lake alanı ve Ocean ağzı korunur. Yan yana yakın iki kıvrım arasında sahte cep oluşmamalı.

### 12.3 Karar gerektiren noktalar

Bunlar uygulama önerileridir. Mevcut mimarinin yanıtlamadığı karar, ilgili kod adımından önce seçenekleri ve etkisiyle kullanıcıya sunulur. Diğer bağımsız işler ilerler.

| Karar ve zamanı | Öneri | Doğrulama veya geri dönüş |
|---|---|---|
| K1 · veri yolu · **onaylandı 18.12.2026** | Nehir alanı 32 m’lik, sürümlü, taşınabilir parçalarda ([riverHabitat.ts](../../src/engine/water/ecosystem/riverHabitat.ts)). Göl alanının biçimi değişmez. | Node, worker ve editör aynı örneği verir. Uzun nehrin tamamını kapsayan dev bir XZ ızgarası yok. |
| K2 · kayıt · **onaylandı ve uygulandı 18.12.2026** | İsteğe bağlı `forge.riverEcosystem` bileşeni ve `*.riverecosystem.json` profili. Eski brief ve sahnede yokluk kapalıdır. Şema, çalışan ilk kesitle birlikte eklenir. | Eksik profil uyarılır, su ve kayıt korunur. Paket referansı yönü korunur. Önceki üretim aynı kimlikleri verir. |
| K3 · sahiplik ve fizik · **onaylandı ve uygulandı 18.12.2026** | İlk kesitte mevcut dünya kayalarını sabit engel kabul et. PRE yalnız boş yerlere ekler. Çarpışmalı büyük türler için mevcut convex ve halka yolunu kullanma kararını tür başına kaydet. | Eski kayaları topluca silme. Kapalı durumda ek gövde yok. Kalite değişimi çarpışma konumunu değiştiremez. |
| K4 · yerel düzenleme · **onaylandı 24.12.2026** | Reach için kalıcı kimlik ve uç bağları (uçlar dünya XZ noktası, spline nokta kimliği değil), fırça için dünya XZ hücreleri, kilit için yalnız seçili istisnanın kimliği ve dönüşümü. | Hat bölündüğünde bağları yeniden eşle. Çözülemeyen kilidi kaybetmeden pasif ve uyarılı tut. Tek Undo önceki durumu getirir. |
| K6 · şerit kenarı · **onaylandı ve uygulandı 18.12.2026** | Kenarı hâlâ ıslak olan her satır, 6 m içindeki kıyıya kadar uzar ([riverRibbon.ts](../../src/engine/water/riverRibbon.ts)). Yüzey.8’de yerel kesitlerle tekrar doğrulanır. | Kıyı yoksa genişlik aynı. Şelale perdesi yazılan genişlikte kalır. Son kesim de yalnız bir Ocean bu spline’ı `inlets` listesinde anıyorsa öyle kalır (`95876a78`). |
| K5 · E öncesi · yüzey takibi | [River hareketi](../../src/render/water/waterMaterial.ts) ortalama şeritten sapar. Bitki takibi mevcut dalga verisini salt okunur paylaşır. PRE-09c’de seçilen dalga modeli bu takibe de yansır. **Onaylandı (kullanıcı, 25.12.2026):** yüzen bitki nehrin kendi dalgasını takip eder, uzakta göldeki gibi dalga tepesine oturur. Yalnız korunaklı sakin ceplerde çıkar. Su görünümü daha iyi olacaksa değişebilir (kullanıcı, 25.12.2026; önceki “değişmez” sınırı kalktı), öncesi ve sonrası gösterilir. Önce PRE-07a’da tek yaprak denenir. | **Deney (25.12.2026):** takip tuttu, sabit yüksekliğe gerek kalmadı. Takip tutmazsa (yaprak batar veya kayar) dalga tepesinde sabit yükseklik. O da kötü durursa yüzen katman kapalı kalır, köklü bitkiler etkilenmez. Dalga fazı veya yatak görünürlüğü güvenilir değilse ilgili katman ve kadraj açık kalır. |
| K7 · doğal yatak ve su görünümü · **kapsam ve göl temeli 20.12.2026’da kullanıcı tarafından onaylandı** | §06.1’deki organik kesitlerin üretimi Yüzey.8 / PRE-06d kapsamında. PRE-09c, §06.2’deki mevcut göl su işlevlerini ortaklaştırarak başlar ve nehrin yerel akış/yatak verisine uyarlar. | Kesitlerin kayıt biçimi, bölgesel çözünürlük ve su adayının seçimi uygulama ve görsel karşılaştırmada belirlenir. Eski sahne, göl görünümü, etkilenen ortak su yolları ve korunan geçişler denetlenir. |

## 13 — WebGPU performansı ve ölçüm protokolü

| İçerik | Yakın | Orta | Uzak |
|---|---|---|---|
| Kıyı bitkisi | Detaylı instance | Basit mesh | Birleşik örtü |
| Sazlık | Ayrıntılı gövde/yaprak | Azaltılmış yaprak | Küme temsilcisi |
| Su altı bitkisi | Animasyonlu yaprak | Basit animasyon | Görünürlüğe göre azalt/kaldır |
| Kaya | Detaylı mesh | LOD mesh | Düşük poligon |
| Çakıl | Instanced mesh | Birleşik kümeler | Zemin materyali |
| Ağaç | Detaylı mesh | Mevcut Tree LOD | Impostor (destek varsa) |
| Dal/gövde | Geometri | Basit geometri | Gerekirse kaldır |

Uzun nehirler için tüm koridoru aynı anda üretme. Mevcut chunk/streaming sistemini kullan, kamera çevresindeki aktif alanı sınırla. GPU instancing, ortak geometri ve materyal cache'i, frustum culling, LOD hysteresis, bütçe ve resource dispose ilk paketten itibaren zorunlu. Üretim maliyeti yüksekse mevcut worker veya zaman dilimleme sistemiyle iptal edilebilir görevler kullan. Her frame yeniden üretim yapma. Bütçe yüzünden habitat dağılımının tamamı seyreltilmemeli. Yakın ve görsel olarak önemli kümelere öncelik ver.

**Su altı görünürlüğü** · Mevcut River materyali su altı geometrisini göstermiyorsa yüksek yoğunlukta su altı instance üretme. Kıyı ve su üstü içeriği ilk teslim olarak bağımsız çalışmalı. Kamera veya görünürlük desteği eksikse ilgili işleri engelli olarak kaydet.

### Ölçüm düzeni ve bütçe

[PLE ölçümü](../../tests/smoke/lakeEcosystem.measure.ts) ve [World Builder rotası](../../tests/smoke/worldBuilder.measure.ts) yöntem örnekleridir. PRE için `npm run measure:river-reference` Faz A’daki sahneleri kurar. Kapalı/açık karşılaştırması Faz B’ye aittir. Başlangıç koşulu başlıklı Chrome, gerçek WebGPU, 1920×1080, DPR 1 ve `high`. Cihaz, sürücü, tarayıcı, kod sürümü, paket, seed, görüş açısı, AA, yansıma, ışık, rüzgâr, zaman adımı ve rota kayda girer.

| Deney | Uygulama | Kayıt ve karar |
|---|---|---|
| Soğuk açılış | Aynı dünyayı boş önbellekle aç. İlk kare, PRE alanı hazır, ilk görünür hücre ve oynanabilir anı ayır. | Süre, okunan bayt, tepe bellek, en uzun kare, yeni pipeline/modül ve hangi katmanda beklendiği. |
| Durağan kadraj | Her G pozunda ısınma sonrası en az 240 çizilmiş kare. Aynı sahnede kapalı/açık, sırayı ters çevirerek en az üç eşleşmiş örnek çifti. | CPU kare, gönderim, GPU, kare aralığı p50/p95 ve en uzun kare. Planar yakalamalı ve yakalamasız kareleri ayrı grupla. Eşleşmiş farkların medyanını ve aralığını yaz. |
| Hareket | Kıyı yürüyüşü, iki yakayı geçen köprü, yoğun sazlığa yaklaşma ve 1 km hedefli uzun hat uçuşu. Gidiş ve dönüşte aynı LOD eşiklerini geç. | Draw, üçgen, görünen örnek, etkin hücre, worker kuyruğu, yükleme ve 50 ms üzeri kareler. Soğuk ve sıcak geçişi ayır. Uzun hat mevcut şerit sınırına takılırsa erişilen uzunluğu yaz. |
| Düzenleme ve kaynak | Tek kıyıyı boya, profili değiştir, 5 kez uzaklaş/dön ve 5 kez aç/kapat, sil/geri al, yeniden yükle. | İlk ve yerel üretim süreleri, değişen hücreler, iptal edilen işler, CPU/GPU bellek ve canlı kaynaklar. Kuyruk boşalınca PRE’ye ait sahipsiz iş, gövde ve kaynak sıfır olmalı. |
| Kalite | Aynı yoğun sahnede mevcut düşük, orta ve yüksek kalite seçenekleri. Önce uzaktaki küçük ayrıntıyı azalt, sonra küme temsilini sadeleştir. | Kamera yakınında ana kaya ve ağaç silueti, akış açıklığı, kilitler ve çarpışmalar korunur. Uzakta sim, çıplak şerit veya sert geçiş olursa görsel kabul açık kalır. |

**Kompozisyon ölçümü** · Faz A’da her sahnede akış yolunun giriş ve çıkışını ve korunacak açıklıkları işaretle. Üstten bakışta ıslak alan ile bitki ve taş ayak izlerini ayrı kaydet. G1–G3 için işaretli kesitler arasında açık su bağlantısı sürmeli. Her kıyıda örtülü alan oranı, en uzun kesintisiz saz bandı ve kümeler arasındaki boşlukları kaydet. Aynı dağılım iki kıyıya yansımışsa veya farklı seed’lerde aynı aralıklarla tekrarlanıyorsa görüntü üzerinde incele. Bu ölçüm tek başına görsel kabul sağlamaz.

**Önerilen ilk inceleme eşikleri** · 1080p yüksek profilde PRE’nin ek GPU p95 maliyeti yakalamasız +1,0 ms, yakalamalı +1,5 ms, gönderim medyan farkı sırasıyla +1,5 ve +3,0 ms, kalıcı ek GPU belleği +48 MiB. Bunlar PLE-09’un kayıtlı artışlarını başlangıç noktası alan planlama değerleridir. Nehir ölçümü ya da onaylanmış motor bütçesi değildir. Faz A’da hedef cihaz ve sahne yüküyle gözden geçir, etkinleştirmeden önce karşılaştırma sınırlarını kaydet. Sonuç kötü çıktığı için sınırları yükseltme.

**GPU sınırı hangi sayıyla okunur** · 28.12.2026, kullanıcı kararı Claude’a bıraktı. Kabul, iki sürümün aynı GPU saatinde çizilen karelerinin p95 farkıyla okunur ([gpuClock.ts](../../tests/smoke/gpuClock.ts), en çok kare toplayan ortak saat); ham p95 farkı her zaman yanına yazılır. Kart saat basamağı değiştirince aynı kare ~1 ms oynuyor, sınır ise ekosistemin kendi maliyetini ölçer. Ortak saatte yeterli kare yoksa ham p95 geçerlidir. Sınırların değeri değişmedi.

Toplam G6 gönderim sınırı (3 ms) ve PRE farkı ayrı raporlanır. Kapalı koşu aşıyorsa temel yük de açık bir risk olarak kalır. Eşik aşımında önce katmanları sırayla kapatarak maliyeti ayır. Yakın kaliteyi düşürmeden önce yansıma, görünmeyen su altı, uzak çakıl ve gereksiz hücre işlerini incele. GPU zaman damgası yoksa değeri “ölçülemedi” yaz ve ilgili kabulü açık bırak. WebGL2 yalnız uyumluluk kontrolüdür.

<a id="fazlar"></a>

## 14 — Uygulama fazları ve teslim sırası

PRE-01…15 mevcut iş kimlikleridir. Harfli alt işler aynı konunun farklı teslimlerini gösterir. Örneğin PRE-13 ilk hücreden başlar, tüm sahne ölçümüyle kapanır. Her kutu bağımsız incelenebilen bir değişikliktir. Bir fazın çıkışında teknik sonuç, görsel değerlendirme ve kalan engel ayrı kaydedilir.

| Faz | Ön koşul | Teslim | Paket |
|---|---|---|---|
| A · Başlangıç | Mevcut River ve referanslar | Tekrarlanabilir sahneler, çıplak su ve maliyet kaydı | 0 |
| B · Habitat | A, K1–K2 | İki kıyıyı ve akışı gösteren düzenlenebilir deneme kesiti | 1 |
| C · Kayalık dere | B, K3 | G1’de ilk oynanabilir çevre | 1 |
| D · Koridor ve editör | C, K4 | G0, üç profil, yerel düzenleme ve kayıt | 1 |
| E · Canlı su | D, K5 ve katmana özgü görünürlük | Su görünümü deneyi, G2 ve G3, iki sucul profil | 2 |
| F · Çeşitlilik | D, sucul katmanlarda E, doğal yatak için Yüzey.8 | Kalan profiller, gerçek yatak kesitleri, geçişler ve mevsimler | 2–3 |
| G · Son kabul | C–F kanıtları | Tüm kadrajlar, hareket, bütçe ve geriye uyum | 1–3 toplamı |
| H · Ayrı seçenek | Yeni ada veya yan kanal topolojisi için kapsam kararı | PRE-14b fizibilitesi | 3, ana teslim dışında |

**21.12.2026 sırası.** [Yüzey.8](FORGE_WEBGPU_REBUILD_PLAN.md#yuzey-8) PRE-06d ile birlikte PRE-09c’yi, PRE-06c / PRE-11e’yi, PRE-12b’nin World Builder üretim kısmını ve PRE-13e’nin Forest ölçümünü taşır. PRE-12b’nin editör yoğunluk ayarları, PRE-12c ve PRE-03b / PRE-13c Faz D’de, bitki işleri (PRE-07a–c, 08, 09b, 11c) su görünümü seçildikten sonra Faz E’de, PRE-11d, 14a, 15 ve 13d kendi fazlarında kalır.

Yüzey.8 / PRE-06d, ana plandaki bölgesel arazi ve yol kabulünden sonra uygulanır. PRE-09c ilk su denemesini mevcut yatakta yapabilir. Yeni yatak hazır olduğunda su ve habitat çekimleri tekrar alınır, PRE-06c / PRE-11e boyuna geçiş kabulü gerçek kesitler üzerinden tamamlanır.

### Faz A — Referans sahneleri ve başlangıç ölçümü

**Tekrar kurma** · `node tests/smoke/prepareRiverReference.ts` her çalışmada
`.forge-cache/river-reference/run-*/starter` altında ayrı bir proje ve yanında
`survey.json` oluşturur. [Kamera ve fırça adımları](../../tests/smoke/riverReference.ts)
iki ana dünyayı 1 km, yüksek dağ ve yüksek kaya yoğunluğuyla kurar. G0–G1 orman
(tohum 11), G2–G3 çayır (kontrol tohumu 37687). Vadi kopyasında yalnız Landscape
Flatten ile iki kıyı çıkıntısı, aralarında sığ cep ve ileride akışa paralel
bir sığlık hazırlanır. Brief tek başına bu fırça adımlarını içermez.

[Kesit denetimi](../../tests/smoke/riverSurvey.ts) kayıtlı tile’ları açar.
Şelale güncellemesinden sonra sorguya `ribbon.surface` verilir. Perdenin
arkasındaki ince ıslak film ve çıkış rampası sucul yerleşime kanıt sayılmaz.
G2’de iki kuru nokta arasında su bulunması geometrik ön koşuldur.
Yerel hız düşüşü doğrulanana kadar yüzen türler için kabul verilmez.

**Çekim** · `npm run measure:river-reference` yeni kopyayı başlıklı Chrome’da
açar. Önceden hazırlanmış kopyayı kullanmak için `FORGE_PRE_PROJECT` değerini
kopyanın mutlak `starter` yoluna ayarla. Her kadraj ayrı oturumda çizilir.
`render-refs/candidates/<zaman>/` altında önce temiz kare, ardından 15 kare
arayla üç işaretli görüntü yazılır. Mor zemin, sarı ortalama su kotu, turkuaz
iki yaka, siyah/beyaz çizgiler birer santimetredir. İşaretler yalnız teşhis
karelerinde sahnededir. Görüş ve dalga değerlendirmesi görüntülerden yapılır.
`render-refs/runs/*-pre-a-G*.json` kamera, su, ortam, cihaz ve sayımları taşır.
Kaya ve bitki aktörleri diskteki hücrelerden, hareketli foliage halkalarının
örnek sayıları o kamerada yüklenen içerikten gelir. Bunlar toplanmaz.

**Kapalı ölçüm** · [Ölçüm kodu](../../tests/smoke/riverBaseline.ts) her
kamerada işaretleri eklemeden önce üç blok çalıştırır. Blok başına 20 ısınma
ve 240 ölçüm karesi, 60 Hz adım. Aralık, ardışık çizim başlangıçları arasında
ölçülür ve zaman damgasını okuma beklemesini de içerir. GPU süresi için çizim
ve varsa compute birlikte gerekir. Eksik sayaçlar ve boş gruplar `null` kalır.
`summary` içindeki aralık üç bloğun medyanları veya p95’leri arasındaki en büyük
farktır. Ham kareler de kaydedilir. Sürücü sürümü web API’sinden alınamıyorsa
koşu kaydına cihazdan ayrıca eklenir.

İki ana dünyada da şelale var. Kayıtlı Planar seçimine rağmen
[su bağlantısı](../../src/features/water/render.ts) bu nehirlerde Environment
kullanır. Bu nedenle üçüncü dünya
(Planar, tohum 1042, 1 km, alçak tepeler, orman) şelalesiz bir kontroldür.
Bu çekimde her blok hem yakalamalı hem yakalamasız kare içermelidir.
Farkı yalnız aynı kadraj ve aynı seed içinde karşılaştır. §13’teki eşikler öneri olarak kalır.
Toplam gönderim sınırı ve PRE ek maliyeti ayrı değerlendirilir.

| Dünya | Şelale | Su sorgusu üçgenleri | Nehir kayası / tüm kaya aktörleri | Jeoloji aktörleri | Foliage kuralı |
|---|---:|---:|---:|---:|---:|
| Pre11 | 4 | 17.960 | 69 / 355 | 178 | 109 |
| Pre37687 | 3 | 18.460 | 67 / 403 | 198 | 74 |
| Pre1042 | 0 | 23.520 | 40 / 40 | 146 | 109 |

Bu sayımlar `c2751f4` motor koduna ve yerel kaya modelleri bulunmayan
ortama aittir. Çalışma anındaki görünür örnek sayıları ayrıca ölçülür.

**Ölçülen temel maliyet** · RTX 3060, sürücü 32.0.16.1060, gerçek WebGPU,
1080p `high`, DPR 1, TRAA, `5fd6678f` motor kodu. Üç bloğun p50 ve p95 aralığı,
milisaniye. Kayıtlar `render-refs/runs/2026-12-18T15*-pre-a-*.json` ve G1 için
`2026-12-18T14-59-54-649Z-pre-a-G1.json`.

| Kadraj | GPU p50 / p95 | Gönderim p50 / p95 | Draw | GPU p95 oynaklığı |
|---|---:|---:|---:|---:|
| G0 | 17,5–17,6 / 17,7–17,8 | 8,7–8,8 / 10,2–14,1 | 390 | 0,07 |
| G1 | 14,8 / 14,9–15,0 | 10,4–10,7 / 11,2–15,3 | 616 | 0,07 |
| G2 | 11,4 / 11,6 | 7,0–7,1 / 7,9–11,8 | 235 | 0,00 |
| G3 | 11,4–11,5 / 11,7 | 7,4–7,6 / 9,4–10,5 | 296 | 0,00 |
| Planar, yakalamasız | 15,5 / 15,7–15,8 | 10,6–10,7 / 11,5–12,3 | 585 | 0,13 |
| Planar, yakalamalı | 17,5–17,6 / 17,8 | 17,9–18,0 / 19,1–19,4 | 788 | 0,07 |

Ekosistem yokken gönderim, 3 ms’lik G6 sınırını her kadrajda aşıyor. Bu,
PRE’den bağımsız açık bir risktir. GPU p95 oynaklığı en çok 0,13 ms olduğundan
§13’teki +1,0 ve +1,5 ms’lik GPU eşikleri ölçülebilir. Gönderimin p95’i bloktan
bloğa 4 ms’ye kadar oynuyor, orada medyan farkı kullanılır.

**Görüntüden okunanlar** · Taban işaretleri G2, G3 ve Planar’da açıkça, aynı
yaklaşık 1,1 m derinlikteki G1’de soluk görünüyor. Su altı katmanı bu kadrajlarda denenebilir.
G2’de ortalama kottaki işaret 30 kare sonra su altında kalıyor, sabit kotta
yüzen yaprak batar (K5). Mevcut dünya örtüsünün ot ve eğreltileri, Planar’da bir
ağaç da su içinde duruyor. PRE bunların üstüne ekleme yapmamalı.

<a id="serit-kenari"></a>

**Şerit kenarı** · Üç dünyada da şelale dışındaki su, 12 m’lik şeridin dış
kenarında kesiliyor. Kenarda su derinliği ortanca 0,67–0,68 m, zemin su kotuna
ortanca 1,75 m dışarıda ulaşıyor. Gerçek ıslak/kuru sınırı yalnız G2–G3
dünyasında elle hazırlanan sığlıklarda, toplam 17 m. `RiverSurfaceQuery`
tek başına bu nehirlerde kıyıyı bulamaz.

K6 sonrasında (`e13d9dd6`) su kenarı zemine ortanca 0,00 m’de oturuyor, üçgen
sayısı aynı. Açık kalan satırların hepsi dudaktan önceki son 4 m’de, suyun perdeye
daraldığı yerde. Islak genişlik ana kesitlerde 12 m yerine 15,3–16,5 m. Aynı beş
kadrajda GPU p50 farkı en çok 0,4 ms düşüş, artış yok. Kayıtlar
`render-refs/runs/2026-12-18T15-2[5-9]*-pre-a-*.json`. G1 kamerası yeni kıyıya,
2,5 m geriye alındı.

**B öncesi etki** · K1 için `RiverSurfaceQuery` ve gerçek yataktan yalnız
etkin parçaları üretmek, gölün tek kotlu alanını ve kayıtlarını korur.
Şelale perdesi, ayaktaki çıkış rampası ve `rock-river-*-fall-*` kayaları için
dışlama gerekir. Yalnız derinlik eşiği, 10 cm’lik filmi gerçek sığlıktan
ayıramaz. K2 için ayrı, isteğe bağlı bileşen ve profil kullanılması
`forge.river@1` verisini değiştirmeden eski dünyaları kapalı bırakır.
K1, K2 ve K6 18.12.2026’da onaylandı.

- [x] **A1 · Sahne listesi.** Düzenlenebilir geçici proje kopyasında G0–G3 için aynı sürümden tekrar kurulabilen brief veya kayıtlı düzenleme adımları hazırla. Sabit seed ve ikinci bir kontrol seed’i seç. G1’de kayalık ve açık yakayı, G2’de sığ korunaklı cebi, G3’te sığ yönlü akışı sahada doğrula. Uygun örnek yoksa mevcut düzenleyiciyle yalnız deneme sahnesi oluştur.
- [x] **A2 · Kontrol geometrileri.** Düz ve eğimli hat, S dönüşü, ters yön, değişken genişlik, kuru kesik ve delik, tile sınırı, iki yaklaşan kol, köprü/geçit, göle giriş ve Coast nehir ağzını küçük test sahnelerine dağıt. Her biri için beklenen ıslaklık, taraf ve korunacak alanı işaretle.
- [x] **A3 · Önceki durum.** G0–G3’ü mevcut dünyada çek. Oluşmuş kaya ve bitkiyi say. Aynı açılarda yalnız teşhis için bilinen yükseklikte taban, yüzey ve kıyı işaretleri dene. Dalgada görünen yüzey sapmasını, dip görünürlüğünü ve mevcut hat sınırlarını kaydet. İşaretleri nihai çekimden kaldır.
- [x] **A4 · Ölçüm temeli.** §13’teki sahne tanımı, kapalı maliyet, doğal ölçüm oynaklığı ve sabit kamera kaydını sakla. §16’daki içerikleri hazır, varyant gerekli, yeni üretim gerekli veya geometriye bağlı olarak sınıflandır. K1–K2 için en küçük değişikliğin etkisini doğrula.

**Çıkış** · Aynı komut veya kayıtlı adımlarla aynı dört kadraj elde edilir. Eski su görünümü, kontrol verisi, eksik geometri ve hangi sucul katmanın denenebileceği bellidir. Yalnız statik kod incelemesi A’yı kapatmaz.

### Faz B — Kıyı, akış, reach ve ilk çalışan bağlantı

- [x] **PRE-01 · Islak sınır.** §12.2’nin ilk üç maddesini uygula. Bir kesitte iki kıyı, yerel kot, taban, eğim ve bilinmeyen bölgeler ayrı renklerde görülsün. Alt ve üst kotu farklı iki noktada tek göl kotuna düşülmediğini göster.
- [x] **PRE-02 · Akış.** Hız, normalize yön ve göreli etkiyi ayrı örnekle. +X, −X, +Z, −Z, sıfır hız ve eksik veri kontrollerini ekle. Okların yönünü mevcut su hareketiyle karşılaştır.
- [x] **PRE-03a · Reach ve PRE-06a · kıvrım.** (24.12.2026, `1210260d`.) İki bağlı reach, iki kıyı, karışım aralığı, düz kesim ve S dönüşü. Aynalanan sahnede iç/dış ve sağ/sol tutarlı yer değiştirir. Düz hatta birikim rastgele taraf seçmez.
- [x] **PRE-11a / PRE-12a · İlk uçtan uca kesit.** Bir deneme profili, tek mevcut bitki türü, aç/kapat, seed ve maske önizlemesi. Kayıt, yeniden açma ve Play’de aynı yerleşimi göster. Varsayılan kapalıyken gereksiz alan ve worker işi oluşturma.
- [x] **PRE-13a · Halka bağlantısı.** Alan parçalarını mevcut foliage hattına bağla. İş iptali, eski sürümü reddetme, tek sahiplik, komşu örnekleme ve silmeyi önce bir sınır hücresinde doğrula. Eksik parçada uyarı üret, kalan sahneyi çalıştır.

**Çıkış** · A2 örnekleri otomatik olarak doğrulanır. Bir nehirde yapılan düzenleme başka nehri ve gölü değiştirmez. İki yükleme sırasında aynı hücre özeti elde edilir. Yeni su çizim yolu yoktur.

**Kalan sınırlar** · Ekosistem bileşeni olan nehrin suyunda arazinin otu, çalısı
ve ağacı büyümez, taş ile döküntü kalır. Bileşensiz nehirde eski görünüm aynıdır.
Yeni World Builder dünyalarında profil örtüden gelir (22.12.2026, `cd5e2835`), eski dünyalarda bileşen Details’ten eklenir.
Gönderim süresi G6 sınırının üstündedir ve PRE’den bağımsızdır.

### Faz C — İlk oynanabilir kesit, kayalık orman deresi

- [x] **PRE-05 · Ana kaya ve taş grupları.** G1’de önce büyük kütleyi seç. Mevcut kaya ayak izini dışla. Orta taşları küme kenarına, küçükleri geçişlere yerleştir. Eğimli yüzeyde taban örnekleriyle gömülmeyi kontrol et. Köprü altı, geçit ve görüş hattını koru.
- [x] **PRE-06b / PRE-09a · Kıyı zemini.** 21 ve 26’daki gibi yalnız uygun iç yakada çakıl dili, dışta çıplak kesit ve kök alanı oluştur. Var olan yatak boyası ve ıslaklıktan başla. Sekiz terrain boya katmanı sınırını, fizik materyalini ve elle boyanmış alanı koru. Yerel kot yoksa gölün sabit yosun bandını uygulama.
- [x] **PRE-04a · Kıyı bitkileri.** Kayalık açıklık, seyrek alçak ot, eğrelti cebi, çalı ve arka plan ağacı arasındaki kademeleri kur. Aynı kamera ve seed’de kayalık Mountain ile gölgeli Forest ayrımını göster.
- [x] **PRE-10 · Odun, kök ve organik ayrıntı.** Gölün yön ve gömülme kurallarından yararlan. Devrik gövdenin iki uç temasını, açık kökün dik kıyıya bağını, dal ve yaprak birikiminin akıştan korunmasını denetle. Taş ve gövdenin içinden bitki çıkmasın.
- [x] **PRE-13b · İlk maliyet.** Ana kütle, orta katman ve ayrıntıyı sırayla açıp aynı açıdan çek. Play’de yürü, geçidi kullan ve kamerayı su hizasına indir. Görünür modelle fizik gövdesini karşılaştır.

**Çıkış** · G1 yakın, karşı yaka ve hareketli çekimde okunur. Taşlar zemine basar, küçük parçalar büyük şekli örtmez. Çift kaya, kesintisiz yosun kaplaması, havada kütük veya kapanan geçit kalmaz. Aynı anda PLE ve değişmeyen su kontrol edilir.

**Uygulama (18.12.2026, `602a76ea`, `adde3100`)** · Starter paketinde iki profil:
[MountainRiver](../../content/packs/starter/ecosystems/MountainRiver.riverecosystem.json) (15 katman) ve
[ForestCreek](../../content/packs/starter/ecosystems/ForestCreek.riverecosystem.json) (25 katman).

- **Engeller (K3).** Level’ın statik mesh ve şekilleri [sabit engel](../../src/features/foliage/waterObstacles.ts).
  Taşınan bir engel yalnız çevresindeki hücreleri yeniler. Göl ve arazi kuralları engel görmez.
- **Kıvrım bandı.** Katmanın `bend` alanı −1 dış, 0 düz, +1 iç kıyı. Çakıl dili iç, kızılağaç kökü dış kıyıda.
- **Çarpışma.** Büyük kaya, kütük ve dal göldeki convex + halka yolundan geçer. Gövdenin modelden taşması kütükte
  2,18 m’den 0,15 m’ye, kayada 0,43 m’den 0,20 m’ye indi (ölçek 1). Yalnız bu profillerin dört çarpışmalı modeli yeniden
  üretildi, diğer tarifler ve `assets/` eski gövdeyle duruyor.

**Yerleşim denetimi** · 11 ve 37687’nin tamamında, iki profilde: büyük ve orta taşların en alçak noktası her zaman
zeminin altında, dünya kayasıyla (533 ve 601) çakışma 0, dış kıyıda çakıl dili 0, iç kıyıda kök 0. Yeni büyük kayalar
suyun en dar yerinde genişliğin %77’sini açık bırakıyor. Yarıdan çok örtüşen büyük kaya 451’de 2.

**Maliyet** · Kapalı hâle göre fark, 1080p `high`, blok ortancaları:

| Profil | Poz | GPU p95 (sınır +1,0 ms) | Gönderim p50 (sınır +1,5 ms) | Bellek (sınır +48 MiB) |
|---|---|---|---|---|
| Mountain | G1 | +0,1 ms | +0,6 ms | +6 |
| Mountain | G2 | +0,5 ms | +0,8 ms | +6 |
| Forest | G1 | +0,4 ms | +1,2 ms | +18 |
| Forest | G2 | +1,05 ms | +1,4 ms | +19 |

Bu tablonun yerini aşağıdaki PRE-13b ölçümü aldı. Kapalı hâlin kendi G1 p95’i turlar arasında 14,55–14,88 ms oynadı, fark en son temiz tura göredir. Forest G2 sınırda. Mountain ölçümünden sonra üç kopya katman daha çıktı. İlk Forest’ta (41 katman) sırayla açınca G2
GPU p95: ana kütle +0,5, orta katman +1,05, ayrıntı +1,4 ms. Maliyeti model çeşidi sayısı belirliyor, bu yüzden benzer
çeşitler birleştirildi.

**Kıyı zemini (PRE-06b / 09a, 18.12.2026)** · [Maske](../../src/engine/water/ecosystem/riverBank.ts) nesnelerle aynı
kıvrım işaretini, yerel su kotunu ve kıyıya uzaklığı kullanır. İç kıyının alçak rafında çakıl dili sığ suya uzanır.
Dış kıyının yükselen kesitinde köklerin altındaki toprak görünür. Düz kesim, şelale, belirsiz veya çakışan örnekler
dışarıda kalır. `Bank Width` kara tarafını sınırlar, sıfırda zemin etkisi kapanır.

[Çizim](../../src/render/materials/riverBankSurface.ts) World Builder’ın dokulu `riverbed` ve `dirt` katmanlarını
mevcut kıyı ıslaklığından önce kullanır. İkisi de gerekli. Yeni katman, kayıtlı boya, kot veya fizik değişikliği yok.
Yol, kaya ve özel katmanlar baskınsa etki yoktur. Aynı doğal katmanda elle boyanmış zeminle otomatik boyayı
kayıt ayırt etmez. Bu alanlar da ekosistem açıkken görsel olarak etkilenebilir. 11 ve 37687’de 5 m genişlikte
40 ve 48 etkin parça, [ortak su atlasında](../../src/render/water/riverBank.ts) 0,63 ve 0,75 MiB ham veri.
Önceki maliyet tablosu bu eklemeyi içermez.

Forest Creek G2’de ekosistem açıkken yalnız kıyı gölgelendirmesi karşılaştırıldı. 1080p `high`, NVIDIA Ampere,
35 ısınma ve 90 ölçüm karesiyle tek turda GPU p95 açık 12,78 ms, kapalı 12,91 ms. Gönderim p50 açık 17,7 ms,
kapalı 12,8 ms. Gönderim farkı hedefi aşıyor. Ayrı açılışlarla alınan bu kısa örnek farkın nedenini göstermiyor.
PRE-13b’nin blok ölçümünde bu fark çıkmadı: kıyı zemini gönderime en çok +0,1 ms ekliyor.

**Geçişler (PRE-05, 18.12.2026)** · [Köprü ve yol şeritleri](../../src/engine/foliage/riverCrossings.ts) tabliye
aktörü yüklenmeden önce de çalışır. World Builder’ın deformasyonu kapalı `wb-road-` kesimlerinde iki uç arasındaki
genişliğe tabliyenin toplam 1 m payı eklenir. Yalnız yol genişliği kullanıldığında 11 taş ayak izi kenara taşıyordu.
[Yerleşim](../../src/engine/foliage/proceduralFoliage.ts) nehirde tabanın en uzun yarıçapını kullanır.
`road` boyasında merkez ve sekiz çevre örneği %15 eşiğiyle denetlenir. Tabanı tanımlı nesneler için
gerçek kıyıdan yerel su genişliğinin üçte birine kadar yer ayrılır. Bu seçim orta üçte biri akışa bırakır.

11 ve 37687’de iki profil, 566 büyük ve 2.951 orta taş. Denetim, sabit aktörleri yüklemeden yalnız
`boulder-*` ve `stones-*` katmanlarını tam yoğunlukta üretti. Üç gerçek tabliyenin izdüşümüyle çakışma 0.
G1 ve G2’deki altı geçiş noktasına en yakın taban 1,99 m uzakta. LOD0 üçgenlerinde kameradan hedefe
kesişim 0, yerel zemine değen veya gömülen en az bir köşesi olmayan model 0. Bu sayılar önceki
sabit engelli yerleşimden ayrı bir kontrol. 11’deki köprünün iki ucunda tabliye üstünde ot ve zemin görünüyor.
Bu çalışma nehir ekosisteminin kaya yerleşimini denetledi. Yol ile arazi birleşimi, elle yürüyüş ve araç geçişi açık.

**Odun, kök ve birikinti (PRE-10, 19.12.2026)** · Kütük ve dal türleri iki uç temasını (`contacts`) model uzayında taşır.
[Oturtma](../../src/engine/foliage/foliageRest.ts) parçayı bu iki noktadan araziye yatırır. Ucu boşta kalan, 35°’den dik
duran veya ortası toprağa gömülen yer reddedilir. Nehir profilinde dört yeni alan var, hepsi varsayılan kapalı:
`restOnEnds`, `keepClear` (sonraki katmanlar gövdenin içine girmez), `shelter` bandı ve `around.side` (akışın üstü veya altı).
Korunak, kıyı mesafesinden bulunan burun arkası ile kıvrımın iç yakasından büyük olanıdır. Göl profilleri bu alanları almaz.

Kıyı kökü `BankRoots` yeni üretildi (LOD0 1.400, LOD1 336 üçgen) ve kıyı ağacına bağlı, suya dönük durur.
World Builder kıyısı dik bir kesit değil, yaklaşık 21° eğimli. Kök bu eğime göre yapıldı.

11 ve 37687, aynı denetim önce ve sonra, yerleşim oyundakiyle aynı hücrelerden. Nehrin yanındaki sabit aktörler hesaba katılmadı:

| | Önce | Sonra |
|---|---|---|
| Forest kütüğü, bir ucu 2 cm’den çok havada | 50’de 16 | 40’ta 0 |
| Forest dalı | 177’de 64 | 120’de 0 |
| Mountain dalı | 67’de 33 | 25’te 0 |
| Kütük içinde kalan bitki, taş ve yaprak | 242 | 11 |
| Forest’ın bütün nehir üretimi, Node | 0,89–1,00 sn | 1,33–1,42 sn |

Korunak seçimi dalları iç yakada topladı ve sayılarını azalttı, en seyrek yer 37687’de Mountain (32 daldan 10’a).

**İlk maliyet (PRE-13b, 19.12.2026)** · `npm run measure:river-ecosystem`. Beş durum ayrı sayfalarda, dönüşümlü bloklarla, 1080p `high`.
Değerler aynı turdaki ekosistemsiz hâle göre farkın altı turdaki ortancası. 11’de G1, 37687’de G2 pozu:

| Profil, dünya | Durum | GPU p95 (sınır +1,0 ms) | GPU p50 | Gönderim p50 (sınır +1,5 ms) | Bellek (sınır +48 MiB) |
|---|---|---|---|---|---|
| Forest, 37687 | Kıyı zemini | +0,13 | +0,07 | +0,1 | +5,9 |
| | + ana kütle | +0,72 | +0,72 | +0,8 | +23,6 |
| | + orta katman | +0,79 | +0,79 | +1,0 | +24,1 |
| | Tam | **+1,44** | +1,31 | +0,9 | +25,0 |
| Forest, 11 | Kıyı zemini | 0 | +0,13 | +0,1 | +5,7 |
| | + ana kütle | +0,33 | +0,26 | +1,0 | +22,8 |
| | + orta katman | +0,26 | +0,33 | +0,9 | +22,9 |
| | Tam | +0,52 | +0,66 | +1,1 | +23,6 |
| Mountain, 37687 | Kıyı zemini | 0 | +0,07 | −0,1 | +6,4 |
| | + ana kütle | +0,26 | +0,20 | +0,3 | +10,1 |
| | + orta katman | +0,20 | +0,26 | +0,7 | +11,0 |
| | Tam | +0,85 | +0,72 | +0,8 | +11,9 |
| Mountain, 11 | Kıyı zemini | +0,26 | +0,07 | −0,1 | +5,6 |
| | + ana kütle | +0,13 | +0,13 | +0,4 | +9,7 |
| | + orta katman | +0,72 | +0,13 | +0,3 | +10,9 |
| | Tam | +0,33 | +0,39 | +0,6 | +11,6 |

Forest 37687’de GPU sınırı aşılıyor, altı turun hepsinde (+1,25 ile +1,77). Artışın yarısı ana kütleden, yarısı ayrıntıdan
(ot, eğrelti, yaprak). Azaltma PRE-13e’de. Diğer üçü sınırın altında, ama 11’de p95 turdan tura 1–2 ms oynuyor, orada p50’ye bak.

**Yürüyüş ve çarpışma (PRE-13b)** · Starter karakteri gerçek tuşlarla iki kıyıyı ve sığ geçişleri 1,6 m/s ile yürüdü.
İlk koşuda çapraz kütüklerin çevresinde görünmez duvar çıktı: hareket, dışbükey gövdenin kendisine değil eksenlere hizalı
kutusuna çarpıyordu. [Gövde artık yere düşen siluetini veriyor](../../src/engine/physics/physicsBodies.ts). Bu bütün
oyunlardaki statik dışbükey gövdeleri etkiler. Navigasyon aynı silueti okur, testleri geçti, tarayıcıda ayrıca denenmedi.

| 37687 | Önce | Sonra |
|---|---|---|
| Forest, durduğu yer / varamadığı durak | 18 / 2 | 2 / 0 |
| Mountain, durduğu yer / varamadığı durak | 14 / 2 | 0 / 0 |

Kalan iki duruşta karakterin 0,3 m yanında gerçek bir dal ve taş var. 11’de iki profil de takılmadan bitti. Dört koşuda
50 ms’yi aşan kare en çok 3. Çarpışmalı kaya, kütük ve dallarda fizik ile LOD0 karşılaştırması: delik 0, görünmez gövde 0,
fark p95 kayada en çok 0,19 m, kütükte 0,22 m, dalda 0,29 m.

**Açık** · Arazinin kendi ağaçları kütüklerden uzak durmuyor, 11’de bir huş bir kütüğün ucuna değiyor. Ağaçların çarpışma gövdesi
yok (PLE planında ayrı iş), karakter kıyı ağacının içinden geçer. Köprü üstünde yürüyüş denenmedi. Forest’ın GPU aşımı PRE-13e’de. Görsel kabul verildi (kullanıcı, 19.12.2026). World Builder’ın kendi yuvarlak nehir
kayalarının altı yer yer açıkta, K3 gereği dokunulmadı.

### Faz D — Kesintisiz koridor, üç profil ve World Builder

- [x] **PRE-04b / PRE-11b · Profil paketi.** Mountain, Forest ve Temperate için tekrar kullanılan ve eksik türleri tamamla. G0’da yamaç ağaçlarıyla kıyı ağaçlarının birleşimini, 14’te gölgeli sık örtüyü, 17’de açık çakıl bankını göster. Üç profili ortak geometride ve kendi uygun sahnesinde karşılaştır.
- [x] **PRE-12b · Üretim ve kayıt.** (World Builder’da profil veya kapalı seçimi ve tohum 22.12.2026’da bitti, Yüzey.8.4c. Aktör ayarları 24.12.2026’da bitti, `010cb564`.) World Builder’da profil veya kapalı seçimi, aktörde kategori ve katman yoğunluğu, kıyı genişliği, eğrilik ve korunak etkisi. Seed ve ayarlar brief’ten Play’e korunur. Eski brief, eksik paket, kopyalama, silme, geri alma ve yeniden açmayı dene.
- [x] **PRE-12c · Yerel düzenleme.** (24.12.2026, son dilim `d949fd59`.) Reach seçimi, sağ/sol, geçiş, boya, silgi, dışlama, kilit, yerel yeniden üretim ve maske önizlemesi. Tek fırça hareketi tek Undo olur. Hat kısaltma, bölme ve profili geri yükleme sonrası kilit ve kullanıcı nesnelerini denetle.
- [x] **PRE-03b / PRE-13c · Teşhis.** (25.12.2026, son dilim `b7526b6c`. Kullanıcı aynı gün onayladı.) Editör ve ajan için §11 sayımlarını ekle. Tek kıyı düzenlemesi öncesi/sonrası değişen hücreleri, bağımlı stand’ları ve değişmeyen komşu özetlerini kaydet. G0 uzak LOD ve yakın geçiş ölçümünü tekrarlanabilir rotaya bağla.

**Aktör ayarları (PRE-12b, 24.12.2026)** · Details’te altı kategori yoğunluğu (Bank Plants, Reeds, Bank Trees, Rocks, Gravel, Deadwood), profilin listesinden seçilen katman yoğunluğu, Curvature Influence ve Shelter Influence var. `forge edit set` aynı alanları yazar. Su altı, yüzen ve yosun kategorileri kendi katmanlarıyla Faz E’de eklenir.

- Varsayılan değerlerde dört profilin kuralları öncekiyle aynı.
- One per Cluster katmanları (ağaç, büyük kaya, iri çakıl, kütük) yoğunluğu okumaz, çarpan kümelere uygulanır. 1’in altında aynı örneklerin bir kısmı kalır ve diğerleri yerinden oynamaz. 1’in üstünde ortak ızgara sıklaşır ve yerler değişir.
- Yalnız kendi kategorisindeki kayanın çevresinde büyüyen taşlar kategori çarpanını kaya sayısından alır, ikinci kez çarpılmaz (`8b53743e`). Sıkışık çakıl kümelerinin çevresindeki ince çakıl bu yüzden 0,5’te neredeyse aynı kalır.
- Etki ayarları bandı tam aralığa doğru genişletir, 0’da bant kalkar.
- 1’in üstündeki yoğunluklar §13’ün GPU sınırına göre ölçülmedi. Üç profil varsayılanda da sınıra yakın.
- Brief’ten yeniden kurulan dünya nehir aktörünü yeniden yazar, elle verilen bu ayarlar brief’te tutulmaz.

**Profil paketi (PRE-04b / PRE-11b, 19.12.2026)** · Mountain River’ın üst kıyısında seyrek genç çam ve su kenarında atkuyruğu var. Forest Creek’te kızılağaçlar yamaç örtüsüne bağlanıyor. Eğreltilerin arasına yer yer geniş yapraklı Petasites ve bataklık çiçeği giriyor. Temperate River’da söğüt, kızılağaç, kavak ve çalılar ağırlıkla dış kıyıda. İç kıvrımın alçak rafına çakıl ve yuvarlak taş, üst kenarına su nanesi ve korunaklı ceplere seyrek kamış ile hasır otu geliyor. İlgili profil River aktörünün Details alanında seçilebilir. [MountainRiver](../../content/packs/starter/ecosystems/MountainRiver.riverecosystem.json) · [ForestCreek](../../content/packs/starter/ecosystems/ForestCreek.riverecosystem.json) · [TemperateRiver](../../content/packs/starter/ecosystems/TemperateRiver.riverecosystem.json)

Atkuyruğu, Petasites ve su nanesi ortak bitki üreticisinde ayrı biçimler. Her tarif iki tohum ve iki ayrıntı düzeyi üretir. Üç tarif tekrar üretildiğinde toplam 33 çıktı aynı kaldı. [Atkuyruğu](../../content/packs/starter/procgen/grass/RiverHorsetail.grassrecipe.json) · [Petasites](../../content/packs/starter/procgen/grass/RiverButterbur.grassrecipe.json) · [Su nanesi](../../content/packs/starter/procgen/grass/RiverWaterMint.grassrecipe.json)

**Yerleşim** · 11, 37687 ve 1042 dünyalarında 32 m’lik hücreler tam yoğunlukla üretildi. Kayıt `.forge-cache/pre04b-review/placement-all.json`. Sayıma çevredeki sabit sahne engelleri ve kameranın görüş bütçesi dahil değil. Ortak 11 dünyasında Mountain 182, Forest 77, Temperate 22 büyük kaya üretti. Forest’ta 2.458 eğrelti ve 422 Petasites öbeği var. Temperate’in çakıl katmanında 11’de 1.144, 37687’de 2.461 örnek var. Üç dünyada da Temperate’in çakıl ve çakıl bankı taşları dış kıyıya veya ana akışın ortasına taşmadı.

**Çekimler** · `.forge-cache/pre04b-review/index.html`. 11’de üç profil G0 ve G1’de aynı kamera ve saatle karşılaştırıldı. Forest Creek için 1042’nin alçak tepeleri, Temperate River için 37687’nin kıvrımı kullanıldı. Üç yeni bitkinin yakın çekimi de var. Kullanıcı üç profilin görsel kabulünü verdi (19.12.2026). 37687’de çakıl bankı 17 numaralı referanstakinden dar ve bu vadide hasır otu çıkmadı. Maliyet, yürüyüş ve hareketli LOD için §13’teki ölçümler ayrıca yapılacak.

**Paket 1 çıkışı** · G0 ve G1, üç ayırt edilebilir profil, yeni ve eski dünya, editör → kayıt → Play, Lake ve nehir ağzı kontrolü, §13 maliyet farkı birlikte değerlendirilir. Su altına bağlı iş beklese de kıyı paketi bağımsız teslim edilebilir.

### Faz E — Sığ akarsu, yüzen yaprak ve hareket

- [x] **PRE-09c · Su yüzeyi ve kıyı geçişi.** (Görsel kabul: kullanıcı, 21.12.2026. Hareketli kararlılık ve yeni banklar Yüzey.8.5’te denetlendi, 22.12.2026. Yenilenen dalga ve köpük `3eda2952`: kullanıcı kabul etti, 26.12.2026.) [§06.2’deki](#su-gorunumu) göl suyu işlevlerini ortaklaştır ve nehrin yerel kot/derinlik/akış verisine bağla. EnglandRPG referansıyla 37687 Temperate River’da A0 / A / B karşılaştırmasını yap. Su hizası ve eğik kıyı bakışında sığlığı, çok ölçekli dalgacıkları, yansımayı ve hareket kararlılığını ölç. Gölün kabul edilmiş görünümünü karşılaştır. Seçilen adayı PRE-06d yatağında yerel akıntı ve taş çevresi etkileriyle yeniden değerlendir.
- [x] **PRE-07a / PRE-09b · Görünürlük deneyi.** (25.12.2026, son dilim `727a36db`; yaprak ve taş kullanıcı kararıyla devam ediyor, köklü öbek yalnız sakin ceplerde.) G2 ve G3’te birer yüzey yaprağı, köklü dal ve dip taşı dene. Kıyıdan, su hizasından ve yukarıdan dalga boyunca izle. Kökün gerçek yüksekliğini ve görülebildiği mesafeyi kaydet. Bir katmandaki başarısızlık diğerinin durumunu değiştirmez.
- [x] **PRE-07b · Sakin cep.** 01, 19, 20, 41 ve 42’ye göre sığ kenarda saz, korunaklı suda nilüfer ve küçük yüzen yaprak kümeleri. Köklü su altı öbeği de yalnız bu ceplerde (kullanıcı, 25.12.2026). Açık su payını cep başına sınırla. Korunak kaybolduğunda ve hızlı ana kanalda yüzücü sayısı sıfır olmalı.
- [x] **PRE-07c · Yönlü akarsu.** (27.12.2026, teknik deneme tamamlandı ve kullanıcı görselleri onayladı.) 02, 18 ve 40 için önce tek bir Ranunculus kümesinin dallı yaprağını, beyaz çiçeğini ve kökünü yakın planda doğrula. Sonra akışa uzanan kesikli kümeler kur. Su teresi, su yıldızı, su otu, şerit yaprak ve kayaya tutunan yosunu §03’e göre farklı bölgelerde dene.
- [x] **PRE-08 · Hareket.** (27.12.2026, teknik kontroller geçti ve kullanıcı görsel kabulü verdi.) Kökten uca artan eğilme, tür sertliği, farklı fazlar, su üstü rüzgârı ve dalga takibini bitki tarafında uygula. Akıntıyı durdur, yönü ters çevir, kamera ve yansıma LOD sınırlarını geç. Kök kayması, suya girip çıkan yüzücü, senkron salınım veya kırpılan yaprak varsa kabul etme.
- [x] **PRE-11c · Wetland ve Vegetated Stream.** (27.12.2026, teknik kontroller geçti ve kullanıcı görsel kabulü verdi.) Aynı ışıkta birinde yanal saz ve sakin cep, diğerinde akış içi çiçek adaları baskın olsun. Su altı görünürlüğü düşük durumda yalnız fayda sağlayan katman kalsın.

**Çıkış** · G2 ve G3 ayrı ayrı sabit görüntü ve hareketle değerlendirilir. Gerekli veri veya görünürlük sağlanmadığında ilgili satır “engelli” kalır. Su görünümü PRE-09c’nin kendi görsel ölçütleriyle seçilir ve bitki görünürlüğü bu su üzerinden değerlendirilir.

### Faz F — Profil çeşitliliği, doğal geçiş ve mevsim

- [x] **PRE-11d · Mediterranean.** (27.12.2026, teknik kontroller geçti ve kullanıcı görsel kabulü verdi.) Açık taş, kuru üst yaka, dar nemli alt bölge ve noktasal çiçekli çalı. 15’teki ayrımı ortam ışığını veya su rengini değiştirerek üretme.
- [x] **PRE-14a · Braided ve mevcut adalar.** (27.12.2026, teknik kontroller geçti ve kullanıcı görsel kabulü verdi.) 13 ve 24 için mevcut su kolları ile gerçek kuru adayı doğrula. İki kıyıya tek sahiplik ver. Uygun örnek yoksa profili gerekçesiyle devre dışı göster. Tek bant çakıl görüntüsü çok kollu nehir kabulü sağlamaz.
- [x] **PRE-06d / Yüzey.8 · Organik yatak.** (Kabul: kullanıcı, 22.12.2026.) [§06.1’deki](#dogal-nehir-yatagi) boyuna ve enine geometrik değişkenliği gerçek bölgesel terrain tabanında üret. İlk örnekte aynı nehir boyunca daralma, genişleme, sığ geçiş, derin cep ve asimetrik kıvrım oluştur. Kesitlerden yerel genişlik ve derinliği, ortak su–taban–fizik sınırını ve köprü/ağız/düşü geçişlerini doğrula. İkinci seed/profil ve kamera hareketiyle karşılaştır.
- [x] **PRE-06c / PRE-11e · Boyuna geçiş.** (27.12.2026, teknik kontroller geçti ve kullanıcı görsel kabulü verdi.) PRE-06d’nin gerçek yatağında taşlık sığ geçiş → derin cep → açık akış → çakıl bankı → korunaklı cep dizisini uygun kesimlerde kur. Profil sınırından iki yönde geç. Aynı türler çizgi halinde kesilmez, uygun olmayan habitat karışımla açılmaz.
- [x] **PRE-15 · Mevsim.** (27.12.2026, teknik kontroller geçti ve kullanıcı görsel kabulü verdi.) Mevcut mevsim girdisiyle ilkbahar sürgünü, yaz çiçeklenmesi, sonbahar kuruması ve kış siluetini karşılaştır. Tür bazında görünürlük ve renk değişir. Sabit kaya, odun, kullanıcı kilidi ve kök konumları değişmez. Nehirde buz üretme.

**Çıkış** · Yedi profil için ayrı sonuç satırı, uygun sahne ve karşı örnek bulunur. Braided için geometri eksikliği belirtilir. Mevsim geçişinde yerleşim sıçraması ve ilk kullanım takılması kontrol edilir.

### Faz G — Uzun nehir, performans ve son kabul

- [x] **PRE-13d · Ölçek.** Uzun koridor, yoğun kıyı, iki nehir, göl ve okyanus birleşimi ile §13 deneylerini tamamla. Hücre kuyruğu, etkin alan, ilk üretim ve silme sonrası kaynakları karşılaştır. Tepe maliyetini doğuran katmanı belirle. (29.12.2026’da kapandı: yinelenen pipeline’lar düzeltildi, uçuş ve tepe birer kez yeniden ölçüldü. Kalan aşımlar PRE-13e’de.)
- [ ] **PRE-13e · Kalite ayarı.** (37687’de köpük dahil p95 farkı, yürüyüş / havadan: Forest Creek +0,84–0,92 / +1,05–1,08, Mountain River +0,88 / +0,98, Temperate River +0,76–0,87 / +0,93–1,08 ms. RiverValley’de Temperate River +0,92 / +1,07. Havadan küçük aşımı kullanıcı kabul etti, 22.12.2026. 11’de G0 rotasında Forest Creek 35–60 m’den +1,11 / +1,25, Mountain River en çok +0,66 ms, 25.12.2026.) Aşım varsa önce görünmeyen veya yinelenen işi azalt. Sadece etkilenen ölçümü ve görsel rotayı yeniden değerlendir. Uzak temsil ve yansıma için kazanç ile kaybı aynı tabloda göster.
- [ ] **Kapanış.** §15’i gerçek kanıtlarla doldur. G0–G3, yedi profil, morfoloji, dört mevsim ve hareket kayıtlarında açık kalan kusurları ayrı listele. Aynı sonuç ikinci seed’de de aranır. Görsel kapanış kullanıcı değerlendirmesiyle kaydedilir.

### Faz H — Ayrı kapsam, PRE-14b

**21.12.2026** · Aynı kanal içinde kalan kuru bank ve adacık kullanıcının [görsel hedefiyle](FORGE_WEBGPU_REBUILD_PLAN.md#yuzey-8-hedef) Yüzey.8.4a kapsamına alındı. Aşağısı ayrı spline isteyen ada ve yan kanal içindir.

Yeni adacık veya yan kanal oluşturmak için önce terrain değişikliği, spline topolojisi, su sahipliği, köprüler, kayıt ve geri dönüş etkisini ayrı incele. Açık kapsam kararı olmadan uygulanmaz. H, mevcut geometri üzerindeki PRE tesliminin ön koşulu değildir.

<a id="kabul"></a>

## 15 — Kabul ve kanıt kaydı

### Doğrudan doğrulamalar

Uygulamada değişen davranışa karşılık gelen kontroller seçilir. Aşağıdakiler mevcut test ve araç örnekleridir. PRE’ye özgü eksik senaryolar ilgili fazın işidir. Her fazda topluca çalıştırılacak bir komut listesi değildir.

| Değişen alan | Mevcut dayanak | PRE’de eklenecek kanıt |
|---|---|---|
| Su, geometri ve maske | [shoreWetness.test.ts](../../src/render/water/shoreWetness.test.ts), [waterPort.test.ts](../../src/engine/water/waterPort.test.ts), [lakeWaterField.test.ts](../../src/engine/water/ecosystem/lakeWaterField.test.ts), [riverCourse.test.ts](../../src/engine/worldbuilder/riverCourse.test.ts) | A2 kesitlerinde bilinen kot, kuru delik, taraf, kıvrım ve ağız sahipliği. Geçersiz suda üretilen örnek sayısı 0. PRE-06d’de boyuna genişlik/derinlik, asimetrik enkesit, ortak fizik tabanı, tile sınırı ve eski brief karşılaştırması. |
| Yerleşim ve maliyet | [proceduralFoliage.test.ts](../../src/engine/foliage/proceduralFoliage.test.ts), [foliageAnchor.test.ts](../../src/engine/foliage/foliageAnchor.test.ts), [lakeEcosystemRules.test.ts](../../src/engine/water/ecosystem/lakeEcosystemRules.test.ts) | Aynı girdiyle sıralanmış kimlik ve dönüşüm özeti eşit. İkinci seed’de desen farklı. Yinelenen kimlik, sınır kopyası, dışlamaya giren ayak izi ve eski iş kabulü 0. |
| Üretim ve editör | [worldLevel.test.ts](../../src/engine/worldbuilder/build/worldLevel.test.ts), [waterAuthoring.spec.ts](../../tests/editor/waterAuthoring.spec.ts), [World Builder](../../tests/editor/worldBuilder.spec.ts) | Eski brief karşılaştırması, tek Undo, kayıt/yükleme, seçili nehir/katman dışında değişim 0. Paylaşılan göl yolu değişirse PLE-08 kontrolü. |
| Görüntü ve hareket | [Ocean yüzeyi](../../tests/smoke/oceanSurface.smoke.ts), [göl sahnesi](../../tests/smoke/lakeEcosystemScene.ts), §13 | Ekosistemsiz önce/sonra, aynı koşullarda açık görünüm, yürüyüş ve su hizası kaydı. WebGPU hataları, yansıma ve gölge kontrolü. PRE-09c’de A0 / A / B, sabit ve hareketli kamera, sığlık, dalga filtreleme ve yansıma kaybı. |

Örneğin ortak foliage davranışı değiştiğinde `npm.cmd run test -- src/engine/foliage/proceduralFoliage.test.ts src/engine/water/ecosystem/lakeEcosystemRules.test.ts` uygulanabilir. Ortak düzenleme yolunda `npm.cmd run smoke:editor:webgpu -- worldBuilder.spec.ts -g "PLE-08"` yalnız göl regresyonudur. Yeni PRE editör testi ayrıca seçilir. İçerik değiştiğinde ilgili asset, şema veya katman sınırı kontrolünü ekle. Belge değişikliğinde diff ve doğrudan tutarlılık kontrolü yeterlidir. Tam kapı yalnız açık talep veya istenmiş push öncesindedir.

### Görsel inceleme yöntemi

1. Aynı kamera ve zamanla **önceki su / yeni sürüm kapalı / yeni sürüm açık / maske** dizisini oluştur. Fotoğraf ile motor arasındaki farkı kompozisyon üzerinden değerlendir. Piksel karşılaştırmasını yalnız aynı motor sahnesinin tekrarlanabilir çekimlerinde kullan.
2. Her G kadrajında geniş görünüm, yakın temas ve karşı kıyıyı kontrol et. En az bir kesintisiz yaklaşma ve geri çekilme kaydı al. Yüzücülerde dalga döngüsü, hareketli türlerde kök ve uç aynı anda görülsün. Teşhis renkleri son görselde kapalı olsun.
3. **Açık su, kütle ve boşluk dengesi, zemin teması, tür silueti, hareket ve LOD** için ayrı ayrı “geçti / düzeltilecek / ölçülemedi” yaz. İhlali görüntüdeki konum ve zamanla belirt. Kapanan akış yolu, yüzme, gömülme, gözle görünür tekrar veya sıçrama başka bir güçlü kadrajla telafi edilmez.
4. Önerilen çıktı adları `render-refs/candidates/pre-<faz>-<kadraj>-<seed>-<durum>.png` ve `render-refs/runs/<tarih>-pre-<faz>.json`. İlgili video, komut, çalışma sürümü ve sahne tanımını kayda bağla. Aday görüntü onaylanmadan kabul edilmiş temel görüntünün üzerine yazma.

### Fonksiyonel ve görsel kabul

- [ ] Ekosistem açılıp kapatıldığında seçilmiş River yatak ve su ayarları korunuyor. Aynı kamera ve ayarlarla regresyon kontrolü yapıldı. Bitki/prop gölgesi ve örtüşmesinden doğan doğal çevre farkları ayrı su görünümü adaylarıyla karşılaştırıldı.
- [ ] Yeni nehirde ıslak kanal genişliği ve gerçek derinlik boyuna değişiyor. Dar ve geniş kesimler, sığ taşlık geçiş, derin cep, su altına devam eden iç kıyı rafı ve derin dış kıyı uygun yerlerde okunuyor. Boyuna su kotu sürekli, iki kıyı asimetrik ve geçişler doğal.
- [ ] Yatak, su şeridi, kıyı maskeleri, bitki kökleri ve fizik aynı yerel yüzeyden örnekleniyor. Tile geçişi ve kamera LOD’u boyunca kuru boşluk, su sızıntısı, yükseklik sıçraması ve yol/köprü/ağız bağlantısı kaybı yok.
- [ ] Göl ve nehir ortak su optiği, çok ölçekli dalga ayrıntısı ve filtreleme işlevlerini kullanıyor. Gölün kabul edilmiş görünümü, ayarları ve ilgili hareket davranışları önce/sonra karşılaştırıldı. Su hizasında ve eğik kıyı bakışında sığda dip okunuyor, dalgalar kıyıya doğru yatışıyor, yansıma doğal biçimde kırılıyor. Daralma, sığ taşlık kesim ve sakin cep arasında yerel akış farkı okunuyor. A0 / A / B görüntüleri ve seçilen yansıma yolu için hareket kararlılığı ve GPU maliyeti kaydedildi. Yeni yatakla birleşik görsel sonuç kullanıcı tarafından değerlendirildi.
- [ ] Göl/PLE'nin mevcut işlevleri, profilleri, editörü, save/load ve üretimi korunuyor. İlgili mevcut testler çalıştırıldı. Ocean davranışı bozulmadı.
- [ ] World Builder'da yeni nehir eklenip ekosistem etkinleştirildiğinde otomatik doğal çevre oluşuyor. Eski sahneler değişmeden yükleniyor.
- [x] Mountain, Forest ve Temperate test sahneleri birbirinden görsel olarak ayırt ediliyor. Yoğun kümeler ve doğal açıklıklar var.
- [ ] Sağ/sol kıyılar ve nehir boyunca reach'ler bağımsız değişebiliyor. Uygun kıvrımlarda birikim/aşınma kompozisyonları farklı.
- [ ] Bitkiler gerçek kıyı/derinlik/akıntı uygunluğuna göre yerleşiyor. Hızlı ana kanalda nilüfer/su mercimeği varsayılan olarak üretilmiyor. Görünür kuru zemin/su uyumsuzluğu yok.
- [ ] Kayalar tabana oturuyor. İlişkili yosun, küçük taş, dal ve kıyı bitkileri doğal kompozisyon oluşturuyor. Rastgele tekdüze dağılım yok.
- [ ] Akıntı animasyonu doğru yöne hizalanıyor, kök sabit kalıyor. Farklı fazlar ve uygun LOD davranışı var.
- [ ] Eksik geometri, akış, su yüzeyi veya taban verisinde güvenli fallback var. Sahne hata vermiyor.
- [ ] Yol, köprü, geçiş alanı ve kullanıcı nesneleri korunuyor.

### Determinizm, editör ve performans kabulü

- [ ] Aynı seed + profil + geometri + ayarlar aynı instance yerleşimini ve kimliklerini üretiyor. Chunk sırası sonucu değiştirmiyor.
- [ ] Nehir şekli/uzunluğu değişince etkilenen reach'ler yeniden üretiliyor. Komşu geçişlerde kopya nesne veya belirgin dikiş yok.
- [ ] Yerel yeniden üretim diğer reach'leri ve kilitli nesneleri değiştirmiyor. Stale async sonuçlar uygulanmıyor.
- [ ] Profil, katman, seed, override, undo/redo, save/load, duplicate/delete ve ekosistem kapatma tutarlı.
- [ ] Yakın/orta/uzak LOD davranışı gözlemlendi. Frame time, bellek, draw call ve instance ölçümleri kaydedildi.
- [ ] Tekrarlı üretim, scene reload ve delete sonrasında kaynak sızıntısı yok (mevcut ölçüm altyapısı dahilinde doğrulandı).
- [ ] Yoğun kıyı ve uzun nehir benchmark'ları, sahne görüntüleri ve test çıktıları teslim edildi.

- [ ] G0–G3 sabit ve hareketli çekimleri ile §16’daki 56 referansın karşılıkları incelendi. Açık kalan farklar fotoğraf numarasıyla kaydedildi.
- [ ] Yedi profilin ve dört mevsimin sonuçları ayrı kaydedildi. Çok kollu sahne bulunamadıysa Braided kabulü açık tutuldu.

### İlerleme kaydı

| Tarih | Çalışma | Teknik kanıt | Görsel kabul | Sonraki adım |
|---|---|---|---|---|
| 16.12.2026 | v2.0 · Plan ve referans eşlemesi | Kod yolları ve 56 fotoğraf incelendi. Çalışma zamanı ölçülmedi. | Bekliyor | A1 · G0–G3 sahne ve kamera tanımı |
| 18.12.2026 | A1 · Dört sabit kamera ve iki düzenlenebilir dünya | İki bağımsız kurulumda 12 geçiş noktası ve 4 sığlık örneği birebir aynı. G1 kıyıdan 1,60 m, G2 cebi 0,496 m derinlikte, G3 sığlığı 0,322–0,329 m. Şelale sayıları 4 ve 3. Yerel granit kütüphanesi eksik olduğundan World Builder üretilmiş kayaları kullandı. | G1 açık yaka ve G2 korunak görünümü bekliyor | A2 · Kontrol geometrileri |
| 18.12.2026 | A2 · Kontrol geometrileri | [8 kesit testi](../../src/engine/water/ecosystem/riverControls.test.ts) ve şelale, kıyı ıslaklığı, göl alanı, şelale kayalarıyla birlikte 5 dosyada 31 test geçti. +X sağında +Z, tersinde −Z. Köprü yaklaşımı ve çift su sahipliği korunacak alan. Eksik tile, kuru eşik ve iki kol arası geçişe kapalı. | Geometri kontrolü. PRE yerleşimi henüz yok. | A3 · Temiz ve işaretli çekim |
| 18.12.2026 | A3 · [Çekim düzeneği](../../tests/smoke/riverReference.measure.ts) | Playwright dört testi buldu. Smoke TypeScript kontrolü geçti. 11 ve 37687 için sorgu şeridi 17.960 ve 18.460 üçgen, nehir kaya aktörü 69 ve 67. | Chrome bulunamadı. Chromium 156 WebGPU adaptörü döndürmedi. Görüntü, dip görünürlüğü ve dalga sapması açık. | A4 · Ölçüm ve envanter |
| 18.12.2026 | A4 · [Kapalı ölçüm](../../tests/smoke/riverBaseline.ts), şelalesiz kontrol, §16 envanteri ve K1–K2 etkisi | Üç dünya, beş kadraj. 56 referans tekil sınıflandırıldı. Sentetik karelerle yakalama ayrımı ve eksik zaman damgası kontrol edildi. | GPU maliyeti ve oynaklık ölçülemedi. A açık. | Donanımlı Chrome’da `npm run measure:river-reference` |
| 18.12.2026 | A1, A3, A4 · Gerçek WebGPU çekimi ve ölçümü | Beş kadraj hatasız geçti, maliyet ve oynaklık Faz A bölümünde. G0 kamerası değişti: eski açıda su ağaçların altında kalıyordu, yenisi suyun 68 m üstünden koridoru ve dönüşü gösteriyor. | Çekimler kullanıcı kabulü bekliyor: `render-refs/candidates/2026-12-18T15*` ve `T14-59-54-649Z` | B · Saf geometri |
| 18.12.2026 | B · [Kesit, kıyı çizgisi, akış ve kıvrım](../../src/engine/water/ecosystem/riverSections.ts) (PRE-01, PRE-02, PRE-06a’nın saf kısmı) | 13 yeni test ve 8 kontrol geometrisi geçti. Üç gerçek nehirde her sınır parçasının ıslak ve kuru yanı su sorgusuyla aynı, 0 uyuşmazlık. Nehir başına 13–16 ms. Şelale ve çıkış rampası ayrı tür. | Henüz ekranda bir şey yok | K1, K2 ve K6 kararı |
| 18.12.2026 | K6 · Su kıyıya ulaşıyor | 3 yeni test ve mevcut 101 su testi geçti. Beş kadraj gerçek WebGPU’da hatasız. | Önce / sonra G1 ve G2’de görüldü, kullanıcı kabulü bekliyor | K1 parçaları |
| 18.12.2026 | K1 · [Habitat parçaları](../../src/engine/water/ecosystem/riverHabitat.ts) (PRE-01 ve PRE-02’nin verisi) | 12 test. Üç gerçek nehirde ıslaklık, kot ve dikiş uyuşmazlığı 0, kıyı mesafesi kaba kuvvetle aynı. Nehir başına 57–108 parça, parça 46,8 KB, ortanca 0,7–1,0 ms. Analiz 45–85 ms. | Henüz ekranda bir şey yok | PRE-11a / 12a / 13a |
| 18.12.2026 | PRE-11a / 12a / 13a · [Bileşen ve profil](../../src/features/water/schema.ts), [foliage bağlantısı](../../src/features/foliage/waterEcosystems.ts), Show > River Habitat (`95876a78`) | [Editör testi](../../tests/editor/riverEcosystem.spec.ts) gerçek WebGPU’da geçti: ekleme, tohum, Undo, kayıt, yeniden açma ve Play’de aynı yerleşim özeti, kapalıyken ilk hâl, susuz nehirde bekleme yok. Göl ve deniz editör testleri geçti. Habitat üretimi G1 / G2 nehirlerinde Node’da 125–186 ms, en uzun dilim ısınınca 3–7,5 ms, soğukta 14,7 ms, 3 MB. Kapalı / açık GPU p50: G1 14,35 / 14,48 ms, G2 11,40 / 11,40 ms. Gönderim p50: G1 10,6 / 10,8 ms, G2 7,0 / 7,2 ms. | G1 ve G2 kapalı / açık çekimleri kullanıcı kabulü bekliyor: `render-refs/candidates/2026-12-18T15-59*`, `T16-0*` | K3 kararı, sonra Faz C |
| 18.12.2026 | K3, PRE-04a, 05, 10 ve 13b’nin ilk hâli · İki profil, engeller, kıvrım bandı (`adde3100`) | Nehir, göl ve okyanus editör testleri gerçek WebGPU’da 5/5. Engel uzaklaşınca bitki geri geliyor. Yerleşim ve maliyet Faz C bölümünde. Üç eski hata düzeldi (`602a76ea`): büyük çarpışma gövdeleri, ters sarılı meşe yaprakları, sıkıştırılmış modellerin eksik sınırları. | Görsel kabul bekliyor: `render-refs/candidates/pre-c-2026-12-18`. Tam `gate` çalışmadı | PRE-06b / 09a |
| 18.12.2026 | PRE-06b / 09a · Kıyı zemini | 37 odaklı test ve tarayıcı TypeScript kontrolü geçti. Gerçek WebGPU’da 37687, iki profil, dört açı. Forest Creek için aynı açılarda yalnız zemin etkisi kapalı kontrol. Yerel karşılaştırma `.forge-cache/pre-review/index.html` | Görsel kabul ve gönderim maliyetinin PRE-13b’de doğrulanması açık. Doğal katmanda el boyası ayrı tanınmıyor. | PRE-05 · Köprü altı, geçit ve görüş hattı |
| 18.12.2026 | PRE-05 · Kaya tabanı, köprü altı, geçit ve görüş hattı | [Yerleşim testleri](../../src/engine/water/ecosystem/riverHabitatSet.test.ts), 3.517 taş, üç tabliye, iki profil. Yerel denetim `.forge-cache/pre05-check.mts`. Gerçek WebGPU’da Mountain River G1, ters açı ve köprü çekimleri `.forge-cache/pre05-review/` | Köprü uçlarında ot ve zemin görünüyor. Play geçişi ve görsel kabul açık. | PRE-10 · Kütük ve kök desteği |
| 19.12.2026 | PRE-10 · Odun, kök ve birikinti | Foliage, su, üretim ve starter testleri geçti (`geologyCoast` toplu koşuda zaman aşımına uğradı, tek başına geçti). Nehir editör testi gerçek WebGPU’da 2/2. Göl profillerinin yerleşimi sentetik gölde HEAD ile aynı bayt. İki profil, iki dünya gerçek WebGPU’da hatasız. Yerel yerleşim denetimi `.forge-cache/pre10-check.mts`, çekimler `.forge-cache/pre10-review/`. | Görsel kabul açık. Arazi ağacı ile kütük çakışabiliyor. Kökler uzaktan ince görünüyor. | PRE-13b · İlk maliyet |
| 19.12.2026 | PRE-13b · İlk maliyet ve yürüyüş | Gerçek WebGPU’da dört maliyet, dört yürüyüş ve dört çarpışma ölçümü tamamlandı. Forest 37687’de GPU p95 +1,44 ms, sınır +1,0. Dışbükey gövdelerin görünmez duvarı düzeltildi, yeni test eski kodda düşüyor. Fizik, hareket, navigasyon ve foliage testleri 542/542, tip, katman, dosya boyutu ve Node yükleme denetimleri temiz | Görsel kabul, köprü üstünde yürüyüş, Forest GPU aşımı (PRE-13e). | Görsel kabul, ardından PRE-04b / PRE-11b |
| 19.12.2026 | Faz C · Görsel kabul | PRE-13b katman karşılaştırması, su hizası ve yürüyüş çekimleri (`render-refs/candidates/pre13b-*`) | Kullanıcı kabul etti. Köprü üstünde yürüyüş, ağaç gövdesi çarpışması ve Forest GPU aşımı açık | PRE-04b / PRE-11b |
| 19.12.2026 | PRE-04b / PRE-11b · Üç profil ve yeni kıyı bitkileri | 27 odaklı test, TypeScript, varlık denetimi ve 33 deterministik çıktı kontrolü. Üç dünyada yerleşim sayımı ve 16 gerçek WebGPU çekimi `.forge-cache/pre04b-review/` | Kullanıcı görsel kabulü verdi. 37687’de çakıl bankı 17 numaralı referanstakinden dar. | PRE-12b · Üretim ve kayıt |
| 20.12.2026 | v2.1 · Organik yatak ve su görünümü kapsamı | Kullanıcı talebi, mevcut World Builder genişlik/derinlik kodu ve EnglandRPG su/kıyı referansı incelendi. Yüzey.8 / PRE-06d ve PRE-09c planlandı. | Uygulama, ölçüm ve görsel kabul açık. | PRE-12b · Üretim ve kayıt, Yüzey.8 sırasında organik yatak ve Faz E’de su denemesi |
| 20.12.2026 | v2.2 · Ortak göl ve nehir su yüzeyi | Kullanıcı, PRE-09c’nin mevcut göl suyu işlevleri üzerinden geliştirilmesini onayladı. Optik, çok ölçekli dalga, yansıma ve filtreleme ile nehre özgü akış uyarlaması §06.2’ye işlendi. | Ortaklaştırma, ölçüm ve görsel kabul açık. | Mevcut faz sırası, PRE-09c’de önce göl referansını kaydet ve ortak su işlevlerini çıkar. |
| 21.12.2026 | PRE-06d · Yüzey.8.1 kesitler ve makro yatak | `803abf0e`. Yeni dünyalarda nehir boyunca daralma, genişleme, sığ geçiş, derin cep ve asimetrik kıvrım. Beş dünyada hat, su kotu ve düşüler önceyle aynı, kuru kesinti yok. World Builder, su ve dünya yazma testleri geçti. | 0,5 m ayrıntı, boya, habitat, su görünümü, köprülü dünya ve görsel kabul açık. | Yüzey.8.2 · Bölgesel yatak ve yerel akış |
| 21.12.2026 | PRE-06d · Yüzey.8.2 bölgesel yatak ve yerel akış | `e2b3bdb6`. 0,5 m yatak ayrıntısı çizim, fizik, su ve bitkide ortak. Su hızı dar kesitte artıyor, geniş ve derin kesitte azalıyor. İki dünya üç sürümle gerçek WebGPU’da çekildi, sabit pozda GPU 0,3–1,1 ms arttı. | Su görünümü, yatak boyası, habitat ve görsel kabul açık. | Yüzey.8.3 · PRE-09c su görünümü |
| 21.12.2026 | PRE-09c · Yüzey.8.3 su görünümü | `3a4771cf`, `b9ca505d`. Aday B seçildi. Göl ve nehir su sütunu, dalgacık ve filtreyi paylaşıyor. A ayrı çekilmedi, A0 ile B karşılaştırıldı. Kullanıcı kararıyla nehirde Planar kaldırıldı, SSR varsayılan. SSR rota boyunca GPU’ya Environment’a göre 0,2–0,6 ms ekliyor. | Görsel kabul verildi (kullanıcı, 21.12.2026). Hareketli kararlılık ve gece kontrolü Yüzey.8.5’te. | Yüzey.8.4 · yatak örtüsü, PRE-06c / 11e / 12b üretim kısmı |
| 22.12.2026 | PRE-06d · Yüzey.8.4a / 8.4b banklar ve yatak boyası | `aea24925`, `c62d2857`. İç kıvrım ve sığ geçişte kuru bank, kanal içinde adacık, dış kıyıda dik kenar. Çakıl, ıslak kum ve toprak kesiti aynı kesitten boyanıyor, çakılın üstünde `Pebble*` kümeleri var. Eski brief aynı baytları veriyor. RiverValley rotasında GPU 0,45–0,53 ms arttı. | Görsel kabul kullanıcıda. | Yüzey.8.4c · PRE-06c / 11e habitat, PRE-12b varsayılan ekosistem |
| 22.12.2026 | PRE-12b üretim / 06c / 11e / 13e · Yüzey.8.4c varsayılan ekosistem | `cd5e2835`. Yeni World Builder dünyalarında her nehir örtünün profilini ve kendi tohumunu alıyor, brief’te kapanıyor. Bankta kaya kümeleri ve seyrek ot, dış kıyıda çalı ve ağaç. Eski brief aynı baytları veriyor, World Builder editör testleri 6/6. GPU p95 farkı üç dünyada +0,15 ile +0,94 ms arasında. Forest Creek’in kıyı ağaçları 13,5 m aralığa çıktı. | Görsel kabul kullanıcıda. İki profil arasındaki geçiş ve editör yoğunluk ayarları açık. | Yüzey.8.5 · kabul |
| 22.12.2026 | PRE-06c / 11e / 13e · Yüzey.8.4d kıyı bitkisi ve iri çakıl | `ec223829`. Üç profilde bankın yanındaki çimde alçak çalı ve ot, bankta iri çakıl kümeleri (`onPaintWeight`). Eski yataklara yeni katman gelmiyor. Mountain River ilk yoğunlukta sınırı aştı (+1,29 / +1,56 ms) ve seyreltildi. Temperate River’ın kıyı ağaçları 21 m aralığa çıktı. | Görsel kabul kullanıcıda. | Yüzey.8.5 · kabul |
| 22.12.2026 | PRE-06d / 09c · Yüzey.8.4e / 8.4f çim, bank kenarı, köpük | `7c08213d`, `75c2b17b`. Çimde kuru ve gür yamalar, çakılın üstünde kesik kenar. Nehirde kıyı, engel, çarpma ve sürüklenen köpük, dört ayar (Bank, Obstacle, Drift Foam, Current Motion). Ekosistemin taşları ve kütükleri de iz bırakır. | Görsel kabul kullanıcıda, hareketli kamera Yüzey.8.5’te. | Yüzey.8.5 · kabul |
| 22.12.2026 | PRE-09c / 13e · Yüzey.8.5 ölçüm | `17fc1c14`, `035a508c`, `73cf2a72`, `29aab489`. Yüzey.8.4’ün görseli şimdilik kabul edildi (kullanıcı). Şelale yanı kaya, gece, köprü altı ve hareketli kamera temiz, iki nehirde yürüyüş 13/13. 37687’de havadan p95 farkı Forest Creek +1,05–1,08, Temperate River +0,93–1,08, Mountain River +0,98 ms, RiverValley’de Temperate River +1,07 ms. PriWild’da Forest Creek +0,44 ms. | Forest Creek ve Temperate River’ın havadan 0,05–0,08 ms’lik aşımı, kare aralığı sıçramaları (Yüzey.7), 8.5 görsel kabulü. | Kullanıcı kabulü, ardından PRE-12b editör kısmı |
| 22.12.2026 | PRE-06d / 13e · Yüzey.8 kapanışı | Kullanıcı 8.5’in görselini ve havadan yaklaşık 0,05–0,08 ms’lik GPU aşımını kabul etti. | Suyun rengi nehre daha çok benzetilebilir (kullanıcı sonra bakacak). Kare aralığı sıçramaları Yüzey.7’de. | Yüzey.7 takılmaları, PRE-12b editör kısmı |
| 24.12.2026 | PRE-12b · Editör kısmı | `010cb564`, `8b53743e`. Kategori ve katman yoğunluğu, kıvrım ve korunak etkisi. Su testleri 162/162. [Editör testi](../../tests/editor/riverEcosystem.spec.ts) gerçek WebGPU’da 3/3: Undo, kayıt, yeniden açma ve Play’de aynı yerleşim, kopyalama, silme, eksik profil. Aynı yoğunluk kuralı göle de açıldı. | 1’in üstündeki yoğunlukların GPU maliyeti ölçülmedi. Tam `gate` çalışmadı. | K4 kararı ve PRE-03a, ardından PRE-12c |
| 24.12.2026 | PRE-03a · Kesim çekirdeği (PRE-12c dilim 1) | `1210260d`. Kesim kendi profilini, yoğunluğunu ve desenini taşır; uçları dünya noktasıdır. Ayarsız kesim hiçbir bitkiyi değiştirmiyor, ayarlı kesim uzaktaki bitkilere dokunmuyor. Hat bölünse, kısalsa ya da ters çevrilse kesim yerinde kalıyor, çözülemeyen kesim silinmeden pasif oluyor. [Kesim testleri](../../src/engine/water/ecosystem/riverReaches.test.ts) dahil 282 test, nehir editör testi gerçek WebGPU’da 3/3. | Kesimler şimdilik yalnız Details formundan ve `forge edit` ile giriliyor. İki profilin geçişi ekranda görülmedi, kesim başına üretim maliyeti ölçülmedi. | PRE-12c dilim 2 · fırça ve kesim araçları |
| 24.12.2026 | PRE-12c dilim 2 · Kesim araçları ve nehir fırçası | `8f0d157a`. Details’te Add Reach (nehirde iki tık), Move Ends (uçları sürükleme), Regenerate ve Remove Reach. Kesimler nehir üstünde çizgiyle görünür, çözülemeyen kesim nedeniyle işaretlenir. Göl fırçası nehirde de boyar, siler ve dışlar. Her işlem tek Undo. [Editör testi](../../tests/editor/riverEcosystem.spec.ts) gerçek WebGPU’da 4/4: kesim, yeniden üretim ve silgi; Undo, kayıt, yeniden açma ve Play. | Değişen kural bütün hücrelerini yeniden üretebilir, uzun nehirde süresi ölçülmedi. Fırçanın ve kesimin renkli önizlemesi dilim 4’te. | PRE-12c dilim 3 · kilit |
| 24.12.2026 | PRE-12c dilim 3 · Kilit | `eb988048`. Details’te Lock Instance: üretilmiş bir bitkiye ya da taşa tıklayınca sabitlenir, yeniden tıklayınca açılır. Kilitli örnek yeni tohumda, sıfır yoğunlukta ve silgide yerinde kalır, arazi yükselirse onunla taşınır, çevresindeki çakıl ve kökler durur. Dışlanan alanda, nehirden uzakta ya da türü eksikken silinmeden pasif olur ve nedeni yazar. [Editör testi](../../tests/editor/riverEcosystem.spec.ts) gerçek WebGPU’da 5/5. | Kilitli iri nesnenin taban alanındaki küçük otlar kalkar. Her kilit ayrı bir kuraldır, çok sayıda kilidin maliyeti ölçülmedi. | PRE-12c dilim 4 · önizleme ve kabul testleri |
| 24.12.2026 | PRE-12c dilim 4 · Önizleme ve kabul | `d949fd59`. Details’te Mask Preview: derinlik, akış, kıvrım, korunak, kesim, fırça ve kilitler. Hat bölme, kısaltma, ters çevirme ve profili geri yükleme testlerinde kesim, maske, kilit ve kullanıcı nesnesi korunuyor. [Editör testi](../../tests/editor/riverEcosystem.spec.ts) gerçek WebGPU’da 6/6. 37687 Forest Creek’te, 1080p high, yerleşimin tamamlanması: silgi 0,21 sn, kesim yoğunluğu 0,26 sn, ilk kilit 0,89 sn. En uzun kare 64–77 ms, korunak önizlemesi 0,40 sn. | Tek ölçüm turu. Çok sayıda kilit denenmedi. Araçların ve renklerin görsel kabulü kullanıcıda. Tam `gate` çalışmadı. | PRE-03b / PRE-13c |
| 25.12.2026 | PRE-03b / PRE-13c · Sayımlar ve karşılaştırma | `2370f50f`, `3605435a`, `97200774`, `137971a6`. `forge stats` her nehrin aday, uygun, yerleştirilen, bütçeyle elenen ve reddedilen sayılarını kesim, kıyı ve katman bazında ret nedenleriyle yazar: 11’de 24.259 yerleşim (yaklaşık 12 sn), 37687’de 24.899 (8 sn). `--save-rivers` / `--compare-rivers` tek düzenlemenin değişen hücrelerini, bağımlı katmanlarını ve aynı kalan kıyılarını verir: 11’in sağ kıyısında kaya 0,3’e inince 10 hücre ve 7 katman değişti, sol kıyının 11.800 örneği aynı kaldı. Details’teki Placement Counts tahmini, üretilen ve çizilen sayıyı ayrı gösterir. [Editör testi](../../tests/editor/riverEcosystem.spec.ts) gerçek WebGPU’da 7/7, üretilen sayı tahminle birebir. Sayım kapalıyken yerleşim eski sürümle bayt bayt aynı. | Editörde sayım 11’de 14 sn sürer. Çizilen sayı tür bazındadır, ortak türleri başka yerleşimler de kullanır. Aynılık 32 bit özetle denetlenir. 37687 ölçüm dünyası bayat yatak dosyası yüzünden ince yatak ayrıntısı olmadan ölçülmüştü, düzeltmesi rota dilimiyle geldi. Tam `gate` çalışmadı. | G0 → yakın kıyı rotası |
| 25.12.2026 | PRE-03b / PRE-13c · G0 rotası ve kapanış | `b7526b6c`. [Sabit rota](../../tests/smoke/riverRoute.ts): 11’de G0’dan G1’e 225 m, 12 m/s, yedi durak, `npm run measure:river-ecosystem -- -g route`. Gerçek WebGPU’da iki profil hatasız, durağa ikinci gelişte üretilen ve çizilen sayılar birebir aynı, uçuşta yeni pipeline 0. Ekosistemin GPU p95 farkı: Mountain River +0,39–0,66 ms, Forest Creek +0,46–1,25 ms. Gönderim medyanı +0,6–1,2 ms. Uzakta kıyı çıplaklaşmıyor. Kayıt `render-refs/runs/2026-12-25T*-river-route-*`, çekimler `candidates/pre13c-route-*`. PRE-01 ve PRE-02 kutuları önceki dilimlerin testleri ve Show > River Habitat ile karşılandığı için kapatıldı. | Forest Creek, kıyıdan 35–60 m uzakta havadan +1,0 ms sınırını aşıyor (+1,11 ve +1,25), PRE-13e’de. Uçuşta 100–150 küçük bitkilik hücreler tek karede girip çıkıyor, gözle fark edilip edilmediğine bakılmadı. Tam `gate` çalışmadı. | Faz E · PRE-07a / 09b |
| 25.12.2026 | PRE-07a / PRE-09b · Görünürlük deneyi | `1b81a26a`, `c5547626`, `025f3614`. Nehrin dalgası tek tanıma indi, su ile bitki aynısını okur, suyun shader metni değişmedi. 37687’de G2 ve G3’e birer nilüfer, su bitkisi ve `RiverCobble_1` elle kondu, profil ve yerleşim değişmedi. `npm run measure:river-ecosystem -- -g visibility`, gerçek WebGPU, 1080p high, 12 sn dalga, hatasız. **Yaprak, takip:** batma 0, dalgaya gecikme 5–13 ms, kayma (RMS) 0,6–1,2 mm, sudan ortanca 4,4–4,5 mm, en çok 8 mm yukarıda. Kıyıdan 35 m’ye, yukarıdan 120 m’ye kadar görülür. **Yaprak, sabit tepe:** batma 0, ortanca 22 mm, en çok 33 mm yukarıda. **Köklü dal:** kök ile gerçek yatak farkı 0,6 mm, kök kayması en çok 0,7 mm, tepe suyun en az 35 mm altında. Şerit derinliği G2’de gerçek yataktan 23 mm saptı, kök araziyi okumalı. Kıyıdan 6–8 m’ye kadar seçilir. **Yatak taşı:** yatağa 107–112 mm gömülü. Kıyıdan kesintisiz 8 m (G2) ve 22 m (G3), köpük aralarında 40–60 m’ye kadar görülür. Çekimler `candidates/pre-e-*`, kayıt `render-refs/runs/2026-12-25T13-*-river-visibility-*`. | Tek su bitkisi 3 m’den bile dağınık noktalar gibi çizilir, gözle neredeyse seçilmez. Çiçek dahil üst yüzeyden ölçülünce yaprağın ortanca sınırı (15 mm) G2’de 0,02 mm aşılır, sabit tepe 50 mm sınırını aşar, farkı modelin 57 mm’lik yüksekliği yapar. İki nokta da hızlı suda, G2’de köpük yaprağın altından akar, sakin cep denenmedi. `M_RockShore`’un 25 cm’lik zemine karışma bandı küçük kıyı taşlarını (`ShoreCobble`) su altında dokusuz gri gösterir, düzeltilmedi. Tam `gate` ve `smoke:render` çalışmadı. | Köklü dal sık öbekle |
| 25.12.2026 | PRE-09b · Köklü dal, sık öbek | `727a36db`. Aynı iki noktaya dört `LakeMilfoil` varyantından 40 bitki, 50 cm yarıçapta (`-g "river clump"`, 12 sn dalga, hatasız). 40 kökün hepsinde gerçek yatakla fark 1 mm’nin, kayma 0,9 mm’nin altında, tepeler suyun en az 26 mm altında. Kıyıdan kesintisiz 26 m (G2) ve 15 m (G3), yukarıdan 35 m görülür, tek dalda 6–8 m ve 10–22 m idi. Çekimler `candidates/pre-e-G*-clump.png`. | Nehrin köpüğü yüzeyin 26 cm’den az altındaki her yüksek noktayı kaya sayar ([rock terimi](../../src/render/water/riverMaterial.ts)), bitki uçları bu yüzden yer yer beyazlaşır. Yan yatan bitkiler akışa değil rastgele yöne eğilir (PRE-08). Öbeğin GPU maliyeti ölçülmedi. | PRE-07b |
| 25.12.2026 | PRE-07b · Bitki köpüğü | `132f80dc`. Otsu bitkiler ve su altı türleri sahne renginin alfasına işaret bırakır, nehrin köpüğü işaretli pikselde bitkinin değil yatağın derinliğini okur. Gerçek WebGPU, 37687 G2 / G3, durdurulmuş kare: bitki uçları beyazlaşmıyor, taş ve akıntı köpüğü duruyor, bitki yokken eski / yeni farkı aynı karenin tekrar farkı düzeyinde. Çekimler `candidates/pre-e-G*-foam-plants.png`. | Karşılaştırma sahnesinde saz yoktu. | Sakin cep suyu |
| 25.12.2026 | PRE-07b · Sakin cep suyu | `0e29275a`. [`riverCalm`](../../src/engine/water/riverCalm.ts): kıvrımın iç yakası ve burunların arkası, orta üçte bir ve şelaleler hariç. 11 / 37687 / 1042’de 20 / 25 / 30 cep, ıslak alanın %6,5 / 9,1 / 9,9’u. Tam sakin yerde görünen hız beşte bir, köpük ve dalga azalır; oyundaki akış ve yerleşim verisi değişmez. River > Calm Pockets, varsayılan 1, 0 eski su. GPU ortanca farkı üç kadrajda 0–0,07 ms (1080p high). Çekimler `candidates/pre-e-calm-*`, kayıt `render-refs/runs/*-river-calm-cost.json`. Köklü öbek sakin cepte açıkça seçiliyor, kullanıcı orada devam ettirdi. | Durgun suda güneş yansıması yuvarlak parlak leke, bir noktada kıyı dibinde biraz köpük kalıyor. Suyun görsel kabulü kullanıcıda. | Yüzen bitki altyapısı |
| 25.12.2026 | PRE-07b · Cep bitkileri | `5ac6e39c`, `4b188288`, `8b682dd1`. TemperateRiver ve ForestCreek’e sığ kenarda saz ve hasırsazı, yüzeyde nilüfer ve su mercimeği, su altında köklü öbek. Yalnız sakin ceplerde; 11 / 37687 / 1042’de en dolu cepte örtü %25,5 (sınır %35), Calm Pockets 0 iken sıfır bitki, eski katmanların yerleşimi birebir aynı. GPU farkı (1080p high, 37687): ForestCreek 0,13–0,46 ms, TemperateRiver 0,13–1,05 ms. Yükün neredeyse tamamı kameranın 3–4 m önündeki sazdan (0,65–0,92 ms). Çekimler `candidates/pre-e-calm-plants-*`, kayıt `render-refs/runs/*-river-calm-plants-*.json`. | MountainRiver soğuk ve hızlı olduğu için bitki almadı. Saz yoğunluğu ilk çekimden sonra üçte bire indi. | Kullanıcı kabul etti (25.12.2026). Sırada gerçekçi yüzey dalgası |
| 25.12.2026 | PRE-09c · Nehir dalgası | `3eda2952`. Düzenli zikzak kalktı: dalgacıklar ölçülmüş dalga tayfından üretilen ve akıntıyla taşınan bir dokudan geliyor ([riverRipples.ts](../../src/engine/water/riverRipples.ts)), dört ölçekte ve cepler için ayrı bir sakin katmanla. Pikselden küçük eğim pürüzlülüğe eklenir. Bitkilerin izlediği yükseklik tek tanımda kaldı. Kullanıcı kabul etti. |
| 25.12.2026 | PRE-09c · Nehir köpüğü | `3eda2952`. Köpük artık suyun taşların, setlerin ve kıyının çevresinden dolaşan akışıyla taşınıyor: kamera çevresindeki 160 m’nin akışı bir worker’da çözülür ([riverCurrent.ts](../../src/engine/water/riverCurrent.ts)), 50–70 m’den ötede şeridin köşe verisi kullanılır. Kabarcık deseni [river-foam.png](../../src/render/water/river-foam.png), üreticisi [bake-river-foam.ts](../../tools/bake-river-foam.ts). Kullanıcının gördüğü uzama, hızın ortalanması ve desenin kısa süre taşınmasıyla giderildi. Gerçek WebGPU, 1080p `high`, 14 tur: dalga ve köpük birlikte köpüklü iki bakışta +0,39 ms, köpüksüz suda −0,07 ms. Bitkiler yeni dalgayı da izliyor (`-g visibility`, G2 ve G3): sapma 0,3 mm, hiçbir an suya batmıyor, sudan yükseklik önceki gibi 15–16 mm. Şelaleli dünya (tohum 11) hatasız çizildi. Kullanıcı 26.12.2026’da kabul etti. Arazi fırçasının bütün ince (0,5 m) nehir yatağını silmesi aynı gün giderildi (`f5dd0fec`); 37687 deneme dünyasındaki kaba çakıl seti bundandı, dünya yeniden hazırlanmalı. |
| 26.12.2026 | PRE-09c · Nehir su çizgisi | Göldeki kusur (PLE-13e, su kenarında kesilen ekran yansıması) nehirde gözle görünmüyor: kuru, nemli, ıslak ve yağmurlu kıyıda fark 255 üzerinden en çok 5 ton. İki başka kusur bulundu ve giderildi. `6685c843`: dik çakıl kıyıda su ve köpük 15 cm’de, düz bir çizgiyle bitiyordu. Kenarın girintisi (en çok 45 cm) ve erimesi (40 cm) artık arazi boyunca ölçülür ([riverBankEdge.ts](../../src/render/water/riverBankEdge.ts)). Taş, sap ve arkası derin çakıl burnu eski keskin çizgisini korur. `f7e97a52`: nehirden alçakta kalan set arkasına çizilen ve havada biten su kaldırıldı (tohum 1042); eski dünyalarda yalnız bu şeridin olduğu yerde yerleşim değişir. GPU farkı 0–0,07 ms (1080p `high`, 12 tur). Öğle, sabah, gece, yağmur, kar ve WebGL2 çekimleri hatasız. | Görsel kabul kullanıcıda. Şelale ağzında şerit düşüş genişliğine daralır ve kıyıya varmadan biter; World Builder’ın yan taşları bunu örter. Genişletmek kayıtlı taşları suyun içinde bırakacağı için değiştirilmedi. | PRE-07c |
| 27.12.2026 | PRE-07c öncesi toplu görsel kabul | Son su çizgisi düzeltmeleri `6685c843` ve `f7e97a52` dahil. | Kullanıcı o ana kadarki tüm nehir görsellerini onayladı. Yeni PRE-07c çıktıları ayrıca değerlendirilecek. | PRE-07c |
| 27.12.2026 | PRE-07c · Akıntıya hizalı köklü bitkiler | [Altı biçim](../../src/engine/procgen/grassStream.ts), sekiz prototip, iki LOD. Nehir profili katmanında `alignToFlow` yerel akışa çevirir. `streamHeight` pozitifse bitki boyu izin verilen ölçekler içinde derinliğe uyar, üst kısmı dalgayı izler. [WebGPU ölçümü](../../tests/smoke/riverStream.measure.ts) için `npm.cmd run measure:river-ecosystem -- -g "stream flowers"`. 37687 G3, 1080p High, 40 karede kök sapması en çok 1,01 mm, yatay kayma 0, örneklenen çiçek noktalarında en az 19,5 mm açıklık. Pre07c deneme level’ında tam yoğunluk tahmini 874 düğün çiçeği, 918 su yıldızı, 1.959 su teresi, 1.895 su otu ve 749 şerit yaprak. Yedi yosun öbeği yalnız denemede taş geometrisine oturtuldu. 44 odaklı test geçti, asset denetimi hatasız. | Yerel galeri `.forge-cache/pre07c/index.html`, raporlar `.forge-cache/pre07c/render-refs/runs/pre07c.json` ve `.forge-cache/pre07c/placement.json`. G3’te akış açık, çiçekler 02 ve 18’e göre seyrek. G2’de su yıldızı ve şerit yaprak uzaktan zor seçiliyor. Üç mevcut profil değişmedi. Kıyı örtüsü ve yeni profil yoğunlukları PRE-11c’de, performans kabulü Faz G’de. | Kullanıcı görselleri onayladı. PRE-08 |
| 27.12.2026 | PRE-08 · Bitki hareketi | [TSL hareketi](../../src/render/foliage/riverPlantMotion.ts) kökteki akış yönü ve hızını, türe göre esnekliği, örneğe özgü fazı ve su üstü rüzgârını kullanıyor. [WebGPU deneyi](../../tests/smoke/riverMotion.measure.ts) için `npm.cmd run measure:river-ecosystem -- -g "river shoot motion"`. 37687 G3, 20 örnekte komşu çiçeklerin enine hareket farkı RMS 15,68 mm, yatay kök kayması en çok 0,31 mm, yosun hareketi en çok 1,59 mm. Sabit kamerada yüzen yaprakta en az 7,56 mm açıklık. 40 karelik çiçek deneyinde taban sapması en çok 1,06 mm ve örneklenen çiçeklerin suya uzaklığı en az 20,74 mm. | Akıntı durdurma ve ters yön deneyi bitkiye verilen akış girdisinde yapıldı. 1–70 m gidiş dönüşte iki modelin GPU sayısı bireysel çizim sınırlarına uydu. Nehirde ayrı düzlemsel yansıma LOD’u yok. Ekran uzayı yansımasının kenar geçişi 25 adımda tarandı. Yerel galeri `.forge-cache/pre08/index.html`, video `.forge-cache/pre08/nehir-bitkileri.mp4`. 53 odaklı test ve varlık denetimi geçti. | Görsel kabul ve PRE-11c |
| 27.12.2026 | PRE-11c · İki sucul profil | [Wetland River](../../content/packs/starter/ecosystems/WetlandRiver.riverecosystem.json) kıyı sazı, hasırsazı, bataklık çiçekleri, sakin cepte nilüfer ve su mercimeği taşır. [Vegetated Stream](../../content/packs/starter/ecosystems/VegetatedStream.riverecosystem.json) sığ akışta üç su düğün çiçeği çeşidi, su yıldızı, su teresi ve iki su altı türünü kullanır. Ceplerde açık su alt sınırları %65 ve %88. Yerleşim ve `forge stats` ışık geçirgenliği için %5 eşiğini ve en uzun sürgünün boyunu birlikte kullanır. Yüzeye ulaşan ve kilitli bitkiler bu elemenin dışında. | [Ölçüm](../../tests/smoke/riverAquatic.measure.ts) · `npm.cmd run measure:river-ecosystem -- -g "aquatic profiles"`, video için `FORGE_PRE11C_MOVIE=1`. 37687 G2 ve G3, öğle, 1080p High. G2’de Wetland River ana görünümünde 19 nilüfer, G3’te Vegetated Stream’de 201 su düğün çiçeği çizildi. Tam nehirde yerleşim tahmini sırasıyla 26.988 ve 30.009. İkinci profilde soğurma mesafesi 2 m’den 1 cm’ye düşünce 2.170 su otu ve 802 şerit yaprak elendi, diğer 70 rapor satırı aynı kaldı. İç kıvrımda su mercimeğinin yuvarlak sınırı belirgin. Yerel galeri `.forge-cache/pre11c/index.html`, G2 ve G3 videosu `.forge-cache/pre11c/karsilastirma.mp4`. Performans Faz G’de. | Faz E görsel değerlendirmesi, ardından PRE-11d |
| 27.12.2026 | PRE-11d · Mediterranean River | [27 katman](../../content/packs/starter/ecosystems/MediterraneanRiver.riverecosystem.json), iki zakkum ve iki kuru ot çeşidi, katmanlı kireçtaşı, iri taş ve çakıl. [Çekim](../../tests/smoke/riverMediterranean.measure.ts) için `npm.cmd run measure:river-ecosystem -- -g "Mediterranean banks"`. Mountain River ile 11 ve 37687’de 15 eş kamera, 1080p High, 60°, öğle, NVIDIA Ampere WebGPU. İki dünyada tam yoğunluk tahmini sırasıyla 32.979 ve 38.044 yerleşim, 10 ve 16 tekil ağaç, 21 ve 24 su altı öbeği. 11 odaklı test, ölçüm dosyalarının tip denetimi ve varlık kontrolü geçti. | Yerel galeri `.forge-cache/pre11d/index.html`, raporlar `render-refs/runs/pre11d-*.json` ve `stats-*-final.json` aynı kökte. 15’e göre açık taş, pembe çiçek ve açık akış seçiliyor. Vadi daha geniş, üst yaka daha yeşil. G0’da mevcut orman baskın. Çok yakında yaprak kartları ve bazı kaya tekrarları, dik kıyıda toprak geçişi seçiliyor. Kullanıcı PRE-11d görsellerini 27.12.2026’da onayladı. Genel performans açık. | PRE-14a · Braided ve mevcut adalar |
| 27.12.2026 | PRE-14a · Braided River | 16 katman. 37687’de 5 adada 5.384, 11’de 4 adada 3.218 yerleşim. Tam yoğunlukta toplam 31.557 konumda yinelenen XZ veya ada ile ana kara arasında yanlış sahiplik görülmedi. 9 dosyada 86 test, kapsamla sınırlı tip kontrolü ve varlık doğrulaması geçti. [WebGPU editör testi](../../tests/editor/riverBraided.spec.ts) tek kanalda uyarıyı, devre dışı katman denetimlerini ve başka profile geçişi doğruladı. [WebGPU çekimi](../../tests/smoke/riverBraided.measure.ts) için `npm.cmd run measure:river-ecosystem -- -g "braided islands"`. Profil açık ve kapalı, iki dünyada 9 eş kamera çifti, NVIDIA Ampere, 1080p, 60°, öğle. | `.forge-cache/pre14a/index.html`, aynı dizinde `islands.json`, `stats-*.json` ve `render-refs/runs/pre14a-*.json`. 24’teki iki kol, çakıl ve seyrek bitki seçiliyor. Çakıl daha gri, kum sınırı yer yer keskin. 13’teki geniş örgülü ova ve ağaçlı büyük adalar mevcut yataklarda yok. Görsel kabul ve genel performans açık. | PRE-06c / PRE-11e · Boyuna geçiş |
| 27.12.2026 | PRE-06c / PRE-11e · Boyuna geçiş | [Kesim testleri](../../src/engine/water/ecosystem/riverReaches.test.ts) dahil 8 dosyada 45 test ve kapsamla sınırlı tip kontrolü geçti. 37687’de Mountain → Forest 25.513, Mediterranean → Wetland 33.627 yerleşim. Profiller arası kopya ve saptanan habitat ihlali 0. Aynı XZ’deki 8 bağlı kök ayrı sayıldı. 44 m aralığın dışında her iki uçta ilgili tek profilin katman, tür ve XZ kümesi korundu. Ek denemede Temperate → Vegetated ortak otları 572/572 aynı dönüşümde kaldı. Braided ile örtüşen kesimde 4.714 benzersiz yer, 1.204 ada örneği. [WebGPU karşılaştırması](../../tests/smoke/riverTransition.measure.ts) için `npm.cmd run measure:river-ecosystem -- -g "river transition"`. İki karışım ve dört tek profil, 11 eş kamera, her çiftte 56 m gidiş ve dönüş, NVIDIA Ampere, 1080p High, 60°, öğle. | `.forge-cache/pre11e/index.html`, yanında `analysis.json`, `shared.json`, `stats-*.json`, `render-refs/runs/` ve `stations/render-refs/runs/`. Öbekler iki kıyıda farklı yerlerde değişiyor. Dik toprak ve çakıl kenarı yer yer keskin. Hareket kaydında üç durakta yükleme beklendiği için su animasyonu kesintisiz değil. Kullanıcı görselleri onayladı. Genel performans değerlendirmesi açık. | PRE-15 · Mevsim |
| 27.12.2026 | Faz E ve Faz F görsel kabulü | Kullanıcı Faz E’nin kalan görsellerini (PRE-08 ve PRE-11c), PRE-14a Braided River ve PRE-06c / PRE-11e boyuna geçişlerini onayladı. Faz A–E tamamlandı. Teknik ilerleme 28/32 (%87,5). | PRE-13d/e performans ölçümleri ve son kabul açık. | PRE-15 · Mevsim, sonraki oturuma bırakıldı |
| 27.12.2026 | PRE-09c · Su görünümleri (Water Preset) | `c0bd645e`. Dört su görünümü: Clear Mountain (Mountain, Mediterranean), Natural River (Temperate, Vegetated Stream), Forest Water (Forest Creek), Sediment River (Wetland, Braided). `forge.river` sürüm 3 `waterPreset` alanı taşır. Varsayılan Auto, görünümü nehrin ana ekosistem profilinden alır, reach profilleri suyu değiştirmez, profil yoksa Natural River. World Builder nehirleri Auto ile gelir. Custom nehrin kendi değerlerini kullanır, önceden kaydedilmiş nehirler Custom olarak görünümünü korur. Dört görünümün 37687’de dokuz açıdan karşılaştırması `.forge-cache/pre09c-presets/`. World Builder’ın Forest ve Alpine nehirleri gerçek WebGPU’da hatasız çizildi, editör akışı `riverEcosystem.spec.ts`’te. | Tam `gate` ve `smoke:render` çalışmadı. World Builder nehirlerinin görsel kabulü kullanıcıda. | — |
| 27.12.2026 | PRE-15 · Mevsim | `f948f141`, `f0ea8bd3`, `85e43768`, `2773ac50`. Nehir, kıyı ve çayır bitkileri World Environment mevsimini izler: sürgün, kuruma ve kış silueti tür başına tarifte, çiçekler kendi eşiğinde açılıp kapanır. Kullanıcının isteğiyle kapsam çayır otuna ve zemine genişledi: çim desenli terrain katmanı mevsimle kurur (`season` grubu, yoksa motor varsayılanı, Landscape panelinden ayarlanır), uzak ton ve billboard’lar da izler. Kar, su altındaki taş ve odunda durmaz, su çizgisinin 4–15 cm üstünde başlar. Etkilenen modüllerde 1.127 test geçti. `npm run measure:river-ecosystem -- -g "river seasons"` (NVIDIA Ampere, 1080p High): yedi profil, sekiz dünya / profil çifti × beş durum. Yerleşim, kökler, kaya ve odun beş durumda aynı, geçişte pipeline ve shader modülü +0, kışta üç hücre döngüsünde bellek sabit. Önceki koda karşı aynı dünyada GPU farkı: yaz ve karsız kış en fazla 0,14 ms, karlı kış 0,13–0,26 ms. Yaz karelerindeki fark yalnız su, köpük, bulut ve rüzgârda. Galeri `render-refs/candidates/pre15/index.html`. | Kabalağın çiçek modeli yok. Ekinler (buğday, yeşil ekin) mevsimi izlemez. Yüzey önbelleği dışında kalan yol duvarı dolgusu yaz renginde kalır. Susuz açılmış level’a ilk nehir ya da göl eklenince kar kuralı için level yeniden açılabilir. | Görsel kabul verildi (kullanıcı, 27.12.2026). PRE-13d/e sonraya bırakıldı |
| 28.12.2026 | PRE-13d / PRE-13e · Ölçek ve kalite ayarı (sürüyor) | `a3ef13ad`, `77ddd2a9`, `ce86983f`. Gerçek WebGPU, 1080p `high`. **G0 rotası, tohum 11, ekosistemli − ekosistemsiz GPU p95:** ham en çok Forest Creek +1,57 (M10), +1,31 (M100), +1,11 (M20), +1,05 (M35), Mountain River +1,11 (M100) ms. Ekran kartı ölçüm sırasında 1897–1912 MHz’ten 1777’ye inince aynı kare ~1 ms uzuyor; eşit saatte Forest Creek en çok +0,85, Mountain River +0,98 ms. Eski koda göre sabit kare maliyeti aynı. **Azaltılan iş:** görünmeyen göl / okyanusun düzlemsel yansıması yeniden çizilmiyor (2 km kıyıda kare 3,1–3,4 ve 1,2–1,6 ms kısa; `river-2` ve `mouth` kadrajında fark yok); nehir halkası yalnız değdiği hücreleri ister (3.776 → 1.649 hücre, ilk üretim ~10–11 → ~5 sn, aynı bitkiler); Forest Creek uçuşunda 270–348 pipeline → 0. **Ölçek, 2 km kıyı, iki nehir:** bellek farkı yaklaşık +17–18 MiB (sınır +48). 14 sil / geri al döngüsünde tampon, doku ve bayt sabit; profil değiştirme ve uzaklaşmadan sonraki 5 döngüde bir kez +1,75 MiB / 10 tampon kaldı, nedeni aranmadı. Tepe maliyeti kıyı ağaçları, çalılar ve iri taşlarda. Wetland River’ın 12 m’den tek kadrajı yansımasız karede de +1,7 ms: aşıyor. | Uzun koridor uçuşu yarıda durduruldu, köprü / saza yaklaşma ve kalite kademeleri ölçülmedi. Ham p95 sınırının eşit saatte okunması ve yansıma değişikliğinin görsel kabulü kullanıcıda: gizli su yeniden göründüğünde birkaç kare eski yansıma kalabilir. Uzak ağaç halkası 6 km’lik ışınlanmadan sonra ~2,5 dakikada doluyor (nehirden bağımsız, önceden var). | PRE-13d’nin kalan kısa ölçümleri (koşu başına en çok 10 dk) |
| 28.12.2026 | PRE-13d · Yaklaşma, kalite, uçuş | `d60db4dc` (ölçüm aracı), motor `d3361dac`. Gerçek WebGPU, 1080p, 2 km kıyı (tohum 204), dört hatasız kısa koşu; farklar ekosistemli − ekosistemsiz. **Köprü:** GPU p95 yansımasız +0,79 (eşit saatte 0–0,85), yansıma çizilen karede +0,92 ms, sınırın altında. **Saza yaklaşma:** yansımasız +1,31 ms, son 14 m’de ham ve eşit saatte +1,70: aşıyor; yansımalı +1,51 (100 kare), sınırda; gönderim dönüşte +1,1 ms. **Kalite, iki kat sık kıyı:** `medium` ham +1,05, eşit saatte +1,11 ms, gönderim +0,9 ms, +28 MiB: GPU az aşıyor; `low` +0,26 ms, +0,5 ms, +36 MiB. **Forest Creek uçuşu, 300 m, 30 m yükseklik:** GPU p95 yansımasız +0,72, yansımalı +1,31 ms, sınırın altında; gönderim +3,9 / +4,3 ms, iki yönde ve bütün yolda sınırı (+1,5 / +3,0) aşıyor; bellek +16 MiB; hücre kuyruğu en çok 252, karelerin %70–81’inde dolu; işlemci süresi 50 ms’yi aşan kare 19’a karşı 10. **En pahalı nokta (240 m), yansımalı kare, iki tur:** bütün nehir katmanları GPU p50 +1,05–1,18 ms, gönderim +6,75–7,55 ms, 180 draw. Tek katman payları turlar arası oynamaya yakın; yalnız ot ve saz otu her turda belirgin (0,36–0,49 ms). Draw: kıyı ağaçları 42, çalılar 40, iri taşlar 34, ölü odun 26. | Köprüde gönderim farkı +2,7–6 ms çıktı, sürümler dönüşümlü yürümediği için kesin değil. Uçuşta eşit saat karşılaştırması yapılamadı (araç sonradan düzeltildi, uçuş tekrarlanmadı). `low`’un kare süresi (0,85 ms) şüpheli düşük, doğrulanmadı; `high` yeni kodla ölçülmedi. **Motor bulgusu, ekosistemden bağımsız:** bu dünyada uçuşta geçiş başına 1.500–2.160 pipeline yeniden oluşturuluyor; duran kamerada da aynı ~20 pipeline aynı kimlikle tekrar kuruluyor. Uçuşta kümeler yansıma çizilen karelerde ve ~540 ms arayla: görünmeyen suyun 500 ms’lik tazelemesiyle (`a3ef13ad`) örtüşüyor, nedeni doğrulanmadı. | Görünmeyen suyun yansımasını seyrek çizen değişikliği (`a3ef13ad`) kullanıcı onayladı (28.12.2026). Sınır eşit saatte okunur, ham p95 yanında yazılır (§13); G0 rotası bununla sınırın altında, saza yaklaşma ve `medium` yine aşıyor. PRE-13d düzeltmeden sonraki kısa ölçüme kadar açık. Önerilen ilk düzeltme yinelenen pipeline’lar, sonra gönderim |
| 29.12.2026 | PRE-13d · Kapanış | `f3bdefd9`. **Yinelenen pipeline’lar:** gölün yansıması 24 bit, okyanusunki 32 bit derinlik kullanıyordu. three r187 çizim bağlamlarını derinlik biçimine göre ayırmadığı için iki yansıma aynı çizim nesnelerini paylaşıyor, sırayla çizildikçe birbirinin ~20 pipeline’ını siliyordu; görünmeyen okyanusun 500 ms’lik tazelemesi bunu sürekli yapıyordu. İkisi artık aynı biçimde. **Forest Creek uçuşu (300 m, tohum 204, aynı dünya):** geçiş başına kurulan pipeline 1.500–2.160 → ilk gidişte 131–133, dönüşte 2. Ekosistemli − ekosistemsiz GPU p95 yansımasız +0,52 (eşit saatte +0,46), yansımalı +0,98 ms (+0,92), sınırın altında; gönderim medyanı +4,1 / +4,3 ms, sınırı (+1,5 / +3,0) yine aşıyor. **Tepe (240 m), yansımalı:** ölçüm boyunca 0 pipeline; bütün nehir katmanları GPU p50 +1,15–1,34 ms, gönderim 6,75–7,55 → en çok 1,65 ms, 180 draw. Hatasız iki koşu, 7,8 ve 2,4 dakika. | Uçuşta gönderim aşımı pipeline’lardan gelmiyormuş: duran kamerada küçük, ilerlerken büyük. Hücre kuyruğu iki yönde de dolu, neden ayrılmadı. | PRE-13e: uçuşta gönderim, saza yaklaşma, `medium` |

Her adımın sonunda bu tabloya kapsamı, kanıt yolunu, açık kusuru ve sıradaki tek işi ekle. Git işlemleri için [depo kuralları](../../CLAUDE.md) geçerlidir. Ocean geliştirmesi, gölü yeniden kurma, yeni su altı renderer’ı, hayvan davranışı ve dinamik tortu simülasyonu bu planın dışındadır.

<a id="referanslar"></a>

## 16 — Görsel referans dizini ve içerik üretimi

Yerel kök `C:\Users\emret\Desktop\Referans Görseller\river`. Aşağıda her başlık köke göre klasör, satırdaki ad o klasördeki dosyadır. Numaralar bu sürüme sabittir. Fotoğraflar görsel hedeftir, motor çıktısı veya doğrudan paketlenecek doku değildir. Öncelik §01’in dört kadrajında, ardından profil ve morfoloji karşılaştırmalarında, son olarak yakın plan ayrıntılarındadır.

**A4 taraması** · Starter paketinde aşağıdaki 26 adın tamamı için
`.foliagetype.json` bulundu. Dosya sayıları sırasıyla 29 kıyı bitkisi,
22 taş, 8 odun / döküntü ve 15 su bitkisidir. Aynı ailenin tohumları
ayrı dosyalardır. Bunlar sahnedeki örnek sayısını vermez.

| İlk deneme için durum | Görsel numarası | Sınır |
|---|---|---|
| Hazır içerikle denenebilir | 00, 03, 08, 16, 27, 32, 33, 35–37, 39, 48, 50, 53–55 | Mevcut siluet, kaya ve odun aileleri. Temas ve dağılım ayrıca doğrulanır. |
| Varyant veya yerel maske gerekir | 01, 04, 06, 07, 09, 10, 12, 14, 15, 17, 19, 28–30, 34, 41, 42, 49, 51, 52 | Mevcut içerikte nem, yön, yerel kot, tür karışımı veya yüzey takibi değişir. |
| Yeni üretim gerekir | 02, 18, 31, 38, 40, 43–47 | Eklemli gövde, su nanesi, akışa uzanan çiçekli veya su altı siluetleri. Önce ortak üreticinin sınırını doğrula. |
| Geometriye bağlı | 05, 11, 13, 20–26 | Kesit, birikim, kol, ada ya da korunak verisi yoksa profili o noktada kapalı tut. |

**Üretim envanteri** · `content/packs/starter` içinde görülen tariflerden başla. Bir tarifin varlığı yakın çekim kalitesini kanıtlamaz. Silueti, fiziksel ölçeği, eğim temasını ve LOD geçişini ilgili fotoğrafla karşılaştır. Eksik türü başka adla kopyalamadan önce ortak üreticinin hangi parametresinin yetmediğini kaydet.

| İş | Hazır başlangıç adayları | Tamamlanacak fark |
|---|---|---|
| PRE-04 | `Alnus`, `Salix`, `Poplar`, `ForestFern`, `LakeWetGrass`, `LakeSedge`, `LakeRush`, `LakeReed`, `LakeCattail`, `LakeIris`, `LakeMarshMarigold` | Kıyıya eğim, çalı altı, atkuyruğu, geniş yaprak ve su nanesi siluetleri. |
| PRE-05 / 09 | `LakeBoulder`, `LakeStone`, `LakeSlab`, `RockRounded`, `ShoreCobble`, `ShoreGravel`, `LakePebbles` | Ölçek zinciri, yerel neme göre örtü, çıplak mineral yüzey ve zeminle birleşim. |
| PRE-10 | `PineFallenLog`, `BirchBrokenBranch`, `BirchTwigs`, `OakFallenLeaves` | Akışın tutabileceği odun kümeleri, kesitte açık kök ve yerel birikinti. |
| PRE-07 / 08 | `LakeWaterLily`, `LakeDuckweed`, `LakeMilfoil`, `LakeHornwort` | Yüzen yaprak takibi ile dallı ve şerit yapraklı akarsu türlerini ayrı geliştir. Öncelik 40’taki çiçekli siluet. |

Yeni içerik gerekiyorsa mevcut tarif → üretim → meta, köken, lisans ve paket bağı kontrolü → yakın/uzak inceleme yolunu izle. Eski göl tarifini değiştirip beş göl profilinin görüntüsünü birlikte değiştirme.

### Kök

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 00 | river.jpg | D · G0 | Orman kütlelerinin arasından okunan açık dönüş ve değişken taç yüksekliği. |

### Hedef Görsel Kalite

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 01 | Botanik açıdan zengin sığ akarsu.jpg | E · G2 | Saz lobları, yanal yaprak kümeleri ve açık kanal. |
| 02 | Geniş doğal nehir vadisi.jpg | E · G3 | Yakın beyaz çiçekler, suya yatmış yapraklar ve aradaki akış. |
| 03 | Orman içerisinde doğal dere.jpg | C · G1 | Bir yakada baskın anakaya, ayağında çakıl ve dar yatak. |
| 56 | RDR2 nehir vadisi.png | Yüzey.8.4–8.5 · ana hedef | Kuru çakıl bankı ve adacık, oyulmuş dış kıyı, sığdan derine yeşil su, seyrek kıyı bitkisi. |

### Kıyı ve Nehir Tabanı

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 04 | Ana kaya yüzeyi.jpg | C | Kırık yüzeylerin suya doğru devamı. Ana kütleler yer şekline bağlanır. |
| 05 | Aşınmış kil.jpg | C | Yalnız açık kesitte mat, kırılmış yüzey. Bütün ıslak kıyıya kuru çatlak yayılmaz. |
| 06 | Dip tortusu.jpg | E | Sakin dipte ince geçiş. Görünmeyen dipte yoğun geometri yok. |
| 07 | Islak toprak.jpg | C | Girintilerde koyu nem ve küçük dal izi. Sabit parlak şerit yok. |
| 08 | Nehir çakılı.jpg | C | Farklı yuvarlaklık, boy ve sıcaklıkta taşlar. Yerel renk paleti korunur. |
| 09 | Nemli kum.jpg | C | Düşük eğimde yönlü mikro doku, ince ıslak geçiş. |
| 10 | Organik zemin.jpg | C | Nemli ceplerde üst üste binen yaprak ve yosun. |
| 11 | Toprak katmanları.jpg | D | Kesilmiş dış kıyıda yatay katman okuması, tepede ince köklü üst toprak. |
| 12 | Yosunlu kaya.jpg | C | Kayayı saran yumuşak örtü ile çıplak taş yüzlerini ayır. |

### Nehir Ekosistem Profilleri

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 13 | Braided River — Örgülü nehir.jpg | F | Yukarıdan görülebilen birden fazla gerçek kol, açık mineral yüzey. |
| 14 | Forest Creek — Orman deresi.jpg | C–D | Koyu alt örtü, yosunlu iri kaya, seyrek devrik gövde. |
| 15 | Mediterranean River — Akdeniz nehri.jpg | F | Açık renk kaya ve yerel çiçekli çalı. Kuru üst yaka. |
| 16 | Mountain River — Dağ nehri.jpg | C–D | Farklı boyda iri kayalar ve aralarında dar açıklıklar. Şelale üretme. |
| 17 | Temperate River — Ilıman bölge nehri.jpg | D | Kıvrımlı açık çakıl dili ile dik yeşil karşı yaka. |
| 18 | Vegetated Stream — Bitki zengini akarsu.jpg | E | Yönlü bitki kümeleri, kesik beyaz çiçek örtüsü ve açık yan kanal. |
| 19 | Wetland River — Sulak alan nehri.jpg | E | Saz kütleleri önünde sınırlı yaprak adaları. |

### Nehir Morfolojisi\Nehir boyunca değişen doğal habitatlar

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 20 | Backwater — Durgun su cebi.jpg | E | Yanal durgun alanda küçük kümeler, ana akıma açılan boşluk. |
| 21 | Point Bar — Birikim bankı.jpg | C | İç kıyıda alçalan çakıl dili, karşıda kök ve odun. |
| 22 | Pool — Derin su cebi.jpg | B–F | Derin açık merkezin etrafında iri kaya ve sarkan kıyı. |
| 23 | Riffle — Taşlık sığ geçiş.jpg | C–F | Yatak boyunca sığ taş dizileri ve aralarında su boşlukları. |
| 24 | River Island — Nehir adacığı.jpg | F | Gerçek kuru çıkıntıyla ayrılan iki ıslak kol. Ada kenarında seyrek örtü. |
| 25 | Run — Akış koridoru.jpg | B–F | Akış boyunca sürekli açıklık ve değişken gölge. |

### Nehir Morfolojisi\Nehir kıvrımları

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 26 | Nehir kıvrımları (Meanders).jpg | B–D | Aynı kıvrımda iç bank ile aşınmış dış kesitin karşılaştırması. |

### Procedural Vegetation Kapsamı\Nehir kıyısı ağaçları ve çalıları

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 27 | Kavak (Populus).jpg | D | Dik, uzun ve değişken aralıklı gövdeler. |
| 28 | Kıyı çalıları.jpg | D | Ana ağacın altında parçalı, taşkın taçlar. |
| 29 | Kızılağaç (Alnus).jpg | D | Kıyıya açı yapan gövde ve yakın suya uzanan dallar. |
| 30 | Söğüt (Salix).jpg | D | Düşük, sarkık taç. Açıklıkların tamamını perdelemez. |

### Procedural Vegetation Kapsamı\Nehir kıyısı bitkileri

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 31 | Atkuyrukları.jpg | D | Islak kenarda eklemli ince dikey siluet. |
| 32 | Bataklık çiçekleri.jpg | D | Nemli cepte alçak sarı vurgu. |
| 33 | Eğrelti otları.jpg | C | Kayalık gölgede yayılan parçalı yaprak. |
| 34 | Geniş yapraklı bitkiler.jpg | D | Yatay, büyük yaprak kütleleri ile ince ot kontrastı. |
| 35 | Hasır otları.jpg | D | Sakin kıyıda silindirik kahverengi başak. |
| 36 | Kamışlar.jpg | D | Yoğun ama araları açık uzun gövde toplulukları. |
| 37 | Saz otları.jpg | C–D | Alçak ve kavisli demetler, farklı başak yükseklikleri. |
| 38 | Su nanesi.jpg | D | Küçük leylak renkli çiçek odakları. |
| 39 | Su süsenleri.jpg | D | Dik kılıç yapraklar arasında sınırlı sarı çiçek. |

### Procedural Vegetation Kapsamı\Su altı ve su yüzeyi bitkileri

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 40 | Akarsu düğün çiçeği (Ranunculus fluitans).jpg | E | Akışla uzayan ince dallar ve su üstünde beyaz çiçek. |
| 41 | Nilüferler ve yüzen yapraklı bitkiler.jpg | E | Geniş yaprak, su boşlukları ve seyrek çiçek. |
| 42 | Su mercimeği ve küçük yüzen bitkiler.jpg | E | Kenarları parçalanan küçük yüzey kümeleri. |
| 43 | Su sümbülü otu değil, su otu (Potamogeton).jpg | E | Suyun altında uzayan, gövde üzerinde aralıklı yaprak. |
| 44 | Su teresi (Watercress).jpg | E | Taşlı sığlıkta suya yayılan alçak örtü. |
| 45 | Su yosunları (Aquatic Mosses).jpg | E | Islak taşa bağlı kısa lifler. Kıyı yosunundan ayrı hareket. |
| 46 | Su yıldızı (Callitriche).jpg | E | Sığ yüzeyde küçük rozetler. |
| 47 | Şerit yapraklı su bitkileri (Vallisneria).jpg | E | Tabana sabitlenmiş uzun kıvrılan şeritler. |

### River Environment Props

| No | Dosya | Faz | Görsel ölçüt |
|---|---|---|---|
| 48 | Driftwood Clusters.jpg | C | Bir ana gövdeye takılan farklı yönlerde ince odun. |
| 49 | Exposed Roots.jpg | C | Toprak kesitinden çıkan ve zemine dönen kökler. |
| 50 | Fallen Trees.jpg | C | Uç desteği okunabilen gövde, geçit dışında. |
| 51 | Gravel Beds.jpg | C | Çakıl alanının kıyıda genişleyip daralması. |
| 52 | Mossy Rocks.jpg | C | Gölgeli kayada bölgesel yosun kalınlığı. |
| 53 | Organic Debris.jpg | C | Durgun kenarda dal ve yaprak birikimi. |
| 54 | River Boulders.jpg | C | Büyük, yarı gömülü taşlar ve açık aralıklar. |
| 55 | River Cobbles.jpg | C | Sığ suya kademeli giren yuvarlak orta boy taşlar. |

### Araştırma geçmişi

[İlk nehir araştırması](ForgeWebGPU_Procedural_River_Ecosystem.pdf), [göl uygulama kaydı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md), [okyanus ekosistemi önerisi](ForgeWebGPU_Procedural_Ocean_Ecosystem.md) ve [kıyı dalgası planı](OCEAN_SHORE_SURF_PLAN.md) bağlam sağlar. Aşağıdaki bağlantılar ilk sürümden korunmuştur. Tür ağırlıkları ve eşikler görsel tasarım önerileridir. 20.12.2026’da §06.2 için EnglandRPG’nin `236f263` sürümündeki kaynaklar ve galeri karesi incelendi.

- [EPA — Physical Habitat](https://www.epa.gov/caddis/physical-habitat) — akarsu habitatı ve fiziksel çevre.
- [Nature Education — Rivers and Streams: Life in Flowing Water](https://www.nature.com/scitable/knowledge/library/rivers-and-streams-life-in-flowing-water-23587918/) — akarsu habitat çeşitliliği.
- [Oregon State University — Creeks, Streams and Rivers](https://extension.oregonstate.edu/catalog/pnw-773-threat-based-management-creeks-streams-rivers) — kıyı ve habitat yönetimi.
- [Frontiers in Plant Science — 2018, 00451](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2018.00451/full) — sucul bitki araştırması.
- [JNCC — Habitat 3260](https://sac.jncc.gov.uk/habitat/H3260/) — akarsu bitki toplulukları.
- [Environment Agency — Water Crowfoot / Ranunculus](https://environmentagency.blog.gov.uk/2022/11/30/water-crowfoot-or-how-we-learned-to-love-ranunculus/) — akarsu düğün çiçeği.
