# World Environment

Günün saati, mevsim ve hava (Forge WebGL'in WES'i). Level'daki güneşi,
gökyüzünü, sisi ve bulutları kendi değerlerini değiştirmeden yeniden yorumlar.

- `schema.ts`: `forge.worldEnvironment@3`: sabit `hour`, `season`,
  `weather`, `sunPath`, `night` (Forge'un alan biçimi ve aralıkları). Sürekli
  gün döngüsü yok (karar 8); saat, mevsim ve hava zamanlı geçer (hava: ön
  ayarların payları karışır, `engine/environment/weatherTransition.ts`). Kar / ıslaklık
  örtüsü, rüzgâr, havanın bulut ve gökyüzü tepkisi (`weatherSky`: ön ayar başına
  örtü, opaklık, renk, gölge, gök kapalılığı; plan W2b), canlı durum (su birikimi ve kar yüksekliği plan Faz W).
  Islaklık ve kar bütün statik yüzeylere yüzün normaline göre düşer (plan W4,
  `engine/environment/surfaceResponse.ts`): yukarı bakan tam, dikey
  `surface.verticalWetting` (rüzgârın geldiği yan `windwardWetting` kadar fazla),
  alta bakan kuru; yağış siperinin altı kuru ve karsız.
  Hava bağı (plan W5): `surface.weatherDrivesSurface` açıkken canlı yağış yüzeyi
  sürer (`engine/environment/surfaceCondition.ts`; yağmur ıslatır, su biriktirir,
  kar örter ve kalınlaşır; kesilince önce ince ıslaklık, sonra birikinti kurur,
  kar önce kalınlığını sonra örtüsünü kaybeder, zemin ıslak kalıp kurur); oranlar
  aynı grupta; kar erimesi mevsimle çarpılır (`seasonMelt`: kışın 0,05, erime suyu
  da o oranda az). Şemada kapalı (eski level'lar 5a'nın hedef + oran yolunda); Add
  Actor ve yeni level açık yazar. Islaklık üç kademedir: (1) ıslaklık her yüzü
  eşit koyulaştırır, parlatmaz (göl dibindeki kum gibi); (2) birikinti doluluğu
  gürültü ve oyuklardan başlayan ıslak yamalar açar (`surface.wetSpread`'e kadar,
  `wetGloss` kadar hafif parlak); (3) her yamanın iç kısmı (`puddleCore`) ayna
  gibi birikintidir (`surfaceResponse.ts` `patchyWater`). 2 ve 3 yalnız düz
  zeminde (`puddleMaxSlopeDeg`); yamaç yalnız koyulaşır. Kar aynı desenle
  oyuklardan başlar ve parça parça erir (`patchySnow`); `snowSpread` kar
  yamalarının yayılımını, `patchSize` boylarını belirler (yalnız görünüm, 1'de
  nötr; canlı durum ve model değişmez). Halkalar (plan W6): yağarken birikintide
  ve `forge.puddle` suyunda yağmur halkaları, ıslak yamada çok hafif
  (`engine/environment/rainRipples.ts`, TSL `render/materials/waterRipples.ts`);
  sıklık `rippleDensity` × anlık yağmur, uzakta ve siper altında yok, saat
  simülasyon süresi. Birikintide rüzgâr dalgacığı (`windRippleStrength`).
  Materyalin `puddleAccept`'i yama, birikinti ve halkayı çarpar. Yalnız uniform.
  Karın yakın görünümü (`engine/environment/snowLook.ts`): `snowGrain` tane ve
  topakların gücü, `snowGrainSize` boyu, `snowGlow` güneşe doğru parlaması ve
  gölgeye yumuşak geçişi. Tane `LT_Snow`'un normal dokusundan iki ölçekte okunur
  (`render/materials/snowGrain.ts`, `snowLighting.ts`); starter paketi olmayan
  projede kar pürüzsüz kalır. `snowSparkle` ışığı kameraya yansıtan buz
  kristallerinin parlaklığı, `snowSparkleDensity` sıklığıdır (`snowSparkle.ts`);
  gölgede parıltı olmaz, 45–90 m arasında söner. Bitkiler kendi kar tepkisini
  kullanır.
  Otomatik hava (`autoWeather`, varsayılan kapalı; `engine/environment/autoWeather.ts`):
  sıradaki havayı, süresini ve şiddetini mevsimin olasılıkları seçer, değişim
  aynı zamanlı geçiştir (W2). Aynı hava üst üste gelmez, süre Min / Max arasındadır,
  yağış bulutla başlar ve biter; yeni mevsimde olmayan hava hemen ayrılır. Saat
  ilerlemez. Oyunun `setWeather` / `transitionWeather` isteği onu
  durdurur, `setAutoWeather(true)` sürdürür; sayaç ve rastgele durum kayıttadır.
  Otomatik mevsim (`autoSeason`, varsayılan kapalı; `engine/environment/autoSeason.ts`):
  mevsimler sırayla, yazılan uzunluk ve geçiş süresiyle birbirini izler; aynı
  kurallar (`setSeason` / `transitionSeason` durdurur, `setAutoSeason(true)` sürdürür).
- `runtime.ts`: tekili taşınmış `WorldEnvironmentController`'a yükler ve
  `WorldEnvironmentKey` servisiyle verir (`src/engine/environment`); oyun
  kodu aynı denetleyiciyi SDK'nın `WorldEnvironmentServiceKey`'iyle alır (saat,
  mevsim, hava, yağış, yüzey).
- `render.ts`: gece dolgu ışığı. Yorumun kendisi (`resolveEnvironment`)
  render katmanında her karede bir kez hesaplanır (`src/render/sync/
  environment.ts`), bağlamalar `ctx.environment.override`'ı okur.
- `feature.ts`: bileşeni ve alt sistemi kurar; `render.ts`'i anmaz.
- `editor.ts`: editördeki görünüşü (`defineFeatureEditor`): Forge'un Outliner ikonu ve tür grubu.
  Önizleme şeridinde hava ve mevsim düğmelerinin geçiş süresi (`Transition`, saniye;
  0 anında): kaydedilmez, Undo'ya girmez. `Surface` canlı dört büyüklüğü gösterir,
  `Auto Weather` ve `Auto Season` otomatik havayı ve mevsimleri viewport'ta 1 / 10 / 60 kat hızda oynatır
  (viewport basılana kadar yazılmış hava ve mevsimde kalır); `Simulate` seçili süreyi (1 / 5 / 20 / 60 dk) dört saniyede oynatır; o da kaydedilmez.
