# ForgeWebGPU — P0: Render Pipeline & LOD Stutter Elimination

| Alan | Değer |
|---|---|
| Tarih | 2026-12-06 |
| Proje | Forge-WebGPU |
| Öncelik | P0 — Kritik render performansı |
| Durum | Açık — kök neden doğrulaması bekleniyor |
| Kapsam | Ortak render altyapısı, GPU-driven foliage/plant/prop, LOD, shadow, streaming |
| Bağımlılık | PG3b / Octahedral Tree Impostor genişletmesinden önce tamamlanması önerilir |
| Hedef konum | `docs/planned/FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md` (öneri) |
| Hedef okuyucu | Claude / Codex / ForgeWebGPU geliştiricileri |

## 0. Yönetici özeti ve uygulama kararı

World Builder ile oluşturulan sahnelerde normal render performansı yaklaşık 60 FPS iken procedural bir ağacın veya kayanın ilk kez görünür olması ya da yeni bir LOD seviyesine ilk geçişi yaklaşık bir saniyelik takılmaya neden olmaktadır. Aynı geçiş daha sonra tekrarlandığında sorun görülmemektedir.

Bu davranış, sürekli geometri/render yükünden çok **ilk kullanım maliyetine (cold-path frame hitch)** işaret etmektedir. En güçlü adaylar, eksik render/shadow/compute pipeline prewarm işlemleri ve ilk kullanım sırasında GPU kaynaklarının hazırlanmasıdır. Kesin kök neden henüz çalışma anı ölçümleriyle doğrulanmamıştır.

Bu çalışma, Procedural Vegetation'a özel bir geçici düzeltme değil, bütün motorun kaynak hazırlama ve LOD aktivasyon sözleşmesini güvenilir hale getiren bir P0 çalışmasıdır. Görsel kalite düşürülmeyecek, LOD/culling optimizasyonları kalıcı olarak kaldırılmayacak, mevcut mimari kanıtsız şekilde yeniden yazılmayacaktır.

**Temel hedef:** Oyun veya editör kamerası hareket ederken bir LOD seviyesinin ilk aktivasyonu, ağır pipeline derleme, kaynak yükleme, senkron bekleme veya geometri üretimini kullanıcıya görünür kareye taşımamalıdır.

**İş sırası:** Önce bu P0 problemi ölç, kök nedeni kanıtla ve çöz. Ardından PG3b ve yeni impostor temsil biçimlerinin kapsamını genişlet. Mevcut proje planına çakışan bir iş paketi eklemek yerine, güncel planların adlandırma ve bağımlılık sistemine uygun bir P0 kapısı olarak ilişkilendir.

## 1. Gözlem ve yeniden üretim senaryosu

### 1.1 Kullanıcı tarafından bildirilen davranış

- World Builder sahnesinde procedural ağaçlarla izole test yapılmıştır.
- Normal durumda yaklaşık 60 FPS elde edilmektedir.
- Tek bir ağaç, hatta tek bir kaya parçası ekrana girdiğinde veya LOD geçişinde yaklaşık bir saniyelik takılma yaşanmaktadır.
- Aynı nesnenin/LOD geçişinin ilk kullanımından sonra takılma tekrarlanmamaktadır.
- Sorun hem ağaç hem kaya gibi farklı varlık türlerinde görülmektedir.

Bu değerler kullanıcı gözlemidir; profiler ile ölçülmüş kesin kare süreleri değildir. İlk görüntülenme, ilk LOD aktivasyonu ve streaming hücresine ilk giriş olayları ayrı ayrı ölçülmelidir.

### 1.2 Minimal tekrar üretim matrisi

1. Yeni tarayıcı oturumu veya yeni renderer/device ile başlayın. Soğuk uygulama oturumu ile sürücü/tarayıcı pipeline önbelleğinin gerçekten boş olduğu oturumu birbirine karıştırmayın.
2. Minimal bir sahnede bir procedural ağaç oluşturun. Kamerayı nesnenin görünmediği bir pozisyondan başlatın.
3. Kamerayı sabit, tekrarlanabilir bir rota ile döndürerek ilk görünürlüğü tetikleyin; sonra uzak-yakın hareketiyle mevcut bütün LOD eşiklerini geçin.
4. Aynı rotayı aynı oturumda en az üç defa tekrar edin. İlk ve sonraki geçişleri karşılaştırın.
5. Aynı testi tek bir procedural kaya, `forge.plant` aktörü ve World Builder foliage batch'i için uygulayın. Mevcut statik mesh yolu da kontrol grubu olsun.
6. Gölge açık/kapalı, streaming açık/kapalı ve sabit LOD koşullarında ayrı ölçümler alın. Varsa mevcut billboard/impostor yolunu ayrıca sınayın.
7. Kullanıcının hatayı gördüğü editör yolu önceliklidir. Oyun/runtime ve production build de regresyon kapsamına dahil edilecektir.

Test donanımı, GPU, sürücü, tarayıcı ve sürümü, gerçek backend (WebGPU veya fallback), çözünürlük, kalite profili, WES durumu, sahne seed'i ve kamera rotası kaydedilmelidir.

## 2. Depoda görülen teknik bulgular

6 Aralık 2026 tarihli incelemede `main` dalında `package.json` dosyası three.js `0.187.0` (r187) sürümünü göstermekteydi. Referans alınan son commit: [`0177214`](https://github.com/emrtrn/Forge-WebGPU/commit/01772147297b5592aa1f3d569a4fefc186ea721a). Uygulamaya başlamadan önce güncel HEAD ve çalışma ağacı yeniden kontrol edilmelidir.

### 2.1 Daha önce kaydedilmiş first-use hitch

Commit: [`4fd97dd — perf(foliage): compile new foliage and plant batches before they draw`](https://github.com/emrtrn/Forge-WebGPU/commit/4fd97dd351154eb9372d8ef14d7da2be2aa7d45d).

Commit ve kaynak kodu yorumlarına göre:

- Kamera hareketi sırasında yeni foliage batch'leri ilk çizildikleri karede pipeline derliyordu.
- World Builder kamera uçuşunda 300–700 ms süren kareler, çok az JavaScript işlem süresiyle birlikte gözlenmişti.
- Foliage, far billboard ve plant batch'leri host warmup kuyruğuna bağlanmıştı.
- Commit açıklamasında `compileAsync()` çağrısının shadow pass pipeline'larını kapsamadığı ve bunların ilk kullanımda derlendiği belirtilmişti.

Bu tarihsel bulgu, bugünkü kullanıcı gözlemiyle tutarlıdır; bugünkü sorunun aynı nedenden kaynaklandığını tek başına kanıtlamaz. Shadow kapsamı güncel three.js sürümünde ve gerçek render host yapılandırmasında yeniden sınanmalıdır.

### 2.2 All-LOD prewarm ile occupied-LOD culling etkileşimi

İncelenen dosyalar:

- [`src/render/gpu/prewarmBatch.ts`](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/gpu/prewarmBatch.ts)
- [`src/render/gpu/gpuDrivenBatch.ts`](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/gpu/gpuDrivenBatch.ts)
- [`src/render/gpu/instanceTiles.ts`](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/gpu/instanceTiles.ts)
- [`src/render/foliage/foliageBatches.ts`](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/foliage/foliageBatches.ts)

`prewarmGpuBatch()` yapay bir frustum ve `[0, 0, 0]` origin değeri ile `batch.prepare()` çağırmakta, ardından `batch.allMeshes` üzerinden mesh'leri host hazırlık işlevine teslim etmektedir. Gölge kullanan batch'ler için üç shadow view da hazırlanmaktadır. Bu, bütün gerçek shadow pipeline'larının derlendiği anlamına gelmez.

Diğer tarafta [`92bfd6c — perf(gpu-driven): skip the draws of LODs no instance can reach`](https://github.com/emrtrn/Forge-WebGPU/commit/92bfd6c89dbf3f6bf9d70c98fda915848ac5835c) ile `occupiedLods()` üzerinden boş LOD çizimlerinin elenmesi eklenmiştir. Güncel incelenen `gpuDrivenBatch.ts` içerisinde kabaca şu işlem uygulanmaktadır:

```ts
const occupied = shown ? occupiedLods(/* view, tiles, distances */) : 0;
const visible = shown && ((occupied >> lod) & 1) === 1
  && lodHasRange(starts, lod, distances.cullEnd);
mesh.visible = visible;
```

**H1 — Test edilecek hipotez:** Yapay warmup kamerasından hesaplanan LOD maskesi bazı mesh'leri görünmez bırakıyor olabilir. Host warmup görünürlük/layer/frustum filtrelerini aşmıyorsa, bazı LOD ve materyal pipeline'ları hiç hazırlanmayabilir. `allMeshes` listesine dahil olmak tek başına derleme garantisi değildir.

Host'un `prepare`/`compileAsync` uygulaması, geçici sahne ve layer ayarları, mesh visibility yönetimi ve TSL render context davranışı incelenmeden bu hipotez kesin hata olarak kabul edilmemelidir. Özellikle host'un bütün mesh'leri zaten zorla görünür yapıp yapmadığı kontrol edilmelidir.

### 2.3 Batch ve render bundle yaşam döngüsü

`gpuDrivenBatch.ts` içinde görünürlük değişiminde, bundle etkinse `bundleDirty` işaretlenerek `bundle.needsUpdate` tetiklenebilmektedir. Instance buffer generation veya view role/layer değişimi de view rebuild yoluna girebilmektedir.

**H2 — Test edilecek hipotez:** İlk aktivasyonda yeni pipeline/binding/buffer veya bundle kaydı oluşturuluyor olabilir. Sonraki geçişlerin sorunsuz olması, sürekli bundle rebuild'in tek başına ana neden olma olasılığını azaltır; ancak ilk kaydın maliyeti veya cache miss ile birleşmesi mümkündür.

### 2.4 İncelenecek diğer giriş noktaları

- `src/features/foliage/render.ts` — foliage binding ve `ctx.prepare` bağlantısı.
- `src/features/plant/render.ts` — tek procedural plant aktörünün ortak batch yoluna bağlantısı.
- `src/render/foliage/farBillboards.ts` — uzak billboard ve atlas hazırlığı.
- `src/render/gpu/gpuInstances.ts` — instance buffer kapasitesi, generation, upload ve dirty range.
- `src/render/triangles/triangleDrawing.ts` — statik çizim yolunun warmup yaklaşımı (önce güncel yolu doğrula).
- Host warmup kuyruğu, world resource cache, shadow renderer, GPU compute dispatch, WES ve varsa reflection/cover/depth pass'leri — kesin dosya ve sembol adlarını güncel depoda tespit et.

## 3. Kök neden hipotezleri ve öncelik sırası

| Hipotez | Öncelik | Doğrulama sinyali |
|---|---|---|
| Render shader/pipeline first-use compilation | Çok yüksek | İlk LOD aktivasyonunda yeni pipeline oluşturulması; sonraki geçişte cache hit |
| Shadow pipeline first-use compilation | Çok yüksek | Gölge kapatıldığında hitch'in kaybolması ve ilk shadow pass'te yeni pipeline |
| Eksik all-LOD prewarm / visibility filtresi | Çok yüksek | Warmup coverage listesinde eksik LOD veya pass; gerçek çizimde cold pipeline |
| İlk vertex/index/texture/storage upload ve texture decode | Yüksek | İlk geçişte GPU upload, texture decode/transcode veya buffer allocation spike |
| Compute pipeline ve bind group hazırlığı | Yüksek | İlk cull/indirect dispatch sırasında pipeline veya binding oluşturulması |
| İlk render bundle kayıt maliyeti / view rebuild | Orta-yüksek | Bundle kaydı veya instance generation değişiminin hitch ile çakışması |
| Streaming, cache eviction, kaynak tekrar yükleme | Orta | Yeni hücre aktivasyonu veya cache miss ile hitch'in çakışması |
| JS GC, procedural üretim, physics collider hazırlığı | İkincil | Main thread profilinde ilgili uzun görev/GC/physics maliyeti |

Bunlar birbirini dışlamaz. Birden fazla ilk kullanım maliyeti aynı karede birleşebilir. Tek başına gölgeleri kapatmanın veya düşük materyal kullanmanın sorunu gidermesi kesin kanıt değildir; profiler ve olay sayaçlarıyla doğrula.

## 4. Ölçüm ve teşhis altyapısı (P0)

### 4.1 Ayrıştırılmış ölçüm

60 FPS hedefi yaklaşık 16.67 ms kare bütçesidir. Yaklaşık 1000 ms'lik bir kare bu bütçenin yaklaşık 60 katıdır. Ortalama FPS tek başına bu problemi güvenilir şekilde göstermez.

Şunları ayrı ayrı ölç:

- Gerçek `requestAnimationFrame` aralıkları (frame pacing), CPU update/render süresi, GPU süreleri (destekleniyorsa timestamp query, değilse açıkça N/A).
- Median, P95, P99, maksimum frame time, 1% low FPS (hesaplama yöntemi belirtilerek), 33.3/50/100/250/500 ms üzerindeki hitch sayıları.
- Kamera konumu, nesne/prototip/type ID, view/pass, önceki ve yeni LOD, visibility ve streaming cell değişimleri.
- Warmup enqueue/start/complete/error; queue latency, coverage, cache hit/miss; render ve compute pipeline create olayları.
- Buffer allocation/upload (adet ve bayt), texture decode/upload, atlas oluşturma, bind group creation, instance capacity growth, view rebuild, render bundle kayıtları, resource evictions.
- Main-thread long task, GC, physics/collider creation ve procedural generation süreleri.

CPU ölçümü için `performance.mark/measure`, Chrome DevTools Performance kaydı ve mevcut debug/telemetry altyapısı kullanılabilir. GPU pipeline oluşturma olaylarını public API ve mevcut engine hooks üzerinden ölç; gerekirse yalnızca debug/test modunda sınırlı instrumentasyon kullan. GPU timestamp süresinin CPU bloklanmasını doğrudan ölçmediğini unutma. Per-frame GPU readback veya `queue.onSubmittedWorkDone()` beklemesi ekleyerek yeni bir hitch yaratma.

### 4.2 A/B izolasyon sırası

| Test | Beklenen ayrım |
|---|---|
| İlk rota / tekrar rota | Cold-path ile steady-state ayrımı |
| Shadows OFF / ON | Gölge yolunun katkısı |
| Her LOD'u ayrı sabitleme, ardından normal geçiş | İlk görünürlük ve LOD aktivasyonu ayrımı |
| Basit materyal / orijinal materyal | TSL, alpha test, triplanar, wind/WES varyantlarının katkısı |
| Tüm gerekli LOD'ları warmup'ta görünür yapma (debug deney) | Occupied-LOD maskesi nedeniyle eksik coverage olasılığı |
| Gerçek pass warmup OFF / ON | Compile-only ile gerçek pass hazırlığı farkı |
| Streaming OFF / ON, aynı kaynak residency | Streaming/cell yükü ile ilk pipeline kullanımı ayrımı |
| Bundle OFF / ON (desteklenen batch'lerde) | İlk kayıt ve yeniden kayıt maliyeti |
| Billboard/impostor OFF / ON | Atlas ve impostor materyal yolu |
| Physics/collider OFF / ON | Kamera yakınındaki ilk collider oluşturma maliyeti |
| Editor / runtime / production | Host ve editor-only pass farkları |

Her seferinde yalnızca bir değişkeni değiştir. Debug deneyleri üretim düzeltmesi olarak bırakma. Gerekli pass'i kapatarak performans ölçmek, nihai görsel kalite kabulü sayılmaz.

### 4.3 Mevcut ölçüm komutları

İncelenen `package.json` içinde aşağıdaki komutlar mevcuttur. Güncel depoda komutları ve sahne fixture'larını doğrula:

```bash
npm run measure:foliage
npm run measure:forest
npm run measure:gpu-driven
npm run measure:rock-material
npm run measure:streaming
npm run measure:world-builder
npm run smoke:editor:webgpu
```

Mevcut testler bu olayları doğrudan ölçmüyorsa, tekrarlanabilir cold-first-use LOD testi ekle. Önerilen yeni ölçüm komutu `measure:lod-hitch` (henüz mevcut olduğu iddia edilmemektedir). Headless/software backend testi işlevsel doğrulamada faydalıdır, ancak gerçek GPU pipeline hitch kabulü için yeterli değildir.

## 5. Hedef mimari ve kaynak hazırlama sözleşmesi

```mermaid
flowchart TD
    A[Scene load / Streaming prefetch] --> B[CPU asset preparation]
    B --> C[GPU resources: geometry, textures, buffers]
    C --> D[Pipeline preparation: required LOD and pass variants]
    D --> E[Controlled render / compute warmup where required]
    E --> F[Readiness and cache registration]
    F --> G[Publish ready batch or LOD]
    H[Camera movement / LOD request] --> I{Target LOD ready?}
    I -->|Yes| G
    I -->|No| J[Keep ready fallback; queue preparation]
    J --> D
```

Mantıksal olarak kaynak hazırlığı ile görünür aktivasyon ayrılmalıdır. CPU decode tamamlanması, `compileAsync()` promise'inin çözülmesi veya batch mesh'lerinin oluşturulması tek başına tam GPU/render readiness olarak kabul edilmemelidir. Gerçek pass ihtiyaçları ve GPU komut sıralaması doğrulanmalıdır. Bu sözleşme mevcut resource cache ve host warmup sistemine uyarlanmalı, paralel ve gereksiz yeni bir altyapı kurulmamalıdır.

Önerilen durumlar (kavramsal; mevcut isimlere uyarlanabilir): `requested → cpuReady → gpuPrepared → passReady → renderReady → active`, ayrıca `failed`, `cancelled`, `evicted`. İşlerin deduplication, cancellation, hata/fallback ve generation token kuralları olmalıdır.

### 5.1 All-LOD ve pass-aware pipeline prewarming

- Aktif varlık ailelerinin gerçek kullanımda erişebileceği LOD0…LODn ve varsa billboard/impostor varyantlarını belirle.
- Warmup kapsamını tek bir yapay kamera mesafesi ve runtime `occupiedLods()` maskesine bağımlı bırakma. Gerekirse explicit warmup mode, staging mesh'leri veya her gerekli LOD/pass'in kontrollü görünürlüğü kullan.
- Staging sırasında layer, visible, frustum, material, geometry layout, render target formatı ve gerçek pass state eşleşmesini doğrula.
- Main/color pass yanında gerekli shadow pass, GPU cull/indirect compute, depth/cover ve reflection varyantlarını kapsa. Editor-only ve WES kaynaklı varyantlar sadece kullanıldıkları konfigürasyonlarda hazırlanmalıdır.
- `compileAsync()` kullanımını koru ve gerçek shadow/compute kapsamını ölç. Eksik pass varsa gerçek pipeline'ı oluşturan kontrollü warmup veya mevcut backend'in uygun asenkron API'lerini değerlendir. Sadece rastgele dummy render yapmak yeterli değildir; gerçek kullanım ile pipeline descriptor uyumu ölçülmelidir.
- Shadow cascade başına gereksiz pipeline kopyası üretme; eşdeğer varyantlar cache'i paylaşmalıdır. Gerçekten farklı descriptor ve shader variant'larını kapsa.
- Compute için güncel three.js/WebGPU API'lerini ve mevcut host akışını incele. Senkron pipeline çağrılarını körlemesine monkey-patch etme.
- Runtime occupied-LOD culling optimizasyonu ve normal görünürlük filtreleri korunmalı; geçici warmup değişiklikleri hata halinde dahi geri alınmalıdır.

### 5.2 GPU kaynak hazırlığı ve residency

- Geometri attribute/index, storage/indirect buffer, texture/mipmap ve varsa atlas kaynaklarını ilk görünür kullanımdan önce hazırla.
- Asset decode/transcode ve ağır procedural generation işlerini mümkünse worker/build-time yoluna taşı; GPU işlerini gerçek render context ve thread sahipliğine uygun yürüt.
- Aynı prototipin LOD kaynaklarını instance'lar arasında paylaş. Pipeline cache anahtarlarını instance kimliği yerine gerçek shader/geometry/pass descriptor uyumluluğuna göre tasarla; uyumsuz materyalleri zorla birleştirme.
- Buffer capacity growth ve view rebuild sonrasında readiness'in geçerliliğini kontrol et; gereksiz recompile ve churn'ü azalt. Generation değişirken eski ready batch'i uygun olduğu sürece çizilebilir tut.
- Kaynaklar dünya çapında sınırsız resident kalmamalı. Bellek bütçesi, referans sayımı, öncelik, eviction ve tekrar giriş davranışı ölçülebilir olmalı.
- Evicted kaynak tekrar gerektiğinde görünür olmadan önce yeniden hazırlanmalı; pipeline cache hit olsa bile buffer/texture readiness ayrıca denetlenmeli.

### 5.3 Streaming ve frame budget

- Başlangıçta spawn çevresi ve erişilebilir ilk LOD/pass seti hazır olana kadar yükleme ekranı veya kontrollü editör hazırlık aşaması kullan.
- Büyük dünyada kamera konumu, yönü, hız ve LOD eşiklerine göre yaklaşan hücre/prototipleri önceden hazırla. Teleport ve hızlı kamera uçuşuna özel fallback tanımla.
- Hazırlık işlerini önceliklendiren, deduplicate eden ve iptal edebilen mevcut kuyruk üzerinden zaman/bellek bütçesiyle dağıt. Örneğin CPU hazırlık işleri için 1–2 ms/kare başlangıç bütçesi denenebilir; bu değer ölçümle ayarlanmalıdır ve tek bir bloklayıcı driver çağrısını otomatik olarak bölmez.
- Yeni LOD henüz hazır değilse mevcut hazır LOD veya daha kaba hazır temsil kullanılmaya devam etmeli. Yeni nesnede hazır bir temsil yoksa kontrollü streaming/placeholder politikası uygulanmalı; tek kareyi bloklamak varsayılan davranış olmamalıdır.
- LOD hysteresis ve dither geçişi görsel kararlılık için ayrı değerlendirilmeli. Bunlar pipeline first-use hitch'inin yerine geçen çözümler değildir.

### 5.4 Hata ve yaşam döngüsü güvenliği

- Warmup başarısızsa ilgili varyantı hazır sayma; hata kaydı, kontrollü retry ve uygun fallback kullan.
- Batch dispose, sahne değişimi, resource eviction, instance buffer büyümesi veya renderer/device loss sırasında bekleyen işleri iptal et veya geçersiz generation olarak işaretle.
- Geçici staging sahnesi/view/mesh state'i gerçek sahne ışık, gölge, WES ve kamera durumunu bozmamalı; kaynak sızıntısı olmamalı.
- Hazırlık işlemi sırasında yeni view veya mesh oluşturulursa coverage yeniden değerlendirilmeli. `finally` ile mesh geri eklemek, başarı/readiness garantisi olarak kullanılmamalıdır.

## 6. Uygulama planı ve teslim kapıları

| Adım | İş | Çıkış kriteri |
|---|---|---|
| P0.1 | Güncel plan ve kod incelemesi, minimal repro, instrumentation | Cold ve warm test kayıtları; hitch ile eşleşen olaylar |
| P0.2 | Kök neden izolasyonu | A/B kanıtı ve en az bir somut kaynak/çağrı zinciri; hipotezler doğrulanmış/elenmiş |
| P0.3 | Kanıtlanan ana nedenin en küçük güvenli düzeltmesi | All-LOD/pass coverage ve/veya kaynak hazırlığı düzeltilmiş; izole cold test geçer |
| P0.4 | Ortak readiness, streaming ve cache sağlamlaştırması (ölçüm gerekli gösteriyorsa) | Yeni batch, LOD, view ve kaynak büyümesinde güvenli aktivasyon/fallback |
| P0.5 | Regresyon testleri ve gerçek GPU ölçümü | Tek ağaç, tek kaya, forest, streaming, editor/runtime testleri geçer |
| P0.6 | Rapor ve kullanıcı görsel kabulü | Önce/sonra verisi, değişen kodlar, kalite kontrolü, açık riskler ve plan güncellemesi |

İlk üç adım ana odaktır. Büyük mimari genişletmeleri yalnızca ölçüm ihtiyaç gösterirse yap. P0.4 kapsamı, minimal düzeltme ile zaten sağlanıyorsa gereksiz yeniden tasarım yapma. P0.6 tamamlanana kadar sorun kapanmış kabul edilmemelidir.

## 7. Performans ve görsel kabul kriterleri

Aşağıdaki değerler başlangıç için önerilen proje hedefleridir; henüz ölçülmüş sonuç değildir. Referans donanım ve kalite profili P0.1'de sabitlenmelidir. Minimal tek nesne sahnesi ile ağır World Builder sahnesi sonuçları ayrı raporlanmalıdır.

| Metrik | Önerilen hedef (60 FPS referans profili) |
|---|---|
| Steady-state FPS | Yaklaşık 60; mevcut baseline'dan anlamlı gerileme yok |
| Normal kare bütçesi | 16.67 ms |
| P99 frame interval (minimal rota) | ≤ 20 ms |
| LOD aktivasyonuna atfedilen maksimum kare aralığı | ≤ 25 ms hedefi |
| LOD kaynaklı >50 ms hitch | 0 |
| Hazır sayılan LOD'un ilk görünür karesinde beklenmedik yeni pipeline | 0 |
| Hazır sayılan LOD'un ilk görünür karesinde büyük senkron kaynak hazırlığı | 0 |
| Görsel kalite | Onaylı mevcut kalite korunur; yanlış LOD/gölge/culling yok |
| Kaynak yönetimi | Sınırsız cache büyümesi, leak veya sürekli yeniden yükleme yok |
| Başlangıç/streaming maliyeti | Önce/sonra ölçülür; kabul edilebilir bütçe kullanıcı/ekip ile belirlenir |

VSync, OS scheduling ve sürücü etkileri sonucu etkileyebilir. 25 ms hedefi LOD kaynaklı kareye ilişkindir; tüm donanımlarda mutlak garanti değildir. Hedef sağlanamıyorsa ölçüm, cihaz koşulları, neden ve açık kalemler belgelenmeli; hedefler sessizce gevşetilmemelidir.

### 7.1 Zorunlu regresyon senaryoları

- Yeni renderer/device ile tek ağaç ve tek kaya; ilk görünürlük, bütün mevcut LOD sınırları, tekrar rota.
- Aynı prototipin ikinci instance'ı ve yeni materyal/prototip; cache paylaşımı ve beklenmeyen miss kontrolü.
- Foliage ring, far billboard, painted foliage ve tek `forge.plant` aktörü; desteklenen kalite profilleri.
- Gölge/cascade, varsa reflection/depth/cover, WES sezon/ıslaklık varyantları; normal görünüm ile kıyas.
- Kamera uçuşu, hızlı yaklaşma, teleport, hücre boşaltıp tekrar giriş, buffer growth ve view role değişimi.
- Editör ve runtime/production; WebGPU gerçek backend üzerinde ölçüm. Desteklenen WebGL2 fallback için işlevsel regresyon.
- Birden çok cold run (öneri: en az 5) ve her birinin warm tekrarları. Tarayıcı/device cache durumunu kaydet; ortalama içinde tekil hitch'i gizleme.

### 7.2 Test ve rapor formatı

```text
Scenario / scene seed / camera path:
Commit / backend / GPU / driver / browser / resolution / quality:
Cold or warm / cache state / shadows / WES / streaming:
Median / P95 / P99 / max frame interval:
Hitch counts >33.3 / 50 / 100 / 250 / 500 ms:
First-use render / shadow / compute pipeline counts:
Buffer / texture upload bytes, queue durations, rebuild counts:
CPU/GPU timeline evidence and matching event IDs:
Startup time / memory / steady-state FPS / draw counts:
Visual acceptance / remaining risks:
```

Önce ve sonra aynı donanım ve rota ile karşılaştırılmalıdır. Mevcut test altyapısına uygun unit, smoke ve performance testleri eklenmeli; değişikliklerin gerektirdiği proje gate'leri çalıştırılmalıdır. Çalıştırılamayan testler ve nedenleri açıkça raporlanmalıdır.

## 8. Kapsam dışı ve korunacak özellikler

- Ağaç ve kaya poligonlarını, foliage yoğunluğunu veya gölge kalitesini kalıcı olarak düşürmek.
- LOD, GPU-driven culling veya render bundle optimizasyonlarını kanıtsız şekilde kalıcı kapatmak.
- Procedural Vegetation üretim mimarisini, World Builder'ı veya render host'u baştan yazmak.
- Tüm dünyanın bütün olası materyal varyantlarını koşulsuz GPU belleğine yüklemek.
- PG3b octahedral impostor üretim algoritmasını bu iş içinde yeniden tasarlamak.
- three.js vendor kodunu doğrudan ve kalıcı olarak patch etmek; gerekliyse önce minimal upstream repro ve sürüm uyumluluğu değerlendirilmelidir.

Yeni octahedral impostor, voxel veya diğer uzak temsil biçimleri gelecekte aynı readiness sözleşmesini kullanmalıdır. İlgili varyantlar ilk görünür kullanımda yeni bir hitch yaratmamalıdır.

## 9. Claude/Codex uygulama talimatı

> ForgeWebGPU'da kullanıcı tarafından bildirilen first-use LOD stutter sorununu P0 olarak ele al. Önce güncel `docs/planned` belgelerini, repo kurallarını ve gerçek render host/warmup akışını incele. Bu dokümandaki kaynak kodu gözlemlerini hipotez kabul et ve güncel HEAD üzerinde doğrula.
>
> Tek bir procedural ağaç ve tek kaya ile deterministik cold/warm repro oluştur. İlk görünürlük, LOD değişimi, shadow/compute pipeline yaratımı, GPU upload, batch/view rebuild ve streaming olaylarını frame time ile ilişkilendir. Mevcut warmup kuyruğunun bütün gerekli LOD ve pass'leri hazırlayıp hazırlamadığını ölç; özellikle `prewarmGpuBatch`, `occupiedLods`, `ctx.prepare`, shadow pass ve GPU buffer/texture readiness arasındaki etkileşimi incele.
>
> Kök nedeni kanıtladıktan sonra en küçük güvenli düzeltmeyi uygula. Mevcut render ve resource mimarisini kullan; gerekli olmadıkça yeni alt sistem yaratma. Hazır olmayan LOD'un görünür karede ağır hazırlık yapmasını engelle, uygun ready fallback ve budgeted prefetch kullan. Görsel kalite, gölgeler, LOD/culling ve steady-state performans korunmalı. Kalıcı kalite azaltma ile problemi maskeleme.
>
> Mevcut testleri genişlet ve gerçek WebGPU donanımında cold-first-use ölçümü yap. Önce/sonra frame-time dağılımı, maksimum hitch, pipeline miss, upload/rebuild sayaçları, başlangıç zamanı ve bellek sonuçlarını raporla. Bir performans hedefi karşılanmadıysa veya test çalıştırılamadıysa bunu açık yaz. Güncel proje planında ilgili P0 kapısını ve PG3b bağımlılığını kaydet. Kullanıcı görsel kabulü olmadan işi tamamen kapatma.

## 10. Referanslar ve doğrulama notu

### Depo kaynakları

- [Forge-WebGPU — main](https://github.com/emrtrn/Forge-WebGPU/tree/main)
- [package.json — three.js sürümü ve mevcut test komutları](https://github.com/emrtrn/Forge-WebGPU/blob/main/package.json)
- [4fd97dd — foliage/plant pipeline prewarm](https://github.com/emrtrn/Forge-WebGPU/commit/4fd97dd351154eb9372d8ef14d7da2be2aa7d45d)
- [92bfd6c — occupied LOD draw skipping](https://github.com/emrtrn/Forge-WebGPU/commit/92bfd6c89dbf3f6bf9d70c98fda915848ac5835c)
- [prewarmBatch.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/gpu/prewarmBatch.ts)
- [gpuDrivenBatch.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/gpu/gpuDrivenBatch.ts)
- [foliageBatches.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/foliage/foliageBatches.ts)
- [instanceTiles.ts](https://github.com/emrtrn/Forge-WebGPU/blob/main/src/render/gpu/instanceTiles.ts)

### Uygulamada kontrol edilecek teknik başvuru kaynakları

- [Three.js WebGPURenderer dokümantasyonu](https://threejs.org/docs/#api/en/renderers/webgpu/WebGPURenderer)
- [WebGPU spesifikasyonu](https://www.w3.org/TR/webgpu/)
- [MDN — GPUDevice.createRenderPipelineAsync](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createRenderPipelineAsync)
- [MDN — GPUDevice.createComputePipelineAsync](https://developer.mozilla.org/en-US/docs/Web/API/GPUDevice/createComputePipelineAsync)
- [Chrome DevTools — Performance](https://developer.chrome.com/docs/devtools/performance/)

Bu doküman önceki kaynak kodu incelemesi ve kullanıcının yeniden üretim gözlemlerine dayanarak hazırlanmış bir teşhis/uygulama planıdır. Motor bu doküman hazırlanırken çalıştırılmamış, profiler kaydı alınmamış ve kod değiştirilmemiştir. Harici API başvuruları uygulama esnasında kurulu three.js sürümüyle karşılaştırılmalıdır. Kök neden kesinleşmeden hiçbir hipotez tamamlanmış hata düzeltmesi olarak sunulmamalıdır.
