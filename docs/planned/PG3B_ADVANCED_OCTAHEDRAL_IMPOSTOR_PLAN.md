# Forge-WebGPU — PG3b: Advanced Octahedral Impostor

> **Belge türü:** Araştırma destekli teknik uygulama planı / PG3b kapsam genişletmesi  
> **Sürüm:** v1.0 · 2026-12-06  
> **Durum:** Önerilen uygulama planı; kod değişikliği veya yeni benchmark sonucu değildir.  
> **Ana plan:** `docs/planned/PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md` (v0.26, §6.4, §6.7, §8, §10 PG3b)  
> **Önerilen konum:** `docs/planned/PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md`  
> **Hedef:** WebGPU / Three.js / TSL; mevcut WebGL2 uyumluluğunu koruyarak.  
> **İlgili sistemler:** Procedural Vegetation (PV), World Builder, WES, GPU-driven foliage, asset pipeline.

## 0. Belgenin kullanımı ve karar özeti

Bu belge mevcut PG3b iş paketini ayrıntılandırır. Yeni bir PG fazı açmaz ve tamamlanmış PG3, PG4, PG5 veya PG5b işlerini yeniden başlatmaz. Ana planın PG3b maddesi ve mevcut kabul kapıları geçerliliğini korur. Bu belge ana plana referans verilerek eklenebilir; iki ayrı ve çelişkili görev listesi yaratılmamalıdır. Uygulamadan önce güncel `main` ve ilgili karar kayıtları kontrol edilmelidir.

**Ana karar önerisi:** Mevcut hemi-octahedral impostor altyapısını yeniden yazmak yerine, siluete uygun geometri, kırpılmış atlas, coverage/mipmap kalitesi ve ölçümle gerekçelendirilen depth-corrected parallax ile geliştirmek.

- **Görsel kalite önce:** LOD2 → impostor geçişinde ağacın türü, silueti, taç yapısı, gövdesi, mevsimi ve aydınlatması korunmalıdır.
- **Performans ölçümle kanıtlanır:** Düşük üçgen sayısı tek başına başarı değildir. Fragment maliyeti, texture bandwidth, gölge, GPU frame time ve bellek birlikte değerlendirilir.
- **Mevcut PV–WES mimarisi korunur:** Odun/yaprak katmanları, dökülme eşiği, taç ışığı, kar, ıslaklık, seed ve instance kimliği bozulmaz.
- **Kademeli geçiş:** Eski atlaslar okunabilir kalır. Yeni format yalnızca destekleyen asset ve render yolu için etkinleşir. Geri dönüş yolu tutulur.
- **Kapsam sınırı:** Forest cluster/HLOD, voxel temsili, yeni genel editör ve bütün foliage gölge mimarisinin yeniden yazılması PG3b çekirdek teslimatı değildir.

## 0.1. Güncel durum ve P0'dan gelen kurallar (2026-12-08)

Bu belge P0 ilk kullanım LOD takılması işinden önce yazıldı ([P0 belgesi](FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md)). P0 2026-12-08'de kullanıcı görsel kabulüyle kapandı; PG3b'nin ön koşulu sağlandı. Ana plan referansı artık PV planı **v0.28**; incelenen commit `0177214` yerine güncel `main` geçerlidir. Aşağıdaki kurallar PG3b'nin her alt adımını bağlar ve belgenin geri kalanıyla çelişirse bunlar geçerlidir:

- **Ağaç / prototip başına sayılar uniform ya da storage verisidir, shader sabiti değildir.** P0'da impostor yarıçapı, kare sayısı ve eşik uniform'a taşındı; uçuşta oluşan yeni render pipeline sayısı 146 → 31 düştü. PG3b.2'nin görüş başına sınır tablosu, crop dönüşümleri ve bant sayısı prototip başına **veri** olarak (küçük doku ya da storage buffer) okunur. Prototip başına farklı bir program üreten tasarım kabul edilmez.
- **Deney kipleri sınırlı ve ısınmalıdır.** Legacy / sıkı dikdörtgen / 4 bant / 8 bant / depth kipleri ayrı program demektir. Üretimde tek kip etkin olur; deney kipleri yalnız dev bayrağıyla açılır. Etkin kipin ana ve gölge programları host ısınma kuyruğundan geçer (`shadowWarmup.ts` dahil); ilk görüşte senkron pipeline derlemesi 0 kalır.
- **Takılma ölçümleri kapıdadır.** `measure:lod-hitch` ve `measure:world-builder` PG3b'den önce (PG3b.0 baseline) ve sonra (PG3b.6) koşulur; senkron pipeline / modül sayısı ve en kötü kare P0 kapanış değerlerinden kötüleşmez (P0 belgesi §11, yeniden inşa planı v2.85).
- **Baseline ALWR-0 ile ortaktır.** [ALWR araştırması](FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md) aynı ölçümleri istiyor; PG3b.0 / PG3b.1 kaydı ALWR-0 kaydı olarak da kullanılır, iki ayrı baseline koşulmaz.
- **Bellek bütçesi ALWR ile paylaşılır.** Ana plan §8 impostor bütçesi, PG3b kapanışında sabitlenir. ALWR'nin voxel temsili ancak kalan payla denenir; PG3b.5 depth atlası (+0,67 MiB / prototip) bütçeyi aşarsa kullanıcı kararına gider.
- **Dış örnekler:** Anderson Mancini ve benzeri paylaşılmış örneklerden esinlenme ve kod alma serbesttir (kullanıcı tercihi); §1.1'deki lisans notu engel değildir.
- **ALWR'ye çıktı:** PG3b'nin kabul edilen B varyantı, ALWR-2'deki voxel karşılaştırmasının referans impostor'udur. Voxel için devam / dur kararı legacy impostor'a göre değil, PG3b sonrası impostor'a göre verilir.

## 1. Teknik araştırma özeti

Octahedral impostor, bir nesnenin farklı yönlerden alınmış görüntülerini bir atlas üzerinde depolar. Bakış yönü octahedral koordinata çevrilir. Kamera karşısına açılan basit geometri üzerindeki shader, atlasın ilgili karelerini seçer ve harmanlar. Bu sayede detaylı 3D mesh'in uzak mesafelerdeki geometri maliyeti büyük ölçüde azaltılır.

Ağaç gibi zemine bağlı nesneler için üst yarım küre (hemi-octahedral) atlası, aynı kare sayısıyla yararlı bakış açılarına daha fazla örnek ayırır. Full octahedral ise altından görülebilen nesnelerde veya belirgin negatif yükseklik açılarında değerlendirilebilir. Üst yarım küre, Forge ağaçlarının varsayılanı olarak korunmalıdır.

Üç komşu görüşün ağırlıklı harmanlanması kareler arasındaki sert geçişleri azaltır. Bununla birlikte derinlik kullanılmadığında farklı karelerdeki dallar ve yapraklar aynı noktada üst üste düşmeyebilir; çift kontur, hayaletlenme ve bulanıklık ortaya çıkabilir. Derinlik tabanlı UV reprojection bu hatayı azaltabilir; gerçek hacim veya kusursuz örtüşme sağlamaz.

Siluete göre sıkılaştırılmış geometri, görünür ağacın dışındaki boş alanların rasterize edilmesini azaltır. Kare kırpma ise boş atlas alanlarını azaltarak aynı texture boyutunda daha yüksek etkin çözünürlük sağlar. Bunlar ayrı optimizasyonlardır; birlikte uygulanabilir ve ayrı ayrı ölçülmelidir.

### 1.1. Sektör referansları ve Forge'a çıkarımlar

| Referans | İncelenecek yaklaşım | Forge için çıkarım |
|---|---|---|
| Ryan Brucks, Octahedral Impostors (2018) | Octahedral mapping, üç görüş, parallax ve pixel depth offset | Mevcut shader'ın doğrulanması, derinlik deneyleri |
| Epic Games, Unreal Engine Impostor Baker | Üst yarım küre/tam küre, bake seçenekleri, görüntü kanalları ve önizleme | Kontrollü kalite ayarları, bake doğrulama ve görsel kıyas |
| Amplify Impostors | Basitleştirilmiş polygon temsili, LOD ve instancing | Sıkı geometri ve geçiş deneyleri |
| Anderson Mancini, Three.js / WebGPU / TSL | 10.957 ağaç ve üç draw call olarak raporlanan demo | TSL tabanlı yaklaşımın uygulanabilirliği; Forge performans hedefi olarak kopyalanmamalı |
| Three.js WebGPURenderer / TSL | Ortak node/shader mimarisi | Mevcut TSL yolunda kalmak; backend farklarını test etmek |

Dış kaynaklar tasarım referansıdır. Farklı materyal, gölge, sahne, donanım ve ağaç çeşitliliği nedeniyle demo metrikleri Forge'a doğrudan taşınamaz. GTA VI veya Chlorophyll Engine'in iç implementasyonu hakkında doğrulanmamış iddialar bir kabul kriteri değildir. Dış kodun kopyalanması gerekirse lisansı ayrıca incelenmelidir.

## 2. Mevcut durum: kaynak kodu ve plan bulguları

2026-12-06 tarihli `main` incelemesinde mevcut sistemin aşağıdaki bileşenleri tespit edilmiştir. Bu bulgular statik kod/plan incelemesidir; testlerin yeniden çalıştırıldığı anlamına gelmez.

| Dosya / bileşen | Mevcut sorumluluk |
|---|---|
| `src/engine/procgen/bake/impostorViews.ts` | Hemi-oct encode/decode, bakış temeli, üç kare ve ağırlıklar |
| `src/engine/procgen/bake/impostorAtlas.ts` | CPU rasterization, bounding sphere, kare bazında dilation |
| `src/engine/procgen/bake/rasterizer.ts` | Renk/coverage, normal ve yardımcı kanal rasterization |
| `src/engine/procgen/tree/treeImpostor.ts` | LOD0'dan odun/yaprak katmanlı atlas bake |
| `src/render/plant/impostorMaterial.ts` | TSL quad açılımı, kare projeksiyonu, üçlü harman, coverage, shading |
| `src/render/plant/plantDrawing.ts` | PV–WES appearance entegrasyonu; impostor yolu sway uygulamıyor |
| `src/render/plant/modelImpostor.ts` | İçe aktarılan modeller için çalışma anı impostor üretimi |
| `src/render/plant/impostorCache.ts` | Version/hash tabanlı IndexedDB bake cache |
| `src/engine/world/workers/impostorBakeWorker.ts` | Worker üzerinde bake yolu |
| `src/render/foliage/farBillboards.ts` | Uzak foliage batch'leri, tamamlayıcı dither fade; bu yol castShadow=false |
| `src/engine/foliage/foliageFarHost.ts` | Uzak foliage yerleşim/streaming planlaması |
| `tests/smoke/impostors.smoke.ts` | WebGPU/WebGL2, siluet IoU ve mevsim karşılaştırmaları |
| `content/packs/starter/procgen/trees/` | Ağaç prototipleri, `.foliagetype.json`, KTX2 atlaslar |

### 2.1. Mevcut atlas sözleşmesi

Varsayılan bake: 8 × 8 = 64 görüş, kare başına 128 × 128 piksel, 2× supersample. Odun ve yaprak katmanı yan yana olduğundan her texture 2048 × 1024 boyutundadır. Bir prototip iki texture kullanır. Tekil plant/foliage LOD zincirinde impostor son temsildir; ayrıca uzak foliage batch yolu vardır.

| Texture | R/G/B | A |
|---|---|---|
| Albedo | sRGB yüzey rengi | Coverage |
| Normal/yardımcı | RG: oct-encoded object-space normal; B: taç ışığı (ağaç v6) | Yaprak dökülme eşiği (yaprak), 0 (odun) |

Rasterizer genel olarak derinlik üretebilse de ağaç bake'inde `shade` mevcut olduğundan B kanalı derinlik değil taç ışığı taşır. Runtime shader da bu kanalı taç aydınlatmasında kullanır. **Mevcut RGBA kanallarına derinlik yazmak veri kaybı yaratır.** Ana planın eski normal+depth ifadesi bu ayrımla güncellenmelidir.

Runtime üç görüşün her biri için odun ve yapraktan albedo/normal okur: iki katman × iki texture × üç kare = yaklaşık 12 texture örneklemesi/fragment (derleyici ve geçide göre değişebilir). Tek katmanlı ithal model yolu daha az okuma gerektirir. Depth deneyleri bu maliyeti artırabilir.

Önemli: tekil plant impostor shader'ı gölge geçidini desteklerken `farBillboards.ts` uzak batch'leri gölge üretmez. Bu davranışlar birbirine karıştırılmamalıdır.

### 2.2. Tarihsel ölçümler

Ana plan §8, PG3 (2026-11-19) kayıtları:

| Metrik | Broadleaf | Conifer |
|---|---:|---:|
| LOD0 / LOD1 / LOD2 üçgen | 17.500 / 3.400 / 700 | 14.100 / 3.200 / 600 |
| Impostor üçgen | 2 | 2 |
| Impostor texture belleği / prototip | 5,33 MiB | 5,33 MiB |
| 3 prototip + kart atlası | 17,3 MiB | 17,3 MiB |
| Bake / prototip (impostor) | 1,9–2,0 s | Aynı aralık |

Bunlar güncel generator sürümünün yeni ölçümü değildir. PG5b ile mesh üretimi değiştiği için başlangıç ölçümü tekrar alınacaktır. 5,33 MiB değeri BC7 sınıfı 1 B/texel sıkıştırma ve mip zinciri varsayımına dayanır; gerçek backend transcode formatı ayrıca kaydedilmelidir.

PG3b (2026-11-28) Node bake ölçümü: starter ağaçları, seed 1, yer seviyesine yakın 0–15° bakışlar, 256 yön, üç görüş birleşimi, alfa ≥ 8/255. Değerler başlangıç karesine göre alan yüzdesidir.

| Geometri | Conifer | Pine | Poplar | Broadleaf | Oak | Birch | Ortalama |
|---|---:|---:|---:|---:|---:|---:|---:|
| Mevcut kare | 100 | 100 | 100 | 100 | 100 | 100 | 100 |
| Gerçek coverage | 18 | 14 | 15 | 20 | 19 | 17 | 17,2 |
| Sıkı dikdörtgen | 33 | 35 | 23 | 35 | 30 | 34 | 31,7 |
| 4 bant | 29 | 31 | 23 | 38 | 32 | 29 | 30,3 |
| 8 bant | 26 | 22 | 21 | 30 | 27 | 25 | 25,2 |
| Tablosuz 8 bant | 31 | 34 | 23 | 39 | 45 | 30 | 33,7 |

Bu sonuçlar yaklaşık %65–80 geometrik alan/fragment azalması potansiyelini gösterir; gerçek fragment invocation, 2×2 execution quad kaybı, erken derinlik testi, texture fetch sayısı veya toplam FPS artışı henüz ölçülmemiştir. Dikdörtgen ile 4 bant arasındaki küçük ortalama fark nedeniyle basit dikdörtgen ilk adaydır.

## 3. Hedef mimari

```mermaid
flowchart TD
    A[Procedural tree recipe / imported model] --> B[LOD0 geometry + material inputs]
    B --> C[Versioned impostor bake / worker]
    C --> D[64 hemi-octahedral views]
    D --> E[Per-view conservative bounds]
    E --> F[Cropped re-bake + frame transform]
    F --> G[Wood / leaf albedo + normal / appearance atlas]
    F -. optional experiment .-> H[Separate depth atlas]
    G --> I[Versioned asset metadata + KTX2 + cache]
    H --> I
    I --> J[GPU-driven instanced draw / TSL]
    J --> K[Tight geometry + 3-frame blending]
    K --> L[PV-WES appearance / LOD fade]
    L --> M[Main and existing shadow passes]
```

### 3.1. Mimari değişmezler

- CPU bake ve shader aynı view index, y-up, atlas yönü, handedness ve frame basis sözleşmesini kullanır. Bu sözleşme için CPU/GPU eşleşme testleri zorunludur.
- LOD0, LOD1, LOD2, impostor ve streaming temsilleri aynı ağaç kimliğini/transformunu korur. Dünya üretim algoritmaları değiştirilmez.
- Geometry bounds, bake metadata ve runtime culling aynı konservatif dünya uzayını referans alır. Sıkı quad, culling bounding sphere'i rastgele küçültmez.
- Tekil plant, procedural foliage, boyanmış foliage ve imported model/far billboard yolları için ortak yardımcı bileşenler tercih edilir; her yolun mevcut davranışı korunur.
- Her instance'a ayrı atlas yoktur. Tür/recipe/prototip bazında atlas paylaşılır, seed/yaw/scale/tint ile çeşitlendirilir.
- CPU bake'in GPU bake ile değiştirilmesi çekirdek kapsam dışıdır. Yeni worker/bake yaklaşımı yalnızca profil gerekçesiyle seçilir.

## 4. Uygulama planı — PG3b genişletilmiş iş kırılımı

Ana planın 1–5 sırası aşağıda korunmuştur. PG3b.0 hazırlık, PG3b.6 kapanış ve kalite doğrulaması eklenmiştir. Alt adımlar yeni bir bağımsız faz değildir.

### PG3b.0 — Hazırlık ve değişiklik güvenliği

- [ ] Güncel `main`, PV planı, rebuild/architecture planları, G6 ve kalite bütçeleri, `package.json` test/ölçüm scriptleri, mevcut asset schema ve generator sürümlerini oku.
- [ ] Mevcut baseline commit SHA, renderer sürümü, test makinesi/GPU, browser ve kalite ayarlarını kaydet.
- [ ] Legacy atlas ve yeni atlas için sürüm stratejisini kararlaştır; cache anahtarının tüm yeni bake girdilerini kapsadığını doğrula.
- [ ] Eski asset'ler ve ithal modeller için fallback davranışını belirle. Düşük maliyetli eski yol, yeni asset üretilemediğinde çalışabilmeli.

**Çıktı:** Baseline manifesti, değişiklik listesi ve test matrisi. Kod değişikliğine başlamadan önce başlangıç görünümü kaydedilir.

### PG3b.1 — Denetim, ölçüm ve görsel teşhis (ana plan adım 1)

- [ ] Broadleaf, Oak, Birch, Pine, Conifer ve Poplar için aynı kamera/seed/transform ile LOD2, LOD3 ve referans LOD0 karelerini kaydet. En az bir genç, bir yetişkin varyant dene.
- [ ] Doğal LOD geçişinde (~250 m ana plan örneği), yakın zorlanmış impostor ve uzak görünümde farkları incele. Mesafelerden ziyade projected screen size, FOV ve çözünürlük de kaydedilsin.
- [ ] Azimut 0/90/180/270°, ara açılar, 0/15/30/60° yükseklik, tepeden ve vadiden aşağı/üst yamaç bakışını kapsa. Hemi-oct alt açı sınırlamasını belgeye al.
- [ ] Yaz, sonbahar, çıplak kış, kar, ıslaklık, gün doğumu/gün batımı ve sabit aydınlatma karşılaştırmaları al. Rüzgârı önce kapat; hareket testi ayrıca yürütülsün.
- [ ] Görsel kusurları sınıflandır: frame ghosting, dal kalınlaşması/kopması, coverage kaybı, mip bleed, normal/ışık sıçraması, dither popping, zemin kesişimi, gölge izi.
- [ ] `measure:forest` (güncel repo scriptini teyit et) ile doğal LOD ve zorlanmış impostor koşullarında, gölge açık/kapalı, GPU frame time ve bellek başlangıç ölçümü yap.

**Çıktı:** Önceliklendirilmiş kusur listesi, tekrar üretilebilir ekran görüntüleri ve ölçüm tablosu. Baskın hata belirlenmeden depth veya daha büyük atlas seçilmez.

### PG3b.2 — Görüş başına konservatif sınır tablosu (ana plan adım 2)

- [ ] Her view için odun + yaprak coverage birleşiminden normalize edilmiş sınırları hesapla. Mevsimsel dökülme bu sınırları değiştirmek zorunda değildir; en geniş geçerli silueti kapsasın.
- [ ] Sıkı dikdörtgen ve isteğe bağlı 4/8 yatay bant için min/max X ve Y aralıklarını üret. Boş bantlara açık temsil tanımla.
- [ ] Antialias, dilation, texel filtering, reprojection ve olası sway için konservatif padding hesapla. Alpha eşiği ve padding parametreleri sürümlü olsun.
- [ ] Her frame'in kaynak projection rect, atlas crop rect ve mapping dönüşümünü kaydet. Odun/yaprak ayrı crop kullanılırsa iki dönüşüm açıkça saklanmalı; varsayılan ortak crop önerilir.
- [ ] `treeImpostor.ts` ve `modelImpostor.ts` aynı bounds yardımcılarını kullanabilsin. Worker dönüşü ve cache payload'ı güncellensin.
- [ ] Bounds tablosunun GPU'ya erişimini test et. Batching'i bozmadan prototip başına paylaşılan kompakt lookup (ör. küçük texture veya uygun buffer) seç; WebGL2 desteğini doğrula. Tablo shader sabiti olarak gömülmez; farklı tablolu prototipler aynı programı paylaşır (§0.1).

**Örnek kavramsal sözleşme** (mevcut gerçek schema değildir; migration sonrası adlandırmayı repo kuralları belirler):

```ts
interface ImpostorLayoutV2 {
  version: 2;
  projection: 'hemi-oct';
  views: number;
  frameSize: number;
  layers: 1 | 2;
  center: readonly [number, number, number];
  radius: number;
  // Per-frame rect in the original canonical projection, not atlas UVs.
  frames: readonly {
    crop: readonly [number, number, number, number];
    bounds: readonly [number, number, number, number];
    bands?: readonly (readonly [number, number, number, number])[];
  }[];
  gutterPx: number;
  depth?: { encoding: string; frameSize: number; layers: 1 | 2 };
}
```

Frame rect koordinatları, texel origin, padding ve katman yerleşimi kesin biçimde tanımlanmalı. Legacy payload'u yeni schema gibi yorumlamak yasaktır. Sürüm bilinmiyorsa güvenli fallback ve tanı mesajı kullanılmalıdır.

**Test:** Her karedeki tüm geçerli coverage sınır içinde; kış odunu, ince dal, asimetrik ağaç, boş katman, mip ve frame-edge vakaları test edilir. CPU/GPU mapping karşılaştırılır.

### PG3b.3 — Tight-fitting geometry (ana plan adım 3)

- [ ] Önce iki üçgenli view-dependent sıkı dikdörtgen geliştir. Ardından 4 bant (8 üçgen) ve 8 bant (16 üçgen) seçeneklerini aynı shader ve atlas üzerinde deneysel olarak karşılaştır.
- [ ] Üç seçili frame'in sınırlarını mevcut billboard projection uzayına konservatif olarak taşı ve birleşimlerini kullan. Farklı frame basis'lerindeki min/max değerlerini dönüşüm yapmadan doğrudan birleştirme; grazing/ill-conditioned bakışlarda güvenli tam quad fallback uygula.
- [ ] Harman ağırlığı sıfıra yaklaşırken siluet sınırı aniden daralmamalı. Frame hücre ve üçgen diyagonali sınırlarında coverage atlaması oluşmamalı.
- [ ] Bounds ve geometry değişikliği mevcut per-frame UV reprojection'ı değiştirmesin. UV'ler canonical plane koordinatları üzerinden hesaplanmalı.
- [ ] Instance yaw, scale, eğim ve mevcut dünya-up kurallarıyla birlikte doğrula. Gölge geçidinde ışığın kamera/projeksiyon semantiğini ayrıca doğrula.
- [ ] Mesh→impostor tamamlayıcı fade, dither ve uzaklık culling davranışını koru. Blend süresince kayıp/kopya silhouette oluşmamalı.

**Seçim kuralı:** Dikdörtgen ile şeritli seçenekler arasında GPU frame time ve fragment maliyeti karşılaştırılır. En düşük toplam maliyeti sağlayan ve görsel kabulü geçen seçenek seçilir. Şerit sayısı önceden zorunlu tutulmaz. 40–80 px ağaçlarda küçük şeritlerin 2×2 fragment grupları nedeniyle verimsizleşmesi ölçülür.

**Çıktı:** Tek geçişli kontrollü A/B testi, legacy fallback, GPU batch/draw call sayısında beklenmeyen artış olmaması.

### PG3b.4 — Cropped atlas ve coverage/mipmap iyileştirmesi (ana plan adım 4)

- [ ] PG3b.2 crop rect'lerini kullanarak 128 px kareyi daha iyi dolduracak şekilde aynı görüşü yeniden rasterize et. Mevcut düşük çözünürlüklü bitmap'i kesip büyütmek yeni detay üretmez.
- [ ] Canonical projection ile cropped frame arasında açık affine mapping kullan. Aspect ratio korunmasa bile dönüşüm tam tersinir olmalı; shader'da doğru UV uygulanmalı.
- [ ] Odun ve yaprak katmanları aynı canonical uzayda kalmalı. Coverage, normal, crown lighting ve shedding kanalları birbirleriyle hizalı olmalı.
- [ ] Frame içi dilation ve gutter/padding'i mip zincirinde değerlendir. Atlas genelinde komşu karelerin veya odun/yaprak yarılarının birbirine karışmasını önle. Gerekirse frame-aware mip, LOD clamp veya texture-array deneyleri karşılaştırılsın; platform desteği ve bütçe ölçülmeden format değişmesin.
- [ ] Alpha coverage koruması, çok ince dal/yaprakların uzak mip'lerde yok olmaması ve halo üretmemesi bakımından ayarlanmalı. Normal/coverage ve yaprak eşiği için kanal semantiğine uygun filtreleme incelenmeli.
- [ ] Normal harmanında encoded RG ortalamasının oct seam çevresindeki hatalarını incele. Gerekirse her view normalini decode edip coverage/weight ile birleştir ve normalize et; ek ALU maliyetini ölç.
- [ ] KTX2 transcode, sRGB/linear ayrımı ve sıkıştırmanın shedding threshold ile coverage'a etkisini doğrula. Yeni atlaslar için generator/cache sürümü artır; starter ağaçlarını kontrollü şekilde yeniden üret.

**Beklenti:** Aynı 2048×1024 çift texture düzeninde daha yüksek etkin ağaç çözünürlüğü. Ana planın yaklaşık 2× doğrusal çözünürlük tahmini ağaç ve açıya bağlıdır; ölçülmüş kazanım olarak raporlanmamalıdır. Baseline format/bellek korunur; ek metadata maliyeti de raporlanır.

### PG3b.5 — Depth-corrected parallax ve pixel depth (ana plan adım 5, koşullu)

PG3b.1 ve PG3b.4 sonrası çift kontur veya zemin kesişimi önemli bir sorun olarak kalıyorsa başlatılır. Yalnızca araştırma referansında bulunduğu için depth zorunlu hale getirilmez.

- [ ] Mevcut rasterizer'ın gerçek depth çıktısını `shade` ve diğer kanallardan ayrı olarak üretme seçeneğini tasarla. Normal.B ve Normal.A kesinlikle korunur.
- [ ] Wood/leaf için ayrı depth katmanlarıyla, tek katmanlı ithal model yolunu da kapsayan düşük maliyetli yardımcı depth atlas deneyleri yap.
- [ ] Derinlik normalizasyonu ve işareti, sphere/crop koordinatları, yakın/uzak aralığı, boş piksel sentinel veya coverage maskesi açıkça tanımlansın. Depth lineer veri olarak işaretlensin.
- [ ] Tek adımlı parallax reprojection ile başla: her frame'in derinliği, source view basis ve target ray ile UV'yi düzeltir; sonra üç view coverage/normal/renk birlikte harmanlanır. İteratif seçenek ancak görsel fark ve maliyet gerekçelendirirse denensin.
- [ ] Disocclusion, layer ordering, leaf/wood occlusion ve depth süreksizliklerinde korumalı UV düzeltmesi, displacement clamp ve legacy fallback geliştir. Maskelenen yapraklar odunu yanlışlıkla örtmemeli. Tek depth yüzeyinin katmanlı yaprak yapısına sınırlı bir yaklaşık temsil olduğunu kabul et.
- [ ] Pixel depth offset / fragment depth yazımını ayrı deney olarak ele al. Terrain kesişimi, diğer impostor'larla kesişme, gölge ve GPU early-Z etkisini ölç. Three.js/TSL ve WebGL2 destek durumu güncel kod üzerinden teyit edilsin.
- [ ] R8/R16 ve yarım/tam çözünürlük seçeneklerini ölç; mip ve sıkıştırma kaynaklı derinlik hatalarını karşılaştır. Başlangıç önerisi yarım lineer çözünürlüklü ayrı atlas; kalite yetersizse alternatifler değerlendirilir.
- [ ] Specular/roughness atlası ancak material denetiminde somut ihtiyaç bulunursa ayrı karar olarak açılır. Mevcut WES roughness ve crown shading korunur.

**Bellek ve performans kapısı:** Yeni depth yolu, ana planın impostor bellek sınırını ihlal ediyorsa varsayılan olarak etkinleştirilemez. Bütçe içinde kalan varyant bulunur veya gerekçeli bütçe değişikliği kullanıcı onayına sunulur. Depth kalite kazanımı, ek texture fetch ve fragment depth maliyetinden ayrıştırılarak raporlanır.

### PG3b.6 — Entegrasyon, regresyon ve kapanış

- [ ] PG3b.1 baseline sahnelerini aynı koşullarda yeniden çalıştır; önce/sonra raporu üret.
- [ ] `measure:lod-hitch` ve `measure:world-builder` önce / sonra: senkron pipeline / modül 0, en kötü kare ve >50 ms kare sayısı P0 kapanışından kötü değil; yeni impostor kipinin ana ve gölge programları ısınma kuyruğunda (§0.1).
- [ ] Tekil plant, procedural/painted foliage ve far billboard yollarını; imported GLB fallback'i ve WebGL2 uyumluluğunu doğrula.
- [ ] PV–WES-03 ile ilgili dökülme, kar, ıslaklık, rüzgâr ve gölge tutarlılığını mevcut planın kapsamına göre tekrar test et. Rüzgâr/uzak gölge davranışı mevcut baseline'da yoksa bunu açıkça raporla; yeni özellik eklenmedikçe test geçti diye sunma.
- [ ] `impostors.smoke.ts` ve ilgili unit/smoke testlerini koru; yeni regression vakaları ekle. Gerçek WebGPU kabulü WebGL2 sonuçlarıyla ikame edilemez.
- [ ] Bellek/streaming/cache migration ve asset regeneration sonuçlarını kaydet. Eski atlas yükleme, yeni atlas yükleme, eksik atlas fallback, cache invalidation ve dispose testleri çalışsın.
- [ ] Kullanıcıya aynı kamera, aynı koşullarda LOD2↔impostor karşılaştırması ve performans raporu sun. Görsel onay alınmadan PG3b kapatılmaz.

## 5. Bellek, kalite ve performans bütçeleri

### 5.1. Atlas bütçesi

Mevcut iki adet 2048×1024 texture için BC7 sınıfı 1 B/texel ve yaklaşık 4/3 mip çarpanı ile toplam 5,33 MiB/prototip hesaplanır. Gerçek platformda texture transcode, mip seviyeleri, alignment, cache residency ve fallback format farkları kayda alınmalıdır.

| Seçenek | İki temel atlas, yaklaşık* | Not |
|---|---:|---|
| 8×8, 128 px, 2 katman | 5,33 MiB | Baseline |
| 8×8, 128 px, cropped | 5,33 MiB | Aynı texture boyutu; metadata hariç |
| 8×8, 128 px + ayrı yarım çözünürlük R8 depth | 6,00 MiB | Yaklaşık +0,67 MiB; varsayılan bütçeyi aşar |
| 8×8, 128 px + ayrı tam çözünürlük R8 depth | 8,00 MiB | Yaklaşık +2,67 MiB |
| 12×12, 192 px, 2 katman | 27,00 MiB | Deneysel; mevcut bütçenin yaklaşık 5,06 katı |

\* Doku alanı ve mip üzerinden teorik hesap. R8 depth örneklerinde iki layer yan yana, sıkıştırılmamış R8 GPU formatı varsayılmıştır; format desteği doğrulanmalıdır. Ek metadata, diğer materyaller, GPU allocator ve CPU cache hariçtir. 12×12×192 atlas 4608×2304 texture gerektirir; donanım sınırları ayrıca sorgulanmalıdır.

| Aynı anda resident prototip | 5,33 MiB baseline |
|---:|---:|
| 10 | ~53,3 MiB |
| 25 | ~133,3 MiB |
| 50 | ~266,5 MiB |
| 100 | ~533 MiB |

Bu nedenle instance sayısı ile atlas sayısı birbirinden ayrılmalıdır. Atlas paylaşımı, kaynak cache'i, streaming, disposal ve resident texture bütçesi birlikte tasarlanmalıdır. Depth maliyeti sıfır değildir; PG3b kapsamında yeni bütçe kendiliğinden kabul edilmiş sayılmaz.

### 5.2. Deneysel kalite profilleri (çekirdek çalışma sonrası)

| Deney | Views | Frame | Blend | Geometri | Depth |
|---|---:|---:|---|---|---|
| Legacy | 8×8 | 128 | 3 | Kare | Yok |
| A — düşük maliyet | 4×4 | 64 | 1 veya 3 (ayrı ölçüm) | Sıkı rect | Yok |
| B — önerilen baseline adayı | 8×8 | 128 | 3 | Sıkı rect / kazanan bant | Yok |
| C — derinlik deneyi | 8×8 | 128 | 3 | B ile aynı | Ayrı depth |
| D — yüksek kalite Ar-Ge | 12×12 | 192 | 3 | Ölçümle seçilen | Opsiyonel |

B ve C karşılaştırılırken yalnızca depth değişmeli. Profile göre atlas ve shader değişimi cache/asset streaming bütçesini bozabilir; runtime dinamik değişim zorunlu değildir. Tek kare blend düşük maliyetli olsa da popping yapabilir; default olarak etkinleştirilmemelidir. Yüksek kalite profili ayrı üretim/indirme maliyeti doğurur.

### 5.3. LOD politikası

Mevcut screen-size LOD zinciri korunur; örnek Oak asset'inde mesh LOD eşikleri 0.42 / 0.17, impostor 0.08 olarak tanımlıdır. Bu değerler genel sabit metre eşiklerine dönüştürülmemelidir. Mevcut eşik semantiği ve ölçekleme fonksiyonu koddan teyit edilmelidir.

İdeal sıra: detaylı mesh → mesh LOD → mevcut son mesh LOD → gelişmiş impostor → mevcut far foliage/streaming temsili. Gelecekte düşük maliyetli impostor, cluster/HLOD ve voxel proxy ayrıca araştırılabilir. Bunlar PG3b'de otomatik yeni LOD olarak eklenmez. Kamera FOV, çözünürlük, ağaç yüksekliği, platform ve kalite profiliyle değişen projected size esas alınır; geçişte dither/hysteresis ihtiyacı ölçülür.

## 6. Test ve benchmark planı

### 6.1. Kontrollü performans matrisi

| Senaryo | Amaç |
|---|---|
| 1.000 ağaç | Debug, GPU/CPU maliyet ayrımı |
| 10.000 ağaç | Normal yoğun orman testi |
| 50.000 ağaç | Yüksek yoğunluk ve streaming |
| 100.000 ağaç | Stress test; mümkün olmayan donanımda sınır raporu |
| Natural LOD vs forced impostor | Gerçek kullanım ve izole maliyet |
| Shadow on/off | Gölge geçidi maliyetini ayrıştırma |
| Sabit atlas/seed vs karma prototip | Draw call ve atlas residency etkisi |
| Orbit, yürüyüş, hızlı kamera hareketi | Popping, streaming, shader/bake hitch |

Her sahnede toplam yerleştirilen ağaç, görünür instance, impostor instance, mesh LOD dağılımı ayrı raporlansın. Aynı kamera yolu, seed, çözünürlük, FOV, donanım, browser, GPU backend, kalite ayarı, gölge ve WES durumu ile A/B koşuları karşılaştırılsın. Warm-up/texture upload/shader compilation etkileri ayrıştırılsın; steady-state ve cold-start ayrı ölçülsün. GPU timestamp desteği yoksa proxy metrikler açıkça etiketlensin.

**Raporlanacak metrikler:** GPU frame time p50/p95, CPU frame time, draw call, visible/cull sayıları, üçgen ve fragment invocation (mevcut ölçüm altyapısı destekliyorsa), coverage alanı proxy'si, shadow pass maliyeti, texture örneklemeleri, GPU texture belleği, resident prototip, download boyutu, bake süresi, cache hit/miss, worker ana thread etkisi ve hata kayıtları.

GPU fragment invocation ölçümü yoksa rasterize edilen konservatif geometrik alan ve overdraw debug görüntüleri proxy olarak raporlanır; gerçek fragment sayısı gibi sunulmaz. G6 kabul kriterleri güncel ana plandan aynen alınır. Yeni bir FPS eşiği uydurulmaz.

### 6.2. Görsel ve fonksiyonel testler

| ID | Doğrulama | Kabul |
|---|---|---|
| PG3B-V01 | Hemi-oct encode/decode, üç frame ve ağırlıklar | CPU/TSL uyumu, weight toplamı 1, seam hatası yok |
| PG3B-V02 | Sıkı geometry/crop, 64 view, ara açılar | Geçerli silhouette kırpılmıyor; legacy fallback çalışıyor |
| PG3B-V03 | LOD2 ↔ impostor, sabit ve hareketli kamera | Belirgin popping, çift kontur, dal kaybı veya renk sıçraması olmamalı; kullanıcı görsel kabulü |
| PG3B-V04 | Yaz, sonbahar, çıplak kış, kar, ıslaklık | Odun/yaprak ayrımı, seed ve WES davranışı korunur |
| PG3B-V05 | Mipmap ve texture sınırları | Frame/katman bleed, halo ve ince dal kaybı baseline'dan kötü değil |
| PG3B-V06 | Eğim, rastgele yaw, ölçek, tepeden/negatif açı | Kırpılma, yön atlaması, havada görünüm yok; hemi-oct sınırları belgeli |
| PG3B-V07 | Ana render ve mevcut shadow yolu | Gölge şekli/fade regresyonu yok; far billboard castShadow=false varsayımı korunur |
| PG3B-V08 | Depth deneyinde arazi/nesne kesişimi | Görsel iyileşme kanıtı; depth mask/coverage uyuşmazlığı yok |
| PG3B-V09 | Legacy, v2, missing atlas, imported model | Çökme yok; fallback/migration güvenli |
| PG3B-V10 | WebGPU ve WebGL2 | Page/GPU hatası yok; gerçek WebGPU kabulü ayrı |
| PG3B-V11 | LOD fade, stream in/out ve cache yaşam döngüsü | Ani kayıp/çift çizim, leak ve asset kimliği regresyonu yok |

`tests/smoke/impostors.smoke.ts` mevcut 6 px bloklu silhouette IoU testlerini içerir. İncelenen testte yan görüşler ve mevsim karşılaştırmaları için 0.75, bazı yükseltilmiş/üst görüşler için 0.55 tabanı uygulanmaktadır. Güncel test eşikleri düşürülmemeli, aynı baseline koşullarında IoU gerilemesi incelenmeli; testin geçtiği yeni çalıştırma kaydıyla gösterilmelidir. IoU tek başına renk, normal, dal ayrıntısı veya temporal popping kalitesini kanıtlamaz; ayrı görsel kabul zorunludur.

### 6.3. Kapanış kapıları

- [ ] Görsel kalite: LOD2↔impostor yan yana ve hareketli karşılaştırmalar kullanıcı tarafından kabul edilmiş.
- [ ] Performans: sıkı geometri ve cropped atlasın katkısı ayrı ayrı ölçülmüş; G6 ve baseline regresyon denetimi tamamlanmış.
- [ ] Bellek: ana plan §8 bütçesi korunmuş veya değişiklik açıkça onaylanmış.
- [ ] PV–WES-03 ve mevcut impostor testleri yeniden yürütülmüş; eski eşikler gevşetilmemiş.
- [ ] Shader, worker, asset metadata, cache ve generator sürümleri tutarlı; legacy asset'ler çalışıyor.
- [ ] WebGPU gerçek kabul ölçümü mevcut; WebGL2 fallback regresyonu yok.
- [ ] Kod, test, ölçüm, ekran görüntüleri, bilinen sınırlamalar ve seçilen geometri/atlas varyantı ana plana işlenmiş.
- [ ] Koşullu depth adımı için uygulanmış/ertelenmiş/reddedilmiş kararı ve gerekçesi kaydedilmiş.

## 7. Editör desteği — minimum tanı aracı ve ileri kapsam

PG3b denetiminin yapılabilmesi için mevcut Procedural Vegetation Editor veya dev/debug araçları üzerinden aşağıdaki minimum kontroller yeterlidir:

- LOD0 / LOD2 / impostor zorlayabilme, yan yana aynı kamera karşılaştırması.
- Kamera azimut/yükseklik, mevsim, kar, ıslaklık, sabit güneş, rüzgâr kapatma.
- Legacy / tight rect / 4 bant / 8 bant / cropped / depth deney modu; yalnızca derlenmiş ve desteklenen seçenekler.
- Atlas view, crop rect, coverage ve normal debug görüntüsü; varsa depth görüntüsü.
- Bake/texture boyutu, prototip sayısı, GPU metrikleri ve silhouette karşılaştırması.

Tam kapsamlı **Impostor Studio** ayrı editör geliştirmesi olarak değerlendirilebilir: bake ayarları, asset regeneration, atlas sekmeleri, LOD geçişi, görsel karşılaştırma ve metrik paneli. Bu UI'nın tamamlanması PG3b çekirdek render iyileştirmesini bekletmemeli. Debug kontrolleri üretim arayüzünde gereksiz maliyet oluşturmamalıdır.

## 8. İleri araştırmalar — PG3b çekirdek kapsamı dışında

| Konu | Potansiyel | Karar |
|---|---|---|
| Basit impostor wind | WES rüzgârıyla uyumlu taç hareketi, sabit gövde tabanı | Ayrı ölçüm; bounds/fade ve gölgeyle birlikte |
| Uzak foliage gölgeleri | Orman–terrain bütünlüğü | `farBillboards` castShadow=false davranışı ayrı karar; gölge bütçesi şart |
| Adaptive quality | Donanıma ve projected size'a göre örnekleme/atlas kalitesi | Çekirdek B varyantı kabulünden sonra |
| Full-octahedral | Kayalar, büyük prop'lar, alt açı sorunları | Hemi-oct ağaç varsayılanı korunur; ayrı use-case |
| Cluster/HLOD impostor | Çok uzak ormanların grup halinde temsili | Streaming/culling, WES ve terrain entegrasyonu ayrı tasarım |
| Chlorophyll benzeri voxel proxy | Çok uzak bitki örtüsünde hacimsel temsil | Ar-Ge; mevcut impostor'un yerine zorunlu geçiş yok |
| Büyük sazlık/çalı/kaya | Genel asset impostor pipeline paylaşımı | İhtiyaç ve maliyet ölçümü; tekil ot/çiçek/çakıl için varsayılan değil |

## 9. Claude/Codex uygulama talimatı

Bu belgeyi ana planın PG3b maddesiyle birlikte oku. Önce mevcut kodu ve güncel plan kararlarını doğrula; isimleri benziyor diye yeni bir paralel impostor altyapısı oluşturma. PG3b.0 ve PG3b.1 çıktıları olmadan toplu refactor veya asset regeneration yapma. Her alt adım küçük, doğrulanabilir değişiklikler halinde yürütülmeli; bir önceki aşamanın kabulü sonraki aşamayı beslemelidir.

Her uygulama diliminin sonunda şu bilgileri raporla:

1. İncelenen/ değiştirilen dosyalar, tercih edilen çözüm ve alternatiflerin neden elendiği.
2. Çalıştırılan komutlar, test sonuçları ve gerçek backend bilgisi.
3. Aynı koşullardaki önce/sonra metrikleri ve karşılaştırma görsellerinin konumu.
4. Yeni asset schema/generator/cache sürümü, migration ve fallback etkisi.
5. Açık riskler, başarısız testler, ölçülemeyen metrikler ve kullanıcı kararı gerektiren konular.
6. PG3b checklist durumu ve ana plan güncelleme önerisi.

Ölçülemeyen sonuçlar ölçülmüş gibi yazılmamalı. Testi atlayıp fazı tamamlandı işaretleme; mevcut kalite eşiklerini gevşetme; diğer fazların kapsamına izinsiz geçme. Depth veya daha yüksek çözünürlük bütçeyi aşıyorsa önce alternatifleri ölç ve kullanıcı onayı gerektiren kararı bildir.

## 10. Ana plana eklenecek kısa referans (öneri)

`PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md` §10 içindeki mevcut PG3b maddesi korunarak sonuna aşağıdaki not eklenebilir:

> **PG3b ayrıntılı uygulama planı (2026-12-06):** [PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md](PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md). Mevcut beş adımı; baseline denetimi, görüş başına konservatif bounds, ölçümle seçilen sıkı geometri, cropped atlas/coverage-mip iyileştirmesi, koşullu depth reprojection, asset migration ve WebGPU/PV–WES kabul kapılarıyla detaylandırır. Odun/yaprak ayrımı ve mevcut atlas bütçesi korunur; ilave depth belleği veya kapsam genişlemesi ayrı onay gerektirir. PG3b açık kalır.

## 11. Kaynaklar ve inceleme sınırları

### Proje kaynakları

- [Procedural Vegetation and Props Plan — §6.4, §6.7, §8, §10 PG3b](https://github.com/emrtrn/Forge-WebGPU/blob/main/docs/planned/PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md)
- [impostorViews.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/engine/procgen/bake/impostorViews.ts)
- [impostorAtlas.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/engine/procgen/bake/impostorAtlas.ts)
- [rasterizer.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/engine/procgen/bake/rasterizer.ts)
- [treeImpostor.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/engine/procgen/tree/treeImpostor.ts)
- [impostorMaterial.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/plant/impostorMaterial.ts)
- [plantDrawing.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/plant/plantDrawing.ts)
- [farBillboards.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/foliage/farBillboards.ts)
- [impostors.smoke.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/tests/smoke/impostors.smoke.ts)

### Dış teknik kaynaklar (erişim: 2026-12-06)

- Ryan Brucks, [Octahedral Impostors](https://shaderbits.com/blog/octahedral-impostors/), 18 Mart 2018.
- Epic Games, [Impostor Baker Plugin in Unreal Engine](https://dev.epicgames.com/documentation/en-us/unreal-engine/impostor-baker-plugin-in-unreal-engine).
- Amplify Creations, [Amplify Impostors Manual](https://wiki.amplify.pt/index.php?title=Unity_Products%3AAmplify_Impostors%2FManual) ve [teknik ürün açıklaması](https://amplify.pt/unity/amplify-impostors/).
- Anderson Mancini, [Octahedral impostors in TSL: 10,957 trees in 3 draw calls](https://andersonmancini.dev/blog/octahedral-impostors), 11 Ekim 2026; [açık kaynak örnek](https://github.com/ektogamat/octahedral-impostor-component).
- Three.js, [WebGPURenderer](https://threejs.org/manual/pages/webgpurenderer) ve [TSL](https://threejs.org/docs/pages/TSL).

**Sınırlamalar:** Bu doküman kaynak kodu, plan ve dış teknik dokümantasyon incelemesine dayanır. Yeni kod yazılmadı, starter asset'ler üretilmedi, GPU benchmark çalıştırılmadı ve dış demolar aynı donanımda karşılaştırılmadı. Tarihsel proje ölçümleri, teorik bellek hesapları ve önerilen uygulama kararları birbirinden ayrılmıştır. Doküman hazırlanırken ana plan veya GitHub deposu değiştirilmemiştir. Önerilen metadata, deney profilleri, ek iş kırılımı ve kapsam sınırları nihai uygulama kararları olarak değil, gözden geçirilecek teknik plan olarak ele alınmalıdır.