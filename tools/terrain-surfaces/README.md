# World Builder arazi materyalleri · Yüzey.4a v1

Depo kökünde `node tools/terrain-surfaces/bake.ts` dört seti de üretir.
Sonuna ad ekleyerek kapsamı daraltabilirsin. Örneğin
`node tools/terrain-surfaces/bake.ts PathGround ForestFloor` yalnız iki seti yeniler.

| Materyal | Poly Haven taraması | Tarama kenarı | Oyunda tekrar | 1K / 2K piksel/m |
| --- | --- | ---: | ---: | ---: |
| PathGround | [gravel_ground_01](https://polyhaven.com/a/gravel_ground_01) | 3 m | 3 m | 341 / 683 |
| Earth | [dry_mud_field_001](https://polyhaven.com/a/dry_mud_field_001) | 3 m | 3,3 m | 310 / 621 |
| ForestFloor | [forest_leaves_04](https://polyhaven.com/a/forest_leaves_04) | 1,5 m | 1,6 m | 640 / 1280 |
| Meadow | [grass_ground](https://polyhaven.com/a/grass_ground) | 2,51 m | 3,8 m | 269 / 539 |

Starter paketindeki LT_Earth ve LT_Meadow 1024 piksel renk haritalarıdır.
ForestFloor, T_Ground_Grass ve T_Ground_Gravel 512 pikseldir. Aynı yüzeyi
iki çözünürlükte karşılaştırmak için [Poly Haven API](https://polyhaven.com/our-api)
üzerinden [CC0](https://polyhaven.com/license) taramaların 2048 piksel PNG
dosyaları alınır. `sources.json` yazarları, kaynak boyutunu ve dosya başına
SHA-256 özetini tutar. İlk indirmeden sonra betik
`.forge-cache/yuzey/materials/sources/` içinden çevrimdışı çalışır.

- ForestFloor'da tekrarı belirginleştiren açık dalın yerini yakındaki yaprak
  örtüsü alır. Dört kaynak harita aynı koordinatlarla ve aynı yumuşak maskeyle
  işlenir. Yaprak kümelerinde normal kuvvetinin yerel farkları azaltılır.
- Renk için Diffuse kullanılır. Doğrusal ışıkta geniş renk farkları döşemenin
  karşı kenarları da hesaba katılarak azaltılır. Çakıl, yaprak ve toprak kümelerinin yerel
  kontrastı dengelenir ve en açık dalların parlaklığı sınırlanır. Çıktı sRGB
  WebP'dir. Renge gölge ve ortam kararması eklenmez.
- Normal için nor_gl kullanılır. Çakılın renk eğrisi düzeltilir, yatay
  kanallar ortalanır ve kuvveti ayarlanır. Çayır dışında geniş alana
  yayılan eğimler hafifletilir. İki eksenin de bağımsız
  Displacement eğimiyle yön uyumu denetlenir. Yükseklik yalnız üretimde
  kullanılır. Çıktı doğrusal RGB PNG'dir. Materyalde `flipY: true` kullanılır.
- Pürüzlülük için Rough ortalaması ayarlanıp tek kanallı doğrusal PNG
  yazılır. Tarayıcı gri tonu RGB'ye açar. Terrain dizisi yeşil kanalı
  renk alfasına taşır. Materyal çarpanı 1'dir.

1024 piksel çıktı, üç haritada aynı 2 × 2 alanların ortalamasından üretilir.
Normal vektörleri her iki boyutta da birim uzunluğa getirilir. Paket
`content/packs/worldbuilder/surfaces/`, 2048 adayı
`.forge-cache/yuzey/materials/2048/` altındadır. İki dizinde de kimlik
dosya adından türetilir. Aynı köke ikisini birden eklemek çift GUID oluşturur.

## Yön denetimi

Kaynak görüntüde satır numarası aşağıya doğru artar. Betik her karonun
iç piksellerinde yatay normal bileşenini sol yükseklik eksi sağ yükseklik,
düşey bileşeni alt yükseklik eksi üst yükseklik ile karşılaştırır. Her eksen
için tüm piksellerin kosinüs benzerliğini yazdırır. Sonuç 0,1 veya altındaysa
üretim durur. Bu denetim 2K kaynakta normal düzeltmesinden sonra, küçültme
ve kodlamadan önce yapılır. Gerçek WebGPU'daki eğik ışık, kuru ve ıslak zemin
incelemesi ayrıca yapılır.

## LT_Snow normali

`node tools/terrain-surfaces/snowGrain.ts` starter paketinin `LT_Snow_N.webp`
dosyasını üretir: topak, buz plakası, iğne ve tane yığınının döşenebilir normali.
Tohum sabittir, indirme gerekmez.
