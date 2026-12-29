# Aşama 5 · Kumlu Coast ve Island’ın kayalık burnu

> **29 Aralık 2026.** World Builder'ın Coast arazisi kaldırıldı (kullanıcı kararı). Bu kayıt tarihseldir: Coast sahneleri ve onları kuran betikler (`tests/smoke/tge/naturalCoast*`, `naturalBeach*`, `naturalIslandCape.mjs`, `coast.mjs`) yalnız `696d04f9` commit'inde çalışır. Island ve tepe sahneleri geçerlidir.

13 Aralık 2026 · **Kullanıcı Coast E ve Island L adaylarını onayladı.** [Karşılaştırma paneli](../../../.forge-cache/tge/littoral-6qMoyu/index.html) · [Plan](../../planned/FORGE_WEBGPU_REBUILD_PLAN.md#tge-sonrası-doğal-arazi-ve-sahil) · [Başlangıç](BASELINE.md)

Onay E ve L’nin kıyı biçimini kapsıyor. [5.1 ve 5.2](BEACH_1203.md) için aynı kayıtların kopyalarında geliştirilen kum, birikim ve bitki katmanları da onaylandı. Aşağıdaki yürüyüş maliyeti, ada duvarı ve geçiş sorunları açık kalıyor.

## World Builder

**Add Actor → Terrain → World Builder** penceresinde Coast veya Island seçin. Her iki türde de değişken kumsal, kumul, küçük nesneler ve otlar otomatik üretilir. Sheltered Bay kayalık burnunu korur. **Create** açık level’ı yeniden üretir.

Yeni dünyalar `terrainVersion: 3` kullanır. Önizleme ve üretim [kumsal](../../../src/engine/worldbuilder/naturalCoast.ts) ve [burun](../../../src/engine/worldbuilder/naturalIslandCape.ts) hesaplarını paylaşır. Son boya, kaya ve bitkiler Create sırasında hesaplanır. Eski `naturalShore` kayıtları kendi sürümünü korur.

## Görsel karar

**Coast için E’yi öneriyorum.** [Eski falez](../../../.forge-cache/tge/littoral-6qMoyu/E/shots/covered-cliff.jpg) artık kesintisiz bir kumsal. [Sırt boyunca](../../../.forge-cache/tge/littoral-6qMoyu/E/shots/covered-crest.png) bakınca kumun arkasındaki çukurlar ve ot sınırı, [kıyıya paralel](../../../.forge-cache/tge/littoral-6qMoyu/E/shots/covered-line.png) bakınca alçak tepelerin birbirini örttüğü yerler seçiliyor. Geniş plajın orta kısmında hâlâ çok boş ve gri bir zemin var. Fotoğraftaki sıcak ton, kuru ot kümeleri ve ince ıslak şerit eksik. İç kesimlerde tepeler ve kaya lekeleri korunuyor.

**Island’ın korunaklı koyu için L’yi öneriyorum.** [Koy ağzında](../../../.forge-cache/tge/littoral-6qMoyu/L/shots/covered-mouth.jpg) kumsal içeride kalıyor. [Burunda](../../../.forge-cache/tge/littoral-6qMoyu/L/shots/covered-tip.jpg) konik tepe parçalı bir sırt ve suya inen iki ana kaya yüzüne dönüştü. [Dış yüz](../../../.forge-cache/tge/littoral-6qMoyu/L/shots/covered-outer.jpg) hâlâ uzun, dik ve yer yer taraklı. [Su hizasında](../../../.forge-cache/tge/littoral-6qMoyu/L/shots/covered-toe.jpg) koyu zeminin önündeki açık bloklar yan yana dizilmiş görünüyor. Kıyıyı kaplayan kesintisiz kum kalktı, ancak duvar etkisi tamamen çözülmedi. Bu aday yalnız `shelteredBay` deneyi. Paylaşılan ekran görüntüsünün özgün tohumu bilinmediğinden eşleştirme için Coast ile aynı 1203 tohumu kullanıldı.

Panelde ilk 12 Coast kamerası için **İlk dünya koordinatları** seçeneği Aşama 1 konum ve hedefini aynen tutar. E’de Koy ve Yürüyüş sonu kameraları bu durumda zeminin altında. **Kıyıyla birlikte** seçeneği konumu ve hedefi aynı miktarda taşır. Altı yakın açıda göz 1,65 m yüksekte. Ek enine ve boyuna kumul bakışları aynı kıyı uzaklığında çekildi. 1 km dünyanın sınırı genel ve eğik görüntülerde görünebilir. Uzakta suyun bittiği düz kenarı doğal kıyı saymayın.

## Adaylar ve mekanizma

- **U** mevcut Coast. Aşama 1’deki `generation.json` içinden Coast girdisi okundu. 1.024 m kare, batıda deniz, Meadow, Rugged, Granite v5, Medium yükseklik ve yoğunluklar, yerleşim, nehir ve göl kapalı, yol seçimi `between`. Jeoloji yoğunluğu profilden. 64 tile, global harita, analiz, oluşum, yerleşim ve bitki kuralı özetleri kaynakla eşleşti. Starter ve World Builder paket özetleri aynı.
- **C** geniş ve sakin. Çıplak yüzeyde arka kumul çoğu göz hizasında kayboldu. **D** daha güçlü birincil ve ikincil sırt taşıyor. Kıyıya paralel uzanan koyu şerit fazla düzenli. **E** süreksiz ve eğik kumul kümeleri, farklı genişlikte rüzgâr önü ve arkası, yer yer alçalan ikinci sıra ve arka çukur kullanıyor. C ve D için tek renk, U ve E için dört katman kaydedildi. E adı yalnız bu kıyı deneyindeki kod. Hills yüzey materyalleri taşınmadı.
- **I** standart Island / Sheltered Bay. **J** eski tepenin altında ikinci bir halka oluşturdu. Bu nedenle yalnız tek renk aşamasında tutuldu. **K** tepeyi ve yüzü birleştirdi, burun dik bir kütleye dönüştü. **L** aynı kütleyi değişken genişlikte alçak platforma, farklı eğimli iki yüz ve geriye çekilen sırta ayırdı. I, K ve L dört katmanlı. Açık bloklar mevcut kapalı çıkıntı modelinden, ana hacim araziden geliyor. Çıkıntı yeri için yerel kıyı normali, kaya kütlesinin yönü ve zemin üçgenleri üzerinde oturma koşulu kullanıldı.
- Başlangıçtaki kayalık Coast araştırması kullanıcı yönlendirmesiyle durduruldu. İlk taslaklar karşılaştırmaya alınmadı. Kayalık kıyı, çakıl ve kum geçişini Coast’ta zorlamak hedef dışı. Kum ve kaya ilişkisi adanın koy girişinde değerlendirildi.

Standart kesit (`geologyCoast.ts`) granitte deniz üstü 0,4 m ayak, 8,5 m yüz ve 3,5 m tepeyi her kesitte aynı biçimde topluyor. İlk 7 m’de yüz, sonraki 24 m’de tepe yükseliyor. [Kıyı örnekleyicisi](../../../src/engine/terrain/coastSampler.ts) koyu kaydırıyor. [Yükseklik hesabı](../../../src/engine/worldbuilder/island.ts) koy ve açık plaj için aynı 150 m rampayı kullanıyor. Kum boyasının geçişi iki durumda da 45–80 m. Kaya yerleşimi (`geologyCoastFormations.ts`) kıyı teğetinde 7,2 m aralıkla ilerliyor. Son oturtmada komşu parça üstleri birbirine yaklaştırılıyor. Yüz ve ek ritmi böyle tekrarlanıyor.

Kum deneyi (`naturalCoast.mjs`) mevcut kıyı planının falez ve platform parçalarını plaja dönüştürüyor. Koy ağzı ve girintisi, birikim genişliği, denize doğru eğim, sığ taban ve iç yamaca bağlantı birlikte değişiyor. Denize açık kısımda sığ su tümseği, koyda daha düşük taban eğimi var. Kum ile otun karışımı kumul sırasını izliyor. Kıyı yapısal parçaları yol rezervasyonundan önce çıkarılıyor. Ada deneyi (`naturalIslandCape.mjs`) kayıtlı burnun merkezini, yarıçapını ve doğrultulu kırıkları kullanıyor. Kıyıdan içeride kalan sırtın kotu ile dış yüzdeki basamak ayrı hesaplanıyor. İki yöntem de yaklaşık biçim modeli. Dalga aşındırması veya tortu taşınımı simülasyonu yapılmadı.

## Altı hedefle karşılaştırma

| Fotoğraf | Başlangıçtaki fark | Son görünüm ve sınır |
|---|---|---|
| Sandy Beach | Kum geniş ama sabit genişlikte bitiyordu. | E’de uzun sakin yüzey ve değişen arka kenar en yakın eşleşme. İnce ıslak şerit ve tane rengi zayıf. |
| Doğal kumlu sahil | Otların başladığı yerde küçük sırt ve geride çukur yoktu. | E’de değişen kesit okunuyor. Seyrek yeşil otlar fotoğraftaki kuru, uzun ve rüzgâr yönlü kümeleri karşılamıyor. |
| Akdeniz tipi kayalık kıyı | I’da sivri tek tepe ve etrafında sürekli kum vardı. | L’de koyun içinde kum ve suya kadar inen burun ayrışıyor. İkinci karşı burun, dağ sıraları ve turkuaz taban etkisi eksik. |
| Cliff Coast | U’da duvar ekleri, I’da konik eğim baskındı. | L’de üst kenar ve gerileme kısmen yakın. Derin yarıklar, tabakalar ve kopmuş blok ilişkisi zayıf. |
| Rocky Shore | Platform kenarında benzer plakalar sıralanıyordu. | L’de su altına inen kaya var. Ayrık sivri sütunlar, oyuk ve küçük taş cepleri yok. |
| Pebble Beach | Kumun ön eğimi çok hafif, taneler tekdüzeydi. | E’de ön eğim değişiyor. Kıyı kumlu bırakıldı. Fotoğraftaki yuvarlak taş silüetleri hedeflenmedi. |

## Kesitler ve fizik

[U](../../../.forge-cache/tge/littoral-6qMoyu/U/sections.json) · [E](../../../.forge-cache/tge/littoral-6qMoyu/E/sections.json) · [Eşleşmiş ve sabit kesitler](../../../.forge-cache/tge/littoral-6qMoyu/profiles.json)

Coast’ta −510…510 m aralığında her kesimin uçlarından 20 m ayrıldı. Kıyı boyunca 2 m, denize 30 m ve karaya 90 m boyunca 0,5 m adımla dört komşudan yükseklik ve boya örneklendi. Mesafe dünya X ekseni üzerinde. Dönüşlerde en kısa mesafeden farklı. Kum sınırı, boyanın en az yarısının kum olduğu son nokta. Ön eğim ilk 10 m’nin, deniz tabanı eğimi dıştaki 30 m’nin ortalaması. Boya ortalamaları 0…90 m içindir. Falezler plaja dönüştüğü için E’nin plaj dağılımı daha geniş bir alanı kapsıyor. Panelin sabit kesitleri aynı dünya noktalarını karşılaştırır.

| Sürüm ve tip | Kesit | +30 m kotu | Kum sınırı | Ön eğim | Taban eğimi | Kum / kaya |
|---|---:|---:|---:|---:|---:|---:|
| U falez | 250 | 12,351–12,382 m | yok | %88,87 | %6,87 | %0 / %36,91 |
| U platform | 38 | 2,063–2,245 m | yok | %3,10 | %8,65 | %0 / %43,40 |
| U açık plaj | 27 | 1,248–1,249 m | 62–62,5 m | %1,55 | %6,29 | %69,34 / %1,53 |
| U koy | 56 | 1,248–1,254 m | 62–62,5 m | %1,58 | %6,27 | %69,33 / %0,15 |
| E açık plaj | 276 | 0,809–3,190 m | 28–57 m | %5,82 | %6,13 | %49,61 / %0,30 |
| E koy | 95 | 1,020–3,147 m | 19,5–34 m | %9,28 | %4,45 | %30,21 / %0,03 |

E’de hesaplanan kıyı yer değiştirmesi −22,55…+27,09 m. 511 hatta son arazi üçgenleri deniz kotunu birer kez kesti. Model hattına göre fark −0,878…+0,052 m. Bu test durgun sıfır kotunu inceler. Dalganın her anında kusursuz temas veya kaya başına köpük tepkisi anlamına gelmez.

Island’da burun merkezinden 3° aralıklı ışınlarla 145 m içinde ilk su geçişi bulunan 104 kesit var. Suya uzaklığı kıyı normalinde ölçmüyoruz. L’de bazı ışınlar girintiyi geçip başka kara yüzeyine ulaşır. İlk 45 m’de en yüksek kot I’da 7,65–64,84 m, L’de 3,70–36,68 m. Bu kotun %90’ına ulaşılan ortalama mesafe 39,5 → 25 m. İlk 2 m kotuna kadar alçak kesim ortalaması 4,85 → 8,30 m. Bu son ölçü düz platformun yaklaşık göstergesi. Kıyıdan +5 m’de ortalama kaya boyası %43,1 → %91,5. −30 m’de ortalama derinlik 1,57 → 3,59 m.

## Kontrol dünyaları

- Coast 91, [yerleşimsiz](../../../.forge-cache/tge/littoral-6qMoyu/Other/sections.json) üretimde plaj 31–59 m, koy 16–37 m. [Terraced kumtaşı 1203](../../../.forge-cache/tge/littoral-6qMoyu/Terraced/sections.json) için 28–57 m ve 19–33,5 m. İkisinde de 511 kesitte tek su geçişi bulundu. Bunlar sayısal kontroller. Bu dünyalar için ayrı görsel kabul yapılmadı.
- [Yüksek dağ, köy, çıkış yolu, göl ve nehir içeren 91](../../../.forge-cache/tge/littoral-6qMoyu/Control2/generation.json) için nehir noktaları, yatak ve yüzey verisi, göl, spline ve üretilen bina tabanları eşleşti. [Doğrudan karşılaştırmada](../../../.forge-cache/tge/littoral-6qMoyu/Control2/protection.json) 40.722 korunan örnek, nehir ağzının 35 m çevresinde 965 örnek, yerleşim merkezinde 11.301 ve gölde 2.199 örnek yüksekliği ve sekiz boya ağırlığı aynıydı. Kümeler örtüşür. Bu dünyanın eski ve yeni üretiminde 778 yer tutucu ve yol uyarıları var. Bu nedenle görsel referans olarak kullanılmadı. Ağız çevresinde koruma öncelikli, kumlu koy hedefi zorlanmadı.
- [Standart Island](../../../.forge-cache/tge/littoral-6qMoyu/Island/generation.json) özeti deney açık ve kapalıyken aynı. Korunaklı koy değişikliği ayrı çalıştırıldı. Eski sürümlere giden motor kodu, şema, tarifler ve ortak paketler değişmedi. Tüm eski sürümler topluca üretilmedi.
- Her modelde iki brief üretiminde arazi, global harita, analiz, yerleşim ve kurallar eşleşti. 2 m örgü ve sekiz kanal korundu. 7.280 çift tile kenar örneğinde maksimum yükseklik ve boya farkı sıfır. LOD0 köşeleri son arazi üçgenlerine göre denetlendi. Tamamı havada veya tamamı gömülü mesh bulunmadı. Bu test tek tek yüzlerin havada kalmadığını veya LOD geçişinin sorunsuz olduğunu kanıtlamaz.

## Hareket ve maliyet

[Yeni yürüyüş](../../../.forge-cache/tge/littoral-6qMoyu/E/Coast-walk.mp4) · [Önceki yürüyüş](../../../.forge-cache/tge/natural-UdsqgC/Coast-walk.mp4) · [Yeni uçuş](../../../.forge-cache/tge/littoral-6qMoyu/E/Coast-flight.mp4) · [Kontrol uçuşu](../../../.forge-cache/tge/littoral-6qMoyu/U/Coast-flight.mp4)

Pencereli Chrome, gerçek WebGPU, NVIDIA Ampere, zaman damgaları, High 1920 × 1080, DPR 1, sabit 44°, yaz 16.00, açık ve kuru. Işık, atmosfer, dalga, köpük ve post-process ayarları korunuyor. Başlangıç kamerası ve paket özetleri üretimden önce doğrulandı. U’nun ilk kamera çekimleri PNG, karşılaştırmalar yüksek kaliteli JPEG, ek yaya açıları PNG. Bunlar piksel düzeyinde fark testi için kullanılmamalı.

E’nin boyalı zemin çekiminde bir kaynak hatası görüldü. Yenilenen çekimde hata sayısı sıfır. E uçuşunda video verisi yazıldıktan sonra tarayıcı bağlantısını temizlerken kayıt betiği durdu. MP4 aynı WebM kaydından ayrı kodlandı. Bu uçuşun son kaynak hata sayacı eksik. Yürüyüş kaydı ayrı sayfada tamamlandı.

U ve E tam dünyada ayrı ölçüm. TGE.0’daki +X yönünde 60 m / 15 sn uçuş, videodaki denizden yaklaşma uçuşundan farklı. Yaya rotası, ilk kaydın 70,24 sn’lik zaman çizelgesini ve bakış yönlerini koruyor. Hareket kıyıyla taşındığından iki sürümün anlık hızları farklı olabilir. U için eski yürüyüş videosu kullanıldı, süre ölçümü yenilendi. Ölçüm sırasında kodlayıcı çalışmadı. Her rota öncesinde 10 sn ısınma. GPU kayan ortalama, CPU çizim komutu gönderimi. Tek koşu süreleri nedensellik veya performans kabulü kanıtı sayılmaz.

| Dünya ve rota | Kare ort. ms | p95 ms | p99 ms | GPU ort. ms | CPU gönderim ort. ms | Çizim medyanı |
|---|---:|---:|---:|---:|---:|---:|
| [U](../../../.forge-cache/tge/littoral-6qMoyu/U/motion.json) uçuş | 12,22 | 14,6 | 16,2 | 6,20 | 7,84 | 88 |
| [E](../../../.forge-cache/tge/littoral-6qMoyu/E/motion.json) uçuş | 11,55 | 14,4 | 28,5 | 5,99 | 7,82 | 51 |
| U yürüyüş | 17,17 | 34,2 | 36,6 | 6,64 | 13,27 | 258 |
| E yürüyüş | 15,94 | 34,0 | 39,6 | 6,59 | 11,44 | 248 |

**Yürüyüş iki sürümde de 14 ms ortalama ve 16,6 ms p95 hedeflerini aşıyor.** E’de ortalama düştü, en yavaş %1’in eşiği iki rotada da yükseldi. Uçuşlar ortalama ve p95 içinde. U → E izlenen GPU kaynaklarının tepe toplamı 566,08 → 565,38 MiB. Doku toplamı her ikisinde 506,95 MiB. Bunlar uygulamanın izleyebildiği kaynaklar. Sürücünün toplam bellek tüketimi ölçülmedi. Island için hareket maliyeti ölçülmedi.

| Dünya | İlk / ikinci üretim sn | Yapısal kaya | Mesh | Yetişkin / genç ağaç | Çalı | Diğer bitkiler |
|---|---:|---:|---:|---:|---:|---:|
| U | 4,94 / 4,94 | 195 | 295 | 406 / 241 | 1.231 | 2.256.623 |
| E | 3,84 / 4,73 | 112 | 213 | 436 / 255 | 1.225 | 2.221.356 |
| I | 6,35 / 6,48 | 27 | 78 | 4 / 7 | 181 | 562.475 |
| L | 3,49 / 5,53 | 43 | 96 | 4 / 7 | 204 | 622.342 |

Coast’ta merkezi kıyıdan 65 m’den yakın yapısal kaya sayısı 84’ten sıfıra indi. Makine yükü değiştiği için üretim sürelerinden hızlanma sonucu çıkarılmamalı. U, E, I, K ve L’de [ek gömülme kontrolünde](../../../.forge-cache/tge/littoral-6qMoyu/exposure.json) en yüksek köşesi yerel zeminden 15 cm’den az çıkan mesh bulunmadı. U ve E’de 1.161’er Rapier örneğinde eksik taban veya engel yok. Görsel zeminle en büyük fark 2,17 → 0,90 cm, ardışık kot farkı en çok 7,53 → 3,75 cm.

Kamera hareketi bir oyuncu denetleyicisiyle Play testi değildir. Rapier kapsülü 30 cm yarıçap, 60 cm silindir yarı yüksekliği ve 40 cm adımla hem aşağı hem bir sonraki noktaya tarandı. E yürüyüşünün yaklaşık 12. saniyesinde eski falez inişindeki bakış yönü bu kez düz kuma bakıyor. 56. saniyede ot sınırı ve gövdeler belirgin. Uçuşun 11–20. saniyelerinde daralan kum ve kıyıya paralel köpük okunuyor. Su rengi ve köpük yer yer düzenli bant gibi. Su altında görüş koyu ve yakın taban detayı az. Tek tek kayalarda köpük tepkisi doğrulanmadı.

## Açık işler ve yeniden üretim

1. Coast’ta öncelik kumsalın arka eşiği. Sırtlara yer yer kuru ot kümeleri, daha sıcak kum, ince ıslak geçiş ve yüzey ayrıntısı gerekiyor. Bazı ağaçlar fazla doğrudan kuma bağlanıyor.
2. Island’da 2 m aralıklı tek değerli yüzey dik yarık, oyuk, gerçek çıkma ve ayrık sütun üretemez. Açık renkli yatay bloklar yerine yönlü, tabakalı ve zemine renkçe uyan kapanmış uçlar denenebilir. Düşey yüzeydeki doku uzaması ile uzak çizim izleri ayrıca incelenmeli. Bu oturumda yeni model veya shader yapılmadı.
3. Onaylı işlemler yeni dünyalarda araziye göre uygulanır. Kaydetme, elle düzenleme ve Undo, 4 km maliyeti, ada çevresinde kapsül geçişi ve sahne dışındaki cihazlar doğrulanmadı. Aşama 6 başlamadı.

[Coast E projesi](../../../.forge-cache/tge/littoral-6qMoyu/E/starter/forge.project.json) · [Island L projesi](../../../.forge-cache/tge/littoral-6qMoyu/L/starter/forge.project.json). Yerel kayıtlar `.forge-cache` temizlenirse kaybolur. Karşılaştırma için hazır level’ı açın. Eski kopyaların brief’leri deneysel kıyı biçimini içermez.

```powershell
npm.cmd run forge -- dev --project .forge-cache/tge/littoral-6qMoyu/E/starter --port 5566
# http://127.0.0.1:5566/?editor&level=content/levels/Coast
npm.cmd run forge -- dev --project .forge-cache/tge/littoral-6qMoyu/L/starter --port 5568
# http://127.0.0.1:5568/?editor&level=content/levels/Coast
```

Yeni bir yerel kayıt için Node 24, Chrome, ffmpeg ve masaüstündeki altı fotoğraf gerekir. Kaynak olarak Aşama 1 salt okunur.

```powershell
$run = node -e "console.log(require('fs').mkdtempSync('.forge-cache/tge/littoral-'))"
$env:FORGE_SMOKE_PORT = '5566'
$env:COAST_VARIANT = 'E'
node tests/smoke/tge/naturalCoastRun.mjs .forge-cache/tge/natural-UdsqgC $run U C D E I J K L Control2 Terraced Island Other
node tests/smoke/tge/naturalCoastProfiles.mjs $run
node tests/smoke/tge/naturalCoastProtection.mjs $run
node tests/smoke/tge/naturalCoastChecks.mjs $run U C D E I J K L
node tests/smoke/tge/naturalCoastCapture.mjs $run clay U C D E I J K L
node tests/smoke/tge/naturalCoastCapture.mjs $run bare,rock,covered U E I K L
node tests/smoke/tge/naturalCoastMotion.mjs $run E U
node tests/smoke/tge/naturalWalk.mjs "$run/E" Coast
node tests/smoke/tge/naturalCoastReport.mjs $run
```
