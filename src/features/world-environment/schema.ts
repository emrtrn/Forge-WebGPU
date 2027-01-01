// World Environment: component schema (plan phase 3 step 5, architecture
// §4.9; phase 3 decision 8).
//
// Forge WebGL's World Environment (WES, engine/environment/worldEnvironment.ts
// and its Details panel): the level's hour, the art-directed sun path, the
// night (moon, stars, night fill), the season and the weather. Defaults and
// ranges are Forge's; the groups keep Forge's shape (`sunPath`, `night`,
// `weather`). The level stores defaults only: the live hour and weather are
// runtime state (the `forge.worldEnvironment` service) and are never written
// back.
//
// No continuous day cycle (phase 3 decision 8, the user's event-based time of
// day): the hour is fixed; gameplay moves it with a timed transition
// (`transitionTo`, phase 3 step 7). Forge's `dayLengthMinutes` has no field.
// V2 (5a step 7) adds independent cover targets/rates, A7 live state and wind;
// vegetation consumes the common state in 5c.
// V3 (plan phase W): the live surface also has standing water (`puddleFill`)
// and snow depth. Version 3 stays open while phase W runs: its steps add
// fields with neutral defaults (no new version), each with the step that
// draws it.
// W2b: `weatherSky`, how each weather changes the clouds and the sky.
// W4: `surface.verticalWetting` / `windwardWetting`, how wet a standing face gets.
// W2: a weather change saved mid-way (live `weatherFrom` / `weatherProgress` /
// `weatherSeconds`) goes on from where it was.
// W5: `surface.weatherDrivesSurface` (HK2: off in the schema, so older levels
// stay as they are; Add Actor and World Builder write it on) and the surface
// model's rates (engine/environment/surfaceCondition.ts): rain wets, snow
// covers, and when it stops the surface dries and the snow melts.
// Automatic weather (2026-12-16): `autoWeather`, the weather changes by itself
// by the season's chances (engine/environment/autoWeather.ts); off by default.
// Its countdown and random state are live state. `autoSeason`: the seasons
// follow each other by themselves (engine/environment/autoSeason.ts); off by default.
// `surface.seasonMelt`: how fast snow melts in each season (slowly in winter).
// W5 refinement: `surface.wetSpread` / `snowSpread` / `patchSize`, how far the
// wet and snow patches reach. Snow patches also set local thickness.

import { assetRef, bool, color, defineComponent, enumOf, num, object, WindFields, type ComponentData } from "../../core/index.ts";

/** Forge's seasons and weather presets (engine/environment/worldEnvironment.ts). */
export const SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export const WEATHER_PRESETS = ["clear", "cloudy", "rain", "snow", "fog"] as const;

const hour = (fallback: number, min: number, max: number, hint: string) =>
  num({ min, max, default: fallback, step: 0.25, hint });

const amounts = () => ({
  snowCoverage: num({ min: 0, max: 1, default: 0, step: .05, hint: "Görsel kar örtüsü (0–1); mevsimden bağımsız." }),
  wetness: num({ min: 0, max: 1, default: 0, step: .05, hint: "Görsel ıslaklık (0–1). Boya, yükseklik ve fizik materyali değişmez." }),
});
const weatherFields = () => ({
  preset: enumOf(WEATHER_PRESETS, { default: "clear" }),
  intensity: num({ min: 0, max: 1, default: 1 }),
});

/**
 * The chance of each weather in a season. The defaults repeat
 * engine/environment/autoWeather.ts AUTO_WEATHER_DEFAULTS (a schema imports
 * only core; a test keeps them equal).
 */
const chances = (name: string, d: Record<(typeof WEATHER_PRESETS)[number], number>) => {
  const chance = (fallback: number, weather: string) =>
    num({ min: 0, max: 100, default: fallback, step: 1, hint: `${weather} gelme payı. Yalnız birbirlerine oranları önemli; 0 bu mevsimde hiç gelmez.` });
  return object({
    clear: chance(d.clear, "Açık havanın"), cloudy: chance(d.cloudy, "Bulutlu havanın"), rain: chance(d.rain, "Yağmurun"),
    snow: chance(d.snow, "Karın"), fog: chance(d.fog, "Sisin"),
  }, { hint: `${name} mevsiminde havaların olasılıkları.` });
};

/**
 * How one weather changes the clouds and the sky (plan phase W2b). The
 * defaults repeat engine/environment/weatherPresets.ts WEATHER_SKY_DEFAULTS
 * (a schema imports only core; a test keeps them equal).
 */
const skyResponse = (name: string, d: { cloudCoverage: number; cloudDensity: number; cloudColor: string; cloudColorMix: number; cloudShade: number; skyOvercast: number }) => object({
  cloudCoverage: num({ min: 0, max: 1, default: d.cloudCoverage, step: 0.05, hint: "Bulut örtüsü en az bu orana çıkar (0–1). 0 level'ınkini bırakır." }),
  cloudDensity: num({ min: 0, max: 1, default: d.cloudDensity, step: 0.05, hint: "Bulut opaklığı en az bu değere çıkar (0–1). 0 level'ınkini bırakır." }),
  cloudColor: color({ default: d.cloudColor, hint: "Bu havada bulutların rengi; kapalı gökyüzü de bu renge döner." }),
  cloudColorMix: num({ min: 0, max: 1, default: d.cloudColorMix, step: 0.05, hint: "Bulut renginin bu renge ne kadar döndüğü (0 level'ın rengi)." }),
  cloudShade: num({ min: 0, max: 1, default: d.cloudShade, step: 0.05, hint: "Kalın bulut gövdeleri koyulaşır, güneşe bakan kenarlar aydınlanır. 0 düz renk." }),
  skyOvercast: num({ min: 0, max: 1, default: d.skyOvercast, step: 0.05, hint: "Gökyüzü kendi parlaklığında bulut rengine döner, güneş diski söner; Sky Light da bu gökyüzünü yakalar." }),
}, { hint: `${name} havasında bulutlar ve gökyüzü.` });

export const WorldEnvironment = defineComponent(
  "forge.worldEnvironment",
  3,
  {
    hour: num({
      min: 0,
      max: 24,
      default: 12,
      step: 0.25,
      hint: "Level'ın saati (0 - 24). Güneşi gün yolu üzerinde yerleştirir; saat durur, sürekli gün döngüsü yoktur.",
    }),
    season: enumOf(SEASONS, {
      default: "summer",
      labels: { spring: "Spring", summer: "Summer", autumn: "Autumn", winter: "Winter" },
      hint: "Mevsim. Summer level'daki görünümü korur.",
    }),
    autoSeason: object(
      {
        enabled: bool({ default: false, hint: "Oyunda mevsimler kendiliğinden birbirini izler: ilkbahar, yaz, sonbahar, kış. Season ile başlar. Saat ilerlemez. Editörde Preview'daki Auto Season ile izlenir." }),
        seasonMinutes: num({ min: 0.1, max: 1440, default: 30, step: 0.1, slider: [1, 120], label: "Season Length (min)", hint: "Bir mevsimin süresi, simülasyon dakikası (geçiş hariç)." }),
        transitionSeconds: num({ min: 1, max: 3600, default: 120, step: 1, slider: [1, 600], label: "Transition (s)", hint: "Bir mevsimden ötekine yumuşak geçişin süresi, simülasyon saniyesi: yapraklar, renkler ve kar erime hızı bu sürede değişir." }),
      },
      { label: "Auto Season", hint: "Kendiliğinden ilerleyen mevsimler. Oyun bir mevsim isteyince durur, oyun geri açınca sürer." },
    ),
    surface: object({
      ...amounts(),
      snowDepth: num({ min: 0, max: 2, default: 0, step: .01, label: "Snow Depth (m)", hint: "Kar örtüsü olan yerlerde başlangıç kalınlığı (metre). Snow Max Depth yalnız yağışla birikmeyi sınırlar." }),
      puddleFill: num({ min: 0, max: 1, default: 0, step: .01, hint: "Başlangıçta ıslak bölgelerin ve birikintilerin doluluğu. Dağılımı Wet Spread ve eğim de etkiler." }),
      snowAge: num({ min: 0, max: 1, default: 0, step: .01, hint: "Başlangıçtaki karın yaşı (0 taze, 1 eski). Kar örtüsü gerektirir." }),
      lockSurface: bool({ default: false, label: "Lock Surface", hint: "Yüzeyin zamanla değişmesini durdurur. Hava ve mevsim ilerler, elle düzenleme açık kalır." }),
      weatherDrivesSurface: bool({ default: false, label: "Weather Drives Surface", hint: "Açıkken yağış yüzeyi sürer: yağmur ıslatır ve su biriktirir, kar örter ve kalınlaşır; yağış kesilince önce ince ıslaklık, sonra birikinti kurur, kar erir. Kapalıyken örtü yalnız hedefe doğru gider." }),
      snowAccumulationRate: num({ min: 0, max: 1, default: .01, step: .001, label: "Snow Accumulation (/s)", hint: "Kar örtüsünün artışı: 0–1 örtü / simülasyon saniyesi (hava bağı açıkken tam kar şiddetinde). 0 durdurur." }),
      snowMeltRate: num({ min: 0, max: 1, default: .005, step: .001, label: "Snow Melt (/s)", hint: "Kar örtüsünün simülasyon saniyesi başına azalma hızı. Kalın karın erimesi daha uzun sürecekse örtü küçülmeye daha geç başlar. Yağmur erimeyi hızlandırır. 0 örtüyü korur." }),
      wettingRate: num({ min: 0, max: 1, default: .1, step: .001, label: "Wetting (/s)", hint: "Islanma hızı: 0–1 örtü / simülasyon saniyesi (hava bağı açıkken tam yağmurda)." }),
      dryingRate: num({ min: 0, max: 1, default: .01, step: .001, label: "Drying (/s)", hint: "İnce ıslaklığın kuruma hızı: 0–1 örtü / simülasyon saniyesi. 0 ıslak tutar." }),
      puddleFillRate: num({ min: 0, max: 1, default: .005, step: .0005, slider: [0, .05], label: "Puddle Fill (/s)", hint: "Hava bağı: yüzey doyduktan sonra suyun birikme hızı, 0–1 / simülasyon saniyesi (tam yağmurda)." }),
      puddleDrainRate: num({ min: 0, max: 1, default: .0025, step: .0005, slider: [0, .05], label: "Puddle Drain (/s)", hint: "Hava bağı: birikmiş suyun boşalma hızı; ince ıslaklık kuruduktan sonra başlar. 0 suyu tutar." }),
      snowDepthRate: num({ min: 0, max: .1, default: .001, step: .0001, slider: [0, .01], label: "Snow Depth (m/s)", hint: "Tam şiddette kar yağarken kar tutan yerlerde kalınlığın simülasyon saniyesi başına metre cinsinden artışı." }),
      snowDepthMeltRate: num({ min: 0, max: .1, default: .0005, step: .0001, slider: [0, .01], label: "Snow Depth Melt (m/s)", hint: "Hava bağı: kar kalınlığının erimesi, metre / simülasyon saniyesi; yağmur hızlandırır. 0 karı tutar." }),
      snowAgingRate: num({ min: 0, max: 1, default: .004, step: .001, slider: [0, .05], label: "Snow Aging (/s)", hint: "Yağış durunca karın eskime hızı (0–1 / simülasyon saniyesi). Patikalarda taze karın örttüğü izler bunun dört katı hızla açılır. 0 olursa kar taze, patika izleri örtülü kalır." }),
      // The defaults repeat engine/environment/surfaceCondition.ts SEASON_MELT.
      seasonMelt: object({
        spring: num({ min: 0, max: 4, default: .5, step: .01, hint: "İlkbaharda erime hızı çarpanı." }),
        summer: num({ min: 0, max: 4, default: 1, step: .01, hint: "Yazın erime hızı çarpanı." }),
        autumn: num({ min: 0, max: 4, default: .3, step: .01, hint: "Sonbaharda erime hızı çarpanı." }),
        winter: num({ min: 0, max: 4, default: .05, step: .01, hint: "Kışın erime hızı çarpanı; kar, açık havada da uzun süre yerde kalır. 0 hiç erimez." }),
      }, { label: "Season Melt", hint: "Hava bağı: mevsimin kar erime hızına etkisi: Snow Melt ve Snow Depth Melt bu değerle çarpılır. Erime yavaşladıkça bıraktığı su da azalır." }),
      snowMaxDepth: num({ min: 0, max: 2, default: .4, step: .05, label: "Snow Max Depth (m)", hint: "Hava bağı: karın en çok kalınlığı, metre." }),
      snowColor: color({ default: "#f2f5fa", hint: "Karın rengi." }),
      snowGrain: num({ min: 0, max: 2, default: 1, step: .05, label: "Snow Grain", hint: "Kar yüzeyindeki tane ve topakların gücü. 0 pürüzsüz kar. Yalnız görünüm." }),
      snowGrainSize: num({ min: .25, max: 4, default: 1, step: .05, label: "Snow Grain Size", hint: "Kar tanesi ve topakların boy çarpanı." }),
      snowGlow: num({ min: 0, max: 2, default: 1, step: .05, label: "Snow Glow", hint: "Karın ışığı içinden geçirip saçması: güneşe doğru bakınca parlar, ışıktan gölgeye geçiş yumuşar. 0 sıradan mat yüzey." }),
      snowClumps: num({ min: 0, max: 1, default: 1, step: .05, label: "Snow Clumps on Plants", hint: "Bitkilerde karın öbeklenmesi. 1: kar yukarı bakan yerlerde yama yama durur, arası açık kalır. 0: bütün taç eşit beyazlar." }),
      snowSlopeStartDeg: num({ min: 0, max: 90, default: 30, step: 1, hint: "Kar örtüsünün eğimle azalmaya başladığı açı (derece)." }),
      snowSlopeEndDeg: num({ min: 0, max: 90, default: 55, step: 1, hint: "Karın tutunmadığı eğim (derece)." }),
      snowAltitudeEnabled: bool({ default: false, hint: "Kar örtüsünü en düşük dünya yüksekliğiyle sınırla." }),
      snowMinAltitude: num({ min: -100000, max: 100000, default: 0, step: 1, hint: "Kar örtüsünün başladığı dünya Y yüksekliği (metre)." }),
      snowAltitudeBlend: num({ min: 0, max: 10000, default: 20, step: 1, hint: "Yükseklik sınırının yumuşak geçişi (metre)." }),
      verticalWetting: num({ min: 0, max: 1, default: .35, step: .01, hint: "Dikey yüzün ıslaklık payı: yukarı bakan yüz tam ıslanır, alta bakan kuru kalır." }),
      windwardWetting: num({ min: 0, max: 1, default: .5, step: .01, hint: "Rüzgârın geldiği yandaki dikey yüzün ek payı (rüzgâr gücü 1'de)." }),
      puddleMaxSlopeDeg: num({ min: 0, max: 45, default: 5, step: 1, label: "Puddle Max Slope", hint: "Islak yama ve birikintinin oluşabildiği en dik eğim (derece). Daha dik zemin ve duvarlar yalnız koyulaşır, parlamaz. Geçiş 5 derece." }),
      wetGloss: num({ min: 0, max: 1, default: .7, step: .01, label: "Wet Gloss", hint: "Islak yamaların parlaklığı: hafif, bulanık yansıma. Varsayılan gözeneklilikte roughness 1 - bu değer; sert yüzey daha parlak, gözenekli daha mat. Islaklığın kendisi (koyulaşma) parlamaz, birikinti ayna gibidir." }),
      puddleCore: num({ min: 0, max: 1, default: .5, step: .01, label: "Puddle Core", hint: "Islak yamanın ne kadarının su birikintisine dönüştüğü: birikinti hep yamanın iç kısmındadır. 0 birikinti yok, 1 yama kadar." }),
      wetSpread: num({ min: 0, max: 1, default: 1, step: .01, label: "Wet Spread", hint: "Islak yamaların ne kadar yayıldığı: oyuklardan ve gürültü deseninden başlar, bu orana ulaşınca durur; yalnız düz zeminde (Puddle Max Slope). İç kısımlarında birikinti olur (Puddle Core). Islaklığın koyulaşması bütün zemine eşit düşer, bundan etkilenmez. Yalnız görünüm." }),
      snowSpread: num({ min: 0, max: 1, default: 1, step: .01, label: "Snow Spread", hint: "Karın zemine ne kadar yayılacağını belirler. 1’in altında da yamalar kalınlaşır, aralarındaki zemin çıplak kalabilir. 0 olduğunda kar zemini örtmez." }),
      snowTraffic: bool({ default: true, label: "Snow Traffic", hint: "Trafiğin oluşturduğu tekerlek izleri ve kaldırımdaki yaya izleri kar yağarken de görünür kalır. Sıkışmış kar sürüşü etkiler. Kapatınca kar el değmemiş kalır." }),
      trafficAmount: num({ min: 0, max: 2, default: 1, step: .05, label: "Traffic Amount", hint: "Bütün yolların kullanım yoğunluğunu çarpar." }),
      snowDirt: num({ min: 0, max: 2, default: 1, step: .05, label: "Snow Dirt", hint: "İşlek yollarda ve kaldırımlarda karın kiri: yer yer toprak rengi, kar eskidikçe artar. Kullanılmayan yer temiz kalır. 0 kirsiz. Yalnız görünüm." }),
      patchSize: num({ min: .25, max: 4, default: 1, step: .05, label: "Patch Size", hint: "Islak ve karlı yamaların boy çarpanı (gürültü katmanları 6 m ve 1,7 m × bu değer)." }),
      rippleStrength: num({ min: 0, max: 2, default: 2, step: .01, label: "Rain Ripple Strength", hint: "Yağmur halkalarının gücü: birikintide ve Puddle suyunda, ıslak yamada çok hafif. Yalnız yağarken; yağmur durunca halkalar biter, su kalır. Siper altında ve uzakta yok. 0 kapatır." }),
      rippleSize: num({ min: .05, max: 1, default: 1, step: .01, label: "Rain Ripple Size (m)", hint: "Halka ızgarasının hücre boyu (metre); bir halka hücrenin dörtte birine kadar büyür. Büyük halkalar daha uzaktan görünür." }),
      rippleDensity: num({ min: 0, max: 1, default: 1, step: .01, label: "Rain Ripple Density", hint: "Tam yağmurda damla düşen hücrelerin payı; anlık yağmur şiddetiyle çarpılır: hafif yağmurda seyrek, sağanakta sık halka." }),
      windRippleStrength: num({ min: 0, max: 2, default: 2, step: .01, label: "Wind Ripple Strength", hint: "Rüzgârın birikintide açtığı dalgacıkların gücü (rüzgâr gücü ve esintiyle). Puddle aktörünün kendi rüzgâr ayarları ayrıdır. 0 kapatır." }),
    }, { hint: "Başlangıç örtüsü ve oranları. Saat atlamak birikim süresi değildir. Hava bağı kapalıyken mevsim ve hava örtüyü değiştirmez." }),
    wind: object({
      useLevelWind: bool({ default: true, label: "Use Level Wind", hint: "Level ayarlarındaki rüzgârı kullan. Kapalıyken aşağıdaki değerler geçerli; hava ve mevsim her iki durumda ölçekler." }),
      ...WindFields,
    }, { hint: "Ortak rüzgâr. Terrain boyasına veya fizik nesnelerine yazmaz." }),
    weather: object(
      {
        preset: enumOf(WEATHER_PRESETS, {
          default: "clear",
          labels: { clear: "Clear", cloudy: "Cloudy", rain: "Rain", snow: "Snow", fog: "Fog" },
          hint: "Hava durumu: level'daki gökyüzünü, sisi, bulutları ve güneşi göreli olarak değiştirir. Clear görünümü korur.",
        }),
        intensity: num({
          min: 0,
          max: 1,
          default: 1,
          step: 0.05,
          hint: "Clear (0) ile seçili hava (1) arasındaki karışım.",
        }),
      },
      { hint: "Level'ın başlangıçtaki havası." },
    ),
    autoWeather: object(
      {
        enabled: bool({ default: false, hint: "Oyunda hava kendiliğinden değişir: sıradaki havayı mevsimin olasılıkları seçer. Başlangıç havası Weather'dır. Mevsim ve saat kendiliğinden ilerlemez. Editörde Preview'daki Auto Weather ile izlenir." }),
        minMinutes: num({ min: 0.1, max: 120, default: 3, step: 0.1, slider: [0.1, 30], label: "Min Duration (min)", hint: "Bir havanın en az süresi, simülasyon dakikası (geçiş hariç)." }),
        maxMinutes: num({ min: 0.1, max: 120, default: 8, step: 0.1, slider: [0.1, 30], label: "Max Duration (min)", hint: "Bir havanın en çok süresi, simülasyon dakikası. Mevsimde olası havalar daha uzun kalma eğilimindedir." }),
        transitionSeconds: num({ min: 1, max: 600, default: 45, step: 1, slider: [1, 120], label: "Transition (s)", hint: "Bir havadan ötekine yumuşak geçişin süresi, simülasyon saniyesi." }),
        minIntensity: num({ min: 0, max: 1, default: 0.4, step: 0.05, hint: "Gelen havanın en düşük şiddeti; her seferinde bu değerle 1 arasında seçilir." }),
        seed: num({ min: 0, max: 999999, default: 0, step: 1, hint: "Hava sırasının tohumu: aynı tohum hep aynı sırayı verir. 0 her açılışta farklı." }),
        spring: chances("İlkbahar", { clear: 40, cloudy: 30, rain: 25, snow: 0, fog: 5 }),
        summer: chances("Yaz", { clear: 65, cloudy: 23, rain: 10, snow: 0, fog: 2 }),
        autumn: chances("Sonbahar", { clear: 25, cloudy: 33, rain: 30, snow: 0, fog: 12 }),
        winter: chances("Kış", { clear: 25, cloudy: 30, rain: 5, snow: 32, fog: 8 }),
      },
      { label: "Auto Weather", hint: "Kendiliğinden değişen hava. Yağış açık gökyüzünden başlamaz: önce bulutlanır, yağar, bulutlu kalıp açar. Oyun bir hava isteyince durur, oyun geri açınca sürer." },
    ),
    precipitation: object(
      {
        windInfluence: num({ min: 0, max: 3, default: 1, step: 0.05, hint: "Rüzgârın yağışı ne kadar sürüklediği. 0 dümdüz yağar." }),
        brightness: num({ min: 0, max: 4, default: 1, step: 0.05, hint: "Yağmur ve karın parlaklığı; rengi havanın (sisin) rengidir." }),
        rain: object(
          {
            amount: num({ min: 0, max: 3, default: 1, step: 0.05, hint: "Damla sayısı çarpanı; hava şiddeti ve kalite ayrıca ölçekler." }),
            opacity: num({ min: 0, max: 2, default: 1, step: 0.05, hint: "Damlaların görünürlüğü." }),
            speed: num({ min: 1, max: 20, default: 9, step: 0.1, label: "Speed (m/s)", hint: "Damlaların düşüş hızı, m/sn." }),
            length: num({ min: 0.1, max: 4, default: 1, step: 0.05, hint: "Damla çizgisinin uzunluk çarpanı." }),
            sound: assetRef({ assetType: "forge.audio", hint: "Canlı yağmur şiddetini izleyen döngülü ortam sesi." }),
            soundVolume: num({ min: 0, max: 1, default: 0.5, step: 0.05, hint: "Tam şiddetli yağmurda ses seviyesi." }),
          },
          { hint: "Yağmurun görünüşü ve ortam sesi." },
        ),
        snow: object(
          {
            amount: num({ min: 0, max: 3, default: 3, step: 0.05, hint: "Kar tanesi sayısı çarpanı; hava şiddeti ve kalite ayrıca ölçekler." }),
            opacity: num({ min: 0, max: 2, default: 1, step: 0.05, hint: "Kar tanelerinin görünürlüğü." }),
            speed: num({ min: 0.2, max: 6, default: 1.3, step: 0.05, label: "Speed (m/s)", hint: "Kar tanelerinin düşüş hızı, m/sn." }),
            size: num({ min: 0.2, max: 4, default: 2, step: 0.05, hint: "Kar tanelerinin boy çarpanı." }),
            flutter: num({ min: 0, max: 4, default: 1, step: 0.05, hint: "Kar tanelerinin düşerken salınması. 0 düz düşer." }),
          },
          { hint: "Karın görünüşü (hava Snow iken)." },
        ),
      },
      { hint: "Yağışın görünüşü. Ne kadar yağdığını hava (Weather) belirler." },
    ),
    weatherSky: object(
      {
        cloudy: skyResponse("Cloudy", { cloudCoverage: 0.7, cloudDensity: 0.7, cloudColor: "#c6ccd3", cloudColorMix: 0.5, cloudShade: 0.35, skyOvercast: 0.35 }),
        rain: skyResponse("Rain", { cloudCoverage: 0.9, cloudDensity: 0.9, cloudColor: "#7f8791", cloudColorMix: 0.85, cloudShade: 0.55, skyOvercast: 0.75 }),
        snow: skyResponse("Snow", { cloudCoverage: 0.9, cloudDensity: 0.85, cloudColor: "#c9cfd7", cloudColorMix: 0.7, cloudShade: 0.3, skyOvercast: 0.65 }),
        fog: skyResponse("Fog", { cloudCoverage: 0, cloudDensity: 0, cloudColor: "#b9c0c8", cloudColorMix: 0, cloudShade: 0, skyOvercast: 0.5 }),
      },
      { label: "Weather Sky", hint: "Her havanın bulutlara ve gökyüzüne etkisi. Değerlere hava tam şiddetteyken ulaşılır; Clear level'ın kendi görünümüdür. Cloud Layer yoksa bulut değişmez." },
    ),
    sunPath: object(
      {
        azimuthDeg: num({
          min: 0,
          max: 360,
          default: 180,
          step: 1,
          label: "Azimuth (°)",
          hint: "Öğle güneşinin pusula yönü, derece (0 = +Z, +X'e doğru artar).",
        }),
        noonElevationDeg: num({
          min: 5,
          max: 90,
          default: 60,
          step: 1,
          label: "Noon Elevation (°)",
          hint: "Öğle güneşinin ufuktan yüksekliği, derece.",
        }),
        sunriseHour: hour(6, 0, 23.5, "Güneşin doğduğu saat."),
        sunsetHour: hour(18, 0.5, 24, "Güneşin battığı saat; doğuştan en az yarım saat sonra olmalı."),
      },
      { hint: "Sanatsal gün yolu: enlem ve tarih yok, yalnız doğuş, batış, öğle yüksekliği ve yönü." },
    ),
    night: object(
      {
        moonIntensity: num({
          min: 0,
          max: 2,
          default: 0.08,
          step: 0.01,
          hint: "Gece yönlü ışığın (ay) şiddet çarpanı.",
        }),
        moonShadowStrength: num({
          min: 0,
          max: 1,
          default: 0.45,
          step: 0.05,
          hint: "Gece gölgelerinin koyuluğu: 0 kapalı, 1 tam kuvvet.",
        }),
        moonColor: color({
          default: "#9fb4ff",
          hint: "Ay ışığının, ay diskinin ve gece dolgu ışığının rengi.",
        }),
        moonAngularDiameterDeg: num({
          min: 0.1,
          max: 10,
          default: 1.2,
          step: 0.1,
          label: "Moon Diameter (°)",
          hint: "Görünür ay diskinin çapı, derece.",
        }),
        moonBrightness: num({
          min: 0,
          max: 10,
          default: 1,
          step: 0.1,
          label: "Moon Disc Brightness",
          hint: "Görünür ay diskinin parlaklığı; ışığı değiştirmez. 0 ayı (ve haleyi) gizler.",
        }),
        moonHaloIntensity: num({
          min: 0,
          max: 5,
          default: 0.5,
          step: 0.1,
          hint: "Ayın çevresindeki parıltının gücü. 0 kapatır.",
        }),
        moonHaloSize: num({
          min: 0.5,
          max: 12,
          default: 4,
          step: 0.5,
          hint: "Halenin disk kenarından kaç ay yarıçapı kadar yayıldığı.",
        }),
        starBrightness: num({
          min: 0,
          max: 5,
          default: 1,
          step: 0.1,
          hint: "Yıldızların parlaklığı; gündüz söner. 0 kapatır.",
        }),
        starDensity: num({
          min: 0,
          max: 1,
          default: 0.5,
          step: 0.05,
          hint: "Yıldızların yoğunluğu.",
        }),
        starSize: num({
          min: 0.5,
          max: 3,
          default: 1,
          step: 0.1,
          hint: "Yıldızların boyutu.",
        }),
        ambientFloor: num({
          min: 0,
          max: 1,
          default: 0.15,
          step: 0.05,
          hint: "Gece Sky Light'ın düz ortam ışığından kalan en düşük oran.",
        }),
        ambientIntensity: num({
          min: 0,
          max: 10,
          default: 1.5,
          step: 0.05,
          label: "Night Fill",
          hint: "Ay renginde bağımsız gece dolgu ışığı; gündüz söner. 0 kapatır.",
        }),
      },
      { hint: "Ay, yıldızlar ve gece ışığı." },
    ),
  },
  {
    label: "World Environment",
    hint: "Günün saati, mevsim ve hava: level'daki güneşi, gökyüzünü, sisi ve bulutları kendi değerlerini değiştirmeden yeniden yorumlar. Level başına bir tane olur.",
    singleton: true,
    // V1 had neither cover nor wind. The normalizer adds their neutral
    // defaults. Identity is deliberately partial-safe for overrides/saves.
    // V2 -> 3 only adds live state with defaults.
    migrations: { 1: (data) => ({ ...data }), 2: (data) => ({ ...data }) },
    state: {
      liveEnvironment: object({
        initialized: bool({ default: false }),
        hour: num({ min: 0, max: 24, default: 12 }),
        season: enumOf(SEASONS, { default: "summer" }),
        // A timed season change (vegetation plan PG2): absent fields read as "reached".
        seasonFrom: enumOf(SEASONS, { default: "summer" }),
        seasonProgress: num({ min: 0, max: 1, default: 1 }),
        seasonSeconds: num({ min: 0, default: 0 }),
        weather: object(weatherFields()),
        // A timed weather change (plan phase W2): the mix it started from (shares
        // of the presets, the rest is clear); absent fields read as "reached".
        weatherFrom: object({
          cloudy: num({ min: 0, max: 1, default: 0 }),
          rain: num({ min: 0, max: 1, default: 0 }),
          snow: num({ min: 0, max: 1, default: 0 }),
          fog: num({ min: 0, max: 1, default: 0 }),
        }),
        weatherProgress: num({ min: 0, max: 1, default: 1 }),
        weatherSeconds: num({ min: 0, default: 0 }),
        surface: object({
          ...amounts(),
          puddleFill: num({ min: 0, max: 1, default: 0 }),
          meltWater: num({ min: 0, max: 1, default: 0 }),
          snowDepth: num({ min: 0, max: 2, default: 0 }),
          freshSnow: num({ min: 0, max: 1, default: 0 }),
          snowThaw: num({ min: 0, max: 1, default: 0 }),
          snowAge: num({ min: 0, max: 1, default: 0 }),
        }),
        surfaceTarget: object(amounts()),
        autoSeason: object({
          mode: enumOf(["level", "on", "off"], { default: "level" }),
          remaining: num({ min: 0, default: 0 }),
        }),
        // Automatic weather: `level` follows the level's setting, `on` / `off` the game's choice.
        autoWeather: object({
          mode: enumOf(["level", "on", "off"], { default: "level" }),
          rng: num({ min: 0, max: 4294967295, default: 0 }),
          remaining: num({ min: 0, default: 0 }),
          next: enumOf(["none", ...WEATHER_PRESETS], { default: "none" }),
        }),
      }),
    },
  },
);

export type WorldEnvironmentData = ComponentData<typeof WorldEnvironment>;
