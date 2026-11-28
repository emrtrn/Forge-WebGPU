# PG8 · World Builder çayır ve zemin örtüsü uygulama planı

**28 Kasım 2026 · Taslak · Uygulama başlamadı.**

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

- [ ] Vadinin çalışma kopyasında tohum, örtü, kamera, ışık, pozlama, rüzgâr, çözünürlük ve kalite profilini kaydet. Yürüyüş yüksekliğinde bir poz, kümelerin okunacağı orta mesafe pozu ve vadi genelini gösteren bir poz seç.
- [ ] **A — Mevcut çayır.** Üç pozu çek. Deneme alanındaki demet sayısını ve her pozda çizime alınan örnekleri kaydet.
- [ ] **B — Kısa ot adaları.** Aynı alanda toplam demet sayısını koruyarak kısa otu sık merkezli, seyrek kenarlı adalara dağıt. Aynı üç pozu çek.
- [ ] **C — Adalar ve zemin.** B'nin demetlerini aynı konumda tut. Ada içlerine koyu yeşil, aralarına yer yer soluk kuru ot ve açık toprak tonu ekle. Aynı pozları tekrar çek.

**Çıktı ve karar.** Üç poz × üç düzeni yan yana gösteren bir karşılaştırma hazırla. A–B farkı kısa ot ile ada yerleşiminin birlikte etkisini, B–C farkı yalnız zemin katkısını gösterir. Yürüyüş yüksekliğinde sürekli bir taban örtüsü ve aralarda seçilebilir toprak görülen düzeni sonraki adımın temeli olarak seç.

### PG8.2 · Yonca, sarı kır çiçeği ve başak üretimi

- [ ] İlk iki modeli yonca ve sarı kır çiçeği olarak üret. Yoncada toprağa yakın üç yapraklı yüzey, çiçekte ince sap üzerinde küçük sarı çiçek başı hedefle. Kuru yamaç karışımına daha sonra eğik saplı, saman renkli başak ekle.
- [ ] Boy, yön ve biçim çeşitliliğini tohumlu tariflerle üret. Mevcut şerit geometrisini sap ve ot için kullan. Yonca yaprağı, çiçek başı ve başak için gereken geometriyle genişlet. Türleri Procedural Vegetation editöründe tohum ve LOD görünümleriyle karşılaştır. [Mevcut ot üreticisi](../../src/engine/procgen/grass.ts)

**Çıktı ve kabul.** Tarifler ile üretilen modeller aynı dünya ölçeğinde bir deneme parselinde gösterilir. Yürüyüş yüksekliğinde yonca çimden yaprak biçimiyle ayrılır. Orta mesafede sarı çiçekler küçük renk kümeleri, başaklar daha uzun ve açık renkli bir silüet oluşturur.

### PG8.3 · Karışımı World Builder üretimine bağlama

- [ ] İlk üretim hedefi olarak Meadow örtüsünün açık çayır katmanını kullan. PG8.1'de seçilen ada dağılımını dünya tohumu ve arazi konumundan türet. Yonca kısa ot adalarının bir bölümünü paylaşsın. Sarı çiçekler bunların bir alt kümesinde yoğunlaşsın. Kuru cepler başaklara ayrılsın.
- [ ] Çayır materyalinin ton dağılımını aynı ada alanından üret. Mevcut boya ağırlıklarını ve eğim bilgisini kullanarak orman, kaya ve kıyıya geçişi yumuşat. Yol, yapı tabanı ve su yatağında çayır oluşmasını önle. [World Builder örtü ve yerleşim kuralları](../../src/engine/worldbuilder/groundCover.ts)
- [ ] Editörde World Builder ile bir dünya üret. Aynı brief ve tohumdan yeniden kurduğunda türlerin, kümelerin ve zemin deseninin aynı yerlere geldiğini doğrula. İkinci bir tohumda farklı bir dağılımın aynı bölge kurallarına uyduğunu kontrol et.

**Çıktı ve kabul.** Normal World Builder üretiminden açılan vadide çayır karışımı hazır gelir. Hücre sınırlarında adalar kesilmez. Kamera uzaklaşırken ot modelleri seyrelir ve kümelerin yerini zemindeki ton farkı göstermeye devam eder.

### PG8.4 · Görsel kabul ve WebGPU maliyeti

- [ ] PG8.1'in kamera ve ışığını kullanarak başlangıç dünyasını ve bütünleşik adayı üç mesafede karşılaştır. Aynı kısa yürüyüşte çizim mesafesi geçişini de kaydet.
- [ ] Aynı cihaz, çözünürlük ve kalite profilinde gerçek WebGPU ile ısınma sonrası GPU kare süresini (p50/p95), çizime alınan örnekleri, batch ve draw sayılarını önce/sonra raporla. En belirgin maliyet artışını hangi türün, LOD'un veya mesafe ayarının getirdiğini fark görülen pozda incele.
- [ ] Yakında yaprak ve sapların okunmasını, orta planda kümelerin ayrılmasını, uzakta çayır deseninin sürmesini ve yürürken belirgin geçiş çizgisi oluşmamasını kullanıcıyla görüntüler üzerinden değerlendir.

**Kapanış.** Seçilen çayır karışımını, karşılaştırma görüntülerini, ölçülen maliyeti ve kullanıcı görsel kabulünü kaydet. Sonraki bölge bu sonuçla seçilir. Orman kenarı için ilk aday mevcut eğrelti ve döküntü kurallarıdır. Kıyı için ilk aday suya uzaklığa göre kümelenen sazlardır.

**İlk iş:** PG8.1 için vadinin çalışma kopyasında mevcut çayırın üç referans pozunu ve kullanılan dünya ayarlarını kaydetmek.
