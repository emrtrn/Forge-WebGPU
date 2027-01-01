# World Environment — Yol ve kaldırımlarda yağmur suyu birikimi ve kuruma

**30 Aralık 2026 · Uygulama planı · P1–P3 kapandı 2027-01-01 (`b57a51a8`, `00197ae1`), P4–P6 açık**

Yağmurda önce açık yüzeyler ıslansın. Su, yolun yüksek orta bölümünden önce
oluklarda, bordür diplerinde ve yerel çukurlarda görünsün. Kaldırım kendi
yüksekliğine ve yüzeyine göre su tutsun. Yağmur dindiğinde yolun yüksek
bölümleri önce açılsın, alçak noktalarda su daha uzun kalsın.

İlk uygulama P1–P3 ile şehir yolunun düz ve eğimli kesimlerini kapsar.
P4–P6 kavşakları, bozuk yolları, görsel kabulü ve maliyeti ele alır.
Bu çalışma [Faz W](../archive/PHASE_W.md) sonrasında yapılacak bir
iyileştirmedir. İlgili belge [prosedürel yollar planı](PRI_PROCEDURAL_ROADS_PLAN.md).

## Mevcut davranış ve sorunun kaynağı

[Yüzey durumu](../../src/engine/environment/surfaceCondition.ts) yağışla
önce `Wetness` değerini artırır. Yüzey doyunca `Puddle Fill` yükselir.
Kuruma sırasında ıslaklık sıfıra indiğinde birikinti doluluğu azalmaya başlar.
World Environment böylece sahnedeki toplam doluluk düzeyini belirler.

[Yüzey hesabı](../../src/engine/environment/surfaceResponse.ts) ve
[shader](../../src/render/materials/surfaceCover.ts) suyun nerede görüneceğini
dünya koordinatlarına bağlı bir desen, yerel çukurluk ve eğimle belirler.
`Wet Spread` parlak yamaların yayılımını, `Puddle Core` yamanın içindeki
ayna gibi yansıyan bölümü sınırlar. Arazi kendi içbükeyliğini, bazı toprak
yollar ise tekerlek oyuklarını bu hesaba katıyor.

[SidewalkStreet](../../content/packs/worldbuilder/roads/SidewalkStreet.roadrecipe.json)
örneğinde taşıt yolu 6,5 m genişliğinde. %2 bombe nedeniyle merkez kenardan
6,5 cm yüksek. İki yanda 30 cm oluk, 15 cm bordür ve 1,8 m kaldırım var.
Bordür ve kaldırım yol kenarından 12 cm yüksek.

- Bombenin eğimi yaklaşık 1,15°. Varsayılan `Puddle Max Slope` 5° olduğu
  için eğim hesabı merkezle kenara aynı birikim payını veriyor.
- Oluk ile bordür aynı malzemeyi kullanıyor. Bu örnekte yıpranmış asfalt,
  bordür ve kaldırım için `puddleAccept` değeri 1. Malzeme ayarı tek başına
  olukla bordür üstünü ayıramıyor.
- Dünya koordinatlı desen, farklı yüksekliklerdeki komşu yüzeylere aynı
  lekenin devamı gibi yansıyabiliyor.

### Başlangıç ölçümü

Düz, üstü açık, 1 km uzunluğunda örnek bir kesitte her yüzey boyunca
10 cm aralıklarla 10.000 nokta örneklendi. CPU tarafında `surfaceAmountAt`
ve `surfaceWeatherAt` kullanıldı. Islaklık ve doluluk 1, `Puddle Core` 0,5,
`Patch Size` 1,5, ek çukurluk ve kar 0. İkinci sütundaki uzaklık yol
ekseninden sağa doğru ölçülür.

| Yüzey | Uzaklık | Wet Spread 0,2 | Wet Spread 1 |
|---|---:|---:|---:|
| Yol merkezi | 0 m | %4,36 | %56,91 |
| Asfalt kenarı | 3,15 m | %2,54 | %54,09 |
| Oluk | 3,40 m | %2,27 | %53,84 |
| Bordür üstü | 3,625 m | %2,10 | %53,36 |
| Kaldırım | 4,60 m | %2,42 | %51,35 |

Yüzdeler ortalama görsel birikinti katsayısını (`pool`) gösterir. Ölçüm
su derinliğini, kaplanan alanı veya GPU görüntüsünü temsil etmez. Bu örnekte
iki yayılım ayarında da merkez oluktan daha güçlü birikinti etkisi alıyor.
[Yeni seviye ayarlarında](../../src/engine/environment/newLevelLook.ts)
`Wet Spread` 0,2 olduğundan kabul sırasında iki ayar da denenmeli.

## Yüzeylere göre hedef görünüm

| Yüzey | Beklenen davranış |
|---|---|
| Bombeli asfaltın ortası | Islak asfalt dokusu ve şerit çizgileri okunur. Durağan su çok azdır. |
| Asfalt kenarı | Yol yönünde uzayan parçalı birikintiler oluşur. |
| Su oluğu ve bordür dibi | Alçak kesimler erken dolar, geç kurur. Su yer yer kesilir. |
| Bordür | Üstü ıslanır ve çok az su tutar. Düşey yüzünde ayna gibi su görünmez. |
| Kaldırım | Küçük ve seyrek birikintiler yolunkinden bağımsız şekillenir. |
| Kavşak | Yerel alçak noktalar ve gerçek köşeler öne çıkar. Açık yol ağzında oluk izi kalmaz. |
| Eğimli yol | Yüzey ıslanır. Boyuna eğim arttıkça durağan su azalır. |
| Bozuk asfalt | Birikinti gerçek oyuklarda yoğunlaşır. |
| Toprak ve çamur yol | Tekerlek oyuklarının mevcut su tutma etkisi korunur. |
| Doğal arazi | Mevcut birikinti dağılımı korunur. |

## Uygulama sırası

### P1 — Yol kesiti bilgisini çizime taşı

- [x] [Yol kesitinden](../../src/engine/procgen/road/roadSection.ts) taşıt
  yolu, banket, oluk, bordür, kaldırım ve dış kenarı ayır. Sol ve sağ
  kesitleri bağımsız oku. Oluksuz yolda yapay oluk üretme.
- [x] Yol merkezine ve gerçek kenara uzaklığı, kesit yüksekliğini, enine ve
  boyuna eğimi, yolun bakım durumunu belirle. Zemine oturtulmuş son
  geometrinin yüksekliğini yerel çukur hesabına kat.
- [x] [Yol ağı oluşturulurken](../../src/engine/terrain/roadMesh.ts)
  aynı malzemeyi paylaşan parçaların yüzey türünü koru. Kırpma, köşe
  birleştirme ve hücrelere bölme sırasında türler birbirine karışmasın.
- [x] Gerekli veriyi [yol çizimine](../../src/render/sync/roadMeshes.ts)
  aktar. Geometri çıktısı değişirse [önbellek sürümünü](../../src/render/sync/roadGeometryCache.ts)
  güncelle. Kesit verisi olmayan eski modeller mevcut davranışı kullansın.

**Kabul ölçütü** — Aynı malzemeyi paylaşan oluk ve bordür ayrı tanınır.
Yolun iki yanında, virajlarda ve hücre sınırlarında sınıflandırma korunur.

### P2 — Su tutma eğilimini yüzeye göre hesapla

- [x] Yerel çukurluğu, oluk ve bordür dibine yakınlığı, enine ve boyuna
  eğimi, yüzey türünü ve bakım durumunu birlikte değerlendir. Bombeli
  kesitte merkezden kenara doğru birikim olasılığı artsın.
- [x] Dünya koordinatlı deseni leke sınırlarını çeşitlendirmek için kullan.
  Yol yönü boyunca uzayan lekeler üret. Kaldırımın deseni bordürün
  üzerinden taşan asfalt lekesi gibi görünmesin.
- [x] [Statik yüzeylerin hava etkisinde](../../src/render/materials/surfaceWeather.ts)
  yol verisini yalnız ıslak yama ve birikinti hesabına bağla. Karın da
  kullandığı ortak deseni ve genel ıslaklık katmanını koru.
- [x] CPU ve shader hesaplarını eşleştir. Yağış siperi, eğim sınırı,
  malzemenin `wetting` ve `puddleAccept` değerleri geçerli kalsın.

**Kabul ölçütü** — Başlangıç ölçümünde kullanılan kesitte her iki yayılım
ayarında da ortalama birikinti etkisi olukta merkezden ve bordür üstünden
yüksek olur. Yolun ıslaklığı birikinti olmayan bölgelerde de okunur.

### P3 — Dolum ve kurumayı aynı dağılıma bağla

Mevcut `Puddle Fill` kontrolünü koru. Aşağıdaki değerler görsel inceleme
noktalarıdır. Aralarındaki geçiş sürekli olmalı.

| Puddle Fill | Beklenen görünüm |
|---:|---|
| 0 | Otomatik birikinti yok. Yüzey `Wetness` değerine göre ıslak kalabilir. |
| 0,25 | İlk su derin çukurlarda ve oluğun alçak bölümlerinde seçilir. |
| 0,50 | Bordür dipleri ve yol kenarlarında kesintili birikintiler belirginleşir. |
| 0,75 | Bozuk asfalt ve kaldırımın yerel çukurlarında birikim artar. |
| 1 | Uygun alçak bölgeler en güçlü etkiyi alır. Yüksek yüzeyler ayırt edilir. |

- [x] Doluluk artarken mevcut lekeler yerinde genişlesin. Azalırken aynı
  bölgelerden geri çekilsin. Yüksek yerler önce, çukurlar en son kurusun.
- [x] `Wet Spread` ve `Puddle Core` sınırlarını koru. Birikinti parlak yamanın
  içinde kalsın. `Puddle Core` sıfırken ayna etkisi oluşmasın.
- [x] Details önizlemesinde ve Play sırasında aynı yüzey değerleriyle aynı
  dağılımı doğrula. Yağmur ve kuruma hızlarını değiştirme.

### P1–P3'ün uygulanışı

Görsel kabul 2027-01-01.

- Yolun kesiti (`roadDrainage.ts`) her yanda taşıt yolunun kenarını, oluğun,
  bordürün ve kaldırımın bittiği uzaklığı verir. Hesap `roadWater.ts`'te, GPU
  eşi `render/materials/roadWater.ts`'te. Kesiti olmayan eski modeller ile
  toprak ve çakıl yollar dünya koordinatlı eski birikintide kalır.
- Kavşak ağzında, dönen köşe şeridinde ve yola taşan bordürde yolun suyu dünya
  koordinatlı suya yumuşakça geçer. Suyun gerçek köşeyi izlemesi P4'tedir.
- Yerel çukur, son geometrinin eğimi ile materyalin AO'sundan okunur. Yolun
  bakım durumu ve yükseklik farkları hesaba girmedi, P5'tedir.
- Kabul sırasında eklendi: ıslak kaplamada ince bir parlaklık (`ROAD_WET`).
  `Wetness`'e bağlıdır, kurudukça söner, `Puddle Core` 0 iken de görünür.
  Birikinti değildir.
- Ölçüm (L01, 1080p ultra): yolun GPU payı kuruda değişmedi, yağmurda +0,65,
  kururken +0,13 ms. CPU ve shader 4.096 noktada 0,01'den fazla ayrılmıyor.

### P4 — Kavşakları ve yol geçişlerini işle

- [ ] [Kavşak şeritleri](../../src/engine/terrain/roadPatches.ts) aynı
  malzemeye göre birleştirilmeden önce türlerini koru. T ve dört kollu
  kavşaklarda, yuvarlatılmış köşelerde ve kaldırım girişlerinde su gerçek
  bordürü izlesin.
- [ ] Genişlik değişimi, bölünmüş yol, asfalt ve toprak geçişi ile
  kaldırımın sona erdiği kesimlerde sürekliliği kontrol et.
- [ ] Köprü tabliyesi ile alt zemini bağımsız değerlendir. Üstteki yolun
  birikinti deseni aşağıya taşınmasın. Yağış siperi çalışmaya devam etsin.

### P5 — Bozuk yolları ve yerel çukurları ayrıntılandır

- [ ] [Mevcut tekerlek oyuklarını](../../src/engine/terrain/roadRelief.ts)
  koru. Aynı oyuğun katkısını iki kez hesaba katma.
- [ ] Yıpranmış asfalt ve yol boyunca alçalıp yükselen kesimlerde yerel
  yükseklik farklarını kullan. Bakım durumu tek başına çukur oluşturmasın.
- [ ] Uzun oluklarda suyun bütün yol boyunca kesintisiz bir şeride
  dönüşmediğini ve eğimli kesimlerde azaldığını doğrula.

### P6 — Editör, performans ve görsel kabul

- [ ] İlk sürümde mevcut World Environment ayarlarını kullan. Görsel
  inceleme ayrı kontrol ihtiyacı gösterirse yol drenajı (`Road Drainage`),
  oluk birikimi (`Gutter Accumulation`), kaldırım birikimi (`Sidewalk Puddles`)
  ve çukur etkisini (`Road Depression`) ayrıca değerlendir.
- [ ] Geometrik bilgileri yol oluşturulurken veya düzenlendiğinde hesapla.
  Yağmur değişirken geometriyi yeniden üretme. Yeni tam ekran çizim geçişi
  ekleme. Yol hazırlama süresini, geometri belleğini, çizim çağrılarını ve
  GPU kare süresini aynı sahnede uygulama öncesi ve sonrasında karşılaştır.
- [ ] CPU örneklemesini aynı koordinatlarda tekrarla. Yüzey ayrımı,
  dolum sırası, kuruma, sıfır doluluk ve malzeme sınırları için odaklı
  testler çalıştır.
- [ ] Gerçek WebGPU üzerinde sabit sürücü ve üstten görünüm kameralarıyla
  kuru, hafif yağmurlu, yoğun yağmurlu ve kuruyan sahneyi karşılaştır.
  P3 değerlerini iki yayılım ayarında incele. Hareketli kamerayla hücre
  ve ayrıntı seviyesi geçişlerinde leke kayması veya sıçrama ara.

## Korunacak davranışlar ve kapsam sınırı

- Doğal arazi, elle boyanmış hava etkileri ve elle yerleştirilen
  [`forge.puddle` aktörlerinin](../../src/features/puddle/schema.ts) su
  seviyesi ile `followWeather` davranışı korunur.
- Yağmur halkaları, rüzgâr dalgaları ve ekran uzayı yansımaları (SSR)
  yeni birikinti dağılımını izler. Çatı altları yağıştan korunur.
- Kar birikimi, erime, trafik ve tekerlek izleri, araç tutuşu ve ıslak
  fiziksel malzeme geçişleri değişmez.
- Bu plan görsel su dağılımını kapsar. Fiziksel su akışı, kanalizasyon
  simülasyonu ve araçların su derinliğine bağlı davranışı kapsam dışındadır.

**İlk iş** — P1 için `SidewalkStreet` kesitinde aynı malzemeli oluk ve
bordürü ayıran örneği kur. Bu ayrımın yol geometrisinden çizime kadar
korunduğunu doğrula.
