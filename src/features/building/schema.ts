// Building recipes (buildings plan PB2). `forge.buildingRecipe`: one kind of
// building and its prototypes, each one model World Builder can stand on a lot
// (engine/procgen/building/buildingGenerator.ts, same shape as its
// `BuildingRecipeDocument`). `forge.buildingStyle`: what the buildings of a
// style are made of: three materials and the places of their surfaces in the
// atlases. Recipes name those surfaces (`plaster`, `beam`), never a texture. `forge.propRecipe` (PB4): one piece of
// street furniture, made of a style's surfaces in the same way (engine/procgen/props/streetProp.ts).

import { array, assetRef, bool, defineJsonAssetType, enumOf, num, object, text, vec2, type FieldValues } from "../../core/index.ts";

const metres = (min: number, max: number, fallback: number, hint: string, slider?: [number, number], label?: string) =>
  num({ min, max, default: fallback, step: 0.01, hint: `${hint} (metre).`, ...(slider ? { slider } : {}), ...(label ? { label } : {}) });
const share = (fallback: number, hint: string) => num({ min: 0, max: 1, default: fallback, hint });
const surface = (fallback: string, hint: string) => text({ default: fallback, hint: `${hint}: stildeki bir bandın ya da düz rengin adı.` });
const wear = enumOf(["none", "plaster", "masonry", "paint", "wood", "metal", "cloth"], { default: "none", label: "Wear", hint: "Bu yüzeyin nasıl yıprandığı." });

const bandFields = {
  name: text({ default: "", hint: "Tariflerin andığı ad." }),
  row: num({ min: 0, max: 8192, default: 0, step: 1, hint: "Bandın atlastaki ilk satırı, görselin üstünden piksel." }),
  rows: num({ min: 4, max: 8192, default: 256, step: 1, hint: "Bandın yüksekliği, kenar payları dahil, piksel." }),
  metres: num({ min: 0.02, max: 50, default: 1, hint: "Bandın bir tekrarının kapladığı yükseklik, metre. Yatayda aynı yoğunlukla döşenir." }),
  wear,
};

export const BuildingStyleFields = {
  materials: object({
    wall: assetRef({ assetType: "forge.material", hint: "Duvar atlasının materyali. Yerleşim rengini yalnız sıvada göstermek için Placement Color alanı Tint Mask olmalı." }),
    roof: assetRef({ assetType: "forge.material", hint: "Çatı örtüsünün materyali; dokusu iki yönde döşenir." }),
    trim: assetRef({ assetType: "forge.material", hint: "Doğrama atlasının materyali: ahşap, düz renkler ve pencere görselleri." }),
    interiorTrim: assetRef({ assetType: "forge.material", label: "Interior Trim", hint: "İsteğe bağlı. Sanal odalı binalarda Trim yerine kullanılır. Aynı doğrama atlasını ve Interior Atlas dokusunu taşımalıdır." }),
  }, { hint: "Üç materyal yuvası; bütün binalar paylaşır." }),
  atlas: object({
    width: num({ min: 64, max: 8192, default: 1024, step: 1, hint: "Duvar ve doğrama atlasının eni, piksel." }),
    height: num({ min: 64, max: 8192, default: 2048, step: 1, hint: "Duvar ve doğrama atlasının boyu, piksel." }),
    gutter: num({ min: 0, max: 128, default: 16, step: 1, hint: "Her bandın iki ucunda içeriği tekrarlayan satır sayısı; uzak mip'lerde komşu bant sızmaz." }),
  }, { hint: "Atlas ölçüsü." }),
  wallBands: array(object({
    ...bandFields,
    tint: bool({ default: false, hint: "Yerleşimin rengini alır (sıva açık, taş ve beton kapalı)." }),
  }, { label: "Wall Band" }), { hint: "Duvar atlasının yatay bantları." }),
  trimBands: array(object({
    ...bandFields,
    fit: bool({ default: false, hint: "Bir parça (tahta) bandın tamamını enine kaplar." }),
  }, { label: "Trim Band" }), { hint: "Doğrama atlasının ahşap bantları." }),
  swatches: array(object({
    name: text({ default: "", hint: "Tariflerin andığı ad." }),
    row: num({ min: 0, max: 8192, default: 0, step: 1, hint: "Rengin ilk satırı, piksel." }),
    wear,
  }, { label: "Swatch" }), { hint: "Doğrama atlasındaki düz renkler. Üretici void, glass, metal, iron ve dark adlarını kendisi kullanır." }),
  swatchRows: num({ min: 4, max: 512, default: 32, step: 1, hint: "Düz renk satırlarının yüksekliği, piksel." }),
  curtains: array(object({
    x: num({ min: 0, max: 8192, default: 0, step: 1, hint: "Görselin sol kenarı, piksel." }),
    y: num({ min: 0, max: 8192, default: 0, step: 1, hint: "Görselin üst kenarı, piksel." }),
    size: num({ min: 16, max: 4096, default: 512, step: 1, hint: "Kare görselin kenarı, piksel." }),
  }, { label: "Curtain" }), { hint: "Camın arkasında görünen perde görselleri; her pencere birini alır." }),
  interiors: array(object({
    name: text({ default: "", hint: "Tariflerin andığı oda türü." }),
    row: num({ min: 0, max: 31, default: 0, step: 1, hint: "Türün oda atlasındaki ilk satırı, üstten." }),
    rows: num({ min: 1, max: 4, default: 1, step: 1, hint: "Türün art arda gelen satır sayısı; her oda, binanın yerine ve katına göre birini alır." }),
    use: enumOf(["home", "shop", "work", "stair"], { default: "home", labels: { home: "Home", shop: "Shop", work: "Workplace", stair: "Staircase" }, hint: "Işık saatleri ve perde: evde akşam perdeler kapanır, dükkân ve iş yeri açık kalır." }),
    wide: bool({ default: false, hint: "Görseller 5,25 m yerine 7,5 m genişliğinde bir oda için çizildi (sınıf, atölye)." }),
  }, { label: "Interior" }), { hint: "Interior Trim materyalinin oda atlasındaki oda türleri." }),
  roofMetres: num({ min: 0.1, max: 20, default: 2.5, hint: "Çatı dokusunun bir tekrarının kapladığı uzunluk, metre." }),
  roofColumns: num({ min: 0, max: 200, default: 0, step: 1, hint: "Çatı dokusunun bir tekrarında yan yana duran kiremit sırası sayısı; saçak ve mahya kiremitleri bu sıralara oturur. 0: dokuda sıra yok." }),
  roofColumnStart: num({ min: 0, max: 1, default: 0, hint: "İlk sıranın sırtının dokudaki yeri, 0 sol kenar, 1 sağ kenar." }),
};

export const BuildingStyleAssetType = defineJsonAssetType(
  "forge.buildingStyle",
  1,
  { suffix: ".buildingstyle.json", fields: BuildingStyleFields },
  { label: "Building Style", hint: "Bina stili: duvar, çatı ve doğrama materyalleri ile yüzeylerin atlastaki yerleri." },
);

const windowFields = (width: number, height: number, sill: number, lights: number) => ({
  width: metres(0.3, 6, width, "Açıklığın genişliği", [0.4, 3]),
  height: metres(0.3, 5, height, "Açıklığın yüksekliği", [0.4, 2.5]),
  sill: metres(0, 4, sill, "Alt kenarın kat döşemesinden yüksekliği", [0, 1.5]),
  reveal: metres(0.03, 0.6, 0.13, "Camın duvar yüzünden içeride durduğu derinlik", [0.05, 0.3]),
  lights: num({ min: 1, max: 6, default: lights, step: 1, hint: "Yan yana kanat sayısı." }),
  bars: num({ min: 0, max: 6, default: 0, step: 1, hint: "Kanat başına yatay kayıt sayısı." }),
});

export const BuildingRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  style: assetRef({ assetType: "forge.buildingStyle", hint: "Binanın yüzeyleri ve materyalleri." }),
  variants: array(object({
    seed: num({ min: 0, max: 4294967295, default: 1, step: 1, hint: "Bu tohum bir bina üretir." }),
    width: metres(0, 60, 0, "Cephe eni; 0 aralıktan seçilir", [0, 30]),
    depth: metres(0, 60, 0, "Derinlik; 0 aralıktan seçilir", [0, 30]),
    storeys: num({ min: 0, max: 4, default: 0, step: 1, hint: "Kat sayısı; 0 aralıktan seçilir." }),
    mirror: bool({ default: false, hint: "Aynı tohumun sağı solu değişmiş binası; ayrı model olarak yazılır." }),
    door: enumOf(["recipe", "varied", "centre", "left", "right", "none"], { default: "recipe", labels: { recipe: "Recipe", varied: "Varied", centre: "Centre", left: "Left", right: "Right", none: "None" }, hint: "Bu binanın ana kapısı; Recipe tarifin ayarını kullanır." }),
    roof: enumOf(["recipe", "flat", "shed", "gable", "hip"], { default: "recipe", labels: { recipe: "Recipe", flat: "Flat", shed: "Shed", gable: "Gable", hip: "Hip" }, hint: "Bu binanın çatısı; Recipe tarifin ayarını kullanır." }),
    shape: enumOf(["recipe", "rect", "l", "t", "u"], { default: "recipe", labels: { recipe: "Recipe", rect: "Rectangle", l: "L", t: "T", u: "U" }, hint: "Bu binanın planı; Recipe tarifin ayarını kullanır." }),
  }, { label: "Prototype" }), {
    default: [{ seed: 1, width: 0, depth: 0, storeys: 0, mirror: false, door: "recipe", roof: "recipe", shape: "recipe" }],
    hint: "Prototip listesi: her satır ayrı bir bina modeli. World Builder parsele uyanı seçer; dar, orta ve geniş cepheli birer bina bulunsun.",
  }),
  attached: enumOf(["none", "left", "right", "both"], { default: "none", labels: { none: "None", left: "Left", right: "Right", both: "Both Sides" }, hint: "Sokaktan bakınca komşunun bitişik durduğu yanlar: o duvar kör kalır, çatı orada biter ve mahya sokağa paralel olur. World Builder bu binaları yan yana dizer." }),
  footprint: object({
    shape: enumOf(["rect", "l", "t", "u"], { default: "rect", labels: { rect: "Rectangle", l: "L", t: "T", u: "U" }, hint: "Plan biçimi: L'de kanat bir uçta, T'de ortada, U'da iki uçta. Ölçüler bütün planın dış ölçüsüdür." }),
    width: vec2({ default: [8, 11], min: 3, max: 60, hint: "Cephe eninin aralığı, metre." }),
    depth: vec2({ default: [8, 11], min: 3, max: 60, hint: "Derinliğin aralığı, metre." }),
  }, { hint: "Zemindeki oturum." }),
  wing: object({
    side: enumOf(["front", "back", "side"], { default: "front", labels: { front: "Front", back: "Back", side: "Beside" }, hint: "Kanadın yönü: sokağa doğru, arkaya doğru ya da gövdenin yanında. Beside'da kanat önden geri çekilir; U planda Front gibi davranır." }),
    end: enumOf(["varied", "left", "right"], { default: "varied", labels: { varied: "Varied", left: "Left", right: "Right" }, hint: "L planda kanadın ucu; Varied her tohumda biri." }),
    width: vec2({ default: [3.6, 4.6], min: 2, max: 30, hint: "Kanadın cephe boyunca eni, metre." }),
    depth: vec2({ default: [2.4, 3.4], min: 0.5, max: 30, hint: "Kanadın gövdeden çıktığı uzunluk, metre; Beside'da önden geri çekilme." }),
    lower: num({ min: 0, max: 3, default: 0, step: 1, label: "Storeys Lower", hint: "Kanadın gövdeden kaç kat alçak olduğu. 0'da ortak çatı kurulur; alçak kanadın çatısı gövdenin duvarına dayanır." }),
    roof: enumOf(["main", "flat", "shed", "gable", "hip"], { default: "main", labels: { main: "Same as Body", flat: "Flat", shed: "Shed", gable: "Gable", hip: "Hip" }, hint: "Alçak kanadın çatısı." }),
  }, { hint: "L, T ve U planın kanadı." }),
  storeys: object({
    count: vec2({ default: [1, 2], min: 1, max: 4, step: 1, hint: "Kat sayısının aralığı." }),
    ground: metres(2, 8, 2.8, "Zemin katın yüksekliği", [2.4, 5]),
    upper: metres(2, 6, 2.8, "Üst katların yüksekliği", [2.4, 4]),
  }, { hint: "Katlar." }),
  foundation: object({
    floor: metres(0, 2.5, 0, "Zemin kat döşemesinin zeminden yüksekliği", [0, 1.6]),
    skirt: metres(0.1, 4, 1, "Temel eteğinin zeminin altına uzandığı derinlik; eğimli yerde altta boşluk kalmaz", [0.5, 2]),
    plinth: metres(0, 2.5, 0.4, "Kaide bandının yüksekliği", [0, 1.2]),
    windows: bool({ default: false, label: "Cellar Windows", hint: "Yükseltilmiş zemin katın altında bodrum pencereleri." }),
  }, { hint: "Kaide ve temel." }),
  walls: object({
    plinth: surface("", "Kaide"),
    base: surface("", "Kaide ile yükseltilmiş zemin kat arası"),
    ground: surface("", "Zemin kat"),
    upper: surface("", "Üst katlar"),
    recess: surface("", "Balkon girintisinin içi"),
    slab: surface("", "Balkon döşemesi, basamak ve harpuşta"),
  }, { hint: "Duvar yüzeyleri, stildeki bant adlarıyla." }),
  jetty: object({
    kind: enumOf(["none", "full", "oriel"], { default: "none", labels: { none: "None", full: "Full Floor", oriel: "Oriel" }, hint: "Üst kat çıkması. Full Floor bütün üst katları, Oriel yalnız birkaç aksı öne alır (cumba). Çıkma ayak izine sayılmaz." }),
    front: metres(0, 1.5, 0.5, "Öne çıkma; cumbada saçağın altında kalacak kadar", [0, 1]),
    sides: metres(0, 1.5, 0.5, "İki yana çıkma (Full Floor)", [0, 1]),
    struts: bool({ default: true, hint: "Çıkmayı taşıyan eğik ahşap payandalar." }),
  }, { hint: "Üst kat çıkması." }),
  facade: object({
    bay: metres(1, 10, 1.8, "Aks genişliği: pencerelerin aralığı", [1.4, 5]),
    corner: metres(0.1, 4, 0.5, "Köşede en az bırakılan dolu duvar; artan pay da köşelere gider", [0.2, 2]),
    stair: enumOf(["none", "windows", "strip"], { default: "none", labels: { none: "None", windows: "Half-Landing Windows", strip: "Glass Strip" }, hint: "Ana kapının üstündeki merdiven boşluğunun penceresi." }),
    rules: array(object({
      storeys: enumOf(["all", "ground", "upper", "top"], { default: "all", labels: { all: "All", ground: "Ground", upper: "Upper", top: "Top" }, hint: "Kuralın geçerli olduğu katlar." }),
      face: enumOf(["all", "front", "side", "back"], { default: "all", labels: { all: "All", front: "Front", side: "Side", back: "Back" }, hint: "Kuralın geçerli olduğu yüz." }),
      element: enumOf(["wall", "window", "balcony", "shop"], { default: "window", labels: { wall: "Wall", window: "Window", balcony: "Balcony", shop: "Shop Front" }, hint: "Aksa konan öğe. Shop Front yalnız zemin katta kurulur; yan yana akslar tek vitrinde birleşir (Shop grubu)." }),
      every: num({ min: 1, max: 12, default: 1, step: 1, hint: "Her n akstan biri." }),
      offset: num({ min: 0, max: 12, default: 0, step: 1, hint: "Sayımın başladığı aks." }),
      chance: share(1, "Kuralın tutma olasılığı; tutmazsa sonraki satıra bakılır."),
      symmetric: bool({ default: true, hint: "Akslar iki uçtan sayılır, iki yarı aynı olur." }),
    }, { label: "Rule" }), { hint: "Yukarıdan aşağı okunur, ilk uyan satır aksın öğesini belirler; hiçbiri uymazsa düz duvar. Ana kapı listede değil, Door grubundadır." }),
  }, { hint: "Cephe ızgarası." }),
  window: object({
    ...windowFields(1.2, 1.4, 0.9, 2),
    frame: surface("", "Çerçeve"),
    casing: metres(0, 0.3, 0, "Duvardan taşan dış pervazın genişliği; 0 pervazsız", [0, 0.15]),
    sillBand: surface("", "Denizlik"),
    curtains: share(0.88, "Bir pencerede perde görünme olasılığı; 0 bütün camlar boş."),
    shutters: share(0, "Binanın pencerelerinde kepenk bulunma olasılığı."),
    closed: share(0.1, "Kepenkli bir pencerenin kapalı olma olasılığı."),
    shutterBand: surface("", "Kepenk"),
  }, { hint: "Pencereler." }),
  groundWindow: object({
    enabled: bool({ default: false, hint: "Ön yüzde zemin katın pencereleri ayrı ölçüde." }),
    ...windowFields(1.8, 1.6, 0.6, 3),
  }, { label: "Ground Window", hint: "Ön yüzde zemin kat penceresi; çerçevesi Window ile aynı." }),
  door: object({
    position: enumOf(["varied", "centre", "left", "right", "none"], { default: "varied", labels: { varied: "Varied", centre: "Centre", left: "Left", right: "Right", none: "None" }, hint: "Ana kapının ön yüzdeki yeri; None yalnız vitrin kapılarını bırakır. Varied her tohumda solda, ortada ya da sağda." }),
    kind: enumOf(["boards", "glazed", "sliding"], { default: "glazed", labels: { boards: "Boards", glazed: "Glazed", sliding: "Sliding" }, hint: "Tahta kapı, camlı kapı ya da sürgülü geniş kapı." }),
    width: metres(0.7, 8, 1.1, "Açıklığın genişliği; 1,3'ten sonra iki kanat", [0.8, 5]),
    height: metres(1.8, 6, 2.2, "Açıklığın yüksekliği", [1.9, 4.5]),
    sill: metres(0, 2.5, 0.4, "Eşiğin zeminden yüksekliği; önüne basamak kurulur, zemin kat döşemesini aşmaz", [0, 0.8]),
    reveal: metres(0, 1, 0.2, "Kapının duvar yüzünden içeride durduğu derinlik", [0, 0.6]),
    frame: surface("", "Kasa"),
    leaves: array(text({ default: "", hint: "Kanat yüzeyi: stildeki bir bandın ya da düz rengin adı." }), { default: [], hint: "Kanat yüzeyleri; her bina birini alır." }),
    canopy: metres(0, 2, 0, "Kapı saçağının derinliği; 0 yok", [0, 1.4]),
    canopyBand: surface("", "Kapı saçağı"),
    second: metres(0, 4, 0, "Ön yüzün öteki ucunda ikinci kapının genişliği; 0 yok", [0, 1.4], "Second Door"),
  }, { hint: "Ana giriş. World Builder merdiveni, çit boşluğunu ve kaldırım rampasını kapının önüne kurar." }),
  shop: object({
    bays: num({ min: 1, max: 6, default: 2, step: 1, hint: "Bir dükkânın en çok kapladığı aks sayısı." }),
    height: metres(1.8, 5, 2.55, "Açıklığın yüksekliği", [2, 3.5]),
    bulkhead: metres(0, 1.5, 0.45, "Camın altındaki dolu panonun yüksekliği", [0, 1]),
    frame: surface("", "Doğrama"),
    panel: surface("", "Cam altı pano ve kapı tabanı"),
    closed: share(0.15, "Bir dükkânın kepenginin inik olma olasılığı."),
    shutterBand: surface("", "Kepenk"),
    sign: metres(0, 1.5, 0.5, "Boş tabela tahtasının yüksekliği; 0 yok", [0, 0.9]),
    signBand: surface("", "Tabela tahtası"),
    awning: metres(0, 2.5, 1.2, "Tentenin duvardan çıkması; 0 yok", [0, 1.6]),
    awnings: share(0.7, "Açık bir dükkânda tente bulunma olasılığı."),
    awningBands: array(text({ default: "", hint: "Tente şeridi: stildeki bir düz rengin adı." }), { default: [], hint: "Tente kumaşının sırayla dizilen şeritleri; tek satır düz renk, boş liste stilin ilk rengini verir." }),
  }, { hint: "Zemin kat dükkânının vitrini; yerini cephe kurallarındaki Shop Front belirler." }),
  rooms: object({
    front: array(text({ default: "", hint: "Stildeki bir oda türünün adı." }), { default: [], hint: "Ön yüzün odaları, merdivenden dışarıya doğru sırayla; merdiven yoksa soldan. Bütün katlarda aynı oda aynı hizadadır. Boş liste camların arkasını boş bırakır." }),
    other: array(text({ default: "", hint: "Stildeki bir oda türünün adı." }), { default: [], hint: "Yan ve arka yüzlerin odaları; boşsa ön yüzün listesi." }),
    shop: array(text({ default: "", hint: "Stildeki bir oda türünün adı." }), { default: [], hint: "Dükkân vitrinlerinin arkası; her vitrin birini alır." }),
    stair: text({ default: "", hint: "Merdiven penceresinin arkası: stildeki bir oda türünün adı; boşsa düz cam." }),
    bays: num({ min: 1, max: 4, default: 2, step: 1, hint: "Bir odanın en çok kapladığı aks sayısı." }),
  }, { hint: "Camların arkasındaki odalar; stilin Interior Trim materyali ve Interiors listesi gerekir." }),
  porch: object({
    kind: enumOf(["none", "door", "front", "side"], { default: "none", labels: { none: "None", door: "Over the Door", front: "Along the Front", side: "Beside" }, hint: "Direkli sundurma: kapının önünde, kapının bulunduğu duvar boyunca ya da binanın bir yanında. Yandaki sundurma planın eninden pay alır." }),
    depth: metres(0.8, 6, 1.4, "Duvardan direklere derinlik; ön yüzde parselin payı 1,5 m", [0.8, 3]),
    pitch: num({ min: 2, max: 40, default: 14, slider: [5, 25], hint: "Eğim, derece." }),
    spacing: metres(0.8, 8, 2.4, "Direklerin aralığı", [1.2, 4]),
    band: surface("", "Direk, kiriş ve mertek"),
    footing: surface("", "Direklerin oturduğu taş"),
  }, { hint: "Sundurma." }),
  balcony: object({
    width: metres(0.8, 8, 2.4, "Balkonun genişliği; akstan geniş olmaz", [1, 4]),
    depth: metres(0, 2.5, 1.1, "Duvardan çıkan döşemenin derinliği", [0, 1.6]),
    recess: metres(0, 2, 0, "Duvarın içine giren kısmın derinliği (gömme balkon)", [0, 1.2]),
    rail: enumOf(["bars", "panel", "varied"], { default: "bars", labels: { bars: "Iron Bars", panel: "Parapet", varied: "Varied" }, hint: "Demir çubuk ya da dolu parapet; Varied binaya göre seçer." }),
    railBand: surface("", "Dolu parapet"),
    enclosed: share(0, "Bir balkonun camekânla kapatılmış olma olasılığı."),
  }, { hint: "Balkonlar; yerlerini cephe kuralları belirler." }),
  timber: object({
    band: surface("", "Ahşap iskelet, payanda ve mertek"),
    posts: bool({ default: false, hint: "Köşe ve akslarda görünen dikmeler, katlarda kirişler." }),
    lacing: metres(0, 3, 0, "Taş zemin katta yatay hatılların aralığı; 0 yok", [0, 1.5]),
  }, { hint: "Görünen ahşap iskelet." }),
  roof: object({
    type: enumOf(["flat", "shed", "gable", "hip"], { default: "hip", labels: { flat: "Flat", shed: "Shed", gable: "Gable", hip: "Hip" }, hint: "Düz, tek eğim, beşik ya da kırma çatı." }),
    pitch: num({ min: 2, max: 60, default: 20, slider: [5, 45], hint: "Eğim, derece." }),
    eave: metres(0, 2, 0.7, "Saçağın duvardan taşması", [0, 1.4]),
    ridge: enumOf(["auto", "width", "depth"], { default: "auto", labels: { auto: "Longer Side", width: "Along Front", depth: "Across Front" }, hint: "Beşik çatıda mahyanın yönü." }),
    soffitBand: surface("", "Saçak altı"),
    fasciaBand: surface("", "Alın tahtası"),
    rafters: metres(0, 3, 0, "Görünen mertek uçlarının aralığı; 0 yok", [0, 1.2]),
    gutter: bool({ default: false, hint: "Yağmur oluğu ve iniş borusu." }),
    tileEnds: metres(0, 1, 0, "Saçak ucundaki yuvarlak kiremitlerin adımı; 0 yok. Stil kiremit sırası veriyorsa en yakın tam sıraya oturur. Bütçeden çok pay alır", [0, 0.5], "Tile Ends"),
    ridgeTiles: metres(0, 2, 0.45, "Mahya kiremidinin boyu; 0 yok", [0, 1], "Ridge Tiles"),
    parapet: metres(0, 2, 0.6, "Düz çatının parapeti", [0, 1.2]),
    chimneys: vec2({ default: [1, 1], min: 0, max: 4, step: 1, hint: "Baca sayısının aralığı." }),
    chimneyBand: surface("", "Baca"),
  }, { hint: "Çatı ve saçak." }),
  collision: enumOf(["box", "none"], { default: "box", labels: { box: "Box", none: "None" }, hint: "Kütle başına bir oturum kutusu; saçak, balkon ve çıkma katılmaz. World Builder parsele bu kutuyla yerleştirir." }),
};

export const BuildingRecipeAssetType = defineJsonAssetType(
  "forge.buildingRecipe",
  1,
  { suffix: ".buildingrecipe.json", fields: BuildingRecipeFields },
  { label: "Building Recipe", hint: "Prosedürel bina tarifi: ölçü, cephe kuralları, çatı ve prototip listesi; çıktısı yanındaki bina modelleri." },
);

/** Same shape as `StreetPropRecipe`. */
export const PropRecipeFields = {
  generatorVersion: num({ min: 1, default: 1, step: 1, hint: "Üreticinin çıktıyı değiştiren sürümü; üretim aracı yazar." }),
  style: assetRef({ assetType: "forge.buildingStyle", hint: "Donatının yüzeyleri ve materyalleri." }),
  kind: enumOf(["lamp", "bench", "settlementSign", "streetSign", "powerPole", "bollard", "litterBin", "cabinet", "arbour", "crates"], {
    default: "lamp", labels: { lamp: "Lamp", bench: "Bench", settlementSign: "Settlement Sign", streetSign: "Street Sign", powerPole: "Power Pole", bollard: "Bollard", litterBin: "Litter Bin", cabinet: "Cabinet", arbour: "Arbour", crates: "Crates" },
    hint: "Hangi sokak donatısı. Levhalar yazısızdır, elektrik direğinin teli yoktur.",
  }),
  height: metres(0.2, 14, 3.4, "Yükseklik", [0.4, 9]),
  width: metres(0.1, 6, 0.5, "Genişlik: bankta boy, tabelada levha, direkte travers, dubada çap, çardakta uzun kenar (derinlik onun dörtte üçü)", [0.1, 3]),
  surface: surface("", "Gövde"),
  accent: surface("", "İkinci yüzey: fenerin camı, bankın tahtası, tabelanın levhası, direğin traversi, dubanın bandı, çardağın çıtaları, kasaların ikincisi"),
  second: surface("", "Üçüncü yüzey: tabelanın direği, elektrik direğinin izolatörleri, panonun kaidesi"),
};

export const PropRecipeAssetType = defineJsonAssetType(
  "forge.propRecipe",
  1,
  { suffix: ".proprecipe.json", fields: PropRecipeFields },
  { label: "Street Prop Recipe", hint: "Prosedürel sokak donatısı tarifi: lamba, bank, tabela, direk, duba, çöp kutusu, pano; çıktısı yanındaki model." },
);

export type BuildingRecipeData = FieldValues<typeof BuildingRecipeFields>;
export type BuildingStyleData = FieldValues<typeof BuildingStyleFields>;
