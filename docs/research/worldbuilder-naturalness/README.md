# World Builder’da doğal arazi ve sahil

> **29 Aralık 2026.** World Builder'ın Coast arazisi kaldırıldı (kullanıcı kararı). Bu kayıt tarihseldir: Coast sahneleri ve onları kuran betikler (`tests/smoke/tge/naturalCoast*`, `naturalBeach*`, `naturalIslandCape.mjs`, `coast.mjs`) yalnız `696d04f9` commit'inde çalışır. Island ve tepe sahneleri geçerlidir.

12 Aralık 2026 · Görsel inceleme ve üretim deneyi · `main@640d8830`

**Aşama 1** · [Güncel başlangıç kaydı ve ölçümler](BASELINE.md) · [Dört görünüm ve iki yürüyüşü aç](../../../.forge-cache/tge/natural-UdsqgC/index.html)

**13 Aralık 2026** · [Aşama 2 yamacı](HILLS_91_SLOPE.md) görsel onay aldı. Kullanıcı [Aşama 3 kaya, boya ve örtü adayını](HILLS_91_COVER.md) kabul etti. [Aşama 4 yakın zemin deneyi](HILLS_91_SURFACE.md) için E görsel onay aldı. Yakın ayrıntı ve performans eksikleri sürüyor. Yeni dünyalar tüm arazi türlerinde doğal yamaçları, örtü geçişlerini ve uygun zemin katmanlarında E materyallerini kullanır. Hills 91 araştırma örneğidir.

**Aşama 5 · [Kumlu Coast ve Island burnu](COAST_1203.md)** · [Yerel karşılaştırma](../../../.forge-cache/tge/littoral-6qMoyu/index.html). Kullanıcı yönlendirmesiyle Coast kayasız kumsala, Island’ın korunaklı koyu kayalık burun hedefine ayrıldı. Aşağıdaki ilk araştırma ve sayılar değişiklik öncesini anlatır. Kıyıdaki E kodu bağımsız bir geometri adayıdır. Kullanıcı Coast E ve Island L’yi onayladı. Değişken kumsal ve kumul kesiti Coast ve tüm ada biçimlerinde uygulanır. Korunaklı koyun kayalık burnu korunur.

**[5.1 kum ve birikimler, 5.2 kumul örtüsü](BEACH_1203.md)** · [Yerel panel](../../../.forge-cache/tge/beach-XNt4PD/index.html). Kullanıcı 5.1 Orta ve 5.2 Tam birleşimini onayladı. Yeni Coast ve Island dünyaları bu ayrıntıları jeoloji yoğunluğundan bağımsız üretir. Eski karşılaştırmaları incelemek için geçici kopyaların hazır level’larını açın.

[11 görsel karşılaştırmayı aç](index.html) · [Kıyı kesitlerini büyüt](kiyi-kesitleri.svg) · [TGE araştırması](../../planned/ForgeWebGPU_Terrain_Geological_Enrichment_Research.md) · [TGE kapanış kaydı](../../planned/FORGE_WEBGPU_REBUILD_PLAN.md#faz-tge--world-builder-jeolojisi-ve-ortak-arazi-yüzeyi)

**İlk yatırım, oyuncunun önündeki 10–150 metrede kaya, toprak ve bitki örtüsünü aynı yamaç biçimine bağlamak olmalı.** `example-1.jpg` içindeki sırtı izleyince büyük kayanın nerede toprağa girdiği, ince taşların nerede kaldığı, otların nerede sıklaştığı görülüyor. `example-2.jpg` içinde aynı ilişki bir açıklığı arka plandaki ormana bağlıyor. World Builder bugün bu öğelerin çoğunu üretebiliyor. Aralarındaki ilişki geniş alanlarda zayıflıyor.

**Sahilde ilk yatırım, kıyı boyunca değişen kesitler olmalı.** Koyun iki burnu, aradaki plaj ve su altındaki devamı tek şekil olarak ele alınmalı. Coast 1203’te koy ve açık plajın orta kesitleri neredeyse çakışıyor. Falez üstündeki çok küçük yükseklik farkı da tekrarlanan kaya parçalarını iyice belirginleştiriyor.

Bu sayfadaki etki sırası 12 Aralık tarihli araştırma tahminidir. Sonraki çekimler ve ölçümler yukarıdaki aşama kayıtlarında yer alır.

## Beklenen görsel etkiye göre sıralama

Sıralamada ilk iki ölçüt, değişikliğin kaç farklı sahnede görüleceği ve referansla aradaki hangi belirgin farkı kapatacağı. İş büyüklüğü ayrı değerlendirildi. Yalnız sahil çalışılacaksa 3 → 4 → 2 → 5 sırası daha uygun.

| Sıra | Çalışma | Beklenen kazanç | İş büyüklüğü | İlk görsel karar |
|---|---|---|---|---|
| 1 | Kayalık çayır, çalılık ve orman açıklığını birlikte üret | Çok yüksek, iç arazi ve kıyı arkası | Büyük | Aynı sırt, bitkiler kapalıyken de açıkken de okunuyor mu? |
| 2 | Yakın zeminde sabit fiziksel doku ölçeği ve yüzey ayrıntısı | Çok yüksek, özellikle yaya kamerası ve büyük haritalar | Küçük deney, orta teslim | Çayırın tane boyu 1 ve 4 km dünyada aynı mı? |
| 3 | Koy, falez, çakıl plajı ve kumula farklı kara–deniz kesitleri ver | Sahilde en yüksek | Büyük | Tek renk zeminde koy ve açık plaj ayrılıyor mu? |
| 4 | Kaya duvarlarını, basamakları ve dağınık taşları ana kayaya bağla | Yüksek, kayalık kıyı ve dik yamaçlar | Büyük | Duvar dizisi, kesilmiş kutu kenarı ve düzenli koyu benekler kayboluyor mu? |
| 5 | Ot, çalı, kırıntı ve kıyı birikintilerini topluluklar halinde yerleştir | Yüksek, ilk 30 m | Orta | Yakın ayrıntı uzaklaştıkça aynı renk ve kütle içinde eriyor mu? |
| 6 | Vadi kolları, yan sırtlar ve birikim etekleriyle uzak silüeti geliştir | Yüksek, geniş manzara ve uçuş | Büyük | Ana vadi ile yan kollar birbirinden ayırt ediliyor mu? |
| 7 | Işık, gölge, uzak renk ve atmosferi birlikte ayarla | Tamamlayıcı, tüm ölçekler | Küçük deney | Öğlen ve yanal ışıkta aynı biçimler okunuyor mu? |

### 1 · Bir yamaçtan birkaç doğal ortam çıkar

- **Mevcut durum.** [Jeoloji boyası](../../../src/engine/worldbuilder/geologySurface.ts) granitte 80 m hücrelerde elips adayları seçiyor. [Yapısal kayalar](../../../src/engine/worldbuilder/geologyFormations.ts) seki, yarıntı omzu ve yerel eğime göre ayrıca yerleştiriliyor. Sonradan kayanın altında boya da var. [Orman ağırlığı](../../../src/engine/worldbuilder/groundCover.ts) ise ağırlıkla yerleşim ve açıklıklara uzaklık, profil payı ve gürültüyle oluşuyor. Çayır adaları ve orman kümeleri zaten var. Bir sırtın üç karar üzerindeki etkisi sınırlı.
- **İlk deneme.** Mevcut eğim, süzülmüş yükseklik, drenaj, seki, aşınma ve koruma bilgisinden her yamaç için dört sürekli ağırlık türet. Açık ana kaya, ince topraklı kuru omuz, birikim alanı ve korunaklı çukur. Bunlar görsel üretim için yaklaşık değerler. Fiziksel nem ölçümü sayılmaz. Bir yerde hepsini aynı anda en yüksek değere çıkarma.
- **Geometri.** 2 m örnek aralığında ilk deneme için 12–60 m genişliğinde asimetrik omuzlar, sığ çanaklar ve sırt uzantıları kullan. Yarıntı ağzına doğru açılan birikim eteğini koruma maskesiyle sınırla. Bazı yüzeyler sakin kalsın. Kayanın dışarı çıktığı yerde arazi yükselsin, iki yanda toprağın altına dönsün. Aynı yamacı düz gri materyalle de göster.
- **Örtü.** Kuru omuzda kısa ot ve kırık kaya, eteğinde gevşek taş ve toprak, çukurda daha sık ot, korunaklı kenarda çalı ve genç ağaç dene. Ağırlıkları ortak kullan, her tür için sınırı ve kümelenmeyi biraz değiştir. Kayada bitki dışlamayı koru. Kenar cebini gerçek kaya ayak izinin dışına yerleştir. Her sınırın çevresinde yeşil bir halka oluşmasını önle.
- **İlk eleme.** Yalnız profil karışımı ile biçime bağlı karışımı aynı orman zemini payında, benzer bitki sayısıyla karşılaştır. Böylece iyileşmenin yalnız miktardan gelip gelmediği anlaşılır. İlk sahnede ek ağaç türü gerekmiyor. [Ekosistem üretimi çalışması](https://perso.liris.cnrs.fr/apeytavi/website/publication/hal-03007259/) üst ve alt bitki örtüsünü ilişkilendirmek için yöntem kaynağıdır. Forge denemesinde kurallı ağırlıklar yeterli.

### 2 · Önce doku ölçeğini düzelt, ardından malzemeyi ayrıştır

[Katman ölçeği](../../../src/render/resources/terrains.ts) açık metre değeri yokken harita eni boyunca tekrar sayısını 128’de sınırlıyor. [Harita boyutları](../../../src/engine/worldbuilder/randomWorld.ts) ve [starter materyalleri](../../../content/packs/starter/starter-content/Materials) ile hesaplanan **yakın plandaki ana doku tekrarı** aşağıda. Uzakta ikinci döndürülmüş örnek de var.

| Materyal | 1.024 m dünya | 2.048 m | 4.096 m | Normal / pürüzlülük dokusu |
|---|---:|---:|---:|---|
| lt-meadow | 10 m | 20 m | 40 m | yok / yok |
| lt-earth | 6,96 m | 13,91 m | 27,83 m | yok / yok |
| lt-rock | 13,33 m | 26,67 m | 53,33 m | yok / yok |
| M_SeabedSand | 3 m | 3 m | 3 m | var / yok |
| M_ForestFloor, Forest profili | 1,6 m | 1,6 m | 1,6 m | var / yok |

Meadow ve Meadow Islands aynı ana materyali kullanıyor. Öbekler çizim mesafesinden çıkınca bu iki boyanın farkı tek başına kalıcı bir çayır deseni sağlamıyor. Ayrıca yatay koordinatla örneklenen zemin dik şevlerde uzayabiliyor. [Mevcut bileşim](../../../src/render/materials/terrainComposite.ts) normal, pürüzlülük, ayrıntı ve kenar geçişlerini zaten destekliyor.

1. Deney kopyasında mevcut 1 km görünümünü sabitle. Formül `tekrar mesafesi = terrainMetersPerRepeat / uvTiling`. Üç lt materyalinde 8 m taban ve mevcut UV çarpanlarıyla 1 km ölçeğini 4 km’ye taşı. Bu yalnızca ölçek kontrolü.
2. Aynı kamera ve ışıkta ikinci aday olarak çayır ve toprakta 2–4 m, ana kayada 4–8 m **etkin** tekrar dene. Gerçek doku içeriğine göre ayarla. Normal ve pürüzlülüğü ayrı adımda ekle. Pürüzlülük, ot kökü gölgesi ve küçük taş boyutu yakından okunsun. Uzakta tekrar belirirse geniş renk değişimini 1. sıradaki örtüden al.
3. Ortak starter materyalini doğrudan değiştirmenin eski sahneleri de etkileyeceğini hesaba kat. İlk deneme ayrı materyal kopyasında kalsın. Kıyı kumunun ölçeği zaten sabit. Kumda ilk eksik biçim ve bant çeşitliliği.

### 3 · Sahili altı görsel hedefle değerlendir

![Coast 1203 kesitleri](kiyi-kesitleri.svg)

Coast üretimi (`geologyCoast.ts`) kıyıyı segmentlere ayırıyor. [Örnekleyici](../../../src/engine/terrain/coastSampler.ts) iki ana dalgalanma ve koy kaydırması kullanıyor. Falez ve platform özel yükseklik profili alırken koyun içi ve plaj [aynı temel eğriye](../../../src/engine/worldbuilder/island.ts) dönüyor. Standart Coast’ta `beachWidth = 62,5` ve kayalık etkisi yokken kum geçişi 45–80 m. Kıyı kayaları (`geologyCoastFormations.ts`) teğeti izliyor. Plaj atlanıyor, koyda iki uç deneniyor. TGE.6 yolu Coast’a özgü. Island’ın kendi kıyı biçimleri ayrı doğrulanmalı.

| Ocean klasöründeki hedef | Üretimin ilk değiştireceği şey | Ayırt edici kontrol |
|---|---|---|
| Akdeniz tipi kayalık kıyı | Farklı boy ve yönlerde iki burun, içeride daralan kum cebi, açık renk taban ile suya inen koyu kaya dilleri | Yukarıdan koyun korunaklı içi, yandan üst üste gelen burunlar. Turkuaz görünüm ayrıca ışık ve suya bağlı. |
| Cliff Coast | Tepesi alçalıp yükselen tek kütle, içeri giren yarıklar, tabanda girinti ve kopmuş blok | Denizden bakınca düz üst çizgi ve dikdörtgen duvar ritmi kırılmış olmalı. |
| Rocky Shore | Karadan denize uzanan kırık sırt, aralarda oyuk, ayakta bloktan çakıla geçiş | Yaya açısında sık ve boş cepler, denizle bağlantılı aralıklar. |
| Pebble Beach | Daha eğimli ön yüz, geride kıvrılan birikim sırtı, suya yakın koyu çakıl kuşağı | Çakıl yakın planda hacimli, orta mesafede kesintisiz bir şerit. |
| Doğal kumlu sahil | Alçak kumul sırtı, rüzgâr yönlü oluk, geride korunaklı ot adası ve seyrek sürüklenmiş odun | Kum sahilden yükselirken küçük tepelerin yan ışıkta gölge üretmesi. |
| Sandy Beach | Uzun ve sakin kıyı, ince ıslak şerit, geniş kuru yüzey, kesintili otlu arka eşik | Ön plandaki boşluk korunmalı. Tüm sahiller girintili ve kayalık olmamalı. |

**İlk kıyı deneyi** aynı Coast 1203’te koy, komşu falez ve açık plajı birlikte ele alır. Mevcut segmentler boyunca açıklık, kıvrım ve tek bir kaya doğrultusundan değişken yükseklik, genişlik, ön eğim ve sığ taban üret. Dar koyun merkezine daha kısa kum, dışarı bakan burna su altına süren kaya çıkıntıları ver. Denize doğru da kesiti sürdür. Korunmuş burun arkası ile açık cephede aynı çakıl dağılımını kullanma. İlk denemede Ocean materyali, köpük ve dalga aynı kalsın. Sığ taban görünürlüğü ile kayanın çevresindeki köpük uyumunu ayrıca gözle. Şu anki suyun her kaya modeline tepki verdiğini varsayma.

Kıyı çizgisi, ağızlar, sığ su, boya, yerleşim mesafesi ve çarpışma aynı son şekli okumalı. Önce karadan denize tek değerli kesit kullan. Yanlara kıvrılıp kendi üstüne dönen burun gerekirse ayrı kıyı temsili kararı gerekir. [NPS kıyı biçimleri](https://www.nps.gov/subjects/geology/coastal-landforms.htm), [kayalık kıyılar](https://www.nps.gov/articles/rocky-coast-landforms.htm) ve [plaj kesitleri](https://home.nps.gov/articles/beach-profile-changes.htm) fiziksel referans sağlar. Ölçüler Forge’a özgü deney seçimleridir.

### 4 · Tekrarlanan modüllerden ana kaya kütlesine geç

[Granit v5](../../../content/packs/worldbuilder/profiles/granite-v5.geology.json) için tipik falez modülü 8 × 5 × 9 m, adım 7,2 m. Planlayıcı boşluk bırakıyor ve uç modelleri var. Buna rağmen sahil çekiminde üst sınır ve ek yerlerinin ritmi baskın. [Dünya üretiminde](../../../src/engine/worldbuilder/build/worldBuild.ts) iç kesimde modül başına 0–2 küçük döküntü deneniyor. Kıyı modülleri bu adımdan geçmiyor.

- Önce tek renk silüette girinti, çıkıntı, zemine kaybolan uçlar ve ortak kırık yönü kur. Kayanın ana yüksekliğini arazi taşısın. Paylaşılan modeller sadece dik yüzü ve kırılan kenarı tamamlasın. Modelleri rastgele döndürmek ortak tabaka yönünü bozabilir.
- Boya adaylarını aynı kütlenin kırık hattına ve eğriliğe bağla. Çıplak kaya boyası tek başına da geçerli olabilir. Her ovali zorla bir modele dönüştürme. Kayanın çevresinde eşit genişlikte kontur bırakma.
- Mevcut [PG11](../../planned/PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#pg11) taş biçimi ve mineral dokusunu sağlar. World Builder ortak yön, gömülme, gruplama ve yerleşimi yönetir. Testte yalnız biçim, yalnız malzeme ve ikisi birlikte karşılaştırılsın.

### 5 · Zemine yakın ayrıntıları kümeler halinde dağıt

[PG8](../../planned/PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md) ot adalarını ve mevcut çalı, taş, çakıl, döküntü tariflerini kullan. Açık çayırda kısa taban örtüsü, adacıklarda uzun başak ve çiçek, çalı altında kuru örtü, kaya ayağında kırıntı dene. Kıyıda küçük çakılları tek tek aktör yapma. Yakında toplu geometri, orta mesafede normal ve renk, uzakta aynı bant yeterli. Kök ve gölge ayrıntısı duvarı ya da çıplak zemini gizlemek için kullanılmasın. Yakın modeller kaybolduğunda ortada yeşil boşluk kalıyorsa örtü ile boya henüz uyuşmuyor.

### 6 · Ana vadiyi yan kollarla şekillendir

[Makro kabartma](../../../src/engine/worldbuilder/macroRelief.ts), [drenaj ağı](../../../src/engine/worldbuilder/geologyDrainage.ts), [seki ve yarıntılar](../../../src/engine/worldbuilder/geologyLandforms.ts) mevcut. Vadi tabanında dağ etkisinin dönüş mesafesi [dünya eninin %22’si](../../../src/engine/worldbuilder/randomWorld.ts). 4.096 m dünyada yaklaşık 901 m. Yol ve yerleşim koruması da var. Bu değer, o genişlikte her noktanın düz olduğunu göstermez. Koruma alanını görselleştirip düzlüğün nerede gereğinden uzun sürdüğünü kontrol et.

Önce seçili bir yan kolu su toplama alanından çıkışına kadar izle. İki yana farklı uzunlukta sırt, içe doğru büyüyen yarıntı ve çıkışa doğru incelen birikim ekle. Ana yol ve akışa dokunma. Kapalı bölgede yol kotu sabit kalırken dışarıdaki yamaçların katılımını artır. [Hidrolojiye dayalı arazi üretimi](https://cs.purdue.edu/homes/bbenes/papers/Genevaux13ToG.pdf) bu yön için kaynak. TGE.4’te denenen hidrolik çözüm yer yer 10–13 m oyduğu için ilk deneyde mevcut bölgesel termal aşınmayı koru.

### 7 · Işık ve atmosferle derinliği kontrol et

Aynı kadrajda nötr öğle, yanal güneş ve ters ışık kullan. Önce gölge almayan açık yüzeydeki malzeme ayrımını, sonra kaya diplerinde temas gölgesini ve uzakta sırtların ton ayrımını kontrol et. Pozlama ve gökyüzünü her adayda aynı tut. Gün batımına özgü güzel bir kareyi genel kabul sayma. Gölgede ezilen kayayı düzeltirken kumsalın parlaklığını kaybetme.

## Deney ve kanıtlar

**Görseller.** `Referans Görseller/terrain` altındaki 164 JPG ile `Arazi Çeşitliliği/Not.txt` ve `ocean` altındaki altı JPG incelendi. Tüm set küçük görsel sayfalarında, ana hedefler ve seçili kayıtlar daha büyük boyutta değerlendirildi. Karşılaştırma panosunda 11 eşleştirme var. Altı sahil hedefi üç farklı mevcut açıyla karşılaştırılıyor. Henüz olmayan sahil türlerinde en yakın mevcut görünüm kullanıldı. Yerel pano masaüstündeki klasör düzenine ve TGE çekimlerine bağlıdır. Fotoğraflar repoya kopyalanmadı.

**Üretim.** Node 24.19.0 ile 17 bellek içi üretim. [Pencere seçimleri](../../../src/engine/worldbuilder/randomWorldChoices.ts) → `randomWorldRequest` → `randomWorldBrief` → `normalizeWorldBrief` → paket profilleri → `buildWorldFromBrief`. 1 km seçimi, 1.024 × 1.024 m, 2 m örnek aralığı. Yerleşim yok, yol seçimi `between`, göl ve nehir yok, yükseklik ve diğer yoğunluklar Medium. Model dosyaları çözülmedi. Sayılanlar son zemine oturtulmuş yapısal modül ayak izleri. Ağaç, ot, dağınık dekor taşı ve çizilen model sayısı ölçülmedi.

**Hills / Meadow · Rugged / Granite v5.** Profil satırında `geologyDensity` gönderilmedi. En yüksek ayarda açıkça 1 gönderildi. Bu ayrım önemli. [Üretici](../../../src/engine/worldbuilder/geologyLandforms.ts) açık değer verilince seki ve yarıntı sıklığını ayrıca ölçekliyor.

| Tohum | Yoğunluk | ≥25 cm | ≥1 m | Modül | 25 m yakınlık | Boya adayı → 20 m yakın |
|---|---|---:|---:|---:|---:|---:|
| 1 | Profil | %9,08 | %4,38 | 130 | %10,24 | 119 → 11 |
| 91 | Profil | %6,22 | %2,57 | 103 | %9,16 | 122 → 9 |
| 1203 | Profil | %5,99 | %2,60 | 136 | %10,38 | 123 → 10 |
| 1 | 1 | %11,69 | %5,78 | 164 | %13,02 | 144 → 14 |
| 91 | 1 | %11,99 | %5,22 | 195 | %15,71 | 144 → 20 |
| 1203 | 1 | %10,99 | %5,10 | 215 | %15,89 | 144 → 17 |

- Yükseklik farkı, son tile yüksekliği ile aynı girdinin `createBriefTerrain(brief).height` temel yüzeyi arasındaki mutlak fark. Her tile’da son satır ve sütun atlandı, dünya başına 262.144 örnek. Model yüksekliği dahil değil. Eşikler inceleme için seçildi, doğal arazi standartları sayılmaz.
- 25 m yakınlık, 8 m aralıklı noktaların herhangi bir yapısal modül merkezine yatayda 25 m içinde kalma oranı. Görüş, yürüyüş olasılığı veya modelin kapladığı alanı ölçmüyor. Son sütun aday merkeziyle en yakın modül merkezi arasındaki 20 m eşiğini kullanıyor. Profilde 364 adaydan 30’u bu uzaklıkta. Bu sonuç tek başına yerleşim hatası kanıtlamaz. Bağımsız elipslerin ne kadar sık göründüğünü sorgulamak için bir ipucu.
- Üç tohum ortalamasında modül sayısı 123’ten 191’e çıkıyor. 25 cm değişim alanı %7,10’dan %11,56’ya, 25 m yakınlık %9,93’ten %14,87’ye geliyor. Geniş sakin alanlar değerli. İlk karşılaştırmada aynı sayıda modülü daha anlamlı gruplara ayırmak daha ayırt edici bir deney.

**Örtü deneyi.** Aynı üç Hills tohumunda `forest` boyası en az 128/255 olan noktaların payı. Orman tabanı boyası, ağaçların tepeden örtme oranından farklıdır. Yerleşim, su ve açıklık eklendiğinde değerler değişir.

| Ground Cover / Forest | 1 | 91 | 1203 | Ortalama |
|---|---:|---:|---:|---:|
| Meadow / Medium | %4,40 | %3,59 | %6,08 | %4,69 |
| Meadow / High | %32,30 | %33,29 | %33,50 | %33,03 |
| Forest / Low | %37,78 | %37,56 | %40,16 | %38,50 |
| Forest / Medium | %97,63 | %97,81 | %97,72 | %97,72 |

[Forest](../../../content/packs/worldbuilder/covers/forest.cover.json) payı 1, [Meadow](../../../content/packs/worldbuilder/covers/meadow.cover.json) payı 0,3. Pay 1 olduğunda parçalı dağılımı seçen koşul devreden çıkıyor. Ara bir görünüm için bugün denenebilecek ilk seçenek `Hills / Meadow / Forest High / Rugged / Granite`, ikinci seçenek `Hills / Forest / Forest Low / Rugged / Granite`. Başlangıçta veya kayıtlı tercih yokken [Terrain Character](../../../src/editor/worldBuilder/worldBuilder.ts) Neutral / Legacy. Bu seçim jeoloji talebi göndermiyor. Kullanıcının hangi seçimi kullandığı bilinmiyor. Yukarıdaki deneylerin tümünde jeoloji açık.

**İki kontrol.** Valley / Meadow 37687, Terraced kumtaşında 146 modül ve %21,00 değişim (≥25 cm). Coast / Meadow 1203, Rugged granitte 195 modül ve son kıyı mesafesi ≥0 olan 198.001 noktada %32,76 değişim. Kıyı çizgisi de taşındığından Hills ile doğrudan kıyaslanamaz. Farklı sahneler tek bir başarı yüzdesine indirgenmemeli.

**Kıyı kesiti.** `.forge-cache/tge/coast-ylwdqC` içindeki CoastRugged-covered, tohum 1203. 64 tile `decodeTerrainTile` ile okundu. Segmentler −510…510 m sınırına kırpıldı, iki uçtan 20’şer metre ayrıldı. Kalan alanda kıyı boyunca 2 m adımla `createCoastSampler.shore(s,d)` konumları alındı. Mesafe üreticinin içeri yönelen ekseninde, eğriye en kısa mesafe olmayabilir. Yükseklik ve boya dört komşudan doğrusal harmanlandı.

- Dört falez kesiminde 250 örnek, kıyıdan 30 m içeride 12,35–12,38 m. Fark yaklaşık 3 cm. Bu, belirli bir hattın zemin ölçüsü. Mesh tepesini veya bütün falezleri temsil etmiyor.
- Açık plajda 27, koyda 56 örnekte aynı mesafede 1,25 m yükseklik. %50 ve üstü kum boyasının son görüldüğü konum her ikisinde de 62–62,5 m. Tarama adımı 0,5 m. Çizimde her tipin ilk kesiminin orta noktası, denize doğru 30 m ve karaya doğru 90 m gösterildi.
- Çekimler önceki TGE.3, TGE.5, TGE.6 ve TGE.7 kayıtlarından. Güncel çalışma ağacında bitki ve kaya materyali işleri sürüyor. Bu görseller o değişikliklerin nihai halini doğrulamıyor.

## İlk uygulama deneyi ve karar ölçütleri

**Önerilen ilk sahne** Hills / Meadow, 1 km, tohum 91, Rugged / Granite, Forest High. Bu tohumda profilde %6,22 alan değişiyor ve 103 yapısal modül var. Hedef, mevcut parça sayısıyla `example-1` yamacından `example-2` açıklığına uzanan yaklaşık 150 m’lik bir yürüyüş. Kıyı karşılığı Coast 1203’te bitişik ilk falez, platform ve koy. Yeni uygulama çalışmasında:

1. Önce mevcut dünyayı kaydet. Aynı kamerada yalnız malzeme ölçeği, yalnız yamaç ve dağılım, ikisi birlikte olmak üzere dört görüntü al. Orman payını ve parça sayısını adaylar arasında mümkün olduğunca sabit tut. Ot ve taş artışını bu deneye karıştırma.
2. Yaya göz hizası yaklaşık 1,65 m, orta görünüm 20–60 m ve yukarıdan 150–300 m. Her birinde tek renk, boyalı çıplak arazi, yapısal kayalı ve tam örtülü görünümü incele. Kamera, FOV, saat, hava ve pozlama sabit. Ana rotanın yanında sıradan üç bakış da seç. Görsel kararı tohum 1 ve 1203’te elle düzeltmeden tekrarla.
3. Yamaçta sırt ve çanak, kıyıda burun ve plaj tek renk aşamasında ayrışmıyorsa şekle geri dön. Çıplak görünüm iyi ama örtüyle kayboluyorsa bitki uygunluğunu ve uzak boya eşleşmesini düzelt. Işık ayarını en sona bırak.
4. Aynı brief ve sürümde tekrarlanabilirlik, tile sınırı, yol ve taban koruması, nehir ağzı, göl kıyısı, karakter geçişi, kaya çarpışması, önizleme, kaydetme ve yeniden açmayı kontrol et. Son karar başlıklı gerçek WebGPU’da yürüyüşle verilmeli.

**Entegrasyon sınırı.** Mevcut çok parçalı World Terrain ve 2 m aralık korunur. [Üretim sırası](../../../src/engine/worldbuilder/build/worldBuild.ts) içinde kaba yamaç verisi şekillendirme öncesinde, son uygunluk ise yol ve taban işlemleri ile kayaların yeniden oturtulmasından sonra güncellenir. İlk prototipte alanlar geçici olsun. Önizleme ile üretim aynı konum ve tohumları kullansın. 4 m jeoloji analiz kaydı üretim anını temsil eder, canlı oyun yüzeyine dönüştürülmesin. Eski brief ve v1–v5 çıktıları korunsun. Yeni davranışın sürümü ve kalıcı profil biçimi deney sonrası karardır. Yeni dünya için görünür bir hazır ayar düşünülebilir.

**Maliyet.** TGE.7’deki 4 km örtülü dünyada 1080p High kare p95 30,7 ms, ortalama GPU 7,93 ms ve üretim 21 dakika. Bunlar önceki ölçümler. Önce 1 km’de aynı rota ve donanımda CPU, GPU, kare p95, draw, bellek, collider ve üretim farkına bak. Birim alan başına dağıtılan nesneleri topluca artırma. TGE.7’de elenen VT veya ana gölgeleme önbelleğini açmak için yeni kanıt yok. Dokuzuncu boya katmanı, tüm dünyada daha sık örnekleme, yeni su shader’ı ve yeni jeoloji aileleri ilk deneye girmiyor. [Göl](../../planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md), [nehir](../../planned/ForgeWebGPU_Procedural_River_Ecosystem.md), [okyanus ekosistemi](../../planned/ForgeWebGPU_Procedural_Ocean_Ecosystem.md) ve [sahil dalgası](../../planned/OCEAN_SHORE_SURF_PLAN.md) kendi sorumluluklarını koruyor.
