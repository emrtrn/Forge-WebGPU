# PG8 · World Builder çayır ve zemin örtüsü uygulama planı

**8 Aralık 2026 · PG8 · PG8.5f, WebGPU ölçümü ve kullanıcı görsel kabulüyle kapandı. PG8.4 ve PG8.5e kabulü 2 Aralık 2026'da kaydedildi.**

İlk hedef, World Builder ile üretilen bir vadinin açık çayırında üç mesafeden okunabilen bir bitki örtüsü oluşturmak. Yürüyüş yüksekliğinde ince ot, yonca yaprağı ve çiçek başı seçilmeli. Orta mesafede bitkiler düzensiz kümeler oluşturmalı. Vadi genelinde ise bu kümelerin dağılımı, model çizim mesafesinin ötesinde de zemin renklerinde izlenebilmeli.

PG8, PG4'ün ot üreticisini, PG5'in World Builder tarif bağlantısını ve §9.9'daki zemin denemelerini kullanır. Ölü odun ve döküntü üreticilerinin kapsamı PG6'da, genel eğrelti, rozet ve mantar üreticilerinin kapsamı PG7'de tanımlıdır. [Prosedürel bitki ve çevre prop'u ana planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md)

## Başlangıç bulguları

| Gözlem | Uygulamadaki karşılığı |
|---|---|
| Editör görselinde yakın demetlerin silüeti tekrarlanıyor. Orta planda seyrek çalılar arasında geniş yeşil alanlar var. | Karşılaştırmaya yakından yürüyüşü ve kullanıcının vadi kadrajını birlikte al. İlk çekimde gerçek örtü, tohum ve kalite profilini kaydet. |
| Hedef görselde geniş yapraklı örtü, sarı çiçek kümeleri, saman renkli başaklar ve aralarındaki açık zemin farklı uzaklıklarda seçiliyor. | Önce alçak örtüyü ve zemin tonlarını kur. Çiçek ve başakları belirli ceplerde yoğunlaştır. |
| Paket içindeki Meadow örtüsünde açık çayırın bitki kuralları MeadowGrass ve Hazel. Çim tarifinin üç varyantı 42 cm nominal boy ve 12 şerit kullanıyor. Varyantlar tam çayır boyasında toplam 1,8 demet/m² yoğunluğu paylaşıyor. İlk prototipin çizim geçişi 46–70 m. | Bu değerleri başlangıç referansı olarak kullan. Ekran görüntüsündeki dünyanın etkin ayarlarını PG8.1'de ayrıca belirle. |
| Önceki World_3 denemesinde eşit sayıda demetle yapılan kısa ot adaları yürüyüş yüksekliğinde okunmuş. Adaların arası düz yeşil kalmış. Bu adayın görsel kabulü ve GPU kare süresi açık. | Önceki 17 cm nominal tarifi başlangıç adayı olarak kullan. Zemin katkısını aynı ada yerleşimi üzerinde ayrı bir görüntüyle değerlendir. |

Kaynaklar · [Meadow örtüsü](../../content/packs/worldbuilder/covers/meadow.cover.json) · [MeadowGrass tarifi](../../content/packs/starter/procgen/grass/MeadowGrass.grassrecipe.json) · [İlk prototipin çizim ayarları](../../content/packs/starter/procgen/grass/MeadowGrass/MeadowGrass_1.foliagetype.json) · [Önceki kısa ot karşılaştırması](../research/forest-floor/comparison-short-grass.webp)

## Vadide kullanılacak öğeler

| Bölge | İlk uygulanacak karışım | Sonraki çeşitlendirme |
|---|---|---|
| Açık çayır | Kısa ot adaları, yere yayılan üç yapraklı yonca, yer yer sarı kır çiçeği | Beyaz papatya ve sinir otu gibi geniş yapraklı rozetler |
| Kuru yamaç | Seyrek saman renkli başaklar, aralarında kısa örtü ve açık toprak | Kuru sap ve kısmen gömülü küçük taşlar |
| Orman kenarı | Mevcut eğrelti, fidan, kuru dal, taş ve yaprak döküntüsü | Uygun taşlarda yosun, orman içindeki yakın çekimlerde mantar ve ölü odun |
| Dere veya göl kıyısı | Kıyı boyunca kesintili saz ve kamış cepleri | Cepler arasında çakıl, nemli toprak ve alçak bitki örtüsü |

İlk uygulama açık çayır ile kuru yamaçtan oluşur. Orman kenarı ve kıyı, bu karışım değerlendirildikten sonra kendi arazi koşullarında ele alınır. [Mevcut orman örtüsü ve detay kuralları](../../content/packs/worldbuilder/covers/forest.cover.json)

## Uygulama adımları

### PG8.1 · Aynı vadide üçlü karşılaştırma

- [x] Vadinin çalışma kopyasında tohum, örtü, kamera, ışık, pozlama, rüzgâr, çözünürlük ve kalite profilini kaydet. Yürüyüş yüksekliğinde bir poz, kümelerin okunacağı orta mesafe pozu ve vadi genelini gösteren bir poz seç.
- [x] **A — Mevcut çayır.** Üç pozu çek. Deneme alanındaki demet sayısını ve her pozda çizime alınan örnekleri kaydet.
- [x] **B — Kısa ot adaları.** Aynı alanda toplam demet sayısını koruyarak kısa otu sık merkezli, seyrek kenarlı adalara dağıt. Aynı üç pozu çek.
- [x] **C — Adalar ve zemin.** B'nin demetlerini aynı konumda tut. Ada içlerine koyu yeşil, aralarına yer yer soluk kuru ot ve açık toprak tonu ekle. Aynı pozları tekrar çek.

29 Kasım 2026 çekimleri için §9.9.4'te kullanılan `World_3` vadisi seçildi. Tohum `37687`, bölge profili Neutral, örtü Forest (orman, kaya ve açıklık yoğunluğu High). Açıklıktaki üç `MeadowGrass` kuralı toplam 1,5 demet/m² tarif ediyor. `X ∈ [533, 622)`, `Z ∈ [270, 390)` parselinde High profilinin 0,8 yoğunluk çarpanı ile tam yakın bantta 12.140 demet üretildi. Bu sayım, kamera konumuna göre değişen halka seyrelmesinden önceki parsel bütçesidir.

| Poz | Kamera konumu (m) | Bakış hedefi (m) | Ana görünümde çizime alınan MeadowGrass |
|---|---|---|---:|
| Yürüyüş, yerden 1,6 m | `[572, 3.152, 332]` | `[562, 1.481, 328]` | 1.275 |
| Orta mesafe | `[602, 14.714, 352]` | `[567, 1.432, 329]` | 966 |
| Vadi geneli | `[704, 74.264, 408]` | `[527, 1.035, 306]` | 0 |

Çizim sayıları GPU'nun üç `MeadowGrass` çeşidi için LOD başına yazdığı sayaçlardan okundu. Aynı modelleri kullanan orman kenarı demetleri de ana görünüm sayısına dahil. Vadi pozunda çayır çizim menzilinin dışında kalıyor ve zemin görünümü tek başına okunuyor.

Üç çekim de başlıklı Chrome'da gerçek WebGPU (`NVIDIA Ampere`), High, 1200 × 800, DPR 1, 44° dikey görüş açısı, ACES ve 0,2 pozlama ile alındı. Rüzgâr 45° yönlü ve sıfır kuvvetli, ani esinti sıfır. Güneş şiddeti 4,2, Sky Light 0,5 ve ortam ışığı 1,1. Her çekimde arazi ve bitki kuyrukları boştu. World Environment bileşeni bulunmadığı için sahnenin sabit ışığı ve kuru zemini kullanıldı. Ayrı kopyadaki 94 level dosyası, kaynak kopyayla SHA-256 düzeyinde eşleşti.

Yerel çıktılar `.forge-cache/pg8/` altında duruyor. `baseline-world/` çalışma kopyası, `A/` üç tam boy çekim, `A.webp` üçlü görünüm ve `baseline.json` tam kamera, ışık, kalite ve çizim kaydıdır. `node .forge-cache/pg8/capture.mjs` aynı referans düzenini yeniden çeker.

**B düzeni.** Üç model için önceki 17 cm nominal şerit boyu, 1,3 cm genişlik, 0,84 kıvrım ve 12 şeritli tarif kullanıldı. Eğik yerleştirilmiş demetler 9,5–18,8 cm yüksekliğinde. 12.140 demet, yaklaşık 4,6 m merkez aralıklı 549 adaya dağıtıldı. Eş alanlı merkez ve kenar bölgelerinde merkez 4,41 kat sık. Uygun çayır boyasında aday bulunamayan 233 demet kaynak konumunda kaldı. İkinci üretimde yerleşim baytları eşleşti.

| Poz | B kısa ot | B mevcut MeadowGrass |
|---|---:|---:|
| Yürüyüş | 1.121 | 307 |
| Orta mesafe | 1.299 | 1 |
| Vadi geneli | 0 | 0 |

Parseldeki kısa otlar B kopyasında 20 kayıtlı foliage hücresinden yükleniyor. Deneme sunucusu üç mevcut çayır kuralının parsel içine düşen demetlerini süzüyor. Parsel dışındaki çayır ve orman kenarı mevcut halka üzerinden geliyor. A ve B aynı parsel bütçesini paylaşıyor. B'nin kısa otları, kayıtlı hücrelerden geldiği için A'nın kamera etrafındaki halka seyrelmesini uygulamıyor. Bu nedenle çekim başına çizim sayıları değişiyor.

Üç B çekimi A ile aynı kamera, ışık, rüzgâr, pozlama ve kaliteyle gerçek WebGPU'da alındı. Vadi görüntüsü piksel düzeyinde eşleşti. Adalar yürüyüş pozunda ayrışıyor. Orta mesafede kısa otların izi zayıf ve aralar mevcut yeşil zemin olarak okunuyor. B'nin `islands-world/` kopyası, `islands-layout.json` yerleşim kaydı, `islands-capture.json` çizim kaydı ve `AB.webp` karşılaştırması `.forge-cache/pg8/` altında. Üretim `node .forge-cache/pg8/build-islands.mjs`, B çekimi `node .forge-cache/pg8/capture.mjs B` ile yinelenebilir.

**C düzeni.** B'nin çalışma kopyası ve yerleşim kaydı kullanıldı. Zemin deseninin 25 cm aralıklı maskesi aynı ada merkezlerinden türetildi. Ada içleri koyu yeşil, açıklıklar soluk kuru ot ve yer yer mevcut Dirt dokusundan alınan açık toprak tonlarıyla çizildi. Çayır boya ağırlığı ve parsel kenarındaki 16 m geçiş, etkinin araziye karışmasını sağlıyor. İlk vadi çekimindeki tekrarlı benek görünümünü azaltmak için bazı yeşil alanlar birbirine bağlandı ve ada boyutlarının zemindeki izi çeşitlendirildi. Maske ikinci üretimde aynı SHA-256 özetini verdi.

B'nin 20 foliage hücresinin SHA-256 özetleri ve üç pozun B/C çizim sayıları eşleşti. Vadi pozunda her iki düzende de 0 ot demeti çizilirken C'de çayırın tonu ve kümelerin dağılımı seçiliyor. Kamera, ışık, kalite ve çekim çözünürlüğü üç düzende aynı. Karşılaştırma `.forge-cache/pg8/ABC.webp`, tam boy C çekimleri `C/`, teknik kayıtlar `ground-capture.json` ve `ground-comparison.json`. Çekim `node .forge-cache/pg8/capture.mjs C`, karşılaştırma `python .forge-cache/pg8/compare_ground.py` ile yinelenebilir. Zemin prototipi yerel çekim sunucusunda çalışıyor. World Builder entegrasyonu PG8.3, GPU kare süresi ve kullanıcı görsel kabulü PG8.4 kapsamında.

**Önerilen düzen.** C, yürüyüş pozunda kısa ot kümelerinin arasındaki açık toprağı, orta mesafede kümelerin dağılımını, vadi pozunda ise zemin desenini gösterdiği için PG8.2'nin deneme parseline temel olabilir.

#### Valley · Yakın örtü, kümeler ve uzak zemin

Valley, Three.js r186 `WebGLRenderer` ile çalışan bir WebGL2 demosu. Kataloğunda Kusabana ile üretilmiş 28 türün ikişer varyantı bulunuyor. Beyaz ve kırmızı yonca, papatya ve sarı düğün çiçeği dahil 56 GLB bağlantısı var. İnceleme, kullanıcının paylaştığı görüntü ile yayımlanan istemci, yerleşim worker'ı ve bitki bildirimi üzerinden yapıldı. Canlı sahnede geçiş veya GPU maliyeti ölçülmedi. Açık geliştirme deposu ve model lisansı için bağlantı bulunamadı. [Demo](https://valley.kogus.dev/) · [Bitki kataloğu](https://valley.kogus.dev/catalog/) · [İstemci paketi](https://valley.kogus.dev/_astro/index.astro_astro_type_script_index_0_lang.BEHrCnNu.js)

| Mesafe | Valley'de doğrulanan yöntem | PG8'de denenecek karşılığı |
|---|---|---|
| Yürüyüş | Bitki modellerinin ayrıntı düzeyi ekrandaki boyuta göre karışıyor. Yakın zemin gölgelendiricisi sap döküntüsü ve toprak ayrıntısı ekliyor. Varsayılan 32 m çizim sınırında genel seyrelme yaklaşık 27 m'de başlıyor. | C'nin kısa otları arasında yoncanın üç yapraklı, toprağa yakın silüetini ve sarı çiçeğin daha yüksek, ince sapını aynı pozda ayırt et. İlk model karşılaştırmasında kamera, rüzgâr ve pozlamayı sabit tut. |
| Orta mesafe | Yerleşim worker'ı tür yoğunluğunu ışık, nem, toprak reaksiyonu ve besin göstergeleriyle ağırlıklandırıyor. Tür başına kümelenme, patika kenarı ve çıplak zemin de yerleşime etki ediyor. | Yonca bir grup kısa ot adasını paylaşsın. Sarı çiçek bu adaların bir alt kümesinde küçük renk odakları oluştursun. C'deki bazı toprak cepleri açık kalsın. |
| Uzak | Worker, kabul edilen bitki örneklerinin örtü alanından ve ölçeğinden ağırlıklı renk ve örtü yüksekliği haritası çıkarıyor. Arazi bunu orta/uzak geçişte kullanıyor. En uzak arazi tonunu habitat ve geniş ölçekli desen belirliyor. | C, ada merkezlerine bağlı ton desenini vadi pozunda zaten gösteriyor. PG8.3'te yerleşim yoğunluğu ve bitki ayak izinin aynı desenin gücünü belirlemesini sınamak için mevcut `foliageFarTintMap` kullanılabilir. Bu yol harita örneği başına örtü ve arazi başına ortalama renk hesaplıyor. |

[Yerleşim worker'ı](https://valley.kogus.dev/_astro/population.worker-D6wuD-f1.js) · [Bitki bildirimi](https://valley.kogus.dev/flora/index.json?flora=2) · [İstemci paketi ve arazi gölgelendiricisi](https://valley.kogus.dev/_astro/index.astro_astro_type_script_index_0_lang.BEHrCnNu.js) · [Forge uzak örtü renk hesabı](../../src/engine/foliage/proceduralFoliage.ts#L352)

Paylaşılan Valley kadrajında ön planda yaprak ve çiçekler dolu bir tabaka oluşturuyor. Orta planda alçak örtü ve çalı silüetleri, patika ve açık zemin cepleriyle ayrışıyor. C'nin orta pozunda benzer bir ton ayrımı var ve 1.299 kısa ot çiziliyor, ancak zemine yakın bitki silüeti daha seyrek. İlk PG8.2 denemesinde C'yi referans alıp yalnız iki yeni türün katkısını karşılaştırmak, sonraki yerleşim ve zemin ayarına temel verir.

### PG8.2 · Yonca, sarı kır çiçeği ve başak üretimi

- [x] İlk iki modeli yonca ve sarı kır çiçeği olarak üret. Yoncada toprağa yakın üç yapraklı yüzey, çiçekte ince sap üzerinde küçük sarı çiçek başı hedefle.
- [x] Kuru yamaç karışımı için eğik saplı, saman renkli başak üret ve küçük ceplerde dene.
- [x] Boy, yön ve biçim çeşitliliğini tohumlu tariflerle üret. Yonca yaprağı, çiçek başı ve başak için gereken geometriyi üret. Türleri Procedural Vegetation editöründe tohum ve LOD görünümleriyle karşılaştır. [Ot üreticisi](../../src/engine/procgen/grass.ts)

**D denemesi.** Yonca yaklaşık 14 cm boyda ve 20–21 cm genişlikte, her sapın ucunda üç yaprakçık taşıyor. Sarı kır çiçeği yaklaşık 31 cm boyda, ince saplarda beş taç yapraklı küçük başlar taşıyor. İki tür için ikişer tohum ve ikişer LOD üretildi. Yonca varyantları LOD0/LOD1'de 360/96, sarı çiçek varyantları 540/192 üçgen kullanıyor. Sekiz GLB tekrar üretimde aynı baytları verdi.

Yerleşim 286 adada 6.113 yonca ve 87 adada 1.049 sarı çiçek örneği kullanıyor. Adaylar mevcut Meadow boya ağırlığından süzüldü. C'nin 12.140 kısa otunun konum, dönüş, ölçek ve tohumları ile 94 sahne ve arazi dosyası eşleşti. Zemin maskesinin SHA-256 özeti de aynı.

| Aynı WebGPU pozu | Yonca LOD0 / LOD1 | Sarı çiçek LOD0 / LOD1 |
|---|---:|---:|
| Yürüyüş | 485 / 1 | 141 / 0 |
| Orta mesafe | 775 / 30 | 105 / 140 |

Yürüyüş pozunda yoncanın geniş yaprakları kısa ot şeritlerinden ayrılıyor. Orta mesafede çiçekler küçük renk odakları oluşturuyor ve C'nin toprak cepleri seçiliyor. Örtü Valley referansına göre hâlâ seyrek. Yerel karşılaştırma `.forge-cache/pg8/CD.webp`, tam boy çekimler `D/`, teknik kayıtlar `forbs-layout.json` ve `forbs-capture.json`. Yerel prototip `node .forge-cache/pg8/build-forbs.mjs` ile üretiliyor. Çekim `node .forge-cache/pg8/capture.mjs D`, karşılaştırma `python .forge-cache/pg8/compare_forbs.py` ile yinelenebilir. Procedural Vegetation editöründeki tarif yüzeyi ve GPU süre ölçümü açık.

**E denemesi.** Eğik saplı başak 49–52 cm nominal boyda, iki tohumlu varyant ve iki LOD ile üretildi. Varyantlar LOD0/LOD1'de 504/180 üçgen kullanıyor. Yerleşim C'nin zemin maskesindeki kuru tonu örnekliyor. Meadow boya ağırlığı en az 0,68, kuru ton en az 0,49, yeşil ada tonu en çok 0,29 ve açık toprak tonu en çok 0,76. Kayıtlı 809 örneğin tamamı eşikleri sağladı. 132 kuru cepte yerleştirilen başaklar, D'deki 19.302 bitki örneğinin kayıtları korunarak eklendi.

Aynı WebGPU pozlarında yürüyüşte 53 başak, orta mesafede 206 başak çizildi. Orta pozda 176 örnek LOD0, 30 örnek LOD1 kullandı. Başak yakında daha uzun ve eğik silüetiyle, orta mesafede açık saman tonuyla ayrılıyor. Yerel karşılaştırma `.forge-cache/pg8/DE.webp`, çekimler `E/`, teknik kayıtlar `straw-layout.json`, `straw-capture.json` ve `straw-comparison.json`. `node .forge-cache/pg8/build-forbs.mjs E` modeli ve yerleşimi, `node .forge-cache/pg8/capture.mjs E` çekimi, `python .forge-cache/pg8/compare_forbs.py E` karşılaştırmayı üretir.

**Çıktı ve kabul.** Tarifler ile üretilen modeller aynı dünya ölçeğinde bir deneme parselinde gösterilir. Yürüyüş yüksekliğinde yonca çimden yaprak biçimiyle ayrılır. Orta mesafede sarı çiçekler küçük renk kümeleri, başaklar daha uzun ve açık renkli bir silüet oluşturur.

`2a4373e` ile `forge.grassRecipe/1` biçim seçimi üç yeni türü aynı tarife ekledi. Starter paketinde her tür için iki varyant ve iki LOD yayımlandı. Editörün WebGPU koşusunda üç tarifin Gallery ve Side by Side görünümleri açıldı. Eski `MeadowGrass` tarifinin altı GLB'si dry-run'da aynı baytları üretti. [Üç tarif ve çıktıları](../../content/packs/starter/procgen/grass/)

### PG8.3 · Karışımı World Builder üretimine bağlama

- [x] İlk üretim hedefi olarak Meadow örtüsünün açık çayır katmanını kullan. PG8.1'de seçilen ada dağılımını dünya tohumu ve arazi konumundan türet. Yonca kısa ot adalarının bir bölümünü paylaşsın. Sarı çiçekler bunların bir alt kümesinde yoğunlaşsın. Kuru cepler başaklara ayrılsın.
- [x] Çayır materyalinin ton dağılımını aynı ada alanından üret. Mevcut boya ağırlıklarını ve eğim bilgisini kullanarak orman, kaya ve kıyıya geçişi yumuşat. Yol, yapı tabanı ve su yatağında çayır oluşmasını önle. [World Builder örtü ve yerleşim kuralları](../../src/engine/worldbuilder/groundCover.ts)
- [x] Editörde World Builder ile bir dünya üret. Aynı brief ve tohumdan yeniden kurduğunda türlerin, kümelerin ve zemin deseninin aynı yerlere geldiğini doğrula. İkinci bir tohumda farklı bir dağılımın aynı bölge kurallarına uyduğunu kontrol et.

**Çıktı ve kabul.** Normal World Builder üretiminden açılan vadide çayır karışımı hazır gelir. Hücre sınırlarında adalar kesilmez. Kamera uzaklaşırken ot modelleri seyrelir ve kümelerin yerini zemindeki ton farkı göstermeye devam eder.

`48bd58f` ile Meadow örtüsü açık çayır ağırlığını tohumlu koyu yeşil adalara, kuru ot tonuna ve yer yer açık toprağa bölüyor. Standart 2 m arazi örnek aralığında ada merkezlerinin arası yaklaşık 6,3 m. Kısa ot, yonca ve sarı çiçek için yeşil ağırlık eşikleri sırayla 0,12, 0,22 ve 0,39. Başak ayrı kuru boya ağırlığından besleniyor. Orman, eğim ve su ağırlığı çayırı azaltıyor. Yol ve yapı tabanı boyası bu ağırlıkları mevcut üretim sırasıyla örtüyor.

Meadow, normal editör akışıyla tohum `37687` için gerçek WebGPU'da üretildi. `World_3` brief'i aynı tohumla iki kez kurulduğunda 94 dosyanın SHA-256 özetleri eşleşti. Tohum `37688` aynı bitki kurallarını kullandı ve örneklenen zemin deseni değişti. Yerel üretim kaydı `.forge-cache/pg8/integrated-build.json`. [Meadow örtüsü](../../content/packs/worldbuilder/covers/meadow.cover.json)

### PG8.4 · Görsel kabul ve WebGPU maliyeti

- [x] PG8.1'in kamera ve ışığını kullanarak başlangıç dünyasını ve bütünleşik adayı üç mesafede karşılaştır. Aynı kısa yürüyüşte çizim mesafesi geçişini de kaydet.
- [x] Aynı cihaz, çözünürlük ve kalite profilinde gerçek WebGPU ile ısınma sonrası GPU kare süresini (p50/p95), çizime alınan örnekleri, batch ve draw sayılarını önce/sonra raporla. Tür ve LOD yükünü fark görülen pozlarda incele.
- [x] Yakında yaprak ve sapların okunmasını, orta planda kümelerin ayrılmasını, uzakta çayır deseninin sürmesini ve yürürken belirgin geçiş çizgisi oluşmamasını kullanıcıyla görüntüler üzerinden değerlendir. *(Kullanıcı görsel kabulü: 2 Aralık 2026.)*

`World_3` brief'i eski Meadow örtüsü (`1289e98`) ve PG8 Meadow ile ayrı çalışma kopyalarında üretildi. Tohum `37687`, PG8.1'deki kamera, ışık, pozlama ve rüzgâr kayıtları eşleşti. Başlıklı Chrome, NVIDIA Ampere, WebGPU zaman damgaları, 1200 × 800, DPR 1 ve High kullanıldı. Her pozda 45 kare ısınmadan sonra gerçek kare döngüsünden 120 GPU örneği kaydedildi. Çayır örnekleri ana görünümden okundu. Eski `MeadowGrass` batch'leri orman altı kuralıyla da paylaşılıyor. Çalılar tabloda çayır örneği sayısına dahil değil.

| Poz | Eski GPU p50 / p95, ms | PG8 GPU p50 / p95, ms | Draw eski → PG8 | Foliage batch eski → PG8 | Çayır örneği eski → PG8 |
|---|---:|---:|---:|---:|---:|
| Yürüyüş | 3,801 / 3,867 | 3,736 / 3,801 | 179 → 197 | 25 → 34 | 877 → 10 |
| Orta mesafe | 2,884 / 2,949 | 2,818 / 2,884 | 180 → 198 | 25 → 34 | 1.135 → 613 |
| Vadi geneli | 2,425 / 2,490 | 2,425 / 2,556 | 180 → 198 | 25 → 34 | 0 → 0 |

Orta pozda 497 kısa ot, 98 yonca, 3 sarı çiçek ve 15 başak çizildi. Yonca LOD0'ın 35.280 üçgeni bu dört tür arasında en büyük geometri payını taşıyor. Vadi p95'i 0,066 ms arttı. Vadi pozunda düşük çayır türleri ana görünümde çizilmiyor. Tür gruplarını tek tek kapatan 90 örnekli denemede GPU p50 yine 2,425–2,490 ms aralığında kaldı. Bu koşu artışı belirli bir türe bağlamadı. [Ölçüm ve tür başına çizim kaydı](../research/pg8/webgpu-meadow.json)

Başlangıç yürüyüş kamerası Meadow üretiminde orman kenarına düştü. Aynı bakış noktasına doğru çevrili 63 m rotanın 36, 54 ve 63 m durakları, yakın çayır için ek görüntü sağlıyor. Kısa ot şeritlerinin yanında yonca yaprakları ve açık renk başaklar seçiliyor. Sarı çiçekler bu üretimde seyrek. Vadi pozunda çayır modelleri menzil dışındayken zemin deseni okunuyor. Yerel görseller `.forge-cache/pg8/integrated-captures/MeadowBeforeAfter.webp` ve `MeadowWalk.webp`. Ham sayaçlar aynı klasörde `report.json`. Çalışma kopyaları `node .forge-cache/pg8/build-integrated.mjs`, çekim ve ölçüm `node .forge-cache/pg8/measure-integrated.mjs`, karşılaştırmalar `python .forge-cache/pg8/compare-integrated.py` ile üretilir.

**Kapanış.** Seçilen çayır karışımını, karşılaştırma görüntülerini, ölçülen maliyeti ve kullanıcı görsel kabulünü kaydet. Sonraki bölge bu sonuçla seçilir. Orman kenarı için ilk aday mevcut eğrelti ve döküntü kurallarıdır. Kıyı için ilk aday suya uzaklığa göre kümelenen sazlardır.

### PG8 devamı · Yoğunluk denemesi

World Builder'da **Ground Vegetation Density** alanı Low, Medium ve High seçeneklerini sunar. **Ground Vegetation Multipliers** altında üçünün de çarpanı düzenlenebilir. Başlangıç değerleri geçici olarak 0,60 / 1,00 / 1,60. Aralık 0–3 ve 0 alçak örtüyü devre dışı bırakır. Ağaç, çalı, kaya ve arazi boyası kendi kurallarını kullanır. Orman ayarı ormanın kapladığı alanı değiştirebildiğinden, aynı vadiyi karşılaştırırken Forest ve Seed dahil diğer ayarları sabit tut.

Yerel deneme projesi `.forge-cache/pg8/density-trial` ve sahnesi `content/levels/World_3` (tohum 37687). Depo kökünden editörü aç:

```powershell
npm.cmd run forge -- dev --project .forge-cache/pg8/density-trial --port 5183
```

Editörü `http://127.0.0.1:5183/?editor&level=content/levels/World_3` adresinde aç. Yeni dünya üretiminde **Add Actor → Terrain → World Builder** üzerinden çarpanları ayarla. Pencere, seçilen düzeyi ve o anda kullanılan çarpanı yeni dünya tarifine kaydeder. Mevcut PG8 vadisinin aynı haritası üzerinde yalnız yoğunluğu değiştirmek için `World_3.worldbrief.json` içindeki `data.cover.groundVegetation` (`low`, `medium`, `high`) ve `data.cover.groundVegetationFactor` alanlarını düzenle, ardından deneme kopyasını tariften yeniden üret.

```powershell
npm.cmd run world:brief -- --project .forge-cache/pg8/density-trial --brief content/levels/World_3/World_3.worldbrief.json --force
```

Meadow seçildiğinde **Ground Vegetation Multipliers** bölümünde **Ground Vegetation** değerleri öbekleri, **Base Cover** değerleri kısa taban otunu ayrı ayrı ayarlar. Her grup için Low / Medium / High başlangıç çarpanı 0,60 / 1,00 / 1,60. Mevcut vadiyi tariften kurarken `data.cover.meadowBaseFactor` alanı taban otunun çarpanıdır. Bu alan boşsa seçilen zemin bitkisi çarpanı kullanılır.

Taban otu açık çayır boyasında yetişir. Öbekler ve kuru cepler önceki tohumlu boya ağırlıklarını kullanır. 11 cm nominal boydaki taban otunun iki varyantı, varyant başına 50 / 15 üçgenli iki LOD taşır ve gölge çizmez. 16–30 m arasında mevcut foliage mesafe geçişiyle seyrelir. Sonrasında mevcut Meadow arazi malzemesi ve PG8'in zemin tonları görünümü taşır. Taban kuralı tam boya ağırlığında metrekare başına 6 adayla başlar.

### PG8 devamı · Yeni bitki silüetleri

Yerel referans panosundaki 07, 11, 10 ve 01 numaralı örneklerden sırasıyla ince ot, geniş dip yaprağı, çan ve şemsiye biçimleri seçildi. Dört Forge tarifi, her biri iki tohum ve iki mesh LOD ile üretildi. İnce ot ile mor çan öbek boyasında, alçak rozet açık çayırda ve krem renkli şemsiye çiçeği kuru boya üzerinde büyür. Dördü de **Ground Vegetation** çarpanını kullanır. [Özgün tarifler ve çıktıları](../../content/packs/starter/procgen/grass/)

| Tarif | Belirgin biçim | LOD0 / LOD1 üçgen |
|---|---|---:|
| MeadowFineTuft | Yedi ince, dışa kıvrılan şerit | 63 / 18 |
| MeadowRosette | Tek kökten çıkan geniş mızrak yaprakları | 140 / 32 |
| MeadowBellflower | Dışa ve aşağı bakan beş loblu mor çanlar | 448 / 224 |
| MeadowCreamUmbel | İnce sap üstünde ayrık krem renkli şemsiyeler | 366 / 258 |

Tohum 37687 ve Medium çarpanlarıyla iki yürüyüş durağı başlıklı Chrome'da gerçek WebGPU ile çekildi. 36 m durağında ana görünüm 190 ince ot, 287 rozet, 28 mor çan ve 43 krem şemsiye çizdi. Aynı karede 1.284 kısa taban otu çizildi. 54 m durağında açık renkli çiçekler ve kuru cepler daha belirgin. Yerel çekimler ve sayaçlar `.forge-cache/pg8/plant-mix/` altında.

### PG8 devamı · Low, Medium ve High karşılaştırması

Karşılaştırma `World_3` sahnesini, 37687 tohumunu, High grafik profilini ve 1200 × 800 çözünürlüğü kullanır. Yürüyüş pozu önceki rotanın 36 m durağında, orta ve vadi pozları PG8.1'deki konumlarında. Başlıklı Chrome her pozda 45 kare ısınır, ardından 120 kare kaydeder. Çayır örnekleri ana görünümden, draw sayısı tüm görünüm ve geçişlerden okunur.

Dokuz poz NVIDIA Ampere üzerinde gerçek WebGPU ile ölçüldü. Arazi dosyalarının SHA-256 özetleri, her pozun kamera dönüşü, 44° dikey görüş açısı ve 0,2 pozlama üç seviyede eşleşti. [Ölçüm ve tür başına örnek/üçgen kaydı](../research/pg8/webgpu-density.json)

| Poz | Yoğunluk | GPU p50 / p95 (ms) | Çayır örneği | Taban otu | Draw |
|---|---|---:|---:|---:|---:|
| Yürüyüş | Low | 3,604 / 5,374 | 1.573 | 783 | 210 |
| Yürüyüş | Medium | 3,998 / 6,488 | 2.613 | 1.284 | 210 |
| Yürüyüş | High | 4,588 / 8,323 | 4.169 | 2.061 | 210 |
| Orta mesafe | Low | 3,080 / 4,325 | 783 | 163 | 210 |
| Orta mesafe | Medium | 3,932 / 7,143 | 1.286 | 264 | 210 |
| Orta mesafe | High | 2,818 / 3,408 | 2.040 | 406 | 210 |
| Vadi | Low | 2,753 / 3,408 | 0 | 0 | 210 |
| Vadi | Medium | 3,604 / 5,898 | 0 | 0 | 210 |
| Vadi | High | 2,425 / 2,753 | 0 | 0 | 210 |

Taban otu kadrajda yürüyüşe göre orta mesafede seyrekleşir. Vadi pozunda öbek desenini arazi malzemesi taşır. Aynı tohum ve aynı çarpanlar yerleşimi tekrar üretir. Çarpan değişince aday sayısı ve tekil demetlerin yeri değişebilir, öbeklerin boya deseni aynı kalır. GPU süreleri her pozun tek ölçüm koşusunu gösterir.

```powershell
node tests/smoke/pg8Density.mjs
```

Komut üç ayrı deneme projesini `.forge-cache/pg8/density-runs/compare-*/` altında oluşturur. Aynı klasörde dokuz tam boy PNG, `index.html` yan yana görünümü ve `report.json` yer alır. Kendi çarpanlarınla yeni bir karşılaştırma almak için kaynak projeyi ve çarpan dosyasını komuta ekle.

```powershell
node tests/smoke/pg8Density.mjs .forge-cache/pg8/density-trial .forge-cache/pg8/my-density.json
```

Çarpan dosyasında her düzey ayrı bir nesnedir. Örneğin `{"medium":{"groundVegetationFactor":1.2,"meadowBaseFactor":1.4}}` yalnız Medium değerlerini değiştirir. Ölçüm sunucusu 5283 portunu veya `FORGE_SMOKE_PORT` değerini kullanır.

**Sıradaki iş** `World_3` sahnesinde çarpanları görsel olarak denemek ve nihai değerleri seçmek.

### PG8 devamı · Meadow arazi boyası

30 Kasım 2026. `World_3` sahnesinin tepeden WebGPU çekiminde bitkiler gizlendiğinde de kare düzeni göründü. Çayır öbeği ve kuru cep katmanları artık ana çayırla aynı malzemeyi kullanıyor. Görünür toprak dağılımı dünya tohumu, farklı ölçeklerde düzensiz yamalar ve eğimle belirleniyor. Toprak karışımı yol ve yapı boyasından sonra çimen ve toprak ağırlıkları arasında uygulanıyor.

Tohum 37687 ile önceki ve yeni üretimin 64 parçasında yükseklikler, öbek ve kuru cep maskeleri, kaya, orman, su yatağı ve asfalt ağırlıkları eşleşti. 112 ortak parça kenarında boya ağırlıkları aynı. Açık çayır boyası değiştiği için taban otu ve rozetler yeni toprak ceplerinin kenarlarına uyum sağlıyor. İkinci deneme 37688 tohumu ile üretildi. Çekimler ve parça karşılaştırması `.forge-cache/pg8/meadow-surface/` altında.

Yamalı toprak Meadow, Forest, Farmland ve Alpine örtülerinin açık zemininde etkin. Forest açıklıklarında kısa taban otu, rozet ve mor çan mevcut yonca, kır çiçeği ve başaklara ekleniyor. Farmland'da tarla dışı çimenliklerde taban otu, yonca ve iki çiçek formu yetişiyor. Alpine'in karsız açıklıklarında kısa ot, ince demet, rozet, mor çan ve kuru başak kullanılıyor. Yeni bitkiler **Ground Vegetation** seçimine bağlı. Desert ve Steppe kendi örtü kurallarını kullanıyor.

Farmland'ın nadas alanları da Dirt katmanını kullanır. Doğal toprak yalnız açık çimen ağırlığından pay alır ve nadas boyasını korur. Aynı tohumla üretilen Forest, Farmland ve Alpine deneme sahneleri `.forge-cache/pg8/cover-variety/` altında.

### PG8 devamı · Çimen öbekleri

30 Kasım 2026. `forge.grassRecipe/1`'e **Grass Clump** (`clump`) biçimi eklendi. Tek mesh, elips bir tabana yayılmış çok sayıda demet taşır: demetler ortada sık, kenarda seyrek. Kenardaki demetler kısalır ve dışa eğilir. Her şerit kendi normali yerine öbeğin kubbe normalini taşır, öbek tek bir hacim gibi aydınlanır. Arka yüzde normal ters dönmesin diye iki sargı aynı köşeleri paylaşır ve materyal tek yüzlüdür. Tarif alanları **Clump Radius**, **Clump Stretch**, **Tufts per Clump**, **Dome**, **Dry Blades** ve **Tone Spread**. Tohumlar sırayla koyu yeşilden zeytin yeşiline yayılır; demetler ve sararmış şeritler bu tonun çevresinde değişir. [Öbek üreticisi](../../src/engine/procgen/grassClump.ts)

Starter paketindeki `MeadowClump` altı tohum ve iki LOD taşır (LOD0 / LOD1 2.640 / 264 üçgen). Meadow örtüsünde öbek boyasında metrekareye 1,1 öbekle büyür. Tonlar `clump-tone` stand'i ile 6 m'lik yırtık yamalara dağılır: komşu öbekler ton listesinin yakın bölümünden seçer, böylece arazide asimetrik bir ton deseni oluşur. Öbekler tek demetlerin görevini üstlendiği için `meadow-grass` yoğunluğu 3,8'den 1,5'e indirildi.

Tohum 37687 ile `World_3` deneme kopyası `.forge-cache/pg8/clump-trial` altında kuruldu. Başlıklı Chrome'da gerçek WebGPU (High, 1200 × 800) yürüyüş pozunda 171, orta pozda 145 öbek çizdi. Çekimler ve LOD başına sayılar `.forge-cache/pg8/clump-captures/`, yineleme `node .forge-cache/pg8/capture-clumps.mjs`. GPU süre ölçümü ve kullanıcı görsel kabulü açık.

Forest, Farmland ve Alpine de öbek kullanıyor. Bu örtülerde ada boyası olmadığından öbekler açık zeminin daha otlu kısmında büyür: Forest açıklıkta 0,8 / m² ve orman kenarında 0,25 / m², Farmland tarla kenarında 0,75 / m². Alpine'de daha yuvarlak, kuru payı yüksek ve geniş ton aralıklı `AlpineTussock` (dört tohum, 2.400 / 240 üçgen) 0,9 / m² ile büyür. Her örtünün kendi `clump-tone` stand'i var; tek demet otların yoğunluğu yarıya indi. Tohum 37687'deki deneme sahnelerinde yürüyüş pozu Forest 714, Farmland 301, Alpine 763 öbek çizdi. Çekimler `.forge-cache/pg8/clump-covers/`, yineleme `node .forge-cache/pg8/capture-clump-covers.mjs`.

### PG8 devamı · Kümeler, kısa halı ve öbek renkleri

30 Kasım 2026. Landscape foliage kuralına **Cluster** alanı eklendi (`cluster.enabled`, `spacing`, `radius`). Etkin olduğunda bitkiler boyaya eşit yayılmak yerine kümeler halinde büyür. Küme merkezleri `spacing` aralıklı, jitter'lı bir ızgarada durur; ızgara hücrelerinin %85'inde bir küme olur. Her kümenin boyu, uzaması ve yönü farklıdır. Küme kenarına doğru bitkiler seyrelir ve kuralın Edge Scale değeriyle küçülür. Kuralın yoğunluğu boyadaki ortalama olarak kalır: adaylar kümelerin beklenen örtüsünün tersi oranında (en çok 16 kat) sıklaşır, böylece World Builder çarpanları anlamını korur. Bir stand'in kuralları aynı kümeleri paylaşır. Örtü dosyasında küme bir bitkiye ya da stand'e yazılır, stand'deki bitkiler kendi kümesini adlandıramaz. [Küme maskesi](../../src/engine/foliage/foliageCluster.ts)

Meadow'da yonca, sarı çiçek, başak, rozet, mor çan, krem şemsiye ve ince ot kümelerle büyür. Forest, Farmland ve Alpine'de çiçek ve ot stand'leri kümelidir. Alpine'de ince ot da kümelidir. Rozet yoğunluğu 0,75'ten 0,5'e indi ve kenar ölçeği 0,45 oldu.

Kısa halı için öbek biçiminden `MeadowSward` üretildi: 13 cm boy, 14 demet × 8 şerit, dört tohum, 1.120 / 112 üçgen. Taban örtüsü (**Base Cover**) çarpanına bağlıdır ve dört örtünün açık zemininde 0,6–0,9 / m² ile büyür. Tonlarını kendi `sward-tone` stand'i dağıtır. Taban otu yoğunlukları buna göre azaldı. Öbek tariflerinin çizim aralığı boydan türetilir (`25 + 70 × boy` m, en çok 50 m, bitiş 1,5 katı). Kısa halı 34–51 m'de, `MeadowClump` önceki gibi 50–75 m'de solar. Ada öbeklerinin kenar ölçeği 0,4–0,5'e indi: öbekler ada kenarına doğru kısalır.

Öbeklerin gri-mavi görünümü için çimen materyalinin pürüzlülüğü gerçek WebGPU'da 0,88'den 1'e çekildi; ortalama piksel farkı 0,04 kaldı. Görünüm yansımadan değil, koyu ve az doygun köşe renklerinden geliyor. Öbek tariflerinde **Lush Color**, **Tone Color** ve **Dry Color** alanları şerit uç renklerini belirler; dipler bunların gölgedeki tonudur.

Aynı vadide ve üç örtü sahnesinde, gerçek WebGPU'da hatasız çekim alındı. Çekimler `.forge-cache/pg8/clump-captures/` ve `.forge-cache/pg8/clump-covers/` altında. GPU süre ölçümü ve kullanıcı görsel kabulü açık.

### PG8.5 · Bitki öbekleri, geniş desenler ve tarla ekinleri

**Hedef.** Yerleşimdeki küme ayarı olduğu gibi kalır. Çimen dışındaki bitkiler de çimen öbeği gibi tek mesh içinde birkaç bitkiden oluşan öbekler olarak üretilir. Arazide en çok çimen öbeği görünür, diğer öbekler daha seyrektir. Yer yer tek bir türün öbekleri yan yana gelerek geniş bir alanı kaplar; örneğin başak öbekleri çayırda büyük, düzensiz bir desen oluşturur. Farmland seçiliyken tarlalar aynı türün ekin öbeklerinin sık tekrarıyla dolar.

**Başlangıç durumu (30 Kasım 2026).** Öbek üretimi yalnız `clump` biçiminde, şeritlerden oluşur ([grassClump.ts](../../src/engine/procgen/grassClump.ts)). Yonca, sarı çiçek, başak, rozet, mor çan ve krem şemsiye modelleri tek bitkidir; **Shoots per Plant** yalnız aynı kökten çıkan sap sayısıdır ([grassHerbs.ts](../../src/engine/procgen/grassHerbs.ts)). Bu türlerin arazideki öbekleri yerleşimdeki `cluster` maskesinden gelir ([foliageCluster.ts](../../src/engine/foliage/foliageCluster.ts)). Farmland'in `field-gold` ve `field-green` katmanlarında bitki kuralı yok; tarlaları yalnız boya gösteriyor. Parseller yerleşim başına döndürülmüş bir ızgarada `fields.size` (35–90 m) boyunda; aralarında 1,2 m çimen şeridi kalır (`groundCover.ts`, `field`).

#### Kararlar

- **Tarif.** `forge.grassRecipe/1`'e çiçek biçimleri için **Plants per Patch** (`patchPlants`, 1–12, varsayılan 1) eklenir. 1'de mevcut tek bitki üretilir ve mevcut tariflerin GLB'leri aynı baytları verir. 1'den büyükse öbek biçimindeki **Clump Radius**, **Clump Stretch** ve **Dome** alanları kullanılır. Bitkiler elips tabana ortada sık, kenarda seyrek dağılır; kenardakiler kısalır ve dışa eğilir. Her bitki kendi tohumundan üretilir, boyu ve dönüşü değişir. Yeni biçim açılmaz; aynı tür tek bitki ya da öbek olarak üretilebilir.
- **Normal ve materyal.** Çiçek öbeklerinde bitkiler kendi normallerini korur (yaprak ve taç yaprak biçimi okunmalı). Kubbe normali yalnız çimen öbeğinde kalır. Çift yüzlü materyal değişmez.
- **Üçgen bütçesi.** Çiçek öbeğinde LOD0 ≤ 3.000, LOD1 ≤ 400 üçgen. Bitki başına LOD0 geometrisi bütçeyi aşarsa öbeğin kenarındaki bitkiler tek bitkinin LOD1 geometrisini kullanır. Ekin öbeğinde LOD0 ≤ 1.500, LOD1 ≤ 200.
- **Yoğunluk sırası.** Çimen öbeği ve kısa halı en yoğun kalır. Çiçek öbeklerinin örnek yoğunluğu, aynı sayıda bitki için yaklaşık `yoğunluk / patchPlants` olur, sonra görsel denemeyle azaltılır. Mevcut `cluster` değerleri korunur.
- **Geniş desen (drift).** Ayrı bir mekanizma açılmaz. Aynı türün ikinci bir kuralı büyük kümelerle yazılır (ör. `spacing` 50–70 m, `radius` 18–25 m). Kenarını düzensizleştirmek için kuralın mevcut `noise` maskesi eklenir (ör. `amount` 0,5, `scale` 12–20 m). Çayırdaki seyrek kümeli kural ile seyrek görülen geniş desen kuralı aynı tarifi paylaşır, tohumları farklıdır. Kümelerin yoğunluk artışı en çok 16 kat olduğundan `radius / spacing` ≥ 0,3 tutulur.
- **Desen içinde çimenin seyrelmesi.** Geniş desenin içinde çimen öbekleri seyrelmeli, yoksa iki tür üst üste biner. Kurallar arası dışlama şu an yok. Öneri: `cluster`'a `invert` eklenir; çimen kuralı desen kuralının küme tohumunu ve değerlerini ters maske olarak okur. Bu karar PG8.5c'de ölçümle verilir; gerekmezse açılmaz.
- **Tarla ekinleri.** `field-gold` olgun ekin (başak öbeği: sık saplı, 0,8–1 m boy, saman tonları), `field-green` genç yeşil ekin öbeğiyle dolar. Nadas (`dirt`) seyrek ot ve başak öbekleri alır. Parsel arası çimen şeritleri mevcut çayır kurallarında kalır. Ekin sıraları bu adımda yok: sıralar parsel ızgarasının açısının foliage kuralına taşınmasını ister ve PG8.5 sonrasına bırakılır.
- **Uzak görünüm.** Ekin öbekleri yakın bantta çizilir (LOD0 yaklaşık 25 m, kesim 40–60 m). Ötesini tarla boyası taşır. Kesim çizgisi okunursa ekin kuralına stand `far` billboard'u ya da `tint` denenir.

#### Adımlar

- [x] **PG8.5a · Çiçek öbeği üretimi.** `patchPlants` aynı mesh'te ayrı kökler üretir. Testler köklerin y = 0'da ve elips içinde kaldığını, iki LOD'un bütçelerini ve tohumun tekrarını doğruladı. Tek bitkili altı tarifin 24 GLB'si bayt düzeyinde eşleşti. Procedural Vegetation önizlemesinde öbek düzenleme ve kaydetme, başlıklı Chrome'da gerçek WebGPU ile geçti. (`fdf595f`)
- [x] **PG8.5b · Öbek tarifleri.** Starter paketinde başak, yonca, sarı kır çiçeği, mor çan, krem şemsiye ve rozet aileleri üretildi. Başak üç, diğer aileler ikişer tohum alıyor. Varyantlar LOD0'da 480–2.016, LOD1'de 96–360 üçgen taşıyor. (`1889a47`)
- [x] **PG8.5c · Çayırda öbekler ve geniş desen.** Meadow, Forest, Farmland ve Alpine çiçek öbeklerini kullanıyor. Meadow'da geniş başak deseni 63 m küme aralığı, 21 m ortalama yarıçap ve 16 m gürültü ölçeği kullanıyor. Çimen öbekleri ve kısa halı `cluster.invert` ile aynı çekirdekte seyrelir. Uzak billboard'lar modelin köşe renklerini ve ince sapların düşük piksel örtüsünü koruyor. (`4616b42`, `0e2b0f1`)
- [x] **PG8.5d · Tarla ekinleri.** `FieldWheat` ve `FieldGreenCrop` iki tohumda 1.152 / 168 üçgen kullanıyor. Farmland olgun ve genç ekinleri kendi boya katmanlarına, seyrek çimen ve başağı nadasın paylaştığı Dirt katmanına yerleştiriyor. Ekinler 34–57 m arasında kademeli seyrelir. (`74795ad`)
- [x] **PG8.5e · Ölçüm ve görsel kabul.** İki sahnenin önce ve sonra 12 çekimi ile WebGPU ölçümleri alındı (`05a075c`). Kullanıcı performans eşiğini ve görsel kabulü onayladı (2 Aralık 2026).
- [x] **PG8.5f · Çiçek öbek modelleri ve tek türlü desenler (kullanıcı isteği 30 Kasım 2026).** Plants per Patch ile kümelenen tek bitkiler zemini açık bırakıyordu. Bu yüzden "yeni biçim açılmaz" kararı değişti. Grass Recipe'e altı **Clump** biçimi eklendi (ör. **Dry Seed Head Clump**). Bu biçimde en çok 40 bitki, Grass Clump gibi yapraklı bir tabandan yükselir. Taban **Base Height** boyunda, **Tufts per Clump** demet sayısındadır. GLB iki primitive taşır: çift yüzlü bitkiler ve tek yüzlü, kubbe normalli taban. Bütçeyi aşan yakın LOD bitkileri merkezden kenara eşit örnekle seçer. Starter paketinde `Meadow*Clump` altı tarifi var: LOD0 1.680–3.936, LOD1 336–536 üçgen. Mevcut tariflerin çıktıları bayt düzeyinde aynı kaldı. Kümelere `oneSpecies` seçeneği eklendi: kümeli bir stand'de her küme tek türü taşır. Meadow, Forest, Farmland ve Alpine örtülerinde `flower-drift` stand'i öbek tarifleriyle büyür. Çimen kuralları `avoidCluster` ile bu desenden seyrelir. Eski başak deseni bu stand'e katıldı. Deneme `.forge-cache/pg8/drift-trial`, çekimler `.forge-cache/pg8/drift-captures/` (`capture-drifts.mjs`). 8 Aralık 2026'da WebGPU ölçümü ve kullanıcı görsel kabulüyle kapandı.

#### Yeniden kullanılacak düzenek

- Deneme kopyaları: `.forge-cache/pg8/clump-trial` (`World_3`, Meadow) ve `.forge-cache/pg8/clump-covers/project` (`PG8_forest`, `PG8_farmland`, `PG8_alpine`). Tariften yeniden kurma: `npm.cmd run world:brief -- --project <kopya> --brief content/levels/<level>/<level>.worldbrief.json --force`.
- Çekim: `node .forge-cache/pg8/capture-clumps.mjs` (`POSES=walk,mid,oblique,close`) ve `node .forge-cache/pg8/capture-clump-covers.mjs`.
- Tarif üretimi: `npm.cmd run forge -- generate --pack starter --recipe content/packs/starter/procgen/grass/<ad>.grassrecipe.json --force`.

#### PG8.5e ölçüm düzeni

`World_3` ve `PG8_farmland`, tohum 37687 ile PG8.5 öncesi ve sonrası örtülerden kuruldu. Her iki sürümün arazi dosyalarının SHA-256 özetleri sahne başına eşleşti. Aynı kamera, pozlama ve görüş açısıyla başlıklı Chrome'da, NVIDIA Ampere gerçek WebGPU, High, 1200 × 800 ve DPR 1 kullanıldı. Her poz 45 kare ısındı ve 120 GPU zaman örneği verdi. Tür ve LOD başına örnek ve üçgen sayıları ana görünümden, draw sayıları bütün geçişlerden kaydedildi. [WebGPU ölçüm kaydı](../research/pg8/webgpu-pg85.json)

200 × 185 m vadi tabanında ters küme maskesi, başak deseninin 758 m² çekirdeğinde beklenen çimen ve kısa halı yoğunluğunu 1,066'dan 0,323 öbek/m²'ye indirdi. Seçilen çekirdek dışı açık alanda yoğunluk 0,768 öbek/m² kaldı. Meadow yürüyüş pozunda 543 çimen ve kısa halı öbeği ile geniş desenden 124 başak mesh'i çizildi. Orta ve vadi pozlarında bazı açıklıklarda başak grupları seçiliyor.

| Sahne | Poz | Önce GPU p50 / p95 (ms) | Sonra GPU p50 / p95 (ms) | Draw | Çizilen başak deseni veya ekin öbeği |
|---|---|---:|---:|---:|---:|
| Meadow | Yürüyüş | 3,473 / 3,539 | 3,539 / 4,129 | 230 → 231 | 1.060 |
| Meadow | Orta mesafe | 3,146 / 3,211 | 3,146 / 3,211 | 230 → 231 | 815 |
| Meadow | Vadi | 2,621 / 2,687 | 2,621 / 2,687 | 230 → 231 | 526 |
| Farmland | Yürüyüş | 1,966 / 2,032 | 2,228 / 2,294 | 212 → 215 | 358 |
| Farmland | Orta mesafe | 1,901 / 1,966 | 2,097 / 2,163 | 212 → 215 | 277 |
| Farmland | Vadi | 1,442 / 1,507 | 1,442 / 1,507 | 212 → 215 | 0 |

Meadow satırlarındaki başak toplamı billboard'ları içerir. Farmland satırları olgun ve genç ekinleri toplar. Yürüyüşte 269 olgun ve 89 genç, orta mesafede 227 olgun ve 50 genç ekin öbeği çizildi. Tarlaların arasındaki çimen şeridi yürüyüş pozunda görünür. Orta pozda ekinler arazi boyasına kademeli karışıyor. Vadi pozunda tarla rengini boya taşıyor. Tablodaki GPU süreleri bir karşılaştırma koşusuna ait.

Deneme kopyaları ve ekran görüntüleri yerel `.forge-cache/pg8/` altında. Aynı iki brief'ten yeni bir ölçüm üretmek için ilk komutu her örtü sürümünde ayrı çıktı klasörüyle çalıştır. İkinci komut sahne kopyalarını karşılaştırır ve `index.html` ile `report.json` üretir.

```powershell
node tests/smoke/pg85.mjs prepare .forge-cache/pg8/pg85-after-review
node tests/smoke/pg85.mjs compare .forge-cache/pg8/pg85-before-11bNO5 .forge-cache/pg8/pg85-after-review .forge-cache/pg8/pg85-review
```

#### PG8.5f WebGPU ölçümü ve görsel kabul

8 Aralık 2026'da `World_3` (Meadow) ve `PG8_farmland` sahneleri başlıklı Chrome'da, RTX 3060 gerçek WebGPU ile ölçüldü. Tohum 37687, High, 1200 × 800, DPR 1, 45 kare ısınma ve poz başına 120 GPU zaman damgası kullanıldı. Her iki sürüm `73b0a99e` motor kopyasında çizildi. Başlangıç için güncel sahnelerin yalnızca arazi aktöründeki foliage bileşeni, PG8.5e kayıtlarındaki bileşenle değiştirildi. Her sahnenin 66 arazi dosyası, kamera ve pozlama eşleşti. Karşılaştırma foliage kurallarının maliyetini ölçer. [Ham ölçüm kaydı](../research/pg8/webgpu-pg85f.json)

| Sahne | Poz | PG8.5e GPU p50 / p95 (ms) | PG8.5f GPU p50 / p95 (ms) | Draw |
|---|---|---:|---:|---:|
| Meadow | Yürüyüş | 3,867 / 3,867 | 4,129 / 4,850 | 171 → 195 |
| Meadow | Orta mesafe | 3,408 / 3,473 | 3,539 / 4,129 | 175 → 197 |
| Meadow | Vadi | 2,621 / 3,080 | 5,243 / 7,012 | 91 → 115 |
| Farmland | Yürüyüş | 3,801 / 7,799 | 9,896 / 11,862 | 138 → 153 |
| Farmland | Orta mesafe | 2,884 / 3,211 | 2,949 / 3,015 | 135 → 150 |
| Farmland | Vadi | 1,442 / 7,406 | 1,442 / 1,573 | 49 → 63 |

Büyük artış görülen iki poz tekrar ölçüldü. Meadow vadi GPU p50 / p95 değerleri 2,556 / 2,687 ms'den 2,687 / 2,753 ms'ye çıktı. Farmland yürüyüşte iki sürüm de 3,080 / 3,146 ms ölçüldü. Draw farkları tekrarlandı. Meadow vadi pozunda yeni sarı kır çiçeği deseninde 517 örnek LOD1 ile 272.976 üçgen çizdi. Farmland ekin adedi her pozda iki sürümde de aynıydı.

Meadow vadi tabanında küme maskesi, 767 m² küme çekirdeğinde çimen ve kısa halının beklenen yoğunluğunu 1,093'ten 0,339 öbek/m²'ye düşürdü. Desen dışındaki örneklenen alan 0,746 öbek/m²'de kaldı. Foliage kümeleri, tek tür seçimi, öbek üretimi ve örtü kurallarını kapsayan 33 test geçti. Görsel kabul 8 Aralık 2026'da kullanıcıdan alındı. Karşılaştırma ekranları `.forge-cache/pg8/pg85f-clean-webgpu/index.html` ve `.forge-cache/pg8/pg85f-webgpu-repeat/index.html` altında. Forest ve Alpine için bu koşuda GPU süresi alınmadı.
