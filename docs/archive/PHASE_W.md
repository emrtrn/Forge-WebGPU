# Faz W — Hava: yağış, ıslanma, kar (arşiv)

**Kapandı:** 2026-12-05 (kullanıcı görsel kabulü ve kayıtlı WebGPU koşusu). [Yeniden inşa planı](../planned/FORGE_WEBGPU_REBUILD_PLAN.md)

**Açıldı 2026-11-25 (kullanıcı; yalnız plan, kod yok).** Yağmur ve kar yağar;
yüzeyler yağdıkça ıslanır ya da karlanır, çukurlarda su birikir, terrain'de kar
yükselir; yağış kesilince hepsi zamanla geri döner. Faz 6'yı beklemez: yağış,
6c'nin genel partikül sisteminden ayrı, kamerayı izleyen tek bir çizimdir.

**Mevcut durum (kod, 2026-11-25).** Hazır: hava türü ve şiddeti
(`forge.worldEnvironment@2` `weather`), ortak rüzgâr (`resolveWorldWind`), örtü
durumu ve birim zamanlı oranlar (`surfaceAccumulation`), A7 canlı durum, terrain
ve bitkide kar / ıslaklık, `forge.puddle`, kalite profilinde `particleDensity`.
Eksik:

| Eksik | Bugün |
|---|---|
| Yağış | `rain` / `snow` yalnız gökyüzü, sis, bulut, güneş ve rüzgârı değiştirir |
| Hava geçişi | `setWeather` anında; saat ve mevsimin zamanlı geçişi var |
| Hava → yüzey | Örtü hedefleri havadan bağımsız (5a kararı) |
| Statik mesh örtüsü | `createSurfaceCover`'ı yalnız terrain kurar; katkı sırasında `wetness` yuvası hazır |
| Dikey / korunaklı yüzey | Islaklık tek sayıdır; eğim ve çatı bilmez |
| Su birikimi | `forge.puddle` yalnız elle yerleşir, seviyesi sabittir |
| Kar yüksekliği | Kar yalnız renk ve pürüzlülüktür |

**Kapsam (kullanıcı, 2026-11-25).**

1. Yağış görseli (yağmur, kar; aynı çizimle karışım).
2. Zamanlı hava geçişi.
3. Çatı altında kesilme.
4. Statik mesh'te kar / ıslaklık (kaya, çatı, yol).
5. Yağışla zamanla ıslanma ve karlanma; dikey yüzey zemin kadar ıslanmaz.
6. Belli alanlarda zamanla su birikimi; yağmurda üzerinde halkalar.
7. Yağış kesilince kuruma: önce düz zemin, sonra su birikintileri; karın kalkması.
8. Terrain'de kar yüksekliği zamanla gerçekten artar. Statik mesh'te kar şimdilik
   yalnız beyaz görünür.
9. Terrain'in yüzey fiziği boyandığı gibi sabit kalmaz, yağışla zamanla değişir
   (grass karlanınca kar fiziği; çamur, göl ve göl tabanı karlanmaz, değişmez).
   Araç karda batar; kar kalkınca zemin eski hâline döner (iz ve batma Faz 8).

**Kapsam dışı.** Statik mesh'te kar kalınlığı; karda iz ve batma (Faz 8), küreme;
statik mesh'in (yol) yüzey fiziği; bölgesel hava; otomatik takvim ve kural tabanlı hava; dolu,
şimşek, fırtına; donma / buz; sıçrama parçacıkları, oluk ve damlama; ekranda
damla; göl, nehir ve okyanusta halka (halka düğümü hazır olur, Faz 7 bağlar);
yağmur sesi (6c); hareketli cisim üstünde birikim.

#### Tasarım

**1 · Yağış.** Yeni özellik `features/precipitation` (bileşensiz; WES'i okur) ve
`render/materials/precipitation.ts`. İki iç içe hacim (yakın / uzak), hacim başına
tek instanced çizim; tane konumu vertex shader'da tohum + simülasyon zamanı +
rüzgârdan, hacim içinde sarılır. Yağmur hız yönünde uzatılmış çizgi, kar dönen
küçük sprite; güneş / ortam ışığı ve sis uygulanır. Adet = şiddet ×
`particleDensity`. Pause'da durur. Planar yansımaya, Sky Light yakalamasına,
gölgeye ve asset önizlemesine girmez. *Açık risk:* TRAA hızlı saydam çizgide iz
bırakabilir; W1 önce iki yolu dener (TRAA'dan sonra derinlik testli ayrı pass /
sahne pass'inde), ölçüm ve çekimle seçer.

**2 · Hava geçişi.** `transitionWeather({ preset, intensity, seconds })` →
`Promise<boolean>`; kuralları `transitionTo` / `transitionSeason` ile aynı (yeni
geçiş öncekini `false` ile bitirir, süresiz istek anında). Önceki ve hedef havanın
etkenleri karışır; yağmur ve kar şiddeti ayrı iki sayıdır (`rain`, `snow`, 0–1),
kar → yağmur geçişinde ikisi birlikte görülür. Sky Light bugün `captureKey`
değişince hemen yakalar; sürekli geçişte bu her kare olur (~3,3–3,5 ms GPU), bu
yüzden hava geçişi de saat geçişinin en az 0,1 sn + durunca son yakalama kuralına
girer.

**3 · Yağış siperi.** Yukarıdan ortografik derinlik haritası: statik mesh, şekil
ve yol; terrain, bitki ve hareketli nesne yok. İki kademe (başlangıç önerisi 64 m
ve 256 m kenar, 1024²), texel'e oturur; yalnız kamera kayınca, hücre / HLOD
değişince ya da düzenlemede yeniden çizilir, duran karede maliyeti yok. Menzil
dışı açık sayılır, kenarda yumuşak geçer. Yağış siperi taneleri, statik yüzeyleri,
arazi ıslaklığını ve birikintileri etkiler. Arazi karı yapı kenarına kadar birikir.

**4 · Yüzey durumu (saf, `engine/environment`).** Tek ıslaklık sayısının yerine
dört büyüklük; hepsi simülasyon saniyesiyle, saat atlaması süre sayılmaz:

| Büyüklük | Artar | Azalır |
|---|---|---|
| `wetness` 0–1 (ince ıslaklık) | Yağmur, kar erimesi | Yağış bitince **ilk** kurur |
| `puddleFill` 0–1 (birikmiş su) | Yüzey doyunca, yağmur / erime sürdükçe | Islaklık kuruduktan sonra, **daha yavaş** |
| `snowCoverage` 0–1 (beyazlık) | Kar; **önce** bu dolar | Kar yüksekliği bittikten sonra |
| `snowDepth` m (terrain) | Kar örtüsü tam olduktan sonra, `snowSpread` tam yayılmaya izin veriyorsa | Kar kesilince **önce** bu iner; yağmur eritmeyi hızlandırır |

Oran 0 o yönü durdurur (kışın karın kalması böyle yazılır). Adım sınırlarda
bölünür; 30 / 60 / 144 Hz aynı sonucu verir. Kayıt oyununda ortak durumdur,
yüzey başına kayıt yok.

**5 · Yüzey tepkisi (TSL, `surfaceCover` v2).** Bütün statik yüzeyler aynı
katkıyı alır: `forge.material`, GLB'nin kendi materyali, şekil, yol mesh'i, HLOD
proxy'si, ailesiz foliage (kaya), terrain. Bitki aileleri kendi PG2 kuralında
kalır. Yalnız uniform güncellenir; hava değişince shader derlenmez.

- *Islaklık:* yukarı bakan yüz tam, dikey yüz azalan (rüzgârı alan yan biraz
  daha), alta bakan yüz kuru; siper altı kuru. Gözenekli yüzey koyulaşır, sert
  yüzey parlar.
- *Kuruma:* geometri ve dokunun oyukları geç kurur; kurumanın sınırı gürültüyle
  yamalıdır, su birikintisinin çevresi en son kurur.
- *Kar:* bugünkü eğim + yükseklik maskesi, siper ve materyal kabulüyle; kar
  altında ince normal yumuşar.
- *Yazım:* mesh'te `forge.material`'ın `weather` grubu (ıslanma, gözeneklilik, kar
  kabulü, birikinti kabulü); terrain'de boya katmanı (aşağıda 9).

**6 · Su birikintisi.** Üç kaynak, aynı `puddleFill`:

- *Çukur haritası:* terrain yüksekliğinden sığ çukur derinliği, worker'da tile
  başına komşu payıyla türetilir, saklanmaz, sculpt'ta yenilenir. Su önce en derin
  noktada görünür, dolarken kıyısı büyür, boşalırken kıyıdan ortaya çekilir.
- *Mikro birikinti:* düz yüzeyde (terrain ve statik mesh: yol, beton) gürültü +
  yükseklik / oyuk eşiğiyle, yalnız materyalde. *Uygulandı (2026-11-26, kullanıcı
  kararları):* üç kademe; (1) ıslaklık her yüzü eşit koyulaştırır, parlatmaz;
  (2) `puddleFill` gürültü ve oyuklardan ıslak yamalar açar (`wetSpread`'e kadar,
  `wetGloss` kadar hafif parlak); (3) her yamanın iç kısmı (`puddleCore`) ayna gibi
  birikintidir (roughness 0,03, ince normal düzleşir). 2 ve 3 yalnız düz zeminde
  (`puddleMaxSlopeDeg`, varsayılan 5°); yamaç yalnız koyulaşır.
- *Çukur haritası ertelendi (kullanıcı, 2026-11-26):* terrain'den otomatik çukur
  dolumu göl / nehir işiyle Faz 7'den sonra ele alınır.
- *`forge.puddle`:* isteğe bağlı `followWeather`; elle konan seviye en yüksek
  seviyedir, doldurma bir kez o seviyede yapılır, su yüzeyi onun altında hareket
  eder ve yatak derinliğiyle kırpılır (her karede yeniden doldurma yok).

*Halkalar:* ortak TSL düğümü (hücre karmalı, birkaç katman); yoğunluğu anlık
yağmur şiddeti, uzakta söner; materyal birikintisi ve `forge.puddle` kullanır.
Yağmur bitince halkalar biter, su kalır. Açık su üstünde kar tutmaz.

**7 · Terrain kar yüksekliği.** Terrain vertex aşamasında yalnız yukarı yer
değiştirme: `snowDepth` × eğim, rakım ve katmanın kar kabulü. Morph'tan
**sonraki** konumda hesaplanır. Aydınlatma normali yükselen yüzeyi izler. Gölge geçidi aynı konumu
kullanır; düğüm sınırları ve culling en yüksek karı içerir. Kısa ot kara gömülür,
bu istenen sonuçtur. Authored yükseklik, paint, fizik materyali ve collider
yazılmaz; G8 kar 0 iken ölçülür. Maskelerin hepsi saf fonksiyondur ve **CPU
ikizi** vardır.

**8 · Şema ve yüzeyler.** `forge.worldEnvironment@3`: `weather` geçişi,
`weatherDrivesSurface`, yeni oranlar, `snowMaxDepth`, dikey ıslanma; canlı
durumda `puddleFill`, `snowDepth`, hava geçişi. `@2` kısmi güvenli kimlik geçişi,
nötr varsayılanlar. SDK servisi (`transitionWeather`, yağış ve yüzey okuma) ve
changelog. Editör önizlemesi yeni büyüklükleri gösterir ve **hızlı oynatır**
("20 dk yağmur" gibi); level'a yazılmaz. Ajan aynı alanları `forge edit set` ile
yazar.

**9 · Yüzey fiziği sözleşmesi (yön ve mekanizma kullanıcı onaylı,
2026-11-25).** Bugün bir boya katmanının
fizik materyali (`mud`, `sand`, `snow` …) sabittir ve `TerrainSurfaceSampler`
tekere katman ağırlıklarıyla karışmış profili verir. Boya ve fizik materyali yine
yazılmaz; **okunan** profil canlı olur:

- *Katman tepkisi:* katmanda `weather` (`snowAccept` 0–1, `wetPhysicalMaterial`);
  boşsa fizik materyalinin varsayılanı: `mud` 0, ötekiler 1. Görünen kar ile fizik
  **aynı** değeri okur; beyaz görünen yer kar gibi tutar. Su altındaki zemin
  (göl, `forge.puddle`) katmandan bağımsız 0'dır (göl / nehir Faz 7'de bağlanır).
- *Canlı profil:* katman başına `karışım(kendi profili, snow profili, s)`, sonra bugünkü
  ağırlıklı karışım. `s` = noktadaki kar yüksekliğinin yumuşak eşiği × kabul; ince
  karda az, kalın karda tam. Kar azaldıkça profil kendiliğinden tabana döner.
  Teker efekti ve sesi de (`dominantMaterialAt`) canlı materyali görür. Hiç fizik
  materyali olmayan terrain bugün örnekleyici kurmaz; hava bağı açıkken kurar.
- *Kar collider'ın üstündedir.* Boyanmış karda collider karın üst yüzüdür ve iz onun
  altına iner; yağan karda collider sert tabandır, kar onun üstünde `snowDepth`
  kadardır. Sonuç: yağan karda iz en çok tabana kadar iner (`maxDepth` yerel kar
  yüksekliğiyle sınırlı), sıkışmış bir pay kalır, teker onun üstünde durur (bugünkü
  sanal zemin ofseti işaretli olur). Collider hiç yeniden kurulmaz.
- *İz ortama bağlıdır.* Deformasyon hücresi kar mı taban mı olduğunu taşır. Kar izi
  kar eridikçe onunla biter, yeni kar yağdıkça dolar; çamur / kum izi kardan
  etkilenmez ve kalır. Kar inceyken baskı tabana (kumsa kum izine) geçer.
- *Nerede:* canlı profil W8 (saf + test), tekere bağ 6d, iz, batma, işaretli ofset
  ve kayıt Faz 8. Sayıların ayarı (eşik, sıkışma, tutuş) Faz 8'de araçla yapılır.

#### Adımlar

(C: Claude, X: Codex; X'in diff'ini Claude inceler.) Her adım kendi editör
yüzeyiyle biter.

- [x] **W0 Sözleşme.** Tasarım 9'un mekanizma onayı (kullanıcı); şema `@3` + geçiş zinciri; SDK;
      ölçüm tabanı (WES açık; WES'siz karşılaştırma HV-10 ile W2'de). — C
      **Kod 2026-11-25 (`cb0a856`):** `@3` yalnız canlı durumu büyütür (`puddleFill`, `snowDepth`;
      0'da kalır), `@1` / `@2` kısmi güvenli kimlikle göçer. Sürüm 3 Faz W boyunca açık: yazılan
      alanlar, onları çizen adımda nötr varsayılanla eklenir (çalışmayan ayar görünmez). Oyun
      WES'e SDK'dan ilk kez ulaşır: `WorldEnvironmentServiceKey` (0.1.16). `precipitationOf`
      yağışın tek okuması. W5'in saf modeli öne alındı (`surfaceCondition.ts`, Codex; kuralları
      alanları belirler, henüz bağlı değil). Taban
      (`2026-11-25T16-21-57-686Z-weather.json`, R1, gerçek WebGPU, beş turun medyanı): GPU açık /
      yağmur / kar / ıslak / karlı Derekavak P2 2,78 / 3,12 / 3,04 / 2,97 / 2,96 ms, L03 0,37 / 0,36 /
      0,34 / 0,37 / 0,37 ms; P2 gönderim 1,2–1,4, ana iş parçacığı 1,7–1,9 ms; hava değişiminde
      pipeline ve shader modülü +0. Turlar P2'de 2,4–3,9 ms arası oynar: 0,5 ms'nin altındaki fark
      tek koşudan okunmaz.
      **Mekanizma onayı:** kullanıcı, 2026-11-25.
- [x] **W1 Yağış görseli.** TRAA denemesi → seçim; yağmur ve kar hacimleri, rüzgâr,
      ışık / sis, kalite. *Kapı:* HV-01, 02'nin açık alan kısmı; GPU bütçesi. — C
      **Kod 2026-11-25 (`49c76ce`):** `features/precipitation` (bileşensiz), hareket saf
      (`precipitationMotion.ts`), çizim `materials/precipitation.ts`: yakın + uzak hacim × yağmur /
      kar, hacim başına tek instanced çizim, tane başına CPU işi ve buffer yok. Görünüm ayarları
      WES'in `precipitation` grubunda (adet, görünürlük, hız, boy, salınım, rüzgâr, parlaklık).
      Renk havanın (sisin) rengidir. *Geç katman* (`pipeline/lateLayer.ts`): pipeline'lı karede AA'dan
      sonra kendi pass'i, sahne derinliğiyle yumuşak; doğrudan çizimde sahnenin altında, donanım
      derinliğiyle. Boşken pass atlanır. *TRAA denemesi:* aynı yağmur sahne pass'inde damla tepe
      parlaklığı 82–86 yerine 68–72, ayrıca MRT'nin normal / hızını ezer; geç katman seçildi.
      *İlk damla:* çizimler WES varken önceden derlenir, hava değişiminde pipeline +0 (beş yol: SMAA,
      TRAA, doğrudan; WebGPU ve WebGL2). *Maliyet* (`2026-11-25T16-42-44-611Z-weather.json`; aynı
      koşuda çizilen / çizilmeyen, turların en düşüğü): Derekavak yağmur +0,23 ms, kar −0,08 ms
      (gürültü), L03 −0,03 / −0,01 ms; bütçe 0,8. **Sınırlar:** çatı altına ve odaya da yağar (W3);
      doğrudan çizimde planar yansımaya girmemesi ve asset önizlemesi ayrıca denenmedi; yağış sesi 6c.
      **Görsel kabul:** kullanıcı, 2026-11-25 (çekimler `render-refs/candidates/precipitation-*`).
- [x] **W2 Zamanlı hava geçişi.** Saf geçiş (X) + etken karışımı, Sky Light hızı,
      yağış şiddetinin bağı (C). *Kapı:* HV-03, 10.
      **Kod 2026-11-26 (`f642867`):** canlı hava bir *karışımdır*: açık olmayan ön ayarların payları
      (`cloudy` / `rain` / `snow` / `fog`, toplam ≤ 1, kalan açık; `WeatherMix`). Tek hava tek paydır;
      geçiş kalkış karışımından hedefin karışımına smoothstep'le gider, yarıda gelen yeni geçiş canlı
      karışımdan başlar (iç içe durum yok, sıçrama yok). Saf yarı `weatherTransition.ts` (Codex; ilerleme
      simülasyon saniyesiyle, 30 / 60 / 144 Hz ve tek adım 1e-9 içinde aynı). Etkenler pay başına toplanır
      (`mixedWeatherFactors`); sis rengi, bulut örtüsü ve yıldız pay başına karışır; tek pay ön ayarın
      kendisiyle birebir aynıdır, geçiş bitince görüntü sıçramaz. Geçiş yokken eski yol olduğu gibi
      çalışır. Okuyanlar: `environmentResolve` (ışık, sis, bulut, bulanıklık, yıldız, `captureKey`),
      rüzgâr (`liveWeatherFactors`), yağış (`livePrecipitation`: kar → yağmurda ikisi birlikte), perf
      göstergesi (hedef + %), editör önizlemesi. *Sky Light:* geçişte `captureKey` her kare değişir;
      `weatherTransitioning` bayrağıyla anahtar değişimi de 0,1 sn sınırına girer, bitişte bayrak düşer
      ve son hava hemen yakalanır; anlık `setWeather` ve mevsim eskisi gibi hemen. Sky bağlamasının
      saçılma anahtarı (bulanıklık) da geçişte bu kurala bırakılır. *Denetleyici + SDK 0.1.17:*
      `transitionWeather({ preset, intensity?, seconds })` → `Promise<boolean>`, `transitionTo` /
      `transitionSeason` kurallarıyla; `setWeather` çalışan geçişi `false` ile bitirir; saat, mevsim ve
      hava geçişleri birbirinden bağımsız. *Kayıt (A7):* canlı durumda `weatherFrom` / `weatherProgress` /
      `weatherSeconds` (`@3`'e nötr varsayılanla, sürüm artmadı); yarım geçiş kaldığı yerden sürer.
      Make Default hedefi yazar ve geçişi bitirir; level baytlarına ve Play'e canlı durum girmez
      (editör smoke'u). *Editör:* önizlemede hava düğmelerinin altında `Transition` (saniye, 0 anında)
      ve ilerleme yüzdesi; kaydedilmez, Undo'ya girmez.
      **Ölçüm** (`2026-11-26T07-50-02-771Z-weather-transition.json`, `…07-49-29-854Z-weather.json`; R1,
      gerçek WebGPU, 60 Hz adımlı): dört geçiş × iki sahne, hepsi hedefe vardı, pipeline ve shader
      modülü +0. Sky Light 10 sn'lik geçişte 101 yakalama (0,1 sn'de bir + varışta bir; 5 sn'de 51),
      bittikten sonra 0. Geçiş boyunca GPU ortalaması Derekavak 3,7–3,8 ms (duran hava ~2,5), L03
      1,4–1,5 ms (~0,35); yakalamalı karede GPU Derekavak ~8,4–8,8 ms, L03 ~4,7–5,0 ms; en uzun ana
      iş parçacığı karesi Derekavak 5,9–9,9 ms, L03 3,8–6,4 ms. *HV-10:* level'ın WES'i kaldırılıp
      dönüşümlü turlar: WES yok / yalnız açık hava WES'i GPU Derekavak 2,51 / 2,59 ms, L03 0,34 / 0,38 ms
      (fark gürültü sınırında); render smoke'u (20 poz) referanslarla aynı.
      **Sınırlar:** geçiş süresince Sky Light yakalaması saniyede 10 kez ~4–6 ms GPU ekler (karar
      gereği 0,1 sn; daha seyrek istenirse tek sabit). Yüzey (ıslanma / kar) havaya bağlı değil (W5).
      **Görsel kabul:** kullanıcı, 2026-11-26.
- [x] **W2b Hava → bulut ve gökyüzü** (kullanıcı, 2026-11-26; W2'nin kabulünde bulutların havayla
      değişmediği görüldü). Cloud Layer'ı havaya tam bağlar; hacimsel bulut (seçenek B) Faz W'den sonra
      ayrı karar. *Kapı:* HV-03, 10; açık havada görüntü aynı. — C
      **Kod 2026-11-26 (`5c38a84`):** WES `weatherSky` (`@3`'e, sürüm artmadı): Cloudy / Rain / Snow / Fog
      başına `cloudCoverage`, `cloudDensity` (en az bu değere çıkar), `cloudColor` + `cloudColorMix`,
      `cloudShade`, `skyOvercast`; değerlere tam şiddette ulaşılır, pay başına karışır (W2 geçişi de),
      Clear level'ın görünümüdür. Başlangıç değerleri `WEATHER_SKY_DEFAULTS` (şema aynısını tekrarlar,
      test eşitliği tutar); ayar kullanıcıda. *Bulut:* gölge açıkken kalın gövde koyulaşır, güneşe bakan
      ince kenar aydınlanır; 0'da düz renk. *Gökyüzü:* kapalılık gök rengini kendi parlaklığında bulut
      rengine çevirir, ayı ve yıldızları örter, güneş diskini söndürür; Sky Light yakalaması aynı kapalı
      gökyüzünü alır (bulut kubbesi yakalamaya çizilmez). Kapalılık `captureKey`'e girer: ayarı değişince
      yeniden yakalanır. Yalnız uniform; hava değişince shader derlenmez.
      **Ölçüm** (`2026-11-26T09-25-18-847Z-weather.json`, `…09-25-49-950Z-weather-transition.json`; R1,
      gerçek WebGPU): Derekavak açık / yağmur / kar GPU 2,06 / 2,21 / 2,10 ms, L03 0,30 / 0,31 / 0,31 ms
      (fark gürültüde; bulut gürültüsü renk ve opaklık için iki kez hesaplanır, ölçülebilir maliyet yok);
      pipeline ve shader modülü +0; geçişler W2'deki gibi (101 yakalama / 10 sn). HV-10: WES yok / yalnız
      açık hava Derekavak 2,26 / 2,30 ms, L03 0,28 / 0,28 ms. Render smoke'u (20 poz) eski referanslarla
      aynı, yağış smoke'u ve editör `world.spec` gerçek WebGPU'da geçti.
      **Görsel kabul:** kullanıcı, 2026-11-26.
- [x] **W3 Yağış siperi.** Harita, yenileme koşulları, yağış ve terrain bağı.
      *Kapı:* HV-02. — C
      **Kod 2026-11-26 (`41247b8`):** saf yarı `engine/environment/precipitationCover.ts` (Codex):
      kademeler 64 m / 256 m, 1024², merkez texel'e oturur; kamera kenarın 1/8'i kadar kayınca ya da
      100 m inip çıkınca yeniden yerleşir; dilim kameranın 500 m üstünden 300 m altına; kenarın %15'inde
      yakın kademe uzağa devreder, uzak kademe söner; yüzeyin 25 cm altı tam örtülü. CPU referans
      örnekleyici shader'la aynı formül. Çizim `render/sync/precipitationCover.ts`: dünyanın sahnesi
      yukarıdan ortografik kamerayla, gölge geçişi malzemesiyle (three her materyalin örnek konumunu
      korur), iki yüz, derinlik dokusuna. Çizilenler: statik / şekil / yol batch'leri ve HLOD proxy'leri
      (CPU mesh'lerde `COVER_LAYER`, katman değişiminde korunur) ve GPU güdümlü batch'lerin `cover`
      görünümü (gölge görünümü gibi çizilir, yalnız `precipitationCover` batch'leri alır; bitki ve
      terrain girmez). Gelip giden görünüm, batch'in aynı rol ve katmanda kurulmuş yuvasını yeniden
      kullanır (`reuseView`): yansıma ya da siper açılıp kapanınca görünüm yeniden kurulmaz. Ne zaman:
      yalnız yağış ya da ıslak / karlı yüzey varken, kamera kademeyi aşınca ya da içerik değişince
      (aktör ekleme / silme / değişme, hazırlanan batch, HLOD; saniyede en çok dört); duran karede 0.
      Yağış yokken içerik değişince saniyede en çok bir kez önden çizilir (kimse okumaz): ilk damla
      pipeline derlemez (`compileAsync` bazı nesnelerin gölge malzemesi pipeline'ını ilk çizime
      bırakıyordu). Tüketiciler: yağış tanesi vertex aşamasında siperin altında söner, tamamen
      örtülüyse çizilmez. Terrain ıslaklığı, statik mesh örtüsü W4 ve birikinti W6 aynı `coverAt`'i okur.
      **Kanıt:** `precipitationCover.smoke.ts` (gerçek WebGPU, Derekavak'ta dev kancasıyla kapılı kulübe):
      içeride yağmur / kar 0,000 (dışarıda 0,19–0,22), içeride zemin farkı 0,000 (dışarıda 9,86), kapıda
      dışarısı yağar; kulübe kaldırılınca aynı yerde yağmur 0,11–0,17, geri gelince 0. Çekimler
      `render-refs/candidates/cover-*.png`. Yağış smoke'u beş yolda ilk damla pipeline +0. Ölçüm
      (`2026-11-26T10-27-47-819Z-weather-cover.json`; R1, 60 Hz adımlı, kamera 30 m/sn yürür): 240
      karede 17 kademe çizimi; çizen kare GPU'su Derekavak 4,36 / diğer 4,14 ms, L03 0,31 / 0,36 ms
      (bütçe 1,0 ms; fark gürültü düzeyinde); duran karede çizim 0. Hava durumları ve geçişler
      (`…10-27-00-040Z-weather.json`, `…10-27-32-009Z-weather-transition.json`) W2b'deki gibi, pipeline +0.
      **Sınırlar:** akışla gelen hücre testi gerçek hücre döngüsüyle değil aktör ekleme / silmeyle
      yapıldı (aynı yol: `actorsAdded` / `actorsRemoved`); HLOD proxy'sinin uzaklıkla görünürlük
      değişimi siperi tazelemez (bir sonraki yerleşimde gelir); WebGL2'de satır yönü çevrilir, ayrıca
      sınanmadı; statik mesh'in kendisi henüz ıslanmaz / karlanmaz (W4).
      **Görsel kabul:** kullanıcı, 2026-11-26.
- [x] **W4 Statik mesh örtüsü.** `surfaceCover` v2, `forge.material` `weather`,
      bütün statik yollar + HLOD, dikey ıslanma. *Kapı:* HV-04, 12; statik ölçüm. — C
      **Kod 2026-11-26 (`4989204`):** saf kural `engine/environment/surfaceResponse.ts` (CPU ikizi, testli;
      küçük ve tanımlı olduğu için Codex'e verilmedi): ıslaklık payı yüzün dünya normalinden, yukarı bakan
      tam (≈45°'ye kadar), dikey `surface.verticalWetting` (varsayılan 0,35) + rüzgârın geldiği yanda
      `windwardWetting` × rüzgâr gücü (0,5), alta bakan 30°'de kuru; kar bugünkü eğim + yükseklik maskesi;
      ikisi de siper altında 0 ve materyalin kabulüyle çarpılır. Siper noktanın 0,2 m üstünden ve yüzün yatay
      normali boyunca 0,4 m dışarıdan okunur (yüz kendi texel'iyle örtülmez, duvarı yalnız üstündeki saçak
      örter). Görünüm: ıslak gözenekli yüzey koyulaşır (0,1 + 0,4 × gözeneklilik), sert yüzey parlar
      (pürüzlülük tabanı 0,04 + 0,16 × gözeneklilik; 0,5'te terrain'in 5a görünümü birebir); kar beyaz,
      pürüzlülük 0,9, metal değil, ince normali geometriye %80 yumuşatır. *TSL:* `surfaceCover` v2 aynı formül;
      kuru ve karsız havada tek uniform dalı, siper okunmaz. Terrain katkı sırasının `wetness` yuvasında
      (rüzgâr girdisiyle); statikler dünyanın `render/materials/surfaceWeather.ts`'i: kaynak materyalin dünyaya
      özgü kopyası (GLB'nin düz materyali node materyale çevrilir); renk three'nin diffuse kurulumundan
      **sonra** (alt sınıf kancası, `clone()` korur): yerleşim ve köşe rengi yüzeyi boyar, karı boyamaz;
      pürüzlülük / metallik / normal düğüm yuvalarında; tepki `materialReference` ile materyal başına.
      Bağlananlar: instance batch'leri (statik, şekil, yol; instanced ve GPU güdümlü LOD yolu, WebGL2 CPU
      ikizi), HLOD proxy'leri, ailesiz foliage (kaya; impostor değil). Bitki aileleri PG2'de kalır. *Şema:*
      `forge.material` `weather` (ıslanma 1, gözeneklilik 0,5, kar kabulü 1, birikinti kabulü 1 — W6 çizer;
      sürüm aynı, eski dosyalar okunur); ıslanma ve kar kabulü 0 olan materyal kopyalanmaz. WES
      `surface.verticalWetting` / `windwardWetting` (`@3`'e, sürüm artmadı). Details şemadan. SDK yüzeyi
      değişmedi (0.1.17).
      **Kanıt:** `surfaceWeather.smoke.ts` (gerçek WebGPU + WebGL2; Derekavak'ta dev kancasıyla kırmızı küp,
      tepe plakası, starter kayası; yüzlere dik bakan pozlar, yama renk değişimi): ıslakta üst 0,321 > yan
      0,062 > alt 0,000, döşeme (statik mesh) 0,261, terrain 0,262, kaya 0,510; karda üst / döşeme / terrain
      aynı renk (82/136/192; blok kırmızısı karı boyamıyor), dik yan ve alt 0. instanced, `staticPath=gpu` ve
      WebGL2 aynı sayılar; yüzey ve hava değişiminde pipeline +0. Uzak görünüm (P2, HLOD 10 / 22) çekimleri
      `render-refs/candidates/weather-far-*.png`, yakın pozlar `weather-<yol>-<poz>-<durum>.png`. Render
      smoke'u (15), yağış (beş yol, pipeline +0), siper, terrain örtüsü ve editör `world.spec` (gerçek WebGPU)
      geçti.
      **Ölçüm** (R1, gerçek WebGPU): `measure:weather` (`2026-11-26T12-28-07-468Z-weather.json`) Derekavak GPU
      açık / ıslak / karlı 2,46 / 2,39 / 2,49 ms, L03 0,35 / 0,32 / 0,34 ms; gönderim ~1,0, ana iş parçacığı
      ~1,5 ms (G6 değişmedi); bütün durum ve geçişlerde pipeline ve shader modülü +0. Şehir (`measure:city`,
      yeni `FORGE_CITY_SURFACE`, high; `…12-34-49-030Z` / `…12-39-48-037Z` / `…12-44-49-250Z-city.json`) kuru /
      ıslak / karlı GPU sokak 3,49 / 3,46 / 3,72, meydan 4,43 / 4,58 / 4,58, iç 4,67 / 4,94 / 5,01, yüksek
      4,38 / 4,58 / 4,59 ms (en çok +0,34; bütçe 0,8), draw sayısı aynı.
      **Sınırlar:** siper en yakın texel'den okunur: siper sınırı (saçak, platform duvarı dibi) 6–25 cm'lik
      dişlerle görünür (W3'ten). Yüzey ıslaklığı henüz yağışa bağlı değil (W5); önizlemede `setSurface` ile
      görülür. Ailesiz foliage'ın impostor'ı ve uzak billboard'ları ıslanmaz / karlanmaz. Siper smoke'unun
      "kulübe kaldırılınca" eşiği mutlak 0,1'den dışarıdaki yağmurun %30'una çekildi: aynı poz W4 bağlıyken
      ve değilken 0,09–0,10 ölçüyor (eşik sınırdaydı). Ölçüm smoke'unda bir yüzey değişikliği ekranda birkaç
      kare sonra görünüyor (iki adım yetmedi, altı adım); sebebi ayrıca aranmadı.
      **Görsel kabul:** kullanıcı, 2026-11-26.
- [x] **W5 Yağışla ıslanma, karlanma, kuruma.** Kullanıcı görsel kabulü 2026-11-27.
      Yüzey durumu modeli (W0'da) + hava
      bağı, katmanın `weather` alanı ve Details'i, yamalı kuruma, kayıt oyunu (C).
      *Kapı:* HV-05, 08, 09.
      **Kod 2026-11-26 (`ce38ed2`):** *Hava bağı:* WES `surface.weatherDrivesSurface` (şemada kapalı, HK2;
      Add Actor ve yeni level şablonu açık yazar, World Builder'ın yazdığı WES de açık olur — greybox bugün WES
      yazmıyor) ve modelin oranları (`puddleFillRate`, `puddleDrainRate`, `snowDepthRate`, `snowDepthMeltRate`,
      `snowMaxDepth`; `@3`'e, sürüm artmadı). Açıkken denetleyici `advanceSurfaceCondition`'ı canlı yağışla
      sürer (adımın başı ve sonu yağışının ortalaması); kapalıyken 5a yolu birebir. Saf model (Codex X1):
      kayıttan gelen bozuk durum temizlenir; HV-05 sıra testleri ve 1 / 30 / 60 / 144 Hz ile tek adım 1e-9 içinde.
      Denetleyicide de 30 / 60 / 144 Hz tek adıma 1e-9 içinde eşit, hava geçişinde 30 ile 144 Hz 1e-4 içinde;
      saat atlaması süre değil, pause durdurur. *Yamalı kuruma:* nokta seviyenin ıslaklığını ve birikmiş suyunu
      ne kadar geç kuruduğuyla görür (`patchyWetness`, `dryingLateness`; CPU ikizi `surfaceResponse.ts`, TSL
      `surfaceCover.ts`): iki oktav dünya gürültüsü + oyuklar (statikte materyalin AO'su, terrain'de tile
      normallerinin ıraksaması). Islaklık 0 / 1 iken görünüm W4'le aynı. *Katman (Codex X2):* `forge.terrain`
      veri belgesinde katmanın `weather`'ı (`wetting`, `porosity`, `snowAccept`, `wetPhysicalMaterial`; boşsa fizik
      materyalinin varsayılanı, `mud` kar 0), `layerWeather.ts`; terrain örtüsü katman ağırlıklarıyla karışmış
      tepkiyle (katman başına uniform; eskiden sabit varsayılan). Details: Landscape > Paint'te etkin katmanın
      Weather'ı (şemanın `TerrainLayerWeatherFields`'ı), tek Undo. *Kayıt:* canlı dört büyüklük A7'de; kayıt
      kaldığı yerden sürer, yükleme sonrası iki dünya aynı adımlarla birebir aynı; level baytları değişmez.
      *Editör:* önizlemede `Surface` (dört büyüklük) ve `Simulate` (1 / 5 / 20 / 60 dk'yı dört saniyede oynatır);
      kaydedilmez, Undo'ya girmez. Ajan WES alanlarını `forge edit set surface.weatherDrivesSurface=true` ile yazar;
      katmanın `weather`'ı terrain veri belgesindedir (`forge edit` level'ı yazar). SDK yüzeyi değişmedi (0.1.17).
      **Kanıt:** `weatherSurface.smoke.ts` (gerçek WebGPU, Derekavak, dev kancası `advanceEnvironment`): yağmur
      (kuru → ıslanırken → ıslak → birikinti → önce film, sonra su kurur → kuru) ve kar (örter → kalınlaşır → önce
      kalınlık, sonra örtü erir, zemin ıslak kalıp kurur) serileri, sıra canlı durumdan, görüntü kurudan ayrılıp
      aynı kuruya döner, pipeline +0; çekimler `render-refs/candidates/w5-<seri>-<n>-<an>-<low|p2>.png`, kayıt
      `render-refs/runs/*-w5-surface.json`. Render smoke'u (20 poz) referanslarla aynı; yağış (beş yol), siper,
      terrain örtüsü ve statik hava smoke'ları W4 sayılarıyla birebir; editör `world.spec` (önizleme ve Simulate
      kayda ve Play'e sızmaz) ve `landscapePaint.spec` (katman Weather'ı, Undo, kayıt) gerçek WebGPU'da geçti.
      **Ölçüm** (R1, gerçek WebGPU): `measure:weather` (`2026-11-26T13-35-36-367Z-weather.json`; yeni durumlar hava
      bağı açık, ölçülürken yüzey ilerler) Derekavak GPU açık 2,19 / ıslak 2,42 / karlı 2,38 / ıslanırken 2,46 /
      kururken 2,60 ms, L03 0,29 / 0,34 / 0,38 / 0,33 / 0,33 ms; gönderim ~0,9–1,0, ana iş parçacığı ~1,4–1,5 ms
      (G6 değişmedi); bütün durum ve geçişlerde pipeline ve shader modülü +0. Şehir (`measure:city`, high, yeni
      `FORGE_CITY_SURFACE=drying`: ıslaklık 0,5 + birikinti 0,7; `…13-45-33-906Z` kuru / `…13-54-22-782Z` kururken):
      sokak 3,38 / 3,84, meydan 4,41 / 4,73, iç 4,74 / 5,02, eşik 5,00 / 5,32, cephe 5,08 / 5,50, yüksek 4,42 /
      4,85 ms (en çok +0,46; draw sayısı aynı).
      **Sınırlar:** yamalı kurumanın gürültüsü pikselde iki oktav (sekiz karma): kururken şehirde +0,3–0,46 ms;
      bütçenin (0,8) W6 birikinti ve W7 kar yüksekliğine kalan payı ~0,35 ms, gerekirse tek oktava iner. Islanma
      da aynı yamalarla başlar (yön ayrımı yok). Uzak harita ve impostor'da oyuk yok, yalnız gürültü. Terrain
      katman `weather`'ını değiştirmek terrain görünümünü yeniden kurar (yalnız Details'teki commit'te). Yeni level
      şablonundaki `snowAccumulationRate: 0` kaldırıldı (hava bağıyla kar hiç birikmezdi).
      **İnceltme 2026-11-26 (`f98844f`, kullanıcı tasarımı):** *Yayılma sınırı ve yamalı kar.* WES `surface`'e
      `wetSpread` / `snowSpread` (0–1, varsayılan 1) ve `patchSize` (0,25–4, varsayılan 1; gürültünün 6 m ve
      1,7 m katmanlarını birlikte ölçekler); `@3`'e, sürüm artmadı. Görünümün girdisi canlı büyüklük × spread
      (ıslaklıkta `wetness` ve `puddleFill`): yamalar oyuklardan başlar, sınırda durur; canlı durum, hızlar ve
      `surfaceCondition.ts` değişmez (Surface satırı 1,00'e çıkar, birikme `wetness === 1` ister). Kar aynı
      desenden (`patchySnow`; aynı gürültü ve oyuk sırası, gürültü pikselde bir kez): önce oyuklar, erirken
      parça parça açılır; eğim, yükseklik, siper ve `snowAccept` payları aynen. Üçü 1'de uçlarda görünüm aynı;
      ara kar artık yamalı (hava bağı kapalı level'larda da, bilinçli). CPU ikizi `surfaceAmountAt` aynı formül.
      Terrain ve statik yüzeyler aynı `factors`'tan geçer; PG2 bitki aileleri kendi tepkisinde. Dev kancası
      `setSurfaceSettings`. SDK yüzeyi değişmedi.
      **Kanıt:** `surfaceResponse.test.ts` (varsayılanlarda uçlar, spread sınırı, patchSize ölçeği);
      `surfaceWeather.smoke.ts` gerçek WebGPU (instanced, GPU güdümlü) ve WebGL2'de W4 sayılarıyla birebir,
      spread / patchSize değişimi ve yarım kar dahil pipeline +0; kontrol çekimi
      `render-refs/candidates/weather-instanced-top-patchy.png`.
      **Ölçüm** (`measure:city`, high, kar, sokak + meydan, eski / yeni shader art arda): ilk çift sokak 5,70 /
      5,38, meydan 7,03 / 5,67; ikinci çift sokak 4,53 / 4,50, meydan 9,54 / 9,47 ms (`…16-52-05-407Z` …
      `…17-02-19-487Z-city.json`). Koşular arası makine gürültüsü farktan büyük; yan yana çiftte fark yok
      (eski kodda da kar varken gürültü hesaplanıyordu, eklenen bir smoothstep).
      Kullanıcı görsel kabulü bekleniyor.
      **W5 sonrası (2026-11-26, kullanıcı kararları; `4522d2d`, `d56944d`, `4c56ffa`, `38a80f2`, `8acbf1c`, `3581aad`):**
      *SSR:* three'nin ayna SSR'ı isabeti metalness ile ağırlıklandırıyordu; metal olmayan her yüzey (ıslak
      zemin, plastik, ahşap) sıfır alıyordu. Sahne pass'i MRT `specular` (eski `metalrough`, aynı RG8) R
      kanalına materyalin kendi speküler yansımasını yazar (F0 / F90'ın split-sum ortam BRDF'i, roughness'ta,
      SSR'nin 1 − (N·V)² teriminin bölümü, `maxRoughness`'a doğru söner; ışıksız materyalde 0); isabette Sky
      Light PMREM'inin o pikseldeki yansıması çıkarılır, SSR ortam yansımasının yerine geçer. Alfa kesimli
      materyal (çimen, yaprak) SSR almaz (titreme). Post Process `ssr`: Max Roughness, Intensity, Quality
      (32–64 adım), Thickness, Refine (`binaryRefine`, plan anahtarında). *Islaklık üç kademe:* yukarıdaki
      tasarım 6'nın mikro birikinti notu (`surfaceResponse.ts` `patchyWater` / `wetPatchRoughness` /
      `poolShare`, TSL `surfaceCover.ts` aynı formül, `factors` vec4: koyulaşma, kar, yama, birikinti); WES
      `surface.puddleMaxSlopeDeg`, `wetGloss`, `puddleCore`. *`forge.puddle` `followWeather`* (varsayılan
      açık): yazılan seviye tam doluluk; canlı `puddleFill` suyu (1 − doluluk) × en derin nokta kadar indirir
      (uniform, kıyı geriler), planar yakalamanın düzlemi yeniden kurulmadan iner, boşalınca gizlenir; WES yoksa
      dolu. **Kanıt:** etkilenen testler (`surfaceResponse.test.ts` üç kademe, yama içinde birikinti, Wet Spread
      koyulaşmayı kesmez; `puddle/render.test.ts` hava doluluğu); `surfaceWeather.smoke.ts` dört koşu pipeline
      +0 (kaya eşiği parlamayan ıslaklığa göre 0,03); `puddle.smoke.ts` geçti; Derekavak'ta yağmurda SSR
      kontrol çekimleri. Kullanıcı görsel kabulü bekleniyor.
- [x] **W6 Halkalar ve birikintide rüzgâr.** Yeniden kapsam (kullanıcı, 2026-11-26): mikro birikinti ve
      `followWeather` W5 sonrasında yapıldı; çukur haritası Faz 7 sonrasına ertelendi. Kalan: halka düğümü
      (ortak TSL, hücre karmalı, birkaç katman; yoğunluk anlık yağmur şiddeti, uzakta söner; materyal
      birikintisi ve `forge.puddle`), materyal birikintisinde rüzgâr dalgacığı (`forge.puddle`'ın
      `puddleWind`'i gibi, WES rüzgârıyla), WES ayarları editörde. *Kapı:* HV-06 (çukur maddesi hariç).
      **Kod 2026-11-26 (`95e0ae5`; tasarım kullanıcı onaylı):** *Halka:* saf kural ve CPU ikizi
      `engine/environment/rainRipples.ts` (testli), TSL `render/materials/waterRipples.ts` aynı formül. Hücre ızgarası
      (`rippleSize`, katmanlar × 1 / 0,73 / 1,37, saatleri kaydırılmış); hücrede bir damla: merkezi ve zaman ofseti
      karmayla, düşüp düşmediği karmanın etkin paya (`rippleDensity` × canlı yağmur, hava geçişinin karışımı dahil)
      göre. Halka 0,8 sn'de hücrenin 0,25'ine büyür ve söner; merkez ± 0,125, yarıçap + genişlik hücreden taşmaz:
      katman başına tek hücre okunur, dikiş yok. Eğim analitik türev. Uzakta söner (15–40 m × boy / 0,25) ve piksel
      halkanın genişliğinden büyüyünce (`fwidth`, dalın dışında). Saat render dünyasının simülasyon saniyesi (pause
      durdurur), 4096 periyotta sarılır. Yağmur 0'da tek uniform dal kapalı, su kalır. *Nerede:* materyal birikintisi
      (`factors.w`), ıslak yamada × 0,15, `forge.puddle` suyu (kıyı geçişi × yağış siperi); kar örtüsü halkayı örter.
      Statiklerde normal artık her ağırlanan materyalde bağlanır (normal map yoksa geometrininki); terrain
      `cover.nodes()`'un normal yolundan alır (terrain.ts'e dokunulmadı). *Rüzgâr:* materyal birikintisinde
      `forge.puddle`'ın prosedürel tepeleri (yön, paket / esinti gürültüsü, `PuddleWindMotion` fazı); doku detayı yok
      (piksel dalında örtük türevli doku okunamaz) ve tohum merkezi olmadığı için kıvrımsız. *Ayarlar:* WES `surface`
      `rippleStrength` (0–2, 2), `rippleSize` (0,05–1 m, 1), `rippleDensity` (0–1, 1), `windRippleStrength` (0–2, 2);
      `@3`'e, sürüm artmadı; Details şemadan (Rain Ripple Strength / Size / Density, Wind Ripple Strength). *Materyal:*
      `forge.material` `weather.puddleAccept` artık yama, birikinti ve halkayı çarpar (dördüncü `materialReference`;
      koyulaşma kalır); terrain katmanında alan yok, 1. *Girdi:* render dünyası yüzey girdisini (WES durumu, ayarlar,
      rüzgâr, yağmur, saat) bir kez kurar; terrain ve `forge.puddle` `ctx.surfaceWeather.input`'u okur. SDK yüzeyi
      değişmedi.
      **Kanıt:** `rainRipples.test.ts` (yağmursuz 0, sıklık × yağmur, uzak ve piksel sönümü, hücre sınırında süreklilik,
      saat sarması, `puddleAccept`); etkilenen birim testleri (95) geçti. `surfaceWeather.smoke.ts` gerçek WebGPU
      (instanced, GPU güdümlü) ve WebGL2: W4 / W5 sayıları aynı; tam birikintide 13 karelik değişim açık havada 0,00,
      yağmurda 1,34 / 2,28 / 2,03; halka ayarları ve hava değişimi pipeline +0. `puddle.smoke.ts` gerçek WebGPU:
      3 m'den aynı yağmur ve rüzgârda halka gücü 2'de su değişimi 0,60, 0'da 0,22; pipeline +0. Kontrol çekimi
      (Derekavak, yağmur, SSR + TRAA route ile; level yazılmadı) `render-refs/candidates/w6-derekavak-rain-ssr.png`,
      smoke adayları `weather-*-top-ripples-*.png`, `puddle-derekavak-rain.png`.
      **Sınırlar:** `measure:weather` / `measure:city` bu adımda koşulmadı (W9'da); birikintili pikselde halka üç
      katman, rüzgâr altı karma gürültü ekler. `forge.puddle` 18 m'den bakan pozda halka piksel sönümüyle neredeyse
      yok (tasarım gereği). Rüzgâr tepeleri yağmur ön ayarının büyüttüğü rüzgârla güçlü görünebilir (görsel ayar
      kullanıcıda). Çukur haritası Faz 7 sonrası.
      **Kullanıcı görsel kabulü 2026-11-27.**
- [x] **W7 Terrain kar yüksekliği.** CPU ikiziyle. *Kapı:* HV-07, 08. — C
      **Uygulama (2026-11-27):** Yamalı evrede mevcut arazi yüksekliği kullanılır. Örtü kapandıktan sonra `snowDepth`,
      eğim, rakım ve katmanın kar kabulüyle yükseltiyi belirler. `snowSpread` örtünün tamamlanmasına
      izin vermezse yükselti oluşmaz. Yükselen yüzeyin rengi, gölgesi ve ölçülen yüksekliği aynı yer değiştirmeyi
      izler. Yapı, yol ve birikinti altındaki arazi aynı kar hesabını kullanır. Editörde World Environment
      önizlemesindeki *Simulate* yüksekliği gösterir.
      **Güncel WebGPU kontrolü:** Derekavak'ta ince duvar, çatı ve alçak yol çevresindeki altı sabit
      noktada 40 cm örtü, 6 / 19 / 23 / 48 m kamera mesafelerinde 1 cm tolerans içinde kaldı.
      Çatı altında aynı zemin piksellerinin beyazlığı ilk 1 cm yükselişte korundu.
      **Önceki siperli sürümün doğrulaması:** gerçek WebGPU'da Derekavak'ın açık arazisinde 4.096 yamalı kar örneğinde GPU ile CPU
      arasındaki en büyük fark 0,5 mm. Kar 40 cm'ye ulaştı ve eriyince tabana döndü. Çatı, alçak yol yüzeyi ve
      `forge.puddle` altında yükselme görülmedi. Kar sıfırken G8, Derekavak, OpenWorldTest ve Island'da geçti
      (tam çözünürlükte en büyük collider farkı 2,93 mm). Derekavak'ın 67 kaynak dosyası aynı baytları taşıyor.
      Editör smoke'unda *Simulate* ile oluşan derinlik level kaydına ve Play'e geçmedi.
      **GPU ölçümü:** Derekavak P2, 1080p `high`, beş tur. Kar yüksekliği tek başına +0,07 ms, karsız
      sahneye göre kar örtüsü ve yüksekliği birlikte +0,26 ms (medyan); pipeline +0. Tam kareyi içermeyen
      778 zaman damgası örneği çıkarıldı. Kayıt `2026-11-27T09-00-13-418Z-snow-depth.json`. Yağmur ve ıslak
      yüzey bileşimlerinin faz ölçümü W9'da. Görsel adaylar `w7-derekavak-p2-flat-snow.png`,
      `w7-derekavak-p2-snow-depth.png` ve `w7-derekavak-snow-depth.png`.
- [x] **W8 Canlı yüzey fiziği.** Hava duyarlı örnekleyici (saf; mevcut araç
      testleriyle), efekt materyali. Teker bağı 6d,
      iz Faz 8. *Kapı:* HV-13. — X (saf) + C
      **Uygulandı (`24f9983`):** Temasta boya, kar ve katmanın seçtiği ıslak materyal karışır. Tutuş, efekt verisi ve lastik sesi aynı teması kullanır. Açık arazide W7 CPU sondasıyla fark test edilen noktalarda 1 mm'nin altında. Statik fizik siperi ve hazırlanmış su altında taban profili kullanılır. Onaylı W7 çiziminde bu alanlarda kar görünmeye devam edebilir. HV-13 için 16 dosyada 139 odaklı test, kaynak ve test tip denetimleri geçti. Son gerçek WebGPU kabulü 8c ve F8-P hazırken W9 ve 8j ile birlikte.
- [x] **W9 Kapı.** `npm run measure:weather`, smoke'lar (`precipitation`, `weather`,
      `terrainSnow`), editör smoke'u, belgeler, kullanıcı görsel kabulü. — C
      **Ölçüm (2026-12-04, RTX 3060, Chrome WebGPU):** `measure:weather` 3/3 geçti.
      Sekiz hava geçişinde yeni pipeline ve shader modülü oluşmadı. Derekavak P2'de aynı
      hava durumunun çizilen ve gizlenen yağış katmanı karşılaştırmasında yağmur +0,193 ms,
      kar +0,094 ms GPU farkı verdi. Hareketsiz kamerada siper yeniden çizilmedi.
      Ham kayıtlar `ForgeReference/render-refs/runs/2026-12-04T12-5*-weather*.json`.
      **Çizim:** Yağış, siper, yüzey havası, arazi karı ve birikinti smoke'ları 13/13 geçti.
      WebGPU senaryolarıyla birlikte mevcut WebGL2 kontrolleri de koştu. HV-07'de tam
      karın CPU karşılığıyla en büyük farkı 1,46 mm. Mevcut görsel referanslar korundu.
      **Editör WebGPU:** 6/6 geçti. World Environment önizleme ve Play ayrımı,
      siper ile derin kar önizlemesi, yağmur sesi ve Vehicle Pilot sürüşü kapsandı.
      **5 Aralık 2026:** Kullanıcı beklenen tüm görsel kabulleri onayladı. W9 ve Faz W kapandı.

Sıra: W0 → W1 → … → W9. W7, W5'ten sonra W6'dan önce alınabilir; W8, W7'den
sonra gelir.

#### Kabul matrisi

| ID | Koşul | Kanıt |
|---|---|---|
| HV-01 | Yağış şiddet, rüzgâr ve kaliteyi izler; pause'da durur; kamera hızlı dönerken iz, sıçrama ve hacim sınırı görünmez | Gerçek WebGPU smoke'u + görsel kabul |
| HV-02 | Çatı altında yağış kesilir, arazi kuru kalır. Kapı eşiğinde ve akışla gelen binada yağış siperi izlenir. | Sabit pozlar (içeri, eşik, dışarı) + hücre döngüsü |
| HV-03 | Hava geçişi kesintisiz; geçişte pipeline ve shader modülü +0; Sky Light yakalaması hız sınırında | Saf test + `measure:weather` |
| HV-04 | Aynı ıslaklıkta yatay > dikey > alta bakan; kaya, çatı, yol, şekil, HLOD ve terrain aynı kuralda | Saf test + pozlar |
| HV-05 | Yağınca ıslanır; kesilince önce düz zemin, sonra birikintiler kurur; kar kalkınca zemin ıslak kalıp kurur | Deterministik sıra testi + zaman serisi çekimleri |
| HV-06 | Birikinti çukurda ve düzlükte oluşur, yamaçta ve siper altında oluşmaz; halka yalnız yağmurda; `forge.puddle` seviyeyle iner | Çukur haritası testi + pozlar |
| HV-07 | Kar yüksekliği artar ve iner, zemin ile üst sınır arasında kalır. Duvar çevresindeki düz arazide sabit dünya noktaları kamera hareketi boyunca aynı kalınlığı korur. LOD / tile sınırında çatlak yok | GPU okuması ↔ CPU formülü + pozlar |
| HV-08 | Authored yükseklik, paint, fizik materyali, collider ve G8 değişmez (okunan profil yalnız W8 ile canlıdır); önizleme kayda ve Play'e sızmaz | Bayt karşılaştırması, G8, editör smoke'u |
| HV-09 | 30 / 60 / 144 Hz aynı sonuç; saat atlaması birikim değil; kayıt / yükleme kaldığı yerden; yeni hücre güncel durumla gelir | Saf testler + hücre döngüsü |
| HV-10 | WES yoksa, hava açık ve durum 0 iken görüntü bugünkü gibi; eski level baytları değişmez | Render smoke'u + bayt karşılaştırması |
| HV-11 | Bütçe tutuyor (aşağıda), hücre döngüsünde GPU / JS sızıntısı yok | `measure:weather`, R1, gerçek WebGPU |
| HV-12 | Uzak temsil tutarlı: HLOD proxy'si, uzak bitki ve terrain yakınla aynı ton | Yakın–uzak pozlar |
| HV-13 | Grass / toprak / kum karlandıkça kar profiline geçer, eriyince aynı sayılara döner; çamur ve su altı değişmez; karışık boyada ağırlıklı; siper altında taban; görünen kar ile fizik aynı noktada aynı kararı verir; hava bağı kapalıyken profil bugünküyle birebir | Saf testler (CPU ikizi) + mevcut araç testleri |

**Bütçe (öneri; R1, 1080p `high`, Derekavak P2, sağanak / yoğun kar).** Yağış
≤ 0,8 ms GPU; siper haritası yenilendiği karede ≤ 1,0 ms GPU, duran karede 0;
örtü + birikinti + kar yüksekliği toplam ≤ 0,8 ms GPU; G6 değişmez (gönderim
≤ 3 ms, ana iş parçacığı ≤ 6 ms). Şehir ve iç mekân sahneleri de ölçülür
(`measure:city`, `measure:heavy-props -g zones`).

Karar kaydı [mimari raporda](../planned/FORGE_WEBGPU_ARCHITECTURE.md#faz-w-hava-kararları-hk1hk10).

#### Riskler

| Risk | Karşılık |
|---|---|
| TRAA saydam damlayı bulandırır | W1'in ilk işi; iki yol ölçülür |
| Örtü her statik pikselde maliyet | W4'te şehir / statik ölçümü; materyal kabulü 0 ise katkı derlenmez; uzak kademede siper okunmaz |
| Doku sınırı (aşama başına 16) | Terrain fragment'i bugün 6 doku + gölge kaskatları + PMREM; siper ve çukur haritası birer dizi dokusu, W3'te sayılır, Faz 8'e yer kalır |
| Duvar çevresinde kamera hareketiyle çukurlar belirir | Terrain karı siper haritasından bağımsızdır. HV-07 ince duvar boyunca sabit noktaları farklı kamera mesafelerinde ölçer. Alçak yolların kara gömülmesi bu davranışın parçasıdır. |
| Görünen kar ile fizik ayrışır | Tek saf maske, CPU ikizi; HV-07 ve HV-13 aynı noktaları karşılaştırır |
| Boyanmış kar (collider üst yüz) ile yağan kar (collider taban) karışır | İki ortam ayrı hücre bilgisi; sözleşme tasarım 9, uygulama Faz 8 |
| Çukur haritası tile sınırında kopar | Komşu payı ve sığ derinlik sınırı; saf test iki tile'ı tek parçayla karşılaştırır |
