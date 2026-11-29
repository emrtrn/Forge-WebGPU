# Faz 6 — Oyun runtime'ı ve araçlar (arşiv)

**Kapandı:** 2026-11-29 (kullanıcı kararı). [Yeniden inşa planından](../planned/FORGE_WEBGPU_REBUILD_PLAN.md)
kapanışta taşındı; planda kısa özet, devredilen işler ve §11 ilerleme kaydı
kalır. Kararların kendisi [mimari raporda](../planned/FORGE_WEBGPU_ARCHITECTURE.md)
(§4.7). Taşınan ve yeniden yazılan her modül [taşıma günlüğünde](../PORT_LOG.md)
(§2). Bölüm numaraları plana, "mimari §…" rapora göndermedir.


**Uygulama durumu (2026-11-29).** Kullanıcı kararıyla 6a, W8–W9 sürerken
başladı. Host Rapier WASM'i World kurulmadan önce hazırlar. W8 gelene kadar
araç boyalı terrain katmanının mevcut yüzey örnekleyicisini okur.

| Alt faz | Uygulanan ve doğrulanan | Açık |
|---|---|---|
| **6a ✓** | World'de şemalı collider, Blocking Volume, model sidecar, yol ve terrain çarpışması, ışın ve şekil sorguları, girdi, saat ve koddan davranış. Ortak Ignore / Overlap / Block profilleri, temas ve darbe olayları, checkpoint'e alınabilen aktör çarpışması, davranış zamanı ve hücre yaşam döngüsü doğrulandı. Fizik alt sistemi çözülmüş gövdeleri alıyor. `?debug` CPU kare yakalama ve zaman kontrolleri çalışıyor. Canlı G8 gerçek WebGPU'da üç referans sahnede geçti, en büyük fark 2,93 mm | — |
| **6b ✓** | Kalıcı Player Start, World'e bağlı Forge karakter çözücüsü, kamera/spring arm ve kamera uzayında view model (`forge.viewModel@1`). World Settings Game Mode seçimi Play'de uygulanır. Starter TPS pilotu Player Start, takip kamerası ve dört animasyon klibiyle açılır. FPS Sandbox'ta temel hareket, hitscan ve `/fps-pilot/` üretim açılışı doğrulandı. Kullanıcı Faz 6b görsel kabulünü onayladı. Kullanıcı oynanış testini yaptı ve onayladı | — |
| **6c ✓** | World checkpoint, şemalı widget ve HUD yerleşimi, tema, yerelleştirme, dünya widget'ı, açılış ilerlemesi ve 3B ses. Starter TPS blend space, WebGPU iskelet hız tamponu ve TRAA, Particle Effect önizlemesi ve sprite atlası, Starter yağmur klibi ve checkpoint üretim akışı doğrulandı | — |
| **6d ✓** | World araç bileşeni, giriş/çıkış, tekerlek çizimi, motor sesi, temas yüzeyi, şemalı sürüş ayarları ve spline AI. Starter Vehicle Pilot gerçek WebGPU ve WebGL2'de doğrulandı | Canlı hava profili Faz W W8, Ridgebound kopyası Faz 6 ortak kapısı sonrası |
| **6e ✓** | Collider tabanlı Recast/Detour, Navigation Volume düzenleme ve editör önizlemesi, algı servisi, animasyonlu Scout ve RTS alt dizin build'i. K4/K11 ölçüldü ve üretim politikası uygulandı. Chrome ve Edge WebGPU ile doğrulandı | — |

Eski `EngineApp` ve `SubsystemRegistry` döngüsü kaldırıldı. Öz-testi World'de
kurulum, grup içi sıra ve ters kapanış sırasını doğruluyor. Geçiş test
yardımcıları ve bunları koruyan katman kuralı hâlâ kullanılıyor.
Oyun görünümündeki `?debug` paneli **Frame cost** ile bir sonraki tamamlanan
karenin CPU dökümünü gösterir. World alt sistemleri ve çizim hazırlığı ölçülür.
Davranış testleri olay ve mesaj işleyicilerini doğrudan kodda kaydediyor.
`forgeBindings.ts` test köprüsü kaldırıldı.

**6a alt faz kapısı.** Hücre boşaltılırken `EndPlay` tamamlanır ve kalıcı
bileşen alanları bundan sonra kaydedilir. Geri yüklenen aktörün `BeginPlay`,
tick ve mesaj davranışı World'de sınandı. Fizik alt sisteminin eski `Entity`
girişleri kaldırıldı. Eski fixture dönüşümü test yardımcısında duruyor.
`?debug` duraklatma ve `0.5x` ile devam Starter/Chrome WebGL2'de sınandı.
Odaklı kapanışta 70 test, fizik geçişinde 145 test ve katman denetimi geçti.

Eski davranış paketinde 11 referans kontrolü var. World durum için şemalı
alanları, silme ve doğurma için aktör yaşam döngüsünü, fizik darbesi ve
çarpışma için `PhysicsServiceKey`'i kullanır. Eski görünürlük, dinamik
ebeveynlik, birleşik aktör hızı ve karakter fırlatma komutları oyun oynanışı
ve sunum kapsamı değerlendirilirken ele alınacak. Geçiş yardımcılarının ve
legacy modüllerinin tamamının kaldırılması Faz 6 ortak kapısında duruyor.

Faz 6 için ertelenen beş Forge A kontrolü yeni World ve widget sözleşmelerinde
yeşil. TSV'de Faz 6 satırı kalmadı (A 996 / 1.021).
Ridgebound kopyası kapıdan sonraki iş (K8).

**K4/K11 ilk tarayıcı ölçümü.** R1'de FPS pilotunun alt dizin build'i
Chrome 157 ve Edge 158'de gerçek WebGPU ile açıldı. Chrome'un zorlanmış
WebGL2 test kipi de açıldı. 1280×720, sabit sahnede 120 `requestAnimationFrame`
aralığının medyanı / p95'i üç koşuda da yaklaşık 16,7 / 16,8 ms.
Playwright Firefox 151 iki backend'de de canvas açtı ancak hazır sinyali
ölçüm penceresinde gelmedi. Windows Playwright WebKit WebGL2 ile açıldı
(17 / 20 ms). Safari macOS/iOS ve compute ağırlıklı sahnelerin maliyeti açık.

**K4/K11 Faz 6e ölçümü (2026-11-29).** R1'de (RTX 3060, sürücü 610.60)
`/rts-6e/` üretim paketi kapsam uygulanmadan önce başlıklı tarayıcılarda
1280×720, DPR 1 ve sabit `high` profille çalıştırıldı. Kare aralıkları oyun açık ve Scout
dururken üç saniye boyunca `requestAnimationFrame` üzerinden ölçüldü.
Her koşuda oyun hazır sinyali verdi ve Scout'un dünya etiketi rota
başlatılınca hareket etti. Recast worker'ı ve Scout modeli taban yolundan
yüklendi. Kaynak ve tarayıcı hatası görülmedi.

| Tarayıcı | Kip | Backend | Hazır (sn) | Kare medyan / p95 (ms) |
|---|---|---|---:|---:|
| Chrome 157.0.8103.81 | Varsayılan | WebGPU | 0,97 | 16,70 / 17,40 |
| Chrome 157.0.8103.81 | Zorlanmış | WebGL2 | 1,12 | 16,70 / 17,40 |
| Edge 158.0.4370.45 | Varsayılan | WebGPU | 2,10 | 16,70 / 17,00 |
| Playwright Firefox 151.0 | Varsayılan | WebGPU | 2,66 | 16,66 / 16,68 |
| Playwright Firefox 151.0 | Zorlanmış | WebGL2 | 2,32 | 16,66 / 16,68 |
| Windows Playwright WebKit 26.5 | Varsayılan | WebGL2 | 1,94 | 19,00 / 27,00 |
| Windows Playwright WebKit 26.5 | Zorlanmış | WebGL2 | 1,93 | 19,00 / 25,00 |

Compute maliyeti ayrı bir deneyde ölçüldü. Chrome 157, 1920×1080, DPR 1,
`high` ve aynı RTS kamerasıyla sabit tohumdan üretilen sekiz MeadowGrass
batch'i kuruldu. İki arka uçta yerleşimler, gölgeler ve culling mesafeleri
aynıydı. Her yükte 30 ısınma karesi ve 60 Hz adımlı 120 ölçüm karesi alındı.
`cull` CPU süresi GPU komut hazırlığını veya WebGL2'de CPU ayıklamasını
içerir. WebGL2 koşusunda GPU timestamp örneği yoktu.

| İşlenen / ana görünümde çizilen örnek | WebGPU CPU kare p95 | WebGL2 CPU kare p95 | WebGPU / WebGL2 cull CPU p95 | WebGPU compute p95 |
|---|---:|---:|---:|---:|
| 0 / 0 | 2,70 ms | 2,30 ms | 0,20 / 0,20 ms | 0,00 ms |
| 1.640 / 233 | 3,20 ms | 3,90 ms | 1,00 / 1,60 ms | 0,13 ms |
| 32.800 / 4.167 | 5,30 ms | 22,20 ms | 1,70 / 17,70 ms | 0,20 ms |

32.800 örnekte WebGL2'nin CPU kare p95'i tek başına 60 Hz bütçesini aştı.
Önceki 20.000 şehir parça-örneği deneyinde de CPU ikizinin hazırlık p95'i
16,50 ms idi. [Şehir ham ölçümü](../reference/measurements/2026-11-19T07-08-40-218Z-city-s12-webgl2-cpu.json).
Yeni deneyde çalışma ağacındaki çizim değişiklikleri de yüklüydü ve iki
arka uç aynı kaynakla ölçüldü. Ham kayıtlar yerelde
`.forge-cache/phase6e/{browser-matrix,compute-pair}.json` altında.

Firefox sonucu Playwright dağıtımı ve R1 ile sınırlı. macOS/iOS Safari ve
hedef oyuncu kitlesinin cihaz dağılımı ölçülmedi.

**6c alt faz kapısı (2026-11-29).**

- **Animasyon.** Starter TPS, yatay yer değiştirmeden ölçülen ve yumuşatılan
  hızla durma, yürüme ve koşma kliplerini harmanlar. Havada zıplama klibi
  kullanılır (SDK 0.1.24, `365194d`). WebGPU testi kemik hareketini
  `RG16F` hız tamponundan okudu ve klip ağırlığı değişirken oynatma zamanının
  korunduğunu doğruladı (`946c7af`). Starter TPS Play testinde TRAA ve hız
  tamponu etkinken yürüyüş, koşu, zıplama ve iniş geçti. Oynanış WebGL2'de
  de geçti (`7a834aa`).
- **Partikül.** Particle Effect genel asset editöründe canlı önizlenir.
  `.effect.json` isteğe bağlı sprite atlasını üst soldan satır sırasıyla
  örnekler. Önizleme ile sahne aynı örnekli sprite çizimini kullanır.
  WebGPU ve WebGL2 testinde atlas renkleri, kayıt ve hazır ayarı geri alma
  doğrulandı (`677e019`, `2a77b77`).
- **Ses.** Starter paketindeki `AM_Fine_Rain_Loop.wav`, Lumina SFX v1.5.0
  `fine-drizzle-loop` tarifinden çevrimdışı üretildi. Kaynak ve ses lisansı
  asset metadatasında. Chrome Web Audio dosyayı çözdü, yağmur başına bir
  döngü başlattı ve hava açılınca durdurdu. World testi şiddetle ses düzeyi
  değişimini doğruladı (`125d216`).
- **UI ve checkpoint.** HUD önizlemesinde sağ üst çapaya göre sürükleme,
  geri alma, yineleme ve kayıt WebGPU ve WebGL2'de geçti (`fc114fb`).
  Starter üretim smoke'u alt dizinden açılışı ve checkpoint yazma, geri
  yükleme ve silmeyi doğruladı. Katman, SDK, tip ve asset denetimleri geçti.

**6d alt faz kapısı (2026-11-29).**

- `VehicleEntryKey` (SDK 0.1.25) karakterden yakındaki oyuncu aracına kontrolü devreder. Çıkışta fren uygular, zemini ve ayakta durma boşluğunu sorgular. Yan kapılar ve arka çıkış kapalıysa oyuncu araçta kalır. Araç kaldırılırsa kontrol karaktere döner (`1dcaf6c`).
- `forge.vehicle/1` ve genel asset editörü direksiyon eğrileri, aktarma, aerodinamik ve motor sesi ayarlarını destekler. Tekerlekler çoğaltılabilir ve aynalanabilir. Mevcut varlıkların varsayılan sürüşü korunur (`8ef6549`).
- `forge.vehicleAiDriver@1`, atanan spline'ı fizik girdileriyle izler, açık rotanın sonunda park eder ve oyuncu devralınca sürüşü bırakır (`775bd2e`).
- Starter Vehicle Pilot, kalıcı Player Start, araç sınıfı, tekerlek süspansiyon rampası, sert ve düşük tutuşlu boyalı terrain ile Lumina SFX motor döngüsünü birlikte açar (`6f36250`). Başlıklı Chrome gerçek WebGPU ve Chrome WebGL2 sürüş, tekerlek hareketi, motor sesi ve inme testlerini geçti. Tekerlek çoğaltma, aynalama, geri alma ve kayıt iki backend'de doğrulandı. World testinde boyalı düşük tutuş patinajı artırdı ve ivmeyi düşürdü.
- Analog direksiyon ve pedallar mevcut girdi eksenlerini kullanır. Starter sürüş kipi daha uzun bir spring arm ile aracın yönünü takip eder. Klavye, tarayıcıda simüle edilen analog direksiyon ve ayrı araç kamerası iki backend'de doğrulandı (`7069d7e`).

Faz 6 ortak kapısı bu kayıt sırasında açıktı. Canlı hava profili Faz W W8'de araç temasına bağlanacak.

**6e navigasyon, animasyon ve dağıtım (2026-11-29).**

- `navigation.spec.ts` Navigation Volume ekleme, boyutun kaydı, Recast
  önizlemesinde zemin collider'ının kapatılması ve Geri Al akışını WebGPU
  ve WebGL2'de piksel örneğiyle doğruladı (`25dcd0f`). Recast, algı ve
  collider bağlantısı için 48 odaklı test geçti.
- Scout, Recast rotasında hareket yönüne döner ve ölçülen hızıyla yürüme
  ve bekleme kliplerini harmanlar. `rtsScout.spec.ts` gidiş ve dönüşü, duvar
  açıklığını, kemik hareketini ve etiketi iki çizim yolunda doğruladı
  (`acc88a6`).
- `forge build --project samples/rts --base /rts-6e/` çıktısı
  `verify:dist --strict` ve `verify:build` denetimlerinden geçti. Statik
  paketten Scout modeli ve Recast worker'ı yüklendi, rota başladı ve istekler
  yayın taban yolu içinde kaldı.
- Kullanıcı K4/K11 kapsamında masaüstü Chrome ve Edge ile WebGPU'yu onayladı
  (`46bd0f1`). WebGL2 `?forceWebGL` ile seçilen etiketli test kipidir.
  Firefox aday olarak kalır. Güncel RTS paketi başlıklı Chrome ve Edge'de
  WebGPU ile açılıp rota başlattı. Playwright Firefox destek ekranını
  gösterdi. Üretim testleri adaptör bulunamadığında WebGL2 bağlamı
  oluşturulmadığını ve açık test kipinin çalıştığını doğruladı.
  Beş üretim testi, 19 boot/rozet testi ve gerçek WebGPU Navigation Volume
  testi geçti.

#### 6b karakter hareketi: Forge çözücüsüne geçiş (2026-11-28)

**Başlangıç durumu.** FPS Sandbox'ta düz zeminde takılma bildirildi. Önceki
`capsuleSweep.ts`, yatay ve dikey hareketi aynı Rapier kapsül sorgusunda
işliyor ve temas boyunca en çok dört sorguyla kaymayı deniyordu. Basamak ve
yere yapışma desteği yoktu. Zemin birleşimi olası neden olarak incelendi.
Düz pilot rotasında gerçek WebGPU'da ve başsız iki collider denemesinde
takılma yeniden üretilemedi. Forge WebGL'in karakter çözücüsü 2b'de
taşındı (`characterMovementSubsystem.ts`, `characterCollision.ts`,
`verticalMotion.ts`, `planarMovement.ts`, `uphillSlowdown.ts`, `slopeSurface.ts`;
67 Forge kontrolü yeşil, PORT_LOG), ama World'e bağlanmadı. Forge'da FPS ve TPS
yürüyüşü bu çözücüyle sorunsuzdu.

**Araştırma (2026-11-28).**

- *FPS Sandbox referansı (Golden Hour):* fizik kütüphanesi yok. Oyuncu kutusu,
  eksen hizalı kutulardan oluşan dünyada X, Y ve Z ayrı ayrı küçük adımlarla
  çözülüyor (yatay 0,2 m, dikey 0,45 m). Basamakta kaldırılıp yeniden
  deneniyor, sonra yere yapıştırılıyor. Eğim, döndürülmüş model ve terrain
  yok; bu yüzden olduğu gibi bizim level'lara uymuyor. Forge'un çözücüsü aynı
  yaklaşımın üçgen zemin, terrain ve eğim destekli biçimi.
- *Açık kaynak:* sağlam FPS hareketi iki yaklaşımla kuruluyor. (1) Önce hareket
  ettir, sonra kapsülü üçgenlerden dışarı it (three-mesh-bvh
  `characterMovement`, `hh-hang/three-player-controller`, BVHEcctrl). (2) Çarp,
  yüzey boyunca kay, basamağı çık, yere yapış (Rapier
  `KinematicCharacterController`, Jolt `CharacterVirtual`, Quake III
  `bg_slidemove`). Birinci gruptakiler three'ye bağlı; motorun hareket kodu
  three'siz ve Rapier'li, bu yüzden motora olduğu gibi giremez.
- *Rapier'in karakter denetleyicisi:* kurulu 0.19.3'te var (basamak, yere
  yapışma, eğim). Önceki oturumun tek sahnelik denemesinde düz zeminde ve duvar
  boyunca takılmadı; düz zeminde hız kaybı bildirimleri açık. Yedek olarak
  tutuluyor.

**Karar.** Forge çözücüsü `CharacterMovementService`'in arkasına bağlandı ve
`capsuleSweep.ts` kaldırıldı. FPS Sandbox ve Starter TPS aynı
`move(actor, input, dt)` sözleşmesini kullanıyor. FPS Sandbox, doğurduğu
piyonun basamak değerini 0,42 m olarak veriyor. Hareket algoritmaları ortak
çözücüde, FPS'e özgü kipler oyun tarafında (Faz 6 kararı 3).

**Adımlar.**

1. **Hareket sorgusu.** Physics özelliği (`src/features/physics/runtime.ts`)
   kendi `PhysicsSubsystem`'inin `PhysicsQuery`'sini motor içi bir servis
   anahtarıyla sunar: yakındaki statik engelleyici AABB'leri, zemin üçgenleri,
   collider yarı boyutları. SDK'ya girmez; yalnız `src/gameplay` okur.
   Karakterin kendi collider'ı ve çarpışması kapalı aktörler sorgudan düşer.
2. **Aktör başına adım.** `CharacterMovementSubsystem.update`'in tek karakterlik
   gövdesi (`updateRuntime`, `updateVertical`, engelleyici ve zemin
   yardımcıları) legacy `Entity` ve `ActionMap` olmadan çağrılabilir hâle
   gelir. Giriş: dünya uzayında yön, hız, zıplama, yer çekimi, kapsül, şemalı
   hareket değerleri. Çıkış: yeni ayak konumu, yerde mi, tavana çarptı mı, hız.
   Gövdeler taşınır, değiştirilmez; Forge'un 67 kontrolü aynı kalır ve yeşil
   kalır. Legacy okuyucular (`readCharacterMovementComponent`,
   `resolveCharacterCapsule`) bu yolda şemalı `forge.characterMovement@1`
   alanlarına bırakılır (6a kuralı: bağlanan alt sistemin legacy okuyucusu
   şemaya geçer).
3. **Servis bağlantısı.** `createCharacterMovement`, `sweepCapsule` ve
   `capsuleGrounded` yerine 2. adımı çağırır. Hücre ve terrain hazır değilken
   hareketi tutan mevcut kapı Forge'un `canOccupy` seçeneğine verilir.
   Çömelmeden kalkma denetimi (`capsuleCanStand`, yukarı küre sorgusu) kalır,
   `movement/`'ta küçük bir yardımcıya taşınır. Yazım yine `ActorMotionKey`
   üzerinden. `capsuleSweep.ts` silinir.
4. **Şema alanları.** `forge.characterMovement@1`'e Forge'un değerleri
   varsayılanlarıyla eklenir: `maxStepHeight` (0,45 m), `maxStepDown`
   (0,5 m), `maxSlopeAngleDeg`. FPS Sandbox kendi değerini verir (basamak
   0,42 m). Ekleme şema sürüm kuralına göre yapılır. `CharacterMotion`'a
   yalnız ekleme yapılırsa (ör. hız, duvara çarptı) `sdk:snapshot` ve
   CHANGELOG girdisi aynı commit'te. Coyote süresi ve zıplama tamponu oyunun
   işi olarak kalır; servis "zıplama kabul edildi" bilgisini döndürmezse
   oyunda yazılamaz. Bu bilgi gerekirse çıktıya eklenir.
5. **Doğrulama.** Forge'un hareket kontrolleri, servis testi ve şu yeni
   regresyon testleri: iki ayrı collider'ın birleştiği düz zeminde 10 sn
   yürüyüşte hız kaybı yok; 0,42 m basamak çıkılır, 0,6 m çıkılmaz; duvara 45°
   yürürken duvar boyunca kayar; alçak tavan altında ayağa kalkılmaz.
   `npm run check:projects`. Kabul oynanarak, başlıklı gerçek WebGPU'da
   kullanıcıda: FPS Sandbox ve TPS pilotunda kesintisiz düz yürüyüş, duvar
   boyunca kayma, basamak ve eğim, zıplama, alçak geçitte çömelme.

**Uygulama kaydı.** Motor sorgusu `a14be60`, tek aktör adımı `dbba5ff`, Play
bağlantısı `56e765e`, şema alanları `93c19ed`, FPS Sandbox 0,42 m ayarı
(`FpsSandbox` deposu) `bd22512`, hareket regresyonları `96260de`. 107 odaklı
test ve kayıtlı dört projenin `check:projects` denetimi geçti. Başlıklı
Chrome'da gerçek WebGPU ile FPS Sandbox'ta düz yürüyüş, zıplama, alçak
geçitte çömelme ve geçitten sonra ayağa kalkma görüldü. Starter TPS pilotunda
yürüyüş, zıplama ve koşu geçti. Basamak sınırı, birleşim ve duvar kayması
başsız World regresyonlarında doğrulandı. Kullanıcı oynanış kabulü açık.

**Görsel kabul (2026-11-29).** Kullanıcı Faz 6b görsel kabulünü onayladı.
Starter TPS pilotu ve FPS Sandbox view model için görsel kabul tamamlandı.

**Oynanış kabulü ve faz kapanışı (2026-11-29).** Kullanıcı Faz 6'yı test etti,
onayladı ve fazın kapanmasını istedi. Yukarıdaki kayıtlarda "açık" geçen
oynanış kabulü bununla kapandı. İşaretsiz kalan kutular yapılmadı: oyun çatısı
modları, `src/engine/testing/` ve `src/engine/legacy/` silinmesi, Ridgebound
pilotu. Faz, bütün kutular işaretlenmeden kullanıcı kararıyla kapandı; bu
işler planın Faz 6 özetinde devredilen iş olarak duruyor.

**Geometri ve yedek.** Forge çözücüsü statik engellerin AABB'lerini kullanır.
Döndürülmüş kutular ve dikey mesh üçgenleri için mevcut X/Z izdüşümü de
hesaba katılır. Karmaşık engellerde veya rampalarda kabul sorunu görülürse
Rapier `KinematicCharacterController` aynı servis arkasında değerlendirilebilir.

**Oyun tarafı.** Taktik koşu ve dayanıklılık, kayma, dalış, tırmanma
(mantle), yüzüstü ve su FPS Sandbox M3'te bu servisin üstüne yazılır. Golden
Hour'un paketi örnek alınır (FPS Sandbox planı §2, §3.1).

**Faz 6 dökümü (2026-11-19).** Fazı 6 olan 59 envanter satırı (`PORT_LOG` §1),
ertelenen 5 A (`npm run port:forge-tests`, TSV `deferred` `6`). Mevcut durum: alt
sistemlerin three'siz kodu 2b'de taşındı (`src/engine` altında, test dışı satır:
physics 8.755, behavior 2.077, movement 2.106, navigation 1.635, ui 1.516, audio
1.515, vfx 1.190, persistence 573, input 299, perception 217, loading 212, camera
152, animation 128, time 106), ama hiçbiri World'e bağlı değil; testleri
iskeleyle (`src/engine/testing/`, 1.098 satır, 20 test dosyası import eder)
tick'lenir, okudukları bileşenler eski biçimde (`src/engine/legacy/`, 984 satır,
`src/engine` altında 89 dosya import eder: physics 23, terrain 15, worldbuilder
20, environment 8, behavior 6, navigation 5, movement 3, ötekiler 9). `src/gameplay`
yok (katman kuralı var). Hazır olan: `defineGameModule`, `defineSubsystem({
inEditor })`, `spawnActors` / `destroyActors` (2a), `defineSaveState` (2b), terrain
heightfield collider ve G8 eşleşmesi (5a). Kod satırları alt fazın dökümünde
kesinleşir.

| Alt faz | INV | Ertelenen A | Kapı |
|---|---|---|---|
| **6a Runtime temeli** | F12, D43, D06, E13, A17, F11, F31, F16, D48, F23 | — | Alt sistemler World'de `defineSubsystem` ile; Rapier World'de (statik çarpışma, terrain heightfield, `collision.convex`, ışın / şekil sorgusu); iskeleyle tick'lenen testler World'de yeşil; bağlanan alt sistemin legacy okuyucusu şemaya geçmiş |
| **6b Oyuncu** | D25, D02, F13, D49, D52, D53, F05, F06, F09, D47, D26, D27, A19 | 4 (Player Start / varsayılan piyon) | `src/gameplay` açık; boot ve playflow smoke'ları; FPS Sandbox M1'in karakter kısmı (bakış, yürüme, zıplama, çömelme, hitscan) SDK'dan çalışıyor |
| **6c Sunum** | E07, D41, E18, G23, C04–C06, F30, G22, D45, E19, C09, F17, E14, H21, F19, E22, D24, F22, F20 | 1 (starter kayıt arayüzü) | Skeletal mesh MRT / hız vektörü sözleşmesiyle; TSL partikül; 3B ses; oyun UI'ı ve HUD yerleşim editörü; checkpoint smoke'u |
| **6d Araçlar** | D56, D57, D28, C16, E20, F27, F07 | — | Araç terrain üstünde sürülüyor (5a terrain'i); tekerlek görseli, motor sesi, yüzey tepkisi |
| **6e AI ortamı ve dağıtım** | F14, D07, A18, B14, G28, F15, F10, H15, H16 | — | Recast / Detour + nav volume + önizleme; algı; `game-starter` (+ `samples/` altında rts örneği); oyun projesi build'i, `build-record`, `verify:build`, `verify:dist --strict`; K4 / K11 ölçümü ve kararı |

Sıra: 6a → 6b; sonra 6c ∥ 6d (ayrı oturumlar); 6e'nin nav kısmı 6a'dan, AI
karakter animasyonu (F15) 6c'den, build hattı 6a'dan sonra herhangi bir zamanda.
5d bu fazla paralel yürür (plan §5). Faz kapısında `src/engine/testing/` ve
`src/engine/legacy/` iki katman kuralıyla silinir; Ridgebound pilotu kapıdan
sonra.

**Faz 6 kararları (kullanıcı, 2026-11-19; hepsi öneri olduğu gibi; mimari v1.71
§4.7):**

1. *Bölme ve sıra:* yukarıdaki 6a–6e; her alt fazın ayrıntılı dökümü ve
   kararları kendi başında alınır.
2. *Pilotlar:* karakter / kamera / girdi / fizik kutularının pilotu FPS Sandbox
   (`Games/FpsSandbox`, yerel listede kayıtlı; oyunun planında D1); araç
   tarafının pilotu Ridgebound kalır (K8). Faz kapısı ikisini de görür.
3. *Birinci şahıs:* motor genel parçaları verir (kapsül hareket sorgusu, birinci
   şahıs kamera kipi, view model); FPS'e özgü hareket ve silah kuralları oyunda.
   Motora hazır "FPS kipi" konmaz (oyunun planında D2).
4. *Player Start:* kalıcı katmanda, hücre akışına girmez; doğuş hücreler
   yüklenmeden çözülür. İçe aktarıcı ve World Builder Player Start'ı kalıcı
   katmana yazar (özelliği 6b'de).
5. *UI widget editörü (K12'nin açık maddesi):* widget'lar şemalı JSON kalır ve
   genel veri editöründe önizlemeyle düzenlenir; önizlemede HUD yerleşimi
   (anchor ve konum sürükleme) eklenir. Tam görsel tasarımcı yok. Oyun HUD'u ve
   menüleri `engine/ui` widget'larıyla (oyunun planında D3). 6c'de.
6. *K4 / K11:* 6e ölçümünden sonra kullanıcı masaüstü Chrome ve Edge'de
   WebGPU'yu onayladı (2026-11-29). WebGL2 açıkça seçilen test kipidir.
   Firefox aday olarak kalır.

- [ ] Runtime alt sistemleri (bugünkü capability modülleri), oyun çatısı
      (`gameplay` katmanı: bugünkü `src/game`'in yeniden kullanılabilir kısmı —
      TPS / araç / RTS modları, kamera yöneticisi, takip kamerası, spring arm),
      koddan kayıtlı davranışlar (betik yüzeyi yok, K12), input
      (`engine/input`), karakter hareketi + kamera, Player Start, Rapier fizik,
      ses (kod kütüphanesi; ayarları şemalı veri, A13), oyun UI'ı (`engine/ui`:
      widget, bağlama, tema, yerelleştirme, dünya widget'ı), yükleme ilerlemesi
      (`engine/loading`), save-game, algı (`engine/perception`) + Recast/Detour
      nav. AI mantığı oyun kodunda; BT / State Tree / EQS / Blackboard / Smart
      Object, diyalog, ragdoll, hareketli platform, spline takipçisi, portallar
      yok (K12).
- [ ] Taşınan alt sistemler (`src/engine/subsystem.ts` biçimi) özellikleriyle
      World'e `defineSubsystem` üzerinden bağlanır; iskeleyle tick'lenen
      testleri World'e çevrilir; `src/engine/testing/` ve
      `engine-testing-is-test-only` kuralı silinir (2b iskele kararı).
      Alt sistemler şemalı bileşenlerden okur; `src/engine/legacy/` ve
      `engine-legacy-stays-in-engine` kuralı silinir (2b geçiş kararı).
- [x] **UI widget editörü (K12, karar 2026-11-19):** widget'lar şemalı JSON,
      genel veri editöründe önizlemeyle; önizlemede HUD yerleşimi (anchor ve
      konum sürükleme). Tam görsel tasarımcı yok (Faz 6 kararı 5, 6c).
- [x] Skeletal mesh ve animasyon: skinning'li mesh'in WebGPU'da çizimi (MRT /
      hız vektörü sözleşmesine uygun), klip oynatma, blend space
      (`engine/animation`). Faz 3 yalnız statik mesh'i kapsar; karakter görseli
      burada gelir. Animasyon–ragdoll geçişi yok (K12).
- [x] VFX: örnekli billboard partikül, TSL sprite atlası ve canlı asset
      önizlemesi. Partikül simülasyonu CPU'da çalışır. Yağış Faz W'nin ayrı
      çizimidir. Yağmur sesi WES'in canlı yağış şiddetini okur.
- [x] Araçlar: Vehicle bileşeni ve varlığı, oyuncu giriş/çıkışı, spline AI,
      tekerlek görsel node'ları, motor sesi ve boyalı terrain örnekleyicisi (6d).
      Canlı profil bağlantısı Faz W W8'de.
- [x] `templates/game-starter` karşılığı. `samples/starter` örneği ve
      `npm run create-project` ile yeni proje üretimi. `samples/rts` nav ve
      dünya widget'ı örneği.
- [x] Oyun projesi build'i: Forge'daki `game-project-build` / `build-record` /
      `verify:build` karşılığı; editörsüz üretim çıktısı, `verify:dist
      --strict`, alt dizin yayını. Pilot bunu kullanır; Faz 10'a bırakılmaz.
- [x] K4/K11 (6e): oyunda masaüstü Chrome ve Edge, WebGPU zorunlu.
      WebGL2 için açık `?forceWebGL` test kipi. Destek dışı tarayıcıda
      veya WebGPU açılamadığında başlangıç ekranı yol gösterir.
- [x] Kapı: runtime smoke'ları (boot, playflow, checkpoint); araç terrain
      üstünde sürülüyor (5a terrain'i gerekir). Ertelenen Forge A kontrolleri yeşil (`npm run port:forge-tests`, TSV `deferred`
      `6`: Player Start / varsayılan piyon 4, starter kayıt arayüzü 1).
      Alt faz kayıtları ve kullanıcı kabulü (2026-11-29).
- [ ] **Ridgebound pilotu (K8, kapıdan sonra):** Ridgebound'un bir **kopyası**
      `forge.projects.local.json` ile kaydedilir ve `check:projects`'e girer. M0
      oyun kodu `@forge/sdk`'ya, `TransportState` `defineSaveState`'e taşınır;
      içerik içe aktarıcıdan geçer. Deformasyon / hasar kapsam dışı. Çıkan SDK
      eksikleri Faz 7–8'den önce düzeltilir. Forge WebGL bağı kesilmez.
