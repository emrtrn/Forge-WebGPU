# ForgeWebGPU — Procedural River Ecosystem (PRE)

**World Builder | Araştırma, görsel tasarım ve uygulama şartnamesi**  
**Sürüm:** 1.0 · 02 Aralık 2026 · Durum: Mimari öneri / kod doğrulaması gerekli  
**Hedef kullanıcı:** Claude / Codex ve ForgeWebGPU geliştiricileri

## 01 — Amaç ve değişmez kurallar

Mevcut River sistemini, su yüzeyine dokunmadan, akıntıya duyarlı sucul bitkiler, doğal kıyı toplulukları, taşlar, tortu birikimleri ve organik kalıntılarla zenginleştirmek. Hedef, AAA açık dünya oyunlarına yaklaşan çevre kompozisyonu ve sürdürülebilir tarayıcı/WebGPU performansıdır. Bu kaliteye ulaşıldığı ancak gerçek sahne görüntüleri ve ölçümlerle gösterilebilir.

**Değişmez kurallar:** Mevcut River shader, materyal, akıntı/dalga görünümü, yansıma, kırılma, su yüzeyi geometrisi ve görsel parametreleri korunur. River oluşturma ve düzenleme davranışı değişmez. Ekosistem kapalıyken eski sahne görünümü ve işleyişi korunur. Su verisi salt okunur adaptör üzerinden tüketilir. Eksik veri için güvenli fallback veya bağımlı katmanı kapatma tercih edilir; su render koduna müdahale edilmez.

**Göl çalışması tamamlanmak üzeredir.** Lake / PLE mevcut ilerlemesi korunacak bir bağımlılık ve yeniden kullanım kaynağıdır; yeniden yapılacak bir iş değildir. Önce mevcut göl ekosistemi kodunu, bitki/kaya üreticilerini, dağılım maskelerini, editörü, runtime optimizasyonunu ve testlerini incele. Varsa mevcut PAE altyapısını kullan. Yoksa ortak sözleşmeleri en küçük geriye uyumlu eklemelerle kur; çalışan göl sistemini yeni bir soyutlama uğruna yeniden yazma veya göl geliştirmesinin kapsamını genişletme. Göl regresyon testleri zorunludur.

**Claude/Codex için başlangıç:** Depo talimatlarını (varsa `AGENTS.md`, `CLAUDE.md` ve alt dizin kuralları), aktif planları, araştırma dokümanlarını ve gerçek kod yollarını incele. River, Lake, Ocean, Landscape, Procedural Vegetation, Environment Props, World Builder editörü, serialization, undo/redo, instancing, LOD, chunk yaşam döngüsü ve test altyapısını tespit et. Bu dokümandaki isimler mevcut API veya dosya adı değildir. Var olan üreticileri kullan, eşdeğer motorlar yazma; gerekirse küçük ve gerekçeli refactor yap. İlgisiz değişiklikler yapma ve kullanıcının çalışma ağacındaki değişikliklerini koru.

| Ortam | Üretim modeli | Baskın etken |
|---|---|---|
| Lake / PLE | Alan ve çevre | Durgun su, derinlik, kıyı |
| River / PRE | Koridor ve River Reach | Yönlü akıntı, kıvrım, taban ve tortu |
| Ocean / POE | Coastal Segment ve Marine Patch | Dalga, tuzluluk, kıyı ve deniz tabanı |

**Doğrulama sınırı:** Güncel depo kodu bu şartname hazırlanırken incelenmemiştir. Gölün tamamlanmak üzere olduğu kullanıcı tarafından bildirilmiştir; hangi bileşenlerin gerçekten hazır olduğu keşifte doğrulanmalıdır. Spline/merkez çizgisi, akıntı alanı, taban geometrisi, materyal maskesi ve su altı görünürlüğü varsayılmayacaktır. Tüm örnek isimler ve ağırlıklar tasarım önerisidir.

## 02 — Ekolojik bölgeler ve nehir morfolojisi

Nehir, uzatılmış bir göl değildir. Habitatlar iki kıyı boyunca ve akış yönünde değişir; kanal genişliği, su derinliği, akıntı, kıyı eğimi, gölgeleme, zemin ve nem tür dağılımını belirler. Sağ ve sol kıyı ayrı değerlendirilmeli; bölgeler katı şeritler değil, organik geçişli uygunluk maskeleri olmalıdır.

| Bölge | Üretilecek içerik / kural |
|---|---|
| Riparian Zone | Söğüt, kızılağaç, çalı, eğrelti, çiçek ve yer örtücüler |
| Bank Zone | Nemli kıyı otları, açık kökler, kaya, organik kalıntı |
| Shallow Water Zone | Sazlık, su teresi, sığ su bitkileri |
| Submerged Zone | Akıntıya uygun su altı bitkileri, yosun, taban taşları |
| Main Channel | Açık akış koridoru; yalnız uygun koşullarda bitki ve kaya |
| Deposition Zone | Kum/çakıl bankı, öncü bitki ve dal birikimi |
| Backwater Zone | Korunaklı durgun ceplerde yüzen bitkiler ve sazlık |
| Floodplain Zone | Mevcut topoğrafya uygun olduğunda taşkın düzlüğü bitkileri |

Yerel habitat türleri:

- **Riffle:** Sığ, taşlık, görece hızlı akış; çakıl, kaya ve dayanıklı su bitkileri.
- **Pool:** Derin ve genellikle görece sakin su cebi; açık su ve kıyıya yakın topluluklar.
- **Run:** Sürekli yönlü akış; akıntıyla hizalanan bitkiler ve açık kanal.
- **Backwater:** Durgun veya yavaş su cebi; nilüfer ve su mercimeği için aday.
- **Point Bar:** İç kıvrımda oluşabilen kum/çakıl bankı; öncü bitkiler.
- **River Island:** Mevcut nehir geometrisinde varsa adacık, çakıl ve genç kıyı bitkileri.

Alüvyal kıvrımlarda dış kıyıda aşınma, iç kıyıda birikim eğilimi yaygındır; her nehirde kesin kural değildir. Mevcut topoğrafya, kaya zemini ve kullanıcı override'ı önceliklidir. Fiziksel erozyon, yeni nehir kanalı, adacık veya taşkın geometrisi oluşturmak ilk kapsamda değildir.

## 03 — Procedural Vegetation: su bitkileri

Önce PLE ve genel vegetation kütüphanesindeki üreticileri incele. Tür başına ayrı motor değil, ortak morfoloji aileleri ve veri/preset odaklı varyantlar kullan. Türlerin doğal habitatı, ışık, akıntı, derinlik ve zemin birlikte değerlendirilmelidir.

| Tür / aile | Görsel karakter ve habitat |
|---|---|
| Ranunculus fluitans / akarsu düğün çiçeği | Akıntıyla uzanan ince, parçalı yapraklar; uygun bölgelerde beyaz yüzey çiçekleri |
| Fontinalis ve su yosunları | Taş yüzeyine tutunan küçük dallı yosunlar; taşlık akarsular |
| Callitriche / su yıldızı | Küçük yapraklı, yer yer yıldız biçimli yüzey rozetleri; sığ uygun akış |
| Potamogeton / su otu | Türüne göre uzun veya geniş yapraklar; uygun derinlik ve akıntı |
| Vallisneria / şerit yapraklı bitkiler | Taban köklü, akıntıyla eğilen uzun yaprak; görece sakin bölgeler |
| Nasturtium officinale / su teresi | Sığ su ve kıyıda alçak, yoğun yeşil örtü |
| Nuphar, Nymphaea / nilüfer | Yavaş, korunaklı su cepleri; hızlı ana kanalda varsayılan kapalı |
| Lemna / su mercimeği | Durgun ceplerde küçük yüzen kümeler; ana akışta varsayılan kapalı |

Su yüzeyi yaprakları ve çiçekleri için mevcut su yüksekliği örneklenebiliyorsa kullan. Veri yoksa dalgalı yüzeye kusursuz hizalama iddia etme; görünür taşma veya gömülme oluşuyorsa katmanı kapat. Su altı bitkilerinin kök noktası gerçek tabana oturmalı; taban verisi yoksa su derinliği uydurularak bitki üretilmemeli.

## 04 — Kıyı bitkileri, ağaçlar ve çalılar

| Bitki ailesi / örnek | Görsel karakter ve kullanım |
|---|---|
| Phragmites / kamış | Uzun gövde, yaprak, başak; uygun sığ kıyı kümeleri |
| Typha / hasır otu | Kahverengi silindirik başak; sakin sığ su |
| Carex ve Juncus / saz ve nemli zemin otları | Farklı yüksekliklerde kavisli yaprak kümeleri |
| Equisetum / atkuyruğu | Segmentli ince gövdeler; nemli uygun zemin |
| Eğrelti otları | Gölgeli dere ve orman kıyıları |
| Caltha palustris / bataklık çiçeği | Sarı çiçekler; nemli kıyı |
| Mentha aquatica / su nanesi | Alçak çiçekli kümeler |
| Iris pseudacorus / su süseni | Yüksek yaprak ve sarı çiçekler; uygun sulak kıyı |
| Petasites / geniş yapraklı kıyı bitkileri | Geniş yapraklar ve yoğun örtü |
| Salix, Alnus, Populus | Söğüt, kızılağaç, kavak; biyoma uygun ağaç profilleri |
| Kıyı çalıları | Genç söğütler ve uygun yerel çalı türleri |

Kompozisyon: yer örtücüler → orta boy geniş yapraklı bitki/eğrelti → yüksek sazlık → çalı → ağaç. Her seviyede boy, renk, yaş, yaprak yoğunluğu, çiçeklenme, kuruma, rastgele faz ve gövde eğimi çeşitlendirilmeli. Kıyı boyunca aynı boydaki kamışların düzenli sıralanması önlenmeli.

Mevcut Tree Generator için yalnız gerekli olduğunda suya eğilen gövde, asimetrik taç, sarkan dallar, nem toleransı ve açık kök parametreleri ekle. Açık kökleri zemine uyumlu üret; tüm ağacı yüzdürme veya mevcut ağaç sistemini değiştirme.

## 05 — Ortak üretici aileleri ve Environment Props

| Üretici ailesi (kavramsal) | İçerik / yeniden kullanım |
|---|---|
| Reed / Rush | PLE saz ve kamış üreticilerini kullan; akıntı ve kıyı maskesi ekle |
| Ribbon Plant | Vallisneria, şerit yapraklı akarsu bitkileri; POE deniz çayırıyla ortak morfoloji |
| Branching Aquatic Plant | Ranunculus, Potamogeton ve benzeri dallı gövdeler |
| Surface Leaf / Floating Cluster | PLE nilüfer ve su mercimeği üreticilerini yeniden kullan |
| Attached Moss / Cover | Kaya yüzeyine tutunan yosun ve ince örtüler |
| Riparian Ground Cover | Mevcut çimen, eğrelti, çiçek ve geniş yapraklı üreticiler |
| Riparian Tree Presets | Mevcut ağaç/çalı sistemiyle kıyı varyantları |
| Rock / Pebble | Mevcut rock üreticisi; yuvarlaklık, aşınma, tabana oturma varyantları |

Environment Props kapsamı: büyük nehir kayaları (boulders), yuvarlatılmış orta boy taşlar (cobbles), çakıl yatakları, yosunlu kayalar, devrilmiş gövdeler, sürüklenmiş odun kümeleri, açık kökler, küçük dallar ve yaprak birikintileri. Büyük kayalar ve ağaç gövdeleri görsel ankraj; küçük taşlar ve bitkiler ikincil içerik olmalı.

**İlişkisel üretim:** Önce ana kaya/gövde ve habitat ankrajları, sonra uygun komşu bitkiler, küçük taş ve organik detaylar. Kayaların akıntıdan korunan tarafında uygun zemin ve akış varsa dal veya tortu birikimi için daha yüksek ağırlık ver. Bu bir fiziksel akış çözümü değildir; yerel koşula göre görsel kuraldır. Nesneler arası minimum mesafe, çakışma, yüzey normali, gömülme oranı ve exclusion kontrolü yapılmalı. Kaya/gövde üretimi suyun geometrisini veya akıntı render'ını değiştirmez.

## 06 — Landscape ve nehir morfolojisi

Kıyı materyalleri mevcut Landscape üzerinden yönetilir. Islak toprak, aşınmış kil, yuvarlak nehir çakılı, nemli kum, yosunlu kaya, dip tortusu, açık toprak katmanları, organik zemin ve ana kaya yüzeyi önerilen malzemelerdir. Materyaller arasındaki geçişler kıyı mesafesi, eğim, nem, zemin ve düşük frekanslı gürültüyle yumuşatılır. Islaklık/roughness desteği varsa zemin üzerinde kullan; su materyaline müdahale etme.

Merkez çizgisinin veya spline'ın gerçek verisi varsa, akış yönünde işaretli eğrilik hesaplanabilir. İç/dış kıyı işareti için mevcut koordinat sistemi ve nehir yönü doğrulanmalı; merkez çizgisi boyunca düz kesimlerde eğrilik maskesi nötr olmalı. Dış kıyıda daha dik/çıplak toprak ve açık kök, iç kıyıda kum ve çakıl, seyrek öncü bitki kompozisyonları ancak mevcut zemin buna elveriyorsa önerilir. Erozyon ve birikim maskeleri ilk aşamada mevcut araziyi değiştirmez.

Yol, köprü, araç geçişi, iskele, bina, kullanıcı tarafından yerleştirilen nesne ve korunan alanlar için ortak exclusion maskesi kullanılmalı. Ekosistem navigasyon, fizik veya araç geçişini istenmeden engellememeli. Büyük topoğrafik değişiklik, gerçek tortu simülasyonu ve dinamik taşkın ayrı kapsamdır.

## 07 — River Habitat Analysis / Flow Awareness

| Veri / maske | Anlamı |
|---|---|
| River Distance | Merkez çizgisi boyunca yay uzunluğu / konum |
| Flow Direction | Akış yönündeki normalize yatay vektör |
| Flow Speed | Ölçülen veya mevcut fiziksel hız; yoksa ayrı göreli indeks |
| Water Depth | Gerçek su yüzeyi ve taban arasındaki fark |
| Bank Distance / Bank Side | İşaretli kıyı uzaklığı; akışa göre sağ/sol |
| River Width | Yerel kanal genişliği |
| Curvature | İşaretli merkez çizgisi eğriliği |
| Terrain Slope | Kıyı ve taban eğimi |
| Erosion / Deposition Potential | Görsel aşınma/birikim uygunluğu |
| Flow Shelter | Korunaklı su ceplerine uygunluk |
| Substrate | Kum, çakıl, kil, kaya veya mevcut zemin tanımı |
| Moisture / Light Availability | Nem ve gölgelenme/ışık uygunluğu |
| Exclusion Mask | Üretim dışı korunan alan |

Mevcut akıntı verisi erişilebilir ise salt okunur şekilde kullan. Spline'ın artan parametre yönünü otomatik olarak akış yönü sanma; akış yönü kaynağı/override'ı doğrula. Fiziksel hız verisi yoksa profilden türetilen normalize `flowInfluence` kullanılabilir; m/s olarak etiketlenmemeli. Nehir geometrisi uygun değilse eğrilik, sağ/sol ve shelter özellikleri devre dışı kalabilir. Eksik su tabanı verisi, bilinmeyen derinlik anlamına gelir; sıfır derinlik değildir.

Örnek göreli uygunluk matrisi (0: varsayılan üretim yok, 1: az, 2: orta, 3: yüksek). Bu değerler bilimsel eşik değil, tasarım başlangıcıdır.

| Aile | Durgun | Yavaş | Orta | Hızlı |
|---|---:|---:|---:|---:|
| Nilüfer | 3 | 2 | 0 | 0 |
| Su mercimeği | 3 | 1 | 0 | 0 |
| Kamış | 3 | 3 | 1 | 0 |
| Su teresi | 2 | 3 | 2 | 0 |
| Ranunculus | 1 | 2 | 3 | 2 |
| Şerit yapraklı bitki | 3 | 3 | 1 | 0 |
| Kaya yosunu | 2 | 3 | 3 | 3 |

Uygunluklar tür, ışık, zemin ve derinlik ile filtrelenir; çok hızlı akışın tüm yosunlar için uygun olduğu varsayılmaz. Ana kanal tamamen doldurulmaz. Backwater ve diğer uygun sakin alanlar, yüzen bitki yerleşimi için önceliklidir.

### Dağılım algoritması

`P = B × D × F × S × C × M`

B: profil yoğunluğu, D: derinlik uygunluğu, F: akıntı uygunluğu, S: zemin/eğim/ışık/nem uygunluğu, C: kümelenme, M: yerel habitat ve engel maskesi. Tüm katsayılar [0,1] aralığında; kesin uyumsuz habitat ve exclusion önce reddedilir. Yoğunluk fiziksel birime (örn. aday/m²) bağlanmalı; UI yüzde değeri doğrudan instance sayısı değildir.

1. Habitat verisini ve exclusion maskelerini örnekle/cache'le.
2. Büyük ölçekli habitat yamaları oluştur; düşük frekanslı gürültüyle doğal geçişler ve boşluklar tanımla.
3. Kaya, gövde ve ağaç gibi ankrajları deterministik olarak seç.
4. Tür/aile başına uygunluk ve kümelenme ağırlıklarını hesapla; seeded aday noktaları oluştur.
5. Mesafe ve çakışma filtrelerini uygula. Akıntı yönünde uzanan kümeler için anizotropik dağılım kullan; sağ/sol kıyı profillerini ayrı değerlendir.
6. Geometri/preset kimliği ve transform üret, tabana veya yüzeye oturt, instance gruplarına aktar.
7. Bütçeyi deterministik seçimle uygula; ekosistem kapalıysa yalnız kendi ürettiği kaynakları kaldır.

Tekdüze random scatter kabul edilmez. Görsel hedef: yoğun topluluklar, seyrek geçişler, açık su ve tamamen boş bölgelerin birlikte bulunması. Kıyıdan uzaklık arttıkça tüm türlerin aynı biçimde azalması gerekmez; türe özgü dağılım eğrisi kullanılmalı.

## 08 — River Reach ve mekânsal üretim

River Reach: nehir boyunca kendi habitat profili, seed, yoğunluk, akıntı, zemin ve sağ/sol kıyı override'larına sahip ekolojik segment. Render chunk ve reach ayrı kavramlardır. Reach habitat kararını, chunk runtime görünürlük ve bellek yaşam döngüsünü yönetir. Segment sınırlarında profiller yumuşak karışmalı; kesin exclusion ve kullanıcı kilitleri korunmalı.

Örnek nehir dizisi: taşlık üst bölge → gölgeli orman koridoru → Ranunculus ağırlıklı sığ bölge → çakıllı kıvrım → geniş sulak bölge. Reach uzunluğu ve sınırları sabit varsayılmamalı; nehir boyutu, habitat değişimi ve kullanıcı seçimi dikkate alınmalı.

- Geometri değişikliklerini mevcut River editöründen takip et. Yalnız etkilenen reach/chunk ve gerekli sınır komşularını invalid et.
- Kimlikleri ve seed'i sıra numarası ya da kamera koordinatına bağlama. Mevcut kimlik sistemine uygun kararlı reach/instance ID ve sürümlü hash kullan.
- Aynı seed + habitat + geometri + ayar aynı yerleşimi üretmeli; iş sırası, worker tamamlanma sırası ve chunk yükleme sırası sonucu değiştirmemeli.
- Üretim sırasında revision token ve iptal desteği kullan; eski iş sonuçları yeni sahneye yazılmamalı.
- Chunk sınırlarında tek sahiplik ve halo örneklemesi ile kopya nesne ve dikiş izlerini önle.
- Segment editöründen yerel yeniden üretim yapılabilmeli; kilitli nesneler ve diğer reach'ler etkilenmemeli.

## 09 — Bitki animasyonu

Nehirde su altı bitkileri akıntıyla yönlü eğilmeli, su üstündeki bitkiler rüzgâr ve uygun ölçüde akıntıya tepki vermeli. Su yosunları düşük genlikli hareket etmeli; yüzen yapraklar mevcut yüzeyle uyumlu olmalı. Hareket su shader'ına değil bitki geometrisine/materyaline uygulanır.

| Parametre | Kullanım |
|---|---|
| Stem Stiffness | Gövde sertliği |
| Leaf Flexibility | Yaprak esnekliği |
| Flow Alignment | Akıntı yönüne hizalanma |
| Root Anchoring | Kök noktasını sabit tutma |
| Max Bend | Tür başına maksimum eğilme |
| Flow Response | Akıntı etkisi katsayısı |
| Motion Phase | Instance başına farklı faz |
| Wind Influence | Su üstü rüzgâr etkisi |

GPU vertex deformasyonu ve mevcut TSL/WebGPU bitki animasyonu altyapısı tercih edilir (gerçek renderer API'sini depoda doğrula). Yaklaşık hareket modeli: yönlü akış eğilmesi + düşük genlikli zaman tabanlı salınım + tür/instance fazı; kökte sıfır deplasman, uçlarda artan etki. Kök yerinden ayrılmamalı, mesh ters dönmemeli, komşu bitkiler tamamen senkron olmamalı. LOD ve shader culling bounds deformasyonla uyumlu olmalı. CPU'da her bitki için ayrı per-frame nesne güncellemesi yapılmamalı.

## 10 — Nehir ekosistemi profilleri

| Profil | Karakter ve ana içerik |
|---|---|
| Mountain River | Büyük kaya, taşlık yatak, yosun, seyrek kıyı bitkisi, hızlı akış |
| Forest Creek | Eğrelti, gölgeli kıyı, yosunlu kaya, gövde ve açık kök |
| Temperate River | Söğüt/kızılağaç, karma kıyı bitkisi, çakıl ve su altı bitkileri |
| Mediterranean River | Kuru çimen, çalı, taşlık kıyı, geniş çakıl yatakları, sınırlı sazlık |
| Wetland River | Yoğun saz, bataklık çiçekleri, sakin ceplerde yüzen yapraklar |
| Braided River | Mevcut çok kanallı geometri destekleniyorsa çakıl adası ve seyrek öncü bitki |
| Vegetated Stream | Ranunculus, su teresi, su altı çayırları ve zengin kıyı örtüsü |

İlk teslim için Mountain River, Forest Creek ve Temperate River önerilir; göl kütüphanesini yeniden kullanan Wetland River ikinci pakette tamamlanabilir. Braided River tek kanallı geometriden yeni kanal üretmeyi gerektirmemeli; destek yoksa profili uygunluk uyarısıyla kapat veya yalnız mevcut çakıllı kıyı teması olarak kullan.

Örnek editör yoğunlukları (0–100; fiziksel ölçüm veya kesin performans bütçesi değil):

| Profil | Kıyı | Saz | Su altı | Yüzen | Ağaç | Kaya | Çakıl | Odun | Yosun |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Mountain | 30 | 10 | 25 | 0 | 20 | 95 | 85 | 20 | 45 |
| Forest | 95 | 25 | 45 | 5 | 90 | 80 | 35 | 80 | 95 |
| Temperate | 85 | 65 | 75 | 20 | 70 | 85 | 60 | 35 | 45 |
| Mediterranean | 45 | 35 | 20 | 5 | 30 | 90 | 95 | 20 | 15 |
| Wetland | 95 | 95 | 85 | 80 | 45 | 15 | 15 | 25 | 65 |
| Braided | 35 | 20 | 20 | 0 | 20 | 85 | 95 | 20 | 15 |
| Vegetated | 95 | 45 | 95 | 20 | 35 | 25 | 45 | 15 | 50 |

Profil geçişleri reach bazlı olabilir; kullanıcı override'ı ile profil varsayılanı ayrılmalı. Yoğunluk 100 olsa dahi tür/habitat kısıtları ve runtime bütçesi geçerlidir. Tatlı su profillerine POE deniz yosunları veya mercanlar yanlışlıkla eklenmemeli.

## 11 — World Builder editörü ve persistence

River Properties altında mevcut göl ekosistemi UI bileşenlerini ve proje tasarım dilini yeniden kullanarak River Ecosystem paneli oluştur. Ekosistem ayarları mevcut su görsel parametrelerinden ayrı olmalı.

| Kontrol | Görev |
|---|---|
| Enable Procedural Ecosystem | Ekosistemi aç/kapat; eski sahneler varsayılan olarak korunur |
| Profile / Seed | Ekosistem profili, deterministik seed |
| Bank Width | Kıyı etki genişliği (örnek 1–50 m) |
| Ecological Flow Influence | Göreli ekolojik akıntı etkisi; su görünümünü değiştirmez |
| Curvature Mask | Kıvrıma göre aşınma/birikim ağırlığı |
| Shelter Mask | Korunaklı akıntı bölgelerini kullan |
| Layer Enable / Density | Kıyı, saz, su altı, yüzen bitki, ağaç, kaya, çakıl, odun ve yosun |
| Reach Editor | Seçili segmentin profil ve yoğunluk override'ı |
| Left / Right Bank | Akış yönüne göre kıyıları ayrı düzenleme |
| Ecosystem / Vegetation / Rock Paint | Mevcut brush altyapısı varsa bölgesel override |
| Exclusion Brush | Otomatik üretim dışı alanlar |
| Regenerate Reach / Lock Instance | Yerel yeniden üretim ve kullanıcı nesnesini koruma |
| Mask Preview | Derinlik, akış, eğrilik, shelter, dağılım ve exclusion gösterimi |
| Quality Preset | Mevcut kalite sistemi ve instance bütçeleri |

Önce temel panel, profil, katman kontrolü, seed, yerel yeniden üretim, save/load ve mask debug desteği. Paint ve lock gibi ileri araçlar mevcut editör kabiliyetleriyle uyumlu küçük paketler olarak uygulanmalı. Sliders her değişimde tüm nehri yeniden üretmemeli; mevcut debounce/commit mekanizmasını kullan. UI ayarı değişince sadece ilgili ekosistem güncellenmeli.

Kayıt: sürümlü ve geriye uyumlu ekosistem ayarları; varsayılan profil, seed, katmanlar, reach override, exclusion ve kilitli instance'lar. Deterministik üretilebilir instance listelerini zorunlu olarak sahne dosyasına dökme; mevcut sahne serialization stratejisini kullan. Undo/redo, save/load, duplicate, delete, scene reload ve resource dispose test edilmeli. Ekosistem kapatılırken kullanıcıya ait manuel nesneler silinmemeli.

## 12 — Ortak PAE mimarisi ve teknik sözleşme

```
World Builder — mevcut su sistemleri (değişmez)
  Lake [PLE]        River [PRE]        Ocean [POE]
          └──────── Habitat Adapters ────────┘
                          │
          Procedural Aquatic Ecosystem (PAE)
      habitat analysis / profiles / masks / distribution
              spatial generation / species presets
                 ┌────────┼───────────┐
       Procedural Vegetation   Environment Props   Landscape
                 └────────┼───────────┘
              Mevcut WebGPU Scene Runtime
            instancing / LOD / culling / animation
```

PAE koordinasyon katmanıdır; doğrudan bitki geometrisi veya kaya üretmez. Mevcut göl sistemi bu sorumlulukların bir kısmını içeriyorsa önce onları keşfet; yeniden kullanılabilir parçaları geriye uyumlu şekilde tüket. Yeni River adaptörü yalnız nehre özel geometri ve akıntı verisini ortak biçime dönüştürür. POE şartnamesiyle uyumlu sözleşme kur; Ocean geliştirmesi bu PRE görevinin kapsamı değildir.

| Ortak PAE / yeniden kullanım | Nehre özel | Ocean'a özel (bu kapsam dışında) |
|---|---|---|
| Depth, Shore Distance, Substrate | River Reach, Bank Side | Coastal Segment, Marine Patch |
| Profiles, Species Presets, Cluster Distribution | Directional Flow, River Width | Salinity, Wave Exposure |
| Exclusion, Seed, ortak üreticiler | Curvature, Shelter, Erosion/Deposition | Tidal Exposure, Wrack |
| Instancing, LOD, chunk, animation | Yerel akışa hizalanma | Deniz tabanı habitatları |

Örnek TypeScript sözleşmesi (mevcut tipler ve POE sözleşmesi öncelikli; isimleri körü körüne kopyalama):

```typescript
interface AquaticHabitatSample {
  waterBodyId: string;
  waterType: 'lake' | 'river' | 'ocean';
  position: [number, number, number]; // world coordinates, metres
  waterSurfaceHeight: number;
  waterDepth?: number;               // non-negative underwater; unknown != 0
  shoreDistance: number;             // negative land, positive water
  terrainSlope: number;              // degrees
  substrateId?: string;
  habitatProfileId: string;
  flowDirection?: [number, number];  // normalized horizontal vector
  flowSpeed?: number;                // m/s, only if available
  moisture?: number;                 // normalized [0,1]
  erosionPotential?: number;
  depositionPotential?: number;
  reachId?: string;
  bankSide?: 'left' | 'right';
  river?: {
    riverDistance?: number;          // arc length, metres
    riverWidth?: number;             // metres
    curvature?: number;              // signed, inverse metres
    flowInfluence?: number;          // relative [0,1], not physical speed
    flowShelter?: number;            // [0,1]
    lightAvailability?: number;      // [0,1]
    habitatType?: 'riffle' | 'pool' | 'run' | 'backwater' | 'pointBar' | 'island';
  };
  seed: number;
  // Preserve any marine fields from the existing shared contract.
}
```

Sözleşme bir tasarım örneğidir; su yüzeyi veya kıyı verisi örneklenemiyorsa adaptör geçersiz/eksik örnek döndürmeli ve bağımlı üretim atlanmalıdır. Y ekseni, yatay eksenler, metre ölçeği, normalizasyon, sağ/sol kıyı işareti, fiziksel hız ile göreli akıntı farkı ve eksik veri semantiği testlerle tanımlanmalı. Mevcut Lake sözleşmesi varsa kırıcı değişiklik yapma. Lake/Ocean tipleri için gereksiz zorunlu River alanları ekleme.

## 13 — WebGPU performansı ve ölçüm protokolü

| İçerik | Yakın | Orta | Uzak |
|---|---|---|---|
| Kıyı bitkisi | Detaylı instance | Basit mesh | Birleşik örtü |
| Sazlık | Ayrıntılı gövde/yaprak | Azaltılmış yaprak | Küme temsilcisi |
| Su altı bitkisi | Animasyonlu yaprak | Basit animasyon | Görünürlüğe göre azalt/kaldır |
| Kaya | Detaylı mesh | LOD mesh | Düşük poligon |
| Çakıl | Instanced mesh | Birleşik kümeler | Zemin materyali |
| Ağaç | Detaylı mesh | Mevcut Tree LOD | Impostor (destek varsa) |
| Dal/gövde | Geometri | Basit geometri | Gerekirse kaldır |

Uzun nehirler için tüm koridoru aynı anda üretme. Mevcut chunk/streaming sistemini kullan, kamera çevresindeki aktif alanı sınırla. GPU instancing, ortak geometri ve materyal cache'i, frustum culling, LOD hysteresis, bütçe ve resource dispose ilk paketten itibaren zorunlu. Üretim maliyeti yüksekse mevcut worker veya zaman dilimleme sistemiyle iptal edilebilir görevler kullan; her frame yeniden üretim yapma. Bütçe yüzünden habitat dağılımının tamamı seyreltilmemeli; yakın ve görsel olarak önemli kümelere öncelik ver.

**Su altı görünürlüğü kapısı:** Mevcut River materyali su altı geometrisini göstermiyorsa yüksek yoğunlukta su altı instance üretme. Kıyı ve su üstü içeriği ilk teslim olarak bağımsız çalışmalı. Su altı görünürlüğü ve kamera desteği doğrulanmadıkça yeni su renderer'ı geliştirme; bağımlı işleri bloke olarak kaydet.

**Ölçüm:** Ekosistem kapalı ve açık aynı seed, kamera rotası, çözünürlük, kalite, cihaz ve sahne ile karşılaştırılır. Mevcut ölçüm desteği üzerinden CPU/GPU frame time, p50/p95 frame time, draw call, triangle, instance, bellek, ilk üretim ve yerel yeniden üretim sürelerini kaydet. GPU ölçümü yoksa yok olarak raporla. Düşük/orta/yüksek kalite bütçeleri baseline ve hedef cihazlara göre belirlenir; bilinmeyen donanımda sabit FPS garantisi verilmez. En az bir uzun nehir, yoğun kıyı, kamera gezinmesi, çoklu su kütlesi ve tekrar üretim/delete senaryosu ölçülmeli. Tekrarlı üretimde kaynak sayıları sürekli büyümemeli.

## 14 — Aşamalı uygulama planı (PRE-01–15)

| Kod | İş | Paket / öncelik |
|---|---|---|
| PRE-01 | Habitat, kıyı, derinlik analizi | 1 / Çok yüksek |
| PRE-02 | Akıntı yönü ve hız/göreli etki | 1 / Çok yüksek |
| PRE-03 | River Reach ve deterministik seed | 1 / Çok yüksek |
| PRE-04 | Kıyı bitki toplulukları | 1 / Çok yüksek |
| PRE-05 | Kaya ve taş dağılımı | 1 / Çok yüksek |
| PRE-06 | İç/dış kıyı analizi | 1 / Yüksek |
| PRE-07 | Akarsuya özgü su bitkileri | 2 / Yüksek |
| PRE-08 | Akıntıya bağlı bitki animasyonu | 2 / Yüksek |
| PRE-09 | Kıyı ve dip materyalleri | 1–2 / Yüksek |
| PRE-10 | Organik kalıntı üretimi | 1 / Yüksek |
| PRE-11 | Ekosistem profilleri | 1–2 / Yüksek |
| PRE-12 | River Ecosystem Editor ve persistence | 1–2 / Yüksek |
| PRE-13 | Chunk, LOD, GPU optimizasyonu | 1–2 / Çok yüksek |
| PRE-14 | Adacık ve yan kanal geometrisi | 3 / İleri, ayrı kapsam onayı |
| PRE-15 | Mevsimsel çeşitlilik | 3 / İleri |

**Paket 0 — Zorunlu keşif:** Aktif depo planlarını ve mevcut PLE ilerlemesini incele. Gerçek River/Lake kod yolları, PAE varlığı, yeniden kullanılacak bitki/kaya üreticileri, veri adaptörü kabiliyetleri, runtime, serialization, editör ve baseline ölçümlerini raporla. Eksik veya çakışan işleri listele; mevcut göl kodunu değiştirmeden ilerlemenin yolunu belirle. PRE işleri mevcut proje faz/PG planlarıyla eşleştir; yeni faz numarası uydurma.

**Paket 1 — Riverbank Ecosystem:** Mevcut River geometrisi üzerinde habitat analizi, reach, kıyı bitki kümeleri, taşlar, organik kalıntılar, kıyı materyal maskeleri, başlangıç profilleri, temel panel, exclusion ve runtime bütçeleri. Su altı desteği olmasa bile görülebilir kalite artışı sağla. Lake regresyonu ve su görünümü koruma testi geçilmeden sonraki pakete geçme.

**Paket 2 — Aquatic Vegetation & Flow:** Gerçek taban ve görünürlük doğrulanınca Ranunculus, su yosunları ve diğer su bitkileri, sakin ceplerde PLE yüzen bitkiler, akıntı deformasyonu, dip materyalleri, genişletilmiş profiller, mask debug ve yerel düzenleme. Eksik yüzey/taban verisi nedeniyle çalışamayan katmanları açıkça belirt.

**Paket 3 — Advanced River Habitats:** Mevsimsel varyantlar ve yalnız ayrı kapsam onayı ile yeni adacık/yan kanal geometrisi. Fiziksel akış, su render değişikliği veya dinamik erozyon bu paketle otomatik olarak onaylanmış değildir.

Her paket küçük ve doğrulanabilir değişikliklerle teslim edilmeli. Kapsama yeni bir üretici veya bağımlılık eklemeden önce mevcut PLE/PV/Props eşdeğerini kontrol et. İlgisiz refactor ve büyük mimari göçlerden kaçın.

## 15 — Kabul kriterleri ve Claude/Codex çalışma talimatı

### Fonksiyonel ve görsel kabul

- [ ] Ekosistem kapalıyken mevcut River su parametreleri, shader ve su görünümü korunuyor; aynı kamera ve ayarlarla regresyon kontrolü yapıldı. Ekosistem açıkken bitki/prop gölgesi ve örtüşmesinden doğan doğal çevre farkları su shader değişikliğiyle karıştırılmadı.
- [ ] Göl/PLE'nin mevcut işlevleri, profilleri, editörü, save/load ve üretimi korunuyor; ilgili mevcut testler çalıştırıldı. Ocean davranışı bozulmadı.
- [ ] World Builder'da yeni nehir eklenip ekosistem etkinleştirildiğinde otomatik doğal çevre oluşuyor; eski sahneler değişmeden yükleniyor.
- [ ] Mountain, Forest ve Temperate test sahneleri birbirinden görsel olarak ayırt ediliyor; yoğun kümeler ve doğal açıklıklar var.
- [ ] Sağ/sol kıyılar ve nehir boyunca reach'ler bağımsız değişebiliyor; uygun kıvrımlarda birikim/aşınma kompozisyonları farklı.
- [ ] Bitkiler gerçek kıyı/derinlik/akıntı uygunluğuna göre yerleşiyor; hızlı ana kanalda nilüfer/su mercimeği varsayılan olarak üretilmiyor; görünür kuru zemin/su uyumsuzluğu yok.
- [ ] Kayalar tabana oturuyor; ilişkili yosun, küçük taş, dal ve kıyı bitkileri doğal kompozisyon oluşturuyor; rastgele tekdüze dağılım yok.
- [ ] Akıntı animasyonu doğru yöne hizalanıyor, kök sabit kalıyor; farklı fazlar ve uygun LOD davranışı var.
- [ ] Eksik geometri, akış, su yüzeyi veya taban verisinde güvenli fallback var; sahne hata vermiyor.
- [ ] Yol, köprü, geçiş alanı ve kullanıcı nesneleri korunuyor.

### Determinizm, editör ve performans kabulü

- [ ] Aynı seed + profil + geometri + ayarlar aynı instance yerleşimini ve kimliklerini üretiyor; chunk sırası sonucu değiştirmiyor.
- [ ] Nehir şekli/uzunluğu değişince etkilenen reach'ler yeniden üretiliyor; komşu geçişlerde kopya nesne veya belirgin dikiş yok.
- [ ] Yerel yeniden üretim diğer reach'leri ve kilitli nesneleri değiştirmiyor; stale async sonuçlar uygulanmıyor.
- [ ] Profil, katman, seed, override, undo/redo, save/load, duplicate/delete ve ekosistem kapatma tutarlı.
- [ ] Yakın/orta/uzak LOD davranışı gözlemlendi; frame time, bellek, draw call ve instance ölçümleri kaydedildi.
- [ ] Tekrarlı üretim, scene reload ve delete sonrasında kaynak sızıntısı yok (mevcut ölçüm altyapısı dahilinde doğrulandı).
- [ ] Yoğun kıyı ve uzun nehir benchmark'ları, sahne görüntüleri ve test çıktıları teslim edildi.

### Ajan çalışma protokolü

1. Önce Paket 0: depo kuralları, aktif planlar, gölün mevcut uygulaması, nehir kodu, ortak üreticiler, gerçek bağımlılıklar, baseline, riskler ve kabul testlerini raporla. Gerçek dosya yollarını kullan.
2. Paket 1'i mevcut mimari içinde küçük, geriye uyumlu adımlarla uygula. Çalışan göl üreticilerini kullan; PAE için gereksiz yeniden yazım yapma. Yeni türleri mümkün olduğunca data/preset odaklı geliştir.
3. Projenin mevcut test, typecheck, lint, build ve sahne doğrulama komutlarını keşfet ve çalıştır. Gerçekte çalıştırılmayan testlere geçti deme. Test altyapısı izin veriyorsa deterministik fixture ve regresyon testleri ekle.
4. Her paket sonunda değişen dosyalar, tasarım kararları, kullanılan göl bileşenleri, su renderer'ının korunması, test komutları ve gerçek sonuçları, görseller, performans ölçümleri, blocker ve açık kalan işleri raporla. Kapsam dışı iş için ayrı karar gereksinimini belirt.
5. Bir paket tamamlanmadan tüm PRE işlerini bitmiş sayma. Kullanıcıdan yeni talimat gelmedikçe kapsamı Ocean veya Lake yeniden geliştirmesine genişletme. Su verisi yoksa sahte API ve fiziksel değer üretme; güvenli fallback kullan.

**Kapsam dışı:** Yeni River shader/render sistemi, yansıma/dalga değişikliği, fiziksel akışkan/erozyon/sediment/taşkın simülasyonu, su kimyası, balık veya diğer hayvan AI, yeni su altı renderer. Wildlife ileride PAE habitat verisini tüketebilir. PLE, PRE ve POE üç bağımsız ekosistem motoru olarak inşa edilmez.

## 16 — Görsel kalite hedefleri ve kaynaklar

| Hedef kompozisyon | Beklenen çevre karakteri |
|---|---|
| Orman deresi | Yoğun eğrelti ve yer örtücü, yosunlu kaya, devrilmiş gövde, gölgeli kıyı |
| Geniş doğal nehir vadisi | Bir tarafta çakıllı kıyı, diğer tarafta uygun aşınmış zemin; farklı bitki katmanları |
| Botanik açıdan zengin sığ akarsu | Akıntıya hizalanan Ranunculus, beyaz çiçek, su teresi, kaya/çakıl açıklıkları |
| Sulak alan nehri | Yoğun sazlık, söğüt ve sakin ceplerde yüzen yapraklar |

Sanat yönetimi hedefi RDR2 benzeri doğal ve düzensiz kompozisyondur. Bunlar mevcut ForgeWebGPU render çıktısı değildir. Görsel referanslardaki su renkleri, yansıma ve shader özellikleri taklit edilmeyecek; yalnız çevresel kompozisyon referans alınacak. Önceki görsel araştırma PDF'i tamamlayıcı tasarım belgesi olarak kullanılabilir: `ForgeWebGPU_Procedural_River_Ecosystem.pdf`.

Önceki araştırmanın teknik kaynakları (bağlantılar ve tür uygunluğu uygulama öncesinde tekrar kontrol edilmeli):

- [EPA — Physical Habitat](https://www.epa.gov/caddis/physical-habitat) — akarsu habitatı ve fiziksel çevre.
- [Nature Education — Rivers and Streams: Life in Flowing Water](https://www.nature.com/scitable/knowledge/library/rivers-and-streams-life-in-flowing-water-23587918/) — akarsu habitat çeşitliliği.
- [Oregon State University — Creeks, Streams and Rivers](https://extension.oregonstate.edu/catalog/pnw-773-threat-based-management-creeks-streams-rivers) — kıyı ve habitat yönetimi.
- [Frontiers in Plant Science — 2018, 00451](https://www.frontiersin.org/journals/plant-science/articles/10.3389/fpls.2018.00451/full) — sucul bitki araştırması.
- [JNCC — Habitat 3260](https://sac.jncc.gov.uk/habitat/H3260/) — akarsu bitki toplulukları.
- [Environment Agency — Water Crowfoot / Ranunculus](https://environmentagency.blog.gov.uk/2022/11/30/water-crowfoot-or-how-we-learned-to-love-ranunculus/) — akarsu düğün çiçeği.

İlgili araştırmalar: ForgeWebGPU — Procedural Lake Ecosystem (PLE), Procedural Ocean Ecosystem (POE). Ana depo: https://github.com/emrtrn/Forge-WebGPU.

Bu doküman araştırma ve uygulama şartnamesidir; depoda gerçekleştirilmiş bir değişiklik, tamamlanmış özellik veya doğrulanmış performans raporu değildir.
