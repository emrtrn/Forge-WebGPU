# Kar yüzeyi geliştirme raporu

30 Aralık 2026 · Forge-WebGPU · İncelenen Git sürümü `b55b5847`

Bu belge kullanıcı gözlemlerini, kaynak kod incelemesini ve önerilen kabul senaryolarını bir araya getirir. Canlı WebGPU sahnesinde yeniden üretim, fizik ölçümü ve performans karşılaştırması yapılmadı. KAR numaraları bu raporun iş başlıklarıdır. Uygulama kararları ve eşik önerileri henüz onaylanmadı. Projenin ilerleme kaydı [ana planda](../planned/FORGE_WEBGPU_REBUILD_PLAN.md) tutulur.

## 1. Sorunların özeti

| Kullanıcı gözlemi veya isteği | İncelemenin sonucu | Öncelik |
|---|---|---|
| Kar kalın görünse bile yolda iz çıkmıyor, teker zemin seviyesinde hızla ilerliyor. | Yolun fizik örnekleyicisi kar kabulünü sıfırlıyor. Görünen kalınlığın hangi geometriden geldiği sahnede ayrıştırılmalı. | Kritik |
| Çatı ve köprülerde kar yükselmeli, köprüde teker izi oluşmalı. | Genel malzeme kaplaması var. Araziye özgü yükselti ve kar izi hesabı bu yüzeylerde eksik. | Yüksek |
| Kar derinleşince kaldırım ve farklı yükseklikteki nesneler düzleşiyor. | Arazi karı kendi tabanına göre yükseliyor. Her nesnenin üst yüzeyini ayrı taban olarak korumak gerekiyor. | Kritik |
| Kar biriktikten sonra nehrin sığ bölgeleri donmalı. | Göl için karla donma hesabı var. Nehirde derinlik ve akışa bağlı yerel donma gerekiyor. | Orta–yüksek |
| Kar önce birikim alanlarında yükselmeli. | Görsel örtü yerel başlıyor, kalınlık artışı genel tam örtü koşulunu bekliyor. | Yüksek |

## 2. Yol, teker teması ve izler

### Kod bulguları

- [roadSurface.ts](../../src/engine/terrain/roadSurface.ts#L19) içinde `NO_SNOW` kar kabulünü sıfırlıyor. Aynı dosyada tüm yol katmanları bu ayarı alıyor. Yolun kuru ve ıslak malzeme karışımı ayrıca hesaplanıyor.
- [roadMeshes.ts](../../src/render/sync/roadMeshes.ts#L218) yolu yağış engeli ve hava etkisi alan yüzey olarak kaydediyor. [roadTracks.ts](../../src/render/materials/roadTracks.ts#L61) yumuşak yol izlerini çiziyor. Bu yolun arazi kar oluğu ve kenar yığılmasını da çizdiği varsayılmamalı.
- [terrainSurface.ts](../../src/engine/terrain/terrainSurface.ts#L291) temas noktasında kar derinliği ve kar payını hesaplıyor. [terrainDeformation.ts](../../src/engine/terrain/terrainDeformation.ts#L121) kar payı eşiğin altındaysa iz ve batma hesabına sıfır derinlik veriyor. [vehiclePhysics.ts](../../src/engine/physics/vehiclePhysics.ts#L567) teker desteği, gömülme ve gövde direnci için bu zincirden gelen kar yüksekliğini kullanıyor.
- [terrainSnow.ts](../../src/engine/environment/terrainSnow.ts) tam kabulde 10 cm derinlikte kar tutuş profiline geçiyor. Fiziksel iz eşiği %50 kar payı. Görsel geçiş %25'te başlıyor. Oluk derinliği yerel kalınlığın en çok %85'i, kenar yükseltisi %40'ı kadar.

### Önerilen davranış

Yolun gerçek temas noktasını ve normalini kullan. Karın taşıdığı teker yükle birlikte batsın, derin kar hareket direncini artırsın. Patinaj ve tekrarlı geçişler karı sıkıştırsın, oluk kenarında kar yığılsın. Kar incelirken asfalt, çakıl, stabilize ve toprak profilleri yeniden etkili olsun. Yeni yağış izleri kademeli doldursun.

Yalnızca `snowAccept` değerini değiştirmek yeterli kabul edilmemeli. Yol örnekleyicisine hava durumunun ulaştığını, yolun kendi yağışını engellemediğini, tekerin doğru yüzeye iz yazdığını ve yol çiziminin aynı izi okuduğunu ayrı ayrı doğrula.

## 3. Statik yüzeyler ve yükseklik farkları

[surfaceWeather.ts](../../src/render/materials/surfaceWeather.ts) statik malzemelerin kar görünümünü yönetiyor. [terrain.ts](../../src/render/materials/terrain.ts#L594) ve [terrainSnow.ts içindeki yükseklik örnekleyicisi](../../src/render/sync/terrainSnow.ts#L74) ise araziye özgü yükseltiyi hesaplıyor. [surfaceCover.ts](../../src/render/materials/surfaceCover.ts#L220) arazi ve diğer yüzeylere yağış açıklığını farklı uyguluyor. Özellikle örtülü arazinin nesne içinden görünmesi ve üst yüzeyin kendi kendini gölgelemesi sınanmalı.

**Hedef hesap** — Her yüzeyin kar üst kotu, kendi taban kotuna yerel kar kalınlığı ve iz kenarı yığılması eklenip sıkışma derinliği çıkarılarak bulunur. Yerel kalınlık rüzgâr etkisini zaten içeriyorsa ikinci kez eklenmez.

| Yüzey | Taban kotu | Eşit yerel kar | Beklenen üst kot |
|---|---:|---:|---:|
| Yol | 0 cm | 70 cm | 70 cm |
| Kaldırım | 15 cm | 70 cm | 85 cm |
| Birinci nesne | 30 cm | 70 cm | 100 cm |
| İkinci nesne | 60 cm | 70 cm | 130 cm |

Bu kontrollü deneyde yüzeyler yatay, açık, tam kar kabul eden ve izsiz olmalı. [Ortam şemasında](../../src/features/world-environment/schema.ts#L125) varsayılan azami kalınlık 40 cm. Deney için sınırı en az 70 cm yap ve yerel dalgalanmayı sabitle veya ölçerek hesaba kat. Üretim varsayılanını değiştirme. Kenarların uzağında iki nesne arasında 30 cm fark korunmalı.

- Çatı, platform, kaya ve kaldırımın açık üst yüzeyleri eğim ve malzeme oranında kar tutmalı. Dikey duvar ve kapalı garaj zemini doğrudan yağış almamalı.
- Düşük poligonlu yüzeylerde mevcut köşe sıklığı iz için yetersizse ayrı kar geometrisini değerlendir. Kenar yumuşatması basamak farkını silmemeli. Arazi karı nesnelerin içinden taşmamalı.
- Köprü tabliyesi, altındaki yol, arazi ve su aynı X/Z konumunda bulunabilir. [Kar izi alanı](../../src/engine/terrain/terrainDeformation.ts#L265) X/Z ile örnekleniyor. Yüzey kimliğiyle ayrımı yazma, okuma, çizim ve varsa kayıt yükleme boyunca koru. Tek üst kot haritası alt geçitteki aracı ayırt edemez.
- Köprü altına yeni kar düşmemesiyle önceden birikmiş karın erimesini ayrı ele al. Nehir derinliği maskesi yukarıdaki köprü karını silmemeli.

## 4. Birikim önce nerede başlamalı?

[patchySnow](../../src/engine/environment/surfaceResponse.ts#L155) görsel örtüyü bölgesel yayıyor. Hemen altındaki `snowCoversTerrain` hem `coverage >= 1` hem `spread >= 1` istiyor. [surfaceCondition.ts](../../src/engine/environment/surfaceCondition.ts#L90) bu koşul sağlanmadığında derinliği sıfırlıyor. [surfaceCover.ts](../../src/render/materials/surfaceCover.ts#L290) çizim derinliğini de sınırlıyor. Mevcut ±%16 dalgalanma kalınlığı çeşitlendiriyor ancak başlangıç zamanını değiştirmiyor.

Önce çukurlar, yol kenarları ve rüzgâr altında kalan açık bölgeler beyazlaşıp yükselsin. Ardından düz alanlara yayılsın. Tepelerde ve dik yamaçlarda daha az kar kalsın. Erimede ince bölgeler önce açılsın. Mevcut yama desenini başlangıç noktası olarak kullan. Gerçek çukur ve rüzgâr koruması için gereken ek veriyi ayrıca değerlendir.

Genel kar miktarını yerel örtüden ayır. Kısmi örtüde bazı noktalar yükselirken diğerleri çıplak kalabilmeli. `snowSpread < 1` durumunda kar tutan yamaların kalınlaşması öneriliyor. Bu, bugünkü ayar anlamını değiştirir. Editör açıklamasını, erimeyi, izlerin silinmesini, arazi çizim sınırlarını ve göl donmasını birlikte incele. Ortak koşulu her yerde doğrudan kaldırma.

## 5. Sığ nehir bölgelerinde donma

[lakeIce.ts](../../src/engine/water/lakeIce.ts) ve [göl çizimi](../../src/features/water/render.ts#L198) kar derinliğinden buz miktarı üretiyor. Nehir için [riverCurrent.ts](../../src/engine/water/riverCurrent.ts) ve [riverCalm.ts](../../src/engine/water/riverCalm.ts) üzerinden yerel derinlik ve akış verilerini incele. Su altında bastırılan arazi karını donma girdisi yapmak donmayı engelleyebilir. Birikmiş çevre karını başlangıç sinyali olarak kullan.

| İlk görsel deneme için öneri | Değer |
|---|---:|
| Donma başlangıcı / tam donma potansiyeli | 10 / 40 cm birikmiş kar |
| Güçlü donma | 0–25 cm su derinliği |
| Kademeli azalma | 25–80 cm su derinliği |
| Donmayı bastırma | 80 cm üzeri derinlik veya 1,5 m/sn ve üzeri akış |

Bu değerler deneme ayarlarıdır. Sığ ve yavaş kıyılarda parçalı buz oluşsun. Akıntılı orta kanal ve çağlayanlar açık kalsın. Buz arttıkça dalga ve köpük azalsın, buz üstünde kar tutabilsin. Açık su hareketi sürsün. Çözülme kademeli olsun. İlk kapsam görsel donmadır. Taşıma kapasitesi, kırılma ve araç çarpışması ayrıca kararlaştırılmalı.

## 6. Ortak hesap ve performans

Fizik ve çizim aynı yüzey kimliği, taban kotu, normal, yağış açıklığı, malzeme kabulü, yerel kalınlık ve deformasyon verilerinden tutarlı sonuç üretmeli. Tekerin sıkışmış kar içindeki destek yüksekliği görsel kar üst kotundan farklı olabilir. Bu fark ölçülebilir olmalı.

Önce mevcut araç kar desteğini yeniden kullanmayı değerlendir. Her yağış adımında tüm Rapier çarpışma geometrilerini yenilemekten kaçın. Yakında ayrıntılı geometri ve izler, orta mesafede sade geometri, uzakta malzeme kaplaması değerlendirilebilir. Mesafe geçişlerinde kot sıçramasını, karsız sahne maliyetini ve çok katlı iz alanlarının bellek kullanımını ölç.

## 7. Önerilen çalışma sırası ve kabul senaryoları

| İş | Kapsam | Kabul kanıtı |
|---|---|---|
| KAR-01 | Ortak kar örnekleme hesabı | Aynı noktada fizik ve çizim girdilerini karşılaştır. Mevcut arazi davranışını koru. |
| KAR-02 | Yol fiziği ve izler | Aynı araç ve gazla kuru, 10 ve 30 cm karlı yol geçişlerini karşılaştır. Destek, batma, hız, iz ve yol–arazi geçişini kaydet. |
| KAR-03 | Yerel başlangıç | Tam örtüden önce birikim alanı yükselirken komşu açık nokta çıplak kalsın. Kısmi yayılmayı da dene. |
| KAR-04 | Statik kar geometrisi | Çatı ve platform yükselsin. Dikey duvar ve kapalı garaj kuru kalsın. |
| KAR-05 | Taban kotları | Bölüm 3'teki dört kotu ölç. Nesne içinden kar taşmadığını yandan doğrula. |
| KAR-06 | Köprü ve üst üste yüzeyler | Aynı X/Z üzerinde iki kotta ayrı sürüş yap. İzler iki yönde de diğer kata geçmesin. |
| KAR-07 | Nehir buzu | Sığ kıyı, derin kanal, hızlı sığ kesim ve çözülmeyi karşılaştır. Göl davranışını koru. |
| KAR-08 | Yağış ve erime | Yeni kar izleri doldursun. Tam erimede eski izler yeniden görünmesin, zemin profili geri gelsin. |
| KAR-09 | Görsel ve performans kabulü | Gerçek WebGPU'da aynı kamera ve rota ile önce/sonra kare süresi, bellek, yakın ve uzak görünüm kanıtlarını kaydet. |

## 8. Sonraki oturum için başlangıç

İlk iş **KAR-01**. Önce [CLAUDE.md](../../CLAUDE.md), Git durumu ve güncel ana planı kontrol et. İnceleme sırasında ana plan zaten değiştirilmişti. Mevcut çalışmaları koru. Rapordaki kod bağlantılarını güncel sürümle karşılaştır.

1. Kuru ve karlı arazi ile yol için temas noktasından çizime kadar veri akışını izle. İlk ayrışmayı kaydet. Yolun üstünde görünen karın kaynağını ayır.
2. Mevcut arazi hesabını koruyarak ortak örnekleme için gereken en küçük değişikliği belirle. Yeni mimari karar gerekiyorsa seçenekleri ve etkilerini kullanıcıya sun.
3. KAR-01 için ilgili testleri bir kez çalıştır. Çizim kabulünü gerçek WebGPU'da ayrıca doğrula. Yapılamayan kontrolleri açık bırak. Sonucu ve KAR-02'ye geçiş koşullarını raporla.

**Kopyalanabilir başlangıç komutu**

> docs/research/SNOW_SURFACE_DEVELOPMENT_REPORT.md belgesini oku. Güncel kodla bulguları doğrula ve KAR-01 çalışmasını başlat. İlk oturumun kapsamını ortak kar örneklemesiyle sınırla. Mevcut değişiklikleri koru. Sonuçları, doğrulama sınırlarını ve sıradaki işi bildir. Commit veya push yapma.
