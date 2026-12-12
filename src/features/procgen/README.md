# Procgen

Prosedürel üretim tarifleri (bitki ve prop planı PG0 / PG1; kullanıcı kararları
2026-11-11 ve 2026-11-18: üretici başına bir asset türü).

- `schema.ts`:
  - `forge.rockRecipe@1` (`*.rockrecipe.json`): kaya üreticisinin parametreleri
    (`src/engine/procgen/rock/rockParams.ts` ile aynı aralık ve varsayılanlar),
    tohum listesi (`variants`, her tohum bir prototip), LOD başına alt bölünme
    düzeyi, materyal ve çarpışma. Genel veri editörüyle (A13) düzenlenir.
  - `forge.surfaceTextureRecipe@1` (`*.surfacetexturerecipe.json`, PG1): gürültü
    yığını doku üreticisi (`src/engine/procgen/texture/surfaceTexture.ts`):
    döşenebilir renk, normal ve ORM dokuları. Onları bir `forge.material`
    kullanır; karma yolun gölgelendirici payı materyalin `variation` grubunda,
    triplanar izdüşüm `projection` grubunda.
  - Dallanan üreticinin `forge.treeRecipe`'si PG2'de gelir.
- `feature.ts`: asset türünü kurar.
- Çıktı kalıcı asset'lerdir, tarifin yanındaki klasöre üretim aracı yazar
  (plan §5.2); oyun üreticiyi çalıştırmaz:
  `npm run forge -- generate (--project <yol> | --pack <id>) --recipe <dosya> [--force] [--dry-run] [--json]`
  (`tools/procgen/`). `<klasör>/<ad>.rockrecipe.json` → `<klasör>/<ad>/`:
  tohum başına LOD GLB'leri (`<ad>_<tohum>_lod<i>.glb`, köşe rengi R oyukluk /
  G üst yüz / B yükseklik, UV yok), LOD0 meta'sında dışbükey collider
  (`forge.model` `collision.convex`), prototip başına foliage türü (LOD zinciri);
  yüzey tarifi `<ad>_basecolor|normal|orm.png`. Meta: köken `generated`,
  `LicenseRef-forge-project`, `generated` kaydı (tarif, üretici, sürüm,
  SHA-256). GUID'ler tarif GUID'i + rolden türer; yeniden üretim aynı
  baytları ve GUID'leri yazar. Var olan çıktı yalnız `--force` ile yenilenir;
  tarifin artık yazmadığı kendi dosyaları silinir, başkasının dosyasına
  dokunulmaz.
- Başlangıç ön ayarları starter paketinde (PK6, kullanıcı 2026-11-18).

## TreeGen English Oak 334

`*.treegenrecipe.json` tarifleri özgün TreeGen JSON'unu, sabit kaynak
kimliğini ve Forge adaptör sürümünü taşır. `game` ve `full` profilleri
TreeGen'in kendi LOD'larını kullanır. `forest` (adaptör 2) 32.362 / 4.884 /
791 üçgenlik zinciri seçer ve orta ile uzak taç için KTX2 atlasları pişirir.
İki örnek tarif `tests/smoke/pg10/` içinde. Tarifi proje içerik köküne
kopyalayıp aynı `forge generate --project <proje> --recipe <tarif>`
komutunu kullan. `--dry-run` dosya planını gösterir.

Tarifi Forge editöründe açınca **Open TreeGen Studio**, tarifteki sabit
arşivin yerel Studio sayfasını açar. Studio'dan **Save JSON** ile alınan
dosya Forge'da **Import Studio JSON** ile taslağa girer. **Generate & Save
Models** tarifi ve çıktıları tek işlemde kaydeder.

`forge treegen check` GitHub'daki son sürümü ve tam commit'i gösterir.
`--stage` adayın arşivini, SHA-256 özetini ve lisansını yerel önbelleğe
kaydeder. Adayı sınamak için ayrı proje ve tarif kopyasında `data.source`
alanına bu komutun döndürdüğü kimliği koy. Yayındaki tarifler kendi kaynak
kimlikleriyle yeniden üretilebilir.

`data.environment: true` (adaptör 2), köşe bazlı rüzgâr ve yaprak
dökülmesiyle birlikte odun ve yaprağı ayrı katmanlarda tutan Forge impostor
atlaslarını üretir. `data.condition` ile `dry`, `charred` veya
`defoliated` şekli ayrı bir tariften kalıcı varlık olarak üretilebilir.
Yaprak döken meşe ve herdem yeşil çam aynı WES hattını kullanır.

`forge treegen catalog`, sabit kaynaktan tür adlarını, etiketleri,
Forge çıktı türünü ve tanımlı LOD bütçelerini listeler. Aynı katalog
tarif editöründeki tür alanından aranabilir. Kaya, mantar, yosun ve döküntü
model ve foliage türü olarak kaydedilir. Diğer bitkiler ayrıca bir bitki
ailesi alır. Kaya tarifinde `data.collision: "hull"` LOD0 dışbükey
çarpışmasını üretir. Bu yol karşılaştırma projelerinde kullanılabilir.
World Builder, kendi Forge bitki ve kaya tarifleriyle üretim yapar.
Güncel [TreeGen kaynak ve referans planı](../../../docs/planned/PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#treegen-entegrasyonu)
kabuk, kaya dokusu ve sahil nesnelerini kapsar.

## English Oak orman adayının ölçümü

PG10 smoke betikleri geçici projelerde çalışır. `treegen-forest.mjs` aynı
196 yerleşimi ve kamerayı Game, Forest, gölgesiz ve opak kart denemelerinde
ölçer. `treegen-derekavak.mjs` Derekavak P2'yi referans projenin kopyasında
çalıştırır. İlk argüman üretilmiş Forest proje raporudur. İkinci argüman
olarak `treegen-environment.mjs` raporu verilirse yerleşik orman ile WES'li
TreeGen meşesi aynı yürüyüşte kıyaslanır.

2026-12-12 koşusunda 196 ağaçta GPU p50 Game 3,21 ms, Forest 1,38 ms idi.
Derekavak P2 yürüyüşünde Game ve Forest ortalama gönderim süreleri sırasıyla
3,58 ve 3,45 ms idi. Ayrı WES koşusunda yerleşik orman 5,42 ms, WES'li
TreeGen 6,97 ms verdi. G6'nın 3 ms gönderim sınırı aşıldığı için Forest
tarifi ölçüm adayı olarak geçici projede kaldı.
