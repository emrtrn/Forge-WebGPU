import { array, assetRef, bool, color, defineJsonAssetType, enumOf, num, object, text, vec2, type FieldValues } from "../../core/index.ts";

const WidgetFields = {
  name: text({ default: "Widget" }),
  preview: vec2({ default: [1280, 720], min: 1, max: 8192, hint: "HUD önizlemesinin çözünürlüğü." }),
  nodes: array(object({
    id: text({ hint: "Widget içindeki benzersiz düğüm adı." }),
    parent: text({ hint: "Üst Panel, Stack veya Button kimliği. Boşsa doğrudan HUD'a yerleşir." }),
    kind: enumOf(["Panel", "Stack", "Text", "Image", "Button", "ProgressBar"], { default: "Text" }),
    text: text({ hint: "Görünen metin. Bind doluysa oyunda kullanılmaz, yalnız editör önizlemesinde örnek metin olarak görünür." }),
    bind: text({ hint: "Metin, ilerleme değeri ya da Image'ın doku kimliği için ViewModel yolu." }),
    showWhen: text({ hint: "ViewModel yolu. Değeri boş, 0 ya da false iken düğüm gizlenir." }),
    enableWhen: text({ hint: "Button için ViewModel yolu. Değeri boş, 0 ya da false iken düğme basılmaz." }),
    repeat: text({ hint: "Sayı tutan ViewModel yolu; düğüm o kadar çoğaltılır. İçindeki yollarda ve mesajlarda # sıra numarası olur (cards.#.name). Bir üst düğümü olmalı." }),
    localeKey: text({ hint: "Metin için yerelleştirme anahtarı." }),
    message: text({ hint: "Düğme tıklandığında yayınlanan mesaj." }),
    anchor: enumOf(["topLeft", "topCenter", "topRight", "bottomLeft", "bottomCenter", "bottomRight", "center", "stretch"], {
      default: "topLeft", hint: "Widget alanındaki yeri. Stretch alanı kaplar; Offset kenar boşluğu olur.",
    }),
    offset: vec2({ default: [0, 0], hint: "HUD çapasından piksel ofseti." }),
    overlay: bool({ default: false, hint: "Diğerleriyle dizilmez; üst düğümün üstünde Anchor ve Offset ile durur (resmin köşesindeki sayı)." }),
    size: vec2({ default: [0, 0], min: 0, hint: "Piksel boyutu. Sıfır, içeriğe göre ölçülür." }),
    image: assetRef({ assetType: "forge.texture", hint: "Image'ın resmi; Panel, Stack ve Button'da arka plan. PNG, JPG ya da WebP. Image'da Bind doluysa yalnız önizlemede örnek resimdir." }),
    fit: enumOf(["contain", "cover"], { default: "contain", hint: "Contain resmin tamamını gösterir, Cover alanı doldurup taşanı keser." }),
    slice: num({ default: 0, min: 0, max: 4096, step: 1, hint: "Çerçeve görselinin esnemeyen kenarı, resmin pikseliyle. 0 ise resim çerçeve değildir." }),
    edge: num({ default: 12, min: 0, max: 200, step: 1, hint: "Çerçeve kenarının ekrandaki kalınlığı, piksel. Slice 0 ise kullanılmaz." }),
    background: color({ default: null }),
    foreground: color({ default: null }),
    opacity: num({ default: 1, min: 0, max: 1, step: 0.05, hint: "Düğümün ve altındakilerin opaklığı." }),
    backgroundToken: text({ hint: "Arka plan için tema anahtarı, örneğin color.surface." }),
    foregroundToken: text({ hint: "Metin rengi için tema anahtarı, örneğin color.text." }),
    fontSize: num({ default: 16, min: 8, max: 160 }),
    bold: bool({ default: false }),
    gap: num({ default: 8, min: 0, max: 160 }),
    direction: enumOf(["column", "row"], { default: "column" }),
    align: enumOf(["stretch", "start", "center", "end"], { default: "stretch", hint: "Altındakilerin dizilme yönüne dik yeri." }),
    justify: enumOf(["start", "center", "end", "between"], { default: "start", hint: "Altındakilerin dizilme yönündeki yeri." }),
    grow: num({ default: 0, min: 0, max: 10, step: 1, hint: "Üst düğümde boş kalan yerden aldığı pay." }),
    radius: num({ default: 0, min: 0, max: 200, step: 1, hint: "Köşe yuvarlaklığı, piksel." }),
    padding: num({ default: 0, min: 0, max: 160 }),
    max: num({ default: 100, min: 1 }),
  })),
} as const;

export const UiWidget = defineJsonAssetType("forge.uiWidget", 1, { suffix: ".ui.json", fields: WidgetFields }, {
  label: "UI Widget", hint: "HUD ve menüler için düğümler, bağlamalar ve çapa yerleşimi.",
});

export type WidgetData = FieldValues<typeof WidgetFields>;
