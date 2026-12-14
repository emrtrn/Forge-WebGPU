# PSL · Prosedürel yerleşim düzeni

**Sürüm:** v0.2 · 14 Aralık 2026
**Durum:** PSL.0 ve PSL.1 uygulandı. Ölçümler ve çekimler kayıtlı.
Kullanıcının görsel kabulü bekleniyor. PSL.2 başlamadı.
**Kaynak:** Kullanıcının gözlemi (2026-12-13: `mountains` + iki kasaba seçilince
dağ oyuluyor, kasaba bir çukura kuruluyor) ve referans görseller
(`C:\Users\emret\Desktop\Referans Görseller\roads\Yerleşim Desenleri`).
**İlgili belgeler:** [PRI yol planı](PRI_PROCEDURAL_ROADS_PLAN.md) (ağ PRI.3,
patika PRI.4, merdiven ve istinat modeli PRI.10),
[bina planı](PROCEDURAL_BUILDINGS_AND_URBAN_ENVIRONMENT_PLAN.md) (§7.3'ün
yerleşim eksikleri bu plana geçti), [dünya üretimi mimarisi](FORGE_WEBGPU_WORLD_PRODUCTION_ARCHITECTURE.md)
(E9 bu plandır), [mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md) (§8 PSL kararları).

> **Hedef:** Yerleşim araziye otursun, araziyi oymasın. Dağda ve tepede
> yerleşim yamaç omzuna, vadi tabanına ya da eteğe kurulur; sokakları eş
> yükselti eğrisini izler, evleri teraslarda basamaklanır, kotları serpantin
> bir ana yol ve merdivenli yaya yolları bağlar. Düz arazide desen
> kullanıcının seçimidir: organik, doğrusal, ışınsal, ızgara ya da karma.

Bu plan yerleşimin **yerini, araziyle ilişkisini ve sokak desenini** kapsar.
Yolun gövdesi (kesit, kaplama, kavşak) PRI'de, binanın biçimi bina planındadır.

---

## 1. Başlangıç durumu (13 Aralık 2026, kodla doğrulandı)

### 1.1 Çukurun nedeni

1. **Yer araziye bakmadan seçiliyor.** [randomWorld.ts](../../src/engine/worldbuilder/randomWorld.ts)
   yerleşim merkezini harita içinde rastgele seçiyor. Yalnız yerleşimler
   arası ve kıyıya uzaklığı denetliyor. Vadide merkez vadi tabanına
   konuyor; öteki arazi biçimlerinde yamaç, sırt ya da omuz ayrımı yok.
2. **Rölyef yerleşim çevresinde sıfırlanıyor.** Rastgele dünya
   `relief.clear.settlements = { inner: 40, falloff: 200 + 200·scale }`
   yazıyor. [briefTerrain.ts](../../src/engine/worldbuilder/briefTerrain.ts)
   bu korumayı `macroRelief`'in ağırlığına çeviriyor; ağırlık 0'da dağın
   yer değiştirmesi (`lift` dahil) tamamen sıfır, tepelerin yalnız %35'i
   (`HILLS_KEPT_CLEAR`) kalıyor. Yerleşimin `radius`'u da korumanın
   yarıçapına ekleniyor.
   - 2 km `mountains`, `medium` dağ: dağ yaklaşık 217 m, kasaba yarıçapı
     320 m. Merkezden ~360 m'ye kadar taban düz ve dağın tabanı (`lift`)
     da silindiği için çevresinden alçak, ardından ~300 m'de 217 m'ye
     tırmanıyor. Sonuç düz tabanlı, duvarları dik bir çanak.
3. **Düz zemin deseni organiğe çeviriyor.** Çanak düz olduğu için
   `siteSelection` yeri kaydırmıyor, `contourFollow` sokakları "düz zemin"
   (`CONTOUR_MIN_SLOPE_DEG = 3`) görüp organik büyüyor, teraslar devreye
   girmiyor.

Yollar da aynı korumayı kullanıyor (`clear.roads`); bu, iki köy arasındaki
yolun geçitten geçmesini sağlıyor. Yol koruması bu planın konusu değil;
PRI.3 ağı kurarken aynı ilkeyi (§5.2) kullanabilir.

### 1.2 Var olan parçalar

| Parça | Kod | Durum |
|---|---|---|
| Yer puanlama | `siteSelection.ts` | Var: çekirdek eğimi, su, yol yakınlığı, bakı, yükseklik. Eğimi `local` sınıfının sınırını (neutral: 14°) aşan çekirdek elenir |
| Çekirdek büyütme | `core.ts` `growCore` | Var: merkezden yürüme uzaklığıyla yapılaşabilir hücreleri alır, vadiyi izler; sınır yine `local` eğimi |
| Eş yükselti sokağı | `streets.ts` `contourFollow` | Var: eğimde sokak eş yükselti eğrisini izler, ayrıldığı sokak yokuşun bağlantısıdır |
| Organik sokak | `streets.ts` `organic` | Var |
| Doğrusal | `stages/streets.ts` | Kısmen: yalnız "iç sokak yok", evler ana yol boyunca |
| Izgara, ışınsal | — | Yok; profilde ağırlıkları var, uyarıyla yok sayılıyor |
| Karma (hybrid) | — | Yok |
| Desen seçimi | Bölge profili `streetPattern` | Tek profil (`neutral`: linear 2, organic 1, contourFollow 1, `blockSize` 40–110) her arazide aynı karışımı tohumla seçiyor |
| Teras, istinat duvarı, giriş basamağı | `terraces.ts`, `stages/buildings.ts` | Var: pad yanında kot farkı > 0,8 m ise duvar, girişte basamak, büyük açık pad teraslara bölünür; yer tutucular `structure.retainingWall`, `structure.stairs` |
| Serpantin güzergâh | `route.ts` | Var |
| Parsel eğimi | `parcels.ts` | Var: düzlem eğimi, sınırı aşan parsel `steep` |
| Tarım arazisi | `stages/landUse.ts`, `parcels.ts` (`agricultural`) | Var; yamaçta teras yok |
| Ağ | `randomWorld.ts` (Prim) | PRI.3 değiştirecek: önce ağ, yerleşim ağın düğümüne (PRI-K16) |

## 2. Kararlar (kullanıcı, 2026-12-13)

Mimari rapor §8'de "PSL kararları" olarak kayıtlı.

| ID | Konu | Karar |
|---|---|---|
| PSL-K1 | Belge | Yerleşimin yeri, araziyle ilişkisi ve sokak deseni bu planda. Yol gövdesi PRI'de, bina biçimi bina planında. Bina planı §7.3'ün yerleşim eksikleri bu plana geçer |
| PSL-K2 | Yer seçimi | Yerleşim yeri araziden seçilir: yerleşim koruması uygulanmamış makro rölyefte puanlanır. Dağlık arazide adaylar vadi tabanı, eyer, yamaç omzu, dağ eteği, nehir kenarı. PRI.3 gelince adaylar ağın düğümleriyle birleşir (PRI-K16) |
| PSL-K3 | Rölyef uyumu | Yerleşim rölyefi silmez. Koruma "sıfırla" yerine "yerel seviyeye yumuşat"tır: dağın geniş ölçekli eğilimi ve ortalama yüksekliği kalır, çekirdekteki eğim desenin sınırına iner. Bant çekirdek ve kısa bir geçişle sınırlıdır. Çevresinden alçak düz taban (çukur) oluşmaz |
| PSL-K4 | Eğimli çekirdek | Eğimli çekirdekte desen her zaman eş yükselti (`contourFollow`), kullanıcının seçiminden bağımsız. Serpantin ana yol omurga olur; evler teraslarda, kotlar arası merdivenli yaya yolu. Eşik ölçülerek seçilir |
| PSL-K5 | Sığmayan yerleşim | Önce çekirdek vadi ya da yamaç boyunca uzar. Yetmezse yerleşim, yolla bağlı birkaç mahalleye (ayrı çekirdek, aynı yerleşim) bölünür. Yine sığmayan program raporlanır. Yerleşim sessizce küçültülmez, arazi oyulmaz |
| PSL-K6 | Düz arazide desen | Düz çekirdeğin deseni World Builder penceresinde seçilir (`Settlement Layout`). Seçim brief'e yerleşim başına `layout` olarak yazılır; ajan yerleşim başına ayrı yazabilir. Bölge profilindeki desen ağırlıkları kalkar, `blockSize` kalır. Geri uyumluluk istenmiyor |
| PSL-K7 | Sıra | Önce çukur düzeltmesi ve dağda eş yükselti (PSL.0–PSL.3). Sonra pencere seçimi, organik ve doğrusal (PSL.4). Işınsal, ızgara ve karma PRI.3 ağından sonra (PSL.5–PSL.7); ışınsal ağın çok kollu düğümüne oturur |
| PSL-K8 | Teras ve merdiven | Var olan `terraces.ts` ve pad hattı kullanılır, yeni sistem kurulmaz. İstinat duvarı ve merdiven modeli bina planı PB1 / PB5 ve PRI.10'dan gelir; o zamana kadar yer tutucu |

## 3. Desenler

| Desen | Zemin | Seçim | Kaynak | Faz |
|---|---|---|---|---|
| Eş yükselti (Contour Following) | Eğimli çekirdek | Otomatik (PSL-K4) | Var (`contourFollow`), omurga ve merdiven yeni | PSL.2–PSL.3 |
| Organik | Düz | Pencere | Var | PSL.4 |
| Doğrusal (Linear) | Düz ya da dar vadi tabanı | Pencere | Kısmen; ana yol boyunca uzayan çekirdek ve arkasında uzun tarla şeritleri yeni | PSL.4 |
| Işınsal (Radial) | Düz | Pencere | Yeni; merkezde meydan, ağın çok kollu düğümü, ışın ve halka sokaklar | PSL.5 |
| Izgara (Grid) | Düz | Pencere | Yeni; döndürülmüş ızgara bölgesi, adalardan dikdörtgen parsel (bina planı Ek A.3 taslağı) | PSL.6 |
| Karma (Hybrid) | Düz | Pencere | Yeni; organik eski çekirdek, çevresinde ızgara ya da ışınsal genişleme; kasaba için | PSL.7 |

Pencerede `Settlement Layout` yalnız uygulanmış desenleri gösterir; desen
geldikçe seçeneğe eklenir.

## 4. Fazlar ve görevler

Doğrulama değişikliğin kapsamıyla orantılıdır (depo `CLAUDE.md`). Her fazın
sonunda kullanıcı görsel kabulü vardır; ışık ve renk ayarı kullanıcıdadır.
İş bölümü: puanlama, yumuşatma, sokak ve parsel geometrisi gibi saf, iyi
tanımlı parçalar imza ve kabul ölçütüyle Codex'e; tasarım, World Builder
bağlantısı, inceleme, kapılar ve commit Claude'da.

**PRI ile ortak dosyalar.** PSL.1 ve PRI.3 aynı yeri değiştirir
(`randomWorld.ts`'in yerleşim ve ağ adımları). İkisi aynı anda ayrı
oturumlarda yürütülmez. PSL.1'in yer puanlaması PRI.3'ün düğüm seçiminin
girdisidir; PRI.3 önce gelirse PSL.1 ağın düğümlerini aday alır.

### PSL.0 · Hazırlık ve taban ölçüm

- [x] Referans dünyalar (`world:random`, sabit tohum, brief'ler
      `.forge-cache/psl/` altında):
      - `PslMountainTowns`: 2 km `mountains`, iki kasaba (kullanıcının gördüğü
        durum),
      - `PslHillVillage`: 2 km `hills`, köy ve mezra,
      - `PslValley`: `valley`, nehirli, köy ve kasaba,
      - `PslPlain`: `plain`, kasaba ve köy (PSL.4 ve sonrası için).
- [x] Çekim betiği (`tests/smoke/psl/`, PRI.0'ın betiğiyle aynı düzen):
      yerleşim başına 150 m'den eğik genel görünüm, 40 m'den yakın, yürüyüş
      yüksekliğinden ana yol ve sokak.
- [x] Yerleşim ölçütleri (makine denetimli; `world:random --json` raporu ve
      `sceneCheck`), yerleşim başına:
      - **çukur derinliği:** çekirdeğin dışındaki halkada (çekirdek kenarından
        dışa 50–300 m) çevrenin, çekirdek zemininden yüksek kalan payı ve
        ortalama kot farkı,
      - **rölyef kaybı:** son zeminin, yerleşim koruması uygulanmamış makro
        rölyeften çekirdekte ve halkada ortalama sapması,
      - çekirdeğin ortalama ve en büyük eğimi, seçilen desen, teras / duvar /
        basamak sayısı, sığmayan program.
- [x] Taban: dört dünyada ölçütler ve çekimler, ilerleme kaydına.

**Kabul:** Taban sayıları ve çekimler kayıtlı; `PslMountainTowns`'ta çukur
ölçütle görünüyor.

### PSL.1 · Çukur düzeltmesi: yer seçimi ve rölyef uyumu

- [x] Yer puanlaması (`engine/worldbuilder/settlementSite.ts` ya da
      `siteSelection.ts`'in genişlemesi, saf ve deterministik): rastgele dünya
      brief'i yazmadan önce yerleşim koruması uygulanmamış makro rölyefi
      (`createMacroRelief`, vadi zemini, tepeler) örnekler. Aday merkezleri
      puanlar: çekirdek alanının düz ya da eş yükselti deseni için uygun
      eğimdeki payı, düzlüğün genişliği, arazi türü (vadi tabanı, eyer, omuz,
      etek, nehir kenarı), suya ve kıyıya uzaklık, yerleşimler arası aralık.
      Bugünkü rastgele deneme döngüsünün yerini alır.
- [x] Rölyef koruması (PSL-K3): `briefTerrain` / `macroRelief`'te yerleşim
      koruması, ağırlığı sıfıra çekmek yerine yer değiştirmeyi geniş ölçekli
      yumuşatılmış hâline çeker (ortalama yükseklik ve eğilim kalır, sırt ve
      tepe gider); çekirdekteki eğim desenin sınırına iner. Korumanın bandı
      çekirdek + kısa geçiş; yeni sayılar ölçülüp yazılır. Brief alanının
      adı ve anlamı değişir; geri uyumluluk istenmiyor, brief'lerin baytları
      bir kez değişir.
- [x] Kasaba ve köy için yer yoksa (PSL-K5): uzayan çekirdek (`growCore`),
      sonra mahalle bölünmesi (PSL.2'de tamamlanır); bu fazda en azından
      raporlanır, çukur açılmaz.
- [x] Etkilenen World Builder testleri ve referans dünyalar güncellenir.

**Kabul:** `PslMountainTowns`, `PslHillVillage` ve `PslValley`'de çukur
ölçütü tabana göre belirgin biçimde düşük; ölçülen eşik ilerleme kaydına
yazılır. Çekimde yerleşim vadiye, omza ya da eteğe oturuyor; çevresinde
çanak yok. Kullanıcı görsel kabulü.

### PSL.2 · Dağda eş yükselti deseni

- [ ] Desen zeminden (PSL-K4): çekirdeğin ortalama eğimi eşiği aşarsa
      `contourFollow`; eşik ölçülüp yazılır. Profil ağırlığı bu kararı vermez.
- [ ] Çekirdek: `growCore` eş yükselti kipinde iki sınır kullanır. Sokak
      eğimi sınırı (`local` sınıfı, sokak eş yükselti boyunca gittiği için
      tutar) ve yapılaşabilir yamaç sınırı (teraslı; `local`'den dik, ölçülür).
      `siteSelection` aynı sınırı okur.
- [ ] Serpantin omurga: yerleşime giren yol çekirdekte kotları firketelerle
      bağlar (`route.ts`'in yönlü A*'ı); eş yükselti sokakları omurgadan
      ayrılır. Sokaklar arası kot aralığı bir ya da iki parsel derinliği ve
      bir teras.
- [ ] Parsel ve pad: sokağın üst ve alt yanında tek sıra parsel; giriş sokak
      tarafında. Pad, istinat duvarı ve giriş basamağı var olan
      `terraces.ts`'ten. Duvar ve basamak sayıları raporda.
- [ ] Mahalle bölünmesi (PSL-K5): tek yamaç programı taşımazsa ikinci çekirdek
      yakın bir omza ya da vadi tabanına, ağın yoluyla bağlı; aynı yerleşim
      kimliği, mahalle başına ayrı sokaklar.

**Kabul:** `PslMountainTowns` ve `PslHillVillage`'da sokaklar eş yükselti
eğrisini izliyor, evler teraslarda basamaklanıyor, kotlar arasında omurga
var; Contour Following referansıyla karşılaştırma çekimi. Sığmayan program
raporda. Bina, yol ve pad çakışması yok (`sceneCheck`). Kullanıcı görsel
kabulü.

### PSL.3 · Yamaç çevresi: merdivenli yaya yolları ve tarım terasları

- [ ] Merdivenli yaya yolları: eş yükselti sokaklarını düşey yönde bağlayan
      `path` sınıfı yollar; basamaklar `structure.stairs` yer tutucusu (model
      PRI.10 ve bina planı PB5).
- [ ] Tarım terasları: yamaçtaki `agricultural` parseller eş yükselti
      boyunca şeritlere bölünür; şeritler arasında alçak istinat duvarı
      (`terraces.ts`'in duvarı). Tarla bitki kuralları teras şeridini kullanır.
- [ ] Yerleşim kenarında teraslardan doğal yamaca geçiş: son terasın ötesi
      rölyefe yumuşak bağlanır.

**Kabul:** Yerleşim çevresinde teraslı tarlalar ve kotları bağlayan merdivenli
yollar; Contour Following referansındaki gibi. Kullanıcı görsel kabulü.

### PSL.4 · Pencerede desen seçimi; organik ve doğrusal

- [ ] Pencere (`src/editor/worldBuilder/worldBuilder.ts`): `Settlement
      Layout` seçimi (Organic, Linear; sonraki desenler eklendikçe). İpucu:
      eğimli yerleşimler her zaman eş yükselti boyunca kurulur. Rastgele dünya
      seçimi (`randomWorldChoices.ts`) ve CLI (`world:random --layout`).
- [ ] Brief: `settlements[].layout`. `streets` aşaması deseni oradan okur;
      bölge profilindeki `streetPattern` ağırlıkları kalkar, `blockSize`
      kalır (PSL-K6). Profil doğrulaması eski alanı açık bir hatayla bildirir.
- [ ] Doğrusal desen: çekirdek ana yol boyunca uzar (dar ve uzun), parseller
      yola cepheli ve derin; arkada uzun, dar tarla şeritleri (Linear
      referansı). Dar vadi tabanında da kullanılır.
- [ ] Organik: bugünkü desen; seçilince yalnız o.

**Kabul:** `PslPlain`'de iki desen seçimle ayrışıyor, eğimli yerleşim seçime
rağmen eş yükselti kalıyor. Kullanıcı görsel kabulü.

### PSL.5 · Işınsal

PRI.3 ağından sonra.

- [ ] Merkez: ağın üç ya da daha çok yolun buluştuğu düğümü; meydan ya da
      döner kavşak alanı (kavşak yüzeyi PRI.6).
- [ ] Işın sokakları ağın kollarını ve ek ışınları izler; halka sokaklar
      merkezden artan aralıklarla.
- [ ] Parseller halka ve ışın arasındaki dilimlerden.

**Kabul:** Radial referansıyla karşılaştırma çekimi; kullanıcı görsel kabulü.

### PSL.6 · Izgara

- [ ] Izgara bölgesi: açı (ana yola göre), orijin, ada aralığı (`blockSize`),
      sokak genişliği, parsel eni (bina planı Ek A.3).
- [ ] Yol ağından ada ve dikdörtgen parsel çıkarımı: yol raster'ı → adalar →
      kaldırım eni kadar erozyon → açgözlü en büyük dikdörtgen parseller
      (bina planı §7.3 taslağı); düzensiz adada kenar yönü kümeleri.
- [ ] Hafif eğimde ızgara araziye uyar (pad + teras); dikte desen eş
      yükseltiye döner (PSL-K4).

**Kabul:** Grid referansıyla karşılaştırma çekimi; kullanıcı görsel kabulü.

### PSL.7 · Karma ve mahalle karakteri

- [ ] Karma: organik eski çekirdek, çevresinde ızgara ya da ışınsal
      genişleme; geçişte ana yollar süreklidir.
- [ ] Mahalle karakteri ve yoğunluk: parsel eni, sıra derinliği, boşluk oranı,
      merkezden uzaklıkla değişen yoğunluk (bina planı §7.3 satırı).

**Kabul:** Hybrid referansıyla karşılaştırma çekimi; kullanıcı görsel kabulü.

### Ertelenenler

Bitişik nizam ve köşe parseli, park ve meydanın iç düzeni, otopark ve yükleme
alanı, otobüs cebi (bina planı §7.3). Bir oyun isteyince ayrı adım olarak
açılır.

## 5. Teknik notlar

### 5.1 Akış

PSL.1 akışı makro rölyef ve ön drenaj → yer puanlaması → mevcut Prim ve
çıkışlar → son su geçişi → yerel yumuşatma → yol → çekirdek → sokak →
parsel → arazi kullanımı → bina ve pad → yerleşim ölçümü.

Hedef: makro rölyef (yerleşim koruması olmadan) → (PRI.3) ağ iskeleti → yer
puanlaması → yerel rölyef uyumu → yol → çekirdek ve desen → sokak → parsel →
arazi kullanımı → bina, pad ve teras.

Brief bir kez yazılır (DU: bir kez üret); build aynı brief'ten aynı baytları
üretir. Ajan brief'i elle yazarsa yer puanlaması ve ölçütler aynı biçimde
çalışır.

### 5.2 Yerel seviyeye yumuşatma

Koruma bandında yükseklik, dağın yer değiştirmesinin geniş ölçekli
yumuşatılmış hâline doğru karışır (ağırlık bandın içinden dışına 0 → 1).
Yumuşatma ölçeği çekirdek boyutundadır: ortalama yükseklik ve genel eğim
kalır, sırt ve tepe gider. Eş yükselti kipinde eğim desenin sınırına kadar
korunur, düz kipte sınırın altına iner. Kalan kot farkını pad ve teraslar
taşır. Aynı ilke PRI.3'te yol koruması için de kullanılabilir.

### 5.3 Performans

Yer puanlaması ve rölyef uyumu build sırasında çalışır; runtime'a etkisi
yoktur. Teras ve duvar yer tutucuları statik batch'e girer. Her fazda
`forge stats` ve `measure:world-builder` tabanla karşılaştırılır. Ölçülmemiş
bir eşik hedef gibi yazılmaz.

## 6. Referans görseller

`C:\Users\emret\Desktop\Referans Görseller\roads\Yerleşim Desenleri` (depoda
değil; lisansı belirsiz web görselleri, yalnız referans):

- **Contour Following:** serpantin ana yol omurga; farklı kotlarda eş
  yükselti boyunca sokaklar, her birinde bir ya da iki sıra ev; istinat
  duvarlı teraslar; kotlar arasında dik merdivenli yaya yolları; çevrede
  tarım terasları.
- **Linear:** tek ana yol, iki yanında ev dizisi, arkada yola dik uzun ve dar
  tarla şeritleri.
- **Radial:** merkezde meydan / döner kavşak, ışın yollar ve halkalar.
- **Grid:** döndürülmüş düzenli adalar.
- **Organic:** sık, düzensiz, dar sokaklar; tepe yerleşimi, sırtında kale,
  çevresini dolanan yollar.
- **Hybrid:** organik eski çekirdek ve çevresinde düzenli genişleme.

## İlerleme kaydı

| Tarih | Not |
|---|---|
| 2026-12-13 | Plan açıldı (v0.1). Kullanıcının `mountains` + iki kasaba gözlemi kodla açıklandı (§1.1: rastgele merkez, yerleşim korumasında dağın `lift` dahil sıfırlanması, ~300 m bant). Kararlar PSL-K1…K8 kullanıcı tarafından kapatıldı (ayrı belge, sığmayan yerleşim uzar → mahalle → rapor, düz arazide desen pencerede, önce çukur ve dağda eş yükselti). Bina planı §7.3'ün yerleşim eksikleri ve PRI-K12'deki ızgara / ışınsal desen bu plana geçti. Kod değişmedi. |
| 2026-12-14 | PSL.0 ve PSL.1 (`6af1533c`) için aşağıdaki ölçümler ve 64 çekim kaydedildi. Görsel kabul açık. |

### PSL.0 → PSL.1 · 14 Aralık 2026

Dört dünya 2 km, tohum 1, orta dağ, orman, `exits`, arazi v3 ve otomatik
jeoloji v5 kullanır. Yalnız vadide bir nehir var. Taban `2097804d` üzerine
ölçüm eklendiğinde, son koşu `6af1533c` commit'inden önce çalışma ağacında
alındı. İki kayıttaki `commit` alanı da üretim anındaki HEAD'i gösterir.
Her brief tekrar üretildi. Tile, global veri, spline ve yerleştirme özetleri
ile yerleşim raporu kendi koşusunda aynı kaldı.

`sceneCheck` ve `world:random --json` son zemini büyümüş çekirdek sınırına
göre 6 m aralıkla örnekler. Harita dışı örnekler sayılmaz. Halkada (50–300 m)
yüksek pay, çekirdek ortalamasından yukarıdaki örneklerin yüzdesidir. Δ tüm
halkanın ortalama kot farkı, Δ+ negatif farklar sıfır sayıldığında aynı
ortalamadır. Sapma, yerleşimler çıkarılıp yol, su ve vadi korumaları bırakılan
makro zeminden ortalama mutlak uzaklıktır. Her hücrede taban → PSL.1 verilir.

| Dünya ve sıra | Yüksek pay % | Δ m | Δ+ m | Sapma m, çekirdek / halka | Eğim °, ort. / en çok | Sığmayan / istenen |
|---|---|---|---|---|---|---|
| PslMountainTowns 1 | 98,26 → 27,18 | 29,45 → −40,76 | 29,45 → 7,32 | 72,53/112,04 → 109,88/7,19 | 1,07/8,23 → 5,23/24,06 | 97/209 → 146/209 |
| PslMountainTowns 2 | 89,08 → 42,16 | 27,86 → −10,53 | 27,92 → 10,40 | 68,84/107,36 → 70,12/6,46 | 1,04/6,61 → 3,15/17,38 | 121/209 → 146/209 |
| PslHillVillage köy | 96,07 → 22,62 | 7,28 → −4,73 | 7,36 → 1,69 | 1,26/2,60 → 1,45/0,48 | 3,93/18 → 2,11/11 | 34/65 → 29/65 |
| PslHillVillage mezra | 67,53 → 36,01 | 2,78 → −4,64 | 3,92 → 1,56 | 0,18/1,63 → 1,59/0,41 | 3,26/15,85 → 3,19/13,56 | 3/16 → 2/16 |
| PslValley köy | 45,18 → 69,11 | 30,04 → 19,43 | 33,05 → 20,58 | 3,90/8,37 → 1,57/1,87 | 5,81/32,65 → 2,25/11,42 | 40/65 → 31/65 |
| PslValley kasaba | 57,44 → 65,52 | 50,73 → 26,69 | 53,59 → 32,01 | 6,26/26 → 17,93/1,77 | 6,72/31,93 → 4,23/20,45 | 146/209 → 107/209 |
| PslPlain kasaba | 64,61 → 36,89 | 0,17 → −0,18 | 0,27 → 0,22 | 0,19/0,34 → 0,35/0,04 | 0,46/3,46 → 0,03/0,20 | 97/209 → 106/209 |
| PslPlain köy | 75,66 → 24,63 | 0,29 → −0,54 | 0,38 → 0,10 | 0,10/0,27 → 0,20/0,03 | 0,50/3,24 → 0,19/0,98 | 19/65 → 13/65 |

**Ölçülen eşik.** İlk üç dünyada her yerleşimin hem Δ hem Δ+ değerinin en
az %30 azalması aranır. Altısı da geçti. Δ+ ortalaması dağda %69, tepede
%71, vadide %39 azaldı. Vadide daha fazla örnek çekirdekten yüksek kaldı,
ancak iki yerleşimde de kot farkı küçüldü. Yüksek pay ayrıca raporlanır.
Ova kontrol dünyasıdır.

**Yer ve bant.** `scoreSettlementSite` bağımsız XZ adayını 12 yönde üç eş
alanlı halkayla puanlar. Düzlük 3°, uygunluk varsayılan yerel yol sınırı
14° kullanır. PRI.3 aynı işleve düğüm verebilir. Son su geçişiyle yeniden
hesaplanan sınıflar dağda iki eyer, tepede omuz ve eyer, vadide iki tabandır.
Yol korumalı yüzeyi 0,65R ve 96 m geçişle süzmek dağda Δ+ değerlerini
yaklaşık 43 ve 46 m'ye çıkardı. Seçilen hedef yol açılmadan önceki yerel
zemindir. Nüfusa göre yaklaşık çekirdek R için üç kutu filtresi (yarıçap
0,85R), 10° eğim sınırı ve 120 m geçiş kullanılır. Küçük adada geçiş 48 m.
Kasabada dış sınır yaklaşık 660 m'den 355 m'ye indi. Yol ve pad işlemleri
sonrasında yerel eğim 10°'yi aşabilir. `clear.roads` ve ağ kuralı değişmedi.

Dağda ortalama çekirdek kotu −0,56/−0,19 m'den 156,73/158,11 m'ye çıktı.
Üretim sırası değiştiğinden sırt yönü de 174° → 113° oldu. Eski yön ve
merkezlerle ek kontrolde yalnız yeni yumuşatma uygulandığında dairesel
çekirdek kotları yol ve pad işlemlerinden önce 160,56/161,24 m ölçüldü.
Yol korumalı makroya göre dağ çekirdeklerindeki sapma arttı. Çıkışta
12,5 m'ye kadar dolgu, ilk kasabada altı yol–pad kesişimi (p18–p23) var.
İki kasabada da nüfus 600 ve yarıçap 320 m kaldı. Eksikler rol bazında
raporlanıyor. Omurga, parsel ve mahalle düzeni PSL.2'ye kaldı.

**Kanıt.** `.forge-cache/psl/compare.html` iki koşuyu yan yana açar.
`baseline/` ve `psl1/` altında `generation.json` (desen, teras, duvar,
basamak, program, uyarılar ve `forge stats`), `cameras.json`, `starter/content/levels/`
ve `shots/` bulunur. Aktör toplamları dağda 4934 → 4284, tepede 1631 → 1621,
vadide 2812 → 4069, ovada 3389 → 3356. İki koşuda da 32 kare, 1920×1080,
NVIDIA Ampere WebGPU, sıfır sayfa ve kaynak hatası. Mezranın iç sokağı
olmadığı için iki koşuda da dördüncü kare ana yoldan dışa bakar
(`street-frontage`). Görsel kabul kullanıcıda.

Yeni bir koşu için `node tests/smoke/psl/prepare.mjs yeni`, ardından
`node tests/smoke/psl/capture.mjs .forge-cache/psl/yeni` ve
`node tests/smoke/psl/compare.mjs baseline yeni` çalıştırılır.
Kayıtlı taban eski üreticiden gelir. Yalnız etkilenen World Builder
testleri, JSON çıktısı, tekrar üretim ve karşılaştırma doğrulandı.
Tam kapı, build, genel smoke ve `measure:world-builder` çalıştırılmadı.
