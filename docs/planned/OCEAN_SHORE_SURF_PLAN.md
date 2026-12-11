# Ocean aktörü için sahil dalgası ve köpük planı

**11 Aralık 2026 · Faz 5 kıyı görsel kabulü tamamlandı.**

Hedef, sahilden bakarken tek bir dalgayı açık sudaki kabarıklığından kumda bıraktığı ıslak ize kadar takip edebilmek. En ayırt edici an üçüncü videoda görülüyor. Yeni bir tepe kıyıya yaklaşırken önceki dalganın ince köpüğü hâlâ sığlığın üzerinde. İlk oynatılabilir kesit bu anı sade bir kum kıyısında kuracak. Ardından aynı hareket gün batımı ışığında, kaya dibinde ve iskele altında sınanacak.

## Üç videoda ne görülüyor?

![Her videodan zaman damgalı üç ardışık örnek. Üstte gün batımındaki tepe, ortada kumdaki su kenarı, altta iki dalganın örtüşen köpüğü.](../research/ocean-shore/video-reference.jpg)

| Kaynak | Görüntüde izlenebilen hareket ve görünüm | Forge'da karşılaştırılacak ayrıntı |
| --- | --- | --- |
| **1.mp4** · 21,0 sn · özellikle 8–11 sn | Gün batımında alçak tepenin ışığa bakan yüzü ile koyu yüzü seçiliyor. Önce kesintili bir kenar beliriyor, kayalara geldiğinde beyaz parçalar genişliyor. Ön plandaki çok sığ, parlak yüzey güneş izini taşıyor. | Sahil hizasından tepe siluetini, ince film üzerindeki ışık izini ve arkadaki sakin denizi aynı çekimde okumak. Karanlık ışıkta köpüğün dokusunu korumak. |
| **2.mp4** · 28,4 sn · 9–16 sn ve 18–25 sn | İskele yanındaki kumda öndeki su kenarı geniş, kavisli bir dil oluşturuyor. 13–15,5 sn arasında bu kenar ile onun deniz tarafındaki beyaz kırılma ayrı ayrı seçiliyor. Sonraki yakın geçişte köpük aralarından koyu sığ su görünüyor. | Dalga tepesinin kırıldığı yer ile suyun kuma ulaştığı en ileri nokta arasındaki mesafeyi göstermek. Çekilmede ıslak kumun eğrisini ve iskele ayaklarının sudaki yansımasını korumak. |
| **3.mp4** · 33,6 sn · 1–4 sn, 10–13 sn ve 21–25 sn | Gündüz ışığında yeşil-mavi, yarı saydam bir sırt yükseliyor. Tepe kıyı boyunca yer yer beyazlıyor. Öndeki eski köpük delikli bir örtüye ayrılırken arkadan yeni bir sırt geliyor. Kayalar arasındaki su, kumsaldan farklı bir kenar çiziyor. Kamera iskele hizasına inince tepenin yüksekliği belirginleşiyor. | Yüksek eğik açıdan iki dalganın izini birlikte, su seviyesinden ise tepe profilini göstermek. Sığdaki taban, beyaz köpük boşluklarından görünmeli. |

Klipler 30 kare/sn. Zamanlar kaynak videolara aittir. Kamera hareketli ve sahnede kalibre edilmiş bir uzunluk yok. Dalga yüksekliği, hızı, periyodu ve köpük ömrü için metre veya saniye cinsinden hedefler uygulamada Forge sahnesinden ölçülecek. Kayaların ve iskele ayaklarının çevresinde görülen desenler görsel temas hedefidir. Videodan kullanılan simülasyon tekniği çıkarılamaz.

## Başlangıçtaki Ocean ve iyileştirme noktaları

| Başlangıçtaki kod yolu | Planı etkileyen bulgu |
| --- | --- |
| [Ocean bağlama](../../src/features/water/render.ts), [FFT simülasyonu](../../src/render/water/oceanSimulation.ts), [LOD ızgarası](../../src/render/water/oceanGrid.ts) | Açık denizde spektral dalgalar ve kamerayı izleyen halkalar hazır. Su sorgusu bağlı alanı ve ortalama deniz kotunu kullanıyor. Görsel tepe yüksekliği ile yüzme/fizik sorgusunun anlamını ayrı tutmak gerekiyor. |
| [Kıyı alanı](../../src/engine/water/oceanShore.ts), [GPU derinlik ve kıyı örneklemesi](../../src/render/water/oceanDepth.ts) | Araziye bağlı ıslak alan, sığ suda dalga seyahat süresi ve kuru kıyıya erişim bilgisi var. Seyahat alanının en uzun ekseni en fazla 512 örnek. Küçük kayalar ve dar koylarda bu alanın çözmediği ayrıntılar olabilir. Örneğin bağımsız bir kaya mesh'i arazi yükseklik alanında görünmez. |
| [Su materyali](../../src/render/water/waterMaterial.ts) | Açık deniz dalgası sığlıkta azalıyor. Yerel kıyı yüksekliği şu anda seyahat süresi ve saatle sürülen, katsayısı 0,075 m olan bir sinüs. FFT tepe köpüğü sığda azalırken kıyı köpüğünün ana maskesi derinlikten geliyor. Daha belirgin bir tepe için önce profil ve kırılma konumu, ardından o tepeye bağlı köpük üretimi gerekiyor. |
| [Kıyı hareketi](../../src/render/water/shoreSwash.ts), [ortak parametreler](../../src/engine/water/shoreSwash.ts), [arazi etkisi](../../src/render/water/terrainWaterEffects.ts) | Su ve zemin aynı saati kullanıyor. İlerleme, geri çekilme, film ve geride kalan köpük mevcut. Ocean kıyı periyodu yaklaşık 3,14 sn, kara tarafındaki bant 4 m genişlik ve 0,35 m yükseklikle sınırlı. Eğimle değişen erişim ve dalgalar arası iz bu temel üzerinde geliştirilebilir. |
| [Aktör şeması](../../src/features/water/schema.ts), [World Builder zemin örtüsü](../../src/engine/worldbuilder/groundCover.ts) | Rüzgâr, uzun dalga yönü ve gücü, tohum, kıyıya tırmanma, çekilme ve köpüğün sönmesi için ayarlar var. Kırılma, su sütunu rengi, soğurma, planar yansıma ve kumsal/taban malzemesi birlikte nihai görüntüyü belirliyor. Aynı Ocean ayarını iki ışıkta sınamak renk hatasını ayırmayı sağlar. |

Bu çalışma [Faz 7'nin kabul edilmiş su sistemi](../archive/PHASE_7.md) ve [PLE-11 kıyı hareketi](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md) üzerinden ilerler. [Okyanus ekosistemi araştırması](ForgeWebGPU_Procedural_Ocean_Ecosystem.md) ayrı bir çalışma alanıdır. İlk teslim için habitat üretimi, hareketli varil fiziği, tekne izi veya hacimsel akışkan simülasyonu gerekmiyor.

## Uygulama sırası ve faz kabulü

### Faz 0 · Aynı sahilde karşılaştırılabilir başlangıç kaydı

- [x] Island veya geçici bir Coast kopyasında biri yumuşak kum eğimi, diğeri kayalı temas içeren iki kıyı seç. Sabit kamera pozlarını, deniz kotunu, tohumu, Ocean ayarlarını, ışığı ve kalite profilini kaydet. İskele benzeri birkaç ayak yeterli. Var olan düzenlenmiş sahneleri kullanırken çekimleri geçici kopyadan al.
- [x] Suya yakın yan açıdan tepe siluetini, yukarıdan eğik açıyla kırılma ve kumdaki su kenarını, oyuncu yüksekliğinden kaya ve iskeleyi çek. Aynı kum kıyısını gündüz ve alçak güneşle kaydet. Her klip en az üç dalga içersin. Sabit kameradan sonra kısa bir kıyı yürüyüşü ekle.
- **Çıkış ölçütü.** Her poz yeniden kurulabiliyor. Tek bir kıyı kesitinde tepenin kırıldığı yer, suyun en ileri ve en geri ulaştığı yer ile köpüğün görünür kaldığı süre işaretlenmiş. Mevcut görüntüde seçilemeyen özellik kayda bu şekilde geçer. Faz 7'nin tarihî ölçümüne ek olarak güncel GPU ve bellek başlangıç değeri alınır.

**Başlangıç kaydı.** `7c58d3ab` revizyonundaki World Builder CoastBare kopyası, batı kıyısı, tohum 1203, deniz kotu 0 m. İki kaya ve altı iskele ayağı yalnızca geçici SurfCoast sahnesine eklendi. Yaz, açık hava, öğlen 12.00 ve alçak güneş 17.45. Chrome'da gerçek WebGPU (NVIDIA Ampere), 1280 × 720 High, DPR 1. Beş klip 30 kare/sn ve 10 sn. Pozlar ve aktör ayarları yerel `.forge-cache/tge/ocean-surf-lSl0FC/clips/capture.json` kaydında. Tekrar çekim için [çekim betiği](../../tests/smoke/oceanShoreCapture.mjs) bir CoastBare level dizini alır.

| Poz | Sahne GPU p95, render + compute (ms) | Canlı ve tepe GPU kaynak belleği (MiB) |
| --- | ---: | ---: |
| Kum, eğik | 2,03 | 215,34 |
| Kum, yan | 1,84 | 215,34 |
| Kum, alçak güneş | 2,03 | 215,34 |
| Kaya ve iskele | 1,97 | 215,34 |
| Kıyı yürüyüşü | 1,97 | 215,34 |

Her poz için 60 GPU örneği var. Değerler tüm sahneye ait. Faz 7’deki Ocean açık/kapalı farkıyla doğrudan karşılaştırılamaz.

Eğik çekimde `z = 0` kesiti `x = −287…−271 m` boyunca kaydedildi. Durgun su çizgisi yaklaşık `x = −276,04 m`. Mevcut 0,06 m azami geri çekilme, taban profilinde `x ≈ −280,04 m` noktasına karşılık geliyor. Bunlar su ağının sıfır opaklık derinliğinden hesaplanan sınırlar. Kumdaki ince film, ıslak iz ve geri çekilen su, görüntüden ayrı ayrı hassas ölçülemiyor. Yerel `transect.png` dosyasında satırlar klibin kareleri, sütunlar bu kıyı kesiti. `x = −280 m` noktasındaki belirgin köpük izi 66–83. karelerde yaklaşık 0,6 sn izleniyor. Yan ve eğik klipte ayrı bir kırılma tepesi seçilemiyor.

### Faz 1 · Kıyıya dönen ve sığlıkta dikleşen tepe

- [x] Mevcut seyahat alanını yerel ilerleme yönü ve zamanlama için kullan. Açık su ile sığlık arasında uzun dalga yönünü kıyı yönüne yumuşakça çevir. Kırılmanın yerini yerel derinlik, taban eğimi ve yaklaşan dalganın gücüyle belirle. Sabit tohumla birbirini izleyen dalga gruplarının yüksekliğini ve kıyı boyunca varışını sınırlı ölçüde değiştir.
- [x] Ocean'ın mevcut ızgarasında kıyıya bakan yüzü dikleşen, tepe geçince yayılan bir dalga profili dene. Tepe konumu, yüzey normali ve sonraki fazın köpük kaynağı aynı dalgadan türesin. Sığlık ile FFT kademeleri arasındaki geçişi, nehir ağzındaki sönümü ve LOD halkalarının birleşimini kontrol et.
- **Çıkış ölçütü.** Köpük görünümü kapatılmış bir teşhis çekiminde dahi tepe yandan izlenebiliyor. Eğik görünümde bir tepe eğri kıyının farklı noktalarına farklı anlarda varıyor. Kamera yürürken tepe dünyaya bağlı kalıyor. Izgara yakın çekimde profili temsil edemiyorsa yalnız yakın kıyıdaki çözünürlüğü ve maliyetini ölçüp karar ver.

**İlk uygulama.** [Ocean kıyı profili](../../src/render/water/oceanSurf.ts) mevcut seyahat alanını ve swash saatini kullanıyor. Derinlik, doğal arazi üçgeninin eğimi ve tohumlu dalganın gücü tepenin dikleşip sönmesini belirliyor. Tepe yüksekliği ve yüzey normali aynı profilden geliyor. Normal, LOD birleşiminde yer değiştirmeyle birlikte harmanlanıyor. En yakın ızgara aralığı 0,75 m.

Köpük kapalı eğik, yan ve yürüyüş klipleri yerel `.forge-cache/tge/ocean-surf-9DeJeX/clips/` dizininde. Eğik çekimde kıyı boyunca ilerleyen sırt, yan çekimde sırtın aydınlık ve gölgeli yüzleri seçiliyor. Sahne GPU p95 sırasıyla 1,97 / 1,84 / 1,90 ms, izlenen tepe bellek yaklaşık 215,34 MiB. Bu değerler köpüksüz teşhis koşusuna ait. Island'da açık deniz dalgası ve su altı smoke testi gerçek WebGPU'da geçti.

Aynı CoastBare sahnesinde geçici River şeridi Ocean ile birleştirildi. `river-mouth` klibinde Ocean tepesi ağızda sönüyor. Şeridin düz sınırı teşhis sahnesinin geometrisinden geliyor. Kameranın sabit hedefe bakarak 36 m geri çekildiği `lod-crossing` klibi ilk 24 m halkasını geçiyor. Dalga yerinde kalıyor ve birleşimde açık bir geometri aralığı görülmüyor. Her iki çekim yerel `.forge-cache/tge/ocean-surf-xaXGiS/clips/` dizininde.

### Faz 2 · Kırılma köpüğü ve önceki dalganın izi

- [x] Köpüğü üç evrede çiz. Dikleşen tepenin yalnız kırılan bölümü beyazlasın. Kırılan su kıyıya ilerlerken arkasında daha geniş, delikli bir köpük örtüsü taşısın. İncelen örtü suyun geri akış yönünde uzayan, aralarında temiz su görünen parçalara ayrılsın.
- [x] İlk uygulamada mevcut köpük dokusunu, dünya koordinatlarını, yerel hareket yönünü ve son iki dalganın zamanını kullan. Aynı noktaya sonraki dalga ulaştığında eski izin gücü yaşına bağlı olsun. Kalite karşılaştırması bu yaklaşımla taşınamayan bir iz gösterirse ancak o zaman sınırlı kıyı alanında geçmiş tutmanın maliyetini ölç.
- **Çıkış ölçütü.** Üçüncü videonun 10–13. saniyeleriyle yan yana bakıldığında yeni tepe, eski köpük ve aralarındaki açık su tek kompozisyonda seçiliyor. Örtü kıyı boyunca yer yer açılıyor. Üç çevrimlik klipte desenin topluca sıfırlanması, kıyıyı çevreleyen sabit beyaz bant veya kamerayla kayan köpük görülmüyor.

Köpük kaynağı aynı dalganın tepe zamanını ve kırılma derinliğini okuyor. Su üstündeki üç maske kırılan tepeyi, tepenin arkasındaki örtüyü ve önceki geçişten kalan denize doğru akan parçaları çiziyor. Desen dünya koordinatlarından ve mevcut köpük dokusundan geliyor. Eğik, yan ve yürüyüş WebGPU klipleri yerel `.forge-cache/tge/ocean-surf-iy3Wzy/clips/` dizininde. Eğik çekimde ilerleyen kırılma çizgisi ile öndeki iz arasından temiz su görülüyor. Sakin Coast ayarındaki tepe köpüğü referans videodan soluk ve daha sıcak tonlu. Sığ su ışığıyla birlikte Faz 4’te yeniden değerlendirilecek.

### Faz 3 · Kumsala yayılma, geri çekilme ve ıslak iz

- [x] Kırılmadan çıkan ince su tabakasını mevcut su/arazi ortak saatiyle kıyıya taşı. Tırmanma mesafesini yerel eğim ve dalga gücüyle sınırla. Sığ eğimde yayvan dil, dik kıyıda kısa erişim üret. Dönüşte su kenarı, kalan köpük ve kumun kuruması farklı hızlarda ilerlesin.
- [x] Su ağı ile arazi üzerindeki film birleşirken opaklık, köpük yoğunluğu ve parlaklık sürekliliğini kontrol et. Ufak dalganın ardından daha önceki güçlü dalganın ıslak izi görülebilsin. Görsel film denize bağlı kuru kıyı bandıyla sınırlı kalsın.
- **Çıkış ölçütü.** İkinci videonun 13–15,5. saniyelerindeki gibi, arkadaki kırılma ile öndeki hareketli su sınırı ayrışıyor. Sabit bir arazi noktasında sırasıyla su, köpüklü geri akış, parlak ıslak kum ve kuruma gözleniyor. Kıyı kesitinde su–arazi birleşiminde çift kenar, kuru çukurda su veya dik yamaçta yukarı sıçrayan film görülmüyor.

Geri çekilme su ağı ve zemin için aynı dalga grubundan ve arazi eğiminden geliyor. Köpük, arazi filmiyle su ağı arasında 4,8 cm derinlik aralığında devrediliyor. Kalan köpükle ıslak izin sönme hızları ayrı. Eğik kum ve yapay dik kıyı klipleri yerel `.forge-cache/tge/ocean-surf-urRM9P/clips/` dizininde. Yassı kumda köpüklü su sınırı ileri uzarken dik kesimin üstü kuru kalıyor. Aynı kesitin CPU bağlantı sorgusunda açık deniz örneği ıslak, deniz kotundan 9,7 cm aşağıdaki kapalı çukur kuru. Yürüyüş ve alçak güneş çekimleri ilk Faz 3 koşusunda alındı.

### Faz 4 · Sığ su ışığı ve kaya/iskele teması

- [x] Aynı yüzeyi gündüz ve gün batımında ayarla. Gündüz önden görülen sığ suda taban, derinliğe doğru su sütununun rengi ve tepede ışık geçirgenliği okunmalı. Alçak güneşte ince film ışık izini taşımalı, pürüzlü köpük bu izi parçalamalı. Mevcut soğurma, kırılma, pürüzlülük ve planar/çevre yansımasıyla başla.
- [x] Araziye işlenmiş kayalık ile bağımsız kaya ve iskele ayağını ayrı çek. Önce mevcut örtülme, sahne derinliği ve yansımayla temasın yeterliliğine bak. Katı mesh'in önüne taşan kırılma örneklerini sınırla. Dar bir temas köpüğü gerekiyorsa dalga o noktaya ulaştığında etkinleşsin. Ekran derinliğine dayanan denemeyi kamera dönerken ve nesne ekran kenarından çıkarken ayrıca karşılaştır.
- **Çıkış ölçütü.** Birinci videonun 8–11. saniyelerindeki ışık izi, üçüncü videonun 1–4. saniyelerindeki kayalık boşluklar ve ikinci videodaki iskele yansıması eşdeğer açılarda okunuyor. Bağımsız kayanın üstünde su rengi, ayak çevresinde sürekli beyaz halka veya iskele altında ikinci bir siluet oluşmuyor. Sabit renk ayarlarıyla iki ışık koşulu da kabul edilebiliyor.

Ocean ve Lake aynı opak sahne derinliği kopyasını kullanıyor. Sığdaki kaydırılmış kırılma örneği su yüzeyinin gerisinde ve aynı derinlik aralığındaysa geçerli. Doğrudan MSAA çiziminde renk merkezdeki örnekten geliyor. FFT köpüğü eğim dokusunun boş kanalına taşındığı için derinlik okuması Ocean'ın fragment doku bütçesi içinde kalıyor. Tepe köpüğü gün ışığında daha açık, alçak güneşte köpük dokusu yansımayı parçalıyor. Gündüz ve alçak güneş çekimleri `.forge-cache/tge/ocean-surf-TlMLd9/clips/`, nesnelerin kadrajdan çıktığı son SMAA çekimi `.forge-cache/tge/ocean-surf-dWmXnV/clips/rock-turn.mp4` altında. Bağımsız kayanın üstü ve iskele ayaklarının yansıması seçiliyor. Temas için mevcut dalga köpüğü ve örtülme yeterli görüldü. Lake editör/kayıt/Play regresyonu gerçek WebGPU'da geçti.

### Faz 5 · Aktör ayarları, performans ve son kabul

- [x] Eski bir `forge.ocean@1` kaydını, editörden eklenen Ocean'ı ve World Builder'ın ürettiği Ocean'ı aç. Önce mevcut `waves` ve `shoreWaves` ayarlarıyla sakin ve güçlü sahili kur. Yeni bir kontrol ancak mevcut ayarların ifade edemediği belirgin bir fark için eklensin. Kaydet/aç, Undo ve Play geçişinde seçilen ayar ve tohum doğrulansın.
- [x] [Ocean ölçümünü](../../tests/smoke/ocean.measure.ts) gerçek WebGPU'da Island P3, 1080p High, DPR 1, planar açık ve 300 eşleştirilmiş kareyle tekrarla. Mevcut koşu toplam Ocean açık/kapalı farkını verir. Yeni kıyı etkisinin payı için aynı Ocean açıkken eski/yeni kıyı yolunu yakın sahilde ayrıca karşılaştır. Donanımı, render ve compute sürelerini, kalıcı ve tepe belleği kaydet.
- [x] High profilinde toplam Ocean için ek GPU süresini p95'te **4 ms**, ek kalıcı belleği **64 MiB**, tepe belleği **96 MiB** içinde tut. Faz 7'de RTX 3060 ile ölçülen **1,31 ms / 53,42 MiB / 53,42 MiB** tarihî karşılaştırmadır. Low ve Medium'da önce köpüğün ince ayrıntısı azaltılabilir. Hareketli su kenarı her profilde okunmalı. Mevcut Ocean fragment yolunun 16 örneklenen doku sınırını ve ortak su atlasını hesaba kat. [Faz 7 ölçüm hedefleri](../archive/PHASE_7.md)
- **Çıkış ölçütü.** Editör ve Play'de üç referans açıdan başlangıç/sonuç klipleri, yakın kıyı maliyet farkı ve toplam Ocean ölçümü birlikte incelenmiş. [Ocean yüzey smoke'u](../../tests/smoke/oceanSurface.smoke.ts) ile su altı ve açık deniz, Coast ile nehir ağzı, paylaşılan kıyı kodu değiştiyse Lake ile kabul edilmiş göl görünümü kontrol edilmiş. Görsel kapanış kullanıcının hareketli çekimleri değerlendirmesiyle yapılır.

**Karşılaştırma klipleri.** `.forge-cache/tge/ocean-surf-final-comparison/` dizininde `play-*.mp4` ve `editor-*.mp4` dosyaları var. Sol başlangıç, sağ sonuç. Eğik kum kıyısı, aynı kıyıda alçak güneş ve kaya/iskele pozları 10 saniyelik kliplerde. Editörün iki tarafı da High ve gerçek WebGPU. Başlangıç Play görüntüsü Faz 0 kaydından, başlangıç Editör görüntüsü `65456f22` koduyla aynı CoastBare kopyasından.

World Builder'ın 1203 tohumlu Ocean'ı çekimler için kullanıldı. Mevcut ayarlarla sakin sahne ve 6,5 m/sn rüzgâr, 0,55 uzun dalga gücü, 0,42 köpük gücü olan daha hareketli sahne kaydedildi. Güçlü sahne klipleri `.forge-cache/tge/ocean-surf-2eUJdK/clips/` dizininde. Dalgadan ayrı hareketli su sınırı, Low ve Medium çekimlerinde de okunuyor. Sakin profil klipleri `.forge-cache/tge/ocean-surf-HsBJBy/clips/` (Low), `.forge-cache/tge/ocean-surf-rLTUVk/clips/` (Medium) ve `.forge-cache/tge/ocean-surf-sftSqh/clips/` (High) altında.

[Editör testi](../../tests/editor/waterAuthoring.spec.ts), eski Ocean kaydının 1337 varsayılan tohumunu, yeni tohum ve kıyı ayarlarıyla Undo/Redo, Save, yeniden açma ve Play katmanını, ardından Add Actor ile eklenen Ocean'ı doğruluyor. Hızlı düzenlemede iç içe çizimler aynı renk kopyasını yeniden boyutlandırabiliyordu. [Renk kopyası](../../src/render/water/waterSceneColor.ts) render hedefine bağlı ve hedef kapatıldığında bırakılıyor. Renk ve derinlik kopyaları aktif çizim sırasında alınıyor. [Derinlik kopyası](../../src/render/water/waterSceneDepth.ts) tek örnekli bir hedefe ait. Su altına geçişte veya MSAA ile SMAA arasında geçerken bağlama düzeni korunuyor.

**Ölçüm koşulları.** NVIDIA GeForce RTX 3060, sürücü 610.60, Chrome WebGPU, 1920 × 1080 High, DPR 1, planar yansıma ve 300 eşleştirilmiş kare. Island P3 ölçümü Ocean'ın tüm maliyetini, CoastBare SMAA ölçümü aynı Ocean açıkken `65456f22` ile sonuç arasındaki kıyı farkını veriyor. Her iki ölçümde 30 karelik blokların sırası dönüşümlü. Island'da kuru ve sulu sahneler ayrı sekmelerde tutuldu, böylece planar yansıma kareler arasında yeniden kurulmadı. Bileşen p95'leri ve toplam p95, eşleştirilmiş fark serilerinden ayrı hesaplandı.

| Ölçüm | Ek GPU p95 (ms) | Ek render p95 (ms) | Ek compute p95 (ms) | Ek kalıcı / tepe bellek (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Island P3, toplam Ocean | 1,38 | 1,05 | 0,46 | 61,45 / 61,45 |
| CoastBare, yeni kıyı yolu | 0,72 | 0,79 | 0,26 | 7,91 / 7,91 |

Island kaydı yerel `.forge-cache/tge/ocean-surf-measure-reference/render-refs/runs/2026-12-11T05-02-59.543Z-ocean.json`, Coast kaydı `.forge-cache/tge/ocean-shore-measure-3Jukd9/comparison.json`. Coast karşılaştırması aynı sahne kopyası ve başlangıç revizyonunun çalışma dizini verilerek üretildi. [Coast ölçüm betiği](../../tests/smoke/oceanShoreMeasure.mjs)

Island'da açık deniz, hareketli dalga ve su altı geçişi gerçek WebGPU'da geçti. Ocean ve Lake için editör, kayıt ve Play testleri WebGPU ve WebGL2'de geçti. Coast'ta SMAA açıkken nehir ağzında tepe sönümü ve ilk LOD halkasından geçiş yeniden çekildi. Nehir şeridinin düz kenarı teşhis geometrisine ait. Klipler yerel `.forge-cache/tge/ocean-surf-GSgYZf/clips/` altında.

LandscapeTest'teki Lake 3, `65456f22` ve çalışma ağacında aynı üç açıdan gerçek WebGPU'da çekildi. Su tonu, kaya çevresi ve ağaçların planar yansıması başlangıç revizyonuyla tutarlı. Faz 7 arşiv karesinden daha mavi olan ton başlangıç revizyonunda da mevcut. Karşılaştırma kareleri yerel `.forge-cache/tge/ocean-surf-phase5-lake/phase5-compare-*.jpg` altında.

Görsel değerlendirmede, dalga geri çekilirken ıslak kum sınırında uzun ve köşeli parçalar görüldü. Yatay kıyı mesafesi deniz kotunu kesen, açık denize bağlı arazi üçgenlerinden hesaplanıyor. Kuru kumdaki film erişimi ve ıslak izin geçiş genişliği hafifçe değişiyor. [Kıyı mesafesi hesabı](../../src/engine/water/oceanShore.ts)

Eğik kıyı mesafesi testi geçti ve üç Coast pozu gerçek WebGPU'da çekildi. Eğik kum pozunda 720p High ve 120 eşleştirilmiş kareyle sahne GPU p95'i 1,90 ms'den 2,10 ms'ye çıktı. Kayıt `.forge-cache/tge/ocean-wet-edge-cost-eSji4l/cost.json` altında.

İkinci görsel kontrolde, kıyı boyunca hareketsiz görünen iç çizgi Ocean ağı gizlendiğinde de arazi üzerinde kaldı. Islak film azami geri çekilme derinliğinin hemen altında kesiliyordu. Film ıslaklığı artık o anki su kenarından itibaren 20 cm derinlik boyunca taban ıslaklığına karışıyor. Dört aynı dalga fazında su açıkken ve ağ gizliyken bu geçiş gerçek WebGPU'da karşılaştırıldı. [Islak film hesabı](../../src/render/water/shoreSwash.ts)

Kullanıcı, `.forge-cache/tge/ocean-surf-V8EV4d/clips/shore-line-before-after.mp4` klibindeki kıyı düzeltmesini 11 Aralık'ta görsel olarak kabul etti.

**Araç dalgaları.** Ocean, Lake ile aynı **Wheel Ripples** ayarlarını ve fizik adımında çalışan dalga üreticisini kullanıyor. Eski Ocean kayıtlarında ayar varsayılan olarak açık. Ocean'da tekerlek teması denize bağlı su alanı ve ortalama deniz kotuyla sorgulanıyor. Halkalar tekerlek temasından yayılıyor, araç uzaklaşsa da ömürleri boyunca dünya üzerindeki konumlarını koruyor.

Geçici CoastBare sahnesinde gerçek WebGPU üzerinde Doruk K-180 kuru kumdan denize 17,2 m sürdü. Kuru yaklaşımda halka oluşmadı, suya girişte yayılan halkalar görüldü ve Wheel Ripples kapatıldığında mevcut halkalar temizlendi. Wheel Ripples ayarının kayıt, yeniden açma ve Play'e aktarımı WebGPU ve WebGL2'de geçti. Klip ve koşu kaydı `.forge-cache/tge/ocean-wheel-proof-mBg9yG/` dizininde.
