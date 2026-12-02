# Faz 7 — Su ve yansımalar (arşiv)

**Kapandı:** 2026-12-02 (kullanıcı görsel kabulü). [Yeniden inşa planından](../planned/FORGE_WEBGPU_REBUILD_PLAN.md)
kapanışta olduğu gibi taşındı; planda kısa özet ve §11 ilerleme kaydı kalır.
Kararlar [mimari raporda](../planned/FORGE_WEBGPU_ARCHITECTURE.md) kalır. Taşınan
modüller [taşıma günlüğünde](../PORT_LOG.md). Su yüzeyleri kapıdan sonra da kullanıcının
görsel iyileştirmesine açıktır (kabul yeni bir iyileştirmeyi engellemez); göl, nehir ve
okyanus ekosistemleri [PLE planında](../planned/PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md)
yürür.


- [x] **7.0 FFT deneyi.** Gerçek WebGPU'da aşamalı Stockham ve workgroup
      IFFT, 8² CPU DFT ile `1e-5` tolerans içinde. RTX 3060'da 256² iki karmaşık
      alanın 150 eşleştirilmiş ölçümünde GPU p95 0,197 / 0,131 ms. 50 çerçevelik
      üç grupta da workgroup daha düşük. Ürün yolu workgroup compute.
- [x] **7.1 Yazım ve terrain.** `forge.lake`, `forge.river`, `forge.ocean`
      kalıcı aktörleri. Lake tohum ve kot ile bağlı havzayı doldurur. İsteğe
      bağlı kapalı spline yatağı tek Undo ile bake edilir. River yerel veya
      dünya çerçeveli terrain spline'ından şerit üretir. Unloaded tile'lar
      geçici okunur. Yeni ve içe alınan su aktörleri terrain hiyerarşisiyle taşınır.
      WebGL içe aktarıcısı ve World Builder aktörleri aynı modele yazar.
- [x] **7.2 Okyanus.** `terrainWaterQuality` High üç `256²`, Medium iki
      `128²`, Low bir `128²` kademe. JONSWAP başlangıç spektrumu, düzlemsel
      deplasman ve Jacobian köpüğü, dünya fazında kameralı LOD halkaları.
      Yerel terrain atlası açık deniz bağlantısını ve kuru çukurları belirler.
      Ayrı kıyı dalgası seyahat alanı, canlı nehir ağzı genişliği ve optik
      geçiş. `forceWebGL` test kipinde analitik dalga.
- [x] **7.3 Ortak render.** TSL soğurulma, kırılma, Faz W yağmur halkaları,
      ıslak kıyı ve maskeli terrain kostiği. Göl ve nehirde tekerlek halkası
      ve köpüğü, su altında derinlik sisine geçiş. Mirror Plane, Reflective
      Surface, su ve Puddle ortak `reflector()` havuzunu kullanır. Özdeş
      düzlem ve kalite yakalamayı paylaşır. Planar yüzeylerin SSR ağırlığı sıfır.
- [x] **Taşıma kontrolleri.** Faz 7'ye ait 23 A artık TSV'de taşınmış.
      Sayı 20 su kontrolü ve 5d'den gelen 3 World Terrain taşıma kontrolü.
- [x] **Island P3 ölçümü.** RTX 3060, Chrome WebGPU, 1080p High, DPR 1,
      planar açık. 300 dönüşümlü eşleştirilmiş karede ek GPU p95 **1,31 ms**,
      ek kalıcı kaynak **53,42 MiB**, tepe **53,42 MiB**. Hedefler 4 ms,
      64 MiB ve 96 MiB. Su altı görüntüsü ayrı render smoke ile sınandı.
- [x] **Kapı (kullanıcı görsel kabulü, 2 Aralık 2026).** Faz 7'nin kullanıcı görsel kabulü. `Island` kıyı, açık deniz
      ve su altı, `Coast` canlı nehir ağzı, `WbPilotValley` göl/nehir ve
      `Derekavak` planar yansıma. Ölçüm `npm run measure:ocean` ile `render-refs/runs/` altında.
      Island çekimleri `render-refs/candidates/phase7-island-*.png` altında.
      Geçici Coast sahnesi seed 19 ile üretildi. WebGPU'da nehir ağzı
      genişliği iki katına çıkarıldı ve akışın denize birleşimi görüntülendi
      (`render-refs/candidates/phase7-coast-mouth*.png`).
      `WbPilotValley` kaynağındaki nehir `--compare` (1 → 1) ve WebGPU ile
      doğrulandı. Göl ayrı editör ve üretim sahnesinde doğrulandı.

Water Pro su görünümü hedefidir. Aşamalı FFT için Poseidon, workgroup FFT
için `iodiot/webgpu-ocean`, kıyıda Ultra-Water araştırması ve yansımada
Three.js r187 WaterMesh incelendi. Motorun mevcut su ve terrain algoritmaları
`forge-webgl-final` etiketinden taşındı. Yüzdürme, tekne izi ve tekne/mağara içi
su maskeleri bir sonraki dilimde.

#### Göl görünümü — Forge referansı ve çalışma planı

**Kabul hedefi (30 Kasım 2026).** Kullanıcının verdiği Forge karesinde açıkta kalan su koyu, düşük doygunluklu yeşil. İnce dalgalar yer yer seçiliyor, karşı kıyıdaki ağaçların yansıması yumuşak biçimde okunuyor. Ön kıyıda dip dokusu suyun altından görülüyor ve derine doğru kayboluyor. WebGPU karesinde göz önce yüzeyi boydan boya geçen eş aralıklı, açık mavi şeritlere takılıyor. Yakın kıyıda bir miktar dip detayı zaten var. İlk hedef bu detayı koruyarak açık suyun ritmini, rengini ve yansımayı Forge düzeyine getirmek. Nehir ve okyanus ayrı görsel incelemeye açık.

**Malzeme grafiğinin karşılaştırması.** Kaynaklar Forge `c7d5da14` ve Forge-WebGPU `4ec616c`. Karelerin kamera, ışık, pozlama ve kayıtlı aktör değerleri belgelenmediği için aşağıdaki varsayılanlar ekran görüntüsünün ayarları olarak okunmamalı.

| Aşama | Forge gölü | WebGPU gölü ve görüntüye etkisi |
|---|---|---|
| Yüzey geometrisi | Üç farklı yönde dalganın yüksekliği ve eğimi birlikte hesaplanır. Varsayılan ana dalga boyu 12 m, periyot 5 sn, yükseklik 2 cm. Sığ suda genlik derinlikle sınırlanır ve kıyıda söner. | Aynı parametre hesabı motora taşınmış. Çizim yolu iki sinüsten yükseklik üretirken normalin iki bileşenini tek fazdan üretir. Birinci faz `2.3 × (x + 0.67z) − 1.5t` olup tepeler arası dik mesafe yaklaşık 2,27 m'dir. Yükseklik kıyıda sönerken temel normal eğimi aynı sönümü almaz. Düzenli parlak şeritler için ilk sınanacak neden budur. |
| İnce yüzey ve parlama | `lakeSurfaceSlopes` normal dokusunu üç ölçekte ve farklı yönlerde okur. Gürültü UV'leri büker, yerel eğim ve rüzgâr değişimi yüzeyin tek tip parlamasını kırar. Ekranda küçülen ayrıntı türevlerle söner. | Gölün sakin hava yüzeyinde bu katman eksik. Bağlanan doku köpükte kullanılıyor. Starter paketindeki `T_Water_N.png` ile Forge dokusunun SHA-256 özeti aynı. Mevcut doku, göle özgü TSL grafiğinde yeniden kullanılabilir. |
| Dip ve renk | Görünen dip ile su yüzeyi arasındaki mesafe kanal başına soğurulmayı belirler. Dip rengi ve su içinde saçılan ışık birleşir. Forge'un çözümlenmiş derin/sığ renkleri, aktör değiştirmediyse, `#234f4b` / `#779a82`. | Ortak varsayılanlar `#073448` / `#32a69a`. Renk ve opaklık, geometri derinliğinden hesaplanan tek geçirgenliğe bağlı. Kaydırılmış ekran rengi ayrıca karışıyor. Göl içe aktarımında açık renkler taşınsa da kaynakta yazılmamış renkler ve `bedVisibility`, `opacity` gibi değerler Forge görünümüne çözülmüyor. |
| Yansıma ve kıyı | Yüzey normali ve pürüzlülük görüş açısına bağlı yansımayı belirler. Planar görüntü kapsadığı yerde çevrenin yerini alır. Kıyıda görünür dip ve geometri derinliğinden küçük olanı kullanılır. Kırılma örneği su kotu, sahne derinliği ve aynı bağlı havza açısından sınanır. | Planar örnek `emissiveNode` üzerinden eklenir, elle kurulan Fresnel terimi temel `normalView` kullanır. Kırılma UV'si ekran sınırında tutulur. Bağlı yüz kontrolü yok. Mevcut köpük, kıyı ıslaklığı ve kostik ayrı katkılardır. Bunların etkisi dalga ve yansımadan bağımsız karşılaştırılmalı. |

Forge kaynakları: `engine/scene/waterBody.ts` (yeni göl ayarları ve eski kayıtların varsayılanları), `engine/render-three/{lakeWater,lakeSurface,lakeWaves,lakeRefraction}.ts`. Tekrarlanabilir kaynak sahne olarak `tests/smoke/fixtures/levels/LandscapeTest.level.json` kullanılabilir. Örneğin `Lake 3` kaydında soğurma 3 m, dip görünürlüğü 0,9, normal ölçeği 2 ve planar yansıma gücü 0,45. Bu sahne karşılaştırma adayıdır. Kullanıcının ekran görüntüsündeki aktörün kimliği bilinmiyor.

WebGPU kaynakları: [mevcut malzeme grafiği](../../src/render/water/waterMaterial.ts), [geometri ve malzeme bağlantısı](../../src/features/water/render.ts), [göl dalga hesabı](../../src/engine/water/lakeWaves.ts), [bileşen varsayılanları](../../src/features/water/schema.ts), [içe aktarıcı](../../src/engine/forgeImport/waters.ts), [terrain su etkileri](../../src/render/water/terrainWaterEffects.ts).

**Uygulama sırası ve çıkış ölçütleri**

1. **Eşlenmiş referans çekimi.** Aynı göl ve yatağını geçici proje kopyasında aç. Aktörün çözümlenmiş değerlerini, normal dokusunu, güneşi, gökyüzünü, pozlamayı, kamera konumu/FOV'u, çözünürlüğü ve su zamanını kaydet. Forge ve WebGPU'da üç pozu eşleştir: yakın sığ kıyı, eklerdeki gibi üstten eğik genel görünüm, karşı kıyıdaki ağaçlara bakan alçak açı. Mevcut WebGPU çıktısını sakla. Sabit ışıkta önce yalnız normal eğimini, sonra geometrik deplasmanı, ardından planar yansımayı ayrı ayrı kapatarak şeritlerin hangi katkıyla kaybolduğunu göster.
2. **Göl dalgası ve mikro normal.** Gölün malzeme yolunu ayır. Taşınmış `lakeWaveParameters` ile aynı yerel koordinat, zaman ve kıyı sönümünden yükseklik ve eğim üret. Geometrinin zaten hesapladığı `depthSlopes` verisini bağla. Referansın çok ölçekli normalini ve uzaklık filtresini kur. Normal dokusunu seçili paketten çöz, doku yokken prosedürel eğimi kullan. Geometrik dalga kapalıyken de ince su hareketi görülebilmeli. Genel görünümde uzun paralel ışık bantları kaybolmalı, yakın çekimde yüzey canlı kalmalı, hareketli kamerada uzak su titreşmemeli.
3. **Göl ayarları ve su rengi.** Yeni gölün ayarlarını Forge'un yeni göl profiliyle, içe alınanları kaynak aktörün çözümlenmiş değerleriyle eşleştir. Mevcut WebGPU kayıtlarında açıkça yazılmış değerleri koru. Renk, soğurma, opaklık, dip görünürlüğü ve yüzey kontrollerini editör → kayıt → yeniden aç → Play boyunca doğrula. Eşlenmiş pozda derin su referanstaki koyu yeşile yaklaşmalı, sığ dip okunmalı ve orta derinlikte renk basamakları oluşmamalı.
4. **Yansıma, kırılma ve kıyı bileşimi.** Mevcut planar havuzu kullan. Son yüzey normali, pürüzlülük ve görüş açısıyla yansımayı su gövdesine karıştır. Ekran rengi ve derinliğinden görünen dibi çöz, kırılmayı mevcut `shape.coverage` ile aynı havzaya sınırla. Geçersiz örnekte kaydırılmamış dibe dön. Yüzey ayrıntısını, parlamayı ve köpüğü kıyıda birlikte söndür. Alçak açıda ağaç silueti yumuşak okunmalı. Yakın çekimde kuru kıyı suya çekilmemeli, kıyıda sürekli beyaz bir çizgi veya kuru adada kostik oluşmamalı.
5. **Gölün görsel kabulü.** Üç poz için Forge, önceki WebGPU ve aday WebGPU karelerini yan yana sun. Sabit kamerada ve kısa kamera hareketinde dalga ritmini göster. Aynı donanım ve ayarlarda gölün önce/sonra GPU kare süresini (p95), planar yakalama sayısını ve ek GPU belleğini kaydet. Island okyanus ölçümü göl maliyetini vermiyor. Ortak kod değişirse nehir ve okyanusu kısa bir regresyon kontrolünden geçir. Göl kutusu kullanıcının bu karşılaştırmayı kabul etmesiyle kapanır.

- [x] **Göl görünümü kabulü (kullanıcı, 1 Aralık 2026).** Adım 2–4 `a927691`'de uygulandı: gölün kendi malzeme yolu (analitik dalga, mikro normal, su sütunu, planar yansıma, bağlı havzaya sınırlı kırılma), göl dalga / optik / köpük ayarları ve içe aktarımda Forge göl varsayılanları, göl ve nehir kıyı ıslaklığı, ters derinlikte doğru yansıma kırpması. Nehir ve okyanusun görsel incelemesi Faz 7 kapı kabulüyle (2 Aralık 2026) kapandı.
