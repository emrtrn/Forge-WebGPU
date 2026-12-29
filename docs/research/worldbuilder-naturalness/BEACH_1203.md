# Kumdan kumula · Coast E ve Island L

> **29 Aralık 2026.** World Builder'ın Coast arazisi kaldırıldı (kullanıcı kararı). Bu kayıt tarihseldir: Coast sahneleri ve onları kuran betikler (`tests/smoke/tge/naturalCoast*`, `naturalBeach*`, `naturalIslandCape.mjs`, `coast.mjs`) yalnız `696d04f9` commit'inde çalışır. Island ve tepe sahneleri geçerlidir.

13 Aralık 2026 · [Yerel karşılaştırma](../../../.forge-cache/tge/beach-XNt4PD/index.html) · [Aşama 5](COAST_1203.md) · [Ana plan](../../planned/FORGE_WEBGPU_REBUILD_PLAN.md#tge-sonrası-doğal-arazi-ve-sahil)

**Kullanıcı E ve L’nin kıyı biçimlerini ve 5.1 Orta ile 5.2 Tam birleşimini onayladı.** Aşama 6 başlamadı. Yürüyüş performansı, Island’daki duvar ve blok etkisi, ağaç sınırı ve önceki Hills sorunları açık.

## World Builder’da kullanım

**Add Actor → Terrain → World Builder** içinde Coast veya herhangi bir Island biçimini seçin. Kumsal kesiti, kumullar, küçük nesneler ve otlar otomatik üretilir. Sheltered Bay’de kayalık burun korunur. Geology kapalıyken veya yoğunluk sıfırken de kumsal ve zemin işlenir. Ground Vegetation çarpanını sıfıra indirmek kumul otlarını kaldırır. Kabuklar ve diğer küçük nesneler kalır.

[World Builder paketi](../../../content/packs/worldbuilder/natural-beach) 36 GLB, 16 Foliage Type ve üç kum materyali içerir. [Yerleşim](../../../src/engine/worldbuilder/beachHabitat.ts) dünya koordinatlarında nihai arazi üçgenlerini kullanır. [Boya](../../../src/engine/worldbuilder/build/beach.ts) yol ve tatlı su yatağı için gereken kanalları saklı tutar. Sekiz katman içinde boş kanal sayısına göre önce ıslak kum, ardından rüzgâr izleri eklenir. Alan kalmazsa yalnızca kuru kum kullanılır. Eksik katmanlar üretim uyarılarına yazılır.

Yeni üretim `terrainVersion: 3` ile kaydedilir. Eski tarifler kendiliğinden yükseltilmez. Önizleme arazi biçimini gösterir. **Create** sırasında sahil öğeleri ve bitkiler level’ın kendi hücre boyutuyla kaydedilir. Karşılaştırma projelerinin varlık kimlikleri ayrı tutuldu.

[V2 denemesinde](../../../.forge-cache/tge/beach-wb-0gi0TG/starter) Coast 18.558 ve Bay 12.694 öğe üretti. Bu deneyde Aşama 5 arazi biçimi sabitti. [Güncel denemede](../../../.forge-cache/tge/beach-general-t4vKPR/starter) beş ada ailesine de değişken kumsal kesiti uygulandı. 1 km Meadow ve 1203 tohumu ile Sheltered Bay’de 29.319 sahil öğesi üretildi. Aşağıdaki süreler önceki deney adaylarına aittir.

## Panelde nereden başlamalı?

1. **Genel → Uzun plaj** ve **5.2 → Kumul sırtı**. Otun etkisini ayırmak için solda 5.1 Orta, sağda 5.2 Tam’ı seçin. Ön planda ince kuru uçlar, ortada demet araları, arkada yapraklı ağaçlarla sınır aynı karede.
2. **Kuru kum → Kum · 16 cm**, ardından **Islak kum → Kıyı boyunca**. Az öğeli sakin alanı ve su çizgisindeki değişimi karşılaştırın. Göz hizası için “Birikim · göz hizası” ve “Uzun plaj”ı kullanın.
3. **Taş → Kabuk → Birikim**. Tekil modelleri **Nesneler**, otların tek ve altılı sürümlerini **Ot modelleri** altında inceleyin. Ekonomi karşılaştırmasında “Ot demeti”, “Kum geçidi” ve “Üst birikim çizgisi”ni değiştirin.
4. **Koy** altında iç koyu, kayaya yaklaşan kumu ve burun ucunu karşılaştırın. Island’da “Kabuklar” adanın başka bir kumsalıdır. İç koy için “Koyda kabuk” kamerasını kullanın.

## Araştırma ve görsel kararlar

Masaüstündeki altı ocean fotoğrafı, terrain içindeki kum dalgaları ve kumlu toprak, onaylı E’nin sabit kareleri ve [yürüyüşten altı örnek](../../../.forge-cache/tge/beach-XNt4PD/before.jpg) açıldı. Panel fotoğrafları yerel dosyalarından okur. Modeller, yüzeyler ve renk alanları kodla üretildi. Fotoğraf pikselleri, üçüncü taraf model ve dokular kullanılmadı.

- **Sandy Beach** geniş, açık ve sakin orta alanı, ıslak kıyı yüzeyini, seyrek koyu birikimleri ve sarı ot adalarını gösteriyor. Eski E’nin yaya hizasında ufka kadar aynı soğuk gri tane dokusu vardı. İkinci kum adayı tonu ısıtıyor ve parlak kuşağı ayırıyor. Fotoğraftaki olukların kırılması, geçici su filmi, küçük oyuk ve izler kısmen eksik.
- **Doğal kumlu sahil** ön planda ışık geçiren ince uçlar, rüzgârla yatan dış yapraklar ve arkada kesilen sırtlar gösteriyor. Yakın demetin silüeti ile çıplak geçitler yaklaştı. Kök gölgeleri koyu, başaklar benzer, demetler bazı açılarda ayrı ayrı dikilmiş gibi. Gün batımı ışığı, alan derinliği ve sıcak renk düzeni taklit edilmedi.
- **Pebble Beach** yalnız tekil taşların yuvarlaklığı, yassılığı ve mineral renkleri için kullanıldı. Taş örtüsü ve çakıl sırtı kopyalanmadı. Coast’a yeni yapısal kaya, platform veya falez eklenmedi.
- **Akdeniz tipi kayalık kıyı**, **Cliff Coast** ve **Rocky Shore** iç koydaki kum ile burundaki sert sınırı okumak için kullanıldı. L’nin kaya modülleri ve topografyası sabit. İkinci burun, sivri sütun, çatlak, oyuk ve blok üretimi bu çalışmanın dışında.

### 5.1 · Yüzey

[USGS sınıflaması](https://cmgds.marine.usgs.gov/catalog/whcmsc/SB_data_release/DR_P9XEFRYR/DUNEX_GrainSize_metadata.faq.html) kum için 0,0625–2 mm aralığını veriyor. 0,72 m / 1.024 ≈ 0,70 mm kaynak texeli. En ince kum bu çözünürlüğün altında. Renk ve normal varyasyonu toplu izlenim sağlar. Islak kumun kururken yansıtmasının doğrusal değişmediğini gösteren [sahil kumu çalışması](https://pmc.ncbi.nlm.nih.gov/articles/PMC4226492/) koyulaşma için dayanak. Parlaklık ve pürüzlülük değerleri görsel ayardır.

[Metre ölçeği deneyi](HILLS_91_SURFACE.md) yönteminden yararlanıldı. Mevcut M_SeabedSand tanımının kopyası üzerinden üç yeni yerel materyal ve dokuz döşenebilir harita hazırlandı. Renk, teğet uzayı normali ve pürüzlülük haritaları kuru kumda 1.024², ıslakta 512², rüzgâr izinde 1.024². Tekrarlar sırasıyla 0,72 / 1,17 / 3,36 m. Uzakta mip kullanılır. Rüzgâr izinde 24 dönem, yön kayması ve değişken genlik var. İlk aday fazla düzenli bir tarama oluşturdu. İkincide rölyef azaldı, yerel genlik yer yer sıfırlandı, kuru zemin açıldı. Güneşe karşı sığ açıda kalan çizgiler hâlâ görülebilir.

Sekiz kanalın **4 ve 5 indislerinde** tüm örnekler sıfır olduğu doğrulanır. Kullanılmayan nehir yatağı ve asfaltın yerini yalnız kopyada ıslak kum ve rüzgâr izi alır. 7 indisinde kuru kum kalır. Her noktada üç ağırlığın toplamı eski kum ağırlığıdır. Diğer kanallar, fizik, arazi kotları ve global harita korunur. Çayıra karışma E’nin önceki boyasından gelir. Kullanılan kanallar veya yerleşim, su, yol ve işaretli alan varsa deney durur. Control2’de işlem reddedildi. Korunan alanlı karma bir dünyaya yerel uygulama henüz yok.

Sığ taban ve ıslak kesim aynı materyali paylaşır. Sıfır deniz kotu, gerçek arazi yüksekliği, açıklık, koy girintisinin eğriliği ve karaya doğru mesafe üst sınırı belirler. Eğim yükseldikçe aynı kot aralığı daralır. Kuruma bir geçiş ağırlığıdır. Gerçek dalga geçmişi, köpük izi ve hareketli ince su filmi yok. Bunlar için su yüzeyinden zamanla biriken erişim bilgisi ve kuruma hesabı gerekir. Ocean, Lake ve River shader’ları değişmedi.

### 5.1 · Küçük nesneler

[PG1 ve PG11](../../planned/PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#treegen-sahil-nesneleri) aynı çakıl üreticisini kullanıyor. LakePebbles tarifindeki 45 cm yarıçaplı 14 taş ve RoundedPebbleCluster’daki 10 taş yerine aynı üreticide tek taş ve beşli grup denendi. 1,5–6,8 cm nominal çap, yön, yassılık, kısmi gömülme, kuru mineral tonları ve koyu düşük pürüzlü ıslak grup kullanıldı. Grup bir örnek sayılır. Çaplar eksen esnetmesi ve örnek ölçeğiyle değişir.

Yeni kabuklar iki yüzlü kaburgalı tarak, içi yukarı dönük çift kabuklu, büyüyen helisli ay salyangozu ve altılı kırık grubudur. Renk, kaburga, düzensiz kenar ve iç yüzey ayrımı köşe renkleri ve geometriyle kuruldu. Tarak yaklaşık 8 cm, spiral yaklaşık 4 cm genişlikte. Kırıklar bağımsız aktörler oluşturmaz. Açıklık ve birleşim kenarları makro incelemede basit kalıyor. PG11 dal ve yapraklarını kullandım. İlk yaprakların ters sarımı karanlık yüzlere yol açtı. Yerel çıktıda sarımı ve taban kotunu düzelttim. Yeni çatallı odun, kıvrılan kuru yosun ve lif topu farklı silüetlere sahip. Dal uçları, lif örgüsü ve yosun dirsekleri hâlâ kaba.

[NPS kıyı birikimi](https://www.nps.gov/caco/learn/nature/beaches.htm) ve [Posidonia lif topları araştırması](https://pubmed.ncbi.nlm.nih.gov/37108463/) görsel dağılım için kullanıldı. Deniz yönünden içeri doğru sığ su, yıkama bölgesi, ıslak kum, üst birikim, açık kum, ön kumul, arka kumul ve iç sınıra ait sayımlar her projenin generation.json dosyasındaki zones alanında 0–7 sırasındadır. Bunlar yaklaşık bölgelerdir. Kıyı boyunca süreksiz birikim adaları ortak olasılık alanından çıkar. Küçük gruplar yerel eğriye teğet uzar. İkinci denemede ailelere ayırmadan önce dünya koordinatlarında yakınlık denetimi eklendi. 7.549 → 6.711 örnek. Bu kontrol geometrik çakışmaların tamamını dışlamaz.

### 5.2 · Bitki örtüsü

[Hareketli kumul habitatı](https://sac.jncc.gov.uk/habitat/H2120/) öncü demetlerle açık kumun birlikte okunması için kaynak oldu. PG8 şeritleri, bitki köşe ağırlıkları ve göl kıyısı otlarının örnek başına faz yolu kullanıldı. Yeni biçimler genç sürgün, dik demet, kuru geniş demet ve alçak yayılan öncü bitki. Kökten başlayıp dışa eğilen yapraklar, yaşa göre kuruma, farklı başak sayıları ve uç ağırlığı ayrı hesaplanır. Bunlar botanik doğruluğu belgelenmiş tür modelleri değildir. Kum zambağı, çiçekli form ve yeni çalı bu turda eklenmedi.

Her adayın çevresinde 6 m’de dört kotla yerel çıkıntı ölçülür. E’de z = −340 kesitinde kıyıdan 24 m içeride sırt ve 36 m’de çukur var. z = −220 kesitinde tepe yaklaşık 48 m’de. Öncü kümeler, sırt ve çukurdaki farklı yoğunluklar, kıyıya dik boşluklar, kum payı ve eğim bu yüzeyden hesaplanır. L’de en yakın deniz geçişi sekiz ışında aranır, kayalık boya ve dik eğim dışlanır. Eski orman ve çalılık kuralları değiştirilmedi. Otlar bazı boşlukları bağlıyor ama kuma yakın ağaçların konumunu düzeltmiyor.

Tekil modeller için iki turda dörder bitki ve altılı grupları üretildi. İkinci turda daha açık dipler, genişleyen yaprak, daha kalın sap ve erken LOD geçişi denendi. Ot demeti kamerasında tahmini yakın ve orta geometri yükü düştü. Rüzgâr dünya yönünü izler. Kök ağırlığı sıfır, uçta en yüksek, kuru yaprakta daha düşük. LOD’lar aynı tohum dizisinden yaprak seçer, örnek ve yaprak fazı ortaktır. Yeni mesh’ler opak. Ot şeritleri PG8 gibi iki sarımlı tek yüz materyali kullanır. İlave alfa kartı veya ayrı şeffaf geçiş yok.

### Deney kayıtları


Çalışma kökü [beach-XNt4PD](../../../.forge-cache/tge/beach-XNt4PD/). Her proje kendi `starter` klasöründe. Panelde kare başlığı tam boy JPEG'i açar. Kamera listesi iki adayın ortak kayıtlarını gösterir. 14 ana Coast karşılaştırmasında 60’ar eş kamera, Island çiftinde 16’şar kamera var. Coast 91 ve Terraced ayrı arazide dokuzar yerel açı kullanır. Sabit rüzgâr kontrolleri iki açıyla sınırlı. Model kataloglarının kamera grupları ayrıdır. İlk geliştirme turu kısmi kayıtları da panelde bulunur.

| Klasör | Deney | Ek örnek | Hücre | Mesh, tüm LOD’lar | Hazırlık sn |
|---|---|---:|---:|---:|---:|
| E | Onaylı Coast kopyası | 0 | 0 | 0 | — |
| dry2 | Kuru kum ve rüzgâr izi | 0 | 0 | 0 | 1,56 |
| wet2 | Kuru ve ıslak | 0 | 0 | 0 | 0,34 |
| stone2 | Islak ve kuru zeminde taşlar | 2.157 | 13 | 6 | 1,56 |
| shell2 | Taş ve kabuk | 4.415 | 13 | 14 | 2,17 |
| wrack2 | Yeni zeminde yalnız organik döküntü | 2.296 | 11 | 10 | 2,09 |
| objects2 | Eski E zemininde tüm küçük nesneler | 6.711 | 13 | 24 | 2,27 |
| sparse2 / beach / dense2 | 5.1 seyrek / orta / yoğun | 2.881 / 6.711 / 11.610 | 13 | 24 | 1,82 / 2,12 / 3,41 |
| plants2 | Eski E zemininde yalnız kumul örtüsü | 11.847 | 12 | 12 | 1,04 |
| full2 | 5.1 orta ve kumul örtüsü | 18.558 | 14 | 36 | 3,43 |
| eco2 | Daha erken LOD ve eleme, yeni gölgeler kapalı | 11.742 | 14 | 36 | 2,61 |
| still2 / light2 | Yeni otlar sabit / düşük dünya rüzgârı | 18.558 | 14 | 36 | 3,26 / 3,69 |
| other2 | Coast 91 | 16.528 | 14 | 36 | 3,27 |
| terraced2 | CoastTerraced 1203 | 18.661 | 14 | 36 | 3,69 |
| islandBase / islandFull2 | L / L ve yeni katmanlar | 0 / 12.694 | 0 / 23 | 0 / 36 | 3,48 / 8,09 |

Ana dünya üretimi arşivde E için 3,84 sn, L için 3,49 sn, Coast 91 için 6,70 sn ve Terraced için 7,75 sn. Bu oturumda hazır dünyalar kopyalandı. Süreler kaynak ortam okunduktan sonra kopyalama, yüzey, yerleşim, dışa aktarma ve kamera hazırlığını içerir. İlk kuru deneme harita önbelleğini de oluşturdu. Diğer adaylar aynı dokuları kullandı. Sürelere oyun açılışı ve video dahil değil. E kopyasının hazırlık süresi ölçülmedi.

### Sayılar ve çizim yükü

[Hücre denetimi](../../../.forge-cache/tge/beach-XNt4PD/full2/audit.json) ve [model kayıtları](../../../.forge-cache/tge/beach-XNt4PD/full2/generation.json). Sayılar yalnız yeni örnekleri kapsar. Aşama 5’in [E denetimi](../../../.forge-cache/tge/littoral-6qMoyu/E/checks.json) taban bitkilerini ayrıca sayıyor. Bu örtü korunuyor. 5.2 Tam’da sığ sudan iç sınıra sekiz bölgede sırasıyla 197, 289, 1.046, 3.626, 555, 3.372, 5.360 ve 4.113 ek örnek var. İlk dört bölgede yeni kara bitkisi yok.

| Model | Tam | Ekonomik | LOD 0 üçgen | LOD 1 | LOD 2 |
|---|---:|---:|---:|---:|---:|
| Genç sürgün | 3.474 | 2.643 | 1.352 | 182 | 30 |
| Dik demet | 2.336 | 1.683 | 4.256 | 806 | 360 |
| Kuru demet | 4.999 | 3.771 | 5.572 | 1.130 | 552 |
| Yayılıcı | 1.038 | 764 | 858 | 126 | 18 |
| Oval taş | 858 | 345 | 320 | 20 | — |
| Mineral kümesi | 533 | 216 | 1.600 | 100 | — |
| Islak taşlar | 766 | 350 | 1.600 | 100 | — |
| Tarak | 558 | 228 | 2.520 | 180 | — |
| Spiral | 603 | 254 | 4.732 | 522 | — |
| Çift kabuklu | 562 | 223 | 2.520 | 180 | — |
| Kırık grup | 535 | 256 | 3.024 | 1.080 | — |
| Dal | 461 | 216 | 240 | 48 | — |
| Odun | 8 | 5 | 2.070 | 216 | — |
| Yosun | 1.207 | 522 | 600 | 48 | — |
| Yaprak | 348 | 147 | 32 | 8 | — |
| Lif topu | 272 | 119 | 970 | 108 | — |

Forge GLB, FoliageType, FoliagePaintSession, 128 m hücreler, ortak örnek çizimi, mesafe elemesi, gölge ve rüzgâr kullanıldı. Küçük nesne başına aktör ve çarpışma yok. Kıyı maskeleri çevrimdışı hesaplanıp boyanmış bitki hücrelerine yazılır. Yeni sürüm aynı dağılımı World Builder üzerinden de üretir. High’da küçük öğeler için nominal eleme 19,55 m, odun için 44,2 m, ot için 89,25 m. Ekonomik adayda mesafe %70’e düşer, LOD ekran eşikleri 1,45 katına çıkar. Bitki tohumlarının yaklaşık dörtte biri elenir ve küçük nesneler seyrek denemeden alınır.

| Kamera | Tam görünür örnek tahmini | Tam LOD 0 / 1 / 2 | Tam üçgen | Ekonomik örnek | Ekonomik üçgen |
|---|---:|---:|---:|---:|---:|
| Üst birikim | 551 | 39 / 145 / 367 | 263.950 | 186 | 78.498 |
| Ot demeti | 638 | 161 / 213 / 264 | 1.021.198 | 372 | 474.332 |
| Uzun plaj | 677 | 71 / 192 / 414 | 587.734 | 306 | 307.690 |
| Sırt | 1.123 | 190 / 360 / 573 | 1.440.788 | 566 | 784.600 |
| Dünya | 0 | 0 / 0 / 0 | 0 | 0 | 0 |

CPU hesabı gerçek hücre matrisleri, görüş hacmi ve LOD eşiklerinden türetilir. Örtülme, kademeli kaybolma, rüzgâr payı ve gölge geçişleri sonucu değiştirir. Paneldeki tüm sahne sayacıyla eşit olması beklenmez. İlk ot sürümünde aynı demet kamerası 1.756.214 üçgen gösteriyordu. Yeni LOD ayarı bu tahmini %42 düşürdü. Ekonomik sürümde ikinci kez %54 azalıyor.

## Performans

[Ölçüm özeti](../../../.forge-cache/tge/beach-XNt4PD/comparison.json) ve her adayda `timing.json`, sabit açılar için `probe.json`. Pencereli Chrome 157, gerçek WebGPU, NVIDIA RTX 3060, zaman damgaları, High, uyarlama kapalı, 1.920 × 1.080, DPR 1, 44°, yaz 16.00, açık hava, genel ıslaklık sıfır. Aşama 5’in ışığı ve görüntü işlemesi korunuyor. Sabit kareler JPEG. Yeni karelerde E dahil güncel ortak paketler kullanıldı. Arşivdeki E’nin starter ve World Builder paket özetleri bugünkülerden farklı. Deney boyunca ortak paketler değişmedi.

Her ölçüm öncesi 10 sn ısınma. Uçuş 60 m boyunca +X yönünde 15 sn. Video uçuşu ayrı bir yaklaşma rotası. Yaya süresi 70,22 sn. Sabit örnekler 6,5 sn. Video kodlama ölçüm dışında. CPU sütunu çizim komutlarını gönderme süresidir. GPU kayan ortalamadır. Çizimler medyandır. Gözlenen süreler toplanamaz. Bellek WebGPU kaynak izleyicisindeki tepe toplam ve doku toplamıdır. Sürücü genelindeki kullanım bilinmiyor.

| Aday ve rota | Ort. ms | p95 | p99 | CPU ms | GPU ms | Çizim | Tepe / doku MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| E yürüyüş | 22,67 | 46,9 | 58,5 | 19,20 | 6,51 | 258 | 561,63 / 506,95 |
| Yüzey yürüyüş | 15,62 | 33,7 | 36,8 | 11,21 | 6,81 | 237 | 572,30 / 517,62 |
| 5.1 Orta yürüyüş | 16,10 | 33,9 | 36,0 | 11,32 | 6,73 | 268 | 574,29 / 517,62 |
| 5.2 Tam yürüyüş | 18,99 | 34,8 | 48,3 | 15,81 | 7,07 | 315 | 581,72 / 517,62 |
| Ekonomik yürüyüş | 15,75 | 33,8 | 35,6 | 11,58 | 6,85 | 265 | 579,45 / 517,62 |
| E uçuş | 15,88 | 33,5 | 37,6 | 11,36 | 6,67 | 52 | 561,63 / 506,95 |
| Yüzey uçuş | 11,66 | 14,6 | 29,3 | 7,79 | 7,11 | 52 | 572,30 / 517,62 |
| 5.1 Orta uçuş | 11,19 | 13,1 | 19,1 | 8,49 | 7,15 | 52 | 574,29 / 517,62 |
| 5.2 Tam uçuş | 11,49 | 14,0 | 28,9 | 8,47 | 7,78 | 55 | 581,72 / 517,62 |
| Ekonomik uçuş | 11,59 | 14,6 | 30,8 | 7,41 | 7,29 | 53 | 579,45 / 517,62 |

**Yürüyüşte hiçbir aday 14 ms ortalama ve 16,6 ms p95 bütçesini karşılamıyor.** Arşiv E’de yürüyüş 15,94 / 34 / 39,6 ms, uçuş 11,55 / 14,4 ms idi. Güncel E’de CPU gönderim süresi yüksek. Daha kısa toplam kare süresini yeni içeriğin sağladığı bir hızlanma olarak yorumlamak doğru olmaz. Tek koşu ve kısa sabit ölçümler küçük farkları ayırmaya yetmez. Island, yoğun ve seyrek adaylar için rota ölçümü yapılmadı.

| Katman eklenince gözlenen değişim | Yürüyüş kare ms | Yürüyüş GPU ms | Çizim | Birikim GPU ms | Ot yakını GPU ms | Tepe MiB |
|---|---:|---:|---:|---:|---:|---:|
| E → yeni kum | −7,04 | +0,29 | −21 | +0,51 | +1,58 | +10,67 |
| Yeni kum → küçük nesneler | +0,48 | −0,07 | +31 | +0,14 | −0,01 | +1,99 |
| 5.1 → kumul bitkileri | +2,88 | +0,34 | +47 | +0,47 | +1,56 | +7,43 |
| Tam → ekonomik | −3,23 | −0,22 | −50 | −0,15 | −0,90 | −2,27 |

- **Kum** doku toplamını 10,67 MiB artırdı. Sahne düzeyindeki fark materyalin tek başına shader süresini vermiyor. İlave saydam materyal ve alfa katmanı sayısı sıfır. Mevcut okyanus ve saydam geçişlerin bağımsız GPU süresi ölçülmedi.
- **Nesneler** yakın birikim açısında 7,95 → 8,09 ms GPU. Çizim sayısı 221 → 258. Ekranda küçük kaldıklarında çift taraflı yüksek ayrıntı ve altılı kabuk grubunun 1.080 üçgenli ikinci düzeyi yeniden değerlendirilmeli.
- **Otlar** demet açısında 7,59 → 9,14 ms GPU. Yeni otların salınımını kapatan aynı yerleşimli still2’de 7,82 ms. Açık ve kapalı arasındaki fark bu kamerada +1,32 ms, birikim hattında +1,17 ms. Bu fark salınım, gölge ve diğer sahne değişkenlerini birlikte içeriyor. Saf tepe noktası işlem süresi ayrıştırılmadı. Dünya rüzgârını 0,08’e indiren light2 yalnız görsel kıyas içindir.
- **Ekonomi** toplam belleği sınırlı düşürüyor. Yakında ot gölgesi kaybı belirgin. Öncelik en yakın demetlerde gölgeyi tutup orta ve uzak kuru sapları ucuzlatmak, kısa ömürlü çizim yükünü ve CPU tarafındaki 30 ms üzeri kareleri ayrı incelemek.

### Arazi, temas ve geçişler

- Her ana kopyada 64 tile yüksekliği, global arazi, çarpışma ayarı ve kum dışındaki ağırlıklar kaynakla karşılaştırıldı. Paylaşılan 7.280 kenar örneğinde kot ve boya farkı sıfır. Dağılım dünya koordinatlarında hesaplandı. 14 hücredeki 18.558 tam aday örneğinin 546’sı 128 m hücre sınırına 1 m içinde. Yanlış hücre bulunmadı. Yeniden üretilen 5.1 ve 5.2 örneklerinde hücre baytları, model özetleri, bölge sayıları ve kum boyası aynı.
- E, wet2, beach, full2 ve eco2 için 1.161 rota noktasında Rapier kapsülü zemini buldu. Engellenen yatay adım yok. En büyük kot farkı 9,03 mm ve ardışık en büyük basamak 3,75 cm. Bu kontrol Play’de karakter sürüşünü kapsamaz.
- Z = −128 m hücre sınırından 40 m / 10 sn geçişte ±2 m içinde E için 24 kare, ortalama 42,75 ms ve p95 64,1 ms ölçüldü. Tam adayda 41 kare, ortalama 24,56 ve p95 33,1 ms. Bildirilen aktarım işi en çok 0,4 ve 0,3 ms, bekleyen iş her iki durumda en çok bir. Uzun kareler var. Nedenini tek geçişten yüklemeye bağlayamıyoruz.
- Kayıtlı GLB ve hücrelerden her küçük nesne grubunun iki LOD’da köşe yükseklikleri yeniden hesaplandı. Alt nokta >0,4 mm ise boşluk, üst nokta <0,8 mm veya yüksekliğin %24’ünden azı dışarıdaysa aşırı gömülme sayıldı. Grup içindeki her kırıntı ayrı sınanmadı. Yakın LOD temiz. Tam adayda 348 yaprak grubunun 118’inde ikinci LOD en fazla 0,87 mm yukarıda. L’de 108 grupta en fazla 1,07 mm. Bir kırık kabuk grubu x = −248 m’de yuvarlama sonrası komşu üçgene düştü, normal farkı yaklaşık 0,083°.
- Son düzeltme kaba yaprak geometrisinin alt kotunu yakın modele eşitler. Normal ve kot için hücreye yazılacak Float32 koordinatını kullanır. [5.1](../../../.forge-cache/tge/beach-XNt4PD/middleContact2/audit.json), [tam](../../../.forge-cache/tge/beach-XNt4PD/fullContact2/audit.json), [ekonomik](../../../.forge-cache/tge/beach-XNt4PD/ecoContact2/audit.json) ve [Island](../../../.forge-cache/tge/beach-XNt4PD/islandFullContact2/audit.json) kopyalarında iki LOD’da eşikleri aşan örnek ve normal uyuşmazlığı kalmadı. Sayılar ve kum boyası değişmedi. Tam kopya yeniden üretildi ve tekrar eşleşti. Performans tablosu ve videolar bu son küçük düzeltme öncesindeki sürümlere aittir.
- Tam adayda 11.847 bitki kökünün arazi üçgenine göre en büyük farkı 0,008 mm altında. Asgari kot 0,716 m, en yüksek ıslak boya payı %0,046 altında. L’de 6.545 kökte asgari kot 1,263 m, ıslak pay sıfır, en yüksek kaya payı %13,66. Coast 91 ve Terraced için sırasıyla 9.430 ve 11.738 kök denetlendi. Yeni otların hiçbiri su altında değil. Bu ölçüm yaprak uçlarının kısmen kuma girmesini dışlamaz.

## Görsel değerlendirme ve karar önerisi

**5.1 için Orta.** Eski zemindeki nesneleri tek başına açınca soğuk ve iri taneli alanın baskınlığı sürüyor. En büyük geniş alan farkını yeni kum veriyor. Yakında tarak kabuğu, spiral, oval taş ve dalın silüeti ayrılıyor. 2.881 örnekli seyrek katmanda üst birikim hattı yer yer kayboluyor. 6.711 örnekte yaya hizasında kesintili kalıyor. 11.610 örnekte aynı koyu yosun şeritleri daha sık tekrarlanıyor. Uzun plajda üç yoğunluk da kumlu karakteri koruyor. Yoğunluğu genel olarak artırmak için görsel bir gerekçe görmüyorum.

**5.2 için Tam.** Otlar eski gri zeminde de sırtı tarif ediyor. Yeni kum ve yakın gölgeler birlikte demetleri zemine daha iyi bağlıyor. Ekonomik sürümde sırtın ötesindeki ikinci küme erken siliniyor, ön plandaki köklerin yanında gölge eksikliği belirgin. Performans için ekonomik sürüm daha dengeli. Fotoğraflara en yakın özellikler boş kum alanları, koyu ıslak kenar ve rüzgâr alan ince silüetler. En uzak kalan özellikler aynı yaşta görünen otlar, başak geometrisi, aşırı düzenli dalgacıklar ve çayıra sert geçiş.

**Kontrol dünyaları.** Coast 91’de ot adaları sırt boyunca kıvrılıyor. Terraced’ın yüksek açısında ıslak bant fazla geniş, yaya bakışında kıyıdaki parçalar seçiliyor. L’de iç koyda sıcak kum ve ıslak geçiş görünür. Koyda kabuk, ot grubu ve kaya sınırı farklı açılardan denetlendi. Burun ucunda tahmini yeni görünür örnek sıfır. Mevcut kaya duvarı ve dipteki ayrı blok hâlâ dikkat çekiyor. Bunları yeni kum veya otla kapatmadım.

**Hareket ve mesafe.** [Yürüyüşün 45. saniyesi](../../../.forge-cache/tge/beach-XNt4PD/walk-step.jpg), [yakın geçişin 3,6. saniyesi](../../../.forge-cache/tge/beach-XNt4PD/near-step.jpg) ve [uçuşun 11. saniyesinden](../../../.forge-cache/tge/beach-XNt4PD/flight-step.jpg) kısa diziler açıldı. Yakında küçük gruplar tek tek kadrajdan çıkıyor. Uçuşta kumsal sakin, su çizgisi yer yer köşeli. İncelenen kesitlerde toplu açılıp kapanma görmedim. İnce kum çizgileri hareketle belirginleşiyor. En ince sap ve kabuk kenarlarında parıldama veya her LOD geçişinde kesintisiz hareket garantisi yok. [Düşük](../../../.forge-cache/tge/beach-XNt4PD/light2-wind-tip.jpg) ve [orta rüzgâr](../../../.forge-cache/tge/beach-XNt4PD/full2-wind-tip.jpg) karelerinde başak uçlarının birbirine göre konumu değişiyor. Düşük rüzgârda hareket küçük. Rüzgâr yönü 45°, güç 0,08 ve 0,30, hamle 0,30.

**Sonraki teknik işler.** Kumun tekrarını farklı ölçeklerde kırmak, gölgeli yakın otu koruyup uzak sap geometrisini azaltmak ve birden fazla yosun, kabuk ve başak silüeti denemek öncelikli. Daha küçük sahil biçimleri için 2 m arazi ağı dışında yüzey ayrıntısı gerekir. Dinamik ıslaklık için dalga erişimi ve kuruma bilgisi, maliyet ayırımı için materyal ve gölge geçişlerine özel zaman ölçümü gerekir. Dünya kurallarına aktarım, önceki kayıtların yeniden üretimi ve Aşama 6 bu çalışmanın dışında kaldı.

## Yerel kullanım ve yeniden üretim

- [5.1 Orta](../../../.forge-cache/tge/beach-XNt4PD/beach/starter/) · [5.2 Tam](../../../.forge-cache/tge/beach-XNt4PD/full2/starter/) · [Ekonomik](../../../.forge-cache/tge/beach-XNt4PD/eco2/starter/) · [Island L](../../../.forge-cache/tge/beach-XNt4PD/islandFull2/starter/)
- [Nesne inceleme sahnesi](../../../.forge-cache/tge/beach-XNt4PD/catalogue2/starter/) ve [12 kamera](../../../.forge-cache/tge/beach-XNt4PD/catalogue2/cameras.json). [Bitki inceleme sahnesi](../../../.forge-cache/tge/beach-XNt4PD/botany2/starter/) ve [8 kamera](../../../.forge-cache/tge/beach-XNt4PD/botany2/cameras.json). Bunlar ayrı Coast kopyalarıdır. Kameralar çekim betiğinin konumlarıdır. Editörde kayıtlı yer imleri yok.
- [Yürüyüş](../../../.forge-cache/tge/beach-XNt4PD/full2/walk.mp4) · [Kuma yakın](../../../.forge-cache/tge/beach-XNt4PD/full2/near.mp4) · [Yaklaşma](../../../.forge-cache/tge/beach-XNt4PD/full2/flight.mp4) · [Düşük rüzgâr](../../../.forge-cache/tge/beach-XNt4PD/light2/wind.mp4) · [Orta rüzgâr](../../../.forge-cache/tge/beach-XNt4PD/full2/wind.mp4)

Hazır `content/levels/Coast` level’ını açın. World Builder ile yeniden oluşturmak geçici katmanları kaldırabilir. Örnek açılış komutu aşağıdadır.

```powershell
npm.cmd run forge -- dev --project .forge-cache/tge/beach-XNt4PD/full2/starter --port 5566
# http://127.0.0.1:5566/?editor&level=content/levels/Coast
```

Düzeltilmiş editör kopyaları [5.1 Orta](../../../.forge-cache/tge/beach-XNt4PD/middleContact2/starter/), [5.2 Tam](../../../.forge-cache/tge/beach-XNt4PD/fullContact2/starter/), [Ekonomik](../../../.forge-cache/tge/beach-XNt4PD/ecoContact2/starter/) ve [Island L](../../../.forge-cache/tge/beach-XNt4PD/islandFullContact2/starter/). Komutta `full2` yerine bu klasörlerden birini yazın. Yeni üretimlerde temas düzeltmesi otomatik uygulanır.

Yeni kayıt için depo kökünde ayrı bir dizin kullanılır. Mevcut deneyi ve Aşama 5’i yerinde değiştirmeyin. Aşağıdaki komutlar son adayları üretir. İlk geliştirme turunun görselleri mevcut panelde saklı. Yeni çalıştırmada, son kodla ilk turdaki eski modellerin tamamı tekrar elde edilemez.

```powershell
$l = '.forge-cache/tge/littoral-6qMoyu'
$r = node -e "console.log(require('fs').mkdtempSync('.forge-cache/tge/beach-'))"
$t = 'tests/smoke/tge'
$env:FORGE_SMOKE_PORT = '5596'
node "$t/naturalBeachRun.mjs" $l $r E dry2 wet2 stone2 shell2 wrack2 objects2 sparse2 beach dense2 catalogue2
node "$t/naturalBeachCapture.mjs" $r shots catalogue2 E dry2 wet2 stone2 shell2 wrack2 objects2 sparse2 beach dense2
node "$t/naturalBeachRun.mjs" $l $r botany2 full2 eco2 plants2 light2 still2 other2 terraced2 islandBase islandFull2
node "$t/naturalBeachViews.mjs" $r full2 E dry2 wet2 stone2 shell2 wrack2 objects2 sparse2 beach dense2 eco2 plants2 light2 still2
node "$t/naturalBeachViews.mjs" $r islandFull2 islandBase
node "$t/naturalBeachAudit.mjs" $l $r E dry2 wet2 stone2 shell2 wrack2 objects2 sparse2 beach dense2 full2 eco2 plants2 islandBase islandFull2 other2 terraced2 catalogue2 botany2
node "$t/naturalBeachCapture.mjs" $r shots botany2 plants2 islandBase islandFull2
node "$t/naturalBeachCapture.mjs" $r grassEye,through,foredune,channel,edge E dry2 wet2 stone2 shell2 wrack2 objects2 sparse2 beach dense2
node "$t/naturalBeachCapture.mjs" $r timing+probe+crossing+movie-near E
node "$t/naturalBeachCapture.mjs" $r timing+probe wet2 beach
node "$t/naturalBeachCapture.mjs" $r shots+timing+probe+crossing+movie-wind+movie-near+movie-walk+movie-flight full2
node "$t/naturalBeachCapture.mjs" $r shots+timing+probe eco2
node "$t/naturalBeachCapture.mjs" $r probe+grassEye,through still2
node "$t/naturalBeachCapture.mjs" $r grassEye,through+movie-wind light2
node "$t/naturalBeachCapture.mjs" $r macro,along,sea,land,low,oblique,grassEye,foredune,wrackEye other2 terraced2
node "$t/naturalBeachReport.mjs" $r '..\Referans Görseller\ocean'
```

Aynı sayfada birden fazla video kaydında kullanılan Playwright işlevi her rota sonunda serbest bırakılır. İlk orta rüzgâr kaydı yazıldıktan sonra eski temizleme çağrısı hata verdi. Kaydedilen akış dönüştürüldü ve diğer rotalar düzeltmeden sonra ayrı yürütüldü. Ölçümler önce tamamlanmıştı. Panelde karşılıklı oynatma ve zaman çubuğu oranla eşlenir. Kare kilidi yok. H.264 dosyalarında çıkış 1.920 × 1.080 ve 30 kare/sn. Kaynak WebM akışları daha seyrek. Tam aday yürüyüşünde 70,63 saniyede 1.077 kaynak görüntü paketi var. Kodlama eksik kareleri tekrar eder. Bu yüzden akıcılığı videodan ölçmeyin.
