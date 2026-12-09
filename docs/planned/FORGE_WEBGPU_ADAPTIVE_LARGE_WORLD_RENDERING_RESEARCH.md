# Forge-WebGPU — Adaptive Large World Rendering (ALWR)

## Chlorophyll Engine teknik araştırması ve uygulanabilirlik raporu

| Belge bilgisi | Değer |
|---|---|
| Tarih | 2026-12-05 |
| Sürüm | v0.1 — araştırma ve planlama önerisi |
| Proje | Forge-WebGPU |
| İncelenen depo | [emrtrn/Forge-WebGPU](https://github.com/emrtrn/Forge-WebGPU) |
| İncelenen commit | `01772147297b5592aa1f3d569a4fefc186ea721a` (`main`, önceki araştırmanın anlık görüntüsü) |
| Önerilen çalışma adı | ALWR — Adaptive Large World Rendering |
| Önerilen konum | `docs/planned/FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md` |
| Durum | Araştırma; kullanıcı onayı ve teknik doğrulama bekleyen öneriler. Uygulama yetkisi vermez. |

> **Belgenin amacı:** World Builder ile üretilen büyük, yoğun ve zengin açık dünyaların tarayıcıda ölçeklenebilir biçimde görüntülenmesi için Chlorophyll Engine yaklaşımını incelemek; Forge-WebGPU'nun mevcut mimarisine uygulanabilecek teknolojileri, riskleri, prototipleri ve ölçüm koşullarını belirlemek.
>
> **Ana karar önerisi:** Mevcut Three.js/WebGPU render motoru, Procedural Vegetation, World Partition ve WES korunur. Voxel tabanlı uzak bitki temsili, orman HLOD, kompakt instance verisi ve hibrit aydınlatma kontrollü deneylerle değerlendirilir. Başarılı deneyler mevcut altyapıya eklenir; başarısız olanlar üretime alınmaz.

---

## 0. Güncel durum ve PG3b ile ilişki (2026-12-08)

Belge `0177214` anlık görüntüsüne ve PV planı v0.26'ya göre yazıldı. Sonrasında:

- **P0 ilk kullanım LOD takılması kapandı** (kullanıcı kabulü 2026-12-08, [P0 belgesi](FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md)). Tür başına sayılar uniform'a taşındı, bütün LOD'lar ve gölge geçişi ısınma kuyruğunda, yeni `measure:lod-hitch` ölçümü eklendi. ALWR'nin getireceği her yeni temsil (voxel, orman proxy'si) aynı kurallara tabidir: prototip başına veri uniform / storage, sınırlı program varyantı, ilk görüşte senkron derleme yok.
- **PG3b ayrıntılı planı eklendi** ([PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md](PG3B_ADVANCED_OCTAHEDRAL_IMPOSTOR_PLAN.md)) ve P0 sağlandığı için başlayabilir. PV planı v0.28.
- **PG3b kapandı (2026-12-09, kullanıcı görsel kabulü; PV planı v0.29, PG3b planı §12).** Kabul edilen impostor: sıkı dikdörtgen kart + kırpılmış atlas (8 × 8, 128 px, 2 katman, prototip başına ~5,33 MiB), odun kesimi 0,3, yaprak kesimi 0,3 (Birch 0,6, Poplar 0,5), mip bias −1, ağaç generator 7, PG3b.5 derinlik ertelendi. Referans ölçümler §0.1'dedir (kapanıştaki GPU ve gönderim ortalamaları ölçüm hatası yüzünden geçersiz); orman belleği 470,7 MiB. Bilinen sınırlar: impostor LOD 2'den koyu (Conifer −13,8, Poplar −8,1 luma), tepeden bakış dikişi, kış ince dalları uzak mip'te.

Bu belgenin önerileri buna göre şöyle bağlanır (aşağıdaki bölümlerle çelişirse bu bölüm geçerlidir):

1. **Sıra:** PG3b.0 + ALWR-0 ortak baseline → PG3b.1–4 → (koşullu PG3b.5 depth) → ALWR-1/2 voxel deneyi → ALWR-3 → ALWR-4. **Güncel (2026-12-09): PG3b.0–4 ve PG3b.6 kapandı, PG3b.5 ertelendi, ALWR-0 kapandı. §0.1'deki sıra bitti; ALWR-1/2 voxel deneyi ertelendi (kullanıcı kararı). Yeniden açılırsa kapanmış impostor'a karşı kıyaslanır.** ALWR-6 (meshlet) ve ALWR-7 (GI) PG3b'ye bağlı olmayan ayrı hatlardır.
2. **Voxel kıyası PG3b sonrası impostor'la yapılır.** Bugünkü impostor kartın %14–20'sini kaplıyor ve harman hayaleti taşıyor; ona karşı kıyas voxeli olduğundan iyi gösterir. PG3b'nin sıkı kartı (fragment ≈ %65–80 az), kırpılmış atlası (≈ 2× etkin çözünürlük) ve gerekirse depth reprojection'ı, §4.1'deki "derinlik / paralaks eksikliği" gerekçesinin bir kısmını karşılar. ALWR-2'nin devam / dur kapısı PG3b'nin kabul edilen B varyantına göredir.
3. **Tek baseline.** ALWR-0 ile PG3b.0 / PG3b.1 aynı ölçümleri ister; tek kayıt alınır (§11.1). Komut listesine `measure:lod-hitch` eklendi.
4. **Ortak bellek bütçesi.** PV planı §8 impostor bütçesi PG3b kapanışında sabitlenir; voxel prototipi kalan payla sınırlanır. P0 ölçümünde orman sahnesi 470,7 MiB.
5. **Uzak foliage gölgesi tek karar.** `farBillboards` `castShadow=false`; PG3b §8 ve ALWR-3 / ALWR-4 aynı soruyu taşıyor. Karar bir kez, ALWR-3 başında, gölge bütçesiyle verilir.

## 0.1 ALWR-0 kapanışı: temel ölçüm (2026-12-09)

**Sonuç.** Ölçüm düzeneğindeki hata düzeltildi, temel yeniden alındı. World Builder ormanında darboğaz uzak ağacın çizimi değil, batch başına yapılan iş. Bu yüzden sıradaki iş voxel (ALWR-1/2) değil, batch başına maliyeti düşürmek: boş görünümlerin cull gönderimi atlandı (`9923dd32`), aynı bitki ailesinin prototipleri birleşti (`dec31a10`). Alçak pozda gönderim 6,2–6,5 → 3,0–3,1 ms. Voxel (ALWR-1/2) ertelendi (aşağıda, Sıra 3).

### Ölçüm hatası

Adımlı ölçümler (`__forgeDev.step`) kareleri tarayıcının animasyon karesinden hızlı adımlıyordu. three sahne ve gölge geçişlerini kendi animasyon karesi başına bir kez çizer; aynı kare içindeki ikinci adım yalnız çıktı dörtgenini basıyordu. Derekavak P2'de dört adımdan yaklaşık biri sahneyi çiziyordu. Ayrıca okunan GPU süresi bir önceki kareninkiydi.

Düzeltme: `step` artık animasyon karesini bekliyor (`startedAt` beklemeden sonraki andır; `measure:lod-hitch` ve göl takılma ölçümü duvar süresini oradan sayar), `gpuTime` çizilen karenin kendi çözümünü bekliyor. Oyunun kendisi etkilenmiyordu.

| Derekavak P2, foliage'lı | Eski kayıtlar | Düzeltilmiş |
|---|---:|---:|
| GPU (render geçişleri), ortalama | 2,4–2,7 ms, iki kümeli (p50 0,13 / p95 5,4) | 5,5–5,7 ms, tek küme (p5 5,4 / p95 5,9) |
| Render gönderimi, ortalama | 1,0–1,2 ms | 2,9–3,6 ms |
| Ana iş parçacığı, ortalama | 1,5–1,8 ms | 3,5–4,5 ms |

**Geçersiz sayılan kayıtlar:** 2026-12-09 16:20'den (UTC) önceki adımlı koşuların GPU, gönderim ve ana iş parçacığı *ortalamaları* (`measure:forest`, `foliage`, `gpu-driven`, `impostor`, `weather`, `static-path`, `heavy-props`, `rock-material`, `sky-capture`). Kendi kare hızında koşanlar (`measure:world-builder`, `streaming`, `terrain`) etkilenmedi. Bellek ve pipeline sayıları geçerli. `measure:city` sınırsız kare hızında adımlanır, etkisi ayrıca bakılmadı.

**G6'ya etkisi.** 5c'de "gönderim 1,01 ms, G6 sağlandı" kaydı bu hatayla alınmıştı. Doğru ölçümde Derekavak P2 gönderimi 3 ms sınırının üstünde ya da hemen altında (2,9–3,6 ms); ana iş parçacığı (≤ 6 ms) tutuyor. Gönderimin 2,2–2,6 ms'si foliage gizliyken de var. P0'ın sonucu geçerli: düzeltilmiş `measure:lod-hitch`'te (`high`) senkron pipeline 0, 50 ms'yi aşan kare 0, en kötü 47,3 ms.

### Temel (RTX 3060, 1080p, DPR 1, `high`, gölge açık; `7ee542b3` + ölçüm düzeltmesi)

World Builder 2 km, 102 batch, ~52.000 örnek; iki koşu. GPU ortancası koşular arasında ≤ 0,2 ms oynar, CPU ortalaması %25'e kadar.

| Poz | Koşul | GPU render (p50) | GPU cull | Gönderim | Ana iş parçacığı | Dispatch | Draw |
|---|---|---:|---:|---:|---:|---:|---:|
| Alçak | foliage gizli | 2,2 | 0 | 0,7–0,9 | 1,4–1,8 | 0 | 4 |
| Alçak | doğal | 6,9 | 1,25 | 6,2–6,5 | 6,8–7,3 | 441 | 225 |
| Alçak | hepsi impostor | 5,7–5,8 | 1,25 | 4,6–4,9 | 5,1–5,7 | 441 | 138 |
| Kuşbakışı | foliage gizli | 1,5–1,6 | 0 | 0,6–0,8 | 1,3–1,6 | 0 | 4 |
| Kuşbakışı | doğal | 3,3–3,5 | 1,18 | 3,0–3,8 | 3,6–4,9 | 441 | 18 |

Gönderimin dağılımı (doğal, ms):

| Poz | Batch hazırlığı | Compute gönderimi | Render geçişleri |
|---|---:|---:|---:|
| Alçak | 0,5–0,7 | 1,6–1,7 | 4,1 |
| Kuşbakışı | 0,5–0,8 | 1,6–1,9 | 0,9–1,1 |

- **Kuşbakışında 18 draw için 441 dispatch gönderiliyor.** Her batch, hiçbir şey çizmediği görünümde de üç compute adımı gönderir; bedel hem CPU'da (~1,7 ms) hem GPU'da (~1,2 ms).
- **Alçak pozda asıl gönderim payı draw'lar** (225 draw, 4,1 ms). Bütün ağaçlar impostor'a zorlanınca bile gönderim 4,6 ms'nin altına inmiyor: uzak temsil değişikliği G6'yı tutturmaz.
- **Voxelin kazanabileceği üst sınır:** kuşbakışında bütün foliage'ın render payı 1,8–2,0 ms (otlar dahil). Sıkı kartın tam karta göre kazancı düzeltilmiş ölçümde kuşbakışında ~0,45 ms (%18–21), alçak pozda ~0,4 ms (%10); PG3b'nin sonucu değişmez.

Kayıtlar `Games/ForgeReference/render-refs/runs/`: `2026-12-09T16-26-01…`, `16-46-24…` (impostor-cost), `16-31-53…`, `16-51-46…` (impostor-cost-world), 16:38–16:43 arası forest / foliage / gpu-driven / lod-hitch. **`16-36-41…-impostor-cost-world` temel değildir**, aşağıdaki deneyin kaydıdır.

### Deney: boş görünümün cull gönderimini atlamak (geri alındı)

CPU tarafı bir batch'in o görünümde çizecek LOD'u olmadığını zaten biliyor (`occupiedLods`). Bu durumda dispatch'ler gönderilmeyince:

| Poz | Dispatch | Compute gönderimi (CPU) | GPU cull | Toplam gönderim |
|---|---:|---:|---:|---:|
| Kuşbakışı | 441 → 42 | 1,6–1,9 → 0,3 ms | 1,18 → 0,13 ms | 3,0–3,8 → 2,3 ms |
| Alçak | 441 → 255 | 1,6–1,7 → 1,1 ms | 1,25 → 0,79 ms | 6,2–6,5 → 6,2 ms |

Deney geri alındı, ürün hali aşağıda.

### Adım 1: boş görünümün cull gönderimi atlanıyor (`9923dd32`)

Bir görünümün ilk cull'u boşken de koşar, GPU kaynakları ilk göründüğü kareye kalmasın. `readCounts` boş görünümde 0 döndürür. Önce: iki temel koşu, sonra: aynı gün üç koşu (p50).

| Poz | Dispatch | Compute gönderimi (CPU) | GPU cull | Toplam gönderim |
|---|---:|---:|---:|---:|
| Kuşbakışı | 441 → 42 | 1,6–1,8 → 0,3 ms | 1,18 → 0,13 ms | 2,9–3,4 → 1,8 ms |
| Alçak | 441 → 255 | 1,5–1,7 → 1,1 ms | 1,25 → 0,79 ms | 5,9–6,4 → 5,5–6,7 ms |

Alçak pozda toplam kazanç koşular arası oynamanın içinde kaldı. `measure:lod-hitch` değişiklikli ve değişikliksiz beşer dönüşümlü koşuda 50 ms'yi aşan kare 5 / 5, senkron pipeline 0 / 0; `smoke:render` 69/69.

### Adım 2: batch'ler neden ayrı (inceleme)

- 102 batch'in aynı modelden tekrarı yok: 83 bitki türü ve uzak görüntüleri. 13 ağaç / çalı ailesinde prototipler kabuk ve yaprak materyalini paylaşıyor; aile içinde yalnız boy ve mesafeler değişiyor. Çim ve döküntü modellerinin materyali kendi GLB'lerinde.
- CPU'da three çizilen nesne başına ~16 µs harcıyor (düğüm materyalli her nesneyi her kare baştan yeniler; render bundle bunu azaltmaz). Alçak pozda 221 nesne.
- **Yakından uzağa çizim sırası 0,8 ms GPU değerinde** (6,90 → 7,72 ms, ikişer dönüşümlü koşu). Birleştirme ana görünümde LOD'ları ayrı tutmalı; gölgede sıra önemsiz.
- Karar (kullanıcı, 2026-12-09): aynı ailenin prototipleri tek GPU grubunda birleşir. Tahmin: 221 → ~125 nesne.

### Adım 2: aile birleştirme (`dec31a10`)

Materyali, salınımı, hava tepkisi, gölgesi ve kademeli solması aynı olan bitki türleri bir GPU grubu kurar (`render/gpu/gpuDrivenGroup.ts`): tek örnek buffer'ı, görünüm başına tek cull, ortak vertex / index havuzu. Ana görünümde yüzey ve LOD başına bir mesh, gölgede yüzey başına bir mesh çizilir. Statikler, uzak billboard'lar, yüzen ve su altı türleri ile WebGL2 eski yolda kalır.

World Builder 2 km, birleştirme kapalı / açık dönüşümlü ikişer koşu (ortalama, ms):

| Poz | Gölge | Gönderim | Ana iş parçacığı | GPU render | GPU cull | Nesne | Dispatch |
|---|---|---:|---:|---:|---:|---:|---:|
| Alçak | açık | 5,6–5,8 → 3,0–3,1 | 6,2–6,4 → 3,6–3,7 | 6,9 → 6,9–7,0 | 0,76 → 0,35 | 221 → 106 | 255 → 114 |
| Alçak | kapalı | 3,4–3,7 → 2,1–2,2 | 4,0–4,3 → 2,6–2,7 | 5,65 → 5,8 | 0,42 → 0,25 | 131 → 75 | 141 → 81 |
| Kuşbakışı | açık | 1,7 → 1,5–1,7 | 2,4 → 2,1–2,3 | 3,3–3,5 → 3,5 | 0,13 | 14 | 42 |

- Draw sayısı değişmez (225): bir nesne birden çok dolaylı çizim gönderir, three'nin nesne başına işi azalır.
- Gölge kapalıyken GPU render 0,16 ms artıyor, iki koşuda da aynı.
- Üretilmiş GLB'lerin sıkıştırılmış konumları LOD'dan LOD'a farklı ölçektedir; birleşmek için Float32'ye açılır (köşe başına 4 bayt). Derekavak ormanında GPU belleği 470,7 → 471,4 MiB.
- Kuşbakışı çekimleri piksel piksel aynı; alçak pozda fark aynı ayarın iki koşusu arasındaki rüzgâr farkı kadar. `measure:lod-hitch` iki koşuda senkron pipeline 0, 50 ms'yi aşan kare 0; `smoke:render` 69/69.
- Derekavak P2'de az tür olduğundan etkisi küçüktür: `measure:forest` gönderimi 2,8–3,3 ms, G6 sınırında (3 ms).

Kayıtlar: kapalı `2026-12-09T19-45-20…`, `19-49-44…`; açık `19-46-47…`, `19-48-11…` (impostor-cost-world), `19-56-46…-forest`. `19-32-54…` ilk turun (106 yerine 208 nesne) kaydıdır.

### Sıra (kullanıcı onayı 2026-12-09)

1. ~~Boş görünüm gönderimini atla.~~ Tamam (`9923dd32`).
2. ~~Aile birleştirme.~~ Tamam (`dec31a10`).
3. ~~Yeniden ölç.~~ Tamam (yukarıdaki tablo). **Karar: ALWR-1/2 (voxel) ertelendi** (kullanıcı, 2026-12-09). Voxelin yeri olan kuşbakışında karenin tamamı 3,5 ms GPU ve 2,3 ms CPU, bütün foliage'ın payı en çok 2 ms. Alçak pozda uzak ağaçların GPU payı ayrıca ölçülmedi.

**ALWR-2 devam / dur kapısı (öneri; ALWR-1/2 yeniden açılırsa).** Aynı koşuda, kuşbakışı ve alçak pozda, kabul edilen impostor'a karşı: GPU (render + cull) ortancasında 0,3 ms'nin altındaki fark eşit sayılır. Devam için ya kuşbakışında ≥ 0,5 ms kazanç, ya da eşit maliyette kullanıcının kabul ettiği görsel kazanç gerekir. Gönderim artışı ≤ 0,3 ms, prototip başına bellek ≤ 5,33 MiB, P0 takılma kapısı korunur.

## 1. Yönetici özeti

Chlorophyll Engine, bağımsız geliştirici Toni Macaroni'nin deneysel açık dünya render motorudur. Temel ilke, dünyadaki bütün varlıkları aynı anda aynı detay ve aynı yöntemle çizmek yerine görünürlük, ekrandaki büyüklük, görsel hata ve kaynak bütçelerine göre farklı temsil biçimleri kullanmaktır.

Forge-WebGPU bakımından çalışma özellikle önemlidir. Procedural Vegetation, meadow ground cover, göl/nehir/okyanus ekosistemleri, jeolojik arazi, yollar, yapılar ve Advanced WES çalışmaları dünyayı içerik bakımından zenginleştirirken, render sistemi de bu artan çeşitlilik ve yoğunluğu yönetebilmelidir.

| Araştırma alanı | Proje açısından potansiyel | Ön değerlendirme |
|---|---|---|
| Voxel-based vegetation | Çok yüksek | İlk görsel ve performans prototipi |
| Clustered LOD / meshlet | Yüksek | Önceki kararları koruyarak yeniden ölçüm |
| Dynamic world streaming | Çok yüksek | Mevcut sistemi genişletme |
| GPU-driven rendering | Çok yüksek | Mevcut altyapıdan yararlanma |
| Forest HLOD / canopy proxy | Çok yüksek | Büyük dünya ölçeğinde ayrı deney |
| Voxel global illumination | Yüksek | Bağımsız, yüksek riskli Ar-Ge |

Bu çalışmanın gerekçesi yalnızca FPS artırmak değildir. Mevcut performans bütçesi içerisinde daha yoğun ve daha doğal bitki örtüsü, daha uzun görüş mesafesi, tutarlı LOD geçişleri ve doğal aydınlatma elde etmek de başarı sayılır.

## 2. Chlorophyll Engine araştırması

### 2.1 Kaynaklar ve kanıt düzeyi

Ana kaynak, kullanıcının paylaştığı [The Next Generation Of Open Worlds You Have To See!!](https://www.youtube.com/watch?v=jUcoVWxfw4s) videosu ve zaman kodlu açıklamasıdır. Geliştiricinin gösterimleri ve bağımsız haberler de değerlendirilmiştir ([K1–K4](#18-kaynaklar)). Videonun tam transkripti ve motorun tüm shader/veri yapısı implementasyonları incelenemediği için aşağıdaki ayrım korunmalıdır:

- **Bildirilen teknik:** kamuya açık gösterim veya haberlerde belirtilen yaklaşım.
- **Genel teknik açıklama:** literatürdeki yöntemlerin nasıl çalışabileceğine ilişkin bilgi; Chlorophyll'in birebir implementasyonu değildir.
- **Forge önerisi:** bu belge kapsamında tasarlanan, henüz ölçülmemiş alternatif.

### 2.2 Performans iddiaları

| Gösterim | Bildirilen değer | Yorum |
|---|---|---|
| İlk orman gösterimi | Yaklaşık 1 milyon instance | Instance sayısı her zaman ağaç sayısı anlamına gelmez. |
| İlk orman gösterimi | RTX 3080, 1440p, ortalama yaklaşık 130 FPS | Bağımsız kaynaklarda bildirilen demo sonucu. |
| İlk orman gösterimi | Havadan yaklaşık 200 FPS; yoğun ormanda yaklaşık 80 FPS | Kamera ve içerik bağımlılığına işaret eder. |
| Genişletilmiş gösterim | 15 km² / 10 milyon ağaç | Geliştiricinin bildirdiği dünya ölçeği. |

**Önemli:** 10 milyon ağacın aynı anda görünür, bellekte yerleşik ve 130 FPS ile çizildiği doğrulanmamıştır. 130 FPS değeri önceki gösterime aittir. Bu iki değer birleştirilerek Forge için performans garantisi oluşturulamaz. Donanımsal ray tracing kullanılmaması da GI'nin maliyetsiz olduğu anlamına gelmez.

### 2.3 Bildirilen temel teknikler

| Teknik | İşlev | Video özeti zaman kodu |
|---|---|---|
| Voxel-based representation | Uzak bitkilerin hacim ve siluetini üçgenlerin tümünü çizmeden temsil etme | 06:22–06:50 |
| Clustered LOD / virtual geometry | Geometriyi daha küçük kümeler ve detay düzeyleri üzerinden yönetme | 05:55–07:15 |
| World streaming | Dünyayı tile'lara bölerek ihtiyaç duyulan veriyi akıtma | 07:50–08:05 |
| Screen-space + voxel GI | Donanımsal RT gerektirmeyen dolaylı aydınlatma yaklaşımı | 08:22–08:50 |

Zaman kodları kullanıcının sağladığı özete dayanır. Gerçek veri formatı, culling hiyerarşisi, voxel rasterizasyon yöntemi, ışık güncelleme algoritması ve streaming politikası kamuya açık bilgilerden bütünüyle çıkarılamaz.

## 3. Forge-WebGPU mevcut mimarisi

### 3.1 İnceleme kapsamı

Önceki araştırmada depo ağacı, seçili kaynak kodları, `package.json` ve ilgili plan belgeleri incelenmiştir. Bu belge o commit anındaki bulguları aktarır; uygulanacak tarihte güncel `main` tekrar kontrol edilmelidir. `package.json` bağımlılığı Three.js `0.187.0` (r187) olarak görünmektedir.

| Yetenek | Forge-WebGPU durumu | ALWR değerlendirmesi |
|---|---|---|
| GPU instancing | Mevcut | Korunur |
| GPU compute culling / indirect draw | Mevcut | Yeni temsillerle genişletilebilir |
| Terrain tile streaming | Mevcut | Korunur |
| World Partition / cell streaming | Mevcut | Yeni residency katmanlarına temel |
| Foliage ring streaming | Mevcut | Uzak temsil seçiminde kullanılabilir |
| Ayrık mesh LOD | Mevcut | Korunur; ekran hatasıyla uyumlu seçim araştırılır |
| HLOD | Mevcut, özellikle statik varlıklar/yapılar için | Orman için aynı prensip; ayrı içerik ve invalidation gereksinimi |
| Distant foliage | Impostor/billboard ve far tint | Voxel ve canopy proxy ile A/B karşılaştırması |
| Meshlet | Önceden araştırılmış, özel üretim kodu kaldırılmış | Yeni addon ancak ölçümle yeniden değerlendirilir |
| Occlusion culling | Önceden denenmiş ve iptal edilmiş | Önceki karar otomatik olarak değiştirilmez |
| Screen-space GI | SSGI mevcut plan/mimaride | Hybrid lighting araştırmasında korunur |
| Voxel vegetation ve VXGI | Yeni araştırma konusu | Üretim entegrasyonu doğrulanmamış |

### 3.2 İlgili kod yolları

| Yol | İşlev / gözlem |
|---|---|
| `src/render/gpu/gpuDrivenBatch.ts` | Görünüm başına reset, cull, indirect argument yazma compute adımları; GPU indirect draw ve CPU/WebGL2 ikizi. |
| `src/render/gpu/gpuInstances.ts` | Instance transform kayıtları, GPU buffer, kapasite ve tile yönetimi. `MATRIX_FLOATS = 16`. |
| `src/engine/world/instanceCulling.ts` | Bounding sphere/frustum ve mesafe tabanlı CPU referansı, LOD ve gölge kuralları. |
| `src/engine/world/foliageRing.ts` | Kamera merkezli foliage halkaları ve yoğunluk bantları; uzak blok boyutu 512 m. |
| `src/engine/foliage/foliageRingHost.ts` | Foliage hücre yönetimi ve üretim bağlantıları. |
| `src/engine/foliage/foliageFarHost.ts` | Uzak foliage bloklarının planlanması; global terrain haritası, worker üretimi, tile'lar geldiğinde konumsal hand-off ve far tint. |
| `src/render/foliage/farBillboards.ts` | Tip başına GPU batch, impostor atlası, mevsim/kar/ıslaklık ve tamamlayıcı dither geçişi. Mevcut uzak billboard'lar gölge düşürmez. |
| `src/engine/world/worldPartitionStreaming.ts` | World Partition streaming altyapısı. |
| `src/engine/terrain/terrainTileStreaming.ts` | Terrain tile streaming altyapısı. |
| `src/engine/world/hlod.ts` | HLOD çalışma zamanı ilişkileri. |
| `tests/smoke/forest.measure.ts` | Gerçek WebGPU orman ölçümü; yaz/kış/kar, hareket, G6 ve görsel kontroller. |

İlgili planlar (`docs/planned/`):

- `FORGE_WEBGPU_ARCHITECTURE.md`
- `FORGE_WEBGPU_REBUILD_PLAN.md`
- `PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md`
- `LAYERED_DRAW_BUDGET_PLAN.md`
- `PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md`
- `FORGE_WEBGPU_ADVANCED_WES_PLAN.md`
- `FORGEWEBGPU_VIRTUAL_TEXTURING_TERRAIN_SURFACE_RESEARCH.md`

Procedural Vegetation planının incelenen sürümünde (v0.26) PG0–PG5b kapanmış, PG3b impostor görünümü için açılmış, PG6–PG7 sonraki işler olarak belirtilmiştir. Bitki ailesi ve WES ortak sözleşmesi, offline geometri üretimi ve runtime görünüm tepkisi yeni çalışmanın dayanaklarıdır.

### 3.3 Önceki kararlar ve sınırlar

Ana yeniden inşa planında 17 Kasım 2026'da özel meshlet üretim kodunun kaldırılması ve otomatik LOD altyapısına geçilmesi; 18 Kasım 2026'da occlusion culling'in iptal edilmesi belgelenmiştir. Ağır mesh ölçümlerinde otomatik LOD büyük kazanç sağlarken ek occlusion katkısı sınırlı kalmıştır. Bu kararlar başka bir motorun gösterimi nedeniyle tersine çevrilmemelidir. Yeni prototip, eski deneylerden farklı bir kazancı kontrollü biçimde göstermelidir.

## 4. Voxel-based vegetation rendering

### 4.1 Problem tanımı

Ağaçlar ve bitkiler, birbirinden kopuk çok sayıda yaprak, dal ve alfa maskeli yüzeyden oluşur. Geleneksel üçgen sadeleştirme, uzak mesafelerde taç hacmini ve kaplama oranını kaybedebilir. Tekil yaprakların piksel altına düşmesi titreme, aliasing ve mevsimler arasında tutarsız yoğunluk yaratabilir. Billboard/impostor yöntemleri düşük maliyetlidir ancak çok açılı bakışlarda derinlik, paralaks ve hacim bakımından sınırlı kalabilir.

Amaç uzak ormanın düz yüzeyler gibi görünmesini önlerken yakın bitki görünümünü ve çalışma zamanı performansını korumaktır. Bu nedenle voxel, her mesafede kullanılacak zorunlu bir yöntem değil, mevcut temsillerin yanında yeni bir adaydır.

### 4.2 Voxelization

Bir voxel, üç boyutlu ızgaradaki hacim elemanıdır. Bitki mesh'i veya procedural iskelet/taç verisi üzerinden hangi hücrelerin dolu olduğu ve hangi görsel özellikleri taşıdığı hesaplanabilir. Veri yalnızca küp geometrisi olarak çizilmek zorunda değildir; yönlü splat, yüzey çıkarımı veya hacim ray marching gibi yöntemlerle görüntülenebilir.

| Aday alan | Anlamı |
|---|---|
| Occupancy | Hücre doluluğu |
| Coverage / density | Yaprak veya odun tarafından kaplanan hacim/alanın yaklaşık miktarı |
| Albedo | Temel renk |
| Normal / directional coverage | Yaklaşık yüzey yönü veya yöne bağlı kaplama |
| Material ID | Odun ve yaprak ayrımı |
| Opacity / transmittance | Görsel veya ışık geçirgenliği |
| Wind weight | Basitleştirilmiş rüzgâr davranışı |
| Seasonal mask | Yapraklılık ve mevsimsel varyasyon |

Alanların tamamı ilk prototipte zorunlu değildir. Veri formatı ölçümle belirlenmelidir. Özellikle kısmi dolu yaprak voxellerinde sadece binary occupancy tutmak aşırı yoğun veya kutulu görünüm üretebilir; coverage ve siluet koruma önemlidir.

### 4.3 Veri yapısı ve çizim alternatifleri

| Aday | Avantaj | Risk / maliyet |
|---|---|---|
| Dense grid, ör. 32³/64³ | En basit doğrulama ve debug | Boş hücreler de bellek tüketir |
| Sparse bricks / brick atlas | Boş bölgeleri atar, prototip paylaşımı mümkün | İndeksleme, veri paketleme ve güncelleme karmaşıklığı |
| Sparse voxel octree | Hiyerarşik LOD ve boşluk atlama | GPU traversal, düzensiz erişim ve geliştirme maliyeti |
| Instanced voxel/splat rasterization | Mevcut GPU güdümlü çizimle denenebilir | Çok fazla küçük primitif, overdraw, aliasing |
| Hacim ray marching | Hacim bilgisi ve yönlü örnekleme | Piksel başına çoklu erişim ve ışın adımı maliyeti; depth entegrasyonu |
| Voxel-derived mesh proxy | Klasik render yolu ve gölge entegrasyonu kolaylaşabilir | Hacmin bir kısmını kaybedebilir; yeniden mesh üretimi |

İlk aşamada dense grid CPU referansı ile doğruluk sağlanmalı; üretime aday çizim biçimi basit splat/brick rasterizasyonu ile ölçülmelidir. Ray marching ve octree ancak gerekli görülürse araştırılmalıdır. Üçgen azaltma, impostor ve voxel için ortak ekran alanı ve kalite şartlarında ölçüm gerekir.

### 4.4 Unreal Engine referansı

Epic Games'in Nanite Foliage belgeleri voxelization, instancing ve büyük ormanlarda uzak temsil tekniklerini açıklamaktadır. Voxel-enabled mesh'lerin sadeleştirilmesinde voxel brick kümelerinin kullanılması, kopuk foliage yüzeylerinde hacim/coverage korumanın endüstriyel bir örneğidir. Procedural Vegetation Editor çıktılarının da bu temsili kullanabilmesi Forge'un offline procedural asset zinciri açısından anlamlıdır. [K5–K7](#18-kaynaklar)

Nanite'in tüm sanallaştırılmış geometri ve rasterizasyon sistemini WebGPU'da yeniden geliştirmek bu araştırmanın hedefi değildir.

### 4.5 Önerilen bitki asset zinciri

```mermaid
flowchart TD
    A[Plant recipe: tür, seed, iskelet, taç] --> B[Offline procedural generator]
    B --> C[Mesh LOD zinciri]
    B --> D[Mevcut impostor atlası]
    B --> E[Aday voxel LOD asset]
    B --> F[Collider ve WES profili]
    C --> G[Plant family / prototype]
    D --> G
    E --> G
    F --> G
    G --> H[Adaptive representation selection]
    H --> I[GPU-driven render]
```

Voxeller her ağaç için yeniden üretilmez. Aynı prototipin mesh, impostor ve voxel temsilleri ortak asset olarak saklanır. Instance'lar konum, ölçek, dönüş ve varyasyon bilgilerini taşır. Procedural iskelet, dal ve taç bilgileri voxelization için kullanılabilir. Mevcut planın oyun build'ine procedural mesh üreticisi sokmama kuralı korunur; runtime yalnızca hazırlanmış temsilleri tüketir.

Önerilen asset sözleşmesi (nihai şema değildir): asset sürümü, kaynak family/prototype kimliği, kaynak içerik hash'i, local bounds, voxel grid boyutu/ölçeği, brick tablosu, coverage/material alanları, mevsimsel profil ve geometrik hata metadatası. Kaynak tarif veya üretici değişirse bake cache invalidation deterministik olmalıdır. Mevcut asset'lerde voxel çıktısı zorunlu tutulmaz; voxel bulunmadığında impostor/mesh fallback çalışır.

## 5. Hibrit LOD mimarisi

### 5.1 Önerilen temsil bantları

| Kavramsal seviye | Örnek mesafe | Temsil |
|---|---:|---|
| LOD 0 | 0–30 m | Yüksek detaylı procedural mesh |
| LOD 1 | 30–100 m | Optimize mesh |
| LOD 2 | 100–250 m | Düşük poligonlu mesh / cluster |
| LOD 3 | 250–700 m | Tekil ağaç voxel veya mevcut impostor |
| LOD 4 | 700–2.000 m | Orman kümesi / voxel HLOD |
| LOD 5 | 2–10 km | Canopy proxy, terrain tint, atmosfer |

Bunlar deneme mesafeleridir, ürün varsayılanı değildir. Mevcut batch yapısında `MAX_INSTANCE_LODS = 4` olduğu için bu altı seviye tek batch içine zorla eklenmemelidir. Mesh içi LOD ile farklı render temsil yolları arasındaki seçimi ayırmak gerekir.

Seçimin ekran hatasına dayanması önerilir. Yaklaşık perspektif izdüşümünde piksel hata:

`errorPx ≈ errorWorld × viewportHeight / (2 × distance × tan(verticalFov / 2))`

Düşük hata toleransı yüksek kaliteyi; yüksek tolerans daha ucuz temsil seçimini mümkün kılar. Bounds, FOV, çözünürlük, kalite profili ve kamera türü dikkate alınmalıdır. Geçişlerde hysteresis ve mevcut tamamlayıcı dither yöntemine benzer cross-fade kullanılarak popping, çift çizim ve boşluk önlenmelidir. Gölge ve yansıma görünümleri ayrı bütçeye tabi olmalıdır.

### 5.2 Bitki türlerine göre kullanım

| Bitki/varlık | Tercih edilen uzak temsil | Öncelik |
|---|---|---|
| Geniş yapraklı ağaç | Voxel canopy / impostor karşılaştırması | Çok yüksek |
| İğne yapraklı ağaç | Voxel canopy / impostor karşılaştırması | Çok yüksek |
| Büyük çalı | Voxel veya cluster proxy | Yüksek |
| Küçük çalı | Basit mesh / impostor | Orta |
| Çimen / meadow | Yoğunluk azaltma, cluster veya terrain coverage | Düşük voxel önceliği |
| Çiçek | Cluster / terrain coverage | Düşük |
| Sazlık | Cluster proxy | Orta |
| Su altı bitkisi | Mesh LOD, culling, su görünümüyle uyum | Düşük |
| Büyük kaya / jeolojik varlık | Mesh LOD/HLOD; gerekirse meshlet | Ayrı araştırma |

Her şeyi voxelleştirmek hem bellek hem hesaplama maliyetini gereksiz artırabilir. Su üstü/su altı foliage, yansıma ve submerged shading mevcut özel davranışlarını korumalıdır.

## 6. Clustered Levels of Detail (CLOD) ve meshlet

Geleneksel LOD'da bir instance'ın bütün mesh'i ayrık detay seviyeleri arasında geçer. Cluster tabanlı yaklaşımda geometri daha küçük parçalara ayrılır; bounds, ekran hatası ve görünürlük ile küme seçimi yapılabilir. Meshlet, bu kümelerden biridir. Tam CLOD sistemi ayrıca çok seviyeli hiyerarşi, küme sınırı ve geçiş tutarlılığı gerektirebilir; sıradan meshlet culling ile eşdeğer değildir.

Three.js'in [MeshletDrawingPipeline](https://threejs.org/docs/pages/MeshletDrawingPipeline.html) eklentisi GPU güdümlü meshlet çizimi ve LOD seçimini araştırmak için adaydır. [WebGPU meshlets city demosu](https://threejs.org/examples/#webgpu_meshlets_city) incelenmelidir. Dokümantasyondaki güncel kabiliyetler ile depoda sabitlenmiş r187 implementasyonu birbirinden farklı olabilir; kurulu addon kaynağı doğrulanmadan özellik garantisi verilmemelidir.

A/B prototipinde şunlar özellikle kontrol edilir:

- Standart GPU-driven batch, otomatik LOD ve meshlet yolunun aynı sahne üzerindeki CPU/GPU maliyeti.
- TSL materyaller, alpha mask, double-sided yapraklar, WES vertex deformasyonu, rüzgâr, mevsim ve kar.
- CSM gölge kaskatları, yansıma kameraları, editor selection/picking ve normal render pipeline ile entegrasyon.
- Özel materyallerin standart render yoluna geri düşmesi; bu fallback'in performans sonuçları.
- Küme sayısı, draw/dispatch maliyeti, GPU bellek ve varsa Hi-Z occlusion katkısı.

Mevcut ana planın meshlet ve occlusion kararlarına rağmen bu bölümün amacı üretim kodunu tekrar etkinleştirmek değildir. Kontrollü sonuçlar net fayda gösterirse ayrı mimari karar kaydı hazırlanmalıdır.

## 7. Dynamic world streaming ve forest HLOD

### 7.1 Mevcut avantajlar

Forge'da kamera etrafındaki foliage hücreleri ve yoğunluk bantları, 512 m uzak blokları, worker üretimi, global terrain haritası ve exact tile'lara geçildiğinde konumsal tutarlılığı koruyan rebuild mekanizması vardır. Yeni uzak temsil mevcut `FoliageFar` / ring streaming mantığını genişletmelidir; bağımsız ve birbirinden habersiz ikinci bir foliage streaming sistemi oluşturmamalıdır.

### 7.2 Önerilen katmanlar

```text
Kamera çevresi
  ├─ Yakın: full mesh, collider, ayrıntılı rüzgâr ve gölge
  ├─ Orta: mesh LOD, daha ucuz davranış
  ├─ Uzak: tekil voxel prototip / impostor
  ├─ Çok uzak: forest cluster HLOD / hacim proxy
  └─ Ufuk: canopy height/coverage, renk ve terrain tint
```

Temsil seçimi ile residency ayrıdır. Bir varlığın görsel LOD değişimi, her zaman asset'in bellekten anında silinmesini gerektirmez. Yükleme/boşaltma hysteresis, hareket yönüne göre prefetch, sınırlı eşzamanlı worker işi, upload bütçesi, cache eviction, iptal edilen işler için generation token ve eski temsilin yenisi hazır olana kadar tutulması gereklidir.

### 7.3 Forest cluster HLOD

Tekil ağaç voxel prototipleri belirli bir noktadan sonra hâlâ çok fazla instance gerektirebilir. Bunun için 512 m uzak bloklar veya ölçümle seçilecek alt bloklar üzerinde ormanın toplu temsili araştırılmalıdır. Birleştirilmiş proxy, aynı deterministik yerleşimden üretilir. Ağaç türü kompozisyonu, taç yükseklik dağılımı, boşluklar, eğim, su/yol açıklıkları, mevsim ve ortalama coverage korunmalıdır.

Uzak orman proxy'si fizik/collider otoritesi değildir. Yakın alandaki tekil ağaç kimlikleri ve dünya düzenlemeleri kaybolmaz. Boyanmış/silinmiş/taşınmış foliage, yol koridorları ve terrain düzenlemeleri ilgili blokları invalid eder; bütün dünyanın yeniden bake edilmesi gerekmez. Dikişler, yükseklik sürekliliği, yamaçtan bakış ve kuşbakışı kontrol edilmelidir.

Aday temsiller: sparse voxel cluster, düşük çözünürlüklü canopy mesh, height/coverage field, impostor cluster ve far tint. Önce en basit canopy proxy ile fayda gösterilmeli, sonra hacim temsiliyle karşılaştırılmalıdır.

### 7.4 Kompakt instance kayıtları

Mevcut `gpuInstances.ts` transform için 16 Float32 (64 B) kullanmaktadır. Teorik transform belleği:

| Instance sayısı | 64 B kayıt | 32 B kayıt | 16 B kayıt |
|---:|---:|---:|---:|
| 100.000 | 6,4 MB | 3,2 MB | 1,6 MB |
| 1.000.000 | 64 MB | 32 MB | 16 MB |
| 10.000.000 | 640 MB | 320 MB | 160 MB |

Ondalık MB kullanılmıştır. CPU/GPU kopyaları, görünür listeler, draw argümanları, alignment/padding, seed, mesh, voxel ve dokular dahil değildir. 16 ve 32 B kayıtlar öneridir; gerçek layout ölçülmelidir.

Tile-local quantized konum, yaw veya sıkıştırılmış rotation, uniform scale, prototype ID ve variation seed uzak foliage için yeterli olabilir. Tam dönüş ve nonuniform scale gerektiren authored instance'lar mevcut yolunu korumalıdır. WGSL decode maliyeti ve koordinat hatası ölçülmelidir. Sıkıştırma tek başına yeterli değildir; çok uzak ormanlarda tekil instance'ları toplam proxy ile temsil etmek ve resident kayıtları bütçelemek daha büyük kazanç getirebilir.

## 8. Voxel-based global illumination

### 8.1 Voxel cone tracing (VCT)

Orman içerisinde doğrudan güneş ve gölge tek başına yeterli değildir. Gökyüzü görünürlüğü, taç geçirgenliği, dolaylı difüz ışık ve yansıyan renkler görsel gerçekçiliği belirler. Screen-space teknikleri ekranda bulunmayan geometriyi tam temsil edemez. Voxel GI, sahnenin yaklaşık üç boyutlu temsili üzerinden bu sınırlamayı azaltabilir.

Genel voxel cone tracing işlem sırası:

1. Geometriyi bir voxel hacmine örnekle; occupancy/opacity ve yüzey özelliklerini oluştur.
2. Doğrudan ışığı hacme aktar; gerekli ışık ve gölge bilgilerini hesapla.
3. Radyans ve geçirgenlik için uygun filtrelenmiş mip/hiyerarşi üret.
4. Aydınlatılan yüzey noktasından konik örnekleme ile yaklaşık dolaylı ışık ve örtülme hesapla.
5. Sonucu doğrudan ışık ve diğer dolaylı aydınlatma yöntemleriyle enerji tutarlı biçimde birleştir.

Bu, literatürdeki genel açıklamadır; Chlorophyll Engine'in birebir shader algoritması olduğu doğrulanmamıştır. Donanımsal RT olmadan uygulanabilir, ancak hacim oluşturma, radiance injection, bellek bant genişliği ve cone tracing GPU bütçesi tüketir. [K11–K12](#18-kaynaklar)

### 8.2 Three.js VXGI ve mevcut SSGI

Three.js [VXGINode](https://threejs.org/docs/pages/VXGINode.html) voxel tabanlı dolaylı difüz aydınlatma ve ambient occlusion için araştırılabilir. Hareket eden geometrinin sürekli yeniden voxelize edilmesi pahalıdır; ilk prototip statik terrain, kaya ve yaklaşık bitki taçları üzerinde yapılmalıdır. Kurulu r187 sürümündeki addon ve mevcut RenderPipeline bağlantıları incelenmelidir.

| Özellik | SSGI | VXGI |
|---|---|---|
| Ekran dışında kalan geometri | Doğası gereği sınırlı | Hacim sınırları içinde katkı verebilir |
| Dinamik hareket | Ekran verisi güncel olduğu için görece uygun | Hacim güncellemesi pahalı olabilir |
| Güneş/ışık değişimi | Ekran üzerinden tepki | Radyans hacmi güncellenmelidir |
| Bellek | Ekran buffer'ları | 3D hacimler ve yardımcı buffer'lar |
| Hardware RT | Zorunlu değil | Zorunlu değil |

SSGI ile VXGI sonuçlarını körlemesine toplamak çift dolaylı ışık veya çift ambient occlusion oluşturabilir. Mevcut aydınlatma bileşenleri ile birleştirme politikası, enerji korunumu ve zamansal stabilite kontrol edilmelidir. Dört deney modu önerilir: mevcut pipeline, SSGI, VXGI ve hibrit. Kalite profilleri ve fallback mevcut pipeline üzerinden yönetilir.

### 8.3 Bellek ve clipmap yaklaşımı

Dense kübik hacim için temel bellek formülü: `N³ × bytesPerVoxel`. Tam 3D mip zinciri yaklaşık `8/7` katsayısı ekler. Örnek (8 B/voxel, tek hacim):

| Çözünürlük | Voxel sayısı | Temel bellek | Mip dahil yaklaşık |
|---|---:|---:|---:|
| 64³ | 262.144 | 2 MiB | 2,29 MiB |
| 128³ | 2.097.152 | 16 MiB | 18,29 MiB |
| 256³ | 16.777.216 | 128 MiB | 146,29 MiB |
| 512³ | 134.217.728 | 1.024 MiB | 1.170,29 MiB |

Bunlar matematiksel örneklerdir, VXGI'nin gerçek buffer ayak izi değildir. Opacity, yönlü radiance, bounce hacimleri, temporaries, padding ve diğer GPU kaynakları dahil değildir. 512³ bir önerilen addon ayarı değildir. Tek bir 256 m genişliğindeki hacimde 128³ çözünürlük, her voxel için 2 m kenar uzunluğu anlamına gelir; uzak dünya için ayrıntı ve kapsama arasında denge gerekir.

Bütün açık dünyayı yüksek çözünürlüklü tek hacme dönüştürmek yerine, gerekirse kamera merkezli clipmap veya sparse brick hacimleri araştırılabilir. Örnek voxel boyutları: 0,5 m (yakın), 2 m (orta), 8 m (uzak), 32 m (çok uzak). Bunlar ölçüm öncesi örneklerdir. Hareket sırasında yalnızca değişen slab/tile'ların güncellenmesi, geçişlerde radyans sürekliliği ve zaman bütçesi hedeflenmelidir. Three.js VXGI'nin hazır bir açık dünya clipmap sistemi sağladığı varsayılmamalıdır.

### 8.4 WES entegrasyonu

| WES durumu | Araştırılacak etki |
|---|---|
| Gün doğumu / batımı | Güneş yönü ve renk değişimi; dolaylı ışık |
| Öğle | Güneş ve gökyüzü katkısı, kanopi altı kontrast |
| Kapalı hava | Gökyüzü ağırlıklı difüz ışık |
| Gece | Düşük gökyüzü ışığı; desteklenen yerel ışık kaynakları |
| Sonbahar | Yaprak rengi ve coverage değişimi |
| Kış | Yaprak dökülmesi, geçirgenlik ve odun/yaprak ayrımı |
| Kar / ıslaklık | Yüzey albedo ve materyal değişimlerinin etkisi |
| Rüzgâr | Ortalama taç geçirgenliği; her karede tüm hacmi yeniden oluşturma yok |

WES zaman, hava, mevsim ve örtünün tek otoritesi olmaya devam etmelidir. Yeni render sistemi bu durumları tüketir; ayrı hava/mevsim simülasyonu yazılmaz. Voxel render asset'leri ile GI voxel hacimleri ayrı sorumluluklardır; kaynak occupancy ve albedo bilgileri paylaşılabilse de çözünürlükleri, koordinat sistemleri ve güncelleme politikaları farklı olabilir.

## 9. WebGPU uygulanabilirliği ve teknik sınırlar

| Teknoloji | Durum | Risk |
|---|---|---|
| Compute shader / storage buffer | Standart WebGPU yeteneği | Düşük |
| Indirect draw | Standart WebGPU yeteneği; mevcut projede var | Düşük |
| Frustum ve distance culling | Mevcut GPU altyapısı | Düşük |
| Hi-Z occlusion | Compute ile uygulanabilir; önceki karar korunmalı | Orta |
| Meshlet/cluster | Compute tabanlı alternatifler mümkün | Orta-yüksek |
| 3D texture | API desteği var; format, storage ve limit sorgulanmalı | Orta |
| Voxelization | Özel compute/rasterization veya offline bake | Yüksek |
| Sparse voxel octree / brick atlas | Uygulama düzeyinde veri yapısı | Yüksek |
| Voxel clipmap | Özel uygulama | Yüksek |
| Voxel cone tracing | Shader/compute ile mümkün | Yüksek |
| Tam virtualized geometry | Büyük ölçekli özel geliştirme | Çok yüksek |
| Native mesh shaders / hardware RT API | Standart WebGPU'da yok | Alternatif yaklaşım gerekir |
| Native multi-draw-indirect | Standart WebGPU'da yok | Batch ve gönderim bütçesi kritik |

Tarayıcı/device feature ve limit sorguları, GPU buffer binding limitleri, texture dimension/format desteği, shader compile ve pipeline prewarm, upload bant genişliği, JavaScript heap, device lost ve farklı GPU sürücüleri dikkate alınmalıdır. Gerekli olmayan GPU readback'ler kare döngüsüne sokulmamalıdır. GPU maliyetleri için timestamp-query desteği varsa kullanılmalı; yoksa ölçüm belirsizliği raporlanmalıdır.

WebGL2 fallback mevcut proje sözleşmesine göre korunur; ilk voxel prototipinde WebGL2 için ayrı voxel renderer zorunlu değildir. Yeni yol desteklenmiyorsa mevcut impostor/mesh görünümüne güvenli dönüş yapılmalıdır.

## 10. Önerilen sistem mimarisi

Çalışma adı: **ALWR — Adaptive Large World Rendering**. Bu isim geçici öneridir. World Builder içerik üretir; render katmanı içerik temsillerini yönetir. Mevcut core/engine/render sınırları korunur. Geometri bake ve asset yazma tools/editor tarafında; deterministik seçim ve streaming planlama engine tarafında; GPU buffer, TSL/WGSL ve çizim render tarafında yer almalıdır. Kesin dosya adları mevcut mimari belgelerine göre uygulama öncesinde belirlenir.

```mermaid
flowchart TD
    WB[World Builder] --> L[Landscape]
    WB --> V[Vegetation]
    WB --> P[Environment Props]
    WB --> B[Buildings and Roads]
    L --> S[World Partition / Streaming]
    V --> S
    P --> S
    B --> S
    S --> R[Adaptive Representation System]
    R --> M[Mesh LOD / cluster]
    R --> X[Voxel LOD / forest HLOD]
    R --> I[Impostor / canopy coverage]
    M --> G[GPU-driven batches and indirect draw]
    X --> G
    I --> G
    W[WES: time, weather, season, wind] --> R
    W --> H[Hybrid lighting: CSM, SSGI, optional VXGI]
    G --> F[Three.js WebGPU rendering pipeline]
    H --> F
```

Bu katman yeni bir bağımsız motor veya her varlık için ortak voxel formatı anlamına gelmez. Landscape, yollar, binalar ve prop'lar mevcut uygun LOD/HLOD yollarından devam eder. İlk ALWR kapsamı bitki örtüsünde temsil ve ölçeklendirmedir. Lighting araştırması ayrı tutulur.

## 11. Önerilen Ar-Ge ve geliştirme fazları

Aşağıdaki fazlar ana planı değiştirmez. Önce mevcut kod, PG3b ve geçerli proje kararları yeniden okunmalı; gerçek uygulama sırası bağımlılıklar ve ölçümlerle onaylanmalıdır. Her fazın çıktısı kod, odaklı test, benchmark kaydı ve gerekirse görsel kabul olarak ayrıştırılır.

| Faz | İş | Risk | Ön koşul / çıkış kapısı |
|---|---|---|---|
| ALWR-0 | Mevcut sistemin baseline ölçümü | Düşük | Aynı sahne ve kamera rotalarında tekrarlanabilir kayıt; maliyet ayrıştırması |
| ALWR-1 | Voxel Plant Asset Generator | Orta | Meşe ve çam için deterministik offline bake; coverage, materyal ve bounds doğruluğu |
| ALWR-2 | Voxel Vegetation Renderer | Yüksek | Aynı prototip ile mesh/impostor/voxel A/B; GPU ve görsel sonuç |
| ALWR-3 | Adaptive Foliage Representation | Orta-yüksek | Ekran hatası, dither, hysteresis, mevcut WES ve fallback ile uyum |
| ALWR-4 | Forest Cluster / Voxel HLOD | Yüksek | 512 m bloklarla uyum; seam, hand-off, edit invalidation, ölçek testi |
| ALWR-5 | Compact Instance & Streaming | Orta | Quantization hatası, CPU/GPU bellek ve decode maliyeti doğrulanmış |
| ALWR-6 | Meshlet / CLOD Research | Yüksek | Mevcut GPU yolundan ölçülebilir fayda ve materyal uyumu; eski kararlar korunur |
| ALWR-7 | Hybrid Voxel GI | Çok yüksek | SSGI / VXGI / hibrit A/B; WES ve ışık geçişleri; bütçeye uygunluk |
| ALWR-8 | Large World Production Validation | Orta | Tüm kalite profilleri, editör/runtime, donanım/tarayıcı, uzun rota ve regresyon |

### 11.1 Fazların uygulanış ayrıntısı

**ALWR-0 — Baseline (PG3b.0 / PG3b.1 ile ortak, §0).** `measure:forest`, `measure:foliage`, `measure:gpu-driven`, `measure:streaming`, `measure:lod-hitch`, `measure:world-builder` ölçümlerini yeniden çalıştır. GPU ana görünüm, gölge, yansıma ve compute maliyetlerini ayır. Draw/dispatch sayısı, triangle ve instance istatistiklerini; JS heap, resident hücreler ve upload maliyetini kaydet. PG3b impostor çalışmasının güncel sonuçlarını referans al.

**ALWR-1 — Asset prototipi.** Mevcut broadleaf/conifer prototipleri için basit CPU voxel bake geliştir. Voxel çözünürlükleri ve veri maliyetini karşılaştır. Seed ve kaynak hash ile deterministik çıktı; odun/yaprak ayrımı; kış/yaz coverage; bounds ve görsel debug. Mevcut GLB ve impostor çıktıları değişmez.

**ALWR-2 — Renderer prototipi.** Feature flag altında ayrı render yolu kur. Önce tek ağaç, ardından aynı family'den instancing; yönlü splat/sparse brick ve mevcut impostor A/B. Ana kamera depth/normal, gölge ve yansıma gereksinimlerini doğrula. Yalnızca performans veya görsel avantaj gösteren aday sürdürülür.

**ALWR-3 — Temsil seçimi.** Mevcut FoliageFar hand-off sözleşmesini kullan. Mesh–voxel–impostor seçim kuralları, kalite ayarı, ekran hatası, hysteresis ve tamamlayıcı fade. WES mevsim/kar/ıslaklık/rüzgâr, editör ve runtime fallback. Ağaç sayısı, kimliği ve konumu temsil değişiminde değişmez.

**ALWR-4 — Orman HLOD.** Birden fazla block'ta aynı placement verisinden aggregate canopy üret. Yol/su açıklıkları, tür kompozisyonu, eğim ve siluet korunur. Değişiklik yalnız ilgili block'ları etkiler. Kamera hızlandığında placeholder yerine önceki temsil mümkün olduğunca tutulur. Yakın collider'lar ve bitki edit sözleşmesi korunur.

**ALWR-5 — Bellek ve streaming.** Uzak instance formatlarını 64/32/16 B üzerinden ölç. Kayıt packing, shader decode, tile-local position ve residency bütçesi. Worker sonuçları, cache eviction, prefetch ve upload frame bütçesi. Büyük dünyada resident sayısı toplam dünya ağacı sayısından ayrıştırılır.

**ALWR-6 — CLOD.** r187 addon kaynak kodu ile önceki R6/R7 araştırmasını incele. Standart batch ve meshlet aynı içeriği çizsin. WES deformasyonu veya alpha mask nedeniyle fallback oluyorsa sonuç açıkça raporlanır. Occlusion yalnız ayrı deney olarak açılır; üretim ayarları otomatik değişmez.

**ALWR-7 — GI.** Statik orman prototipinde VXGI kur. Önce mevcut doğrudan ışık ve gölgelerle, sonra SSGI/hibrit ile karşılaştır. Ekran dışı geometri katkısı, light leaking, karanlık kanopi, gün saati ve mevsim değişimi, ışık güncelleme maliyeti ölçülür. Clipmap/sparse GI ancak hacim sınırları gerçek engel oluşturursa tasarlanır.

**ALWR-8 — Ürün doğrulaması.** Başarılı deneyleri birlikte test et. Browser/device feature fallback, shader warmup, editör selection/picking, save/load, collider, yansıma ve WES regresyonları. Gerçek GPU ölçümleri ve kullanıcı görsel kabulü ayrı kayıt edilir.

## 12. Benchmark ve performans hedefleri

### 12.1 Test ölçekleri

| Test | Alan | Mantıksal ağaç sayısı |
|---|---:|---:|
| Forest S | 1 km² | 10.000 |
| Forest M | 4 km² | 100.000 |
| Forest L | 16 km² | 1.000.000 |
| Forest XL | 64 km² | 3.000.000 |
| Forest Stress | 100 km² | 10.000.000 |

Bu sayılar biyolojik yoğunluk standardı veya vaat edilen performans değildir. Mantıksal toplam ağaç, resident instance, frustum içi aday, gerçekten çizilen instance ve aggregate proxy ile temsil edilen ağaç sayısı ayrı kaydedilmelidir. 10 milyon ağaç hedefi ancak alt ölçeklerde doğrulama yapıldıktan sonra açılır.

### 12.2 Mevcut komutlar

```bash
npm run measure:forest
npm run measure:foliage
npm run measure:gpu-driven
npm run measure:streaming
npm run measure:world-builder
npm run measure:lod-hitch
```

Mevcut `forest.measure.ts` gerçek GPU üzerinde headed Chrome, 1080p, DPR 1 ve `high` kalite gibi koşullarla ölçüm yapmaktadır. İlk karşılaştırmalar bu referansla uyumlu olmalı; ayrıca 1440p ve gerekiyorsa farklı kalite profilleri denenmelidir. Mevcut planın G6 hedefleri (gönderim ≤ 3 ms, ana iş parçacığı ≤ 6 ms) korunmalıdır. Bu hedefler toplam GPU frame time ya da FPS garantisi değildir.

### 12.3 Kamera ve çevre senaryoları

- Orman içi: yoğun yaprak, alpha overdraw, gölge, kanopi altı aydınlatma.
- Yamaç ve zirve: uzak siluet, canopy HLOD, terrain tint ve geçiş dikişleri.
- Havadan görünüm: çok sayıda uzak ağaç, farklı bakış açılarında impostor/voxel farkı.
- 15 m/s ve hızlı araç rotası: streaming p95/p99, hitch, upload ve bellek artışı.
- Yaz, sonbahar, kış, karlı kış; gündüz/gece, kapalı hava, gün saati geçişi.
- Su yansıması ve gölge kaskatları; editör kamerası ve runtime kamera.

A/B deneyi aynı seed, asset, camera path, çözünürlük, DPR, kalite, gölgeler, WES durumu ve donanım koşullarında yapılmalıdır. Warmup ve ölçüm bölümü ayrılır; tekrarlar ve örnek sayısı kaydedilir. Mümkünse VSync/refresh cap etkisi not edilir. Farklı donanımların sonuçları ayrı raporlanır.

### 12.4 Frame time bütçesi

| FPS | Toplam kare aralığı |
|---:|---:|
| 30 | 33,33 ms |
| 60 | 16,67 ms |
| 90 | 11,11 ms |
| 120 | 8,33 ms |
| 130 | 7,69 ms |

CPU ve GPU süreleri pipeline içinde örtüşebilir; doğrudan toplanmaları her zaman gerçek frame time'ı vermez. Ölçümün kapsamı belirtilmelidir. FPS yerine p50/p95/p99 frame time, en uzun kare, GPU/CPU maliyeti ve hitch sayısı üzerinden karşılaştırma yapılmalıdır.

## 13. Kabul kriterleri ve go/no-go kararları

| Metrik | Kabul beklentisi |
|---|---|
| GPU süresi | Daha iyi görsel kalite eşdeğer GPU maliyetinde veya aynı kalite daha düşük GPU maliyetinde |
| CPU süresi | Mevcut G6 ve referans level regresyon sınırları korunur |
| Draw/dispatch | Batch ve view başına maliyet ölçülür; yeni yol gereksiz gönderim oluşturmaz |
| Bellek | Resident veri ve GPU/CPU buffer kapasitesi kontrollü; uzun rotada sızıntı yok |
| Görsel kalite | Taç coverage, silhouette, parallax, temporal aliasing ve kuşbakışı görünüm kabul edilebilir |
| Temsil geçişi | Belirgin popping, delik, çift çizim veya yanlış yerleşim yok |
| Streaming | Hızlı hareket ve geri dönüşte ölçülmüş p95/p99 ve en uzun kare kabul edilebilir |
| WES | Mevsim, kar, ıslaklık, rüzgâr ve zaman geçişinde mevcut sözleşme korunur |
| Gölge/yansıma | Yakın kalite korunur; uzak temsillerin maliyeti ve sınırı açık |
| Editör/runtime | Picking, boyama/silme, save/load, collider ve fallback gerilemez |
| Stabilite | Device limitleri, kaynak temizliği, shader warmup ve fallback doğrulanır |

Her faz için sayısal yeni eşikler baseline sonucuna göre belirlenmelidir; ölçüm yapılmadan keyfi FPS garantisi verilmez. Voxel yolu mevcut impostordan daha pahalı ve görsel olarak anlamlı bir kazanç sağlamıyorsa üretime alınmamalıdır. Voxel GI, vegetation render başarısı için zorunlu bir bağımlılık değildir. Meshlet deneyi eski kararları değiştirecek kadar net sonuç vermiyorsa kapatılır.

## 14. Görsel hedefler

- Ufuk çizgisine kadar uzanan, dağ ve vadi topoğrafyasını takip eden ormanlar.
- Yakında procedural ağaç ve yer örtüsü kalitesi korunurken uzakta yoğunluk kaybının azaltılması.
- Yamaç ve kuşbakışı görünümde orman tacının düz bir resim gibi algılanmaması.
- Yaz ve kışta uzak taç coverage ve renk tutarlılığı.
- Geniş orman yollarında hızlı hareket sırasında doğal hand-off ve streaming.
- Kanopi altında doğal gökyüzü ve dolaylı ışık; gün saati ile uyumlu geçişler.

Görsel kabul için aynı kamera ve WES durumunda baseline/aday görüntüleri saklanmalıdır. Bu Markdown belgeye önceki sohbetin etkileşimli çizimleri veya hedef referans fotoğrafları gömülmemiştir; kavramsal akışlar Mermaid ve tablolarla aktarılmıştır. Referans görüntüler gerçek motor çıktısı olarak değerlendirilmemelidir.

## 15. Riskler, kapsam dışı işler ve korunacak kararlar

| Risk | Azaltma yaklaşımı |
|---|---|
| Voxel overdraw veya traversal maliyeti | Küçük prototip, sparse veri, alternatif çizim yolları A/B |
| Taç hacminin aşırı dolu görünmesi | Coverage, yönlü örnekleme, kaynak maskeye karşı kıyas |
| WES deformasyon ve mevsim uyumsuzluğu | Ortak family sözleşmesi, WES visual testleri |
| Shader derleme takılmaları | Prewarm, worker, sınırlı pipeline varyantları |
| Buffer/texture limitleri | Cihaz sorgusu, parçalara bölme, fallback |
| GI light leaking veya çift aydınlatma | Hacim/filtreleme doğrulaması, SSGI ile enerji tutarlı birleştirme |
| HLOD seam ve stale veri | Deterministik block fingerprint, invalidation, hand-off |
| Çalışmanın motorun tümüne yayılması | Önce vegetation ve bağımsız GI deneyi; faz kapıları |

Kapsam dışı: render motorunu baştan yazmak; Three.js'i terk etmek; terrain'i voxel terrain'e çevirmek; Nanite'ı bütünüyle yeniden geliştirmek; bitki üreticilerini baştan yazmak; çalışan impostor sistemini kanıtsız kaldırmak; bütün bitkileri voxelleştirmek; tüm dünyayı aynı anda yüksek detayda çizmek; önceki occlusion/meshlet kararlarını ölçümsüz tersine çevirmek; ALWR/GI tamamlanana kadar diğer World Builder işlerini durdurmak.

## 16. Önceliklendirme ve nihai öneri

| Konu | Nitel uygulanabilirlik |
|---|---|
| Mevcut streaming ile uyum | Çok yüksek |
| Procedural Vegetation ile uyum | Çok yüksek |
| GPU-driven altyapı ile uyum | Çok yüksek |
| Voxel vegetation | Yüksek, prototip gerekli |
| Forest HLOD | Yüksek, veri/streaming tasarımı gerekli |
| Meshlet/CLOD | Orta, geçmiş ölçümler nedeniyle kontrollü deney |
| Voxel GI | Orta, yüksek Ar-Ge ve bellek riski |
| Chlorophyll ile aynı performans | Belirsiz; ölçülmemiş |

**Önerilen ilk çalışma sırası (2026-12-08 güncellemesi, §0):** PG3b.0 + ALWR-0 ortak baseline → PG3b.1–4 (koşullu PG3b.5) → ALWR-1 ve ALWR-2 tekil meşe/çam voxel deneyi (PG3b sonrası impostor'a karşı) → ALWR-3 temsil seçimi → ALWR-4 uzak orman proxy'leri. Bellek ölçümü ilk fazdan itibaren yapılır; ALWR-5 ihtiyaç gösterildiğinde açılır. GI (ALWR-7) bağımsız bir araştırma hattı olabilir. Meshlet (ALWR-6) daha önceki kararları gözden geçirmeyi gerektirdiğinden ayrı prototip olarak değerlendirilir.

**Nihai hedef:** World Builder zengin dünyalar üretmeye, ALWR ise bu dünyaları mevcut GPU/bellek bütçesine uygun biçimde görüntülemeye odaklanır. ALWR, Procedural Vegetation'ın alternatifi değil, onun büyük ölçekli dünyalarda kullanılabilmesini sağlayacak render mimarisi genişletmesidir. Önerilen gelecekteki uygulama planı adı `FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_PLAN.md` olabilir; araştırma belgesi ile onaylı uygulama planı ayrı tutulmalıdır.

## 17. Claude / Codex değerlendirme ve devir notu

Bu belge doğrudan uygulama emri değildir. Planlama ajanı aşağıdaki çıktıları üretmelidir:

1. Güncel `main` commit'ini ve `docs/planned` belgelerini oku. Bu rapordaki mevcut durum tespitlerini doğrula; değişmiş bilgileri düzelt. PG3b ve diğer devam eden işleri tespit et.
2. Mevcut render/engine/core katman kurallarını, WES aile sözleşmesini, GPU batch ve HLOD altyapısını incele. Yeniden kullanılacak modülleri ve yeni sorumlulukları dosya bazında belirle.
3. Kurulu Three.js r187 addon kaynaklarında MeshletDrawingPipeline ve VXGI'nin gerçek kabiliyetlerini doğrula. Güncel çevrim içi dokümantasyon ile sabitlenmiş paket arasındaki farkları raporla.
4. Önce ALWR-0 için tekrarlanabilir baseline senaryosu ve ölçüm şeması hazırla. Sayısal kabul eşiklerini mevcut G6 ve baseline ile ilişkilendir.
5. ALWR-1/2 için minimum kapsamlı, feature flag'li, mevcut impostor yolunu bozmayan prototip planı çıkar. Alternatif voxel veri/çizim yöntemlerini ve seçim gerekçesini belirt.
6. Forest HLOD, compact instance, meshlet ve VXGI için bağımlılıkları ve go/no-go kapılarını belirle; bunları ilk voxel deneyinin gereksiz ön koşulları yapma.
7. Önerilen fazlar, dosya değişiklikleri, testler, görsel kabul, performans ölçümleri, rollback/fallback ve riskleri içeren uygulama planını kullanıcı onayına sun. Ana mimari ve önceki kullanıcı kararları kendiliğinden değiştirilmemelidir.

**Ajanın özellikle kaçınması gereken yaklaşım:** Video gösterimindeki 10 milyon ağaç ve 130 FPS rakamını hedef garanti olarak kullanmak, tüm bitki asset'lerine zorunlu voxel eklemek, çalışan render yolunu kaldırmak veya ölçüm yapmadan yeni teknolojiyi varsayılan hale getirmek.

## 18. Kaynaklar

### Chlorophyll Engine

- **K1.** [The Next Generation Of Open Worlds You Have To See!!](https://www.youtube.com/watch?v=jUcoVWxfw4s) — kullanıcı tarafından verilen video; teknik zaman kodları kullanıcı özetinden.
- **K2.** [Toni Macaroni — 15 km² / 10M trees duyurusu (ayna)](https://www.teapaw.org/ToniMacaroniy/status/2122367916830052574) — geliştirici bildirimi, bağımsız benchmark değildir.
- **K3.** [Hardware Upgrade — Chlorophyll Engine, 10 milyon ağaç / 15 km²](https://gaming.hwupgrade.it/news/videogames/chlorophyll-engine-fa-paura-ai-tripla-a-10-milioni-di-alberi-su-15-km%C2%B2-con-una-grafica-pazzesca_162431.html) — önceki 130 FPS demosu ile sonraki 10 milyon ağaç gösteriminin ayrımı.
- **K4.** [3DM International — Forest Demo Averages ~130 FPS on RTX 3080](https://en.3dmgame.com/news/9645) — bildirilen demo performansı ve genel CLOD/voxel/GI yaklaşımı.

### Endüstri, API ve literatür

- **K5.** [Epic Games — Nanite Foliage](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-foliage).
- **K6.** [Epic Games — Nanite Technical Details](https://dev.epicgames.com/documentation/en-us/unreal-engine/nanite-technical-details).
- **K7.** [Epic Games — Procedural Vegetation Editor](https://dev.epicgames.com/documentation/en-us/unreal-engine/procedural-vegetation-editor-in-unreal-engine).
- **K8.** [Three.js — MeshletDrawingPipeline](https://threejs.org/docs/pages/MeshletDrawingPipeline.html); [WebGPU meshlets city](https://threejs.org/examples/#webgpu_meshlets_city).
- **K9.** [Three.js — VXGINode](https://threejs.org/docs/pages/VXGINode.html); [SSGINode](https://threejs.org/docs/pages/SSGINode.html).
- **K10.** [Three.js — IndirectStorageBufferAttribute](https://threejs.org/docs/pages/IndirectStorageBufferAttribute.html); [W3C WebGPU Specification](https://www.w3.org/TR/webgpu/).
- **K11.** [Crassin et al. — Interactive Indirect Illumination Using Voxel Cone Tracing](https://research.nvidia.com/publication/2011-09_interactive-indirect-illumination-using-voxel-cone-tracing) (2011).
- **K12.** [Crassin et al. — Dynamic Sparse Voxel Octrees for Next-Gen Real-Time Rendering](https://www.icare3d.org/research-cat/publications/dynamic-sparse-voxel-octrees-for-next-gen-real-time-rendering.html) — sparse voxel hiyerarşileri için ileri okuma.

### Proje kaynakları

- [İncelenen Forge-WebGPU commit'i](https://github.com/emrtrn/Forge-WebGPU/tree/01772147297b5592aa1f3d569a4fefc186ea721a)
- [Plan belgeleri](https://github.com/emrtrn/Forge-WebGPU/tree/01772147297b5592aa1f3d569a4fefc186ea721a/docs/planned)
- [GPU-driven render](https://github.com/emrtrn/Forge-WebGPU/tree/01772147297b5592aa1f3d569a4fefc186ea721a/src/render/gpu)
- [Foliage engine](https://github.com/emrtrn/Forge-WebGPU/tree/01772147297b5592aa1f3d569a4fefc186ea721a/src/engine/foliage)
- [Foliage renderer](https://github.com/emrtrn/Forge-WebGPU/tree/01772147297b5592aa1f3d569a4fefc186ea721a/src/render/foliage)
- [Forest benchmark](https://github.com/emrtrn/Forge-WebGPU/blob/01772147297b5592aa1f3d569a4fefc186ea721a/tests/smoke/forest.measure.ts)

---

**Araştırma sınırları:** Chlorophyll Engine'in tam kaynak kodu/shader implementasyonu ve videonun tam transkripti incelenememiştir. Bu belge mevcut kaynak kodu incelemesini ve genel teknik araştırmayı birleştirir; hiçbir yeni GPU benchmark'ı çalıştırılmamış, voxel renderer denenmemiştir. ALWR ismi, fazlar, mesafe bantları, bellek formatları ve stres sahneleri mühendislik önerileridir. Bu çalışma repo dosyalarını değiştirmez ve kullanıcı onayı yerine geçmez.
