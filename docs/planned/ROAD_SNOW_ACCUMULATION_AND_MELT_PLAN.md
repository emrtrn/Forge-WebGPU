# World Environment — Yollarda kar birikimi ve erime (KAR, 2026-12-30)

**Amaç** — İlk kar yol boyunca ince bir örtü oluştursun. Trafiğin sıkıştırdığı
şeritler ve yaya patikaları ilk örtüden itibaren seçilsin. Erime sırasında
açılan yüzeyler yeni yağışa kadar açık kalsın. Bu çalışma kapalı Faz W'nin
ardından yapılacak bir iyileştirmedir. İlk uygulama KAR-01 ve KAR-02'yi birlikte ele alır.

## Görsel referans

Yerel kayıt `bandicam 2026-12-30 19-44-48-458.mp4`. Süreler karşılaştırma
içindir. Simülasyonun hızı sahnenin hava ayarlarına bağlıdır.

| Zaman | Gözlem ve hedef |
|---|---|
| 00–05 sn | İlk yağışta asfalt dokusu ve şerit çizgileri okunuyor. Bu görünümü koru. |
| 05–12 sn | Geniş beyaz lekeler yolu enine kesiyor. Lastik izleri lekelerin sınırında başlıyor. İnce örtü ve izler birlikte gelişsin. |
| 12–20 sn | İzler fazla düzgün uzanıyor. Sıkışma ve sulu kar miktarı yol boyunca küçük değişimler göstersin. |
| 20–27 sn | Kalın kar, kirli izler ve kenar yığınları için görsel referans. |
| 27–43 sn | Clear geçişinden sonra önce lastik izleri ve yaya yolu açılıyor. Kenardaki kar daha uzun kalıyor. Bu sırayı koru. |
| 44–47 sn | Son kar parçaları keskin geometrik sınırlarla kayboluyor. Kenarlar incelip küçük parçalara ayrılsın. |
| 47–53 sn | Açılan asfaltta ıslaklık zayıf görünüyor. Kuruma ayrı bir aşama olarak okunabilsin. |

Önceki kayıt `bandicam 2026-12-30 17-42-28-801.mp4` içinde 47,6–47,8 sn
arasında açılmış kaldırım yeniden beyazlıyor. Yeni kayıtta görülmeyen bu
davranışı her tam döngüde yeniden kontrol et.

## Teknik dayanak

- `src/engine/environment/surfaceCondition.ts` kaplama ve yüksekliği birlikte
  ilerletir. Sıfırdan birikimde kaplama tamamlanana kadar yükseklik üst sınırı
  15 cm × kaplama oranıdır. Örneğin %50 kaplamada sınır 7,5 cm'dir.
  Gerçek yüksekliği birikim hızı ve sahnenin azami derinliği de sınırlar.
- `src/render/materials/surfaceCover.ts` ve `terrain.ts` yol ve arazide aynı
  dünya koordinatlı dağılım desenini kullanır. Yol maskesi çukur etkisini
  azaltır ancak desenin yönünü yol geometrisine uydurmaz.
- `src/render/materials/terrainSnowUse.ts` trafik aşınmasını yerel derinlik
  3 cm'yi geçtiğinde veya erime başladığında işler. Bu eşik yolun karla
  örtülme geometrisinde de kullanılır. İnce izleri görünür kılarken ortak
  eşiğin değiştirilmesinin yol ile kar arasındaki temasa etkisini kontrol et.
- `src/engine/environment/snowTraffic.ts` içindeki sıkışma ve erime hesabı
  yoğun kullanılan bölgelerin önce açılmasını sağlar. Erime suyu üretimi
  zaten vardır. Islaklık miktarını ve malzemede nasıl göründüğünü ayrı ölç.

## Birikim için ilk görsel deneme

Tek bir küresel Snow Coverage değeri ve mevcut editör ayarları korunsun.
Aşağıdaki göreli katsayılar ilk karşılaştırma için öneridir. Deneme sonucuna
göre ayarlanacaklar. Düşük katsayı birikmeyi geciktirmeli, nihai kaplamayı
sınırlamamalı. Trafik sıfırken kullanılmayan yol tamamen kapanabilmeli.

| Yüzey | Göreli birikim | Beklenen görünüm |
|---|---:|---|
| Doğal arazi | 1,00 | Mevcut dağılım |
| Yol kenarı | 1,00 | Erken oluşan kar yığını |
| Kaldırım kenarı | 0,95 | Hızlı kaplanma |
| Şeritler arası | 0,85 | Sürekli ince örtü |
| Asfalt | 0,70 | Kademeli örtülen çizgiler |
| Yaya patikası | 0,55 | Sıkışmış kar |
| Lastik izi | 0,30 | Daha uzun süre görünen asfalt ve sulu kar |

## İş sırası ve kabul ölçütleri

- [ ] **KAR-01 — Yol ve arazi dağılımı.** Yol profilini kullanarak asfalt
  üzerinde geniş enine lekeleri azalt. Düz yol, viraj ve kavşakta dikiş
  oluşmasın. Yol dışındaki arazi dağılımı korunsun.
- [ ] **KAR-02 — İnce karda lastik izleri.** İlk örtüde renk ve ıslaklık
  farkıyla başlayan izler derinlikle birlikte oluklara dönüşsün. 3 cm'nin
  hemen altında ve üstünde ani görünüm değişimi veya havada kalan kar olmasın.
- [ ] **KAR-03 — Trafiğe bağlı birikim.** Aynı yağışta sıfır, orta ve yoğun
  trafiği karşılaştır. Kullanım arttıkça teker hatları daha geç kapansın.
  Taze kar eski izleri kademeli yumuşatsın.
- [ ] **KAR-04 — Kaplama ve yükseklik geçişi.** Örtü büyürken kar kesintisiz
  yükselsin. Tam kaplamaya ve azami yüksekliğe geçişte sıçrama olmasın.
  Kısmi erime sonrası yeniden yağışı da kontrol et.
- [ ] **KAR-05 — Son kar parçaları.** İncelen karın altından asfalt dokusu
  kademeli görünsün. Keskin üçgenler ve geniş düz kesikler kaybolsun.
  Kenar yığınları en son erisin. Kaldırım tekrar beyazlaşmasın.
- [ ] **KAR-06 — Erime suyu ve kuruma.** Sulu kar, ıslak asfalt, nemli asfalt
  ve kuru asfalt sırasını doğrula. Teker hatlarında yansıma ve çukurlarda
  su birikmesi görülsün. Yağmur sonrası mevcut kuruma davranışını koru.
- [ ] **KAR-07 — Yaya patikası.** Patika genişliğini, kenarlarını ve sıkışma
  miktarını yol boyunca hafifçe çeşitlendir. Kamera hareketinde desen sabit
  kalsın. Erimede patika kaldırım kenarlarından önce açılsın.
- [ ] **KAR-08 — Tam döngü kabulü.** Auto Weather ve elle Snow → Clear
  geçişlerini aynı sahne, kamera ve ayarlarla gerçek WebGPU'da kaydet.
  Önceki ve sonraki görüntüleri eşdeğer kaplama ve derinliklerde karşılaştır.
  Yakın ve uzak görünümde iz sürekliliğini, araç teker teması ile görünen
  kar yüksekliğinin uyumunu ve aynı donanımda GPU kare süresi farkını raporla.

Her adımda etkilenen hesapların odaklı testlerini çalıştır. Hacimsel karı,
deformasyonu, kir dokularını, mevcut sahne uyumluluğunu ve CPU ile GPU
hesaplarının tutarlılığını koru. İlgili [kar yüzeyi araştırması](../research/SNOW_SURFACE_DEVELOPMENT_REPORT.md)
yol ve teker teması için ek bağlam sağlar.
