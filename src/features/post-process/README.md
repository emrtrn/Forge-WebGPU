# Post Process

Level'ın görüntü işleme ayarları. Tek tekil.

- `schema.ts`: `forge.postProcess@1`: pozlama, ton eşleyici (`aces | neutral |
  none`), kenar yumuşatma (`none | traa | smaa`), yansıma (`off | ssr`), bloom,
  renk düzeltme (doygunluk, karşıtlık, sıcaklık, ton), vignette, alan derinliği,
  ortam kapatması, renk sapması, film greni. Forge'un varsayılan ve aralıkları;
  TRAA ve SSR WebGPU'nun. Tekil, uzamsal değil.
- `feature.ts`: bileşeni kurar. Render bağlaması yok: pipeline bileşeni adıyla
  okur (`src/render/pipeline`), kalite profiliyle kapatır
  (`applyQualityToPostProcess`, `engine/perf/qualityProfiles.ts`; profil izin
  verir, açmaz) ve profil ya da Post Process değişince pipeline'ı yeniden kurar.
- `editor.ts`: editördeki görünüşü (`defineFeatureEditor`): Forge'un Outliner ikonu ve tür grubu.
- **SSGI** için Cinematic ve Perspective seçilir, Ambient Occlusion → Enabled açılır.
  Desteklenen WebGPU cihazlarında SSGI, GTAO'nun yerini alır. Show → Stats → Rendering
  panelindeki `pipeline` satırı etkin geçişi gösterir. TRAA gürültüyü azaltır.
  - **GI Intensity** (10) dolaylı ışığı ayarlar. Sıfırda renk aktarımı durur.
    Ambient Occlusion → Intensity köşe ve temas kararmasını yönetmeye devam eder.
  - **Radius** sıfırken mevcut sahnenin Ambient Occlusion → Radius değerini kullanır.
    Pozitif değer SSGI'nin ekran üzerindeki örnekleme yarıçapını bağımsız ayarlar.
    SSGI aynı örneklerden hem kapatmayı hem dolaylı ışığı hesaplar.
  - **Thickness** (1 m) örneklenen yüzeylerin varsayılan kalınlığıdır.
  - **Slice Count** (2) ve **Step Count** (8) piksel başına en çok 2 × 2 × 8 = 32
    örnek verir. Değerler en yakın tam sayıya yuvarlanır. Artırmak GPU maliyetini yükseltir.
- Pozlama: Post Process varken çıktı onun ton eşleyicisi ve pozlamasıyla
  (× 0,2, Forge'un ölçeği) sunulur; Sky Atmosphere'in pozlaması gökyüzü
  kubbesini sahneye göre ölçekler (kullanıcı kararı 2026-11-13). Post
  Process'siz level Forge'daki gibi: gökyüzü varken ACES, yokken ton eşlemesiz.
