# Faz 8 — Terrain deformasyonu ve araç hasarı (arşiv)

**Kapandı:** 2026-12-05 (kullanıcı görsel kabulü ve kayıtlı WebGPU koşusu). [Yeniden inşa planı](../planned/FORGE_WEBGPU_REBUILD_PLAN.md)

**Kapanış (2026-12-05).** Kullanıcı beklenen tüm görsel kabulleri onayladı. 8c ve 8j, 4 Aralık tarihli ortak WebGPU ve Offroad sürüş kaydıyla kapandı. 8h hasar editörü bağımsız takip işine alındı.

**Başlangıçta hazır olanlar.** `engine/terrain/deformationField.ts` (taşınmış, hiçbir
yerden çağrılmıyor), `engine/physics/surface/` (`sinkage`, `wheelTracks`, `wheelSink`,
`surfaceResponse`; araç fiziğine kısmen bağlı), `engine/physics/{fracture,deformable}`
(2b, `b574c62`, 88 kontrol), World'de impact olayları (6a), `forge.puddle`, Starter
Vehicle Pilot (6d). Eksikler: World alt sistemleri, asset türleri, bileşenler, TSL,
editör, kalıcılık.

**Döküm.** PORT_LOG'da Faz 8 satırları: INV-A22, B04'ün fizik materyali, C02, C03,
D21'in deforme yatağı, D58, D59, E23, E24, F28, F29, G15, G24, G25. Forge kaynakları:
`TERRAIN_DEFORMATION_PLAN.md` (Faz 4 sesleri, Faz 5 kalıcılık, Faz 6 editör açık),
`DEFORMABLE_FRACTURABLE_WORK_PLAN.md`, araç sözleşmesi §11.2. Ertelenmiş Forge A: 2
(off-road test level'ı, TSV `deferred` `8`).

Karar kaydı [mimari raporda](../planned/FORGE_WEBGPU_ARCHITECTURE.md#faz-8-terrain-ve-hasar-kararları-f8-af8-p).

**Alt fazlar ve sıra.** 8a → 8b → 8d → 8e; buna paralel 8f → 8g → 8h; W8'den sonra 8c;
sonra 8i ve 8j.

- [x] **Birikintide tekerlek dalgası (F8-P).** Araç su birikintisine girdiğinde
      dalga üretimini tetikle. Mevcut birikinti ayarları ve saf hesap kullanılabilir.
      **Uygulandı (`a4b61fb`):** Teker birikintinin terrain collider'ına basıp canlı su düzlemini kestiğinde halka üretir. Kıyı sektörleri çekilen suyla güncellenir. Odaklı 62 test geçti. Son düzeltmede yeniden etkilenen 12 test, kaynak ve test tip denetimleri geçti. WGSL çıkışı üretildi. Gerçek WebGPU kabulü W9 / 8j kapsamında.

- [x] **8a Deformasyon runtime'ı (F28).** `DeformationField` World alt sisteminde;
      pencere oyuncunun aracını izler, AI araçları da iz basar; berm, patinajda kazma,
      yanal iz tutma, gövde sürtünmesi; sanal zemin ofseti (F8-C); `?debug` satırları.
      Forge `terrainDeformationModule` (223).
      **Uygulandı (`03fe9f2`):** `engine/terrain/terrainDeformation.ts`, araç özelliğinin
      yanında `forge.terrainDeformation` alt sistemi: her sabit fizik adımından sonra
      bütün araçların tekerlekleri alanı damgalar (sıkışma, patinajda kazma, dolma);
      pencere binilen aracı, yoksa ilk aracı izler; fizik iz derinliğini sanal zemin
      ofseti olarak alır (iz tutma, gövde sürtünmesi). `TerrainDeformationKey` (damga,
      örnek, değişen hücreler, anlık görüntü) 8b ve 8d için; `?debug` World'de `tracks`
      satırı. Berm ve ıslak iz çizimdir (8b). Testler: çamur boyalı terrain'de World
      testi, deforme olmayan terrain'de pencere yok. Gerçek WebGPU, `samples/offroad`
      çamur yaması: 1.022 hücre, en derin iz 19,3 cm, 4 tekerlek damgalıyor.
- [x] **8b Deformasyon çizimi (G15).** `terrainDeformation` (556) ve `terrainWetTrail`
      (196) GLSL'den TSL'e: CDLOD vertex ötelemesi, ıslak iz, katman profilinden renk /
      ıslaklık, değişen bölge yüklemesi (F8-B), kalitede `terrainTrackDetailLevels`,
      CPU ikizi = GPU.
      **Uygulandı (`4cb73cf`):** motor tarafı `engine/terrain/terrainWetTrail.ts` (ıslak
      teker izi; teker ıslak profilli, 3 cm'den derin izden çıkınca ıslanır) ve
      `terrainTrackTexels.ts` (RGBA8 paketleme: derinlik / bozulma / ıslak iz, tek hücrelik
      tent filtresi, halo'lu ve dikişte bölünen kirli dikdörtgenler, öteleme ve berm CPU
      ikizi). Render tarafı `render/materials/terrainTracks.ts`: render dünyası başına bir
      doku; yerel WebGPU'da değişen dikdörtgenler küçük ara dokudan `copyTextureToTexture`
      ile, WebGL2'de doku bütün yüklenir. Terrain materyali izi yalnız iz alan bir boya
      katmanı varken derler: her geçişin vertex aşaması (lit, gölge, yükseklik sondası)
      çukuru ve bermi uygular; lit geçiş normali ötelemenin gradyanından alır, katman
      profilinin rengini, derinlikle kararmayı, ıslaklıkla pürüzlülük düşüşünü ve ıslak
      izi uygular. İz penceresinde `terrainTrackDetailLevels` kadar CDLOD detayı (pencere
      kar inceltmesinden önceliklidir). CPU ikizi (`terrainVisualHeight`) çizildiği anın
      texel kopyasıyla ötelemeyi ekler; `__forgeDev.terrainTracks` GPU yükseklik sondasını
      ikizle karşılaştırır (metre başına 8 piksel). Gerçek WebGPU, `samples/offroad` çamuru:
      21 cm iz, 1,4 cm berm, 36.864 pikselde GPU − ikiz en çok 0,49 mm, p99 0,27 mm
      (WebGL2'de 0,26 mm). Forge'un iz birikintileri 8d'de; göl kıyısı ıslaklığı ve gölün
      teker izi ayarları gölde karşılığı olunca. Görünüm ayarı ve kabul kullanıcıda.
- [x] **8c Karda iz ve batma (Faz W tasarım 9).** Hücrede ortam (kar / taban), iz en
      çok yerel kar yüksekliği kadar, işaretli sanal zemin ofseti, yağışla dolma ve
      erimeyle bitme, kayıt; sayıların araçla ayarı. W8'e bağlı.
      **Kod (`0e5fb7c`):** Yağan kar ve taban izleri aynı pencerede ayrı tutulur. Kar izi yerel derinliğin en çok %85'i kadar iner. Teker sıkışmış karın üstünde işaretli süspansiyon ofsetiyle durur. Kar izleri yağış ve erimeyle azalır, kayıt penceresinde tabandan ayrı geri yüklenir. Son değişikliklerden sonra 65 odaklı test ve kaynak / test tip denetimleri geçti. Ortak W9 / 8j koşusunda araçla sınandı. Görsel kabul 5 Aralık 2026’da verildi.
- [x] **8d Kalıcılık.** `deformationStateCodec` (246) taşınır; `defineSaveState` (RLE,
      tipik kayıt ≤ 64 KB); pencereden çıkan hücreler için kaba kalıcı katman; izlerde
      deforme birikinti yatağı (D21'in kalanı).
      **Uygulandı (2026-12-03, `1787e1d`).** Kullanıcı kararları: kayıt anı sağlayıcısı;
      eski izler Forge gibi. Forge'un `deformationStateCodec` ve `deformationPersistence`
      dosyaları ve 11 kontrolü olduğu gibi `engine/terrain/`'e taşındı. Alan pencereden
      çıkan hücreyi 1 m'lik kaba katmana max-pool ile katar. Her checkpoint `capture`'ı
      (dolayısıyla `save`) pencereyi ve kaba katmanı 64 KB bütçeyle kodlar ve araç
      özelliğinin `forge.terrainTracks@1` kayıt durumuna (`payload` metni) yazar; bütçe
      aşılırsa önce pencere düşer. Bunun için `CheckpointService.provideState` eklendi
      (SDK 0.1.34). Kayıttan açılan Play alan kurulurken pencereyi geri yükler; kodlayıcı
      yeniden dolma hızını tutmadığından hız hücrenin altındaki zeminden yeniden alınır.
      Başka ızgarada kaydedilmiş pencere kaba katmana katılır. Kimlik yerleştirilmiş
      terrain'lerin listesidir; terrain kümesi değişince kayıtlı izler yok sayılır. Kaba
      katman Forge'daki gibi yalnız kayıtta tutulur; pencere geri geldiğinde eski izler
      çizilmez ve fizik onları görmez. Alan bırakılırken (akış, level değişimi) son durum
      kayıt durumuna yazılır. İz texel'leri yatak sürümünü ve değişen sınırı tutar (Forge
      `bedChangesSince` / `captureBed`); terrain bağlaması texel'leri `TerrainTrackTexelsKey`
      ile paylaşır. Birikinti, iz penceresi çalışma alanına değdiğinde yatağı çizilen
      yüzeyden (terrain + iz ötelemesi) alır; ızgarayı kalite profilinin
      `terrainTrackDetailLevels` değeri kadar inceltir. Forge 128 × 128 hücreyi aşınca hata
      veriyordu; burada sığana kadar daha az inceltilir. Hazır bir birikinti, kendi
      zeminini değiştiren izde tuttuğu tile'lardan yeniden dolar (en çok 10 Hz); başka
      yerdeki değişiklik atlanır. Testler: kaydet / yükle turu (`features/vehicle`), Forge'un
      `puddle live bed` anlık görüntü kontrolü, inceltme düzeyi. Gerçek WebGPU, `samples/offroad`:
      21,45 cm'lik pencere kayıttan aynı derinlikle döndü, GPU − ikiz en çok 0,43 mm, yük
      4 KB. Dokunulmamış zemine 4 cm aşağı seviyeyle konan birikinti kuru başladı; 15 cm
      çukur basılınca 2,37 m², çukur genişleyince 3,46 m² oldu. Gerçek iz boyunca su
      kanal olduğu için çalışma alanının sınırına ulaşır (`open-boundary`, Forge'daki gibi).
      Kayıttan açılan oyun yürüyerek başlar; araca binik olma durumu kayda girmez.
- [x] **8e Deformasyon editörü ve ses.** Physical material'in `vehicle` /
      `deformation` alanları Details'te; Landscape "Surface" görünüm kipi; çamur / kar
      `wheelSound` döngüleri; editör smoke'u.
      **Döküm (2026-12-03).** Fizik materyalleri koddaki ön ayarlar; Details katman panelinde:
      Physical Material seçimi ve `TERRAIN_PHYSICS_FIELDS`'ten şemalı Surface Response formu
      (katmanın `physicalMaterialOverrides`'ı, tek Undo). "Surface" görünüm kipi katman başına
      fizik materyali rengi. `wheelSound`: teker başına yüzey sesi planı (saf, Codex) ve araç
      özelliğine bağlama; sesler F8-N. Editör smoke'u `tests/editor/landscapeSurface.spec.ts`.
      **Uygulandı.**
      - `09ba016`: Details katman panelinde Surface bölümü (Physical Material + şemalı
        Surface Response, Advanced kapalı, tek Undo), Landscape `surface` görünüm kipi
        (fizik materyali rengi) ve `WheelSoundMixer`.
      - `c206f5c`: çamur / kar döngüleri `tools/audio/tyreLoops.ts` ile prosedürel, starter'da
        `generated` (`AM_Tyre_{Mud,Snow}_Loop.wav`); `collision.ts` `wheelSound`, araç özelliği
        teker başına konumlu döngü çalar.
      - `244af43`: smoke `tests/editor/landscapePaint.spec.ts`'e eklendi (ayrı dosya açılmadı).

      Gerçek WebGPU (`samples/offroad`): z ≈ −69'da çamur, z ≈ −10'dan sonra kar döngüsü
      başladı (dosyalar 200, 4 sn döngü). Ses dengesi ve kabulü kullanıcıda.
- [x] **8f Hasar runtime'ı (D58, D59, E23, E24, F29).** `forge.fracture@1` /
      `forge.deformable@1` (F8-D), bileşenler, World alt sistemleri; impact → göçük ve
      kırılma, parça bütçesi, debris / VFX / ses, navigasyon kirlenmesi, GUID anahtarlı
      kayıt ve model sürüm özeti (sözleşme R-05). Forge `fractureModule` (825),
      `deformableModule` (537).
      **Döküm (2026-12-03, kararlar F8-K … F8-O).** Özellik `src/features/damage/`. Adımlar:
      F1 asset şemaları ve bileşenler (Claude); F2 Forge yan dosyası → yeni asset dönüştürücüsü
      (Codex); F3 three'siz `DentTarget` ve Forge `deformableMeshSync` kontrolleri (Codex); F4 model
      sürüm özeti ve kayıt kodlayıcısı (Codex); F5 motor için hasar geometrisi kaynağı (Claude);
      F6 World alt sistemleri, VFX / ses, nav, `?debug`, `__forgeDev.damage`, `DamageServiceKey`
      (Claude); F7 K-180 v2 göçük verisi, deneme nesneleri, gerçek WebGPU doğrulaması (Claude).
      **Uygulandı.**
      - `c5c2685`: asset türleri, kayıt kodlayıcısı, model özeti.
      - `f1fe5dd`: three'siz `DentTarget`, Forge'un 25 kontrolü.
      - `72951d6`: runtime.
        - `features/damage`: göçük kuyruğu 16, karede 2; tam / ankrajlı kırılma; asset ve level
          (96) parça bütçesi; efekt aktörleri, kırılma sesi.
        - `HiddenActorsKey`: kısmen kırılan kaynak gizlenir, çarpışması askıya alınır, parçaları
          statik durur.
        - `DamageServiceKey` (SDK 0.1.35), `DamageDebrisKey` (8g için), `?debug` satırı,
          `__forgeDev.damage`; model mesh'leri `DamageGeometryKey` ile render kaynaklarından.
      - `4d60c5f`: ankraj desteği heightfield'da.
        - Rapier'in convex–heightfield kesişimi güvenilmez: tarayıcıda gömülü gövdeyi
          bulmuyor, Node'da 30 cm yukarıdakini buluyor.
        - Gövde köşeleri artık terrain yüzeyiyle karşılaştırılıyor; yeni kontrol eklendi.
      - `e66f9f0`: K-180 göçük verisi, v1 değerleri, 21 bölge, kopma yok.
      - `e4b478b`: Forge sidecar'ları importer'da JSON asset.
      - `3bc99cc`: Forge'un sandık / duvar / paneli `samples/offroad/content/forge`'da, level
        üreticisi yerleştiriyor.

      Gerçek WebGPU (`samples/offroad`, başlıklı Chrome, `webgpu`, kaynak hatası 0):
      - Yüklemede iki bake 21–39 ms.
      - Düşen kutularla:
        - Panel ve K-180 kaputu göçtü; göçük 0,7–1,7 ms, ilk göçük soğukken 5–7 ms.
        - Duvar kısmen kırıldı: 24 parçadan 15'i düştü, 9'u ayakta; 13–16 ms.
      - Sürüşte K-180 sandığı kırdı: 10 parça, 1,2 ms; parçalar 10 sn sonra kalktı. En çok
        25 canlı parça (bütçe 96).
      - Kaydet / yükle: K-180 5, panel 1 göçük aynı özetle; duvar 9 ayakta parçayla; sandık
        silinmiş kaldı.

      Sınırlar:
      - İçerikte henüz `forge.particleEffect` yok. Forge'un çarpma sesi eski `forge.sound` türünde.
        Deneme asset'lerinde efekt / ses boş kalıyor; efekt aktörünün belgesi spawn ile
        doğrulandı.
      - İç yüz materyalleri (meşe, beton) alınmadı.
      - Enkaz kaydedilmez ve hücreye bağlı değil: ömrü ya da bütçesi dolunca kalkar.
      - K-180 ayna bölgeleri kaputla biraz örtüşür.
      - Çizim 8g'de.
- [x] **8g Hasar çizimi (G24, G25).** Deformable mesh senkronu (523), `dentWear` TSL'de
      (101), parça node'ları (55), kırılma geometrisi (119).
      **Uygulandı (2026-12-04).**
      - `336519c`: K-180 doğuşu.
        - Sorun: yüklemede şasi, tekerleklerin altındaki heightfield akışla gelmeden düşüp
          oturuyordu; açılışta 2 mm göçük kalıyordu.
        - Düzeltme: gövde `PhysicsSubsystem.waitForGround` ile yerçekimsiz bekliyor. Araç
          fiziği bekleyen gövdeyi atlıyor, zemin gelince gövdeyi bırakıyor.
        - Hasar sistemi değişmedi.
      - `31b32e8`: çizim.
        - Göçük:
          - `engine/physics/deformable/dentMeshData.ts` (Codex) `DentTarget` yüzeyini
            mesh'in yerel uzayına çeviriyor.
          - `render/damage/dentedModel.ts` göçebilen mesh'e yüklemede kendi geometrisini
            ve aşınma attribute'unu veriyor, değişen kaynağı yeniden yazıyor.
          - Aşınma `render/materials/dentWear.ts`'te (TSL, Forge'un gürültüsü) ve asset'in
            `wear` materyallerine uygulanıyor (K-180: "K180 V2 • Exterior").
        - Araç kendi göçüğünü çiziyor.
        - Göçen Static Mesh kopyası yüklemeden itibaren sahnede sıfır örnekle duruyor, ilk
          göçükte batch'ten çıkıyor. `HiddenActorsKey` sahipli (`fracture`, `dents`).
        - Enkaz: `features/damage/render.ts`.
          - Bake'in parça geometrisiyle, yeniden bake etmeden, asset × parça başına bir
            `InstancedMesh` çiziliyor.
          - Düşen ve ayakta kalan parçalar çiziliyor. Poz fizik gövdesinden; ayakta kalan
            statik gövdenin pozu kayıtta tutuluyor.
          - Asset başına sıfır örnekli bir tutucu ana ve gölge pipeline'larını yüklemede
            kuruyor ve canlı tutuyor.
        - Kopan parça kendi mesh'leriyle çiziliyor (`partNodes.ts`, Codex).
      Gerçek WebGPU (`samples/offroad`, başlıklı Chrome):
      - İki temiz açılışta göçük 0, kamyon tekerleklerinin üstünde.
      - Sürüş, sandık kırılması ve kayıt / yükleme aynı.
      - İlk panel göçüğü, ilk sandık kırılması, duvarın kısmi kırılması:
        - Düzeltmeden önce ilk olayda 2 pipeline (gölge + ana), panel göçüğünde 183–217 ms.
        - Şimdi 0 pipeline, en uzun kare 17–19 ms.
      - Duvarın 14 ayakta, 20 düşen parçası yerinde çizildi. Düşenler ömrü dolunca kalktı.
      - WebGL2 (`?forceWebGL`): aynı sayılar, en uzun kare 17 ms. Panel göçüğünde bir
        kez 33 ms.
      - Kaydet / yükle: K-180 ve panel göçükleri aynı çizildi.
      Sınırlar:
      - Göçen Static Mesh kopyası yerleşim rengi, yağış siperi ve bölgeler olmadan çiziliyor.
      - Enkaz yağışı kesmiyor. Her parça ayrı bir draw.
      - Kopan parçanın ilk çizimi ölçülmedi; K-180'de kopma yok.
      - Smoke'ta hasar çekimi yok. `smoke:render` push öncesi koşulacak.
- [x] **8h Hasar editörü.** Faz kapanışından sonra tamamlandı. [8h kabul kaydı](#8h-hasar-editörü).

- [x] **8i Araç içeriği.** `content/packs/vehicles/` paketi ve Doruk K-180 v2 (model,
      `forge.vehicle` tanımı, aktör sınıfı) ile `samples/offroad` 8a'dan önce bağlanır;
      Blender kaynağı `art/vehicles/doruk-k180/`. Sonra: araç sözleşmesi
      `docs/reference/vehicle/`'a, göçük bölgeleri (8f'ten sonra), farlar.
      **Bağlandı (`3c84fb4`):** paket (`requires: starter`), Forge'un araç değerleri
      (4.500 kg, RWD aktarma, tekerlek node'ları, üç kutulu şasi), motor sesi starter'ın
      `VE_Sedan_Idle_Loop`'u; `samples/offroad` (`npm run world:offroad`, Forge'un off-road
      dünyası, karakter kamyonun yanında: E biner). Gerçek WebGPU'da model ve dört tekerlek
      node'u yüklendi, W ile 38 m sürüldü. **Tamamlandı (`950a642`):** [araç sözleşmesi](../reference/vehicle/DORUK_K180_V2.md), mevcut göçük bölgesi bağlantılarının doğrulanması, hareketli farlar, Offroad yan birikintisi ve canlı hava. 11 odaklı test, tip denetimleri ve Offroad başsız açılışı geçti. Farların sürüşteki görünümü 8j kabulüne kaldı.
- [x] **8j Kapı.** `samples/offroad`'da hasar ve iz senaryoları (F8-I); ertelenen Forge
      A kontrolleri yeşil (`npm run port:forge-tests`, TSV `deferred` `8`: off-road test
      level'ı 2; ikisi `3c84fb4`'te `tools/world/offroadTestWorld.test.ts`'e taşındı, Faz
      8'de ertelenmiş A kalmadı); ölçüm, render ve editör smoke'ları; kullanıcının görsel
      ve sürüş kabulü.
      **Offroad (2026-12-04, RTX 3060, Chrome WebGPU):** Otomatik gece koşusunda K-180
      5,85 m ilerledi ve 90° döndürülen şasiyle iki farın yönü değişti. Canlı kar alanında
      112 hücre işaretlendi, taban iz alanı sıfır kaldı. Dört tekerde sanal ofset −10,3…−13,3 cm,
      256 GPU örneğinde CPU farkı en çok 0,49 mm. Kayıt açılınca kar izi ve hava kar derinliği
      geri geldi. F8-P için 43,83 m²'lik birikintide araç temasından iki halka çizim verisine
      girdi. Hasar hizmetiyle panelde bir göçük 598 köşeyi oynattı ve kasa on dinamik enkaz
      parçasına ayrıldı. W9 ile ortak çizim ve editör smoke'ları geçti. Ölçüm kaydı
      `.forge-cache/w9-8j/offroad.json`. Kullanıcı 5 Aralık 2026’da görsel kabulü verdi. Sürüş kanıtı yukarıdaki otomatik Offroad koşusudur.

**5 Aralık kaynak commit’i (`b16b892`).** Islak zemin izleri, kar üzerinde tekerlek desteği ve su dalgaları iyileştirildi. 747 odaklı test, tip, katman ve SDK yüzeyi denetimleri geçti. Yukarıdaki WebGPU ölçümleri 4 Aralık koşusuna aittir.

## 8h Hasar editörü

- [x] **8h Hasar editörü (A22, C02, C03).** Faz 8 kapanışında takip işine alındı.
      `5564b5f` ile tamamlandı. Kullanıcı 5 Aralık 2026'da görsel kabulü verdi.
      Model editöründen modele bağlı Deformable ve Fracture varlıkları oluşturulur
      ve açılır. Deformable önizlemesi parça bölgelerini ve düğüm adlarını gösterir.
      Fracture önizlemesinde parçalar ayrılabilir ve destek bağlantıları görülebilir.
      Details'teki Fracturable bileşeni varlığı ve aktörün darbe eşiğini ayarlar.
      Bake & Save ve `forge fracture bake` aynı kayıt işlemini kullanır.
      114 odaklı test, tip denetimi ve iki Chrome WebGPU senaryosu geçti. Play
      kaydedilen parçaları yeniden bake etmeden yükledi. Deformable parça düzenlemesi
      kaydedilip yeniden açıldı. Offroad kopyasında tekrarlanan CLI bake aynı dosya
      özetini verdi ve Meshopt GLB girişi doğrulandı.
