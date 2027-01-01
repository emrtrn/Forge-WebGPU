# Forge WebGPU

Açık dünya oyunları için WebGPU tabanlı oyun motoru + editörü. Forge'un (WebGL,
`C:\Users\emret\Desktop\Forge`) yerini alır. Bu depo yalnız motordur: oyunlar
ayrı depolarda yaşar; GDD, oyun fikri ve türe özgü taksonomi buraya girmez.

**Ürün tezi** ([mimari §0.0](docs/planned/FORGE_WEBGPU_ARCHITECTURE.md)): AI
ajanıyla büyük oyun yapmak için. İnsan istem yazmadan editörden düzenler; ajan
az token harcayan hazır sistemle çalışır. Bir özellik yalnız bu iki yüzeyden
birine hizmet ediyorsa girer; eski oyunların kullanımı ölçüt değil. Kapsam
kararları plan K12'de; taşınmayan Forge kodu `forge-webgl-final` etiketinde.

## Belgeler

- [Yeniden inşa planı](docs/planned/FORGE_WEBGPU_REBUILD_PLAN.md): faz sırası,
  kutular, K kararları, ilerleme kaydı. Kutular bayatlayabilir; durumu kodla
  doğrula.
- [Mimari rapor](docs/planned/FORGE_WEBGPU_ARCHITECTURE.md): katmanlar, veri
  modeli, şema kaydı, kayıt servisi, SDK, A kararları. Çelişkide rapor geçerli.
- [Mimari harita](docs/architecture/ARCHITECTURE.md): rapordan kısa özet;
  kararları tekrar yazmaz, haritadaki bir şey değişirse aynı commit'te güncellenir.
- [Oyun üretim akışı](docs/reference/GAME_PRODUCTION_WORKFLOW.md): ilk oynanabilir
  kesit, görsel inceleme, asset kabulü ve oyun projesinde doğrulama.
- [Taşıma günlüğü](docs/PORT_LOG.md): Forge özellik envanteri, taşınan
  modüller, port bekleyen düzeltmeler (plan §7).
- [Arşiv](docs/archive/INDEX.md): biten fazların ayrıntısı.
- Kararların hepsi kapalı. Yeni bir mimari soru çıkarsa varsayma, sor.

### Plan belgesi düzeni

- Tek ana plan. Faz başına ayrı yaşayan plan belgesi açılmaz.
- Kutu kapanınca plan kutusu, mimari rapor ve plan §11 ayrı bir docs
  commit'inde güncellenir.
- Faz kapanınca (kapısı geçti, bütün kutuları işaretli) o fazın plan bölümü
  kapanış docs commit'inde olduğu gibi `docs/archive/PHASE_<faz>.md`'ye taşınır;
  planda kısa özet + bağlantı kalır, §11 planda kalır, `docs/archive/INDEX.md`'ye
  satır eklenir. Kararlar raporda kalır, arşive gitmez.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `npm run dev` | Dev server, port **5183** (`strictPort`) |
| `npm run dev -- --engine-content` | Aynı editörde motor içeriği ve bütün paketler yazılabilir; örnek proje salt okunur kalır |
| `npm run gate` | Push öncesi kapı: aşağıdakilerin hepsi |
| `npm run typecheck` | `tsconfig.json` (tarayıcı, `src/`, testler hariç) + `tsconfig.tests.json` (`src` testleri, Node tipleriyle) + `tsconfig.tools.json` (Node, `tools/`, `src/engine` ve import ettiği `src` modülleri; DOM yok) + `tsconfig.smoke.json` (`tests/smoke`, Node + DOM) |
| `npm run verify:layers` | Katman denetimi + öz-testi |
| `npm run verify:file-size` | Dosya bütçesi: 800 satırda uyarı, 1.500'de hata |
| `npm run verify:node-load` | `src/core` ve `features/*/schema.ts` düz Node'da yüklenir |
| `npm run verify:assets` | `content/` (motor içeriği + paketler) ve `samples/*/content/` asset kapısı: tür + lisans + kaynak, meta'sız ikili, çift GUID, asılı referans, paket bağımlılık yönü; aynı kökte tanımı olmayan terrain parçaları ve tanımda listelenmeyen tile'lar (`orphan-terrain-part`), yalnız raporlar |
| `npm run assets:index` | `.forge-cache/asset-index.json` önbelleğini yeniden üretir (commit'lenmez) |
| `npm run verify:sdk-api` | SDK yüzeyi `src/sdk/api.snapshot.txt` ile aynı ve `src/sdk/CHANGELOG.md`'nin en üst girdisi `API: <hash>` taşıyor; yüzey değişince `npm run sdk:snapshot` + changelog girdisi aynı commit'te |
| `npm run check:projects` | `samples/*` ve `forge.projects.local.json`'daki oyun projeleri: `forge check` + proje asset kapısı + başsız açılış |
| `npm run forge -- check --project <yol>` | Oyun projesi sözleşme denetimi (sürüm, derleme, import sınırı); `dev` aynı projeyi `devPort`'unda açar |
| `npm run forge -- edit --project <yol> --level <klasör> [--json] <komut>` | Ajan düzenleme komutları (A12): `add`, `move`, `delete`, `set <yol>=<değer>`, `reset`; okuyan `find`, `show <id>`; `-` stdin'den satır başına bir komut, tek kayıt. Editörün işlemleri, kayıt servisi; dev server gerekmez, açık editör kendiliğinden tazelenir. Motor içeriği ve paketler yalnız okunur. Kullanım `tools/edit/args.ts` başında |
| `npm run forge -- zones --project <yol> --level <klasör> [--json] [--floor <y>] [--dry-run]` | Bölge sistemi (plan 5c R9b Z4, `tools/zones/`): level'ın duvarlarından (küp şekiller ve en uzun kenarı ≥ 1,5 m statik mesh'ler) odaları ve kapıları bulur, her odaya `forge.zone`, her kapıya `forge.portal` yazar; `generated` olanları değiştirir, kullanıcınınkileri korur, kararlı GUID'lerle tek kayıt (`forge edit` gibi, dev server gerekmez). Editörde World Settings > Zones > Generate Zones aynı planı tek Undo ile uygular |
| `npm run forge -- stats --project <yol> --level <klasör> [--json] [--top <n>] [--save-rivers <dosya>] [--compare-rivers <dosya>]` | Sahne maliyet raporu (plan 5c R5, `tools/stats/`): aktör, bileşen, statik mesh yerleşimi, benzersiz model / model + materyal birleşimi, kaynak üçgen, şekiller, saydam / çift yüzlü materyal, statik / şekil batch'i, görünüm ve gölge kaskadı başına draw, foliage, HLOD, yerleşmiş üçgene göre ilk n model; nehir ekosisteminde kesim × kıyı × katman başına aday / uygun / yerleştirilen / ret nedenleri (tam yoğunlukta tahmin). `--save-rivers` nehir raporunu dosyaya yazar (tek yazdığı şey), düzenlemeden sonra `--compare-rivers` değişen hücreleri, bağımlı katmanları ve aynı kalan kıyıları verir. Level'a yazmaz; motor / paket level'ı da |
| `npm run forge -- generate (--project <yol> \| --pack <id> \| --library) --recipe <dosya> [--force] [--dry-run] [--json]` | Prosedürel tarifi üretir (bitki planı PG1, `tools/procgen/`): `forge.rockRecipe` → tohum başına LOD GLB'leri + meta (köken `generated`, `generated` kaydı, LOD0'da `collision.convex`) + foliage türü; `forge.surfaceTextureRecipe` → döşenebilir renk / normal / ORM PNG; `forge.buildingRecipe` → prototip başına bina GLB'si + meta (collision kutusu, `entrances`; ön ayarlar `--pack anatolian-town`); `forge.propRecipe` → tek sokak donatısı GLB'si + meta (lamba, levha, direk, duba, kutu, bank, pano; aynı pakette). Çıktı tarifin yanındaki `<ad>/` klasöründe, GUID'ler tarif GUID'inden, ikinci koşu aynı baytlar; var olan çıktı `--force` ister, bırakılan kendi dosyaları silinir. `--pack starter` motor deposunda starter ön ayarlarını yeniden üretir |
| `npm run import:forge -- --forge <Forge public> --project <yol> --level <yol>…` | Forge WebGL level'larını ve kullandıkları asset'leri projeye alır (`--dry-run` yalnız rapor, `--force` var olan level'ı değiştirir); çevrilmeyen alan level raporunda fazıyla. `--pack starter` starter paketini yeniden üretir (`tools/import-forge-webgl/starterSeeds.ts`); `--compare` kaynak / hedef sayımını yazar, açıklanmayan farkta hata |
| `npm run create-project -- <hedef> --id <ad>` | `samples/starter`'dan depo dışında yeni oyun projesi (`--register` yerel listeye ekler) |
| `npm run forge -- fracture bake --project <yol> --asset <dosya.fracture.json>` | Kırılma verisinin kapalı, dışbükey GLB modelinden meta dosyalı `.fracture.bin` üretir ve JSON varlığına bağlar (8h). Model editöründeki Bake & Save aynı işlemi kullanır. |
| `npm run world:random -- --project <yol> --out <level klasörü>` | Birkaç seçimden greybox dünya: brief + level (`content/levels/<ad>/`), kayıt servisinden; proje `contentPacks`'te `worldbuilder` seçmeli; var olan level `--force` ister; ayarları ve sahne ayarı aktörleri (ortam, yönlü ışık) kalır, gerisi yeniden kurulur. Editörde Add Actor > Terrain > World Builder… aynı üretimi çalıştırır (önizlemeli, açık level'a) |
| `npm run world:brief -- --project <yol> --brief <klasör>/<ad>.worldbrief.json` | Brief'ten level'ı yeniden kurar (aynı GUID'ler, aynı baytlar) |
| `npm run world:offroad` | `samples/offroad`'ın off-road deneme level'ını üreticiden yeniden yazar (Faz 8, F8-I; `tools/world/offroadTestWorld.ts`): çamur / kar / kum yamalı yol, Doruk K-180 (`vehicles` paketi). Test, commit'li dosyaları üreticiyle karşılaştırır |
| `npm run bench:level` | 50.000 aktörlük ölçek ölçümü (kapıda değil) |
| `npm run bench:outliner` | Outliner'ın 50.000 aktördeki ölçümü (Playwright, başlıklı Chrome, gerçek WebGPU, port 5283, editör smoke'unun geçici proje kopyası; `tests/editor/*.bench.ts`): ilk kurma ≤ 150 ms, seçim p95 ≤ 16 ms, kaydırma çizimi p95 ≤ 16 ms, arama tuşu ≤ 50 ms, DOM satırı ≤ 200; rapor `.forge-cache/bench/outliner/report.json`. Kapıda değil |
| `npm run test` | Vitest; testler modülün yanında (`*.test.ts`) |
| `npm run smoke:render` | Render smoke'u (Playwright, başlıklı Chrome, gerçek WebGPU, port 5283, referans projesi `Games/ForgeReference/webgpu-scenes`; `FORGE_REFERENCE_ROOT` değiştirir). Gate'te ve CI'da değil; `render/**` ya da `features/*/render.ts` dokunan push'tan önce. Terrain G8 ölçümü (`terrainCollider.smoke.ts`, kayıt `render-refs/runs/*-g8.json`) ve su birikintisi (`puddle.smoke.ts`, dev kancasıyla eklenir; çekim yalnız göz için `render-refs/candidates/`) ve yağış (`precipitation.smoke.ts`: SMAA, TRAA ve doğrudan çizim, WebGPU ve WebGL2; ilk damla pipeline derlemez) ve yağış siperi (`precipitationCover.smoke.ts`: Derekavak'ta dev kancasıyla kulübe; içeride yağış ve zemin karı yok, kapıda dışarısı yağar; çekimler `render-refs/candidates/cover-*.png`) ve uzak foliage (`foliageFar.smoke.ts`: Derekavak P2'nin iğne yapraklılarına dev kancasıyla `far` verilir; billboard'ların modellerin yerinde durması, ton; adaylar `render-refs/candidates/`) ve statik yüzeylerde ıslaklık / kar (`surfaceWeather.smoke.ts`, plan W4: aynı ıslaklıkta yatay > dikey > alta bakan, terrain aynı kuralda, instanced / GPU güdümlü / WebGL2 aynı sonuç, pipeline +0; HV-12 uzak görünüm çekimleri `render-refs/candidates/weather-*`) ve GPU güdümlü culling (`gpuCulling.smoke.ts`: Derekavak P2 foliage'ı Node'da üretilir, GPU görünür sayısı CPU referansıyla, kayıt `render-refs/runs/*-gpu-culling.json`) de içinde. Port başka oturumun sunucusunda doluysa `FORGE_SMOKE_PORT`. Referans yoksa çekim `render-refs/candidates/`'e, kayıt `render-refs/runs/`'a; referans yalnız kullanıcı kabulünden sonra `-- --update-snapshots` ile yazılır |
| `npm run smoke:editor` | Editörün tarayıcı denetimleri (Playwright, başsız Chrome, port 5283, `tests/editor`; port başka oturumun sunucusunda doluysa `FORGE_SMOKE_PORT`, `smoke:editor:webgpu` de aynı portu alır): UI kiti (`?editor-kit`), aç / düzenle / geri al / kaydet, viewport menüleri, tıklayarak seçim; her koşu `samples/starter`'ın geçici kopyasında. Gate'te ve CI'da; çizen sayfalar CI'da `forceWebGL` kipinde (WebGPU kabulü sayılmaz) |
| `npm run smoke:editor:webgpu` | Aynı editör seti gerçek GPU'da: başlıklı Chrome, `forceWebGL` yok, her açılan editör ve Play sekmesi `data-forge-backend` = `webgpu` kanıtlar (`tests/editor/webgpu.config.ts`). Gate'te ve CI'da değil; editörün çizimine dokunan push'tan önce, faz kapısında |
| `npm run smoke:grid` | Her smoke pozunun Faz 0 WebGL çekimiyle smoke'un son WebGPU çekimini yan yana koyan yerel sayfa: `render-refs/grid.html` (Faz 0 çekimi olmayan, boyutu tutmayan, çekilmemiş pozlar başta listelenir). Görsel kabulden önce |
| `npm run measure:sky-capture` | Sky Light (PMREM) yakalama ölçümü: smoke sunucusu ve profili, L03, kare döngüsü duraklatılıp 60 Hz adımlanır (`window.__forgeDev`, yalnız dev); yakalamanın tek başına GPU / CPU süresi ve gün saati geçişlerinde yakalama sayısı, kayıt `render-refs/runs/*-sky-capture.json`. Kapıda değil |
| `npm run measure:terrain` | Faz 5a §2.10 ölçümü: dört terrain sahnesi × üç Faz 0 pozu × 1080p / 1440p, `high`, DPR 1, başlıklı gerçek WebGPU, uncapped; 10 sn ısınma + 15 sn kare örneği, GPU timestamp ortalamaları, soğuk / sıcak açılış ve shader / pipeline API gecikmesi; ayrıca editörden yeni sekme Play'in soğuk cihaz açılışı. HTTP önbelleği temizlenir; OS / sürücü önbelleği temizlenmez. Kayıt `render-refs/runs/*-terrain-measure.json`. Kapıda ve CI'da değil; tam foliage / su / oyun kabulü sayılmaz |
| `npm run measure:gpu-driven` | GPU güdümlü çizimin gönderim ölçümü (plan 5c R3): smoke sunucusu ve profili, Derekavak P2, 1080p `high`, kare döngüsü duraklatılıp 60 Hz adımlanır; batch yok / Derekavak foliage / ×20 stres, bundle kapalı ve açık: gönderim, kare CPU, GPU, draw (bütün görünümler), bundle yeniden kayıt sayısı. `FORGE_PROFILE=<senaryo>` 60 karelik CPU profil özeti yazar. Kayıt `render-refs/runs/*-gpu-driven.json`. Kapıda değil |
| `npm run measure:foliage` | Level'ların kendi foliage'ıyla G6 (plan 5c F7 = R10): smoke sunucusu ve profili, 60 Hz adımlı; Derekavak P2 foliage'sız (sahneden çıkarılır, bağlama durur) / foliage'lı / ×20 stres, P2'den 15 m/s yürüyüş, Island P1: gönderim, kare CPU'su, GPU. `FORGE_PROFILE=<senaryo>` 60 karelik CPU profil özeti. Kayıt `render-refs/runs/*-foliage.json`. Kapıda değil |
| `npm run measure:forest` | Üretilmiş ormanda 5c kapısı (bitki planı PG3, PV-WES-03 / 05 / 08; `tests/smoke/forest.measure.ts`): smoke sunucusu ve profili, 60 Hz adımlı, Derekavak'ın kuralları; ağaç / çalı türleri dev kancasıyla starter Broadleaf / Conifer ailesi. P2'de yaz / kış / kar G6, 15 m/s yürüyüş, dört zamanlı mevsim geçişi kare kare (en uzun kare, GPU, oluşturulan pipeline / shader modülü, bellek tepesi), kışta beş hücre döngüsü (GPU nesne / bayt, three sayıları, halka, görüntü, canlı buffer türleri; 6 km ışınlanma ve dönüşte gerçek kare aralıkları, 50 ms'yi aşan karelerin Long Animation Frames betikleri), LOD 0 / 1 / 2 / impostor zorlanarak mevsim çekimleri (yanında tekil `forge.plant`). GPU belleği WebGPU API sınırında sayılır (`tests/smoke/gpuMemory.ts`). Kayıt `render-refs/runs/*-forest.json`, çekimler `render-refs/candidates/pg3-wes03-*.png`. Kapıda değil |
| `npm run measure:snow-surface` | Kar yüzeyi (plan `docs/planned/ROAD_SNOW_ACCUMULATION_AND_MELT_PLAN.md`; KAR / IZ adları biten işlerin), L01'in kopyası, başlıklı gerçek WebGPU, varsayılan `ultra` (`FORGE_DRIVE_QUALITY`), ~3 dk. `-g KAR-01b`: üç yol kesimi ve yanındaki açık arazi, kar 0 / 10 / 30 cm: aynı noktada tekerin gördüğü kar derinliği ile çizilen karın çarpışma yüzeyinden yüksekliği (dev `__forgeDev.snowSurfaces`); yolda ya da arazide fark 2 cm'yi aşarsa hata. `-g KAR-02`: Doruk K-180 aynı yolda 12 sn tam gaz, kuru / 10 / 30 cm, ardından 30 cm'de yol → arazi → yol geçişi: mesafe, hız, iz derinliği, destek yüksekliğindeki en büyük basamak. `-g KAR-03` (~1 dk): 24 × 24 m'lik yol + arazi karesinde, motorun varsayılan kar hızlarıyla, örtü kapanmadan arazide yamaların, yolda ince ve yamasız örtünün kalınlaşması, erimede açılması ve yarım yayılma: çıplak pay, kalınlık, fizik / çizim farkı (p99 ≤ 2 cm). `-g KAR-04` (~3 dk): çatı, platform, duvar ve garajda çizilen kar kabuğunun yüksekliği (beklenenden sapma 3 cm'yi aşarsa ya da garaj zemininde kar varsa hata), ardından L01 köyünde kabuklu / kabuksuz GPU ve CPU maliyeti; kayıt `*-snow-caps*.json`, çekimler `kar04-*.png`. `-g IZ-02` (~1 dk): yaşanmış kar (World Environment `Snow Traffic`), 30 cm karda iki yol, bir kavşak ağzı ve dokunulmamış arazi: teker izindeki ve aradaki kar derinliği, izde fizik / çizim farkı 2 cm'yi aşarsa ya da ana yolun izi kavşak ağzında kesilirse hata; çekimler `iz02-*.png`. `-g IZ-03` (~1 dk): aynı ayarın yürüyüş izleri; kaldırım, köy patikası ve arazi patikasında basılmış kar derinliği, fizik / çizim farkı izsiz kara göre 2 cm'den fazla artarsa hata; çekimler `iz03-*.png`. `-g IZ-04` (~1,5 dk): karın yaşı ve erime; yağan karda yol ve kaldırım izleri kalır, erimede tortuya (2 cm) iner, hava değişirken pipeline ya da iz haritası üretilirse hata; çekimler `iz04-*.png`. `-g IZ-05` L01 net-e17’de 30 cm karda açılan şeridi, kar yığınını, kapı geçidini ve basılmış patikayı ölçer, her noktada fizik ile çizim arasındaki farkı 2 cm ile sınırlar ve `iz05-*.png` görüntülerini kaydeder. Kavşak iz haritasının tarayıcısız önizlemesi `node tools/snow/trackPreview.ts`. `FORGE_DRIVE_PREPARED=1` son kopya. Kayıt `render-refs/runs/*-snow-surface.json` ve `*-snow-road-drive.json`, `*-snow-patches.json`, çekimler `render-refs/candidates/kar01-road-snow.png`, `kar02-road-*.png`, `kar03-*.png`. Kapıda değil |
| `npm run measure:weather` | Hava ölçümü (plan Faz W): smoke sunucusu ve profili, Derekavak P2 ve L03 × yedi durum (açık, yağmur ve kar çizilerek / çizilmeden, ıslak, karlı), 60 Hz adımlı, beş dönüşümlü tur: gönderim, kare CPU'su, GPU (tur medyanı), durum değişiminin oluşturduğu pipeline / shader modülü, GPU belleği; level'ın WES'i kaldırılıp WES'siz / yalnız açık hava WES'li dönüşümlü turlar (HV-10). Kayıt `render-refs/runs/*-weather.json`. İkinci test zamanlı hava geçişleri kare kare (en uzun kare, GPU, Sky Light yakalaması, pipeline / shader modülü; `*-weather-transition.json`), üçüncüsü yağmurda yürürken yağış siperinin yeniden çizim maliyeti ve duran karede 0 (`*-weather-cover.json`). Kapıda değil |
| `npm run measure:static-path` | Statik batch yolu ölçümü (plan 5c R9.0): smoke sunucusu ve profili, Derekavak / WbPilotValley / Island / OpenWorldTest × `?staticPath=instanced\|gpu\|auto` (yalnız dev; host varsayılanı `auto`: 5.000 üçgeni aşan parçalı batch GPU yolunda, R9b S1), 60 Hz adımlı: gönderim, kare CPU, GPU, GPU güdümlü batch / örnek, LOD önbellek isabet / üretim; `FORGE_STATIC_PATHS=auto,instanced` alt küme ve sıra. Kayıt `render-refs/runs/*-static-path.json`. Kapıda değil |
| `npm run measure:city` | R9c sentetik şehri, kaskat başına draw ve GPU süresi; `high` / `ultra`, 1080p, DPR 1, 60 Hz adımlı, başlıklı gerçek WebGPU. Referans projesinin geçici kopyasında HLOD ve bölgeler üretilir. `FORGE_CITY_HEAVY=1` ağır eşya, `FORGE_CITY_PATHS=auto,instanced,gpu` alternatif yollar. `FORGE_CITY_SURFACE=dry|wet|snow` WES ekleyip yüzeyi ayarlar (plan W4), `FORGE_CITY_PROFILES`, `FORGE_CITY_POSES` alt küme. Kayıt `render-refs/runs/*-city.json`. Kapıda değil |
| `npm run measure:buildings` | Üretilmiş binaların maliyeti (bina planı PB3, sonuçlar plan §8): `samples/starter`'ın `.forge-cache` kopyasında aynı tohumla (11) kasaba ve şehir dünyası, her biri paketli / paketsiz (küp) / binasız / duvarsız ve basamaksız. Koşu başına bir test seç: `-g "town cost"`, `-g "city cost"` dört pozda (sokak, meydan, genel bakış, uzak HLOD) dönüşümlü bloklarla gönderim, ana iş parçacığı, GPU, görünüm ve kaskat başına çizim / üçgen, kaynağa göre çizim, doku belleği; `-g "town handover"`, `-g "city handover"` gerçek bina / HLOD yan yana çekimi, siluet örtüşmesi ve renk farkı. Dünyaları kurmak ~7 dk (GPU'suz), `FORGE_BUILDINGS_PREPARED=1` son kurulanı kullanır; `-g "town fences"` çitin payını yeni / küp / çitsiz / donatısız kopyalarla ölçer (PB4; `FORGE_BUILDINGS_WORLDS=fences` yalnız onun dünyalarını kurar, ~2 dk); `-g "town rooms"`, `-g "city rooms"` pencere odalarının payını odasız üretilmiş aynı binalara karşı 12.00 ve 20.00'de, `-g "room distance day"` / `"room distance night"` tek cephede mesafe basamaklarını ve geçişlerini ölçer (PB6g; `FORGE_BUILDINGS_WORLDS=rooms` yalnız onların dünyalarını kurar, ~4 dk; koşu başına 4–5 dk); `FORGE_BUILDINGS_POSES` poz alt kümesi, `FORGE_BUILDINGS_LOD=1` bütün statikleri otomatik LOD yolundan da çizip karşılaştırır. Koşu 10 dakikada kesilir, `FORGE_MEASURE_FULL=1` uzunu. Kayıt `render-refs/runs/*-buildings-*.json`, çekimler `render-refs/candidates/pb3-*.png`. Kapıda değil |
| `npm run measure:building-wear` | Bina yıpranması ve pah (bina planı PB3b): `Games/ForgeEditor` `content/levels/PB3b`'de paketin iki evi temiz / yarım / en çok yıpranmış ve altı binalık sokak. `-g pictures` çekimler (yakın, uzak, ıslak, karlı, GPU güdümlü) `render-refs/candidates/pb3b/`; `-g cost` bina ekranı kaplarken materyalin `wear` grubu kapalı hâline göre GPU farkı, kayıt `render-refs/runs/*-building-wear.json`; `-g shimmer` kayan kamerada uzak titreme. Sahneyi o projedeki `tools/pb3b/level.ts` üretir. Kapıda değil |
| `npm run measure:street-pieces` | Çit, kapı, küpeşte ve sokak donatısı çekimleri (bina planı PB4): `Games/ForgeEditor` `content/levels/PB4`, düz ve eğimli parseller; çekimler `render-refs/candidates/pb4/`. Sahneyi o projedeki `tools/pb4/level.ts` üretir. Kapıda değil |
| `npm run measure:building-plans` | L, T, U planlı binalar, dükkân ve sundurma çekimleri (bina planı PB5): `Games/ForgeEditor` `content/levels/PB5`; `FORGE_PB5_POSES` poz alt kümesi, çekimler `render-refs/candidates/pb5/`. Sahneyi o projedeki `tools/pb5/level.ts` üretir. Kapıda değil |
| `npm run measure:lake-ecosystem` | Göl ekosistemi ölçümü (PLE-09): smoke sunucusu ve profili, `samples/starter`'ın `.forge-cache` kopyasında `world:random` ile kurulan iki göllü orman dünyası ve aynısının ekosistemsiz kopyası, iki sayfada dönüşümlü bloklar; 1080p `high`, 60 Hz adımlı, üç poz: gönderim, kare CPU'su, GPU, draw (türe göre), GPU belleği; planar yakalamalı kareler ayrı sayılır. Ardından 6 km ışınlanma ve dönüşle beş hücre döngüsü, kaynak sayıları turdan tura sabit kalmalı. Kayıt `render-refs/runs/*-lake-ecosystem.json`, çekimler `render-refs/candidates/ple09-*.png`. Kapıda değil |
| `npm run measure:lake-seasons` | Göl bitkilerinde mevsim (PLE-10): `measure:lake-ecosystem`'in dünyası + World Environment, iki poz × yaz / sonbahar / kış / karlı kış / ilkbahar çekimi ve aynı yerleşim, zamanlı geçişlerde pipeline ve shader modülü +0, kışta üç hücre döngüsü. Kayıt `render-refs/runs/*-lake-seasons.json`, çekimler `render-refs/candidates/ple10-*.png`. Kapıda değil |
| `npm run measure:lake-ice` | Göl buzu (PLE-12): `measure:lake-seasons`'ın dünyası, dört poz × karsız / karlı ama buzsuz / ilk donma / yarı / tam buz / 07:00 / gece çekimi; karlı buzsuz ve tam buz arasında GPU farkı, donma ve çözülmede pipeline ve shader modülü +0. `FORGE_LAKE_ICE=shots` yalnız çekim, `FORGE_LAKE_ICE_SHOTS` durum ya da poz-durum alt kümesi. Kayıt `render-refs/runs/*-lake-ice.json`, çekimler `render-refs/candidates/ple12-*.png`. Kapıda değil |
| `npm run measure:river-falls` | Nehir şelalesi denetimi: `samples/starter`'ın `.forge-cache` kopyasında 1 km'lik dağ dünyası (tohum 11), en yüksek düşüş başlıklı gerçek WebGPU'da hatasız çizilir; çekim `render-refs/candidates/river-fall.png`; ardından kopuk teller ve su sisinin GPU süresi (geç katman açık / kapalı, `high` ve `medium`, karşıdan ve dipten), kayıt `render-refs/runs/*-river-falls.json`. `FORGE_RIVER_FALLS_PREPARED=1` var olan dünyayı kullanır. Kapıda değil |
| `npm run measure:river-ecosystem` | Nehir ekosistemi ölçümü (PRE-13b): iki nehir dünyası (11, 37687) × Mountain / Forest. `-g "river cost"`: ekosistemsiz / kıyı zemini / ana kütle / orta katman / tam, beş sayfada dönüşümlü bloklar, 1080p `high`, 60 Hz adımlı GPU, gönderim, draw ve bellek farkı; `-g walk`: starter karakteri gerçek tuşlarla iki kıyıda ve geçitte yürür, varılamayan durak hata; `-g solid`: fizik gövdesi ile çizilen LOD 0 farkı, su hizası çekimleri; `-g route`: 11'de genel bakıştan kıyıya sabit 225 m'lik rota, yedi durak ve iki yönde uçuş, ekosistemsiz / tam farkı, durağa ikinci gelişte yerleşim değişirse hata (kısa sürüm üç durak, tek uçuş); `-g visibility` (PRE-07a): 37687'de elle konmuş yaprak, köklü dal ve taşın suya / yatağa teması ve görülme mesafesi, kareler `.forge-cache/river-visibility/` (~27 dk; `-g "river clump"` yalnız 40 bitkilik öbek, ~6 dk). `FORGE_RIVER_ECOSYSTEM_PREPARED=1` var olan dünyaları kullanır. Kayıt `render-refs/runs/*-river-{ecosystem,walk,solid,route}-*.json`, çekimler `render-refs/candidates/pre13{b,c}-*.png`. `-g "river layers"` (PRE-13e) rota duraklarında (`FORGE_RIVER_LAYERS`, varsayılan M60, M35) katman rollerini sırayla gizleyerek GPU ve gönderim payını verir. `FORGE_RIVER_OLD=<başka çalışma kopyası>` rotaya aynı dünyayı eski kodla çizen üçüncü sayfayı (port + 10) ekler. Rota, katman ve ölçek ölçümleri kareleri `nvidia-smi` saatiyle eşler (`tests/smoke/gpuClock.ts`): boost basamağı değişince aynı kare ~1 ms oynar, maliyet eşit saatte okunur. Koşu 10 dakikada kesilir (`tests/smoke/measureLength.ts`); bütün turlar ve uzun bölümler için `FORGE_MEASURE_FULL=1`, uzun süreceği için önce kullanıcıya sor. `-g "river seasons"` (PRE-15) yedi profili beş mevsim durumunda çeker (`FORGE_PRE15_PROFILES` ve `FORGE_PRE15_STATES` ile çekim seçilir), geçişi, hücre döngüsünü ve yaz/kış maliyetini ölçer, sonuçları `render-refs/runs/*-river-seasons-*.json` ve `render-refs/candidates/pre15/index.html` altında toplar. Kapıda değil |
| `npm run measure:river-scale` | Nehir ekosistemi ölçeği (PRE-13d): 2 km tepelik dünya (tohum 204, `FORGE_RIVER_SCALE_SEED`), haritayı geçen 3 km Forest Creek + ona katılan 890 m Wetland River, iki göl; ekosistemsiz / tek nehir / iki nehir / iki kat sık kıyı. `-g "river scale cold"` boş HTTP önbelleğiyle açılış ve ilk üretim, `views` sabit kadrajlar, `layers` katman payı, `hidden` görünmeyen suyun yansımasını çizerek / çizmeden, `flight` uzun nehir boyunca uçuş, hücre kuyruğu ve tepe noktalarında katman payı, `approach` köprü yüksekliğinden geçiş ve saza yaklaşma, `quality` low / medium / high, `edit` silme / geri getirme, profil, uzaklaşma, aç / kapat döngüleri ve kalan kaynaklar. Her koşuda tek bölüm seç: kısa sürüm varsayılan, koşu 10 dakikada kesilir, `FORGE_MEASURE_FULL=1` uzunu. `FORGE_RIVER_SCALE_PREPARED=1` var olan dünyayı kullanır. Kayıt `render-refs/runs/*-river-scale-*.json`, çekimler `render-refs/candidates/pre13d-*.png`. Kapıda değil |
| `npm run measure:water-ssr` | Su içi SSR ölçümü: `measure:lake-ecosystem`'in dünyası, göl ve nehirde Environment / SSR / Planar yansıma, iki poz, 60 Hz adımlı GPU süresi. Kayıt `render-refs/runs/*-water-ssr.json`, çekimler `render-refs/candidates/water-*.png`. Kapıda değil |
| `npm run measure:heavy-props` | Ağır eşya ölçümü (plan 5c R9a O5, R9b S1): smoke sunucusu ve profili, L03'te sentetik iç mekânın duvarları (`tools/scenes/indoorScene.ts`) + 768 yüksek poligonlu küre motorun statik batch'iyle (dev `__forgeDev.heavyProps`), `instanced` / `gpu` / `auto` × dört poz, 60 Hz adımlı: gönderim, kare CPU, GPU. `FORGE_HEAVY_SEGMENTS` küre çözünürlüğü (varsayılan 192 ≈ 37 k üçgen), `FORGE_HEAVY_MODES` alt küme. Kayıt `render-refs/runs/*-heavy-props.json`. `-g zones` aynı iç mekânı bölgesiz / bölgeli (R9b Z6; `forge zones` planı), kayıt `*-zones.json`. Kapıda değil |
| `npm run measure:rock-material` | Taş materyali A / C ölçümü (bitki planı PG1): smoke sunucusu ve profili, L03'te starter paketinin 196 üretilmiş kayası, dokusuz / C / C `variation` kapalı / A (dev `__forgeDev.proceduralStone`), yakın ve tarla pozu, 60 Hz adımlı GPU süresi; C yakın çekimi `render-refs/candidates/pg1-rocks.png`, kayıt `render-refs/runs/*-rock-material.json`. C değişimsiz kip `M_Rock.material.json`'u o sayfa için yeniden yazar ve geri koyar. Kapıda değil |
| `npm run measure:world-builder` | World Builder dünyasında editör ve Play (2026-12-01 takılma raporu): `samples/starter`'ın `.forge-cache` kopyasına `worldbuilder` paketi ve pencerenin varsayılanlarıyla dünya (`FORGE_WB_SIZE` small / medium / large), başlıklı gerçek WebGPU, editörün kendi kare hızı: genel bakıştan açılış (hazır / ilk çizim, en uzun kare, 50 ms'yi aşan karelerde geçen süre), güneybatı ormanından ~25 m/s alçak uçuş (kare aralığı yüzdelikleri, 50 / 100 / 500 ms'yi aşan kareler), Play'in ilk çizimi. 50 ms'yi aşan her uçuş karesinde o karede oluşturulan pipeline / modül / kaynak, yüklenen bayt ve Long Animation Frames betikleri (P0); `FORGE_WB_TRACE=<sn>` uçuşun ilk saniyelerinin Chrome izi (GPU süreci dahil), `FORGE_WB_SHADERS=1` modüllerin WGSL'i. Kayıt `render-refs/runs/*-world-builder.json`. Kapıda değil |
| `npm run measure:drive` | Gerçek araçla sürüş (plan `#l01-surus`): `Games/ForgeEditor` L01'in `.forge-cache/measure-drive` kopyası, Doruk K-180 sahil yolunun 950 m'sini kendi izler, başlıklı gerçek WebGPU, 1080p, vsync açık. Kare başına alt sistemler, sahne eşitlemesi (binding başına), fizik, gönderim aşamaları ve geçişleri, geçiş başına GPU, kuyruk çağrıları, derlemeler, Long Animation Frames; aynı kod iki tur (~5 dk). `FORGE_DRIVE_RUNS`, `FORGE_DRIVE_LENGTH`, `FORGE_DRIVE_QUALITY` (varsayılan `ultra`), `FORGE_DRIVE_COLD=1` boş tarayıcı önbelleği, `FORGE_DRIVE_PREPARED=1` son kopya. `FORGE_DRIVE_CPU=1` Chrome CPU profili ve çizim türü başına maliyet (yalnız pay okunur, süre değil), `FORGE_DRIVE_TRIAL=<betik.js>` tek sürüş içinde varyantları 45 karelik dönüşümlü bloklarla karşılaştırır (betik `window.__trial = { names, set(i) }` kurar). Saniye saniye bilgisayar yükünü de yazar: %40'ı aşan bölüm başka işin yüküdür, karşılaştırmaya alma. Bütün kareler `.forge-cache/measure-drive/`, özet `render-refs/runs/*-drive.json`. Kapıda değil |
| `npm run measure:quality` | Kalite geçişinin takılması (plan `#l01-surus`): `measure:drive`'ın L01 kopyası, boş Chrome profili, başlıklı gerçek WebGPU: High → Medium, otomatik kalitenin bütün basamakları, High, Ultra, Medium (~2 dk). Geçiş başına en uzun kare, CPU / bekleme payı, derlenenler, yeni kalitenin ekrana geldiği süre. `FORGE_QUALITY_STEPS=<regex>` alt küme, `FORGE_QUALITY_CPU=1` Chrome CPU profili, `FORGE_QUALITY_SHOTS=1` çekim (`.forge-cache/measure-drive/`), `FORGE_DRIVE_PREPARED=1` son kopya. Kayıt `render-refs/runs/*-quality.json`. Kapıda değil |
| `npm run measure:lod-hitch` | İlk kullanım LOD takılması (P0, `docs/planned/FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md`): smoke sunucusu ve profili (`FORGE_LOD_HITCH_PROFILE`, varsayılan `high`; `low` gölgesiz), L03, 60 Hz adımlı, başlıklı gerçek WebGPU; level'ın kendi ilk görüşleri ödendikten sonra her aile için tek `forge.plant` ve LOD'lu tek üretilmiş kaya (foliage batch'i, host kuyruğunda ısınır) görüş dışında kurulur, ısınma bitince kamera 420 m'den 3 m'ye üç kez gelir (ilki soğuk): kare başına duvar süresi (GPU kuyruğu bitene kadar), CPU, GPU, o karede senkron / async pipeline, modül ve kaynak. Kayıt `render-refs/runs/*-lod-hitch-<profil>.json`. Kapıda değil |
| `npm run measure:impostor` | PG3b / ALWR-0 impostor ölçümü (`tests/smoke/impostor.measure.ts`): smoke sunucusu ve profili, 60 Hz adımlı. `-g cost`: Derekavak P2 ormanı (measure:forest'in aile eşlemesi) foliage gizli / doğal / hepsi LOD 2 / hepsi impostor (sıkı ve tam kart) × gölge açık / kapalı, GPU ve gönderim (cull hazırlığı / compute / render parçaları, batch ve dispatch sayısıyla, `tests/smoke/frameParts.ts`; `FORGE_IMPOSTOR_VARIANTS` alt küme); `-g diagnostics`: L03'te yedi starter ağaç ailesi, impostor geçiş mesafesinde (T) açı, mesafe, mevsim, ıslaklık ve 07:00 durumları: LOD 0 / 2 / impostor / tam kartlı impostor yan yana çekim `render-refs/candidates/<FORGE_IMPOSTOR_CANDIDATES, varsayılan pg3b>/`, LOD 0 ve LOD 2'ye göre IoU / kaplama; `FORGE_IMPOSTOR_COVERAGE=<odun>,<yaprak>` bütün impostor kesimlerini çarpar, `FORGE_IMPOSTOR_FAMILIES` / `FORGE_IMPOSTOR_CASES` alt küme, `FORGE_IMPOSTOR_CAST_SHADOW=0` ağaç gölgesiz; `FORGE_IMPOSTOR_PROFILE` teşhisin kalite profili, `FORGE_IMPOSTOR_MIP_BIAS` yaprak mip bias ofseti, `FORGE_IMPOSTOR_SHIMMER=-1,-2` kayan kamerada titreme, maliyette `FORGE_IMPOSTOR_MIP_BIASES=-1,-2` bias'lı varyantlar, `FORGE_IMPOSTOR_WIND=0.3` rüzgârda LOD 0 / impostor siluet serisi; siluet IoU'su, kaplama oranı, taç doluluğu ve ayrıntısı, ton. Kayıt `render-refs/runs/*-impostor-{cost,diagnostics}.json`. `measure:impostor:world` maliyet testini `measure:world-builder`'ın World Builder dünyasında koşar (`FORGE_WB_SIZE`; kayıt `*-impostor-cost-world.json`). Kapıda değil |
| `npm run port:forge-tests -- --forge <Forge>` | 2b test sınıflaması ve ilerleme (A taşınan / payda); `docs/port/forge-engine-tests.tsv` |
| `npm run port:forge -- <tests\|closure\|subset\|members> … --forge <Forge>` | Taşıma araçları: hazır kontrolleri taşı / neyin beklettiğini söyle (`--deferred <faz>` o faza ertelenmişleri de alır), import kapanışı, eski dosyadan alt küme, bölme planı (ayrıntı `tools/port-forge.ts` başında) |
| `npm run build` | Projenin üretim build'i (`FORGE_PROJECT_ROOT`, yoksa `samples/starter`): Vite + `tools/build-content.ts` (proje içeriği, motor içeriği ve seçili paketler, kimlik / sınıf / asset dizinleri `dist/forge/`'a); oyun dev server'sız, `BASE_URL` altından okur |
| `npm run verify:dist` | Build'den sonra dist taraması: editör işaretleri (kabuk CSS'i, test id'leri, kit) hata, dev server'ın yazma uçları uyarı; gate'te `--strict` (uyarı da hata) |
| `npm run forge -- build --project <dizin> --base /oyun/ --out <dizin>` | Oyunu üretim için paketler, içeriği ekler, katı dist taraması yapar ve `build-record.json` yazar. Çıktı yeni bir dizine alınır. |
| `npm run verify:build -- <dizin>` | Oyun paketinin dosya listesini, boyutlarını ve SHA-256 özetlerini build kaydıyla karşılaştırır. |
| `npm run smoke:dist` | Üretim build'i alt dizinde (`--base /forge-base/`, geçici klasör, `vite preview`, port 5283, doluysa `FORGE_SMOKE_PORT`): start level statik içerikten açılır, bütün istekler alt dizinde, `/__forge/` yok, editör yok (başsız Chrome, `forceWebGL`). Gate'te ve CI'da |

`npm run dev` proje verilmezse `samples/starter`'ı salt okunur açar (kayıt 403).
Motor içeriği `content/engine/`, içerik paketleri `content/packs/<id>/`: proje
manifestte `contentPacks` ile seçer, içerik kopyalanmaz, proje dizinine
`engine:` etiketiyle girer ve editörden yazılmaz (mimari §4.8, A9). Bir paket
başka pakete yalnız `forge.pack.json`'daki `requires` ile başvurur (worldbuilder
→ starter; anatolian-town → ikisi); onu seçen proje gerekenleri de seçer.
Hazır modellerin yerel kütüphanesi `assets/` ([README](assets/README.md)): git yalnız
tarifleri tutar, her proje seçmeden `engine:assets` etiketiyle okur, build yalnız
kullanılanı alır; motor içeriği ve paketler oraya başvurmaz. World Builder kaya
ailesini (`rockFamily`) oradan alır, modeller yoksa üretilen kayalarla kurar.
Kaynak görseller ve Blender dosyaları (`InteriorLibrary/`, `art/`) bu depoda
değil, yanındaki `../Forge-Assets` deposundadır (Git LFS); motor çalışırken
okumaz, yeni kaynak varlık oraya eklenir.
Motor deposunda `npm run dev -- --engine-content` bu kuralın düzenleme kipidir:
motor içeriği ve bütün paketler mevcut kayıt servisinden yazılır; bir motor
işlemi aynı içerik kökünde kalır. Motor / paketten projeye kopyalama çalışır.
Açılan motor level'ı kaydedilebilir; `samples/starter` ve fixture'lar salt
okunur kalır. Projenin `forge dev` komutu bu kipi açmaz. `verify:assets` paket
bağımlılık yönünü ve asılı referansları kapıda denetler.
Smoke portu **5283**. Forge WebGL 5173 / 5273, Ridgebound 5175 kullanır; başka
projenin sunucusunu yeniden kullanma.

VS Code **Terminal → Run Build Task** varsayılan `Open Editor` görevini çalıştırır:
5183'te `?editor&level=content/levels/Main`, motor geliştirirken kullanılan
kalıcı deneme projesi `../Games/ForgeEditor` (referans projeden kopyalandı;
`starter`, `worldbuilder` ve `vehicles` paketleri seçili). Klasör yoksa ilk
açılışta referans projeden oluşturulur; yeniden başlatmak kaydedilen
düzenlemelerin üzerine yazmaz. `Open Editor (Reference)` aynı projeyi açar.
`npm run dev`'in proje seçimi ve `/` oyun görünümü sözleşmesi değişmez.

World Settings → **Shadows**: Scene Shadows genel sahne anahtarıdır
(`forge.shadowSettings@1`, yoksa açık); nesne tercihlerini değiştirmez.
Enable / Disable on Objects şekil ve modellerin `castShadow` alanlarını tek
Undo ile değiştirir; sınıf asset'ine dokunmaz, yüklenmemiş hücre varsa durur.
Yeni nesnelerde gölge varsayılan açık; kalite profili ayrıca sınırlar.

## Katmanlar

`src/` altında, aşağıdan yukarı: `core` → `engine` → `render` → `runtime` →
`gameplay`; `editor` hepsini görür ama yalnız dinamik import'la yüklenir.
`tools/` Node'da çalışır; `core`, `engine` ve özellik şemalarını yükler.

- three (`three/webgpu`, `three/tsl`) yalnız `src/render/**`,
  `src/features/*/render.ts` ve `src/features/*/editorRender.ts` içinde.
  `import type` de sayılır. Editörün 3B kodu `src/render/editor/`'da;
  onu ve `editorRender.ts`'i yalnız editör anar (`editor-render-is-editor-only`).
- Bir özellik tek klasördür: `src/features/<ad>/{schema,runtime,render,editor,feature}.ts`.
  `schema.ts` Node'da da yüklenir; yalnız `core` import eder. `feature.ts`
  `editor.ts`'i hiç anmaz (statik de dinamik de); editör host'u onu kendisi toplar.
- Kuralların tek kaynağı `.dependency-cruiser.cjs`. Kural eklerken
  `tests/fixtures/layer-violations/` altına kasıtlı bir ihlal ve
  `expected.json`'a satırını ekle; öz-test eksik ya da fazla ihlalde kırılır.
- Göreli import'lar depo genelinde `.ts` uzantılı yazılır (`./id.ts`); `enum` /
  `namespace` gibi silinemeyen sözdizimi yok. `tools/` betikleri `node dosya.ts`
  ile çalışır; `src/core` ve şemalar da aynı yolla Node'da yüklenir.
- `src/core` DOM'a, three'ye ve `import.meta.env`'e dokunmaz; geliştirme / üretim
  ayrımını çağıran parametreyle verir.
- `src/engine` de DOM'suz ve Web Audio'suz, düz Node'da yüklenir; tarayıcı API'si
  gereken kod `src/runtime`'da (ör. `runtime/audio`). `src` altındaki testler
  yalnız `node:assert`, (bağımsız referans kodlayıcı olarak) `node:zlib` ve
  (ortak test fixture'ı okumak için) `node:fs` import edebilir; Forge'dan
  taşınan kontroller birebir
  kalır (`check` = Vitest `test`).
- Alt sistemler `src/engine/subsystem.ts` biçimini kullanır. Geçiş iskeleleri
  (`src/engine/testing/`, `src/engine/legacy/`) Faz 6'da `src/engine`'den
  çıktı; eski döngüyle koşan Forge referans kodu `tests/reference/forge-webgl/`'de,
  ürün kodu import etmez. İlerleme
  `npm run port:forge-tests`.

## Çalışma kuralları

- Doğrudan `main`. Commit ve push yalnız kullanıcı açıkça istediğinde yapılır;
  bir değişiklik talebi bunları kendiliğinden yetkilendirmez. Commit isteği push
  izni değildir. Kırık ara durum commit'lenmez.
- Doğrulama değişikliğin kapsamıyla orantılı tutulur (kullanıcı kararı,
  2026-11-16):
  - Küçük değer, görünüm, varsayılan ayar ve belge değişikliklerinde diff
    kontrolü ve doğrudan ilgili kısa doğrulama yeterlidir. Otomatik test
    eklenmez; tam test paketi, build, smoke veya `gate` çalıştırılmaz.
  - Davranış değişikliği veya hata düzeltmesinde yalnız etkilenen testler bir
    kez çalıştırılır. Yeni test yalnız anlamlı bir regresyon riskini kapsıyorsa
    eklenir; uygulamanın aynısını tekrar eden test yazılmaz.
  - Yeni değişiklik, başarısızlık veya somut açık risk yoksa geçen kontroller
    tekrarlanmaz ve doğrulama kapsamı genişletilmez. Kullanıcının testleri
    atlama yönündeki açık talimatı önceliklidir.
- Tam `npm run gate`, kullanıcı push istediğinde push öncesinde veya tam
  kapıyı açıkça istediğinde çalıştırılır; sıradan iş tamamlama ya da yalnız
  commit isteği tam kapı gerekçesi değildir. Sonuçta yapılan doğrulama ve
  kalan sınırlar kısaca belirtilir.
- Commit yol sınırlı atılır: `git commit -m "..." -- <yollar>`.
- three `0.187.0` tam sabit (K5). Rapier `0.19.3` Forge ile aynı; TypeScript ve
  Vite ana sürümleri de Forge'la aynı. Yükseltme faz sınırında, ayrı adımdır.
- Forge WebGL deposu buradan yalnız okunur. Algoritmalar olduğu gibi taşınır
  (plan §2.11); `SceneApp` / `RuntimeSceneApp` referans alınır, kopyalanmaz.
  **İstisna (Faz 1, kullanıcı kararı 2026-11-11):** WebGPU spike'ı Forge'da
  `spikes/webgpu/` altına yazılır (plan Faz 1); `spikes/README.md`'deki bölümü
  dahil. Başka Forge dosyasına dokunulmaz. Forge'un kuralları geçerli:
  `main`, push öncesi `npx tsc --noEmit` + `npx tsc -p spikes`, yol sınırlı
  commit. Sonuçlar bu deponun planına yazılır. Referans içerik ve ölçüm
  düzeneği `C:\Users\emret\Desktop\Games\ForgeReference` (README'si).
- Render kabulü yerelde, başlıklı tarayıcıda, gerçek WebGPU backend'inde
  yapılır. CI'da GPU yok; WebGL2'ye düşen koşu WebGPU kabulü sayılmaz.
