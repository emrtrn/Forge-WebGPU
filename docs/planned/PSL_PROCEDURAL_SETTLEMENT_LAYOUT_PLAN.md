# PSL · Prosedürel yerleşim düzeni

**Sürüm:** v0.29 · 1 Ocak 2027
**Durum:** PSL.5–8 uygulandı. PSL.8 yol ağı görsel kabulle kapandı (2026-12-27). Desenler ve City için kullanıcı görsel kabulü açık. PSL.9 giriş kotları görsel kabulle kapandı (2026-12-31). PSL.10 meydan görsel kabulle kapandı (2026-12-31). PSL.11 iç sokaklar görsel kabulle kapandı (2026-12-31). PSL.12 yola hizalı evler ve yumuşak şev görsel kabulle kapandı (2026-12-31). PSL.13 bitişik çarşı görsel kabulle kapandı (2026-12-31). PSL.14 avlular onaylandı, ince boya (14a) uygulandı, görsel kabul açık (2027-01-01).
**Kaynak:** Kullanıcının gözlemi (2026-12-13: `mountains` + iki kasaba seçilince
dağ oyuluyor, kasaba bir çukura kuruluyor) ve referans görseller
(`C:\Users\emret\Desktop\Referans Görseller\roads\Yerleşim Desenleri`).
**İlgili belgeler:** [PRI yol planı](PRI_PROCEDURAL_ROADS_PLAN.md) (ağ PRI.3,
patika PRI.4, merdiven ve istinat modeli PRI.10),
[bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) (§7.3'ün
yerleşim eksikleri bu plana geçti), [dünya üretimi mimarisi](FORGE_WEBGPU_WORLD_PRODUCTION_ARCHITECTURE.md)
(E9 bu plandır), [mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md) (§8 PSL kararları).

> **Hedef.** Önce arazi oluşur. Yerleşim yerel eğime uygun yol cephelerinden
> büyür. Dağın silueti ve vadinin doğal biçimi korunur.

Bu plan yerleşimin **yerini, araziyle ilişkisini ve sokak desenini** kapsar.
Yolun gövdesi (kesit, kaplama, kavşak) PRI'de, binanın biçimi bina planındadır.

---

## 1. Başlangıç durumu (13 Aralık 2026, kodla doğrulandı)

### 1.1 Çukurun nedeni

1. **Yer araziye bakmadan seçiliyor.** [randomWorld.ts](../../src/engine/worldbuilder/randomWorld.ts)
   yerleşim merkezini harita içinde rastgele seçiyor. Yalnız yerleşimler
   arası ve kıyıya uzaklığı denetliyor. Vadide merkez vadi tabanına
   konuyor; öteki arazi biçimlerinde yamaç, sırt ya da omuz ayrımı yok.
2. **Rölyef yerleşim çevresinde sıfırlanıyor.** Rastgele dünya
   `relief.clear.settlements = { inner: 40, falloff: 200 + 200·scale }`
   yazıyor. [briefTerrain.ts](../../src/engine/worldbuilder/briefTerrain.ts)
   bu korumayı `macroRelief`'in ağırlığına çeviriyor; ağırlık 0'da dağın
   yer değiştirmesi (`lift` dahil) tamamen sıfır, tepelerin yalnız %35'i
   (`HILLS_KEPT_CLEAR`) kalıyor. Yerleşimin `radius`'u da korumanın
   yarıçapına ekleniyor.
   - 2 km `mountains`, `medium` dağ: dağ yaklaşık 217 m, kasaba yarıçapı
     320 m. Merkezden ~360 m'ye kadar taban düz ve dağın tabanı (`lift`)
     da silindiği için çevresinden alçak, ardından ~300 m'de 217 m'ye
     tırmanıyor. Sonuç düz tabanlı, duvarları dik bir çanak.
3. **Düz zemin deseni organiğe çeviriyor.** Çanak düz olduğu için
   `siteSelection` yeri kaydırmıyor, `contourFollow` sokakları "düz zemin"
   (`CONTOUR_MIN_SLOPE_DEG = 3`) görüp organik büyüyor, teraslar devreye
   girmiyor.

PSL.1 yol bandını korudu. Bunun yapay platoya etkisi §4 ve ilerleme kaydındadır.

### 1.2 Var olan parçalar

| Parça | Kod | Durum |
|---|---|---|
| Yer puanlama | `siteSelection.ts` | Var: çekirdek eğimi, su, yol yakınlığı, bakı, yükseklik. Eğimi `local` sınıfının sınırını (neutral: 14°) aşan çekirdek elenir |
| Çekirdek büyütme | `core.ts` `growCore` | Var: merkezden yürüme uzaklığıyla yapılaşabilir hücreleri alır, vadiyi izler; sınır yine `local` eğimi |
| Eş yükselti sokağı | `streets.ts` `contourFollow` | Var: eğimde sokak eş yükselti eğrisini izler, ayrıldığı sokak yokuşun bağlantısıdır |
| Organik sokak | `streets.ts` `organic` | Var |
| Doğrusal | `stages/streets.ts` | Kısmen: yalnız "iç sokak yok", evler ana yol boyunca |
| Izgara, ışınsal | — | Yok; profilde ağırlıkları var, uyarıyla yok sayılıyor |
| Karma (hybrid) | — | Yok |
| Desen seçimi | Bölge profili `streetPattern` | Tek profil (`neutral`: linear 2, organic 1, contourFollow 1, `blockSize` 40–110) her arazide aynı karışımı tohumla seçiyor |
| Teras, istinat duvarı, giriş basamağı | `terraces.ts`, `stages/buildings.ts` | Var: pad yanında kot farkı > 0,8 m ise duvar, girişte basamak, büyük açık pad teraslara bölünür; yer tutucular `structure.retainingWall`, `structure.stairs` |
| Serpantin güzergâh | `route.ts` | Var |
| Parsel eğimi | `parcels.ts` | Var: düzlem eğimi, sınırı aşan parsel `steep` |
| Tarım arazisi | `stages/landUse.ts`, `parcels.ts` (`agricultural`) | Var; yamaçta teras yok |
| Ağ | `randomWorld.ts` (Prim) | PRI.3 değiştirecek: önce ağ, yerleşim ağın düğümüne (PRI-K16) |

## 2. Kararlar (kullanıcı, 13–14 Aralık 2026)

Mimari rapor §8'de "PSL kararları" olarak kayıtlı.

| ID | Konu | Karar |
|---|---|---|
| PSL-K1 | Belge | Yerleşimin yeri, araziyle ilişkisi ve sokak deseni bu planda. Yol gövdesi PRI'de, bina biçimi bina planında. Bina planı §7.3'ün yerleşim eksikleri bu plana geçer |
| PSL-K2 | Yer seçimi | Önce arazi ve su. Vadi tabanı, eyer, omuz, etek ve kıyıdaki adaylar erişilebilir yol cephesi ve yerel kapasiteyle puanlanır. PRI.3 gelince ağ düğümleri aday olur (PRI-K16) |
| PSL-K3 | Doğal zemin | Yerleşim yarıçapı ve yol kılavuzu makro rölyefi değiştirmez. Yalnız gerçek yol kesiti, temel, teras ve meydanda sınırlı kazı ve dolgu yapılır. Yerleşimde bina temelinin çevresi, yalnız kot farkının gerektirdiği kadar uzanan yumuşak bir şevle doğal araziye bağlanır (PSL.12). Çukur ve yapay plato birlikte denetlenir |
| PSL-K4 | Eğim | Yolun boyuna eğimi ile yapılaşabilir yamaç eğimi ayrı değerlendirilir. Eğimli kesimde sokaklar eş yükseltiyi izler, kotları serpantin omurga ve merdivenli yaya yolları bağlar |
| PSL-K5 | Büyüme | Ana yol cephesinden başlayıp ihtiyaca göre sokak, ardından aynı yerleşime bağlı mahalle eklenir. Sığmayan program raporlanır. Arazi oyulmaz, istenen kapasite sessizce düşürülmez |
| PSL-K6 | Desen | Varsayılan `Auto`. Dünya türü seçenekleri sınırlar, yerel topoğrafya her mahallede uygulanabilir deseni belirler. Elle seçim bu sınırları aşamaz. Profil ağırlıkları kalkar, `blockSize` kalır |
| PSL-K7 | Sıra | PSL.1R doğal zemin → PSL.1C çekirdek kapasitesi ve sokak büyümesi → PSL.2 analiz ve seçim → PSL.3 eğimli arazide yol bağlantıları → PSL.4 parsel ve teras → PSL.5 mahalle ve hane kapasitesi → PSL.6 desenler → PSL.7 City → PSL.8 yol ağı. Ağ gerektiren desenler PRI.3'ü bekler |
| PSL-K8 | Teras ve merdiven | Mevcut `terraces.ts` ve temel hattı kullanılır. İstinat ve merdiven modelleri bina planı ve PRI.10'dan gelir |
| PSL-K9 | Ölçek | Hamlet, Village, Town ve City. Nüfus, hane ve konut binası ayrı sayılır. City dağda sunulmaz, diğer arazilerde alan ve erişim yeterliliği aranır |

## 3. Arazi, desen ve ölçek

| Dünya | Öncelikli desen | Koşullu seçenekler | City |
|---|---|---|---|
| Plain | Organik, ızgara | Işınsal, doğrusal, karma | Uygun |
| Hills | Organik, karma | Yamaçta eş yükselti, düzlükte ızgara | Yeterli alan varsa |
| Mountains | Eş yükselti | Vadi boyunca doğrusal, uygun ceplerde organik. Izgara ve ışınsal kapalı | Kapalı |
| Valley | Doğrusal | Organik, yamaçta eş yükselti | Geniş tabanda |
| Island | Organik | Eş yükselti, doğrusal | Ada yeterince büyükse |

Aynı kasabanın düz merkezi ve eğimli mahallesi farklı desenler kullanabilir.
World Builder yalnız uygulanmış ve uygun seçenekleri sunar. CLI ve elle yazılan
brief aynı uygunluk kurallarını kullanır. Uygulanamayan istek gerekçesiyle raporlanır.

| Tür | İlk hedef aralığı (konut binası) | Varsayılan nüfus | İstenen konut | Karakter |
|---|---|---:|---:|---|
| Hamlet | 5–12 | 24 | 8 | Tek yol, birkaç ev ve çiftlik |
| Village | 15–35 | 75 | 25 | Küçük merkez ve birkaç sokak |
| Town | 40–90 | 180 | 60 | Meydan, ticaret ve mahalleler |
| City | 120–300 | 1.800 | 150 | Ana caddeler, alt merkezler ve çok haneli yapılar |

Kullanıcı kararıyla temel nüfus ayarı PSL.5'ten öne alındı. Yeni rastgele
dünyalarda nüfus belirtilmediyse bu değerler kullanılır. Açıkça belirtilen
nüfus ve program korunur. Nötr profil hane başına üç kişi kabul ediyor.
Okul eşiği 300 kişide kaldığı için varsayılan Town okul istemez. Bunlar
taleptir. Tek çekirdekte gerçekleşen konut ve program PSL.1C'de ölçülür.
City için başlangıç değeri uygulama sırasında seçildi. Nötr profilde
apartman başına dört hane ile 150 konut binası, 600 hane ve 1.800 kişi
hedefleniyor. Arama yarıçapı 550 m. Bu değerler kullanıcı kabulüne açık.

## 4. Fazlar ve görevler

Her fazda yalnız etkilenen kontroller çalışır. Görsel kabul kullanıcıdadır.
Işık, renk ve görüntü ayarları değişmez. Ortak `randomWorld.ts` adımları
PRI.3 ile eşzamanlı ayrı oturumlarda düzenlenmez.

### PSL.0 ve PSL.1 · Tarihsel taban

- [x] Dört sabit dünya, yerleşim başına dört poz, `sceneCheck` ve JSON ölçümleri.
- [x] Yer puanlaması, yerel yumuşatma deneyi ve tekrar üretim (`6af1533c`).
- **Görsel sonuç reddedildi.** Çukur ölçüsü iyileşti ancak dağda yapay plato oluştu.
  Aşağıdaki v0.2 ölçümleri saklanır. Eski %30 ölçütü kabul için yeterli değildir.

### PSL.1R · Doğal zemini koruma

- [x] Yerleşim çevresinde geniş yumuşatmayı ve yol kılavuzunun dağı sıfırlamasını kaldır.
      Brief'ten `settlementSmoothing` ve `clear.roads` kalkar. Eski alanlar açık hata verir.
      Su, vadi ve elle tanımlanmış landmark pad korumaları ayrı kalır.
- [x] Aynı brief'in yol ve yerleşim içermeyen haliyle karşılaştır. Merkez,
      eski geçiş bandı, yol hatları ve dışarıdaki doğal yükseklikler korunmalı.
- [x] Son yüzeyde doğal zemine göre kazı, dolgu ve sapmayı ölç.
      Gerçek yol ve temel etkisi dışında kalan değişimleri ayrıca denetle.
- [x] Dağda aynı kamera ile doğal arazi, PSL.1 ve PSL.1R karşılaştırması.
      Tepe, vadi ve ova kontrolleri.
- [x] Kullanıcı 14 Aralık 2026 tarihinde doğal zemin karşılaştırmasını onayladı.

**Kabul.** Dairesel plato, çevresel hendek veya yol kılavuzu boyunca açılan
yapay geçit yok. Doğal bir vadinin yüksek çevre payı tek başına kusur sayılmaz.
Yol kazısı, dolgu, kaybolan yerleşim ve çakışma ayrıca raporlanır. Önceki
çekimler saklanır. Görsel karşılaştırmada önceki nüfuslar kullanıldı. PRI.3 ve yeni desenler bu fazın dışında.

### PSL.1C · Yerleşim kapasitesi ve sokak büyümesi

- [x] Uzaklaşan karşı kolları paralel koridor kontrolünden ayır. Yakın,
      aynı doğrultuda ilerleyen sokakların güvenli aralığını koru.
- [x] Tek yerleşimin merkezinde biten ana yolun, açık program varsa ve
      arazi uygunsa, merkez ötesine devam etmesini dene.
- [x] Tahmini cepheyi sokak aramasında kullan. Gerçek kullanılabilir cepheyi,
      parsel kayıplarını ve sığan programı ölçerek ihtiyaç kadar yeni bağlar ve
      yapılaşabilir çekirdek alanı dene. Aramayı tohum, eğim, su, koruma ve
      çalışma sınırları içinde tut. Sığmayan öğeleri gerekçesiyle raporla.
- [x] Ova 97218 tek kasabada 60 konutu ve diğer beş program öğesini bitmiş
      binalarda doğrula. Ek ova tohumlarını, mezra ve köyü, tepe, vadi ve
      dağ denetimlerini aynı nüfuslarla karşılaştır.
- [x] Aynı kamera ile önce ve sonra çekimlerini hazırla. Yol, temel ve bina
      çakışmalarını ve doğal yüzeydeki değişimi ölç.
- [x] Kullanıcı 14 Aralık 2026 tarihinde önce ve sonra çekimlerini onayladı.

**Başlangıç ölçüsü.** Ova, 2 km, tohum 97218, tek kasaba ve `between`
yol seçimi. 180 kişi için 60 konut isteniyor, 20 konut yerleşiyor.
144 m çekirdekte 3 iç sokak (264 m), 1.729 m tahmini gereksinime karşı
613 m tahmini cephe ve 27 parsel var. Eğimden elenen parsel yok.

### PSL.2 · Topoğrafya ve otomatik plan seçimi

- [x] Doğal XZ yüzeyinde yükseklik, eğim, bakı, engebe, su ve bağlantılı
      yapılaşabilir alanları örnekle. Yol geçirilebilirliği ile teraslı parsel
      uygunluğunu ayrı hesapla. `siteSelection` ve `growCore` ortak sınırları kullansın.
- [x] Dünya ve yerel bölge kurallarından desen seç. Eşikleri referanslarda ölç.
      `Settlement Layout` ve CLI seçimi brief'te yerleşim başına `layout` olur.
      Profildeki rastgele desen ağırlıklarını kaldır.
- [x] Kullanıcı aynı kameralı WebGPU karşılaştırmasını onayladı.

**Kabul.** Eğimli mahallede eş yükselti zorunlu, dağda ızgara ve ışınsal yok.
Aynı brief aynı kararı verir. Kullanıcı seçiminin sınırları raporda görünür.

**Uygulama.** `Auto`, doğal zeminin 8 m örnek aralığında ölçülen yerel eğimi
3° ve üstündeyse eş yükseltiyi seçer. Düz vadi tabanında ana yol cephesi
önceliklidir. Cephe yetmezse geniş düzlüklerde organik kollar denenir. Aynı
çekirdekte her sokak kolu kendi çevresine göre seçilir. Yeni eş yükselti
sokakları hem 6° boyuna eğim sınırına hem de yol sınıfının sınırına uyar.
Mevcut parsel eğim sınırı 14° olarak ayrı tutulur. Bir yerleşimin aldığı
spline payı arazinin yazılabilir sınırı içinde kalır. Tamamlanamayan program
raporlanır.

World Builder her yerleşimde `Settlement Layout` seçimini gösterir. CLI
örneği `--settlements town:auto,village:organic,hamlet:contourFollow`.
Elle yazılan brief `settlements[].layout` alanını kullanır. Atlanan alan
`auto` davranışı verir. Bölge profilinde `streetPattern.blockSize` korunur.

### PSL.3 · Eğimli arazide yol bağlantıları

- [x] Ana yolun elverişli kesimine merkez ve ticaret yerleştir. PSL.1C'nin
      tek çekirdek büyümesini PSL.2'nin yerel topoğrafya sonuçlarıyla yönlendir.
- [x] `route.ts` yönlü A* ile çapraz tırmanış ve firkete, `streets.ts` ile
      eş yükselti kolları üret. Her parçanın boyuna eğimini, dönüş yarıçapını
      ve kazı / dolguyu kontrol et. Uymayan bağlantıyı tekrar ara veya raporla.
- [x] İlk deneme için ana cadde %3–6 (üst %8), sokak %3–8 (üst %12),
      dağ bağlantısı %5–10 (üst %14). Bunlar ölçülmüş sınırlar değildir.
      Yüzde eğimi dereceye `atan(eğim / 100)` ile çevir.
- [x] Kullanıcı dağ ve tepe bağlantılarının ilk WebGPU karşılaştırmasını onayladı.
- [x] Bildirilen dar firketeleri yol sınıfına uygun yarıçapla yeniden üret.
- [x] Kullanıcı genişletilen firketeleri oyun içinde araçla denedi ve onayladı.

**Kabul.** Dağ ve tepede uzun dik sokak oluşmaz. Kotları omurga bağlar.
Contour Following referansıyla karşılaştırılır. Her sokak ağa erişir.

**Uygulama.** Merkez ve ticaret için gerçekleşmiş ana yolun %8 eğimi
aşmayan cephesi aranır. Yeni sokaklarda %12, dağdaki ana yaklaşım yollarında
%14 üst sınırı kullanılır. Yol sınıfının daha sıkı sınırı geçerlidir. İlk
uygulamada merkez hattında kazı/dolgu sınırı iç sokaklarda 1,5 m, çapraz
bağlantıda 3 m, ana yaklaşımda 4 m. Kavşak ve köprü kotları sabit kalır.
Yönlü arama teğet yaylarla ilerler. İlk koridorda yol sınıfının dönüş
yarıçapı, eğim ve kazı/dolgu birlikte sağlanamazsa daha geniş alanda yeniden
arar. Uygun ana bağlantı bulunamazsa üretilmeden raporlanır.

### PSL.4 · Parsel, bina ve teraslar

- [x] Yolun iki yanında tek sıra cepheli parsel, sokağa bakan giriş ve dik bina.
      Yol koridorunu temel yerleştirmeden önce ayır. Çakışan parseli yeniden dene.
- [x] Yalnız temel alanını düzleştir. Teras, istinat ve giriş basamağı
      `terraces.ts` üzerinden gelir. Kotlar arası merdivenli `path`, çevrede
      eş yükselti boyunca tarım terasları ve son terastan doğal zemine geçiş.
- [x] Ağaç temizliğini yerleşim arama yarıçapı yerine yol, temel ve kullanılan
      parsellerle sınırla. Aralarda doğal örtüyü koru.
- [x] 24 dünyalık matriste kalanları çöz: `mountains-1-village` ve `hills-1-town`
      temel çakışması, `valley-1-town` giriş basamağı.
- [x] Kullanıcı görsel kabulü.

**Kabul.** Bina, yol ve temel kesişimi yok. Girişler erişilebilir.
Duvar ve basamak sayıları raporlanır.

**Uygulama.** Giriş basamakları ve istinat duvarları bitmiş sokak kotuna göre
ölçülür; basamak sığmazsa bina parsel içinde geri çekilir. Sokak kotları
arasında, caddeden en az 60 m kısa kalan yerde merdivenli yaya yolu kurulur.
Yaya yolu yalnız boyanır, zemini değiştirmez. Tarım terasları yalnız tarla
rolü olan örtüde (Farmland) çıkar: yerleşim başına en çok 4 tarla, tarla
başına 3–6 şerit, doğal zemine en çok 35° şev. Orman boyası üretilen
yerleşimin içinden geçer, aşamalar bitince yalnız kullanılan parsel, temel,
basamak, yaya yolu ve meydan ağacının çevresinde açılır (3 m açık, 5 m
geçiş). Yol kendi boyasıyla ağaçsızdır, boş parsel ormanını korur. Korunan
yerleşim (`protected`) eski yarıçap açıklığında kalır. Bükük parselde temel,
önce yerleşen komşu temellere değmeyecek biçimde geri çekilir ya da küçülür.

**Bilinen sınır.** `hills-97218-village`'da iki parselin yan kenarındaki temel
karışması, bitişik yolun zeminini 17 noktada 0,3 m'den fazla oynatıyor.

### PSL.5 · Mahalle ve hane kapasitesi

- [x] §3 başlangıç nüfuslarını uygula. Bu adım PSL.1R kabulünün ardından öne alındı.
- [x] PSL.1C'nin bina ve program sayımlarına hane kapasitesini ekle. Hane
      kapasitesini bina türüyle ilişkilendir. Kamusal ihtiyaçları nüfusla,
      parsel ihtiyacını bina sayısıyla hesapla.
- [x] PSL.1C'nin tek çekirdeği yetmezse yakında yol bağlantılı ikinci çekirdek
      kur. Ortak kimliği ve toplam programı koru.

**Kabul.** İstenen ve gerçekleşen bina, hane, nüfus kapasitesi ve rol
eksikleri ayrı raporlanır. Mahalle bölünmesi ortak tesisleri çoğaltmaz.

### PSL.6 · Desenler

- [x] Organik sokaklar ve ana yola cepheli doğrusal yerleşim, arkada tarla şeritleri.
- [x] PRI.3 sonrasında ışınsal merkez, meydan, halka ve kollar. Döndürülmüş
      ızgarada yol raster'ından ada, kaldırım payı ve dikdörtgen parseller.
- [x] Karma düzende organik merkezden ızgara veya ışınsal genişlemeye
      kesintisiz bağlantı. Mahalle yoğunluğu ve sıra derinliği yerel koşullara uyar.

**Kabul.** PslPlain ve uygun diğer arazilerde desenler referanslarla
ayırt edilebilir. Hiçbiri yerel eğim kuralını aşmaz.

### PSL.7 · City

- [x] Town sonrası City seçimini editör, CLI ve brief'e bağla. §3 matrisini
      uygula. Ana ve alt merkezleri, çok haneli yapıları ve mahalleleri bağla.

**Kabul.** Mountains seçeneğinde City kapalıdır. Uygun arazide yol ağı ve
yapılaşma kapasitesi doğrulanır. Yetersiz alanda gerekçesi raporlanır.

### PSL.5–7 uygulaması ve doğrulama

- Profildeki `households` konut binasının kapasitesidir. Eski konutlarda
  varsayılan 1. Önce istenen hane, sonra bina sayısı yukarı yuvarlanır.
  Kamusal program nüfusa bağlı kalır. Sahne raporundaki `dwellings` konut
  binalarını, `buildings` meydan hariç tüm binaları sayar. `households`,
  `population`, `district` ve `unmet` ayrı alanlardır.
- İkinci çekirdek gerçekleşmiş yol boyunca aranır. İki çekirdek tek
  kimliği, parsel listesini ve programı paylaşır. Yeni mahalle geometri
  sorunlarını artırmadan açığı azaltmalıdır. City'de açık yokken de bir alt
  merkez deneniyordu. PSL.8 bunu kaldırdı: ikinci mahalle yalnız ilk
  çekirdekte bina eksik kalırsa kurulur.
- Parsel açığı kalırsa City çekirdeği de diğer yerleşimler gibi arama
  yarıçapı içinde büyür. Açık yokken Izgara ve Işınsal aramaları aynı
  geçişleri yinelemez.
- Doğrusal düzende tarla destekli örtüler uygun arka cephelerden şeritler
  üretir. Işınsal düzen ana yol çevresinde halka ve kollar kurar. Merkez
  meydanı profil programından gelir. Izgara ana yola göre döner ve yol
  kesitlerini raster üzerinde ayırır. Karma düzen organik merkezi ızgaraya
  bağlar. Dik kesimlerde düzenli sokak büyümesi kesilir.
- City düz arazide otomatik olarak karma düzeni dener. Dağlarda kapalıdır.
  Yer seçiminde bağlı alan ve iki gerçekleşmiş yaklaşım aranır. Üretilemeyen
  yerleşimler ile eksik program kalemleri ayrı raporlanır.

**Bulut ölçümü, 26 Aralık 2026.** 1 km Plain, Farmland, tohum 1, jeoloji
kapalı, göl ve nehir yok. Üç Town örneğinin her birinde 64 binanın tamamı
yerleşti, 60 hane ve 180 kişilik kapasite sağlandı. Geometri denetiminde
çakışma bulunmadı. Doğrusal örnekte iç sokak yok ve 43 arka tarla şeridi
var. Işınsal örnekte 10 sokak parçası, karma örnekte 6 organik ve 22
ızgara parçası oluştu. City Grid örneğinde 150 konut ve 21 diğer bina
yerleşti. İkinci mahallede 28 bina var. 600 hane ve 1.800 kişilik kapasite
sağlandı. 68 ızgara parçası üretildi, çakışma ve eksik rol bulunmadı.
City brief tekrarında parmak izleri ve yerleşim raporları eşleşti.
Bu sayımlar tek tohuma aittir ve PSL.8 öncesidir.

Aynı tohum ve araziyle karşılaştırma için `node tests/smoke/psl/prepare.mjs psl-city --only=PslCity`
çalıştırılır. Yeni bir çıktı adıyla `PslOrganic`, `PslLinear`, `PslRadial`,
`PslGrid` ve `PslHybrid` de seçilebilir. Her örnek bir kez daha brief'ten
üretilir ve parmak izleri ile sayımlar karşılaştırılır. Yerel WebGPU
görsel kontrolünde halka bağlantıları, meydan, kaldırım ve ada sınırları,
tarla şeritleri, karma desen geçişi ve iki merkez arasındaki yol incelenir.

### PSL.8 · Yerleşim yol ağı

- [x] Üst üste binme, yan yana gitme, dar açı ve kısa kalan uç tek ortak
      denetimde ([streetRules.ts](../../src/engine/worldbuilder/streetRules.ts)).
      Üretici sokağı kurmadan önce, testler bitmiş dünyada aynı kuralları sorar.
- [x] Karma düzen: ızgara bir çerçeve çizer, organik sokaklar onun içinde büyür.
- [x] Hiçbir binaya hizmet etmeyen uç ve sokaklar kesilir, ağ gereken en küçük
      boya iner ([streetGraph.ts](../../src/engine/worldbuilder/streetGraph.ts)).
- [x] İkinci mahalle yalnız ilk çekirdekte bina eksik kalırsa kurulur. PSL.7'nin
      City'de açık yokken de alt merkez deneme kararı kalktı (kullanıcı onayı).
- [x] Eğimli arazide sokaklar ana yoldan, sınıfın izin verdiği eğimde çapraz
      tırmanır. Contour sokaklar onlardan bir ada arayla ayrılır
      ([streetClimbs.ts](../../src/engine/worldbuilder/streetClimbs.ts)).
- [x] Uzaktaki yol, kabalaşan arazinin altında kaybolmaz
      ([roadLift.ts](../../src/render/materials/roadLift.ts)).

**Kabul.** Bitmiş ağda kural ihlali yoktur, bina sayısı düşmez. Görsel kabul
kullanıcıdadır.

**Düz arazi** (`6b1daab2`). Sekiz dünyada ihlal 0, bina sayıları önce ve sonra
aynı. City Auto örneğinde 171 bina 151 sokak ve 10.439 m yerine 31 sokak ve
3.750 m ile kuruluyor.

**Tepeler** (`fb2eedf4`). 12 eğimli dünya üretildi. İkisinde yerleşim yeri
eski kodda da bulunamıyor. Kalan onunun hiçbirinde bina sayısı düşmedi,
beşinde arttı.

| Dünya | Bina | Sokak | Kural ihlali |
|---|---|---|---|
| `hills`, City, L01'in tohumu | 171 → 171 | 1.002 → 1.474 m | 30 → 0 |
| `hills`, City, tohum 7 | 106 → 127 (171 istenir) | 741 → 1.032 m | 17 → 1 |

İlk dünyada çekirdek yarıçapı 461 → 371 m, istinat duvarı 654 → 616 oldu. Tek
kalan işaret, tohum 7'de binaya hizmet etmeyen bir sokak ucu.

Tırmanan sokağın yönü yamacın genel eğiminden (24 m) okunur, küçük tümsekleri
kazı ve dolgu karşılar. Sokaklar yaya patikasından başlamaz. İstinat duvarı yola
taşan aday, birkaç bina eksik olan adaya yenilir.

**Uzak yol** (`48ffeca1`). Arazi yaklaşık 180 m'den sonra daha kaba ızgarayla
çizilir ve tepedeki yolun üstüne çıkıyordu. Zemine oturan yol modülünün köşeleri
kameradan 100 m sonra metre başına 1,2 mm yükselir, 1080p'de yaklaşık bir piksel.
Kamera ışını boyunca çekme elendi, çünkü yolu üstündeki araç ve insanların önüne
çizerdi. Gölge, yağış siperi ve fizik değişmez. Önce tepenin arkasından görünme
riski denendi (48 bakış noktası, 150 m ve ötesi, CPU modeli):

| Göz yüksekliği | Kaybolan görünür yol | Tepe arkasından 2 pikselden fazla çıkan |
|---|---|---|
| 1,7 m | %6,8 → %0,1 | %0,02 |
| 15 m | %14,6 → %0,2 | %0,04 |
| 80 m | %19,0 → %0,2 | %0,20 |
| 400 m | %26,3 → %0,2 | %3,50 (771 noktada) |

4 pikseli aşan görünme yok. Ortografik editör görünümü bu payı almaz.

### PSL.9 · Giriş kotları

**Durum:** uygulandı (2026-12-31, `80439887`, `87931153`, `c7c17f85`). Kullanıcı görsel sonucu onayladı (2026-12-31). Hedef görseller 03, 05
(`.forge-cache/city-review/codex/targets/`).

**Neden.** `planBuilding` temelin kotunu ayak izinin altındaki doğal zeminin
ortalamasından alıyor, önündeki yolun kotuna bakmıyor. Yol dolguda ya da yarmada
geçince kapı yolun metrelerce altında veya üstünde kalıyor, farkı merdiven kapatıyor.
TestLevel'da (kasaba, 300 kişi, tohum 489) ölçülen durum:

| Rol | Bina | Kapı yolun > 1 m altında | Kapı yolun > 1 m üstünde | En uç |
|---|---:|---:|---:|---|
| Dükkân | 2 | 2 | 0 | −2,22 m |
| Geleneksel ev | 28 | 10 | 11 | −3,09 / +4,87 m |
| Apartman | 18 | 7 | 4 | −3,05 / +6,50 m |

Dükkân ile kaldırım arasında ayrıca yaklaşık 4 m genişliğinde çıplak zemin var.

**Kural.** Hedef kot, yolun gerçekleşen yüzeyinden (kapının önündeki kaldırım) okunur:

| Tür | Kapının kaldırıma göre yeri | Sığmazsa |
|---|---|---|
| Dükkân | 0 … +0,15 m, basamaksız | Arsa seçiminde elenir, sonraki uygun arsa denenir |
| Belediye, okul | 0 … +0,60 m | Merdiven, raporda |
| Ev, apartman | −0,60 … +2,40 m; içindeyse bugünkü gibi doğal zemin | Arka ya da yan dolgu / kazı 3,5 m'ye varınca durur, kalan farkı merdiven alır |

3,5 m bir kat yüksekliğidir. Yokuş aşağı parselde arkada bu kadar taş duvar görünür.
Yalnız temelin kotu değişir, PSL-K3 (doğal zemin) geçerli kalır. Duvar
yüksekliklerinden yapılan kaba hesapla yolun altındaki 18 konuttan 12'si banda giriyor,
altısında (p25, p26, p28, p29, p57, p58) yaklaşık 1–2 m'lik merdiven kalıyor. Dükkânlardan p24
yaklaşık 3,7 m dolgu ister, sınırı az farkla aşar ve başka arsaya geçebilir.

**Adımlar**

- [x] **9a Kot kuralı.** `planBuilding` kapı kotunu `roadGround`'dan alır, bandı ve
      dolgu sınırını uygular. Bant bölge profilinde rol başına ayarlanır
      (`roles[].doorLevel`), varsayılanlar yukarıdaki tablo. Kesişen temellerin ortak
      kotu (`levelOverlappingPads`) dükkânın kotunu bozmaz, komşusu ona uyar.
      Dosyalar: `buildings.ts`, `stages/buildings.ts`, `regionProfile.ts`.
- [x] **9b Dükkân arsası.** Arsa seçimi dükkân için yolla zemin arasındaki farkı da
      puanlar, 3,5 m'den fazla dolgu isteyen arsayı eler. Dosya: `landUse.ts`.
- [x] **9c Taş döşeme.** `forge.structure`'a yeni tür: `paving`. Köşe noktaları kendi
      kotunu taşır, yüzey eğimli olabilir, kenarında bordür ve etek var, üstünde
      yürünür. Malzeme World Builder'ın var olan kaldırım ve parke dokuları, yeni doku
      yok. PSL.10 da bunu kullanır.
- [x] **9d Dükkân önü.** Kaldırım ile vitrin arası döşenir. Dış kenar kaldırımı, iç kenar
      eşiği izler. Kapısı basamaksız olan dükkânda bordür düşürülmez, orası araç girişi değil.
- [x] **9e Rapor.** Yerleşim raporu rol başına bant dışında kalan kapıları sayar.

**Kabul.** TestLevel brief'inden kurulan deneme level'ında iki dükkânın da eşiği
kaldırımdan en çok 15 cm yukarıda. Bandın dışında yalnız dolgu sınırına takılan konutlar
kalıyor ve raporda yazıyor. Konut sayısı 46'nın altına inmiyor, `sceneCheck`'te yeni sorun
yok. Temel, yol ve teras dışında kot değişmiyor. Aynı brief iki kez aynı sonucu veriyor.
03, 05, 06, 09 ve 13 numaralı kameralardan önce / sonra çekimi, görsel kabul kullanıcıda.

**Sonuç.** TestLevel brief'inden `Games/ForgeEditor` `content/levels/PSL9`:

| | Önce | Sonra |
|---|---:|---:|
| Dükkân kapısı yola göre | −2,22 / −1,52 m | 0 / 0 m |
| Bant dışında konut kapısı | 27 / 46 | 5 / 46 |
| Merdiven | 35 | 18 |
| İstinat duvarı | 206 | 197 |
| 2,5 m'den yüksek duvar | 51 | 71 |
| En yüksek duvar | 3,94 m | 5,09 m |

Konut sayısı 46'da kaldı, iki kurulum aynı sonucu verdi, yeni `scene:` uyarısı yok. İki
dükkân p23 / p24'ten daha az dolgu isteyen p20 / p21'e geçti. Dükkân önü iki parça:
yolun eğimini izler, kapının önünde birleşir (`forecourt.ts`, malzemesi profilin
`paving` alanı). Yol, zeminini koridorunun bir arazi hücresi ötesine kadar korur
(`roadHold`): temelin geçiş payı kaldırımın dış kenarını eğiyordu.

### PSL.10 · Meydan

**Durum:** kapandı (2026-12-31, kullanıcı kabulü). Hedef görseller 02, 04.

**Önceki durum.** Meydan 32,1 × 19,7 m'lik düz renkli bir levha (`open.square`, kat 0). Kotu tek:
10,57 m. Önündeki yol aynı 32 m boyunca 9,56'dan 11,23'e çıkıyor. Bu yüzden meydan bir
uçta yolun 1 m üstünde, öbür uçta 0,7 m altında, arada açıkta biten duvar parçaları var.

**Kural**

- **Zemin.** Döşeme kaldırımın bittiği yerden başlar, arada toprak kalmaz. Yol boyunca
  en çok %3 eğimle yolu izler. Kalan fark düşük uçta geniş basamak ve alçak duvarla
  alınır. TestLevel'da bu yaklaşık 0,7 m, yani dört basamak. Yola bakan kenarın en az
  yarısı basamaksız açık kalır.
- **Orta boş.** Ortada en az 12 × 10 m boşluk kalır.
- **Ağaç.** 2–3 geniş yapraklı ağaç kenarlarda, döşemede bırakılan toprak göbekte. Bugünkü tek
  yerleşim ağacı bunlardan biri olur.
- **Donatı.** 3–4 bank ağaçların yanında ve ortaya dönük, girişte bir çöp kutusu, köşede
  bir lamba. Hepsi pakette var.
- **Yaya geçidi.** Meydanın karşısında kamu binası varsa onun kapısı hizasında tek geçit,
  3 m. Yol çizgilerine yeni işaret türü olarak eklenir. Kavşak ağzına ve park cebine gelmez.
- **Ölçek.** Köyde meydan küçük, tek ağaçlı ve geçitsiz. Şehirde her meydan aynı kuralla.

**Adımlar**

- [x] **10a Zemin ve kot.** Yer tutucu levhanın yerine `paving`, eğim, basamak ve duvar.
      Dosyalar: `stages/buildings.ts`, `square.ts`, `squareLayout.ts`, `build/squareCut.ts`.
- [x] **10b Ağaç ve donatı.** `settlementTrees.ts` meydan kenarına yerleştirir,
      `streetFurniture` kurallarına `square` yeri eklenir. Lamba kapı önüne gelmez.
- [x] **10c Yaya geçidi.** Yol spline'ına `crossings` alanı (`entrances` örneğiyle), çizim
      `roadMarkings.ts` ve `roadPaint.ts`'de. Kar ve aşınma öbür çizgiler gibi davranır.

**Sonuç.** Üç yerleşim de `scene:` uyarısı olmadan kuruluyor. Kasaba dünyası iki koşuda aynı.

| | Kasaba (TestLevel) | Köy | Şehir |
|---|---:|---:|---:|
| Meydan | 32,1 × 19,7 m | 27,2 × 20,6 m | 27,2 × 23,0 m |
| Yol boyunca eğim | %3,00 | %0,03 | %0,16 |
| Basamaksız cephe | %82 | %100 | %100 |
| Basamak | 3 (10 cm) | 0 | 0 |
| Ağaç / bank | 3 / 4 | 1 / 2 | 3 / 4 |
| Yaya geçidi | 1 | 0 | 1 |

Döşeme, 0,5 m arayla bakılan 8.246 noktanın hepsinde arazinin üstünde. Kasabada görünüm başına
draw 65'te kaldı, döşeme hücre parçalarıyla birleşiyor. Geçidin yanında kesik orta çizgiden kısa
bir parça kalabiliyor: desen materyalin ayarından shader'da çiziliyor.

**Kabul.** Meydana kaldırımdan basamaksız giriliyor, açıkta biten duvar ve yeşil levha
yok, üstünde yürünüyor. Köy, kasaba ve şehirde birer dünya hatasız kuruluyor. Meydanın eklediği
draw sayısı `forge stats` ile raporlanıyor. 02, 04 ve 05 numaralı kameralardan önce / sonra
çekimi, görsel kabul kullanıcıda.

**Kapsam dışı.** Cami ve kahvehane sonraki iştir. Codex'in raporu ikisini bugünkü meydana
sığdırıyor ama meydanı 58 × 36 m sanıyor, gerçek alan bunun üçte birinden az. Bu yüzden
kendi arsalarını alacaklar, meydana cephe verecekler.

### PSL.11 · İç sokaklar

**Durum:** kapandı (2026-12-31, `50eff5f6`, `9c9af02a`, `0baf399d`), kullanıcı kabul etti. Deneme level'ı
`Games/ForgeEditor` `PSL11` (`L06`'nın brief'i, 450 kişi). Kullanıcı isteği: kasaba ve şehir, yol
kenarına sıralanmış evler olmaktan çıksın. Ana yolların çevrelediği boş alan ("havuz") organik
sokaklarla dolsun. Hedef görseller `.forge-cache/city-review/psl11/` (git dışı): `target-A`, `target-B`,
`target-street`, sokak eksenleri `plan-A`.

**Bugün** (`L06`, tohum 489, 300 kişi)

- Havuz 7,4 ha. Ana yol evlerinin arkasında kalan boş iç kısım 3,1 ha. Bu iç kısmın ortanca
  eğimi 7°, %97'si sokak sınırı olan 14°'nin altında. Engel arazi değil.
- 52 binanın 36'sının parseli havuzun ana yola bakan kenarında, içinde ise tek sokak 67 m'lik
  bir çıkmaz.
- **Neden 1:** `growInnerStreets` yalnız ana yolların cephesi binalara yetmediğinde sokak açar.
  Ana yollar 300 kişiye yettiği için iç sokak ihtiyacı doğmuyor.
- **Neden 2:** PSL.8 budaması ağı, binaları alan en küçük boya indiriyor.
- **Neden 3:** Kasabanın iç sokağı 14,1 m koridorludur (iki şerit ve iki kaldırım), parseli de
  14–24 × 22–36 m'dir. Bu ölçüyle havuza eski mahalle dokusu sığmaz.

**Hedef ölçüler** (Codex'in görsellerinden, bakışla tahmin)

| | A · orta yoğun | B · eski ve sık |
|---|---:|---:|
| Yeni ev | 51 | 78 |
| Çevre yoluna bağlantı | 3 | 5 |
| Mahalle sokağı + ara sokak | 335 + 425 m | 235 + 890 m |
| Kavşak aralığı | 35–50 m | 25–40 m |
| Ada | 45 × 65 m | 30 × 45 m |
| Çıkmaz | 7 | 9 |

Öneri: kasabada A'nın sıklığı, B'nin meydandaki geçitten başlayan omurgasıyla. B'nin sıklığı
şehrin eski merkezine kalır.

**Kural**

- **Havuz.** Yol ağının çevrelediği yüzlerden çekirdeğe değenler. Çevre yolundan 40 m içeride
  en az 0,5 ha kalmalı. Havuz yoksa bugünkü üretim aynen çalışır.
- **Omurga.** Havuzu bir ya da iki kıvrımlı mahalle sokağı geçer, iki ucu da çevre yoluna bağlanır.
  Meydan varsa biri onun karşısından başlar. Hat arazinin en az kazı isteyen yolunu izler.
- **Ara sokaklar.** Omurgadan ayrılır, bir kısmı başka sokağa T ile bağlanır, bir kısmı çıkmaz
  kalır. Adalar düzensizdir, yaklaşık 0,2–0,6 ha. 60 m'den uzun düz parça ve dört kollu
  kavşak dizisi olmaz. Çıkmaz en çok 45 m, ucunda bina vardır.
- **Kesit.** Mahalle sokağı 5,5 m parke. Ara sokak 3,5 m taş, kaldırımsız.
  Araç ikisinde de yürür.
- **Parsel.** Cephe 9–14 m, derinlik 14–22 m, ev sokağa 0–1,5 m. Boşluğu bahçe duvarı kapatır.
- **Önce içerisi.** Konutlar önce havuza, kalanı ana yola yerleşir. Ana yolda dükkân, kamu binası
  ve apartman ağırlığı kalır. Şehirde aynı kural her havuza ayrı uygulanır.
- **Yeşil.** Havuzun %10–20'si koru ya da meyve bahçesi kalır. İki sokağın buluştuğu bir
  yerde tek çınarlı küçük bir genişleme olur. Çeşme modeli yok, cami ve kahve adımında gelir.

**Adımlar**

- [x] **11a Kesitler.** İki yeni yol tarifi (mahalle sokağı, ara sokak) ve profilde
      `settlementRoads.<tür>.quarter`: sokak kesitleri, ada ve parsel ölçüsü. Kavşak ağzı dar
      sokakla ana yol arasında da doğru birleşir.
- [x] **11b Havuz ve omurga.** Yeni `quarter.ts`: yüzleri bulur, giriş noktalarını seçer, omurgayı
      `curvedRoute` ile araziye oturtur. Saf ve tohumlu.
- [x] **11c Ara sokak ve ada.** Büyük adayı, istenen boya inene kadar kıvrımlı sokakla böler,
      çıkmazları ekler. `streetRules.ts` denetimi mahallenin kendi ada ölçüsüyle aynen geçerli.
      Budama bağlantı sokaklarını kesmez, yalnız evsiz ucu kısaltır.
- [x] **11d Parsel ve yerleşme.** Küçük parsel, sokağa dönen cephe, içeriden dışarıya dolum,
      bahçe duvarı. PSL.9 / PSL.12 kapı kotu ve şev kuralları ara sokakta da geçer.
- [x] **11e Yeşil ve genişleme.** Koru payı ve iç sokakların buluştuğu yerde ağaçlı köşe (`open.corner`: tek ağaç,
      iki bank, lamba, çöp kutusu). Parsel bulunmazsa köşe kurulmaz. Ada içi bahçe avlular işine kaldı.
- [x] **11f Şehir ve köy.** Şehirde geleneksel evler kadar havuz dolar. Köy profilinde `quarter` yok,
      köy eskisi gibi kurulur. Tepelik kasaba ve şehir ile düz kasabada denetlendi.

**Kabul.** `L06`'nın tohumunda havuzda en az iki çevre yolu bağlantısı var, konutların en az %60'ı
iç sokaklarda. Sokak kuralı ihlali 0, istenen bina sayısı düşmüyor, eğim sınırı aşılmıyor, Doruk
omurgadan geçiyor. Aynı brief iki kez aynı sonucu veriyor. Draw ve GPU farkı raporlanıyor.
Aynı kameradan önce / sonra çekimi, görsel kabul kullanıcıda. Deneme ayrı level'da yapılır.

**Uygulama**

- `quarter.ts` (saf planlayıcı) ve `quarterGround.ts` havuzu bulur, omurgayı, meydandan gelen bağlantıyı, koruyu
  ve ara sokakları çizer. Sokak aşaması bunu yollar kurulunca çağırır, sonuç `GeneratedSite.quarters` ve
  `GeneratedParcel.quarter`'da durur.
- Mahalleye tek haneli konutlar girer, apartman ana yolda kalır.
- Evsiz kalan ara sokak kaldırılır, yeri yeşil kalır. Böylece komşu parseller yerinden oynamaz.
- Mahallede kapı kotu sokağın ±0,1 m'sinde: dar sokakta merdivene yer yok.
- **Geleneksel ev azdır (kullanıcı, 2026-12-31).** Paylar geleneksel / müstakil / apartman: kasaba %10 / %65 / %25,
  şehir %5 / %25 / %70. Köyde %20, mezrada %30 çiftlik evi, kalanı müstakil. BK12'nin payları değişti.

**Sonuç** (`L06`'nın brief'i)

| | Önce (`PSL12`, 300 kişi) | Sonra (`PSL11`, 450 kişi) |
|---|---:|---:|
| Konut | 46 | 94 |
| Mahalle sokaklarında | 0 | 45 (%48) |
| Bina | 52 | 102 |
| İstinat duvarı | 7 | 21 |
| Görünüm başına draw | 65 | 68 |
| Üçgen (kaynak) | 1,46 M | 1,95 M |

- Bütün binalar yerleşti, sahne hatası 0, iki üretim aynı. Üretim 42 sn yerine 20–25 sn sürüyor.
- %60 ölçütü tutmadı: ana yoldaki evler kaldığı için pay %48'de. 300 kişilik kasabada
  62 konutun 49'u mahallede (%79).
- 1.500 kişilik şehirde 44 ev mahallede. Yer bulamayan konut mahallesiz 17, mahalleyle 10.
- 11e'nin paylarıyla aynı kasaba: 87 konut (56 müstakil, 22 apartman, 9 geleneksel), 27 istinat duvarı.
- Doruk'la sürüş ve GPU süresi ölçülmedi.

**Nüfus kararı (2026-12-31): 1. seçenek.** 300 kişilik kasabada 46 konut var. Havuz 50 kadar ev daha alıyor.

1. **Kasaba büyür (öneri).** Ana yoldaki evler kalır, havuz yeni evlerle dolar. Yaklaşık 95 konut,
   450 kişi. Hedef görseller böyle.
2. **Kasaba 300 kişi kalır.** Evler ana yoldan havuza taşınır, ana yolda dükkân, kamu binası ve
   birkaç apartman kalır. Bina sayısı ve çizim maliyeti artmaz.

### PSL.12 · Yola hizalı evler ve yumuşak şev

**Durum:** kapandı (2026-12-31, `dcb7866a`), kullanıcı kabul etti. Deneme level'ı `Games/ForgeEditor` `PSL12`
(`L06`'nın brief'i). PSL.11'den önce uygulandı, ondan bağımsızdır.

**Neden.** PSL.9 dükkânı kaldırımla aynı kota getirdi, konuta ise −0,6 … +2,4 m pay bıraktı. `L06`'da
46 konutun 18'inin kapısı kaldırımdan 1 m'den fazla yukarıda, önünde duvar ve merdiven vardı. Her ev
kendi düzlüğünde duruyor, evle kaldırım arasında ve evler arasında doğal tümsekler kalıyordu. Kullanıcı
isteği: arazi yol boyunca yola uysun, evin arkası doğal araziye yumuşak geçsin, duvar gerekmesin.

**Kural**

- **Kot.** Ev ve apartmanın kapısı kaldırımın en çok 0,6 m altında ya da üstünde. Dükkân ve kamu
  binası PSL.9'daki gibi. Yan yana duran ve arası dik kalan iki ev, kendi payları içinde birbirine yaklaşır.
- **Şev.** Genişlik seçilmez: zemin temelden uzaklaştıkça %40'a (22°) varan bir eğimle doğal kota
  yaklaşır, değdiği yerde biter. Fark küçükse birkaç metre, 4 m ise yaklaşık 15 m. 14 m'den sonra eğim
  %60'a kadar artar, dik yamaca da kavuşur. Dibi ve tepesi yuvarlak, eğimi yer yer %15 oynar.
- **Komşu ve yol.** Şevler iki temel arasında tek rampada birleşir. Yolun kotu değişmez, şev yolun
  karşısına geçmez.
- **Sınır.** Temel kenarında en çok 4,5 m kazı ya da dolgu. Daha fazlasını isteyen arsa son sıraya düşer,
  ev başka arsaya geçer. Boş arsa yoksa yine kullanılır, kalan farkı merdiven alır ve raporda yazar.
- **Duvar.** Yalnız komşu ya da yol şeve yer bırakmadığında, zemin 33°'den dik kalırsa.
- Arazi sürümü 3 dışındaki dünyalar ve sokağı olmayan binalar eskisi gibi. Meydan kendi kuralıyla (PSL.10).

**PSL.11 ile ilişkisi.** İç sokak evleri aynı kurala girer. Orada parsel 14–22 m derin olduğundan arka
arkaya gelen iki evin şevi ortada birleşir; iki sokak arasındaki kot farkı büyükse duvar çıkabilir.
PSL.11 omurga ve ada seçerken bunu ölçmeli. PSL.11'in `L06` sayıları bu adımdan öncedir.

**Adımlar**

- [x] **12a Şev.** `terrain/padBanks.ts`: temelin çevresinde izin verilen en yüksek ve en alçak kot.
      `TerrainPad.bank`, tarifte `pads[].bank`.
- [x] **12b Kot ve komşu.** `doorLevel.ts` payı, `banks.ts` komşu kotları.
- [x] **12c Duvar ve basamak.** İstinat duvarı ve giriş, şevden sonra kalan zemine göre planlanır.
- [x] **12d Arsa.** Fazla kazı isteyen arsa konut için de son sıraya düşer (`landUse.ts`).

**Sonuç.** Aynı brief'ten:

| `L06` | Önce | Sonra |
|---|---:|---:|
| Konut | 46 | 46 |
| Pay dışında kapı | 5 | 0 |
| Kapısı 1 m'den fazla yukarıda ya da aşağıda | 20 | 0 |
| Merdiven | 22 | 0 |
| İstinat duvarı | 199 | 7, hepsi meydanda |
| Level'daki aktör | 582 | 363 |

p3 boş kaldı (7 m kazı istiyordu), evi başka arsaya geçti. Diğer dünyalar: tepelik şehir (172 bina)
dört konut duvarı ve pay dışında yedi apartman kapısı (en çok 1,4 m aşağıda, 2,3 m yukarıda), düz şehir
sıfır duvar, `L01`'in köyü tek konut duvarı.

**Bilinen sınırlar.** Boş arsanın önündeki yol yarması eskisi gibi dik kalır. Meydanın arka ve yan
duvarları durur.

### PSL.13 · Bitişik çarşı

**Durum:** kapandı (2026-12-31, `00655ed4`), kullanıcı kabul etti. Deneme level'ı `Games/ForgeEditor` `Bazaar`
(`L06`'nın brief'i, 450 kişi). Hedef görseller `.forge-cache/city-review/bazaar/` (git dışı).

**Neden.** Kasabanın üç dükkânı birbirinden kopuk evlerdi, aralarında çit ve çimen kalıyordu.

**Kural**

- **Sıra tek roldür.** `building.commercial.row` (`attached`) ana yolda, merkeze yakın 44–56 m cephe alır ve birkaç
  parseli birleştirir. 600 kişiye bir sıra. 300 kişinin altındaki yerleşimde ayrı dükkânlar kalır (150 kişiye bir).
- **Duvar duvara.** Cepheler yolu düz parçalarla izler ve köşelerini paylaşır. Yan duvar kör, mahya sokağa paralel.
  Aynı bina yan yana gelmez.
- **Kot.** Her dükkân kendi kapısının önündeki kaldırımla aynı kotta. Kot farkı ortak duvarın altında kalır.
- **Geçit.** 34 m'den uzun sırada arkaya 3 m'lik döşemeli geçit açılır. Köşe binası geçide ya da sıranın sağ ucuna
  gelir, vitrini ve kapısı yana döner.

**Adımlar**

- [x] **13a Üretici.** Tarifte `attached` (sol, sağ, iki yan) ve kapısız cephe (`door: none`). Pakette dört bina: tek
      katlı dar dükkân 5,4 m, iki katlı 7,8 m, üç katlı 10,2 m, köşe 8 m.
- [x] **13b Sıra.** `shopRow.ts` parçaları seçer ve dizer, `forecourt.ts` geçidi döşer, `squareCut.ts` altındaki araziyi keser.
- [x] **13c Program.** Profil kuralında `belowPopulation`, rolde `attached`.

**Sonuç.** `L06`'da yedi dükkân ve bir geçit, belediyenin yanında. Bütün konutlar yerleşti, çarpışma 0. Görünüm başına
draw 68'den 74'e çıktı (iki prototip fazla). 1.500 kişilik şehirde üç sıra, 18 dükkân, yer bulamayan konut 0.

**Bilinen sınırlar.** Sıranın sol ucu pencere açılmamış düz duvar: sol köşe binası beşinci prototip olurdu, kasaba
20 prototip sınırında. GPU süresi ölçülmedi. Arka avlu boş, sıradaki iş.

### PSL.14 · Avlular

**Durum:** plan ve hedef görseller onaylandı (2027-01-01). 14a uygulandı, görsel kabul açık. Hedef görseller ve çekimler
`.forge-cache/city-review/yards/` (git dışı): `target-y1` … `target-y5`, yan yana `compare.jpg`.

**Neden.** Çitin içi ile dışı aynı çayır. Kapıdan eve yol yok, çarşının arkası boş çimen.

**Bugün** (`L06`'nın brief'i, 450 kişi, 65 çitli bahçe)

| | Ana yolda 31 | İç sokakta 34 |
|---|---:|---:|
| Parsel, ortanca | 574 m² | 226 m² |
| Evin 1,5 m çevresi dışında boş alan, ortanca | 383 m² | 86 m² |
| Evin arkasında kalan derinlik, ortanca | 12 m | 4,4 m |
| Bahçe kapısı olan | 29 | 30 |
| 2 × 4 m bostana yer (eğim < %15) | 24 | 17 |
| Meyve ağacına yer | 31 | 25 |
| 3 × 4 m çardağa yer (eğim < %20) | 25 | 16 |
| Hiçbirine yer yok | 0 | 9 |

- Alan satırlarının ortancası müstakil evlerindir.
- Ana yolda çit ile ev arası 5 m kadar, iç sokakta 1,5 m.
- Kapıdan eve giden hat çoğunlukla yumuşak, ama 59 kapının 13'ünde bir metresi %25'ten dik (en çok %45).
  Yol kenarı kotunu koruduğu için fark son metrelere sıkışıyor.
- Altı bahçenin kapısı yok: çitin önünde engel kaldığı için açıklık olarak duruyor.
- Çarşının arkasında 13 m derin, 842 m² boş alan var. Eğimi ortanca %13, yarıdan çoğu %15'in altında. Şehirdeki üç
  sıranın arkası 17–23 m.
- Mahallenin içinde 2,7 ha sahipsiz zemin kalıyor. Evlerin sırtını döndüğü, 1.600–2.400 m²'lik dört parça bahçe olur.
  Daha büyük ikisi (1 ha ve 0,6 ha) çayır ve koru olarak kalır.

**Kural**

- **Arazi değişmez.** Teras, kesme ve istinat duvarı yok. Her şey PSL.12'nin bıraktığı zemine oturur, sığmayan konmaz.
- **Yol.** Her kapıdan eve 1,2–1,5 m. Bir kısmı sıkışmış toprak, bir kısmı yassı taş. Bir metresi %25'ten dikse
  oraya 2–4 alçak taş basamak gelir. Kapısı olmayan bahçede yol açıklıktan başlar.
- **Ev çevresi.** 0,8–1,5 m basılmış toprak, kenarı net. Çite kadar kısa çim: uzun ot, çiçek ve çalı girmez.
- **Bahçe içeriği.** Her 10 bahçenin yaklaşık 6'sında 1–2 meyve ağacı, 3'ünde tek bostan, 1–2'sinde çardak, kalanında yalnız
  yol ve çim. `L06`'da yaklaşık 38 ağaçlı, 19 bostanlı, 9 çardaklı bahçe. İç sokakta bahçe başına en çok bir öğe. Yan yana iki
  bahçe aynı takımı almaz.
- **Yer.** Bostan en düz yere, çitten 0,5 m içeri. Ağaç duvar ve çitten en az 1,5 m uzağa. Çardak evin yanına.
- **Çarşı avlusu.** Sıranın arkası boyunca 10–13 m toprak zemin. Geçidin döşemesi dükkânların arkasında şerit olarak
  sürer. Bir gölge ağacı ve bank, iki üç kasa yığını, bir çardak, dış kenarda alçak ahşap çit. Ortası boş kalır.
  Dükkânların arkasına kapı eklenmez (yeni prototip olurdu).
- **Ada içi bahçe.** Dört parçanın her birinde seyrek sıralı 6–10 meyve ağacı ve en yakın sokağa toprak patika.
- **Şehir ve köy.** Aynı kural. Apartman ön bahçesi bu işte yok.

**Gereken modeller.** `content/packs` içinde meyve ağacı, asma ve sebze tarifi yok, doğrulandı.

| Model | Kaynak |
|---|---|
| Meyve ağacı, 3–4 m | Yeni `treerecipe`, `anatolian-town` paketinde. Üretici çiçek, meyve ve mevsimi zaten biliyor (Hawthorn, Dogwood). İki tür (elma, erik), ikişer prototip |
| Bostan, 2 × 4 m | Çimen üreticisine sıra düzeni eklenir. Üç ürün: lahana / marul, sırığa sarılmış fasulye, pırasa / soğan |
| Çardak iskeleti, kasa yığını | `propRecipe`'ye iki yeni tür |
| Asma | Önce ağaç üreticisiyle denenir: ince gövde, çardağın üstünde yassı taç |
| Gölge ağacı, bank, çit, döşeme | Pakette var |

Games/ProcTreeGen'de (2.17.1, MIT) elma, erik, kiraz ve 32 ürün var, üzüm asması yok. Bunlar biçim için referans, ilk seçenek
kendi üreticimiz: mevsim, kar ve rüzgâr davranışı hazır geliyor. Bina prototipi sayısı değişmez.

**Adımlar**

- [x] **14a İnce boya.** Brief'te `yards: 1` açar, taşımayan eski dünyalar aynı baytlarla kurulur. Yeni rastgele dünyalarda
      14b'den beri varsayılan. Görsel kabul alındı (2027-01-01).
      - Çokgenler yol yüzeyi dosyasında durur (`RoadGround.areas`, `groundAreas.ts`, `createPolygonRegion`). Çizim ve bitki aynı
        kaynağı okur. Alanların çizildiği bölge yolun bölgesidir: yol öncesi zemin → avlu → yol.
      - 2 m boya uzak görünüm için bütün boyalardan sonra yazılır ve geri alma farkı yol kaydına girer. Böylece yol noktaları avlu yüzünden
        2 m'ye düşmez: bina çevresinde boyası korunmuş nokta 1.099 → 651. Kalanı yoldan sonra çalışan orman karışımı ve parsel
        açmadan geliyor, bütün yollarda eskiden beri var.
      - Elle boyama ince sınırı yalnız dokunduğu yerde kaldırır. Boyu 1 m'yi geçen bitki alanlardan 1,5 m uzak durur.
      - Bina zemini (bahçeli evde 0,8–1,2 m, diğerlerinde temelin kendisi) ve 59 kapı yolu kasabaya yayıldı. Kapısı olmayan altı bahçe, bostan
        ve basamak 14b'de.
      - **Ölçüm** (`Courtyards`, `Bazaar`'a karşı): kenar hatası bütün kasabada ortanca 1 cm, p95 1 cm, tek bir yerde en çok 15 cm (2 m
        boyada 74 / 118 / 243 cm). Boya sayfası worker'da 5,0–6,3 → 6,1–7,0 ms. GPU `high` 1080p dört pozda −0,2 … +0,2 ms,
        bahçenin dibinde +0,56 ms (çıplak toprağın yerine ot geldi). Draw 74, kaynak üçgen ve 504 aktör aynı.
      - **Kar:** rengi ince boyadan, kalınlığı 2 m boyadan okunur. Kasabanın bütün katmanları karı tam tuttuğu için fark çıkmaz.
- [x] **14b Bahçe planı.** `yards.ts` saf ve tohumlu plan, `stages/yards.ts` çitlerden sonra çalışan aşama. Görsel kabul alındı (2027-01-01).
      - **Yol:** kapının ortasından ev kapısına, 1,2–1,5 m, hafif kavisli. Kapısı asılamayan altı bahçede yol çitte bırakılan açıklıktan
        başlar. Taş yol (`paving.path` malzemesi, `structure:paving`) yalnız 3 m'den uzun yolda: kısa yolda tek başına yama gibi duruyor.
      - **Basamak:** 1 m'de %25'ten dik kesimlerde `structure:steps`. Dik ön bahçelerde basamak 3–6 çıkıyor (en çok 0,85 m), altı basamaklı dördünde ve bir beş basamaklıda zemin basamak arkalarında 7–14 cm üste çıkıyor. Binanın
        kendi merdiveni olan iki bahçede ikinci takım kurulmaz.
      - **İçerik:** yedi set (bir ya da iki ağaç, bostan, çardak, boş). Payının en gerisinde kalan set önce gelir, bitişik bahçe aynı
        seti almaz, sığmayan set atlanır. İç sokakta en çok bir öğe. Bostanın toprağı şimdiden boyanır, ağaç ve çardağın yalnız yeri belli.
      - **Çim:** bahçe parsellerinde yalnız 20 cm'den kısa bitkiler (`RoadGround.lawns`, `FoliageTypeParams.low`).
      - **Zemin yüksekliği:** aşama 2 m ızgarayı değil, yol şevinin 0,25 m'lik çizilen ve üstünde yürünen hâlini okur. Uzun döşeme
        şeritlerinin üçgenleri artık yakın köşeleri birleştirir; taşların zemine gömülmesi 11 cm'den 1 cm'nin altına indi.
      - **Sonuç** (`Courtyards`): 65 bahçenin 65'inde yol, 12'si taş, 19'unda basamak; 37'sinde ağaç, 16'sında bostan, 7'sinde çardak,
        15'i boş. Draw 74, üçgen 1,69 M, 540 aktör (`Bazaar` 504). GPU `high` 1080p beş pozda `Bazaar`'a göre −0,2 … −1,0 ms (kısa çim).
        Aynı brief iki kez aynı baytlar; `Bazaar`'ın brief'i aynı araziyi ve yerleşimi veriyor.
- [x] **14c Modeller.** Modeller üretildi (`anatolian-town` paketi `plants/` ve `props/`), model görünümü kabul edildi (2027-01-01) ve
      14b'nin yerlerine kondu. Bahçelerdeki görünüm de kabul edildi (2027-01-01).
      - **Meyve ağacı:** elma ve erik, ikişer prototip, 3,5–3,8 m; LOD 0 12,7–19,7 bin, LOD 1 1,7–2,8 bin üçgen ve impostor.
      - **Bostan:** çimen üreticisinde üç yeni biçim (`grassGarden.ts`): lahana, sırık fasulyesi, pırasa; bir bitki 4 × 2 m'lik bütün
        yatak. LOD 0 4,8–6,0 bin, LOD 1 650–840 üçgen. Kışın sebzeler kalkar, fasulyenin sırıkları kalır.
      - **Asma:** ağaç üreticisinde yeni iskelet (`habit: "vine"`, `trellisSkeleton.ts`). Köşe direğine tırmanır, çardağın üstünü örter,
        saçaktan sarkar. LOD 0 9,5 bin, LOD 1 1,2 bin üçgen.
      - **Çardak** 4 × 3 m, 2,35 m, 368 üçgen, dört direk çarpışma kutusu; **kasa yığını** 688 üçgen.
      - Model sahnesi `Games/ForgeEditor` `PSL14Models` (`tools/psl14/level.ts`).
      - **Yerleştirme** (`gardenModels.ts`): bölge profilinin `gardens` listesi tarifleri verir, her tarif sırayla kullanılır. Bostan eğime
        yatar, çardak dik durur. Zemini kendi düzleminden ayrılan yer seçilmez (bostanda 8, çardakta 15 cm); çardağın eğim sınırı %12.
      - **Sonuç** (`Courtyards`): 21 elma, 20 erik, 16 bostan (5 lahana, 5 fasulye, 6 pırasa), 7 asmalı çardak; 611 aktör, draw 75. Zemin
        bostan düzleminin en çok 2, çardak tabanının en çok 9 cm üstüne çıkıyor. GPU `high` 1080p `Bazaar`'a göre yedi pozda −1,55 … +0,13 ms.
        Kare CPU'su ~+1,0 ms (14b'de ~+0,3): bitki türü başına ayrı batch. Ölçüm, iki yer düzeltilmeden hemen önce alındı.
        Aynı brief iki kez aynı baytlar; `Bazaar`'ın brief'i aynı 504 aktörü veriyor.
- [x] **14d Çarşı avlusu.** Görsel kabul alındı (2027-01-01). `rearYard.ts` saf plan, `stages/yards.ts` geçidi olan her sıraya uygular.
      - **Zemin:** arka duvarlardan parsel sınırına kadar (en çok 15 m) ince boyalı toprak, çit dibinde 0,4–2,4 m düzensiz çim. Arazi
        değişmez; `Courtyards`'ta avlu zemini bir uçta 2 m yükselir, öbür uçta 1,8 m alçalır.
      - **Döşeme:** duvarların arkasında en derin dükkânın 1,5 m ötesine kadar taş şerit. Geçitte onun kotuna çıkar, iki yana %15 eğimle
        zemine iner. Gömülen pay %0,1, en çok 2 cm.
      - **Öğeler:** çardak ve gölge ağacı yeterince düz yere, bank ağacın dibine, kasalar dükkânların duvar ucuna. Geçidin önü 5 m boş.
        Çit komşu bahçenin çitini ikinci kez kurmaz. Modeller bölge profilinin `gardens` listesinden.
      - **Sonuç** (`Courtyards`): 620 aktör, draw 76, üçgen 1,70 M. GPU `high` 1080p altı pozda `Bazaar`'a göre −1,66 … +0,17 ms, kare
        CPU'su +0,8 … +1,3 ms. 1.500 kişilik şehirde üç sıranın üçünde de avlu, köyde sıra olmadığı için yok. Aynı brief iki kez aynı baytlar;
        `Bazaar`'ın brief'i aynı 504 aktörü veriyor.
- [ ] **14e Ada içi bahçeler.** Parçalar `GeneratedSite.quarters[].greens` değil: hiçbir parsele, yola ya da yeşile ait olmayan zemin.
      `Courtyards`'ta dört parça ölçüldü: 2.694 m² (183, −108), 2.404 m² (110, −129), 2.379 m² (171, −200), 1.629 m² (94, 28);
      ortanca eğim %12–18. 1 ha'lık (192, −24) ve 0,6 ha'lık (109, −282) parça çayır ve koru kalır.
- [ ] **14f Denetim.** Kasaba, şehir ve köy. Deneme level'ı `Games/ForgeEditor` `Courtyards`.

**Kabul**

- Kapısı olan her bahçede yol var, `sceneCheck`'te yeni sorun ve çarpışma yok. Yerleşim raporu bahçe öğelerini sayar.
- İnce boyanın kenarı yakında çokgenden en çok 10 cm sapar. Bina zemini yol kenarını 2 m'ye düşürmez.
- 87 konut, 7 dükkân, 20 prototip ve 16 istinat duvarı aynı kalır. Aynı brief iki kez aynı sonucu verir.
- Görünüm başına draw 74'ten en çok 94'e çıkar. GPU artışı `high`'da en çok 0,5 ms. İkisi de ilk hedef, 14a ve 14c ölçümünden sonra
  kesinleşir.
- `y1`–`y8`, `b5` ve `d1` kameralarından önce / sonra çekimi. Görsel kabul kullanıcıda.

**Taban.** `Bazaar`: 74 draw, 1,69 M kaynak üçgen, 504 aktör. GPU süresi uygulamadan önce aynı pozlarda ölçülür.

**Kapsam dışı.** İnce geometri. Temel, kapı ve bahçe girişindeki kot hatası ölçüldü, [Yüzey.12](FORGE_WEBGPU_REBUILD_PLAN.md#yuzey-12)'de.

### Şehir görünümü · sonraki sıra

Kullanıcı kararı (2026-12-31): giriş kotları → meydan → iç sokaklar → bitişik çarşı →
avlular → cami ve kahve; apartman ön bahçesi, park cebi ve donatı dizilişi sona. Merkezde
yolun daraltılması karar bekliyor, kabul edilmiş yol genişliklerini değiştirir.
Kaynak: TestLevel çekimleri üzerinden Codex incelemesi (`.forge-cache/city-review/`, git dışı).

### Ertelenenler

Köşe parseli (iki sokağa bakan bina), park iç düzeni, otopark,
yükleme alanı ve otobüs cebi bina planıyla birlikte ele alınır.

## 5. Teknik notlar

Hedef akış doğal arazi ve su → topoğrafya → PRI.3 ağ iskeleti → yer seçimi →
desen → cadde ve sokaklar → cephe ve parsel → temel, bina ve teras → çevre.
PRI.3 gelene kadar mevcut Prim ve çıkışlar kullanılır. Brief bir kez yazılır.
Aynı girdilerle tekrar üretim kararlı olmalıdır.

PSL.1C, mevcut yol ve yer seçiminden sonra, yol ve temel zemine
uygulanmadan önce çalışır. Parsel ve program değerlendirmesi bitmiş
sahnenin kullandığı kuralları paylaşır. Ek sokaklar ve çekirdek seçimi
üretilen veriye girer. PRI.3 ağ iskeletinin sırası PRI-K16'da kalır.

Plan XZ düzleminde büyürken her adımda zemini örnekler. Önceden çizilmiş
düz sokakları dik yamaca doğrudan yansıtmak boyuna eğimi garanti etmez.
Kalıcı değişiklikler yalnız gerçek inşaat alanında yapılır. Araziyi karşılaştırırken
tohum, su, jeoloji, kamera ve diğer girdiler sabit tutulur. Önce makro yükseklik,
ardından jeoloji ve su dahil doğal yüzey ile bitmiş yüzey ayrı değerlendirilir.
Performans kabulü ayrı ölçüm gerektirir.

## 6. Referans görseller

`C:\Users\emret\Desktop\Referans Görseller\roads\Yerleşim Desenleri` (depoda
değil; lisansı belirsiz web görselleri, yalnız referans):

- **Contour Following:** serpantin ana yol omurga; farklı kotlarda eş
  yükselti boyunca sokaklar, her birinde bir ya da iki sıra ev; istinat
  duvarlı teraslar; kotlar arasında dik merdivenli yaya yolları; çevrede
  tarım terasları.
- **Linear:** tek ana yol, iki yanında ev dizisi, arkada yola dik uzun ve dar
  tarla şeritleri.
- **Radial:** merkezde meydan / döner kavşak, ışın yollar ve halkalar.
- **Grid:** döndürülmüş düzenli adalar.
- **Organic:** sık, düzensiz, dar sokaklar; tepe yerleşimi, sırtında kale,
  çevresini dolanan yollar.
- **Hybrid:** organik eski çekirdek ve çevresinde düzenli genişleme.

## İlerleme kaydı

| Tarih | Not |
|---|---|
| 2026-12-13 | Plan açıldı (v0.1). Kullanıcının `mountains` + iki kasaba gözlemi kodla açıklandı (§1.1: rastgele merkez, yerleşim korumasında dağın `lift` dahil sıfırlanması, ~300 m bant). Kararlar PSL-K1…K8 kullanıcı tarafından kapatıldı (ayrı belge, sığmayan yerleşim uzar → mahalle → rapor, düz arazide desen pencerede, önce çukur ve dağda eş yükselti). Bina planı §7.3'ün yerleşim eksikleri ve PRI-K12'deki ızgara / ışınsal desen bu plana geçti. Kod değişmedi. |
| 2026-12-14 | PSL.0 ve PSL.1 (`6af1533c`) için aşağıdaki ölçümler ve 64 çekim kaydedildi. Görsel kabul açık. |
| 2026-12-14 | v0.3. Kullanıcı yapay yükseltiyi reddetti. İlk kasabanın doğu kılavuzunda 235–355 m arasında doğal kot 141,1 → 180,3 m iken PSL.1 makro yüzeyi 152,4 → −0,2 m. Yol bandı dağın yüksekliğini sıfırlarken yerleşim filtresi merkezde geri getiriyor. PSL-K2…K7 revize edildi, K9 ve PSL.1R eklendi. |
| 2026-12-14 | PSL.1R (`15bfef83`) uygulandı. Dağda yol ve temel geçişleri dışında kot değişmedi. Dört dünya için karşılaştırma hazırlandı. |
| 2026-12-14 | Kullanıcı PSL.1R doğal zemin sonucunu onayladı. v0.4 ile başlangıç nüfusları güncellendi (`7f4f5a49`). Sıradaki iş PSL.2. |
| 2026-12-14 | Kullanıcı PSL.1C'yi PSL.2 öncesinde onayladı. v0.5 tek çekirdekte kapasiteyi PSL.1C'ye alıyor. PSL.3 eğimli bağlantılara, PSL.5 hane kapasitesine ve ikinci çekirdeğe odaklanıyor. |
| 2026-12-14 | PSL.1C (`037180b2`) dört ova kasabasında, mezrada, köyde ve vadide hedef programı tamamladı. Tepede 16/60, dağda 4/60 konut yerleşti. Kullanıcı aynı kameralı WebGPU karşılaştırmasını onayladı. Sırada PSL.2 var. |
| 2026-12-14 | PSL.2 doğal yüzey analizi ve yerel plan seçimi uygulandı. Dağ referansında 36, 112 ve 36 m uzunluğunda üç eş yükselti sokağı oluştu. En dik düğüm arası kesim 1,68°. 1.050.625 arazi noktasında yol ve temel etki alanları dışında kot farkı 0. Aynı brief'in tekrarı aynı yerleşim raporu, spline, yerleştirme ve arazi parmak izlerini verdi. Görsel karşılaştırma `.forge-cache/psl/psl2-compare.html`. Önceki çekimlerin nüfusları ve kameraları kullanıldı. Güncel 180, 75 ve 24 kişilik varsayılanlar ayrı sahnede. Görsel kabul açık. |
| 2026-12-14 | Kullanıcı PSL.2 görsel karşılaştırmasını onayladı. Sıradaki iş PSL.3. |
| 2026-12-14 | PSL.3 dağ ve tepe denemesi. Yolun çizilen merkez hattındaki en büyük yaklaşım eğimi dağda %58,17 → %14,03, tepede %37,01 → %12,00. Dağda ikinci kasabanın çapraz kolu 158,04 m, en dik kesimi %12, en dar dönüşü 19,68 m. İki sahnede de gerçekleşmiş tüm iç sokaklar ana ağa bağlı. Ana yol sınıfının dönüş sınırının altında kalan kesimler raporlandı. Dağda ölçülen 1.050.625 noktada yol ve temel etki alanları dışında kot farkı 0. Görsel inceleme `.forge-cache/psl/psl3-compare.html`. |
| 2026-12-15 | Kullanıcı PSL.3 görsel sonucunu onayladı ve araçların dönemediği dar firketeleri işaretledi. Teğet yaylarla yeniden çözülen yaklaşım yollarında en küçük merkez hattı yarıçapı dağda 4,65 → 31,49 m, tepede 4,89 → 15,27 m. Altı yaklaşım da yol sınıfı sınırını sağladı. Vadi testinde kapasite denemeleri mevcut çekirdekte de çalışıyor. Köy 45 parselde 40 konutu yerleştiriyor, mezra 12 parsele ulaşıyor. İki eski parsel kontrolü geçti. Geniş dönüşler `.forge-cache/psl/psl3-wide-turns.html`. |
| 2026-12-15 | Kullanıcı genişletilen firketeleri araçla deneyip onayladı. PSL.3 (`c75f3f66`) kapandı. Sırada PSL.4 var. |
| 2026-12-16 | PSL.4 uygulandı: sokak koridoru (`d2794622`), giriş basamakları (`4afe268b`), merdivenli yaya yolu (`5f59fb4b`), tarım terasları (`c0988f22`), ağaç temizliği (`9dfe90a1`). 24 dünyada, orman ve Farmland örtüsünde bina sayıları dilim A ile aynı, bilinen üç kalan dışında sahne sorunu yok. Üç dünyada terasların etki alanı dışında değişen nokta 0. Ölçülen 14 orman dünyasında ve öbür üç örtünün üçer dünyasında yol, temel, kullanılan parsel, basamak ve yaya yolunda ağaç yok. Eski dairesel açıklık `hills-41-town`'da temellerin üstünde 10, parsellerde 39 orman bitkisi bırakıyordu. İlgili 591 test geçti. Çekimler `.forge-cache/psl/psl4b-s2` ve `psl4c-s1`. Görsel kabul açık. |
| 2026-12-16 | Kullanıcı PSL.4 görsel sonucunu onayladı. Kalan üç kayıt çözüldü (`6a7dd9aa`): temeller komşu temelden kaçınıyor, başka yolla birleşen yol ucu yanındaki temelin girişi sayılmıyor. 24 dünyada sahne sorunu 0, bina sayıları değişmedi. PSL.4 kapandı. Sırada PSL.5 var. |
| 2026-12-26 | v0.12 · PSL.5–7 için hane kapasitesi, yol bağlantılı mahalle, desenler ve City eklendi. Görsel kabul bekleniyor. |
| 2026-12-26 | v0.13 · Tepelik 2 km dünyada City 150 apartmandan 65'ini kuruyordu, çünkü çekirdek büyümesi City'de kapalıydı. Büyüme açıldı. Aynı brief'te Auto ve Izgara 171/171 bina kuruyor, çekirdek 238 → 461 m. İstinat duvarı Auto'da 335 → 654. Görsel kabul açık. |
| 2026-12-27 | v0.14 · PSL.8 yerleşim yol ağı: ortak sokak kuralları ve budama (`6b1daab2`), tırmanan sokaklar (`fb2eedf4`), uzak yol (`48ffeca1`). İkinci mahalle yalnız bina eksikse kurulur, PSL.7'nin alt merkez kararı değişti. `src/engine/worldbuilder` ve `tools/world` testleri 591/591 geçti. Kullanıcı görsel sonucu onayladı. |
| 2026-12-31 | v0.15 · Kullanıcı şehir görünümünü geliştirmek istedi. TestLevel'da 48 dükkân ve konutun 19'unun kapısı yolun 1 m'den fazla altında, 15'i 1 m'den fazla üstünde ölçüldü. PSL.9 ve PSL.10 yazıldı, kod değişmedi. |
| 2026-12-31 | v0.16 · PSL.9 uygulandı: kapı kotları, dükkân arsası, `paving` türü, dükkân önü, rapor. İki dükkân yolla aynı kotta, bant dışında kalan konut kapısı 27'den 5'e indi. Görsel kabul açık. |
| 2026-12-31 | v0.17 · PSL.9 kabul edildi. PSL.10 uygulandı: yolu izleyen döşemeli meydan, basamak, ağaç göbekleri, bank, çöp kutusu, lamba ve belediye kapısı hizasında yaya geçidi. Görsel kabul açık. |
| 2026-12-31 | v0.18 · PSL.10 kabul edildi. Kullanıcı ana yolların çevrelediği boş alanın organik sokaklarla dolmasını istedi. PSL.11 yazıldı, `L06`'da havuz ölçüldü, hedef görseller üretildi, kod değişmedi. |
| 2026-12-31 | v0.19 · PSL.12 yazıldı ve uygulandı: konut kapısı kaldırımın ±0,6 m'sinde, evin çevresi duvar yerine yumuşak şevle araziye bağlanıyor. `L06`'da istinat duvarı 199'dan 7'ye, merdiven 22'den 0'a indi. Görsel kabul açık. |
| 2026-12-31 | v0.20 · PSL.11 uygulandı: ana yolların çevrelediği alan eski mahalleyle doluyor. Kasaba 450 kişi, `L06`'da konut 46'dan 94'e çıktı, 45'i iç sokaklarda, draw 65'ten 68'e. Görsel kabul ve çınarlı genişleme açık. |
| 2026-12-31 | v0.21 · PSL.11 kabul edildi, geleneksel ev payı azaltıldı, ağaçlı köşe eklendi. PSL.13 bitişik çarşı yazıldı ve uygulandı: `L06`'da yedi dükkân ve bir geçit, draw 68'den 74'e. Görsel kabul açık. |
| 2026-12-31 | v0.22 · Kullanıcı PSL.13'ü kabul etti. Sırada avlular var. |
| 2026-12-31 | v0.23 · Kullanıcı PSL.12'yi kabul etti. |
| 2027-01-01 | v0.25 · Kullanıcı PSL.14 planını ve hedef görselleri onayladı. 14a uygulandı: bina çevresi ve kapı yolları ince boyayla çiziliyor. Görsel kabul açık. |
| 2027-01-01 | v0.26 · Kullanıcı 14a görünümünü kabul etti. 14b uygulandı: her bahçenin yolu, basamakları, kısa çimi ve öğe planı; yeni rastgele dünyalarda avlular varsayılan. Görsel kabul açık. |
| 2027-01-01 | v0.27 · Kullanıcı 14b görünümünü kabul etti. 14c modelleri üretildi: elma, erik, üç bostan, asma, çardak, kasa yığını. Görsel kabul açık. |
| 2027-01-01 | v0.28 · Kullanıcı 14c modellerini kabul etti. Modeller bahçelere kondu: 41 meyve ağacı, 16 bostan, 7 çardak. Görsel kabul açık. |
| 2027-01-01 | v0.29 · Kullanıcı bahçelerin görünümünü kabul etti, 14c kapandı. 14d uygulandı: geçitten girilen çarşı arka avlusu, görsel kabul alındı. |

Son ölçümde iki referansın iç sokakları ve çapraz kolları ana ağa kotuyla
bağlandı. Yol ve temel koridorları dışında kot farkı 0. Yeni güzergâhlarla
dağdaki iki kasabanın konut sayısı toplam 8'den 2'ye düştü. Tepe köyü 7'den
17'ye çıktı.

Vadi karşılaştırmasında geniş tabandaki köy 60 konuta ulaştı (PSL.1R'de 27).
Dar kesimdeki kasaba doğrusal kaldı ve 200 konut talebinin 63'ünü karşıladı
(PSL.1R'de 99). Konut açığı raporda yer alıyor.

### PSL.0 → PSL.1 · 14 Aralık 2026

Dört dünya 2 km, tohum 1, orta dağ, orman, `exits`, arazi v3 ve otomatik
jeoloji v5 kullanır. Yalnız vadide bir nehir var. Taban `2097804d` üzerine
ölçüm eklendiğinde, son koşu `6af1533c` commit'inden önce çalışma ağacında
alındı. İki kayıttaki `commit` alanı da üretim anındaki HEAD'i gösterir.
Her brief tekrar üretildi. Tile, global veri, spline ve yerleştirme özetleri
ile yerleşim raporu kendi koşusunda aynı kaldı.

`sceneCheck` ve `world:random --json` son zemini büyümüş çekirdek sınırına
göre 6 m aralıkla örnekler. Harita dışı örnekler sayılmaz. Halkada (50–300 m)
yüksek pay, çekirdek ortalamasından yukarıdaki örneklerin yüzdesidir. Δ tüm
halkanın ortalama kot farkı, Δ+ negatif farklar sıfır sayıldığında aynı
ortalamadır. Sapma, yerleşimler çıkarılıp yol, su ve vadi korumaları bırakılan
makro zeminden ortalama mutlak uzaklıktır. Her hücrede taban → PSL.1 verilir.

| Dünya ve sıra | Yüksek pay % | Δ m | Δ+ m | Sapma m, çekirdek / halka | Eğim °, ort. / en çok | Sığmayan / istenen |
|---|---|---|---|---|---|---|
| PslMountainTowns 1 | 98,26 → 27,18 | 29,45 → −40,76 | 29,45 → 7,32 | 72,53/112,04 → 109,88/7,19 | 1,07/8,23 → 5,23/24,06 | 97/209 → 146/209 |
| PslMountainTowns 2 | 89,08 → 42,16 | 27,86 → −10,53 | 27,92 → 10,40 | 68,84/107,36 → 70,12/6,46 | 1,04/6,61 → 3,15/17,38 | 121/209 → 146/209 |
| PslHillVillage köy | 96,07 → 22,62 | 7,28 → −4,73 | 7,36 → 1,69 | 1,26/2,60 → 1,45/0,48 | 3,93/18 → 2,11/11 | 34/65 → 29/65 |
| PslHillVillage mezra | 67,53 → 36,01 | 2,78 → −4,64 | 3,92 → 1,56 | 0,18/1,63 → 1,59/0,41 | 3,26/15,85 → 3,19/13,56 | 3/16 → 2/16 |
| PslValley köy | 45,18 → 69,11 | 30,04 → 19,43 | 33,05 → 20,58 | 3,90/8,37 → 1,57/1,87 | 5,81/32,65 → 2,25/11,42 | 40/65 → 31/65 |
| PslValley kasaba | 57,44 → 65,52 | 50,73 → 26,69 | 53,59 → 32,01 | 6,26/26 → 17,93/1,77 | 6,72/31,93 → 4,23/20,45 | 146/209 → 107/209 |
| PslPlain kasaba | 64,61 → 36,89 | 0,17 → −0,18 | 0,27 → 0,22 | 0,19/0,34 → 0,35/0,04 | 0,46/3,46 → 0,03/0,20 | 97/209 → 106/209 |
| PslPlain köy | 75,66 → 24,63 | 0,29 → −0,54 | 0,38 → 0,10 | 0,10/0,27 → 0,20/0,03 | 0,50/3,24 → 0,19/0,98 | 19/65 → 13/65 |

**Eski ölçüt (yalnız v0.2).** İlk üç dünyada her yerleşimin hem Δ hem Δ+ değerinin en
az %30 azalması aranıyordu. Altısı da geçti. Δ+ ortalaması dağda %69, tepede
%71, vadide %39 azaldı. Vadide daha fazla örnek çekirdekten yüksek kaldı,
ancak iki yerleşimde de kot farkı küçüldü. Yüksek pay ayrıca raporlanır.
Ova kontrol dünyasıdır.

**Yer ve bant.** `scoreSettlementSite` bağımsız XZ adayını 12 yönde üç eş
alanlı halkayla puanlar. Düzlük 3°, uygunluk varsayılan yerel yol sınırı
14° kullanır. PRI.3 aynı işleve düğüm verebilir. Son su geçişiyle yeniden
hesaplanan sınıflar dağda iki eyer, tepede omuz ve eyer, vadide iki tabandır.
Yol korumalı yüzeyi 0,65R ve 96 m geçişle süzmek dağda Δ+ değerlerini
yaklaşık 43 ve 46 m'ye çıkardı. Seçilen hedef yol açılmadan önceki yerel
zemindir. Nüfusa göre yaklaşık çekirdek R için üç kutu filtresi (yarıçap
0,85R), 10° eğim sınırı ve 120 m geçiş kullanılır. Küçük adada geçiş 48 m.
Kasabada dış sınır yaklaşık 660 m'den 355 m'ye indi. Yol ve pad işlemleri
sonrasında yerel eğim 10°'yi aşabilir. `clear.roads` ve ağ kuralı değişmedi.

Dağda ortalama çekirdek kotu −0,56/−0,19 m'den 156,73/158,11 m'ye çıktı.
Üretim sırası değiştiğinden sırt yönü de 174° → 113° oldu. Eski yön ve
merkezlerle ek kontrolde yalnız yeni yumuşatma uygulandığında dairesel
çekirdek kotları yol ve pad işlemlerinden önce 160,56/161,24 m ölçüldü.
Yol korumalı makroya göre dağ çekirdeklerindeki sapma arttı. Çıkışta
12,5 m'ye kadar dolgu, ilk kasabada altı yol–pad kesişimi (p18–p23) var.
İki kasabada da nüfus 600 ve yarıçap 320 m kaldı. Eksikler rol bazında
raporlanıyor. Omurga, parsel ve mahalle düzeni PSL.2'ye kaldı (v0.2 sırası).

**Kanıt.** `.forge-cache/psl/compare.html` iki koşuyu yan yana açar.
`baseline/` ve `psl1/` altında `generation.json` (desen, teras, duvar,
basamak, program, uyarılar ve `forge stats`), `cameras.json`, `starter/content/levels/`
ve `shots/` bulunur. Aktör toplamları dağda 4934 → 4284, tepede 1631 → 1621,
vadide 2812 → 4069, ovada 3389 → 3356. İki koşuda da 32 kare, 1920×1080,
NVIDIA Ampere WebGPU, sıfır sayfa ve kaynak hatası. Mezranın iç sokağı
olmadığı için iki koşuda da dördüncü kare ana yoldan dışa bakar
(`street-frontage`). Görsel kabul kullanıcıda.

v0.2 karşılaştırmasında kullanılan sırayla `node tests/smoke/psl/prepare.mjs yeni`, ardından
`node tests/smoke/psl/capture.mjs .forge-cache/psl/yeni` ve
`node tests/smoke/psl/compare.mjs baseline yeni` çalıştırılır.
Kayıtlı taban eski üreticiden gelir. Yalnız etkilenen World Builder
testleri, JSON çıktısı, tekrar üretim ve karşılaştırma doğrulandı.
Tam kapı, build, genel smoke ve `measure:world-builder` çalıştırılmadı.

### PSL.1R · Doğal arazi ve yerleşim karşılaştırması · 14 Aralık 2026

**Uygulama** (`15bfef83`). Rastgele dünyada drenaj bir kez hesaplanır. Adaylar
ve harita çıkışları mevcut suya göre seçilir. Vadi tabanı doluysa yamaç etekleri de
aranır. Merkezden 12 yönde, en fazla 80 m boyunca kesintisiz erişim örneklenir.
Bu ilk eleme henüz sokak veya bina kapasitesini hesaplamaz. Aday puanı makro
zemini kullanır. Önizleme ve üretim jeolojiyi aynı yerleşimsiz, yolsuz girdiden
hesaplar. Prim ve yol eğim sınırları değişmedi. Eski brief'lerde
`terrain.relief.settlementSmoothing` ve `terrain.relief.clear.roads`
kaldırılmalıdır. Kaydedilmiş sahnelere veya eski çekimlere yazılmadı.

**Dağ, 2 km, tohum 1.** Aynı brief'in yerleşim ve yolları çıkarılmış haliyle
bitmiş yüzey nokta nokta karşılaştırıldı. 1.050.625 noktadan 21.921'i (%2,09)
değişti. Yol ve temel geçişlerinin dışında değişen nokta yok. Tüm haritadaki
en büyük kazı 5,35 m, dolgu 7,54 m. Aşağıdaki sapma, jeoloji ve su yataklarını
içeren, yol ve temel uygulanmadan önceki döşenmiş yüzeye göre ortalama mutlak
değişimdir. v0.2'deki yol korumalı makro referansla doğrudan karşılaştırılmaz.

| Dünya ve yerleşim | Yüksek çevre payı % | Çekirdek / halka sapması m | Sığmayan / istenen | Yol ve temel uyarısı |
|---|---:|---:|---:|---|
| Dağ 1 | 93,69 | 0,15 / 0,03 | 197/209 | Yok |
| Dağ 2 | 90,63 | 0,17 / 0,04 | 189/209 | Yok |
| Tepe köy | 14,63 | 0,12 / 0 | 39/65 | Yok |
| Tepe mezra | 52,04 | 0,18 / 0 | 2/16 | Yok |
| Vadi köy | 75,01 | 0,02 / 0 | 33/65 | Yok |
| Vadi kasaba | 77,30 | 0,03 / 0 | 101/209 | p13 ve p14 ile 9,04 ve 11,53 m kesişme |
| Ova kasaba | 39,03 | 0,02 / 0 | 108/209 | Yok |
| Ova köy | 7,46 | 0,02 / 0 | 33/65 | p13 yol bağlantısı 0,34 m aşağıda |

**Açık sonuçlar.** Dağda yüksek çevre payı doğal alçak konumları gösteriyor.
İlk kasabada 3, ikincide 11 konut ve her birinde diğer 9 öğe var.
PSL.1'deki altı kesişimin görülmemesi, merkezler ve parsel sayıları değiştiği
için genel bir çakışma çözümü sayılmaz. Bir ve iki organik iç sokak oluştu.
Dağ yollarında 30 m dönüş yarıçapını karşılamayan 105 viraj ve eğim sınırı
için kazı veya dolgu gerektiren 28 parça var. Orman açıklığı hâlâ yerleşim
yarıçapını izliyor. PSL.2–5 bu eksikleri ayrı ele alacak.

**Kanıt.** `.forge-cache/psl/psl1r-sites.html` eski ve yeni merkezlerde sabit
kameralarla karşılaştırır. `psl1r-controls.html` tepe, vadi ve ovada taşınan
yerleşimleri izler. Yeni 44 kare (8 doğal, 12 dağ, 24 kontrol), 1920×1080
WebGPU, sıfır sayfa ve kaynak hatası. Klasörlerdeki `generation.json` üretim
anındaki HEAD'i (`34c0fe96`) gösterir. Üretim çalışma ağacındaki PSL.1R koduyla
yapıldı. Kıyı ve ada seçimi için sonraki düzeltmeler bu dört dünyayı etkilemez.
Kıyı kontrolünde 107 numaralı tohumda doğal göl oluşmadığı için v5 kaya testi
v4 ile aynı 111 numaralı tohumu kullanır. 107'de köy ve çıkışlardan bağımsız
drenaj ayrıca sınanır. Jeometri ve kıyı güvenlik kontrolleri korunur.

Dağı tekrar karşılaştırmak için aşağıdaki sırada yeni klasör adları kullanılır.
`psl1` eski kamera ve paket referansıdır. `relief.mjs` çekimden önce iki yeni
koşuya eşleşen kamera pozlarını ekler ve `relief.json` yazar.

```powershell
node tests/smoke/psl/prepare.mjs yeni-kasaba --only=PslMountainTowns
node tests/smoke/psl/natural.mjs yeni-arazi
node tests/smoke/psl/relief.mjs yeni-arazi yeni-kasaba
node tests/smoke/psl/capture.mjs .forge-cache/psl/yeni-arazi
node tests/smoke/psl/capture.mjs .forge-cache/psl/yeni-kasaba
node tests/smoke/psl/compareRelief.mjs yeni-arazi yeni-kasaba
```

Etkilenen testler ve değişen dosyaların TypeScript denetimi geçti.
Kullanıcı doğal zemini onayladı. Tam kapı ve performans ölçümü yapılmadı.

### PSL.1R kabulü sonrası nüfus ayarı · 14 Aralık 2026

`SETTLEMENT_TYPES` artık mezra, köy ve kasaba için 40 / 180 / 600 yerine
24 / 75 / 180 kişi verir. Editör ipucu aynı değerleri okur. Arama yarıçapları
90 / 200 / 320 m kaldı. Nüfusa bağlı çekirdek tahmini küçüldüğü için aynı
tohumla yerleşim merkezleri de değişebilir. Nötr profille toplam program
10 / 29 / 65 öğe. Açıkça 600 kişi verilen kasabada 200 konut ve toplam
209 öğe korunuyor. Kıyıdaki Control testleri sabit geometri için eski 180
kişilik köyü açıkça istiyor. Etkilenen 15 test geçti.

PSL.1R çekimleri ve yukarıdaki ölçümler **eski nüfuslara** aittir. PSL.1C
önce ve sonra ölçümlerinde güncel nüfusları sabit tutar. Eski kayıtlar korunur.

**2026-12-29 (kullanıcı):** kasaba 180 yerine 300 kişi. Bina paketinde apartman dört hane
saydığı için kasaba küçük kalıyordu (bina planı §7.2 madde 10). Yarıçap 320 m kaldı;
nötr profilde düz arazide 100 konutun hepsi yerleşiyor.

### PSL.1C · Kapasite ve aynı kameralı karşılaştırma · 14 Aralık 2026

Ova 97218 kaydedilmiş Main brief'inin kopyasından üretildi. Diğer 2 km
dünyalar tek yerleşim ve `between` ile üretildi. Vadi bir nehir içeriyor.
Kapasite araması yerleşim başına en çok altı aday ve aday başına en çok 160
sokak kolu deniyor. Çekirdek yayılımı bağlantılı yapılaşabilir alan, yerleşim
erişimi, komşu merkezlere uzaklık ve ilk alanın 3,4 katıyla sınırlı. Mevcut
parsel, kullanım ve bina kuralları her adayı değerlendiriyor.

Tabloda ölçüler **önce → sonra**. Cephede tahmini uzunluklar ve ilgili hedef
metre cinsinden. Kullanılabilir cephe, son koşuda eğim sınırına uyan
parsellerin cephe uzunluklarının toplamı. Son dört sayı sırasıyla yol-temel
kesişimi, giriş kot farkı, temel çifti ve bina çiftidir.

| Dünya | Konut / hedef | Parsel | İç sokak | Tahmini cephe / hedef, m | Kullanılabilir, m | Eksik program | Son geometri uyarısı |
|---|---:|---:|---:|---:|---:|---:|---:|
| Ova 97218 kasaba | 20 → 60/60 | 27 → 70 | 3 → 15 | 613 → 1.799 / 1.729 | 1.286 | 40 → 0 | 0/0/0/0 |
| Ova 1 kasaba | 12 → 60/60 | 19 → 68 | 1 → 15 | 376 → 1.899 / 1.729 | 1.255 | 48 → 0 | 0/0/0/0 |
| Ova 41 kasaba | 11 → 60/60 | 18 → 83 | 1 → 15 | 375 → 2.113 / 1.729 | 1.493 | 49 → 0 | 0/0/0/0 |
| Ova 1903 kasaba | 18 → 60/60 | 25 → 74 | 3 → 10 | 632 → 1.799 / 1.729 | 1.393 | 42 → 0 | 0/0/0/0 |
| Ova 97218 mezra | 4 → 8/8 | 6 → 12 | 0 → 0 | 120 → 232 / 266 | 221 | 4 → 0 | 0/0/0/0 |
| Ova 97218 köy | 4 → 25/25 | 9 → 33 | 1 → 5 | 259 → 979 / 771 | 606 | 21 → 0 | 0/0/0/0 |
| Tepe 97218 kasaba | 8 → 16/60 | 13 → 21 | 1 → 1 | 477 → 509 / 1.729 | 385 | 52 → 44 | 0/0/0/0 |
| Vadi 97218 kasaba | 19 → 60/60 | 27 → 81 | 4 → 12 | 634 → 1.818 / 1.729 | 1.480 | 41 → 0 | 0/0/0/0 |
| Dağ 97218 kasaba | 4 → 4/60 | 10 → 10 | 0 → 0 | 335 → 335 / 1.729 | 178 | 56 → 56 | 1/0/0/0 |

Dokuz dünyanın her birinde konut dışı program tamamlandı. Ana referansta
1.175 m iç sokak ve 160 m ana cadde uzantısı var. Çekirdek 144 m’den
170 m’ye çıktı. Bütün yeni yolların kayıtlı kontrol noktaları kendi sınıfının
boyuna eğim ve dönüş yarıçapı sınırlarını karşıladı. Tepenin ve dağın büyüme
aramasında eğim ve erişim sınırları baskın çıktı. Dağda başlangıçtaki
`p6` yol-temel kesişimi (1,40 m) sürüyor. Keskin virajda parsel ile temel
ilişkisi PSL.4 kapsamında.

Dağ kontrolü aynı brief'in yolsuz ve yerleşimsiz halini her arazi
örneğinde karşılaştırdı. 1.050.625 noktadan 4.131'i değişti. Yol ve temel
etki alanı dışında değişen nokta sıfır. Bütün haritada en büyük kazı
4,44 m, dolgu 2,82 m. Ova 97218 ve dağın tekrar üretiminde tile, global
harita, spline ve yerleşim özetleri ile yerleşim raporu eşleşti.

Yerel karşılaştırma `.forge-cache/psl/psl1c-compare.html`. Ana referansın
dört pozu ve tepe, vadi, dağ için birer genel görünüm 1920 × 1080 gerçek
WebGPU ile kaydedildi. Sayısal kayıt `.forge-cache/psl/psl1c-results.json`.
Etkilenen 57 Vitest kontrolü ve araç ile test TypeScript yapılandırmaları
geçti. Kod commit'i `037180b2`.
