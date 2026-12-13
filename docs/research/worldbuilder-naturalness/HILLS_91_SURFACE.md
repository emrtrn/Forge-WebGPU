# Hills 91 · Yakın zemin

13 Aralık 2026 · Aşama 4 · **Kullanıcı E adayını görsel ilerleme nedeniyle onayladı.** [Plan](../../planned/FORGE_WEBGPU_REBUILD_PLAN.md#tge-sonrası-doğal-arazi-ve-sahil) · [Aşama 3](HILLS_91_COVER.md)

[Karşılaştırma paneli](../../../.forge-cache/tge/surface-i7da2t/index.html) · [Tam örtülü yürüyüş](../../../.forge-cache/tge/surface-i7da2t/E/Hills-walk.mp4) · [Yalnız boya yürüyüşü](../../../.forge-cache/tge/surface-i7da2t/E/Hills-bare-walk.mp4) · [Ölçümler](../../../.forge-cache/tge/surface-i7da2t/results.json) · [Geçici E projesi](../../../.forge-cache/tge/surface-i7da2t/E/starter/forge.project.json)

Çayır 3,8 m, toprak 3,3 m, kaya 5,4 m etkin tekrar ve yeni yüzey haritaları Hills 91 üzerinde değerlendirildi. [World Builder paketi](../../../content/packs/worldbuilder/natural-hills) ayrı kimliklerle aynı üç materyali ve dokuz haritayı taşır. Onay, kaya teması, dik yüzde uzama, uzak tekdüzelik, hareketli görüntü veya yürüyüş maliyetini kapatmıyor. Yeni doğal Hills dünyaları bu materyalleri eşleşen katmanlarda kullanıyor. Aşama 5 kıyı deneyleri kendi materyallerini koruyor.

## Görselleri inceleme

1. **Yalnız boya → Ot dipleri → Mevcut · A · B1 · C** ile başlayın. İlk iki karede aynı deseni, B1'de küçülen yaprak ve çakılları, C'de değişen ışık tepkisini arayın. **İki sık ölçek** seçeneğinde B1 ve B2'yi Çayır, Toprak, Kaya boyası ve 75 metre açılarında karşılaştırın.
2. **1 km / 4 km** sekmesinde üç yüzey için sarı ölçüyü açıp kapatın. Çizgi yatayda 1 m, her kısa aralık 25 cm. Çizgi gerçek zemin noktalarından kameraya yansıtılır. Ham PNG'lerde çizgi yoktur.
3. **Mevcut ve E** seçiliyken Yalnız boya, Yapısal kaya ve Tam örtü arasında geçin. Başlangıç, Ot dipleri, 75 metre ve Yamaç açılarını 2× büyütüp işaretçiyi gezdirin. **İkisini seç** ile hedef fotoğrafı sol tarafa alın. Fotoğrafların ışığı ve kadrajı farklı.
4. **Yürüyüş** sekmesinde eski ve yeni örtülü kayıtları birlikte oynatın. Sağdaki kaydı Yalnız boya ile değiştirin. Videolar gerçek zamanlıdır. Aynı saniye yakın kamera konumlarını verir.

## Deney düzeni

| Aday | Çayır / toprak / kaya ana tekrarı (m) | Değişken |
|---|---|---|
| U | 10 / 6,96 / 13,33 | Mevcut 1 km, ortak materyaller |
| A | 10 / 6,96 / 13,33 | Yalnız üç yerel materyalde açık 8 m değeri |
| B1 | 3,8 / 3,3 / 7,5 | Yalnız ölçek |
| B2 | 2,3 / 2,15 / 4,6 | Yalnız ölçek |
| C | 3,8 / 3,3 / 7,5 | B1 ile aynı renk, 1024² normal ve pürüzlülük |
| D | 3,8 / 3,3 / 7,5 | 1024² renk, normal ve pürüzlülük. Kuru sap, ince lif, mineral tanesi |
| E | 3,8 / 3,3 / 5,4 | D'nin yumuşatılmış 512² normal ve 512² pürüzlülük haritaları, 1024² renk. Çayır ve toprakta özgün renkten %24 ve %15 karışım |

**Sabitler.** Başlangıç noktası `cover-JCJpMa`, dengelenmiş alternatif ayrı kaldı. Üretici tekrar çalıştırılmadı. 64 parçalı çoklu World Terrain, 2 m örnek aralığı, yedi tanımlı katman ve sekiz kanal kapasitesi korundu. Üç görünümün dosyaları kopyalama sırasında SHA-256 ile kaynakla karşılaştırıldı. Arazi tanımında yalnız materyal kimlikleri değişti. İki çayır katmanı aynı kopyayı kullanıyor. Boya, geçiş kuralları, 121 yapısal modül, 178 mesh, 74 bitki kuralı, hava, ışık ve su sabit. Standart üretim, eski brief'ler, starter ve paketler değişmedi. Bu deney eski sürümlerin yeniden üretim sınaması içermiyor.

Dokuz eski kamera ve 301 noktalı rota korundu. Beş ek açı [kamera dosyasında](../../../.forge-cache/tge/surface-i7da2t/E/cameras.json). Yakın çekimlerin hedeflerindeki ham ağırlıklar sırasıyla %100 çayır, %74,5 toprak ve %81,2 kaya. [Dik yüzün](../../../.forge-cache/tge/surface-i7da2t/E/generation.json) 2 m merkez farkıyla yaklaşık eğimi 44°. Bu eğimde yatay izdüşüm, en dik hat boyunca yüzeyde yaklaşık 1,39 kat uzar. Materyal ölçeğini küçültmek bu oranı değiştirmez.

## A · Fiziksel ölçek

[Ölçek hesabı](../../../src/render/resources/terrains.ts) açık değer yokken dünya eni boyunca en fazla 128 tekrar kullanıyor. 1.024 m'de taban tekrar 8 m, 4.096 m'de 32 m. Açık 8 m değeri her iki dünyada da 0,8 / 1,15 / 0,6 UV çarpanlarına bölünür. Mevcut kuru kum 2,4 m, deniz tabanı kumu 3 m ve Forest profilindeki `M_ForestFloor` 1,6 m kalır. Hills 91 Meadow kaydının `forest` kanalı farklı bir materyal olan `M_Grass` kullanıyor. Bu kanal da korunmuştur.

**4 km kontrolü** ayrı bir Hills kopyasıdır. Yerel UV başlangıcı ve ilk 64 parça aynı kalır. Kenar örnekleri dışarı taşırılarak 32 × 32 gerçek parça yazılır ve global harita yeniden kurulur. Böylece görüntüdeki alanın kotu, boyası, X/Z koordinatı ve eğimi değişmez. Bu kontrol yalnızca alan genişliğini sınar. 4 km doğal dünya üretimi, Valley performansı veya yeni bir jeoloji analizi içermez.

| Yüzey | U · 4 km tekrar (m) | A · iki en (m) | U · kare farkı | A · kare farkı |
|---|---:|---:|---:|---:|
| Çayır | 40 | 10 | 4,98 | 0,04 |
| Toprak | 27,83 | 6,96 | 4,16 | 1,01 |
| Kaya | 53,33 | 13,33 | 8,90 | 0,36 |

Kare farkı, 1 km ve 4 km WebGPU çekimlerinin merkezindeki 960 × 540 pikselin ortalama mutlak gri ton farkıdır (0–255). A'da iri desenlerin boyu ve konumu eşleşti. Toprak ve kayada çevre katmanlar da örnekleniyor. Bu ölçüm tek başına fiziksel uzunluk kanıtı vermez. Ölçek hesabı ve metre işareti birlikte okunmalı.

## B ve C · Materyal yolu

[Materyal yükleyicisi](../../../src/render/resources/surfaceMaterials.ts) rengi sRGB, normal ve pürüzlülüğü doğrusal okuyor. Özgün `lt-meadow` ve `lt-earth` 1024² WebP, `lt-rock` 512² bazalt PNG kullanıyor. Üçünde de pürüzlülük 0,95, normal, pürüzlülük, ORM ve `terrainDetail.normalTexture` boş. [Doku dizisi](../../../src/render/materials/terrainLayerArray.ts) pürüzlülüğün yeşil kanalını renk alfasına yerleştirir. [Bileşim](../../../src/render/materials/terrainComposite.ts) bunu sabit pürüzlülükle çarpar, normalleri arazi teğet uzayında birleştirir. Uzak renk örneği 25–100 m arasında karışıma girer, 0,23 ölçek ve 0,6 radyan dönüş kullanır. Mevcut mip seviyeleri, süzme ve uzak karışım korundu. Ek normal damgası ve yeni shader yok.

[Harita üretimi](../../../tests/smoke/tge/naturalSurfaceMaps.mjs) sarılan komşuluklarla renk parlaklığının yerel değişimlerinden yaklaşık kabartma çıkarır. `flipY` yönünü hesaba katar. D'de ince saplar ve taneler renk ile yükseklikte birlikte işlenir. [E](../../../tests/smoke/tge/naturalSurfaceSoft.mjs) normalin yatay bileşenlerini küçültüp vektörü yeniden birim uzunluğa getirir. Bunlar fiziksel tarama verisi değildir. [Kenar kontrolünde](../../../.forge-cache/tge/surface-i7da2t/edges.json) E'nin dokularında karşı kenarlar arasındaki ortalama kanal farkının içerideki komşu piksel farkına oranı 0,62–1,11. Bu kontrol döşeme sınırındaki ani sıçramaları arar. Desen tekrarını ayrıca görüntülerden değerlendirmek gerekir.

Özgün deney kopyası korunuyor. Kaynak bazalt dokusunun paket kaydında `LicenseRef-forge-unverified` yazıyor. Türevleri aynı durumu taşır.

## Görsel sonuç

**İlk tercihim E.** Ot diplerinde ve 75. metrede, toprağa karışan kısa kuru saplar ve daha küçük taşlar görülüyor. C'deki kabarık yaprak konturları ve D'deki sert tane görünümü azaldı. B1 ile C arasında renk ve ölçek aynı olduğu için haritaların katkısını bu ikiliden okuyun. D ve E birden çok değişkeni birleştiriyor. Normal ile pürüzlülüğün ayrı ayrı payları ölçülmedi.

- **Çayır ve toprak.** A 1 km'deki bulanıklığı koruyor. B1 iri lekeleri azaltıyor. B2'de yakındaki çatlaklar daha net, orta uzaklıkta küçük çakıllar ve çayır aynı tona yaklaşıyor. C'de gölgedeki toprakta çakılların etrafı kabartmalı bir yüzey gibi görünüyor. E'de belirgin cila görmedim. D yakında daha keskin ama açık yamaçta fazla taneli ve kahverengi.
- **Kaya.** Kaya boyası açısında E'nin çatlağı ve tane boyu zemini daha iyi anlatıyor. Başlangıçta sağdaki iri plakaların düz yan kesiti ve model yüzündeki çizgiler sürüyor. Model kenarı ve gölgesi yer yer zeminden ayrılıyor. 75. metrede soldaki yuvarlak taş hâlâ kopuk görünüyor. Dik yüzde izdüşüm uzaması ve güneşe bakan kenardaki ince parlaklık kaldı.
- **Referanslar.** İlk fotoğrafta otlar taş kenarını yer yer gizliyor. Hills'te kökler arası renk boşluğu azalsa da kümeler tek tek sayılabiliyor. İkinci fotoğraftaki alçak çalıların, açıklıkların ve kayaların oluşturduğu ara kuşak Kontrol 1'de hâlâ zayıf. Kontrol 2'de tam örtü kamerayı kapatıyor. Kontrol 3 ve genel görünümde E'de belirgin döşeme sınırı veya düzenli ızgara görmedim. Uzakta geniş, tekdüze alanlar kalıyor. Yeni bir shader denenmedi.

## Yürüyüşte sınırlar

İki E klibi de 1920 × 1080, 30 kare/sn MP4. Çıplak zemin 38,33 sn, tam örtü 38,10 sn. Her iki geçişte Rapier kapsülü 301 noktada zemini buldu, engel çıkmadı. En büyük kot farkı 7,8 cm, ardışık adım 24,2 cm. Kayıtlı kamera hareketi kullanıldı. Oyuncu denetleyicisiyle yürünmedi.

Rota boyunca örnek kareleri ve çıplak klipte 10,2 sn, örtülü klipte 18,8 sn civarında ardışık dokuzar kareyi inceledim. Çakıllarda sürekli bir moiré bandı veya düzenli parıltı görmedim. Ot uçlarında noktalı kenarlar ve hareket sırasında küçük sıçramalar seçiliyor. 30. saniye civarında dal kamerayı kapatıyor. Örtülü kaynak WebM'de 976 görüntü var, en uzun kayıt aralığı 165 ms. MP4 dönüşümü 30 kare/sn için kare tekrarlıyor. Bu nedenle küçük titreşimler ve parıldama için kesin kabul veremiyorum.

İlk tam örtülü 75 m çekiminde bazı otların görünürlüğü kısa bekleme süresine göre değişti. Bu açıda doğrudan 75. metrede açılan, yükleme sonrasında 6 saniye daha beklenen `hold-half.png` kareleri panelde kullanılır. İlk çekimler de aynı klasörlerde korunur. Diğer açılarda canlı rüzgâr ve bitki geçişlerinin anı değişebilir. Boyayı tek başına karşılaştırmak için çıplak kareleri kullanın.

## Performans

Pencereli Chrome 157, NVIDIA Ampere, gerçek WebGPU zaman damgaları, 1920 × 1080 High, DPR 1, uyarlama kapalı, 44°, saat 16.00, yaz, açık ve kuru hava. Her rotadan önce 10 sn ısınma. Uçuş 60 m, yürüyüş 150 m, hız 4 m/sn. Ölçüm sırasında video kodlanmadı. Her satır tek geçiştir. Farkların tamamını materyale bağlamak mümkün değil.

| Tam örtülü yürüyüş | Ort. ms | p95 | p99 | GPU ms | CPU gönderim ms | Tepe MiB | Doku MiB | İlk hazır sn |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| U | 16,44 | 34,3 | 50,1 | 9,59 | 16,49 | 501,52 | 462,44 | 18,06 |
| A | 16,42 | 34,1 | 49,0 | 9,56 | 15,53 | 501,55 | 462,44 | 16,74 |
| B1 | 16,37 | 34,0 | 49,5 | 9,93 | 14,72 | 501,55 | 462,44 | 16,79 |
| B2 | 16,47 | 34,2 | 50,0 | 9,89 | 16,02 | 501,57 | 462,44 | 16,34 |
| C | 18,02 | 35,0 | 50,0 | 10,49 | 16,47 | 522,92 | 483,77 | 17,46 |
| D | 18,28 | 35,2 | 50,6 | 10,37 | 17,45 | 522,88 | 483,77 | 16,33 |
| E | 17,81 | 34,7 | 47,9 | 9,85 | 16,80 | 522,88 | 483,77 | 19,95 |

**Bütün yürüyüşler 14 ms ortalama ve 16,6 ms p95 sınırlarını aştı.** Medyan çizim sayısı 339–340. U ve E çıplak uçuşunda sırasıyla ortalama 6,38 ve 6,45 ms, p95 8,2 ve 7,2 ms, p99 12,1 ve 8,5 ms. GPU 5,15 ve 5,91 ms, CPU gönderim 4,19 ve 5,00 ms. İlk hazır tuval 5,01 ve 4,27 sn. Bu uçuşta tüm adaylar iki sınır içinde. Paneldeki tablolar her satırın kaynak kaydına bağlı.

GPU sütunu kayan zaman damgası ortalamalarından, CPU çizim gönderiminden gelir. Birbirine eklenmezler. Tepe, WebGPU API'sinde izlenen tampon ve dokuların toplamı, doku sütunu ise rota sonunda canlı kalan dokular. Sürücünün tüm belleğini kapsamaz. İlk hazır süresi sayfanın açılışından ilk hazır tuvale kadar geçen süredir. Disk ve sürücü önbellekleri temizlenmedi.

C, D ve E'nin ek PNG dosyaları 8,15 / 15,74 / 9,03 MiB. E'de normal haritalarını küçültmek doku belleğini azaltmadı. Aynı dizinin `riverbed` katmanında `M_Sand_Dry` zaten 1024² normal kullanıyor. [Dizi](../../../src/render/materials/terrainLayerArray.ts) her dilimi en büyük boyuta çıkarıyor. İki çayır, bir toprak ve bir kaya dilimi mip seviyeleriyle birlikte 21,33 MiB ekliyor. Pürüzlülük renk alfasında.

## Yeniden üretim

Node 24, Chrome, ffmpeg ve ffprobe gerekir. Yeni bir klasör kullanın. Yerel panel, projeler ve medya `.forge-cache` temizlenirse kaybolur. Referans fotoğrafları masaüstünden okunur.

```powershell
$source = '.forge-cache/tge/cover-JCJpMa'
$run = node -e "console.log(require('fs').mkdtempSync('.forge-cache/tge/surface-'))"
$env:FORGE_SMOKE_PORT = '5548'
node tests/smoke/tge/naturalSurface.mjs $source $run U A B1 B2
node tests/smoke/tge/naturalSurfaceMeters.mjs $run U A
node tests/smoke/tge/naturalSurfaceMaps.mjs $run B1
node tests/smoke/tge/naturalSurface.mjs $source $run C D
node tests/smoke/tge/naturalSurfaceSoft.mjs $run
node tests/smoke/tge/naturalSurface.mjs $source $run E
node tests/smoke/tge/naturalSurfaceCapture.mjs $run bare U A B1 B2
node tests/smoke/tge/naturalSurfaceCapture.mjs $run meter U4 A4
node tests/smoke/tge/naturalSurfaceCapture.mjs $run bare C D
node tests/smoke/tge/naturalSurfaceCapture.mjs $run rock,covered U A B1 B2 C D
node tests/smoke/tge/naturalSurfaceCapture.mjs $run bare,rock,covered E
node tests/smoke/tge/naturalWalk.mjs $run/E Hills --bare
node tests/smoke/tge/naturalWalk.mjs $run/E Hills
node tests/smoke/tge/naturalSurfaceCapture.mjs $run hold U A B1 B2 C D E
node tests/smoke/tge/naturalSurfaceReport.mjs $run E
```

Mevcut E kopyasını açmak için repo kökünde `npm.cmd run forge -- dev --project .forge-cache/tge/surface-i7da2t/E/starter --port 5548` ve ardından [Hills editörü](http://127.0.0.1:5548/?editor&level=content/levels/Hills). World Builder ile yeniden üretmek yerel materyal bağlantılarını kaldırır. Hazır level'ı açın.
