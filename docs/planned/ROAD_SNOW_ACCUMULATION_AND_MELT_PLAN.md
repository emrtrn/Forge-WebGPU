# World Environment — Yollarda kar birikimi ve erime

**Güncelleme** 2027-01-02 · Kar için tek yaşayan plan budur.

**Amaç** — İlk kar yol boyunca ince bir örtü oluştursun, teker izleri ilk
örtüden itibaren seçilsin. Erimede kar keskin kesikler bırakmadan kaybolsun,
açılan asfaltın ıslaklığı ve kuruması ayrı aşamalar olarak okunsun.

| İş | Konu | Durum |
|---|---|---|
| YK-1 | Yol ve arazi dağılımı | Kapandı 2026-12-31 (`1215702e`) |
| YK-2 | İnce karda teker izleri | Kapandı 2026-12-31 (`1215702e`) |
| YK-3 | Son kar parçaları | Kapandı 2026-12-31 (`8d4c12a1`) |
| YK-4 | Erime suyu ve kuruma | Kapandı 2027-01-01 (`bd75339d`) |
| Köprü | Kar, teker desteği ve izler | 1. ve 2. adımlar kabul edildi. Sırada iki kotta sürüş ve kayıt var. |

Numaralar 2026-12-31'de değişti: YK-1, YK-2, YK-3 ve YK-4 bu planın önceki
KAR-01, KAR-02, KAR-05 ve KAR-06 maddeleridir. Kod, test ve ölçümlerdeki
`KAR-01…04` adları kaldırılan kar yüzeyi raporuna aittir ve değişmedi
(rapor git geçmişinde, `7a685487`).

## Bugünkü durum

- Yolda gerçek kar kalınlığı ve sürüş (`315da532`), örtü kapanmadan yama yama
  birikme (`ed111f64`), çatı ve platform karı (`1dba9a41`, kabul edildi
  2027-01-01; model üstünde en çok 30 cm, `721dfbb4`).
- Yaşanmış kar İZ-1…6 (`01460e8e`…`28a4e857`) kabul edildi: teker, kaldırım ve
  patika izleri, kir, yaş, erime, kürenen High yollar, uzak görünüm.
- Kaplama ile yüksekliğin birlikte ilerlemesi ve patikanın çeşitlenmesi bu
  işlerle büyük ölçüde karşılandı. Ayrı iş değiller, tam döngü kontrolünde
  doğrulanırlar.
- Uzak yollar (2027-01-01): arazi, ayrıntılı kar ızgarasının ötesinde yolu
  `snowCorridor.ts` haritasından okur ve karı orada da alçak tutar. Öncesinde yol
  ~35 m sonra açık arazinin kar yüksekliğine çıkıyordu. 220–350 m arasında
  eski yüksekliğe yumuşakça döner (`907d7d0c`).
- Köprüde kar ve canlı teker izleri görsel olarak kabul edildi. Köprü izleri
  henüz oyun kaydına girmiyor.

## Değişmeyecek kararlar

- Yol ve kaldırım izleri yağarken kapanmaz. Taze kar yalnız patikaları örter.
- Yalnız trafiği High olan yollar kürenir.
- `Snow Traffic` 0 iken yol iz göstermez ve kar altında tamamen kapanabilir.
- Fizik ile çizim arasındaki fark en çok 2 cm.
- Hava değişirken pipeline ya da iz haritası üretilmez. Kar yokken izlerin ek
  GPU maliyeti 0 kalır.
- Tek bir küresel Snow Coverage değeri ve mevcut editör ayarları korunur.
- Kabul edilmiş kalın kar görünümü (`iz02…iz05` çekimleri) bozulmaz.

## Görsel hedef

Gözlemler 30 Aralık kaydından. Süreler yalnız sırayı gösterir, simülasyonun
hızı sahnenin hava ayarlarına bağlıdır.

| Zaman | Gözlem ve hedef | İş |
|---|---|---|
| 00–05 sn | İlk yağışta asfalt dokusu ve şerit çizgileri okunuyor. Koru. | YK-1 |
| 05–12 sn | Geniş beyaz lekeler yolu enine kesiyor, izler lekelerin sınırında başlıyor. İnce örtü ve izler birlikte gelişsin. | YK-1, YK-2 |
| 12–20 sn | İzler fazla düzgün uzanıyor. Sıkışma ve sulu kar yol boyunca küçük değişimler göstersin. | YK-2 |
| 27–43 sn | Erimede önce teker izleri ve yaya yolu açılıyor, kenardaki kar kalıyor. Bu sırayı koru. | YK-3 |
| 44–47 sn | Son parçalar keskin geometrik sınırlarla kayboluyor. Kenarlar incelip küçük parçalara ayrılsın. | YK-3 |
| 47–53 sn | Açılan asfaltta ıslaklık zayıf. Kuruma ayrı bir aşama olarak okunsun. | YK-4 |

## YK-1 — Yol ve arazi dağılımı

Aynı dünya koordinatlı desen yolda ve arazide birlikte kullanılıyor: 6 m ve
1,7 m'lik gürültü (`surfaceResponse.ts` `DRY_NOISE`). Yol maskesi yalnız çukur
etkisini kapatıyor, desenin yönünü ve boyunu yola uydurmuyor. Desen iki yanda
ayrı ayrı hesaplanıyor:

- CPU: `snowSurface.ts` `snowPatchShare` (teker desteği) ve
  `surfaceResponse.ts` `patchySnow`.
- GPU: `surfaceCover.ts` `patchDepth` (yükseklik) ve `patchyNode` (beyazlık),
  `terrain.ts` `snowAt`.

Yapılacak: yol üzerinde geniş enine lekeleri azalt, örtü yol boyunca sürekli
ve ince gelişsin. Yolun kendi koordinatı (ortaya uzaklık, yol boyu, trafik)
kar ızgarasında zaten var (`snowUse.ts`).

İlk deneme için göreli birikim. Düşük katsayı birikmeyi geciktirir, son
kaplamayı sınırlamaz. Değerler denemeye göre ayarlanır.

| Yüzey | Göreli birikim | Beklenen görünüm |
|---|---:|---|
| Doğal arazi | 1,00 | Mevcut dağılım |
| Yol kenarı | 1,00 | Erken oluşan kar |
| Kaldırım kenarı | 0,95 | Hızlı kaplanma |
| Şeritler arası | 0,85 | Sürekli ince örtü |
| Asfalt | 0,70 | Kademeli örtülen çizgiler |
| Yaya patikası | 0,55 | Sıkışmış kar |
| Teker izi | 0,30 | Daha uzun görünen asfalt ve sulu kar |

- [x] Düz yol, viraj ve kavşakta enine beyaz bant yok, dikiş yok.
- [x] Yol dışındaki arazi dağılımı aynı.
- [x] Trafik sıfırken yol tam kaplamada tamamen kapanıyor.
- [x] Kısmi örtüde fizik ve çizim farkı ≤ 2 cm.

## YK-2 — İnce karda teker izleri

İzler yalnız yerel kar 3 cm'yi (`SNOW_TRAFFIC.packed`) geçince ya da erime
başlayınca hesaplanıyor (`snowTraffic.ts` `wornSnowTracks`, `terrainSnowUse.ts`
`trackWearNode`). Renkleri de o derinlikten itibaren açılıyor. Aynı 3 cm,
yolun kar altında kalma geometrisinde de kullanılıyor (`snowSurface.ts`
`ROAD_SNOW_FULL_LIFT_DEPTH`), bu yüzden değeri doğrudan küçültmek yol ile karın
temasını bozar. Rengin başladığı derinliği yüksekliğin başladığı derinlikten
ayır. 3 cm'nin altında hangi yüzeyin göründüğünü (yolun kendi materyali mi,
arazinin karı mı) önce ölç: izin hangi materyalde çizileceği buna bağlı.

- [x] İz ilk örtüde renk ve ıslaklık farkıyla başlıyor, derinleştikçe oluğa
  dönüşüyor.
- [x] 3 cm'nin hemen altında ve üstünde ani görünüm değişimi, havada kalan kar
  yok.
- [x] Sıfır, orta ve yoğun trafikte iz belirginliği sırayla artıyor.
- [x] Sıkışma ve sulu kar yol boyunca hafifçe değişiyor, kamera hareketinde
  desen sabit.
- [x] Yakın ve uzak kar yolu katmanı aynı anda ve aynı tonda beliriyor.

### YK-1 ve YK-2'nin uygulanışı

Görsel kabul 2026-12-31.

- Yolun kendi kar deseni var (`snowSurface.ts` `ROAD_SNOW_*`, GPU eşi
  `surfaceCover.ts` `roadCover`): önce beyazlar, örtü %50'yi geçerken
  kalınlaşır, örtü 1'de araziyle aynıdır. Arazi deseninden yol desenine geçiş
  banketin dış yarım metresindedir.
- Yol karı ~1,2 cm'ye kadar yolun kendi materyalinde (`roadSnowFilm.ts`), sonra
  arazinin karında çizilir. İzler iki yerde de aynı atlastan okunur. Yükseklik
  değişmedi, oluk yine 3 cm'den sonra başlar.
- Yukarıdaki birikim tablosu kalınlık olarak değil görünüm olarak uygulandı:
  kenar ve şerit arası biraz önce beyazlar, fizik yol boyunca tek kalınlık okur.
- Ölçüm (L01, `ultra`): fizik / çizim farkı kısmi örtüde en çok 1,3 cm; sürüş
  kuru 126 m, 10 cm 64 m, 30 cm 114 m. İzlerin GPU payı 30 cm'de 1,0–1,25 ms,
  ince karda 1,3–1,5 ms, kar yokken 0.
- Erimede yol artık araziden önce açılır: ince kar yolda daha az kalınlık tutar.

## YK-3 — Son kar parçaları

- [x] İncelen karın altından asfalt dokusu kademeli görünüyor. Erimenin
  sonunda kaldırım taşı kenarındaki üçgen kesikler ve geniş düz kesikler yok.
- [x] Kenar yığınları en son eriyor.
- [x] Açılmış kaldırım erime sürerken yeniden beyazlaşmıyor.

### YK-3'ün uygulanışı

Görsel kabul 2026-12-31.

- Nedenler ölçüldü: erime başlayınca yolun ince karı bütünüyle siliniyordu, oysa
  arazinin karı ~1,25 cm'de yolun altına iner (düz kesikler). Arazinin iri
  üçgenleri kaldırım basamağını aşıyordu (üçgen kesikler). Kalınlık 0 olunca iz
  haritası kapanıyordu (kaldırımın yeniden beyazlaması).
- Yol 1,2 cm'nin altındaki karı erimede de kendi materyalinde çizer
  (`roadSnowFilm.ts` `MELT`): kar kenarından tanecik ve öbek deseniyle incelir,
  teker izi ve yaya yolu önce açılır, kaldırım taşının iki yanındaki şerit en
  son erir. Yolun erimedeki örtü eğrisi `surfaceCover.ts` `ROAD_MELT`.
- Arazi yolun üstünde bu inceliğin altında çizilmez. Erimede kaldırım basamağını
  aşan üçgenler yolun taş tarafında 3 cm'den itibaren kalkar (`terrain.ts`).
- İz haritası, erime sürerken kalınlık 0 olsa da örtü bitene kadar açık kalır.
- Ölçüm (L01, `ultra`): fizik / çizim farkı kısmi örtüde en çok 1,4 cm. İzlerin
  GPU payı kalın karda 1,0–1,3 ms (değişmedi), erimede 0,7–1,1 ms, kalınlık
  bittikten sonra 0,3–0,5 ms (önce izler kapalıydı), kar yokken 0. Sürüş kuru
  125 m, 30 cm'de 114 m; 10 cm'de 46 m (önceki koşular 51–64 m).
- Bilinen kalıntı: 1–3 cm karda kaldırımda birkaç kısa ince çizgi, kavşağın
  kıvrılan kaldırım taşında küçük tırtık.

## YK-4 — Erime suyu ve kuruma

Erime suyu `surfaceCondition.ts` içinde zaten üretiliyor. Eksik olan yolda
görünen miktarı ve sırası. Aynı ıslaklık hesabına dokunduğu için
[su birikintisi planıyla](ROAD_PUDDLE_ACCUMULATION_AND_DRAINAGE_PLAN.md)
birlikte ele alınır.

- [x] Sulu kar, ıslak asfalt, nemli asfalt ve kuru asfalt sırası okunuyor.
- [x] Teker hatlarında yansıma, çukurlarda su birikmesi görünüyor.
- [x] Yağmur sonrası kuruma davranışı korunuyor.

### YK-4'ün uygulanışı

Görsel kabul 2027-01-01.

- Yüzey durumunda canlı bir `meltWater` değeri var (`surfaceCondition.ts`, 0–1,
  SDK 0.1.48): kar erirken yükselir, kar bitince sıfırlanmaz, ıslaklıktan geç
  kurur, yağmurda silinir. Yalnız görünümü etkiler.
- Kaplamalı yol bu suyu var olan iz atlasındaki teker hatlarında ve olukta
  gösterir (`roadWater.ts` `ROAD_MELT_WATER`). Parlak hat önce nemli hatta
  döner, sonra kurur. `Snow Traffic` 0 ise hat yoktur, oluk suyu kalır.
- Yağmur ve sonrasındaki kuruma bu değeri okumaz. Çekimler önceki hâliyle aynı.
- Ölçüm (L01, 1080p ultra): yolun GPU payı önceki koda göre erimede +0,24, son
  karda +0,53 ms, kuruda ve kalın karda fark yok denecek kadar az (en çok 0,07).
  İzlerin payı kalın karda 1,2, erimede 1,1, erimenin sonunda 0,45 ms. Fizik /
  çizim farkı en çok 0,3 cm. Sürüş kuru 125 m, 30 cm'de 114 m, 10 cm'de 62 m.

## Kontrol

Her işte etkilenen hesapların odaklı testleri bir kez koşulur. Kabul başlıklı
gerçek WebGPU'da, aynı sahne, kamera ve ayarlarla önce / sonra çekimiyle
yapılır, görsel kabul kullanıcıdadır. GPU farkı aynı donanımda, izler açık ve
kapalı ölçülür. Taban (L01, 1080p ultra, 30 cm kar): yol 1,05, kaldırım 1,25,
cadde 1,3 ms.

Dört iş bitince bir kez tam döngü: Auto Weather ve elle Snow → Clear, ardından
kısmi erimeden sonra yeniden yağış. Tam kaplamaya ve azami yüksekliğe geçişte
sıçrama, izlerde kopma, açılmış yüzeyde yeniden beyazlama olmamalı.

**Sonuç (2027-01-01, L01).** Geçti. Elle Snow → Clear, erirken yeniden Snow,
sonra kuruma 99 karede, Auto Weather'ın kışı ve ilkbahar erimesi 112 karede
izlendi. Sıçrama, kopan iz ve kar yağmadan yeniden beyazlama yok, pipeline
üretilmedi. L01'in hava hızları yüksek olduğundan kar yeniden yağınca örtü
yolda ~3 sn'de kapanıyor. 0,2 sn'lik adımlarda geçiş sürekli.

## Devam eden ve sonraki işler

Yeni bir işe başlamadan önce kısa plan ve onay gerekir.

### Köprüde ve üst üste yüzeylerde kar izi

İlk iki adım görsel olarak kabul edildi. İkinci adım 2027-01-02'de kapandı.

- [x] **1. Köprü karı ve teker desteği** (`1b2ad7aa`). Tabliyedeki kar yolun
  derinliğini izler. Eşit kar derinliğinde köprü ve yol aynı taşıma ve direnci
  verir. 30 cm sınırı yalnız çatı ve platformun görsel kar kabuğunda kalır
  (`snowCap.ts`). Bu kabuk tekeri ve ayağı taşımaz.
- [x] **2. Canlı teker izleri** (`a8cd4957`, `1124f701`). İz girişten çıkışa
  kesilmeden sürüyor. Birleşimlerde kar basamak yapmıyor, araç sıçramıyor.

Her tabliyenin kendi canlı iz alanı var. Yol ile köprünün aynı asfaltı örttüğü
yerde iki ayrı hesap patinajı farklı derinliklerden başlatıyordu. Çizimde
üstte kalan yüzey görünürken fizik zemindeki izi okuyordu. Artık
[`terrainDeformation.ts`](../../src/engine/terrain/terrainDeformation.ts) ve
[`wheelTracks.ts`](../../src/engine/physics/surface/wheelTracks.ts) birleşimde
tekerin hareketini ve karın sıkışmasını bir kez hesaplıyor. İki alana aynı
derinlik ve lastik deseni yazılıyor. İnce karda sert yol ve köprüde izin
teker desteğine etkisi çizimle aynı eğriyi izliyor. Arazi eşiği değişmedi.

#### L03 sürüşü ve yükseklik kontrolü

L03 kopyasında Doruk K-180, 18 cm kar, `Snow Traffic` 0,2, `ultra`, başlıklı
Chrome, gerçek WebGPU (NVIDIA Ampere) ve `fakePointerLock` kullanıldı. Her
noktada gerçek lastik genişliğiyle `vehicleGroundSinkProvider` üzerinden
okunan iz derinliği yerel kar kalınlığından çıkarıldı. Kalan yükseklik,
GPU'nun aynı noktada çizdiği karın yol yüzeyinden yüksekliğiyle karşılaştırıldı.

| Ölçüm | Nokta | 2 cm'yi aşan | En büyük mutlak fark |
|---|---:|---:|---:|
| Düzeltme öncesi | 923 | 88 | 3,62 cm |
| Aynı noktalar, düzeltme sonrası | 923 | 0 | 1,46 cm |
| Yeni sürüşün tüm teker noktaları | 906 | 0 | 1,34 cm |

Önceki ölçümde ince karda eksik olan 37 iz okuması sıfır sayılmıştı.
Düzeltme sonrasında iki kümede de tüm okumalar geçerli. Çıkışta
X=163,609375 m, Z=1513,109375 m noktasındaki fark 0,59 cm'ye indi.
Araç X=134–174 m kesimini 230 yerine 225 karede geçti. Dört tekerin
900 temasında da kopma olmadı. 45 odaklı test, uygulama TypeScript kontrolü
ve `git diff --check` geçti.

Yerel ölçümler `.forge-cache/bridge-snow-l03/` altında. Aynı 923 nokta
`lastik-923.json`, yeni sürüş `lastik-olcum.json` ve `lastik-frames.json`
dosyalarında. Kabul edilen çekimler `lastik-giris.png`, `lastik-kopru.png`
ve `lastik-cikis.png`.

#### Açık kontroller

- [ ] **3. İki kotta sürüş ve kayıt.** Geçici kopyada aynı X/Z üzerinde
  alt ve üst yolda ayrı ayrı sür. İzlerin diğer kata geçmediğini kaydetmeden
  önce ve yükledikten sonra doğrula. Yazma, okuma, çizim ve kayıtta yüzey
  kimliğini koru. `forge.terrainTracks@1` için toplam bütçe 64 KiB.
  Eski kayıtlardaki izler alt zemine ait kalır.
- [ ] **4. Yağış, erime, uzak görünüm ve performans.** Köprü altına yeni
  kar düşmüyor, önceden birikmiş kar bağımsız eriyor. Uzak yol düzeltmesini
  (`907d7d0c`), hava geçişinde yeni pipeline veya iz haritası oluşmadığını ve
  karsız durumda ek GPU maliyetinin sıfır kaldığını doğrula.
- [ ] 0, 15, 30 ve 60 cm'lik düz tabanlarda 70 cm karın üst kotu 70, 85, 100 ve
  130 cm. Nesne içinden kar taşmıyor.

### Sığ nehir buzu

Göllerde kar derinliğinden buz var
([lakeIce.ts](../../src/engine/water/lakeIce.ts)), nehirde yok. Donma girdisi
çevrede birikmiş kardır; su altında bastırılan arazi karı kullanılmaz. Yerel
derinlik ve akış `riverCurrent.ts` ve `riverCalm.ts` üzerinden okunur.

| İlk görsel deneme | Değer |
|---|---:|
| Donma başlangıcı / tam potansiyel | 10 / 40 cm birikmiş kar |
| Güçlü donma | 0–25 cm su derinliği |
| Kademeli azalma | 25–80 cm su derinliği |
| Donmayı bastırma | 80 cm üzeri derinlik ya da 1,5 m/sn ve üzeri akış |

- [ ] Sığ ve yavaş kıyıda parçalı buz oluşuyor. Akıntılı orta kanal ve
  çağlayanlar açık.
- [ ] Buz arttıkça dalga ve köpük azalıyor, buz üstünde kar tutuyor.
- [ ] Çözülme kademeli, göl davranışı aynı.

İlk kapsam yalnız görseldir. Taşıma, kırılma ve araç çarpışması ayrıca
kararlaştırılır.
