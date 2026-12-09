# Forge-WebGPU — PG3b: Advanced Octahedral Impostor

> **Belge türü:** Araştırma destekli teknik uygulama planı / PG3b kapsam genişletmesi  
> **Sürüm:** v1.0 · 2026-12-06  
> **Durum:** Kapandı (2026-12-09, kullanıcı görsel kabulüyle; PG3b.5 derinlik ertelendi). İlerleme ve kapanış sonuçları §12'de; aşağıdaki metin planın özgün hâlidir.  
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

- [x] Güncel `main`, PV planı, rebuild/architecture planları, G6 ve kalite bütçeleri, `package.json` test/ölçüm scriptleri, mevcut asset schema ve generator sürümlerini oku.
- [x] Mevcut baseline commit SHA, renderer sürümü, test makinesi/GPU, browser ve kalite ayarlarını kaydet (§12).
- [x] Legacy atlas ve yeni atlas için sürüm stratejisini kararlaştır; cache anahtarının tüm yeni bake girdilerini kapsadığını doğrula (§12, öneri; şema PG3b.2'de).
- [x] Eski asset'ler ve ithal modeller için fallback davranışını belirle. Düşük maliyetli eski yol, yeni asset üretilemediğinde çalışabilmeli (§12).

**Çıktı:** Baseline manifesti, değişiklik listesi ve test matrisi. Kod değişikliğine başlamadan önce başlangıç görünümü kaydedilir.

### PG3b.1 — Denetim, ölçüm ve görsel teşhis (ana plan adım 1)

- [x] Broadleaf, Oak, Birch, Pine, Conifer ve Poplar için aynı kamera/seed/transform ile LOD2, LOD3 ve referans LOD0 karelerini kaydet. En az bir genç, bir yetişkin varyant dene. (Maple da; `measure:impostor`, §12.)
- [x] Doğal LOD geçişinde (~250 m ana plan örneği), yakın zorlanmış impostor ve uzak görünümde farkları incele. Mesafelerden ziyade projected screen size, FOV ve çözünürlük de kaydedilsin. (Geçiş T = impostor `screenSize`'ından; 0,5 T ve 2 T.)
- [x] Azimut 0/90/180/270°, ara açılar, 0/15/30/60° yükseklik, tepeden ve vadiden aşağı/üst yamaç bakışını kapsa. Hemi-oct alt açı sınırlamasını belgeye al. (0 / 22,5 / 45° — 8 × 8'de komşu kareler arası; aşağıdan bakış ölçülmedi, hemi-oct ufkun altını kırpar.)
- [x] Yaz, sonbahar, çıplak kış, kar, ıslaklık, gün doğumu/gün batımı ve sabit aydınlatma karşılaştırmaları al. Rüzgârı önce kapat; hareket testi ayrıca yürütülsün. (Rüzgârsız hepsi alındı; hareket testi `FORGE_IMPOSTOR_WIND`, §12: impostor sallanmıyor, geçişteki fark rüzgârla en çok 0,016 IoU büyüyor.)
- [x] Görsel kusurları sınıflandır: frame ghosting, dal kalınlaşması/kopması, coverage kaybı, mip bleed, normal/ışık sıçraması, dither popping, zemin kesişimi, gölge izi (§12).
- [x] `measure:forest` (güncel repo scriptini teyit et) ile doğal LOD ve zorlanmış impostor koşullarında, gölge açık/kapalı, GPU frame time ve bellek başlangıç ölçümü yap. (`measure:forest` impostor payını ayırmıyor; `measure:impostor` + `measure:impostor:world`, §12.)

**Çıktı:** Önceliklendirilmiş kusur listesi, tekrar üretilebilir ekran görüntüleri ve ölçüm tablosu. Baskın hata belirlenmeden depth veya daha büyük atlas seçilmez.

### PG3b.2 — Görüş başına konservatif sınır tablosu (ana plan adım 2)

- [x] Her view için odun + yaprak coverage birleşiminden normalize edilmiş sınırları hesapla. Mevsimsel dökülme bu sınırları değiştirmek zorunda değildir; en geniş geçerli silueti kapsasın. (`src/engine/procgen/bake/impostorBounds.ts`; iki katmanın bütün alfa > 8 texel'leri, dökülme eşiğine bakmadan.)
- [x] Sıkı dikdörtgen ve isteğe bağlı 4/8 yatay bant için min/max X ve Y aralıklarını üret. Boş bantlara açık temsil tanımla. (Dikdörtgen; boş kare = sıfırlar. Bantlar PG3b.3'te elendi, §12.)
- [x] Antialias, dilation, texel filtering, reprojection ve olası sway için konservatif padding hesapla. Alpha eşiği ve padding parametreleri sürümlü olsun. (2 texel pad, alfa eşiği 8 / 255, `tools/procgen/treeOutputs.ts`; sway kartı kaydırmıyor, bütün örnek birlikte döner. Ayrı sürüm alanı yok: değerler değişirse `generatorVersion` artar ve içerik yeniden üretilir.)
- [x] Her frame'in kaynak projection rect, atlas crop rect ve mapping dönüşümünü kaydet. Odun/yaprak ayrı crop kullanılırsa iki dönüşüm açıkça saklanmalı; varsayılan ortak crop önerilir. (Ortak crop; tek tablo hem kırpma hem kart sınırı: kanonik kare texel kenarları, kenar başına 3 hex basamak. Eşleme kırpmadan türer.)
- [x] `treeImpostor.ts` ve `modelImpostor.ts` aynı bounds yardımcılarını kullanabilsin. Worker dönüşü ve cache payload'ı güncellensin. (Kırpma `bakeImpostorAtlas`'ın `crop` seçeneği, ortak değerler `IMPOSTOR_CROP`; ağaç bake'i, editör önizlemesi ve içe aktarılan model yolu (`67b71bb`) kullanıyor. Worker atlasın `crops`'unu döndürüyor, `impostorCache.ts` anahtarı bake seçeneklerini içerdiği için eski tam kart kayıtları kendiliğinden yeniden bake edilir.)
- [x] Bounds tablosunun GPU'ya erişimini test et. Batching'i bozmadan prototip başına paylaşılan kompakt lookup (ör. küçük texture veya uygun buffer) seç; WebGL2 desteğini doğrula. Tablo shader sabiti olarak gömülmez; farklı tablolu prototipler aynı programı paylaşır (§0.1). (Atlas başına views × views RGBA32F doku, vertex'te `textureLoad`; tablosuz atlas paylaşılan tam kart dokusunu okur. WebGPU ve WebGL2 `impostors.smoke.ts` ile doğrulandı.)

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

- [x] Önce iki üçgenli view-dependent sıkı dikdörtgen geliştir. Ardından 4 bant (8 üçgen) ve 8 bant (16 üçgen) seçeneklerini aynı shader ve atlas üzerinde deneysel olarak karşılaştır. (Dikdörtgen `6ab4980`. Bantlar GPU'da denenmedi: alan tahmini 8 bantta dikdörtgenin %10–35'i daha az, dikdörtgenin kendisi kart alanını ~%67 kestiği hâlde GPU'da ~%20 kazandırdı; kazanç ≤ 0,1–0,3 ms'ye 8 × vertex işi. §12.)
- [x] Üç seçili frame'in sınırlarını mevcut billboard projection uzayına konservatif olarak taşı ve birleşimlerini kullan. Farklı frame basis'lerindeki min/max değerlerini dönüşüm yapmadan doğrudan birleştirme; grazing/ill-conditioned bakışlarda güvenli tam quad fallback uygula. (Kart ekseninden kare düzlemine 2 × 2 M_k; her karenin dikdörtgen köşeleri M_k⁻¹ ile kart uzayına, birleşim [-1, 1]'e kırpılır; |det| ≤ 0,2'de tam kart.)
- [x] Harman ağırlığı sıfıra yaklaşırken siluet sınırı aniden daralmamalı. Frame hücre ve üçgen diyagonali sınırlarında coverage atlaması oluşmamalı. (Ağırlığı sıfır olan kare de birleşimde; 98 durumda sıkı / tam kart farkı ≤ %1,5 piksel, §12.)
- [x] Bounds ve geometry değişikliği mevcut per-frame UV reprojection'ı değiştirmesin. UV'ler canonical plane koordinatları üzerinden hesaplanmalı.
- [x] Instance yaw, scale, eğim ve mevcut dünya-up kurallarıyla birlikte doğrula. Gölge geçidinde ışığın kamera/projeksiyon semantiğini ayrıca doğrula. (`impostors.smoke.ts`: yaw'lı ağaç, 1,2 ölçekli 10° eğik ağaç, gölge çekimde; iki backend'de sıkı / tam kart farkı ≤ %0,5.)
- [x] Mesh→impostor tamamlayıcı fade, dither ve uzaklık culling davranışını koru. Blend süresince kayıp/kopya silhouette oluşmamalı. (Solma fragment'te screen-door maskesi (`maskWithFade`), kart boyundan bağımsız; sıkı kart yalnız üç karenin de boş olduğu alanı keser.)

**Seçim kuralı:** Dikdörtgen ile şeritli seçenekler arasında GPU frame time ve fragment maliyeti karşılaştırılır. En düşük toplam maliyeti sağlayan ve görsel kabulü geçen seçenek seçilir. Şerit sayısı önceden zorunlu tutulmaz. 40–80 px ağaçlarda küçük şeritlerin 2×2 fragment grupları nedeniyle verimsizleşmesi ölçülür.

**Çıktı:** Tek geçişli kontrollü A/B testi, legacy fallback, GPU batch/draw call sayısında beklenmeyen artış olmaması.

### PG3b.4 — Cropped atlas ve coverage/mipmap iyileştirmesi (ana plan adım 4)

- [x] PG3b.2 crop rect'lerini kullanarak 128 px kareyi daha iyi dolduracak şekilde aynı görüşü yeniden rasterize et. Mevcut düşük çözünürlüklü bitmap'i kesip büyütmek yeni detay üretmez. (İki geçiş: kanonik kare → kaplama dikdörtgeni → kırpılmış kamerayla yeniden rasterize. Ağaç başına 2,3–4× texel.)
- [x] Canonical projection ile cropped frame arasında açık affine mapping kullan. Aspect ratio korunmasa bile dönüşüm tam tersinir olmalı; shader'da doğru UV uygulanmalı. (u = (x − minX) / (maxX − minX), v = (maxY − y) / (maxY − minY), vertex'te; tam kart tablosunda özdeşlik.)
- [x] Odun ve yaprak katmanları aynı canonical uzayda kalmalı. Coverage, normal, crown lighting ve shedding kanalları birbirleriyle hizalı olmalı. (Ortak crop, aynı rasterize geçişi.)
- [x] Frame içi dilation ve gutter/padding'i mip zincirinde değerlendir. Atlas genelinde komşu karelerin veya odun/yaprak yarılarının birbirine karışmasını önle. Gerekirse frame-aware mip, LOD clamp veya texture-array deneyleri karşılaştırılsın; platform desteği ve bütçe ölçülmeden format değişmesin. (Kırpılmış karede her kenarda 6 texel boş: iki ağaç arası 12 texel, 32 px mip'e kadar karışmaz. Format değişmedi.)
- [x] Alpha coverage koruması, çok ince dal/yaprakların uzak mip'lerde yok olmaması ve halo üretmemesi bakımından ayarlanmalı. Normal/coverage ve yaprak eşiği için kanal semantiğine uygun filtreleme incelenmeli. (Odun / yaprak kesimi tarifte düzenlenebilir: Wood Cutoff 0,3 (kullanıcı kararı 2026-12-08), Leaf Cutoff 0,3; mip bias T'de etkisiz (kareler büyütülüyor). Kış odunu LOD 0'a göre 1,5× kaplama; kesim görsel karar, kullanıcıda. 2T / 4T ölçüldü (§12): halo yok; kışın ince dallar uzak mip'lerde büyük ölçüde kayboluyor, gövde ~1 px kalınlaşıyor. Kaplamayı koruyan alfa mip'leri **ertelendi, PG3b dışında** (kullanıcı kararı 2026-12-09): etkisi yalnız kışın, 2T ötesinde birkaç piksel, mesh de orada dağılıyor; kendi mip zinciri, generator sürüm 8 ve starter ağaçlarının yeniden üretimi gerektirir.)
- [x] Normal harmanında encoded RG ortalamasının oct seam çevresindeki hatalarını incele. Gerekirse her view normalini decode edip coverage/weight ile birleştir ve normalize et; ek ALU maliyetini ölç. (Decode harmanı denendi: kuşbakışında +0,5–1 ms, dikiş kalktı değil; dikiş atlasın tepe karelerindeki normallerde. Kodlanmış harman kaldı, §12.)
- [x] KTX2 transcode, sRGB/linear ayrımı ve sıkıştırmanın shedding threshold ile coverage'a etkisini doğrula. Yeni atlaslar için generator/cache sürümü artır; starter ağaçlarını kontrollü şekilde yeniden üret. (Sürüm 7, starter ağaçları yeniden üretildi. KTX2 etkisi ölçüldü, ihmal edilebilir: kaplama farkı ≤ %0,7, dökülme eşiğinde %0,5 / %0,75'te taşınan texel ≤ %1,4 / %0,8; §12.)

**Beklenti:** Aynı 2048×1024 çift texture düzeninde daha yüksek etkin ağaç çözünürlüğü. Ana planın yaklaşık 2× doğrusal çözünürlük tahmini ağaç ve açıya bağlıdır; ölçülmüş kazanım olarak raporlanmamalıdır. Baseline format/bellek korunur; ek metadata maliyeti de raporlanır.

### PG3b.5 — Depth-corrected parallax ve pixel depth (ana plan adım 5, koşullu)

PG3b.1 ve PG3b.4 sonrası çift kontur veya zemin kesişimi önemli bir sorun olarak kalıyorsa başlatılır. Yalnızca araştırma referansında bulunduğu için depth zorunlu hale getirilmez.

**Karar (2026-12-08): başlatılmadı, ertelendi.** Başlatma koşulu tutmadı:

- PG3b.1 / PG3b.4 sonrası baskın kusur çift kontur ya da zemin kesişimi değil, taç orta ölçek kontrastı (kusur 2). Derinlik ona dokunmuyor: kusur 2 atlas verisinde değil (§12 teşhis), mip bias ile kısmen kapandı.
- Uzaktan orman karşılaştırması (§12) uzaktaki topak görüntünün mesh'te de aynı olduğunu gösterdi; derinlik bunu değiştirmez.
- Maliyeti somut: prototip başına yaklaşık +0,67 MiB derinlik atlası, fragment'te reprojection ALU'su ve yeni bir doku bağı.

PG3b.6 kapanış incelemesinde ya da sonraki bir sahnede çift kontur veya zemin kesişimi görünür sorun olursa yeniden açılır; o zaman aşağıdaki kutular geçerli.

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

- [x] PG3b.1 baseline sahnelerini aynı koşullarda yeniden çalıştır; önce/sonra raporu üret. (§12, 2026-12-09; World Builder dünyası değişmiş olduğundan aynı koşu içi oranlarla.)
- [x] `measure:lod-hitch` ve `measure:world-builder` önce / sonra: senkron pipeline / modül 0, en kötü kare ve >50 ms kare sayısı P0 kapanışından kötü değil; yeni impostor kipinin ana ve gölge programları ısınma kuyruğunda (§0.1). (Üretimde tek kip var; senkron 0 / modül 0, §12.)
- [x] Tekil plant, procedural/painted foliage ve far billboard yollarını; imported GLB fallback'i ve WebGL2 uyumluluğunu doğrula. (`smoke:render` 68 / 69, düşen tek test yağış siperi ölçümünde dalgalanma, tek başına iki kez geçti.)
- [x] PV–WES-03 ile ilgili dökülme, kar, ıslaklık, rüzgâr ve gölge tutarlılığını mevcut planın kapsamına göre tekrar test et. Rüzgâr/uzak gölge davranışı mevcut baseline'da yoksa bunu açıkça raporla; yeni özellik eklenmedikçe test geçti diye sunma. (Rüzgâr ve uzak gölge baseline'da yok: impostor sallanmıyor, far billboard `castShadow=false`; yeni davranış eklenmedi. Ton kayması, §12.)
- [x] `impostors.smoke.ts` ve ilgili unit/smoke testlerini koru; yeni regression vakaları ekle. Gerçek WebGPU kabulü WebGL2 sonuçlarıyla ikame edilemez. (Eşikler gevşetilmedi; yeni: boyanmış hücre ve eksik atlas smoke'u `a88963c0`, önbellek anahtarı ve slot testleri, starter slot tutarlılığı `a15f5f68`.)
- [x] Bellek/streaming/cache migration ve asset regeneration sonuçlarını kaydet. Eski atlas yükleme, yeni atlas yükleme, eksik atlas fallback, cache invalidation ve dispose testleri çalışsın. (§12: hücre döngüleri, KTX2 etkisi.)
- [x] Kullanıcıya aynı kamera, aynı koşullarda LOD2↔impostor karşılaştırması ve performans raporu sun. Görsel onay alınmadan PG3b kapatılmaz. (Kullanıcı görsel onayı 2026-12-09.)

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

- [x] Görsel kalite: LOD2↔impostor yan yana karşılaştırmalar kullanıcı tarafından kabul edilmiş (2026-12-09, ton farkları bilinen sınır).
- [x] Performans: sıkı geometri ve cropped atlasın katkısı ayrı ayrı ölçülmüş (sıkı kart ~%21–24, kırpma GPU maliyeti 0, §12); G6 ve baseline regresyon denetimi tamamlanmış.
- [x] Bellek: ana plan §8 bütçesi korunmuş (atlas 2 × 2048 × 1024, prototip başına ~5,33 MiB; orman 470,7 MiB, baseline'la aynı).
- [x] PV–WES-03 ve mevcut impostor testleri yeniden yürütülmüş; eski eşikler gevşetilmemiş.
- [x] Shader, worker, asset metadata, cache ve generator sürümleri tutarlı; legacy asset'ler çalışıyor (ağaç generator 7, starter slot testi).
- [x] WebGPU gerçek kabul ölçümü mevcut; WebGL2 fallback regresyonu yok.
- [x] Kod, test, ölçüm, ekran görüntüleri, bilinen sınırlamalar ve seçilen geometri/atlas varyantı ana plana işlenmiş (PV planı v0.29).
- [x] Koşullu depth adımı için uygulanmış/ertelenmiş/reddedilmiş kararı ve gerekçesi kaydedilmiş (PG3b.5 ertelendi, yukarıda).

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

## 12. İlerleme kaydı

### 2026-12-08 — PG3b.0 baseline ve PG3b.1 denetimi (ALWR-0 ile ortak)

**Koşullar.** Commit `aa8a010` (P0 kapanışı + belge güncellemeleri; render kodu P0'daki gibi), three `0.187.0`, Chrome 157.0.8103.81, NVIDIA GeForce RTX 3060 (Ampere), gerçek WebGPU (timestamp-query var), 1920 × 1080, DPR 1, `high`, başlıklı, kare döngüsü duraklatılıp 60 Hz adımlı (`measure:lod-hitch` / `measure:world-builder` kendi kare hızında). Kayıtlar `Games/ForgeReference/render-refs/runs/2026-12-08T13-*`; çekimler `render-refs/candidates/pg3b-baseline/` (LOD 0 / LOD 2 / impostor yan yana). Bu kaydın bütün koşuları sırayla, tek GPU işiyle alındı.

**Yeni ölçümler.** `measure:impostor` (`tests/smoke/impostor.measure.ts`): `cost` Derekavak P2 ormanında (measure:forest'in aile eşlemesi) gizli / doğal / hepsi LOD 2 / hepsi impostor × gölge açık / kapalı (`forge.shadowSettings@1` koşu için eklenir); `diagnostics` L03'te yedi starter ağaç ailesi (yetişkin prototip 0 + ilk genç), T = impostor `screenSize`'ının başladığı mesafe. `measure:impostor:world` aynı maliyet testini `measure:world-builder`'ın 2 km World Builder dünyasında koşar.

**Baseline (mevcut ölçümler).**

| Ölçüm | Sonuç |
|---|---|
| `measure:lod-hitch` | Soğuk rotalar (Broadleaf / Conifer / kaya, 3 koşu): en kötü kare 9,3–16,4 ms, senkron pipeline 0, 33 ms'yi aşan kare 0. P0 kapanışıyla aynı. |
| `measure:forest` | forest-summer GPU 2,75 ms, ana iş parçacığı 1,79 / p95 3,9 ms, gönderim 1,16 ms (G6 tutuyor); orman belleği 470,7 MiB (P0 ile aynı); mevsim geçişlerinde pipeline +0. |
| `measure:foliage` | P2 foliage gönderim 1,08 ms, GPU 2,55 ms; ×20 stres gönderim 19,4 ms (11-18'den beri aynı bant). |
| `measure:gpu-driven` | foliage-direct GPU 3,32 ms, gönderim 1,67 ms; bundle kazanç yok (önceki kayıtlarla aynı). |
| `measure:world-builder` | 2 km dünya, 45 sn uçuş: medyan 17,7, p99 19,1, en kötü 35,9 ms, 50 ms'yi aşan kare 0 (P0 kapanışında 50–83 ms). Açılış ve Play'de tekil 950 / 660 ms kare (kapsam dışı, P0'da açık). |
| `measure:streaming` | **İki koşuda da kırmızı:** uçuşta en uzun kare 111,5 / 110 ms (sınır 50; 2026-11-25'te ~45 ms), p99 11,2 ms; hücre döngüsü sonrası three geometrisi 160 → 161. PG3b'den bağımsız; P0 sonrası bir gerileme olabilir, ayrıca incelenecek. |

**Impostor maliyeti.** Derekavak P2 ormanı (1.640 örnek) ölçüm için küçük: bütün foliage +0,1–0,35 ms GPU, impostor farkı gürültünün altında. World Builder 2 km dünyası (72.800–74.675 örnek) asıl tablo (GPU ortalaması, gizli koşuya göre fark):

| Poz | Gölge | Doğal | Hepsi LOD 2 | Hepsi impostor | Kare (doğal) |
|---|---|---:|---:|---:|---:|
| Alçak, orman üstü | açık | +7,58 | +5,69 | +5,55 | 11,12 ms |
| Alçak, orman üstü | kapalı | +5,28 | +4,83 | +4,47 | 8,76 ms |
| Kuşbakışı (700 m) | açık | +4,36 | +4,46 | +4,56 | 6,59 ms |
| Kuşbakışı (700 m) | kapalı | +4,28 | +4,50 | +4,26 | 6,53 ms |

- Kuşbakışında foliage'ın neredeyse tamamı impostor: karenin ~%65'i (4,3–4,6 / 6,6 ms). Gölge orada etkisiz (uzak kaskatlar).
- Bütün ağaçlar impostor'a zorlandığında maliyet bütün ağaçların LOD 2'ye zorlanmasıyla aynı (5,5 / 5,7 ms): impostor ucuz geometri değil, fragment işi. Sıkı kartın (fragment ≈ %65–80 az) hedefi doğrudan bu pay.
- Alçak pozda gölgenin foliage payı ~2,3 ms (7,58 − 5,28).
- **G6 notu (ALWR için):** alçak pozda doğal LOD'la gönderim 4,3 ms, ana iş parçacığı 4,8 ms; G6 gönderim sınırı (3 ms) World Builder ormanında aşılıyor. Derekavak G6'yı tutuyor.

**Görsel denetim (98 durum, 7 aile).** Metrik: LOD 2'ye karşı siluet IoU'su (4 px blok), impostor / LOD 2 kaplanan piksel oranı, ikisinin de çizdiği piksellerde renk adımı ve luma.

| Kusur | Kanıt | Öncelik |
|---|---|---|
| **Kışın odun kalın ve lekeli** (yaprak döken bütün türler) | Oak kış: IoU 0,52, kaplama 2,76×; Broadleaf 0,26 / 3,2×; Birch 0,22 / 4,2×; Poplar 0,25 / 3,8×; Maple 0,39 / 2,4×. Çekimde dallar LOD 0'ın birkaç katı kalın. LOD 2 de ince dalları düşürüyor (LOD 0–LOD 2 IoU aynı düşüklükte), yani LOD 2 referansı da zayıf; ama impostor LOD 0'dan da kalın. | 1 |
| **Taç bulanık, topak; boşluklar kayıp** (bütün türler) | Yaz T'de kaplama 1,02–1,28× (impostor daha dolu), gençlerde 1,2–1,54×; çekimde yaprak dokusu ve taç içi boşluklar yok, kenar yumuşak. 128 px karede ağaç ~50–60 px. | 2 |
| **Tepeden bakışta büyük ve çapraz dikiş** | Conifer tepeden: IoU 0,66, kaplama 1,45×; taç ortasından geçen düz bir ton çizgisi. | 3 |
| **Ton kayması** | Ortalama luma farkı türe göre sabit işaretli: Broadleaf +5…+10, Oak +8…+13, Maple +5…+8 (impostor açık); Birch −7…−18, Conifer −5…−13, Poplar −4…−8 (koyu); 07:00'de Conifer 42,8 → 31,0. | 4 |
| Çift kontur / harman hayaleti | T'de ayrı bir hayalet görünmüyor; etkisi kalınlaşma olarak çıkıyor (kusur 1–2). | birleşik |
| Mip bleed, kare kenarı sızıntısı | Görülmedi. | — |

**Nedenler (kod okuması; deneyle doğrulanacak).**

- *Kalınlaşma:* `impostorMaterial.ts` odunu üç karenin ağırlıklı kaplama toplamı > 0,2'de, yaprağı > 0,3'te çiziyor. Texel'den ince dal 2 × supersample'da ¼–½ kaplamayla bake ediliyor; tek karede ¼ kaplanmış bir texel kesimi geçiyor ve tam texel genişliğinde çiziliyor (Oak'ta 128 px kare = ~0,13 m / texel). Paralaksla birbirinden kayan üç görüşün düşük eşikteki birleşimi kalınlığı katlıyor. Aynı kural taçta kaplamayı %5–30 şişiriyor.
- *Bulanıklık:* çözünürlük; ağaç karenin %14–20'sini kaplıyor (§2.2).
- *Tepeden dikiş:* normaller nesne uzayında tam küre oct-kodlu ve kodlanmış RG değerleri harmanlanıyor. Tepeden bakışta yaprak normallerinin z işaretini değiştirdiği düzlem kodlamanın kıvrımı; görüntüde düz bir çizgi (§4 PG3b.4'ün "decode edip harmanla" maddesi). Büyüklük farkı tepe karelerinin ve gençlerde siluetin küçük olmasından.
- *Ton:* bake'in `shade` / taç ışığı ile mesh yolunun ışık modeli arasındaki fark; türe göre işaret değişiyor (yaprak dokusu ve taç yoğunluğu).

**Sonuç ve sıra.** Baskın kusur depth değil: kalınlaşma ve çözünürlük. Plan sırası korunuyor, iki ekle:

1. PG3b.2 sınır tablosu + PG3b.3 sıkı kart (maliyetin asıl kaynağı, kuşbakışında karenin ~%65'i).
2. PG3b.4 kırpılmış kare (çözünürlük) ve **kaplama kuralı**: tek karenin ¼ kaplaması görünmesin; eşik harmanlanmış ortalamaya göre ve ince dal için alpha-coverage korumalı (kusur 1). Normal harmanı decode edilerek (kusur 3).
3. Ton (kusur 4) PG3b.4'e ayrı madde: aynı ışıkta mesh / impostor luma farkı ≤ ~3 hedefiyle `shade` kanalı ve ışık modeli karşılaştırması.
4. PG3b.5 depth: kalınlaşma 1–2'den sonra hâlâ paralakstan geliyorsa.

**Sürümleme ve fallback (PG3b.0 önerisi).** Yeni atlas düzeni ailenin `generatorVersion`'ını 7'ye çıkarır; impostor yuvasına isteğe bağlı görüş tablosu eklenir (PG3b.2'de şema). Tablosu olmayan yuva bugünkü gibi tam kartla çizilir (legacy yol; aynı program, tablo verisi "tam kare" değerleriyle). İçe aktarılan modellerin çalışma anı bake'i (`impostorCache.ts`) bake çıktısı değişince `CACHE_VERSION`'ını artırır; anahtar zaten geometri, renk, doku ve bake seçeneklerini kapsıyor. Kayıt ve okuma sürümü bilinmeyen tabloda legacy yola düşer ve uyarır.

**Açık.** Rüzgârlı hareket testi (PG3b.1), `measure:streaming` gerilemesi (PG3b dışı).

### 2026-12-08 — PG3b.2 sınır tablosu ve PG3b.3 dikdörtgen sıkı kart (`6ab4980`)

**Ne yapıldı.**

- `src/engine/procgen/bake/impostorBounds.ts`: atlas karesi başına odun + yaprak kaplamasının dikdörtgeni (alfa > 8, 2 texel pad, kare düzleminde -1..1, y yukarı), isteğe bağlı satır bantları; kare başına 4 bayt (sol / sağ / üst / alt texel kenarı) hex kodlama. Okunamayan tablo `null` (tam kart, uyarı); boş kare merkez noktası.
- Şema: `forge.foliageType` ve `forge.plantFamily` impostor yuvasına `frameSize` (0 = bilinmiyor) ve `frames` (boş = tam kart). Ağaç üreticisi (`tools/procgen/treeOutputs.ts`) yazar; yedi starter ağaç ailesinin 37 JSON'u yeniden üretildi, ikili dosyalar ve `generatorVersion` (6) değişmedi: atlas aynı, yalnız tabloyu taşıyan veri eklendi. Atlas düzeni değişince (PG3b.4) sürüm 7 olur.
- `impostorMaterial.ts`: tablo atlas başına views × views RGBA32F doku (tablosuzlar paylaşılan tam kart dokusu), vertex'te üç karenin dikdörtgeni M_k⁻¹ ile kart uzayına, birleşim [-1, 1]'e kırpılır; |det| ≤ 0,2'de tam kart. Bütün tablolar aynı programı kullanır (§0.1). Genel bir uniform tam karta döner: `__forgeDev.impostorTightCard(false)`, derleme yok.
- `measure:impostor`: maliyet testine `impostor-full` (aynı impostor tam kartla), teşhise dördüncü çekim ve `cardDiff` (sıkı / tam kartta 2 / 255'ten fazla farklı piksel oranı); çekim klasörü `FORGE_IMPOSTOR_CANDIDATES` (bu koşu `pg3b3-tight`).
- İçe aktarılan modellerin çalışma anı bake'i (`modelImpostor.ts`) ve editörün tarif önizlemesi henüz tablo üretmiyor: tam kartla çizilir.

**Görüntü (98 durum).** Sıkı ve tam kart aynı: farklı piksel oranı 0–%0,8, Pine'da %1–1,5 (kenar pikselleri, gözle fark yok). IoU / kaplama / ton baseline ile aynı; kusurlar 1–4 PG3b.4'e kalıyor.

**Maliyet (World Builder 2 km, gizliye göre GPU farkı, ms).**

| Poz | Gölge | Hepsi impostor, sıkı | Hepsi impostor, tam kart | Doğal (sıkı) |
|---|---|---:|---:|---:|
| Kuşbakışı (700 m) | açık | +3,76 | +4,57 | +3,57 |
| Kuşbakışı (700 m) | kapalı | +3,74 | +4,72 | +3,70 |
| Alçak, orman üstü | kapalı | +4,01 | +4,82 | +4,19 |
| Alçak, orman üstü | açık | +5,02 | +4,70 | +6,85 |

- Kuşbakışında impostor payı ~0,8–1,0 ms (~%20) azaldı; doğal foliage 4,3 → 3,6–3,7 ms. Alçak pozda gölge açıkken fark gürültüde (p95 12–13 ms; tam kart koşusu son sırada).
- Beklenen %65–80'in altında: 700 m'de bir ağaç birkaç piksel; kare alanı değil, küçük üçgenlerin 2 × 2 fragment grubu ve vertex / culling işi baskın. Bantlar (PG3b.3'ün kalan maddesi) bu bölgede daha da az kazandırır; asıl kazanç yakın impostor'larda (T civarı, 40–80 px).
- Gönderim, draw sayısı ve örnek sayısı sıkı / tam kartta aynı.

**Sıradaki.** PG3b.3'ün kalanları (bant denemesi, eğim / gölge / geçiş doğrulaması, WebGL2), sonra PG3b.4 (kırpılmış atlas, kaplama kuralı, normal harmanı, ton). `smoke:render` push'tan önce.

### 2026-12-08 — PG3b.3 kalanı ve PG3b.4 kırpılmış atlas (`9fffaf5`, `457b035f`)

**Bantlar elendi.** Atlas verisinden tahmin (prototip 0, 64 görüş, tam kareye oran): dikdörtgen 0,23–0,36, 8 bant 0,20–0,31, gerçek kaplama 0,12–0,19 (§2.2'deki ölçümle aynı). Dikdörtgen kart alanını ~%67 kestiği hâlde World Builder kuşbakışında impostor payını yalnız ~%20 azalttı; 700 m'de ağaç birkaç piksel ve maliyet küçük üçgenlerde. 8 bantın tek karede kestiği ek %10–35, üç karenin birleşiminde daha az; beklenen ≤ 0,1–0,3 ms, 8 × vertex işine değmez.

**Doğrulama.** `impostors.smoke.ts` her karşılaştırmada sıkı kartı tam kartla karşılaştırır (gölge çekimde): yaw'lı ağaç, 1,2 ölçekli 10° eğik ağaç, iki backend; fark ≤ %0,5 (sınır %2). WebGL2'nin ilk LOD 0 çekimi dokular gerçek zamanda geldiği için yarım çiziliyordu; ısınmaya 1 sn bekleme eklendi.

**Kırpılmış atlas.** `bakeImpostorAtlas({ crop })`: her kare önce kanonik çizilir, kaplama dikdörtgeni (2 texel pad) kırpılmış karede 6 texel boş kenar kalacak kadar büyütülüp kanonik texel kenarlarına yuvarlanır, kare o dikdörtgene yeniden çizilir. Tablo (`frames`) kırpmanın kendisi, kart sınırı da aynı; kenar başına 3 hex basamak (256 px kare sığsın diye; 2 basamak 256'da taşıyordu). Shader kare düzlemini vertex'te kırpmaya eşler; tablosuz atlasta özdeşlik. Ağaç üreticisi sürüm 7 (tarif biçimi 6 kalır); starter ağaçları yeniden üretildi. Ağaç başına texel: Broadleaf 2,25×, Oak 2,41×, Maple 2,30×, Pine 2,38×, Birch 2,64×, Conifer 2,65×, Poplar 4,01× (geniş taçlılarda yatay kazanç ~1,5×).

**Kaplama kuralı.** Kış için doğru referans LOD 0 (LOD 2 ince dalları düşürüyor): LOD 0'a göre kış kaplaması 3× değil 1,5×, IoU 0,81. Tarama (98 durum, IoU / kaplama LOD 0'a göre):

| Kural | Kış IoU | Kış kaplama | Yaz IoU | Yaz kaplama |
|---|---:|---:|---:|---:|
| Odun 0,2 (önceki) | 0,81 | 1,52 | 0,94 | 1,14 |
| Odun 0,2 + mip bias −1 | 0,81 | 1,52 | 0,94 | 1,14 |
| Odun 0,4 | 0,65 | 0,91 | 0,94 | 1,13 |
| Kırpılmış, odun 0,2 | 0,84 | 1,50 | 0,94 | 1,13 |
| Kırpılmış, odun 0,3 | 0,79 | 1,16 | 0,94 | 1,13 |

Mip bias etkisiz: T'de kare büyütülerek okunuyor (mip 0). 0,2'de ana dallar kara topak, 0,3–0,4 dalları inceltir ama uçları siler. Kesimler ağaç tarifine açıldı (`impostor.woodCutoff` / `leafCutoff`, yuvaya yazılır, atlas başına uniform); `__forgeDev.impostorCoverage({ woodScale, leafScale })` bütün kesimleri sayfa için çarpar. Varsayılan değişmedi; görsel karar kullanıcıda. Çekimler `render-refs/candidates/pg3b4-*`.

**Normal harmanı ve tepe dikişi.** Kareleri decode edip harmanlamak dikişi kaldırmadı. Conifer'ın tepe karelerinin (Node'da bake) yaprak normallerinde x işaretine göre keskin bir bölünme var: dikiş atlasın verisinde, harmanda değil (yaprak normalinin bake'i ile mesh'in yaprak ışığı arasındaki fark incelenecek, kusur 3 açık). Decode harmanı kuşbakışında +0,5–1 ms GPU getirdiği için geri alındı.

**Maliyet (World Builder 2 km, kuşbakışı, gizliye göre GPU, ms).** Koşular arası gürültü büyük (değişmeyen "hepsi LOD 2" alçak pozda 3,5–5,6); aynı koşu içi karşılaştırma esas.

| Kod | Gölge açık: impostor (tam kart) | Gölge kapalı: impostor (tam kart) |
|---|---:|---:|
| PG3b.3 sıkı kart | +3,76 (+4,57) | +3,74 (+4,72) |
| Kırpılmış atlas (son kod) | +3,98 (+4,53) | +3,71 (+4,46) |
| Kırpılmış + decode harmanı (2 koşu) | +4,47 / +5,16 | +4,75 / +5,11 |

Kırpmanın GPU maliyeti yok; bellek aynı (2048 × 1024 çift doku), tablo prototip başına 768 karakter.

**Açık.** Kusur 1 (kış odunu kalın) için kesim kararı kullanıcıda (2026-12-08: 0,3, aşağıda); kalan kalınlık çözünürlük ve üç karenin birleşiminden. Kusur 2 (taç topak / boşluksuz) kırpmayla biraz keskinleşti, kaplama 1,13×; daha fazlası için 256 px kare (4× bellek) ya da PG3b.5 depth bütçe kararı. Kusur 3 atlasın normal verisinde. Kusur 4 (ton) açık. İçe aktarılan model impostor'u kırpılmıyor. KTX2'nin eşik / kaplamaya etkisi ölçülmedi.

### 2026-12-08 — Odun kesimi 0,3 ve taç topaklığı deneyi (`010db24`, `bb97b7b`)

**Odun kesimi.** Kullanıcı kararı: varsayılan 0,3 (şema, yuva, üretici, shader yedeği; starter ağaçlarının 37 yuvası, atlaslar değişmedi). Kış odunu LOD 0'a göre 1,50× → 1,16×.

**Deney düzeni.** `measure:impostor -g diagnostics`, Oak ve Birch (`FORGE_IMPOSTOR_FAMILIES`), yedi durum + genç (`FORGE_IMPOSTOR_CASES`). Taç ölçütleri LOD 0'a göre: doluluk (kaplanan 4 px blokların çizilen payı) ve ayrıntı (çizilen piksellerde ortalama luma Laplace'ı). T'de ağaç ekranda ~90 px; kırpılmış 128 px karede ~85 px.

| Varyant (yaz ortalaması, 16 durum) | Kaplama | Doluluk (LOD 0 0,795) | Ayrıntı (LOD 0 65,0) | Renk farkı | Kış IoU / kaplama |
|---|---:|---:|---:|---:|---:|
| 128 px (bugünkü) | 1,127 | 0,867 | 26,7 | 25,1 | 0,70 / 1,19 |
| 256 px | 1,127 | 0,866 | 24,8 | 25,0 | 0,60 / 1,06 |
| 128, harman ağırlığı³ | 1,119 | 0,864 | 27,9 | 25,3 | 0,70 / 1,19 |
| 128, yaprak kesimi ×1,25 | 1,095 | 0,855 | 28,8 | 25,2 | 0,70 / 1,19 |
| 128, ağaç gölgesiz | 1,127 | 0,867 | 26,6 (LOD 0 64,7) | 24,8 | — |
| 128 + ambient örtmesi | 1,127 | 0,867 | 26,9 | 23,7 | 0,70 / 1,19 |
| 128 + ambient + yaprak normal haritası bake'te | 1,127 | 0,867 | 27,7 | 23,8 | — |
| aynı + harman ağırlığı²⁰ (≈ tek kare) | 1,115 | 0,860 | 29,9 | 24,3 | — |

**Sonuç.** 256 px impostor'un çizildiği mesafede (≥ T) kazanç vermiyor: büyük atlas küçültülerek okunuyor; yalnız 0,5 T'de (orada LOD 2 çizilir) Birch ayrıntısı 24 → 38. Bellek 4× (olgun ağaç 5,3 → 21,3 MiB), depo atlasları ~2,6 → ~11 MB / ağaç; alınmadı. Harmanı keskinleştirmek (tek kareye kadar) +%8, yaprak normal haritasını bake'e katmak +%3, ağaç gölgesi ~0: taç içi farkın kaynağı bunlar değil. LOD 0'ın piksel ölçeğindeki ayrıntısının önemli kısmı uzaktaki ince yaprak kartlarının alt-piksel titremesi (impostor ön-filtreli); orta ölçekte her öbeğin üstü açık altı koyu, impostor'da bu yumuşak. Harman ayarı ve normal haritası bake'i geri alındı.

**Ambient örtmesi (kusur 4'ün bir parçası).** Mesh yaprakları taç gölgesini hem renge hem `aoNode`'a uyguluyor (`plantDrawing.ts`), impostor yalnız renge: impostor gökyüzü ışığıyla daha açık ve mavimsi. Impostor'a aynı `aoNode` (yaprakta taç gölgesi, odunda 1): Oak T'de luma LOD 2 87,2 / impostor 99,8 → 88,8, renk farkı 24,8 → 20,4; Birch'in impostor'u zaten koyuydu (120 → 104), değişmedi: Birch tonu ayrı sebep. `impostors.smoke.ts` iki backend'de geçti.

**Açık.** Kusur 2 için ucuz ayar kalmadı; seçenekler kullanıcıda: tarifte Leaf Cutoff 0,35–0,4 (küçük kazanç), orta ölçekli öbek ışığını atlasa taşımak (ör. bake'te güneş yönünden bağımsız bir öbek örtmesi; tasarım gerekir) ya da T'yi uzaklaştırmak (performans). PG3b.5 depth bu kusuru hedeflemiyor (çift kontur / zemin kesişimi). Birch tonu açık.

### 2026-12-08 — Kusur 2 teşhisi: taç orta ölçek kontrastı nereden geliyor

**Araçlar.** `__forgeDev.crownTerms({ shade, normalMap, through, sun, normals, albedo })`: taç gölgesi, yaprak normal haritası, geçirgenlik, yapraktaki doğrudan ışık, yaprak normalleri (0 = dünya yukarısı) ve yaprak rengi (0 = sabit yeşil), mesh ve impostor için ortak uniform'lar (1 = üretim; derleme yok). `__forgeDev.cameraFov(fov | null)`. `measure:impostor -g diagnostics` yeni ölçüt ve kipler:

- *Orta ölçek* (`midLod0` / `midImpostor`): yalnız taç içinde (blok ve dört komşusu tamamen çizilmiş; siluet ve arka plan dışarıda) luma Laplace'ı, görüntü 1×, 2×, 4× kutu küçültülmüş. Eski 1 px'lik `detail` kenar titremesine boğuluyordu.
- `FORGE_IMPOSTOR_TERMS=1`: her durumda LOD 0 ve impostor terimler tek tek ve merdivenle kapatılarak yeniden çekilir; *terim alanı* = (hepsi açık) − (terim kapalı) farkının orta ölçek Laplace'ı. Delikler ve siluet iki çekimde de aynı olduğu için düşer, geriye terimin çizdiği ışık deseni kalır.
- *Alias'sız referans* (`FORGE_IMPOSTOR_SUPER`, varsayılan 4): aynı yerden 4× dar FOV'la LOD 0, doğrusal ışıkta 4 × 4 kutu küçültülür (aynı perspektif, piksel başına 16 örnek). LOD 0'ın T'deki tek örnekli titremesini gerçek desenden ayırır.
- Vaka filtresi genç prototipi boş bırakınca koşu çöküyordu; düzeldi.

**Terim alanı, 2× (T; Oak az0 / az22 / up15, Birch az0 / az22 / up15).** Kayıtlar `render-refs/runs/2026-12-08T*-impostor-diagnostics.json`, çekimler `render-refs/candidates/pg3b-clump-diag*/` (`*-terms.png`: üstte LOD 0, ortada ×4 referans, altta impostor).

| Desen | LOD 0 (T) | LOD 0 ×4 | Impostor |
|---|---|---|---|
| Normale bağlı ışık, Oak | 18,8 / 20,2 / 16,6 | 21,7 / 21,0 / 17,7 | 11,3 / 9,7 / 9,2 |
| Normale bağlı ışık, Birch | 29,8 / 33,1 / 28,4 | 29,3 / 33,0 / 29,0 | 19,1 / 20,5 / 13,3 |
| Taç gölgesi, Oak | 20,4 / 20,0 / 19,8 | 14,9 / 15,2 / 13,9 | 11,5 / 11,1 / 9,9 |
| Taç gölgesi, Birch | 5,9 / 6,4 / 6,7 | 3,9 / 4,2 / 4,0 | 3,0 / 3,1 / 2,6 |
| Yaprak rengi, Oak | 9,4 / 10,3 / 8,7 | 7,2 / 6,9 / 6,9 | 9,6 / 9,1 / 7,6 |
| Yaprak rengi, Birch | 20,7 / 20,0 / 21,2 | 20,2 / 20,8 / 21,2 | 16,9 / 17,0 / 13,8 |
| Güneş (doğrudan) | 4–10 | 3–6 | 2,5–4 |
| Normal haritası, geçirgenlik (görüntüde) | ≤ 1 | — | ≤ 0,5 |

**Bulgular.**

1. Mesh'te her kartın kendi parlaklığı var (3–8 px'lik açık öbekler, aralarında koyu kenar). Bunun baskın kaynağı **kart normaline bağlı ışık**, ağırlıkla gökyüzü (ambient / IBL): güneş, normal haritası ve geçirgenlik küçük. Alias'sız referans aynı değeri veriyor, yani desen gerçek, titreme değil.
2. **Taç gölgesi** Oak'ta ikinci kaynak; LOD 0'ın T'deki değerinin ~¼'ü titreme (20 → ×4'te 15). Birch'te küçük.
3. Impostor yaprak rengini tam taşıyor, taç gölgesini ×4 referansın ~%75'i kadar, **normale bağlı ışığı ise yarısı kadar** (Oak %45–55, Birch %45–65).
4. Normalleri yukarı çevirip ışık terimlerini kapatınca (`flatUp`) LOD 0 ile impostor eşitleniyor (Oak 2×: 9,5 / 8,9): kalan fark kaplama ve albedodan değil.
5. ×4 referansta orta ölçek ayrıntının çoğunu taçtaki delikler (gökyüzü ve iç odun) taşıyor; LOD 0, T'de alfa testi mip'lerle kapandığı için bunları göstermiyor. Hedef T'deki LOD 0 olduğu için bu taklit edilmiyor.

**Sebep olmayanlar (ölçüldü).**

- *Kare harmanı:* az0 tam bir atlas karesine düşüyor (tek kare, yaw yok); kayıp orada da aynı.
- *Mip / filtre:* T'de kırpılmış 128 px karede texel / piksel Oak 2,2 × 2,5, Birch 3,1 × 1,5 (mip ~1,1–1,6). Geçici mip bias −2 (≈ mip 0) normal alanını Oak'ta 11,2 → 12,2 yaptı, Birch'te değiştirmedi.
- *Oct kodu ortalaması:* Node'da atlas karelerinde "kodu ortala → decode" ile "decode → ortala" aynı (`n.y`, `n.x` Laplace'ı ±%5, sapma ~0).
- *UASTC:* ham bake ile KTX2 arasında normalde ~0,09 rms hata; 2× desen %90–95 korunuyor.
- *Atlas verisinin kendisi:* Node simülasyonunda LOD 0 yaprakları kare (7, 0) yönünden ekran boyunda 4 × 4 örnekle, impostor zinciri (2 × 2 bake, kırpma, kodlanmış mip'ler, iki eksenli λ ile trilinear) ile karşılaştırıldı. `n.y` deseni %94, `n.x` %100, `n.z` (kameraya dönüklük) %75 korunuyor.

**Açık.** Atlas verisi simülasyonda normal desenini büyük ölçüde taşıyor, tarayıcıda ise ışıkta yarısı kalıyor. Arada kalan farkın adayları: simülasyonun yalnız yaprak katmanı ve bake'in alfa testi (0,5, tam çözünürlük) ile çizilmesi, mesh'in ise malzemenin 0,4'ü ve mip'leriyle; ışığın normale doğrusal olmayan tepkisi (IBL ışıması, Fresnel); `n.z`'deki %25 kayıp. Geçici bir hata ayıklama çekimi (ışığın gördüğü normal emissive olarak) bunu ayırmadı: mesh çekiminde taçtan görünen odun koyu leke olarak ölçüye karışıyordu. Tasarım bu açık noktayla kullanıcıya sunuldu.

### 2026-12-08 — SmartImposter fikirleri ve teşhisin devamı

SmartImposter'dan (MIT, Vulkan RT + DLSS) alınabilecek iki fikir önce ucuz yoldan sınandı: kaplamaya göre ağırlıklı mip'ler ve normal yayılması (texel başına `|ortalama n|`). İkisi de bu kusuru açıklamıyor; uygulanmadı.

- *Kaplamaya ağırlıklı mip'ler (Node, ham bake):* kutu ortalamasından farkı çizilen texel'lerde albedo parlaklığında 1–2,8 / 255, `n.y`'de 0,024, taç ışığında 1–1,5 / 255.
- *Normal yayılması (Node, 512 px bake, kaba texel'de yaprak başına ışığın ortalaması ile ortalama normalin ışığı):* ortalama normal orta ölçek kontrastını kaybetmiyor, eşit ya da fazla veriyor (Oak 27 / 31, Birch 27 / 35). Ortalama `|n|` 0,88–0,98; kısaltılmış normal kontrastı artırmıyor.
- *GTAO, TRAA:* `FORGE_IMPOSTOR_PROFILE=medium` (GTAO yok) ve `low` (TRAA yok) koşularında mesh / impostor oranı `high`'daki gibi.
- *Mip bias −2 (geçici uniform, ışıklı çekim):* impostor'un orta ölçek değeri Oak az0 2×'te 14,2 → 19,6, up15'te 12,3 → 16,2; Birch az0'da 23,3 → 26,1. Bulunan en güçlü kol bu, ama mip 0'da da süper örneklenmiş referansın (Oak 30,7) altında kalıyor. Hareket halinde titreme ve bant genişliği ölçülmedi.
- *Işıksız normal çıktısı (geçici, dünya normali × 0,5 + 0,5):* impostor'un orta ölçek değeri süper referansın %30–45'i; bias −2 ile %45–55'i.
- *Atlas verisi:* paketteki KTX2 atlas (Oak_1, 2048 × 1024) Node'da aynı maskeli metrikle, 0,3 kesim ve gökyüzü arka planıyla x1 27,9 / x2 25,5. Dokusuz Node bake'i 32,2 / 28,5. 512 px bake'ten indirgenmiş "mesh" simülasyonu delikli gökyüzü önünde 22,9 / 21,9. Yani atlas karesi Node'da referans kadar desen taşıyor.
- *Delikler:* taçtaki gökyüzü boşluklarının kenar pikselleri mesh'in metriğini belirgin artırıyor (Node: delikli 22,9, deliksiz arka plan 13,6). Impostor'da 0,3 kesim bunları dolduruyor (tarayıcıda yalnız kaplama: LOD 0 70, impostor 19).

**Açık.** Node'a göre atlas karesi referansla aynı desen gücünde; tarayıcıda ise mip 0'da bile yarısı görünüyor. Arada ton eşlemenin eğimi (Node ölçümü ton eşlemesiz) ve gerçek mesh'in dokulu yaprak boşlukları (Node mesh simülasyonu dokusuz) var. Bu ikisi ayrılmadan kalan farkın yeri kesinleşmiyor. Ölçümdeki `FORGE_IMPOSTOR_PROFILE` kaldı; geçici hata ayıklama uniform'ları geri alındı.

### 2026-12-08 — Yaprak mip bias'ı (`37097a2`)

Kullanıcı kararı: bulunan en güçlü kol (mip bias) parametre olarak açıldı. Ağaç tarifinin impostor'unda **Mip Bias** (−2…1, varsayılan −1) var; üretici foliage türü / aile slotuna yazıyor, çalışma anı yaprak katmanının iki okumasında atlas başına uniform (yeni program yok). `__forgeDev.impostorMipBias` bütün impostor'lara A/B için ofset ekliyor. Starter slotları −1 taşıyor; atlaslar ve generator sürümü (7) değişmedi.

Ölçüm (`measure:impostor`, `high`, adaylar `pg3b-mipbias0` / `pg3b-mipbias-1`), impostor orta ölçek x1 / x2, bias 0 → −1:

| | T | 2T |
|---|---|---|
| Oak | 19,8 / 17,1 → 23,9 / 19,1 | 17,0 / 12,8 → 25,3 / 18,2 |
| Conifer | 23,0 / 15,1 → 25,0 / 16,6 | 17,6 / 12,9 → 27,7 / 18,3 |
| Birch | değişmiyor (T'de mip 0) | 18,0 / 16,7 → 35,2 / 25,8 |
| Maple | değişmiyor | 19,7 / 18,5 → 35,9 / 24,0 |
| Broadleaf, Poplar, Pine | değişmiyor | +%40–60 |

- Siluet IoU ±0,01; 2T'de kaplama oranı LOD 0'a biraz yaklaşıyor. Kış değişmiyor.
- *Titreme* (`FORGE_IMPOSTOR_SHIMMER`: kamera kare başına 0,37 px yana kayarken ikinci zaman farkı, TRAA açık): T'de Oak 3,5 → 4,8, 2T'de Oak 2,5 → 7,0, Birch 3,9 → 13,9, Pine 4,1 → 11,4; LOD 0 aynı yerlerde 11–44. 0,5T'de doku büyütüldüğü için değişmiyor.
- *Maliyet* (`-g cost`, `FORGE_IMPOSTOR_MIP_BIASES=-1,-2`, iki koşu): bias −1'in farkı gürültü içinde (ortalama +0,02 ms).
- `impostors.smoke` WebGPU ve WebGL2'de geçti. Görsel kabul kullanıcıda.

### 2026-12-08 — Uzaktan orman: impostor / LOD 0 karşılaştırması

`measure:impostor:world` ile `FORGE_IMPOSTOR_WORLD_TEST=forest` (2 km World Builder dünyası, güneybatı ormanı, 35° aşağı, 150 / 300 / 600 m; adaylar `pg3b-forest-far-world`). Her pozda beş çekim: doğal, bias +1 ofsetli doğal, hepsi impostor, hepsi LOD 0 ve 4× süper örneklenmiş LOD 0.

- **300 m:** Doğal çekim (impostor) süper örneklenmiş mesh'ten yumuşak değil, daha keskin ve hafif kumlu. Mesh referansı da yuvarlak, yumuşak taçlar gösteriyor. LOD 0'ın fazladan "ayrıntısı" alias pırıltısı.
- **600 m:** Zorlanmış LOD 0 impostor'la piksel piksel aynı. O uzaklıktaki ağaçlar foliage batch'inden değil, uzak katmandan çiziliyor; uzak katman da aynı impostor atlasını kullanıyor. 4× referans da aynı görünüyor.
- **Sonuç:** Uzaktaki topak görüntü impostor'un kaybı değil, o piksel boyutunda mesh'in de görünüşü. PG3b.5 (derinlik) bunu değiştirmez. Uzak ormanın okunurluğu ışık / gölge / ton tarafında (taçlar arası gölge, gölge mesafesi, renk çeşitliliği).

### 2026-12-08 — PG3b.1–4 kalan kutular: model kırpma, KTX2, uzak mip, rüzgâr (`67b71bb`)

**İçe aktarılan modelin impostor'u kırpılıyor (`67b71bb`).** Kırpma değerleri `IMPOSTOR_CROP`'ta (pad 2, gutter 6 texel); ağaç bake'i ve model bake'i aynısını kullanıyor. Worker atlasın `crops`'unu döndürüyor, çizim kare tablosunu ondan kuruyor. Önbellek anahtarı bake seçeneklerini içerdiği için eski tam kart kayıtları kendiliğinden yeniden bake ediliyor. `impostors.smoke` WebGPU ve WebGL2'de geçti.

**KTX2'nin eşik ve kaplamaya etkisi ihmal edilebilir.** Node'da ham atlas ile UASTC + Zstd'den çözülmüş atlas karşılaştırıldı (Oak, Birch, Conifer; mip 0):

| | Odun | Yaprak |
|---|---|---|
| Alfa RMS | 5,3–6,7 / 255 | 4,6–9,8 / 255 |
| 0,3 kesiminde kaplama farkı | +%0,45–0,67 | −%0,03…+%0,13 |
| Kesimi geçen texel | %0,02–1,7 | %0,5–3,0 |
| Dökülme eşiği RMS (Normal.A) | — | 8,8–9,7 / 255 |

Dökülme oranı 0,25 / 0,5 / 0,75'te tutulan yaprak payı en çok 1 puan oynuyor; taraf değiştiren texel %3,4–4,9 / %0,9–1,4 / %0,3–0,8, hepsi eşiğin hemen yanındakiler. Taç ışığı (Normal.B) RMS 6–13 / 255, görsel ölçekte fark yok. Yeni sürüm gerekmedi.

**Uzak mip'ler (`measure:impostor`, `FORGE_IMPOSTOR_CASES=T-az0,far-2T,far-4T,far-2T-winter,far-4T-winter`, adaylar `pg3b-far-mips`).**

- Yazın impostor LOD 2'yle 2T'de IoU 0,83–0,93, 4T'de 0,76–0,97. Kaplama oranı 2T'de 1,03–1,29, 4T'de 1,10–1,65 (en çok Conifer).
- 4T'de zorlanmış LOD 0 referans olamıyor: alt piksel yaprak kartları dağınık noktalara dönüyor (Oak 1 km'de seyrek benekler). Oradaki 3–6× "kaplama" LOD 0'ın kaybı, impostor'un şişmesi değil.
- Kışın ince dallar uzak mip'lerde büyük ölçüde kayboluyor. 2T'de LOD 0 dal benekleri gösteriyor, impostor gövde ve birkaç dal öbeği; 4T'de gövde ~1 px kalın ve biraz uzun. Açık ya da koyu halo yok.
- Kalan seçenek: bake'te mip başına alfayı, kesimdeki kaplama mip 0'dakine eşit kalacak biçimde ölçeklemek. Ölçülmedi, görsel karar kullanıcıda.

**Rüzgâr (`FORGE_IMPOSTOR_WIND=0.3`, yön 45°, hamle 0,3, varsayılanlar).** Her durumda LOD 0 ve impostor 3 sn boyunca 12 kez çekildi (15 kare arayla). Ölçüt piksel siluetinin IoU'su; zemindeki gölge de siluete dahil.

| T'de | LOD 0 kendine | Impostor kendine | LOD 0 / impostor, rüzgârsız → rüzgârlı |
|---|---|---|---|
| Oak | 0,96 | 1 | 0,890 → 0,885 |
| Broadleaf | 0,91 | 1 | 0,868 → 0,861 |
| Poplar | 0,91 | 1 | 0,916 → 0,900 |
| Conifer | 0,90 | 1 | 0,769 → 0,769 |
| Maple | 0,86 | 1 | 0,732 → 0,733 |
| Pine | 0,81 | 1 | 0,503 → 0,494 |
| Birch | 0,79 | 1 | 0,742 → 0,732 |

- Impostor sallanmıyor (tasarım: `plantDrawing.ts`, "no sway").
- LOD 0'ın hareketi çoğunlukla yaprak titreşimi. Geçişteki LOD 0 / impostor farkını en çok 0,016 IoU büyütüyor; fark durağan siluette.
- Piksel IoU'su 4 px blok IoU'sundan çok daha sert: Pine'ın iğneleri piksel düzeyinde seyrek, 0,5 düşük çıkıyor.
- Uzakta (2T / 4T) aynı tablo; LOD 0'ın kendine IoU'su piksel seyrekliği yüzünden düşüyor, impostor 1.
- Sonuç: rüzgârla çalkalanan impostor gerekmiyor. Geçişin ölçüsü durağan siluet.

**PG3b.5 kararı:** başlatılmadı, ertelendi. Gerekçe ve yeniden açılma koşulu PG3b.5 bölümünde.

### 2026-12-08 — Birch tonu: taç doluluğu, yaprak kesimi

Kusur 4'ün (ton kayması) Birch / Conifer / Poplar'daki koyu tarafı ışıktan değil, kaplamadan geliyor. `FORGE_IMPOSTOR_TERMS=1` ile T'de gölgelendirme iki tarafta eşitlendiğinde (düz yeşil, yukarı normal, taç gölgesi / güneş kapalı) impostor / LOD 0 luma farkı aynı kalıyor: Birch −16,8, Conifer −13, Poplar −14, Oak +8. Mesh'in seyrek tacından alt piksel ölçeğinde gökyüzü görünüyor; impostor harmanlanmış kaplaması kesimi geçen her texel'i opak çiziyor.

Yaprak kesimi çarpanıyla (`FORGE_IMPOSTOR_COVERAGE=1,<k>`), T'de impostor / LOD 2 luma farkı:

| | 0,3 | 0,45 | 0,6 |
|---|---|---|---|
| Birch | −16 | −12 | −7 |
| Poplar | −12 | −9 | −7 |
| Conifer | −18 | −15 | −11 |
| Oak | +2 | +2 | +3 |

0,6'da Birch'in taç doluluğu LOD 0'ınkine eşit (0,735), orta ölçek ayrıntısı 40 → 58; siluet IoU'su LOD 0'a göre 0,967 → 0,929. Conifer'ın kalanı kenar piksellerinin gökyüzüyle karışması; sert kesim bunu üretmez (hash'li alfa gerekir, titreme riski; yapılmadı).

Kullanıcı kararı: starter tariflerinde **Birch Leaf Cutoff 0,6, Poplar 0,5** standart; Conifer ve diğerleri 0,3. Atlaslar ve generator sürümü değişmedi, yalnız tarif ve slot değerleri. Adaylar `pg3b-tone`, `pg3b-tone-leaf1.5`, `pg3b-tone-leaf2`.

### 2026-12-09 — PG3b.6 öncesi kapsam

Kullanıcı kararı: PG3b.6 kapanışı yeni bir oturumda başlar. Kapanışa bilinen sınır olarak girenler:

- Kış ince dallarını koruyan alfa mip'leri ertelendi (PG3b.4 kutusu).
- Tepeden bakış dikişi (kusur 3) yalnız havadan görünümde; düzeltmesi tepe karelerinin yaprak normali bake'inde.
- Conifer'ın kalan koyu tonu kenar piksellerinin karışması; hash'li alfa gerektirir, yapılmadı.
- PG3b.5 derinlik ertelendi.

### 2026-12-09 — PG3b.6 kapanış: önce / sonra, kapılar, kullanıcı kabulü

**Koşullar.** Commit `0b808302` (temiz ağaç), three `0.187.0`, RTX 3060, gerçek WebGPU, 1920 × 1080, DPR 1, `high`, başlıklı; baseline `aa8a010` (PG3b.0, yukarıda) ile aynı komutlar. Bütün GPU koşuları sırayla. Kayıtlar `Games/ForgeReference/render-refs/runs/2026-12-09T08-2*…08-45*`, çekimler `render-refs/candidates/pg3b6-close/` (LOD 0 / LOD 2 / impostor / tam kartlı impostor, 126 durum).

**Maliyet (`measure:impostor`).** Derekavak P2 (1.640 örnek): bütün foliage farkları gürültü bandında (±0,4 ms). World Builder 2 km: dünya baseline'dan farklı (örnek 72.800 → 51.624, doğal draw 182 → 219; PG6 yoğunluk düşüşü ve jeoloji tabanlı dünya üreticisi), bu yüzden mutlak maliyetler baseline'la karşılaştırılmaz; üç koşunun medyanı, gizliye göre GPU farkı, aynı koşu içi:

| Poz | Gölge | Doğal | Hepsi LOD 2 | Hepsi impostor | Impostor, tam kart |
|---|---|---:|---:|---:|---:|
| Alçak, orman üstü | açık | +6,43 | +4,46 | +4,15 | +4,38 |
| Alçak, orman üstü | kapalı | +4,51 | +3,72 | +3,69 | +3,97 |
| Kuşbakışı (700 m) | açık | +2,88 | +2,95 | +2,73 | +3,57 |
| Kuşbakışı (700 m) | kapalı | +2,87 | +2,86 | +2,85 | +3,59 |

Sıkı kart kuşbakışında tam karttan ~0,7–0,8 ms (%21–24) ucuz, alçak pozda 0,2–0,3 ms; impostor her pozda LOD 2'den pahalı değil (PG3b.0'da kuşbakışında 0,1 ms pahalıydı). Kırpmanın GPU maliyeti yok (PG3b.4).

**Takılma (P0 kapısı).** `measure:lod-hitch` (L03, 420 → 3 m, bir soğuk + iki sıcak rota, üç ağaç / kaya): `high` ve `low`'da senkron pipeline, senkron compute, async pipeline ve modül 0, 50 ms'yi aşan kare 0. En kötü kare: `high` soğuk 14,9–16,9, sıcak 9,7–33,5; `low` soğuk 7,3–8,9, sıcak ≤ 31,8 ms (P0 kapanışı 9,0–51,3). Soğuk rotadan impostor katmanı da geçer (420 m'den 3 m'ye), yani ana ve gölge programları ısınmada. Üretimde tek impostor kipi var (sıkı kart ve kırpma atlas başına veri); yeni program yok, `impostorTightCard` yalnız uniform. `measure:world-builder` (2 km, 45 sn uçuş): medyan 17,7, p99 19,1 ms; >50 ms tek kare (54,1 ms; P0 kapanışı 2–3 kare, 50–83 ms): tek parça model ayrıştırması (`setTimeout done chunk` 30,8 ms + kare 21,1 ms, 8,4 MiB yükleme, senkron pipeline / modül 0), impostor'la ilgisiz, P0'ın açık riski. Uçuşta tek senkron `createRenderPipeline` çağrısı, 0,1 ms (PG3b.0'da iki). Açılış ve Play'deki tekil uzun kareler değişmedi (kapsam dışı).

**Diğer ölçümler.** `measure:forest`: G6 gönderim 1,19 / ana iş parçacığı 1,82 ms, GPU 2,65 ms (baseline 2,75), yürüyüş GPU 3,05 (3,63); GPU belleği 470,7 MiB (aynı); mevsim geçişlerinde pipeline +0, modül +0; beş hücre döngüsünde GPU nesne / bayt her döngüde aynı yere dönüyor (sızıntı yok, dispose). `measure:foliage` gönderim 0,99 ms (1,09), yürüyüş GPU 2,73 (3,15); `measure:gpu-driven` foliage-direct GPU 3,06 (3,32). `measure:streaming` bu çalışmanın dışında (başka oturum, §12 PG3b.0 kaydı).

**Görsel denetim (105 ortak durum, LOD 2'ye göre).** Siluet IoU'su değişmedi (yaz 0,81–0,88 → 0,81–0,88); kışta yükseldi (Oak 0,52 → 0,61, Maple 0,39 → 0,43), kış kaplaması 2,4–4,2× → 1,7–2,9×. Birch IoU'su 0,87 → 0,85 (Leaf Cutoff 0,6'nın bedeli), IoU'su 0,03'ten fazla düşen iki durum (Birch T-az45 0,87 → 0,83, far-2T 0,92 → 0,87). Sıkı / tam kart farkı ≤ %2.

**Ton (LOD 2'ye göre luma, yaz ortalaması, impostor − LOD 2): bugünkü başlangıçta olmayan bir davranış.** Ambient örtmesi (`bb97b7b`) Oak'ı (+7,5 → −1,2) ve Birch'i (−14,7 → −7,2, Leaf Cutoff 0,6 ile) düzeltti, ama impostor'u LOD 2'ye göre koyulaştırdı: Broadleaf +2,2 → −5,2, Pine 0 → −6,9, Conifer −10,3 → −13,8, Poplar −5,5 → −8,1, Maple +3,8 → −3,5 (T-az0: Conifer −17,8, Poplar −9,8, Birch −7,1, Pine −4,6). Plan hedefi ≤ ~3: yalnız Oak ve Maple tutuyor. Kullanıcı kararı: bilinen sınır, sonraya (ağaç tarifine impostor ambient şiddeti parametresi; Conifer'ın kalanı hash'li alfa gerektirir).

**Yollar (`smoke:render` 68 / 69, `smoke:editor:webgpu` 127 / 127, kapı yeşil).** Tekil plant (`plants.smoke`, `lodHitch`), boyanmış foliage (`impostors.smoke` painted cell ve eksik atlas), uzak billboard (`foliageFar`, GLB ve family), içe aktarılan GLB (kırpılıyor, `67b71bb`), WebGL2 (impostors, foliageFar, plants, gpuCulling). `smoke:render`'da düşen tek test `precipitationCover`: kulübe kalkınca yağış 0,046 (eşik 0,051), tek başına iki kez 0,085 / 0,138 ile geçti; yağış koduna dokunulmadı, yük altında ölçüm dalgalanması. Rüzgâr ve uzak gölge baseline'da yok: impostor sallanmıyor (tasarım), far billboard `castShadow=false`; yeni özellik eklenmedi, "geçti" diye sunulmuyor.

**Bellek, önbellek, KTX2.** Atlas 2 × 2048 × 1024 (prototip başına ~5,33 MiB, BC7 sınıfı, plan §5.1), değişmedi; starter ağaç atlasları 68 KTX2, diskte 54,6 MiB. Eski önbellek kaydı (kırpmasız) anahtar farkıyla yeniden bake edilir (`impostorCache.test.ts`); kare tablosu olmayan slot tam kartla çizilir (`plantFamilies.test.ts`, `cardDiff` ≤ %2); eksik atlasta son mesh LOD'u kalır (`impostors.smoke`); starter slotlarının tablosu ve kesimleri yeniden üretimde kaymaz (`tools/procgen/starterImpostorSlots.test.ts`). KTX2 (UASTC + Zstd) etkisi Node'da ham bake ile çözülmüş atlas karşılaştırılarak yeniden ölçüldü, bu kez yeni standart kesimlerle (betik kaydedilmedi):

| | Odun alfa RMS / kesimi geçen | Yaprak alfa RMS / kesimi geçen | Dökülme eşiği 0,25 / 0,5 / 0,75'te taraf değiştiren |
|---|---|---|---|
| Oak (0,3) | 1,8 / +%0,09 | 3,1 / +%0,59 | %3,4 / 0,9 / 0,3 |
| Conifer (0,3) | 2,4 / +%0,02 | 3,3 / +%0,54 | %3,7 / 1,3 / 0,6 |
| Birch (yaprak 0,6) | 2,3 / +%1,75 | 5,7 / **+%3,21** | %4,9 / 1,2 / 0,5 |
| Poplar (yaprak 0,5) | 2,2 / +%0,03 | 4,1 / **−%3,46** | %4,1 / 1,2 / 0,4 |

Eski 0,3 kesimlerde etki ihmal edilebilir; Birch 0,6 ve Poplar 0,5'te alfa eğimi kesimin yanında dik olduğundan kaplama ±%3'e çıkıyor (taç doluluğu farkı, Birch'in luma açığının yanında küçük). Yeni sürüm gerekmedi.

**Bilinen sınırlar (kullanıcı kararı: hepsi sonraya).**

1. Ton: Conifer −13,8, Poplar −8,1, Birch −7,2, Pine −6,9, Broadleaf −5,2 (yukarıda).
2. Tepeden bakış dikişi (kusur 3, yalnız havadan görünüm): tepe karelerinin yaprak normali bake'i gerekir, atlaslar yenilenir (ağaç generator 8).
3. Kış ince dallarının uzak mip'lerde kaybolması (kaplama koruyan alfa mip'leri ertelendi).
4. PG3b.5 derinlik ertelendi (yukarıda); yeniden açılma koşulu geçerli.
5. İmpostor rüzgârla sallanmıyor (tasarım); LOD 0 ↔ impostor geçiş farkını rüzgâr en çok 0,016 IoU büyütüyor.
6. Tek parça model ayrıştırmasının ~54 ms karesi (P0 açık riski, impostor değil).

**Düzeltme (2026-12-09, ALWR-0).** Adımlı ölçümlerde karelerin bir kısmı sahneyi çizmiyordu; bu belgedeki GPU, gönderim ve ana iş parçacığı ortalamaları (PG3b.0 baseline dahil) geçersizdir. Doğru temel [ALWR §0.1](FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md#01-alwr-0-kapanışı-temel-ölçüm-2026-12-09)'dedir. Sonuç değişmez: sıkı kart tam karttan kuşbakışında ~0,45 ms, alçak pozda ~0,4 ms ucuz; görsel denetim, bellek ve takılma sonuçları geçerli.

**Sonuç: PG3b kapandı (kullanıcı görsel kabulü 2026-12-09).** Kabul edilen varyant: sıkı dikdörtgen kart + kırpılmış atlas (8 × 8, 128 px, 2 katman), odun kesimi 0,3, yaprak kesimi 0,3 (Birch 0,6, Poplar 0,5), mip bias −1, ağaç generator 7. ALWR-1/2 (voxel) bu impostor'a karşı kıyaslanır.

