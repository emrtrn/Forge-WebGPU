# Forge WebGPU — Yeniden İnşa Planı

**Güncelleme** v3.87 · 2026-12-29 — Üretilen dünyada nehir haritayı bir kenardan karşı kenara geçer, göle ya da denize dökülmez; ayrıntı §11'de.

**Önceki güncelleme** v3.86 · 2026-12-29 — World Builder'dan Coast arazi seçeneği kaldırıldı (kullanıcı kararı); Island aynı tohumla aynı dünyayı üretir, kayıtlı Coast level'ları açılmaya devam eder.

**Önceki güncelleme** v3.85 · 2026-12-28 — [Yüzey.7b](#yuzey-7b) planlandı: yol kenarı ve şevde ince geometri ile boya. Uygulama yok.

**Önceki güncelleme** v3.84 · 2026-12-28 — [Bitki planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#pg15) PG15 kaydedildi: dal üstü kar, savrulan kar, düşen yaprak ve daldan düşen kar sonra denenecek. Uygulama yok.

**Önceki güncelleme** v3.83 · 2026-12-28 — [Nehir planı](ForgeWebGPU_Procedural_River_Ecosystem.md) PRE-13d / PRE-13e ölçümleri sürüyor: görünmeyen suyun yansıması ve boş nehir hücreleri kaldırıldı, nehir ölçümleri 10 dakikayla sınırlandı; kutular açık.

**Önceki güncelleme** v3.82 · 2026-12-28 — [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB3b eklendi: PB3'ten sonra bir duvarda katmanlı yıpranma denemesi. Uygulama yok; sırada PB3.

**Önceki güncelleme** v3.80 · 2026-12-27 — [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB2 (bina üreticisi ve `anatolian-town` paketi) uygulandı; PB1 ve PB2'nin görsel kabulü açık.

**Önceki güncelleme** v3.79 · 2026-12-27 — [Nehir ekosistemi](ForgeWebGPU_Procedural_River_Ecosystem.md) PRE-15 (mevsim) görsel kabulle kapandı, 29/32 kutu. Kalan: PRE-13d / 13e ölçümleri ve kapanış.

**Önceki güncelleme** v3.78 · 2026-12-27 — [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB0b kabul edildi, PB1 (duvar ve basamak) uygulandı; PB1'in görsel kabulü açık.

**Önceki güncelleme** v3.77 · 2026-12-27 — [Yüzey.4d](#yuzey-4d) dik arazide yandan izdüşüm görsel kabulle kapandı.

**Önceki güncelleme** v3.76 · 2026-12-27 — [Yüzey.4d](#yuzey-4d) uygulandı (`9226820b`): dik arazide doku yandan da izdüşürülüyor, düşey uzama kalktı. Görsel kabul açık.

**Önceki güncelleme** v3.75 · 2026-12-27 — [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB0a (takas hattı) kapandı: World Builder bina rolüne küp yerine model bağlanabiliyor. Sırada PB0b.

**Önceki güncelleme** v3.74 · 2026-12-27 — [PRI.10](PRI_PROCEDURAL_ROADS_PLAN.md) görsel ve sürüş kabulüyle kapandı; yol planının bütün fazları kapalı.

**Önceki güncelleme** v3.73 · 2026-12-27 — [PRI.10](PRI_PROCEDURAL_ROADS_PLAN.md) yol yapıları uygulandı; görsel ve sürüş kabulü açık.

**Önceki güncelleme** v3.72 · 2026-12-27 — [PRI](PRI_PROCEDURAL_ROADS_PLAN.md) yol genişlikleri görsel kabulle kapandı; sırada PRI.10.

**Önceki güncelleme** v3.71 · 2026-12-27 — [PRI](PRI_PROCEDURAL_ROADS_PLAN.md) dağda 8 m ana yol, park cepleri kavşaktan önce bitiyor.

**Önceki güncelleme** v3.70 · 2026-12-27 — [PRI](PRI_PROCEDURAL_ROADS_PLAN.md) yol genişlikleri uygulandı. Görsel kabul açık.

**Önceki güncelleme** v3.69 · 2026-12-27 — [PSL.8](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) yerleşim yol ağı görsel kabulle kapandı.

**Önceki güncelleme** v3.68 · 2026-12-26 — [PSL.5–7](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) uygulandı. Görsel kabul açık.

**Önceki güncelleme** v3.67 · 2026-12-26 — [Yüzey.7](#yuzey-7) kapandı (kullanıcı). Kare p95 hedefi, araçla donma ve üç küçük iş [açık performans işlerine](#yuzey-7-acik) taşındı.

**Önceki güncelleme** v3.66 · 2026-12-26 — [Yüzey.7](#yuzey-7-taban) SSR yansıtmayan piksellerde çalışmıyor (`ace3de67`), GPU her dünyada bütçenin altında. Kare p95 hedefi nehir dünyalarında tutmadı, Yüzey.7 açık.

**Önceki güncelleme** v3.65 · 2026-12-25 — [Arazi düzenlemesi ince ayrıntıyı korur](#yuzey-8-duzenleme) (`f5dd0fec`): fırça, 0,5 m'lik nehir yatağını ve yol yüzeyini yalnız dokunduğu yerde bırakır. Kullanıcı görsel olarak kabul etti.

**Önceki güncelleme** v3.64 · 2026-12-25 — [Nehir ekosistemi](ForgeWebGPU_Procedural_River_Ecosystem.md#fazlar) Faz D kapandı: editör ayarları (PRE-12b), kesim, fırça ve kilit (PRE-12c), teşhis sayımları ve G0 rotası (PRE-03b / 13c). Sırada Faz E, PRE-07a. Post Process'e SSGI ayarları, editöre Cinematic kalitesi eklendi (`39446ba2`), 9.2'nin ölçümü açık.

**Önceki güncelleme** v3.63 · 2026-12-24 — [Faz 9](#faz9) için ileri aydınlatma deneyleri, ölçüm düzeni ve kabul koşulları planlandı. İlk iş [9.0](#faz9-0) referans ölçümü. Uygulama başlamadı.

**Önceki güncelleme** v3.62 · 2026-12-23 — [Yüzey.7](#yuzey-7-taban) taban yükünün nedeni ölçüldü: `submit` süresinin büyük bölümü CPU işi değil, dolu GPU'yu beklemek. Kare tek `submit` oldu, arazi katmanları yalnız ağırlıkları varken okunuyor (sahne geçişi sabit pozlarda 0,2–1,9 ms kısaldı). Bütçenin son ölçümü yapılmadı, Yüzey.7 açık.

**Önceki güncelleme** v3.61 · 2026-12-23 — [Yüzey.7](#yuzey-7-takilma) sonuçlarına işleyicinin gerçek başlangıç aralığı eklendi. v3.60'taki 33–35 ms'lik kare p95'lerinin çoğu rAF zaman damgasından geliyor, yenileme aralığıyla açıklanması yanlıştı (ölçümde vsync kapalı). Bütçe iki ölçüyle de tutmuyor. [Taban CPU yükü](#yuzey-7-taban) düzeltildi, Yüzey.7 açık (kullanıcı).

**Önceki güncelleme** v3.60 · 2026-12-23 — [Yüzey.7](#yuzey-7-takilma) nehir ekosisteminin kare takılmaları giderildi: büyük yüklemeler, yağış siperinin senkron derlemeleri ve sınır küreleri. Kare p99'u yürüyüşte 53–73 → 35–46 ms, havadan 58–109 → 36–39 ms, ekosistemsiz dünyaya yakın. 16,6 ms bütçesi tutmuyor, sıradaki iş [taban CPU yükü](#yuzey-7-taban). Yüzey.7 açık.

**Önceki güncelleme** v3.59 · 2026-12-22 — [Yüzey.8](#yuzey-8) kapandı (kullanıcı). 8.5'in görseli ve ekosistemin havadan küçük GPU aşımı kabul edildi. Suyun rengine sonra bakılacak, kare aralığı sıçramaları [Yüzey.7](#yuzey-7)'de.

**Önceki güncelleme** v3.58 · 2026-12-22 — [Yüzey.8](#yuzey-8) 8.4'ün görseli şimdilik kabul edildi (kullanıcı). 8.5'in ölçümleri bitti: şelale yanı kaya (`17fc1c14`), gece, köprü altı, hareketli kamera ve yürüyüş temiz. Ekosistemin GPU payı yürüyüşte sınırın altında, havadan Forest Creek ve Temperate River'da yaklaşık 0,05–0,08 ms üstünde, kare aralığı sıçramaları açık. 8.5'in görsel kabulü kullanıcıda.

**Önceki güncelleme** v3.57 · 2026-12-22 — [Yüzey.8](#yuzey-8) 8.4e ve 8.4f uygulandı (`7c08213d`, `75c2b17b`). Çim havadan yamalı ve kümeli okunuyor, bank kenarı kesik, nehirde kıyı, engel ve sığ geçiş köpüğü var. 8.4'ün görsel kabulü kullanıcıda, ardından 8.5.

**Önceki güncelleme** v3.56 · 2026-12-22 — [Yüzey.8](#yuzey-8) 8.4d uygulandı (`ec223829`). Yeni nehirlerin kıyısında alçak çalı ve ot, banklarında iri çakıl kümeleri var. Üç profil de GPU sınırının altında. 8.4'ün görsel kabulü kullanıcıda, ardından 8.5.

**Önceki güncelleme** v3.55 · 2026-12-22 — [Yüzey.8](#yuzey-8) 8.4c uygulandı (`cd5e2835`). Yeni dünyalarda nehirler örtünün ekosistemini alıyor, çakıl banklarında kaya kümeleri ve seyrek ot var. Forest Creek GPU sınırının altına indi. 8.4'ün görsel kabulü kullanıcıda, ardından 8.5.

**Önceki güncelleme** v3.54 · 2026-12-22 — [Yüzey.8](#yuzey-8) 8.4a (`aea24925`) ve 8.4b (`c62d2857`) uygulandı. Yeni nehirlerde kuru çakıl bankı, adacık, oyulmuş kıyı ve bunlara göre boya var. Eski brief'ler aynı baytları veriyor. Sırada 8.4c habitat ve varsayılan ekosistem.

**Önceki güncelleme** v3.53 · 2026-12-21 — [Yüzey.8](#yuzey-8) 8.3'ün görsel kabulü verildi (kullanıcı). Nehir işinin görsel hedefi RDR 2 vadisi olarak belirlendi (Y8-K9), 8.4'e kuru çakıl bankı, kanal içi adacık ve oyulmuş kıyı eklendi. Sırada 8.4a.

**Önceki güncelleme** v3.52 · 2026-12-21 — [Yüzey.8](#yuzey-8) 8.3 uygulandı (`3a4771cf`, `b9ca505d`). Nehir gölün su sütununu ve dalgacıklarını kendi akıntısıyla kullanıyor, planar yansıma nehirden kaldırıldı. Görsel kabul kullanıcıda. Sırada 8.4 yatak örtüsü ve habitat.

**Önceki güncelleme** v3.51 · 2026-12-21 — [Yüzey.8](#yuzey-8) 8.2 uygulandı (`2d22c98d`, `42586782`, `e2b3bdb6`). Kayıtlı 0,5 m yatak ayrıntısını çizim, fizik, su, bitki ve su birikintisi birlikte okuyor. Akış hızı yerel kesitten geliyor. Sırada 8.3 su görünümü.

**Önceki güncelleme** v3.50 · 2026-12-21 — [Yüzey.8](#yuzey-8) 8.1 kesitler ve makro yatak uygulandı (`803abf0e`). Yeni dünyalarda nehirler yerel genişlik, derinlik ve asimetrik kesitle oyuluyor. 8.2 uygulamada.

**Önceki güncelleme** v3.49 · 2026-12-21 — [Yüzey.8](#yuzey-8) beş dilim oldu. PRE-09c su görünümü, PRE-06c / 11e boyuna geçiş, PRE-12b'nin üretim kısmı ve Forest GPU ölçümü nehir yataklarıyla birlikte ele alınacak. 8.1 uygulamada.

**Önceki güncelleme** v3.48 · 2026-12-21 — [Yüzey.8](#yuzey-8) nehir yatakları dilimlere ayrıldı, kararlar ve başlangıç aralıkları yazıldı. Yüzey.7 performans kabulü açık.

**Önceki güncelleme** v3.47 · 2026-12-21 — [Yüzey.7](#yuzey-7) 4 km bölgesel rotada asenkron shader grafiği kurulumları 408'den 216'ya indi. Altı temiz koşu ortalamada bütçede. 1 km bölgesel, 4 km eski ve 4 km bölgesel kare p95'i 29,70 / 28,60 / 29,10 ms ile açık. Üçünde de p99 yükseldi.

**Önceki güncelleme** v3.46 · 2026-12-21 — [Yüzey.7](#yuzey-7) rAF ile CPU işleyicisi eşleştirildi. 4 km'de kareler arasındaki uzun boşlukların çoğu three shader derlemesinde. Görünürlük, compute ve bölgesel geometri shader maliyeti azaltıldı. Valley 1 / 4 km bölgesel ortalama 14,27 / 14,07 ms, p95 her ikisinde 31,00 ms ile açık.

**Önceki güncelleme** v3.45 · 2026-12-21 — [Yüzey.7](#yuzey-7) 1 km sürüşte en yavaş CPU karelerinin boya maliyeti %70 azaldı. 4 km uçuşta ilk tampon aktarımının tekrarı önlendi ve göl yansıması önceden hazırlandı. TGE kontrolleri bütçede. İki bölgesel rotanın kare p95'i 30,50 ms ile açık.

**Önceki güncelleme** v3.44 · 2026-12-21 — [Yüzey.7](#yuzey-7) High ayrıntısı korunarak bölgesel yolun GPU çizimi, arazi güncellemesi ve doku aktarımı azaltıldı. TGE kontrolleri bütçede. Yollu Valley 1 ve 4 km'de kare bütçesi açık.

**Önceki güncelleme** v3.43 · 2026-12-21 — [Yüzey.7](#yuzey-7) 1 / 2 / 4 km yol maliyetleri, kalite profilleri ve WebGL2 geri dönüşü ölçüldü. TGE kontrol rotaları bütçede. Yollu 1 km Valley ve 4 km Valley'nin kare süresi aşımı açık.

**Önceki güncelleme** v3.42 · 2026-12-20 — [Yüzey.6](#arazi-yuzeyi) ortak yol yüzeyinin fizik, bitki, hava, iz, su birikintisi ve kayıt davranışı doğrulandı. Kullanıcı kontrollü yürüyüşü ve sürüşü kabul etti. Yüzey.7 maliyet ve kalite ölçümü bekliyor.

**Önceki güncelleme** v3.41 · 2026-12-20 — [Yüzey.5](#arazi-yuzeyi) yol kesitleri, patikalar ve araziyle birleşim görsel kabulü tamamlandı. Sırada Yüzey.6 ortak yüzeyin fizik, bitki, üretim ve editöre bağlanması var.

**Önceki güncelleme** v3.40 · 2026-12-20 — [Yüzey.4a](#arazi-yuzeyi) tamamlandı. Altı örtünün paylaştığı dört 1K materyal görsel onay aldı. Sıradaki uygulama Yüzey.5 yol kesitleri.

**Önceki güncelleme** v3.39 · 2026-12-19 — [Yüzey.3](#arazi-yuzeyi) bölgesel boya doğrulandı. Sırada Yüzey.4a ilk materyal seti var.

**Önceki güncelleme** v3.38 · 2026-12-19 — [Yüzey.2](#arazi-yuzeyi) bölgesel geometri doğrulandı. Sırada Yüzey.3 bölgesel boya var.

**Önceki güncelleme** v3.37 · 2026-12-19 — [Yüzey.1](#arazi-yuzeyi) bölge sorgusu ve kayıt denemeleri tamamlandı. Sırada Yüzey.2 bölgesel geometri var.

**Önceki güncelleme** v3.36 · 2026-12-19 — [Yüzey.0](#arazi-yuzeyi) referansları tamamlandı. Sırada Yüzey.1 bölge tanımı ve kalıcı veri denemeleri var.

**Önceki güncelleme** v3.33 · 2026-12-18 — [Bölgesel arazi detaylandırma planı](#arazi-yuzeyi) Yüzey.0–14 olarak genişletildi. İlk görsel teslimat orman patikası. Uygulama başlamadı.

**Önceki güncelleme** v3.32 · 2026-12-18 — [World Builder arazi yüzeyi](#arazi-yuzeyi) için geometri, boya ve materyal yenileme planı eklendi. Uygulama başlamadı.

**Önceki güncelleme** v3.13 · 2026-12-16 — [PSL.4](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) görsel kabulle kapandı. Sırada PSL.5 var.

**Önceki güncelleme** v3.12 · 2026-12-16 — [PSL.4](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) uygulandı, görsel kabul açık.

**Önceki güncelleme** v3.11 · 2026-12-15 — [PRI.2](PRI_PROCEDURAL_ROADS_PLAN.md) görsel kabulü tamamlandı. Yol planında sırada PRI.3 var.

**Önceki güncelleme** v3.10 · 2026-12-15 — [PSL.3](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) görsel ve araçla sürüş kabulü tamamlandı. Sırada PSL.4 var.

**Önceki güncelleme** v3.09 · 2026-12-14 — [PSL.1R](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) görsel kabulü tamamlandı. Yeni nüfus varsayılanları uygulandı.

**Önceki güncelleme** v3.06 · 2026-12-13 — [Doğal arazi ve sahil](#tge-sonrası-doğal-arazi-ve-sahil) yeni World Builder dünyalarının tamamına uygulandı.

**Önceki güncelleme** v3.00 · 2026-12-12 — Faz TGE kapandı. Bölüm, kullanıcının sürdüreceği iyileştirmeler için arşive taşınmadan planda kalıyor.

**Önceki güncelleme** v2.99 · 2026-12-12 — TGE.7 görsel kabulle kapandı (`506d4025`): mevcut yol sürer, önbellek araziye bağlanmaz, VT kurulmaz. Faz TGE'nin bütün kutuları işaretli.

**Önceki güncelleme** v2.98 · 2026-12-12 — TGE.7 ölçek deneyinin kodu ve ölçümü tamam (`506d4025`): mevcut yol sürer, önbellek araziye bağlanmaz, VT koşulu oluşmadı. Görsel kabul bekliyor.

**Önceki güncelleme** v2.97 · 2026-12-12 — TGE.6 görsel kabulle kapandı (`2bfb9107`): kayalık kıyı, jeoloji analizi ve Landscape Geology görünümü. Fazda TGE.7 (koşullu ölçek deneyi) kaldı.

**Önceki güncelleme** v2.96 · 2026-12-11 — TGE.5 görsel kabulle kapandı (`585d882b`, `4e02c5f1`). Sırada TGE.6: kayalık kıyı MVP ve editör teslimi.

**Önceki güncelleme** v2.95 · 2026-12-11 — TGE.4 görsel kabulle kapandı (`d7e36237`). Sırada TGE.5: dört yapısal kaya ailesi.

**Önceki güncelleme** v2.94 · 2026-12-10 — TGE.2 görsel kabulle kapandı. Sırada TGE.4: bölgesel erozyon ve jeolojik boya.

**Önceki güncelleme** v2.93 · 2026-12-10 — TGE.2'nin kodu tamam (`14e22213`, `59eb6c0d`, `cdd58c2b`): katman kenarı, yüzey önbelleği, kaya temas bandı ve çim kök tonu. Görsel kabul bekliyor.

**Önceki güncelleme** v2.92 · 2026-12-10 — TGE.3 görsel kabulle kapandı. Sırada TGE.2: kaya / toprak geçişi, temas bandı ve kök tonu.

**Önceki güncelleme** v2.91 · 2026-12-10 — TGE.3 kodu tamam (`fce74432`): katmanlı seki ve drenajı izleyen yarıntı. Görsel kabul bekliyor.

**Önceki güncelleme** v2.90 · 2026-12-10 — TGE.1 kapandı (`a6123a39`, `2a990e94`, `eda84b08`). Sırada TGE.3: çıplak arazide doğal seki ve yarıntı.

**Önceki güncelleme** v2.89 · 2026-12-09 — Aynı ailenin bitki türleri tek GPU grubunda birleşti (`dec31a10`): World Builder alçak pozunda gönderim 5,7 → 3,1 ms, nesne 221 → 106. Voxel (ALWR-1/2) ertelendi (kullanıcı kararı). [ALWR §0.1](FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md#01-alwr-0-kapanışı-temel-ölçüm-2026-12-09)

**Önceki güncelleme** v2.88 · 2026-12-09 — Boş görünümler cull göndermiyor (`9923dd32`): World Builder kuşbakışında gönderim 2,9–3,4 → 1,8 ms. Sırada aile birleştirme (kullanıcı kararı). [ALWR §0.1](FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md#01-alwr-0-kapanışı-temel-ölçüm-2026-12-09)

**Önceki güncelleme** v2.87 · 2026-12-09 — ALWR-0 kapandı: adımlı ölçümlerin her kareyi çizmemesi düzeltildi, temel yeniden alındı. 5c'nin "G6 sağlandı" kaydı (gönderim 1,01 ms) bu hatayla alınmıştı; doğrusu Derekavak P2'de 2,9–3,6 ms (sınır 3). [ALWR §0.1](FORGE_WEBGPU_ADAPTIVE_LARGE_WORLD_RENDERING_RESEARCH.md#01-alwr-0-kapanışı-temel-ölçüm-2026-12-09)

**Önceki güncelleme** v2.86 · 2026-12-08 — PG8.5f çiçek öbekleri ve tek türlü desenler, WebGPU ölçümü ve kullanıcı görsel kabulüyle kapandı.

**Önceki güncelleme** v2.85 · 2026-12-08 — P0 ilk kullanım LOD takılması kapandı: P0.1–P0.5 tamam (tek kaya, mevsim, ışınlanma, bellek ölçüldü; terrain dikişi ve WebGL2 ısınma kilitlenmesi düzeltildi; tam kapı + `smoke:render` + `smoke:editor:webgpu` geçti), kullanıcı görsel kabulü verildi. PG3b başlayabilir.

**Önceki güncelleme** v2.83 · 2026-12-05 — 8h hasar editörü uygulandı (`5564b5f`) ve kullanıcı görsel kabulüyle kapandı.

**Önceki güncelleme** v2.82 · 2026-12-05 — Faz W ve Faz 8 görsel kabulü verildi. W9 ve 8j kapandı, ayrıntılar arşive taşındı. 8h hasar editörü takip işine alındı.

**Önceki güncelleme** v2.81 · 2026-12-04 — 8i tamamlandı (`950a642`). Doruk K-180 farları, araç sözleşmesi ve Offroad hava senaryoları hazır. Sırada W9 ve 8j ortak WebGPU kabulü.

**Önceki güncelleme** v2.80 · 2026-12-04 — F8-P birikinti tekerlek dalgaları uygulandı (`a4b61fb`). Sırada 8i.

**Önceki güncelleme** v2.79 · 2026-12-04 — 8c kar izi ve işaretli zemin ofseti uygulandı (`0e5fb7c`). Araçla ayar ve gerçek WebGPU kabulü açık. Sırada F8-P.

**Önceki güncelleme** v2.78 · 2026-12-04 — W8 canlı yüzey fiziği uygulandı (`24f9983`). HV-13 odaklı testleri geçti. Sırada 8c.

**Önceki güncelleme** v2.77 · 2026-12-04 — Kullanıcı kararıyla `Ridgebound-WebGPU-Pilot` iptal edildi ve bekleyen işlerden çıkarıldı (K8). Ridgebound'un gerçek göçü Faz 10 kapsamında.

**Önceki güncelleme** v2.76 · 2026-12-04 — Faz 6 kapandı. `npm run gate` geçti (3.241 Vitest testi, 122 editör smoke ve 5 üretim smoke testi). Genel kullanıcı kabulü 2026-12-03, envanter kabulü 2026-12-04. Ayrıntı [Faz 6 arşivinde](../archive/PHASE_6.md).

**Önceki güncelleme** v2.75 · 2026-12-04 — Faz 8g uygulandı (`336519c`, `31b32e8`). Göçükler mesh'te, boya aşınması TSL'de. Enkaz instanced çiziliyor, kopan parça kendi mesh'leriyle. İlk göçük ve ilk kırılma pipeline derlemiyor. K-180 yüklemede tekerleklerinin altındaki terrain'i bekliyor, açılışta göçük yok. Görsel kabul kullanıcıda; sırada 8h.

**Önceki güncelleme** v2.74 · 2026-12-04 — Faz 6 envanteri kabul edildi. Genel kullanıcı kabulü 2026-12-03. Kalan teknik kapı ve arşiv. Birikintilerde tekerlek dalgası bağlantısı Faz 8'e ertelendi (F8-P).

**Önceki güncelleme** v2.73 · 2026-12-03 — Faz 8e ve 8f uygulandı. 8e: katmanın fizik materyali Details'te, Surface görünüm kipi, prosedürel çamur / kar lastik döngüleri. 8f: göçük ve kırılma runtime'ı, K-180 göçük verisi, Forge sidecar'ları JSON asset olarak, `samples/offroad`'da deneme nesneleri. Gerçek WebGPU'da göçük, kısmi / tam kırılma, kaydet / yükle ve lastik sesleri doğrulandı. Ses dengesi ve sürüş kabulü kullanıcıda; sırada 8g (çizim).

**Önceki güncelleme** v2.72 · 2026-12-03 — Faz 8e / 8f dökümü ve kararlar F8-K … F8-O (kullanıcı, öneriler gibi): hasar bileşenle bağlanır, kayıt bileşenin çalışma durumunda, kırılma yüklemede bake edilir ve enkaz 8g'de çizilir, çamur / kar lastik sesleri prosedürel sentezle. 8e ve 8f paralel yürür; Codex saf parçaları yazar.

**Önceki güncelleme** v2.71 · 2026-12-03 — Faz 8d: kalıcılık (`1787e1d`): Forge'un iz kodlayıcısı ve 1 m kaba katmanı taşındı; izler `forge.terrainTracks` kayıt durumunda, kayıt anı sağlayıcısıyla (SDK 0.1.34); kayıttan açılan Play pencereyi geri yükler; birikintiler çizilen izlerin üstünde dolar ve iz değişince en çok 10 Hz yeniden dolar. Sırada 8e (ya da paralel 8f).

**Önceki güncelleme** v2.69 · 2026-12-03 — Faz 8: Doruk K-180 v2 `vehicles` paketinde ve `samples/offroad` deneme sahnesi (`3c84fb4`, ertelenmiş 2 Forge A taşındı); 8a çalışma anı izleri (`03fe9f2`). Kullanıcının sürüş denemesi bekliyor; sırada 8b.

**Önceki güncelleme** v2.67 · 2026-12-03 — Faz 6 veri tabloları (S10b–d) ve oynanış spline'ı (INV-D27) tamamlandı. `src/engine/legacy/` ve `testing/` boşaldı, iki katman kuralı kalktı (`f9592d4`); taşınan Forge kontrollerinin ihtiyaç duyduğu eski kod `tests/reference/forge-webgl/`'e çıktı. Level yerçekimi ve Kill Z Play'e bağlandı. Faz 6 kapısında kalan: `PORT_LOG` envanter kabulü, kapı koşusu ve kullanıcı kabulü.

**Önceki güncelleme** v2.61 · 2026-12-03 — Faz 6 S10a tamamlandı. Oyun kodu kayıtlı JSON veri asset'lerini SDK'dan kimliğe veya türe göre okur. Sırada S10b tablo sütunları, arama, sıralama ve filtre.

**Önceki güncelleme** v2.60 · 2026-12-03 — Faz 6 S5 tamamlandı. Model editöründe klip olay işaretleri ve oyun kodunda `onAnimationEvent` aboneliği var.

**Önceki güncelleme** v2.59 · 2026-12-03 — Faz 6 S4 tamamlandı. Model editöründe kemik seçimi ve soket konumu önizlemesi, Skeletal Mesh'te animasyonu izleyen soket modelleri var.

**Önceki güncelleme** v2.58 · 2026-12-03 — Faz 6 S3 tamamlandı. Model editöründe klip listesi, oynatma ve zaman çubuğu, Details ve aktör sınıfı editöründe klip seçici var.

**Önceki güncelleme** v2.57 · 2026-12-02 — Kullanıcı onayları: Faz 7 görsel kabulü (Faz 7 kapandı, bölüm `docs/archive/PHASE_7.md`'ye taşındı; su yüzeyleri sonradan da iyileştirilebilir), Faz 6 S11 ve S1 gerçek WebGPU oynanış kabulü, PG8.4 ve PG8.5e görsel kabulü.

**Önceki güncelleme** v2.56 · 2026-12-01 — Kullanıcı Faz 7'nin göl görünümünü kabul etti (`a927691`); [göl kutusu](../archive/PHASE_7.md#göl-görünümü--forge-referansı-ve-çalışma-planı) kapandı. Faz 7 kapısının Island, Coast, WbPilotValley ve Derekavak kalemleri açık. Göllere prosedürel ekosistem: [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md) (PLE-00 / 01 ve World Builder göllerine sığ kıyı rafı commit'li).

**Önceki güncelleme** v2.55 · 2026-11-30 — Kullanıcı Faz 7'de göl, nehir ve okyanusun mevcut görünümünü yetersiz buldu. İlk çalışma [gölün Forge referansına göre iyileştirilmesi](../archive/PHASE_7.md#göl-görünümü--forge-referansı-ve-çalışma-planı).

**Önceki güncelleme** v2.54 · 2026-11-30 — PG8.5 çiçek öbekleri, geniş başak deseni ve Farmland ekinleri.

**Önceki güncelleme:** v2.53 · 2026-11-29 — S1 etkileşim uygulandı: odak karakterden (mesafe, ±60° koni, görüş hattı), `InteractionKey` ve davranış `interact` olayı, tuşta önce etkileşim sonra araç; Starter TPS pilotunda kapı. Kullanıcı kabulü açık.

**Önceki güncelleme:** v2.52 · 2026-11-29 — FPS Sandbox First Person moduna göçtü (oyun deposu `242a5e3`). S11'de yalnız kullanıcının gerçek WebGPU kabulü açık.

**Önceki güncelleme:** v2.51 · 2026-11-29 — S11 uygulandı: dört denetleyici bileşeni, `forge.gameMode` asset'i, starter paketinde hazır modlar; Starter pilotları, RTS örneği ve `create-project` motorun modunu kullanır. Kullanıcı kabulü ve FPS Sandbox göçü açık.

**Önceki güncelleme:** v2.50 · 2026-11-29 — S11 düzeltmesi: motor bakış açısını hazır verir; third-person, first-person ve araç denetleyicileri aynı turda, tepeden / RTS kamerası dördüncü; birim seçimi ve komutlar ertelendi.

**Önceki güncelleme:** v2.48 · 2026-11-29 — Faz 6 kapsam kararları S1–S10: etkileşim, animasyon görünümü / soket / olay ve veri tabloları Faz 6'da; katmanlı klip ve root motion ertelendi; oyun kuralları, ses araçları ve ragdoll editörü taşınmaz.

**Önceki güncelleme:** v2.47 · 2026-11-29 — Faz 6 yeniden açıldı: v2.46 kapanışı hatalıydı ve geri alındı. Kalan işler kod araması ile denetlenip Faz 6 bölümüne yazıldı.

**Önceki güncelleme:** v2.45 · 2026-11-29 — Kullanıcı Faz 6b görsel kabulünü onayladı. Kalan oynanış doğrulamaları açık.

**Önceki güncelleme:** v2.44 · 2026-11-29 — Faz 6e kapandı. K4/K11 kullanıcı kararı uygulandı. Üretimde masaüstü Chrome ve Edge WebGPU ile açılır. WebGL2 açıkça seçilen test kipidir.

**Önceki güncelleme:** v2.43 · 2026-11-29 — Faz 6e K4/K11 için RTS üretim tarayıcı denemeleri ve WebGPU ile WebGL2 maliyet karşılaştırması kaydedildi.

**Önceki güncelleme:** v2.42 · 2026-11-29 — Faz 6e'de Navigation Volume, animasyonlu Scout ve alt dizinden RTS üretim paketi doğrulandı.

**Önceki güncelleme:** v2.41 · 2026-11-29 — Faz 6d araç kapısı geçti. Starter Vehicle Pilot'ta araca binme, boyalı terrain üzerinde sürüş, tekerlekler, motor sesi ve güvenli iniş doğrulandı.

**Önceki güncelleme:** v2.40 · 2026-11-29 — Faz 6c sunum kapısı geçti. Starter TPS animasyonu, partikül önizlemesi, yağmur sesi ve HUD/checkpoint doğrulandı.

**Önceki güncelleme:** v2.39 · 2026-11-28 — Faz 6b karakter hareketi Forge çözücüsüne geçti. Hareket regresyonları, kayıtlı proje denetimi ve iki pilotun gerçek WebGPU oynanış denemesi geçti. Kullanıcı oynanış kabulü açık.

**Önceki güncelleme:** v2.38 · 2026-11-28 — Faz 6b karakter hareketi planı: Play'in kapsül fırlatması yerine Forge'un taşınmış çözücüsü.

**Önceki güncelleme:** v2.37 · 2026-11-28 — Faz 6b Game Mode seçimi ve animasyonlu TPS pilotu, SDK 0.1.22.

**Önceki güncelleme:** v2.36 · 2026-11-28 — Faz 6b için kamera uzayında view model desteği, SDK 0.1.21.

**Önceki güncelleme:** v2.35 · 2026-11-27 — Faz 6a runtime temeli tamamlandı. World hücre yaşam döngüsü, fizik veri sınırı ve debug zaman kontrolleri doğrulandı.

**Önceki güncelleme:** v2.34 · 2026-11-27 — Faz 6a çarpışma profilleri, fizik kontrolleri ve davranış zamanlaması.

**Önceki güncelleme:** v2.33 · 2026-11-27 — Faz 6 başladı. World fiziği, FPS Sandbox karakter pilotu, checkpoint, araç ve Recast ilk uygulamaları; kabul durumu Faz 6 bölümünde.

**Önceki güncelleme:** v2.32 · 2026-11-27 — Faz W W7 kapandı (kullanıcı görsel kabulü). Sırada W8: canlı yüzey fiziği.

**Önceki güncelleme:** v2.31 · 2026-11-27 — Faz W W7: yamalı terrain karı LOD geçişinden sonra yükselir. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.30 · 2026-11-27 — Faz W W5 kapandı: kullanıcı görsel kabulü. Sırada W7.

**Önceki güncelleme:** v2.29 · 2026-11-27 — Faz W W6 kapandı: kullanıcı görsel kabulü.

**Önceki güncelleme:** v2.28 · 2026-11-26 — Faz W W6 halkalar ve birikintide rüzgâr (`95e0ae5`): ortak halka düğümü (hücre karmalı, üç katman; sıklık anlık yağmurla, uzakta ve siper altında yok, simülasyon saati), materyal birikintisinde ve `forge.puddle` suyunda, ıslak yamada hafif; materyal birikintisinde `forge.puddle`'ın prosedürel rüzgâr tepeleri; WES `surface` ayarları; `forge.material` `puddleAccept` çizilir. Yalnız uniform. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.27 · 2026-11-26 — Faz W W5 sonrası (kullanıcı kararları; `4522d2d`, `d56944d`, `4c56ffa`, `38a80f2`, `8acbf1c`, `3581aad`): SSR her ışıklı materyali roughness ve Fresnel'iyle yansıtır, isabette ortam yansımasının yerine geçer (MRT `specular`), Post Process SSR ayarları, alfa kesimli yüzey SSR almaz; ıslaklık üç kademe (koyulaşma parlamaz, ıslak yama `wetGloss`, iç kısmı ayna birikinti `puddleCore`, yalnız düz zeminde `puddleMaxSlopeDeg`); `forge.puddle` `followWeather`. W6 yeniden kapsamlandı: çukur haritası Faz 7 sonrasına ertelendi; kalan halka düğümü ve birikintide rüzgâr dalgacığı.

**Önceki güncelleme:** v2.26 · 2026-11-26 — Faz W W5 inceltmesi (`f98844f`): yamalı kar, yamaların yayılma sınırı (`wetSpread`, `snowSpread`) ve boyu (`patchSize`); yalnız görünüm, uniform. W7'ye kar maskesi notu. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.25 · 2026-11-26 — Faz W W5 yağışla ıslanma, karlanma, kuruma (`ce38ed2`): WES `weatherDrivesSurface` yüzey modelini canlı yağışla sürer, yamalı kuruma, terrain katmanının `weather`'ı, önizlemede Simulate. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.23 · 2026-11-26 — Faz W W4 statik mesh örtüsü (`4989204`): ıslaklık ve kar yüzün normaline göre bütün statik yüzeylere (materyal, GLB materyali, şekil, yol, HLOD, ailesiz foliage) ve terrain'e aynı kuralla; `forge.material` `weather`, WES dikey / rüzgâr payı. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.22 · 2026-11-26 — Faz W W3 kapandı (kullanıcı görsel kabulü). Sırada W4: statik mesh örtüsü (yeni oturumda).

**Önceki güncelleme:** v2.21 · 2026-11-26 — Faz W W3 yağış siperi (`41247b8`): iki kademeli yukarıdan derinlik haritası (statik, şekil, yol, HLOD), GPU güdümlü culling'de `cover` görünümü; çatı altında yağış, terrain'de kar / ıslaklık yok. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.20 · 2026-11-26 — Faz W W2 ve W2b kapandı (kullanıcı görsel kabulü). Sırada W3: yağış siperi.

**Önceki güncelleme:** v2.19 · 2026-11-26 — Faz W W2b (kullanıcı, 2026-11-26): hava bulutları ve gökyüzünü sürer (`5c38a84`): WES `weatherSky` (ön ayar başına örtü, opaklık, renk, gölge, gök kapalılığı), ışıklı bulut gövdesi, kapalı gök ve Sky Light. W2 ve W2b kullanıcı görsel kabulü bekliyor.

**Önceki güncelleme:** v2.18 · 2026-11-26 — Faz W W2 zamanlı hava geçişi (`f642867`): ön ayarlar pay olarak karışır, havayı okuyan her yer karışımı görür, Sky Light hız sınırında, yarım geçiş kayıttan sürer; SDK 0.1.17 `transitionWeather`. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.17 · 2026-11-26 — Bitki planı PG5b adım 6 (`8710f0c`, v0.23): karışık orman (`stand`), genç ağaçlar, altı World Builder örtüsü; kullanıcı görsel kabulü. PG5b ve PG5 kapandı.

**Önceki güncelleme:** v2.16 · 2026-11-25 — Faz W W1 kapandı (kullanıcı görsel kabulü). Sırada W2: zamanlı hava geçişi (yeni oturumda).

**Önceki güncelleme:** v2.15 · 2026-11-25 — Faz W W0 kapandı (kullanıcı tasarım 9'un mekanizmasını onayladı); W1 yağış görseli (`49c76ce`): geç katman, yağmur / kar hacimleri, WES `precipitation` ayarları.

**Önceki güncelleme:** v2.14 · 2026-11-25 — Bitki planı PG5b adım 5 (`e1891dd`, v0.22): türler (Maple, Birch, Oak, Poplar, Pine, Hazel) tek üreticide, meshopt'lu çıktı, eski sürümler kalktı; kullanıcı görsel kabulü. Sırada adım 6 (World Builder örtüleri). Faz W ayrı oturumda sürer.

**Önceki güncelleme:** v2.13 · 2026-11-25 — Faz W W0: `forge.worldEnvironment@3`, SDK `WorldEnvironmentServiceKey` (0.1.16), yağış okuması, saf yüzey durumu modeli (Codex), `measure:weather` tabanı (`cb0a856`). Kalan: tasarım 9'un mekanizma onayı (kullanıcı). Sırada W1.

**Önceki güncelleme:** v2.12 · 2026-11-25 — Faz 5 kapandı (kullanıcı görsel kabulü); bölüm `docs/archive/PHASE_5.md`'de. Faz W başladı: W0.

**Önceki güncelleme:** v2.11 · 2026-11-25 — Faz W: HK8–HK10 kapandı (kullanıcı, öneriler gibi); açık HK yok. Yüzey fiziği mekanizması (tasarım 9) W0'da onaylanır.

**Önceki güncelleme:** v2.10 · 2026-11-25 — Faz W: HK1–HK7 kapandı (kullanıcı, öneriler gibi); terrain yüzey fiziği yağışla değişir (kullanıcı): yüzey fiziği sözleşmesi ve W8 eklendi, kapı W9. Açık: HK8–HK10.

**Önceki güncelleme:** v2.09 · 2026-11-25 — Faz W (hava) açıldı (kullanıcı; yalnız plan): yağış görseli, zamanlı hava geçişi, yağış siperi, statik mesh'te kar / ıslaklık, yağışla ıslanma / kuruma, su birikintisi + halkalar, terrain kar yüksekliği; adımlar W0–W8, HV-01–12.

**Önceki güncelleme:** v2.08 · 2026-11-25 — PG5b adım 1–4'ün kullanıcı görsel kabulü (bitki planı v0.21). Sırada adım 5 (türler) ve 6 (World Builder örtüleri).

**Önceki güncelleme:** v2.07 · 2026-11-25 — Bitki planı PG5b adım 1–4 (`4279194`, v0.20): taç üreticisi (sürüm 6), starter Broadleaf / Conifer yeni ağaçlarla, aynı GUID'ler; `measure:forest` G6'yı tutuyor.

**Önceki güncelleme:** v2.06 · 2026-11-25 — Bitki planı PG5b açıldı (v0.19, §9.8; kullanıcı kararı): ağaçların yaprak örtüsü referansın çok altında (LAI 0,08–0,57); üretici sürümü 6 starter Broadleaf / Conifer'in yerine geçer, LOD0 tavanı 40 k. PG5 görsel kabulü ve Faz 5 toplu kabulü PG5b'yi bekler.

**Önceki güncelleme:** v2.05 · 2026-11-25 — World Builder açık level'a kurar ve sahne ayarlarını korur; Outliner klasörleri (`5b8f6fa`). Kullanıcı kararı, adım 8'in "yeni level" kararının yerini alır. Adım 8 / 9 ve Faz 5 toplu kabulü kullanıcıda.

**Önceki güncelleme:** v2.04 · 2026-11-25 — 5d adım 10, kapının teknik kısmı geçti: tam kapı, editör seti WebGL ve gerçek WebGPU 99 / 99, render smoke'u, terrain / akış / foliage / orman ölçümleri. Bulunan ve düzeltilenler: HLOD'un KTX2 dokuyu okumaması (`eab26b4`), Vite'ın `.forge-cache`'i taraması (`ded16da`), akış ölçüm level'ının paketle büyümesi. Faz 5 toplu görsel + performans kabulü kullanıcıda; kutular ve arşiv kabulü bekliyor.

**Önceki güncelleme:** v2.03 · 2026-11-25 — 5d adım 9, bitki tarafı (bitki planı PG5 = E + F; `88913ec` `3ce003b` `e4982df` `62d153f` `6ef8a9b` `f838402`): tarif / aile / onay sayfası önizlemeleri, kaya tarifinin editörden üretimi, World Builder'da `generated` model kaynağı, örtüde tarif başvurusu, tekil bitki ve yerleşim ağacı. Kararlar kullanıcıda (öneriler gibi). Kullanıcı görsel kabulü bekleniyor (adım 8 ile birlikte).

**Önceki güncelleme:** v2.02 · 2026-11-25 — 5d adım 8 (`54161a3`): World Builder penceresi (Add Actor > Terrain > World Builder…): seçimler, worker önizlemesi, yeni level'a kurulum, eksik paketi tek düğmeyle ekleme; örtü ağaçları ve kayalar GUID'le starter paketinden, bitkiler `forge.landscapeFoliage` kuralı. Kararlar kullanıcıda (öneriler gibi). Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v2.01 · 2026-11-25 — 5d adım 6'nın ve yol modeli tekrarının görsel kabulü (kullanıcı, 2026-11-25). Sırada adım 8: World Builder penceresi (B13).

**Önceki güncelleme:** v2.00 · 2026-11-25 — 5d adım 6 (`c3f7f0e`): Foliage fırçası (Select, Lasso, Paint, Erase, Single, Fill, Remove; Select Invalid, Reattach, Reapply, Remove Selected), darbe başına tek undo, level parçası olarak kayıt; hücresiz level'da boyanmış foliage'ın oyunda çizilmemesi düzeltildi. Bükülen yol modeli segment boyunca kendi uzunluğunda tekrarlanır (`ec45418`). Kararlar kullanıcıda (öneriler gibi). Kullanıcı görsel kabulü 2026-11-25'te verildi.

**Önceki güncelleme:** v1.99 · 2026-11-25 — 5d adım 4'ün, terrain Details düzeninin, Paint düzeninin ve panel adlarının görsel kabulü (kullanıcı, 2026-11-25). Adım 2–5'in görsel kabulü tamam; sırada adım 6 (B09).

**Önceki güncelleme:** v1.98 · 2026-11-25 — 5d adım 5'in görsel kabulü (kullanıcı, 2026-11-25). Sırada adım 6: Foliage fırçası (B09).

**Önceki güncelleme:** v1.97 · 2026-11-25 — 5d adım 5 (`49d6c09`): Landscape Splines kipi (Draw / Edit Points, birleştir / kapat / dal, yumuşak eğri, segment etkileri, Apply Deform / Apply Paint), tanımdan CPU'da bükülen yol mesh'leri (editör ve oyun; saklanmaz, statik batch). Kararlar kullanıcıda (öneriler gibi); yol süslemeleri Faz 6'ya (D27). Kullanıcı görsel kabulü 2026-11-25'te verildi (v1.98).

**Önceki güncelleme:** v1.96 · 2026-11-20 — Paint kipi Forge'un Brush / Auto Paint sekmeleriyle, Auto Paint kuralları Landscape Mode içinde; terrain Details'i Name'siz başlar; panel adları Forge'unki (Scene Outliner / World Partition, Details / Foliage) (`2a6ef5e`, kullanıcı isteği).

**Önceki güncelleme:** v1.95 · 2026-11-20 — Terrain Details'i Forge'un Landscape düzeninde (`775da8b`, kullanıcı kararı): Name → Landscape Mode; Class, Transform, pivot / yerleşim yok; bileşen alanları en altta kapalı; araçlar düğme ızgarası, View fırçanın altında. SDK 0.1.14 (`details: "tool"`). Seçili terrain üstünde gizmo sürüklemesi düzeltildi.

**Önceki güncelleme:** v1.94 · 2026-11-20 — 5d adım 4 (`4651b3b`): Add Actor > Terrain > World Terrain… (asset hemen yazılır, aktör tek undo), Expand (tek tile → ızgara, tek undo; Save yeni tile'ları yazar, geri alınanları siler), aktörle taşıma (`worldTerrainMove`: origin + dünya çerçeveli spline'lar; su Faz 7), heightmap içe / dışa aktarma (16-bit PNG / RAW). Kararlar kullanıcıda (öneriler gibi). `worldTerrainMove`'un 1 A'sı taşındı, su kullanan 3 A Faz 7'ye. Kullanıcı görsel kabulü 2026-11-25'te verildi (v1.99).

**Önceki güncelleme:** v1.93 · 2026-11-19 — 5d adım 3'ün görsel kabulü (kullanıcı, 2026-11-19). Sırada adım 4: World Terrain oluşturma / genişletme, taşıma, heightmap içe / dışa aktarma.

**Önceki güncelleme:** v1.92 · 2026-11-19 — 5d adım 3 (`30fe244`): Landscape Paint kipi (Paint / Erase / Weights, vuruş boyunca biriken ağırlık), katman listesi (Add / Remove / materyal, Fill Layer; her biri tek undo), terrain aktöründe `forge.landscapeAutoPaint` + Apply Auto Paint, yalnız editörde derlenen lit / height / slope / layer görünümü. Kararlar kullanıcıda (2026-11-19, öneriler gibi). Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v1.91 · 2026-11-19 — 5d adım 2'nin görsel kabulü (kullanıcı, 2026-11-19). Sırada adım 3: katman boyama, Auto Paint, katman görünümü.

**Önceki güncelleme:** v1.90 · 2026-11-19 — 5d adım 2 (`3074f3a`): Landscape sculpt editörde (Details'te Landscape bölümü, Forge'un 8 aracı ve değiştirici tuşları, terrain'e oturan halka), darbe dikdörtgeni GPU'ya, düzenlenen tile akışta sabit, darbe başına undo, tile + global harita + tanım tek kayıt işleminde okunan revizyonlarla. Kullanıcı görsel kabulü bekleniyor.

**Önceki güncelleme:** v1.89 · 2026-11-19 — 5d dökümü ve kararları (kullanıcı, hepsi öneri olduğu gibi): araçlar yalnız editörde (fırça CLI'sı yok), sculpt CPU'da + bölge yüklemesi, darbe başına undo, Mesh Paint 5d'den çıktı, yol mesh'leri CPU'da bake, bitki tarafı (PG5) adım 9'da bitki akışıyla. Adım sırası 1–10; adım 2 başlamadı.

**Önceki güncelleme:** v1.88 · 2026-11-19 — Faz 6 dökümü ve kararları (kullanıcı, hepsi öneri olduğu gibi): alt fazlar 6a–6e, FPS Sandbox karakter pilotu, birinci şahıs genel parçalarla, Player Start kalıcı katmanda, UI widget editörü (K12) şemalı JSON + HUD yerleşimi, K4 / K11 6e'de. 6a başlamadı.

**Önceki güncelleme:** v1.87 · 2026-11-19 — R9c kapandı. Bina akışı kabulü ve atlas A/B deneyi sonuçları [katmanlı çizim planında](LAYERED_DRAW_BUDGET_PLAN.md). Atlas performans ölçütlerini karşılamadı.

**Önceki güncelleme:** v1.86 · 2026-11-19 — 5c kapandı: kullanıcı görsel kabulü (PG3 / PV-WES adayları); kabuk ve kaya dokuları da KTX2 (kullanıcı kararı, `a1a30c6`). Faz 5 bölümü 5d açık olduğu için arşive taşınmaz.

**Önceki güncelleme:** v1.85 · 2026-11-19 — 5c adım 10–11: PG3 kapandı (KTX2 atlaslar, kullanıcı kararı; §8 ölçüldü; PK7 ölçümle odun / yaprak ayrımı), `npm run measure:forest` ile üretilmiş ormanda G6, PV-WES-01–08, mevsim geçişinde pipeline +0, hücre döngüsünde sızıntı yok (bulunan statik batch sızıntısı düzeltildi). 5c teknik kapısı geçti; görsel kabul kullanıcıda, kutu açık.

**Önceki güncelleme:** v1.84 · 2026-11-19 — 5c F3 (`0ffdcf5`): uzak billboard'lar ve uzak ton. Kullanıcı kararı: bütün uzak billboard'lar PG3 impostor biçiminde (karar 6 güncellendi); içe aktarılan GLB türü çalışma anında CPU rasterleyiciyle worker'da bake edilir. Smoke'ta billboard bloklarının %99'u modellerin üstünde.

**Önceki güncelleme:** v1.83 · 2026-11-18 — 5c adım 9: PG2 (`fa11eb2` … `3a8dd57`): foliage rüzgârı, ortak bitki tepkisi + WES mevsim geçişi, dallanan üretici + `forge.treeRecipe`, tekil bitki ve aileli foliage aynı yoldan. Kullanıcı: PG2–PG3 5c içinde (sıra korunur).

**Önceki güncelleme:** v1.82 · 2026-11-18 — 5c adım 8: PG1 kaya çıktısı (`eea639f`): GLB yazımı, `forge generate`, taş doku tarifi, triplanar + `variation`, starter ön ayarları; A / C ölçüldü.

**Önceki güncelleme:** v1.79 · 2026-11-18 — Adım 8 başladı: PG0 şemaları (`c0937cd`; bitki planı v0.7). Kullanıcı kararları: PK6 ön ayarlar starter paketinde, üretici başına tarif türü, ağaç LOD'u başına tek GLB (odun / yaprak iki slot). 5c foliage'ında rüzgâr yok: PG2'de.

**Önceki güncelleme:** v1.78 · 2026-11-18 — F7 = R10 (`184f00f`, `48536fe`): `npm run measure:foliage`, level'ların kendi foliage'ıyla G6. Profil, Forge'un her karede yaptığı halka planını ana iş parçacığının üçte biri gösterdi; halka artık kamera 1 m oynayınca / bekleyen hücrede / 30 karede bir planlanır. Derekavak P2: gönderim 1,03 ms (p95 3,0), ana iş parçacığı 1,60 ms (p95 3,8): **G6 sağlandı**. Sırada PG2.

**Önceki güncelleme:** v1.77 · 2026-11-18 — F5 (`22c50c2`: Details'in yanında Foliage sekmesi, Foliage Type listesi / oluşturma / şemadan düzenleme) ve F6 (`50fc01a`, `44f4602`: terrain'in Landscape kuralları level düzenlemesi olarak, tek Undo; kural düzenlemesi artık terrain'i yeniden kurmuyor). Sırada F7 (R10).

**Önceki güncelleme:** v1.76 · 2026-11-18 — F2 (`51d4788`: halka hücreleri worker'da) ve F4 (`1b63507`: boyanmış hücreler kameranın çevresinde akar, `?debug` foliage satırları). Kullanıcı kararı: F3 (uzak billboard + ton) PG3'le birlikte, çünkü referans içerikte hiçbir tür kullanmıyor; sıra F4 → F5–F6 → F7 → PG2 → PG3 + F3.

**Önceki güncelleme:** v1.75 · 2026-11-18 — F0 (referans projesine Derekavak / Island / WbPilotValley foliage'la yeniden alındı, `--compare` eşit) ve F1 (`b53e4db`: Landscape foliage halkası, Derekavak P2'de Node referansıyla birebir 1.640 örnek / 177 görünür, iki arka uçta). Island P1 ve WbPilotValley P3 render referansları foliage'la değişti, görsel kabul kullanıcıda.

**Önceki güncelleme:** v1.74 · 2026-11-18 — R9c katmanlı çizim bütçesi planlandı, ayrı belgede ([LAYERED_DRAW_BUDGET_PLAN.md](LAYERED_DRAW_BUDGET_PLAN.md); kullanıcı kararı, "tek ana plan" kuralının istisnası): şehir sahnesi + ölçüm, boyuta göre gölge cull distance, bölge düzeltmeleri (R9b Z6 kabulü geçmedi), bina akışı, küçük nesnede örnek başına cull, ölçüme göre WP menzilleri / atlas. Açık sorular S1–S18 kullanıcıda. Kod yok.

**Önceki güncelleme:** v1.73 · 2026-11-18 — Kullanıcı kararları (foliage sırası): 5c adım 6 → 7 → Foliage paneli (tür listesi / düzenleme + kural düzenleme, 5d'den öne; boya / silme fırçası 5d'de kalır) → R10 → PG2–PG3 → adım 11. Referans projesine Derekavak, Island ve WbPilotValley foliage'la yeniden alınır (F0). Alt adımlar F0–F7 adım 11'in altında. Kod yok.

**Önceki güncelleme:** v1.72 · 2026-11-18 — Kullanıcı kararı: GPU yolunda bölge, batch bölmesi yerine örnek başına bölge maskesiyle (Z3b `acb8e7f`); ağır iç mekânda GPU %50–60 düşer, gönderim artmaz. Z7 belgeleri yazıldı; Z6 kullanıcı görsel kabulü bekliyor.

**Önceki güncelleme:** v1.71 · 2026-11-18 — R9b S1 ve Z0–Z5 uygulandı (`ed3ad1b` … `07d863b`), Z6 ölçümü (`4d1df67`): bölgeler iç mekânda GPU'yu ~%25 düşürüyor ama batch'in bölgeye göre bölünmesi GPU güdümlü ağır eşyada gönderimi büyütüyor (bölge dışından 0,56 → 13,6 ms). GPU yolunda bölge görünürlüğünün nasıl uygulanacağı kullanıcıya soruldu; Z6 kabulü ve Z7 bekliyor.

**Önceki güncelleme:** v1.70 · 2026-11-18 — R9b açık soruları kapandı (kullanıcı, önerilerle): gizli bölge gölge düşürmez (bölge başına seçenek), ilk aşama yalnız görünürlük, statiklerin varsayılan yolu `auto` (eşik ölçümle; adım S1). Uygulama yeni oturumda.

**Önceki güncelleme:** v1.69 · 2026-11-18 — Kullanıcı kararı: occlusion culling iptal (kod Z0'da kaldırılır), PVS yok. Yerine R9b bölge sistemi: otomatik kurulur, editörde Blocking Volume gibi sürükle-bırak ve gizmo ile elle düzeltilir; çalışma anında portal üzerinden görünür bölgeler. Plan Z0–Z7; kod yok.

**Önceki güncelleme:** v1.68 · 2026-11-18 — R9a O5 ağır mesh testi: 768 × 36,5 bin üçgenlik eşyada instanced GPU 19–20,5 ms, GPU yolu + otomatik LOD 1,75–2,1 ms, + occlusion 1,73–1,85 ms (LOD'a göre fark gürültü içinde). R9.0'ın "statikler instanced" kararı ağır içerik için yeniden açılmalı; bölge / PVS değerlendirmesi kullanıcıda.

**Önceki güncelleme:** v1.67 · 2026-11-18 — R9a O1–O4 uygulandı (level ayarı, otomatik engelleyiciler, GPU Hi-Z, ana görünüm örnek ayıklaması): doğru (GPU piramidi = CPU, yanlış gizleme yok), iç mekânda örneklerin %50–90'ı gizleniyor; sentetik sahnede GPU süresi değişmedi. Varsayılan kapalı; sonraki adım kullanıcı kararında.

**Önceki güncelleme:** v1.66 · 2026-11-18 — R9a üretim kararı (kullanıcı): örnek başına GPU occlusion (engelleyici ön geçişi + GPU Hi-Z + GPU yolunda örnek ayıklama), level ayarıyla; hücre + query yolu bırakıldı (instancing'de draw artırıyor). Adımlar O1–O5.

**Önceki güncelleme:** v1.65 · 2026-11-17 — R9a iç mekân çalışması: FPS benzeri sentetik iç mekânda görüş alanındaki nesnelerin %63–69'u, üçgenlerin %88–94'ü örtülü; bugünkü model başına batch'lerle draw kazancı 0, 16 m hücreli batch'lerle %45–64. Açık dünya önerisi geri çekildi; üretim tasarımı kullanıcı kararı bekliyor.

**Önceki güncelleme:** v1.64 · 2026-11-17 — R9a occlusion çalışması (üst sınır): Derekavak'ta GPU foliage üçgeninin en çok %0–21'i örtülü.

**Önceki güncelleme:** v1.63 · 2026-11-17 — R9a adım 1 uygulandı: ikincil kamera görünümleri (yansıma kendi aynalanmış culling listesi, kendi katmanı, sayaca girer); iki arka uçta CPU referansıyla eşit. Sırada R9a occlusion tasarımı.

**Önceki güncelleme:** v1.62 · 2026-11-17 — R9 kapandı (kullanıcı kararı): statikler instanced, GPU yolu foliage'da; ikincil kamera görünümleri R9a'nın ilk adımı.

**Önceki güncelleme:** v1.61 · 2026-11-17 — R9.0–R9.4 uygulandı. Ölçümde GPU yolu hiçbir level'da kazandırmadı; statikler varsayılan olarak instanced kalır.

**Önceki güncelleme:** v1.60 · 2026-11-17 — R8 kapandı (kullanıcı görsel kabulü). R9 bulguları, kararları ve uygulama sırası R9.0–R9.5; R9.2'nin saf çekirdeği Codex'te. Kod yok.

**Önceki güncelleme:** v1.59 · 2026-11-17 — R8 uygulandı (R8.0–R8.6 ölçümü): Derekavak P2 sahne draw 398 → 68, gönderim 0,711 → 0,455 ms; StreamingBench HLOD 3,37 M → 1,64 M üçgen; landmark katmanı far değiştirmeden.

**Önceki güncelleme:** v1.58 · 2026-11-17 — R8.0–R8.3 uygulandı.

**Önceki güncelleme:** v1.57 · 2026-11-17 — R8 kararları ve uygulama planı (R8.0–R8.6): bundle kapalı, proxy'ler GPU yoluna girmez, slot düzeyinde kayıpsız materyal birleştirme, 4 × 4 ikinci HLOD katmanı, landmark katmanı ve far genişlemesi. Kod yok.

**Önceki güncelleme:** v1.56 · 2026-11-17 — R7 seçilebilir otomatik LOD altyapısı uygulandı ve iki arka uçta doğrulandı. Meshlet'e özel üretim kodu kaldırıldı; R6 araştırması korundu. v1.55'in R9a occlusion kararı değişmedi; R8 / R9 / R9a / R10 açık.

**Önceki güncelleme:** v1.45 · 2026-11-17 — Faz 5c adım 5: WebGL2 test arka ucunda GPU güdümlü batch'in CPU ikizi (kullanıcı kararı, `2544bdb`); çizim sayacı iki geçişli saydam materyalleri sayar. Mimari v1.45.

**Sürüm:** v1.34 · 2026-11-16 (v1.33’ten fark: World Settings genel gölge anahtarı ve tek Undo ile toplu nesne gölgeleri; Island sahne verisi korunur; mimari v1.37). v1.33 · 2026-11-16: Derekavak canlı kabulü; Island'da kamerayı izleyen koyu dörtgenin düzeltilmesi — ters derinlikte takip gölgesinin alt Z sınırı, kaynak geçişi ve GPU regresyonu; mimari v1.36. v1.32 · 2026-11-16: Faz 5a adım 8 teknik kapısı, A 957 / 1.021 ve görsel kabul adayları (mimari v1.35).

**Önceki sürümler:** v1.31 · 2026-11-15 (v1.30’dan fark: Faz 5a adım 7 tamam — WES v2 örtü / rüzgâr, simülasyonla birikim, A7 state, terrain katkısı, dokulu birikinti rüzgârı, içe aktarıcı değer karşılaştırması; kullanıcı kararları; SDK 0.1.12; mimari v1.34). v1.30 · 2026-11-15 (v1.29’dan fark: Faz 5a adım 6 tamam — su birikintisi: `forge.puddle` bileşeni, havza doldurma, TSL su, `reflector()` yansıması, editör ve içe aktarıcı; kullanıcı kararları: konum = tohum + seviye, terrain otomatik, rüzgâr adım 7’de, smoke dev kancasıyla; A 956 / 1.021; SDK 0.1.11; mimari v1.33). v1.29 · 2026-11-15 (v1.28’den fark: Faz 5a adım 5 tamam — G8 collider eşleşmesi: görsel yüksekliğin CPU ikizi Node’da Rapier’la, GPU geri okuması render smoke’unda; tam çözünürlükte ≤ 2,9 mm, GPU = CPU ikizi ≤ 0,8 mm; render 20 / 20; mimari v1.32). v1.28 · 2026-11-15 (v1.27’den fark: Faz 5a adım 4 tamam — `?debug` terrain haritası ve akış satırları (Forge’un `debugTerrainMap`’i, akışlar sahnedeki debug etiketinden), global harita / kaplama / ışın eşdeğerliği testleri (8 R), pick yüzeyinin far map’te datum hatası düzeltildi; render 17 / 17; mimari v1.31). v1.27 · 2026-11-15 (v1.26’dan fark: Faz 5a adım 3 tamam — terrain katmanları üretim kalitesinde: albedo ve normal dizileri (Forge’un `terrainLayerArray`’i), alfa’da pürüzlülük, katman normalleri, statik detay damgaları (TSL), deliklerin maskesi, half-float normaller, kalite kancaları (kendi üstüne gölge, uzak döşeme); 10 R yeniden yazıldı; render 17 / 17 referanslarla; mimari v1.30). v1.26 · 2026-11-15 (v1.25’ten fark: Faz 5a adım 2 tamam — terrain tile akışı (Forge’un `TerrainRuntimeStreaming`’i, akış çekirdeği 5b’den öne alındı, 19 A), çözme worker’da, global harita parçasından uzak alan, slot havuzu ve görüş + gölge frustum’u kesimi, hazır olma akışı bekler; A 953 / 1.021, 5b’de ertelenmiş 25; gerçek WebGPU render 17 / 17; mimari v1.29). v1.25 · 2026-11-15 (v1.24’ten fark: Faz 5 başladı — Faz 5 dökümü (29 INV satırı, ertelenen 60 A), 5a kararları 1–7 ve adım sırası 1–8 kullanıcı onayıyla; kıyı ıslaklığı ve kostik Faz 7’ye; 5b’nin ertelenen A sayısı 44 (view distance Faz 3’te taşınmıştı); Faz 6 bekliyor; mimari v1.28). v1.24 · 2026-11-15 (v1.23’ten fark: Faz 4 adım 10 ve kapanış — editör smoke tam seti (Forge’un `editor-authoring` karşılığı ve kapsamdaki editör smoke’ları, ortak `tests/editor/support.ts`), oyunun editör tarafı (INV-A32), kayıt sürerken meşgul Save, adım 9’un Windows testleri; kapı: 2.026 test, 66 editör + 1 dist smoke, gerçek WebGPU 66 / 66, Outliner 50.000 eşik içinde; bölüm `docs/archive/PHASE_4.md`’ye taşındı; mimari v1.27). v1.23 · 2026-11-15 (v1.22’den fark: Faz 4 adım 9 tamam — süreçler arası kayıt kilidi, ortak authoring modülü, `npm run forge -- edit` ajan komutları (A12), düzenleme işlemleri `src/engine/edit`'te, dosya olayları ve editörün canlı tazelenmesi; kullanıcı kararları 2026-11-15; "Ajan düzenleme komutları" kutusu kapandı; kapı 2.021 test, 57 editör + 1 dist smoke; mimari v1.26). v1.22 · 2026-11-15 (v1.21’den fark: Faz 4 adım 8 tamam — Play oturum katmanı (`.forge-session/<id>/`, `?play=<id>`, kaydetmez), level ve asset 409 akışı: şerit, alan düzeyinde üç yönlü Compare, Reload; kullanıcı kararları 2026-11-15; "Kaydet / aç, Open Level, Play" kutusu kapandı; kapı 1.985 test, 53 editör + 1 dist smoke; gerçek WebGPU 14/14, render 17/17; mimari v1.25). v1.21 · 2026-11-14 (kullanıcı kararı: WES + prosedürel bitki planı v0.6; 5a örtü, 5c ortak tepki ve küçük üretim, 5d tam araçlar; PV-WES kabul koşulları; yalnız plan, kutu kapanmadı; mimari v1.24). v1.20 · 2026-11-14 (v1.19’dan fark: Faz 4 adım 7 tamam — ortak asset oturumu / pencere, şemadan form + sanal tablo, materyal / model / aktör sınıfı araçları, tek GPU önizlemesi, sınıf override koruması; SDK 0.1.10; kapı 1.957 test, 47 editör + 1 dist smoke; gerçek WebGPU asset 8/8, render 17/17; mimari v1.23). v1.19 · 2026-11-14 (v1.18’den fark: Faz 4 adım 6 tamam — Content Browser 6a–g, motor içeriği kipi, motor level kayıt / 409, sınıf listesinin tazelenmesi; DOM panelleri kutusu kapandı; kapı yeşil: 1.946 test, 39 editör ve 1 dist smoke; mimari v1.22). v1.18 · 2026-11-14 (v1.17'den fark: Faz 4 adım 5 tamam — paneller: sanallaştırılmış Outliner (50.000 ölçümü), şemadan Details ve çoklu seçim, düzenleme işlemleri ve gruplama, Add Actor + sürükle-bırak, World Settings ve ortam ayrıntıları, kısayollar ve sağ tık menüsü; kullanıcı kararları 2026-11-14; SDK 0.1.7; mimari v1.21. v1.17 · 2026-11-14 (v1.16'dan fark: Faz 4 adım 4 tamam — gizmo (Forge'unki, sürükleme matematiği three'siz), araçlar ve snap widget'ları, zemin / duvar snap'i picker ışınlarıyla, pivot (kullanıcı kararı: aktör belgesinde `pivot`), instancing transform hızlı yolu; 11 R yeniden yazıldı; mimari v1.20. v1.16 · 2026-11-14 (v1.15'ten fark: Faz 4 adım 3 tamam — editör viewport'u: editör kamerası ve kipleri, çizim katmanı (sahne derinliğine karşı; pipeline'sız karede derinlik ön geçişi), ızgara, CPU picking ve seçim çerçevesi, View Mode / Show / Quality menüleri, `editorRender` bağlamaları ve ışığın yardımcıları; mimari v1.19. v1.15 · 2026-11-13 (v1.14'ten fark: Faz 4 adım 2 tamam — 2b üretim build'i (kullanıcı kararı: Faz 4), statik içerik, `verify:dist --strict`, alt dizin smoke'u; dist kutusu işaretli. v1.14 · 2026-11-13 (v1.13'ten fark: Faz 4 adım 2'nin dilimi — editörün World'ü (`inEditor`, kullanıcı kararı), `actorsChanged`, `editorRender` kuralı, editör oturumu, `?editor` kabuğu, editör smoke'u, `verify:dist`; kalan 2b üretim build'i. v1.13 · 2026-11-13 (v1.12'den fark: Faz 4 adım 1 tamam — UI kiti (`src/editor/ui`), `?editor-kit`, editörün tarayıcı denetimleri gate ve CI'da. v1.12 · 2026-11-13 (v1.11'den fark: Faz 4 başladı — döküm (36 INV satırı, ertelenmiş A yok, 11 R), kararlar 1–12 (kullanıcı onayı), adım sırası 1–10; mimari v1.16. v1.11 · 2026-11-13 (v1.10'dan fark: Faz 3 kapandı — adım 9: smoke tam seti Faz 0 pozu ve boyutuyla, Faz 0 ile yan yana ızgara (`npm run smoke:grid`), yönlü ışıkların dünya çerçevesi düzeltmesi; kullanıcının görsel kabulü ve referanslar; view distance 5b'ye (kullanıcı kararı); bölüm `docs/archive/PHASE_3.md`'ye taşındı; mimari v1.15. v1.10 · 2026-11-13 (v1.9'dan fark: Faz 3 adım 8 tamam — otomatik instancing, terrain salt çizimi, görüntüleyicinin varsayılan kamerası, `?debug` paneli, bütün çizen referans level'lar smoke'ta; kullanıcı kararları: terrain / örtü katman materyali GUID, paket manifesti `requires`, `?debug` kapsamı; referans projesi yeniden alındı; mimari v1.14. v1.9 · 2026-11-13 (v1.8'den fark: Faz 3 adım 7 tamam — olay bazlı gün saati: `timeTransition`, `WorldEnvironmentService.transitionTo` (`Promise<boolean>`, hep ileri), Sky Light yakalaması aynı PMREM'e, ölçülerek seçilen yakalama hızı (açı + 0,1 sn + durunca son yakalama), `npm run measure:sky-capture`; kullanıcı kararları; mimari v1.13. v1.8 · 2026-11-13 (v1.7'den fark: Faz 3 adım 6 tamam — `forge.postProcess`, `applyQualityToPostProcess`, TSL `RenderPipeline` (MRT 30 bayt, cihaz sondası), çıktı dönüşümü; kullanıcı kararları: gökyüzü kubbesi Post Process altında kendi pozlamasıyla, SSGI AO'nun yerine, pipeline'sız çizimde MSAA; referans projesi yeniden alındı; mimari v1.12. v1.7 · 2026-11-13 (v1.6'dan fark: Faz 3 adım 5 tamam — çevre:
`forge.skyAtmosphere` / `forge.skyLight` (arka plan ve ortam ışığı dahil,
kullanıcı kararı) / `forge.cloudLayer` / `forge.worldEnvironment` (sabit
saat), TSL gökyüzü + ay + yıldız, PMREM Sky Light, bulut, WES yorumu,
gökyüzü varken ACES; çeviriciler ve World Builder greybox görünümü;
`viewDistance` 5b'den öne alındı (10 A); mimari v1.11. v1.6: Faz 3 adım 4 tamam — şemalı
JSON asset türü, `forge.material`, model / texture / staticMesh / shape /
terrain sürüm 2, TSL materyal ve katkı sırası, materyal çeviricileri, starter
materyalleri, 4 A; Faz 3'te ertelenmiş A kalmadı; mimari v1.10. v1.5: Faz 3
adım 3 tamam — ışık
bileşenleri, CSMShadowNode + takipli gölge, ışık çevirisi, 18 A; statik gölge
varsayılanları bileşen başına (kullanıcı kararı); mimari v1.9. v1.4: Faz 3 adım 2 tamam — kalite
profilleri, uyarlamalı kalite, donanım ipuçları ve kullanıcı ayarları taşındı
(17 A), runtime kalite sürücüsü, GPU timer D, WebGPU izin alanları ve
merdiven dışı Cinematic; mimari v1.8. v1.3: Faz 3 adım 1, dikey dilim
tamam — renderer host, boot'un `render` aşaması, render bağlamaları, GUID
anahtarlı kaynak önbelleği, şekil / static mesh / Height Fog çizimi, render
smoke iskeleti; mimari v1.7. v1.2: Faz 3 başladı — döküm, içe
aktarıcı çeviricileri, tasarım kararları 1–11 ve adım sırası Faz 3 bölümünde,
kararlar mimari v1.6'da; HLOD 5b'de, terrain salt çizimi Faz 3'te, GPU timer
kontrolü D. v1.1: Faz 2b kapandı ve arşivlendi —
cut-over, alt sistemlerin taşınması, `tools/world`, içe aktarıcı, kayıt oyunu
ve World Partition'ın saf kısmı; ertelenen Forge kontrolleri faz kapılarında.
v1.0: ürün tezi ve kapsam ölçütü
(mimari §0.0) — K12 kapsam kararları: diyalog, AI yazım yığını (BT / State
Tree / EQS / Blackboard / Smart Object), Actor Script'in betik yüzeyi, ragdoll,
Sound Cue / ses bileşeni, hareketli platform, spline takipçisi, portallar
taşınmaz; karakter hareketi, takip kamerası, Recast navigasyonu, Player Start
taşınır; Faz 4'e genel veri editörü (A13) ve ajan düzenleme komutları (A12);
Faz 2b'de cut-over, test sınıflaması, Kenney kararı. v0.9: Faz 0 kapandı ve arşivlendi —
özellik envanteri, referans sahneler, WebGL baseline; Faz 1 GO ölçüt sayıları
G1–G9 kondu. v0.8: Faz 2a kapandı, ayrıntısı
`docs/archive/PHASE_2A.md`'ye taşındı; dist doğrulaması ve alt dizin yayını
testi Faz 4'e; plan belgesi düzeni: tek ana plan + faz kapanınca arşiv. v0.7:
K10, K11, A10, A11 karara
bağlandı, dördü de öneri olduğu gibi. v0.6: belge incelemesi işlendi — açık
kararlar K10–K11 ve A10–A11 eklendi; Faz 0'a özellik envanteri ve GO sayıları,
Faz 1 S4'e compute culling prototipi, 2a'ya 50.000 aktör ölçümü ve DOM'suz
Details tanımı, 2b'ye test sınıflaması ve içe aktarıcı kabulü girdi; Faz 5
5a–5d'ye bölündü; adı geçmeyen alt sistemler fazlara atandı; §11 ilerleme kaydı
açıldı. v0.5: K2, K4–K9 karara bağlandı. v0.4: depoya taşındı, A1–A9 işlendi,
Faz 1 ∥ 2a, cut-over 2b'ye kaydı)
**Durum:** Bütün kararlar kapalı (K1–K11, A1–A11; 2026-11-10). Faz 2a kapandı
(2026-11-11; [arşiv](../archive/PHASE_2A.md)). Faz 0 kapandı (2026-11-11;
[arşiv](../archive/PHASE_0.md)): envanter, referans sahneler, WebGL baseline,
GO sayıları. Faz 1 spike'ı S1–S4 ile tamamlandı; **GO (koşullu, kullanıcı kararı
2026-11-11):** GPU güdümlü foliage 5c'de zorunlu, G6 orada yeniden ölçülür. S5
yapılmadı (Faz 9'a, kullanıcı kararı). Faz 1 [arşivde](../archive/PHASE_1.md). Faz 2b
kapandı (2026-11-12; [arşiv](../archive/PHASE_2B.md)). Faz 3 başladı (2026-11-12):
döküm ve tasarım kararları onaylandı, sırada adım 1 (dikey dilim).
**Ürün tezi ve kapsam ölçütü:** [mimari §0.0](FORGE_WEBGPU_ARCHITECTURE.md);
kapsam kararları §8 K12.
**Belge düzeni:** tek ana plan; biten fazın ayrıntısı faz kapanınca
[`docs/archive/`](../archive/INDEX.md)'e taşınır. Kısa mimari harita:
[`docs/architecture/ARCHITECTURE.md`](../architecture/ARCHITECTURE.md);
taşıma günlüğü: [`docs/PORT_LOG.md`](../PORT_LOG.md).
**Mimari:** [FORGE_WEBGPU_ARCHITECTURE.md](FORGE_WEBGPU_ARCHITECTURE.md) —
veri modeli, katmanlar, özellik modülleri, oyun projesi sözleşmesi. Bu plan
fazların sırasını, o rapor yapının kendisini tanımlar; çelişkide rapor geçerlidir.
**Yerini aldığı belge:** `FORGE_WEBGPU_EDITION_MASTER_PLAN.md` (v0.1; Forge
deposunda `C:\Users\emret\Desktop\Forge\docs\planned\`). v0.1 aynı
depoda ikinci bir editör öneriyordu; 2026-11-10 kararıyla hedef değişti. v0.1'in
geçerli ilkeleri §2 ve §9'a taşındı.
**Ölçüm tabanı:** Forge `main` @ `0396ad79`, `three@0.187.0` (npm'deki en son
sürüm, 2026-10-30). Mimari raporun ölçümleri 7 commit sonrasında, `b2efc208`'de
alındı; iki belge arasındaki birkaç satırlık farklar (ör. `SceneApp` 16.375 /
16.379) bundandır.

> **Hedef:** Açık dünya oyunlarında daha iyi görsel kalite. Forge (WebGL) bakım
> moduna geçer ve basit projeler için kullanılmaya devam eder. Forge WebGPU,
> Forge'un mimarisini referans alan ayrı bir depoda kurulur. World Builder, araç
> hasarı ve terrain deformasyonu oraya taşınır. three.js'in WebGPU örnekleri ve
> addon'ları (SSR, SSGI, TRAA, LightProbeGrid, LightMapper, ClusteredLighting,
> MeshletDrawingPipeline…) uyarlama gerekmeden kullanılabilir hâle gelir.

---

## 1. "Yeniden inşa" neyi kapsıyor — ölçülmüş tablo

Forge'un mimari sınırları (`verify:imports`) işe yaramış: `engine/` altında
`render-three` dışındaki 23 dizinin hiçbiri three.js import etmiyor (tek istisna
bir fizik dosyası). Bu yüzden yeniden inşa her şeyi sıfırdan yazmak değil; üç
ayrı işlem:

- **Taşı:** olduğu gibi kopyala, testleriyle doğrula.
- **Uyarla:** three çekirdek sınıfları (`Mesh`, `Object3D`, `BufferGeometry`…)
  WebGPU tarafında aynı; yalnız renderer'a dokunan yerler değişir.
- **Yeniden yaz / kur:** GLSL, `onBeforeCompile`, `EffectComposer`, WebGL render
  target'ları ve büyük orkestratör sınıfları.

| Katman | Boyut | three bağımlılığı | İşlem |
|---|---|---|---|
| `engine/*` alt sistemleri (ai, physics, terrain, navigation, movement, audio, dialogue, behavior, worldbuilder algoritmaları, environment, perf, animation, assets, input, loading, perception, ui, vfx, gameplay, core) | ~53.000 satır | yok | **Taşı** (`engine/assets` manifesti A10'a göre yeniden kurulur) |
| `engine/scene`, `engine/persistence`, `engine/world` (level veri modeli, kayıt oyunu, hücreler) | ~17.000 satır | yok | **Yeniden tasarla** (mimari §4.4–4.6); algoritmalar korunur |
| `tools/` (World Builder betikleri, doğrulayıcılar) + `builder/` | ~44.700 satır | 3 dosya | **Taşı**; `saveValidator.ts` (4.640 satır) şema kaydıyla yer değiştirir |
| `tests/engine` | 176 dosya, ~42.000 satır | — | Modülüyle birlikte **taşı**; `check()` → Vitest `test()`, modülün yanına (mimari A5). Yeniden tasarlanan `scene` / `persistence` / `world` modeline dayanan testler mekanik çevrilmez, yeniden yazılır (2b başında sınıflanır) |
| `vite.config.ts` dev endpoint'leri | 2.632 satır | — | **Kısmen taşı**, modüllere bölerek; 20'den fazla `/__save-*` ucu taşınmaz, şemaya göre çalışan genel uç ailesiyle yer değiştirir (mimari §4.6) |
| `engine/render-three` | 113 dosya, ~23.300 satır | 101 dosya; 42'si WebGL'e özgü | 42 dosya **yeniden yaz** (TSL); kalanı **uyarla** |
| `src/scene` (`SceneApp` 16.375, `RuntimeSceneApp` 7.182 satır) | 83 dosya, ~40.800 satır | 34 dosya | **Yeniden kur** — referans alınır, büyük sınıflar bölünür |
| ↳ `src/scene/capabilities` (runtime modülleri) | 30 dosya, ~7.500 satır | 11 dosya | **Uyarla** |
| `src/editor` (DOM panelleri) | 88 dosya, ~38.800 satır | 14 dosya; 6'sı WebGL'e özgü | **Uyarla** — `SceneApp` bağımlılığı (26 dosya) yeni servislere |

Kodun yaklaşık yarısı olduğu gibi taşınır. Asıl yeni iş: mimari iskelet (veri
modeli, şema kaydı, kayıt servisi, özellik modülleri), render katmanı, uygulama
kabuğu (editör + runtime orkestrasyonu) ve editör viewport'u.

### 1.1 Değerli sistemler bu ayrımda nereye düşüyor

| Sistem | Three'siz çekirdek (taşınır) | Yeniden yazılacak / uyarlanacak render parçası |
|---|---|---|
| World Builder | `engine/worldbuilder` (47 dosya, ~12.600 satır), `tools/world` (~2.900 satır, CLI dahil) | Render parçası yok; level yazan çıktı katmanı yeni formata, editör penceresi (`panels/world`, ~1.600 satır DOM) yeni editöre uyarlanır |
| Terrain deformasyonu | `deformationField`, `deformationStateCodec`, `terrainHeightQuery`, `terrainDeformationModule` | `terrain/terrainDeformation.ts` (556 satır, GLSL) → TSL/compute |
| Araç hasarı | `physics/deformable`, `physics/fracture` (~2.000 satır, Voronoi bake dahil) | `dentWear.ts` (101 satır, GLSL) → TSL; `deformableMeshSync`, `fractureGeometry`, `deformablePartNodes` uyarlanır |
| Araç fiziği | `engine/physics` (Rapier, ~8.500 satır) | Tekerlek görseli uyarlanır |

Bu üç sistemin değeri neredeyse tamamen three'siz çekirdekte. Faz 2b'de
taşınırlar; görsel parçaları ilgili fazda bağlanır.

---

## 2. Mimari ilkeler (Forge'dan alınan dersler)

1. **Aynı katman sınırları, ilk günden zorunlu.** `core` ve `engine` three'siz
   kalır; `render` katmanı (ve özelliklerin `render.ts` dosyaları) `three/webgpu`
   ve `three/tsl` import eden tek yerdir; editör dinamik import arkasındadır ve
   oyun bundle'ına girmez; yeniden kullanılabilir oyun çatısı `gameplay`
   katmanındadır, oyuna özel kod oyunun deposunda (mimari §4.2, §4.8). Katman
   denetimi (dependency-cruiser + öz-test, mimari A3) ilk commit'te kurulur;
   `verify:dist --strict` editör build'iyle (Faz 4).
2. **Tanrı nesnesi yok.** `SceneApp` ve `RuntimeSceneApp` yeniden üretilmez.
   Editör küçük servislere bölünür: viewport host, seçim, transform aracı,
   kayıt, içerik. Runtime, `FORGE_LAYERED_RUNTIME_PLAN`'daki LevelRuntime +
   capability modülü düzenine kurulur. Editör ve oyun sahneyi aynı kurucuyla
   inşa eder; "editörde başka, oyunda başka" görüntü olmaz.
3. **Materyal sözleşmesi.** Işık alan her yüzey `MeshStandardNodeMaterial` /
   `MeshPhysicalNodeMaterial` slotları (`colorNode`, `normalNode`,
   `positionNode`, `roughnessNode`…) üzerine kurulur. `fragmentNode` yalnız
   ışıksız yardımcı pass'lerde kullanılır: r187'de `fragmentNode` MRT
   çıktılarını atlıyor (`NodeMaterial.js` setup), TRAA/SSR/SSGI ise bunlara
   dayanıyor.
4. **Tek render pipeline, kalite profilleri.** Tek `RenderPipeline`: MRT'li
   sahne pass'i → GTAO / SSR / SSGI → TRAA → bloom / DoF → tonemap. Her efekt bir
   profil anahtarıdır (Compatibility / Balanced / Cinematic). three addon'ları
   kendi ince sarmalayıcı modüllerimizin arkasında kullanılır; deneysel API
   değiştiğinde tek yer düzelir.
5. **Ölçek için GPU tarafı.** Açık dünyada WebGPU'nun asıl kazancı: instancing /
   `BatchedMesh`, foliage ve prop'lar için compute culling + indirect draw;
   okyanus FFT'si, partiküller ve terrain deformasyonu için compute.
6. **Gerçek WebGPU doğrulaması** (v0.1 ADR-005). `renderer.backend.isWebGPUBackend`
   kontrol edilir; WebGL2 backend'ine sessiz düşüş "WebGPU çalışıyor" sayılmaz
   ve ekranda gösterilir.
7. **Yeni tek tip veri formatı + tek yönlü içe aktarıcı.** Level, tek tip aktör
   ve şemalı bileşen modeliyle yazılır (mimari §4.4–4.5); her şey kalıcı GUID
   taşır. Forge WebGL level'ları ve sidecar'ları (`*.vehicle.json`,
   `*.fracture.json`, `*.deformable.json`, `*.effect.json`, `*.skeleton.json`,
   terrain, world / foliage hücreleri) `tools/import-forge-webgl` ile bir kez
   çevrilir; çevrilemeyen alan sessiz düşmez, raporlanır. Terrain tile'ları
   gibi ikili veri olduğu gibi kalır. İki formatı birlikte yaşatmak hedeflenmez.
8. **Eşzamanlı kayıt koruması ilk günden.** Forge WebGL'de layout kaydında sürüm
   kontrolü yok (mevcut 409'lar yalnız içerik oluştururken var olan dosyayı
   korur). Yeni dev server her yazmada temel sürümü kontrol eder.
9. **Görünüm ayarı kullanıcıda.** Claude sistemleri kurar ve parametreleri
   editöre açar; ışık / renk / efekt ayarını ve görsel kabulü kullanıcı yapar.
10. **Ölçüm disiplini** (v0.1 §7.2). Her performans ölçümü şunlarla kaydedilir:
    commit, three sürümü, backend kanıtı, tarayıcı, GPU + sürücü, sahne + kamera
    pozu, çözünürlük + DPR, profil, medyan / p95 kare süresi, GPU süresi, draw
    call. Yükleme ölçümlerinde ayrıca: level yükleme süresi (soğuk / sıcak),
    pipeline / shader derleme süresi ve ölçülebiliyorsa GPU bellek kullanımı;
    yeni sekme Play'in soğuk başlangıcı (mimari A6) bu formatta ölçülür.
    Ölçülmeyen şey "ölçülmedi" yazılır; CPU süresi GPU süresi diye sunulmaz.
11. **Algoritmalar olduğu gibi, iskelet yeniden.** Fizik, terrain verisi, AI,
    nav, hareket, ses, diyalog ve World Builder algoritmaları taşınırken
    tasarımları değiştirilmez; eşdeğerliği testler kanıtlar. Veri modeli,
    serileştirme, kayıt, uygulama kabuğu ve editör ise mimari rapora göre
    yeniden tasarlanır. Taşınan modülde iyileştirme ayrı bir adımdır.

---

## 3. Forge WebGL'in geleceği

- **"Arşiv" = bakım modu**, GitHub'ın salt okunur arşivi değil. Model 1 oyunları
  (minigolf, miniracer, platformer, freshcounter) upstream'den hata düzeltmesi
  çekmeye devam eder; WebGPU'ya geçişleri oyun başına ayrı karardır. Ridgebound
  (Model 2) göç edene kadar Forge WebGL'de kalır.
- Cut-over'da (Faz 2b başı; 2026-11-10 kararıyla 2a'dan kaydı)
  `forge-webgl-final` etiketi atılır; `CLAUDE.md` ve README'ye bakım modu notu
  eklenir. Sonrasında yalnız hata düzeltmesi. Etiket, algoritmaların kopyalandığı
  Forge commit'ini işaretler; kopyalama 2b'de başladığı için etiket de orada atılır,
  böylece 2b'ye kadar Forge WebGL'de biten three'siz işler etikete girer.
- **K6 kuralı (karar 2026-11-10):** Faz 1 GO'ya kadar `engine/render-three`'ye
  yeni iş yalnız şu üç koşulla girer: oyunun şu anki bir kilometre taşı istiyor;
  algoritma / parametre kısmı three'siz `engine/` modülünde ve shader ince; yeni
  `onBeforeCompile` yaması ve WebGL görsel kabul cilası yok. GO'dan sonra yalnız
  hata düzeltmesi yapılır; bu katman yeniden yazılacak. NO-GO çıkarsa kural
  kalkar. Three'siz sistemler (World Builder, fizik, terrain verisi,
  save-game) cut-over'a kadar Forge WebGL'de gelişmeye devam edebilir;
  cut-over'da olduğu gibi taşınırlar.

### 3.1 Devam eden işler için öneri

| İş | Öneri |
|---|---|
| World Builder ada + okyanus (çalışma ağacında, commit'lenmemiş) | Generator tarafı (`engine/worldbuilder`, `tools/world`) bitirilip commit'lenir; okyanus shader'ına yeni yatırım yapılmaz (WebGPU'da compute ile yeniden yazılacak) |
| Terrain deformasyonu Faz 5 (kalıcılık) | Three'siz; Forge WebGL'de bitebilir, taşınır |
| Terrain deformasyonu Faz 6 (editör yüzeyi) | Forge WebGPU Faz 8'e devredilir |
| Araç hasarı / Doruk K-180 form ve içerik işi | Motordan bağımsız; sürer |
| WebGL görsel kabulleri (RDR2 su, deformable Faz 7, WES) | Kapatılır; kabul WebGPU'da verilir |
| Adaptif kalite planı | WebGPU kalite profillerine (§2.4) devredilir |
| Editör UI redesign planı | Plan dosyası Forge'da 2026-07-15'te kaldırıldı (`11bb20e9`); bir kısmı panellere işlendi. Forge WebGPU'da paneller bugünkü hâliyle taşınır (K7) |

---

## 4. Faz planı

Büyüklükler görelidir (S < M < L < XL); süre tahmini değildir.

| Faz | Amaç | Büyüklük | Bağımlılık | Kapı |
|---|---|---|---|---|
| 0 | Kararlar + özellik envanteri + referans görüntüler | S | — | §8 kararları kayıtlı; envanter çıktı; WebGL baseline alındı; GO sayıları kondu |
| 1 | Doğrulama spike'ı (Forge `spikes/webgpu/`) | M | 0 (2a ile paralel) | **GO / NO-GO** kullanıcı kararı |
| 2a | Mimari iskelet: veri modeli, şema kaydı, kayıt servisi, özellik modülleri, SDK, sınır zorlaması | L | 0, A10, A11 (1 ile paralel) | İlk özellik (Height Fog) iskeletten uçtan uca geçiyor; 50.000 aktör ölçümü eşik içinde; CI yeşil |
| 2b | Cut-over (`forge-webgl-final`) + three'siz alt sistemlerin taşınması + Forge WebGL içe aktarıcısı | M | 2a, 1 (GO) | Taşınan testler yeşil; referans level'lar çevrildi, içe aktarma raporu ve sayım karşılaştırması temiz |
| 3 | Render çekirdeği + level görüntüleyici | L | 2b | Referans sahnelerde ilk görsel kabul |
| 4 | Editör çekirdeği | L | 3 | Editör smoke'u (yerleştir / taşı / undo / kaydet / yeniden aç) |
| 5 | Açık dünya: 5a terrain, 5b akış + HLOD, 5c foliage, 5d editör araçları + World Builder penceresi | XL | 3, 4 | Alt faz başına kapı; sonda açık dünya sahnelerinde görsel + performans kabulü |
| 6 ✓ | Oyun runtime'ı + araçlar | L | 3; araç kapısı için 5a | Runtime smoke'u ve Starter Vehicle Pilot |
| W | Hava: yağış, ıslanma / kuruma, su birikintisi, kar yüksekliği | L | 5 (6 ile paralel yürüyebilir) | HV-01–13 ve görsel kabul |
| 7 | Su ve yansımalar | L | 5 | Su görsel kabulü |
| 8 | Terrain deformasyonu + araç hasarı | L | 5, 6 (araç) | `samples/offroad` deneme sahnesinde senaryolar (F8-I) |
| TGE ✓ | World Builder jeolojisi ve ortak arazi yüzeyi | L | 5a/5c/5d, kıyı için 7 | §4 Faz TGE, kayalık kıyıda çıplak arazi, fizik ve yüzey kabulü |
| [Yüzey](#arazi-yuzeyi) | World Builder ve Landscape için bölgesel geometri, boya ve yeni arazi materyalleri | XL | 5a, 7, 8, TGE, PRI yol kesitleri | Önce yol ve sürüş, sonra su, tarla, yerleşim, elle düzenleme ve birleşik WebGPU ölçümü |
| [9](#faz9) | İleri aydınlatma, gece ışıkları ve dolaylı ışık | M–L | 5 | Teknik başına ölçüm ve kullanıcı kararı, seçilen birleşimin kabulü |
| 10 | Ridgebound göçü + sürüm | M | 8 | Ridgebound Forge WebGPU'da tam akışla çalışıyor |

Sıranın mantığı: en büyük bilinmeyen (WebGPU açık dünyada istenen kaliteyi kabul
edilebilir maliyetle veriyor mu?) en başta, ucuz bir spike'la cevaplanır. Mimari
iskelet (2a) taşımadan ve render'dan önce gelir, çünkü Forge WebGL'de sonradan
düzeltilen kararların çoğu (veri modeli, kimlik, kayıt, kayıt noktaları) en başta
verilmesi gereken kararlardı. **Faz 1 ile 2a paralel yürür** (karar 2026-11-10):
2a'nın işi (aktör modeli, şema, kayıt servisi, SDK, katman denetimi) three'siz ve
renderer'dan bağımsızdır; spike NO-GO çıksa da iskelet korunur ve `render` katmanı
klasik `WebGLRenderer` ile kurulur (K10). GO / NO-GO kapısı 2b'nin, yani
cut-over'ın önündedir.
Görsel
kalite (Faz 3) editörden önce gelir, çünkü projenin amacı o. Editör (Faz 4) açık
dünya araçlarından önce gelir, çünkü sculpt / paint / foliage / World Builder ve
görünüm ayarı onun üstünde çalışır.

### Faz 0 — Kararlar ve referans görüntüler (kapandı 2026-11-11)

Ayrıntı: [docs/archive/PHASE_0.md](../archive/PHASE_0.md). K1–K11 (§8) ve
A1–A11 (mimari §8) kapalı; K6 kuralı yürürlükte (§3). Forge özellik
envanteri [`docs/PORT_LOG.md`](../PORT_LOG.md) §1'de (234 satır, her satırda
faz). Referans sahneler (OpenWorldTest, Island, WbPilotValley, Derekavak
kopyası; sahne başına 3 poz) depo dışı `Games/ForgeReference` projesinde.
WebGL baseline R1'de ölçüldü: Derekavak GPU'ya bağlı (~15–17 ms, ~1.800 draw
call), Island CPU'ya bağlı (~6 ms); tablo arşivde. GO sayıları (G1–G9)
[Faz 1 arşivinde](../archive/PHASE_1.md).

### Faz 1 — Doğrulama spike'ı (kapandı 2026-11-11, GO)

Ayrıntı: [docs/archive/PHASE_1.md](../archive/PHASE_1.md) (S1–S4 sonuçları,
GO ölçütleri G1–G9 ve sonuç tablosu, yöntem notları). Spike Forge
`spikes/webgpu/`'de, kayıtlar `Games/ForgeReference/baseline/spike/`.

- **Karar: GO, koşullu (kullanıcı, 2026-11-11).** WebGPU yolu sürer, K10'un
  NO-GO yolu kapanır. Koşul: GPU güdümlü foliage bütün türlerde ve gölge
  kaskatlarında zorunlu (5c); G6 (Derekavak P2, 60 Hz: render gönderimi
  ≤ 3 ms, ana iş parçacığı ≤ 6 ms) 5c kapısında yeniden ölçülür.
- **Sonuç:** G1 (terrain 18 / 18, gerçek içerik 6 / 6; kare oranı ≤ 0,86), G2
  (≤ 6,83 / 14 ms), G3 (≤ 11,51 / 16,6 ms), G5 (327 / 212 draw call), G7, G8
  (≤ 4,9 mm) geçer. G6: ana iş parçacığı geçer, render gönderimi 3,9 ms
  (sınır 3) GO koşuluna bağlandı. G4 yalnız rapor. G9: GO yan yana
  görüntülerle verildi, ayrı not yok. S5 yapılmadı (Faz 9).
- **Profiller (S3):** Balanced = TRAA + GTAO (tam çözünürlük, birleştirmede)
  + bloom (level yazmışsa) + SSR yarım çözünürlükte (level seçmişse);
  Cinematic = SSGI + SSR tam. Profil efekti zorla açmaz, izin verir.
- **Yansıma (kullanıcı kararı):** genel yansıma SSR (Post Process
  `reflection: off | ssr`, Faz 3); düz yüzeyler planar (Faz 7); sphere
  reflection capture taşınmaz.
- **Sonraki fazlara taşınan bulgular:** beş MRT hedefi WebGPU'nun varsayılan
  renk eki sınırını (32 bayt / örnek) aşar (Faz 3); WebGPURenderer'ın CPU
  maliyeti ~1,3 ms sabit + draw call başına ~8 µs (5c); r187'de compute
  culling + `drawIndexedIndirect` doğru çiziyor (5c); `CSMShadowNode`'a kamera
  elle verilmez; renk çıkışı negatifleri 0'a kırpar.

### Faz 2a — Mimari iskelet (kapandı 2026-11-11)

Ayrıntı: [docs/archive/PHASE_2A.md](../archive/PHASE_2A.md); kararlar mimari
raporda (§4.3–4.8). Kuruldu: depo + katman denetimi ve öz-testi, şema DSL'i ve
kaydı, `forge.level/1` aktör + bileşen modeli, asset modeli (A10), hücre
modeli (A11), kayıt servisi, uygulama kabuğu, oyun projesi sözleşmesi ve SDK,
depo düzeni (motor içeriği, content pack'ler), `npm run gate` + CI. Kapı:
Height Fog iskeletten uçtan uca geçiyor; 50.000 aktör ölçümü eşik içinde
(R1); CI yeşil (`a77587a`'ya kadar, kullanıcı teyidi). Dist doğrulaması ve
alt dizin (`base`) yayını testi Faz 4'e taşındı.

### Faz 2b — Cut-over, alt sistemlerin taşınması ve içe aktarıcı (kapandı 2026-11-12)

Ayrıntı: [docs/archive/PHASE_2B.md](../archive/PHASE_2B.md); kararlar mimari
raporda (§0.0 K12, §4.4, §4.6, §4.8; v1.2–v1.5), modül başına kayıt
[`docs/PORT_LOG.md`](../PORT_LOG.md) §2. Yapıldı: cut-over (Forge
`forge-webgl-final` = `04b5fb23`, bakım modu); test sınıflaması
(`npm run port:forge-tests`); three'siz alt sistemlerin taşınması (ses, UI,
input, zaman, iş bölme, perf, physics + kırılma / göçük algoritmaları, terrain,
navigation, movement, behavior, environment, loading, perception, vfx,
worldbuilder); `tools/world` (`world:random` / `world:brief` yeni level
formatıyla); Forge WebGL içe aktarıcısı ve kabulü (`import:forge`, starter
paketi, depo dışı referans projesi `Games/ForgeReference/webgpu-scenes`);
kayıt oyunu (`src/core/save`, `forge.saveGame/1`, `persist` / `state` /
`defineSaveState`, durum defteri) ve World Partition'ın saf kısmı (tek dünya
ızgarası `src/core/grid`, hücre yerleşim planlayıcısı). Sonuç: **A 885 / 1.022**
taşınan Forge kontrolü yeşil; geri kalanı fazına yazılı ve o fazın kapısında
(Faz 3 40, 5a 4, 5b 54, 5c 8, 5d 4, Faz 6 5, Faz 7 20, Faz 8 2; TSV `deferred`
sütunu). Geçiş iskeleleri `src/engine/testing/` ve `src/engine/legacy/` Faz 6'da
`src/engine`'den çıktı (`f9592d4`). Faz 6'ya açık soru: Player Start kalıcı katmanda mı. CI `4d844ce`'ye
kadar yeşil (kullanıcı teyidi).

### Faz 3 — Render çekirdeği ve level görüntüleyici (kapandı 2026-11-13)

Ayrıntı: [docs/archive/PHASE_3.md](../archive/PHASE_3.md) (döküm, içe aktarıcı
çeviricileri, kararlar 1–11, adım 1–9, kutular); kararlar mimari raporda (§4.3,
§4.6–§4.10; v1.6–v1.15), modül başına kayıt [`docs/PORT_LOG.md`](../PORT_LOG.md) §2.
Kuruldu: `src/render` (WebGPU renderer host: backend kanıtı, DPR, cihaz kaybı v1,
timestamp; GUID anahtarlı kaynak önbelleği; `render.ts` bağlamaları host toplar),
kalite merdiveni + uyarlamalı kalite + WebGPU izin alanları (Cinematic merdiven
dışı), `forge.light` + kaskatlı güneş (`CSMShadowNode`) / takipli gölge, şemalı
JSON asset türü ve `forge.material` (TSL slot düğümleri), gökyüzü / Sky Light (PMREM)
/ bulut / World Environment, olay bazlı gün saati (`transitionTo`, ölçülen yakalama
hızı), TSL `RenderPipeline` + Post Process + MRT 30 bayt, görüntüleyici (otomatik
instancing, TSL CDLOD terrain salt çizimi, varsayılan kamera, `?debug`); içe
aktarıcının Faz 3 çeviricileri ve yeniden alınan referans projesi; render smoke'u
(15 çekim, Faz 0 pozu ve boyutu) ve Faz 0 ile yan yana ızgara (`npm run
smoke:grid`). Kapı (2026-11-13): **A 934 / 1.021**, Faz 3'e ertelenmiş A yok;
kullanıcının ilk görsel kabulü verildi, referans görüntüler yazıldı. View distance
5b'ye taşındı (kullanıcı kararı). Bilinen farklar sonraki fazlarda: foliage 5c,
su 7, araçlar 6 / 8.

### Faz 4 — Editör çekirdeği (kapandı 2026-11-15)

Ayrıntı: [docs/archive/PHASE_4.md](../archive/PHASE_4.md) (döküm, kararlar 1–12,
adım 1–10, kutular); kararlar mimari raporda (§4.2, §4.3, §4.6–§4.11; v1.16–v1.27),
modül başına kayıt [`docs/PORT_LOG.md`](../PORT_LOG.md) §2. Kuruldu: UI kiti
(`src/editor/ui`, `?editor-kit`), `?editor` kabuğu ve editör oturumu (`actorsChanged`,
undo / redo, kayıt), viewport (`src/render/editor`: editör kamerası, çizim katmanı,
picking, seçim çerçevesi, menüler), Forge'un gizmo'su (three'siz sürükleme matematiği),
snap ve pivot, paneller (sanallaştırılmış Outliner, şemadan Details, World Settings, Add
Actor, kısayollar), Content Browser (küçük resim, referans güvenli işlemler, import,
motor içeriği kipi), asset editörleri (genel veri editörü A13 + önizlemeler), Play
oturum katmanı ve 409 Compare / Reload, ajan komutları `npm run forge -- edit` (A12)
ve editörün canlı tazelenmesi, oyunun editör tarafı (`virtual:forge/game-editors`),
üretim build'i ve alt dizin yayını. Kapı (2026-11-15): Forge'un `editor-authoring`
karşılığı ve editör smoke tam seti (66; gate ve CI'da `forceWebGL`, yerelde
`npm run smoke:editor:webgpu` gerçek WebGPU'da 66 / 66), `verify:dist --strict` ve
`smoke:dist`, Outliner 50.000 aktörde eşik içinde, A12 kabulü; **A 934 / 1.021**.
Sonraki fazlara kalanlar: Details'in fizik / nav bölümleri ve çarpışma görünümü (6),
su (7), kırılma (8), view distance (5b), UI widget editörü kararı (Faz 6 başı).

### Faz 5 — Açık dünya (kapandı 2026-11-25)

Ayrıntı: [docs/archive/PHASE_5.md](../archive/PHASE_5.md) (5a–5d dökümleri, kararlar,
adımlar, ölçümler, kutular); kararlar mimari raporda (§4.4, §4.6, §4.9; v1.28–v1.82),
modül başına kayıt [`docs/PORT_LOG.md`](../PORT_LOG.md) §2. Kuruldu: **5a** terrain
(CDLOD, morph, akış, 8 katman, su birikintisi, WES örtüsü ve rüzgâr, G8), **5b** hücre
akışı ve HLOD, **5c** GPU güdümlü foliage, impostor, bölgeler, statik batch yolları,
üretilmiş bitkiler (PG0–PG3) ve mevsim tepkisi, **5d** Landscape kipleri (sculpt, paint,
spline, heightmap, World Terrain), Foliage fırçası, World Builder penceresi, PG5 editörü.
Kapı (2026-11-25): 2.733 test, editör seti WebGL ve gerçek WebGPU'da 99 / 99, terrain /
akış / foliage / orman ölçümleri sınırın içinde, G8 2,93 mm; kullanıcı kabulü aynı gün.
World Builder örtüleri bitki planında kapandı (PG5b adım 6, 2026-11-26).

### Faz W — Hava: yağış, ıslanma, kar (kapandı 2026-12-05)

Yağış, hava geçişi, siper, ıslanma, birikinti, arazi karı ve W8 canlı yüzey fiziği tamamlandı. W9 WebGPU ölçüm ve smoke kayıtları 4 Aralık tarihli. Kullanıcı 5 Aralık’ta görsel kabulü verdi. [Faz W arşivi](../archive/PHASE_W.md)

### Faz 6 — Oyun runtime'ı ve araçlar

**Kapandı (2026-12-04).** World runtime'ı, fizik, karakter ve kamera,
kayıt, animasyon ve widget araçları, araçlar, navigasyon ve üretim akışı
tamamlandı. `npm run gate` geçti (3.241 Vitest testi, 122 editör smoke ve 5 üretim smoke testi).
Genel kullanıcı kabulü 2026-12-03, envanter kabulü 2026-12-04.
[Faz 6 arşivi](../archive/PHASE_6.md).

### Faz 7 — Su ve yansımalar (kapandı 2026-12-02)

Ayrıntı: [docs/archive/PHASE_7.md](../archive/PHASE_7.md) (FFT deneyi, yazım ve terrain,
okyanus, ortak render, Island P3 ölçümü, göl görünümü çalışma planı); kararlar mimari
raporda, modül başına kayıt [`docs/PORT_LOG.md`](../PORT_LOG.md). Kuruldu:
`forge.lake` / `forge.river` / `forge.ocean`, workgroup IFFT okyanusu (JONSWAP,
kameralı LOD halkaları, kıyı dalgası, nehir ağzı), TSL soğurma / kırılma / kostik, ortak
`reflector()` havuzuyla planar yansıma, gölün kendi malzeme yolu. Kapı: 23 Forge A
taşındı, Island P3'te ek GPU p95 1,31 ms ve 53,42 MiB; kullanıcı görsel kabulü
2 Aralık 2026 (Island, Coast, WbPilotValley, Derekavak, göl). Su yüzeyleri kullanıcı
isteğiyle sonradan da iyileştirilir; göl / nehir / okyanus ekosistemleri
[PLE planında](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md).

Ocean aktörünün yeni sahil görünümü için video analizi, uygulama sırası ve kabul ölçütleri [Ocean sahil dalgası ve köpük planında](OCEAN_SHORE_SURF_PLAN.md) yer alır.

### Faz 8 — Terrain deformasyonu ve araç hasarı (kapandı 2026-12-05)

Arazi ve kar izleri, tekerlek batması, iz kalıcılığı, birikinti dalgaları, hasar çizimi ve Doruk K-180 tamamlandı. 8j Offroad WebGPU kaydı 4 Aralık tarihli. Kullanıcı 5 Aralık’ta görsel kabulü verdi. [Faz 8 arşivi](../archive/PHASE_8.md)

- [x] **8h Hasar editörü.** Modelde Deformable ve Fracture düzenleme, patlatılmış
      önizleme, Details bağlantısı ve CLI bake tamamlandı. Kullanıcı 5 Aralık
      2026'da görsel kabulü verdi. [8h arşiv kaydı](../archive/PHASE_8.md#8h-hasar-editörü).

### Faz TGE — World Builder jeolojisi ve ortak arazi yüzeyi

**12 Aralık 2026 · Faz kapandı; TGE.0–TGE.7 tamamlandı.** Kullanıcı kararıyla bölüm arşive taşınmadı: üzerine iyileştirmeler yapılacak. Faz dışında kalan açık işler: 4 km örtülü dünyada CPU kaynaklı kare p95 aşımı (30,7 > 16,6 ms, [TGE.7 sonucu](#tge7-sonucu--12-aralık-2026)), 4 km üretimin 21 dakika sürmesi, World Builder dünyasının editörde WebGL2 kipinde 17 vertex özniteliği istemesi ([TGE.6 sonucu](#tge6-sonucu--12-aralık-2026)). Kabul edilmiş sınırlar: ledge kenarlarında 18–20 cm, bir falez ucunda 56 cm çizim / çarpışma farkı; elle düzenlenmiş dünyanın editör → Play → yeniden açılış eşleşmesi otomatik denetlenmiyor. İlk teslimat, aynı tohumla yeniden üretilebilen 1 km'lik bir kayalık kıyıdır. Bitkiler ve dekoratif nesneler gizlendiğinde yarıntı, doğal seki, falez ve kaya platformu okunabilmeli. Oyuncu platforma çıkabilmeli. Kaya ile zemin, yaya kamerasında birleşmeli. İlk ara teslimat daha küçüktür: mevcut bir yamaçta kaya/toprak boyası, bir kayanın temas bandı ve bir çayır öbeğinin kök tonu. İki hedef de mevcut çok parçalı World Terrain üzerinde çalışır. Kaynaklar: [jeoloji araştırması](ForgeWebGPU_Terrain_Geological_Enrichment_Research.md) ve [yüzey sistemi araştırması](FORGEWEBGPU_VIRTUAL_TEXTURING_TERRAIN_SURFACE_RESEARCH.md).

#### Başlangıç durumu ve yeniden kullanılacak parçalar

Kaynak incelemesi `main@762feb3ec11f`, kurulu three `0.187.0`. Aşağıdaki durum kod ve test envanterine dayanır. TGE.0 ölçüm sonuçları uygulama paketlerinin altında yer alır.

| İşlev | Durum | Kod kanıtı ve karşılanacak ihtiyaç |
|---|---|---|
| Makro şekil, tohum, önizleme | Mevcut | `src/engine/worldbuilder/randomWorld.ts` altı landform, ayrı cover ve 2 m örnek aralığı tanımlar. `macroRelief.ts` koruma alanlarını, `briefTerrain.ts#createBriefTerrain` yatakları ve kıyıyı işler. `randomWorldPreview.ts` aynı zemini 160'lık ızgarada örnekler. Yeni adaylar da önizleme ve build arasında paylaşılacak. |
| Jeolojik karakter ve yerel şekil | Eksik | `worldBrief.ts#normalizeWorldBrief` sıkı v1 doğrulaması yapar. `terraces.ts` yerleşim tabanlarının istinat duvarlarını ve merdivenlerini üretir. Doğal seki ve yarıntı için ayrı footprint, yön ve geçiş gerekir. |
| Erozyon ve birikim | Kısmi | `src/engine/terrain/terrainErosion.ts#erodeTerrainRegion` yükseklik döndürür. Landscape fırçası `terrainEdit.ts` üzerinden kullanır. Çağrı başına 262.144 örnek ve en çok 64 iterasyon sınırı var. World Builder'da otomatik bölge seçimi, koruma ve boyaya gidecek birikim çıktısı eksik. |
| Boya, materyal ve yüzey sorgusu | Kısmi | `groundCover.ts#coverPaint`, `openGroundSoilTransfer` ve `groundCoverForTerrain` örtüye, kıyıya ve sekiz boya yuvasına göre çalışır. `terrainAutoPaint.ts#createTerrainAutoPaintPatches` yükseklik/eğim kurallarını uygular. `terrainHeightQuery.ts` yüksekliği ve ağırlıkları, `terrainSurface.ts#TerrainSurfaceSampler` araç için fizik tepkisini sağlar. Ortak jeoloji, tortu ve yerleşim engeli sorguları eksik. |
| Render ve görsel önbellek | Kısmi | `src/render/materials/terrain.ts#createTerrainMaterial` ve `terrainLayerArray.ts#createTerrainLayerArray` CDLOD zemini için katman dokularını kullanır. `src/render/water/terrainWaterAtlas.ts` suya özgü bir atlas örneğidir. Kaya ve bitkinin aynı noktadaki bileşik zemin rengini okuyacağı genel arayüz eksik. |
| Kayıt, düzenleme, fizik ve akış | Mevcut temel | `src/features/terrain/README.md` tanım, tile ve global harita biçimini tarif eder. `src/editor/landscape/landscapeSave.ts`, `src/engine/terrain/terrainEdit.ts` ve `terrainRuntimeStreaming.ts` mevcut kayıt, Undo yamaları ve tile yaşam döngüsüdür. `src/engine/physics/terrainCollider.ts#terrainTileHeightfieldShape` zemini sağlar. Yapısal kayaya ait collider ve kullanıcının yeniden üretimde korunacak düzenlemeleri ayrıca ele alınacak. |
| Yapısal kaya | Kısmi | `src/engine/procgen/rock/rockGenerator.ts#generateRock` ve `rockChunks.ts` tohum, geometri ve bütçe için temel sağlar. `build/worldBuild.ts` içindeki `scatterOutcrops` yerleştirme yapar. Sürekli falez kesiti, yürünebilir platform, ankraj ve bunların sahipliği eksik. |
| Ekosistem tüketicileri | Kısmi | `src/engine/water/ecosystem/lakeWaterField.ts#sampleLakeWaterField` ve `lakeZones.ts` göl için mevcut kaynaklardır. PG8'in çayır adaları ve doğal toprak geçişleri vardır. Nehir ve okyanus araştırmalarındaki habitat önerileri ayrı kapsamdadır. |
| Tam sanal doku ile fizik veya mağara üretimi | Uygun değil | Sayfalama görüntü çözünürlüğünü yönetir. Fiziksel basamak için heightfield/mesh, boşluk için geometri ve collider gerekir. Runtime VT ve disk/ağ sayfalaması ayrı koşullu işlerdir. |

#### Veri ve üretim sırası önerisi

- **Kaynak veri.** Landform genel şekli, Ground Cover örtüyü seçer. İsteğe bağlı brief alanları karakteri, jeoloji profilini, oluşum seçimini ve yoğunluğunu taşır. İlk öneri nötr/eski davranış ile Rugged ve Terraced karakterleri, granit ve katmanlı kumtaşı profilleridir. Profil parametreleri World Builder paketinde, seçim ve kararlı üretici sürümü brief'te tutulur. Yeni alanlar yoksa eski brief normalleşmesi, tohum akışı ve çıktı baytları korunur. Yeni biçim gerekiyorsa eski v1 okuyucusu için göç ve tekrar üretim örneği hazırlanır.
- **Sorgu.** Motor katmanı terrain kimliği ve dünya X/Z noktasından zemin yüksekliği/normalini, katman ağırlıklarını ve gereken jeoloji, nem, birikim, koruma ve yerleşim dışlama bilgisini sağlar. Kaynaklar brief, kayıtlı tile'lar, hidrografi ve elle yapılan düzenlemelerdir. Nokta arazi dışındaysa veya ayrıntılı tile henüz yüklenmemişse çağıran bu iki durumu ayırt edebilmeli. Yürünebilir mesh yüzeyi ve engel için sorgu türü/yönü açıkça seçilir. Mevcut araç yüzey sorgusu kendi sözleşmesini sürdürür.
- **Üretim.** Bugün `build/worldBuild.ts` zemin ve boya → landmark düzleme → yollar ve yerleşim planı → yol/sokak spline'ları → bina tabanları → doğal toprak aktarımı → son zemindeki yerleşimler sırasını kullanır. Önerilen ekleme, makro şekil ve bilinen su/koruma alanlarından sonra, yol seçimi öncesinde meso deformasyon, sınırlı erozyon ve engel adaylarıdır. Yollar adayların footprint'ini görür. Yol ve pad işlemlerinden sonra etkilenen alanda eğim, boya ve ankraj yeniden hesaplanır. Üst üste gelen oluşum daraltılır veya elenir. Tile/global harita, yerleşimler ve collider aynı son geometriyi kullanır.
- **Kalıcılık.** Seed, profil sürümü, elle yapılan boya/sculpt/spline değişiklikleri ve üretilmiş varlık kimlikleri izlenebilir olmalı. Erozyonun son yüksekliği terrain tile'ına yazılır. Türetilebilir analiz alanları için ek kalıcı raster ancak yeniden üretim maliyeti gerektirirse seçilir. Yeniden üretimde değişen bölgeler önceden gösterilir ve kullanıcı düzenlemeleri mevcut kayıt işlemi içinde tekrar uygulanır. Eski bir level'daki düzenlemenin kökeni bilinmiyorsa o alanı korumak ilk tercih olur.
- **Görsel veri.** Render katmanı aynı dünya noktasından bileşik renk, normal ve pürüzlülük okur. İlk denemede yüzey tile'ı kaybolduğunda mevcut terrain materyali görüntüyü sürdürür. Önbellek yeniden kurulabilir. Yerleşim, fizik ve kaydedilen oyun durumu GPU sayfasının varlığına bağlı olamaz. WES'in canlı kar/ıslaklığı ve Faz 8'in araç izleri kendi güncelleme hızlarında bileşime katılır.

#### Uygulama paketleri ve kabul

Her kutu ayrı incelenebilir bir teslimattır. İlk görsel inceleme TGE.2'de, birleşik MVP kararı TGE.6'da yapılır. TGE.3, TGE.1'den sonra yüzey prototipinden bağımsız ilerleyebilir.

| Faz ve bağımlılık | Teslim ve etkilenen sistem | Kapatma ölçütü |
|---|---|---|
| [x] **TGE.0 · Referans ve bütçe** — başlangıç | World Builder ile sabit seed'li 1 km Coast ve iç kesimde Valley/Meadow çalışma kopyası seç. Tohum, brief, kamera rotası, GPU, profil, çözünürlük ve sürümü kaydet. Kıyıda genel, yaya ve tile sınırı pozlarını; vadide kaya ve kök yakın planını çek. | Aynı brief ikinci üretimde aynı tile/yerleşim özetini verir. Çıplak ve örtülü pozlar tekrar çekilebilir. Aşağıdaki ölçüm tablosunda başlangıç değerleri ve hedef cihazın kabul bütçeleri kayıtlıdır. |
| [x] **TGE.1 · Yüzey ve profil sözleşmesi** — 0 | Brief normalizasyonu, World Builder paketi, terrain sorguları ve debug görünümünü bağla. İlk tüketiciler otomatik kaya/toprak boyası ve yerleşim dışlama maskesi. Profil/seed alt akışı, metre cinsinden koordinatlar ve değişen alanın sınırı ortak olsun. | Eski brief fixture'ı aynı baytları verir. Yeni brief editör ve CLI'da aynı adayları ve ağırlıkları üretir. Tile sınırının iki yanında, cache boşken ve kamera taşındığında CPU sorgusu tutarlıdır. |
| [x] **TGE.2 · İlk görsel kesit** — 1 | Mevcut yamaçta eğime göre kaya/toprak geçişini üret. Aynı bileşik yüzeyi küçük bir tile önbelleğinden bir kayanın temas bandına ve bir çayır öbeğinin köküne uygula. Statik katmanlar için renk/normal/pürüzlülük, spline veya stamp ve elle boyanın işlem sırasını Landscape Paint'te görünür kıl. | Aynı pozda açık/kapalı çekimle kaya üst yüzeyinin ayrıntısı, tabandaki geçiş ve kökten uca azalan ton görülür. Fırça veya spline yalnız etkilenen tile, komşu kenar ve gerekli mip'leri yeniler. Geç gelen eski iş son düzenlemeyi ezmez. Undo/redo, kaydet/aç ve Play aynı boyayı gösterir. |
| [x] **TGE.3 · Çıplak arazide meso şekiller** — 1 | `briefTerrain`, makro koruma bantları ve preview üzerinden ilk iki operatörü ekle: yönlü doğal seki ve drenaja uyan yarıntı. Adayın footprint'i, düşüş yönü, geçiş genişliği ve önceliği metreyle tanımlanır. Çok dar oluşum elenir. Çözünürlük altı görsel detay materyale, yürünebilir fiziksel çıkıntı mesh'e gider. | Aynı landform, cover ve seed'de nötr ile seçili karakterin farkı propsuz/bitkisiz yakın ve genel pozda okunur. Preview ve build oluşum merkezlerini eşler. Ortak tile köşeleri aynı yükseklikte, su yatağı ve korunan alanlar geçerlidir. |
| [x] **TGE.4 · Bölgesel erozyon ve jeolojik boya** — 2, 3 | Fırça çekirdeğini komşu örnekleriyle sınırlı bölgede build sırasında dene. Termal aşınma ile başla, hidrolik modu aynı bütçede ayrıca ölç. Aşınma ve yamaç ayağında birikim verisini mevcut cover rollerine aktar. Yol, taban, kıyı ve elle boya önceliğini son zeminde uygula. | İkinci üretimin yükseklik ve ağırlık özetleri aynı. Tile kenarından geçen yarıntıda kırık yok. Birikim görülen alanın boya ve eğim kesitleri açıklanabiliyor. Sekiz katmanı dolu cover, kıyı yatağı, yol yüzeyi ve bina tabanları kontrol sahnesinde doğru. |
| [x] **TGE.5 · Dört yapısal kaya ailesi** — 3, 4 | Önce outcrop ve cliff face, ardından ledge ve shelf. Kaya üreticisinden uygun LOD/bütçe parçalarını kullan. Falezde kesit sürekliliği, platformda ayak basılabilir üst yüzey üret. Öneri: kararlı kimlikli statik model yerleşimi, paylaşılan materyal ve basitleştirilmiş collider. Planlama öncesi footprint ile son zemindeki mesh ankrajı ayrı uygulanır. | Dört aile düzenlenebilir ve kayıt sonrası aynı yerde açılır. Karakter platformda durur, falez geçişi engeller. Kenarda raycast, render ve collider eşleşir. Tile/hücre yükle-boşalt ve LOD geçişinde çift collider, yüzen kaya veya açıklık oluşmaz. Draw, üçgen ve fizik belleği kaydedilir. |
| [x] **TGE.6 · Kayalık kıyı MVP ve editör teslimi** — 2–5 | 1 km Coast'ta falez → kaya platformu → korunaklı koy geçişi kur. World Builder'da karakter/profil/yoğunluk, seed ve çıplak arazi önizlemesi; Landscape'te koruma, birikim, boya ve footprint görünümü sun. CLI aynı brief'i üretir. Göl kıyısı, nehir şevi, PG8 çayırı ve yol/pad kesişimini ayrı regresyon noktalarında denetle. | Kıyı aynı pozlarda çıplak ve örtülü olarak kullanıcı görsel kabulünü alır. Oyuncu kıyı rotasını tamamlar. Önizleme, editör, Play ve yeniden açılan level'da şekiller ve elle düzenlenmiş alanlar eşleşir. Göl habitat bölgeleri, nehir yatağı ve deniz seviyesiyle kesişimler tutarlı. Performans TGE.0 bütçelerinde. |
| [x] **TGE.7 · Koşullu ölçek deneyi** — 2 ve 6 ölçümleri | Büyük **iç arazi** rotasında klasik materyal ile basit tile cache'i karşılaştır. Hedef kalitede bütçe aşımı sayfa yerleşimine bağlanabiliyorsa ve kullanıcı onaylarsa runtime VT prototipini aynı rotaya ekle. | Bellek, gecikme ve kalite sonuçlarıyla mevcut yolu sürdürme, basit cache'i kullanma veya VT'ye geçme kararı kaydedilir. Disk/ağdan hazır sayfa akışı (SVT) ayrıca gerçek paket boyutu ve I/O darboğazı gerektirir. |

#### TGE.7 sonucu · 12 Aralık 2026

Kod `506d4025` ile girdi, kullanıcı classic / cache çekimlerini ve kararı kabul etti. Deney, arazinin kendisinin TGE.2 yüzey önbelleğini okumasını klasik materyalle karşılaştırır. Dev anahtarı `?terrainSurface=` üç varyantı derler:

- `classic`: bugünkü bileşim.
- `cache`: önbelleğin kapsadığı yerde bileşim atlanır. Kapsam dışında ya da sayfa eksikse açık gradyanla örneklenen klasik bileşime düşer.
- `bound`: doku okumayan alt sınır. Hiçbir önbellek ya da VT, gölgelemede bundan fazlasını kazandıramaz.

Üretim yolu değişmez.

Sahne 4 km Valley / Meadow'dur: tohum 37687, Terraced kumtaşı v5, köy, yol, bir göl ve bir nehir, yedi boya katmanı. Rota yerde 10 m/s ile 20 sn, 30 m yükseklikte 25 m/s ile 40 sn uçuş ve 1,5 km ışınlanmadan oluşur. Ölçüm 1080p High ve 1440p Ultra, başlıklı WebGPU, RTX 3060, serbest kare hızında alındı. Değerler rotanın bütünüdür:

| 1080p High | Kare ort. / p95 (ms) | GPU ort. (ms) | Işınlanmada dolma |
|---|---|---:|---:|
| Örtülü, classic | 14,0 / 30,7 | 7,93 | 587 ms |
| Örtülü, cache | ≈ classic | 7,97 | 734 ms |
| Örtülü, bound | ≈ classic | 6,83 | 547 ms |
| Çıplak, classic / cache / bound | 7,2 / 10,4 (classic) | 5,29 / 5,26 / 4,34 | 394 / 446 / 336 ms |

- **GPU.** Cache klasik yola göre ±0,04 ms içinde kaldı, kazanç yok. Sayfa tablosu ve bilineer yükleme, atlanan katman okumalarını yiyor; uçuşta ekranın büyük kısmı 128 m'lik kapsamın dışında. Gölgelemenin bütün payı (bound farkı) ~1 ms'dir. 1440p Ultra örtülü uçuşta GPU 14,6 / 14,3 ms (classic / cache) ölçüldü.
- **Kalite.** Beş pozda (yakın, orta, uzak, genel, kaya) cache, klasik görüntüden PSNR 38–58 dB ile ayrılır. Ancak çıplak yakın ve orta pozda keskinlik 0,84 / 0,80'e düşer: 6,25 cm'lik önbellek texeli katman dokularının ayrıntısını taşımaz.
- **Bellek ve gecikme.** Önbellek her iki yolda 40 MiB'tır, çünkü kaya ve bitki tüketicileri için zaten yerleşiktir. Fırçadan görüntüye 2 kare (~50 ms). Cache'in ışınlanma sonrası dolması 100–150 ms daha uzun.
- **Bütçe.** Örtülü 4 km dünyada kare p95 bütçeyi aşar (30,7 > 16,6 ms), ortalama sınırdadır (14,0). GPU 8 ms'de kalırken aşım bound varyantında da sürer. Sebep arazi yüzeyi değil CPU tarafıdır (çizim, foliage, akış).
- **Üretim.** 4 km dünyanın üretimi 21 dakika sürdü (1 km Valley 5,7 sn).

Karar (kullanıcı onayı, 12 Aralık): mevcut yol sürer. Önbellek arazinin ana gölgelemesine bağlanmaz, kaya ve bitki tüketicilerinde kalır. VT prototipi kurulmaz: bütçe aşımı sayfa yerleşimine bağlanamıyor ve gölgelemenin bütün payı ~1 ms. SVT için gerekçe yok, çünkü arazi döşenen katman dokuları ve 2 m boya ağırlıklarıyla çiziliyor ve benzersiz yüksek çözünürlüklü yüzey içeriği yok. 4 km örtülü dünyadaki CPU kaynaklı p95 aşımı ve üretim süresi bu kutunun dışında, ayrı iş adaylarıdır.

Ölçüm ve çekim: `node tests/smoke/tge/scale.mjs` (`--reuse <klasör>`, `--shots-only`, `--budget`), kayıt `render-refs/runs/2026-12-12T10-15-32-147Z-tge7-scale.json`, karşılaştırmalar `render-refs/candidates/tge7-*.png`.

#### TGE.6 sonucu · 12 Aralık 2026

Kod `2bfb9107` ile girdi, kullanıcı çıplak / örtülü çekimleri kabul etti. Jeolojinin beşinci sürümü Coast dünyasının kıyısını falez, kaya platformu, koy ve kumsal kesimlerine böler. Yeni dünyalar `granite-v5` ve `layered-sandstone-v5` profillerini kullanır. v1–v4 dünyalar ve kıyısı olmayan v5 dünyalar aynı baytları verir.

Kullanıcı kararları (12 Aralık): Landscape'in jeoloji görünümü üretimde yazılan kalıcı analiz rasterını okur; kıyıda TGE.5'in 9 m falez modülleri kullanılır; kesimlerin sırası ve uzunluğu tohum ve profilden gelir, brief'e alan girmez.

- **Kıyı şekli.** Kesimler makro arazi ve su planından sonra, nehir ve göl oyulmadan önce uygulanır. Her dünyada haritanın içinde en az bir tam falez → platform → koy geçişi vardır. Falez sudan ~9 m dik yükselir, sırt arkadaki arazi ona yetişene kadar aynı seviyede kalır. Platform deniz üstünde ~1 m, ~28 m geniştir ve arkasında bayır vardır. Koy kıyı çizgisini 55 m içeri alır, iki yanındaki kayalık kesimler boynuz oluşturur. Kesimler arası geçiş yürünebilir bir iniştir. Nehir ağzı yalnız koy ya da kumsala düşer; köy ve yollar kıyı mesafelerini korur.
- **Kaya parçaları.** Falezin dibinde modül sıraları, platformun kıyı kenarında ledge basamakları, koy boynuzlarında outcrop'lar. Kıyı bandı kaya boyalıdır, bitki ve dağınık kaya almaz; yüzey sorgusu kesimin türünü ve kayalık bandı bildirir.
- **Editör.** World Builder'da Geology Density, çıplak önizleme ve kıyı kesimi katmanı. Landscape'te Geology görünümü: Protection, Deposition, Paint, Footprint. Analiz rasterı (`<ad>.geology.bin`, 4 m, aşınma / birikim ve koruma) üretim anına aittir; sonradan yapılan sculpt onu güncellemez. CLI aynı brief'i üretir.

Ölçüm: 1080p, başlıklı WebGPU, RTX 3060. Kıyı rotası (falez sırtı → iniş → platform → koy) gerçek çarpışma yüzeyleriyle 0,5 m arayla yürütüldü: zemin her noktada var, engel yok, en büyük basamak 0,22 m, en dik eğim 20°. TGE.0 rotasında örtülü kıyı:

| Sahne | Kare ort. / p95 (ms) | GPU (ms) | Draw medyanı | Çarpışma parçası / üçgen | Fizik belleği | Üretim |
|---|---|---:|---:|---|---:|---:|
| Coast, TGE.5 (v4) | 10,4 / 12,5 | 5,9 | 55 | 112 / 13.530 | 1,4 MB | 2,2 sn |
| Coast, TGE.6 (v5) | 11,4 / 13,2 | 6,5 | 95 | 195 / 23.938 | 2,4 MB | 2,7 sn |

Kontrol sahnesinde (köy, çıkış yolları, göl, nehir) göl habitat bölgeleri v4 ile aynı, nehir ağzı koya / kumsala düşer; iç kesim çayırı %0,7 değişti, kayalık bantta bitki yok.

Bilinen sınırlar: çizimle çarpışma farkı TGE.5'teki gibi ledge kenarlarında 18–20 cm, bir falez uç parçasında tek noktada 56 cm. TGE.6'dan önce var olan bir sorun bulundu: World Builder dünyası editörde WebGL2 kipinde çizilince bir shader 17 vertex özniteliği ister (WebGL2 sınırı 16); gerçek WebGPU etkilenmez, ayrı iştir.

Doğrulama: etkilenen 111 dosyada 778 test, tip, varlık ve katman kapıları, World Builder ve Landscape Paint editör smoke'ları. Çekim, rota, parça ve maliyet: `tests/smoke/tge/coast.mjs` (Coast ile birlikte kaldırıldı; `--budget` bütçeyi zorlar). Elle düzenlenmiş dünyanın editör → Play → yeniden açılış eşleşmesi otomatik denetlenmedi.

#### TGE.5 sonucu · 11 Aralık 2026

Kod `585d882b` (outcrop, falez) ve `4e02c5f1` (ledge, shelf) ile girdi, kullanıcı çekimleri kabul etti. Jeolojinin dördüncü sürümü v3 arazisinin üstüne dört kaya ailesini yerleştirir. Yeni dünyalar `granite-v4` ve `layered-sandstone-v4` profillerini kullanır. v1–v3 dünyaların çıktısı değişmez; v4 artık yayımlanmıştır ve değiştirilmez.

- **Parça seti.** Her aile starter paketindeki kaya tariflerinden gelir. Parçalar kararlı kimlikli statik modeldir ve Outliner'da oluşum başına bir klasörde durur.
- **Çarpışma.** Modelin meta dosyasındaki sade üçgen ağı: dik yüzler ve düz üstler. Karakter platforma çıkar, falez yolu keser.
- **Yüzey sorgusu.** Arazi yüksekliğini verir ve kayanın altında kalan noktayı oluşumun adıyla işaretler; orada bitki yetişmez.
- **Yerleşim.** Parçalar planlanan zeminde seçilir, son zeminde yeniden sınanır; uymayan parça düşer. Yol, taban ve su korunur. Shelf'in arkası toprağa gömülür; kaya boyası ve oluşum kutusu toprak çizgisinde biter.

Yerleşen parçalar ve kayasız v3 dünyasına göre en yüksek ek yük (1080p, başlıklı WebGPU, sahne başına 17–21 poz):

| Sahne | Falez | Outcrop | Ledge | Shelf | Ek draw | Ek GPU | Ek CPU | Çarpışma üçgeni | Fizik belleği | Üretim (v3 / v4) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Coast | 43 | 27 | 32 | 10 | 188 | 0,7 ms | 2,5 ms | 13.530 | 1,4 MB | 1,9 / 2,2 sn |
| Valley | 87 | 10 | 36 | 13 | 62 | 0,7 ms | 1,1 ms | 25.964 | 2,6 MB | 3,5 / 5,7 sn |
| Control | 31 | 16 | 20 | 2 | 205 | 0,7 ms | 5,2 ms | 8.124 | 0,8 MB | 4,5 / 5,0 sn |

Üç hücre boşaltma / yükleme turunda çarpışma parçaları ve GPU kaynak sayıları sabit kaldı.

Bilinen sınırlar: çizimle çarpışma farkı shelf'te en çok 4 cm, ledge'in aşınmış kenarlarında birkaç noktada 18–22 cm, bazı falez sol uçlarında tek noktada 66 cm. Draw artışı parça çeşidi, hücre ve gölge kaskadı başına ayrı batch'ten gelir; TGE.6 bütçesinde yeniden bakılır.

Doğrulama: etkilenen 102 dosyada 689 test ve tip denetimi. Çekim, kenar ve maliyet ölçümü `tests/smoke/tge/formations.mjs`.

#### TGE.4 sonucu · 11 Aralık 2026

Kod `d7e36237` ile girdi, kullanıcı önce / sonra çekimlerini kabul etti. Jeolojinin üçüncü sürümü, v2'nin şekillerini aynı tohumla kurar ve çevrelerini termal erozyonla aşındırır. Yeni dünyalar `granite-v3` ve `layered-sandstone-v3` profillerini kullanır. v1, v2 ve jeolojisiz dünyaların çıktısı değişmez.

- **Erozyon.** 16 iterasyon, yalnız seki ve yarıntı bölgesinde. Su, yol, taban ve yerleşim çevresinde etki sıfıra iner. Komşu örnek payı sayesinde sonuç, bölgenin parçalanışına bağlı değildir.
- **Boya.** Aşınan yer kayaya, yamaç dibindeki yumuşak eğimli birikim toprağa döner. Dokuzuncu katman yoktur. Boya yol ve tabanlardan sonra, son zeminin eğimiyle sürülür. Yol ya da tabanın zemini 0,5 m'den çok değiştirdiği yere sürülmez.
- **Elle düzenleme.** Erozyon yalnız üretimde uygulanır; sonradan yapılan boya ve sculpt korunur.

Hidrolik erozyon alınmadı. Aynı bölgede 32 iterasyonda termal 0,13 / 0,40 sn (Coast / Valley), hidrolik 0,78 / 0,86 sn sürdü. Hidrolik 10–13 m'ye kadar kazdı, toprağı korumadı ve TGE.3'ün sekilerini sildi. Coast'ta sonucu bölgenin parçalanışına göre değişti.

1 km'de üretim süresi erozyonsuz / erozyonlu: Coast 1,6 / 1,8 sn, Valley 2,3 / 4,0 sn, kontrol sahnesi 3,9 / 4,3 sn. 2 km'den büyük dünyada ölçülmedi; bu boyutta önizleme erozyonu göstermez.

Doğrulama: World Builder, terrain ve `tools/world` testleri (80 dosya, 523 test). İkinci üretimin eşitliği, tile kenarını aşan yarıntı ve sekiz katmanlı kontrol sahnesi bu testlerdedir. Çekimler `tests/smoke/tge/erosion.mjs` ile alınır.

#### TGE.2 sonucu · 10 Aralık 2026

Kullanıcı açık / kapalı çekimleri kabul etti.

- **Katman kenarı** (`14e22213`). Boya katmanının `transition` ayarı kenarı gürültüyle kırar, yanına ikinci bir katmanın bandını koyar. Yeni dünyalarda kaya kenarında toprak çıkar. Landscape Paint kenarı düzenler ve yüzeyin işlem sırasını gösterir.
- **Yüzey önbelleği** (`59eb6c0d`). Kamera çevresinde 64 m ve 256 m'lik iki seviye, statik boyayı (renk, pürüzlülük, normal, yükseklik) sayfa sayfa saklar. Düzenleme yalnız dokunduğu sayfaları yeniler. `high` ve `ultra` 1024, `medium` 512 texel, `low` kapalı; yalnız WebGPU.
- **Tüketiciler** (`cdd58c2b`). Materyalin Ground Blend grubu kaya tabanını zemine, foliage türünün Ground Tint'i çim kökünü zemin rengine yaklaştırır. Starter kayaları, çimleri ve çayır bitkileri kullanır. Jeoloji v2 dünyalarında yamaç kayaları alt kenarları zemine değene kadar gömülür.

Valley'de 1080p High GPU medyanı, önbellek kapalı / açık: kaya pozu 1,64 / 1,77 ms, kök pozu 3,21 / 3,28 ms. Duran kamera 30 karede hiç sayfa çizmedi, bir fırça darbesi yalnız dokunduğu 10 sayfayı yeniledi. `high`'ta önbellek 40 MiB. Açık / kapalı çekimler ve ölçüm: `tests/smoke/tge/surface.mjs`.

#### TGE.3 sonucu · 10 Aralık 2026

Kod `fce74432` ile girdi, kullanıcı karşılaştırma çekimlerini kabul etti. İki operatör makro arazi ve sudan sonra, yol, taban ve yerleşimden önce çalışır:

- **Seki.** Yamacı geniş katman kuşaklarına böler. Basamaklar süzülmüş yüksekliği izler, katmanlar yer yer zayıflayıp kopar. Yalnız profildeki eğim aralığında oluşur.
- **Yarıntı.** Sekili zeminde su akışını hesaplar, su toplanan hatları oyar. Kollar ana hatta yatak düzeyinde birleşir, hat aşağı indikçe genişler.

Su, yol, taban, yerleşim, vadi tabanı ve plaj çevresinde etki sıfıra iner. Arazi aralığına göre çok dar kalan yarıntı üretilmez. Yeni dünyalar `granite-v2` ve `layered-sandstone-v2` profillerini kullanır. v1 profilli ve jeolojisiz dünyalar aynı baytları verir.

Doğrulama: World Builder, terrain ve `tools/world` testleri (86 dosya, 580 test) ile editörün World Builder senaryoları geçti. Önizleme ile build aynı şekilleri üretir, ortak tile kenarları eşittir. Nötr / jeoloji karşılaştırma çekimleri `tests/smoke/tge/landforms.mjs` ile alınır.

#### TGE.1 sonucu · 10 Aralık 2026

Brief'in isteğe bağlı `geology` alanı karakteri (Rugged / Terraced), profil dosyasını, profil ve üretici sürümünü, istenirse yoğunluğu taşır. Alan yoksa eski brief aynı baytları verir. Granit ve katmanlı kumtaşı profilleri World Builder paketindedir. Üretilen adaylar terrain tanımına (`def.geology`) yazılır. Önizleme, editör ve CLI aynı planı ve aynı boya örgüsünü kullanır. `createTerrainSurfaceQuery` dünya noktasından yükseklik, normal, katman ağırlığı, jeoloji etkisi ve yerleşim dışlamasını verir; arazi dışı ile yüklenmemiş tile'ı ayırır. Arazi editörde taşınınca jeoloji de taşınır (`eda84b08`). Jeolojili üretim varsayılan olarak ayrı bir level'a yapılır, elle düzenlenmiş kaynak level'a dokunmaz.

Doğrulama: `tools/world`, terrain sorgusu ve World Builder testleri (35 dosya, 224 test) ve editördeki TGE.1 senaryosu geçti. Sorgunun çalışma anındaki tüketicileri TGE.2 ve sonrasındadır.

#### TGE.0 referans ölçümü · 3 Aralık 2026

Motor `762feb3ec11f`, three `0.187.0`, Chrome `157.0.8103.81`, RTX 3060 12 GB (sürücü 610.60). İki dünya da 1 km, 2 m örnek aralığı, 8 × 8 tile ve Meadow örtüsü kullanır. Coast batıya açılır ve tohumu 1203'tür. Valley'nin tohumu 37687'dir. İki brief'te yerleşim, göl ve nehir sayısı sıfırdır. İlk üretim ve aynı brief'ten yeniden üretim Coast'ta 2,11 / 2,37 sn, Valley'de 2,43 / 2,63 sn sürdü. Bu süreler proje açılışı ve dosyaların yazımını da içerir. İki üretimde tile, global harita, yerleşim ve foliage kuralı SHA-256 özetleri eşleşti. Coast'ta 40, Valley'de 154 nesne yerleşimi var. Örtülü ve çıplak kopyaların diskteki 65'er arazi dosyası bire bir aynı.

Başlıklı gerçek WebGPU, 1920 × 1080 High, DPR 1, uyarlamalı kalite kapalı, serbest kare hızı. Dünya ışığı üreticinin sabit güneş/gökyüzü ayarıdır. Her görünümde 10 sn ısınmadan sonra kamera 15 sn'de dünya X yönünde 60 m ilerledi. Tablodaki GPU süresi 120 karelik kayan GPU sürelerinin ortalamasıdır. Draw değeri medyandır. GPU bellek tepesi, sayfanın açılışından itibaren texture ve buffer tanımlarından hesaplanır. Hazır süresi, gezinme başlangıcından canvas'ın hazır sinyaline kadardır ve tarayıcı/sürücü önbelleklerinden etkilenir.

| Sahne | Hazır (sn) | Kare ort. / medyan / p95 / p99 (ms) | GPU (ms) | Draw | JS heap medyan / GPU tepe (MiB) |
|---|---:|---|---:|---:|---:|
| Coast örtülü | 8,92 | 5,77 / 5,30 / 8,50 / 11,50 | 2,56 | 23 | 384 / 366 |
| Coast çıplak | 2,26 | 4,12 / 3,90 / 5,30 / 10,10 | 2,61 | 6 | 147 / 250 |
| Valley örtülü | 6,03 | 5,16 / 4,90 / 7,00 / 9,40 | 2,35 | 100 | 412 / 375 |
| Valley çıplak | 1,71 | 2,30 / 2,30 / 3,00 / 3,70 | 1,91 | 4 | 117 / 203 |

TGE karşılaştırmalarında bu cihaz ve rota için mevcut 1080p arazi bütçesi kullanılır: ortalama ≤ 14 ms, p95 ≤ 16,6 ms. Dört görünüm de bu koşulu sağladı. p99, tahsis ve hazır süreleri sonraki fazlar için karşılaştırma değerleridir. Her görünüm için bir rota ölçüldü. Yeni yüzey bileşimi ve editörde fırça gecikmesi TGE.2'de ayrıca ölçülür.

Altı kamera pozu örtülü ve çıplak olarak çekildi. Kıyıda geniş ve düz kumsal, vadide gri kayanın çayırla keskin birleşimi ve taban otunun seyrek göründüğü bir bölge sonraki fazlar için görsel başlangıçtır. Vadi rotasının yüksekliği örnek aralığı boyunca denetlendi. Kök yakın planı üreticinin yerleştirdiği `MeadowBaseGrass_31` öbeğini hedefler. Yerel kayıtta `.forge-cache/tge/baseline-WnQ858/generation.json` brief'leri, özetleri ve pozları; aynı klasördeki `capture-2026-12-03T18-00-42-404Z/` ölçüm JSON'unu, 12 PNG'yi ve `karsilastirma.jpg` görselini içerir.

Tekrar için depo kökünde `node tests/smoke/tge/prepare.mjs`, ardından `node tests/smoke/tge/capture.mjs <hazırlanan-klasör>` çalıştırılır. Her hazırlık yeni bir çalışma kopyası oluşturur. [Üretim ve determinizm denetimi](../../tests/smoke/tge/prepare.mjs) · [Sabit kamera pozları](../../tests/smoke/tge/poses.mjs) · [WebGPU ölçümü](../../tests/smoke/tge/capture.mjs)

#### Ölçüm, risk ve ileri kapsam

| İnceleme | Uygulama ve karar |
|---|---|
| Adil karşılaştırma | `measure:terrain` ve `measure:world-builder` düzeneklerini kullan. Aynı seed, materyal, rota, gün saati ve görüntü kalitesinde 1080p High, DPR 1 ile ölç. Gerekirse 1440p ekle. Üretim süresi, ilk çizim, kare medyan/p95/p99, GPU geçiş süreleri, draw, CPU/GPU kaynak tahsisi ve fırçadan görüntüye gecikmeyi ayrı yaz. GPU tahsisi tahmindir. Görsel kabul başlıklı gerçek WebGPU'dadır. |
| Önbellek kararı | Yakın yürüyüş, hızlı geçiş, teleport, sahneyi kapat/aç ve cihaz geri kazanımı için bekleyen iş, hit/miss, eviction, yerleşik sayfa ve boşaltılan baytları izle. Renk uzayı, normal kodlaması ve kategorik ID'nin filtresiz okunmasını sınır/mip görüntülerinde denetle. WebGL2 yolunda mevcut materyalle açılışı doğrula. |
| GPU yetenekleri | Kurulu three kaynaklarında `TextureNode.level/grad`, `DataArrayTexture` ve `StorageTexture` var. TGE.2'de seçilen formatı, bağlama sayısını, dizi katmanını, mip üretimini ve okuma/yazma geçişlerini gerçek adaptörde dene. TGE.7 açılırsa terrain/mip/x/y anahtarı, sayfa tablosu, fiziksel havuz, sabit kaba mip, kenar payı, sürüm kontrollü yayınlama ve kare başı aktarım bütçesi prototipe girer. Önce kamera istekleri kullanılır, GPU feedback ancak eksikliği ölçülürse eklenir. |
| Komşu planlar | Faz 5a/5d arazi ve editör temelini, 5c ve [bitki/prop planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md) model/LOD yolunu sağlar. [PG8](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md) ve [PLE](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md) mevcut maske ve habitatların sahibidir. [Nehir](ForgeWebGPU_Procedural_River_Ecosystem.md) ve [okyanus](ForgeWebGPU_Procedural_Ocean_Ecosystem.md) ileride aynı semantik alanları okuyabilir. Faz 7 su görünümü, Faz W hava ve Faz 8 tekerlek deformasyonu kendi kaynaklarına bağlıdır. Model × materyal × görünüm maliyeti [draw bütçesi](LAYERED_DRAW_BUDGET_PLAN.md) ile değerlendirilir. |
| Ölçek ve geri dönüş | Pilot, `oceanWorldSizeSupported` sınırları içindedir (Coast/Island 1–2 km). Global spacing düşürme, her tile için tam çözünürlükte analiz saklama veya cover'a dokuzuncu katman ekleme planlanmaz. Profil kapalıyken eski üretim, cache bütçeyi aşarsa mevcut materyal kullanılabilir. |
| Onay bekleyen kararlar | TGE.0 pilotu iki 1 km sahne ve yerel RTX 3060 üzerinde yürütüldü. TGE.1 öncesi profilin paket/brief sahipliği, şema ve elle düzenlemelerin yeniden üretimdeki önceliği; TGE.5 öncesi aktör/asset temsili, collider sahipliği ve çok yüzeyli sorgu davranışı kararlaştırıldı ([TGE.5 sonucu](#tge5-sonucu--11-aralık-2026)). TGE.6 öncesi kalıcı erozyon maskesi kararı verildi: üretim anının analiz rasterı ([TGE.6 sonucu](#tge6-sonucu--12-aralık-2026)). Format, tile/border boyutu, kalıcı erozyon maskesi ihtiyacı ve VT seçimi prototip/ölçümle kesinleşir. |
| MVP sonrası | Plato/kanyon/havza, buzul/rüzgâr/karst profilleri, deniz sütunu, bazalt sütunları ve doğal kemer kullanıcı seçimiyle genişletilebilir. Gerçek sarkıt kaya çıkıntısı ve mağara girişi için alt/üst yüzey sorgusu, terrain açıklığı ve collider sürekliliği birlikte kanıtlanmalı. Yeni bitki/prop üretimi, su shader'ı ve voxel dünyası bu teslimatın dışında kalır. |

### TGE sonrası doğal arazi ve sahil

**12 Aralık 2026 · Uygulama önerisi.** TGE.0–TGE.7 kapalı kalır. [Araştırma ve ölçümler](../research/worldbuilder-naturalness/README.md) · [11 görsel karşılaştırma](../research/worldbuilder-naturalness/index.html) · [Kıyı kesitleri](../research/worldbuilder-naturalness/kiyi-kesitleri.svg)

İlk hedef, yürüyüş boyunca kayalık bir çayırın çalılığa ve orman açıklığına dönüşmesi. İkinci hedef Coast’ta kesintisiz kumlu sahil ve değişken kumullar, Island’ın korunaklı koyunda ise suya inen kayalık bir burun görmek. Başarıyı aynı kamerada oluşan fark ve başka tohumlarda tekrarlanması belirler. Parça sayısı, değişen alan ve bitki yoğunluğu karşılaştırmayı açıklayan ölçümlerdir.

**Görsel etki sırası** yamaç ve örtünün birlikte üretilmesi, yakın zeminin ölçeği ve ayrıntısı, kıyı kesitlerinin çeşitlenmesi. Önce karşılaştırma koşullarını sabitle. İlk iki çalışmayı aynı arazide birbirinden bağımsız dene. Kıyı geometrisi kendi başlangıç kaydı hazır olunca çalışılabilir. Son aşamada yalnız görsel karşılaştırmada kazanan değişiklikleri birleştir.

#### Sabit sahneler

| Sahne | Üretim ve kamera | Hangi soruyu yanıtlıyor? |
|---|---|---|
| Hills 91 | 1 km, Meadow, Forest High, Rugged, Granite v5, profil yoğunluğu (açık değer gönderme). Yaklaşık 150 m yürüyüş, başlangıç, orta ve son durak. | `terrain/example-1.jpg` içindeki kayalık çayırdan `terrain/example-2.jpg` içindeki açıklığa doğal geçiş var mı? |
| Hills 1 ve 1203 | Aynı seçimler. İlk tohumda ayar tamamlanana kadar bu iki tohumu ayır. Her birinde aynı seçim kuralıyla rota ve üç sıradan bakış belirle. | Elle müdahale veya özel bir kadraj olmadan aynı nitelik sürüyor mu? |
| Valley 37687 | Terraced, katmanlı kumtaşı, Meadow. 1 ve 4 km’de aynı materyal örneğini, kamera yüksekliğini, eğimi ve metre işaretini eşleştir. Ayrıca TGE.7 yakın pozunu koru. | Dünya büyürken doku ve taş tanelerinin fiziksel boyu değişiyor mu? |
| Coast 1203 | 1 km, batı, Meadow, Rugged, Granite v5. İlk falez, platform, koy ve açık plaj. Denizden, burun üstünden, kıyı boyunca ve su hizasından bak. | Başlangıçtaki falez ve platformun yerinde kayasız plaj sürüyor mu? Koy ve açık plaj tek renkte ayrılıyor mu? |
| Coast 91 ve diğer kontroller | Control yüksek dağ, köy, çıkış yolu, göl ve nehir içerir. CoastTerraced 1203, Island ve eski brief’leri de koru. | Yeni düzen su ağzını, geçişleri, diğer profilleri veya eski dünyaları bozuyor mu? |

Hills ve Coast ana sahnelerinde yükseklik Medium, yerleşim yok, yol seçimi `between`, nehir ve göl yok. Aksi yazılmadıkça diğer yoğunluklar Medium. Referans adları yerel `Referans Görseller` klasörüne göre verildi. Pano yerel görsellere ve önceki TGE çekimlerine bağlı. Yeni başlangıç çekimleri güncel paketlerle alınır.

#### Uygulama sırası ve görsel kararlar

- [x] **1 · Karşılaştırmayı sabitle.** [TGE çekim yardımcıları](../../tests/smoke/tge/shared.mjs) ile geçici starter kopyasında Hills 91 ve Coast 1203 üret. Aynı brief’in ikinci üretiminde tile, global harita, oluşum ve bitki kuralı özetlerini karşılaştır. Eksik model veya yer tutucu varsa kayda geçir ve görsel kıyastan önce çöz. Brief, sürüm, içerik özetleri, kamera konumları, bakış yönleri, görüş açısı, ışık, hava ve kalite ayarlarını kaydet. Devam eden PG çalışmalarında varlıklar değişirse iki tarafı da aynı içerikle çek.
  - Rotayı değişiklikten önce seç. Yaya çekiminde X/Z ve yön aynı kalır, göz yüksekliği yürünebilir yüzeyden 1,65 m olur. Sabit dış kameralarda konum aynı kalır. Orta uzaklık 20–60 m, genel görünüm 150–300 m. Duraklara ek olarak üç sıradan bakışı değişiklikten önce kaydet.
  - Her ana durakta dört görünüm al. Tek renk yükseklik yüzeyi, boyalı çıplak zemin, yalnız yapısal kayaların eklendiği zemin, tam örtü. Mevcut `writeBareLevel` bütün grupları kaldırır. Kayalı görünüm için yapısal grupları ayrı tut. Aynı üretimin görünüm kopyalarını kullan.
  - **Teslim** konumları kayıtlı önceki görüntüler, yürüyüş klibi, referansla yan yana sayfa ve ölçüm tablosu. Yalnız başlangıç kaydıyla görsel iyileşme kabul edilmez.
  - [12 Aralık başlangıç kaydı](../research/worldbuilder-naturalness/BASELINE.md) · Hills 91 ve Coast 1203 için 21 açı ve iki yürüyüş. İki sahne de uçuşta süre hedefini karşıladı. Yaya rotalarında p95 sırasıyla 33,3 ve 33,5 ms. Görsel karar açık.

- [x] **2 · Önce çıplak yamacı şekillendir.** [Yeryüzü şekilleri](../../src/engine/worldbuilder/geologyLandforms.ts), [drenaj](../../src/engine/worldbuilder/geologyDrainage.ts) ve mevcut sekilerden sırt doğrultusu, akış, yamaç eğriliği ve koruma uzaklığını al. İlk denemede 12–60 m genişliğinde bir omuz, sığ çanak ve yarıntı ağzında açılan birikim eteği oluştur. Yalnız uygun yamaçlarda çalış, arada kesintisiz sakin çayır bırak. Ölçüleri yamaç genişliğine göre dene.
  - 13 Aralık 2026 · [Hills 91 yamaç adayı](../research/worldbuilder-naturalness/HILLS_91_SLOPE.md) kullanıcıdan görsel onay aldı. Aşama 3 aynı yükseklikleri kullanır. Varsayılan üretim değişmedi.
  - [Üretimde](../../src/engine/worldbuilder/build/worldBuild.ts) makro arazi ve su kısıtlarından sonra, yapısal kaya rezervasyonları ve yol seçimi öncesinde uygula. Dünya koordinatlarında hesapla. Sonradan yapılan yol ve bina düzlemelerini yeniden şekillendirme. Değişen eğim, drenaj ve taban kesitlerini denetle.
  - **Karar** tek renk görünümde yaya hizasından sırtın ardı yer yer örtülüyor, orta planda omuz ile çukur ayrışıyor ve yukarıdan yan kol ana oluğa bağlanıyor. Düzenli basamak, yapay hendek, kopuk uç veya tile dikişi varsa örtü eklemeden biçimi düzelt.

- [x] **3 · Kaya, boya ve bitkiyi aynı yamaca bağla.** [Jeoloji boyası](../../src/engine/worldbuilder/geologySurface.ts), [oluşumlar](../../src/engine/worldbuilder/geologyFormations.ts) ve [örtü](../../src/engine/worldbuilder/groundCover.ts) için açık kaya, ince topraklı omuz, birikim eteği ve korunaklı çukur ağırlıklarını ortak hesapla. Bunları yaklaşık uygunluk değerleri olarak kullan. İlk denemede geçici tut. Kaya doğrultusunu sırtla ilişkilendir. Bazı uçları toprağa göm. Ayak izinin dışında kısa ot, çalı ve genç ağaç kümelerine farklı geçiş genişlikleri ver. Yol ve tabanlardan sonra etkilenen yerde eğimi, oturan kayayı ve boyayı yeniden denetle.
  - Aynı tohumda yalnız örtü karışımını değiştiren kontrol ile yamaca bağlı adayı karşılaştır. Hills 91’de ölçülen %33,29 baskın orman zemini ve 103 yapısal modülü başlangıç al. Gerçek üretimdeki değerleri yeniden kaydet. Orman boyası, görünen ağaç örtüsü, modül ve bitki sayılarını ayrı yaz. Sayılar belirgin ayrışırsa eşit bütçeli karşılaştırma da göster.
  - 13 Aralık 2026 · Kullanıcı [Hills 91 kaya, boya ve örtü adayını](../research/worldbuilder-naturalness/HILLS_91_COVER.md) şimdilik kabul etti. Aşama 4 için tam örtülü `cover-JCJpMa` sabit tutulur. `budget-NVGhjQ` ayrı bir karşılaştırmadır. World Builder içindeki **Natural Hills 91** ön ayarı Aşama 2, 3 ve 4’ü birlikte uygular. Eski brief'ler kendi sürümleriyle üretilir. Yürüyüş kare süresi hedefin üzerinde.
  - **Karar** otlar kapalıyken kaya zeminden çıkıyor, örtü açılınca açıklık çalılarla ormana bağlanıyor. Kaya çevresinde düzenli halka, kopuk oval lekeler ve tüm yüzeyi örten gürültü kabul edilmez. [PG8](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md) ve [PG11](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#pg11) içeriklerini sabit tut.

- [x] **4 · Yakın zemini metreyle ölçekle.** İlk kayıttan sonra 2. ve 3. adımlardan bağımsız denenebilir. [Ölçek hesabını](../../src/render/resources/terrains.ts) koruyarak yalnız deneme kopyalarındaki `lt-meadow`, `lt-earth` ve `lt-rock` için `terrainMetersPerRepeat = 8` ve mevcut UV çarpanlarını dene. Böylece 1 km’deki yaklaşık 10 / 6,96 / 13,33 m ana tekrarlar 4 km’de de korunur. Mevcut kum ve orman tabanı zaten sabit ölçeklidir.
  - İkinci adayda etkin tekrarı çayır ve toprakta 2–4 m, kayada 4–8 m aralığında dene. Ayrı çekimde normal ve pürüzlülük ekle. [Katman bileşimi](../../src/render/materials/terrainComposite.ts), çim kökü ve kaya teması birlikte incelensin. Doku büyüklüğü, uzak tekrar, eğimde uzama ve hareketli kamerada parıldamayı ayrı değerlendir.
  - 13 Aralık 2026 · [Hills 91 yüzey deneyleri](../research/worldbuilder-naturalness/HILLS_91_SURFACE.md) içinde kullanıcı E adayını görsel ilerleme nedeniyle onayladı. Tekrarlar çayırda 3,8 m, toprakta 3,3 m ve kayada 5,4 m. Dik yüzey, kaya teması ve yürüyüş maliyeti açık. E, Natural Hills 91 için [ayrı paket varlıklarına](../../content/packs/worldbuilder/natural-hills) taşındı.
  - **Karar** aynı metre işaretinde tane boyu dünya boyutundan bağımsız kalır. Yakın yüzey ayrışır, uzakta düzenli ızgara oluşmaz. Yeni malzeme kötüleşirse yalnız ölçek düzeltmesini değerlendir. Ortak starter dosyalarını deney sırasında değiştirme.

- [x] **5 · Kıyı boyunca kesiti değiştir.** 13 Aralık kullanıcı kararıyla iki ayrı hedef var. Coast’ta kıyı boyunca kum, sığlık, kesintili kumul, çukur ve geride bitkili yamaç üret. Kıyı kayalarını kaldır. Island’da yalnız korunaklı koyun burun kısmında değişken falez, basamak ve su altına devam eden ana kaya dene. İç koyda kum kalsın. [Aşama 5 raporu](../research/worldbuilder-naturalness/COAST_1203.md) · [Yerel karşılaştırma](../../.forge-cache/tge/littoral-6qMoyu/index.html) · Kullanıcı Coast E ve Island L adaylarını onayladı.
  - World Builder’daki yeni dünyalar doğal yamaç, yüzey, boya ve örtü işlemlerini kullanır. Coast ile beş Island biçimi değişken kumsal ve kumul üretir. Sheltered Bay burnu korunur. `terrainVersion: 3` tüm boyutlar için ortaktır. Önceki kayıtlar değişmez. Yüzey uzaması, blok dizilimi ve yürüyüş maliyeti açık.
  - Önce aynı malzeme ve sabit Ocean ile şekli sınayıp sonra yüzeyi ekle. Kıyıdan 30 m içeride falez kotunu ve %50 kum sınırını ölç. [Başlangıç yöntemiyle](../research/worldbuilder-naturalness/README.md) her tipin orta kesitini −30…+90 m aralığında üst üste çiz. Segment sınırları değişirse hem eski konumlardan hem yeni tip merkezlerinden kesit al.
  - **Karar** Coast 1203’te önceki 12,35–12,38 m’lik duvar ve ortak 62–62,5 m kum sınırı kalkmalı. Geniş açık plaj ile dar kumlu koy özellikle yaya hizasında seçilmeli. Island’da üst çizgi, yarık ve platformlar ana kayaya bağlanmalı. Her iki sahnede su çizgisi ve taban, Coast’ta ayrıca yürüyüş ile nehir ağzı incelenir.

- [x] **5.1 · Kum yüzeyi ve küçük sahil nesneleri.** Coast E üzerinde kuru ve ıslak kum, küçük taşlar, kabuk ve kesintili organik birikimleri ayrı karşılaştır. [Ocean Ecosystem](ForgeWebGPU_Procedural_Ocean_Ecosystem.md) POE-04–06 ve [sahil nesneleri](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#treegen-sahil-nesneleri) ile birlikte ele al.
- [x] **5.2 · Kumul bitki örtüsü.** POE-03 ve POE-05 kapsamında ön ve arka kumullarda ot kümeleri, rüzgâr ve çayıra geçişi dene. Küçük nesne ve bitki maliyetini ayrı ölç. Island L iç koyunda sınırı kontrol et.

  [5.1 ve 5.2 deneyleri](../research/worldbuilder-naturalness/BEACH_1203.md) · [Karşılaştırma](../../.forge-cache/tge/beach-XNt4PD/index.html). E ve L için Aşama 5 geometrisi onaylı. Yürüyüş bütçesi ve önceki görsel eksikler açık. Kullanıcı 5.1 Orta ve 5.2 Tam birleşimini onayladı. World Builder paketi kum yüzeylerini, küçük kıyı nesnelerini ve kumul bitkilerini içerir. Aşama 6 başlamadı.

- [ ] **6 · Birleşik sürümü karşılaştır.** Hills 91 için mevcut, yalnız yamaç ve örtü, yalnız materyal, ikisi birlikte olmak üzere dört sürümü aynı kadrajlarda göster. Ayrı kazanımlar birleşimde kayboluyorsa ilgili adıma geri dön. Hills 1 ve 1203’te aynı ayarları elle düzeltmeden tekrarla. Kıyıda aşağıdaki altı görünümü ayrı değerlendir. Bir tohumda bulunmayan tip için ikinci bir kayıtlı deneme sahnesi kullan. Her kıyıya altı tipi zorla yerleştirme.

#### Sahil için görsel kabul

İlk üç fotoğraf Island korunaklı koy burnu, son iki fotoğraf Coast içindir. Pebble Beach bu aşamada eğim referansıdır. Coast’ta çakıl veya kayalık sahil hedeflenmiyor.

| `ocean` hedefi | Görülecek fark | Bakış |
|---|---|---|
| Akdeniz tipi kayalık kıyı | Uzunlukları farklı iki burun, arada dar kum cebi ve su altında devam eden kayalar | Yüksekten koy bütünü ve burun üzerinden çapraz bakış |
| Cliff Coast | Kesintili tepe çizgisi, düşey yarık, eteğinde kopmuş bloklar | Denizden karşı ve kıyıya paralel |
| Rocky Shore | Dik kaya, kırık platform ve aralıklı taş cepleri | Su hizası ve yürüyüş |
| Pebble Beach | Eğimli ön yüz, çakıl sırtı ve koyu su kenarı | Yakın taş silüeti ve orta mesafede kıyı yayı |
| Doğal kumlu sahil | Ot kümelerini taşıyan alçak sırt, gerisinde çukur | Kıyıya enine, yanal ışıkta |
| Sandy Beach | Sakin geniş yüzey, ince ıslak hat ve otlu arka kıyı | Kıyı boyunca uzun bakış |

Geometri ilk üç önceliğin içinde. Çakıl, kumul otu veya kaya kırığı için gereken yeni model kalitesini ayrıca kaydet. Mevcut içerikle sağlanamayan öğeyi açık bırak. Su rengini, köpüğü veya gün batımını değiştirerek biçim farkı gösterme.

#### Doğrulama ve yayına alma kararı

- **Uyumluluk.** İlk deney geçici proje kopyasında kalır. Legacy, v1–v5 ve kayıtlı dünyalar aynı girdiden aynı çıktıyı vermeli. Yeni davranış için profil sürümü, yeni dünyadaki seçim ve içerik sahipliği geçişten önce kararlaştırılır. Mevcut seçimler ve elle yapılan düzenlemeler sessizce değiştirilmez. 2 m aralık, sekiz boya katmanı ve mevcut yüzey önbelleği korunur. Yeni kalıcı raster, VT, su shader’ı ve genel yoğunluk artışı bu kapsamda yok.
- **Üretim ve editör.** Aynı tohum ve sürümde tekrarlanabilirlik, tile sınırı, su kotu, yol ve bina tabanı koruması, ayağı boşta kalan kaya ve geçişi kapatan collider için ilgili kontrolleri çalıştır. [Önizleme](../../src/engine/worldbuilder/randomWorldPreview.ts) ile son üretimde ana şekil ve bölgeler örtüşmeli. 2 km üstünde önizlemenin erozyonu atladığını hesaba kat. Editör ve CLI aynı brief’i kullansın. Kaydet, aç, Play ve elle düzenleme sonrası geri alma akışını denetle.
- **Ölçüm.** Başlıklı gerçek WebGPU, 1080p High, DPR 1, sabit kalite ve aynı cihaz. 1 km’de TGE.0 ölçüm rotasını yeni yürüyüşten ayrı raporla. Mevcut karşılaştırma bütçesi ortalama ≤14 ms ve p95 ≤16,6 ms. Üretim süresi, CPU, GPU, p99, draw, bellek ve çarpışma sayısını önce ve sonra yaz. 4 km Valley’deki mevcut CPU aşımını ayrıca göster. Bir başarısızlığı diğer sahnelerin ortalamasıyla kapatma.
- **Teslim.** Her aday için referans, önceki görünüm, aday ve ölçüm farkını yan yana sun. Kalan kusurları sahne bazında yaz. Kullanıcı görsel kararından önce kutuları kapatma veya referans görüntüleri değiştirme.

<a id="arazi-yuzeyi"></a>

### Faz Yüzey — World Builder ve Landscape için bölgesel arazi detaylandırma sistemi

**20 Aralık 2026 · Yüzey.0–4a tamamlandı.** İlk görsel iyileştirme orman patikasının aynı virajında üç farkı ayrı ayrı göstermeli. Yandan bakıldığında patikanın sığ çanağı ve banketi seçilmeli. Yukarıdan bakıldığında kenar, ızgaranın yönünden bağımsız olarak virajı izlemeli. Yaya yüksekliğinde sıkışmış toprak, ince çakıl ve orman zemini ayırt edilebilmeli. Geometri, boya ve materyal için ayrı kabul alınır.

**Ortak hedef.** World Builder'ın ürettiği ve Landscape'te elle oluşturulan çok parçalı araziler aynı bölgede geometri ve boya çözünürlüğünü bağımsız seçebilsin. Örneğin bir nehir kıvrımında hem yatak hem çakıl sınırı sıklaşırken, düz bir tarlada yalnız ürün sınırı daha ince boyanabilsin. Maliyet görünür bölge ve değişen sayfalarla sınırlı kalsın.

**Sınırlar.** Mevcut arazi aralığını koru (World Builder'da 2 m). TGE.7'de seçilen klasik gölgeleme ve tek `road` dahil sekiz boya katmanı başlangıç noktasıdır. Materyal yenilemesi altı arazi örtüsünü kapsar. [PRI-K1–K4](PRI_PROCEDURAL_ROADS_PLAN.md) geçerli kalır. Patika arazide oluşur, kaplamalı yolun kendi mesh'i ve çarpışması korunur. Yol çizgileri ve bakım durumları PRI.9'da kalır.

| Grup | Sıra ve bağımlılık | Teslimat |
|---|---|---|
| [A · Ortak altyapı](#yuzey-a) | 0 → 1 → 2 ve 3. Doku üretimi (4) referanslardan sonra başlayabilir. | Üç bölge türünde yükseklik ve boya örnekleri, ilk materyal seti |
| [B · Yol uygulaması](#yuzey-b) | 2, 3 ve 4a → 5 → 6 → 7 → [7b](#yuzey-7b) | Aynı virajın karşılaştırması, sürüş ve maliyet. Bu aşamada yol için kalite seçilir. 7b yol kenarı ve şevi inceltir. |
| [C · Diğer alanlar](#yuzey-c) | 7 → 8–10 (4c ile su), 11–12 (4b ile tarla ve yerleşim), 13 (editör) → 14 | Beş alan uygulaması, kalıcı elle düzenleme ve tümünün aynı dünyada kabulü |

Çözünürlükler ve hata hedefleri deney adaylarıdır. Saklama ve çakışma denemeleri Yüzey.1'de kayıtlı. Her aşamanın teknik sonuçlarını ve görsel kabulünü ayrı izle.

<a id="yuzey-a"></a>

#### Grup A · Ortak altyapı ve materyaller

##### Yüzey.0 · Referans ve ölçüm

- [x] [PRI hazırlığını](../../tests/smoke/pri/prepare.mjs) geçici proje kopyasında kullan. `randomWorldRequest` çıktısında arazi sürümünü doğrula. Brief, tohum, paket sürümü, kamera, güneş, hava ve sürüş rotasını sabitle. Üç PRI sahnesinde `terrainVersion: 3` doğrulandı. Çekim koşulu 16:00, yaz, açık ve kuru hava, 60° FOV, `high`, 1920 × 1080, DPR 1 olarak sabitlendi.
- [x] Aynı noktayı tepeden, yüzeye yakın yandan, yaya ve araç kamerasından çek. Bitkiyi kapatarak çıplak zemini, açarak son görünümü kaydet. Tel kafes, yükseklik profili ve ham boya ağırlığını renkli görüntüden ayrı göster.

| Sahne | İncelenecek kesit | Karşılaştırma |
|---|---|---|
| PriWild · 2 km · tohum 4 | Dar orman patikası, çapraz viraj, orman yolu | Genişlik, çanak, iz, ot sınırı |
| PriVillage · 2 km · tohum 2 | Köy girişi, kavşak, köprü ucu, tarlalar arasındaki beton yerel yol | Banket, avlu ve döşeme birleşimi |
| PriMountains · 2 km · tohum 2 | Eğimli viraj, kazı ve dolgu | Şev, hendek, havada kalan veya zemine gömülen kenar |
| Kontrollü düz arazi · SurfaceFlat | 1,5 m patika, tile sınırı, yol dışı kontrol noktası, FarmTrack | Açı ve konuma bağlı boya hatası, kesit, maliyet, iki iz arası çim |
| World Builder kullanmayan test arazisi | Aynı tile sınırını kesen eğri, çokgen ve fırça darbesi | Üç kaynakta eş konum, örtüşme, silme ve geri alma |

**19 Aralık 2026 · Referans kaydı.** [Ölçüm komutları](../../tests/smoke/yuzey/prepare.mjs) yeni bir PRI koşusunda çalışır. `.forge-cache/pri/yuzey0-1219/` altında `surface.json` kaynak commit'i (`e71055b5`), brief ve paketlerin SHA-256 değerlerini, tohumları, 18 kesitin X/Z koordinatlarını, kamera pozlarını ve PRI sürüş rotalarını içerir. `sections/index.json` her kesitin taban ızgarasına, yükseklik profiline ve ham boya ağırlıklarına bağlanır. PriVillage tohum 2'de `track` yok. Tarlalar arasındaki `ConcreteRoad` incelendi ve iki izli yol için SurfaceFlat'ta `FarmTrack` modülünden ek örnek oluşturuldu.

`controls.json` içindeki 2 m taban ölçümleri iki adet 231 kesitlik tarama (0–45° arası 7 açı, 2 m boyunca 33 konum) içerir. 1,5 m patika için `%50` boya sınırları arasındaki genişlik şu şekilde değişti.

| Boya geçişi | Hedef | Ölçülen aralık | Ortalama mutlak hata |
|---|---:|---:|---:|
| 1 m | 2,50 m | 1,69–3,63 m | 34,83 cm |
| 25 cm | 1,75 m | 0–2,83 m | 59,63 cm |

Dar geçişte 30 kesitte ağırlık %50'ye ulaşmadı (genişlik 0 sayıldı). İki kontrol arazisinde kaydet–aç sonrasında tile sınırındaki 65 sırada yükseklik ve sekiz katmanın ağırlıkları eşleşti. SurfaceManual'da silgi, kaya boyasını taban çayırına aktardı. Geri Al silgiden önceki ağırlıkları tam geri getirdi. Eğri, çokgen ve fırça dizisinin Geri Al ve Yinele işlemlerinde iki tile'ın verileri tam eşleşti. Spline silme yalnız spline tanımını kaldırdı. Çokgen ve fırça için bağımsız silinebilir kaynak henüz yok.

**Görsel referans.** Yerel koşunun `index.html` galerisinde 33 konumda bitki açık ve kapalı çiftler, beş canlı arazi tel kafesi ve 18 kesitin üçer grafiği var. Her sahnenin ilk kesiti dört açıdan, diğerleri tepeden çekildi. Bitki kapatıldığında aynı sistemin dağıttığı kayalar da gizlenir. Chrome WebGPU (NVIDIA Ampere) üzerinde 71 PNG doğrulandı. Sahne kayıtlarındaki tarayıcı ve kaynak hata sayıları sıfır. Three.js ve bitki çizim mesafesi uyarıları çekim kayıtlarında duruyor. Sonraki karşılaştırmada ayrı PRI kopyasını `--reference=.forge-cache/pri/yuzey0-1219` ile hazırla. Araç kamerası sabit bir bakış. Sürüş, maliyet ve yeni görünümün kabulü sonraki adımlarda.

**Mevcut görünümde izlenecek noktalar.** PriWild `trail-bend` merkezinde (X −124,78 m / Z −368,62 m) tepe görünümünü ağaçlar örtüyor. Örtü kaldırıldığında patika sınırı yer yer silik, yandan çanak ve banket güç seçiliyor. PriVillage köprü ucunda kaplama ile tabliye arasında toprak şeridi görünüyor. PriMountains kazı ve dolgu merkezlerinin yol öncesi doğal kota göre farkları −4,161 m ve +4,155 m. Bu iki değer yükseklik hatası ölçüsü olarak kullanılmaz.

**Kabul.** Her sahne için kesit koordinatları ve önceki görünüm yeniden üretilebilir. Eksik yol türünü sabit bir ek örnekle tamamla. Mevcut kusurları ayrı kaydet.

##### Yüzey.1 · Bölge tanımı, çakışmalar ve kalıcı veri

| Kaynak | Girdi | İlk küçük örnek |
|---|---|---|
| Spline | Merkez çizgisi, değişken genişlik, boyuna kot ve enkesit | Yol virajı ve altından geçen dere |
| Çokgen (Polygon) | Kapalı sınır, iç ve dış mesafe, geçiş genişliği, hedef yüzey | Bir kenarı eğimli tarla ve bina tabanı |
| Fırça (Brush) | Dünya konumu, yarıçap, güç, düşüş eğrisi, işlem ve seçili katman | İki tile'a taşan boya ve tek taraflı yükseltme |

- [x] Ortak sorguyu tanımla. Her bölge kararlı kimlik, kaynak ve sürüm, etki sınırı, geçiş mesafesi ve ayrı geometri / boya aralığı taşısın. Dünya X/Z noktasında etki payını, hedef kotu veya yükseklik farkını ve değişen katman ağırlıklarını döndür. Temel aralığı koruyan kanalın verisini değiştirme.
- [x] Bölgeyi kestiği tile ve sayfalarla ilişkilendir. Taşıma, silme ve genişlik değişiminde eski ve yeni sınırları geçiş payıyla birlikte yenile. Aynı girdiden editörde, CLI'da ve Play'de aynı örnekleri üret.
- [x] Çözünürlük ve içerik önceliğini ayır. Örtüşmede kanal başına gereken en ince aralığı dene. İçerik için aşağıdaki örnekleri iki farklı yükleme sırasıyla çalıştır. Eşitlikleri kararlı kimlikle çöz. Bir kaynak kaldırıldığında altındaki yüzeyi geri getir.

| Kesişim | Sınanacak davranış |
|---|---|
| Köprü ve nehir | Açıklık boyunca yatak ve su sürer. Yol tesviyesi yalnız bağlantı uçlarında işler. |
| Nehir ve göl | Birleşimde ortak kot ve kesintisiz taban geçişi. Aynı yatağı iki kez oyma. |
| Tarla, yol ve bina | Tarla dolgusu taşıt yüzeyini veya temeli değiştirmez. Girişte yol ve avlu kotu buluşur. |
| Elle düzenleme ve yeniden üretim | Boya ve kot değişikliklerini ayrı koru. Dayanak yüzey değiştiğinde çakışmayı göster, kullanıcının çalışmasını sessizce silme. |

- [x] Üretilebilen veriyi, elle yapılan değişiklikleri ve geçici çizim sayfalarını ayır. Fırça işlem geçmişi ile yalnız değişen hücreleri tutan sürümlü veriyi dosya boyutu, yükleme, geri alma ve yeniden üretim açısından karşılaştır. [Arazi kayıt oturumunun](../../src/engine/terrain/terrainEditSession.ts) revizyon ve çakışma denetimini koru. Biçim kararını Yüzey.13'e bırakma.
- [x] Eski dünyada kaynak eksikse kaydedilmiş yükseklik ve ağırlıkları kullan. Aynı yolun hem temel veride hem ayrıntı katmanında uygulanmasını önle. Geçiş denemesini kopyada yap, önceki sürüme dönüşü doğrula.

**Kabul.** Üç örnek tile sınırında aynı sonucu verir. Kaynak yükleme sırası sonucu değiştirmez. Yalnız boya kotu, yalnız kot boyayı değiştirmez. Elle düzenleme kaydet–aç ve yeniden üretimden sonra korunur veya çözülecek çakışma olarak gösterilir.

**19 Aralık 2026 · Yüzey.1 teknik kontrolü.** [Bölge sorgusunu](../../src/engine/terrain/regionalTerrain.ts) yalnız çağıran kullanır. [16 test](../../src/engine/terrain/regionalTerrain.test.ts) dört dosyada iki yükleme sırasını, kısmi örtüşmeleri, tek komşu bellekteyken ortak sınırı ve değişen sayfaları kapsar. Köprü açıklığında yolun kot ve boya etkisi yok. Nehir ve göl aynı yatağı paylaşınca tek kot geçişi uygulanır. Testte tarla, avlu, yol, temel sırasıyla artan öncelik kullanır. Bu sıra ölçüm örneğine aittir.

[Geçiş deneyi](../../tests/smoke/yuzey/regions.mjs) için `node tests/smoke/yuzey/regions.mjs .forge-cache/pri/yuzey0-1219` komutu SurfaceFlat'i yeni bir dizine kopyalar. X=0 sınırında ve ±25 cm'de üç kaynak için toplam dokuz örnekte Node, WebGPU editöründeki gerçek düzenleme oturumu ve Play'deki yüklü tile'lar aynı kot, ağırlık, etki sayısı ve örnek aralıklarını verdi. Kayıtlı patika ikinci kez uygulanmadı. Bölgeler kaldırıldığında özgün örnekler geri geldi. Dünyayı yeniden açınca dosya özetleri ve örnekler aynı kaldı. Yerel kayıt `.forge-cache/yuzey1-nRnXkb/regions.json`. Deney CPU sorgusunu çağırır. Çizim, fizik ve oyun dosyası biçimi değişmedi.

**Kayıt seçimi.** Sürümlü [fırça geçmişi](../../src/engine/terrain/surfaceEdits.ts) kimlik ve geri alma sırasını korur, farklı aralıkta yeniden örneklenebilir. Yalnız değişen hücreler özellikle aynı noktada çok sayıda darbede küçük ve hızlı, ancak kimlikleri taşımaz. Bunlar ileride gerekirse geçici önbellek olabilir. Elle yapılan değişikliklerin kaydı denemede proje dışında. Canlı kayıt bağlantısı Yüzey.13'te yapılacak.

[Depolama deneyi](../../tests/smoke/yuzey/storage.mjs) için `node tests/smoke/yuzey/storage.mjs`. Her hücrede **geçmiş / seyrek hücre** sırası kullanıldı. 0,5 m aralıklı 257 × 129 örnek, sekiz katman, üç ısınma ve 11 koşunun ortancası. Yükleme sıcak dosya okumasını ve uygulamayı içerir. Yeniden üretim sütunu kot değiştiğinde boyanın tekrar uygulanmasını ölçer.

| Darbeler | Boyut (bayt) | Yükleme (ms) | Son darbeyi geri alma (ms) | Yeniden üretim (ms) |
|---|---:|---:|---:|---:|
| Sınırda 2 | 379 / 8.525 | 1,326 / 0,521 | 0,428 / 0,019 | 0,386 / 0,060 |
| Yol boyunca 32 | 5.098 / 71.407 | 4,850 / 0,691 | 0,199 / 0,010 | 2,536 / 0,181 |
| Üst üste 96 | 15.074 / 1.067 | 1,432 / 0,399 | 0,454 / 0,006 | 0,479 / 0,006 |

Seyrek kayıtta son darbeyi geri almak için ayrıca sırasıyla 3.663, 2.607 ve 526 bayt gerekti. İki biçimdeki çıktı ızgaraları eşleşti. Yerel sonuçlar `.forge-cache/yuzey-storage-A1cWhu/report.json`. Bu süreler küçük veri denemesine ait. Dünya üretimi ve kare maliyeti ayrıca ölçülecek.

##### Yüzey.2 · Bölgesel geometri ve gerçek yükseklik ayrıntısı

- [x] [Arazi LOD seçicisini](../../src/engine/terrain/terrainLod.ts) birden fazla bölgenin etki alanıyla çalıştır. Tüm bölgeleri saran tek bir dikdörtgen yerine parça bazında kesişim sorgula. 2 m temelde 1 m, 50 cm ve 25 cm aralıkları karşılaştır. Farklı temel aralıklarda erişilebilen en ince seviyeyi raporla.
- [x] Yeni noktalarda kaynak profilden yükseklik farkı hesapla. Sabit su yatağı geometrisi, kar ve tekerlek izleriyle birlikte dene. Yer değiştirme sınırlarını görünürlük ve gölge hesabına kat. Normalleri ayrıntılı yüzeyden türet.
- [x] Komşu parçaların seviyelerini ve dış kenar geçişlerini eşleştir. Dar bir koridor, içi geniş çokgen ve tek fırça darbesinde değişen üçgen sayısını, etki alanı dışında kalan ek geometriyi ve kamera hareketindeki kot farkını ölç.

**Kabul.** Yakın alanda tanımlı kesite göre düşey sapma için ilk hedef p95 ≤ 2 cm. Sınırda çatlak ve ani sıçrama yok. Kamera geri döndüğünde yüzey aynı. Yalnız boya isteyen bölge ek üçgen üretmiyor. Sürüş kabulü Yüzey.6'da yapılır.

**19 Aralık 2026 · Yüzey.2 teknik kontrolü.** [CPU ölçümü](../../tests/smoke/yuzey/geometry.mjs) için `node tests/smoke/yuzey/geometry.mjs`. İki tile'lık düz arazinin taban aralığı 2 m. Her satırda sonuçlar **1 m / 50 cm / 25 cm** sırasıyla verildi. Hata hesabı, kaynağın geçişi dahil etki alanında ve merkezin 24 m çevresindeki 8.192 ızgara dışı noktayı kullanır.

| Kaynak | p95 düşey hata (cm) | Gönderilen ek üçgen | Etki alanı dışındaki ek yüzey üçgeni |
|---|---:|---:|---:|
| 2,4 m patika | 4,843 / 1,669 / 0,545 | 30.720 / 92.160 / 276.480 | 23.322 / 64.872 / 141.209 |
| Eğimli çokgen | 0,811 / 0,181 / 0,048 | 15.360 / 107.520 / 314.880 | 6.777 / 55.130 / 100.143 |
| Tek yükseltme darbesi | 0,917 / 0,231 / 0,054 | 15.360 / 61.440 / 92.160 | 12.026 / 48.166 / 70.370 |
| Yalnız boya | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

Tabanda 20.480 üçgen gönderildi. Gönderim sayısı kenar perdelerini ve sıfır alanlı üçgenleri içerir. Dış alan sütunu bunları çıkarır ve yüzey üçgenlerini ağırlık merkezine göre sınıflandırır. Özellikle küçük fırçada fazladan geometrinin büyük bölümü etki alanı dışında kalıyor. Ayrık 25 cm ve 1 m kaynaklar arasındaki boşluk 2 m kaldı. Üç alt seviyede 0,5 / 1 / 2 / 4 / 8 m tabanlardan sırasıyla 6,25 / 12,5 / 25 / 50 / 100 cm aralığa ulaşıldı.

**Geçişler.** Her koşuda 545 kamera konumu ve 128 kot sondası kullanıldı. Ölçülen ortak kenarlarda, seçim değiştiğinde aynı kamera konumundaki iki geometri arasında ve dönüşte tekrarlanan 272 konumda kot farkı sıfırdı. 32–48 m arasında ayrıntı kademeli azalırken kameranın 1 m hareketi başına en büyük kot değişimi patikada 2,65 cm, çokgende 11,19 cm, fırçada 4,16 cm oldu.

**Gerçek WebGPU.** [GPU kontrolü](../../tests/smoke/yuzey/geometryGpu.mjs) için `node tests/smoke/yuzey/geometryGpu.mjs .forge-cache/pri/yuzey0-1219`. Chrome, High, NVIDIA Ampere, geçici SurfaceFlat kopyası. 16 × 16 m alanın her metresinde 16 piksel örneklendi. Etki alanı içindeki p95 hata patikada 3,53 / 1,68 / 0,59 cm, çokgenin düzleminde 0,05 / 0,05 / 0,05 cm, fırçada 0,76 / 0,22 / 0,07 cm oldu. CPU taraması ayrıca çokgenin dış geçişini kapsıyor. 50 cm, bu üç örneğin tamamında 2 cm hedefini tutan en seyrek aday. Patikanın bu aralıktaki tekil en büyük GPU hatası 4,52 cm.

Birleşik denemede sabit yatak bölgesinin 50 cm aralığı korundu. Kar ve iki yapay tekerlek izinin ölçülen en büyük kot etkileri sırasıyla 40,63 ve 8,79 cm oldu. 80 × 80 m yakın ve uzak ölçümlerde açık piksel kalmadı. Kamera geri geldiğinde yükseklikler aynıydı. Azalma bandındaki 12,5 cm kamera adımı en fazla 3,42 mm fark üretti ve dönüş farkı sıfırdı. GPU ile çizilen üçgenin CPU hesabı arasındaki en büyük fark 0,57 mm'nin altında kaldı. Bu deney isteğe bağlı çizim yolunu doğrular. Yol üretimi, gerçek araç sürüşü ve performans kabulü Yüzey.5–7'de kalır.

##### Yüzey.3 · Bölgesel yüksek çözünürlüklü boya

- [x] Maskeyi spline mesafesinden, çokgen sınırından veya saklanan fırça verisinden örnekle. 2 m temel örneklemeyi 50, 25 ve 12,5 cm ile aynı geometride karşılaştır. İlk adayda kamerayı izleyen 64 / 128 / 256 m genişliğindeki alanları sırasıyla 12,5 / 25 / 50 cm aralıkla örnekle.
- [x] [Yüzey sayfalarının](../../src/engine/terrain/terrainSurfacePages.ts) dünya koordinatlarına sabitleme ve kısmi güncelleme yaklaşımını dene. Yalnız giren veya düzenlenen bölgeleri yenile. Hazır olmayan ve uzak bölgelerde mevcut boyaya yumuşak dön. Sınır örneklerini komşu sayfayla eşleştir.
- [x] Yüzey.1'deki kaynak sırasıyla katman paylarını birleştir. Etkilenmeyen katmanların kendi aralarındaki oranı koru ve toplamı normalize et. Tam kapatılan katmanı silme, geri alma ve uzaklaşıp dönme örneklerinde denetle.

**Kabul.** Gürültü kapalıyken 1,5 m gövde ve iki yanda 1 m geçiş için %50 boya sınırları arası hedef 2,50 m. 0–45° arasında 7 açı ve 2 m boyunca 33 konumda ortalama mutlak genişlik hatası ≤ 2 cm hedefle. Geçişi 25 cm'ye indirerek aynı deneyi 1,75 m hedef genişlikle tekrarla. Çokgen ve fırça sınırlarını bilinen eğriyle karşılaştır. Hareket halinde sayfa dikişi ve çift kenar yok.

**19 Aralık 2026 · Yüzey.3 CPU ölçümü.** [Boya taraması](../../tests/smoke/yuzey/paint.mjs) için `node tests/smoke/yuzey/paint.mjs`. Her aralık ve geçiş için 231 kesit ölçüldü. Patika sütunları ortalama mutlak genişlik hatasını, çokgen ve fırça sütunları 33'er noktadaki en büyük sınır hatasını santimetre olarak verir.

| Örnek aralığı | Patika, 1 m geçiş | Patika, 25 cm geçiş | Çokgen | Fırça |
|---|---:|---:|---:|---:|
| 2 m | 34,84 | 59,59 | 75,38 | 75,43 |
| 50 cm | 0,94 | 9,69 | 7,70 | 2,99 |
| 25 cm | 0,09 | 1,54 | 0,90 | 0,73 |
| 12,5 cm | 0,02 | 0,21 | 0,11 | 0,23 |

2 m tabanda dar geçişli patikanın 25 kesiti %50 ağırlığa ulaşmadı. Bölgesel aralıklarda bütün kesitlerde tek boya şeridi ölçüldü. 25 cm iki patika hedefini de karşılayan en seyrek aday. Yakın pencere 12,5 cm olarak denendi. Yol kalite profili Yüzey.7'de seçilecek.

**Gerçek WebGPU.** [GPU kontrolü](../../tests/smoke/yuzey/paintGpu.mjs) için `node tests/smoke/yuzey/paintGpu.mjs .forge-cache/pri/yuzey0-1219`. Chrome, NVIDIA Ampere, High ve iki tile'lı SurfaceFlat kopyası. Her iki çizimde 32 arazi parçası kullanıldı. 25 cm geçişli patikanın 128 kesitinde ortalama genişlik hatası **0,29 cm**, ortak sayfa ve tile sınırındaki iki kesit arasındaki genişlik farkı **0,71 mm** oldu. Her kesitte iki %50 geçişi ölçüldü. Geçiş bandında 12,5 cm kamera adımı en fazla 0,61 yüzde puanı ağırlık farkı üretti.

Kameranın bir yakın sayfa sütunu ilerlemesi 192 sayfanın sekizini yeniledi ve bir GPU dilimi yükledi. Çokgen eklenince on sayfa yenilendi. Çokgenin merkezinde yol payı 0, kaya payı 1 oldu. Fırça silgisi kaya payını ölçüm noktasında 0,086'ya düşürdü. Silgiyi geri alma, çokgeni kaldırma, uzaklaşıp dönme ve tüm bölgeleri temizleme karşılaştırmalarında beklenen ağırlıklar birebir eşleşti. Yüklenmemiş taban ağırlıklarını bekleyen sayfaların tile geri geldiğinde yenilendiği odaklı testte doğrulandı. Kod `TerrainView.setSurfaceRegions` ile çağrılır. Üretilen patikaya bağlama Yüzey.5'te, saklanan fırça darbelerine bağlama Yüzey.13'te yapılacak.

##### Yüzey.4 · Arazi dokularını yeniden üretme

**4a öncesi referans.** Altı [arazi örtüsü](../../content/packs/worldbuilder/covers/) `road` katmanında [M_Terrain_PathGround](../../content/packs/worldbuilder/roads/M_Terrain_PathGround.material.json) üzerinden [starter lt-earth](../../content/packs/starter/starter-content/Materials/lt-earth.material.json) renk dokusunu **3 m** aralıkla kullanıyordu. World Builder v3, doğal toprak ve çayır için [natural-hills](../../content/packs/worldbuilder/natural-hills/) materyallerini atıyordu.

**Yüzey.4a doku ölçeği.** 2 km'lik PriWild'de eski yol materyali dünya genişliğine göre hesaplanan tekrar sınırı nedeniyle 13,91 m aralıkla döşeniyordu. Aynı virajda 4,5, 3 ve 2 m aralıklar gerçek WebGPU'da karşılaştırıldı. 3 m aralıkta çakıl yaya yüksekliğinde seçiliyor ve uzak bakışta iri taş lekeleri küçülüyor. PriWild'de çayır 3,8 m, orman zemini 1,6 m, kaya 5,4 m, doğal toprak 3,3 m ve dere yatağı 2,4 m aralık kullanıyor. Yeni materyal setlerini mevcut ölçeğe göre değerlendir.

| Sıra | Üretilecek yüzeyler | Ayırt edici ayrıntı |
|---|---|---|
| 4a · İlk kesit | Sıkışmış yol tabanı, doğal toprak, orman zemini, çayır | İnce çakıl, toprak topakları, yaprak ve kısa ot dipleri |
| 4b · Arazi aileleri | Kaya ve kırıntı, bozkır, tarla, çayır çeşitleri | Tabaka yönü, kuru kökler, sürüm ve örtü geçişleri |
| 4c · Su ve iklim | Dere yatağı, sahil ve çöl kumu, kar | Taş boyu, tane, rüzgâr izi ve kar pürüzü |
| 4d · Dik yüzey | Yol dışındaki bütün katmanlar, yeni doku yok | Yarma ve kayalıkta uzamayan doku |

- [x] Altı örtü için katmanları, önceki materyalleri ve yeni setleri eşleştir. Ortak 4a setlerini tekilleştir.
- [x] 4a için gölgesiz temel renk (sRGB), aynı ayrıntıyla hizalı normal ve pürüzlülük (doğrusal) üret. Metre başına ölçeği, kaynak ve lisansı, üretim yöntemini, sürümü ve varlık kimliğini kaydet. Görünür doku kaynağında PRI-K4'ü izle.
- [x] 4a için 1K ve 2K adayları [doku dizisinin](../../src/render/materials/terrainLayerArray.ts) 2048 sınırı içinde karşılaştır. Pürüzlülüğün renk dokusunun alfa kanalına doğru aktarıldığını doğrula. Dizi boyutu değiştiğinde bütün katmanların bellek maliyetini ölç.
- [x] 4a materyallerini kuru ve ıslak zeminde karşılaştır. Kullanıcı 20 Aralık 2026'da dört yüzeyin 1K sürümünü görsel olarak onayladı.
- [ ] 4a'nın sahne değerlendirmesinde kabul edilen ölçek ve renk aralığıyla 4b–4c'yi üret. Aynı haritaları, gerekiyorsa mikro normal ve yükseklik kaynağını hazırla. Her yeni sette 4a'nın kaynak, kimlik, çözünürlük, bellek ve görsel denetimlerini tekrarla.

- [x] [4d · Dik yüzeyde yandan izdüşüm.](#yuzey-4d) Uygulandı ve ölçüldü. Kullanıcı 27 Aralık 2026'da görsel olarak kabul etti.

**Kabul.** Her sette 4 × 4 döşeme, eğik ışık, yaya yakın planı ve uzak eğimli bakış incelenir. Dikiş, gömülü ışık, ters kabartı, ölçek sıçraması ve belirgin tekrar yok. Kuru ve ıslak karşılaştırma ile varlık denetimi kaydedilir.

**20 Aralık 2026 · Katman eşlemesi.** “Tümü” `forest`, `meadow`, `farmland`, `steppe`, `desert` ve `alpine` örtülerini kapsar. İlk dört satırdaki [4a materyalleri](../../content/packs/worldbuilder/surfaces/) ortaktır. 4b ve 4c satırları planlanan değişikliklerdir.

| Örtü | Katman | 4a öncesi materyal | Yeni set ve tekrar aralığı |
|---|---|---|---|
| Tümü | `road` | M_Terrain_PathGround | 4a · PathGround · 3 m |
| Tümü | `dirt` | starter lt-earth, v3'te natural-hills lt-earth | 4a · Earth · 3,3 m |
| Tümü | `forest` | `forest` örtüsünde M_ForestFloor, diğerlerinde M_Grass | 4a · ForestFloor · 1,6 m |
| Tümü ve ayrıca `meadow` örtüsündeki adalar | `meadow`, `meadow-islands` | starter lt-meadow, v3'te natural-hills lt-meadow | 4a · Meadow · 3,8 m |
| Tümü | `rock` | starter lt-rock, v3'te natural-hills lt-rock | 4b · Kaya ve kırıntı |
| `steppe`, `farmland` | `steppe`, `field-gold` | Düz renk | 4b · Bozkır ve tarla |
| Tümü | `riverbed` | M_Sand_Dry | 4c · Dere yatağı |
| Okyanus içeren dünyalar | `seabed`, boş kanala göre `swash` ve `drift` | M_SeabedSand, [doğal sahilde](../../src/engine/worldbuilder/build/beach.ts) grain, wet ve drift | 4c · Sahil kumu |
| `desert`, `alpine` | `sand`, `snow` | M_Sand_Dry, lt-snow | 4c · Çöl kumu ve kar |

**Üretim.** [Kaynaklar, ölçekler ve yeniden üretim komutu](../../tools/terrain-surfaces/README.md) dört setin de 1K ve 2K sürümlerini kapsar. Starter'da aynı yüzeylerin üç haritası da özgün 2K çözünürlükte bulunmadığı için [Poly Haven CC0](https://polyhaven.com/license) taramaları kullanıldı. [Üretici](../../tools/terrain-surfaces/bake.ts) normal yönünü iki eksende yükseklik haritasıyla karşılaştırır. Yükseklik oyuna eklenmez. 1K paket ve 2K karşılaştırma kopyası aynı materyal kimliklerini kullanır. İkinci kopya yalnız `.forge-cache/yuzey/materials/2048/` altındadır.

**Kayıt davranışı.** [World Builder v3](../../src/engine/worldbuilder/build/worldBuild.ts) dört seti örtüden, kayayı `HILLS_MATERIALS` tablosundan alır. `naturalHills` denemelerinde bu tablo çayır, çayır adaları ve toprak için de geçerlidir. Kayıtlı level açıldığında kendi materyal kimlikleri korunur. Aynı brief'i güncel paketle yeniden üretmek yeni örtü seçimlerini uygular.

**4a dizi ölçümü.** [WebGPU denetimi](../../tests/smoke/yuzey/textureArrays.mjs) için `node tests/smoke/yuzey/textureArrays.mjs`. Altı iç kara örtüsünün tüm katmanları ve hava sisteminin kar dilimi dahil. 1K adayda kar dokusu renk dizisini 1254 × 1254'e büyütür, normal dizisi 1024 × 1024 kalır. 2K adayda ikisi de 2048 × 2048 olur. CPU sütunu iki dizinin taban piksel tamponlarının toplamıdır. GPU sütunu WebGPU doku tanımlarından hesaplanan tüm mip seviyelerinin RGBA8 yüküdür. Kaynak dokular, sürücü ek yükü ve sahnenin diğer kaynakları bu sayılara dahil değildir.

| İç kara örtüleri | Renk / normal dilimleri | 1K CPU / GPU (MiB) | 2K CPU / GPU (MiB) |
|---|---:|---:|---:|
| forest, farmland, steppe, alpine | 7 / 6 | 65,99 / 87,97 | 208 / 277,33 |
| meadow, desert | 8 / 7 | 75,99 / 101,30 | 240 / 320,00 |

Renk ve alfa bir arada sınandı. Her setin kendi çözünürlüğünde RGB baytları korundu ve pürüzlülük haritasının yeşil kanalı alfayla eşleşti. İki aday toplam 20.971.520 piksel kapsar. Ayrıca 1254'e büyütülen dilimlerde kenarlar dahil 900 örnek bağımsız çift doğrusal hesapla karşılaştırıldı. Ayrıntılı kayıt `.forge-cache/yuzey/arrays/texture-arrays.json` içindedir.

**4a görsel karşılaştırma yöntemi.** [Çekim betiği](../../tests/smoke/yuzey/materialGpu.mjs) bir Yüzey.0 koşusundaki PriWild ve SurfaceFlat sahnelerini geçici projeye kopyalar. `node tests/smoke/yuzey/materialGpu.mjs .forge-cache/pri/yuzey0-1219` önceki 3 m yol materyaliyle referansı, ardından 1K ve 2K adaylarını çeker. [Galeri betiğine](../../tests/smoke/yuzey/materialReview.mjs) sıra ile bu üç çıktı klasörünü ver. SurfaceFlat'ta her seti tek başına incelemek için bitki ve orman rengi yamaları kapalıdır. PriWild'de aynı viraj, bitkiler ve boya korunur. Her kamerada yüzey ıslaklığı 0 ve 1 olarak denenir. Eğik ışıkta saat 17.15, diğer çekimlerde 16.00'dır.

**4a sonucu ve kabul sınırı.** NVIDIA Ampere üzerinde Chrome WebGPU, `high`, 1920 × 1080 ve DPR 1 ile 120 görüntü karşılaştırıldı. Yerel galeri `.forge-cache/yuzey/material-review/review-0lbBzR/index.html`. Üç koşuda kamera, ışık ve ortam değerleri eşleşti. İlk denemede çakıl ve toprak şeritleri yerel kontrast ve geniş ölçekli normal eğimi dengelenerek azaltıldı. Orman zeminindeki açık dalın yeri dört kaynak haritada aynı yaprak bölgesiyle kapatıldı. Son değişiklikte iki çözünürlükte orman zemini ve PriWild yeniden çekildi. Değişmeyen üç setin 48 görüntüsü kaynak özetleri denetlenerek korundu.

Yaya bakışında çakıl ve toprak topakları seçiliyor. Orman zemini önceki sürümden daha koyu. Düz alanda 4 × 4 döşemede dikiş veya ters kabartı görülmedi. Uzak ve eğimli, tek katmanlı orman zemininde hafif tekrar seçilebiliyor. PriWild'de ağaç gölgesi ve mevcut boya patika sınırını yer yer gizliyor. Bu çekim yalnız materyal değişimini gösterir. Yol şekli ve boya birleşimi Yüzey.5'te değerlendirilecek.

**Paket seçimi 1K.** 2K en çok eğik ışıkta çok yakından ek ayrıntı verdi. Kuru uzak bakışta dört yüzeyin merkezindeki 512 × 288 pikselde iki çözünürlük arasındaki ortalama mutlak parlaklık farkı 255 üzerinden 0,80–1,12 oldu. 2K dizi yükü yaklaşık 3,15 katına çıkıyor. On iki doku dosyası 1K'da 15,91 MiB, 2K'da 66,18 MiB. Dört odaklı World Builder testi ve `npm run verify:assets` geçti (1.575 varlık, 0 hata).

<a id="yuzey-4d"></a>

**27 Aralık 2026 · 4d dik yüzeyde yandan izdüşüm (`9226820b`).** Katmanlar yalnız tepeden döşendiği için doku, eğim arttıkça düşey çizgilere uzuyordu (45°'de 1,4 kat, 75°'de 3,9 kat). Kusur Hills 91, Yüzey.8 ve PRI.10'da açık bırakılmıştı.

- **Yöntem.** Piksel, dünya eksenlerindeki üç bakıştan normaline en yakın ikisini okur ([terrainSteepProjection.ts](../../src/render/materials/terrainSteepProjection.ts)). Yaklaşık 30°'nin altında yalnız tepeden bakış kalır, 48°'den sonra yan bakışlar geçerlidir. Normal haritanın yönü zeminin teğet çerçevesine çevrilir. Üç bakışlı sürüm aynı görünüyordu, gölgelendirici metnini %26 yerine %46 büyütüyordu.
- **Katmanlar.** `road` dışında hepsi. Ölçülen dağ dünyasında (r1-mt3) 55°'den dik alanın %62'si çayır, %17'si kaya, %16'sı toprak, bu yüzden yalnız kayayı çevirmek yetmiyordu. Yeni doku ve bağlama yok: katmanlar zaten sıkıştırılmamış RGBA8 dizide.
- **Kalite.** `terrainSteepProjection`: `low` kapalı, diğerleri açık.

| Poz (r1-mt3, 1080p `high`, RTX 3060) | Eski GPU (ms) | Üç turda fark (ms) | Medyan fark (ms) |
|---|---:|---:|---:|
| Genel bakış | 7,86 | 0,59 / 0,33 / 0,39 | +0,39 |
| Duvar üstü | 7,86 | 0,00 / 0,20 / 0,79 | +0,20 |
| Dik kaya, yakın | 13,63 | −0,13 / 0,20 / 0,52 | +0,20 |
| Vadi | 11,80 | 0,33 / 0,33 / 0,39 | +0,33 |
| 25 m/s sürüş | 14,55 | 0,33 / 0,26 / −0,07 | +0,26 |

Maliyetin çoğu düz zeminde de ödeniyor. Prototipin aynı düzendeki koşusunda medyan farklar +0,26…+0,39 ms, eski sürümün kendisiyle farkı 0 idi. Duvar arkasındaki düz dolguda önce / sonra ortalama fark 255 üzerinden 0,2 (en çok 3), dik kayada 16,5. Karlı ve ıslak zemin, `medium`, `low` ve WebGL2 çekimle denetlendi. Çekimler `.forge-cache/steep/kabul-dik.jpg` (önce / sonra) ve `check.jpg`.

**Kalan sınırlar.** Çayır ile toprak arasındaki düşey şeritler boyadan, çim tonu ve orman zemini lekeleri hâlâ tepeden hesaplanıyor. Nehir kıyısı boyası ([riverBankSurface.ts](../../src/render/materials/riverBankSurface.ts)) tepeden okunuyor. Dik toprak eskisinden ince taneli, kayanın 5,4 m tekrarı yarmada seçiliyor. Uzakta ayrıntı seviyesi değişirken yan doku yüksekliği izleyip kayabilir, hareketli kamerada denetlenmedi.

<a id="yuzey-b"></a>

#### Grup B · İlk uygulama ve yol kabulü

##### Yüzey.5 · Yollar, patikalar ve çevreyle birleşim

- [x] [Spline koridorundan](../../src/engine/terrain/terrainSplines.ts) merkez çizgisine mesafeyi, yol boyunca konumu, hedef kotu, tesviye ve boya genişliklerini ayrı hesapla. Boya geçişi, gücü ve değişken patika genişliğini koru. Yakın bölgeyi kesen parçaları mekânsal dizinden seç.
- [x] Kavşak önceliği, köprü açıklığı, hendek, yalnız boyanan yaya yolu ve tarla yolunun boş orta şeridi için beklenen kesitleri çiz. Aynı kuralların kalıcı üretici, editör ve Play bağlantısı Yüzey.6'da.
- [x] Yol öncesi zemin ve boya ile son halini karşılaştır. Tam kapatılmış zeminin alttaki ağırlıkları kaybolabilir. Yeni üretimde gerekli veriyi nerede tutacağını, eski veya elle düzenlenmiş dünyada hangi durumda mevcut veriye döneceğini prototiple. Spline değişikliğinin açık Deform / Paint işlemleriyle ilişkisini tanımla.
- [x] Patikada sığ çanak, kenarda banket ve aşınma, eğimde hendek ve şev üret. Yol mesh'inin bombesini ve kalıcı oluklarını arazide tekrarlama. Yol mesh'inin kenar karışımı ile arazi boya sınırının kalıcı ortak bağlantısı Yüzey.6'da.

- [x] [Katman geçişini](../../src/render/materials/terrainComposite.ts) yol kenarında dene. Dünya koordinatında iki ölçekte düzensizlik, toprak–çim sınırında yükseklik destekli karışım ve seyrek çakıl kullan. Kenar aşınmasını dönüş ve eğime bağla. Uzakta ince ayrıntıyı süz.
- [x] Sıkışmış şeritleri renk, pürüzlülük ve mikro normalle ayır. İki izli yolda ortadaki otların zemin payını koru. Patikaya araç izi ekleme. Taze tekerlek izleri, su, kar ve gerçek bitki yerleşiminin ortak yüzeyle sınanması Yüzey.6'da.
- [x] Her sahnede mevcut görünüm, yalnız geometri, yalnız boya, yalnız yeni materyal ve birleşik sonucu aynı ışıkta yan yana göster.
- [x] Tek bir çift izli tarla yolunda kayıtlı arazi ile bölgesel adayı aynı üç enkesitte ölç. Kesitleri düz parçada, virajda ve tile birleşiminde al. İki teker izinin eksen aralığını, her izin iki kenarını birleştiren çizgiye göre derinliğini, banket kotunu ve birleşimdeki kot farkını kaydet. Çim orta şeridinin genişliğini ve yol boyasının çevre zemine geçişini aynı kot ve boya grafiklerinde göster. Varsa mesh üzerindeki kalıcı izleri çizilen yol yüzeyinden ölç. [EnglandRPG yol ölçümleri](https://github.com/SamG-Coder/EnglandRPG/blob/236f2631158f401035e35ee2c0189b66885bfe17/docs/engineering/holding/routes.md#mesh-and-checks)

**Kabul.** Köprü altına boya düşmüyor. Yalnız boyanan yaya yolu kotu değiştirmiyor. Şev ve banket profili görünür, yol kenarı zemine oturuyor. Çim yol gövdesine taşmıyor, bankette yapay boş şerit kalmıyor. Yağmurda parlama ve uzakta titreşim yok. Görsel seçimleri sahne bazında kaydet.

**20 Aralık 2026 · İlk karşılaştırma, görsel karar açık.** [Üretim deneyi](../../tests/smoke/yuzey/roadPrepare.mjs) Yüzey.0 brief'lerini ayrı bir proje kopyasında çalıştırıyor. [Yol öncesi zemini](../../src/engine/terrain/roadGround.ts) yaklaşık olarak geri almak için yol işlemlerinin kot ve katman farklarını topluyor. Sonradan boyanan tarla veya bina tabanında bu işlem özgün ağırlıkların tamamını geri getirmeyebilir. Deneme verisi yalnız koşu klasöründe. Normal açılış kayıtlı tile'ları kullanır. Spline veya katman tanımı uyuşmazsa önizleme kurulmaz. Canlı tile düzenlemesi üretilen önizlemeyi kaldırır. Spline hareketi açık Deform / Paint işlemlerini kendiliğinden çalıştırmaz.

[Ortak kesit](../../src/engine/terrain/roadRegions.ts) üretim sırasını ve uçların gövdeden önce işlenmesini koruyor. Yakında 25 cm geometri, 12,5 cm boya kullanıldı. Yalnız boya isteyen patika kotu değiştirmedi. Kaplamanın altında kayıtlı üçgenleri korumak dağ virajında zeminin yola çıkmasını giderdi. Yüzey eğimi düzeltilmiş kotlardan hesaplanınca kazı ve dolguda üçgen gölgeler azaldı. Yükseklik ve düzeltmeyi birlikte tutan yakın alan dokusu artık RG32F. Ek maliyeti Yüzey.7'de ölç.

| Sahne | [Enkesit](../../tests/smoke/yuzey/roadSections.mjs) ve [WebGPU](../../tests/smoke/yuzey/roadGpu.mjs) gözlemi |
|---|---|
| PriWild | Virajda merkez 3,33 cm, dar patikada 3,90 cm alçaldı. Merkezde yol boya payı sırasıyla %86,7 ve %92,6'dan %100'e çıktı. Gölge altında kenar yer yer silik. |
| PriVillage | Köprü açıklığında 19 eksen örneğinde yol boya payı sıfır. Köprü başındaki keskin kot geçişi ve kavşak kenarı yeniden incelenecek. |
| PriMountains | Kazı ve dolgu kesitlerinde yol ekseni kotu korundu. Kesit boyunca kayıtlı zemine göre en büyük mutlak farklar 33,2 ve 40,5 cm. Bunlar şev biçimi farkı, çarpışma ölçümü değil. |

[FarmTrack](../../tests/smoke/yuzey/farmSections.mjs) tek düz arazide iki kayıtlı tile ve çizim üçgenleriyle ölçüldü. Düz, viraj, birleşim sırasıyla iz eksen aralığı 1,8000 / 1,7996 / 1,8001 m. Reçetede kalıcı oluk yok. İki izde üst kenarlar arasındaki doğruya göre derinlik 0 mm. Her iki banket kotu 0 m, iki tile kopyası arasındaki en büyük kot farkı her iki sürümde 0 mm. Modelin açık bıraktığı ve yol payı %1'in altında kalan orta şerit 0'dan 37 / 36 / 37 cm'ye çıktı. Örnek aralığı 5 mm. Bu, bitki dağılımı ölçümü sayılmaz.

Yerel galeri `.forge-cache/yuzey5-S21m4h/review/index.html` içinde. Başlıklı Chrome, NVIDIA Ampere WebGPU, 1080p High, saat 16.00. 19 kamera × beş görünüm ve altı ek karşılaştırma çifti toplam 107 görüntü verdi. Islak zemin çekimi sabit açık havada yapıldı. Gerçek yağış, hareketli kamerada titreşim, bitki sınırı, malzeme yüksekliğine dayalı geçiş ve editör–Play eşliği açık. Şimdiki kenar karışımı iki ölçekli gürültü kullanıyor. Sürüş ve bütçe Yüzey.6–7'de.

**20 Aralık 2026 · İkinci ve üçüncü karşılaştırma, görsel karar açık.** İlk galeri korunarak iki iyileştirme turu yapıldı. [Bölgesel kesitte](../../src/engine/terrain/roadRegions.ts) patika çanağı ve banket daha sığ, boya geçişi daha kademeli. Aynı katmana boyanan kavşak kollarında en yüksek örtü kullanılıyor. Mesh altında kayıtlı destek korunuyor ve tesviye kenarının yumuşama bandı genişletildi. PriWild virajında merkez kayıtlı zeminden 2,37 cm, dar patikada 3,27 cm aşağıda. İki izli FarmTrack'in 36–37 cm orta şeridi ve sıfır tile sınırı farkı korundu. PriMountains kazı ve dolgusunda eksen kotları aynı kaldı. Orman gölgesinde patika hâlâ yer yer zor seçiliyor. Bazı dik şevler geometrik görünüyor.

[Yüzey.4a taramalarının](../../tools/terrain-surfaces/bake.ts) gerçek displacement haritaları renk ve normallerle aynı koordinatlarda 1K doğrusal yükseklik olarak eklendi. Opsiyonel `terrainHeightTexture` normal dizisinin alfa kanalına paketleniyor, ek shader örnekleyicisi gerekmiyor. [Karışım](../../src/render/materials/terrainComposite.ts) yol ve çevre katmanlarının örneklenmiş yüksekliklerini karşılaştırıyor. Sıkışmış toprak normalinin gücü ve pürüzlülüğü azaltıldı, seyrek çakıl yakın görüntüde korunuyor ve piksel ayak izi büyüdüğünde süzülüyor. Yüzey.4a'nın renk, normal ve pürüzlülük dosyaları aynı kaldı.

PriVillage'da önce açıklık başındaki keskin arazi basamağı kaldırıldı. Tam sahne çekiminde ayrıca kayıtlı arazinin tabliyenin üstüne 2,36 cm taşabildiği görüldü. [Deneme verisine](../../tests/smoke/yuzey/roadGroundForLevel.mjs) üretilmiş `structure.bridge` aktörlerinin gerçek yatay sınırı ve üst kotu eklendi. Bölgesel arazi bu sınır içinde gerektiği kadar indiriliyor ve dışında 1,5 m'de çevreye karışıyor. Üç dünyadaki yedi tabliye altında 25 cm aralıklı CPU örneklerinde en yüksek arazi kotu tabliye üstünden 4,5 cm aşağıda. PriVillage köprü eksenindeki 19 açıklık örneğinde yol boya payı sıfır. Üst ve çapraz tam sahne WebGPU çekimlerinde tabliyeyi örten arazi kalktı. Diğer altı tabliye için CPU ölçümü var. Fizik ve gerçek araç teması bu ölçüme dahil değil.

[Bitki sınırı denemesi](../../tests/smoke/yuzey/roadFoliage.mjs) gerçek dünya bitki kurallarının aynı tohum ve hücre boyutlarıyla CPU yerleşimini karşılaştırıyor. PriWild viraj ve dar patikada yol gövdesindeki kök adayları 1/4'ten 0/0'a, ilk bir metrelik banketteki adaylar 22/25'ten 16/14'e indi. Yaklaşık taban taşmaları 7/7'den 2/2'ye indi. Orman içi mesh yolda bankette 17 yerine 2 aday var. İlk metreye çakıl banketi de dahil; çevre bitkisinin daha doğal yoğunlukta yeniden bağlanması açık. Üç görünümde gerçek bitki çizimi hâlâ kayıtlı tile'lardan besleniyor. Bu CPU denemesi mevcut bitkileri kaydetmiyor veya silmiyor.

[Yağış ve kamera ölçümü](../../tests/smoke/yuzey/roadMotion.mjs) açık hava ve tam yüzey ıslaklığı çekimlerine ek olarak gerçek yağışı doğruladı. Üç sahnede ıslaklık ve birikinti doluluğu 1, çizilen yağmur parçacığı 23.200. Yaya ön planının ölçülen ortak bölgesinde 220 üzeri parlaklık örneği yok. 6,65 m kamera rotasında 20 kare ve 20/35/55/80 m mesafelerde ortak noktalar izlendi. PriWild'de 80 m p95 parlaklık farkı 0,26'dan 0,16'ya, PriMountains'de 0,23'ten 0,19'a indi (0–255 ölçeği). PriVillage 80 m p95 4,94'ten 4,32'ye indi, tekil maksimum 6,26'dan 9,11'e çıktı. Bu ekran uzayı ölçümünde örtülme ve bakış açısı da etkili, bu yüzden tam titreşimsizlik kararı görsel incelemeye açık.

Üretici ve editör World Builder aynı `runWorldBrief` / `buildWorldFromBrief` yolunu kullanıyor. Editor ve Play'de `TerrainView` kayıtlı tile verisiyle kuruluyor. Deneysel önizleme bir tile veya spline düzenlenince kaldırılıyor, ayrı fırça bölgeleri korunuyor. Def imzası uyuşmazsa yol rekonstrüksiyonu kurulmaz. Yol sonrası tarla/pad/erozyon boyası özgün katman verisinin bir kısmını örtebilir. Kalıcı üretimde yol öncesi kaynak, sonraki işlemlerin sırası ve tile/aktör revizyonları birlikte saklanmalı. Şu aşamada varsayılan yüklere otomatik bağlama ve elle düzenlenen dünyaya geçiş yok. Kullanıcı görsel onayı, tam editör–Play eşliği ve sürüş/bütçe doğrulaması açık.

Son galeri `.forge-cache/yuzey5-S21m4h/review-3/index.html`. Başlıklı gerçek WebGPU, NVIDIA Ampere, 1920 × 1080, High, saat 16.00. 107 sabit karşılaştırma görüntüsü, altı gerçek yağış görüntüsü, 120 hareketli kamera karesi ve altı tam sahne köprü/kavşak görüntüsü. Salt geometri, boya ve birleşik çekimler yenilendi, aynı koşullardaki 44 kayıtlı/materyal görüntüsü ikinci turdan alındı. Enkesit, FarmTrack, bitki sınırı ve hareket ölçümü galeriden açılır. Odaklı Vitest kontrolleri ve ilgili TypeScript derlemesi geçti.

**20 Aralık 2026 · Görsel kabul.** Kullanıcı son galerideki üç sahnenin birleşik yol ve patika görünümünü onayladı. Yüzey.5'in görsel deneyi tamamlandı. Kalıcı ortak yüzey bağlantısı, gerçek bitki dağılımı, çarpışma ve kayıt davranışı Yüzey.6'nın kapsamındadır. Performans ölçümü Yüzey.7'de kalır.

##### Yüzey.6 · Fizik, bitki ve düzenleme

- [x] Görsel kabul alan ortak yol kesitini ve boya sorgusunu yeni World Builder üretimi, yol mesh'inin kenar karışımı, editör ve Play'e bağla. Yol öncesi kaynak, sonraki işlemlerin sırası ve tile/aktör revizyonlarını birlikte sakla. Eski veya elle düzenlenen dünyada kayıtlı veriye güvenli dönüşü koru.
- [x] Sürüşü etkileyen kotları kamera LOD'undan bağımsız tut. Patikada arazi çarpışmasını, kaplamalı yolda mesh çarpışmasını esas al. Oyuncu ve tekerlek temasında çizim–çarpışma farkını, tutuşu ve yüzey türünü ölç. Gerekirse yerel çarpışma geometrisini ortak kesitten üret.
- [x] Bitki dışlama, yüzey sorgusu, kar, çamur, dinamik iz ve su birikintisini aynı rotada denetle. Kamera uzaklaştığında temas ve bitki dağılımı değişmemeli.
- [x] Editör ve CLI üretimini karşılaştır. Spline taşıma, boya silme, elle şekillendirme, Undo/Redo, kaydet–aç, Play ve tile boşaltıp yeniden yükleme sonrası değişiklikleri doğrula. Kayıtlı dünyaların geçiş kuralını yaz.

**Kabul.** Kontrollü sürüşte kamera hareketinden kaynaklanan temas sıçraması yok. Görünen zeminle temas farkının p95 ve en yüksek değerleri yol sınıfına göre raporlanır. Elle yapılan düzenlemeler korunur ve eski dünyalar kendiliğinden yeniden üretilmez.

**20 Aralık 2026 · Kalıcı yol kaynağı.** Yeni v3 World Builder brief'leri `regionalRoads: 1` taşır. Üretim, yol işlemlerini uygulama sırasıyla işler ve sonradan değişen kot ile boya kanallarını korur. `.roads.bin` arazi parçası seyrek yol düzeltmesini, tabliye aktörü bilgilerini, tile ve global harita revizyonlarını aynı kayıt işleminde yazar. Editör ve Play bu parçayı aynı terrain bağlayıcısında okur. Köprü düzeltmesi, kayıtlı konum ve boyutuyla eşleşen tabliye sahnede bulunduğunda uygulanır. Eski brief'ler işaret taşımadan yeniden üretilebilir. Eksik kaynak ve revizyon uyuşmazlığında kayıtlı tile'lar kullanılır. Elle yapılan arazi düzenlemesi çizimde yol düzeltmesini kaldırır ve kayıtta arazi tanımındaki işareti temizler (25 Aralık'ta [değişti](#yuzey-8-duzenleme): yalnız dokunulan yerde). Çarpışma, oyuncu ve tekerlek teması, bitki dağılımı ile kayıt–geri alma kabulü açık.

PriVillage kopyasında 46 yol ve 33.672 kot veya boya düzeltmesi kaydedildi. Sonraki işlemlerden etkilenen 6.095 köşede ilgili kanal korunuyor. Başlıklı WebGPU editörü ve editörden açılan Play aynı yol katmanını okudu. Play'de boya sayfalarının bekleyen işi sıfıra indi. Köprü başından 0,5 m içeride çizilen zemin tabliye üstünden 4,5 cm aşağıda ölçüldü. Yerel kayıt `.forge-cache/yuzey6-nghqHE/report.json`. Üretim ve brief'ten yeniden üretim testi aynı baytları verdi. Tile revizyonu ve elle kayıt için odaklı kontroller geçti.

**20 Aralık 2026 · Yol bölgesinde fizik.** Patika zemini, çizimde kullanılan yol kesitinden aynı alt ızgarada örneklenir. Fizik odağındaki yol koridorlarında bölgesel heightfield'lar, çevrede kayıtlı arazi ızgarası kullanılır. Kamera LOD'u fizik ızgarasını değiştirmez. Kaplamalı yolun mesh çarpışması ve köprü tabliyesinin aktör çarpışması korunur. Tekerlek yüzey örnekleyicisi ortak yol boyasını arazi katmanlarının fizik profilleriyle değerlendirir. Akış sırasında ince ızgarayı bir Web Worker hazırlar. Kaynak geçersizleşirse bekleyen iş iptal edilir ve kayıtlı çarpışma geri yüklenir.

Başlıklı WebGPU çalıştırmasında çizilen arazi ile fizik kotu karşılaştırıldı. Kayıtlı p95, aynı çizimin kayıtlı kaba ızgaraya göre kot farkıdır.

| Kesit | Örnek | Kayıtlı p95 | Bölgesel p95 | Bölgesel en yüksek |
| --- | ---: | ---: | ---: | ---: |
| PriWild patika virajı | 284 | 3,40 cm | 0,05 cm | 0,05 cm |
| PriWild dar patika | 186 | 4,52 cm | 0,05 cm | 0,06 cm |
| PriVillage köy girişi, kaplama altındaki zemin | 767 | 0,02 cm | 0,02 cm | 0,02 cm |
| PriVillage köprü başı, tabliye altındaki zemin | 88 | 6,11 cm | 0,02 cm | 0,02 cm |

Köy girişinde aşağı yönlü temas ışını yol mesh'ine, köprü başında tabliyeye çarptı. Çizime verilen kaplama ve tabliye geometrileriyle ayrı karşılaştırmada en yüksek kot farkı her ikisinde 0,01 mm'nin altında kaldı. Köprüde arazi teması tabliyenin 4,5 cm altında kaldı. Dört kesitte kapsül teması bulundu. Sabit fizik odağında kamerayı yatayda 110 m ötelerken arazi ve üst temas kotları aynı kaldı. Bu referanslarda araç yüzeyi varsayılan tutuş profilini verdi. Ayrı çakıl profili, bölgesel boya ve temasla otomatik testte doğrulandı. Yerel kayıt `.forge-cache/yuzey6-collision-qkQNW1/collision.json`.

Kullanıcı kalıcı yol kaynağı ve bölgesel çarpışma uygulamasını onayladı. Sahnedeki kontrollü yürüyüşü ve sürüşü bizzat gerçekleştirerek ikisini de kabul etti. Hava ve iz etkileri, bitki dağılımı ile elle düzenlemelerin kayıt ve geri alma kabulü aşağıda izlenir.

**20 Aralık 2026 · Bitki ve yüzey bağlantısı.** Yerleşim üreticisinin eski kaba boya ve kotu okuması düzeltildi. Aynı kayıtlı bölgesel yol sorgusu yakın model ve uzak billboard üreticilerine aktarılıyor. Açık mesh temizleme şeritleri korunuyor. Diğer boyalı yolların gövdesi ile kayıtlı köprü tabliyesinin ayak izi kara bitkisinden arındırılıyor. Tabliyenin akış nedeniyle yüklenip boşalması bitki halkasını yeniden başlatmıyor. Su ekosistemi kuralları kara bitkisi için eklenen tabliye dışlamasını kullanmıyor.

Gerçek PriWild ve PriVillage üretim dosyalarında 24 m kesit ve aynı bitki adaylarıyla yapılan tam yoğunluklu CPU örneklemesi aşağıda. Banket ilk 1 m, dış kuşak sonraki 2 m. Kaplamalı yollarda ölçü mesh'in toplam genişliğinin dışından başlar. Köprüde yalnız boyalı yaklaşım kesimi sayılır.

| Kesit | Kayıtlı kök / banket / dış | Bölgesel kök / banket / dış | Tile yokken uzak harita kök / banket / dış |
| --- | ---: | ---: | ---: |
| PriWild patika virajı | 1 / 22 / 36 | 0 / 16 / 16 | 0 / 17 / 36 |
| PriWild dar patika | 4 / 25 / 30 | 0 / 14 / 15 | 0 / 15 / 48 |
| PriVillage köy girişi | 0 / 2 / 156 | 0 / 14 / 212 | 0 / 13 / 98 |
| PriVillage köprü yaklaşımı | 0 / 25 / 117 | 0 / 21 / 132 | 0 / 21 / 137 |

Gövde içine kök düşmüyor. Tahmini kenar taşması yakın örneklerde sırasıyla 2, 2, 1 ve 3; bitki geometrisinin gerçek silueti ayrıca görsel değerlendirilir. Banket sayıları uzak harita ile en fazla bir değişirken dış kuşak sayılarında kaba global haritadan kaynaklanan fark sürüyor. Uzak halkada daha önce yerleşik tile'larla üretilen bloklar kesin yerleşimlerini koruyor, ilk kez yalnız global haritadan üretilen bloklar tile'lar geldiğinde yeniden kuruluyor. Tam yerleşim eşitliği tüm mesafeler için kanıtlanmadı. Kayıt `.forge-cache/yuzey6-final/review/foliage.json`.

Yeni bölgesel yol üretiminde kuru temas profili korunarak ortak yol katmanına mevcut `mud` ıslak fizik profili bağlandı. Kaplamalı modüller kendi temas malzemesini kullanıyor. Su birikintisinin yatağı ortak bölgesel kotu örnekliyor. Bölgesel ve iz ayrıntısı mevcut 128 × 128 hücre sınırında ortak çözünürlüğe getiriliyor; kaynak geçersizleşince dolgu yeniden hesaplanıyor. Düzenlenmiş/eski dünyalarda bölgesel yol kaynağı yoksa kayıtlı arazi kullanılıyor.

Yeniden üretilen iki dünyada başlıklı NVIDIA Ampere WebGPU, High profili, 1280 × 720 görüntüde dört kesit kuru, uzak, geri dönüş, karlı ve ıslak durumlarda çekildi. Kar örtüsü 1, kar derinliği yaklaşık 8,6–8,8 cm, ıslaklık yaklaşık 0,968 ve su doluluğu 1. Köprü tabliyesinde önceki ıslak görüntüde görülen ot taşması son çekimde yok. Köy girişi ve köprü yaklaşımında kaplamanın kenar şeridi bitişik yol boyasıyla birlikte görsel olarak kesintisiz. Yol kenarı malzemesi terrain surface cache'in bölgesel boya girdisini okuyor.

Ayrı kamera denetiminde 110 m yatay uzaklaşma ve geri dönüş sonrası her durakta bitki halkasının bekleyen işi sıfıra indi ve art arda üç yerleşim örneği eşleşti. Kesitin 24 m uzunluğundaki, gövde ve iki yanındaki 3 m kuşak içinde çizim gruplarının benzersiz X/Z koordinatları 1 mm çözünürlükte karşılaştırıldı.

| Kesit | Yakın | Uzak | Yakında da bulunan uzak koordinat | Geri dönüşte aynı koordinat |
| --- | ---: | ---: | ---: | ---: |
| PriWild patika virajı | 25 | 5 | 5 / 5 | 25 / 25 |
| PriWild dar patika | 21 | 7 | 7 / 7 | 21 / 21 |
| PriVillage köy girişi | 173 | 33 | 33 / 33 | 173 / 173 |
| PriVillage köprü yaklaşımı | 175 | 21 | 21 / 21 | 175 / 175 |

Uzakta çizilen tüm yerleşimler yakın kümenin alt kümesiydi. Kamera döndüğünde dört kesitte de koordinat kümesi aynıydı (`.forge-cache/yuzey6-final/review/camera-foliage.json`). İlk kez yalnız global haritadan doğan uzak blokların banket dışındaki yoğunluk farkı yukarıdaki CPU ölçümünde kalıyor.

Yürüyüş veya sürüş tekrarlanmadan, gerçek çalışma zamanı iz alanına 6 cm derinlikli tekerlek izi damgası uygulandı. Dört kesitte 2.304 GPU kot örneğinin bölgesel kot + iz CPU karşılığıyla ölçümü aşağıdaki sonuçları verdi. Kaplama altındaki arazi GPU ölçümünde iz oluştu, kaplamalı mesh görüntüsünde görünmedi.

| Kesit | En derin çizilen iz | CPU/GPU en yüksek fark |
| --- | ---: | ---: |
| PriWild patika virajı | 5,68 cm | 0,50 mm |
| PriWild dar patika | 5,66 cm | 0,63 mm |
| PriVillage köy girişi | 5,66 cm | 0,25 mm |
| PriVillage köprü yaklaşımı | 5,35 cm | 0,25 mm |

Çekimler ve durum kaydı `.forge-cache/yuzey6-final/review/review.json` yanında. Bu koşuda sayfa hatası kaydedilmedi. Damga doğrudan iz alanına verildiği için yeni araç sürüş kabulü olarak sayılmadı.

Gerçek yağmur durumunda PriWild'ın iki yol gövdesinde bölgesel arazi collider'ından yapılan temas sorgusu `mud`, tutuş katsayısı 0,4 ve yumuşak zemin sınırı 22 cm verdi. Köy girişi ve köprü yaklaşımında temas kaplamalı yol mesh'ine geldi. 12 cm derinlikli yerel iz alanı çukuru üzerinde yüzeyden 1,5 cm yukarıya yerleştirilen su birikintisi PriWild virajında 0,53 m², köprü yaklaşımında (kaplamanın altında) 0,59 m² hazır sonucu verdi. Dar patikada ve köy girişinde çalışma bölgesinin sınırına taşma tespit edildi, dolgu oluşturulmadı. Bu sonuçlar çukurda suyu tutan ve açık kenarda taşmayı reddeden ortak yatak sorgusuyla uyumlu. Aynı kesitlerde yol merkezi, kenarın 20 cm içi, kenar ve 80 cm dışındaki 16 surface cache örneğinin tümü geçerli. Köy girişinde kenarın doğrusal RGB değeri (0,369 / 0,236 / 0,116), 80 cm dışarıda (0,482 / 0,337 / 0,087), pürüzlülük 0,812'den 0,957'ye değişti. Kayıt `.forge-cache/yuzey6-final/review/puddle-contact.json`.

**Üretim ve düzenleme denetimi.** Geçici `RoadEditorCli` dünyasını editörün World Builder istemcisi ile oluşturup aynı kayıtlı brief'i CLI üzerinden yeniden çalıştırınca arazi tanımı, tile'lar, global harita ve yol kaynağı dahil 68 dosyanın SHA-256 özeti eşleşti (`.forge-cache/yuzey6-final/editor-cli.json`). Başlıklı gerçek WebGPU editöründe mevcut Landscape spline, paint ve sculpt denetimleri 3/3 geçti. Bu üç denetim kendi küçük akışlı test dünyalarını kullanır. Yol kaynağının bozulması/eskimesi halinde kayıtlı tile'a dönüş ve Landscape kayıt denetimleri de geçti.

Yeni üretilmiş PriWild'ın ayrı, geçici kopyasında gerçek editör üzerinden patika spline'ının bir noktası X yönünde 2 m taşındı. Undo eski konumu, Redo yeni konumu getirdi. Aynı kesitte yol boya payı %86,69'dan %71,36'ya silindi. Undo/Redo özgün ve düzenlenmiş ağırlıkları birebir geri getirdi. Elle şekillendirmeyle kot 11,5224 m'den 11,6744 m'ye çıktı, Undo/Redo iki kotu da birebir geri getirdi. Kaydetmede bölgesel kaynak işareti kalktı. Yeniden açılan editörde spline ve ağırlıklar, Play'de boya ve kot aynıydı. Kamerayı başka bölgeye götürünce düzenlenen `3_2` tile örnekleri yükten çıktı (`null`), geri dönünce aynı kot ve boya elde edildi. Kayıt `.forge-cache/yuzey6-edit-review/edit.json`. Elle düzenlemeden sonra kayıtlı kaba veriye dönüş kuralı geçerli olduğundan Undo eski kayıtlı grid değerini geri getirir, oluşturulan bölgesel görünümün yeniden kurulmasını tetiklemez.

Yüzey.5'ten kalma PriWild kopyası gerçek WebGPU Play'de açıldı. 64 tile'lık kayıtlı tanım kullanıldı, bölgesel boya ve yol kaynağı etkinleşmedi. Araziye ait 67 dosyanın SHA-256 özetleri açılış öncesi ve sonrasında aynı kaldı (`.forge-cache/yuzey6-final/legacy.json`). Eski kayıtlara kendiliğinden yeni yol ve ıslak fizik profili uygulanmaz.

**Doğrulama sınırı.** Dört kesit ve kullanıcı kontrollü sürüş/yürüyüş kabulüyle Yüzey.6 kutuları kapatıldı. Kaba uzak haritadan ilk kez üretilen banket dışı bitkilerin birebir eşleşmesi, farklı kar kabulü katsayıları ve kaplamalı mesh'in üstündeki bağımsız su birikintisi geometrisi bu koşuda doğrulanmadı. Su birikintisi aktörü arazi yatağını kullanıyor. Son kod değişiklikleri için bitki, bölgesel yol ve su birikintisi testleri 41/41, bölgesel CLI replay testi 1/1, tarayıcı TypeScript denetimi ve diff kontrolü geçti. Önceki odaklı kayıt/üretim paketi 80/80, WebGPU editör düzenleme paketi 3/3 geçti. Yüzey.7 performans ve kalite profili kabulüne henüz geçilmedi.

<a id="yuzey-7"></a>

##### Yüzey.7 · Yol performansı ve kalite profilleri

**26 Aralık 2026 · Kapandı (kullanıcı).** GPU her dünyada bütçenin altında, takılmalar giderildi. Kare p95 hedefi (≤ 16,6 ms) nehir dünyalarında ve PriWild'da tutmadan, açık işlerle kapandı. Son ölçüm [aşağıda](#yuzey-7-taban), kalanlar [açık performans işlerinde](#yuzey-7-acik).

- [x] Başlıklı gerçek WebGPU'da aynı cihaz, 1080p High, DPR 1 ve sabit rota ile önce/sonra ölç. 1 km TGE karşılaştırmasını, 2 km PRI sahnelerini ve mevcut CPU aşımı olan 4 km Valley'yi ayrı raporla. Yürüyüş, hızlı sürüş ve ani kamera geçişi dahil olsun.
- [x] CPU/GPU süresi, kare p95/p99, üçgen, çizim çağrısı, güncellenen sayfa, yüklenen bayt, doku ve çarpışma belleği, dünya üretim süresi ve paket büyüklüğündeki farkı yaz. TGE'nin 1 km rotasında ortalama ≤ 14 ms ve p95 ≤ 16,6 ms bütçesini koru.
- [x] Kalite profillerinde önce ayrıntı mesafesini, sonra örnekleme aralığını karşılaştır. WebGL2 geri dönüşünü ayrıca doğrula. Seçilen ayarları, kalan kusurları ve eski içerik davranışını kaydet.

**Yol kabulü.** Geometri, boya, 4a materyalleri, sürüş ve performans kanıtlarını ayrı sun. Hangi kalite profilinin hangi mesafede hangi aralığı kullandığını kaydet. Görsel ve sürüş kabulü ile yol maliyeti değerlendirilince diğer alanlara geç. Birleşik bütçe Yüzey.14'te doğrulanır.

**21 Aralık 2026 · Karşılaştırma düzeni.** [Hazırlama](../../tests/smoke/yuzey/roadBudgetPrepare.mjs) ve [tarayıcı ölçümü](../../tests/smoke/yuzey/roadBudget.mjs) ayrı yerel proje kopyalarında çalışır. Önceki yol kayıtlı tile kotunu ve boyasını kullanır. Bölgesel yol aynı brief'in `regionalRoads: 1` sürümünü açar. Çiftler aynı motoru, materyalleri, çözünürlüğü ve kamera rotasını kullanır. TGE.0'un yolsuz Coast ve Valley rotaları ayrıca korunur. 1 km Valley yol çifti aynı 37687 tohumu ile köylü bir v3 brief kullanır. 4 km Valley, TGE.7'nin 37687 tohumu, jeolojisi, su seçimi ve rotasını koruyan v3 brief çiftidir. Eski şemadaki üç `relief.clear` alanı iki koldan da çıkarıldı. Yürüyüş, 25 m/s takip kamerası ve ani kamera geçişi performans rotalarıdır. Kontrollü karakter ve araç teması Yüzey.6'da kullanıcı tarafından kabul edildi.

**Üretim ve disk boyutu.** Beş çiftte 64'er kayıtlı tile ve global harita özetleri eşleşti. Süre proje açılışı, üretim ve yazmayı kapsar. Yol aşaması, yol bake'inden sonra gelen pad ve zemin işlemlerini de kapsar. Her kol birer kez üretildi. Valley 4 km'nin önceki kolu başka yerel ölçümler de çalışırken üretildi. İki kol arasındaki toplam süre farkı yol hızlanması olarak değerlendirilmedi.

| Sahne | Toplam üretim önce / bölgesel, sn | Yol ve ardılı zemin, sn | Kayıtlı level önce / bölgesel, MiB | `.roads.bin`, KiB |
| --- | ---: | ---: | ---: | ---: |
| Valley 1 km | 23,15 / 22,50 | 0,87 / 0,68 | 5,47 / 5,88 | 426,6 |
| PriWild 2 km | 49,94 / 59,51 | 1,08 / 1,08 | 16,31 / 17,83 | 1.553,5 |
| PriVillage 2 km | 71,15 / 67,15 | 0,87 / 0,91 | 18,80 / 20,34 | 1.570,4 |
| PriMountains 2 km | 84,72 / 82,22 | 1,80 / 1,79 | 17,00 / 18,40 | 1.439,3 |
| Valley 4 km | 356,62 / 249,95 | 4,18 / 4,34 | 59,70 / 60,19 | 501,1 |

**Kalite ayarları.** [Yol profilleri](../../src/engine/terrain/roadRenderQuality.ts) görüntü mesafesini ve boya örneklerini belirler. Geometri 25 cm'lik ızgarayı kullanır. Geometri sönümü tablodaki mesafenin üçte ikisinde başlar. Boya pencereleri XZ'de kare, değerler pencere genişliğidir. Her pencerenin katkısı, kamera uzaklığında genişliğin %32–46'sı arasında sönümlenir. Grafik profili kayıtlı yolu, fizik ızgarasını ve bitki adaylarının ortak yüzey sorgusunu değiştirmez.

| Profil | Geometri sönüm sonu, m | Boya pencereleri, m | Boya örnek aralıkları, m | Boya dizisi, MiB |
| --- | ---: | --- | --- | ---: |
| Cinematic / Ultra | 48 | 64 / 128 / 256 | 0,125 / 0,25 / 0,50 | 12,38 |
| High | 32 | 32 / 64 / 128 | 0,25 / 0,50 / 1,00 | 0,85 |
| Medium | 24 | 32 / 64 | 0,25 / 0,50 | 0,56 |
| Low | 16 | 16 / 32 | 0,25 / 0,50 | 0,16 |

PriWild 2 km'de önce mesafe daraltıldı. Geometri 48 m'den 32 m'ye, boya pencereleri 64 / 128 / 256 m'den 32 / 64 / 128 m'ye indi. Sayfadaki 64 örnek aralığı 32'ye inince metre başına örnek sıklığı aynı kaldı. Ardından mesafeler sabit tutularak sayfa ızgarası 16 aralığa indirildi. Yüzey.3'ün dar kenar deneyinde 25 cm örnekleme 2 cm hata hedefini karşılıyordu. PriWild'ın aynı gölgeli yaya pozunun iki çekiminde patika kenarı biçimi korundu. Yol ve zeminin görsel kabulü Yüzey.5–6 kayıtlarında, yeni ayarların ölçümü aşağıdadır.

| PriWild High | Kare ort. / p95 / p99, ms | Çizim GPU ort., ms | Arazi güncellemesi ort. / p95, ms | Boya dizisi, MiB |
| --- | ---: | ---: | ---: | ---: |
| Yüzey.6 bölgesel ayarları | 45,21 / 150,20 / 345,20 | 23,34 | 18,00 / 116,90 | 12,38 |
| Kısa mesafe, aynı aralık | 33,77 / 71,40 / 149,40 | 22,57 | 8,81 / 35,60 | 3,19 |
| Kısa mesafe, seçilen aralık | 28,43 / 51,10 / 117,70 | 22,45 | 4,66 / 12,40 | 0,85 |

**WebGPU sonuçları.** i5-11400F, RTX 3060 12 GB, sürücü 610.60 ve başlıklı Chrome 159.0.8154.108. High, 1920 × 1080 çizim tamponu, DPR 1, sabit kalite ve serbest kare hızı. Her kol 10 sn ısındı. Kare aralıkları rAF'tan, ana iş parçacığı CPU süresi Chrome `TaskDuration` farkından, gönderim motorun kare sayacından alındı. GPU çizim süresi timestamp sorgularının yuvarlanan ortalaması. GPU compute, rota bitiş pozunda 60 Hz adımlanan 24 karenin ortalaması. Üçgen ve draw ortalamaları motorun çizim sayaçlarından. Koşu başına bir rota örneği alındı.

| Sahne | Kare ort. / p95 / p99, ms | CPU ana iş parçacığı / gönderim, ms | GPU çizim / sabit compute, ms | Üçgen, milyon | Draw |
| --- | ---: | ---: | ---: | ---: | ---: |
| TGE Coast 1 km | 4,20 / 6,20 / 13,60 | 3,99 / 1,97 | 2,49 / — | 0,58 | 27 |
| TGE Valley 1 km | 5,00 / 8,70 / 10,80 | 5,00 / 3,80 | 2,21 / — | 1,46 | 99 |
| Valley 1 km önceki | 12,92 / 17,40 / 32,90 | 12,94 / 10,44 | 8,72 / 0,78 | 4,62 | 263 |
| Valley 1 km bölgesel | 19,20 / 35,50 / 53,00 | 19,25 / 12,62 | 15,16 / 0,76 | 4,12 | 226 |
| PriWild önceki | 20,30 / 35,20 / 51,50 | 20,36 / 16,68 | 16,37 / 1,28 | 6,71 | 574 |
| PriWild bölgesel | 29,53 / 52,50 / 141,60 | 29,68 / 19,69 | 22,46 / 1,21 | 8,60 | 582 |
| PriVillage önceki | 14,32 / 17,90 / 33,30 | 14,32 / 11,47 | 10,61 / 1,07 | 3,54 | 368 |
| PriVillage bölgesel | 20,77 / 36,30 / 60,00 | 20,80 / 14,44 | 17,84 / 1,05 | 5,50 | 358 |
| PriMountains önceki | 14,58 / 20,90 / 34,50 | 14,59 / 11,79 | 8,33 / 0,98 | 4,31 | 286 |
| PriMountains bölgesel | 20,26 / 35,30 / 101,90 | 20,33 / 12,91 | 14,62 / 0,92 | 5,85 | 275 |
| Valley 4 km önceki | 15,04 / 32,30 / 41,20 | 15,06 / 9,83 | 7,60 / 0,61 | 2,82 | 232 |
| Valley 4 km bölgesel | 16,13 / 33,20 / 45,10 | 16,08 / 9,79 | 11,38 / 0,62 | 3,84 | 223 |

TGE.0 kontrol rotaları 14 ms ortalama ve 16,6 ms p95 hedefini karşıladı. Köy ve yol içeren 1 km çiftte önceki kolun p95'i 17,40 ms, bölgesel kolun 35,50 ms. Bölgesel kolun hızlı takip kesitinde arazi güncellemesi ortalama 6,73 ms sürdü. 4 km Valley'nin önceden kaydedilmiş CPU aşımı sürüyor. Aynı rota çiftinde GPU çizimi 3,78 ms, kare p95'i 0,90 ms arttı. PRI sahnelerinde esas kalan maliyet çizim GPU süresi ve hareket sırasında arazi güncellemesidir. Tam yol bütçesi açık.

**Bellek ve aktarım.** Doku belleği rota sonunda canlı WebGPU doku tanımlarından, tepe toplamı aynı sayacın doku ve buffer kayıtlarından hesaplandı. Çarpışma sütunu kesit başı ve sonu gözlemlerindeki en yüksek arazi heightfield yüküdür. Rapier'in iç bellek kopyaları bu sayaca dahil değil. Sayfa sayıları bölgesel yol boyasına aittir. Aktarım sütunu ölçülen kesitlerdeki toplam GPU `writeTexture`, GPU `writeBuffer` ve tarayıcı HTTP `transferSize` tutarlarını verir. Medya kopyaları, rota öncesi yükleme ve ısınma bu tutarlara dahil değil.

| Sahne | GPU canlı doku / tepe toplam, MiB | Çarpışma, MiB | Boyanan / yüklenen sayfa | Doku / buffer / HTTP aktarımı, MiB |
| --- | ---: | ---: | ---: | ---: |
| Valley 1 km önceki | 563,40 / 619,80 | 0,10 | 0 / 0 | 2,45 / 685,88 / 0,19 |
| Valley 1 km bölgesel | 564,88 / 620,69 | 2,59 | 1.058 / 827 | 63,37 / 386,22 / 0,19 |
| PriWild önceki | 723,43 / 804,60 | 0,51 | 0 / 0 | 40,38 / 422,20 / 4,31 |
| PriWild bölgesel | 724,91 / 806,03 | 9,56 | 1.370 / 1.020 | 105,24 / 344,03 / 19,36 |
| PriVillage önceki | 615,68 / 690,36 | 0,38 | 0 / 0 | 14,47 / 1.210,13 / 1,34 |
| PriVillage bölgesel | 618,16 / 692,49 | 7,12 | 1.704 / 1.220 | 112,99 / 877,99 / 1,34 |
| PriMountains önceki | 732,79 / 821,10 | 0,44 | 0 / 0 | 20,82 / 1.258,00 / 1,95 |
| PriMountains bölgesel | 734,27 / 822,44 | 10,91 | 2.521 / 1.751 | 155,92 / 886,47 / 1,97 |
| Valley 4 km önceki | 655,17 / 725,84 | 1,76 | 0 / 0 | 114,13 / 2.703,69 / 16,26 |
| Valley 4 km bölgesel | 657,65 / 728,29 | 10,46 | 1.944 / 1.183 | 432,24 / 2.734,17 / 16,26 |

Yerel ham veriler ve çekimler `.forge-cache/yuzey7/{before,distance,spacing,final}/` ile `.forge-cache/yuzey7-small/final/` içinde. Son eşli ölçümlerde on koşunun tamamı gerçek WebGPU, NVIDIA, 1080p ve DPR 1 kanıtı verdi. Kaynak ve sayfa hatası kaydedilmedi. Yüzey.6'nın hareketli temas kabulü yeniden koşturulmadı. Geometri, boya ve 4a materyal kabulü Yüzey.4a–6 kayıtlarında. Bu çalışmanın sabit çekimlerinde PriWild'ın gölgeli patika kenarı ve 1 km Valley'nin iki izli yolundaki yeşil orta şerit görülebiliyor.

**Profil geçişi.** Valley 1 km'de High → Medium → Low → Ultra → Cinematic → High sırası gerçek WebGPU'da çalıştırıldı. Her adımda bekleyen boya sayfaları tamamlandı ve ayrılan boya dizisi tablodaki boyuta eşleşti. Aynı pozdaki çarpışma gövdelerinin kimliği ve yükseklik dizisi boyutu eşleşti. Kayıt `.forge-cache/yuzey7-small/road-profiles.json` içinde.

**WebGL2 test kipi.** Eski PriWild sahnesi 16 vertex özniteliği sınırını, bölgesel boya ise 16 fragment doku birimi sınırını aşıyordu. CPU instancing solma ve bitki tohumunu aynı iki kanallı öznitelikte taşır. `?forceWebGL` kayıtlı tile kotu, boyası ve çarpışmasını birlikte kullanır. Yol mesh'leri yüklenir. Düzeltmeden sonra PriWild High'ın iki kolunda shader hatası görülmedi, açılış 120 sn içinde hazır olmadı. Valley 1 km'nin bölgesel kaydı Low ve High'da WebGL2 Play'de açıldı. İki profilde de 93 yol mesh'i, dört çarpışma tile'ı, sıfır sayfa ve kaynak hatası görüldü. Başlangıçta TSL uyarıları kaydedildi. Geçişte kayıtlı tile yolu seçildi ve bölgesel boya dizisi ayrılmadı. Kayıtlar `.forge-cache/yuzey7-small/webgl-{low,high}.json` yanında.

**Odaklı doğrulama.** Altı pakette 41 birim testi, profil geçişi ve iki WebGL2 tarayıcı koşusu, tarayıcı TypeScript denetimi ve diff kontrolü geçti. Yüzey.7'nin ölçüm işleri tamamlandı. Yollu 1 km Valley'nin ve 4 km Valley'nin kare bütçesi ile PriWild High'ın WebGL2 Play açılışı açık.

**21 Aralık 2026 · Valley darboğazları ve düzeltmeler.** Yukarıdaki tablolarda geçen “önceki” ve “bölgesel” iki ayrı yol kaydıdır. Aşağıdaki karşılaştırmada her kayıt kendi ilk ölçümüyle eşleştirildi. Aynı yerel proje kopyaları, `generation.json` kamera anahtarları, 10 sn ısınma, RTX 3060, Chrome 159.0.8154.108, gerçek WebGPU, High, 1920 × 1080 ve DPR 1 kullanıldı. Kalite uyarlaması kapalı. High geometri aralığı 25 cm, menzil 32 m, boya pencereleri 32 / 64 / 128 m ve örnek aralıkları 25 / 50 / 100 cm olarak kaldı.

- **1 km GPU.** Yürüyüş başlangıcında bölgesel kayıt açıkken yalnız arazi çizim bileşenleri ayrıldı. Her adımda ilk 14 kare atıldı, 60 sabit adımın GPU çizim ortalaması alındı. Temel arazi 10,49 ms, yol materyaliyle 14,07 ms, geometri de eklenince 15,73 ms, boyayla birlikte 16,27 ms ölçüldü. Tam görünümü geri kurunca 16,25 ms elde edildi. Bunlar tüm sahne süreleridir. Malzeme ve boya sonuçlarını iz ve hava dallarından önce bir kez hesaplatınca üretilen ana fragment shader'ında boya penceresi hesabı tek kopyaya indi. Tam görünüm aynı pozda 12,10 ms sürdü.
- **1 km sürüş.** İlk kayıtta arazi 6,73 ms idi. Ayrı CPU profilli koşuda 7,16 ms'nin 3,43 ms'si yükseklik ızgarasına, 2,61 ms'si boyaya gitti. Spline koridoru sorgusu CPU örneklerinin %16,4'ünü tek başına aldı. Alt parça vektörleri artık bir kez hesaplanıyor. Kazanamayacak adaylar kesin mesafe hesabından önce eleniyor. Yükseklik sorgusu boya şeritlerini işlemiyor. LOD komşuluğunda sayısal anahtar kullanılıyor. Son sürüşte arazi 2,59 ms, ızgara 0,60 ms ve boya 1,29 ms. Boya p95'i 9,40 ms, ızgara p95'i 6,10 ms. Aynı karede gerçekleşmeleri gerekmediği için p95 değerleri toplanmaz.
- **Doku aktarımı.** Kaydırma sırasında 288 × 288 RG32F dokunun tamamı yeniden yükleniyordu. Yeni dizide her 32 × 32 sayfa dört 16 × 16 blok içeriyor. Örtüşen örnekler yerinde kalıyor, boşalan bloklar temizleniyor ve yalnız değişen sayfalar yükleniyor. Uzak tile değişimleri pencereyi sıfırlamıyor. 1 km sürüşte RG32F yazımı 55,05 → 4,72 MiB, boya dizisi 3,07 → 3,07 MiB. İlk değerler biçime göre sayaç eklenen teşhis koşusundan. 4 km uçuşta iki ölçümde de sıfır boya sayfası yüklenirken RG32F yazımı 165,16 → 0 MiB oldu. Sürüşte 112,01 → 9,27 MiB ölçüldü.
- **4 km CPU.** Chrome CPU profilli eski / bölgesel çiftte motorun rAF işleyicisi p95'i 22,70 / 24,50 ms, uçuşta 23,90 / 25,00 ms oldu. Uçuşta bu p95'e ulaşan veya aşan işleyiciler ortalama 32,09 / 35,39 ms sürdü. Bunun 20,48 / 23,37 ms'si çizim gönderimi, 1,08 / 2,09 ms'si arazi güncellemesi. Uçuşun tamamında render pipeline CPU örneklerinin %43,5 / %41,6'sını, GPU güdümlü görünürlük hazırlığı %13,5 / %13,0'ını, bitki hücreleri için jeolojik oluşum seçimi %9,8 / %10,1'ini aldı. İki kolda da her hücre isteğinde 2.302 kutunun sınırları tekrar hesaplanıyordu. Artık oluşum listesi başına sınırlar bir kez hesaplanıyor. Valley 4 km verisiyle 64 m'lik 4.096 hücrenin bağımsız Node karşılaştırmasında aynı sırada 2.901 eşleşme alındı. Isınmış sorguların toplamı 529,26 → 32,93 ms oldu (`y7ref/formation.json`). Bu süre ayrı bir sorgu deneyi, kare kazancı olarak yorumlanamaz.

**Tekrar ölçümü.** Son koşuda CPU örnekleyicisi kapalı. Ana iş parçacığı ortalaması kesitlerin kare sayılarıyla ağırlıklandırılmış Chrome `TaskDuration` farkı. İşleyici p95'i motorun simülasyon ve gönderimi kapsayan rAF çağrısında geçen duvar süresi. Tarayıcının bu çağrı dışındaki işleri ve rAF aralığı ayrı. Gönderim GPU beklemesi içerebilir. GPU çizimi yuvarlanan ortalama, compute rota sonundaki sabit poz ölçümüdür. Süreler ms.

| Sahne | Kare ort. / p95 / p99 ilk → son | Son CPU ana ort. / işleyici p95 / gönderim ort. | Son GPU çizim / compute ort. | Son arazi ort. / p95 |
| --- | ---: | ---: | ---: | ---: |
| TGE Coast | 4,20 / 6,20 / 13,60 → 4,58 / 7,00 / 9,40 | 4,56 / 5,30 / 2,24 | 2,59 / 0,34 | 0,08 / 0,20 |
| TGE Valley | 5,00 / 8,70 / 10,80 → 4,61 / 6,10 / 7,50 | 4,62 / 5,60 / 3,48 | 2,29 / 0,40 | 0,06 / 0,10 |
| Valley 1 km eski | 12,92 / 17,40 / 32,90 → 12,55 / 16,70 / 32,10 | 12,58 / 15,80 / 10,26 | 8,37 / 0,78 | 0,13 / 0,30 |
| Valley 1 km bölgesel | 19,20 / 35,50 / 53,00 → 14,46 / 31,40 / 34,60 | 14,49 / 21,50 / 10,49 | 10,58 / 0,77 | 1,59 / 8,70 |
| Valley 4 km eski | 15,04 / 32,30 / 41,20 → 15,57 / 33,00 / 45,30 | 15,59 / 22,40 / 11,35 | 7,91 / 0,66 | 0,29 / 0,50 |
| Valley 4 km bölgesel | 16,13 / 33,20 / 45,10 → 14,06 / 30,60 / 36,90 | 14,06 / 19,60 / 9,73 | 8,86 / 0,63 | 0,92 / 3,30 |

**Rota aktarımı.** Daha fazla kare çizildiğinde toplam buffer yazımı artabildiği için kare başına miktar da verildi. HTTP sütunu son koşudaki kaynak aktarımıdır.

| Sahne | Doku ilk → son, MiB | Doku farkı, MiB | Buffer ilk → son, MiB | Buffer ilk → son, KiB/kare | HTTP, MiB | Boyanan / yüklenen sayfa |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TGE Coast | 0,26 → 0,26 | 0,00 | 84,28 → 77,98 | 24,17 → 24,37 | 0,05 | 0 / 0 |
| TGE Valley | 0,26 → 0,26 | 0,00 | 381,76 → 415,99 | 130,31 → 130,91 | 0,05 | 0 / 0 |
| Valley 1 km eski | 2,45 → 2,45 | 0,00 | 685,88 → 696,27 | 425,92 → 420,14 | 0,19 | 0 / 0 |
| Valley 1 km bölgesel | 63,37 → 12,10 | -51,27 | 386,22 → 576,17 | 356,30 → 399,73 | 0,19 | 1.058 / 827 |
| Valley 4 km eski | 114,13 → 114,13 | 0,00 | 2.703,69 → 2.578,69 | 462,51 → 456,45 | 16,18 | 0 / 0 |
| Valley 4 km bölgesel | 432,24 → 129,83 | -302,41 | 2.734,17 → 3.248,37 | 501,57 → 519,50 | 16,40 | 1.944 / 1.183 |

**Bütçe ve kalan maliyet.** Yolsuz TGE kontrolleri 14 ms ortalama ve 16,6 ms p95 sınırlarını karşıladı. Coast'ta tekil 160,20 ms kare de görüldü. Yollu 1 km'de eski kolun p95'i sınırın 0,10 ms üzerinde. Bölgesel kol ortalamada 0,46 ms, p95'te 14,80 ms aşıyor. GPU çizim farkı ilk çiftte +6,44 ms iken son çiftte +2,21 ms. Sürüşte işleyici p95'ine ulaşan veya aşan 38 karede ortalama 27,06 ms'nin 13,34 ms'si gönderim, 11,54 ms'si arazi güncellemesiydi. Bunun 9,32 ms'si boya sayfalarına gitti. Yürüyüşte ise aynı ölçüte göre 22,80 ms'nin 18,74 ms'si gönderimdi.

4 km'de iki kol da 14 / 16,6 ms karşılaştırma sınırlarını aşıyor. Son çiftte bölgesel yol ortalama +0,64 ms arazi güncellemesi, +0,95 ms GPU çizimi ve +15,70 MiB doku yazımı getirdi. Eski kolun kare p95'i kendi ilk ölçümünden 0,70 ms yüksek. Son çiftte bölgesel kolun kare p95'i eski koldan 2,40 ms düşük, gönderim ortalaması da 1,62 ms daha kısa. Tek koşu bu farkın yoldan kaynaklandığını göstermiyor. Bölgesel sürüşte arazi 3,02 → 2,05 ms. Uçuşta işleyici p95'ine ulaşan veya aşan karelerde eski / bölgesel işleyici ortalaması 35,46 / 31,72 ms, gönderim 25,03 / 22,88 ms, arazi 1,53 / 1,53 ms. Bölgesel kolun en uzun işleyicisinde 305,10 ms'nin 296,10 ms'si gönderimde, arazi 0,50 ms. Bu sıçramanın nedeni gönderim içinde henüz ayrıştırılmadı. Bölgesel iki sahnede de doku yazımı azalırken kare başına buffer yazımı arttı. Boyanan ve yüklenen sayfa sayıları değişmedi, kesit sonlarında bekleyen sayfa yoktu. Sıradaki Yüzey.7 işi hızlı sürüşte boya üretimindeki yığılmayı azaltmak ve 4 km'de gönderim sıçramalarını görünürlük, çizim hazırlığı ve GPU beklemesi olarak ayırmak.

**Doğrulama sınırı.** On bir dosyada 76 odaklı test, tarayıcı TypeScript denetimi ve başlıklı WebGPU geometri testi geçti. Altı koşuda da sayfa ve kaynak hatası yoktu. GPU ile CPU kot farkı en çok 0,49 mm. Kamera dönüşünde fark sıfır. İlk kodla (`f73d9614`) yeni kodun bölgesel yüzey sorguları, Valley 1 km'de 39.022 ve 4 km'de 136.904 rota ve spline çevresi örneğinde aynı kotu ve aynı katman ağırlıklarını verdi. 1 km son pozunda iki iz ve yeşil orta şerit korunuyor. Yüzey.6'daki kullanıcı kontrollü yürüyüş ve sürüş tekrar edilmedi. PriWild High WebGL2 açılışı açık kaldı.

**Yerel kayıtlar.** `.forge-cache/yuzey7-small/` altında 1 km yol çifti, `.forge-cache/yuzey7/` altında 4 km çifti ve yolsuz kontroller bulunuyor. İlk TGE verisi `before/report.json`, ilk yol çiftleri `final/report.json`. `FORGE_ROAD_DIAG=1` ile alınan profiller `diag/`, yeni ölçümler `optimized/report.json`. 4 km eski kolun ilk tekrarı birim testiyle çakıştığı için tabloda bu kol için yalnız `yuzey7/optimized-isolated/report.json` kullanıldı. Sabit poz deneyleri `yuzey7-small/{stages,paintShared}.json`, yüzey karşılaştırması `y7ref/compare.json`, geometri testi `yuzey2-gpu-3tenXJ/geometryGpu.json`. Her son değer tek bir rota koşusundan geliyor.

**21 Aralık 2026 · Yüzey.7 sürüş ve uçuş takılmaları.** Karşılaştırma tabanı `ff9e7f5c` ile kayda geçen son ölçümler. 4 km eski yol için `optimized-isolated`, diğer sahneler için `optimized` kullanıldı. Aynı yerel dünyalar, `generation.json` anahtarları, 10 sn ısınma, i5-11400F, RTX 3060 (610.60), başlıklı Chrome 159.0.8154.108 ve gerçek WebGPU kullanıldı. High, 1920 × 1080, DPR 1, uyarlama kapalı. Geometri 25 cm, menzil 32 m, boya pencereleri 32 / 64 / 128 m, örnek aralıkları 25 / 50 / 100 cm. Süreler ms.

**Boya.** 25 m/sn sürüşte bir pencere kenarının geçilmesi sekiz sayfa istiyor. Birkaç seviye aynı karede kayabiliyor. [Boya güncellemesi](../../src/render/sync/terrainRegionPaint.ts) talep üzerine işlediği 12 sayfalık sırayı ve sekiz karelik geçişi koruyor. O karede bölge örneklemediyse hareket yönünde 24 kare içinde geçilebilecek kenarlardan en yakınını önce işliyor. High'da kare başına en çok iki dolu sayfa hazırlıyor. CPU'da dünya adresiyle en çok 48 sayfa tutuyor (örnek dizileri en çok 0,42 MiB). Düzenleme, tile geçiş bildirimi ve başlangıç noktası değişimi bu örnekleri siliyor. Eksik sonuçlar talep anında yeniden hesaplanıyor. Yükleme ve görünürlük sırasını pencerenin gerçek konumu belirliyor.

[Spline sorgusu](../../src/engine/terrain/landscape.ts) sabit yarıçaplı, sert kenarlı parçalarda en yakın adayı seçerken sınıra veya eşitliğe yakın sonuçları özgün `hypot` ile karşılaştırıyor. [Yol kesiti](../../src/engine/terrain/roadRegions.ts) aşınma katsayısını parça başına hesaplıyor, şerit maskesinde geçici dizi ve tek katmanda sıralı harita ayırmıyor. Çok katmanlı kesişimlerde son uygulama sırası korunuyor.

**4 km uçuş teşhisi.** [Ölçüm betiğinde](../../tests/smoke/yuzey/roadBudget.mjs) `FORGE_ROAD_SUBMIT=1` iç içe çağrıların sürelerini bir kez sayıyor. İlk üç süre sütunu her uçuşun en uzun CPU işleyicisine ait. İlk teşhis çiftinde boyanın kare başına tek sayfa hazırlayan denemesi açıktı. Hazırlık `triangles.update`, görünürlük GPU güdümlü elemenin CPU bölümü, compute CPU'da komut hazırlığı, shader senkron three düğüm derlemesi. Diğer renderer süresi sahne, nesne, binding, pipeline ve çizim kodlamasını kapsıyor. API sütunu `writeBuffer`, `submit`, `finish` ve `getCurrentTexture` çağrılarında geçen süre. Kalan küçük fark diğer host işlemleri ve sayaç çözünürlüğünden geliyor.

| Yol / teşhis | İşleyici / gönderim | Görünürlük / compute / hazırlık | Shader / diğer renderer / API | Kuyruk medyan / p95 |
| --- | ---: | ---: | ---: | ---: |
| Eski, önce | 219,30 / 210,20 | 1,90 / 1,40 / 0,30 | 172,50 / 30,60 / 3,20 | 36,30 / 79,10 |
| Bölgesel, önce | 159,70 / 156,70 | 0,80 / 0,80 / 0,10 | 139,60 / 12,90 / 2,40 | 33,00 / 105,60 |
| Eski, sonra | 115,40 / 98,50 | 1,50 / 0,90 / 0,20 | 69,50 / 24,60 / 1,60 | 30,10 / 135,90 |
| Bölgesel, sonra | 121,20 / 110,20 | 1,60 / 1,00 / 0,20 | 78,10 / 27,20 / 2,10 | 32,30 / 79,20 |

Kuyruk sütunu tüm uçuşta her 16 karede bir, önceki sorgu sonuçlanmışsa alınan `onSubmittedWorkDone` örneklerinden (sırayla 129 / 148 / 156 / 144). Kuyruk tamamlanana ve tarayıcı yanıtı işleyene kadar geçen asenkron süreyi gösterir. Ana iş parçacığı bu sorguyu beklemedi. Sürücü içinde CPU'nun GPU'yu beklediği kesin süre bu API ile ayrılmıyor. Önceki 296,10 ms'lik gönderimin alt sayaçları yoktu. Yeni çiftte en büyük sıçrama her iki kolda da uçuşun başlamasından yaklaşık 24,8 sn sonra altı kaya grubunun göl yansımasında aynı karede senkron shader üretmesine denk geldi. Ayrı izde altı grup hazırlık sırasında sahnedeydi. Ana kameranın mesafe ve görüş elemesi nedeniyle yansıma programları ilk çizimde üretiliyordu.

[Yansıma hazırlığı](../../src/render/sync/puddleReflections.ts) sahnede yüklü statik örnek gruplarını yalnız derleme listesini kurarken görünür yapıyor ve eleme durumunu hemen geri yüklüyor. Bu iş ilk yansıma öncesindeki asenkron hazırlığa taşındı. Son çiftte altı grubun aynı karedeki sıçraması tekrarlanmadı. Uçuşta işleyici p95 ve üzerindeki karelerde senkron shader üretimi eski / bölgesel yolda ortalama 5,46 / 3,23 → 1,31 / 1,75 ms oldu. İki kolda da göl ve asfaltın birlikte çizildiği karede, ayrıca bölgesel kolda yağış siperi hazırlanırken senkron işler kaldı. Teşhis sayaçları ek yük getirdiği için bütçe aşağıdaki ayrı koşudan hesaplandı.

**4 km uçuş başlangıcı.** Aynı yer rotasının ardından uçuşun ilk 4,3 sn'si ayrıca kaydedildi. `FORGE_ROAD_SUBMIT=flight` uçuş başında devreye giriyor. Compute içindeki `writeBuffer` süresi compute'a dahil. 60 ms üzerindeki gönderimlerden sonra kuyruk tamamlanması ayrıca izleniyor. Her satır ilgili koşuda en çok compute verisi yazılan kareyi gösteriyor. İlk iki satır boya ve yansıma düzeltmelerinin ardından, son ikisi ilk tampon aktarımı da düzeltildikten sonra alındı.

| Yol | Uçuş zamanı (sn) | İşleyici / gönderim | Görünürlük / hazırlık / compute | Compute yazımı (çağrı / MiB / ms) | Diğer renderer / submit + finish / hedef alma |
| --- | ---: | ---: | ---: | ---: | ---: |
| Eski, önce | 1,649 | 29,20 / 19,60 | 1,10 / 0,10 / 5,90 | 132 / 11,44 / 4,50 | 7,90 / 0,30 / 4,30 |
| Bölgesel, önce | 1,636 | 306,20 / 298,10 | 1,10 / 0,10 / 280,40 | 114 / 11,60 / 275,40 | 16,20 / 0,20 / 0,00 |
| Eski, sonra | 1,808 | 20,30 / 11,60 | 1,20 / 0,20 / 3,10 | 144 / 4,10 / 1,80 | 6,80 / 0,30 / 0,00 |
| Bölgesel, sonra | 2,242 | 35,20 / 26,80 | 1,10 / 0,10 / 19,30 | 138 / 4,18 / 17,90 | 6,00 / 0,20 / 0,00 |

İlk iki karede senkron shader üretimi, boya ve ızgara sıfır. İki kolda da compute yazımı medyanı yaklaşık 65 KiB. Tampon düzeltmesi öncesinde bölgesel kolda CPU süresinin 275,40 ms'si yazım çağrıları içinde geçti. GPU kuyruk bildirimi ayrıca 120,60 ms sonra geldi. Önceki 296,10 ms'lik gönderimin kendisinde bu sayaçlar yoktu. Düzeltme öncesi başka bir kısa çiftte eski / bölgesel tepede compute 50,90 / 70,00 ms, yalnız 4 ms'den uzun compute yazımları 30,60 / 50,40 ms tuttu. Başka bir bölgesel ölçümde 305,60 ms gönderimin 286,20 ms'si compute içindeydi. Yazımda geçen süre hem eski hem bölgesel yolda değişken. Aynı düzeydeki aktarımın her seferinde aynı gecikmeye yol açtığı gösterilemedi.

**İlk aktarımın tekrarı.** Ayrı bir izde 11.918.820 bayt compute yazımının 11.917.120 baytını nesne örneklerindeki güncelleme aralıkları açıkladı. O karede değiştirilen yuvalar 2.610.880 bayt, her grupta ilk ve son değişiklik arasındaki toplam aralık 3.596.240 bayttı. On grubun ilk doldurma aralığı (sürüm 1) hâlâ bekliyordu. Three, WebGPU tamponunu oluştururken tüm diziyi eşlenmiş belleğe kopyalıyor. Bu yol, olağan kısmi yazımlardan farklı olarak `updateRanges` listesini temizlemiyor. İlk düzenlemede eski ve yeni aralık birleşip bir daha yazılıyordu.

[GPU örnek deposu](../../src/render/gpu/gpuInstances.ts) iki tamponun da henüz oluşturulmadığı doğrulanınca ilk dolum aralığını ayrıca sıraya koymuyor. Önceden bağlanan tamponlar ve arada çizim yapılmadan biriken düzenlemeler eski birleştirme yolunda kalıyor. Eleme, çizim sayısı ve veri görünürlüğü için yeni bir gecikme eklenmedi.

Uçuşun ilk 4,3 sn'sinde en büyük compute yazımı iki kolda da yaklaşık %64 azaldı. En uzun gönderim eski yolda 34,00 → 44,90 ms ve bölgesel yolda 298,10 → 77,60 ms oldu. Bölgesel son tepenin 74,40 ms'si renderer'ın nesne çiziminde, 1,10 ms'si compute içindeydi. Bu karede kuyruk bildirimi 291,90 ms sonra geldi. Aynı koşuda başka bir karede compute yazımı 44,20 ms'ye ulaştı. Tablodaki en büyük aktarım ile en yavaş kare her zaman çakışmıyor.

**Profil kapalı tam rotalar.** Tablodaki oklar her sahnenin kendi tabanından yeni koşuya geçişi gösterir. `FORGE_ROAD_DIAG` ve `FORGE_ROAD_SUBMIT` kapalı. Ağır testler ve rotalar sırayla çalıştırıldı. CPU ana ortalaması kare sayısıyla ağırlıklı `TaskDuration`, işleyici süresi motorun rAF çağrısı, GPU çizimi hareketli timestamp ortalaması, compute son pozda 24 adımın ortalaması. Boya ve ızgara arazi süresine dahil.

| Sahne | Kare ort. / p95 / p99 | CPU ana ort. / işleyici p95 / gönderim ort. | GPU çizim / compute | Arazi / boya / ızgara ort. |
| --- | ---: | ---: | ---: | ---: |
| TGE Coast | 4,58 / 7,00 / 9,40 → 4,30 / 8,00 / 19,20 | 3,92 / 4,60 / 1,93 | 2,54 / 0,34 | 0,07 / 0,00 / 0,00 |
| TGE Valley | 4,61 / 6,10 / 7,50 → 4,53 / 5,80 / 7,10 | 4,57 / 5,30 / 3,44 | 2,24 / 0,40 | 0,06 / 0,00 / 0,00 |
| Valley 1 km eski | 12,55 / 16,70 / 32,10 → 12,48 / 16,10 / 30,50 | 12,53 / 15,10 / 10,21 | 8,57 / 0,76 | 0,13 / 0,00 / 0,00 |
| Valley 1 km bölgesel | 14,46 / 31,40 / 34,60 → 14,46 / 30,50 / 34,10 | 14,52 / 18,60 / 10,64 | 10,96 / 0,78 | 1,46 / 0,69 / 0,25 |
| Valley 4 km eski | 15,57 / 33,00 / 45,30 → 13,50 / 29,50 / 36,40 | 13,34 / 17,80 / 9,86 | 7,99 / 0,61 | 0,21 / 0,00 / 0,00 |
| Valley 4 km bölgesel | 14,06 / 30,60 / 36,90 → 14,15 / 30,50 / 37,00 | 14,11 / 18,60 / 9,73 | 9,27 / 0,63 | 0,88 / 0,22 / 0,06 |

**Aktarım.** Parantez içi aynı sahnenin önceki ölçümüne göre fark. `writeTexture`, `writeBuffer` ve HTTP toplamları MiB, buffer'ın kare başına karşılığı KiB. Hesaplamalar yuvarlama öncesi değerlerle yapıldı.

| Sahne | Doku (fark) | Buffer (fark) | Buffer KiB/kare | HTTP (fark) | Boyanan / yüklenen |
| --- | ---: | ---: | ---: | ---: | ---: |
| TGE Coast | 0,26 (0,00) | 82,63 (+4,65) | 24,37 → 24,25 | 0,05 (0,00) | 0 / 0 |
| TGE Valley | 0,26 (0,00) | 414,95 (-1,04) | 130,91 → 128,22 | 0,05 (0,00) | 0 / 0 |
| Valley 1 km eski | 2,45 (0,00) | 721,60 (+25,33) | 420,14 → 432,88 | 0,19 (0,00) | 0 / 0 |
| Valley 1 km bölgesel | 12,10 (0,00) | 580,59 (+4,42) | 399,73 → 403,34 | 0,19 (0,00) | 1.060 / 828 |
| Valley 4 km eski | 114,13 (0,00) | 3.137,31 (+558,63) | 456,45 → 481,79 | 16,40 (+0,22) | 0 / 0 |
| Valley 4 km bölgesel | 127,06 (-2,78) | 3.214,92 (-33,45) | 519,50 → 517,05 | 16,18 (-0,22) | 1.944 / 1.183 |

**Sürüş.** Bölgesel yolda sürüş kesitinin işleyici p95'ine ulaşan veya aşan kareler ayrı seçildi. 1 km'de 38 → 41, 4 km'de 83 → 82 kare. Boya p95'i tüm sürüşten hesaplandı. Önceden hazırlanan sayfaların bir kısmı rota bitişi, yön değişimi veya geçersiz kılma nedeniyle kullanılmayabiliyor.

| Rota | Boya ort. / p95 | Izgara ort. / p95 | Yavaş işleyicilerde boya / ızgara ort. | Ön hazırlık / kullanılan / talep üzerine işlenen toplam sayfa |
| --- | ---: | ---: | ---: | ---: |
| Valley 1 km bölgesel | 1,29 / 9,40 → 1,20 / 2,70 | 0,60 / 6,10 → 0,42 / 4,40 | 9,32 / 1,49 → 2,76 / 1,72 | 976 / 865 / 929 |
| Valley 4 km bölgesel | 0,83 / 6,30 → 0,80 / 1,70 | 0,25 / 2,30 → 0,23 / 2,00 | 3,58 / 0,53 → 1,33 / 0,69 | 1.928 / 1.806 / 1.944 |

**1 km ara koşuları.** Boya ve yansıma düzeltmelerinden sonra, tampon değişikliğinden önce profil kapalı iki ölçüm çifti kaydedildi. Eski yol ort. / p95 / p99 değerleri 12,29 / 15,40 / 30,60 ve 12,47 / 15,40 / 30,70. Bölgesel yol 15,63 / 32,80 / 44,00 ve 15,19 / 31,80 / 35,30. Sürüşte en yavaş işleyicilerde boya 5,63 ve 3,57 ms'ye indi, gönderim 21,88 ve 20,68 ms'ye çıktı. İki ara koşuda da toplam kare süresi tabandan daha kötüydü. Son koşunun farkını tek başına tampon düzeltmesine bağlamak için yeterli tekrar yok.

**1 km son sürüşü.** Yavaş işleyicilerde toplam 27,06 → 23,11 ms, arazi 11,54 → 5,37 ms, gönderim 13,34 → 15,39 ms. Bu karelerde boya ortalaması %70 düştü. Tüm sürüşte boya ve RG32F yazımı 3,07 → 3,08 ve 4,72 → 4,71 MiB. Tüm rotada GPU çizimi 10,58 → 10,96 ms, arazi 1,59 → 1,46 ms. Tabana göre kare ortalaması iki ondalıkta aynı kaldı, p95 0,90 ms düştü.

**4 km son uçuşu.** Profil kapalı tam rotada en uzun gönderimler aşağıda. Göl geçişindeki iyileşme tampon değişikliğinden önce de ölçüldü. Bölgesel erken sıçrama tabanda ve son koşuda uçuş başladıktan 1,816 sn sonra gerçekleşti. CPU işleyicisi 305,10 → 109,30 ms, arazi 0,50 → 0,30 ms. Son koşuda bu noktada boya ve ızgara sıfır. Eski yolda son uçuşun en uzun gönderimi 23,57 sn sonra 99,00 ms sürdü.

| Yol | İlk 4,3 sn, taban → ara → son | Göl 24–26 sn, taban → ara → son | Yavaş işleyicilerde ort. gönderim / arazi, taban → son |
| --- | ---: | ---: | ---: |
| Eski | 29,70 → 159,60 → 35,90 | 241,90 → 40,30 → 41,10 | 25,03 / 1,53 → 16,90 / 1,24 |
| Bölgesel | 296,10 → 301,10 → 100,60 | 164,50 → 40,40 → 50,60 | 22,88 / 1,53 → 17,58 / 1,76 |

**4 km karşılaştırması.** Son çiftte bölgesel eksi eski farkı ortalama kare +0,65 ms, CPU ana +0,76 ms, gönderim −0,12 ms, arazi +0,68 ms, GPU çizim +1,28 ms, doku +12,93 MiB, buffer +77,60 MiB. Bölgesel sürüşte boya / RG32F yazımı tabanda ve son koşuda 5,22 / 9,27 MiB. Eski yolun kendi p95 aşımı 12,90 ms. İki kolda da gönderim baskısı var. Bölgesel yolun arazi ve GPU maliyeti ayrıca görülüyor. Tek koşu ve akıştaki HTTP farkı nedeniyle iki kolun toplam farkı doğrudan yol maliyeti sayılamaz.

**Bütçe açık.** Hedef ortalama ≤14 ve p95 ≤16,6 ms. Yolsuz TGE Coast ve Valley ile 1 km eski yol bütçede. Coast p99'u 9,40 → 19,20 ms oldu, 16,6 ms'yi geçen kare sayısı 7/3.276 → 53/3.489. 1 km bölgesel yol ortalamada 0,46 ms, p95'te 13,90 ms aşıyor. 4 km bölgesel yol ortalamada 0,15 ms, p95'te 13,90 ms aşıyor. Tabanına göre ortalama 0,09 ms ve p99 0,10 ms yükseldi. Sıradaki Yüzey.7 işi iki rotada sık tekrarlanan 30 ms civarındaki karelerde nesne çizimi, kuyruk beklemesi ve kareler arası boşluğu ayırmak. Tekil sıçramaların azalması p95'i kapatmadı.

**Yüzey ve doğrulama.** On bir dosyada 74 odaklı test ile tarayıcı ve odaklı test TypeScript denetimleri geçti. `ff9e7f5c` ile 1 / 4 km'de 39.022 / 136.904 noktada kot ve katman ağırlıkları aynı. İki sürüş 60 Hz'de aynı kamera konumlarıyla tekrar oynatıldığında önceki yol sorgusunu talep anında kullanan referansla her karede boya atlası ve hazır olma dokusu bayt düzeyinde, bekleyen sayfa sayısı da bire bir aynıydı. Gerçek WebGPU boya testinde genişlik hatası 2,87 mm, dikiş genişliği farkı 0,71 mm. Kaydırma ve geri dönüşte fark sıfır. Tam koşularda kaynak ve sayfa hatası görülmedi, her kesit sonunda bekleyen sayfa sıfır. Yüzey.6 kullanıcı kontrollü yürüyüş ve sürüş tekrar edilmedi.

**Yerel kayıtlar.** Profil kapalı tam rotalar `.forge-cache/yuzey7-small/mapped/report.json` ve `.forge-cache/yuzey7/mapped/report.json`. Tampon değişikliği öncesi ara koşular iki dizinde `followup/report.json`, 1 km tekrarı `yuzey7-small/repeat/report.json`. Ayrıntılı teşhisler `.forge-cache/yuzey7/{submit-detail,submit-projected}/report.json`, kısa uçuş teşhisleri `.forge-cache/yuzey7/{early,compute,writes,flight-start,dirty,pending,flight-mapped}/report.json`. Yüzey karşılaştırması `.forge-cache/y7baseline/compare.json`, sürüş tekrarı `.forge-cache/y7drive.mjs`, boya testi `.forge-cache/yuzey3-gpu-NTyAVK/paintGpu.json`.

**21 Aralık 2026 · Yüzey.7 kare zamanlaması ve ortak motor maliyeti.** Karşılaştırma tabanı `a9713671`'in iki `mapped/report.json` kaydı. Önce ham rAF aralıkları kesit başına ayrıldı. Aşağıdaki sayımlar özgün ölçümün ham kayan nokta değerleriyle yapıldı. 28–35 ms sütunu kümelenmenin çevresini, 30–35 ms aynı kümenin dar aralığını gösteriyor. Son üç sütun ayrı bir teşhis koşusunun p95 değerleridir (`FORGE_ROAD_SUBMIT=1` ve `FORGE_ROAD_TRACE=1`). Teşhis sayaçları ek yük getirir. Süreler ms.

| Sahne / kesit | Taban kare | >16,6 ms | 28–35 / 30–35 ms | Taban p95 | Teşhis rAF p95 | İşleyici başlangıçları p95 | Compositor DrawFrame p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| TGE Coast | 3.489 | 53 | 3 / 2 | 8,00 | 7,30 | 7,20 | 7,21 |
| TGE Valley | 3.314 | 0 | 0 / 0 | 5,80 | — | — | — |
| 1 km eski / yürüyüş | 466 | 20 | 10 / 8 | 16,00 | 33,90 | 22,70 | 22,84 |
| 1 km eski / sürüş | 912 | 24 | 11 / 3 | 15,60 | 25,00 | 19,90 | 19,99 |
| 1 km eski / sıçrama | 329 | 25 | 6 / 6 | 20,60 | 34,20 | 27,00 | 26,60 |
| 1 km bölgesel / yürüyüş | 384 | 43 | 18 / 17 | 26,50 | 34,50 | 29,90 | 30,25 |
| 1 km bölgesel / sürüş | 789 | 121 | 55 / 47 | 31,00 | 34,80 | 29,30 | 29,94 |
| 1 km bölgesel / sıçrama | 301 | 29 | 13 / 11 | 23,40 | 31,20 | 21,60 | 21,55 |
| 4 km eski / yer | 1.637 | 100 | 24 / 18 | 17,40 | 32,80 | 23,50 | 23,45 |
| 4 km eski / uçuş | 2.753 | 504 | 207 / 140 | 31,90 | 35,00 | 32,80 | 33,83 |
| 4 km eski / ışınlanma | 461 | 42 | 10 / 6 | 24,00 | 30,00 | 21,40 | 22,40 |
| 4 km eski / sürüş | 1.817 | 247 | 97 / 60 | 29,40 | 34,20 | 31,40 | 31,55 |
| 4 km bölgesel / yer | 1.583 | 117 | 46 / 30 | 19,70 | 33,30 | 25,90 | 26,06 |
| 4 km bölgesel / uçuş | 2.684 | 528 | 216 / 135 | 32,00 | 34,60 | 32,20 | 32,73 |
| 4 km bölgesel / ışınlanma | 480 | 32 | 11 / 4 | 19,40 | 31,50 | 21,80 | 24,29 |
| 4 km bölgesel / sürüş | 1.620 | 366 | 162 / 110 | 31,10 | 32,70 | 25,40 | 25,43 |

<a id="yuzey-7-zaman"></a>

**Zaman eşleştirme.** Önceki betik rAF aralığı bittiğinde aynı zaman damgasındaki yeni motor işleyicisini okuyordu. [Ölçüm betiği](../../tests/smoke/yuzey/roadBudget.mjs) artık aralığın başındaki işleyicinin gönderim, arazi, boya ve ızgara değerlerini o aralıkla kaydediyor. Başlangıç/bitiş rAF damgaları, gerçek işleyici başlangıç ve bitiş saatleri, sonraki işleyiciye kadar boşluk ve rAF zaman damgasına göre işleyici başlangıç gecikmesi ayrı. Her örnekte motor ile rota rAF damgaları eşitliği denetlendi. Chrome `FireAnimationFrame` olaylarının başlangıç ve süreleriyle 1 km'de 2.590/2.590, 4 km'de 10.571/10.790 ve Coast'ta 3.237/3.237 örnek 0,4 ms başlangıç ve 0,5 ms süre toleransında eşleşti. Eski ham kayıtlarda ayrıntılı gerçek başlangıç ve bitiş saatleri bulunmadığından o kayıtlara kesin eşleştirme uygulanamaz.

30,50 ms rAF aralığına denk gelen bir 1 km eski yol yürüyüş karesinde önceki işleyici 17,20 ms, sonraki işleyiciye boşluk 0,80 ms ve gerçek başlangıçlar arasındaki süre 18,00 ms idi. Başlangıç gecikmesi 13,60 → 1,10 ms değişti. Ardından 0,70 ms rAF aralığı geldi. Serbest kare hızında Chrome'un rAF zaman damgası dağılımı gerçek işleyici başlangıç aralığından farklılaşabiliyor. Compositor izindeki `DrawFrame` aralıkları gerçek işleyici başlangıçlarıyla yakın dağılım verdi. Ölçüm tarayıcı compositor çizim olaylarının zamanlamasını kapsıyor. Bütçe karşılaştırmasında v3.45'in rAF ölçütü korunuyor.

Son teşhis compositor p95'i 1 km eski yürüyüş/sürüş/sıçramada 15,96/15,86/16,07 ms, bölgeselde 19,40/23,06/16,72 ms. Dört km eski yer/uçuş/ışınlanma/sürüşte 16,28/28,82/22,05/24,56 ms, bölgeselde 18,07/33,89/29,80/26,95 ms. TGE Coast/Valley 6,14/6,03 ms. Örneğin son 1 km bölgesel sürüş teşhisinde rAF 32,50 ms, gerçek işleyici başlangıcı 23,30 ms ve compositor 23,06 ms p95 verdi.

**Gönderim.** Aşağıdaki değerler 28–35 ms rAF kümelerinde önce → son teşhis çiftinin ortalamasıdır. Coast ve TGE Valley'de tüm rota örnekleri kullanıldı. Hazırlık `triangles.update`, görünürlük GPU güdümlü elemenin CPU bölümü, compute çekirdek gönderimi, nesne `drawObjects` + `encodeDraw`, binding ve renderer kalan ayrık sürelerdir. Pipeline sütunu pipeline güncellemesi, senkron shader üretimi ve pipeline oluşturmanın toplamı. API sütununda `submit`, `finish` ve `getCurrentTexture` var. GPU tampon yazımı ayrı. İlk 1 km izinde ek benchmark olayları, son izlerde zamanlayıcı kökeni ve mevcut GPU sorgusunu gözleyen ek sayaçlar kullanıldı. Bu yüzden bileşen karşılaştırmaları teşhis kanıtıdır ve temiz kare bütçesinin yerine geçmez.

| Sahne | Küme kare önce → son | İşleyici / boşluk | Gönderim | Hazırlık / görünürlük / compute | Renderer / nesne / binding | Pipeline / writeBuffer / API |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Coast (tümü) | 3.237 → 3.561 | 3,64 / 0,99 → 3,30 / 0,91 | 2,44 → 2,21 | 0,00 / 0,48 / 0,17 → 0,00 / 0,44 / 0,14 | 0,38 / 0,56 / 0,47 → 0,32 / 0,50 / 0,46 | 0,06 / 0,10 / 0,19 → 0,05 / 0,08 / 0,19 |
| TGE Valley (tümü) | — → 3.082 | — → 4,45 / 0,41 | — → 3,68 | — → 0,00 / 0,59 / 0,62 | — → 0,30 / 1,04 / 0,71 | — → 0,09 / 0,19 / 0,10 |
| 1 km eski | 102 → 23 | 20,10 / 1,26 → 19,29 / 0,93 | 17,62 → 15,96 | 0,20 / 1,27 / 1,60 → 0,18 / 1,14 / 1,39 | 1,76 / 5,80 / 4,17 → 1,50 / 4,70 / 4,07 | 0,67 / 1,53 / 0,52 → 1,00 / 1,46 / 0,43 |
| 1 km bölgesel | 140 → 108 | 20,76 / 1,17 → 19,43 / 1,16 | 15,21 → 13,24 | 0,18 / 1,22 / 1,39 → 0,14 / 0,98 / 0,99 | 1,58 / 4,88 / 3,60 → 1,36 / 4,10 / 3,33 | 0,40 / 1,37 / 0,49 → 0,41 / 1,45 / 0,42 |
| 4 km eski | 572 → 426 | 18,99 / 3,15 → 17,86 / 3,69 | 15,13 → 13,80 | 0,23 / 1,62 / 1,33 → 0,22 / 1,37 / 1,11 | 1,70 / 4,38 / 3,56 → 1,55 / 3,90 / 3,44 | 0,53 / 1,19 / 0,48 → 0,60 / 1,09 / 0,42 |
| 4 km bölgesel | 659 → 608 | 19,00 / 2,85 → 18,75 / 2,81 | 14,18 → 13,93 | 0,22 / 1,44 / 1,28 → 0,20 / 1,42 / 1,10 | 1,62 / 4,06 / 3,33 → 1,62 / 4,02 / 3,38 | 0,44 / 1,25 / 0,44 → 0,50 / 1,14 / 0,45 |

Son teşhiste kümedeki mevcut GPU timestamp sorgusu sonuçları 1 km eski/bölgesel yolda sırasıyla 8/21 örnekte ortalama 9,08/10,16 ms, 4 km'de 145/226 örnekte 7,55/8,74 ms çizim süresi verdi. Kontroller tüm rota örneklerinde Coast 2,35 ms (96 sorgu), Valley 2,12 ms (1.024 sorgu). Mevcut perf örnekleyicisinin promise sonucu gözlendi ve CPU işleyicisi olağan akışta devam etti. Bütün rota boyunca her 16 karede bir ve önceki sorgu tamamlanmışsa alınan `onSubmittedWorkDone` medyan/p95 süreleri aşağıdadır. CPU işleyicisi ve senkron API çağrıları kendi duvar süreleriyle ölçüldü. Kuyruk bildirimi asenkron GPU tamamlanması ve tarayıcı yanıtına kadar geçen ayrı süredir.

| Sahne | Kuyruk bildirimi medyan / p95 önce → son | Son çizim timestamp bildirimi medyan / p95 (küme) |
| --- | ---: | ---: |
| Coast (tümü) | 135,00 / 213,80 → 144,05 / 216,80 | 143,20 / 209,20 |
| TGE Valley (tümü) | — → 9,80 / 15,20 | 9,70 / 15,20 |
| 1 km eski | 30,60 / 46,50 → 28,45 / 51,00 | 29,45 / 39,50 |
| 1 km bölgesel | 43,80 / 216,30 → 40,85 / 512,70 | 33,40 / 47,70 |
| 4 km eski | 30,65 / 57,80 → 31,50 / 65,90 | 33,90 / 63,40 |
| 4 km bölgesel | 34,00 / 67,70 → 35,50 / 102,40 | 35,70 / 63,10 |

**Ortak uçuş takılması.** İlk 4 km izinde işleyiciler arasında 5 ms'yi geçen 337/315 uçuş boşluğunda eski/bölgesel ortalama 12,32/11,77 ms, `TimerFire` örtüşmesi 9,63/9,00 ms. Son izde sıfır gecikmeli zamanlayıcıların kimliği çağıran yığınla eşleştirildi. Başlıca yığın three r187 `Renderer.compileAsync` içindeki `CompileScheduler.yield()` çağrısı. Kaynakta derleme diliminin eşiği 8 ms ve iş bölümü sonraki rAF'tan sonra bir zamanlayıcıyla sürüyor. Önceki `diag` CPU profillerinde uçuşta `compileAsync` altındaki CPU örneklerinin 1,55/1,61 saniyesi bu derleme yolu içinde, en büyük pay düğüm graph'ının `build` / `setup` işlemlerinde. Son izde 5 ms üzeri boşlukların gerçek duvar ve derleme diliminin CPU payı aşağıda.

| 4 km kesit | Eski / bölgesel uzun boşluk sayısı | Boşluk eski / bölgesel | Derleme zamanlayıcısı duvar eski / bölgesel | Derleme CPU eski / bölgesel |
| --- | ---: | ---: | ---: | ---: |
| Yer | 13 / 14 | 9,11 / 8,98 | 5,23 / 5,15 | 5,17 / 5,14 |
| Uçuş | 306 / 301 | 11,40 / 12,79 | 8,65 / 9,89 | 8,45 / 9,69 |
| Işınlanma | 29 / 35 | 9,14 / 10,35 | 5,03 / 7,42 | 4,98 / 7,14 |
| Sürüş | 90 / 104 | 13,51 / 11,86 | 11,52 / 9,31 | 11,26 / 9,17 |

Uçuşta model yükleyicisinin `frameTurn` zamanlayıcılarının aynı boşluklardaki payı 0,14/0,21 ms. İki yolun ortak CPU yükü sahnenin nesne gönderimiyle yeni shader hazırlığının peş peşe gelmesi. 1 km bölgesel sürüşte boya/ızgara yükü de buna ekleniyor. Derleme zamanlayıcısındaki CPU süresi Chrome izinin `tdur` değerinden hesaplandı.

**Ölçülmüş maliyetlere yönelik düzenlemeler.**

- GPU güdümlü görünümün sönüm kökeni [görünüm katmanı](../../src/render/gpu/cullViewBuffers.ts) başına paylaşılan render uniformuna taşındı. Yansıma ve gölge katmanlarının kendi kamera değerleri korunuyor. [Tekil ve grup eleme](../../src/render/gpu/gpuDrivenBatch.ts) çekirdeklerinin kendi indis sınırı zaten var. Tekrarlanan compute count uniformu kaldırıldı, eleme gönderimi ayrılmış kapasite yerine etkin örnek sayısına göre yapılıyor. Sayaç sıfırlama ve indirect args yazımı aynı sınırları kullanıyor.
- [CPU LOD elemesinde](../../src/render/gpu/instanceTiles.ts) uzak kutu mesafesi yalnız henüz dolmamış ve yakın mesafe sınırının ötesindeki bir LOD bandı için hesaplanıyor. 4 km rotasından alınan kamera pozları ve yapay tile kutularıyla 3.360 sorguda eski ve yeni LOD maskeleri eşleşti. Altı dönüşümlü Node turunda 26.880 sorgunun medyan süresi 102,25 → 92,88 ms. Bu bağımsız sorgu süresidir.
- [Bölgesel geometri shader'ı](../../src/render/materials/terrainRegional.ts) aynı dört bilineer yükseklik örneğini ve sönüm değerini bir kez hesaplıyor. Sönüm sıfırsa normal komşuluğunun dört ek texel okuması atlanıyor. Sönüm türevi için gerekli delta korunuyor. High geometri 25 cm / 32 m, boya pencereleri 32/64/128 m ve örnekleri 25/50/100 cm. Boya sayfa hazırlığı, kayıtlı yol, fizik ve yükleme sırası aynı kod yolunda.

**Teşhis kapalı tam rotalar.** Aynı yerel dünyalar, `generation.json` kamera anahtarları, RTX 3060 12 GB / 610.60 sürücüsü, başlıklı Chrome 159.0.8154.108, gerçek WebGPU, High, 1920 × 1080, DPR 1, 10 sn ısınma ve kapalı kalite uyarlaması. Ağır ölçümler sırayla yapıldı. `FORGE_ROAD_DIAG`, `FORGE_ROAD_SUBMIT` ve `FORGE_ROAD_TRACE` kapalı. Ana iş parçacığı ortalaması Chrome `TaskDuration` farkının kare sayısıyla ağırlıklı değeri. CPU işleyicisi rAF duvar süresi, GPU çizimi hareketli timestamp ortalaması, compute rota sonundaki 24 sabit adımın ortalaması. Boya ve ızgara arazi süresinin içindedir. Eski değerler v3.45'in `mapped` kayıtlarıdır.

| Sahne | Kare ort. / p95 / p99 önce → son | CPU ana ort. / işleyici p95 / gönderim ort. önce → son | GPU çizim / compute önce → son |
| --- | ---: | ---: | ---: |
| TGE Coast | 4,30 / 8,00 / 19,20 → 4,46 / 6,50 / 8,40 | 3,92 / 4,60 / 1,93 → 4,59 / 5,20 / 2,18 | 2,54 / 0,34 → 2,60 / 0,38 |
| TGE Valley | 4,53 / 5,80 / 7,10 → 4,73 / 6,30 / 8,80 | 4,57 / 5,30 / 3,44 → 4,95 / 5,90 / 3,57 | 2,24 / 0,40 → 2,26 / 0,38 |
| Valley 1 km eski | 12,48 / 16,10 / 30,50 → 12,32 / 15,30 / 29,70 | 12,53 / 15,10 / 10,21 → 12,44 / 14,50 / 9,96 | 8,57 / 0,76 → 8,54 / 0,75 |
| Valley 1 km bölgesel | 14,46 / 30,50 / 34,10 → 14,27 / 31,00 / 33,80 | 14,52 / 18,60 / 10,64 → 14,40 / 17,80 / 10,43 | 10,96 / 0,78 → 10,80 / 0,75 |
| Valley 4 km eski | 13,50 / 29,50 / 36,40 → 13,89 / 30,30 / 36,20 | 13,34 / 17,80 / 9,86 → 13,99 / 18,90 / 10,13 | 7,99 / 0,61 → 7,87 / 0,59 |
| Valley 4 km bölgesel | 14,15 / 30,50 / 37,00 → 14,07 / 31,00 / 37,40 | 14,11 / 18,60 / 9,73 → 14,16 / 19,30 / 9,58 | 9,27 / 0,63 → 8,92 / 0,61 |

| Sahne | Arazi / boya / ızgara ort. önce → son | Son işleyici başlangıç / boşluk p95 | Son >16,6 ms / toplam | Son 28–35 ms | Son milyon üçgen / draw |
| --- | ---: | ---: | ---: | ---: | ---: |
| TGE Coast | 0,07 / 0,00 / 0,00 → 0,08 / 0,00 / 0,00 | 6,50 / 1,60 | 4 / 3.366 | 0 | 0,54 / 25 |
| TGE Valley | 0,06 / 0,00 / 0,00 → 0,06 / 0,00 / 0,00 | 6,40 / 0,60 | 1 / 3.172 | 0 | 1,45 / 99 |
| Valley 1 km eski | 0,13 / 0,00 / 0,00 → 0,13 / 0,00 / 0,00 | 15,50 / 1,20 | 45 / 1.729 | 21 | 3,31 / 264 |
| Valley 1 km bölgesel | 1,46 / 0,69 / 0,25 → 1,47 / 0,68 / 0,25 | 18,80 / 1,30 | 183 / 1.494 | 99 | 4,40 / 244 |
| Valley 4 km eski | 0,21 / 0,00 / 0,00 → 0,23 / 0,00 / 0,00 | 24,00 / 8,40 | 992 / 6.479 | 396 | 2,90 / 235 |
| Valley 4 km bölgesel | 0,88 / 0,22 / 0,06 → 0,90 / 0,23 / 0,06 | 24,60 / 8,70 | 1.064 / 6.398 | 444 | 3,45 / 230 |

| Sahne | Doku MiB (fark) | Buffer MiB (fark) | Buffer KiB/kare önce → son | HTTP MiB (fark) | Boyanan / yüklenen |
| --- | ---: | ---: | ---: | ---: | ---: |
| TGE Coast | 0,26 (0,00) | 80,41 (-2,22) | 24,25 → 24,46 | 0,05 (0,00) | 0 / 0 |
| TGE Valley | 0,26 (0,00) | 401,35 (-13,59) | 128,22 → 129,57 | 0,05 (0,00) | 0 / 0 |
| Valley 1 km eski | 2,45 (0,00) | 716,32 (-5,29) | 432,88 → 424,24 | 0,19 (0,00) | 0 / 0 |
| Valley 1 km bölgesel | 12,10 (0,00) | 587,92 (+7,34) | 403,34 → 402,97 | 0,19 (0,00) | 1.058 / 827 |
| Valley 4 km eski | 111,10 (-3,02) | 2.945,40 (-191,91) | 481,79 → 465,52 | 16,40 (0,00) | 0 / 0 |
| Valley 4 km bölgesel | 130,08 (+3,02) | 3.214,41 (-0,51) | 517,05 → 514,47 | 16,18 (0,00) | 1.944 / 1.183 |

**Kesit p95'i ve önceki düzeltmeler.** 1 km eski yol yürüyüş / sürüş / sıçrama sonuçları 16,00 / 15,60 / 20,60 → 14,80 / 15,90 / 14,50 ms. Bölgesel 26,50 / 31,00 / 23,40 → 30,40 / 31,50 / 17,70 ms. 1 km bölgesel sürüşün en yavaş %5 işleyicisinde boya 2,76 → 2,48 ms, ızgara 1,72 → 1,81 ms, toplam işleyici 23,11 → 22,29 ms ve gönderim 15,39 → 14,88 ms. Sürüş boya / ızgara p95'i 2,70 / 4,40 → 2,90 / 4,40 ms. Dört km bölgesel sürüşte aynı yavaş işleyici örneklerinde boya 1,33 → 1,51 ms, ızgara 0,69 → 0,48 ms. Dört km eski yer / uçuş / ışınlanma / sürüş p95'i 17,40 / 31,90 / 24,00 / 29,40 → 16,60 / 32,70 / 22,00 / 28,90 ms, bölgesel 19,70 / 32,00 / 19,40 / 31,10 → 15,60 / 32,40 / 24,80 / 31,30 ms. İki uçuşta gerçek işleyici başlangıçları p95'i 27,40/27,30 ms ve boşluk p95'i 11,20/11,10 ms.

İlk 4,3 sn uçuşta temiz en uzun gönderim eski / bölgesel yolda 35,90 / 100,60 → 32,40 / 85,50 ms. Son ayrıntılı koşuda erken uçuşun en büyük compute yazımları 3,67/4,14 MiB (v3.45 kısa uçuş teşhisinde 4,10/4,18 MiB). Göl geçişi 24–26 sn temiz koşuda 41,10/50,60 → 98,50/106,50 ms'ye çıktı ve toplam uçuş tepe gönderimleri 99,00/100,60 → 98,50/106,50 ms oldu. Düzeltme öncesi yeni teşhis koşusunda aynı göl kesitindeki en uzun gönderimler 101,90/96,70 ms ve senkron shader süreleri 72,00/68,60 ms idi. Son teşhiste 95,70/78,60 ms, shader 68,80/44,70 ms. Bölgesel teşhisin 26,84 sn'deki en uzun gönderimi 148,20 ms, bunun 100,80 ms'si senkron shader üretimi. Eski yolda asfalt ve göl, bölgesel yolda yağış siperi ve başka bir karede asfalt/göl programları kaldı. Önceki kaya gruplarının toplu derleme sıçraması bu izlerde görülmedi. Tek temiz koşuyla göl sıçramasının kalıcı değişimi gösterilemedi.

**Bütçe ve ortak maliyet.** TGE kontrolleri ve 1 km eski yol ≤14 / ≤16,6 ms hedefini karşılıyor. Coast p99 19,20 → 8,40 ms ve 16,6 ms üzeri 53 → 4 kare, son teşhis p99 8,20 ms. Temiz koşuda tek 300,70 ms karede 302,30 ms işleyicinin yalnız 3,20 ms'si gönderimdeydi. Ayrı teşhis koşusunun 194,30 ms karesinde senkron `queue.submit` çağrısı 190,20 ms sürdü. Sürekli bir Coast p99 artışı tekrar edilmedi.

1 km bölgesel yol ort. 0,27 ms, p95 14,40 ms üzerinde. GPU çizim farkı eski yola göre +2,26 ms, arazi +1,34 ms, gönderim +0,47 ms. Dört km eski yol ortalaması bütçede, p95 13,70 ms açık. Bölgesel 4 km ort. 0,07 ms, p95 14,40 ms açık. Son çiftte bölgesel eksi eski kare ortalaması +0,18 ms, GPU +1,05 ms, arazi +0,67 ms ve gönderim −0,55 ms. 4 km iki kolunda shader hazırlığının kareler arasındaki yükü yol ek maliyetinden bağımsız görülüyor. Bu koşularda aktarım ve GPU çizim maliyeti düşse de 30 ms rAF kümesi kapanmadı. Sıradaki Yüzey.7 işi aynı görünürlük ve yükleme zamanlamasıyla derlenen shader varyantlarının ve tekrar hazırlanan işlerin sayısını azaltmak, nesne/binding hazırlığının kalan maliyetini ölçmek. Diğer yüzeylere geçiş için performans kabulü açık.

**Doğrulama ve kayıtlar.** İlk düzenlemede dört dosyada 22/22, ek compute ve CPU elemesi düzenlemesinden sonra üç etkilenen dosyada 14/14 test geçti. Tarayıcı ve odaklı test TypeScript denetimleri, betik sözdizimi ve diff kontrolü geçti. Gerçek WebGPU Derekavak eleme testinde P2, büyütülmüş 17.184 örnek, yansıma, uzak poz ve gökyüzü sayıları CPU referansıyla uyumlu. Aynı sahnenin doğrudan yeniden kurulum görüntü farkı sıfır. Bölgesel geometri GPU kontrolünde CPU ikiziyle en büyük kot farkı 0,56 mm, kamera dönüşünde ölçülen geri dönüş farkı sıfır. İki bölgesel rotanın bitiş çekimlerinde yol, banket ve bitki dağılımı korunuyor. Yüzey.6 kullanıcı kontrollü karakter ve araç teması tekrar edilmedi. Altı temiz koşuda gerçek WebGPU, NVIDIA Ampere, 1920 × 1080 DPR 1, doğru profil, kaynak/sayfa hatası sıfır ve kesit sonunda bekleyen sayfa sıfır doğrulandı.

Ham kayıtlar iki `.forge-cache/yuzey7-small/kernels-v346/report.json` ve `.forge-cache/yuzey7/kernels-v346/report.json` dosyasında. İlk aday 1 km `shared-v346/report.json`, ilk ve son ayrıntılı ölçümler iki dizinde `timing-v346/` ve `kernels-timing-v346/` (rapor, Chrome trace, zamanlayıcı kökeni ve `timing-analysis.json`). 4 km derleme kaydı `.forge-cache/yuzey7/kernels-timing-v346/timer-analysis.json`, CPU LOD karşılaştırması `.forge-cache/y7v346-cull-check.json`, geometri kontrolü `.forge-cache/yuzey2-gpu-YUHr7t/`. Önceki ham kayıtlar korundu.

**21 Aralık 2026 · Yüzey.7 v3.47 · Shader hazırlığı ve nesne çizimi.** Taban `386e8c74`. v3.46'da 4 km uçuşun 5 ms üzerindeki işleyici boşluklarında eski / bölgesel yol için ortalama 8,65 / 9,89 ms three r187 `CompileScheduler` devamları ölçülmüştü. Bu turda [derleme sayacı](../../tests/smoke/yuzey/roadCompile.mjs) ile 4 km bölgesel yolun aynı rotasında değişiklik öncesi ve sonrası ayrı teşhis koşuları alındı (`FORGE_ROAD_COMPILE=1`). Sayaç açılış ve 10 sn ısınma sonrasında kuruldu. Rota toplamına sürüşe geçişteki bekleme de dahil. Aşağıdaki süreler ms.

| 4 km bölgesel teşhis | Uçuş önce → son | Tüm rota önce → son |
| --- | ---: | ---: |
| `compileAsync` çağrısı / işlenen çizim öğesi | 110 / 289 → 110 / 315 | 229 / 541 → 198 / 459 |
| Asenkron grafik kurulumu / benzersiz WGSL çifti | 188 / 34 → 146 / 38 | 408 / 49 → 216 / 49 |
| Asenkron kurulum toplamı | 3.756,7 → 1.516,2 | 6.453,9 → 2.165,1 |
| Grass ve GrassBase kurulum sayısı / süre | 92 / 1.690,7 → 39 / 439,7 | 163 / 2.477,6 → 47 / 514,4 |
| Statik mesh, gölge dışı kurulum sayısı / süre | 25 / 1.003,4 → 4 / 123,7 | 82 / 2.359,8 → 10 / 283,2 |
| Isıtmada binding / pipeline hazırlığı toplamı | 105,5 / 16,0 → 64,7 / 13,1 | 162,3 / 31,1 → 89,8 / 22,1 |
| Yeni render pipeline, ısıtmada / toplam | 22 / 24 → 29 / 31 | 54 / 66 → 54 / 67 |
| Senkron grafik kurulumu / süre | 55 / 235,4 → 60 / 217,2 | 152 / 617,2 → 155 / 733,5 |

WGSL çifti, vertex ve fragment kaynak metinleri birebir eşitse tek sayıldı. Asenkron kurulumda `buildAsync` içindeki bekleme dilimleri çıkarıldı. Pipeline süresi three'nin `getForRender` çağrısındaki duvar süresiyle sınırlı. Sürücüde asenkron tamamlanma süresini ölçmüyor. Toplamda aynı 49 çift için ilk kurulumdan sonraki tekrarlar 359 → 167. Çimlerde 10, gölge dışı statik mesh'lerde 6 benzersiz çift korundu. Uçuşta daha çok öğe işlendi ve daha çok pipeline açıldı. Işınlanmada ısıtma öğeleri 122 → 28, yeni ısıtma pipeline'ları 9 → 2 oldu. İşin kesitler arasındaki dağılımı da değişti.

Uçuşta ısıtma dışındaki binding güncellemesi kare başına 191,77 → 184,03 çağrı ve 3,31 → 2,31 ms, pipeline hazırlığı 0,26 → 0,22 ms. 5 ms üzerindeki işleyici boşlukları 285/2.178 → 178/2.873, boşluk p95'i 13,50 → 6,10 ms. Yeni sayaç zamanlayıcı kökenini yeniden ölçmüyor. v3.46'daki `TimerFire` ortalamasıyla doğrudan karşılaştırılamaz. Teşhiste son sürüş sırasında odaklı kontroller de çalıştı. Kare kabulü aşağıdaki bağımsız temiz koşulara dayanıyor.

- [Bitki grupları](../../src/render/gpu/gpuDrivenGroup.ts) aynı ailedeki dokusuz, opak standart Grass / GrassBase materyallerini eşit özellikler, yerel matris ve tampon düzeniyle paylaşıyor. Her prototip kendi kök rengi geçiş yüksekliğini mevcut üye tablosundan okuyor. Her LOD'un sırası, indis aralığı, görünür örnek listesi ve sönüm mesafesi ayrı kaldı.
- [Statik nesne sönümü](../../src/render/materials/detailFade.ts) aynı grafiğe nesne başına konum / ölçek özniteliği, kamera ve sönüm aralığı bağlıyor. Ayrı gölge kamerası sınırları korundu. [Arazi sayfa tablosu](../../src/render/materials/terrainSurfaceSample.ts) ve [rüzgâr](../../src/render/foliage/foliageWind.ts) aynı çizim geçişinde paylaşılıyor. Yükleyici, ısıtma kuyruğunun sırası ve üç boyutlu ayrıntı eşikleri değişmedi.
- [Bölgesel ızgara](../../src/render/materials/terrainRegional.ts) pencerenin kaymadığı hareketli karede sonraki kenar için en çok bir dolu 16 × 16 bloğu yerleşik veriden hesaplıyor. High'da tek şerit en çok 36 KiB CPU verisi tutuyor. Yön değişince veya tile yenilenince tahmin atılıyor. Eksikler kayma karesinde tamamlanıyor. GPU sayfaları ve yükleme anı değişmedi.

**Görünürlük denetimi.** 1 km bölgesel başlangıç pozunda ilk karşılaştırmada 170 → 168 dolaylı çizim görüldü. İki boş akçaağaç gölge çizimi ve uzak kaskad düzlemlerinde fark vardı. `386e8c74` ana kamera ve üç gölge kaskadının eleme düzlemleri ve kökenleri tekrar uygulandığında 101 batch'in her görünümdeki LOD sayıları, 159.359 yerleşim ve 170 çizim eşleşti. GPU güdümlü grup sayısı 90 → 64, işlenen görünür nesne 160 → 117. İki çekimde kanal başına ortalama mutlak fark 1,22/255. Bu kontrol sabit pozda yapıldı, tüm rotanın piksel eşitliğini göstermiyor.

**Temiz karşılaştırma.** Aynı iki `generation.json`, hazırlanmış dünyalar ve kamera rotaları, 10 sn ısınma, başlıklı Chrome 159.0.8154.108, RTX 3060 (610.60), gerçek WebGPU, 1920 × 1080 High, DPR 1, uyarlama kapalı. CPU profili, gönderim ayrıştırması, Chrome izi, derleme sayacı ve kalite denemeleri kapalı. Ölçüt rAF aralığı, ortalama ≤14 ms ve p95 ≤16,6 ms. Süreler ms. Her sahne için bir temiz koşu var. 4 km eski yol sırasında `nvidia-smi` bir okumada 86 °C ve etkin yazılımsal ısıl sınırlama gösterdi. Süresi ve sonuçlara etkisi bilinmiyor.

| Sahne | v3.46 ort. / p95 / p99 | v3.47 ort. / p95 / p99 | Gönderim ort. önce → son | GPU ort. önce → son | Tampon KiB/kare önce → son | Son >16,6 ms / toplam |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TGE Coast | 4,46 / 6,50 / 8,40 | 4,14 / 6,00 / 12,40 | 2,18 → 1,78 | 2,60 → 2,49 | 24,46 → 14,63 | 20 / 3.621 |
| TGE Valley | 4,73 / 6,30 / 8,80 | 3,67 / 5,20 / 7,40 | 3,57 → 2,46 | 2,26 → 2,46 | 129,57 → 27,19 | 5 / 4.087 |
| Valley 1 km eski | 12,32 / 15,30 / 29,70 | 10,93 / 14,70 / 27,70 | 9,96 → 8,23 | 8,54 → 8,18 | 424,24 → 282,79 | 56 / 1.948 |
| Valley 1 km bölgesel | 14,27 / 31,00 / 33,80 | 13,69 / 29,70 / 35,00 | 10,43 → 9,29 | 10,80 → 10,68 | 402,97 → 266,77 | 163 / 1.556 |
| Valley 4 km eski | 13,89 / 30,30 / 36,20 | 12,51 / 28,60 / 44,20 | 10,13 → 8,99 | 7,87 → 7,85 | 465,52 → 425,70 | 785 / 7.199 |
| Valley 4 km bölgesel | 14,07 / 31,00 / 37,40 | 12,78 / 29,10 / 44,30 | 9,58 → 8,85 | 8,92 → 9,01 | 514,47 → 482,01 | 803 / 7.045 |

**Kalan aşım.** Altı rota ortalamada bütçede. TGE kontrolleri ve 1 km eski yol p95 sınırını da karşılıyor. 1 km bölgesel p95 hedefin 13,10 ms, 4 km eski 12,00 ms, 4 km bölgesel 12,50 ms üzerinde. Bu üç rotada p99 sırasıyla 1,20 / 8,00 / 6,90 ms yükseldi. 28–35 ms aralık sayıları sırasıyla 99 → 78, 396 → 282 ve 444 → 313. Coast'taki en uzun rAF aralığı 331,10 ms, eşleşen işleyici 6,80 ms, gönderim 2,80 ms. Tekil sıçramanın nedeni belirlenmedi.

- **1 km.** Yürüyüş / sürüş / sıçrama p95'i eski yolda 14,40 / 14,90 / 15,10 ms, bölgeselde 32,10 / 30,50 / 15,90 ms. Bölgesel sürüşte ızgara p95'i 4,40 → 1,20 ms, ortalaması 0,42 → 0,55 ms. Boya p95'i 2,90 → 3,50 ms ve arazi p95'i 6,80 → 5,30 ms. En yavaş %5 işleyicide gönderim ortalaması 14,88 → 19,13 ms, ızgara 1,81 → 1,33 ms. Bölgesel boyanan / yüklenen sayfa 1.058 / 827 → 1.058 / 828. Yalnız grup ve sönüm değişikliğiyle ilk adayın kare p95'i 31,60 ms, ortak binding'ler eklendiğinde 28,50 ms. Son koşuda ızgara p95'i düşse de önceki adaya göre rota p95'i 1,20 ms yüksek.
- **4 km.** Yer / uçuş / ışınlanma / sürüş p95'i eski yolda 23,20 / 31,00 / 30,80 / 24,90 ms, bölgeselde 27,90 / 30,80 / 17,50 / 27,70 ms. Uçuşta işleyiciler arası boşluk p95'i eski / bölgesel 11,20 / 11,10 → 6,60 / 6,50 ms. 16,6 ms'yi aşan 439 / 456 uçuş karesinin 306 / 334'ünde boşluk en çok 5 ms. En yavaş %5 uçuş işleyicisinde gönderim 27,31 / 26,24 ms. En uzun uçuş gönderimleri 98,50 / 106,50 → 256,70 / 152,80 ms (eski 23,52 sn, bölgesel 2,24 sn). Bölgesel boyanan / yüklenen sayfa 1.944 / 1.183 olarak kaldı. Yükleme, sıcaklık ve sahne dağılımı etkileri tek koşuyla ayrıştırılamadı.

**Doğrulama.** Sekiz dosyada 45/45 test, tarayıcı ve odaklı test TypeScript denetimleri, betik sözdizimi ve diff kontrolü geçti. Gerçek WebGPU Derekavak GPU elemesi CPU referansıyla uyumlu (P2 177, büyütülmüş 17.184, yansıma 49, P1 32, gökyüzü 0). Doğrudan tekrar kurulum görüntü farkı sıfır. Islaklık / kar denetimleri WebGPU instanced ve WebGL2'de geçti, WebGPU pipeline +0. Aynı kamera yolları 60 Hz'de ve ek yön / kaynak değişimleriyle yapay yükseklik alanında oynatıldı. 1.379 + 5.501 güncellemede `386e8c74` ile ızgara baytları, doku sürümü ve yükleme katmanları aynı. Toplam örnek sorgusu tahminlerin bir kısmı kullanılmadığı için 1 km'de 434.944 → 438.784, 4 km'de 1.867.008 → 1.870.336 oldu. İki bölgesel bitiş çekiminde yol, banket ve bitkiler görünüyor. Altı koşuda sayfa / kaynak hatası ve kesit sonunda bekleyen sayfa sıfır.

**Kayıtlar.** İki kök `.forge-cache/yuzey7-small/` ve `.forge-cache/yuzey7/`. Her ikisinde `clean-v347/report.json` ve çekimler, 4 km kökünde ayrıca `clean-v347/acceptance.json` ile altı rotanın denetimi var. Derleme teşhisi 4 km kökündeki `compile-base-v347/`, `compile-shared-v347/` ve `compile-final-v347/` altında. Özet `compile-final-v347/build-analysis.json`. 1 km kökünde `shared-v347/`, `bindings-v347/`, `base-v347-pose.json`, `bindings-v347-pose.json` ve `replay-v347-pose.json`. Izgara karşılaştırması `.forge-cache/y7-v347-grid-compare.json`. Önceki ham kayıtlar korundu.

**Sıradaki Yüzey.7 işi** 4 km uçuşta işleyici boşluğu kısa kaldığı halde bütçeyi aşan karelerde ve 1 km bölgesel sürüşte gönderim sıçramalarını ayırmak. İlk odak senkron grafik kurulumu, çizim başına binding güncellemesi ve kuyruk çağrılarının aynı karedeki payları. Isıl sınırlamayı eşlenik koşularda ayrıca izle. Performans kabulü açık.

**22 Aralık 2026 · Yüzey.8'den gelen takılma.** Nehir ekosistemi yürüyüşte kare sıçramalarını artırıyor. River37687, yürüyüş kesiti, iki tekrar, ms:

| Dünya | Kare p95 | Kare p99 | Gönderim p95 |
|---|---:|---:|---:|
| 8.4 öncesi (`old`) | 19,2 / 17,8 | 44,3 / 41,0 | 14,7 / 14,6 |
| Yeni yatak, çim, köpük (`bare`) | 23,0 / 31,5 | 41,7 / 43,2 | 15,6 / 18,6 |
| Ekosistemle (`after`) | 42,4 / 43,8 | 85,4 / 80,4 | 33,2 / 32,5 |

Havadan kare p95'i 47 → 47 → 63–71 ms. Artışın çoğu ekosistemin gönderiminde. Köpük izi haritasını seyrek kurmak (`29aab489`) bunu gidermedi. Nedenleri ve sonucu aşağıda.

<a id="yuzey-7-takilma"></a>

**23 Aralık 2026 · v3.60 · Nehir takılmaları giderildi.** En yavaş kareler tek tek ayrıldı (`FORGE_ROAD_FRAMES=1`, `FORGE_ROAD_TRACE=gpu`). Dört neden bulundu, dördü de düzeltildi:

- **Büyük yüklemeler** (`cf57a9bc`). Bitki hücresi yüklenince 0,2–1,5 MB'lık `writeBuffer` / `writeTexture`, Chrome'un komut akışını dolduruyor ve ana iş parçacığı GPU sürecini 25–90 ms bekliyordu. 16 KB ve üstü yazımlar artık [eşlenmiş ara tampondan](../../src/render/gpu/stagedUploads.ts) gidiyor. En büyük pay buydu.
- **Yağış siperinde materyal kopyaları** (`b7877bde`). Her yol parçası ve LOD kendi materyal kopyasıyla ayrı shader grafiği kuruyordu, karede 6–8 grafik, 20–50 ms. Kopya kalktı. Havadan gönderim p99'u 41 / 43 → 24,5 / 26 ms.
- **Yağış siperinin shader'ı** (`9a4f44ac`). three, gölge türü geçişte renk grafiğinin alfasını opak materyalde de istiyor. Yalnız derinlik yazmak için yolun bütün yüzey shader'ı senkron derleniyordu. Uçuşun hep aynı noktalarında 87–119 ms'lik kareler buydu, ekosistemsiz dünyada da vardı. Opak materyal artık yalnız maskesini getiriyor.
- **Sınır küreleri** (`757f0623`). Birleştirilmiş bitki geometrisinin küresi, three'nin sıralaması için kare içinde 80 bin köşeden yeniden hesaplanıyordu. Havuz küreyi bir kez kuruyor. Yürüyüşün 4,25–4,65 sn aralığında en uzun kare 40–48 → 30–32 ms. Bütün rotada kazanç küçük.

High, 1080p, DPR 1, ms. "Önce" eski yükleme yolu ve eski siper (22 Aralık). "Sonra" ve "Ekosistemsiz" ikişer koşu:

| Dünya | Kesit | | Önce | Sonra | Ekosistemsiz |
|---|---|---|---:|---:|---:|
| River37687 | Yürüyüş | kare p95 | 36,4 | 35,2 / 35,4 | 34,1 / 34,3 |
| | | kare p99 | 73,3 | 36,1 / 46,4 | 35,0 / 35,3 |
| | | gönderim p95 | 30,9 | 16,5 / 21,9 | 15,8 / 15,6 |
| | Havadan | kare p95 | 58,6 | 34,1 / 32,9 | 34,9 / 34,9 |
| | | kare p99 | 108,8 | 36,3 / 35,8 | 36,1 / 35,7 |
| | | gönderim p95 | 53,9 | 19,8 / 20,1 | 17,3 / 17,2 |
| RiverValley | Yürüyüş | kare p95 | 36,1 | 34,7 / 34,7 | 33,1 / 33,1 |
| | | kare p99 | 53,2 | 35,6 / 35,7 | 34,3 / 34,7 |
| | | gönderim p95 | 31,9 | 16,9 / 16,8 | 14,8 / 14,9 |
| | Havadan | kare p95 | 48,1 | 34,0 / 33,6 | 34,6 / 34,7 |
| | | kare p99 | 73,9 | 36,5 / 35,8 | 35,5 / 35,8 |
| | | gönderim p95 | 39,1 | 18,4 / 19,3 | 15,7 / 16,1 |
| PriWild | Yürüyüş | kare p95 | 48,0 | 33,8 / 30,9 | 32,1 / 32,2 |
| | | kare p99 | 69,0 | 43,9 / 35,4 | 35,6 / 35,6 |
| | | gönderim p95 | 39,4 | 23,7 / 23,6 | 22,9 / 23,1 |
| | Havadan | kare p95 | 45,1 | 32,6 / 34,0 | 33,6 / 32,5 |
| | | kare p99 | 58,4 | 38,5 / 35,7 | 35,4 / 35,3 |
| | | gönderim p95 | 36,6 | 22,2 / 22,2 | 21,6 / 21,8 |

Kare p95 / p99 rAF zaman damgası aralığıdır (v3.45 ölçütü). Ölçümde vsync kapalı ve damga, düzenli karelerde de 0 / 33 ms'lik çiftler verebiliyor ([zaman eşleştirme](#yuzey-7-zaman)). Yukarıdaki 33–35 ms'lik değerlerin çoğu bundan. Aynı koşularda işleyicinin gerçek başlangıç aralığı, p95 / p99, ms ("önce" River37687'de iki koşunun ortalaması):

| Dünya | Kesit | Önce | Sonra | Ekosistemsiz |
|---|---|---:|---:|---:|
| River37687 | Yürüyüş | 35,5 / 72,4 | 21,4 / 27,2 · 29,9 / 43,0 | 20,6 / 26,2 · 20,5 / 26,1 |
| | Havadan | 60,4 / 109,9 | 25,5 / 34,2 · 26,2 / 34,1 | 22,5 / 31,0 · 23,8 / 30,0 |
| RiverValley | Yürüyüş | 35,8 / 53,4 | 22,4 / 26,2 · 22,7 / 30,9 | 19,4 / 23,7 · 19,1 / 22,9 |
| | Havadan | 43,0 / 75,0 | 26,0 / 31,9 · 24,9 / 33,2 | 20,5 / 26,9 · 20,6 / 24,6 |
| PriWild | Yürüyüş | 45,3 / 69,7 | 29,9 / 38,2 · 28,1 / 34,5 | 28,2 / 33,4 · 27,1 / 32,5 |
| | Havadan | 45,5 / 64,3 | 29,0 / 35,0 · 29,4 / 34,9 | 27,2 / 34,0 · 27,0 / 31,6 |

GPU p95'i değişmedi: River37687 13,2–14,0, RiverValley 13,1–13,6, PriWild 17,4 ms.

*1 km Valley (bölgesel yol).* Yalnız yükleme yolunun etkisi, dönüşümlü dörder koşunun ortalaması. Sürüşte kare p95 20,9 → 16,7, p99 33,8 → 31,8, gönderim p99 25,1 → 13,4 ms. Yürüyüş aynı. *Yolsuz TGE Coast ve Valley:* kare p95 5–8 ms, 14 / 16,6 ms bütçesinde, eski ve yeni yol arasında ayırt edilir fark yok.

*Bitkiler.* Işınlanmada eski ve yeni yükleme yolu aynı bitki sayısını ve aynı yerleşim özetini veriyor. Bütün halkanın yerleşmesi ikisinde de 7–10 sn. 180° dönüşten hemen sonra 105 grubun GPU sayısı CPU referansıyla aynı, eksik bitki yok.

*Ölçüm notu.* Aynı makinede çalışan başka oturumlar birkaç koşuyu bozdu, hepsi elendi ve makine boşken tekrarlandı. River37687'nin son koşusu makine yükü izlenmeden alındı, 46,4 ms'lik p99 atfedilmedi.

*Denetim.* `src/render` birim testleri, tip ve katman denetimleri geçti. Gerçek WebGPU'da yağış siperi, GPU elemesi, yağış, su birikintisi ve yüzey havası smoke'ları geçti. Tam `smoke:render` ve `gate` push öncesine kaldı.

**Sonuç.** Büyük takılmalar gitti. rAF ölçütünde ekosistemli ve ekosistemsiz dünya neredeyse aynı görünüyor, gerçek başlangıç aralığında ise ekosistem p95'e yürüyüşte 1–4 ms (River37687'nin bir koşusunda 9 ms), havadan 2–6 ms ekliyor. Asıl bütçe (kare p95 ≤ 16,6 ms) iki ölçüyle de tutmuyor, ekosistem kapalıyken de tutmuyor. PriWild'da GPU tek başına 17,4 ms.

<a id="yuzey-7-taban"></a>

**Sıradaki Yüzey.7 işi · Taban CPU yükü.** Takılmalar giderildikten sonra da 16,6 ms bütçesi tutmuyor, ekosistemsiz `bare` dünyada da tutmuyor. Neden, karenin sıradan ana iş parçacığı işi. İşleyici süresi ortanca / p95, ms (High, 1080p, iki temiz koşu):

| Dünya | Yürüyüş, ekosistemli | Yürüyüş, ekosistemsiz | Havadan, ekosistemli | Havadan, ekosistemsiz |
|---|---:|---:|---:|---:|
| River37687 | 16,5 / 18,9 · 16,4 / 27,4 | 15,0 / 18,1 · 15,1 / 17,4 | 18,5 / 23,1 · 18,4 / 23,7 | 16,0 / 20,1 · 16,2 / 20,4 |
| RiverValley | 16,2 / 20,5 · 16,0 / 20,6 | 14,5 / 17,2 · 14,5 / 17,0 | 18,8 / 23,6 · 18,4 / 23,1 | 16,0 / 18,7 · 16,0 / 18,8 |
| PriWild | 22,1 / 28,1 · 22,3 / 26,5 | 21,0 / 25,3 · 21,1 / 25,3 | 21,8 / 27,2 · 21,8 / 27,3 | 20,3 / 25,1 · 20,8 / 24,6 |

İşleyiciler arasında yaklaşık 1,2 ms daha geçiyor. Karşılaştırma için 1 km Valley yürüyüşünde işleyici ortancası 12,6 ms ve rAF p95'i 16 ms. GPU p95'i River37687 ve RiverValley'de 13–14, PriWild'da 17,4 ms. PriWild için GPU'nun da inmesi gerekiyor.

Bilinenler (RiverValley, `after`, yürüyüş, High, 1080p; sonda ve profil kendi maliyetini ekler):

- Karede yaklaşık 240 çizim, 800–900 `writeBuffer`, 27 sahne geçişi, 40 `submit`.
- CPU profilinde 12 saniyelik yürüyüşün en büyük iki kalemi `submit` (yaklaşık 1.700 ms) ve three'nin binding güncellemesi (yaklaşık 690 ms). Nehir dünyalarında kalan payın tam dökümü yapılmadı. Valley için nesne, binding ve kuyruk payları [zaman eşleştirmenin](#yuzey-7-zaman) altındaki gönderim tablosunda.
- `writeBuffer` çağrılarının neredeyse tamamı küçük. Büyük yazımlar `stagedUploads.ts` ile zaten ayrı gidiyor.

**23 Aralık 2026 · Neden ve ilk iki düzeltme.** Yukarıdaki işleyici süresi saf CPU işi değil. RiverValley'de GPU rota boyunca %100 dolu ve `submit` onu bekliyor. Çözünürlük ölçeği 0,4'e inince (GPU yaklaşık 4,9 ms) işleyici ortancası yürüyüşte 16,8'den 11–12 ms'ye, havadan 19'dan 13 ms'ye iniyor. Zaman damgası toplamı (yaklaşık 13 ms) da GPU'yu eksik gösteriyor: geçişler ve aralarındaki boşluklarla yürüyüş karesi 17,6 ms, havadan 21,3 ms. Ölçümde RTX 3060 sıcaklık sınırına takılıyor (87–89 °C, saat 1.882'den yaklaşık 1.600 MHz'e), bu da koşuları yaklaşık %10 oynatıyor.

- `b40ced58` · Karenin komutları tek `submit`, küçük uniform'lar ortak tamponda ([`frameCommands.ts`](../../src/render/gpu/frameCommands.ts), dev'de `?gpuCommands=direct` eski yol). Vsync açıkken RiverValley yürüyüşte 51,3'ten 54,5'e, havadan 46,5'ten 49,7 fps'e çıktı; gerçek aralık p99'u 30'dan 22'ye ve 29'dan 24 ms'ye indi. Kare sınırı kapalı ölçümde ortalama iyileşti ama gerçek aralık p95'i kötüleşti (22–27'den 33–42 ms'ye): işleyici GPU'nun önüne geçip sonra toplu bekliyor.
- `adb01223` · Arazi katmanı ve gürültüsü yalnız ağırlığı varken hesaplanıyor. Görüntü iki eski koşu arasındaki fark kadar aynı. Sahne geçişi, sabit poz, ms:

| Dünya | Önce | Sonra |
|---|---:|---:|
| RiverValley, yürüyüş / havadan | 8,45 / 9,63 | 7,34 / 8,39 |
| River37687, yürüyüş / havadan | 8,65 / 9,31 | 7,41 / 8,13 |
| PriWild, yürüyüş / havadan | 11,80 / 11,08 | 10,16 / 9,18 |
| Valley1, yürüyüş / sürüş | 6,49 / 5,96 | 5,64 / 5,05 |
| TGE-Coast / TGE-Valley | 2,10 / 1,90 | 1,90 / 1,31 |

**26 Aralık 2026 · v3.66 · SSR düzeltmesi ve son bütçe ölçümü.** GPU süresi artık her dünyada bütçenin altında. Kare p95 hedefi (≤ 16,6 ms) nehir dünyalarında ve PriWild'da tutmadı.

- `ace3de67` · SSR, yansıma ağırlığı 0 olan pikselde (pürüzlü zemin, çim, yaprak) ışın yürütmüyor. Aynı sayfada, sabit pozda, ABBA sırasıyla SSR geçişi RiverValley'de 2,4–2,95'ten 0,66–0,85 ms'ye, River37687'de 2,0–3,7'den 0,46–0,85 ms'ye, PriWild'da 3,3–4,8'den 0,6–0,9 ms'ye indi. GPU toplamı pozların hepsinde 1,2–4,8 ms kısaldı. Görüntü farkı aynı ayarın iki çekimi arasındaki gürültü kadar. Tek düzenli fark, su kenarındaki ince koyu çizginin gitmesi.
- Denendi, geri alındı: GPU'da bekleyen kareyi `onSubmittedWorkDone` ile 1 ya da 2'de sınırlamak. Chrome haberi geç veriyor, RiverValley yürüyüşünde ortalama kare 13'ten 21–24 (2 kare) ve 44 ms'ye (1 kare) çıktı.

High, 1080p, DPR 1, kare sınırı kapalı, ekosistemli dünya, ms, ikişer temiz koşu. "Önce" 23 Aralık (v3.61). Dünyalar aynı tohumdan yeniden üretildi ve arada bitki, dalga ve su çizgisi eklendi, yani sahneler birebir aynı değil:

| Dünya | Kesit | | rAF p95 / p99 | Gerçek aralık p95 | İşleyici ortancası | Gönderim p95 | GPU p95 |
|---|---|---|---:|---:|---:|---:|---:|
| RiverValley | Yürüyüş | önce | 34,7 / 35,6 · 34,7 / 35,7 | 22,4 · 22,7 | 16,2 · 16,0 | 16,9 · 16,8 | 13–14 |
| | | sonra | 28,7 / 34,3 · 28,2 / 33,3 | 21,8 · 23,0 | 11,2 · 11,0 | 16,2 · 17,5 | 9,8 |
| | Havadan | önce | 34,0 / 36,5 · 33,6 / 35,8 | 26,0 · 24,9 | 18,8 · 18,4 | 18,4 · 19,3 | 13–14 |
| | | sonra | 33,7 / 35,2 · 33,9 / 35,7 | 23,9 · 24,6 | 14,4 · 14,0 | 17,7 · 17,6 | 10,0 |
| River37687 | Yürüyüş | önce | 35,2 / 36,1 · 35,4 / 46,4 | 21,4 · 29,9 | 16,5 · 16,4 | 16,5 · 21,9 | 13–14 |
| | | sonra | 28,7 / 33,7 · 30,6 / 42,8 | 24,6 · 25,0 | 10,3 · 10,8 | 22,0 · 19,7 | 9,8 |
| | Havadan | önce | 34,1 / 36,3 · 32,9 / 35,8 | 25,5 · 26,2 | 18,5 · 18,4 | 19,8 · 20,1 | 13–14 |
| | | sonra | 33,9 / 42,7 · 34,7 / 53,2 | 25,7 · 29,1 | 13,3 · 12,4 | 18,1 · 20,9 | 10,0 |
| PriWild | Yürüyüş | önce | 33,8 / 43,9 · 30,9 / 35,4 | 29,9 · 28,1 | 22,1 · 22,3 | 23,7 · 23,6 | 17,4 |
| | | sonra | 34,2 / 36,1 · 34,0 / 35,8 | 27,6 · 26,0 | 16,6 · 16,2 | 21,4 · 20,4 | 12,6 |
| | Havadan | önce | 32,6 / 38,5 · 34,0 / 35,7 | 29,0 · 29,4 | 21,8 · 21,8 | 22,2 · 22,2 | 17,4 |
| | | sonra | 34,3 / 36,7 · 34,7 / 46,8 | 29,0 · 31,8 | 18,2 · 18,4 | 19,8 · 21,7 | 13,6 |

Ortalama iş azaldı, en yavaş %5 azalmadı. Kare sınırı kapalıyken işleyici GPU'nun önüne geçiyor ve 3–4 karede bir toplu bekliyor (Valley1 yürüyüşü: 7, 7, 7, 18 ms). Bunu `b40ced58`'in tek `submit`'i belirginleştiriyor. Valley1, tek `submit` / eski yol (`?gpuCommands=direct`):

| Valley1 | Ortalama | rAF p95 |
|---|---:|---:|
| Yürüyüş | 10,3 · 10,4 / 10,7 · 10,7 | 26,3 · 25,3 / 13,0 · 12,6 |
| Sürüş | 11,4 · 11,1 / 12,1 · 12,1 | 16,9 · 16,1 / 15,4 · 15,6 |

Yani 1 km Valley yürüyüşünün kare sınırsız p95'i kötüleşti ve bütçenin üstünde. Vsync açıkken fark yok: Valley1 yürüyüşü iki yolda da 16,7 ms ortalama ve yaklaşık 17,3 ms p95. RiverValley'de ise vsync'li ortalama tek `submit` ile daha iyi (en temiz tur, yürüyüş 16,9 · 18,3'e karşı 17,4 · 19,9, havadan 17,2 · 19,2'ye karşı 19,7 · 20,4 ms), bu yüzden tek `submit` kaldı. Vsync'li River37687 60 fps'e yakın (16,8–16,9 ms), PriWild 50–53 fps (18,9 / 19,8 ms). TGE-Coast 8,9 ve TGE-Valley 7,8 ms rAF p95 ile bütçede.

Donma denetimi (RiverValley, `tps-pilot`): rüzgâr, güneş ve gölge, yağmura geçiş ve dönüş, yürüyen karakter ve gölgesi güncelleniyor. Editörün gerçek GPU smoke'unda 140 testin 139'u geçti ([açık iş](#yuzey-7-acik): PLE-08). Hava, kar ve su birikintisi smoke'ları geçti (8).

v3.62'de görülen `texture_depth_multisampled_2d` hatasının belirtisini `e9926f60` gideriyor: geç katmanın yer tutucu derinliği artık hep tek örnekli.

<a id="yuzey-7-acik"></a>

##### Açık performans işleri (Yüzey.7'den)

Yüzey.7'nin kapanışını beklemeyen, sırası ayrıca seçilecek işler:

- [ ] **L01 sürüş performansı ve araçla 1–2 sn donma.** ForgeEditor'ün L01 dünyasında gerçek araçla sürüş; hedef takılmasız ve 60 FPS'e yakın. Ayrıntı [aşağıda](#l01-surus).
- [ ] **Kare p95 ≤ 16,6 ms.** Kare sınırı kapalıyken RiverValley, River37687 ve PriWild'da 28–35 ms. PriWild vsync'li de 50–53 fps. İşleyici GPU'nun önüne geçip birkaç karede bir toplu bekliyor. `onSubmittedWorkDone` ile kare sınırlamak denendi, işe yaramadı.
- [ ] **1 km Valley yürüyüşü.** Tek `submit` (`b40ced58`) kare sınırı kapalıyken rAF p95'i 13'ten 26 ms'ye çıkardı. Vsync'li fark yok.
- [ ] **Işınlanmada geç bitkiler.** Bitki halkasının tamamı 12–13 sn'de doluyor, uzaktaki çalılar geç beliriyor. Işınlanma karesi 0,3–0,5 sn. Eski gönderim yolunda da aynı ya da daha yavaş.
- [ ] **PLE-08 editör testi** (`tests/editor/worldBuilder.spec.ts:240`, gerçek GPU) altı koşunun ikisinde düştü: birinde önizleme 30 sn'de hazır olmadı, birinde sayfada konsol hatası vardı (metni saklanmadı). Son dört koşu geçti, nedeni bilinmiyor.

<a id="l01-surus"></a>

###### L01 sürüş performansı

- [x] **0 · Ölçüm** (29 Aralık 2026). `npm run measure:drive`: Doruk K-180 yolu kendi izler, projenin geçici kopyasında. Kare başına alt sistemler, sahne eşitlemesi, fizik, gönderim aşamaları, geçiş başına GPU, kuyruk çağrıları, derlemeler, uzun kareler ve bilgisayarın toplam yükü.
- [ ] **1 · Kalite geçişi.** Saniyelerce süren donma giderildi, sonuçlar aşağıda. Ölçüt (100 ms'yi aşan kare yok) hareket halinde henüz tutmuyor. Low kalitesi kaldırıldı (kullanıcı kararı): en düşük profil Medium, kayıtlı `low` Medium okunur.
- [ ] **2 · `M_StructureStone` pipeline hatası.** Medium, High, Ultra ve basamak geçişlerinde WebGPU doğrulama hatası olmamalı. **Üretilemedi, nedeni kanıtlanmadı.** Denenenler: duran araçta bütün profiller ve basamaklar; boş önbellekle 950 m sürüşte 2,7 sn'de bir, toplam 29 profil geçişi. Hiçbirinde hata yok. Hata ikinci çizim hedefini yazmayan bir gölgelendiriciden geliyordu; hedef sayısı Low'a geçişte değişiyordu ve Low kalktı. Bağlantı olası, kanıt değil.
- [x] **3 · Otomatik kaliteye CPU sinyali** (29 Aralık 2026). Son 120 karenin ana iş parçacığı ortalaması sınıflandırıcıya gidiyor. CPU darboğazında yalnız CPU'yu rahatlatan basamaklar uygulanıyor; çözünürlük, AO ve bloom yerinde kalıyor. Birim testli.
- [x] **4 · Yinelenen takılmalar** (29 Aralık 2026). Kapatıldı: iki temiz turda 34 ms'yi aşan 31 ve 62 kareden yalnız ikisi (6. ve 226. metre, 50 ms) aynı yerde. 66–70 ve 186–188 m'de yineleme yok.
- [ ] **5 · En büyük CPU kalemi.** Kullanıcı önce B, sonra A dedi. B uygulandı (`a3d3eda8`): CPU 22 → 19,9 ms, 43 → 46–47 FPS. A denendi, kazancı belirsiz çıktı, alınmadı. Sonra yol çizimleri ve gölgeler birleştirildi (`bf51278d`, `4a46cbdb`): CPU 17,3 / 16,8 ms, 52,6 / 53,7 FPS. 16,7 ms sınırına gelindi, 60 FPS'e henüz değil; sıradaki kalem kullanıcıda.

**Taban · 29 Aralık 2026.** Ultra, 1080p, RTX 3060, vsync açık, ısınmış tarayıcı önbelleği. Aynı kodun iki temiz turu, yolun ilk 860 metresi (ms, ortalama).

| | Tur A | Tur B | p95 |
|---|---:|---:|---:|
| FPS | 42,7 | 43,3 | |
| Oyun döngüsü, toplam CPU | 22,1 | 21,7 | 29 |
| ↳ Çizim gönderimi | 14,5 | 14,2 | 20 |
| ↳ Sahne eşitlemesi | 4,7 | 4,8 | 7,3 |
| ↳ Fizik | 2,2 | 2,1 | 3,4 |
| GPU (geçiş toplamı) | 14,2 | 14,3 | 15,7 |

Karelerin %92'sinde CPU 16,7 ms'yi aşıyor, GPU ise bütçede. `queue.submit` 0,2 ms, yani gönderim GPU'yu beklemiyor. Gönderimin içi: ana kamera 6,4, gölge 2,4, hesaplama 1,5, su yansıması 1,2, ekran efektleri 1,0 ms. Eşitlemenin yarısı arazi (2,3 ms). Yol boyunca hiç shader ya da pipeline derlenmedi, 100 ms'yi aşan kare olmadı.

Üçüncü bir tur ölçüm dışı: aynı anda başka bir oturum WebGPU sayfası çizdiriyordu. O turda bütün CPU kalemleri 415. metre dolayında iki katına çıktı ve bir kare 1,3 sn bekledi (CPU işi 97 ms).

**Kalite geçişi · 29 Aralık 2026.** `npm run measure:quality`: L01, 1080p, boş tarayıcı önbelleği, araç duruyor. En uzun kare (ms):

| Geçiş | Önce | Sonra |
|---|---:|---:|
| High → Medium | 5.784 | 83–117 |
| Bloom kapanışı | 1.284 | 18–33 |
| Medium → High | ölçülmedi | 83–100 |
| High → Ultra | 6.768 | 83–133 |
| Merdivenin öbür 14 basamağı | ≤ 67 | 17–34 |

Bekleme, tek karede senkron istenen büyük gölgelendiricilerin derlenmesiydi, en pahalısı arazi. Arazi, deniz ve denizin hesaplama geçişleri artık arka planda derleniyor. O sırada eski kalite çizilmeye devam ediyor, yenisi 1–8 sn sonra geliyor. AO ve bloom kapanınca hat yeniden kurulmuyor, sahne geçişi de yeniden kurulumlarda korunuyor. Bazı koşularda 100–133 ms'lik tek bir kare kalıyor.

Hareket halinde (boş önbellek, 29 geçiş) 35 kare 90–183 ms sürdü. En uzunlarında arazi eşitlemesi tek karede 100–150 ms alıyor ve 190–230 MB doku yazılıyor. Kalan iş bu yüklemeyi karelere bölmek.

**CPU seçenekleri · 29 Aralık 2026.** Aynı sürüş içinde 45 karelik dönüşümlü bloklarla ölçüldü (9 tur, `FORGE_DRIVE_TRIAL`). Taban 22,6 ms.

| Seçenek | Ne yapar | Kazanç |
|---|---|---:|
| A · Değişmeyen çizimleri yenileme | three, düğüm malzemeli ~340 çizimin bütün ayarlarını her karede baştan okuyup karşılaştırıyor. Yalnız değişen çizim yenilenir | 2,55 ± 0,37 ms (üst sınır, ölçüldü) |
| B · Kare başına yinelenen denetimler | Sahne matrisleri her geçişte yeniden hesaplanıyor; HLOD hücreleri, arazi LOD seçimi ve örnek karoları hiçbir şey değişmese de her karede taranıyor | 1,5–2,5 ms (matris payı 0,90 ± 0,63 ölçüldü, kalanı profilden tahmin) |

A'nın riski bayat görüntü: mevsim, ıslaklık, yıpranma ve tampon değişimleri tek tek izlenmeli. Denemedeki kaba hâli tampon değişimini kaçırıp doğrulama hatası verdi. B'nin riski düşük. İkisi birlikte CPU'yu ~18 ms'ye indirir; 16,7 ms için yetmeyebilir.

**B sonucu · 29 Aralık 2026.** Dönüşümlü ölçümde (18 tur) CPU 22,1 ms'den 1,59 ± 0,25 ms indi. Sonraki iki tam sürüş 20,0 ve 19,8 ms, 46,3 ve 47,0 FPS; 100 ms'yi aşan kare yok.

- En büyük pay: hareket eden araç her karede bütün hücrelerin hazır bilgisini siliyordu ve 2.100 aktör yeniden soruluyordu. Artık yalnız hazır olmayan ya da biçimi değişen aktör siliyor.
- Dünya matrisleri karede bir kez hesaplanıyor, gölge haritası başına değil.
- Arazi LOD düğümleri bölgesel yamalarını hatırlıyor; güneş ışıkları bütün sahnede değil, konuldukları yerde aranıyor.
- Örnek karolarını tek diziye paketlemek denendi, %10–20 yavaşlattı, geri alındı.

**A sonucu · 29 Aralık 2026.** Görüntüyü bozmayan hâli yazıldı: ortak değer, doku ve tamponlar geçiş başına bir kez denetleniyor, çizim yalnız değişeni yazıyor. three'nin kendi karşılaştırmasıyla 258 bin çizimde tek fark çıkmadı. Kazanç tam yolda 0,17 ± 0,40 ms (19 tur), yani **belirsiz**; three'nin iç yapısına bağlı ~300 satıra değmedi, kod alınmadı. 2,55 ms'lik üst sınır gerekli güncellemeleri de atladığı için yanıltıcıydı: kalan süre, kamera ve cisim hareket ettikçe her çizimin gerçekten değişen matrisleri ve malzemenin kendi değerleri. Bu yolda daha fazlası çizim sayısını (karede ~410) azaltmaktan geçiyor.

**Çizim dökümü · 29 Aralık 2026.** Ultra, 500 m, 1.200 kare ortalaması. Karede 400 çizim, 9,2 ms (sayaç dahil).

| Sistem | Ana kamera | Gölge | Yansıma | Toplam ms |
|---|---:|---:|---:|---:|
| Bitkiler (yakın) | 29,5 | 22,4 | 9,5 | 1,85 |
| Binalar | 33,7 | 57,5 | 10,6 | 1,69 |
| Araç | 72,0 | – | 0,3 | 1,11 |
| Yol ve kaldırım | 32,1 | 5,9 | 10,1 | 1,18 |
| Bahçe duvarı, merdiven, çit | 16,5 | 31,1 | 5,4 | 0,87 |
| Uzak ağaçlar | 17,9 | – | 5,7 | 0,76 |
| Ekran efektleri | 22,9 | – | – | 0,49 |
| Deniz | 3,0 | – | – | 0,46 |
| Kalanı | 5,0 | 7,6 | 1,2 | 0,72 |

Görüntüyü değiştirmeden birleşebilecek 120 çizim var. Kazancı ölçmek için bu çizimler aynı sürüşte dönüşümlü olarak atlandı (iki sürüş, 7'şer tur). Birleşik çizimin kendi küçük maliyeti sayılmadığından bunlar üst sınırdır.

| Aday | Kalkan çizim | Çizim gönderimi, 1. / 2. sürüş (ms) |
|---|---:|---:|
| Yol: hücreleri malzeme başına tek çizimde topla | 37–40 | −0,54 ± 0,19 / −0,94 ± 0,76 |
| Bina, duvar ve çit gölgesi: parçaları tek gövde yap | 45–57 | +0,02 ± 0,19 / −0,45 ± 0,34 (yalnız gölge geçişi: −0,35 ± 0,08 / −0,47 ± 0,11) |
| Araç: aynı düğümdeki aynı malzemeyi birleştir | 28 | +0,25 ± 0,22 / −0,32 ± 0,51, belirsiz |
| Üçü birlikte | 108–120 | −1,15 ± 0,35 / −2,18 ± 0,48 |

Üçü birlikte CPU'yu 19,9 ms'den kabaca 18–18,7 ms'ye indirir; 16,7 ms'ye tek başına yetmez. Ayrıca bitki ve yol çizimlerinin ~32'si boş gidiyor (GPU'da örnek sayısı 0; 8 örneklemede sayıldı). Bunlar CPU'da önceden kesin bilinirse ~0,7 ms daha kalkabilir; ölçülmedi.

**Birleştirme sonucu · 29 Aralık 2026.** Yol ve gölge birleştirildi, araca dokunulmadı. Her adım aynı sürüşte 45 karelik dönüşümlü bloklarla ölçüldü (950 m, ikişer sürüş; ±, turların standart hatası).

| Adım | Kalkan çizim | CPU, 1. / 2. sürüş (ms) | GPU (ms) |
|---|---:|---:|---:|
| Yol ve kaldırım (`bf51278d`) | 31–46 | −2,13 ± 0,37 / −1,75 ± 0,24 | −0,20 / −0,16 |
| Bina, duvar ve çit gölgesi (`4a46cbdb`) | 35–56 | −0,54 ± 0,23 / −0,31 ± 0,16 | değişmedi |

- **Yol:** yere oturan hücreler malzeme başına tek mesh, sabit dolaylı komutlarla çiziliyor (`render/sync/placedChunks.ts`); her kamera gördüğü hücreleri ve ayrıntı düzeylerini seçiyor. Kazanç dökümdeki üst sınırı aşıyor, çünkü hücre başına GPU eleme işleri de kalktı. Yerden yükselen (gölge atan) hücreler ve WebGL2 eski yolda.
- **Gölge:** bir modelin düz opak parçaları güneşe tek gövde gösteriyor (`render/sync/shadowBody.ts`). Kesik, saydam, yer değiştiren parçalar ve rüzgârda sallanan tente kendi gölgesini çiziyor; spot ve nokta ışıklar değişmedi.
- **Görüntü:** durmuş karede eski–yeni piksel farkı, aynı yolun iki karesi arasındaki gürültü kadar. Yol iki noktada, gölge bir noktada bakıldı. Yol ya da bina gölgesi kapatılınca fark %38,5 ve %7,8'e çıkıyor, yani karşılaştırma değişikliği görüyor.
- **Bugünkü durum:** temiz iki sürüş 17,3 / 16,8 ms CPU, 52,6 / 53,7 FPS (öncesi 20,0 / 19,8 ms, 46,3 / 47,0 FPS); 60 ms'yi aşan kare yok. Ara sürüşlerin birinde nedeni bulunmayan tek bir 107 ms'lik kare vardı (derleme ve yükleme yok), sonraki dört sürüşte görülmedi.
- **Koşulan denetimler:** tip denetimi, `src/render` ve `src/features` testleri, katman denetimi; editörde seçim ve gölge denetimleri (başsız, WebGL2). Render smoke'u ve tam kapı push öncesine kaldı.

**Sıradaki adım (kullanıcı 29 Aralık 2026'da burada durdu; başlamadı).** Boşa giden çizimler: dökümde karede ~31 bitki ve yol çizimi hiçbir şey göstermiyordu (GPU'da örnek sayısı 0). Yol payı birleştirmeyle gitmiş olabilir.

1. Çizim dökümünü yeni kodla yeniden say; kalan boş çizimleri sistem ve geçiş başına ayır.
2. Hangilerinin boş kalacağı CPU'da önceden kesin biliniyor, bak. Bilinmeyen çizim atlanmaz: bitki kaybolmamalı.
3. Kazancı dönüşümlü ölç (eski ~0,7 ms tahmini ölçüm değil); tur farkını aşmazsa alma.

Push'tan önce `npm run smoke:render` ve tam kapı koşulacak; birleştirmelerden sonra koşulmadı.

<a id="yuzey-7b"></a>

##### Yüzey.7b · Yol kenarı ve şev ayrıntısı

**28 Aralık 2026 · Plan, uygulama yok.** Kullanıcı, yolun hemen yanındaki arazi yukarı ya da aşağı gittiğinde yol–arazi birleşiminde bozukluk görüyor. Yakında yol ayrıntılı, birleştiği şev kaba kalıyor. Kapsam yalnız World Builder dünyaları; elle boyama Yüzey.13'te.

**Ölçüm.** ForgeEditor'ün L01 (2 km) ve L02 (4 km) dünyalarında kayıtlı veri, kaplamalı yollarda 10 m'de bir iki yandan kesit. Kot hatası, hedef yol kesitine göre ortalama mutlak farktır. "Çizilen", ince geometrinin tam açık olduğu yakın mesafedir. "Boyası 2 m'ye dönen" kesitte, kenarın 0,5 m içi ile 3 m dışı arasında en az bir noktada ince boya %25'ten fazla kapanıyor. Sayılar CPU hesabı, ekran görüntüsüyle henüz eşlenmedi.

| Yol kenarından 3 m içindeki kot farkı | Kesit (L01 / L02) | Boyası 2 m'ye dönen kesit | Kot hatası, kayıtlı 2 m | Kot hatası, çizilen |
| --- | ---: | ---: | ---: | ---: |
| 0,5 m'den az | 465 / 2.799 | %49 / %41 | 5 / 4 cm | 2 / 2 cm |
| 0,5–1,5 m, yukarı | 262 / 562 | %84 / %70 | 12 / 10 cm | 4 / 5 cm |
| 0,5–1,5 m, aşağı | 330 / 904 | %58 / %45 | 13 / 10 cm | 4 / 5 cm |
| 1,5 m'den çok, yukarı | 33 / 18 | %82 / %78 | 32 / 19 cm | 17 / 9 cm |
| 1,5 m'den çok, aşağı | 36 / 55 | %72 / %65 | 35 / 24 cm | 12 / 14 cm |

Yalnız boyanan patikalarda çizilen kot hatası 0, boyası 2 m'ye dönen kesit en çok %2. Sorun kaplamalı yolların kenarında. Boya kapanması çok kesitte var ama katman payını ortalama yalnız %1–3 değiştiriyor; dik şevde asıl nedenin geometri olması bekleniyor. 7b.0 bunu çekimle doğrular.

**Nedenler.**

1. **Şev 2 m'lik ızgaraya göre çok dar.** Şev çoğunlukla 3 m'de bitiyor, yani 1–2 kareye sığıyor. L01'in en kötü kesitinde fark 2,6 m.
2. **Mesh kenarında ince geometri bilerek kapalı.** Yol mesh'i kayıtlı 2 m üçgenlere oturtuluyor ([roadGroundFit.ts](../../src/engine/terrain/roadGroundFit.ts)). Zemin yola taşmasın diye [kesit](../../src/engine/terrain/roadRegions.ts), kenardan sonraki 0,65–1,5 m'de kayıtlı kotu koruyor. 3 m'lik şevin yarısına kadarı kaba kalıyor.
3. **Şev boyası ince yol boyasını kapatıyor.** [Şev boyası](../../src/engine/worldbuilder/slopePaint.ts) 2 m noktalara yazılıyor ve yollardan sonra ikinci kez çalışıyor. Değiştirdiği noktalar "sonradan değişti" (`protectedVertices`) sayılıyor, ince boya orada ve komşu karede 2 m'ye dönüyor. Aynı işaret erozyon, bina zemini ve tarladan da geliyor. Boyası korunan nokta L01'de 4.866 (%14,6), L02'de 13.504 (%11,2). Bunların 637 ve 3.505'i bina zemini çevresinde; L01'de kalanların çoğu 12°'den dik.
4. **Mesafe.** İnce boya High'da ~59 m, Ultra'da ~118 m'de; ince geometri 32 ve 48 m'de tamamen bitiyor.

**Saklama kararı.** Boya üçgenlere bağlı değildir, geometri sadeleşince ayrıntısı kalabilir. Ama bütün haritayı ince saklamak pahalı: 25 cm ve sekiz katmanla L01'de 537 MB, L02'de 2,1 GB. Yalnız yol çevresi 50 cm'de 13 ve 49 MB. Bu yüzden yol boyası bugünkü gibi spline'dan hesaplanır, diske yalnız kesitten türetilemeyen şev boyası seyrek yazılır.

| Adım | İş | Eski dünyalarda |
| --- | --- | --- |
| 7b.0 | Sabit pozlar ve nedenlerin payı | — |
| 7b.1 | Yol kenarında ince şev geometrisi | Yeniden üretmeden düzelir |
| 7b.2 | İnce şev boyası, yol kenarı korumasının daraltılması | Koruma düzeltmesi hemen, ince şev boyası yeniden üretimle |
| 7b.3 | Ayrıntı mesafesi | Yeniden üretmeden düzelir |
| 7b.4 | Bina zemini ve tarla kenarının yolla kesişimi | Yeniden üretimle |
| 7b.5 | Maliyet ve kabul | — |

**7b.0 · Referans**

- [ ] L01'in kopyasında dört pozu sabitle (X, Z): yukarı şev (−104, −636) ve (−176, 119), aşağı şev (−401, −438) ve (−170, 143). Yanlarına L02'den aşağı şev (−986, 353) ekle. Yaya ve sürüş yüksekliğinden, 5, 30 ve 80 m'den çek.
- [ ] Aynı pozlarda yalnız ince geometriyi, yalnız ince boyayı ve ikisini birden aç. Kullanıcının gördüğü bozukluğu bu çekimlerden birinde göster. Payı en yüksek neden 7b.1 ile 7b.2'nin sırasını belirler.

**7b.1 · Şev geometrisi**

- [ ] Mesh kenarındaki korumayı kaldırmanın iki yolunu tek şevde dene: (a) mesh'in yalnız dış kenar şeridini ince kesite oturtmak, (b) korumayı mesh'in gömülü kenarının altına daraltıp şevi hemen dışında başlatmak. Mesh'in tamamını 25 cm'ye bölmek üçgen sayısını çok artırır, deneme dışı.
- [ ] Seçilen yolu çizim, fizik, bitki ve su birikintisinin okuduğu ortak kesite uygula. Hendek, bordür, istinat duvarı, bariyer, köprü başı ve kavşaktaki bugünkü davranışı koru.
- [ ] Zemin yol yüzeyine taşmamalı, mesh kenarının altında boşluk görünmemeli. İkisini de virajda ve tile dikişinde ölç.

**7b.2 · Şev boyası**

- [ ] Korumayı daralt: sonraki işlem yol boyasına dokunmadıysa ince yol kenarı, komşu nokta korunuyor diye 2 m'ye dönmesin. Yolu bilerek örten bina zemininde koruma kalsın.
- [ ] Şev boyasını 2 m noktaya değil, istenen konuma göre hesaplayan bir örnekleyiciye çevir. Üretimde şev koridorunda 50 cm aralıkla seyrek sakla; örnek biçim, nehir boyasının [`.rivers.bin`](../../src/engine/terrain/riverSurfaceFile.ts) blokları. Sıra: doğal örtü, şev, yol.
- [ ] Kayıtlı 2 m boyayı koru. Uzak görünüm, fizik ve ince parçayı okuyamayan açılış onu kullanır. Fırça düzenlemesi ince şevi yalnız dokunduğu yerde kaldırsın ([bugünkü kural](#yuzey-8-duzenleme)).

**7b.3 · Mesafe**

- [ ] High'da boya pencerelerini 64 / 128 / 256 m, örnek aralığını 25 cm / 50 cm / 1 m dene: ince boya ~59 yerine ~118 m'de biter. Boya dizisi 0,85'ten yaklaşık 3,2 MiB'ye çıkar. Yüzey.7 bu ayarı ana iş parçacığındaki hesap yüzünden düşürmüştü; hesap artık Worker'da ve önbellekli (`904a11f3`).
- [ ] Şevde geometri mesafesini 32 yerine 48 m dene. Geçişin gözle seçildiği mesafeyi hareketli kamerada karşılaştır.

**7b.4 · Bina zemini ve tarla**

- [ ] Bina zemini ve tarla sınırını çokgeninden ince boya kaynağı yap, önce yalnız yolla kesiştiği yerde. Temel, avlu ve girişin tamamı [Yüzey.12](#yuzey-12)'de, tarla ve teras [Yüzey.11](#yuzey-11)'de kalır; ikisi de bu kaynağı kullanır.
- [ ] Çayır, orman ve kaya geçişlerini 2 m'de bırak. Bu yumuşak sınırlarda kabalık görülürse ayrı karar iste.

**7b.5 · Maliyet ve kabul**

- [ ] L01'de sabit poz ve sürüş rotasında önce / sonra GPU süresi, kare p95, arazi güncellemesi, üçgen, bellek, `.roads.bin` boyutu ve üretim süresi. Her koşu en çok 10 dakika.
- [ ] Bu bölümün başındaki tabloyu yeniden üret. Yeni dünyayı aynı brief'ten iki kez kurup baytları karşılaştır. Eski dünyayı aç, düzenle, kaydet ve yeniden aç.

**Kabul.** 1,5 m'den yüksek şevde çizilen ortalama kot hatası 9–17 cm'den en çok 3 cm'ye iner. Bina zemini dışında yol kenarı boyası 2 m'ye dönmez. Zemin yola taşmaz, kenarda boşluk ve sürüşte yeni basamak yok. High'da GPU artışı en çok 0,5 ms, kare p95 kötüleşmez. 3 cm ve 0,5 ms ilk hedeftir, 7b.0 ölçümünden sonra kesinleşir. Görsel ve sürüş kabulü kullanıcıda.

<a id="yuzey-c"></a>

#### Grup C · Su, tarım, yerleşim ve elle düzenleme

Her alan için aynı bölge sorgusunu kullan. İlk olarak mevcut sahnenin kesitini kaydet. Geometri ve boyayı ayrı açıp kapatarak katkılarını ölç. Son olarak bitki ve su dahil tam sahneyi aynı kamerayla karşılaştır. Her alanın kabulünde tile geçişi, yükle–boşalt, kaydet–aç ve aynı tohumla üretim sonuçlarını kaydet.

<a id="yuzey-8"></a>

##### Yüzey.8 · Nehir yatakları

**22 Aralık 2026 · Kapandı (kullanıcı).** 8.5'in görseli kabul edildi. Ekosistemin havadan yaklaşık 0,05–0,08 ms'lik GPU aşımı da kabul edildi. Açık bırakılanlar:

- Suyun rengi nehre daha çok benzetilebilir. Kullanıcı buna sonra bakacak.
- Kare aralığı: kalanlar [açık performans işlerinde](#yuzey-7-acik).
- Kıyıda yuvarlak yapraklı ağaç ve çalılar, alçak ve düzgün banklar, mavimsi çakıl.
- Şelalenin yanındaki dik duvarda kaya dokusu dikey uzuyordu. [4d](#yuzey-4d) bunu da kapsamalı, şelalede ayrıca çekilmedi.
- Köprü altı RiverValley'de denetlendi, PriVillage'da ayrı çekim alınmadı.

- [x] [Nehir profilinden](../../src/engine/worldbuilder/riverCourse.ts) akış yönü, boyuna su kotu, genişlik, kıyıya uzaklık ve düşü noktalarını al. Viraj, yan kol birleşimi, köprü açıklığı ve nehir ağzı için enkesit çıkar.
- [x] [PRE-06d · Organik yatak](ForgeWebGPU_Procedural_River_Ecosystem.md#dogal-nehir-yatagi) kapsamında [mevcut oyulmuş tabanı](../../src/engine/worldbuilder/briefTerrain.ts) yerel genişlik, derinlik ve asimetrik enkesitlerle geliştir. Seed, topoğrafya, kıvrım ve jeolojiyle uyumlu daralma, genişleme, sığ taşlık geçiş, derin cep, iç kıyıda çakıl rafı ve dış kıyıda derin kenar oluştur. Makro kazıyı ve bölgesel ince ayrıntıyı ortak kesitlerle bağla. Düşü basamaklarını, geçitleri, kol birleşimi ve ağızları koru.
- [x] Yatak geometrisi, su şeridi, gerçek yerel derinlik, ıslak sınır, fizik, kıyı boyası ve habitat aynı tabanı kullansın. 4c taş ve çakılını derinliğe ve eğime göre dağıt. Islaklığı su seviyesinden türet. Sabit genişliğe dayanan yakın yerleşim ve yol kararlarını yerel koridorla karşılaştır. Kamera ayrıntı seviyesi su sınırını veya fizik tabanını değiştirmesin.
- [x] Temperate River 37687 kıvrımı, PriWild, PriVillage'da köprü altı ve düşü içeren ek örneği incele. İkinci seed/profilde tekrarla. Akış boyunca su kotunu, gerçek ıslak genişliği ve derinlik değişimini, kıyıya dik kesitlerde derin eksenin konumunu, ıslak sınırı ve çarpışmayı ölç. [PRE-09c](ForgeWebGPU_Procedural_River_Ecosystem.md#su-gorunumu) su adayını yeni yatakla birlikte yeniden incele.

**21 Aralık 2026 · Uygulama planı.** Kesitler, bugünkü nehir çözümünün (hat, su kotu, düşüler) üstüne eklenir. İş beş dilimde ilerler. Her dilim kendi başına çalışır, ölçülür ve commit'lenir.

| Dilim | İçerik | Çıkış |
|---|---|---|
| 8.1 · Kesitler ve makro yatak | Saf kesit çözücüsü, 2 m tabana asimetrik kazı, spline genişliği, sabit `course.width` okuyan yerleşim / boya / kaya kuralları, brief sürümü, ölçüm raporu | Dört dünyada önce / sonra kesit ve boyuna grafik. Eski brief aynı baytları verir |
| 8.2 · Bölgesel yatak ve yerel akış | Kayıtlı 0,5 m yükseklik farkı parçası (`.rivers.bin`), çizim, fizik, su şeridi, su sorgusu, bitki ve su birikintisi. Kesit alanından türetilen yerel hız çarpanı (PRE-09c'nin akış verisi) | Çizilen taban, su tabanı ve çarpışma aynı kesitten gelir. Daralmada hız artar, cepte azalır |
| 8.3 · Su görünümü (PRE-09c) | Gölün su sütunu, dalga ve filtre işlevlerini ortaklaştırma, A0 / A / B karşılaştırması 37687'de, seçilen adayın yeni yatakta ve yerel akıntıyla kontrolü | Sığ geçiş ve derin cep sudan okunur, gölün kabul edilmiş görünümü aynı kalır |
| 8.4a · Banklar, adacıklar ve oyulmuş kıyı (`aea24925`) | Su üstüne çıkan çakıl bankları (iç kıvrım ve sığ geçiş), aynı kanal içinde adacık, dış kıvrımda dik ve çentikli kıyı. Kesit çözücüsü, makro kazı ve 0,5 m ayrıntı birlikte | Kuru bank ve adacık doğru su çizgisiyle okunur. Yol, köprü, düşü, göl ağzı ve eski brief korunur |
| 8.4b · Yatak ve kıyı materyali (`c62d2857`) | Derinlik, eğim, kot ve iç / dış kıyıya göre boya. Kuru kumun yerine taş ve çakıl yatağı, bankta kaba çakıl, kıyıda ıslak kum ve toprak kesiti, çim kenarının kırılması. Gevşek çakıl için `Pebble*` ailesi | Kuru, nemli ve su altı taban ayrı okunur, su çizgisi çakıla oturur |
| 8.4c · Habitat ve varsayılan ekosistem (`cd5e2835`, PRE-06c / 11e, PRE-12b'nin üretim kısmı) | World Builder nehirlerine gölde olduğu gibi örtüden gelen ekosistem profili ve tohumu (Y8-K7), brief'te kapatma. Sığ geçiş → derin cep → akış → çakıl bankı → sakin cep habitat dizisi | Yeni üretilen dünyada nehir kıyısı boş değil, habitat gerçek kesite uyuyor |
| 8.4d · Kıyı bitkisi ve iri çakıl (`ec223829`) | Bankın geriye ittiği çimde alçak çalı ve ot, bankta iri çakıl kümeleri, daha iri ve kontrastlı çakıl boyası | Kıyı havadan ve yakından çıplak okunmaz, üç profil GPU sınırının altında |
| 8.4e · Çim ve bank kenarı (`7c08213d`) | Çimde kuru ve gür yamalar, kümeler (`turf`), yama yama açılan toprak, çakılın üstünde kesik çim kenarı | Çim havadan düz okunmaz, bank kenarı kesik durur |
| 8.4f · Nehir köpüğü ve hareketi (`75c2b17b`) | Kıyı, engel, çarpma ve sürüklenen köpük, dalgacık ve kabarma, dört nehir ayarı | Su durgun okunmaz, havadan desen tekrarı görünmez |
| 8.5 · Ölçüm ve kabul (PRE-13e'nin Forest ölçümü) (`17fc1c14`, `035a508c`, `29aab489`) | [Görsel hedefle](#yuzey-8-hedef) yan yana karşılaştırma, hareketli kamerada su kararlılığı ve gece. Yürüyüş, köprü altı, düşü, ikinci tohum / profil, toplam maliyet. Forest Creek'in GPU aşımını (+1,44 ms, sınır +1,0) yeni yatakta yeniden ölçme ve gerekirse azaltma | Görsel kabul verildi, havadan küçük aşım kabul edildi (kullanıcı, 22.12.2026) |

<a id="yuzey-8-hedef"></a>

**Görsel hedef (Y8-K9, kullanıcı, 2026-12-21).** RDR 2'den bir nehir vadisi, yerel dosya `C:\Users\emret\Desktop\Referans Görseller\river\Hedef Görsel Kalite\RDR2 nehir vadisi.png`. Yatak ve ekosistem işleri bitince motor çekimi bu kareyle karşılaştırılır, kabul buna göre verilir. Kare hedeftir, paketlenecek doku veya model değildir.

| Karede görülen | Bugünkü durum | Yeri |
|---|---|---|
| Kuru çakıl bankları, kanal içinde adacıklar, bölünüp birleşen su | Uygulandı, bank kenarları hedefteki kadar kırık değil | 8.4a |
| Dış kıyıda oyulmuş, çentikli, çıplak toprak kenar | Uygulandı, dış kıyıda çentikli dik kenar, toprak boyası ve çimin altında koyu kesik | 8.4a, 8.4b, 8.4e |
| Kaba çakıl, ıslak kum, toprak ve çimin düzensiz geçişi | Uygulandı, iri çakıl boyası, kum yamaları ve taş kümeleri. Tonu hedeften mavimsi | 8.4b, 8.4d |
| Bankta seyrek ot, kıyıda kaya kümeleri, dış kıyıda çalı ve tek ağaçlar | Uygulandı, çim yamalı ve kümeli. Ağaç ve çalılar hedeften yuvarlak | 8.4c, 8.4d, 8.4e |
| Sığda taban, derinde yeşil su, sığ geçişte beyaz su | 8.3'te kabul edildi, köpük ve hareket eklendi. Renk hedeften koyu | 8.3, 8.4f, 8.5 |
| Kanyon duvarları, masa tepeler, sırtta çam ormanı | Jeoloji profilleri ve kaya aileleri | Yüzey.8 dışında, 8.5'te fark listesine yazılır |
| Işık, uzak pus | World Environment ayarı | Kullanıcı ayarlar |

Adacık, tek nehir şeridinin içinde kalan kuru bank demektir. Ayrı spline isteyen yan kanal [PRE-14b](ForgeWebGPU_Procedural_River_Ecosystem.md#fazlar)'de kalır.

**PRE işlerinin sırası.** Aynı kesit verisini kullanan veya yatağın okunmasını belirleyen işler yukarıdaki dilimlere alındı. İki eksik kodda doğrulandı. World Builder göllere ekosistem yazıyor, nehirlere yazmıyor. Su şeridinin hız çarpanı hiçbir yerde beslenmiyor, bütün nehirde 1. Kalanlar [PRE planında](ForgeWebGPU_Procedural_River_Ecosystem.md#fazlar) kendi sırasında duruyor.

| Karar | Seçim | Gerekçe |
|---|---|---|
| Y8-K1 · Sıra | Hat, su kotu, vadi ve düşüler [riverProfiles](../../src/engine/worldbuilder/riverCourse.ts) çözümünden aynen gelir. Kesitler ondan sonra türetilir. | Su kotu akış yönünde yükselemez, düşüler yerinde kalır. |
| Y8-K2 · Sürüm | Brief'te `riverBeds: 1`, yalnız yeni üretilen v3 dünyalarda. Alan yoksa bugünkü taban bayt bayt aynıdır. | Eski kayıtlar kendi verisiyle açılır. |
| Y8-K3 · Koridor | Yatak ve kıyı şevi, merkezden her iki yana en çok `width / 2 + 12 m` (`BRIDGE_BANK_REACH`). | Yol ağı ve köprü açıklığı bu sınırı zaten bırakıyor. Yol çözücüsü değişmez. |
| Y8-K4 · Korunan kesimler | Düşü dudağı ve ayağı, kol birleşimi, kaynak ve ağız, göl eşiği ve okyanusa inen son düz kesim nominal kesite yumuşak geçişle döner. | Bağlantılar bugünkü doğrulanmış geometriyi kullanır. |
| Y8-K5 · Araziden türetme | Seçenek eklenmez. Kıvrım, su eğimi ve yamaç payı kesiti belirler, tohum yalnız düzensizliği verir. | Dik yamaç yatağı daraltır, düz zemin genişletir. |
| Y8-K6 · İnce ayrıntı | Bölgesel katman taban kotuna fark ekler, kayıtlı tile değişmez. WebGL2 kayıtlı tabanı kullanır. | Yüzey.6 yol kuralının aynısı. |
| Y8-K7 · Nehir ekosistemi (kullanıcı, 2026-12-21) | Yeni üretilen dünyalarda varsayılan açık. Profil göldeki gibi örtüden gelir, brief'te `"none"` kapatır. Eski brief'ler değişmez. | Nehir kıyısı yeni dünyada boş gelmez. Maliyeti 8.5'te ölçülür. |

**Başlangıç aralıkları (metre).** Nominal yatak yarı genişliği `width / 2 + 1`, nominal su derinliği `bedDepth - surfaceDepth` (yeni dünyalarda 1,1 / 1,2 / 1,4).

| Büyüklük | Sığ geçiş | Akış koridoru | Derin cep |
|---|---:|---:|---:|
| Derinlik / nominal | 0,40–0,60 | 0,85–1,15 | 1,35–1,60 |
| Yatak genişliği / nominal | 1,15–1,45 | 0,80–1,05 | 0,90–1,20 |

Sığ geçişler arası düzensiz 5–8 ıslak genişlik, geçiş uzunluğu en az 12 m. Derin eksen kıvrımda dış kıyıya yarı genişliğin en çok 0,55'i kadar kayar. İç kıyı rafının kenar derinliği 0,12–0,20 m, dış kıyı şevi 4,5–7 m, iç kıyı şevi 7–10 m. Derin eksende su hiçbir yerde 0,35 m'nin altına inmez, korunan göl eşiği (0,2 m) kendi değerinde kalır. Su eğimi %4'ü geçtikçe genişleme ve derinlik farkı azalır. Değerler ilk ölçümden sonra düzeltilebilir.

**21 Aralık 2026 · 8.1 sonucu.** [riverBed.ts](../../src/engine/worldbuilder/riverBed.ts) her nehre yaklaşık 2 m aralıklı kesit dizisi çıkarır. Beş dünyada hat, su kotu, düşüler ve koridor dışındaki arazi önceyle aynı, kuru kesinti yok. [Ölçüm](../../tests/smoke/yuzey/riverBeds.mjs) `node tests/smoke/yuzey/riverBeds.mjs` ile yaklaşık 15 sn sürer, önce / sonra planı ve kesitleri `.forge-cache/yuzey8/beds/index.html`'e yazar.

| Dünya | Islak genişlik önce, ortanca (m) | Sonra p10 / ortanca / p90 / en çok (m) |
|---|---:|---:|
| PriWild | 17,4 | 14,4 / 17,4 / 21,3 / 24,8 |
| PriVillage | 17,4 | 14,0 / 17,4 / 20,7 / 23,1 |
| River37687 | 15,5 | 14,1 / 15,6 / 20,1 / 21,8 |
| River11 | 15,5 | 13,9 / 15,5 / 16,8 / 18,7 |
| PriMountains | 17,4 | 15,4 / 17,5 / 20,6 / 24,6 |

En büyük su derinliği serbest kesimde yaklaşık 0,5–1,9 m. Dağ nehirlerinde düşü koruması kanalın daha büyük bölümünü nominal kesitte tutar. Gerçek WebGPU görünümü ve köprülü dünya 8.2 ile birlikte bakılacak.

**21 Aralık 2026 · 8.2 sonucu.** World Builder nehir çevresindeki 0,5 m'lik yükseklik farklarını `.rivers.bin` parçasına yazar. [generatedGround.ts](../../src/engine/terrain/generatedGround.ts) nehir ve yol verisini tek kaynakta toplar. Arazi düzenlenince veya bir tile'ın sürümü tutmayınca ikisi birlikte kalkar ve bütün okuyucular kayıtlı tile'a döner. Yol, köprü yaklaşımı ve tabliye kendi kotunu korur. Göl ve okyanus kayıtlı tile'ı okumaya devam eder. `forge.river` bileşenine `localFlow` eklendi. World Builder yeni nehirlerde açar, eski kayıtlarda kapalıdır.

<a id="yuzey-8-duzenleme"></a>

**25 Aralık 2026 · Düzenleme ayrıntıyı korur (`f5dd0fec`, kullanıcı kararı).** Yukarıdaki "arazi düzenlenince ikisi birlikte kalkar" kuralının yerine geçer. Fırçanın değiştirdiği noktalar kayıtlı 2 m'lik zemine döner, ince ayrıntı çevredeki bir hücrede (2 m) yumuşayarak geri gelir, arazinin kalanı aynı kalır. Kot ve boya ayrı tutulur. Kural kaydetmeden önce de geçerlidir, Undo ayrıntıyı geri getirir. Kayıt, `.rivers.bin` ve `.roads.bin` parçalarını yeni tile ve global harita revizyonlarıyla aynı işlemde yazar ([editedGround.ts](../../src/engine/terrain/editedGround.ts)). Spline değişikliği, Expand, arazi taşıma, katman ekleme / silme ve tutmayan revizyon ayrıntıyı yine bütün arazide kaldırır. Bu değişiklikten önce düzenlenip kaydedilmiş dünyalarda ayrıntı geri gelmez, dünyayı yeniden üretmek gerekir. Gerçek WebGPU editöründe River37687'nin kıyısına ve yoluna birer darbe vurulup kaydedildi ve level yeniden açıldı: nehir ayrıntısının 57.763 örneğinden 561'i değişti, hepsi darbenin çevresindeki 13 × 13 m'de. Kullanıcı görsel olarak kabul etti.

| Tohum, 2 km dünya | Fark aralığı (cm) | Kesite göre RMS hata önce / sonra (cm) | Dosya (KB) |
|---|---:|---:|---:|
| 4 | −42,3 / +33,5 | 3,64 / 1,63 | 584 |
| 37687 | −35,6 / +25,7 | 3,31 / 1,51 | 435 |

Gerçek WebGPU, High, 1080p, DPR 1. Yalnız 8.1 ile ayrıntılı sürümün sabit poz farkı:

| Dünya | GPU önce / sonra (ms) | Ek süre (ms) |
|---|---:|---:|
| River37687, dört çift | 11,91–12,51 / 12,54–13,28 | 0,3–1,1 |
| PriWild, iki çift | 15,82–16,03 / 16,33–16,58 | 0,5 |

Rota boyunca GPU ortalaması 0,1–0,9 ms artıyor. Ters sıralı koşuda CPU farkı kayboldu. PriWild'ın rota kareleri ayrıntı olmadan da ortalama 19,6–26,0 ms sürüyor ve havadan geçişte bir kez 1 sn'yi aşan takılma oluyor. Bu, Yüzey.7'nin açık performans işidir. Düzenek [riverWaterPrepare.mjs](../../tests/smoke/yuzey/riverWaterPrepare.mjs), [riverShots.mjs](../../tests/smoke/yuzey/riverShots.mjs) ve [roadBudget.mjs](../../tests/smoke/yuzey/roadBudget.mjs). Yürüyüş, köprü altı ve görsel kabul 8.5'te.

**21 Aralık 2026 · 8.3 sonucu.** Göl ile nehir [inlandWater.ts](../../src/render/water/inlandWater.ts) içindeki su sütununu, ince dalgacıkları ve filtreyi paylaşır. Gölün shader metni ayırmadan önce ve sonra karşılaştırıldı, tek fark aynı koşulun başka yazılışı. [riverMaterial.ts](../../src/render/water/riverMaterial.ts) dalgayı, dalgacığı ve köpüğü akıntının koordinatında kurar (`riverTravel`). Desen yerel hızla akar ve iki kesim arasında kopmaz. Nehrin saçtığı ışık yüzey gibi aydınlanır, gölgede ve gecede kararır. `forge.river@2` elle değiştirilmemiş eski renkleri gölün değerlerine taşır.

| Karar | Seçim | Gerekçe |
|---|---|---|
| Y8-K8 · Nehir yansıması (kullanıcı, 2026-12-21) | Nehirde Planar yok. SSR varsayılan, Environment ve Off seçilebilir. Gölde ve okyanusta Planar kalır. | Alçalan nehre tek düzlem oturmuyor. PriWild'da derin su siyaha, tepeden bakış parlak maviye dönüyordu. |

Gerçek WebGPU, High, 1080p, DPR 1, ters sıralı iki koşu, sayılar rota boyunca:

| Dünya · rota | Environment GPU (ms) | SSR GPU (ms) | Planar GPU (ms) | En uzun kare Environment / SSR / Planar (ms) |
|---|---:|---:|---:|---:|
| PriWild · yürüyüş | 15,69–15,90 | 16,15–16,28 | 15,17–15,29 | 51 / 78 / 55 |
| PriWild · havadan | 15,75–15,95 | 16,06–16,28 | 15,30–15,43 | 338 / 336 / 1288 |
| River37687 · yürüyüş | 10,87–11,06 | 11,22–11,36 | şelaleli, kapalıydı | 78 / 69 / – |
| River37687 · havadan | 11,40–11,62 | 11,88–11,91 | şelaleli, kapalıydı | 151 / 161 / – |

8.2'de açık kalan PriWild takılmasının (1 sn'yi aşan kare) büyük kısmı planar yakalamadan geliyordu. Kalan 0,3 sn'lik kare Yüzey.7'nin işi. Yeni su materyali aynı yansıma ayarıyla sabit pozda GPU'yu 37687'de 0,26 ms, PriWild'da 0,04 ms artırdı. Görsel kabul verildi (kullanıcı, 2026-12-21). Hareketli kararlılık ve gece görünümü ayrıca ölçülmedi, 8.5'te bakılacak.

**22 Aralık 2026 · 8.4a ve 8.4b sonucu.** Yeni dünyalar brief'e `riverBeds: 2` yazar. [riverShape.ts](../../src/engine/worldbuilder/riverShape.ts) iç kıvrımda ve sığ geçişte kuru bank, kanalı bölen adacık, dış kıvrımda çentikli dik kenar üretir. 2 m'lik kazı ile 0,5 m'lik ayrıntı aynı kesitten okur. [riverPaint.ts](../../src/engine/worldbuilder/riverPaint.ts) çakılı, ıslak kumu ve toprak kesitini su kotuna yükseklik ve kıyıya göre dağıtır. Boya tile'da 2 m, `.rivers.bin` içinde 0,5 m aralıklıdır. Çakıl dokusu mevcut CC0 taramadan `tools/terrain-surfaces` ile paketlendi. Kaya ailesinin çakıl modelleri (`Pebble*`) çakıl boyasının üstüne kümeler halinde serilir. Modeller yerelde yoksa uyarı yazılır ve yalnız boya kalır.

River37687'nin sürümsüz ve `riverBeds: 1` brief'leri önceki kodla aynı baytları verdi (129 ve 130 dosya). Gerçek WebGPU, High, 1080p, DPR 1, rota boyunca GPU ortalaması (ms):

| Dünya · rota | 8.4a önce / sonra | 8.4a + 8.4b önce / sonra |
|---|---:|---:|
| RiverValley · yürüyüş | 11,50 / 11,19 | 11,17 / 11,62 |
| RiverValley · havadan | 11,64 / 11,44 | 11,49 / 12,02 |
| River37687 · yürüyüş | 11,08 / 11,10 | azaltmadan sonra ölçülmedi |
| River37687 · havadan | 11,67 / 11,48 | azaltmadan sonra ölçülmedi |

İlk 8.4b ölçümü RiverValley'de 0,73 / 0,89 ms, River37687'de 0,94 / 0,89 ms fazlaydı. Çakıl katmanının dokusu ve kenar gürültüsü artık yalnız boyandığı yerde okunuyor, RiverValley'deki fark 0,45 / 0,53 ms'ye indi. River37687 bu azaltmadan sonra yeniden ölçülmedi, 8.5'in toplam ölçümünde bakılacak. Hedef kareyle karşılaştırma düzeneği [riverTarget.mjs](../../tests/smoke/yuzey/riverTarget.mjs). Görsel kabul kullanıcıda.

**22 Aralık 2026 · 8.4c sonucu.** Örtü dosyası gölde olduğu gibi bir nehir ekosistemi profili adlandırır (`riverEcosystem.profile`: Forest → Forest Creek, Alpine → Mountain River, diğerleri → Temperate River). `riverBeds: 2` yazan yeni dünyada her nehir bu profili ve kendi tohumunu alır, brief'te `cover.riverEcosystem: "none"` kapatır. World Builder penceresinde River Ecosystem seçimi var. Profil katmanına `onPaint` alanı geldi: katman yalnız adı verilen boyanın üstünde büyür. Üç profil bununla çakıl bankına kaya kümeleri ve seyrek ot koyar, kıyı bitkilerini, eski taşları ve döküntüyü çakıldan uzak tutar. Ekosistemli nehirde World Builder'ın tek tek serptiği nehir kayaları yazılmaz.

Gevşek çakıllardan parlak koyu çakmaktaşı çıkarıldı. Granit ve kireçtaşı nehirlerinde yalnız diorit kalır, çünkü çakıl boyasının tonuna o uyuyor. Kumtaşı ve bazalt ailelerinin yeni karışımı ekranda denenmedi.

River37687'nin sürümsüz ve `riverBeds: 1` brief'leri yine aynı baytları verdi. Ekosistemin gerçek WebGPU maliyeti, High, 1080p, DPR 1, GPU p95 (ms), sınır +1,0:

| Dünya · profil | Yürüyüş, kapalı / açık | Havadan, kapalı / açık | Fark |
|---|---:|---:|---:|
| RiverValley · Temperate River | 11,66 / 12,29 | 11,94 / 12,70 | +0,63 / +0,76 |
| PriWild · Forest Creek | 16,57 / 16,72 | 16,72 / 16,89 | +0,15 / +0,17 |
| River37687 · Temperate River | 11,66 / 12,60 | 12,22 / 13,13 | +0,94 / +0,91 |
| River37687 · Forest Creek, ağaç aralığı 10 m | 11,59 / 12,80 | 12,10 / 13,11 | +1,21 / +1,01 |
| River37687 · Forest Creek, ağaç aralığı 13,5 m | 11,52 / 12,19 | 12,10 / 12,74 | +0,67 / +0,64 |

Forest Creek'in aşımında gölge, kökler ve üst sıradaki ağaçlar ölçülebilir pay almadı, maliyet su kenarındaki kızılağaçlardaydı. Aralarını açmak bu profili kullanan eski level'larda da kıyı ağaçlarını seyreltir. Temperate River'ın payı River37687'de az. Son çakıl ve kaya değişikliğinden sonra yalnız River37687 · Temperate River satırı ölçüldü, öbürleri önceki çakıl karışımıyladır. Görsel kabul kullanıcıda.

**22 Aralık 2026 · 8.4d sonucu.** Kullanıcı 8.5'ten önce kıyı bitkisi ve çakıl farkının kapatılmasını istedi. Kıyı çıplaktı, çünkü eski bitki bantları sudan yaklaşık 4 m sonra bitiyor, yeni banklar ise çimi 5–15 m geriye itiyor. Profil katmanına `onPaintWeight` alanı geldi. 0 değerinde katman, paletinde o boya olan arazide her zeminde büyür. `avoidPaint` ile birlikte bu, çakılın yanındaki çim demektir. Paletinde `rivergravel` olmayan eski yataklarda yeni katmanlar hiç yerleşmez. Üç profil bununla alçak çalı öbekleri ve ot alır, çakıl bankına da iri çakıl kümeleri gelir (`ecosystems/stones/RiverCobble_*`). Çakıl dokusu daha iri ve kontrastlı, bankta kum yamaları daha geniş.

Temperate River'ın kıyı ağaçları 14 m yerine 21 m aralıkla durur. Bu, profili kullanan eski level'larda da kıyı ağaçlarını seyreltir. `riverBeds: 2` ile üretilmiş bir dünya yeniden üretilirse kum yamaları değişir, River37687'nin sürümsüz ve `riverBeds: 1` brief'leri aynı baytları verdi.

Son profillerle ekosistemin gerçek WebGPU maliyeti, High, 1080p, DPR 1, GPU p95 (ms), sınır +1,0. 8.4c tablosunun yerine geçer:

| Dünya · profil | Yürüyüş farkı | Havadan farkı |
|---|---:|---:|
| RiverValley · Temperate River | +0,15 | +0,43 |
| River37687 · Temperate River | +0,77 | +0,98 |
| River37687 · Forest Creek | +0,67 | +0,84 |
| River37687 · Mountain River, ilk yoğunluk | +1,29 | +1,56 |
| River37687 · Mountain River, seyreltilmiş | +0,36 | +0,56 |
| PriWild · Forest Creek | +0,42 | +0,36 |

Mountain River'da çalı 0,6, ot 0,4–0,6, iri çakıl 0,2–0,35 ms tutuyordu, üçü de seyreltildi. Temperate River'ın River37687'deki havadan payı sınırın hemen altında.

Hedefe kalan üç büyük fark: çimin havadan düz ve koyu okunması, bank kenarlarının düzgünlüğü ile suyun koyuluğu ve beyaz su eksikliği, hedefteki çam yerine kıyıdaki yuvarlak yapraklı ağaçlar ve çakılın mavimsi tonu. Görsel kabul kullanıcıda.

**22 Aralık 2026 · 8.4e ve 8.4f sonucu.** Kullanıcı çimin ve bank kenarının farkını, ardından suyun durgunluğunu kapattırdı.

*Çim ve bank kenarı (`7c08213d`).* Örtü katmanına `turf` alanı geldi (`dry`, `contrast`). Çim boyası gölgelendiricide kuru ve gür yamalar, kümeler ve tek tek açık yapraklar alır. Desen dünya tohumundan gelir, uzaklaştıkça ortalamasına söner. Editörde Landscape > Paint'te Dry Patches ve Clump Contrast ile ayarlanır. Çıplak toprak çime karışıp onu zeytine boyamak yerine yama yama açılır (toprak katmanının `transition`'ı). Çakılın yanında çimin kesildiği çizginin altı koyu durur. 2 m'lik nehir boyası artık nokta yerine hücre ortalamasıdır, kıyıdaki düzenli toprak dişleri kalktı. Alan yalnız `riverBeds: 2` dünyalarına yazılır, bu dünyalar yeniden üretilirse zemini değişir.

*Nehir köpüğü ve hareketi (`75c2b17b`, ilk sürüm Codex).* Kıyıda kırık köpük çizgisi, taş, kütük ve köprü ayağının önünde yaka ve arkasında açılan iz, dış kıvrımda, daralmada, sığ geçişte ve adacık burnunda çarpma köpüğü, akıntıyla taşınan şeritler, sığda dalgacık ve derinde kabarma. `forge.river` dört ayar aldı: Bank Foam, Obstacle Foam, Drift Foam, Current Motion (0–2, varsayılan 1). Dördü de 0 iken 8.3'teki görünüm çizilir. Alanı olmayan kayıtlı nehirler de varsayılanı alır, yani onlarda da köpük görünür. Engel izi haritası kare başına en çok 1,5 ms'lik parçalarla kurulur ve kameradan 48–66 m arasında söner.

Gerçek WebGPU maliyeti, River37687, High, 1080p, DPR 1, GPU p95 farkı (ms). Koşular arası oynama yaklaşık ±0,2:

| İş | Yürüyüş | Havadan |
|---|---:|---:|
| Çim deseni ve toprak sınırı | +0,43 | +0,46 |
| Köpük ve su hareketi | +0,28 | +0,41 |

Çim deseni ilk halinde +0,6–0,9, köpük +0,75 / +1,03 ms tutuyordu. İkisinde de hesaplanan gürültünün yerini küçük bir dokudan okuma aldı.

River37687'nin sürümsüz ve `riverBeds: 1` brief'lerinde arazi, yerleşim ve bütün dosyalar aynı baytları verdi. Tek fark, nehir bileşenine varsayılan değeriyle yazılan dört yeni ayar.

Hedefe kalan üç büyük fark: kıyıdaki yuvarlak yapraklı ağaçlar ve çalılar (hedefte çam ve seyrek ot), bankların ve kıyı kesiğinin alçak ve düzgün kalması, suyun koyu petrol rengi ve çakılın mavimsi tonu. Kapsam dışında kalanlar: kanyon duvarları, masa tepeler, sırttaki çam ormanı, ışık ve pus. 8.5 için ayrıca: şelalenin iki yanındaki dik yamaçta kum boyası dikey şerit olarak iniyor. Görsel kabul kullanıcıda.

**22 Aralık 2026 · 8.5 sonucu.** Kullanıcı 8.4'ün görselini şimdilik kabul etti ve şelalenin yanındaki kum şeritlerini 8.5'e bıraktı.

*Şelale (`17fc1c14`).* Yeni yataklarda düşünün yüzü ve iki yanındaki dik duvar artık çıplak kaya. Kum ve çakıl boyası dik yüzeye taşınmıyor. Sürümsüz ve `riverBeds: 1` brief'leri aynı baytları veriyor.

*Kontroller (`035a508c`, `tests/smoke/yuzey/riverReview.mjs`).*

- **Hareketli kamera:** kameranın hareketi suyun parlaklık oynamasına köpüklü ve köpüksüz yakın payı ekliyor (yürüyüşte 4–15 m'de +0,22 ve +0,21, uçuşta 35–80 m'de +0,13 ve +0,11, 15–35 m'de +0,30 ve +0,23). Köpük dünyada sabit duruyor.
- **Gece:** köpük kendi ışığını yaymıyor. Çakıla göre parlaklık oranı gündüz 3,2, 22:00'de 8,7. Fark ton eğrisinin karanlık ucundan geliyor, köpüğe dokunulmadı.
- **Köprü altı:** iki köprüde gündüz ve gece hata görülmedi, köpük ayaklarda ve sığ geçişte toplanıyor.
- **Yürüyüş:** 37687 Forest Creek ve 11 Mountain River'da 13/13 durağa varıldı. Çarpışma ölçümünde delik ve görünmez duvar yok.

*Toplam maliyet.* Gerçek WebGPU, High, 1080p, GPU p95 (ms), yürüyüş / havadan. "Önce" 8.4 öncesi yatak ve köpüksüz su, ekosistemsiz:

| Dünya | Önce | Yeni yatak, çim ve köpük | Ekosistemle |
|---|---:|---:|---:|
| RiverValley | 11,63 / 12,05 | 12,60 / 13,01 | 13,59 / 14,25 |
| River37687 | 11,46 / 12,00 | 12,29 / 12,91 | 13,09 / 13,90 |
| PriWild | 16,04 / 16,04 | 17,58 / 17,66 | 17,81 / 18,10 |

*Ekosistemin payı.* Sınır +1,0 ms. Bir koşunun ilk varyantı yaklaşık 0,2 ms düşük çıkıyor, bu yüzden ısınma varyantı atıldı ve sıra dönüşümlü kuruldu:

| Dünya ve profil | Yürüyüş | Havadan |
|---|---:|---:|
| RiverValley, Temperate River | +0,92 | **+1,07** |
| River37687, Temperate River | +0,76 ile +0,87 | **+0,93 ile +1,08** |
| River37687, Mountain River | +0,88 | +0,98 |
| River37687, Forest Creek | +0,84 ile +0,92 | **+1,05 ile +1,08** |
| PriWild, Forest Creek | +0,23 | +0,44 |

Yürüyüşte bütün profiller sınırın altında. Havadan Forest Creek ve Temperate River sınırın yaklaşık 0,05–0,08 ms üstünde ya da çevresinde, koşuların standart hatası 0,06–0,10 ms. 37687'de Forest Creek üç tekrarlı üç koşunun üçünde de sınırı geçti. Fark 8.4d'den sonra büyüdü, çünkü ekosistem taşlarının köpük izi (0,23 / 0,27 ms) bu paya giriyor. Forest Creek'in kendi örtüsündeki PriWild sınırın çok altında. Görünmeyen iş için üç azaltma denendi:

- Gölge kaskadında bütün örnekleri küçük kalan batch'ler çizilmiyor (`73cf2a72`). Karede 3–4 çizim azalıyor, GPU'da ölçülebilir bir fark yok.
- Köpük izi haritası, dünyanın herhangi bir yerinde bitki hücresi yüklendiğinde baştan kuruluyordu. Artık yalnız haritaya düşen engeller değişince ve en sık 0,75 sn'de bir kuruluyor (`29aab489`). GPU farkı değişmedi, kare aralığındaki kazanç da koşular arası oynamadan ayrılamadı.
- Çalıları daha yakında söndürmek kazanç vermedi ve geri alındı.

Kalan pay görünen işte: havadan köpük izi 0,27, çalılar 0,27, ağaçlar 0,12, ot 0,12, küçük taşlar 0,09 ms.

*Kare aralığı (açık).* Ekosistemsiz eski dünyadan son hale p95, yürüyüş / havadan: RiverValley 34,9 / 41,7 → 41,7 / 48 ms, River37687 18,5 / 47,5 → 43,1 / 66,8 ms, PriWild yürüyüşte 40,9 → 47,6 ms. Sıçramalar GPU'da değil, gönderimde. Hücre yüklenmesi ana aday, ama kare kare atfedilmedi. Yüzey.7'nin takılma işine eklendi.

Hedefe kalan üç büyük fark değişmedi: yuvarlak yapraklı kıyı ağaçları ve çalılar, alçak ve düzgün banklar, koyu petrol rengi su ve mavimsi çakıl. Tam `gate` çalıştırılmadı, push öncesine kaldı.

**Kabul.** Kanal boyunca genişlik ve derinlik doğal geçişlerle değişir. Sığlık, derin cep ve kıvrımın iki kıyısı gerçek geometride okunur. Su kotu akış yönünde yükselmez. Amaçlanan düşüler dışında yeni basamak, kuru kesinti veya havada su yoktur. Köprü açıklığında yol dolgusu ve yol boyası yatağa girmez. Tile dikişleri, kayıt, yeniden üretim ve çizim–fizik uyumu ölçülür. Eski kayıtlar mevcut verileriyle açılır.

##### Yüzey.9 · Göl kıyıları ve sığlıklar

- [ ] PriWild gölü ile Landscape'te oluşturulan bir gölü karşılaştır. [Göl yatağı](../../src/engine/water/terrainLakeBed.ts) ve World Builder'ın aynı kıyı mesafesi, su kotu, sığlık eğimi ve derinlik anlamlarını kullanmasını sağla. İnce aralığı kıyı bandında tut.
- [ ] Detaylı taban, suyun kesildiği sınır ve çarpışmayı aynı profilden örnekle. Nehir girişindeki eşiği koru. Çamur, çakıl ve kuru zemini bağla. [Göl ekosistemi fırçasının](../../src/engine/water/ecosystem/lakeBrushMask.ts) 2 m yerleşim hücrelerini koru. Kıyı değiştiğinde etkilenen bitkileri güncelle, elle dışlanan alanları koru.
- [ ] Bir dar koyu ve geniş sığlığı yürüyerek geç. Kıyı düzenleme, geri alma ve uzaklaşıp dönme sonrasında su sınırı, taban, bitki kökleri ve fizik örneklerini karşılaştır.

**Kabul.** Sabit su kotunda kamerayla kıyı çizgisi oynamaz. Yeni kuru boşluk, yüzen bitki veya kesilen nehir bağlantısı yoktur. Elle silinen ve dışlanan bitkiler kendiliğinden geri gelmez.

##### Yüzey.10 · Deniz kıyıları ve sahiller

- [ ] [Coast 1203](../research/worldbuilder-naturalness/COAST_1203.md) ile bir Island sahnesinde açık plaj, dar koy, kayalık burun ve nehir ağzını sabitle. Denize bağlı su sınırını iç göllerden ayır. Mevcut ada silüetini ve ana kıyı eğimini koru.
- [ ] [Kumlu kıyı kesitini](../../src/engine/worldbuilder/naturalCoast.ts) sığ taban, dalga erişim bandı ve kuru sahil olarak örnekle. Küçük kum sırtlarını ve taş ceplerini yerel yükseklikle, tane ve ıslaklığı 4c materyalleriyle üret. `seabed` rolü olmayan örtüde mevcut taban katmanını koru.
- [ ] [Kıyı mesafesi ve dalga erişimini](../../src/engine/water/oceanShore.ts) ayrıntılı zeminle karşılaştır. Statik sahili her dalgada yeniden üretmeden köpük, ıslaklık ve taban temasını bir dalga çevriminde izle. İlk karşılaştırmada su ayarlarını sabit tut.

**Kabul.** Yakın ve uzak geçişte yeni duvar, paralel kum şeridi veya kopuk köpük oluşmaz. Su çizgisi ve yürünebilir kıyı aynı kesiti izler. Nehir ağzı açık kalır.

<a id="yuzey-11"></a>

##### Yüzey.11 · Tarla sınırları ve teraslar

- [ ] PriVillage çevresinde düz tarla ile [yamaç terasını](../../src/engine/worldbuilder/build/hillsideFields.ts) seç. Parsel çokgeni, ortak kenar, sürüm yönü ve teras kotunu ayrı oku. Komşu iki parselin aynı sete iki kez yükseklik eklemesini önle.
- [ ] Düz tarlada önce yalnız boya kullan. Gerçek kot farkı gereken set, teras ve drenaj oluğunda geometriyi aç. 4b toprak ve ürün geçişini sürüm yönüne uyarla. Bitki sıraları, tarla yolu ve suya bırakılan boşluğu aynı sınırdan türet.
- [ ] Çapraz parsel sınırını tepeden, teras basamağını yandan ve tarla girişini araçla değerlendir. Sınır çizgisi hatasını, teras yüksekliğini ve parsel dışına taşan ekim sayısını kaydet.

**Kabul.** Düz parselde boya ayrıntısı ek üçgen üretmez. Ortak kenarda çift set veya çıplak yarık yoktur. Ekim yol ve su koridorlarını işgal etmez, giriş geçilebilir kalır.

<a id="yuzey-12"></a>

##### Yüzey.12 · Bina çevreleri, avlular ve girişler

**Komşu iş.** Binaların, çitin ve donatının biçimi [prosedürel bina planında](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) (PB0a–PB6); modelli rolde temel ölçüsü modelin ayak izinden gelir.

**Durum · 1 Ocak 2027.** Yerleşim planının [PSL.9 ve PSL.12](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) adımları kapı kotunu ve komşu temelleri çözdü, kodla doğrulandı. Bina zemini ve bahçe yolunun ince boyası [PSL.14a](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md)'da yapıldı (`RoadGround.areas`), bostan ve avlu aynı kaynağı kullanacak. İnce geometri açık.

- [x] Kapı eşiği ile yolu tek kesitte çöz. Kapının kotu önündeki bitmiş kaldırımdan okunur ([doorLevel.ts](../../src/engine/worldbuilder/doorLevel.ts)), dükkân önü döşenir ([forecourt.ts](../../src/engine/worldbuilder/forecourt.ts)).
- [x] Komşu temelleri birlikte değerlendir. Yan yana evler kotlarını birbirine yaklaştırır ([banks.ts](../../src/engine/worldbuilder/banks.ts)), aralarındaki şev tek rampadır ([padBanks.ts](../../src/engine/terrain/padBanks.ts)).
- [x] Girişte bordürü düşür, kaldırımı eğimle indir ([roadJunctions.ts](../../src/engine/terrain/roadJunctions.ts), `openKerbs`).
- [ ] Bina zemini, avlu, bostan ve toprak yol sınırını çokgeninden ince boya yap. Toprağı yapı, döşeme ve bitki sınırına göre karıştır (PSL.14a; [7b.4](#yuzey-7b)'ün bina zemini kısmı da burada).
- [ ] İnce geometriyi temelin dış geçişine, avluya ve girişe sınırla. [Bina tabanının](../../src/engine/terrain/terrainPads.ts) çokgenini ve kotunu koru. Asgari geçiş genişliğinin eğimli ve çapraz kenarlardaki etkisini ölç.
- [ ] Kapı önündeki drenajı ele al. PSL adımlarında yok.
- [ ] Bir tabanı taşıyıp yeniden uyguladığında eski izin ve diğer yapıların durumunu karşılaştır.

**Kot hatası ölçümü** (PriVillage yerine `L06`'nın brief'i: 87 konut, 59 bahçe kapısı, kayıtlı 2 m zemin, 25 cm arayla):

| Yer | Ortanca | %5–%95 arası | En uç |
|---|---:|---:|---:|
| Ev duvarının dibi, tabana göre | 0 cm | −1 … +1 cm | −60 / +48 cm |
| Duvardan 1,5 m dışarısı, tabana göre | 0 cm | −16 … +15 cm | −123 / +143 cm |
| Kapı önü, tabana göre | 0 cm | −9 … +8 cm | −33 / +12 cm |
| Bahçe kapısında zemin, çitin dibine göre | 0 cm | −6 … +4 cm | −27 / +8 cm |

Bahçe kapısından eve giden 59 hattın 13'ünde bir metrelik parça %25'ten dik (en çok %45), zemin düz çizgiden en çok 69 cm ayrılıyor.

**Kabul.** Temel açıkta kalmaz, zemin iç mekâna taşmaz. Yol ve avlu birleşiminde ilave basamak oluşmaz. Yaya girişi ve araç için tasarlanan geçişler kullanılabilir kalır.

##### Yüzey.13 · Landscape'te hassas Paint ve Sculpt

- [ ] [Landscape araçlarında](../../src/engine/terrain/terrainEditing.ts) otomatik seçim, spline, çokgen ve serbest fırçayla bölge tanımlamayı dene. Geometri ve boyayı bağımsız aç. Uygulamadan önce gerçek örnekleme aralığını, etkilenen tile'ları ve tahmini maliyeti göster.

| Denenecek ayar | Aday değerler |
|---|---|
| Geometri aralığı | Temel, 1 m, 50 cm, 25 cm |
| Boya aralığı | Temel, 50 cm, 25 cm, 12,5 cm |
| Ayrıntı mesafesi | 25, 50, 100 m |
| Dış geçiş genişliği | 2–20 m |

- [ ] Boya, silgi ve ağırlık yumuşatmayı yüksek çözünürlükte uygula. [Şekillendirmede](../../src/engine/terrain/terrainSculpt.ts) yükseltme, alçaltma, düzleme ve yumuşatmayı dene. Fırça imleci, önizleme, son yükseklik ve çarpışmayı eşleştir. Desteklenmeyen araç veya aralıkta mevcut davranışı açıkça göster.
- [ ] Yüzey.1'de seçilen biçimi [kayıt akışına](../../src/engine/terrain/worldTerrainSave.ts) bağla. Bir darbeyi kestiği tüm tile'larla tek geri alma işlemine dahil et. Bölgeyi gizleme, ayrıntıyı silme ve üretilmiş zemine dönme işlemlerini ayır. Değiştirilen dosya revizyonunu denetle.
- [ ] World Builder olmayan dünyada yeni bir bölge boya. Üretilmiş dünyada yol, kıyı ve avluya elle müdahale et. Undo/Redo, kaydet–aç, Play, tile boşaltma ve yeniden üretim sonrası örnekleri karşılaştır. Aynı ayarların proje verisinden tekrar okunabildiğini doğrula.

**Kabul.** Boya ve kot birbirinden bağımsız düzenlenir. Tile sınırında dikiş ve çift darbe yoktur. Geri alma önceki örnekleri geri getirir. Kaydetme sırasında yapılan ikinci düzenleme kaybolmaz. Yeniden üretimde çakışma varsa kullanıcı değişikliği korunur ve konumu gösterilir.

##### Yüzey.14 · Birleşik maliyet ve nihai kabul

- [ ] Köprü–dere–göl, tarla–yol–avlu ve elle düzenlenmiş sahil kesitlerini aynı test dünyasında birleştir. Her kaynağı tek başına, sonra tümünü açık çalıştır. Farklı yükleme sırası, hızlı kamera geçişi ve bölge silme sonrasında kalan yükseklik, boya ve sayfaları denetle.
- [ ] Yüzey.7 rotalarını aynı cihaz ve ayarlarda tekrarla. En yoğun kesitte her kaynak ve toplam için üçgen, CPU/GPU süresi, kare p95/p99, sayfa yenileme, bellek, kayıt boyutu ve üretim süresini karşılaştır. Yol dışı kontrol noktasını ve 4 km Valley'nin önceki CPU aşımını ayrı raporla.
- [ ] Profil başına sınırları ölçüme göre belirle. Bütçe dolduğunda görsel ayrıntının hangi mesafede azalacağını dene. Kalite geçişi fizik, su kotu ve kaydedilmiş düzenlemeleri değiştirmesin. Gerçek WebGPU ve WebGL2 sonuçlarını ayır.
- [ ] Her alan için önce/sonra görüntüleri, kesit hatası, temas, düzenleme ve maliyet sonuçlarını tek tabloda topla. Başarısız sahneyi ve eksik kabulü açık bırak. Eski dünyanın özelliği kapalı ve açık halini, yeni üretimi ve geri dönüşü belgele.

**Kapanış.** Yüzey.7 bütçesi ([açık işleriyle](#yuzey-7-acik)) ve alanlara özgü kabul ölçütleri birlikte değerlendirilir. Görsel ve sürüş kabulü sonrasında varsayılanları ve geçiş kararını kaydet. Uygulanan kararları mimari rapora, ilerlemeyi §11'e işle.

<a id="faz9"></a>
### Faz 9 — İleri aydınlatma (her teknik ayrı karar)

**Durum · 24 Aralık 2026.** Plan hazır, uygulama [9.0](#faz9-0) ile başlayacak. Henüz Faz 9 ölçümü veya teknik seçimi yok. Bağımlılık olan [Faz 5](../archive/PHASE_5.md) kapandı. [Faz 1 S5](../archive/PHASE_1.md) kapsamında ertelenen iki deney burada 9.1 ve 9.3'e aittir. Yüzey.7'nin son bütçe ölçümü [v3.66'da](#yuzey-7-taban), kalanlar [açık performans işlerinde](#yuzey-7-acik). Aynı rotadaki değişiklikler için yeni taban al, o çalışmanın sonuçlarını Faz 9 kazancı olarak sayma.

**Hedef.** Gece çok sayıda yerel ışığı taşıyabilmek, gölgede ve iç mekânda çevreden yansıyan ışığı inandırıcı kılmak, oyuncu hareket ederken ve dünya değişirken bu görünümü korumak. Başarı ölçütü sahneye ve profile göre doğrulanmış görsel kazanç ve maliyettir. Bir adayın elenmesi de gerekçesi ve kullanıcı kararı kaydedildiğinde geçerli sonuçtur.

| Sıra | Yanıtlanacak soru | Çıktı |
|---|---|---|
| [9.0](#faz9-0) | Bugünkü görüntü ve maliyet nedir? | Tekrarlanabilir sahneler, karşılaştırma seti ve bütçe önerisi |
| [9.1](#faz9-1) | Gece hangi ışık sayısından sonra kümelendirme kazandırıyor? | ClusteredLighting geçiş eşiği ve kapasite sınırı |
| [9.2](#faz9-2) | Mevcut SSGI hangi ayarda kullanılmalı? | GTAO karşılaştırması ve profil adayı |
| [9.3](#faz9-3) | Önceden hesaplanmış ışık açık dünyada taşınabilir mi? | LightProbeGrid hücre ve zaman geçişi deneyi |
| [9.4](#faz9-4) | Hareketli ışıklarda yerel VXGI ek maliyetine değer mi? | Hacim, güncelleme ve bellek sınırları |
| [9.5](#faz9-5) | Statik yapılarda ışığı dokuya kaydetmek kazandırıyor mu? | LightMapper üretim ve yenileme deneyi |
| [9.6](#faz9-6) | Hangi teknikler birlikte, nerede ve hangi profilde çalışacak? | Kullanıcı kararıyla üretim kapsamı |
| [9.7](#faz9-7) | Seçilen özellikler nasıl düzenlenecek ve dağıtılacak? | Motor, editör, kayıt, akış ve paketleme |
| [9.8](#faz9-8) | Birleşik çözüm gerçek oyunda kabul edilebilir mi? | Performans, görsel kabul ve kapanış |
| [9.9](#faz9-9) | Geometri darboğazı için yeniden inceleme gerekiyor mu? | Koşullu meshlet kararı |

9.0 ortak başlangıçtır. 9.1 doğrudan ışıkları, 9.2–9.5 dolaylı aydınlatmayı (GI) inceler. 9.4 için 9.3'ün kabulü gerekmez. 9.5 için kullanılabilir bir ışık kaynağı gerekir. 9.6'da yalnız kanıtı olan adaylar birleşir. 9.9'un koşulu 9.8'de değerlendirilir.

#### Çalışma sınırları ve karar yöntemi

- Her aday için önce küçük, kapatılabilir bir deneme yap. Hipotezi, değişen tek etkeni, karşılaştırma yolunu ve durma ölçütünü koşudan önce yaz. İlk uygulanabilirlik kontrolü geçmeden geniş sahne taramasına girme. Deneme sırasında mevcut level, profil, SDK ve kayıt biçimleri korunur.
- [Mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md) §4.9 geçerli. Tek render hattı, ters derinlik ve sabit three r187 korunur. Eklentileri izin verilen render katmanında sarmala. Şema ve CPU kararları three'den bağımsız kalsın. Yeni bağımlılık, three yükseltmesi, yeni kalıcı veri biçimi veya SDK genişlemesi bu planla onaylanmış sayılmaz.
- Her teknik için sonuç kaydı tut. Durumlar **denenmedi / ölçüldü / kabul / ret / erteleme**. Ölçümden sonra kullanıcı kararını, geçerli profilleri, seçilen değerleri, gerekçeyi ve geri dönüşü ekle. Ertelemede yeniden açma koşulunu belirt. Başarısız ölçümü açık bırak. 9.2 ve 9.4 ayrı kararlardır.
- Varsayılan kapalı bir deneyin kapatılması eski görüntüyü ve kaynak kullanımını geri getirmeli. Kullanıcı görsel kabulünden önce referans görüntüler değişmez. WebGL2 kontrolü ayrı raporlanır. WebGPU desteklenmediğinde ürünün mevcut açılış politikası korunur.
- Bu faz yeni bir hava sistemi, su yansıması, genel gölge motoru veya geometri hattı tasarlamaz. Bu sistemlerle etkileşimde bulunan sorunlar ilgili deneye ve sahibine kaydedilir.

<a id="faz9-0"></a>
#### 9.0 · Mevcut görüntü, ölçüm düzeni ve bütçe

**İlk iş paketi.** Aydınlatma algoritmalarını ve görünüm ayarlarını değiştirmeden aynı sahneyi tekrar açıp aynı sonucu karşılaştırabilecek bir başlangıç kaydı oluştur. Aşağıdaki sırayla ilerle.

- [ ] **9.0a · Envanter.** Git HEAD ve sonucu etkileyen yerel değişiklikleri, three sürümünü, test projesi ve içerik sürümlerini kaydet. [Işık bağları](../../src/features/light/render.ts), [kalite izinleri](../../src/engine/perf/qualityProfiles.ts), [pass seçimi](../../src/render/pipeline/pipelinePlan.ts) ve [birleştirme](../../src/render/pipeline/renderPipeline.ts) üzerinden gerçek etkin ayarları çıkar. Her sahnede güneş, Sky Light, ortam ışığı, nokta ve spot sayısı, gölge, AO, SSR, AA, pozlama ve saat kaynaklarını doğrula.
- [ ] **9.0b · İlk tekrar.** Önce geçici şehir projesinde High, 1080p, DPR 1, tek kapı eşiği pozu. Aynı ayarla ikinci bağımsız açılışta kadraj, ışık listesi, görüntü ve süre dağılımını karşılaştır. Poz kimliğini üretilen şehir kaydından al. Yanlış backend, siyah çıktı, eksik içerik veya açıklanamayan fark varsa burada durup düzelt.
- [ ] **9.0c · Sahne seti.** Aşağıdaki rotaları sabitle. Mevcut ölçüm araçlarını kullan, eksik gece dizilimi, kamera veya rapor alanları için yalnız test düzeneğini tamamla. Geçici proje veya geliştirme kancaları kullan. Referans projeye, kayıtlı editör dünyasına ve örnek level'lara yazma.
- [ ] **9.0d · Taban ölçümü.** Önce High 1080p'de çekirdek seti al. SSGI karşılaştırması için aynı pozlarda Cinematic ve gerçekten etkin AO ile ölç. 1440p'yi en pahalı dış ve iç pozda kontrol et. Her tekniğin ayrıntılı taraması kendi adımında yapılır.
- [ ] **9.0e · Teslim.** Tekrar komutları, sahne ve kamera listesi, ham kayıt yolları, karşılaştırmalı görüntüler, eksik ölçümler ve profil başına kalan süre ile bellek payını tabloya yaz. 9.1 için ilk ışık dizilimini ve sınır önerisini sun. 9.0'ın sonunda yeni bir ışık tekniği açılmaz.

| Referans | Sabit poz ve hareket | Ne ölçülecek? |
|---|---|---|
| Şehir · [şehir ölçümü](../../tests/smoke/city.measure.ts) | Gündüz sokak, eşik, oda, pencereden dışarı ve aynı yürüyüşün dönüşü. Gece aynı kadrajda sabit lamba dizilimi | Duvar sızıntısı, köşe kararması, ışık örtüşmesi, sokak–oda geçişi |
| Derekavak P2 · [orman](../../tests/smoke/forest.measure.ts) | Ağaç altı, açık alan, hızlı dönüş ve hücre dışına çıkıp geri gelme | Yaprak geçirgenliği, gölge rengi, uzak temsil ve yükleme sıçraması |
| L03 · [gökyüzü yakalama](../../tests/smoke/skyCapture.measure.ts) | Sabit gündüz/gece, 10→22 ve 22→10 geçişleri, ardından yarıda yön değiştirme | Sky Light yakalama maliyeti, pozlama, eski ışık verisinin kalması |
| [Offroad](../../samples/offroad) · offroad-test | Gece Doruk K-180 sabit ve virajda, farlar kapalı/açık, kuru ve ıslak yol | Hareketli spot konisi, yansıma, gölge ve ışık açma takılması |
| Küçük kontrollü oda · geçici test içeriği | Renkli duvar, nötr yüzey, pencere, ince bölme, kapalı komşu oda ve hareketli nesne. Işık kaynağını kadraj dışına çıkar | Renk aktarımı, sızıntı, çift aydınlatma ve ekran kenarı kaybı |

**9.0b için ilk koşu.** [Şehir sahnesinde](../../tools/scenes/cityScene.ts) eşik pozunun kimliği `threshold`. Referans proje erişilebilir ve smoke portu boşken, özel `FORGE_CITY_*` ayarı olmayan yeni bir PowerShell oturumunda aşağıdaki komutlar tek poz ölçer. Port 5283 doluysa `FORGE_SMOKE_PORT` ile boş port seç. İlk kaydı kontrol ettikten sonra bağımsız tekrar için aynı komutu kullan.

```powershell
$env:FORGE_CITY_PROFILES = 'high'
$env:FORGE_CITY_POSES = 'threshold'
npm.cmd run measure:city
```

**Araçların sınırları.** Standart `measure:city` High/Ultra ve `buildingStreaming=off` kullanır. Poz filtresi yürüyüşü atlar. `render-refs/runs/*-city.json` süre ve çizim kaydıdır. Görüntü ve etkin ışık listesini ayrıca al. Akış için [mevcut ayrı ölçümü](../../tests/smoke/buildingStreaming.measure.ts) incele. Cinematic ölçümünü ayrıca hazırla. `measure:sky-capture` içindeki bağımsız yakalama ölçümünü koru. Kare zaman damgası yakalamayı kapsamıyorsa eksik süreyi sıfır sayma. `measure:forest` için üretilen bitki düzenini ve tohumu aynı tut. Bu komutlar tek başına Faz 9 kabulü sağlamaz.

##### Ölçüm sözleşmesi · 9.0–9.8

1. **Kimlik.** §2.10 alanlarını kaydet. Commit, yerel fark, three, tarayıcı, GPU/sürücü, gerçek backend kanıtı, sahne ve tohum, kamera konumu/hedefi/FOV, çözünürlük, DPR, profil, etkin pass'ler, ışıklar ve hava durumu. Başlıklı Chrome'da gerçek WebGPU'yu doğrula. Uyarlamalı kaliteyi karşılaştırmada sabitle, geçişini 9.8'de ayrıca dene.
2. **Eşlenik koşu.** A mevcut yol, B tek değişiklik. Aynı simülasyon zamanı, pozlama, kamera ve içerikle çalış. Sabit pozda başlangıç önerisi 60 ısınma + 300 ölçüm karesi. Kaynaklar hâlâ yükleniyorsa kararlı duruma kadar bekle ve bu süreyi ayrı yaz. 9.0'daki A/A tekrarından doğal oynaklığı bul. Fark bu aralıktaysa kazanç ilan etme. Sınırda veya kararsız sonuçta sıra etkisini B/A ile kontrol et.
3. **Zaman.** Tanılama için 60 Hz adımlı koşu ve gerçek zamanlı rota ayrı raporlanır. Ortalama, medyan, p95, p99, en uzun kare, CPU hazırlık/gönderim, GPU toplamı ve ölçülebilen pass süreleri, draw/dispatch, üçgen ve yeni pipeline sayısı. rAF damgası ile işleyicinin gerçek başlangıç aralığını ayır. GPU beklemesini CPU işi olarak toplama.
4. **Kaynaklar.** Soğuk/sıcak açılış, ilk etkinleştirme, shader derleme, hesaplama (bake), tekrar hesaplama, yükleme, disk boyutu ve tepe/kalıcı bellek. Ölçülen değer ile doku boyutundan hesaplanan tahmini ayır. Eksik veri için “ölçülmedi” yaz. Görüntü alma ve GPU geri okuma işlemlerini zamanlanan döngüden çıkar.
5. **Görüntü.** Aynı kadrajda A/B ve fark görüntüsü, hareket için aynı zaman noktalarında kare dizisi al. Oda, eşik, ağaç altı ve açık alanda sabit örnek bölgelerinin parlaklık/renk değişimini izle. Doğrudan ışık eşdeğerliğinde farkı, GI deneyinde beklenen renk aktarımını ve karanlıkta kalması gereken bölgeleri ayrı değerlendir. Pozlamayla hatayı örtme.
6. **Kayıt.** Her koşunun yerel kimliğiyle ham veriyi `render-refs/runs/`, aday görüntüleri `render-refs/candidates/` altında ilişkilendir. Karar tablosuna sahne, A/B ayarı, mutlak değerler, fark, görsel bulgu, kayıt yolu ve yeniden üretim komutunu ekle. Farklı sürüm veya cihazları aynı A/B çiftinde kullanma.

| Profil | Tarihsel referans | Faz 9'da kullanım |
|---|---|---|
| Balanced 1080p | [Faz 1 G2](../archive/PHASE_1.md) ortalama ≤ 14 ms, p95 ≤ 16,6 ms | High ve Ultra sonuçlarını ayrı göster. Yeni rota için bütçeyi 9.0'da öner |
| Balanced 1440p | G3 ortalama ≤ 16,6 ms, p95 ≤ 20 ms | En ağır pozları doğrula, profil kararı öncesi hedef rotayı ölç |
| Cinematic | G4 yalnız rapor | Görsel kazanç, kare süresi ve bellek birlikte sunulur |
| Medium, Low ve açıkça seçilen WebGL2 | Mevcut izinler | Kapalı özelliğin ek kaynak ve derleme yükünü, geri dönüşü denetle |

**9.0 kabulü.** Her çekirdek sahnenin tekrar tarifi, geçerli tabanı ve kullanılabilir görüntüsü bulunur. Önerilen bütçeden taban değeri çıkarılarak ortalama ve p95 payları ayrı gösterilir. Pay negatifse açığı yaz. Tarihsel hedefler yeni kabul kararı yerine geçmez. Bütçesi aşılmış rotada yalnız göreli iyileşmeyle varsayılan açılmaz. Eksik bir sahne hangi kararı engelliyorsa açıkça belirt.

<a id="faz9-1"></a>
#### 9.1 · ClusteredLighting ve gece ışıkları

**Hipotez.** Çok sayıda sınırlı menzilli ışıkta, ekranı ve derinliği bölgelere ayırmak piksel başına ışık hesabını azaltır. Az ışıkta küme oluşturmanın sabit maliyeti baskın olabilir.

- [ ] Aynı gece sokağında önce 0, 2, 16, 64 ışıkla mevcut yolu ve kümelendirmeyi karşılaştır. İlk ikisi boş sahne yükünü ve iki farı temsil eder. Kararlıysa 128/256'ya çık. Sınırda arayı daralt. Derleme veya cihaz sınırına ulaşan yolu kaydet ve o yönde yükü artırmayı bırak.
- [ ] Nokta, spot, karışık, dağınık ve aynı bölgede yoğun dizilimleri ayır. r187'de gölgeli, özel renk düğümlü veya yansıtılan haritalı spot gibi uygun olmayan ışıkların klasik yolda bir kez çizildiğini doğrula. Kümelenen ve klasik ışık sayılarını, en dolu kümeyi, taşmayı ve tampon boyutlarını kaydet.
- [ ] Kapasite aşımını küçük bir test sınırıyla üret. Sessiz ışık kaybı ve kamera hareketiyle yanıp sönme kabul edilmez. Kapasiteyi aşınca hangi güvenli yola dönüleceğini dene. Sınırsız menzil, yakın düzlem, ekran kenarı, yeniden boyutlandırma ve ters derinliği denetle.
- [ ] Doruk'un iki gölgesiz farını hareket ettir. Işığı aç/kapat, aktörü yükle/boşalt. Ana kamera ile su yansıması ve Sky Light yakalamasının ışık listelerini birbirine karıştırmadığını denetle.

**Karar.** Görüntü eşdeğerliği, az ışık maliyeti, kazancın başladığı aralık, en kötü örtüşme ve güvenli kapasiteyi birlikte sun. Eşik tek başına otomatik yol değişimi kararı oluşturmaz. Kararsız veya kazançsız durumda mevcut ışık sistemi korunur.

<a id="faz9-2"></a>
#### 9.2 · SSGI profil ayarı

**Başlangıç.** Cinematic'te level'ın AO'su açıksa perspektif kamerada SSGI, GTAO'nun yerini alır. Bugünkü ayar `sliceCount=2`, `stepCount=8`; ikisi, GI şiddeti, yarıçap ve kalınlık Post Process'te ayarlanabiliyor (`39446ba2`). [Faz 1](../archive/PHASE_1.md) parlaklık gözlemi yeni pozlarda yeniden sınanacak.

- [ ] Aynı profilde ve sabit SSR, AA, çözünürlük, ton eşleme ve pozlamayla AO kapalı, GTAO ve mevcut SSGI'yi ayır. High ile Cinematic'in toplam farkını SSGI maliyeti olarak yazma. MRT'ye eklenen diffuse çıktısını ve birleştirme maliyetini dahil et.
- [ ] Önce tam/yarım çözünürlük, sonra tek tek dilim, adım, yarıçap, GI şiddeti ve zamansal filtreyi değerlendir. Aynı anda yalnız bir değer değişsin. En iyi iki adayı şehir, oda ve ormanda karşılaştır.
- [ ] Hızlı dönüş, görünür hale gelen yüzey, ekran dışına çıkan renkli duvar, kamera kesmesi, hareketli nesne ve profili değiştirip geri dönme. İz bırakma, titreşim, ışık halesi, aşırı parlama ve ince ayrıntı kaybını işaretle. Ortografik görünümde GTAO geri dönüşünü ve AO kapalıyken pass'in yokluğunu koru.

**Karar.** Profil başına mevcut ayarı koru, ayarla veya kullanımını sınırla. SSGI'nin ekran dışında kaybettiği katkıyı 9.3 ve 9.4 için karşılaştırma örneği olarak sakla. Geri dönüş bugünkü Cinematic ayarıdır.

<a id="faz9-3"></a>
#### 9.3 · LightProbeGrid ve dünya hücreleri

**Hipotez.** Sabit ışık koşullarında uzamsal örneklerden alınan dolaylı ışık, kamera yönünden bağımsız bir katkıyı makul yükleme ve bellek maliyetiyle verebilir.

- [ ] **Tek hacim.** Kontrollü odada renkli yüzey, ince duvar, pencere ve hareketli alıcıyla başla. Sabit hacimde önce kaba, sonra iki kat sık örnek aralığı dene. Boyutlar, örnek sayısı, yüz çözünürlüğü, atlas biçimi/boyutu, hesaplama süresi, ilk görünür kare ve sürekli örnekleme maliyetini kaydet. Duvar içinde kalan örnekleri ve sızıntıyı göster.
- [ ] **İki komşu hücre.** Aynı sınırı iki yönde geç. Örtüşme, öncelik, kenarda karışım, eksik komşu, farklı yükleme sırası, LOD/HLOD değişimi ve uzaklaşıp geri dönmeyi sına. Yüklenen hücre sayısı ile atlas belleğini birlikte izle. Tüm dünyayı belleğe alma gerektiren çözümü açık dünya adayı olarak kabul etme.
- [ ] **Zaman ve hava.** Olay bazlı saat değişiminden sonra yeniden hesaplamayı iki hazır durumun karışımıyla karşılaştır. Gündüz/gece, alacakaranlık, bulutlanma ve yarıda kesilmiş geçişte eski işin geç tamamlanmasını dene. Tam ve parçalara bölünmüş hesaplamayı, çift atlasın tepe belleğini ve en uzun kareyi ayrı yaz. Güneş, gölge ve Sky Light durumunun işlem sonunda geri geldiğini doğrula.
- [ ] **Kalıcılık deneyi.** r187'de GPU üzerinde oluşan atlasın okuma, saklama ve yeniden yükleme maliyetini küçük örnekte kanıtla. Otomatik serileştirme varsayma. Kaynağı değişen hücre ve komşuları, bake'e giren statik geometri, ışık ve ortam sürümleri için yenileme kuralı öner. Karar verilmeden hücre şemasına alan ekleme.

**Karar.** Açık dünya, yalnız yerel hacim veya erteleme seçeneklerini görüntü, hücre başına maliyet ve geçiş davranışıyla karşılaştır. Veri yokken veya geçersizken mevcut Sky Light ve ortam ışığına dön. Güneş ya da gökyüzü katkısını ikinci kez ekleme.

<a id="faz9-4"></a>
#### 9.4 · VXGI ve değişen ışık

**Hipotez.** Geometrisi çoğunlukla sabit küçük bir bölgede hareketli ışıkların dolaylı katkısı, kamera dışı bilgiyi koruyarak güncellenebilir.

- [ ] WebGPU'da önce kontrollü oda ve tek ışıkla başla. Aynı hacimde 64³ ve bütçe izin verirse 128³ örneğini karşılaştır. Ardından oda–sokak sınırı ve hareketli far deneyi. Aynı kadrajda mevcut yol, SSGI, varsa probe sonucu ile karşılaştır.
- [ ] Geometriyi voksellere dönüştürme, yalnız ışığı güncelleme ve ekrandaki örnekleme sürelerini ayır. Çözünürlük, koni sayısı, sekme, kapsama alanı ve bellek ilişkisini kaydet. Işık kapasitesini ayrıca ölç. 9.1'in doğrudan ışık kapasitesi VXGI kapasitesi değildir.
- [ ] Hangi yüzeylerin hacme girdiğini tanılama görüntüsünde denetle. Statik mesh, instancing, BatchedMesh, GPU güdümlü bitki, terrain, saydam ve hareketli nesneleri ayrı sınıflandır. Taşınan nesne, açılan kapı, hücre değişimi ve hacim dışında kalan nesne için güncelleme ihtiyacını belirle.

**Karar.** Dışarıdaki ışığın içeri katkısı, sızıntı, ayrıntı kaybı ve yeniden kurulum takılmasını göster. Kapsam doğru temsil edilemiyorsa yerel kullanımla sınırla veya ele. Geri dönüşte hacim ve geçmiş tamponları serbest bırakılır, seçili mevcut AO/GI yolu çalışır.

<a id="faz9-5"></a>
#### 9.5 · LightMapper ve statik yapılar

**Hipotez.** Sabit yapılarda dolaylı ışığı dokuya aktarmak, seçilen kaynağı her karede örneklemekten daha düşük maliyetli olabilir.

- [ ] 9.3 veya 9.4'te doğrulanan ışınım kaynağını aynı sabit oda ve bina cephesinde kullan. Kaynak hazır değilse bağımlılığı ve erteleme koşulunu kaydet. Dinamik nesnelerin aydınlatmasını ayrı tut.
- [ ] Mevcut modellerde ve prosedürel yapılarda ikinci UV kanalını (`uv1`) denetle. Eksik veya çakışan UV, atlas kenar boşluğu, çözünürlük, dikiş, mip geçişleri ve tekrar kullanılan modelin farklı konumlardaki ışığını sınayacak iki örnek yerleştir.
- [ ] Atlas başına hesaplama süresi, disk ve GPU belleği, yükleme, ek çizim, batch bölünmesi ve LOD/HLOD değişimlerini ölç. Aynı katkıyı canlı GI kaynağından kaldırarak karşılaştır. Yapı taşındığında, silindiğinde, materyal veya saat değiştiğinde eski atlasın kullanımını önle.

**Karar.** Görsel sonucu, çalışma zamanı kazancını ve içerik üretim maliyetini birlikte değerlendir. Geçersiz atlas, eksik UV ve hareketli yapı mevcut aydınlatmayla çizilir. Otomatik UV üretimi gerekiyorsa kapsamı ve bağımlılıkları ayrıca kararlaştır.

<a id="faz9-6"></a>
#### 9.6 · Birleşik aydınlatma ve profil kararı

- [ ] Her adayın tek başına sonucunu aşağıdaki tabloya bağla. Bir arada kullanılacak en küçük kümeyi seç. Önce mevcut yol, sonra tek aday, son olarak seçilen birleşimi aynı sahnede ölç. Tekil maliyetleri toplayarak birleşik süre tahmin etme.
- [ ] Doğrudan ışık, gölge, Sky Light/PMREM, düz ortam, dolaylı yayınık ışık, AO ve yansımanın hangi aşamada uygulandığını yaz. Statik yüzey, hareketli nesne, bitki ve arazi için katkıların sahibini göster. Lightmap + probe, SSGI + VXGI ve iki AO katkısının üst üste binmesini kapat/aç karşılaştırmasıyla denetle.
- [ ] Low, Medium, High, Ultra, Cinematic ve açıkça seçilen WebGL2 için izin, varsayılan, kalite parametreleri, bellek sınırı ve geri dönüş tablosunu doldur. Level tercihini, profil iznini ve cihaz yeteneğini ayrı göster. Uyarlamalı kalite Cinematic'e kendiliğinden geçmez. Profil değişimi kayıtlı sahne değerlerini değiştirmez.
- [ ] Kullanıcıya aynı kadrajları, maliyet farkını ve bilinen kusurları sun. Hangi sahnede hangi yöntemin kullanılacağını, editöre açılacak alanları ve kalıcı veri ihtiyacını karara bağla. Seçilmeyen deneyleri üretim yolundan çıkar.

| Teknik | Durum | Kanıt ve karar için gereken bilgi | Karar / tarih / kayıt |
|---|---|---|---|
| ClusteredLighting | Denenmedi | Işık sayısı, görüntü eşdeğerliği, taşma, maliyet | Açık |
| SSGI ayarı | Faz 9'da ölçülmedi | Mevcut Cinematic ve aday ayar, hareket, maliyet | Açık |
| LightProbeGrid | Denenmedi | Hücre sınırı, zaman geçişi, hesaplama ve bellek | Açık |
| VXGI | Denenmedi | Hacim, ışık güncellemesi, geometri kapsamı | Açık |
| LightMapper | Denenmedi | UV uygunluğu, atlas maliyeti ve tazelik | Açık |
| Meshlet | Önceki karar geçerli | 9.9 koşulunun gerçekleşip gerçekleşmediği | Üretim dışında |

**Kabul.** Her adayın sonucu ve geri dönüşü belli. Seçilen birleşim için ölçüm ve kullanıcı kararı var. Mevcut yolun korunması seçilmişse yeni ayar veya veri üretme.

<a id="faz9-7"></a>
#### 9.7 · Üretim, editör ve veri yaşam döngüsü

Yalnız 9.6'da seçilen kapsam uygulanır. İhtiyaç duyulmayan satırları gerekçesiyle kapsam dışı kaydet.

- [ ] **Render.** Seçilen yolları ortak host ve pipeline'a bağla. Yeni kaynakları gerektikçe ayır. Kamera kesmesi, yeniden boyutlandırma, kalite değişimi, seviye kapatma ve Play dönüşünde geçmişi geçersiz kıl ve kaynakları bırak. Kapalı yolda yeni pass, atlas yükü veya gereksiz shader derlemesi kalmasın.
- [ ] **Editör.** Onaylanan ayarlar için birim, aralık, varsayılan ve etkin olmama nedenini göster. Varsa hacim sınırı, geçersiz veri, hesaplama ilerlemesi, iptal ve yeniden üretim araçları sun. Inspector değişikliği, Undo/Redo, kaydet–yeniden aç, Edit → Play ve geri dönüşü doğrula.
- [ ] **Veri.** Kalıcı veri seçildiyse önce mimari kararını kaydet. Yazılmış ayar ile yeniden üretilebilir çıktıyı ayır. Sahiplik, kaynak kimlikleri, sürüm, bağımlılık ve tazelik kurallarını belirt. Eski level yeni alan olmadan açılır. Eşzamanlı düzenlemede geç tamamlanan iş yeni ayarı veya kaydı ezmez. Yarım kalan üretim son geçerli çıktıyı bozmaz.
- [ ] **Akış ve dağıtım.** Hücre isteğini iptal et, farklı sırayla geri yükle, eksik/bozuk veri ve bellek sınırı durumlarını dene. Gerekli verinin proje ve içerik paketiyle dağıtıldığını, üretim build'inin editör veya dev server istemediğini doğrula. SDK ancak onaylı oyun ihtiyacında genişletilir.
- [ ] **Odaklı doğrulama.** Değişen davranışa göre profil/geri dönüş, geçersiz kılma, akış veya kayıt regresyonlarını ilgili testlerle kapsa. Gerçek görüntü, shader derlemesi ve GPU kaynağı ömrünü ilgili WebGPU sahnesinde kontrol et. Otomatik kontroller ile görsel kabulü ayrı kaydet.

**Kabul.** Aynı ayarla editör, Play ve paketlenmiş oyunda seçili yol açıklanabilir ve yeniden üretilebilir. Özelliği kapatma ve önceki içerikle açılış doğrulanmıştır.

<a id="faz9-8"></a>
#### 9.8 · Birleşik ölçüm ve faz kapanışı

- [ ] 9.0 pozlarını aynı cihaz ve ayarlarla tekrarla. Kod veya içerik değişmişse güncel sürümde özellik kapalı tabanı da al. Şehirde akış açık yürüyüş, ormanda hızlı dönüş, gece farlı sürüş ve saat geçişini kesintisiz çalıştır. En kötü karelerin nedenini ayır.
- [ ] Seçilen birleşimin kuru/ıslak zemin, su yansıması, gölgeler, sis, bitki, iç/dış mekân ve uzak geometriyle etkileşimini kontrol et. En pahalı sahnede profil değiştir, uzaklaş–geri gel ve level aç–kapat döngülerinde kaynakların sürekli büyümediğini doğrula.
- [ ] Kabul edilen her profil için genel ve ek maliyetleri 9.0 bütçesiyle karşılaştır. Taban aşımı, yeni aşım, ölçülemeyen değer ve görsel açıkları ayrı yaz. WebGPU kanıtı, WebGL2 kontrolü, karşılaştırma görüntüleri ve kullanıcı kararlarını aynı sonuç kaydında ilişkilendir.
- [ ] 9.9'un koşulunu değerlendir. Kabul edilen tekniklerin üretim ve geri dönüş kanıtı ile reddedilen/ertelenenlerin gerekçesi tamamlanınca kullanıcıdan toplu görsel kabul al. Açık zorunlu kabul varken fazı kapatma.

**Kapanış kaydı.** Uygulanan kararları mimari rapora, gerekiyorsa mimari haritaya, ilerlemeyi §11'e işle. Faz kapandığında proje arşiv kuralını uygula. Faz 9 için ayrı bir yaşayan plan tutulmaz.

<a id="faz9-9"></a>
#### 9.9 · MeshletDrawingPipeline için koşullu inceleme

[Mevcut mimari karar](FORGE_WEBGPU_ARCHITECTURE.md) §4.4 R7 geçerli. r187'nin yerleşik meshlet yolu motorun ters derinlik ayarında devreye girmiyor.

- [ ] Optimize otomatik LOD sonrasında gerçek içerikte kalan darboğazın yoğun statik geometriye ait olup olmadığını 9.8 verisinden kontrol et. GPU beklemesi, piksel maliyeti, gölge geçişleri veya CPU gönderimini üçgen darboğazı sayma. Kanıt yoksa “koşul oluşmadı” kaydıyla üretim dışında tut.
- [ ] Yalnız kanıt, uyumlu teknik yol ve yeni kullanıcı kararı varsa aynı LOD verisi ve eşit görsel hata ile sınırlı karşılaştırma planla. Ters derinliği kapatma veya three sürümünü değiştirme. Koşul oluşmazsa bu deney faz kapanışını bekletmez.

### Faz 10 — Ridgebound göçü ve sürüm

- [ ] Ridgebound içeriği içe aktarıcıyla çevrilir (önce kopya, sonra gerçek
      veri); oyun kodu (bugün 926 satır, Forge'un 19 iç modülünü import ediyor)
      `@forge/sdk`'ya taşınır; kontrat / depo / kargo tanımları oyunun asset ve
      bileşen türlerine, `TransportState` bir `defineSaveState` bölümüne geçer
      (mimari A7).
- [ ] Oyun kuralları ve UI; tam Edit → Play → Save akışı.
- [ ] Üretim build'i (editörsüz, `verify:dist --strict`); build hattı Faz 6'da
      kuruldu, burada gerçek oyunla sürüm çıktısı alınır.
- [ ] Kapı: kullanıcı kabulü; Ridgebound'un Forge WebGL bağı kesilir.

---

## 5. Paralel yürütme

- Faz W, Faz 5'ten sonra Faz 6 ile paralel yürüyebilir (6c'nin sesini beklemez).
- Faz 5 ve Faz 6 ayrı oturumlarda paralel yürüyebilir (ortak dosyaları az);
  Faz 6'nın araç kapısı 5a'yı bekler. 5b ve 5c de birbirine paralel yürüyebilir.
- İş bölümü mevcut düzende kalır: toplu taşımadaki derleme / test düzeltmeleri
  ve iyi tanımlı saf fonksiyonlar + testleri Codex'e uygun; TSL / render
  tasarımı, Rapier ve inceleme Claude'da.
- Paralel oturumlar aynı index'i paylaşır: commit'ler yol sınırlı
  (`git commit -- <yollar>`).

## 6. Riskler

| Risk | Önlem |
|---|---|
| WebGPURenderer'ın nesne başına CPU maliyeti açık dünyada yüksek çıkar | Faz 1 S4'te ölçüldü: ~1,3 ms sabit + draw call başına ~8 µs; instancing ile Derekavak P2 render gönderimi 3,9 ms (sınır 3). Çare GPU güdümlü foliage (5c, GO koşulu) |
| Deneysel addon API'leri sürümle değişir | three sabit sürüm; addon'lar kendi sarmalayıcılarımızın arkasında; yükseltme ayrı, planlı adım |
| Akışla gelen yeni materyallerde shader derleme takılması | `compileAsync` ile ön ısıtma; materyal varyant sayısını sınırlama |
| Geçiş döneminde iki motorun bakımı | Cut-over sonrası Forge WebGL'de yeni özellik yok; taşınmış modüllere sonradan gelen hata düzeltmeleri port günlüğünde izlenir |
| Kapsam şişmesi ("her şeyi yeniden tasarlayalım") | §2.11: yalnız iskelet yeniden tasarlanır; algoritmalar olduğu gibi taşınır |
| CI'da GPU yok | CI: tsc, build, engine testleri, dist doğrulaması. Render testleri yerelde, başlıklı (headed) tarayıcıda; headless'ta canvas görüntüsü siyah gelebiliyor |
| Görsel kabul darboğazı | Kabuller faz sonlarında toplu istenir |
| WebGPU'suz cihazlar | K4 |
| Kabul edilmiş görüntü sonraki fazlarda fark edilmeden bozulur | Faz 3'teki render regresyon smoke'u (yerel, başlıklı, boş görüntü kontrollü) |
| Test taşıması "mekanik" sanılır; eski veri modeline dayanan testler çevrilemez | 2b'nin ilk işi test sınıflaması; kapının paydası sınıflanmış sayılar |
| Forge'daki bir özellik sessizce taşınmadan kalır | Faz 0 özellik envanteri; her satırda hedef faz ya da "taşınmayacak" |
| Compute yolu (culling + indirect draw) r187'de beklenen kazancı vermez | Faz 1 S4: tek türde doğru çiziyor, GPU maliyeti yok (G7); bütün türler + gölge kaskatları 5c'de ölçülür |
| NO-GO'da 2a iskeleti ve bu depo sahipsiz kalır | K10 |
| İçe aktarıcı hatası ancak görsel kabulde fark edilir | 2b'de fixture testleri + tür başına sayım karşılaştırması |

## 7. Taşıma günlüğü

Yeni depoda `docs/PORT_LOG.md`. Her satır: modül, kaynak yol, Forge SHA, işlem
(taşındı / uyarlandı / yeniden yazıldı), testler, durum. Aynı belge, Faz 3–8
boyunca hangi Forge özelliğinin WebGPU'da hazır olduğunu gösteren kapsama
matrisini de taşır; matrisin paydası Faz 0'da çıkarılan özellik envanteridir
(her özellik: hedef faz ya da "taşınmayacak"). Cut-over'dan sonra Forge WebGL'de taşınmış bir
modüle hata düzeltmesi yapılırsa buraya "port bekliyor" diye işlenir.

## 8. Kararlar

| ID | Konu | Öneri | Durum |
|---|---|---|---|
| K1 | Yeni deponun adı ve yeri | `Forge-WebGPU` — yerel `C:\Users\emret\Desktop\Forge-WebGPU`, GitHub `emrtrn/Forge-WebGPU` | **Kapandı** 2026-11-10: ad "Forge WebGPU", depo `Forge-WebGPU` (private) |
| K2 | Forge WebGL'in durumu | Bakım modu; GitHub arşivi değil; `Forge` deposu ve adı kalır | **Kapandı** 2026-11-10: bakım modu, depo ve ad kalır. Cut-over'a (2b başı) kadar three'siz sistemlerde geliştirme sürebilir; sonrasında yalnız hata düzeltmesi, taşınmış modüle gelen düzeltme `PORT_LOG.md`'ye "port bekliyor". Ad karışıklığı yeniden adlandırmayla değil README / `CLAUDE.md` notuyla çözülür. GitHub arşivi Model 1 fork'larını ve Ridgebound'u düzeltmesiz bıraktığı, yeniden adlandırma `upstream` / `FORGE_ROOT` / `../../Forge` yollarını kırdığı için reddedildi |
| K3 | Veri formatları | Yeni tek tip format + tek yönlü içe aktarıcı (mimari A1; v0.2'deki "aynı şema" önerisi geri çekildi) | **Kapandı** 2026-11-10 mimari A1 kararıyla: tek tip aktör + bileşen (bileşen hiyerarşili) + tek yönlü içe aktarıcı |
| K4 | WebGPU olmayan cihaz | Editör ve oyun başlangıcında WebGPU gerekir | **Kapandı** 2026-11-29 (kullanıcı, 6e ölçümü sonrası). "WebGPU is required" mesajı renderer'dan bağımsız başlangıç ekranında (mimari §4.7). `?forceWebGL` etiketli WebGL2 test kipini açıkça seçer |
| K5 | three sürümü | 0.187.0 sabit (npm'deki en son); yükseltme ayrı adım | **Kapandı** 2026-11-10: tam sabit `0.187.0` (`^` yok, lock commit'li). Yükseltme faz sınırlarında değerlendirilir, faz ortasında yapılmaz; kontrol listesi: three geçiş notları, addon sarmalayıcıları, referans sahnelerde görsel karşılaştırma + ölçüm, sonuç plana / `PORT_LOG`'a. Kritik düzeltme gerekirse ara yükseltme ayrı commit'te aynı listeyle. Forge WebGL de 0.187.0'da; 2b taşımasında eşdeğerlik testlerini sürüm farkı bulandırmaz. `^` (r sürümü kırıcı) ve aylık takip (sürekli addon kayması) reddedildi |
| K6 | Render-three yatırım durdurma | Hemen yürürlüğe girsin (§3) | **Kapandı** 2026-11-10: GO'ya kadar seçici, GO'dan sonra tam durdurma (§3). Faz 1 GO'ya kadar `render-three`'ye yeni iş yalnız şu üç koşulla girer: (a) oyunun şu anki bir kilometre taşı istiyor; (b) algoritma / parametre kısmı three'siz `engine/` modülünde, shader ince; (c) yeni `onBeforeCompile` yaması yok, WebGL görsel kabul cilası yok. GO'dan sonra yalnız hata düzeltmesi. Kural Forge oturumları için Forge'un Claude hafızasına (`forge-webgpu-rebuild-plan`) yazıldı. Hemen tam durdurma, `render-three` hâlâ aktifken (1 Ekim'den beri 146 commit) NO-GO ihtimalinde kayıp zaman yarattığı için reddedildi |
| K7 | Editör UI | Mevcut paneller önce uyarlanarak taşınsın; redesign Faz 4 sonrası ayrı karar | **Kapandı** 2026-11-10: paneller vanilla DOM olarak uyarlanıp taşınır; framework yok, redesign yok (Temmuz 2026 redesign'ının bir kısmı panellerde zaten var; yenisi gerekirse Faz 4 sonrası ayrı karar). Faz 4'ün ilk işi UI kiti (token'lar + `paramFields` kuralları; şemadan üretilen Details de bunu kullanır); Outliner sanallaştırılmış (50.000 aktör); `data-testid` sözleşmesi korunur. UI framework'ü ~38.800 satırı yeniden yazıma çevirdiği, reaktiflik kazancı işlem / undo servisiyle zaten sağlandığı için reddedildi |
| K8 | Ridgebound göç zamanı | Faz 8 kabulünden sonra (Faz 10) | **Güncellendi (2026-12-04, kullanıcı):** 2026-11-10'da kararlaştırılan Faz 6 sonrası `Ridgebound-WebGPU-Pilot` iptal edildi. Gerçek göç ve Forge WebGL bağının kesilmesi Faz 8 kabulünden sonra, Faz 10 kapsamında yürür. |
| K9 | Referans donanım | Kullanıcının GPU'su; performans hedefleri Faz 0 baseline'ından sonra konur | **Kapandı** 2026-11-10: referans **R1** = NVIDIA GeForce RTX 3060 12 GB (sürücü 610.60, 2026-11-10) / Intel i5-11400F / 16 GB RAM / 1920×1080 60 Hz ekran. 1440p ölçümleri render çözünürlüğüyle (ekran dışı hedef / DPR) alınır ve kayıtta öyle yazılır. Hedef sayılar Faz 0 baseline'ından sonra; biçim: profil × çözünürlük başına medyan / p95 kare süresi + GPU süresi, 60 Hz bütçe 16,6 ms. Sürücü değişikliği ölçüm kaydına yazılır. İkinci (düşük) referans gerekip gerekmediği K4'ün Faz 6 kararıyla birlikte. Dış hedef sınıf, ölçülemediği için reddedildi |
| K10 | Faz 1 NO-GO çıkarsa bu depo ve 2a iskeleti | 2a kapısına kadar tamamlanır (three'siz, renderer'dan bağımsız). Sonra iskelet korunur ve `render` katmanı Forge `render-three`'den (klasik `WebGLRenderer`) uyarlanır; mimari kazançlar (veri modeli, şema, kayıt, SDK) renderer'a bağlı değil. Bedeli: 2b'ye ~23.300 satırlık render uyarlaması eklenir ve iki depo dönemi uzar | **Kapandı** 2026-11-10: öneri olduğu gibi — NO-GO'da yeni iskelet + klasik `WebGLRenderer` katmanı. Depoyu dondurup Forge WebGL'de devam etmek 2a'nın mimari kazançlarını (veri modeli, şema, kayıt, SDK) Forge'a parça parça geri taşımayı gerektirdiği, kararı NO-GO anına bırakmak 2a'yı belirsiz hedefle yürüttüğü için reddedildi. `WebGPURenderer`'ın WebGL2 backend'i seçenek değil: NO-GO nedeni renderer'ın CPU maliyetiyse aynı maliyeti taşır |
| K11 | Tarayıcı kapsamı | Editör ve oyun için masaüstü Chrome ve Edge. Kapsam dışı tarayıcıda başlangıç ekranı desteklenen tarayıcıları gösterir | **Kapandı** 2026-11-29 (kullanıcı, 6e ölçümü sonrası). Firefox aday olarak kalır. Üretim akışı R1'de Chrome ve Edge ile doğrulandı |
| K12 | Kapsam: hangi Forge özellikleri taşınmaz | Ürün tezinin ölçütüne göre (mimari §0.0); eski oyunların kullanımı ölçüt değil | **Kapandı** 2026-11-11 (kullanıcı, öneri olduğu gibi). **Taşınmaz:** diyalog (`engine/dialogue`, editör, asset'ler, rapor hattı); AI yazım yığını (`engine/ai`: controller, BT, State Tree, EQS, Blackboard, Smart Object ve editörleri; AI mantığı oyun kodunda); Actor Script'in betik yüzeyi (değişkenler, olay / mesaj bağlamaları, dispatcher, arayüz, referans, construction; sınıf parametreleri şemalı bileşen alanlarıyla); ragdoll ve kalkma karışımı, montage girişleri; Sound Cue editörü, ses bileşeni ve Ambient Sound; hareketli platform, spline takipçisi, level geçişi / portallar. **Taşınır:** ses ve UI kod kütüphaneleri, karakter hareketi, takip kamerası ve spring arm, Recast / Detour navigasyonu, algı, Player Start. **Yeni:** genel veri editörü (A13) ve ajan düzenleme komutları (A12), Faz 4. **UI widget editörü (kullanıcı kararı 2026-11-19, Faz 6 kararı 5):** şemalı JSON + genel veri editöründe önizleme ve HUD yerleşimi (anchor / konum sürükleme); tam görsel tasarımcı yok. Taşınmayan kod `forge-webgl-final` etiketinde durur; bir oyun isterse dikey özellik modülü olarak gelir. **Behavior (kullanıcı kararı 2026-11-12):** olay ve mesaj işleyicileri davranışın kod kaydında (`BehaviorDefinition`: `tick`, `events`, `messages`); aktör `Behavior` bileşeniyle (script + parametreler) davranışı seçer |

## 9. v0.1'den korunanlar

- Gerçek WebGPU doğrulaması; sessiz fallback yok (§2.6).
- Ölçüm kayıt formatı ve "ölçülmedi" dürüstlüğü (§2.10).
- Görünür özellik kapsama matrisi (§7).
- Kayıt güvenliği: allowlist ve `droppedFields` fikri artık şema kaydının
  doğal parçası (mimari §4.5); proje kökü sınırı aynen (§2.7, §2.8).
- Ridgebound verisine Faz 10'a kadar yalnız kopya üzerinden dokunulması.

v0.1 dosyası (`FORGE_WEBGPU_EDITION_MASTER_PLAN.md`) bu belgeyle geçersizdir;
silinebilir.

## 10. İlk adımlar

1. ~~§8 kararları (K1–K9) ve mimari raporundaki A1–A9~~ — tamam (2026-11-10).
2. ~~Açık kararlar: A10, A11, K10, K11~~ — tamam (2026-11-10).
3. ~~Faz 0: Forge özellik envanteri, referans sahneler, WebGL ekran görüntüleri
   ve ölçümleri, GO ölçüt sayıları~~ — tamam (2026-11-11).
4. Faz 1: spike S1 → S4 (compute culling prototipiyle), ardından GO / NO-GO.
   Faz 2a bununla paralel başlar.

## 11. İlerleme kaydı

29 Aralık 2026 — v3.87 · Üretilen dünyada ilk nehir haritayı bir kenardan karşı kenara geçer, hiçbir nehir göle ya da denize dökülmez (kullanıcı kararı, 28 Aralık; `aa158448`, `634585b0`). Çevre sırtında giriş ve çıkış geçidi açılır, göl kendi çanağında durur, ek nehirler ilkine katılır. 96 dünyada (dört arazi, 1 ve 2 km, 12'şer tohum, orta dağ yüksekliği) 93'ü karşılıklı iki kenarı bağladı; dağda üçü içeride bir kaynaktan başlayıp kenarda bitti (1 km'de 1, 2 km'de 2). Yüksek dağda istisna sık: 1 km'de 5/12, 2 km'de 12/12. Önce → sonra: yerleşim 333 → 326 (azalma yalnız Valley'de, 81 → 74), köprü 249 → 356, şelale dağda 104 → 81, Valley'de 219 → 96; 1 km Valley'de şelale kalmadı. Island'ın 20 dünyası aynı baytlarda. Nehir ölçüm sahnelerinin dünyaları ve kamera noktaları yenilendi: önceki nehir kayıtları yeni dünyalarla karşılaştırılamaz. Kullanıcı aynı gün geçitlerin ve kaynağın görünümünü kabul etti, Valley'deki azalmayı böyle bıraktı; kaynağın ayrıntısı sonraya kaldı.

29 Aralık 2026 — v3.86 · Coast arazi seçeneği World Builder'dan kaldırıldı (kullanıcı kararı, 28 Aralık): pencere, brief ve komut satırı artık sunmuyor, `terrain.coast` ya da okyanusa dökülen nehir taşıyan eski brief anlaşılır hata veriyor. Island'ın karşılaştırılan 20 dünyası kaldırma öncesiyle aynı baytları verdi. Kayıtlı Coast level'ları, Ocean, elle bağlanan nehir ağzı ve kıyı dalgaları duruyor. Bu belgedeki Coast sahneleri ve ölçümleri geçmiş kayıttır; betikleri artık yeniden üretilemez.

28 Aralık 2026 — v3.85 · [Yüzey.7b](#yuzey-7b) planlandı (kullanıcı): yolun yanındaki arazi yükseldiğinde ya da alçaldığında birleşim kaba görünüyor. L01 ve L02 ölçümünde 1,5 m'den yüksek şevlerde çizilen kot hatası 9–17 cm, yol kenarı boyası kesitlerin %65–82'sinde yer yer 2 m'ye dönüyor. Altı adım, uygulama yok.

28 Aralık 2026 — v3.84 · [Bitki planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md#pg15) PG15 (kullanıcı): dal üstü kar, savrulan kar, düşen kuru yaprak ve daldan düşen kar ileride denenmek üzere kaydedildi. Uygulama yok. Lastik izlerine kabaran ve kırık kenar ile diş deseni eklendi, kullanıcı görsel kabulü verdi (`c5daf676`, `f34ad3c3`).

28 Aralık 2026 — v3.83 · [Nehir planı](ForgeWebGPU_Procedural_River_Ecosystem.md) PRE-13d / PRE-13e ölçümleri sürüyor: görünmeyen suyun yansıması ve boş nehir hücreleri kaldırıldı, nehir ölçümleri 10 dakikayla sınırlandı; kutular açık. (`a3ef13ad`, `77ddd2a9`, `ce86983f`)

28 Aralık 2026 — v3.82 · [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) yeni adım PB3b (kullanıcı): sıva ve metalde katmanlı yıpranma, PB3 ölçümünden sonra önce tek duvarda denenir. Görsel kabul gelmezse bırakılır. Uygulama yok.

27 Aralık 2026 — v3.81 · [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB1 (duvar ve basamak) ve PB2 (bina üreticisi, `anatolian-town` paketi) kullanıcının görsel kabulüyle kapandı. Sırada PB3: üretilmiş kasaba ve şehirde LOD0 + HLOD ölçümü.

27 Aralık 2026 — v3.80 · [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB2 uygulandı (`a9c1a805`, `67056cda`): World Builder'ın bina rolleri hazır model olmadan doluyor. `forge.buildingRecipe` 1–4 katlı binaları çıkma, balkon, ahşap iskelet ve dört çatı tipiyle üretir; kapının yeri binadan binaya değişir. Stil ve ön ayarlar `anatolian-town` paketinde, seçmeyen proje küplerle kalır. Görsel kabul kullanıcıda; ölçüm PB3'te.

27 Aralık 2026 — v3.79 · [Nehir ekosistemi](ForgeWebGPU_Procedural_River_Ecosystem.md#ilerleme-kaydı) PRE-15 kapandı (`f948f141`, `f0ea8bd3`, `85e43768`, `2773ac50`), kullanıcı onayladı: nehir, kıyı ve çayır bitkileri ile terrain'in çim katmanları World Environment mevsimini izliyor, su altındaki taş ve odunda kar durmuyor. Geçişte derleme yok, yerleşim değişmiyor. Faz A–F tamam; PRE-13d / 13e performans ölçümleri kullanıcı kararıyla sonraya kaldı.

27 Aralık 2026 — v3.78 · [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) PB0b'nin iki binası kabul edildi. PB1 uygulandı (`eb013b11`): World Builder'ın istinat duvarları ve merdiven kolları, ölçü tutan yeni `forge.structure` bileşeniyle üretiliyor; aynı brief'te aktör sayısı 2.162'den 1.673'e indi. Görsel kabul kullanıcıda, sonra PB2 (bina üreticisi).

27 Aralık 2026 — v3.75 · [Bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) ana plana bağlandı ve ilk adımı PB0a kapandı (`aed1b28c`): bina rolü modelini brief'ten ya da bölge profilinden alıyor, model ölçeklenmiyor, temel onun ayak izinden kuruluyor. Modelsiz dünyaların çıktısı aynı. Sıradaki PB0b (görsel deneme) onaylı stil özetini bekliyor.

27 Aralık 2026 — v3.74 · [PRI.10](PRI_PROCEDURAL_ROADS_PLAN.md) (yol yapıları) kullanıcının görsel ve sürüş kabulüyle kapandı. Yol planının bütün fazları kapalı; küçük açık kalanlar PRI planında.

27 Aralık 2026 — v3.73 · [PRI.10](PRI_PROCEDURAL_ROADS_PLAN.md) uygulandı: yolun geçtiği beton, taş ve ahşap köprüler, taş istinat duvarı, bariyer, menfez, şev boyası ve patika merdiveni (`7286e6c8` … `ec1a0f78`). 16 dünyada bina ve ihlal sayısı değişmedi; GPU süresi en çok 0,3 ms, kare CPU'su 0,4–1,2 ms arttı. Görsel ve sürüş kabulü kullanıcıda.

27 Aralık 2026 — v3.72 · Yol genişlikleri kullanıcının görsel kabulüyle kapandı ([PRI planı](PRI_PROCEDURAL_ROADS_PLAN.md)). Sırada PRI.10 (yol yapıları) var.

27 Aralık 2026 — v3.71 · Kullanıcı kararıyla dağda ana yol 8 m oldu ve ana caddede park cebi kavşaktan önce bitiyor (`ca06ef37`, [PRI planı](PRI_PROCEDURAL_ROADS_PLAN.md)). Yol genişliklerinin genel görsel kabulü kullanıcıda, sonra PRI.10.

27 Aralık 2026 — v3.70 · [Yol genişlikleri](PRI_PROCEDURAL_ROADS_PLAN.md) PRI.10'dan önce büyüdü (`3e76943c`): kırsal ana yol 11 m, ana cadde 11,4 m, bağlantı yolu ve ara sokak 6,5 m. İki kamyon karşılıklı geçiyor. 20 dünyada ihlal ve kesişim artmadı; eğimli beş dünyada 1–9 bina eksildi. Görsel kabul ve dağda ana yol ölçüsü kullanıcıda, sonra PRI.10.

27 Aralık 2026 — v3.69 · [PSL.8](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) yerleşim sokaklarını tek kural denetimine ve budamaya bağladı (`6b1daab2`), tepelerde tırmanan sokakları (`fb2eedf4`) ve uzakta araziye gömülmeyen yolları (`48ffeca1`) ekledi. İkinci mahalle artık yalnız bina eksikse kuruluyor. Kullanıcı görsel sonucu onayladı. Sırada PRI.10 var.

26 Aralık 2026 — v3.68 · [PSL.5–7](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) hane ve konut sayımını ayırdı, yol bağlantılı ikinci mahalleyi ve yeni desenleri ekledi. City editör, CLI ve brief üzerinden seçilebiliyor. Kullanıcı görsel kabulü açık.

26 Aralık 2026 — v3.67 · [Yüzey.7](#yuzey-7) kapandı (kullanıcı kararı), kare p95 hedefi tutmadan. Kalan beş iş [açık performans işlerinde](#yuzey-7-acik).

26 Aralık 2026 — v3.66 · [Yüzey.7](#yuzey-7-taban) SSR düzeltmesi (`ace3de67`) ve son bütçe ölçümü. GPU p95 nehir dünyalarında 13–14 → yaklaşık 10, PriWild'da 17,4 → 12,6–13,6 ms. İşleyici ortancası 3,5–6 ms indi, rAF p95 hedefi tutmadı. Kare sınırlama denendi ve geri alındı.

25 Aralık 2026 — v3.65 · [Arazi düzenlemesi ince ayrıntıyı korur](#yuzey-8-duzenleme) (`f5dd0fec`). Kullanıcı kararı: yalnız fırçanın değiştirdiği noktalar 2 m'lik zemine döner. Kayıt nehir ve yol parçalarını yeni revizyonlarla yazar.

25 Aralık 2026 — v3.64 · [Nehir ekosistemi](ForgeWebGPU_Procedural_River_Ecosystem.md#ilerleme-kaydı) PRE-12b (`010cb564`), PRE-12c (`1210260d`, `8f0d157a`, `eb988048`, `d949fd59`) ve PRE-03b / 13c (`2370f50f`, `3605435a`, `97200774`, `137971a6`, `b7526b6c`) kapandı, kullanıcı onayladı. K5 kararlaştırıldı. Açık: Forest Creek 11'in G0 rotasında havadan +1,25 ms (sınır +1,0), PRE-13e'de. SSGI ayarları ve Cinematic seçeneği `39446ba2`.

24 Aralık 2026 — v3.63 · [Faz 9](#faz9) planı 9.0–9.9 olarak ayrıntılandırıldı. Ölçüm tabanı, beş aydınlatma deneyi, üretim seçimi, editör ve veri akışı, birleşik kabul ve koşullu meshlet incelemesi tanımlandı. Hiçbir teknik seçilmedi, ölçüm yapılmadı. Sıradaki iş [9.0a](#faz9-0) envanteri.

23 Aralık 2026 — v3.62 · [Yüzey.7](#yuzey-7-taban) Taban yükün çoğu GPU beklemesi çıktı. Tek `submit` (`b40ced58`) ve ağırlıklı arazi katmanları (`adb01223`) girdi. SSR düzeltmesi ve son bütçe ölçümü açık.

23 Aralık 2026 — v3.61 · [Yüzey.7](#yuzey-7-taban) Kare aralığı iki ölçüyle yazıldı (rAF damgası, gerçek işleyici başlangıcı), taban CPU yükünün açıklaması düzeltildi. Yüzey.7 açık kalıyor (kullanıcı), taban yük ayrı oturumda.

23 Aralık 2026 — v3.60 · [Yüzey.7](#yuzey-7-takilma) Nehir takılmaları kare kare atfedildi ve giderildi (`cf57a9bc`, `b7877bde`, `757f0623`, `9a4f44ac`; araçlar `11ee1a2e`, `c7d57f33`). 1 km Valley sürüşünde kare p95 20,9 → 16,7 ms, TGE bütçede. Açık: 16,6 ms bütçesi, taban CPU yükü.

22 Aralık 2026 — v3.59 · [Yüzey.8](#yuzey-8) kapandı (kullanıcı). Görsel ve havadan GPU aşımı kabul edildi. Açık bırakılanlar bölümün başında.

22 Aralık 2026 — v3.58 · [Yüzey.8](#yuzey-8) 8.4'ün görseli şimdilik kabul edildi (kullanıcı). 8.5 ölçüldü (`17fc1c14`, `035a508c`, `73cf2a72`, `29aab489`). Açık: 8.5 görsel kabulü, ekosistemin havadan küçük GPU aşımı, kare aralığı sıçramaları (Yüzey.7).

22 Aralık 2026 — v3.57 · [Yüzey.8](#yuzey-8) 8.4e çim deseni ve bank kenarı (`7c08213d`), 8.4f nehir köpüğü ve hareketi (`75c2b17b`). 8.4'ün görsel kabulü kullanıcıda, sırada 8.5.

22 Aralık 2026 — v3.56 · [Yüzey.8](#yuzey-8) 8.4d kıyı çalısı, ot ve iri çakıl, `onPaintWeight` (`ec223829`). 8.4'ün görsel kabulü kullanıcıda, sırada 8.5.

22 Aralık 2026 — v3.55 · [Yüzey.8](#yuzey-8) 8.4c varsayılan nehir ekosistemi, bank kaya kümeleri ve otu, Forest Creek maliyeti (`cd5e2835`). 8.4'ün görsel kabulü kullanıcıda, sırada 8.5.

22 Aralık 2026 — v3.54 · [Yüzey.8](#yuzey-8) 8.4a kuru banklar, adacıklar ve oyulmuş kıyı (`aea24925`), 8.4b yatak ve kıyı boyası ile gevşek çakıllar (`c62d2857`). Görsel kabul kullanıcıda, sırada 8.4c.

21 Aralık 2026 — v3.53 · [Yüzey.8](#yuzey-8) 8.3 görsel kabulü, Y8-K9 görsel hedef, 8.4'ün 8.4a–8.4c olarak genişlemesi.

21 Aralık 2026 — v3.52 · [Yüzey.8](#yuzey-8) 8.3 uygulandı (`3a4771cf`, `b9ca505d`). Ortak göl ve nehir suyu, akıntıyla taşınan dalgalar, Y8-K8 nehirde planar yok.

21 Aralık 2026 — v3.51 · [Yüzey.8](#yuzey-8) 8.2 uygulandı (`e2b3bdb6`). Bölgesel yatak, ortak zemin kaynağı ve yerel akış hızı.

21 Aralık 2026 — v3.50 · [Yüzey.8](#yuzey-8) 8.1 uygulandı (`803abf0e`). 8.2 ince tabanı kesit formülüyle değil, kayıtlı 0,5 m yükseklik farkıyla taşıyacak. Çizim, fizik, su ve bitki aynı sayıları okur, formül değişince kayıtlı dünya değişmez.

21 Aralık 2026 — v3.49 · [Yüzey.8](#yuzey-8) Beş dilim. PRE-09c, PRE-06c / 11e, PRE-12b'nin üretim kısmı ve PRE-13e'nin Forest ölçümü bu işe bağlandı.

21 Aralık 2026 — v3.48 · [Yüzey.8](#yuzey-8) Uygulama planı yazıldı. Dört dilim, altı karar (Y8-K1–K6) ve kesit aralıkları. Uygulama 8.1 ile başlıyor.

21 Aralık 2026 — v3.47 · [Yüzey.7](#yuzey-7) Çim ve statik nesne grafikleri, arazi sayfa tablosu ve rüzgâr verileri paylaşıldı. 4 km bölgesel uçuşta işleyici boşluğu p95'i 11,10 → 6,50 ms. 1 km bölgesel, 4 km eski ve 4 km bölgesel ortalamaları 13,69 / 12,51 / 12,78 ms, p95 hedef aşımları 13,10 / 12,00 / 12,50 ms. Üç rotanın p99 artışı ve gönderim sıçramaları açık.

21 Aralık 2026 — v3.46 · [Yüzey.7](#yuzey-7) rAF/CPU eşleştirmesi ve compositor iziyle 4 km uçuşta uzun boşlukların three `compileAsync` derleme dilimlerinden geldiği doğrulandı. GPU çizimi 1 / 4 km bölgesel 10,96 / 9,27 → 10,80 / 8,92 ms. TGE ve 1 km eski yol bütçede. 1 / 4 km bölgesel ort. 14,27 / 14,07, p95 31,00 / 31,00 ms, 4 km eski p95 30,30 ms açık.

21 Aralık 2026 — v3.45 · [Yüzey.7](#yuzey-7) Valley 1 km sürüşte boya p95'i 9,40 → 2,70 ms, 4 km bölgesel uçuşta en uzun gönderim 296,10 → 100,60 ms oldu. TGE kontrolleri bütçede. Valley 1 / 4 km bölgesel ortalama 14,46 / 14,15 ms ve her ikisinde p95 30,50 ms ile açık.

21 Aralık 2026 — v3.44 · [Yüzey.7](#yuzey-7) Bölgesel yolun GPU çizimi 1 km'de 15,16 → 10,58 ms, 4 km'de 11,38 → 8,86 ms oldu. Doku yazımı sırasıyla 51,27 ve 302,41 MiB azaldı. TGE Coast ve Valley bütçede. Yollu Valley 1 / 4 km kare p95'i 31,40 / 30,60 ms ile açık.

21 Aralık 2026 — v3.43 · [Yüzey.7](#yuzey-7) WebGPU yol karşılaştırmaları, üretim, bellek ve aktarım sonuçları kaydedildi. High boya dizisi 12,38 MiB'den 0,85 MiB'ye, PriWild bölgesel yol kare p95'i 150,20 ms'den 51,10 ms'ye indi. TGE kontrol rotaları bütçeyi karşıladı. Yollu 1 km ve 4 km Valley için kare bütçesi açık.

20 Aralık 2026 — v3.42 · [Yüzey.6](#arazi-yuzeyi) ortak yol yüzeyi fizik, bitki, hava, iz, su birikintisi ve editör kayıt davranışıyla doğrulandı. Kullanıcı kontrollü yürüyüş ve sürüşü onayladı. Dört kesitte yol gövdesinde bitki kökü kalmadı, kamera geri dönüşünde benzersiz X/Z koordinatları eşleşti. Editör/CLI üretiminde 68, eski kaydın açılışında 67 dosya özeti eşleşti. Yüzey.7 maliyet ve kalite ölçümü bekliyor.

20 Aralık 2026 — v3.41 · [Yüzey.5](#arazi-yuzeyi) görsel kabulü tamamlandı. Bölgesel yol kesitleri, gerçek yükseklik haritalı materyal karışımı, köprü tabliyesi, FarmTrack, gerçek yağış ve hareketli kamera karşılaştırmaları 239 görüntüyle değerlendirildi. Kullanıcı son galeriye onay verdi. Sırada Yüzey.6 ortak yüzey bağlantısı, fizik, bitki ve düzenleme var.

20 Aralık 2026 — v3.40 · [Yüzey.4a](#arazi-yuzeyi) tamamlandı. İç kara örtülerinde 1K ve 2K dizi yükü, pürüzlülük aktarımı ve kayıt davranışı doğrulandı. Kullanıcı altı örtünün paylaştığı dört 1K materyali onayladı. Sıradaki uygulama Yüzey.5 yol kesitleri ve araziyle birleşim.

19 Aralık 2026 — v3.39 · [Yüzey.3](#arazi-yuzeyi) tamamlandı. Bölgesel boya sayfaları, kısmi yenileme ve taban boyasına geçiş bağlandı. Gerçek WebGPU'da dar patikanın ortalama genişlik hatası 0,29 cm oldu. Sırada Yüzey.4a var.

19 Aralık 2026 — v3.38 · [Yüzey.2](#arazi-yuzeyi) tamamlandı. Bölge başına geometri seçimi, yükseklik farkları ve kenar geçişleri bağlandı. İki tile üzerinde gerçek WebGPU ile patikanın p95 hatası 50 cm aralıkta 1,68 cm oldu. Sırada Yüzey.3 var.

19 Aralık 2026 — v3.37 · [Yüzey.1](#arazi-yuzeyi) tamamlandı. Spline, çokgen ve fırça aynı sorguda birleşti. İki kanalda ayrı çakışma denetimi yapan sürümlü fırça geçmişi seçildi. Kopyadaki dokuz örnek Node, editör ve Play'de eşleşti. Sırada Yüzey.2 var.

19 Aralık 2026 — v3.36 · [Yüzey.0](#arazi-yuzeyi) tamamlandı. Üç PRI dünyasında ve iki kontrollü arazide 18 kesit ve 71 WebGPU çekimi doğrulandı. 2 m tabanda boya genişliği ve düzenleme davranışı ölçüldü. Sırada Yüzey.1 var.

18 Aralık 2026 — v3.35 · [PRI.9](PRI_PROCEDURAL_ROADS_PLAN.md) (aşınma ve yol çizgileri) görsel kabulle kapandı: kaplamada çizilen yol çizgileri, yol başına yeni / eskimiş / bakımsız, beton köy yolu (`253ec8a1`). Sırada PRI.10 (yol yapıları) var.

18 Aralık 2026 — v3.34 · [PRI.8](PRI_PROCEDURAL_ROADS_PLAN.md) (off-road) sürüş ve görsel kabulle kapandı: araziden seçilen çamurlu / kayalık / orman / dağ / kum yolu, kalıp iz, yol yüzeyinin fiziği ve taze iz (`0c16df04` … `122efdcf`). Sırada PRI.9 (aşınma ve yol çizgileri) var.

18 Aralık 2026 — v3.33 · [Yüzey.0–14](#arazi-yuzeyi) ortak bölge tanımı, yol uygulaması ve diğer alanlar olarak düzenlendi. Nehir, göl, deniz, tarla, bina çevresi, Landscape fırçaları ve birleşik kabul eklendi. Sırada Yüzey.0 referansları var. Uygulama başlamadı.

18 Aralık 2026 — v3.32 · [Yüzey.0–7](#arazi-yuzeyi) planlandı. İlk iş PriWild, PriVillage, PriMountains ve kontrollü patikada referans çekimleri ve kesit ölçümleri. Uygulama ve kabul açık.

17 Aralık 2026 — v3.31 · [PRI.7](PRI_PROCEDURAL_ROADS_PLAN.md) (kesit ayrıntısı, kenar ve yerleşim) görsel kabulle kapandı; bordürün dikey yüzündeki doku ve normal düzeltildi (`de31b681`). Sırada PRI.8 var.

17 Aralık 2026 — v3.30 · [PRI.7](PRI_PROCEDURAL_ROADS_PLAN.md) (kesit ayrıntısı, kenar ve yerleşim) uygulandı (`309573c3` … `117e69ae`): kaldırım, bordür rampası, hendek, yerleşime göre sokak. Görsel kabul kullanıcıda.

17 Aralık 2026 — v3.29 · [PRI.6](PRI_PROCEDURAL_ROADS_PLAN.md) (kavşak ve geçiş) görsel kabulle kapandı; PRI-K6 güncellendi: kavşak saklanmaz, spline uçlarından türetilir. Sırada PRI.7 var: kesit ayrıntısı, kenar ve yerleşim.

17 Aralık 2026 — v3.28 · [PRI.6](PRI_PROCEDURAL_ROADS_PLAN.md) (kavşak ve geçiş) uygulandı (`428227a7`): yan yollar ana yola yuvarlatılmış ağızla bağlanıyor, kavşak spline uçlarından türetiliyor. Görsel kabul ve PRI-K6 metni kullanıcıda.

17 Aralık 2026 — v3.27 · [PRI.5](PRI_PROCEDURAL_ROADS_PLAN.md) (kaplamalar ve ilk yol aileleri) görsel kabulle kapandı; yolların yanındaki toprak bandı daraltıldı (`3a974ddc`). Sırada PRI.6 var: kavşak ve geçiş.

17 Aralık 2026 — v3.26 · [PRI.4](PRI_PROCEDURAL_ROADS_PLAN.md) (landmark, patika, harita kenarı) görsel kabulle kapandı; patikalar daraltıldı (`c961f4d5`). Sırada PRI.5 var: kaplamalar ve ilk dört yol ailesi.

17 Aralık 2026 — v3.25 · [PRI.4](PRI_PROCEDURAL_ROADS_PLAN.md): patikalar (`000d74ab`, `1830367b`) ve bitki koridoru (`8e0657c9`) main'de. Görsel kabul bekliyor.

17 Aralık 2026 — v3.24 · [PRI.4](PRI_PROCEDURAL_ROADS_PLAN.md) sürüyor: harita kenarı (`745a53e3`), landmark ve patika planlayıcıları (`cabaacac`) main'de.

16 Aralık 2026 — v3.23 · [PRI.3](PRI_PROCEDURAL_ROADS_PLAN.md) (yol ağı) görsel kabulle kapandı. Sırada PRI.4 var: harita kenarı, landmark'lar ve patikalar.

16 Aralık 2026 — v3.22 · [PRI.3g](PRI_PROCEDURAL_ROADS_PLAN.md) üretilen yolların düşey dalgalanması giderildi (`71585507`): yol sınıfına göre yumuşatılmış profil, aynı eğim ve 4 m kazı / dolgu sınırları içinde. Görsel kabul kullanıcıda.

16 Aralık 2026 — v3.21 · [PRI.3g](PRI_PROCEDURAL_ROADS_PLAN.md) teknik kısmı tamam (`4eafedf1`, `2fb81939`, `0b5346ba`): 24 dünyada yol ağı ölçütleri geçiyor, dağda dolgu 8,4 m'den 4 m'ye indi, uzun nehirler artık çizimden düşmüyor. Görsel kabul kullanıcıda.

16 Aralık 2026 — v3.20 · [PRI](PRI_PROCEDURAL_ROADS_PLAN.md) kıyı düzeltmesi (`48e430cf`): yol ağı ve yerleşim yeri koyların oyulduğu gerçek kıyıyı okuyor, kıyı dünyasında atlanan kenar 5'ten 0'a indi. Sırada PRI.3g var.

16 Aralık 2026 — v3.19 · [PRI.3f](PRI_PROCEDURAL_ROADS_PLAN.md) uygulandı (`d3185c38`): kurulan yollar plana yakın kalıyor, on iki 2 km dünyada dar virajlı yol 98'den 0'a indi, kurulan ağın raporu `world:random --json` çıktısında. Açık: kıyı dünyasında jeolojinin koyları beş kenarı düşürüyor, dağda 8,4 m dolgu. Sırada kıyı düzeltmesi ve PRI.3g var.

16 Aralık 2026 — v3.18 · Otomatik mevsim (kullanıcı isteği): `autoSeason` açıkken mevsimler sırayla kendiliğinden değişir (varsayılan kapalı; 30 dk mevsim, 2 dk geçiş). Editörün mevsim düğmeleri Transition süresiyle yumuşak geçer, SDK 0.1.38 `setAutoSeason`. Kar erimesi de mevsime bağlandı (`9d8080c0`, `surface.seasonMelt`). Görsel kabul kullanıcıda.

16 Aralık 2026 — v3.17 · Otomatik hava (kullanıcı isteği): World Environment'ta `autoWeather` açıkken hava mevsimin olasılıklarıyla kendiliğinden değişir; varsayılan kapalı, editörde Preview'dan izlenir, SDK 0.1.37 `setAutoWeather`. 45 sn'lik geçişte Sky Light 50 kez yakalanıyor (Derekavak GPU p95 5,8 ms), pipeline +0. Olasılık ve sürelerin ayarı kullanıcıda. [Advanced WES önerisinin](FORGE_WEBGPU_ADVANCED_WES_PLAN.md) kalanı ayrı iş.

16 Aralık 2026 — v3.16 · [PRI.3](PRI_PROCEDURAL_ROADS_PLAN.md) sürüyor: 3a–3e uygulandı (`e4ad630a`, `db0474f1`). Rastgele dünya, yerleşim olsun olmasın, kapalı ve döngülü yol ağıyla kuruluyor. `roads` / `exits` seçeneği kalktı. 36 dünyada ağ sorunu 0, ilgili 514 test geçti. Sırada yol aşaması (3f), referans dünyalar ve görsel kabul (3g) var.

16 Aralık 2026 — v3.15 · World Builder gölleri doğal çanaklara yerleşiyor (`77277e08`, görsel kabul): 2 km yüksek dağ ve kıyıda 8 tohumda 16 / 16 göl. Üretilen 108 göl oyunun göl çözücüsünde doldu, taşan yok. 1 km dünyada nehir ve göl sayısı birer taneyle sınırlı (`d83b67fb`). Sırada ayrı iş olarak şelale var (`course.falls`).

16 Aralık 2026 — v3.14 · World Builder nehirleri araziden türetiliyor (`e818636d`, görsel kabul): kabartma sudan bağımsız, nehir bitmiş zemini izleyerek iniyor, dik inişler `course.falls` olarak işaretli. Şelalenin mesh'i ve görünümü ayrı iş. Sırada göllerin doğal çanağa yerleşmesi var.

16 Aralık 2026 — v3.13 · [PSL.4](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) görsel kabulle kapandı. Kalan iki temel çakışması ve bir yanlış giriş kaydı çözüldü (`6a7dd9aa`). 24 dünyada sahne sorunu 0, ilgili 323 test geçti. Sırada PSL.5 mahalle ve hane kapasitesi var.

16 Aralık 2026 — v3.12 · [PSL.4](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) uygulandı (`d2794622`, `4afe268b`, `5f59fb4b`, `c0988f22`, `9dfe90a1`): giriş basamakları, merdivenli yaya yolları, Farmland örtüsünde tarım terasları ve parselle sınırlı ağaç temizliği. 24 dünyada iki temel çakışması ve bir giriş basamağı kaldı. İlgili 591 test geçti. Görsel kabul açık.

15 Aralık 2026 — v3.11 · [PRI.2](PRI_PROCEDURAL_ROADS_PLAN.md) görsel kabulle kapandı (`e6e69695`, `a0606969`). Tarifli yolun çizimi ve çarpışması son araziye oturuyor. L01 gerçek WebGPU'da incelendi, `LocalBase` v2 üretimi aynı baytları verdi. Sırada PRI.3 yol ağı var.

15 Aralık 2026 — v3.10 · [PSL.3](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) (`c75f3f66`) eğimli arazide yol bağlantılarını ve geniş firketeleri uyguladı. Dağ ve tepe referansındaki altı yaklaşım yolu kendi sınıfının dönüş yarıçapını karşıladı. Eski vadi senaryosunda iki parsel kontrolü düzeltildi. İlgili 53 test geçti. Kullanıcı görsel sonucu ve genişleyen firketelerde sürüşü onayladı. Sırada PSL.4 parsel, bina ve teraslar var.

14 Aralık 2026 — v3.09 · Kullanıcı PSL.1R doğal zemin sonucunu onayladı. Nüfus varsayılanları (`7f4f5a49`) mezra, köy ve kasabada sırasıyla 24, 75 ve 180 kişiye indirildi. Önceki çekimler eski nüfuslara aittir. Sırada PSL.2 topoğrafya ve otomatik plan seçimi var.

14 Aralık 2026 — v3.08 · PSL.1 görsel kabul almadı. PSL.1R (`15bfef83`) yerleşim yumuşatmasını ve yol kılavuzunun dağ rölyefine etkisini kaldırdı. Dağda yol ve temel geçişleri dışında kot değişmedi. Dört dünya için görsel kabul bekleniyor. PSL.2 başlamadı. PRI-K16 ve PSL kararları arazi öncelikli üretime göre güncellendi. City PSL.7 kapsamında.

14 Aralık 2026 — v3.07 · [PSL.0–1](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md#ilerleme-kaydı) (`6af1533c`). Yerleşimler makro rölyefte puanlanıyor, zemin yerel kota yumuşatılıyor. Altı hedef yerleşimde iki kot farkı ölçüsü de en az %30 azaldı. Vadide yüksek kalan pay arttı. Dağdaki yol–pad kesişimleri ve sığmayan program kayıtta. Görsel kabul açık.

13 Aralık 2026 — v3.06 · Deney düğmeleri ve klasik mod kaldırıldı. Ortak yamaç ve yüzey işlemleri tüm biçimlere, kumul geometrisi bütün adalara uygulandı. Önceki brief sürümleri korunuyor.

13 Aralık 2026 — v3.05 · Doğal arazi ile 5.1 ve 5.2 yeni uyumlu World Builder dünyalarında varsayılan oldu. Kıyı nesneleri ve kumul bitkileri level ile birlikte hücrelere yazılır. Eski tarifler korunur. Aşama 6 ve performans kabulü açık.

13 Aralık 2026 — v3.04 · Kullanıcı Coast E ve Island L’yi onayladı. Natural Hills 91 yüzeyleriyle birlikte üç ön ayar World Builder önizlemesine, üretimine ve brief tekrarına bağlandı. Küçük sahil detayları ve kumul bitkileri sonraki işler.

13 Aralık 2026 — v3.03 · Aşama 4’te E onaylandı. [Aşama 5](../research/worldbuilder-naturalness/COAST_1203.md) kumlu Coast ile kayalık Island burnuna ayrıldı. Deneyler geçici kopyalarda, görsel karar açık.

13 Aralık 2026 — v3.02 · Hills 91 ve Coast 1203 başlangıç kaydı tamamlandı. Hills 91 yamacı görsel onay aldı, kaya, boya ve örtü şimdilik kabul edildi. Standart üretim değişmeden [yakın zemin karşılaştırmasına](../research/worldbuilder-naturalness/HILLS_91_SURFACE.md) geçildi.

12 Aralık 2026 — v3.01 · [TGE sonrası çalışma planı](#tge-sonrası-doğal-arazi-ve-sahil) eklendi. İlk üç öncelik yamaç ve örtü, yakın zemin materyalleri ve kıyı kesitleri. İlk iş Hills 91 ve Coast 1203 için karşılaştırma kaydı. Uygulama ve görsel kabul bekliyor.

12 Aralık 2026 — v3.00: **Faz TGE kapandı** (TGE.0–TGE.7, [bölüm](#faz-tge--world-builder-jeolojisi-ve-ortak-arazi-yüzeyi)). Kullanıcı kararıyla bölüm arşive taşınmadı, iyileştirmeler sürecek. Faz dışı açık işler bölümün başında listeli.

12 Aralık 2026 — v2.99: **TGE.7 kapandı** (`506d4025`, [sonuç](#tge7-sonucu--12-aralık-2026)), kullanıcı görsel kabulü ve kararı verdi: mevcut yol sürer, yüzey önbelleği kaya ve bitki tüketicilerinde kalır, VT kurulmaz. Faz TGE'nin bütün kutuları işaretli; faz kapanışı ayrı adım.

12 Aralık 2026 — v2.98: **TGE.7 kodu ve ölçümü tamam** (`506d4025`, [sonuç](#tge7-sonucu--12-aralık-2026)). 4 km iç arazide önbellekli arazi GPU kazandırmadı ve yakında yumuşadı; öneri mevcut yolu sürdürmek, VT kurmamak. Kutu kullanıcının görsel kabulüyle kapanacak.

12 Aralık 2026 — v2.97: **TGE.6 kapandı** (`2bfb9107`, [sonuç](#tge6-sonucu--12-aralık-2026)), kullanıcı görsel kabulü verdi. Jeolojinin beşinci sürümü Coast kıyısında falez, kaya platformu ve koy kurar; Landscape'e üretim analizini gösteren Geology görünümü geldi. Fazda koşullu TGE.7 kaldı.

11 Aralık 2026 — v2.96: **TGE.5 kapandı** (`585d882b`, `4e02c5f1`, [sonuç](#tge5-sonucu--11-aralık-2026)), kullanıcı görsel kabulü verdi. Dört kaya ailesi jeolojinin dördüncü sürümünde. Sırada TGE.6.

11 Aralık 2026 — v2.95: **TGE.4 kapandı** (`d7e36237`, [sonuç](#tge4-sonucu--11-aralık-2026)), kullanıcı görsel kabulü verdi. Yalnız termal erozyon girdi; hidrolik ölçüldü, alınmadı. Sırada TGE.5.

10 Aralık 2026 — v2.94: **TGE.2 kapandı** ([sonuç](#tge2-sonucu--10-aralık-2026)), kullanıcı görsel kabulü verdi. Sırada TGE.4.

10 Aralık 2026 — v2.93: **TGE.2'nin kodu tamam** (`14e22213`, `59eb6c0d`, `cdd58c2b`, [sonuç](#tge2-sonucu--10-aralık-2026)). Kutu kullanıcının görsel kabulüyle kapanacak.

10 Aralık 2026 — v2.92: **TGE.3 kapandı** ([sonuç](#tge3-sonucu--10-aralık-2026)), kullanıcı görsel kabulü verdi. TGE.2 başladı.

10 Aralık 2026 — v2.91: **TGE.3'ün kodu tamam** (`fce74432`, [sonuç](#tge3-sonucu--10-aralık-2026)). Jeolojinin ikinci sürümü çıplak araziye katmanlı seki ve birleşen yarıntı ağı oyar. İlk tasarım (tek tek elips seki ve tekil yarıntı) doğal görünmediği için değiştirildi. Kutu kullanıcının görsel kabulüyle kapanacak.

10 Aralık 2026 — v2.90: **TGE.1 kapandı** ([sonuç](#tge1-sonucu--10-aralık-2026)). Jeoloji profili sözleşmesi ve yüzey sorgusu `a6123a39` ile girmişti; kapanışta arazi taşınınca jeolojinin yerinde kalması düzeltildi (`eda84b08`). Kullanıcı kararıyla TGE.2'den önce TGE.3 yapılıyor.

8 Aralık 2026 — v2.85: **P0 regresyon kapsamı** ([belge §11](FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md)). `measure:lod-hitch`'e LOD'lu tek üretilmiş kaya (foliage batch'i, host kuyruğunda ısınır): beş koşu, 15 soğuk rota, senkron pipeline / modül / kaynak 0, soğuk p99 8,6–19,6 ms; 25 ms'yi aşan seyrek kareler sıcak rotalarda da var, ilk kullanım değil. `measure:forest`: mevsim geçişlerinde pipeline +0; hücre döngüleri ışınlanma ve dönüşte gerçek kare aralıklarını ve uzun karelerin LoAF betiklerini kaydeder. Işınlanmada uzaklaşma karesi 107–157 → 18,8–35,7 ms: aynı karede ayrılan her terrain tile'ı hâlâ yüklü komşularını baştan yüklüyordu (`terrainView.ts`, dikiş tazelemesi sonraki `update`'te tekil; birim testi). Bellek (P0 öncesi `0177214` ile aynı ölçüm): orman 453,7 → 470,7 MiB, fark kameranın ulaşmadığı LOD'ların artık önceden yüklenen geometri ve dokusu; döngülerde sızıntı yok. `smoke:render` WebGL2 açılışlarında ara sıra kalıcı yükleme ekranı: ısınma sürerken atılan foliage batch'inin programı silinince three WebGL2'de bağlantı durumunu sonsuza dek yokluyor; batch'ler artık ısınmaları bitene dek atılmıyor, host 60 sn'de bitmeyen ısınmayı uyarıyla geçer (derleme sürerken kuyruğu bırakmak iki `compileAsync`'i çakıştırıp yanlış MRT pipeline'ı üretti, reddedildi). `frameTurn` gizli sayfada beklemez. Kapılar: `gate`, `smoke:render` 67 / 67, `smoke:editor:webgpu` 124 / 124. Açık: ışınlanma sonrası ilk dönüşte tek betik dışı uzun kare, tek büyük model ayrıştırması, üretim build'inde kare ölçümü yok. Kod `f1b65f5`. Kullanıcı görsel kabulüyle P0 kapandı (2026-12-08); PG3b'nin ön koşulu sağlandı (bitki planı v0.28).

8 Aralık 2026 — v2.84: **P0 ilk kullanım LOD takılması** ([belge](FORGE_WEBGPU_P0_LOD_STUTTER_ELIMINATION.md)). Ölçüm: yeni `measure:lod-hitch` (tek ağaç, 420 → 3 m, soğuk / sıcak) ve `measure:world-builder`'ın takılma atfı (kare başına pipeline, kaynak, yükleme, Long Animation Frames). Kanıtlanan kök nedenler ve düzeltmeler: ısınma kuyruğu kameranın göremediği LOD'ları atlıyordu (host artık bütün LOD'ları zorla derliyor, batch derlenene dek sahneden ayrık); cull compute pipeline'ları ilk dispatch'te senkron derleniyordu (`compileComputeAsync`); three ön derlemede gölge geçişini atlıyor (`shadowWarmup.ts`, three'nin gölge önbellek anahtarıyla birebir); Dawn'ın indirect çizim doğrulama shader'ı ilk indirect çizimde 32 ms derleniyordu (`indirectPrimer.ts`, host açılışında); GPU güdümlü batch büyümesi görünümleri baştan kuruyordu (artık storage node'lar yeni buffer'a bağlanıyor); tür başına sayılar shader sabitiydi (LOD, impostor yarıçapı / kare sayısı / eşik, dal tonu, UV tekrarı artık uniform: uçuşta yeni render pipeline 146 → 31); editör akışında hücre başına bütün level'ın hücre ataması ve HLOD hash'i (artık yalnız değişen hücreler, hücreler kare başına bir), model ayrıştırma kare bütçesinde (`frameTurn.ts`). Sonuç: tek ağaç rotalarında en kötü kare high 269 → 21,8 ms, low 370 → 10,5 ms, rotada senkron pipeline 0. World Builder 1 km editör uçuşu (45 sn, son iki koşu): >50 ms kare 16 → 2–3, >100 ms 7 → 0, en kötü 416,8 → 50,2–83,4 ms, donma 2.040 → 100–234 ms; p99 33 ms civarında oynuyor (18,9–33,1). Kalan: tek parça büyük model ayrıştırması (~32 ms), açılış / Play yüklemesi (kapsam dışı). Kapılar: typecheck, katmanlar, birim testleri, `smoke:editor` 124/124, `gpuCulling` (büyüme sonrası CPU referansı), `foliageFar`, `surfaceWeather`. P0 kullanıcı görsel kabulüyle kapanır; PG3b ondan sonra (bitki planı v0.27).

5 Aralık 2026 — v2.83: 8h hasar editörü (`5564b5f`) kullanıcı görsel kabulüyle kapandı. İki gerçek WebGPU senaryosunda Deformable kaydetme ve yeniden açma ile Fracture bake'in Play'de kullanılması doğrulandı. [8h arşiv kaydı](../archive/PHASE_8.md#8h-hasar-editörü).

5 Aralık 2026 — v2.82: Kullanıcı Faz W ve Faz 8 için beklenen tüm görsel kabulleri onayladı. 4 Aralık tarihli W9 ve 8j WebGPU sonuçlarıyla iki faz kapandı. 8h hasar editörü açık takip işi olarak planda kaldı. Islak zemin, kar desteği ve tekerlek dalgası iyileştirmeleri `b16b892` ile kaydedildi. [Faz W](../archive/PHASE_W.md) · [Faz 8](../archive/PHASE_8.md)

4 Aralık 2026 — v2.81: 8i (`950a642`) tamamlandı. Doruk K-180 farları ve sözleşmesi, Offroad yan birikintisi ile canlı hava koşulları bağlandı. Sonraki adım W9 / 8j ortak koşusu.

4 Aralık 2026 — v2.80: F8-P (`a4b61fb`) uygulandı. Birikinti teker temasından canlı halkalar alıyor. Sıradaki adım 8i araç içeriği.

4 Aralık 2026 — v2.79: 8c kodu commit'lendi (`0e5fb7c`). Oyun kaydından kar ve kar izinin geri geldiği doğrulandı. Sonraki adım F8-P.

4 Aralık 2026 — v2.78: W8 (`24f9983`) uygulandı, HV-13 odaklı testleri geçti. 8c, aynı temasın yerel kar derinliği ve taban profiliyle yağan kar izini ve işaretli sanal zemin ofsetini kuracak.

4 Aralık 2026 — v2.77: Kullanıcı kararıyla `Ridgebound-WebGPU-Pilot` iptal edildi ve bekleyen işlerden çıkarıldı (K8).

4 Aralık 2026 — v2.74: Faz 6 envanteri kabul edildi (A 1.020 / 1.021, Faz 6'ya ertelenmiş satır 0). Genel kullanıcı kabulü 3 Aralık 2026. Birikintide tekerlek dalgası bağlantısı Faz 8'e ertelendi (F8-P). Faz 6 kapısı SDK anlık görüntüsü denetiminde durdu, yeni koşu ayrı oturumda.

3 Aralık 2026 — TGE.0 tamamlandı. İki 1 km World Builder dünyası aynı brief'ten yeniden üretildi. Örtülü ve çıplak görünümler için 12 aday görüntü ve dört gerçek WebGPU rota kaydı alındı. Sonraki adım TGE.1'in brief ve yüzey sorgusu sözleşmesidir. [TGE.0 referans ölçümü](#tge0-referans-ölçümü--3-aralık-2026)

2 Aralık 2026'da PLE-04 commit'lendi (`6b0e84d`, `af08427`) ve kullanıcı görsel olarak kabul etti; PLE-04 kapandı. Göllerde yüzen nilüfer ve su mercimeği: yapraklar suyun kendi dalgasını aynı fazda izliyor, uzakta dalga tepesinde duruyor (TRAA parıltısı yok); profilin Open Water değeri yüzen katmanların yoğunluğunu sınırlıyor. Su çizim kodu değişmedi. Sırada PLE-05. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md#ple-04--nilüfer-ve-serbest-yüzen-bitkiler)

2 Aralık 2026'da kullanıcı PLE-11'i görsel olarak kabul etti; PLE-11 kapandı (`e7749e4`). Göl ve okyanus ortak bir kıyı dalgası kullanıyor: su çekilip ıslaklık bandına kadar yükseliyor, geride sönen köpük bırakıyor; köpük kıyıya akıyor, kostik dalgayla git gel yapıyor. Aynı gün okyanus yüklenince arazinin kaybolması düzeltildi: göl + nehir + okyanus yanındaki arazi 18 doku örnekliyordu (WebGPU varsayılanı 16). Renderer adaptörün doku sınırını istiyor (`b7ea417`), bütün su verisi dünya başına tek dokuda (`5eef7aa`, arazi 15 doku), editörün ilk çerçevelemesi okyanus ızgarasını saymıyor (`d009ccb`), okyanusun planar yakalaması kırılan suları gizliyor. Push öncesinde `smoke:render` ve ekosistemsiz su referanslarının yeniden çekimi. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md#ple-11--kıyı-suyu-hareketi-kostik-köpük-ve-kıyı-dalgası)

2 Aralık 2026'da kullanıcı PLE-06b sonrası göl ve su görünümünü onayladı: planar yansıma varsayılan, 50 ms yakalama aralığı, okyanus yansımasının su düzleminde kırpılması, World Builder göl / nehir / okyanus yansıması, yuvarlak ada kıyısı. Aynı gün 46 commit push edildi (`f8366fa..808b15e`): `npm run gate`, `smoke:render` (67) ve `smoke:editor:webgpu` (114) geçti; kapıda iki test düzeltildi (yeni level şablonu beklentileri `4a0ed02`, ada gölü testi boyuta bölündü `808b15e`).

2 Aralık 2026'da PLE-06a commit'lendi (`7e54670`): göl dibi yüzeyi. Göl, kapsadığı terrain'in birkaç cm üstünde ayrı bir örgü alıyor; cobble, dalgalı kum, tortu ve çakıl derinliğe, kıyı mesafesine, korunaklılığa ve eğime göre karışıyor. Kenar su çizgisinin hemen altında düzensiz biter, kostik ve ıslaklık terrain'le aynı yoldan gelir. Teknik kapı geçti: terrain LOD'u dibi delmiyor, kıyı ve açık su değişmedi, GPU payı +0,33–0,39 ms, kare CPU'su değişmedi. Görsel kabul kullanıcıda. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md#ple-06a--göl-dibi-yüzeyi)

2 Aralık 2026'da World Builder okyanus kıyısı commit'lendi: örtülerin `beach` katmanı ve beyaz kum materyali `M_SeabedSand` (kumsal ve deniz tabanı), sığ okyanusta dipten gelen ışığın su sütunuyla süzülmesi, okyanusun görünmemesine yol açan 17 doku hatasının düzeltilmesi (okyanus yağış siperini almaz). Kumun gri-mavi görünmesi materyalden değil sahnenin ışık dengesinden: pozlama Forge kuralıyla ×0,2, L02'de güneş 2 ve Sky Light 1 iken kuma güneş katkısı gökyüzü ışığının gerisinde kalıyor; ayar kullanıcıda.

2 Aralık 2026'da kullanıcı PLE-03'ü (kayalar, taşlar ve doğal kümelenme) görsel olarak kabul etti; PLE-03 kapandı. Sırada PLE-06a, göl dibi yüzeyi. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md)

2 Aralık 2026'da GPU güdümlü batch'ler boş çizimleri atlamaya başladı (örnek karoları, `render/gpu/instanceTiles.ts`): örnek alamayacak LOD'un çizimi CPU'da elenir. Göl sahnesinde kare CPU'su 28 → 18 ms, draw 1.046 → 552; PLE-03'ün 13 kaya türünün payı +5 / +3 ms'den +1,6 / +1,1 ms'ye indi. Render smoke'u geçti. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md#ple-03--kayalar-taşlar-ve-doğal-kümelenme)

2 Aralık 2026'da PLE-03 revizyonu commit'lendi: kayalar göl başına bir iki noktada irili ufaklı topluluklar halinde (küme `packing`), ana hatlarının en alçak zeminine oturup gömülüyor, LakeBoulder suyla aşınmış ve yassı. Teknik kapı geçti, bütçe PLE-03 düzeyinde; görsel kabul kullanıcıda. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md#ple-03-revizyonu-kaya-toplulukları)

1 Aralık 2026'da PLE-02 commit'lendi (`8f7b606`): göl kıyısı ve sığ su için altı bitki üreticisi, Temperate Forest Lake profilinin kıyı katmanları ve örnek başına rüzgâr fazı. Teknik kapı geçti; kullanıcı aynı gün görsel olarak kabul etti, PLE-02 kapandı. World Builder gölleri örtünün profilini kendiliğinden alır (`68bd1a9`). [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md)

1 Aralık 2026'da PLE-03 commit'lendi (`8f8a4a2`): kıyı kayaları ve çakıl öbekleri, küme çapası (büyük kaya önce, küçükler çevresinde ve dışında), foliage çarpışması (K-PLE-4) ve su çizgisinde yosun bandı. Teknik kapı geçti; GPU payı gürültü düzeyinde, kare CPU'su 13 yeni türle +5 / +3 ms. Görsel kabul kullanıcıda. [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md#ple-03--kayalar-taşlar-ve-doğal-kümelenme)

1 Aralık 2026'da kullanıcı Faz 7'nin göl görünümünü kabul etti (`a927691`); göl kutusu kapandı. Faz 7 kapısının diğer kalemleri 2 Aralık 2026'da kabul edilerek kapandı. Aynı gün göller için prosedürel ekosistem planı açıldı ve ilk dilimleri commit'lendi: su alanı, su bantlı foliage kuralları, `forge.lakeEcosystem` (`81f96c7`) ve World Builder göllerine sığ kıyı rafı (`322729d`). [PLE planı](PLE_PROCEDURAL_LAKE_ECOSYSTEM_PLAN.md)

30 Kasım 2026'da kullanıcı üç su türünün görsel kalitesini yetersiz buldu ve Forge gölünü referans seçti. [Göl analizi ve uygulama sırası](../archive/PHASE_7.md#göl-görünümü--forge-referansı-ve-çalışma-planı) kaydedildi. İlk iş eşlenmiş referans çekimi.

30 Kasım 2026'da Faz 7'nin su ve planar yansımaları uygulandı. 23 Forge A kontrolü taşındı. Kaydet, yeniden aç ve Play akışı WebGPU ile açık WebGL2 test kipinde geçti. Chrome ve Edge üretim paketinde üç su türünü WebGPU ile çizdi. Island P3'te ek GPU p95 1,31 ms ölçüldü. [Faz 7 görsel kabulü](../archive/PHASE_7.md) 2 Aralık 2026'da verildi.

29 Kasım 2026'da PG8.2'de yonca, sarı kır çiçeği ve başak tarifleri ve editörün WebGPU doğrulaması tamamlandı (`2a4373e`). [PG8 planı](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md#pg82--yonca-sarı-kır-çiçeği-ve-başak-üretimi)

29 Kasım 2026'da PG8.3 Meadow bitkilerini normal World Builder üretimine bağladı (`48bd58f`). Aynı brief ve tohumla 94 dosya eşleşti. İkinci tohum zemin desenini değiştirdi. [PG8 planı](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md#pg83--karışımı-world-builder-üretimine-bağlama)

29 Kasım 2026'da PG8.4'ün üç poz ve 63 m kamera rotası karşılaştırması gerçek WebGPU'da alındı. Kullanıcı görsel kabulü 2 Aralık 2026'da verildi. [PG8 ölçüm kaydı](../research/pg8/webgpu-meadow.json)

30 Kasım 2026'da PG8.5a–d altı çiçek öbeği ailesini dört örtüye bağladı. Meadow geniş başak kümelerinde çimeni seyreltiyor. Farmland olgun ve genç ekinleri tarla boyasından üretiyor. [PG8.5 adımları](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md#pg85--bitki-öbekleri-geniş-desenler-ve-tarla-ekinleri)

PG8.5e, `World_3` ve `PG8_farmland` sahnelerinde önce ve sonra üçer pozu gerçek WebGPU'da ölçtü (`05a075c`). İki sürümde arazi dosyaları eşleşti. Kullanıcı performans eşiğini ve görsel kabulü 2 Aralık 2026'da onayladı. [PG8.5 ölçüm kaydı](../research/pg8/webgpu-pg85.json)

8 Aralık 2026 — v2.86: **PG8.5f kapandı.** Yapraklı tabanı olan çiçek öbekleri, tek türlü kümeler ve çimen seyrelmesi `2f53aff8` ile eklendi. Çayır ve tarla üçer pozda gerçek WebGPU ile karşılaştırıldı. Belirgin GPU süresi artışı görülen iki poz tekrarlandı. Çayır vadi medyanı tekrarda 0,131 ms arttı, tarla yürüyüş medyanı eşleşti. Kullanıcı görsel kabulü verdi. [PG8.5f ölçümü ve kabulü](PG8_PROCEDURAL_MEADOW_GROUND_COVER_PLAN.md#pg85f-webgpu-ölçümü-ve-görsel-kabul)

| Tarih | Sürüm | Ne oldu |
|---|---|---|
| 2026-11-10 | v0.4 | Plan ve mimari rapor Forge'dan bu depoya taşındı; A1–A9 karara bağlandı; Faz 1 ∥ 2a, cut-over 2b'ye kaydı (`137dbc3`) |
| 2026-11-10 | v0.5 | K2, K4–K9 karara bağlandı (`f87bef1`) |
| 2026-11-10 | v0.6 | Belge incelemesi: tutarsızlıklar düzeltildi; açık kararlar K10–K11, A10–A11 eklendi; Faz 0 / 1 / 2a / 2b / 3 / 4 / 6 / 8 kutuları genişledi; Faz 5 5a–5d'ye bölündü. Kod yok, hiçbir faz başlamadı (`3d25f5e`) |
| 2026-11-10 | v0.7 | K10, K11, A10, A11 karara bağlandı (dördü de öneri); bütün kararlar kapalı (`b0b8f6f`) |
| 2026-11-10 | v0.7 | Faz 2a başladı: depo iskeleti (Vite 7, TypeScript 5.9 strict, three 0.187.0, Rapier 0.19.3, Vitest 5), katman denetimi + öz-testi, dosya boyutu bütçesi, `npm run gate`, CI, `CLAUDE.md`, `AGENTS.md`; ilk çekirdek modül `src/core/id.ts`. Kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a çekirdek kutusu kapandı (`0b1bce0` … `67add88` ve JSON Schema commit'i): göreli import'lar depo genelinde `.ts` uzantılı + `verify:node-load`; `feature.ts` editörü anmaz (yeni katman kuralı `feature-does-not-name-editor`); şema DSL'i, tek normalize, geçiş zinciri, şema kaydı + `defineFeature`, `forge.level/1` + `forge.actorClass/1`, Details form tanımı, JSON Schema. Mimari rapora 2a kararları işlendi: tam yazım, yanlış tip kuralı, override kuralı v1. 215 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a asset modeli kutusu kapandı (`d2c96c6` … `5098d05`): DSL'e metin alan türü; asset türleri ve `registerAssetType`; `forge.assetMeta/1` (tür + lisans + kaynak zorunlu, D16); saf asset dizini (kimlik, şemadan yürüyen referanslar, ters dizin, bütünlük, `planDelete`, dizinden `ClassResolver`); `tools/assets` taraması, `.forge-cache` önbelleği, `verify:assets` gate'te; `src-no-node-builtins` kuralı. Mimari §4.4'teki açık soru kapandı: override sürüm etiketi + kısmi veri geçiş sözleşmesi. Mimari rapor v0.5. 286 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a hücre veri modeli kutusu kapandı (`87821dd` … `bb91a59`): `settings.cellSize` + `spatiallyLoaded`; ızgara ve hücre ataması; `forge.levelCell/1` + `forge.levelCells/1`; split / merge, kayıt planı ve kanonik metin; asset dizininde level klasörleri ve dosyalar arası bütünlük; `tools/assets` revizyon denetimi. Mimari rapor v0.6. 383 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a ölçek ölçümü kapandı (`239abc9` … `f60f79a`): `npm run bench:level` (sabit tohumlu 50.000 aktörlük level, S1–S7), eşikler ölçümden önce yazıldı (`1bd2e6b`). İlk koşuda S1 / S3 / S4 aştı; sebep uygulama (O(hücre × aktör) bölme, aktör kopyaları), biçim değil; düzeltmeden sonra hepsi eşik içinde. Mimari §4.4 ölçek çarelerine gerek yok. Ölçümde bulunan kayıp hatası (yanlış hücredeki aktör) düzeltildi. 390 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a kayıt servisi kutusu kapandı (`c89cbfc` … `51bc7e7`): proje yolu + yazma politikası, günlüklü atomik çok dosyalı kayıt (çökme testli), sunucunun kurduğu level dizini, dosya başına temel revizyon (409), sunucuda şema doğrulaması ve kanonik yazım (422), ikili sahneleme, `/__forge/` uçları + localhost / CSRF koruması, `src/core/edit` düzenleme modeli ve kayıt istemcisi, uçtan uca test. Mimari rapor v0.7. 457 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a uygulama kabuğu kutusu kapandı (`2dc5dba` … `5f2e762`): alt sistem / servis sözleşmesi çekirdekte, World (yaşam döngüsü, tick grupları, bileşen dizini, iki World yalıtım testi), sahne kurucu, Height Fog alt sistemi ve uçtan uca test, oyun modülü host'u, renderer'sız boot ekranı, `main.ts` boot eder. Mimari rapor v0.8. 486 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a oyun projesi sözleşmesi kutusu kapandı (`2d6700c` … `6ccac78` ve kabul testi): `forge.project/1`, `@forge/sdk` 0.1.0 + changelog + API anlık görüntüsü kapısı, `forge check|dev`, dev server'da proje seçimi / salt okunur örnekler / kimlik, `samples/starter`, `create-project`, `check:projects` (gate'te, başsız açılış). İskeletin kabul testi kutusu da kapandı. Mimari rapor v0.9. 526 test, kapı yeşil |
| 2026-11-10 | v0.7 | Faz 2a depo düzeni kutusu kapandı (`790e769` … `7b85e38`): manifestte `contentPacks`, etiketli içerik kökleri (`engine:`), motor içeriği ve paketler proje dizininde salt okunur, bilinmeyen paket `forge check`'te hata, `verify:assets`'te paket bağımlılık yönü, `content/engine/` + starter paketi (Height Fog sınıfı) ve `samples/starter` onu kullanır. Mimari rapor v1.0. 534 test, kapı yeşil |
| 2026-11-11 | v0.8 | Faz 2a kapandı: belge kutuları (`docs/architecture/ARCHITECTURE.md` rapordan kısa harita, `docs/PORT_LOG.md` iskeleti, plan belgesi düzeni `CLAUDE.md`'de: tek ana plan, faz kapanınca `docs/archive/` + `INDEX.md`). Dist doğrulaması ve alt dizin yayını testi Faz 4'e taşındı (kullanıcı kararı). 2a ayrıntısı `docs/archive/PHASE_2A.md`'de. Mimari rapor v1.1 |
| 2026-11-11 | v0.8 | Faz 0 özellik envanteri kutusu kapandı (`e2c20e6` … `a77587a` ve bu commit): `docs/PORT_LOG.md` §1, Forge `b3fa0c1a`'dan 234 satır (A–H), her satırda faz ya da "taşınmaz"; planda adı geçmeyen 27 satırın fazı kullanıcı onayıyla. CI `a77587a`'ya kadar yeşil (kullanıcı teyidi). 534 test, kapı yeşil |
| 2026-11-11 | v0.8 | Faz 0 referans sahneler kutusu kapandı: depo dışı referans projesi (`Games/ForgeReference`), dört sahne (OpenWorldTest, Island, WbPilotValley, Derekavak kopyası), sahne başına üç sabit poz; aday görüntüler R1'de gerçek WebGL'de alındı, kullanıcı onayladı |
| 2026-11-11 | v0.8 | Faz 0 WebGL baseline kutusu kapandı: 4 sahne × 3 poz × high / ultra × 1080p / 1440p, 96 koşu, sınırsız kare hızı, adaptif kapalı; kare (1/fps), p95, GPU, draw call, üçgen; soğuk / sıcak yükleme ayrı ölçüldü. Derekavak GPU'ya bağlı (~15–17 ms, ~1.800 draw call), Island CPU'ya bağlı (~6 ms) |
| 2026-11-11 | v0.9 | Faz 0 kapandı: GO ölçüt sayıları G1–G9 Faz 1'e yazıldı (kullanıcı onayı, öneri olduğu gibi: G2 Balanced 1080p ortalama ≤ 14 / p95 ≤ 16,6 ms, G5 draw call ≤ WebGL'in %50'si, G6 Derekavak CPU ≤ 6 ms…); Faz 0 ayrıntısı `docs/archive/PHASE_0.md`'ye taşındı |
| 2026-11-11 | v0.9 | Faz 1 başladı: spike yeri Forge `spikes/webgpu/` (kullanıcı kararı; `CLAUDE.md` istisnası `6ba3b26`). S1 Boot kapandı (Forge `517961b1`): gerçek WebGPU, çekirdek kip, NVIDIA Ampere, timestamp query çalışıyor, sınırsız kare hızı açılıyor |
| 2026-11-11 | v0.9 | Faz 1 S2 Terrain ölçüldü (Forge `6818d201` … `4cc0d5b9`): CDLOD terrain'in TSL karşılığı, `high` gölgesi, sky + sis. G8: tam çözünürlüklü bölgede fark ≤ 4,9 mm; morph bandı ve ötesinde CDLOD'un kendi sapması (≤ 2,2 m), ölçütün yorumu kullanıcı kararında. G1 (yalnız terrainli WebGL kopyalarına karşı): 18 / 18 geçer, kare oranı 0,26–0,86. Faz 0 baseline'ının navmesh hata ayıklama çiziminden etkilenmediği A/B ile doğrulandı |
| 2026-11-11 | v0.9 | S2 kapandı: G8 kullanıcı kararıyla tam çözünürlüklü bölgeye uygulanır (≤ 4,9 mm, geçer); GO tablosundaki G8 satırı buna göre netleşti |
| 2026-11-11 | v0.9 | Faz 1 S3 Pipeline ölçüldü (Forge `33c0c00d` … `407720e1`): tek `RenderPipeline`, MRT → GTAO / SSGI / SSR → TRAA → bloom; efekt maliyeti 3 sahne × 3 poz × 1080p / 1440p. 1080p medyan: GTAO 1,6, TRAA 0,4, bloom 0,1, SSR 6,2 (üst sınır), SSGI 7,3 ms; yarım çözünürlükte SSR 1,1, SSGI 2,0, GTAO 0,5 ms. Balanced adayı (TRAA + GTAO + bloom) terrain-only kare ≤ 4,4 ms (1080p) / ≤ 7,2 ms (1440p). Beş MRT hedefi WebGPU'nun varsayılan renk eki sınırını (32 bayt) aşıyor. Balanced profil kararı kullanıcıda. CI `f2b29cf`, `0519c3b`, `4ed6381` (Forge `517961b1` … `4cc0d5b9`) yeşil (kullanıcı teyidi) |
| 2026-11-11 | v0.9 | S3 kapandı (Forge `e0e64051`, `a4286990`): Balanced = TRAA + GTAO + bloom (level yazmışsa) + SSR yarım çözünürlük (level seçmişse); Cinematic SSGI + SSR tam (kullanıcı kararı). G2 / G3 terrain-only geçer: en kötü Derekavak P2, SSR açık 1080p 5,5 / p95 6,4 ms, 1440p 9,7 / p95 10,6 ms; kesin okuma S4'te. Yansıma kararı: genel yansıma SSR (Post Process `reflection: off \| ssr`, Faz 3), düz yüzeyler planar (Faz 7), sphere reflection capture taşınmaz (PORT_LOG INV-D12, G09). S4'e planar yansıma ölçümü eklendi (rapor) |
| 2026-11-11 | v0.9 | Faz 1 S4 ölçüldü (Forge `2a135526` … `46986836`): Derekavak ve WbPilotValley'nin gerçek içeriği Forge'un yükleme kurallarıyla (cell'ler, materyal slotları, bellekteki tile'larla foliage halkası, uzak billboard'lar); içerik WebGL'le sayılarak doğrulandı. G1 6 / 6 (kare oranı 0,54–0,68), G2 / G3 kesin (≤ 6,83 / ≤ 11,51 ms), G5 (327 / 212), G7 geçer; G6 render gönderimi 3,9 ms (sınır 3) aşar, foliage draw call'ları toplanınca 2,2 ms. G5 tabanı eşdeğer kopyaya göre (kullanıcı kararı). G9 ve GO / NO-GO kullanıcıda |
| 2026-11-11 | v0.9 | Faz 1 GO (kullanıcı kararı, koşullu): WebGPU yolu sürer, K10'un NO-GO yolu kapanır. Koşul: GPU güdümlü foliage bütün türlerde ve gölge kaskatlarında zorunlu (5c), G6 render gönderimi 5c kapısında yeniden ölçülür. Risk tablosu S4 sonuçlarıyla güncellendi |
| 2026-11-11 | v0.9 | S5 yapılmadı (kullanıcı kararı): `LightProbeGrid` ve `ClusteredLighting` Faz 9'da ölçülür; probe verisinin hücre formatındaki yeri 5b tasarımında |
| 2026-11-11 | v0.9 | Faz 1 kapandı (GO, koşullu): ayrıntı `docs/archive/PHASE_1.md`'ye taşındı; planda özet, koşul 5c'de |
| 2026-11-11 | v0.9 | Faz 2b başladı, cut-over: Forge `forge-webgl-final` = `04b5fb23` (bakım modu notu `CLAUDE.md` / `README.md` / `AGENTS.md`); Forge WebGL'de bundan sonra yalnız hata düzeltmesi, taşınmış modüle gelen düzeltme `PORT_LOG` §3'e. Envanter farkı yok |
| 2026-11-11 | v0.9 | 2b test sınıflaması kapandı: `npm run port:forge-tests` (TypeScript AST, değer düzeyinde ve sözcüksel kapsamlı ulaşım), 2.588 kontrol yeri → A algoritma 1.010 (kapı paydası), M eski model 959, R render 619; satırlar `docs/port/forge-engine-tests.tsv`, özet `PORT_LOG` §2.1 |
| 2026-11-11 | v0.9 | 2b Kenney kararı (kullanıcı): bu projede Kenney / Quaternius yok; dizin üreticileri ve Kenney dizini GameDesign klasörüne taşındı, Forge'dan kaldırıldı (Forge `92a709aa`); INV-H25 taşınmaz |
| 2026-11-11 | v1.0 | Ürün tezi ve kapsam ölçütü (mimari §0.0, v1.2): K12 kapsam kararları, A12 ajan düzenleme komutları ve A13 genel veri editörü Faz 4'e; 2b taşıma listesinden dialogue ve ai çıktı, ragdoll bağı kesilir; test paydası yeniden hesaplandı (`PORT_LOG` §2.1) |
| 2026-11-11 | v1.0 | 2b ilk taşıma: ses (`src/engine/audio`, `src/runtime/audio`), 37 Forge kontrolü birebir Vitest'te yeşil; `engine` DOM'suz (kullanıcı kararı; `tsconfig.tools.json` + `verify:node-load` zorlar), `src` testlerine yalnız `node:assert` (`src-tests-node-assert-only`), testler ayrı `tsconfig.tests.json`; Sound Cue D, payda 927; `port:forge-tests` taşınanı etiketle sayar (37 / 927) |
| 2026-11-11 | v1.0 | 2b: UI kütüphanesi taşındı (`src/engine/ui`, DOM kısmı `src/runtime/ui/uiDom.ts`), 50 Forge kontrolü yeşil; 5 M kontrol bırakıldı. A 87 / 927 |
| 2026-11-11 | v1.0 | 2b: input (eylem haritası, varsayılan bağlamalar; ragdoll tuşu yok), zaman kontrolü, işbirlikçi iş bölme, kare ölçümü taşındı (`src/engine/{input,time,work,perf}`), 13 kontrol yeşil. A 100 / 927 |
| 2026-11-11 | v1.0 | 2b test iskelesi (kullanıcı kararı): eski döngü `src/engine/testing/`'te, yalnız testlere açık (yeni katman kuralı + kasıtlı ihlal); Faz 6'da silinir. Perf hesabı, `inputSubsystem`, Forge alt sistem biçimi taşındı. A 118 / 927 |
| 2026-11-11 | v1.0 | 2b physics: `PhysicsSubsystem` beşe bölündü (bütçe), ragdoll çıktı, araçlar / zemin / çarpışma geldi; eski bileşen okuyucuları geçiş olarak `src/engine/legacy/` (kullanıcı kararı, yeni katman kuralı + kasıtlı ihlal). 96 kontrol yeşil; testler için `tsconfig.tests.json` üç bayrağı gevşetir. A 214 / 923 |
| 2026-11-12 | v1.0 | 2b terrain (sınıflandırma kullanıcı onayıyla): `src/engine/terrain` (34 dosya) + saf landscape algoritmaları, `src/engine/spline`, `src/engine/world` (ızgara / akış matematiği), `terrainCollider`; su Faz 7'ye, su birikintisi 5a'ya, runtime akışı 5b'ye, `worldTerrainMove` 5d / 7'ye ertelendi. 153 kontrol yeşil (terrain 150); taşıma araçlarında üç düzeltme (varsayılan değerli parametre özelliği, `checkAsync` kaydı, dinamik etiket sayımı), Vitest süre sınırı 30 sn. `heightmapPng` 3 kontrol `node:zlib` kararını bekliyor. A 367 / 923 |
| 2026-11-12 | v1.0 | 2b: `node:zlib` `src` testlerine açıldı (bağımsız referans kodlayıcı; kullanıcı kararı, `src-tests-node-assert-only` + kontrol fixture'ı); `heightmapPng` 3 kontrol yeşil. CI `d8b7891`, `8d7ab7c` yeşil (kullanıcı teyidi). A 370 / 923 |
| 2026-11-12 | v1.0 | 2b navigation: `src/engine/navigation` (Recast / Detour, döşemeli planlayıcı, ajan profili, yerel kaçınma), worker mesajlaşması `src/runtime/navigation`; `@recast-navigation/core` `0.43.1` tam sabit; `navFloorSampler` movement ile. 23 kontrol yeşil; taşıma aracı async kayıt fonksiyonlarını `await` ile çağırır. A 393 / 923 |
| 2026-11-12 | v1.0 | 2b movement: `src/engine/movement` + `animation/blendSpace` + `navFloorSampler`; hareketli platform bağı kesildi (K12), `LaunchOptions` / `TransformSink` movement'a; karakter hareketi okuyucusu legacy'ye. 76 kontrol yeşil; taşıma aracı isteğe bağlı parametre özelliğini `T | undefined` diye yazar. A 469 / 923 |
| 2026-11-12 | v1.0 | 2b behavior: koddan kayıtlı davranış + script mesajları; olay / mesaj bağlamaları kod kaydında (`BehaviorDefinition`, kullanıcı kararı, K12 satırında); referans / arayüz / dispatcher / değişken / ses bileşeni yok. `behaviorSubsystem` bütçe için bölündü (tipler `behaviorTypes`). Forge fixture'ları test köprüsünden geçer; kontrol düzeyinde D listesi (payda 922). 33 kontrol yeşil. A 502 / 922 |
| 2026-11-12 | v1.0 | 2b küçük alanlar: environment, loading, perception, vfx, perf'in kalanı; kalite profilleri / uyarlamalı kalite / donanım ipuçları / WebGL GPU timer Faz 3'e, Player Start Faz 6'ya, `lakeQuality` Faz 7'ye, `puddleWind` 5a'ya. 57 kontrol yeşil. A 559 / 922 |
| 2026-11-12 | v1.0 | 2b worldbuilder (seçenek B, kullanıcı kararı): algoritmalar + aşama üreticileri; Stage Runner / sahiplik / Dry Run / üretici sürümleri taşınmadı, köken `recipe.generatedBy`, korumalı bölgeler üst düzeyde (World Builder kapsam kutusunda). 53 kontrol yeşil, 15 D (payda 907); 58 kontrol `node:fs` kararını bekliyor. A 612 / 907 |
| 2026-11-12 | v1.0 | 2b: `node:fs` `src` testlerine açıldı (ortak test fixture'ı okumak için; kullanıcı kararı, `src-tests-node-assert-only` + kontrol fixture'ı, kasıtlı ihlal `node:child_process`'e geçti); nötr bölge profili fixture'ı `tests/engine/fixtures/`'ta, worldbuilder 58 kontrol yeşil. A 670 / 907 |
| 2026-11-12 | v1.0 | 2b `tools/world` tasarımı (kullanıcı onayı; mimari v1.3): dönüştürücü + deterministik GUID, köken `forge.worldRole.stage`'e, girdiler ve terrain GUID'li veri belgesi (tile'lar metasız parça), örtü ön ayarları `worldbuilder` paketinde. Adım 1: veri belgeleri + `forge.staticMesh` / `forge.shape` / `forge.worldRole` / `forge.terrain` şemaları (`d1a50f5`). A 670 / 907 |
| 2026-11-12 | v1.0 | 2b `tools/world` kutusu kapandı: `npm run world:random` / `world:brief` yeni level formatını kayıt servisinden yazar (`65285df`; kurulum `src/engine/worldbuilder/build`, deterministik GUID, `--force` kuralı, `worldbuilder` paketi); bekleyen World Builder kontrolleri + test dünyaları + terrain onarımı 27 kontrol (`8f29972`), D'ye düşen yol spline kontrolü yeniden yazıldı; World Builder kapsam kutusu da kapandı (köken nesnelerde). Açık 4 A: eski level belgesi 2, off-road fixture 2. A 697 / 907 |
| 2026-11-12 | v1.0 | 2b (kullanıcı kararı, CI `90b88fd` … `a16cd94` yeşil): Forge'un eski level belgesini sınayan 2 kontrol D (payda 905; `testWorld`'ün deterministiklik yarısı yeni testte), off-road test level'ı ve 2 kontrolü Faz 8'e. A 697 / 905 |
| 2026-11-12 | v1.0 | 2b physics kırılma + göçük (kullanıcı onayı): `src/engine/physics/{fracture,deformable}` three'siz algoritmalar; asset türü / bileşen / mesh senkronu / TSL / editör Faz 8. 88 kontrol yeşil (`fractureRuntime`'ın 4 R kontrolü dışarıda). Physics'te bekleyen araç içeriği 34 (içe aktarıcıyla) + runtime kabuğu 7. A 785 / 905 |
| 2026-11-12 | v1.0 | 2b içe aktarıcı tasarımı (kullanıcı kararları; mimari v1.4): şimdi çevrilen alanlar (yerleşim, arazi, hücreler, Height Fog, World Builder yan dosyaları), geri kalanı level raporunda faza bağlı; ortak çevirici `src/engine/forgeImport/`; üç yalnız-şema ikili tür `forge.model` / `forge.texture` / `forge.sound`; lisans sorumluluğu kullanıcıda, köken tablosu ve `LicenseRef-forge-unverified`; starter tohum listesinden, referans level'lar depo dışı projede. A 785 / 905 |
| 2026-11-12 | v1.0 | 2b araç kontrolleri: `surfaceResponse` 20, `vehicleDrivetrain` 13, `vehicleAssets` 1 elle taşındı (A kontroller eski room layout / actor script'e ulaşmıyor; stok GAZ-52 tanımı `tests/engine/fixtures/`'ta). A 819 / 905 |
| 2026-11-12 | v1.0 | 2b içe aktarıcı adım 2: ortak yerleşim → aktör çevirisi ve Forge level çevirisi `src/engine/forgeImport/` (World Builder `worldLevel` onu kullanır; çevrilmeyen alanlar faz tablosuyla raporlanır), yalnız-şema ikili türler `forge.model` / `forge.texture` / `forge.sound`. A 819 / 905 |
| 2026-11-12 | v1.0 | 2b içe aktarıcı adım 3: `npm run import:forge` (köken tablosu, asset planı, level raporu, yan dosyalar yeni etiketlerle, `--force` / `--dry-run`); WbPilotValley geçici projede kapıdan geçer ve World Builder'la yeniden kurulur. A 819 / 905 |
| 2026-11-12 | v1.0 | 2b içe aktarıcı adım 4a (kullanıcı kararları): starter paketi yalnız motor varsayılanlarıyla (28 asset, 21,8 MB; lisansı bilinmeyenler dahil), `import:forge --pack`. A 819 / 905 |
| 2026-11-12 | v1.0 | 2b içe aktarıcı adım 4b: depo dışı referans projesi `Games/ForgeReference/webgpu-scenes` (yerel kayıtlı): 7 referans level kullandıkları asset'lerle, asset dizini 0 sorun; paylaşılan yan dosya bir kez yazılır. A 819 / 905 |
| 2026-11-12 | v1.0 | 2b içe aktarıcı ve kabulü kutuları kapandı: `import:forge --compare` (`f1851bc`), yedi referans level'da sayımlar eşit, hücre farkları açıklamalı (bölümlenmemiş kaynak; pilotun Player Start'ı kendi hücresinde, kalıcı katman sorusu Faz 6). Çeviriciler kendi fazlarında eklenip içe aktarıcı yeniden çalıştırılır. A 819 / 905 |
| 2026-11-12 | v1.0 | CI `c5d2605`'e kadar yeşil (kullanıcı teyidi) |
| 2026-11-12 | v1.0 | 2b "Taşıma" kutusu kapandı (kullanıcı kararları): kalan 86 A gövde düzeyinde sınıflandı; 17 dosya düzeyinde ertelenmiş saf kontrol taşındı (`546f696`), eski manifest / şablon / klasör düzeni 12 kontrol D, 1 M, sarmalayıcı çağrısı 2 sayılmaz (`ab662b5`); ertelenen A'lar paydada kalır, fazı TSV `deferred` sütununda, her faz kapısı kendininkini ister (3: 18, 5a: 4, 5b: 2, 5d: 4, 6: 4, 7: 20, 8: 2). A 836 / 890 |
| 2026-11-12 | v1.0 | 2b kayıt oyunu + World Partition tasarımı (kullanıcı kararları; mimari v1.5): sınıflama `engine/world` / `engine/persistence`'ı modül düzeyinde eski model sayar (129 M → A, 40 D; `4bdc041`), tek dünya ızgarası `src/core/grid` (`e005bc2`), slot deposu (`8b8449f`), hücre yerleşim planlayıcısı + durum belleği (`38aca39`), `forge.saveGame/1` + `persist` / `state` / `defineSaveState` + durum defteri, SDK 0.1.1 (`3f9b423`). Kutu kapandı; runtime akışı 5b, runtime kayıt özelliği Faz 6. Ertelenen A: Faz 3 40, 5a 4, 5b 54, 5c 8, 5d 4, Faz 6 5, Faz 7 20, Faz 8 2. A 885 / 1.022 |
| 2026-11-12 | v1.1 | Faz 2b kapandı (CI `4d844ce`'ye kadar yeşil, kullanıcı teyidi): ayrıntı `docs/archive/PHASE_2B.md`'ye taşındı, planda özet; A 885 / 1.022, ertelenen Forge kontrolleri faz kapılarında. Sıradaki: Faz 3 |
| 2026-11-12 | v1.2 | Faz 3 başladı: döküm (36 INV satırı, ertelenen 40 A, Faz 3'e düşen 92 R: 58 yeniden yaz / 34 düşer), içe aktarıcının Faz 3 çeviricileri ve tasarım kullanıcı onayıyla ("hepsi öneri gibi"; mimari v1.6): terrain salt çizimi Faz 3'te, `render.ts`'i render host toplar, Forge kalite merdiveni + WebGPU izin alanları (Cinematic merdiven dışı), MRT biçim sıkıştırmasıyla 30 bayt, `forge.material` şemalı JSON asset türü, GPU timer kontrolü D (payda 1.021, kalite adımında), worldSettings alanları sahibi özelliğin tekiline, sürekli gün döngüsü yok, HLOD 5b, cihaz kaybında v1 yeniden yükle. Kod yok; sırada adım 1 (dikey dilim) |
| 2026-11-13 | v1.3 | Faz 3 adım 1, dikey dilim (`093a77c`): `src/render/{host,resources,materials,pipeline,sync,viewer}`; `WebGPURenderer` (timestamp, reversed-Z), backend kanıtı + `data-forge-perf` + rozet, DPR / resize, cihaz kaybı v1; boot'un `render` aşaması; `defineRenderBinding` + `main.ts` toplaması + `feature-does-not-name-render`; GUID anahtarlı kaynak önbelleği (iki World testi), `GET /__forge/asset-files`, glTF KTX2 + meshopt three'nin libs'iyle; `forge.shape` / `forge.staticMesh` / Height Fog (TSL) çizimi, varsayılan güneş; `npm run smoke:render` (`@playwright/test` 1.61.1) L03'te gerçek WebGPU'da yeşil, aday görüntü depo dışında. 1.537 test, kapı yeşil. A 885 / 1.022; R akıbetleri `PORT_LOG` §2. Mimari v1.7 |
| 2026-11-13 | v1.4 | Faz 3 adım 2 (`620cb3e`, `dff1176`): `engine/perf/{qualityProfiles,adaptiveQuality,hardwareHints}` ve `engine/persistence/userSettingsStore` taşındı, 17 ertelenmiş A yeşil (`port:forge tests --deferred`), GPU timer kontrolü D (payda 1.021); `src/runtime/quality` kalite sürücüsü (Forge `RuntimeSceneApp`'in kuralları), renderer piksel oranı ve perf witness profili; WebGPU izin alanları (`traaAllowed`, `ssrAllowed`, `ssgiAllowed`, `aoResolutionScale`), eşleme Balanced / GTAO'suz Balanced / Compatibility, merdiven dışı `cinematic`. Smoke `high` profiliyle yeşil. 1.564 test, kapı yeşil. **A 902 / 1.021**. Mimari v1.8 |
| 2026-11-13 | v1.5 | Faz 3 adım 3 (`c14e11f`, `4b9a640`): `engine/world/{sunCascades,followShadow}` taşındı (18 A); `forge.light` (`forge.directionalLight` / `pointLight` / `spotLight`, güneş `atmosphereSun`), kaskatlı güneş `CSMShadowNode` (Forge bölmeleri), öteki gölgeli yönlü ışıklar takipli harita, ana gölge anahtarı host'ta; içe aktarıcı `lights[]` çevirir (güneş Forge kuralıyla), rapor / `--compare` sayar. Kullanıcı kararı: statik gölge varsayılanları bileşen başına (`castShadow`, adım 4). Smoke gerçek ve scratch referansta yeşil; referans projesinin `--force` ile yeniden alınması kullanıcı onayında. 1.595 test, kapı yeşil. **A 920 / 1.021**. Mimari v1.9 |
| 2026-11-13 | v1.5 | Referans projesi (`webgpu-scenes`) kullanıcı onayıyla ışık çevirisiyle yeniden alındı: 7 level'da `--compare` ışık 1 / 1 ve aktör sayımları eşit, `check:projects` ve smoke (L03, kaskatlı güneş) yeşil |
| 2026-11-13 | v1.6 | Faz 3 adım 4 (`f6aa509`, `203714e`, `04409af`, `6f02c42`): asset perf raporu taşındı (3 A; taşıma araçları `tools/`'u da tarar); çekirdek şemalı JSON asset türü + isteğe bağlı renk, SDK 0.1.2; `forge.material` ve sürüm 2 `forge.texture` / `model` / `staticMesh` / `shape` / `terrain`; Forge materyal normalize'ı içe aktarıcı okuyucusu, materyal / model yan dosyası / yerleşim renk-gölge-materyal / landscape materyali çeviricileri; starter paketine 10 materyal ve uyarlanan A kontrolü; TSL materyal (slot düğümleri, katman karışımı, normal hareketi), katkı sırası + world mask, doku / materyal önbellek anahtarları, model hazırlığı (normal, anizotropi, UVW, slotlar), static mesh slot / tint / `castShadow`. Kullanıcı kararları: boş tint, `enabled` grupları, `name` / preset, `materialSlot` her slota. Referans projesi kullanıcı onayıyla yeniden alındı; smoke gerçek WebGPU'da, L03 zemini slot materyaliyle. 1.643 test, kapı yeşil. **A 924 / 1.021**, Faz 3'te ertelenmiş A kalmadı. Mimari v1.10 |
| 2026-11-13 | v1.7 | Faz 3 adım 5, çevre (`69a9be7`, `c3c4d07`, `f092bc5`): `engine/world/viewDistance` 5b'den öne alındı (10 A, sisin CPU ikizi R'si yeniden yazıldı); `forge.skyAtmosphere` / `forge.skyLight` / `forge.cloudLayer` / `forge.worldEnvironment` (sabit saat, WES servisi); içe aktarıcı çeviricileri (rapor ve `--compare` sayar), World Builder greybox görünümü; TSL gökyüzü + ay + yıldız, PMREM Sky Light, bulut kubbesi, WES yorumu kare başına, gökyüzü varken ACES × 0,2. Kullanıcı kararları: arka plan / ortam ışığı Sky Light'ta, ton eşleme Forge kuralıyla şimdi, `viewDistance` öne. Smoke yeniden alınmış kopyada gerçek WebGPU'da yeşil; referans projesinin yeniden alınması kullanıcı onayında. 1.683 test, kapı yeşil. **A 934 / 1.021**. Mimari v1.11 |
| 2026-11-13 | v1.7 | Referans projesi (`webgpu-scenes`) kullanıcı onayıyla çevre çeviricileriyle yeniden alındı: 7 level'da gökyüzü / Sky Light / bulut / WES sayımları `--compare`'de eşit, `check:projects` ve smoke (L03) gerçek WebGPU'da yeşil; ForgeReference README'si ve içe aktarma raporları güncellendi |
| 2026-11-13 | v1.8 | Faz 3 adım 6 (`5d8c8cc`, `7e202d4`): `forge.postProcess` (+ TRAA, SSR seçimi) ve içe aktarıcı çeviricisi, `applyQualityToPostProcess` bileşen verisine; TSL `RenderPipeline` (MRT'li sahne pass'i, GTAO / SSGI / SSR / TRAA / SMAA / DoF / bloom / renk düzeltme / renk sapması / vignette / gren, ton eşleme), MRT 30 bayt + profil başına test + cihaz sondası, çıktı dönüşümü bağlamalardan önce. Kullanıcı kararları: gökyüzü kubbesi Post Process altında kendi pozlamasıyla, SSGI AO'nun yerine, pipeline'sız çizimde MSAA. 9 R yeniden yazıldı, 1 düştü; A 934 / 1.021 |
| 2026-11-13 | v1.8 | Referans projesi (`webgpu-scenes`) kullanıcı onayıyla Post Process çeviricisiyle yeniden alındı: 7 level `--compare`'de eşit (L03 ve Derekavak'ta `forge.postProcess`), `check:projects` ve smoke (L03 pipeline'la, gerçek WebGPU) yeşil; ForgeReference README'si ve içe aktarma raporları güncellendi |
| 2026-11-13 | v1.9 | Faz 3 adım 7, olay bazlı gün saati (`1930135`, `3e87850`, `66d34a6`, `dac9605`): `timeTransition` (saf, testli), `WorldEnvironmentService.transitionTo` (`Promise<boolean>`, hep ileri; kullanıcı kararları) alt sistemin tick'inde; Sky Light yakalaması aynı PMREM'e (materyal yeniden kurulumu kalktı), yakalama hızı ölçümle (kullanıcı kararı: Forge açı politikası + 0,1 sn sınır + güneş durunca son yakalama); `npm run measure:sky-capture` (NVIDIA Ampere: yakalama ~3,3–3,5 ms GPU, 5 sn geçişte 69 → 38 yakalama, ardışık en çok 1). A 934 / 1.021 değişmedi; render smoke yeşil |
| 2026-11-13 | v1.10 | Faz 3 adım 8, görüntüleyici (`992560a` instancing, `5897915` katman materyali GUID + veri belgesi başvuruları + paket `requires` (SDK 0.1.3, starter'a 2 materyal), `615cfdd` terrain salt çizimi, `1f28c22` varsayılan kamera, `e887fca` `?debug` paneli, `432c7c3` smoke level'ları); kullanıcı kararları (katman materyali GUID, paket `requires`, `?debug` kapsamı); 6 + 8 Forge kontrolü M'den etiketle taşındı, A 934 / 1.021 değişmedi; smoke 7 level + kamera + `?debug` gerçek WebGPU'da yeşil |
| 2026-11-13 | v1.10 | Referans projesi (`webgpu-scenes`) kullanıcı onayıyla yeniden alındı: terrain belgelerinde katman materyalleri GUID (Derekavak, Island, OpenWorldTest, WbPilotValley); 7 level `--compare`'de eşit, `check:projects` yeşil; ForgeReference README'si güncellendi |
| 2026-11-13 | v1.11 | Faz 3 adım 9 (`38dcc56`, `5a71a75`): render smoke tam seti (4 terrain level × Faz 0 P1–P3, L03, 2 çerçeveli level; 15 çekim, 1920 × 1080 DPR 1, pozlar `baseline/poses.json`'dan), `npm run smoke:grid` (Faz 0 WebGL | WebGPU yerel sayfası); ızgarada bulunan hata düzeltildi: güneş dönük aktörün altındayken `CSMShadowNode` kaskatları görüşü ıskalıyordu, terrain level'larında statik gölge yoktu (yönlü ışıklar dünya çerçevesinde, yeni test). Farklar kullanıcıya listelendi (foliage 5c, su 7, araçlar 6 / 8, gölge kenarı, orta mesafe tonu) |
| 2026-11-13 | v1.11 | Faz 3 kapandı: kullanıcının görsel kabulü; referanslar `--update-snapshots` ile yazıldı, ikinci koşu 15 / 15 karşılaştırmada; kapı A 934 / 1.021, Faz 3'e ertelenmiş A yok; "Işık ve gölge" kutusu işaretlendi, view distance 5b'ye (kullanıcı kararı, seçenek a). Ayrıntı `docs/archive/PHASE_3.md`'ye taşındı, planda özet; mimari v1.15. Sıradaki: Faz 4 (editör çekirdeği) |
| 2026-11-13 | v1.12 | Faz 4 başladı: döküm (36 INV satırı; Faz 4'e ertelenmiş A yok; editör alanında 11 R, 27 M niyeti kabul ölçütü) ve tasarım kullanıcı onayıyla ("önerileri kabul ediyorum"; mimari v1.16): editörün 3B kodu `src/render/editor/` + rol `features/*/editorRender.ts`, Forge'un gizmo'su, World `actorsChanged`, ajan komutları kayıt servisi modülüyle + editörün canlı tazelenmesi + `find` / `show`, motor içeriği kipi `--engine-content`, asset editörleri genel veri editörü + önizleme, Play oturum katmanı, küçük resim önbelleği, grup = boş aktör, editörde bütün hücreler, editör smoke'ları CI'da `forceWebGL`. Adım sırası 1–10 |
| 2026-11-13 | v1.13 | Faz 4 adım 1, UI kiti (`210ed40`): `src/editor/ui` — core form tanımından Details satırları (her alan türü, Forge'un parametre kuralları saf fonksiyonla, Türkçe sınır uyarısı, dönüş derece ↔ kuaterniyon `engine/math/euler.ts`), Forge'un ikonları ve CSS token'ları; `?editor-kit` geliştirme sayfası; `npm run smoke:editor` (başsız Chrome) gate'te ve CI'da. A 934 / 1.021 |
| 2026-11-13 | v1.14 | Faz 4 adım 2 dilimi (`ba97b6f`, `9119c42`, `a67220d`, `f3ee39b`, `d67845d`): **kullanıcı kararı** editör World'ü yalnız `inEditor` alt sistemleri kurar (render, World Environment, Height Fog); `World.updateActors` + `actorsChanged` (SDK 0.1.4); `editor-render-is-editor-only`; editör oturumu (oturum → World yansıması, çocuğu kalan aktör silinmez); `?editor` kabuğu (Outliner, Details transform'u, undo / redo / kaydet); editör smoke'u geçici proje kopyasında, `forceWebGL`, gate'te ve CI'da; `verify:dist`. Kalan 2b: üretim build'i (içerik dist'te, salt okunur istemci), `base`, `--strict`. A 934 / 1.021 |
| 2026-11-13 | v1.15 | Faz 4 adım 2 tamam, 2b (`eea148b`; **kullanıcı kararı:** üretim build'i Faz 4'te): `npm run build` projeyi derler, `tools/build-content.ts` içeriği ve dizinleri `dist/forge/`'a yazar, oyun salt okunur statik istemciyle `BASE_URL` altından okur; kapıda `verify:dist --strict` ve `npm run smoke:dist` (alt dizinde açılış, bütün istekler alt dizinde). Dist kutusu işaretli. A 934 / 1.021 |
| 2026-11-14 | v1.17 | Faz 4 adım 4 tamam, gizmo / snap / pivot (`d26ab2f`, `3721d11`, `1d79c16`, `63cc3b6`): **kullanıcı kararı** pivot aktör belgesinde (`pivot`, yalnız editör); sürükleme matematiği three'siz `engine/gizmo` (ışın-eksen en yakın noktası, kuaterniyon dönüş, çoklu seçim, ebeveyn uzayı), 11 R yeniden yazıldı; zemin / duvar snap'i picker ışınlarıyla; instancing transform hızlı yolu; gizmo çizim katmanında, araçlar ve snap widget'ları, Details'te pivot ve yerleştirme; editör smoke'u gizmo'yla. A 934 / 1.021 |
| 2026-11-14 | v1.16 | Faz 4 adım 3 tamam, editör viewport'u (`af6b334`, `1bfeffe`, `2cbed7f`, `1cf02e4`): editör kamerası (Forge'un denetleyicisi ve kipleri, ortografik kamera 1.000 m geride), çizim katmanı (sahne derinliğine karşı; pipeline'sız karede derinlik ön geçişi), ızgara, picking etiketleri ve CPU picker (instance → aktör, terrain yükseklik alanı), seçim çerçevesi, F / Esc / Ctrl+tıkla, View Mode / Quality / Show menüleri, `editorRender` bağlamaları + ışığın yardımcıları. Çizim katmanı kutusu işaretli. A 934 / 1.021 |
| 2026-11-14 | v1.18 | Faz 4 adım 5 tamam, paneller (`aa3726d`, `1a36338`, `e3f44f6`, `c887976`, `15a704b`, `1963a77`, `cd55e12`): **kullanıcı kararları** (hepsi öneri) Outliner ölçümü ayrı bench, override satırda, Add Actor girişleri + sınıflar, World Settings = level ayarı + tekil ortam aktörleri, `locked` belgede / gizleme görünüm, Add / Remove Component, Ground Mist + World Environment önizlemesi, pano JSON; sanallaştırılmış Outliner (50.000: ilk kurma 47,8 ms, seçim p95 3,5 ms, kaydırma 0,9 ms, arama 23,1 ms), şemadan Details ve çoklu seçim, düzenleme işlemleri ve gruplama, Add Actor + sürükle-bırak, World Settings, kısayol tablosu, Outliner sağ tık menüsü; `defineFeatureEditor` (SDK 0.1.5–0.1.7); editör smoke'u 28 test. A 934 / 1.021 |
| 2026-11-14 | v1.19 | Faz 4 adım 6 tamam (6a–g): Content Browser, küçük resim, referans güvenli dosya işlemleri, yeni asset / klasör, import / reimport, viewport’a sürükle-bırak, Open Level ve Browse To; `397e8d2` motor içeriği kipi, kökler arası kopyalama reddi, sınıf tazeleme, motor level kayıt / 409. DOM panelleri kutusu kapandı; SDK 0.1.9 değişmedi. Kapı yeşil: 1.946 test, 39 editör ve 1 dist smoke. Mimari v1.22; asset editörleri adım 7’de |
| 2026-11-14 | v1.20 | Faz 4 adım 7 tamam (`3545277`): ortak asset oturumu / pencere; şemadan form ve sanal tablo (A13); materyal küresi, static mesh slot / UVW gizmosu / vertex doldur-sil, aktör sınıfı bileşen ağacı ve varsayılanları; tek canvas / GPU üzerinde taslak önizlemesi; sınıf kaydında görünür level / hücre override koruması, kirli level verisi korunarak sahne tazeleme. SDK 0.1.10 (API `bb3bd9b259905ae0`), HTTP / asset şemaları aynı. Tam gate: 1.957 test, 47 editör + 1 dist smoke; başlıklı gerçek WebGPU asset 8/8 ve son sınıf döngü kontrolü, render smoke 17/17; referanslar değişmedi. Mimari v1.23. Sıradaki adım 8: Play + gelişmiş 409 akışı |
| 2026-11-14 | v1.21 | Kullanıcı kararı: WES ile prosedürel bitki tasarımı birleştirildi (bitki planı v0.6, mimari v1.24). Kalıcı bitki ailesi, tekil aktör / foliage ortak tepki sistemi, mevsimsel yapraklılık / renk, rüzgâr ve görsel kar / ıslaklık; olay bazlı saatten ayrı birikim süresi; PG0–PG3 küçük üretim 5c ile, tam araçlar PG5 / 5d ile. 5a / 5c / 5d kapsamı ve PV-WES kabul koşulları güncellendi. Yalnız belge değişikliği; kod / bağımlılık değişmedi, uygulama başlamadı ve kutu kapanmadı. Forge WES belgesi salt okunur tarihsel referans |
| 2026-11-15 | v1.22 | Faz 4 adım 8 tamam (`0494b0c`, `b424fcf`, `35cc624`, `327013c`, `3375fe8`): **kullanıcı kararları** (hepsi öneri) birleştirme alan düzeyinde, Reload / birleştirme undo geçmişini temizler, Play yalnız açık level'ın kirli dosyaları, salt okunur projede Play çalışır. Play oturum katmanı (`POST/GET /__forge/play`, `read?play=`, `.forge-session/<id>/`, en fazla 8, sunucu açılışında silinir), editörde Play düğmesi ve P, oyun `?play=<id>` (editör kamerasından, yeniden yüklemede de); `core/edit/merge.ts`, `LevelSession` tabanı / `compare` / `rebase`; level 409 şeridi ve Compare penceresi, asset penceresinde Compare. "Kaydet / aç, Open Level, Play" kutusu kapandı. Tam gate: 1.985 test, 53 editör + 1 dist smoke; adımın 14 tarayıcı testi gerçek WebGPU'da, render smoke 17/17, referanslar değişmedi. SDK yüzeyi değişmedi. A 934 / 1.021. Mimari v1.25. Sıradaki adım 9: ajan komutları + canlı tazeleme |
| 2026-11-15 | v1.23 | Faz 4 adım 9 tamam (`293f9a1`, `549a916`, `23fe6bb`, `2cd6854`, `b6fc44a`, `d53e1c9`, `592839b`): **kullanıcı kararları** (hepsi öneri) süreçler arası kayıt kilidi, olay kanalı Vite HMR'ı (`forge:files`), ortak işlemler `src/engine/edit`, `add` sınıf / bileşen türüyle, toplu kip, asset penceresi de tazelenir, motor içeriği ve paketler yalnız okunur. `.forge-journal/save.lock`; `tools/server/authoring.ts` (dev server ve komutların ortak modülü), dev server'sız `SaveClient`; `npm run forge -- edit` (`add` / `move` / `delete` / `set` / `reset`, `find` / `show`, `--json`, stdin); içerik kökleri klasör klasör izlenir (Vite'ın izleyicisi ve özyinelemeli `fs.watch` smoke'ta olay kaçırdı); temiz level kendiliğinden tazelenir, kirliyse 409 şeridi. Bulunan iki hata: şema yükleyicinin kısa ömürlü Vite'ı açık dev server'ın `node_modules/.vite`'ını siliyordu (kendi geçici önbelleği), oluşturulmuş `.forge/tsconfig.json`'suz projede oyun modülü yüklenmiyordu. "Ajan düzenleme komutları" kutusu kapandı. Tam gate: 2.021 test, 57 editör + 1 dist smoke (`forceWebGL`; gerçek WebGPU koşusu yapılmadı). SDK yüzeyi değişmedi. A 934 / 1.021. Mimari v1.26. Sıradaki adım 10: editör smoke tam seti → kapı → kapanış |
| 2026-11-15 | v1.24 | Faz 4 kapandı, adım 10 (`90ee6be`, `1c0fbbc`, `69516ed`, `e673c7d`): **kullanıcı kararları** (hepsi öneri) oyunun editör tarafı bu adımda en küçük haliyle, `npm run smoke:editor:webgpu`, testler `console.error` ve 4xx / 5xx yanıtları da hata sayar. Forge'un `editor-authoring` karşılığı ve kapsamdaki editör smoke adımları (Rotate / Scale gizmo, Top picking, boyut değişimi, Play'de Quality ve Make Default, Outliner aralıkları, dar menü); ortak `tests/editor/support.ts`; oyunun `editor.ts`'leri `virtual:forge/game-editors` ile editörde (INV-A32). Bulunan hatalar: kayıt sürerken Save yeniden açılıyordu; dispose'dan sonra dosya olayı paketi gidebiliyordu; adım 9'un iki testi Windows'ta koşmuyordu. Kapı: tam gate (2.026 test, 66 editör + 1 dist smoke, `verify:dist --strict`), gerçek WebGPU 66 / 66, `bench:outliner` (50,1 / 4,8 / 1,2 / 25 ms, 23 satır), A12. Bütün kutular işaretli; bölüm `docs/archive/PHASE_4.md`'ye taşındı. SDK yüzeyi değişmedi. A 934 / 1.021. Mimari v1.27. Sıradaki: Faz 5 (5a önce) |
| 2026-11-15 | v1.25 | Faz 5 başladı: Faz 5 dökümü (29 INV satırı, ertelenen 60 A; 5b'nin sayısı 44'e düzeltildi, view distance Faz 3'te taşınmıştı) ve 5a tasarımı kullanıcı onayıyla (kararlar 1–7, adım sırası 1–8; mimari v1.28): kıyı ıslaklığı ve kostik Faz 7'ye, `forge.puddle` bileşeni + planar yansıma, tile akışı worker'da ve editörde, G8 collider eşleşmesi testle (World bağı Faz 6), WES `surface` örtüsü simülasyon süresiyle, `?debug` terrain haritası, öksüz tile `verify:assets`'te. Faz 6 bekler (kullanıcı kararı). Sıradaki: 5a adım 2 |
| 2026-11-15 | v1.26 | Faz 5a adım 2 tamam: terrain tile akışı — `engine/world/worldStreamingSubsystem` (5b'den öne), `engine/terrain/terrainRuntimeStreaming`, terrain worker'ı ve `render/resources/terrainWorkerPool`; global harita parçasıyla akış kararı (`render/resources/terrains`), `render/sync/terrainView` (Forge'un slot / yerleşim / kesim / etek kuralları, gölge ışıkları dahil), önbelleğin `track` / `busy`'si ile hazır olma. 19 A taşındı → **A 953 / 1.021** (5b'de ertelenmiş 25). Gerçek WebGPU render smoke'u 17 / 17; OpenWorldTest 26 / 256, Derekavak 29 / 64 tile okuyor. Mimari v1.29. Sıradaki: 5a adım 3 |
| 2026-11-15 | v1.27 | Faz 5a adım 3 tamam: terrain katmanları üretim kalitesinde — `render/materials/terrainLayerArray` (Forge'dan; katman başına açık çevirme, pürüzlülük paketleme), `render/materials/terrainDetail` (statik detay TSL), materyal: albedo + normal dizileri, alfa pürüzlülük, teğet uzayında katman normali, delik `maskNode`, half-float normaller, kalite kancaları. 10 R yeniden yazıldı; A 953 / 1.021 değişmedi. Render smoke'u gerçek WebGPU'da 17 / 17. Mimari v1.30. Sıradaki: 5a adım 4 (global harita ve `?debug` terrain haritası) |
| 2026-11-15 | v1.28 | Faz 5a adım 4 tamam (`af96fc2`): `?debug` terrain haritası (Forge'un `debugTerrainMap`'i, `render/viewer/debug`) ve okumada akış satırları; akışlar sahnedeki debug etiketinden (`render/sync/debugTags.ts`), anlık görüntü saf (`engine/terrain/terrainStreamingDebug.ts`). Global harita, kaplama ve ışın eşdeğerliği testleri: 8 R yeniden yazıldı. Hata: pick yüzeyi yüklenmemiş tile'da far map'i datum kadar aşağıda okuyordu, Forge gibi yerel çerçeveye alındı. A 953 / 1.021 değişmedi. Render smoke'u gerçek WebGPU'da 17 / 17. Mimari v1.31. Sıradaki: 5a adım 5 (collider eşleşmesi, G8) |
| 2026-11-15 | v1.29 | Faz 5a adım 5 tamam (`523f0fb`): G8 collider eşleşmesi. CPU ikizi `engine/terrain/terrainVisualHeight` (vertex gölgelendiricisinin karşılığı); Node testi ikizi Rapier heightfield'ıyla (tam çözünürlükte ≤ 0,05 mm). GPU: terrain materyalinin yükseklik sondası, `render/sync/terrainHeightProbe`, ölçüm `render/viewer/debug/terrainColliderMatch` (yalnız dev, `__forgeDev.terrainColliderMatch`), render smoke'u `terrainCollider.smoke.ts`: Derekavak / OpenWorldTest / Island tam çözünürlükte ≤ 2,9 mm, GPU = CPU ikizi ≤ 0,8 mm. Rapier Vite `optimizeDeps`'inde. World bağı Faz 6. A 953 / 1.021 değişmedi. Render smoke'u 20 / 20. Mimari v1.32. Sıradaki: 5a adım 6 (su birikintisi + içe aktarıcı) |
| 2026-11-15 | v1.30 | Faz 5a adım 6 tamam (`1e8fe09`): su birikintisi. **Kullanıcı kararları:** bileşenin dünya konumu = tohum + su seviyesi, bileşende `size`; yatak tohumun altındaki terrain (otomatik); rüzgâr WES `wind`'den adım 7'de; smoke dev kancasıyla, referans projesine dokunulmaz. `forge.puddle@1` (Forge'un alanları), saf modüller taşındı (havza doldurma, rüzgâr hareketi, dalgacık sektörleri: 3 A), render bağlaması (otomatik terrain, dilimli doldurma, önceki yüzeyi koruma, `PuddleStatusKey`), TSL su + `reflector()` seçimi (en çok 2, kalite tavanı), Details'te durum (SDK 0.1.11 `target()`), Add Actor, içe aktarıcı `puddleWaters` çeviricisi. **A 956 / 1.021.** Render smoke'u 21 / 21 (birikinti smoke'u: 117 m², çizim çağrısı 349 → 681), editör gerçek GPU'da 67 / 67. Mimari v1.33. Sıradaki: 5a adım 7 (WES kar / ıslaklık örtüsü + `wind`) |
| 2026-11-15 | v1.31 | Faz 5a adım 7 tamam (`ad024bd`): WES v2 migration, bağımsız örtü hedefleri ve simülasyon oranları, A7 ortak state, terrain kar / ıslaklık katkısı, geçici editör önizlemesi, level / WES rüzgârı ve Forge'un birikinti rüzgâr bloğu TSL'de, içe aktarıcı + değerleri denetleyen --compare. Kullanıcı kararları uygulandı; SDK 0.1.12. Kapı 2.101 test, 68 editör + 1 dist; gerçek WebGPU render 22 / 22, editör 68 / 68. A 956 / 1.021 değişmedi. Mimari v1.34. Sıradaki: adım 8 (öksüz tile ve 5a kapısı); 5a kutusu açık |
| 2026-11-16 | v1.32 | Faz 5a adım 8 teknik tamam: öksüz terrain parça denetimi `verify:assets` / `check:projects`, kalan 1 A taşındı (A 957 / 1.021); §2.10 ölçümü 25 / 25, en yüksek 1440p ortalama / p95 9,83 / 11,20 ms, yeni sekme Play 3,48 sn; kapı 2.106 test + 68 editör + 1 dist, gerçek WebGPU render 22 / 22 ve editör 68 / 68, G8 ≤ 2,93 mm. Görsel adaylar `smoke:grid#terrain-effects` içinde. Kullanıcı görsel kabulü bekleniyor; 5a kutusu açık ve arşivlenmedi. Mimari v1.35, SDK değişmedi (0.1.12). Sıradaki: görsel kabul, sonra 5b / 5c dökümü |
| 2026-11-16 | v1.33 | Kullanıcı Derekavak canlı görünümünü kabul etti; Island'da kamerayı izleyen koyu dörtgen: r187 takip gölgesinin ters derinlikte alt Z sınırı eksikti. `BoundedShadowNode` + CSM / takip kaynak geçişi; GPU'da boş harita farkı 36 → 0, gerçek kutu gölgesi korundu. Kapı 2.107 test + 68 editör + 1 dist (4 Vitest worker); render mevcut 22 + yeni 2 GPU regresyonu ve gerçek WebGPU editör viewport / ortam / Play 10 / 10. Island gerçek sahnede aynı pozun önce / sonra çekimi doğrulandı. SDK / A değişmedi; mimari v1.36. Island son canlı kabulü bekleniyor, 5a açık |
| 2026-11-16 | v1.34 | Kullanıcı kararıyla yalnız sistem: World Settings → Shadows genel anahtarı (`forge.light` içinde tekil `forge.shadowSettings@1`, yoksa açık), nesne tercihlerini koruyan render kapısı + kalite sınırı; ayrı Enable / Disable on Objects tek Undo, sınıf örneklerine override, yüklenmemiş hücrede atomik ret. Yeni şekil / model gölge varsayılanı açık kaldı. Sistem kurulumu Island verisine yazmadı; son karşılaştırmada düzenlenebilir kopyada 15:58'de kaydedilmiş 8 dosya güncellemesi görüldü (581 şeklin gölgesi açık), eşzamanlı kayıtlar korundu; asıl referans değişmedi. Kapı ikinci tam koşuda 2.113 test + 72 editör + 1 dist geçti; ilk koşudaki Content Browser silme / thumbnail 404'ü bağımsız ve tam tekrarda görülmedi, bu kapsamda kaynak / test beklentisi değiştirilmedi. Gerçek WebGPU yeni gölge testleri 4 / 4 (görüntü aç / kapa / geri dönüş, kalite, Undo, kayıt ve Play), tam render 24 / 24. SDK / A değişmedi; mimari v1.37. 5a son canlı kabulü açık |
| 2026-11-16 | v1.35 | Kullanıcı Faz 5a görsel kabulünü onayladı; Island son canlı kabulü dahil bekleyiş kapandı ve 5a Terrain kutusu işaretlendi. Mevcut teknik kapı / ölçüm kayıtları korundu; yeni test koşusu veya referans görüntü yenilemesi yapılmadı. A 957 / 1.021, SDK 0.1.12 değişmedi; mimari v1.38. 5b–5d ve Faz 5 toplu kapısı açık; Faz 5 bölümü arşivlenmedi. Sıradaki: 5b / 5c dökümü ve kararları |
| 2026-11-16 | v1.36 | Faz 5b dökümü ve kararları (kullanıcı): menziller level ayarında (`viewDistance`, `loadRange` 384 m), HLOD level klasöründe + `forge hlod` komutu, mesafe LOD 5b'den çıktı (meshlet hattı konuşulacak), kapı sentetik büyük level'da `measure:streaming`; runtime / editör hücre akışı, residency, detay culling (hücreye bölünmüş batch), World Partition paneli A11'in uygulaması. 11 adım, Codex adımları işaretli (2, 7, 9, 10 ve test dilimleri). Ertelenen 25 A; kod yok; mimari v1.39 |
| 2026-11-16 | v1.37 | Faz 5b ilerlemesi HEAD `63815f9`'a kadar doğrulandı: adım 1 `65b5efd`; 2 saf modüller + HLOD `4cef956` (25 A, A 982 / 1.021); 3 ayarlar / UI / kamera / içe aktarıcı `89b6a87`, `de8654d`; 4 runtime hücre akışı `c7a5174`, 32 aktör / 3 ms / 16 MiB `63815f9`; 5 kaynakların 30 sn sonra atılması `045964c`; 9 HLOD build `d8676b4`, runtime çizimi `dddd81b`, Mesh dispose olayı `63815f9` (editör adım 6'yı bekler); 10 üretici `f202569`, ölçüm düzeneği `63815f9`. Mevcut son JSON: ilk uçuş p99 / max 9,4 / 57,7 ms (20 / 50 ms; max aşıyor), sıcak dönüş 10 / 31,1 ms; kararlı döngü sayaçları eşit, harness heap artışı %0,91. Ölçüm kabulü AÇIK; pipeline derlemesi hipotez, compileAsync ön ısıtma yalnız öneri. Adım 6, 7, 8, 11 ve 5b kutusu açık; arşiv yok. Yeni test / gate / ölçüm yok; mimari v1.40 |
| 2026-11-17 | v1.38 | Faz 5b adım 6–7 ve editör HLOD uygulandı: kısmi oturum / atomik ret / kirli hücre tutma / canlı tazeleme, Outliner WP sekmesi ve harita; Codex çekirdek ve panel diff'leri incelendi. TSL detay fade geometri ve gölgede; hücre bölmesi 398 → 713 draw call nedeniyle kullanıcı onayıyla geri alındı ve 5c öncesi G6 / meshlet spike'ına bırakıldı. Kullanıcı onaylı compileAsync batch hazırlığı ve HLOD hazır olma bağı; async GPU nesne ömrü, render target / MRT geri yükleme, statik isteğe bağlı HLOD ve kısmi Compare regresyonları düzeltildi. Tam gate'in Vitest 2.215 / başsız editör 76 adımları geçti; dist düzeltme sonrası 1 / 1; son değişiklikler odaklı test / tip kontrolüyle. Gerçek WebGPU editör 76 / 76, render 23 + odaklı 2 / 2 (25 kontrol); referans görüntüler yenilenmedi. A 982 / 1.021, SDK 0.1.12 değişmedi. Nihai streaming ölçümü ve kullanıcı HLOD / fade görsel kabulü açık; 5b kapatılmadı, arşiv yok. Mimari v1.41 |
| 2026-11-17 | v1.39 | Faz 5b adım 10 ölçümü geçti: temiz a6f3521 (kod 1e1c987), 50.000 aktör / 1.024 hücre, gerçek WebGPU 1080p high DPR 1 uncapped. 2026-11-17T07-06-57-259Z-streaming.json: ilk uçuş p99 / max 13,3 / 35,1 ms, dönüş 13,8 / 36 ms; 10 döngü ve 32 sn bekleyiş sonrası aktör / önbellek 2.583 / 63, kararlı GPU 216 / 30, heap artışı %0,34 (sınır %5). API derleme sayaçları kaydedildi; saf derleyici / nedensel kanıt değil. Kaynak atma sayacı 0 sınırı korunur. Teknik kontroller ve ölçüm geçti; kullanıcı HLOD / detay fade görsel kabulü bekliyor, 5b kutusu açık ve arşiv yok. Hücre bölmesi 5c öncesi G6 / meshlet spike'ında; push yapılmadı. Mimari v1.42 |
| 2026-11-17 | v1.40 | Faz 5c dökümü ve kararları (kullanıcı, "hepsi öneri gibi"): önce G6 / meshlet spike'ı (kod commit'lenmez), `forge.foliageType` asset'i, terrain aktöründe `forge.landscapeFoliage`, boyanmış foliage level parçası `foliage/<x>_<z>.bin`, bütün türlerde ve kaskatlarda compute culling + indirect, önce çalışma anı billboard'u, `forge.plantFamily` + `forge.plant`, içe aktarıcı çeviricileri, `measure:foliage`. 11 adım, Codex adımları işaretli. Adım 3 (Codex, Claude inceledi): `foliageRing` 8 A → **A 990 / 1.021**, prosedürel üretim saf modülleri, 25 odaklı test geçti; tam gate yok. Adım 2 spike'ı (kod commit'lenmedi): G6 gönderim sınırı foliage'sız statiklerle aşılıyor (2,9–3,1 ms); meshlet r187'de ters derinlikle devreye girmiyor; statikler + foliage `BundleGroup`'ta 1,81 ms gönderim / 2,31 ms ana iş parçacığı. Karar (kullanıcı): GPU culling + indirect + render bundle, statiklere de; meshlet ve hücre bölmesi reddedildi. Adım 3 ve 8'in kodu `c03f40d`. Adım 8'in saf çekirdeği ve kaya üreticisi (Codex) 24 testle. Mimari v1.43 |
| 2026-11-17 | v1.41 | Faz 5c adım 4: `forge.foliageType@1`, `forge.landscapeFoliage@1`, eşleyici (şema varsayılanı = Forge varsayılan türü), boyanmış foliage level parçası `foliage.json` + `FFOL` v1 hücre dosyaları ve asset dizini denetimleri (`3706bc4`); 518 core + 5 feature testi, tip / katman / `verify:assets` geçti, SDK değişmedi. Kalan: içe aktarıcı çeviricileri (Codex kotası bitti, Claude yapacak). Adım 5 tasarımı: görünüm başına compute culling, kaskatlar `layers` ile ayrı dolaylı mesh, tek `BundleGroup`, kendi draw call sayacı; alt adımlar 5.1–5.6. Mimari v1.43 |
| 2026-11-17 | v1.42 | Faz 5b: editörde otomatik HLOD üretimi (`0c16852`): WP panelinde Auto Generate HLOD + Generate / Rebuild / Save and Generate, beş durum ve son rapor; dev server'da proje başına kuyruk (`/__forge/hlod`), ayrı Node worker, `.forge-cache/hlod` tazelik önbelleği, kilitli atomik yayımlama / geri alma, canlı proxy yenileme. Claude incelemesinde foliage parçaları izlemeden çıkarıldı, durum mesajları İngilizce, okunmuş yayımlama proxy'leri yeniden düşürmez. Odaklı Vitest 96 / 96, başsız editör 78 / 78, gerçek WebGPU alt küme 11 / 11; tam gate yok. Kullanıcı Derekavak kabulü ve 5b görsel kabulü açık. Mimari v1.44 |
| 2026-11-17 | v1.43 | Faz 5c adım 4 kalanı: içe aktarıcı foliage çeviricileri (`cbad9d5`): `forge.foliageType` asset'leri (modelini getirir), terrain'de `forge.landscapeFoliage`, boyanmış gruplar (bölünmüş hücreler dahil) `foliage.json` + `.bin`; kayıt servisi `forge.levelFoliage/1`. Odaklı Vitest 78 + içe aktarıcı 11, tip / katman / dosya bütçesi / `verify:assets` geçti; geçici kopyada `--dry-run` Derekavak 7 kural / 6 tür. Referans projesi yeniden alınmadı. Sıradaki: adım 5.1 |
| 2026-11-17 | v1.44 | Faz 5c adım 5.1 (`9deff0c`): GPU güdümlü çizimin temeli `render/gpu/` (örnek storage buffer'ı ve kararlı tutamaçlar, reset / cull / args compute, LOD × parça × materyal grubu başına `drawIndexedIndirect`, `overrideNodes` ile örnek matrisi, dither fade), host ana görünümü kareden önce ayıklar, `?debug` dolaylı çizimleri sayar; CPU referansı `engine/world/instanceCulling.ts` + Node testi. Gerçek WebGPU smoke'u: Derekavak P2 foliage 370 hücre / 1.640 örnek, P2 / P1 / gökyüzü 177 / 32 / 0 görünür, GPU = CPU birebir, +9 draw. Açık soru: WebGL2 test arka ucu geri dönüşü (5.5 öncesi). Sıradaki: 5.2 kaskat görünümleri |
| 2026-11-17 | v1.45 | Faz 5c adım 5: WebGL2 test arka ucu için GPU güdümlü batch'in CPU ikizi (kullanıcı kararı, `2544bdb`): CPU referansı ayıklar, örnekli mesh çizer, aynı arayüz; sayaç saydam çift yüzlü materyalin iki geçişini sayar (P2 15 çizim). Smoke iki arka uçta geçti; mimari v1.45. 5.2 başka oturumda planlanıyor, bu oturumda başlanmadı |
| 2026-11-17 | v1.46 | Faz 5c yeni sıra (kullanıcı): 5.2 durduruldu; draw call ve üçgen ayrı. R1 HLOD'a `forge.shape` (kullanıcı kararı), R2–R4 = 5.2 kaskatlar / 5.3 bundle / 5.4 foliage, R5 sahne maliyet raporu (ajan komutu + editör Stats), R6 üçgen spike'ı (three-virtual-geometry, r187 meshlet hattının ters derinlik kopyası, 5.1 + ayrık LOD; kod commit'lenmez), R7 seçilen yolun üretimi, R8 hiyerarşik HLOD + siluet katmanı, R9 = 5.5, R10 = 5.6. three-nanite elendi. Kod yok; mimari v1.46 |
| 2026-11-17 | v1.47 | Faz 5c R1: HLOD'a `forge.shape`: three'siz primitive üreticisi `engine/procgen/shapePrimitives.ts` + three geometrisiyle eşitlik testi, yerleşim / `sourceHash` / tazelik damgası primitive + renk içerir, düzlem iki yüzlü; Derekavak 22 hücre, OUT-001 proxy'de. Odaklı Vitest 64, hlod + streaming smoke başsız ve gerçek WebGPU 5 / 5. Kullanıcı Derekavak kabulü açık; sıradaki R2 |
| 2026-11-17 | v1.48 | Faz 5c R2 (5.2): GPU güdümlü batch'ler gölge kaskatlarına çizer: görünüm başına kaynak, gölge görünümü kendi katmanında, örnek dönüşümü `castShadowPositionNode`, solma `maskShadowNode`, mesafe ana kameradan; WebGL2 ikizi aynı. Smoke iki arka uçta: her kaskatta GPU = CPU, `?debug` +60 (15 × 4 görünüm), gölge görüntüyü değiştirir. Sıradaki R3 bundle |
| 2026-11-17 | v1.49 | Faz 5c R3 (5.3): isteğe bağlı bundle (`bundle: true`, kamera başına kayıt, yeniden kayıt yalnız mesh / görünüm değişince, saydamlar dışarıda) + `npm run measure:gpu-driven`. Kazanç yok (foliage 1,54 → 1,49 ms, 1.200 draw'lık stres 20,2 → 21,7 ms): three r187 düğüm materyalli render nesnelerini her karede tam yeniler; varsayılan kapalı, kullanıcı kararı bekliyor. Sıradaki R4 |
| 2026-11-17 | v1.50 | Faz 5c R4 (5.4): `render/foliage/foliageBatches.ts`: foliage türü başına GPU güdümlü batch (LOD zinciri, kalite ölçekli solma, ekran boyundan LOD, gölge), sahip anahtarlı örnek API'si (halka adım 6, boyanmış hücreler adım 7 buna bağlanır); smoke iki arka uçta bu katmandan. Sıradaki R5 |
| 2026-11-17 | v1.51 | Faz 5c R5: `npm run forge -- stats` sahne maliyet raporu (aktör, model / materyal birleşimi, kaynak üçgen, saydam / çift yüzlü, batch ve görünüm / kaskat başına draw, foliage, HLOD); editör Stats üçgenine GPU güdümlü batch'ler (eşzamansız geri okuma). Derekavak 118 draw / görünüm, 21.360 üçgen; sentetik 182 draw, 40,4 M üçgen. Sıradaki R6 |
| 2026-11-17 | v1.52 | Kullanıcı görsel kabulleri onayladı: 5b HLOD / detay fade + otomatik HLOD, 5c R1 Derekavak şekil proxy. 5b kutusu kapandı; Faz 5 bütünü açık, arşiv yok. Referanslar yenilenmedi, yeni test / gate yok. R6 başladı; R7 karar bekler. |
| 2026-11-17 | v1.53 | R6: gerçek WebGPU P2 ve 25,8 M üçgen stres; VG / ters derinlikli r187 meshlet / 5.1 + meshoptimizer LOD, bundle ve WebGL2 ikizi. Ayrı RAF ile PassNode ölçüm sorunu giderildi; geçersiz ilk koşular dışarıda. Yoğun FrontSide statik meshlet + diğerlerinde ayrık LOD fallback önerisi karar bekliyor. Spike kodu commit edilmedi; kayıt render-refs/runs/2026-11-17-r6-triangles.json. R7 başlamadı. |
| 2026-11-17 | v1.54 | Kullanıcı R6 önerisini onayladı: yoğun uygun tek yüzlü statiklerde ters derinliğe uyarlanmış r187 meshlet; diğer materyallerde / WebGL2’de otomatik ayrık LOD; foliage mevcut 5.1 yolunda. Terrain meshlet dışında, occlusion ilk sürümde kapalı. Önceki genel meshlet reddi bu kapsamda geçersiz; R7 yeni oturumda başlayacak, üretim kodu yok. |
| 2026-11-17 | v1.55 | Kullanıcı meshlet'i şimdilik üretimden çıkardı; v1.54 hibrit seçimi tarihsel kaldı. Devam eden R7 otomatik LOD / cache / build / runtime kapsamına daraltıldı; meshlet'e özel kod ayrımı geliştiren oturumun işi, bu belge değişikliği kod temizliği yapmadı. R6 kanıtları korundu. Bağımsız konservatif GPU occlusion culling R9a olarak R9 sonrası / R10 öncesi tasarım + ölçüm / yararlıysa üretim işi şeklinde eklendi. Occlusion uygulanmadı; yanlış gizleme, gölge, ters derinlik ve net maliyet kapıları yazıldı. |
| 2026-11-17 | v1.56 | R7 otomatik LOD üretim altyapısı tamamlandı: deterministik Node cache / build, tarayıcı worker, ekran hatasıyla seçim, seçilebilir 5.1 GPU / WebGL2 CPU bağı; genel statikler R9'a kadar değişmedi. Meshlet'e özel üretim dosyaları ve pipeline bağı kaldırıldı; R6 dört kaynak hash'i kayıtla eşit. Küçük / kazançsız LOD, materyal grupları, CPU picking, fade / yerel transform, kaynak ömrü, iptal / compileAsync / HLOD hazır olma korundu. 21 odaklı test, typecheck, katman; ilgili render alt kümesi 7 / 7. Odaklı production build ve ayrı worker paketi geçti; dist tarayıcı smoke'u çalıştırılmadı. Dar P2 ek nesne ölçümünde native = Stats 438 draw, 40 dolaylı; bundle 16 replay / 0 yeniden kayıt; render / compute ayrı. G6 açık, son R6 3,03 ms. v1.55'in R9a kararı korundu; R8 / R9 / R9a / R10 başlamadı. Kod 134b2aa; docs ayrı commit, push ve tam gate yok. |
| 2026-11-17 | v1.57 | R8 kararları (kullanıcı): bundle kapalı kalır, R10 öncesi yeniden ölçülür; HLOD proxy'leri GPU güdümlü yola girmez (tek örnekli, indirect kazanç yok); slot düzeyinde kayıpsız primitive birleştirme (atlas sonra); 4 × 4 ikinci katman, geçiş `max(2 × loadRange, 6 × hücre)`; bileşen landmark işareti ve far genişlemesi. Uygulama sırası R8.0–R8.6. Kod yok |
| 2026-11-17 | v1.58 | R8.0 (`af30c37`): proxy normalleri `weld`'i engelliyordu; konum + renk, düz gölgeleme, çift yüzlüler ayrı; Derekavak HLOD 21.360 → 5.366 üçgen. R8.1 (`018c559`): şablon başına slot birleştirme (çalışma anında; cache / build türevi gerekmedi), Derekavak 118 → 15 draw / görünüm, P2 gönderim 0,711 → 0,53 ms, render smoke 29 / 29. R8.2 / R8.3 (`82c0150`): `forge.levelHlod/2` küme katmanı (`hlod/l1_<x>_<z>.glb`), çalışma anı geçişi + histerezis; Derekavak 4 küme / 1.372 üçgen; editör HLOD / akış 5 / 5 gerçek WebGPU. R8.4–R8.6 açık |
| 2026-11-17 | v1.59 | R8.4 landmark (`landmark` bileşen alanı, `landmarkDistance` level ayarı; far genişlemesi yerine köşeler far'ın içine çekilir, kaskat / culling değişmez), R8.5 rapor (`forge stats`, editör HLOD satırı), R8.6 ölçüm: Derekavak P2 sahne draw 398 → 68, gönderim 0,711 → 0,455 ms; StreamingBench HLOD 3,37 M → 1,64 M üçgen, uçuş p99 / max 8,5 / 43,6 ms. Kullanıcı görsel kabulü açık; R9 sırada |
| 2026-11-17 | v1.60 | R8 kapandı (kullanıcı görsel kabulü). R9 bulguları (R7 bağı açılmamış; yapısal değişim batch'i yeniden kurar; birleşmiş slot LOD önbelleğini ıskalar; uygun olmayan parça hata verir), kararlar (batch başına yol seçimi, ölçümle eşik; birleşmiş slot LOD'u parça zincirlerinden) ve sıra R9.0–R9.5. Kod yok |
| 2026-11-17 | v1.61 | R9.1 / R9.2 (`7724d18`; `mergeTriangleLods` Codex), R9.3 / R9.4 (batch başına yol, uygun olmayan parça instanced, LOD kökü çerçevelemenin dışında), R9.0 ölçümü (`measure:static-path`): GPU yolu dört level'da da kazandırmadı (Derekavak gönderim 0,41 → 1,21 ms), LOD önbelleği 117 / 1. Host varsayılanı `instanced`; yol kararı ve ikincil kamera culling'i açık |
| 2026-11-17 | v1.62 | R9 kapandı (kullanıcı): statikler `instanced`, GPU güdümlü yol foliage'da; yeniden ölçüm ağır / çok örnekli içerikte, dispatch birleştirme ayrı karar; R9.5 düştü. İkincil kamera görünümleri (yansıma kendi culling listesi + sayaç) R9a'nın ilk adımı. Mimari v1.59 |
| 2026-11-17 | v1.63 | R9a adım 1 (`ef12079`): kamera görünümleri (`gpuDriven.add`), görünüm rolü / katmanı (ana görünüm katman 9), yansıma = ana görünümün aynası (`mirrorCullView`); render smoke 29 / 29, yansıma görünümü iki arka uçta CPU referansıyla. Mimari v1.60 |
| 2026-11-17 | v1.64 | R9a occlusion çalışması (`5058c7b`): CPU Hi-Z referansı (`engine/world/hiZ.ts`, Codex), dev çalışma ölçümü `measure:occlusion`; Derekavak foliage üçgeninin en çok %0–21'i örtülü (iyimser sınır). Öneri: üretime alınmaz, R10'a geçilir; kullanıcı kararı bekliyor. Mimari v1.61 |
| 2026-11-17 | v1.65 | R9a iç mekân çalışması (`a017c66`; `tools/scenes/indoorScene.ts` Codex): örtülü nesne %63–69, üçgen %88–94; model başına batch'te draw kazancı 0, 16 m hücre batch'inde %45–64. Açık dünya "üretime alınmaz" önerisi geri çekildi; üretim tasarımı karar bekliyor |
| 2026-11-19 | v1.88 | Faz 6 dökümü (59 INV, ertelenen 5 A, iskele / legacy bağımlılığı) ve kararlar 1–6 (kullanıcı, öneriler): 6a–6e, FPS Sandbox karakter pilotu, birinci şahıs genel parçalar, Player Start kalıcı katman, UI widget editörü K12 kapandı, K4 / K11 6e. Kod yok |
| 2026-11-19 | v1.83 | R9c Adım 5 kapandı. S12 ile üretimde mevcut `auto` ve S1 onaylandı. Şehir karşılaştırması ve iki arka uç doğrulaması ayrı plan §5.5’te. |
| 2026-11-19 | v1.87 | R9c kapandı. Adım 4 bina akışı yürüyüş bütçesini karşıladı. Adım 6 atlas A/B deneyi draw azalttı, CPU ve GPU kabul ölçütlerini karşılamadı. Ayrı plan §5.4 ve §5.6. |
| 2026-11-19 | v1.86 | 5c kapandı (kullanıcı görsel kabulü); `forge.surfaceTextureRecipe` çıktısı KTX2, impostor bake'i kabuğu tarifinden yeniden bake eder (`a1a30c6`); `measure:rock-material` kayaların çizilmesini bekler (önceki A / C sayıları yüklenmemiş kayalarla olabilir) |
| 2026-11-19 | v1.85 | 5c adım 10–11: PG3 (KTX2 `e603b87`, kullanıcı kararı; PK7 spike: odun / yaprak ayrımı kalır), `measure:forest` (`bd09bdf` `078dcfd`): üretilmiş ormanda G6, PV-WES-01–08, geçişte pipeline +0, hücre döngüsünde sızıntı yok; statik batch attribute sızıntısı düzeltildi (`6a8a612`). 5c teknik kapısı geçti, görsel kabul bekleniyor |
| 2026-11-19 | v1.84 | 5c F3 (`0ffdcf5`): uzak billboard blokları ve uzak ton; kullanıcı: bütün uzak billboard'lar PG3 impostor biçiminde, GLB türü çalışma anında CPU bake (worker). Hand-off testi; Derekavak P2 smoke'unda billboard bloklarının %99'u modellerin üstünde, iki arka uç |
| 2026-11-18 | v1.83 | 5c adım 9 = PG2 (`fa11eb2` `b9608c8` `bc05121` `3a8dd57`): foliage rüzgârı (iki yol, gölge dahil), ortak bitki tepkisi + WES mevsim geçişi, dallanan üretici + `forge.treeRecipe`, tekil `forge.plant` ve aileli foliage aynı batch yolu ve kancası. Kullanıcı: PG2–PG3 5c içinde |
| 2026-11-18 | v1.82 | 5c adım 8, PG1 kalanı (`eea639f`): GLB yazıcısı, `forge.surfaceTextureRecipe@1`, materyal `projection` / `variation`, model `collision`, meta `generated`, `npm run forge -- generate`, starter kaya ön ayarları, `measure:rock-material` (A ekranı dolduran kayada C'den ~1,3 ms GPU fazla; `variation` ~0,1–0,2 ms) |
| 2026-11-18 | v1.81 | R9c Adım 3 ve R9b Z8–Z10 kapandı. İki katlı şehir üretimi, donanım WebGPU ölçümleri ve yeni Z6 kullanıcı görsel kabulü ayrı plan §5.3’te. |
| 2026-11-18 | v1.80 | R9c Adım 2 kapandı. Şehir ve referans sahne ölçümleriyle görsel kabul ayrı plan §5.2’de. Adım 3 (a) için dünya kutusunun bölgeye 2 cm toleransla tamamen sığması kullanıcı kararı. |
| 2026-11-18 | v1.79 | PG0 şemaları (`c0937cd`): `forge.rockRecipe@1`, `forge.plantFamily@1`, `forge.plant@1`, foliage türüne `family`; kararlar PK6 / tarif türü / LOD çıktısı (bitki planı v0.7) |
| 2026-11-18 | v1.78 | F7 = R10: `measure:foliage` (`184f00f`), halka planı kamera hareketine bağlandı; Derekavak P2 gönderim 1,01 ms / ana iş parçacığı 1,56 ms, G6 sağlandı |
| 2026-11-18 | v1.77 | F5 Foliage sekmesi + türler (`22c50c2`), F6 Landscape kuralları (`50fc01a`) ve terrain'in kural düzenlemesinde korunması (`44f4602`) |
| 2026-11-18 | v1.76 | F2 worker (`51d4788`), F4 boyanmış hücre akışı + `?debug` satırları (`1b63507`); kullanıcı: F3 PG3'le birlikte (referans içerik kullanmıyor) |
| 2026-11-18 | v1.75 | F0 referans projesine foliage (üç level, `--compare` eşit), F1 halka (`b53e4db`): Derekavak P2 1.640 örnek Node referansıyla birebir, iki arka uçta; Island P1 / WbPilotValley P3 render referansları kullanıcı kabulü bekliyor |
| 2026-11-18 | v1.74 | R9c katmanlı çizim bütçesi planı ayrı belgede (`docs/planned/LAYERED_DRAW_BUDGET_PLAN.md` v0.1; kullanıcı kararı, tek ana plan istisnası): katmanlar tablosu, sıra 1–6, şehir sahnesi tanımı, adım tasarımları, R9b Z6 durumu, açık sorular S1–S18. Kod yok |
| 2026-11-18 | v1.73 | Foliage sırası (kullanıcı): adım 6 → 7 → Foliage paneli (türler + kurallar, 5d'den öne; fırça 5d'de) → R10 → PG2–PG3 → 11; referans projesine Derekavak / Island / WbPilotValley foliage'la yeniden alınır; alt adımlar F0–F7. Kod yok |
| 2026-11-18 | v1.72 | Kullanıcı: GPU yolunda örnek başına bölge maskesi (Z3b `acb8e7f`), instanced bölme kalır; Z6 yeniden ölçüldü, Z7 belgeleri; Z6 görsel kabulü kullanıcıda |
| 2026-11-18 | v1.71 | R9b S1 (`ed3ad1b`: `auto` varsayılan, parça > 5.000 üçgen GPU yolu), Z0 (`30483f8`), Z1 (`0cb8139`), Z2 (`d6bb043`), Z3 (`319404f`), Z4 (`24fce8e`), Z5 (`07d863b`), Z6 ölçümü (`4d1df67`); GPU yolunda bölge bölmesi gönderimi büyütüyor, karar kullanıcıda |
| 2026-11-18 | v1.70 | R9b kararları (önerilerle): gizli bölge gölgesiz + bölge başına seçenek, önce yalnız görünürlük, S1 statiklerin varsayılan yolu `auto` (eşik ölçümle). Kod yok |
| 2026-11-18 | v1.69 | Kullanıcı: occlusion iptal, PVS yok; R9b bölge sistemi (otomatik + elle düzenlenen hacimler, portal görünürlüğü, bölgeye göre batch ve gölge); Z0 occlusion kodunun kaldırılması, Z1–Z7. Kod yok |
| 2026-11-18 | v1.68 | R9a O5 ağır mesh (`994c3b1`): instanced 19–20,5 ms → GPU yolu + otomatik LOD 1,75–2,1 ms → + occlusion 1,73–1,85 ms; kazanç LOD'dan, occlusion farkı gürültüde. Statik yol varsayılanı ve bölge / PVS kararı açık |
| 2026-11-18 | v1.67 | R9a O1 (`5f1ab63`) ve O2–O4 (`6510965`): occlusion level ayarı, otomatik engelleyici ön geçişi, GPU Hi-Z (Codex `gpt-6.2-sol` paket düzeni), ana görünüm örnek ayıklaması; doğru (piramit 0 fark, yanlış gizleme yok), iç mekânda %50–90 örnek gizli; sentetik sahnede GPU süresi değişmedi, gönderim arttı. Varsayılan kapalı |
| 2026-11-18 | v1.66 | R9a hücre batch'i ölçümü (`fab7066`, kapalı): iç mekân draw 4 → 63; query yolu bırakıldı. Üretim kararı (kullanıcı): örnek başına GPU occlusion O1–O5 (level ayarı, otomatik engelleyici ön geçişi, GPU Hi-Z, ana görünüm örnek ayıklaması, A/B) |
| 2026-11-19 | v1.89 | 5d dökümü (B01–B06, B08–B10, B13, E26, G21; ertelenen 4 A `worldTerrainMove`; algoritmalar 2b'de taşınmış, editör araçlarının hiçbiri yok) ve kararlar 1–6 (kullanıcı, öneriler): fırça araçları yalnız editörde, sculpt CPU'da + bölge yüklemesi, darbe başına undo ve `worldTerrainSave` kaydı, Mesh Paint çıktı, yol mesh'leri CPU'da bake, PG5 adım 9'da. Adım sırası 1–10. Mimari v1.72. Kod yok |
| 2026-11-19 | v1.90 | 5d adım 2 (`3074f3a`): Landscape sculpt — Details'te Landscape bölümü, Forge'un 8 aracı + değiştiricileri, araziye oturan halka; `TerrainEditingKey` + asset başına `TerrainEditSession` (akış sürer, düzenlenen tile `kept`), `TerrainView.updateTile`; level adımlarıyla birleşik undo (`pushStep`, `History.clearRedo`); kayıt katılımcısı tile + global harita + tanımı okunan revizyonlarla tek işlemde yazar. Editör smoke'u `landscape.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda |
| 2026-11-19 | v1.91 | 5d adım 2'nin görsel kabulü (kullanıcı). Sıradaki: 5d adım 3 (B04, B05) |
| 2026-11-19 | v1.92 | 5d adım 3 (`30fe244`): kararlar (kullanıcı, öneriler gibi: katman ekle / sil / materyal B04'te, Auto Paint kuralları `forge.landscapeAutoPaint` bileşeninde, uygulama editörde, görünüm kipi Landscape ayarlarında); Paint kipi, katman işlemleri tek undo, Auto Paint, editöre özel görünüm kipleri. `landscapePaint.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda |
| 2026-11-19 | v1.93 | 5d adım 3'ün görsel kabulü (kullanıcı). Sıradaki: 5d adım 4 (B01, B02, B08, `worldTerrainMove`) |
| 2026-11-26 | v2.25 | Faz W W5 yağışla ıslanma, karlanma, kuruma (`ce38ed2`): WES `weatherDrivesSurface` yüzey modelini canlı yağışla sürer, yamalı kuruma, terrain katmanının `weather`'ı, önizlemede Simulate. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-26 | v2.26 | Faz W W5 inceltmesi (`f98844f`): yamalı kar, `wetSpread` / `snowSpread` yayılma sınırı, `patchSize`; yalnız görünüm, pipeline +0, şehir GPU'sunda fark yok. W7'ye kar maskesi notu. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-27 | v2.29 | Faz W W6 kapandı: kullanıcı görsel kabulü |
| 2026-11-27 | v2.30 | Faz W W5 kapandı: kullanıcı görsel kabulü. Sırada W7. |
| 2026-11-27 | v2.31 | Faz W W7: yamalı terrain karı LOD geçişinden sonra yükselir. Yağış siperi ve açık birikinti yükselmeyi sınırlar. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-27 | v2.32 | Faz W W7 kapandı (kullanıcı görsel kabulü). Sırada W8: canlı yüzey fiziği. |
| 2026-11-27 | v2.33 | Faz 6 başladı. Rapier World'e bağlandı ve G8 canlı collider'a geçti. FPS Sandbox karakteri, Starter checkpoint, araç ve Recast ilk uygulamaları; FPS pilotu için üretim build'i ve alt dizin açılışı. Kapı açık (mimari v1.98). |
| 2026-11-27 | v2.34 | 6a: Collider, Blocking Volume ve model için ortak Ignore / Overlap / Block kuralları, aktör çarpışma durumu checkpoint'e bağlı. Fizik testleri eski döngüden çıktı. Temas, darbe ve davranışın tick aralığı, zamanlayıcısı ve ömrü World'de (SDK 0.1.20). |
| 2026-11-27 | v2.35 | 6a tamamlandı. Eski test döngüsü ve bağlama köprüsü kaldırıldı (`0bf38e7`). Hücre yeniden yükleme ve kalıcı durum (`073d703`, `cd514d9`), çözülmüş fizik gövdeleri (`4bd4e49`), debug zaman kontrolleri (`e9b5f30`). Odaklı kapanış 70 test, katman denetimi ve Chrome/WebGL2 duraklatma ölçümü. Faz 6 ortak kapısı açık. |
| 2026-11-28 | v2.36 | 6b: `forge.viewModel@1` ve kamera servisiyle etkin model seçimi (SDK 0.1.21). Modelin ayrı görüş açısı, kendi derinliği ve dünya görüntüsünün korunması odaklı Chrome WebGPU ve WebGL2 testlerinde geçti. FPS Sandbox görsel kabulü açık. |
| 2026-11-28 | v2.38 | 6b karakter hareketi planı (Faz 6, "6b karakter hareketi"): düz zeminde takılan `capsuleSweep` yerine Forge'un taşınmış çözücüsü `CharacterMovementService`'in arkasına; beş adım, regresyon testleri ve oynanış kabulü. Golden Hour ve açık kaynak araştırması; yedek Rapier `KinematicCharacterController`. Kod değişmedi. |
| 2026-11-28 | v2.39 | 6b karakter hareketi Forge çözücüsüne geçti. 107 odaklı test, dört kayıtlı proje ve iki pilotun gerçek WebGPU oynanış denemesi geçti. Kullanıcı oynanış kabulü açık. |
| 2026-11-29 | v2.40 | Faz 6c tamamlandı. Starter TPS blend space ve WebGPU hız tamponu/TRAA, Particle Effect önizlemesi ve atlası, Starter yağmur klibi, HUD ve üretim checkpoint akışı doğrulandı. SDK 0.1.24, mimari v1.104. Sıradaki motor işi 6d araç giriş/çıkışı. |
| 2026-11-29 | v2.41 | Faz 6d tamamlandı. Güvenli araç giriş/çıkışı, araç varlığı ve tekerlek editörü, spline AI ve Starter Vehicle Pilot. 99 odaklı test, WebGPU ve WebGL2 sürüş ve editör doğrulaması. SDK 0.1.25, mimari v1.105. |
| 2026-11-29 | v2.42 | Faz 6e Navigation Volume ve Recast önizlemesi (`25dcd0f`), animasyonlu RTS Scout (`acc88a6`), `/rts-6e/` üretim paketi ve 48 odaklı test doğrulandı. K4/K11 açık. |
| 2026-11-29 | v2.43 | K4/K11 tarayıcı matrisi ve WebGPU ile WebGL2 compute karşılaştırması R1'de ölçüldü. Yoğun örnekte WebGL2 CPU kare süresi p95 22,20 ms, WebGPU 5,30 ms. Üretim kapsamı kararı açık. |
| 2026-11-29 | v2.44 | Faz 6e kapandı. Kullanıcının masaüstü Chrome ve Edge, WebGPU ve açık WebGL2 test kipi kararı uygulandı (`46bd0f1`). Faz 6 ortak kapısı açık. |
| 2026-11-29 | v2.45 | Kullanıcı Faz 6b görsel kabulünü onayladı. Karakter hareketinin oynanış kabulü ve oynanış araçlarının kalan doğrulamaları açık. |
| 2026-11-29 | v2.46 | Kullanıcı oynanış testini onayladı. Faz 6 açık işlerle kapatılıp arşive taşındı (`725739f`); v2.47'de geri alındı. |
| 2026-11-29 | v2.47 | Faz 6 yeniden açıldı (kullanıcı: kapanış hatalıydı, faz bitti sanılmıştı). Oynanış kabulü geçerli. Kod aramasıyla denetim: 6c'nin tamam işareti erkendi (INV-C04, C05, G23, H21 yok); 6b'de INV-F05, F06, F09, D47, D27 açık; `testing/` / `legacy/` silinmedi. Mimari v1.107'de kaldı. Yalnız belge; kapı koşulmadı. |
| 2026-12-03 | v2.61 | Faz 6 S10a (`259c8a1`): SDK 0.1.31 `DataAssetsKey` ile kimliğe ve türe göre kayıtlı veri okuma. Başsız proje başlatma, SDK ve 22 odaklı test, gerçek WebGPU oyun senaryosu ile tip, katman, SDK ve Node yükleme denetimleri geçti. Sırada S10b. |
| 2026-12-03 | v2.62 | Faz 6 INV-F03 (`41efbc6`): oyun hook'u karantinası, World tick'i ve proje doğrulamasında hata raporlama. `boot` ve `checkProjects` 20 kontrolü geçti. |
| 2026-12-03 | v2.63 | Faz 6 S10b (`00d5f4e`): veri tablosunda hizalı sütunlar, iç içe nesne sütunları, arama, sıralama ve sütun filtresi. Satır kimliği sıralama ve filtrede korunur. Gerçek WebGPU editöründe doğrulandı. |
| 2026-12-03 | v2.64 | Faz 6 S10c (`a9eb8a5`): Type Table aynı türdeki kayıtları bir arada gösterir, değişiklik kaynak dosyanın asset oturumuna gider. İki dosyaya düzenleme, kayıt, geri alma ve yineleme gerçek WebGPU editöründe doğrulandı. |
| 2026-12-03 | v2.65 | Faz 6 S10d (`2eb042a`): değişen hücre vurgusu, Git HEAD'e geri alma, türle sınırlı referans seçici, oyun modülünün veri doğrulayıcısı. SDK 0.1.32. Git ve çapraz kayıt akışı gerçek WebGPU editöründe doğrulandı. |
| 2026-12-03 | v2.66 | Faz 6 INV-D27 (`b040676`): Gameplay Spline aktörü, viewport'ta nokta düzenleme, Road Decorations ve araç AI'nın aynı rota eğrisi. Nokta düzenleme gerçek WebGPU editöründe, rota örnekleme ve araç davranışı Node testlerinde doğrulandı. |
| 2026-12-03 | v2.67 | `f9592d4`: `src/engine/legacy/` ve `testing/` boşaldı, iki katman kuralı kalktı; eski döngüyle koşan referans kod `tests/reference/forge-webgl/`'e taşındı; `verify:layers` temiz. `6f99122`: level ayarlarına `gravity` ve `killZ`, Play'de fizik yerçekimi ve Kill Z'de oyuncunun doğma noktasına dönmesi (`postPhysics` tick'i). Bu belgede yalnız `verify:layers` yeniden koşuldu. |
| 2026-12-03 | v2.68 | Faz 8 başladı (kullanıcı): döküm, 8a–8j, kararlar F8-A … F8-J (mimari A14). Faz 6 kapısı ve Ridgebound pilotu beklenmez; deneme sahnesi ve kapı `samples/offroad` (Forge off-road test dünyası + Doruk K-180 v2); araç verisi `content/packs/vehicles/`. Sırada 8a. |
| 2026-12-09 | v2.89 | ALWR adım 2 (`dec31a10`, Codex yazdı, Claude inceledi): materyali ortak bitki türleri tek GPU grubunda birleşir. World Builder alçak poz, gölge açık: gönderim 5,7 → 3,1 ms, ana iş parçacığı 6,3 → 3,6 ms, dispatch 255 → 114, GPU aynı; gölge kapalı GPU +0,16 ms. İlgili 207 test, typecheck, `verify:layers`, `verify:file-size` ve `smoke:render` (69/69) geçti; tam kapı koşulmadı. Voxel (ALWR-1/2) ertelendi (kullanıcı kararı) |
| 2026-12-09 | v2.88 | ALWR adım 1 (`9923dd32`): hiçbir örneği ulaşmayan görünüm cull göndermez; World Builder kuşbakışı dispatch 441 → 42, gönderim 2,9–3,4 → 1,8 ms, GPU cull 1,18 → 0,13 ms. Adım 2 kararı: aynı bitki ailesinin prototipleri tek GPU grubunda birleşir (Codex uyguluyor) |
| 2026-12-09 | v2.87 | ALWR-0 kapandı: `__forgeDev.step` animasyon karesini bekler, `gpuTime` kendi karesini okur; `measure:impostor` gönderimi parçalarına ayırır (`tests/smoke/frameParts.ts`). Eski adımlı GPU / gönderim ortalamaları geçersiz, G6 gönderimi Derekavak P2'de 2,9–3,6 ms. World Builder'da darboğaz batch başına compute gönderimi; sıradaki öneri boş görünüm gönderimini atlamak (kullanıcı onayı bekliyor) |
| 2026-12-04 | v2.76 | Faz 6 kapandı. `npm run gate` geçti (3.241 Vitest testi, 122 editör smoke ve 5 üretim smoke testi). Genel kullanıcı kabulü 2026-12-03, envanter kabulü 2026-12-04. [Bölüm arşivde](../archive/PHASE_6.md). |
| 2026-12-04 | v2.75 | Faz 8g (`336519c`, `31b32e8`) uygulandı. K-180 tekerleklerinin altındaki terrain'i bekliyor, açılışta göçük 0. Göçük mesh'te, boya aşınması TSL'de, enkaz instanced (düşen ve ayakta), kopan parça kendi mesh'leriyle. İlk göçük ve ilk kırılma 0 pipeline, en uzun kare 17–19 ms (WebGPU ve WebGL2). SDK 0.1.36 yalnız snapshot sırası (`a6123a3`'ün birleşim üye sırası). Odaklı testler (115), typecheck, `verify:layers`, `verify:node-load`, `verify:file-size`, `verify:assets`, `verify:sdk-api` ve `check:projects` geçti. `smoke:render` push öncesi. Görsel kabul kullanıcıda |
| 2026-12-03 | v2.73 | Faz 8e (`09ba016`, `c206f5c`, `244af43`) ve 8f (`c5c2685`, `f1fe5dd`, `4d60c5f`, `72951d6`, `e66f9f0`, `e4b478b`, `3bc99cc`) uygulandı; gerçek WebGPU'da göçük, kısmi / tam kırılma, kayıt turu ve çamur / kar sesi. Heightfield'da ankraj desteği düzeltildi. Deneme nesneleri F8-O gibi `samples/offroad`'da (starter'a alınınca referans projesinde çift GUID çıktı). Açık: K-180'in yüklemede şasiye oturması |
| 2026-12-03 | v2.72 | Faz 8e / 8f dökümü; kullanıcı kararları F8-K … F8-O (öneriler gibi): bileşenle bağlama, bileşen durumunda GUID anahtarlı kayıt + model özeti, yüklemede bake ve enkaz çizimi 8g'de, prosedürel lastik sesleri; navigasyon, deneme nesneleri, K-180 göçük verisi ve `DamageServiceKey` varsayılan. "Bu hafta Codex yok" notu kalktı. Yalnız belge |
| 2026-12-03 | v2.71 | Faz 8d kalıcılık (`1787e1d`): Forge'un iz kodlayıcısı ve kaba katmanı 11 kontrolüyle taşındı; `forge.terrainTracks@1` kayıt durumu, `CheckpointService.provideState` (SDK 0.1.34), kayıttan açılan Play'de pencere ve yeniden dolma hızı; birikinti yatağı çizilen izlerden, iz değişince en çok 10 Hz yeniden dolum, 128 × 128'e sığana kadar inceltme. Gerçek WebGPU'da `samples/offroad`: kayıt / yükleme turu (4 KB, 0,43 mm) ve çukurda birikinti (kuru → 2,37 → 3,46 m²). Odaklı testler (276), typecheck, `verify:layers`, `verify:node-load`, `verify:file-size`, `verify:sdk-api` geçti; `smoke:render` push öncesi. |
| 2026-12-03 | v2.70 | Faz 8b iz çizimi (`4cb73cf`): ıslak teker izi ve iz texel'leri motorda (Forge testleri yeniden yazıldı), TSL öteleme / berm / profil rengi / ıslaklık / ıslak iz, `copyTextureToTexture` ile kısmi yükleme (WebGL2'de tam), iz penceresinde CDLOD detayı, ikize çizildiği anın texel kopyası; `__forgeDev.terrainTracks`. Gerçek WebGPU'da `samples/offroad` çamurunda GPU − ikiz en çok 0,49 mm. Odaklı testler (274), typecheck, `verify:layers`, `verify:node-load`, `verify:file-size` geçti; `smoke:render` push öncesi. Görsel kabul kullanıcıda. |
| 2026-12-03 | v2.69 | Faz 8: `content/packs/vehicles` + Doruk K-180 v2 ve `samples/offroad` (`3c84fb4`; `npm run world:offroad`, Faz 8'in ertelenmiş 2 Forge A kontrolü taşındı); 8a çalışma anı izleri (`03fe9f2`): World alt sistemi, sanal zemin ofseti, `?debug` `tracks`. Gerçek WebGPU'da çamurda 19,3 cm iz. Kullanıcının sürüş denemesi bekliyor; sırada 8b. |
| 2026-12-03 | v2.60 | Faz 6 S5 (`8e29945`): modelin klip zaman çubuğunda olay işaretleri. SDK 0.1.30 `onAnimationEvent` aboneliği. Testler klip başlangıcını, çoklu döngü geçişini, oynatma hızını ve karışımdan çıkışı doğruladı. On iki odaklı test, üç gerçek WebGPU senaryosu, tip, katman, SDK ve Node yükleme denetimleri geçti. Sırada S10a. |
| 2026-12-03 | v2.59 | Faz 6 S4 (`c701064`): isimli model soketleri, kemik listesi, canlı eksen önizlemesi ve animasyonla taşınan model bağlantıları. SDK 0.1.29. Sekiz odaklı test, üç gerçek WebGPU editör senaryosu, tip, katman, SDK ve Node yükleme denetimleri geçti. Sırada S5. |
| 2026-12-03 | v2.58 | Faz 6 S3 (`0a29d33`): model editöründe klip listesi, oynatma ve zaman çubuğu. Details ile aktör sınıfı editöründe GLB klip seçimi ve geri alma. Üç odaklı gerçek WebGPU tarayıcı senaryosu, uygulama ve smoke tip denetimleri ile katman denetimi geçti. Sırada S4. |
| 2026-12-02 | v2.57 | Kullanıcı onayları (yalnız belge): Faz 7 görsel kabulü (Island, Coast, WbPilotValley, Derekavak, göl; faz kapandı, bölüm `docs/archive/PHASE_7.md`'ye taşındı, su yüzeyleri sonradan iyileştirilebilir; göl / nehir / okyanus ekosistemleri PLE planında sürer), Faz 6 S11 ve S1 gerçek WebGPU oynanış kabulü (oyun modları, oyuncu kontrolcüsü ve kamera devri, etkileşim kutuları işaretlendi), PG8.4 ve PG8.5e görsel kabulü ve performans eşiği. |
| 2026-11-29 | v2.53 | S1 etkileşim uygulandı (`148b41f`; kullanıcı kararları: ±60° yatay koni, davranış olayı + servis, odak varsa önce etkileşim, pilot yalnız Starter): `gameplay/interaction`, `InteractionKey`, `BehaviorEvent` `interact`, third / first-person denetleyicilerinde öncelik; Starter TPS pilotunda kapı, starter paketinde `InteractionPrompt`. SDK 0.1.27, mimari v1.112. Forge'un sensör tetiklemesi ve kontrolleri taşınmadı, "externally emitted interact" uyarlandı (`forge-engine-tests.tsv`). Odaklı testler, `verify:layers`, `verify:sdk-api`, `verify:assets`, `check:projects`, üç Play denetimi (WebGL2 smoke) geçti; tam gate koşulmadı. Kullanıcı kabulü ve FPS Sandbox pilotu açık. |
| 2026-11-29 | v2.52 | FPS Sandbox First Person moduna göçtü (oyun deposu `242a5e3`): level `settings.gameMode` starter paketinin FirstPerson'ı; oyunun `src/player.ts`'inde yalnız silah sunumu, nişan FOV'u (`PlayerViewKey.setFov`) ve hitscan kaldı. S11'de açık: kullanıcının gerçek WebGPU'da görsel / oynanış kabulü. Yalnız belge |
| 2026-11-29 | v2.51 | S11 uygulandı: dört denetleyici bileşeni ve lokomotif animasyonu (`gameplay/controllers`, `features/controller`), `forge.gameMode/1` asset'i ve starter paketinde ThirdPerson / FirstPerson / TopDown (kullanıcı kararları: asset, paket + UAL1 modeli, ayrı animasyon bileşeni, FP sunumu oyunda). Starter pilotları, RTS örneği ve `create-project` motorun modunu kullanır; iskelet klip seçimi konum değişince silinmiyor. SDK 0.1.26, mimari v1.111. Odaklı testler, `verify:layers`, `verify:sdk-api`, `verify:assets`, `check:projects` ve dört Play denetimi (WebGL2 smoke) geçti; tam gate koşulmadı. Kullanıcı kabulü ve FPS Sandbox göçü açık. |
| 2026-11-29 | v2.50 | S11 düzeltmesi (kullanıcı): motor bakış açısını hazır verir, tür kuralları oyunda; third-person, first-person ve araç aynı turda (FPS Sandbox M1 pilot), tepeden / RTS kamerası dördüncü; birim seçimi ve komutlar ertelendi. Mimari v1.110 |
| 2026-11-29 | v2.49 | Oyun modu sınırı S11 (kullanıcı, öneri): kontrol aktöre bağlı denetleyici bileşeninde, `gameplay`'de, SDK'dan; Game Mode veri; kit paketi ve manifest alanı yok; "türe özgü taksonomi" kuralı ve FPS kararı değişmedi. Mimari v1.109 |
| 2026-11-29 | v2.48 | Faz 6 kapsam kararları S1–S10 (kullanıcı, öneriler). Veri tabloları denetiminde bulunan: oyun veri asset'ini SDK'dan okuyamıyor, tablo ThreeAges ihtiyacını karşılamıyor (S10). Excel / Sheets yapıştırması yok; eski değer git'teki son commit. Mimari v1.108, `PORT_LOG` §1. Yalnız belge; kod yok. |
| 2026-11-26 | v2.28 | Faz W W6 halkalar ve birikintide rüzgâr (`95e0ae5`): ortak halka düğümü (CPU ikizi `rainRipples.ts`), sıklık anlık yağmurla, uzakta / siper altında yok, simülasyon saati; materyal birikintisi, ıslak yama (hafif) ve `forge.puddle` suyu; materyal birikintisinde prosedürel rüzgâr tepeleri; WES `rippleStrength`, `rippleSize`, `rippleDensity`, `windRippleStrength`; `puddleAccept` çizilir. Smoke'lar pipeline +0. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-26 | v2.27 | Faz W W5 sonrası (kullanıcı kararları; `4522d2d`, `d56944d`, `4c56ffa`, `38a80f2`, `8acbf1c`, `3581aad`): SSR roughness + Fresnel ağırlığıyla ve ortam yansımasının yerine (MRT `specular`), Post Process SSR ayarları, alfa kesimli yüzey SSR almaz; ıslaklık üç kademe (koyulaşma, ıslak yama, ayna birikinti; yalnız düz zeminde); `forge.puddle` `followWeather`. W6 yeniden kapsamlandı, çukur haritası Faz 7 sonrasına. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-26 | v2.24 | Faz W W4 kapandı (kullanıcı görsel kabulü). Sırada W5: yağışla ıslanma, karlanma, kuruma (yeni oturumda). |
| 2026-11-26 | v2.23 | Faz W W4 statik mesh örtüsü (`4989204`): ıslaklık ve kar yüzün normaline göre bütün statik yüzeylere (materyal, GLB materyali, şekil, yol, HLOD, ailesiz foliage) ve terrain'e aynı kuralla; `forge.material` `weather`, WES dikey / rüzgâr payı. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-26 | v2.22 | Faz W W3 kapandı (kullanıcı görsel kabulü). Sırada W4: statik mesh örtüsü (yeni oturumda). |
| 2026-11-26 | v2.21 | Faz W W3 yağış siperi (`41247b8`): iki kademeli yukarıdan derinlik haritası (statik, şekil, yol, HLOD), GPU güdümlü culling'de `cover` görünümü; çatı altında yağış, terrain'de kar / ıslaklık yok. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-26 | v2.20 | Faz W W2 ve W2b kapandı (kullanıcı görsel kabulü). Sırada W3: yağış siperi. |
| 2026-11-26 | v2.19 | Faz W W2b (kullanıcı, 2026-11-26): hava bulutları ve gökyüzünü sürer (`5c38a84`): WES `weatherSky` (ön ayar başına örtü, opaklık, renk, gölge, gök kapalılığı), ışıklı bulut gövdesi, kapalı gök ve Sky Light. W2 ve W2b kullanıcı görsel kabulü bekliyor. |
| 2026-11-26 | v2.18 | Faz W W2 zamanlı hava geçişi (`f642867`): ön ayarlar pay olarak karışır, havayı okuyan her yer karışımı görür, Sky Light hız sınırında, yarım geçiş kayıttan sürer; SDK 0.1.17 `transitionWeather`. Kullanıcı görsel kabulü bekleniyor. |
| 2026-11-26 | v2.17 | Bitki planı PG5b adım 6 (`8710f0c`, v0.23): karışık orman (`stand`), genç ağaçlar, altı World Builder örtüsü; kullanıcı görsel kabulü. PG5b ve PG5 kapandı. |
| 2026-11-25 | v2.16 | Faz W W1 kapandı (kullanıcı görsel kabulü). Sırada W2: zamanlı hava geçişi (yeni oturumda). |
| 2026-11-25 | v2.15 | Faz W W0 kapandı (kullanıcı tasarım 9'un mekanizmasını onayladı); W1 yağış görseli (`49c76ce`): geç katman, yağmur / kar hacimleri, WES `precipitation` ayarları. Kullanıcı görsel kabulü bekleniyor; sırada W2. |
| 2026-11-25 | v2.14 | Bitki planı PG5b adım 5 (`e1891dd`, v0.22): türler (Maple, Birch, Oak, Poplar, Pine, Hazel) tek üreticide, meshopt'lu çıktı, eski sürümler kalktı; kullanıcı görsel kabulü. Sırada adım 6 (World Builder örtüleri). Faz W ayrı oturumda sürer. |
| 2026-11-25 | v2.13 | Faz W W0: `forge.worldEnvironment@3`, SDK `WorldEnvironmentServiceKey` (0.1.16), yağış okuması, saf yüzey durumu modeli (Codex), `measure:weather` tabanı (`cb0a856`). Kalan: tasarım 9'un mekanizma onayı (kullanıcı). Sırada W1. |
| 2026-11-25 | v2.12 | Faz 5 kapandı (kullanıcı görsel kabulü); bölüm `docs/archive/PHASE_5.md`'de. Faz W başladı: W0. |
| 2026-11-25 | v2.11 | Faz W: HK8–HK10 kapandı (kullanıcı, öneriler gibi); açık HK yok. Yüzey fiziği mekanizması (tasarım 9) W0'da onaylanır. |
| 2026-11-25 | v2.10 | Faz W: HK1–HK7 kapandı (kullanıcı, öneriler gibi); terrain yüzey fiziği yağışla değişir (kullanıcı): yüzey fiziği sözleşmesi ve W8 eklendi, kapı W9. Açık: HK8–HK10. |
| 2026-11-25 | v2.09 | Faz W (hava) açıldı (kullanıcı; yalnız plan): yağış görseli, zamanlı hava geçişi, yağış siperi, statik mesh'te kar / ıslaklık, yağışla ıslanma / kuruma, su birikintisi + halkalar, terrain kar yüksekliği; adımlar W0–W8, HV-01–12. Açık kararlar HK1–HK7 kullanıcıda. |
| 2026-11-25 | v2.05 | World Builder açık level'a kurar, sahne ayarları kalır; Outliner klasörleri (`5b8f6fa`, kullanıcı kararı; adım 8'in "yeni level" kararı kalktı). İlgili vitest 389, editör spec'leri 21 |
| 2026-11-25 | v2.04 | 5d adım 10 teknik kapı: tam kapı (2.733 test, editör 99 + 99 WebGPU), G8, ölçümler bütçede; HLOD KTX2 (`eab26b4`), `.forge-cache` izleyicisi (`ded16da`), akış ölçüm level'ı üretilmiş modelsiz. Faz 5 toplu kabulü kullanıcıda |
| 2026-11-25 | v2.03 | 5d adım 9 (PG5 E + F, `88913ec` … `f838402`): kararlar (kullanıcı, öneriler gibi); önizlemeler, onay sayfası (SDK 0.1.15), `generated` kaynağı, tekil bitki ve yerleşim ağacı, starter'a Hazel + MeadowGrass çıktısı. `worldBuilder.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda. Sıradaki: adım 10 (5d kapısı, Faz 5 toplu kabulü) |
| 2026-11-25 | v2.02 | 5d adım 8 (`54161a3`): kararlar (kullanıcı, öneriler gibi: yeni level, su notla, starter bitki / kaya, asset'ler GUID, Add Pack); World Builder penceresi, `/__forge/world-random`, önizleme worker'ı. `worldBuilder.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda. Sıradaki: 5d adım 9 (bitki tarafı, karar 6) |
| 2026-11-25 | v2.01 | 5d adım 6'nın ve yol modeli tekrarının görsel kabulü (kullanıcı). Sıradaki: 5d adım 8 (B13) |
| 2026-11-25 | v2.00 | 5d adım 6 (`c3f7f0e`): kararlar (kullanıcı, öneriler gibi: araç seçilince, hedef saklanmaz, 7 araç + eylemler, Fill 20.000); Foliage fırçası, darbe başına undo, level parçası kaydı; hücresiz level'da boyanmış foliage oyunda çizilir. Yol modeli segment boyunca tekrarlanır (`ec45418`, kullanıcı kararı). `foliagePaint.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda. Sıradaki: 5d adım 8 (B13) |
| 2026-11-25 | v1.99 | 5d adım 4'ün, terrain Details / Paint düzeninin ve panel adlarının görsel kabulü (kullanıcı) |
| 2026-11-25 | v1.98 | 5d adım 5'in görsel kabulü (kullanıcı). Sıradaki: 5d adım 6 (B09) |
| 2026-11-25 | v1.97 | 5d adım 5 (`49d6c09`): kararlar (kullanıcı, öneriler gibi: mesh tanımdan üretilir, süsleme Faz 6, iki ayrı Apply, seçim sayfanın ayarlarında, ek ajan komutu yok); Landscape Splines kipi ve yol mesh'leri (saf üretici Codex); içe aktarıcı ve asset dizini spline mesh'lerini tanır. `landscapeSpline.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda. Sıradaki: 5d adım 6 (B09) |
| 2026-11-20 | v1.96 | Paint kipi Forge'un Brush / Auto Paint sekmeleriyle, Auto Paint kuralları Landscape Mode içinde (`details: "embedded"`), terrain Details'i Name'siz, panel adları Forge'unki (`2a6ef5e`) |
| 2026-11-20 | v1.95 | Terrain Details Forge'un Landscape düzeninde (`775da8b`, kullanıcı kararı): `details: "tool"` sunumu (SDK 0.1.14), araç düğme ızgarası; seçili terrain üstünde gizmo sürüklemesi düzeltildi |
| 2026-11-20 | v1.94 | 5d adım 4 (`4651b3b`): kararlar (kullanıcı, öneriler gibi: asset hemen yazılır, taşıma yalnız terrain, `worldTerrainMove` su kısmı Faz 7, heightmap yalnız editörde); World Terrain oluşturma, Expand, taşıma, heightmap içe / dışa; kayıtta global harita revizyonu ve geç olay düzeltmeleri. `worldTerrainMove` 1 A → **A 991 / 1.021**, 3 A Faz 7'ye. `landscapeWorld.spec.ts` forceWebGL + gerçek WebGPU'da geçti. Görsel kabul kullanıcıda |
