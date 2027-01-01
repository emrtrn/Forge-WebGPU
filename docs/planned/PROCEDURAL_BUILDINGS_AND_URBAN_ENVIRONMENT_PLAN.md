# Forge WebGPU — Prosedürel Bina ve Kentsel Çevre Planı

**Sürüm:** v0.37 · 2027-01-01 (müstakil evlerde düzenli pencere,
sürümlerin farkları ilerleme kaydında)
**Durum:** Takas hattı (PB0a) ve görsel deneme (PB0b) kapandı; kabul edilen iki
bina (§5.6) PB2'nin çıtasıdır. Duvar ve basamak (PB1) ile bina üreticisi (PB2)
kullanıcının görsel kabulüyle kapandı. Ölçüm (PB3) kapandı (§8): binalara
LOD gerekmiyor; G6 yerleşimli sahnede binasız da tutmuyor, o iş ana planındır.
Pah ve bina başına
ayarlanan yıpranma (PB3b) kullanıcının görsel kabulüyle kapandı. Çit ve donatı (PB4) da
kapandı. L / T / U plan, dükkân ve sundurma (PB5) kullanıcının onayıyla kapandı.
PB6'nın sanal odaları paketin iki stilinde varsayılan açık (kullanıcı kararı,
30 Aralık 2026; §6.10, §10). Kasaba ve şehir ölçüldü (PB6g, §8): odalar karede en çok
~0,1 ms GPU tutuyor. Mesafe eşiklerinin görsel kabulü açık.
**İlgili belgeler:** [yeniden inşa planı](FORGE_WEBGPU_REBUILD_PLAN.md) (faz
sırası), [mimari rapor](FORGE_WEBGPU_ARCHITECTURE.md) (ürün tezi §0.0,
katmanlar §4.2, özellik modülü §4.3, asset modeli A10),
[prosedürel bitki ve çevre prop'u planı](PROCEDURAL_VEGETATION_AND_PROPS_PLAN.md)
(ortak kararlar ve ortak altyapı; aşağıda "bitki planı"). Çelişkide ilk iki
belge geçerlidir; ortak kararlarda bitki planı.
**Yerini aldığı belge:** `docs/planned/` altındaki araştırma ve kapsam
envanteri (2026-11-11, commit'lenmemişti; kaldırıldı). Örnek olarak kullanıldı;
doğrulanan bulguları Ek A'da, 13 kategorisinin bu plandaki karşılığı Ek B'de.

> **Hedef:** World Builder'ın ürettiği yerleşimlerde sıradan bina, çit, duvar
> ve sokak donatısı için hazır model aranmasın. Motor bu varlıkları küçük bir
> tariften kendisi üretir; çıktı sıradan bir asset'tir ve lisansı projeye
> aittir.

---

## 1. Neden ve ne

**Sorun.** World Builder bugün her parsele rol renkli bir küp, her çit
parçasına ve donatıya bir kutu koyar; modeli kullanıcı getirir (Blender, Tripo
ya da hazır model). Bir köyde onlarca bina ve yüzlerce çit parçası vardır; her
dünya için uygun model bulmak zor, lisansı ayrı yük. Kenney / Quaternius bu
projede yok.

**Karar (kullanıcı, 2026-11-11).** Bitki planı insan yapımı prop'ları ve Desen
doku üreticisini bu işe bıraktı. Bu plan **yalnız biçim üretir**: bina, doğrusal
sınır elemanları (duvar, çit, korkuluk) ve sokak donatısı. Binanın nereye
konacağını World Builder seçer. Desen doku üreticisi 2026-12-27'de plandan
çıktı; dokular hazır kaynaktan gelir (§6.5).

**Ürün tezine uygunluk (mimari §0.0).**

- *İnsan istemsiz müdahale eder:* kat sayısı, çatı tipi, pencere ritmi, duvar
  malzemesi şemadan üretilen formda kaydırıcı ve seçimdir; sonuç yan yana
  önizlemede görünür.
- *Ajana hazır sistem:* tarif küçük, kanonik bir JSON'dur. Ajan bir evin
  köşelerini değil 30–40 satırlık tarifini yazar.
- *Ayarlar şemalı:* cephe kuralları dahil her şey şema DSL'iyle tanımlanır;
  kural dili ya da graf yoktur.

**Bu planın kapsamadıkları.**

| Kapsam dışı | Neden |
|---|---|
| Yerleşim planlama: sokak deseni, bölge, ada, parsel, park ve meydan düzeni | World Builder'ın algoritmaları ve ayrı iş (kullanıcı kararı 2026-11-11); [PSL planı](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) (2026-12-13). Bu işin World Builder'dan istediği değişiklikler §7.2'de, kalan eksikler §7.3'te |
| Shape grammar dili, PCG grafı, görsel node editörü | §0.0: grafik üstünde yazılan araçlar ve kural dilleri motora girmez |
| Oyun sırasında üretim | Çıktı kalıcı dosyadır; oyun build'ine üretici kodu girmez |
| Parsel başına benzersiz bina | Kullanıcı kararı 2026-11-11: prototip seti (§5.3) |
| Modüler parça montajı; gölgelendiricide çizilen cephe | Kullanıcı kararı 2026-11-11: bütün mesh + karo doku (§6.2) |
| İçinde gezilen, geometrisi ve çarpışması olan iç mekân | Kullanıcı kararı 2026-11-11: yalnız dış kabuk. PB6a–g yalnız cam yüzeyindeki görüntüyü değiştirir (§6.10) |
| Yüksek katlı (5 kat ve üstü) ve bitişik nizam şehir binaları, giydirme cephe | Önce köy / kasaba (kullanıcı kararı 2026-10-28); PB6 adayı. Ayrık nizam 3–4 katlı apartman kapsamdadır: World Builder City'de onu diziyor (§7.1) |
| Simgesel ve tekil yapılar, büyük köprü, araç, karakter | Bugünkü kaynaklar geçerli: Blender, Tripo, hazır model. Küçük köy köprüsü bunun dışındadır, kaynağı açık (§4.1) |
| Trafik ve yaya için yol semantiği (şerit, dönüş izni, yaya topolojisi) | Motorda tüketicisi yok (K12: AI mantığı oyun kodunda); "ileride lazım olur" §0.0'a göre girmez |
| Gerçek coğrafi veriden bina (OpenStreetMap, açık veri) | Ayrı girdi yolu ve ayrı lisans yükü (ODbL); World Builder'ın işi |
| Levha ve tabela yazısı | Oyun verisidir; üretici yalnız boş yüzey ve doku yuvası verir |
| Bina tipolojisi ve mimari stil kataloğu | Stil oyun verisidir (§5.4); motor yalnız üretici taşır |

---

## 2. Başlama koşulu ve ana plandaki yeri

Bitki planından gereken PG1 ve PG3 ile ana plandan gereken fazlar (2b, 3, 4, 5)
kapandı. Ana planda bu iş Yüzey.12'nin altındaki tek satırla bağlıdır
(2026-12-27, PB0a).

**Komşu işlerle sıra.**

| İş | İlişki |
|---|---|
| [PRI.10b](PRI_PROCEDURAL_ROADS_PLAN.md) (doğrusal modül: duvar, bariyer, basamak) ve 10d (taş duvar, ahşap dokusu) | PB1 ikisini kullanır, ondan sonra gelir |
| Aynı World Builder dosyalarına dokunan yol ve yerleşim işleri | Bina aşamasına dokunan adımlar onlarla aynı anda ayrı oturumda yürütülmez |
| Ana plan Yüzey.12 (bina çevreleri, avlular, girişler) | PB0a'dan sonra: modelli rolde temel ölçüsü artık modelden gelir |
| Ana plan 9.5 (LightMapper) | İkinci UV kanalı ister. Üretici bugün `uv1` yazmaz; 9.5 kabul edilirse eklenir |

**Kodla doğrulanan noktalar** (2026-12-27; v0.7'de açık sorulardı):

| Soru | Bugünkü durum | Plana etkisi |
|---|---|---|
| Örnek başına renk tonu taşınıyor mu? | Evet: `forge.staticMesh` `color`, instancing'i bölmeden. Ama modelin **bütün** slotlarını boyar | Ton alacak slot seçilebilmeli (§6.6) |
| Statik mesh hangi yolla çiziliyor? | Klasik instancing. Bir parçası 5.000 üçgeni aşan model GPU güdümlü yola ve otomatik LOD'a geçer ([staticPath.ts](../../src/render/triangles/staticPath.ts)). Meshlet hattı kullanılmıyor (ana plan 9.9, koşullu) | Elle yazılmış LOD zincirini okuyan yol yok (§6.7) |
| Spline boyunca mesh var mı? | Evet: yol modülü (PRI.2) | Kaldırım ve bordür PRI'de |
| HLOD kaynağın en kaba LOD'unu okuyor mu? | Hayır: GLB'nin tamamını okur, slot başına dokunun ortalama rengini alır (bina atlasında yüzey başına, §8), sonra sadeleştirir ([hlodAssets.ts](../../tools/world/hlodAssets.ts)) | LOD2 ve pişmiş uzak cephenin tüketicisi yok (§6.7) |
| Meta'da adlandırılmış bağlanma noktası var mı? | Yalnız kemiğe bağlı model soketi; iskeletsiz modelde kullanılamaz | Giriş noktası için ayrı yer gerekir (§6.8) |

---

## 3. Nasıl çalışır

```text
Tarif (küçük JSON: üretici + parametreler + varyant listesi)
        │   saf kod, Node'da ve worker'da çalışır
        ▼
Ayak izi ve kütle  ──►  Cephe ızgarası  ──►  Mesh (köşe, normal, UV, maske)
        │
        └──►  Kutu collider + giriş noktası + ölçüler
        ▼
Sıradan asset'ler: prototip mesh'leri; materyaller hazır karo dokuları paylaşır
        ▼
World Builder: rol → tarif ya da hazır model; parsele sığan prototipi seçer
        ▼
Faz 3 instancing / 5b HLOD: çizim
```

| İş | Sahibi |
|---|---|
| **Biçim üretimi:** bir evin duvarı, çatısı, penceresi; bir çit panosu; bir lamba direği | Bu plan |
| **Yerleşim:** hangi bina hangi parsele, çit nereden geçer, lamba kaç metrede bir | World Builder; bu plan yalnız §7.2'deki bağlantıyı ister |
| **Sunum:** instancing, culling, LOD seçimi, HLOD | Ana plan Faz 3 ve 5b |

Çıktı sıradan asset olduğu için oyun üreticiyi tanımaz. Üretici yalnız editörde
ve Node araçlarında yaşar.

---

## 4. Üretici aileleri

Motor bina türü değil **üretici** taşır. "Taş köy evi" ya da "ahşap ahır" bir
üreticinin ön ayarıdır (§5.4).

| Üretici | Ne üretir | Teknik | Sıra |
|---|---|---|---|
| **Doğrusal modül** | Bahçe ve istinat duvarı, basamak, çit panosu, korkuluk, kapı | Kesit ya da pano tanımından parça; World Builder dizer. Modülün kendisi [PRI.10b](PRI_PROCEDURAL_ROADS_PLAN.md)'de yazılır | PB1 (masif, basamak), PB4 (panolu) |
| **Bina kabuğu** | Az katlı konut, dükkân, depo, ahır, kulübe | Ayak izi → katlar → şemalı cephe ızgarası → çatı → ekler | PB2, PB5 |
| **Direk** | Sokak lambası, elektrik direği, levha direği | Gövde + kol + uç parçası; sabit topoloji | PB4 |
| **Döndürme** | Varil, fıçı, saksı, çöp kutusu, baba | Profil eğrisinin eksen çevresinde döndürülmesi | PB4 |
| **Kasa** | Sandık, kasa, palet, bank | Tahta ve çıta kutuları; sabit topoloji | PB4 |

**Seçimlerin gerekçesi.**

- **Kütle ile stil ayrıdır.** Ayak izi ve kat sayısı bir hacim verir; cephe
  kuralları o hacmi giydirir. City Sample'ın ana fikri budur (Ek A.4); kural dili
  ve modül kitaplığı alınmadı.
- **Masif duvar en basit ailedir:** gövde ve harpuşta, alfa yok, açıklık yok.
  Üretilen biçimin World Builder'a bağlanmasını ilk o sınar (PB1), bitki
  planında kayanın yaptığı gibi.
- **Donatı üreticilerinin topolojisi sabittir.** Serbest parça listesi (genel
  parametrik modelleyici) yoktur; öyle bir araç tarifi büyütür ve ajanı yeniden
  köşe yazmaya iter. Sabit topolojiye sığmayan donatının (trafik ışığı, durak,
  hidrant, oyun grubu) kaynağı açıktır: hazır model mi, kendi üreticisi mi
  (§4.1, BK3).
- **Ortak kavramlar:** ayak izi, yüz, kat bandı, aks, açıklık, bağlanma
  noktası, materyal yuvası. Balkon korkuluğu Doğrusal modülün kesitini kullanır.

`three 0.187.0` içindeki `examples/jsm/generators/CityGenerator.js` ve `city/`
klasörü (gökdelen, kaldırım, lamba, trafik ışığı, bank, çöp kutusu, hidrant,
sokak ağacı, araç, yaya) yalnız referanstır: `three/webgpu` ve `three/tsl`
import ettiği için katman kuralıyla `render` dışına giremez. Okunan kısımları ve
bu plana etkileri Ek A.1'de.

### 4.1 Kaynağı açık varlıklar

Kapsam envanterinde (Ek B) bulunup önceki sürümlerde hiçbir yere atanmamış ya da
yalnız "hazır model" diye geçilmiş varlıklar. **Kullanıcı kararı (2026-11-12):**
kaynakları şimdilik netleştirilmez; hazır model mi, üretici mi, açık kalır.
Bu bölüm onları kayda geçirir ve sahipsiz kalmalarını önler; karar BK3'te.

| Varlık | Envanter | Yerleşimi seçen | Kaynak | Üretici olursa yakın aile (not, karar değil) |
|---|---|---|---|---|
| **Trafik ışığı** | U07 | World Builder (kavşak konumu, `streetFurniture` kuralı) | **açık** | Direk (gövde + kol); lamba kafası sabit topolojiye sığmayabilir. three'nin `city/` klasöründe üreticisi var, okunmadı (Ek A.1) |
| **Durak** (gölgelik, levha, bank) | U07 | World Builder | **açık** | Direk + Kasa parçalarının birleşimi; sabit topolojiye sığıp sığmadığına bakılmadı |
| **Hidrant** | U07, U09 | World Builder | **açık** | Döndürme (profil + yan çıkışlar). three'nin `city/` klasöründe üreticisi var, okunmadı |
| **Yol yüzeyi türleri** (asfalt, kilit taş, parke, çakıl, toprak) ve **yol işaretleri** (şerit çizgisi, ok, kenar çizgisi) | U03 | World Builder'ın yol sistemi | **[PRI planı](PRI_PROCEDURAL_ROADS_PLAN.md)** (2026-12-13: yüzey yol mesh'inin kaplaması, çizgi şerit mesh'i; PRI.3, PRI.7) | Yüzey dokusu ya da decal. İşaretler için üçüncü yol: yol ağından üretilen ince şerit mesh'i, kesik deseni gölgelendiricide; uzakta ekranda genişletilip soldurulur (Slop New York, Ek A.3). Saydam ve derinlik yazmayan materyaldir |
| **Rögar kapağı, mazgal, drenaj ızgarası, menfez** | U06, U09 | World Builder | **açık** | Küçük zemin parçası; Döndürme (disk) ya da decal |
| **Otobüs cebi, yük indirme alanı, otopark çizgileri** | U06, U11 | World Builder (düzen, §7.3) | **açık** | Düzen World Builder'ın; yüzey işareti yukarıdaki yol işaretleriyle aynı karara bağlı |
| **Çatı üstü donatı** (klima grubu, anten, güneş paneli, su tankı), **yangın merdiveni**, dış klima ünitesi | U10 | Bina eki olarak prototip içinde | **açık** | Üretici seçilirse bina kabuğunun eki (§6.2). Hazır model seçilirse prototip mesh'inin parçası olamaz; ayrı örnek olarak dizilir ve ayrı çizim çağrısı ister. Yangın merdiveni için dördüncü biçim: tek mesh + örnek başına ölçü niteliği (en, kat sayısı), korkuluk ızgarası gölgelendiricide maskelenir (Ek A.3). O örnekte materyal çift yüzlü ve alfa kaplamalıdır; §6.7'deki hat kısıtına uymaz |
| **Köy ölçeği:** toprak yol, küçük köprü, sera, kümes, odunluk, ahır avlusu | U03, U05, U11 | World Builder | **açık** | Toprak yol yukarıdaki yüzey satırına girer; sera ve odunluk bina kabuğu ya da Kasa'ya yakın; küçük köprü Doğrusal modüle yakın olabilir. Ahır kendisi Bina kabuğu ailesindedir (§4) |
| **Aynı sınıftaki öteki donatı:** yön levhası, bariyer, duba, kiosk, ilan panosu, elektrik kutusu | U07 | World Builder | **açık** | Sabit topolojiye sığmayan her donatı bu tabloya yazılır |

- **Kaynak kararı World Builder'ı etkilemez.** Çıktı iki durumda da sıradan
  asset'tir; rol ve konum kuralı aynıdır, yalnız rolün asset kaynağı
  (`blender | tripo | ready | generated`, §7.2) değişir. Kaynak kapanana kadar
  bu roller bugünkü yer tutucuyu kullanır.
- **Levha ve tabela yazısı** bu tablonun dışındadır (§1): üretici yalnız boş
  yüzey ve doku yuvası verir.
- **Bir satır üreticiye giderse** ilgili ailenin adımına (PB4) ya da PB6'ya yeni
  madde olarak yazılır; hazır modele giderse yalnız bu tablodaki "Kaynak"
  hücresi güncellenir. Hangi sürümde olursa olsun sabit topoloji kuralı (§4)
  geçerlidir.

---

## 5. Veri sözleşmesi

Alan adları öneridir; şema uygulamada kesinleşir.

### 5.1 Tarif

Bitki planının **üretim tarifi** düzeni geçerlidir: A13 veri asset'i, aynı panel,
aynı CLI. Her üreticinin **kendi asset türü** vardır (kullanıcı kararı
2026-11-18; `forge.rockRecipe`, `forge.roadRecipe` gibi). Tek türde `generator`
seçimi yoktur.

```text
forge.buildingRecipe     (öteki üreticiler: linear, pole, lathe, crate)
  generatorVersion     çıktıyı değiştiren her üretici değişikliğinde artar
  …                    o üreticinin şemalı parametreleri
  variants             prototip listesi (§5.3)
  style                `forge.buildingStyle` referansı
  collision            yok | kutu
```

**Uygulanan ad ve ayrım (PB2):** tarif `forge.buildingRecipe`, malzeme ayrı bir
asset'tir: `forge.buildingStyle`. Stil üç materyali (duvar, çatı, doğrama) ve
yüzeylerin atlastaki yerlerini adıyla verir ("render", "wood", "white"); tarif
yüzeyi adıyla anar. Böylece bir kasabanın bütün tarifleri aynı üç materyali
paylaşır. Şemalar [building/schema.ts](../../src/features/building/schema.ts)'te.

Bina üreticisinin parametreleri (özet):

```text
  footprint            biçim (dikdörtgen | L | T | U), en ve boy aralığı
  storeys              kat sayısı aralığı (1–4), kat yüksekliği, zemin kat yüksekliği
  foundation           temel eteği derinliği, zemin kat döşeme kotu
  facade               aks genişliği hedefi + kural listesi (§6.2)
  openings             pencere / kapı ölçüleri, girinti, çerçeve, pervaz, kepenk
  roof                 tip (düz | tek eğim | beşik | kırma), eğim, saçak, parapet
  additions            baca, sundurma, balkon, giriş basamağı (sayı ve olasılık)
```

### 5.2 Çıktı

Çıktı kalıcı dosyadır: projeye yazılır ve commit'lenir. Her prototip için:

- mesh dosyası (LOD0; başka düzey ancak PB3 ölçümü isterse, §6.7);
- statik mesh kaydı ve kutu collider;
- meta: kaynak "üretildi", tarifin GUID'i, üretici sürümü, içerik özeti, proje
  lisansı; ayrıca **ölçüler** (ayak izi eni ve boyu, yükseklik, kat sayısı) ve
  **bağlanma noktaları** (giriş kapısının yeri ve yönü, levha yüzü). World
  Builder prototipi bu ölçülerle seçer (§7.2). Girişler `forge.model` import
  ayarının `entrances` listesindedir (yer, yön, genişlik; ilki ana giriş). Alan
  hazır modelde de Details'tan yazılır (BK13).

Karo dokular (duvar, çatı, doğrama) prototipin çıktısı değildir: tarifin andığı
materyallerindir ve bütün prototipler onları paylaşır (§6.5).

Yeniden üretim aynı dosyaların üstüne yazar ve GUID'leri korur. Var olan
çıktının üstüne yazmak açık bir kullanıcı eylemidir.

### 5.3 Prototip seti

Bir tarif sınırlı sayıda bina üretir (ilk hedef 4–8); World Builder parsele
uyanı seçer ve aynı bina yerleşimde tekrar eder (kullanıcı kararı 2026-11-11).
Gerekçe: az dosya, instancing çalışır, ağaçlardaki modelin aynısıdır.

- Her varyant bir seed taşır; isteğe bağlı olarak ayak izi ölçüsünü ve kat
  sayısını sabitler. Sabitlenmeyen değer tarifteki aralıktan seed'le çekilir.
- Bir tarifin varyantları parsel boyutlarını kapsayacak biçimde seçilir: dar,
  orta ve geniş cepheli en az birer prototip.
- **Üst sınır yerleşim başınadır:** bir yerleşim en çok 20 farklı prototip
  çizer (§8). Rol çoksa tarif başına prototip azalır.
- **Ölçekleme yoktur.** Bina ölçeklenirse pencere ve kapı da ölçeklenir.
- **Örnek çeşitliliği yerleşimdedir:** duvar tonu örnek başına değişir (§6.6).
- **Ayna ayrı varyanttır,** örnek dönüşümü değil. Negatif ölçek üçgen yönünü
  çevirir ve three'nin meshlet hattı aynalı nesneyi hiç kabul etmez (Ek A.2).
  Varyant `mirror` bayrağı taşır; üretici aynı seed'den aynalı mesh'i yazar.
- Giriş, prototipin yerel +Z yönündedir (World Builder'ın bugünkü kuralı).

### 5.4 Ön ayarlar ve stil

Mimari stil (hangi bölgede taş duvar ve kırma çatı, hangisinde ahşap ve beşik
çatı) içeriktir ve iki yerde durabilir:

- **İçerik paketi** (`content/packs/<id>/`): stil, ön ayar tarifleri, önceden
  üretilmiş çıktı ve bölge profili. İlki
  [anatolian-town](../../content/packs/anatolian-town/README.md) (PB2, BK2).
- **Oyun projesi:** projenin kendi tarifleri.

Hangi rolün hangi tarifi kullandığı bölge profilinde, yani oyun verisinde
durur. Bina tipolojisi ya da stil listesi motor deposuna girmez.

### 5.5 Stil kiti: referans görselden üretime

**Kullanıcı fikri (2026-11-12); akış karar değil, açık noktaları BK4–BK7.**
Kullanıcı bir ya da birkaç referans görsel verir. Ajan şehrin çağını ve
kültürünü çıkarır, tekrar eden varlıkları (bina, şehir nesnesi, sokak çevresi)
listeler, her biri için kaynağı seçer ve üretir. Gerekçe: oyunların hepsi batı
kültüründe geçmez. Türkiye'de geçen bir oyunda mimari üslup ve bina türleri
değişir; dini yapı kilise değil camidir.

**İlke: kültürle değişen çoğunlukla veridir, üretici kodu değil.** Akışın
çıktısı yeni üretici değil **stil kiti**dir: ön ayarlar, materyaller, az
sayıda el yapımı model ve rol eşlemesi. Kit bir içerik paketidir
(`content/packs/<stil>/`, A9) ya da oyun projesinin içeriğidir. Bölge profili
rollerini ona bağlar. Motor stil tanımaz (§5.4). "Üreteç yapan sistem" pratikte
ön ayar yapan sistemdir; yeni üretici ailesi istisnadır (BK4).

```text
Referans görsel(ler)
   ▼
① Stil özeti          ajan yazar, kullanıcı düzeltir
   ▼
② Varlık envanteri    tekrar eden her varlık bir satır + kaynak kararı
   ▼
③ Üretim              ön ayar, hazır doku seçimi, az sayıda Blender modeli
   ▼
④ Aile onayı          §7.4 adım 3: tarif başına prototip sayfası
   ▼
⑤ Stil kiti           içerik paketi ya da proje içeriği; bölge profili bağlar
```

| Adım | İçerik |
|---|---|
| ① Stil özeti | Çağ, bölge, iklim, malzemeler, bina tipleri ve payları, kat dağılımı, çatı biçimleri, açıklık oranları, sokak dokusu, zemin yüzeyleri. Her alan "görselden" ya da "varsayım" işareti taşır; kullanıcı onaylamadan ③'e geçilmez |
| ② Varlık envanteri | Kullanıcının U01–U13 kapsam listesi (Ek B) kontrol listesi olarak kullanılır. Satırlar görseldeki **sıklığa** göre sıralanır, simgeselliğe göre değil |
| ③ Üretim | Kaynak seçimi ölçütüne göre (aşağıda). Varlığın yerleşimi World Builder'ındır |

**Kaynak seçimi ölçütü.** Ayırıcı bina sayısı değil, kaç farklı biçim gerektiği
ve biçimin stiller arasında değişip değişmediğidir. Kullanıcının gözlemi:
birkaç on binalık bir yerleşim için Claude + Blender daha pratik, binlerce
binada üretici daha sağlıklı. Prototip setiyle (§5.3) binlerce bina bile stil
başına ≈ 30–60 mesh eder ve bu Blender'la da yapılabilir. Üreticinin asıl
kazancı şunlardır: yeniden ayar tek satırdır (bütün katlar 20 cm yükselir);
materyal yuvaları, collider ve meta (ölçü, giriş noktası) her mesh'te aynı
tutarlılıkla çıkar; yeni stil yeni bir ön ayardır.

| Sınıf | Ölçüt | Örnek | Kaynak |
|---|---|---|---|
| Parametrik aile | Çok sayıda, biçim çeşitli, stille biçim değişir | Konut, dükkân, ahır, çit, duvar | Üretici + ön ayar |
| Sabit topolojili donatı | Çok sayıda, biçim az değişir | Bank, lamba, çöp kutusu, direk | Birden çok stil hedefteyse ön ayar (Kasa, Direk, Döndürme); tek stilse tek model. İkisi de ucuz |
| Tek model + materyal varyantı | Çok sayıda, biçim sabit | Hidrant, trafik ışığı, kiosk | Blender'da bir kez; ton ve yıpranma örnek başına (§5.3). Kullanıcının bank örneği tek stilde bu sınıftadır |
| Tekil yapı | Yerleşimde 1–5 tane | Ulu cami, saat kulesi, büyük köprü, istasyon | Blender / el (§1) |
| Yüzey | Geometri değil | Yol işaretleri, rögar, kaldırım taşı | Hazır doku ya da decal (§6.5) |
| Yerleşim kuralı | Biçim değil konum | Lamba aralığı, köşe parseli, otopark düzeni | World Builder |

§4.1'deki satırların kaynağı (BK3) bir oyun isteyince bu ölçütle kapanır.

**Kültürler arası kelime dağarcığı (aday, BK4).** Bina kabuğunun §5.1'deki
kelimeleri (dikdörtgen açıklık; düz, tek eğim, beşik, kırma çatı; baca,
sundurma, balkon) batı köyüne ve kasabasına göre yazıldı. Anadolu ve İstanbul
örneği üzerinden eksik çıkanlar aşağıda. Hepsi geometrik parametredir ve en az
iki kültürde tekrar eder; tipoloji değildir, motor kuralına (§5.4) uyar.

| Aday | Görüldüğü yerler |
|---|---|
| Kat çıkması / cumba (üst katın taşması) | Osmanlı evi, Tudor, Japon machiya |
| Açıklık biçimi: dikdörtgen, yuvarlak kemer, sivri kemer, basık kemer | Akdeniz, İslam mimarisi, Gotik, Roma |
| Geniş saçak + saçak altı payandası | Anadolu, Alp, Japonya |
| Avlu (iç boşluklu ayak izi) | Akdeniz, Orta Doğu, Çin |
| Kubbe ve kule başlığı | Cami, kilise, tapınak. Kubbe Döndürme ailesindendir; kule prizma + başlıktır |
| Bitişik nizam (PB6'da) | Türk şehrinin baskın dokusu apartman sırasıdır; ayrık nizam apartman PB2'dedir, bitişiği hedef Türkiye ise öne çekilir (BK6) |
| Düz çatı ekipmanı: su deposu, güneş paneli, anten (§4.1'de kaynağı açık) | Türkiye'de neredeyse her çatıda; Akdeniz, Orta Doğu |

**Bileşik tarif (aday, BK5).** Dini yapı örneği "cami üreticisi" ya da "kilise
üreticisi" gerektirmez. Köy camisi bina kabuğu (kırma çatı) + kubbe
(Döndürme) + minaredir (katmanlı Döndürme: gövde, şerefe, külah). Köy kilisesi bina kabuğu
(beşik çatı) + kuledir (prizma + piramit başlık). Gereken, alt tarifleri
bağlanma noktalarına oturtan ve tek mesh yazan ince bir bileşik tariftir.
Reddedilen cephe montajından (§1) farkı ölçeğindedir: modüller değil bütün
tarifler birleşir. Ulu cami, külliye gibi tekil yapılar Blender'da kalır.

**Görselden çıkarımın sınırları.**

- *Güvenilir:* çağ, bölge, malzeme, çatı tipi, açıklık oranı, kat dağılımı,
  sokak nesnesi listesi.
- *Zayıf:* metrik ölçü (kat yüksekliği, aks genişliği), görünmeyen cepheler,
  tekrar sıklığı. Tek perspektif görselden metre çıkmaz. Birden çok görsel
  istenir: sokak seviyesi, kuşbakışı, cephe yakın çekimi. Referans AI ile
  üretilmiş olabilir (World Builder'ın ilk girdisi gibi); kural aynıdır.
- *Kalıp yargı:* "Türk şehri = kubbe + minare" turistik bir indirgemedir;
  gerçek doku apartman, dükkân altı ve çatı ekipmanıdır. Sıklığa göre
  sıralama (②) ve kullanıcı onayı (①) bunun karşılığıdır.

**Kod öncesi sınama (öneri; başlama zamanı kullanıcıda, 2026-11-12'de
başlanmadı).** Motor ve World Builder hazır olmadan yapılabilir. İki farklı
kültürden referansla (biri Anadolu / İstanbul) ① ve ② kağıt üstünde çıkarılır,
her satır mevcut üretici ailelerine eşlenir. Eşlenemeyen satırlar kelime
dağarcığının gerçek eksiğidir. Sonuç BK4 ve BK5'i kapatır ve bu plana işlenir.

**Anadolu için hazır örnek.** Kullanıcının `Games/MimariTasarim` projesinde
Safranbolu mahallesinin evleri parametrik bir Blender betiğinden çıkıyor
(`blender/safranbolu/mahalle.py`, `komsu()`). Parametreleri en, boy, katlar,
çıkma, ön ve yan pencere sayısı, ayrıntı, baca ve kepenktir; saçak altı
eliböğründesi, kiremit harpuştalı bahçe duvarı aynı dosyalardadır, dokular Poly
Haven'dandır (CC0). Ölçülen çıktı (2026-12-27, GLB başlığından):

| Modeller | Üçgen | Slot | Sınır kutusu, en × boy (saçak ve çıkma dahil) |
|---|---:|---:|---|
| `KomsuA`–`KomsuD` | 7.000–8.150 | 7 | 10,9–13,9 × 11,1–13,1 m |
| `UzakA`–`UzakD` (aynı evlerin kaba hâli) | 1.600–2.590 | 7 | 10,9–14,9 × 11,1–13,1 m |

Betik üreticinin kendisi olmaz: editörde kaydırıcıyla düzenleme (§1) için
üretici motorda yazılır. Evler iki işe yarar: yukarıdaki kelime dağarcığı
adaylarının (çıkma, saçak payandası) çalışan örneği ve PB0b'nin karşılaştırma
çıtası. Slot sayısı motorda üçe iner (§6.2).

### 5.6 İlk stil kiti: Anadolu dağ kasabası

**Kullanıcı kararı (2026-12-27):** ilk üslup Anadolu dağ kasabası, dönem karışık,
cepheler gerçekçi ama sade. Bu, kitin kararıdır: motor üslup tanımaz (§5.4),
oyunların ülkesini ya da dönemini bağlamaz.

**Stil özeti (§5.5 ①; kullanıcı onayladı, 2026-12-27).** PB0b'nin iki
binası için yazıldı: geleneksel ev TR01_A01, betonarme apartman TR09_A01. İkisi
SK01_S01'de aynı sokakta durur. İşaretler: **G** görselden, **Ö** görselden
perspektif hesabıyla ölçüldü (yaklaşık ±%10), **V** varsayım.

*Kasaba.*

| Alan | Değer | |
|---|---|---|
| Bölge ve iklim | Ormanlı dağ yamacı, Batı Karadeniz ardı; kar yükü için eğimli çatı ve geniş saçak | G / V |
| Dönem | Geleneksel ev 1900 öncesi biçim; apartman 1970–2000 | G (galeri notu) |
| Yer ve pay | Eski merkezde geleneksel ev, çevrede apartman; oran bölge profilinde (§7.2 madde 10) | V |
| Kat | Ev 2; apartman yükseltilmiş zemin üstünde 3 | G |
| Çatı | İkisi de kırma, kiremit, yaklaşık 20° | Ö |
| Sokak ve zemin | Parke taşı, dar kaldırım; evin duvarı sokağa oturur, apartman 3–5 m geride | G |

*Geleneksel ev (TR01_A01).*

| Alan | Değer | |
|---|---|---|
| Oturum (zemin kat) | 8 × 10 m | en Ö, derinlik V |
| Üst kat | 9 × 10,5 m; öne ve iki yana 0,5 m çıkma, arka düz | Ö, arka V |
| Yükseklik | Zemin kat 2,8 m, üst kat 2,7 m, saçak altı ≈ 5,7 m, mahya ≈ 7,8 m | Ö |
| Saçak | 0,8 m; altta görünen mertek uçları | Ö |
| Ön cephe | Üstte beş açıklık, ortadaki kepengi kapalı; altta pencere yok | G |
| Yan ve arka cephe | Yanda üstte dört pencere; arkada üstte üç, altta yok | sağ yan G, sol yan ve arka V |
| Pencere | 0,85 × 1,4 m, altı gözlü; iki kanat düz ahşap kepenk | Ö |
| Kapı | Ortada, çift kanat, 2,2 × 2,2 m; görselde merkezden ≈ 0,4 m kaçık, ortaya alınır (BK13) | Ö |
| Ahşap | Köşe ve ara dikme, kat kirişi, önde dört, yanda dört payanda, taşta iki hatıl | G |
| Baca | Bir adet, 0,6 m kare, sıvalı taş | G |
| Renk (başlangıç) | Sıva `#e6e0db`, taş `#a59584`, ahşap `#433734`–`#543f35`, kiremit `#655046` | G, görselin ışığı dahil |

*Betonarme apartman (TR09_A01).*

| Alan | Değer | |
|---|---|---|
| Oturum | 13 × 12 m. Görseldeki cephe ≈ 14,5 m; 13 m'de beş aks korunur ve dar parsele daha çok sığar | en Ö, derinlik V |
| Yükseklik | Zemin 1,5 m yükseltilmiş, üç kat × 2,8 m, saçak altı ≈ 9,9 m, mahya ≈ 12,4 m | Ö (kat 2,8 V) |
| Saçak | 0,9 m; altı düz sıva, kenarda oluk, köşede bir iniş borusu | Ö |
| Ön cephe | Simetrik beş aks: balkon, pencere, merdiven boşluğu, pencere, balkon | G |
| Balkon | Altı adet, 2,6 × 1,3 m, yarı gömme; beton döşeme, yeşil demir korkuluk; sol orta balkon beyaz doğramayla kapatılmış | G, derinlik V |
| Pencere | 1,9 × 1,4 m, üç bölmeli, beyaz; merdiven pencereleri kat aralarında | Ö |
| Yan ve arka cephe | Yanda katta iki dar pencere; arkada katta dört pencere, balkon yok | sağ yan G, sol yan ve arka V |
| Giriş | Ortada, üç basamak, iki yan duvar ve beton saçak, koyu çift kanat kapı | G |
| Baca | İki adet, sıvalı | G |
| Daire | Katta iki, toplam altı (profilde apartman bugün dört hane) | V |
| Renk (başlangıç) | Sıva `#d3a788`, zemin bandı `#a29a8d`, kaide `#75726e`, kiremit `#905c4c`, korkuluk koyu yeşil | G, görselin ışığı dahil |

*Yapım.*

- **Geometri:** girintili açıklık, çerçeve, kepenk, çıkma, payanda, mertek ucu,
  dikme ve kiriş, balkon ve korkuluk, giriş saçağı, baca. **Doku:** kiremit, taş
  örgüsü, tahta aralığı, menteşe, tül. **Yok:** bahçe duvarı, bitki, saksı, çanak
  anten, dökülen sıva lekesi.
- **Üç yuva (§6.2):** duvar, çatı, doğrama. Evde taş ve sıva tek duvar dokusunda
  iki yatay banttır, doku yalnız yatayda döşenir; ahşap parçalar doğrama
  atlasındadır. Apartmanın kaide, bant ve sıvası aynı yolla. Tutmazsa ev dört
  yuvaya çıkar, sonuç raporlanır.
- **Doku kaynağı (§6.5):** `worldbuilder` paketinde taş, ahşap ve beton hazır
  (Poly Haven, CC0). Alaturka kiremit için Poly Haven `clay_roof_tiles_02`, rengi
  koyulaştırılarak. Temiz beyaz sıva ve apartmanın düz (Marsilya) kiremidi
  aranacak.
- **Bütçe (§8):** ev ≤ 6.000, apartman ≤ 8.000 üçgen; korkuluk çubukları dahil.
- **Bağlama:** pivot alt orta, giriş +Z, temel eteği 1 m aşağı. Collision kutusu
  evde zemin kat oturumu, apartmanda balkonsuz gövdedir; çıkma ve balkon ayak
  izine girmez (BK9).
- **Deneme dünyası:** Town'da tek konut rolü olduğu için (BK12) iki model aynı
  role bağlanır; böylece kod değişmeden aynı sokakta görünürler.

*PB0b'nin sonucu (2026-12-27, kullanıcı kabul etti).* Modeller, dokular ve
betikler deneme projesindedir (`Games/ForgeEditor`: `content/models/pb0b/`,
`tools/pb0b/`), motor deposuna girmedi; level `content/levels/PB0b`.

| | Ev | Apartman |
|---|---|---|
| Üçgen (bütçe) | 5.688 (6.000) | 6.409 (8.000) |
| Materyal yuvası | 3 | 3 |
| Üçgenin dağılımı: duvar / çatı / doğrama | 278 / 2.278 / 3.132 | 1.670 / 1.227 / 3.512 |

- **Üç yuva tuttu**, evde de; dördüncüye gerek kalmadı. Duvar atlası 1024 × 2048,
  yatay bantlar yalnız U'da döşenir; duvar yüzeyi bandın bittiği yükseklikte
  kesilir. Doğrama atlasını iki bina paylaşır. Çatı kendi döşenen dokusudur.
- **Evde bütçeyi çatı ve doğrama yiyor**, duvar değil: saçak ucundaki kiremit
  sırası ve mahya kiremitleri 2.270 üçgen. Uzakta ilk düşecek parça budur (LOD).
- **Kaynak:** Poly Haven (CC0) `stone_wall`, `painted_plaster_wall`,
  `patterned_clay_plaster`, `plastered_wall`, `concrete_wall_008`, `rough_wood`,
  `weathered_brown_planks`; alaturka kiremit `clay_roof_tiles_02`, apartmanın
  kiremidi `roof_09`. Tüllü pencerenin dört görseli Codex'in görsel üretimidir.
- **Özetten sapma:** ön cephede iki pencere arası kepenkleri düz açmaya yetmiyor;
  kepenkler görseldeki gibi duvardan 50–62° açık durur. Evin mahyası 7,7 m,
  apartmanınki 12,4 m.
- **Yerleşim:** iki yerleşimde 20 ev, 9 apartman, yanlarında 10 Safranbolu evi
  (3'ü dükkân). Ölçeklenen, çakışan, temeline uymayan ya da sokağa bakmayan yok.
  Belediye, atölye, çit, istinat duvarı ve direk hâlâ yer tutucu.
- **Yok:** LOD, balkon ve giriş basamağı collision'ı, bina başına renk farkı.

"Gerçekçi ama sade": gerçek ölçü, gerçek malzeme ve girintili açıklık var;
bezeme, oyma ve kalem işi yok. Işık ve renk ayarı kullanıcınındır.

**Ölçü alınacak örnek referans setidir** (aşağıda; kullanıcı, 2026-12-27).
Derekavak köy evi bir denemeydi, örnek değildir. Safranbolu komşu evleri (§5.5)
yalnız ölçü ve maliyet karşılaştırması için durur.

**Üreticiden istedikleri.** Çıkma, saçak payandası ve geniş saçak §5.5'in aday
listesindedir; bu üslup üçünü de ister. Balkon bugün PB5'tedir, ama iki bina
tipinin de ayırt edici öğesidir. PB2'ye alınıp alınmayacakları BK4'te kapanır.

**World Builder'dan istediği.** Bugün bir yerleşimin tek konut rolü vardır
([landUse.ts](../../src/engine/worldbuilder/landUse.ts) `residentialRole`): City
apartman, ötekiler müstakil ev alır. City dağda kapalı olduğu için (PSL-K9) dağ
kasabasında bugün hiç apartman çıkmaz. Aynı kasabada eski merkez ve apartmanlı
çevre için Town'ın iki konut rolü alması ve rolün yere göre seçilmesi gerekir
(BK12).

**Referans seti, birinci aşama (2026-12-27).** Kullanıcının klasöründe
(`Desktop/Referans Görseller/buildings`; depoya girmez) 37 görsel ve altı galeri
sayfası: geleneksel ev (TR01, 7), betonarme müstakil ev (TR09_M, 6) ve apartman
(TR09_A, 7), günümüz apartmanı (TR10, 6), altı dükkânlı konut (D, 4), kırsal yapı
(TR12, 6), sokak görünümü (SK01_S01). Hepsi yapay zekâ üretimidir; galerideki
World Builder notları öneridir, karar değildir. Kamu yapıları ve çevre öğeleri
(duvar, çit, donatı) sonraki aşamalardır, kullanıcı hazırlıyor.

Görsellerin plana göre istedikleri:

| Görülen | Nerede | Bugünkü plan ya da kod |
|---|---|---|
| Giriş kapısı cephenin ortasında değil, ya da iki giriş var | 30 konutun 17'si | Kapandı (PB2, BK13): kapının yeri prototipe göre değişir, ikinci kapı tarifte seçenektir |
| Balkon: çıkma, gömme, köşeyi dönen, kavisli; tek tek kapatılmış | 16 apartmanın hepsi (dükkânlılar dahil) | Çıkma, gömme ve kapatılmış balkon PB2'de; köşeyi dönen ve kavisli yok |
| Yamaçta iki giriş kotu, görünen bodrum, garaj | TR01_A06, TR09_M03, TR09_A04, TR10_A04 | Temel tek kotlu, çevresine istinat duvarı → BK14 |
| Köşe binası: pahlı köşe ya da iki cephe | TR01_A04, TR09_A05, TR10_A05, TR09_D02 | PB6; ayak izi yalnız dik açılı |
| Kat boyunca süren merdiven boşluğu camı | TR09_A02, A03, A07, TR09_D01, TR10_A02 | Cephe kuralı kat kat; birden çok katı kaplayan öğe yok |
| L plan ve farklı yükseklikte iki kütle | TR01_A07, TR09_M06, TR09_A07 | PB5; kütlelerin kat sayısı ayrı olabilmeli |
| Zemin katta dükkân, üstte konut | D serisi | PB5; dükkân rolü bugün hane saymıyor |
| Açık yapı: dikmeli sundurma, ağıl, odunluk | TR12_K04–K06, TR01_A03 | Kapalı kabuk; tarımsal yapının rolü de yok |

Baskın biçimler PB2'nin dört çatı tipine sığar: çoğu kırma, bir kısmı beşik; düz
çatı iki, tek eğim bir görselde. Tül perdeli cam, saydam olmayan doğrama atlasına
uygundur (§6.2). Geleneksel evde taş, sıva, ahşap, kiremit ve doğrama vardır; üç
yuvaya inmesi için duvar malzemelerinin bir atlasta birleşmesi gerekir. PB0b'de
sınanır.

**PB0b'nin iki binası** TR01_A01 ve TR09_A01'dir (stil özeti yukarıda). Arka
cephe, kuşbakışı ve yakın cephe görseli gelirse özetin **V** satırları güncellenir.

---

## 6. Teknik tasarım

### 6.1 Determinizm

Bitki planı §6.1 geçerlidir. Buna ek olarak:

- Her cephe hücresi kendi rastgele akışını kullanır
  (`hash(seed, yüz, kat, aks)`). Bir aksa balkon eklemek öteki aksların
  penceresini değiştirmez.
- Kütle, cephe ve ekler ayrı akışlardır.

### 6.2 Bina kabuğu

Bina üreticinin yazdığı tek mesh'tir (kullanıcı kararı 2026-11-11); parçaları
ayrı asset ya da ayrı aktör değildir. Level'da bir bina bir aktördür.

- **Ayak izi.** Dik açılı çokgen: PB2'de dikdörtgen, PB5'te dikdörtgenlerin
  birleşimi olarak L, T ve U. Eğik ve düzensiz çokgen yoktur; o ihtiyaç parsel
  başına benzersiz binaya aittir.
- **Kütle.** Kat sayısı × kat yüksekliği; zemin kat ayrı yükseklik alabilir.
  **Temel eteği** zemin kotunun altına uzanır: World Builder binayı pedin
  altına gömer (Forge'da `FOUNDATION`), eğimli zeminde pedin kenarında boşluk
  kalmaz.
- **Cephe ızgarası.** Her duvar yüzü kat bantlarına ve akslara bölünür. Aks
  genişliği hedeftir; artan pay köşelere dağıtılır. Her hücreye sıralı bir
  **kural listesinden** öğe atanır:

  ```text
  kural   katlar (zemin | üst | hepsi)  ·  yüz (ön | yan | arka | hepsi)
          öğe (duvar | pencere | kapı | vitrin | balkon kapısı)
          ritim (her aks | n akstan biri | olasılık)  ·  simetri
  ```

  Liste yukarıdan aşağı okunur, ilk eşleşen kural kazanır. Ön yüzde tek giriş
  kapısı her zaman vardır; aksı prototipe göre sol, orta ya da sağdır
  (kullanıcı, 2026-12-27: kapıların hepsinin ortada olması tektipleştirir).
  World Builder giriş basamağını, çit boşluğunu ve kaldırım rampasını kapının
  önüne kurar (§6.8). Bu bir kural dili değildir: koşul, döngü ya da alt kural yoktur; liste formda
  satır satır düzenlenir.
- **Açıklık.** Pencere ve kapı, hücrenin dörtgenlere ayrılmasıyla açılır:
  çevre duvarı, girinti yüzleri, çerçeve, cam, pervaz, isteğe bağlı kepenk.
  **Boolean / CSG kullanılmaz;** cephe zaten hücrelere bölünmüştür.
- **Çatı.** Düz + parapet, tek eğim, beşik, kırma. Dikdörtgen ayak izinde
  kapalı formül; bileşik ayak izinde düz iskelet (*straight skeleton*), PB5.
  Saçak taşması ve kalınlığı parametredir. Kiremit geometri değil dokudur.
- **Ekler.** Baca, balkon, kapı saçağı, giriş basamağı, üst kat çıkması (bütün
  kat ya da cumba), ahşap payanda ve ahşap iskelet (PB2); sundurma (PB5): yanda ya da ön cephe boyunca, direkli. Her biri kütlenin
  bağlanma noktalarına oturur ve bütçeden pay alır.
- **Materyal yuvası en çok üçtür:** duvar, çatı, doğrama. Cam, kapı tahtası,
  çerçeve ve metal aksam tek bir küçük **doğrama atlasında** durur; cam
  saydam değildir (iç mekân yok), düşük pürüzlü koyu yüzeydir. Yuva sayısı
  çizim çağrısını çarptığı için sınırdır.
- **Parça kimliği.** Her köşe, ait olduğu bölgenin kimliğini (duvar, temel,
  çatı, çerçeve, cam, kapı, ek) adlı bir nitelikte taşır; köşe renginde değil.
  three'nin gökdelen üreticisi bütün binayı bu yolla tek materyal ve tek çizim
  çağrısıyla çiziyor (Ek A.1). Tek yuvaya inmek hedef değildir: R9c'nin atlas
  deneyi ([katmanlı çizim bütçesi](LAYERED_DRAW_BUDGET_PLAN.md)) beş slotlu altı
  bina kabuğunu tek slota indirdi, görünüm başına 24 çizim azaldı ama gönderim
  ve GPU'da tutarlı kazanç çıkmadı.
- **Pencere kimliği.** Üretici parça ve pencere kimliğini GLB'ye aynı
  `_PART` niteliğinde yazar. Bu verinin çizime taşınması ve birden çok
  pencerenin aynı odaya bağlanması §6.10'da.
- **Kenarlar bugün keskindir;** pah ve kenar aşınması §6.6'daki kenar
  uzaklığıyla PB3b'de denenir.
- **Mesh indekslidir ve aynı köşeler kaynaklıdır.** Kümeleyen ya da sadeleştiren
  bir çizim yolu paylaşılan köşe ister. three'nin meshlet aracı indekssiz
  girdiyi kendisi kaynaklıyor (Ek A.2); çıktı yine indeksli yazılır, dosya
  küçülür ve o adıma bağımlı kalınmaz.
- **Üçgen sırası çizim sırasıdır.** Tek mesh'i çizici sıralayamaz; dış yüzeyler
  önce, girinti içleri ve gizli kalan yüzler sonra yazılır (three'nin gökdelen
  üreticisindeki kural, Ek A.1).
- **Bütçe ve sonlanma:** en çok kat, aks, ek ve köşe sayısı tarifte sınırdır;
  sınır aşılırsa üretim durur ve rapor eder.

### 6.3 Doğrusal modül

Üç kip vardır; hepsi World Builder'ın dizdiği parçalar üretir.

| Kip | Örnek | Parça | Ölçekleme |
|---|---|---|---|
| **Masif** | Bahçe duvarı, istinat duvarı | Gövde + harpuşta kesiti | Boy ve yükseklik değişkendir. `forge.structure` ölçüyü tutar, geometri o ölçüyle üretilir, doku koordinatı metredir (PB1, BK10) |
| **Basamak** | Giriş basamağı, yaya merdiveni | Bir merdiven kolu: genişlik, basamak sayısı, rıht | Kol başına tek `forge.structure` aktörü (PB1, BK11) |
| **Panolu** | Tahta çit, kaide üstü parmaklık, korkuluk | Direkten direğe aralık, ayak, kapı | Yok: geometri ölçüden üretilir, tahta ve çubuk gerilmez. World Builder düz parçayı türün hedef aralığına (ör. 2 m) yakın eşit aralıklara böler |

- Eğimde parça, iki ucundaki zemin yüksekliğine göre döner (World Builder'ın
  bugünkü davranışı). Masif duvarda basamaklı kip ayrı parametredir.
- **Bir parselin çiti tek aktördür,** pano başına aktör yazılmaz (kullanıcı
  onayı 2026-12-27; sayımlar §7.1): `forge.structure`'ın çit türü, direk ayaklarının
  listesi (BK11). Dikey parçalar dik durur; kaide, harpuşta ve kayıtlar zemini izler.
- **Kapı kanatları açık durur** (kullanıcı, 2026-12-29): motorda kapı açma etkileşimi
  yok, kapalı kanat girişi keser. Kanatlar parselin içine açılır, geçiş boş kalır.
- Collider: kutu.

### 6.4 Donatı üreticileri

- **Direk:** gövde (kesit ve incelme), isteğe bağlı kol, uç parçası (armatür,
  izolatör, levha yüzü). Levha yüzü boş bir doku yuvasıdır.
- **Döndürme:** profil eğrisi + dilim sayısı; isteğe bağlı çember, kapak, ayak.
- **Kasa:** tahta, çıta ve köşe parçalarından kutu; bank aynı üreticinin
  oturak + ayak ön ayarıdır.
- Parça kimliği (§6.2) donatıda da kullanılır; hedef tür başına tek mesh ve tek
  materyal yuvasıdır (three'nin donatı üreticilerindeki düzen, Ek A.1).
- Collider: kutu ya da kapsül; küçük parçalarda yok.

### 6.5 Yüzey dokuları

Dokuyu bu plan üretmez (kullanıcı kararı 2026-12-27). Desen doku üreticisi
çıktı, çünkü gürültü tarifli yüzeyler kullanıcı incelemesinde yapay bulundu ve
sonraki kararlar gürültü tarifini görünür doku için varsayılan olmaktan çıkardı
([dünya üretimi](FORGE_WEBGPU_WORLD_PRODUCTION_ARCHITECTURE.md) DU7, PRI-K4).

- **Kaynak sırası** (PRI-K4): starter materyali; yoksa
  [Poly Haven](https://polyhaven.com/textures) (CC0, yalnız `api.polyhaven.com`)
  ya da Codex imagegen. PRI.10d'nin taş duvar ve ahşap dokuları burada da
  kullanılır. Kaynak ve lisans meta'ya yazılır.
- **İlk set:** taş duvar, sıva, kiremit, ahşap. Tuğla ve sac bir ön ayar
  isteyince eklenir.
- **Doğrama atlası** (çerçeve, cam, kapı) da aynı kaynaklardan kurulur.
  Atlasları [tools/building-surfaces](../../tools/building-surfaces/README.md)
  yazar: Poly Haven yüzeyleri, Codex imagegen perdeleri, düz renk satırları.
- **Gerçek ölçü.** Mesh UV'si metredir (yol modülündeki düzen). Karonun metre
  boyu materyalin UV ölçeğindedir; bir taş her binada aynı boydadır.
- Doku KTX2'dir.

### 6.6 UV ve gölgelendirici payı

- Duvar UV'si çevre boyunca sürekli sarılır (U yay uzunluğu, V yükseklik);
  derz köşede hizalı kalır. Çatıda V eğim boyuncadır, sıralar saçağa paralel
  kalır.
- **Modül hizalama:** materyal için sıra yüksekliği verildiyse (düzenli tuğla ya
  da kesme taş) üretici kat yüksekliğini, pencere yüksekliğini ve aks genişliğini
  onun tam katına yuvarlar; sıra açıklık kenarında bölünmez. three'nin gökdelen
  üreticisi aynı kuralı uyguluyor (Ek A.1). Moloz taş ve sıvada gerekmez.
- **Gölgelendirici payı** (karma yolun değişim katmanı, mimari §4.9'daki
  materyal katkısı): büyük ölçekli renk kayması, zeminden yukarı kir ve nem,
  saçak altı akıntı lekesi, yosun. Maskeler köşe verisinden (yükseklik, oyukluk,
  saçak altı) ve düşük frekanslı dünya uzayı gürültüsünden beslenir. Önce var
  olan alanlar kullanılır: `forge.material` `variation` (renk kayması, oyuk kiri,
  üst yüz örtüsü) ve `groundBlend` (zemin teması). Yeni TSL yalnız bunların
  veremediği şey için yazılır (zeminden yukarı kir, akıntı).
- **Kenar uzaklığı** (PB3b, kullanıcı 2026-12-28): üretici her yüze, kendi
  kenarlarına uzaklığı metre olarak adlı bir köşe niteliğinde yazar (`_EDGE`: kanal
  başına bir kenar, en çok dört; dışbükey artı, temas eksi; tek bir "en yakın kenar"
  sayısı dörtgende doğru ara değer vermez). Aynı bilgi iki
  işe yarar: gölgelendirici kenar yakınında normali yuvarlar (pah görünümü) ve
  aşınmayı oradan başlatır. Üçgen eklemez; köşe verisi ve GPU payı ölçülür.
  Siluet keskin kalır, bu yüzden yakından okunan az sayıda parça gerçek pah alır.
- **Her kenara gerçek pah verilmez.** PB2'nin 19 prototipinde dışbükey kenarlar
  sayıldı (2026-12-28); tek dilimli pah kenar başına en az iki üçgen ekler, köşe
  üçgenleri hariç:

  | En ağır prototip | Bugün | Bütün kenarlar | Yalnız ≥ 0,5 m kenarlar | Bütçe (§8) |
  |---|---:|---:|---:|---:|
  | Ahşap ev | 5.400 | ~10.900 | ~7.100 | 6.000 |
  | 4 katlı apartman | 7.611 | ~12.200 | ~10.100 | 8.000 |

- **Yıpranma yerleşimin ayarıdır** (PB3b, kullanıcı 2026-12-28: aşırı olmasın, her
  binada olmasın). `forge.staticMesh` `wear` 0–1, varsayılan 0 = temiz; materyalin
  `wear` grubu varılabilecek en çok miktarı verir, yerleşim onun payını alır. World
  Builder payı bölge profilinden okur: rol başına `wear: { share, amount }`, yani
  binaların ne kadarı ve hangi aralıkta; yazılmayan rol temizdir. Miktar örnek
  renginin üstünde taşınır, köşe arabelleği eklemez.
- **Oyukluk da adlı niteliktir.** `variation.cavity` köşe rengi R'yi okur; bina
  çıktısı köşe rengi taşımaz (§6.2), bu yüzden ayar binada bugün etkisizdir.
- **Islaklık ve kar hazırdır:** Faz W bütün statik yüzeylere uygular; üretici bir
  şey yazmaz, materyalin `weather` değerleri yeter (cam ıslanmaz, kiremit kar
  tutar).
- **Payı ucuz tutan üç kural** (three'nin şehir üreticisinden, Ek A.1): çok
  düşük frekanslı ton köşede hesaplanır ve yüzeyde enterpole edilir; akıntı
  lekesi dikeyde gerilmiş tek bir gürültüdür; ince ayrıntı kameraya uzaklıkla
  söner ve sönünce dalı hiç çalışmaz. Hash tamsayıdır; `fract(sin())` sürücüler arasında
  aynı sonucu vermez.
- **Örnek başına ton:** duvar rengi yerleşimin `color` alanından gelir; aynı
  prototipin iki örneği farklı görünür, kullanıcı evin rengini Details'tan
  değiştirir, HLOD aynı alanı okur. Bugün `color` bütün slotları boyar: çatı ve
  cam da değişir. PB2 bunu çözdü: materyalin `placementColor` alanı rengin
  nerede göründüğünü seçer (bütün yüzey, varsayılan; modelin `_TINT` köşe
  niteliğinin gösterdiği sıva; hiçbir yer). HLOD aynı kuralı uygular.

### 6.7 LOD ve uzak görünüm

**İlk hâl: LOD0 + HLOD** (kullanıcı onayı 2026-12-27). v0.7'deki LOD1, LOD2 ve
pişmiş uzak cephe dokusu çıktı, çünkü okuyan kod yok (§2): `forge.staticMesh` tek
mesh çizer, HLOD GLB'nin tamamını okuyup her yüzeyi ortalama renge indirir.

| Uzaklık | Çizilen |
|---|---|
| Yüklü hücreler | LOD0, instancing ile |
| Yükleme mesafesinin ötesi | 5b HLOD: kütle ve yüzey başına ortalama renk (sıva, taş, ahşap, cam ve çatı ayrı kalır) |

- **Neden yeter görünüyor:** 171 binalık City × en çok 8.000 üçgen ≈ 1,4 milyon
  üçgen eder. R9c'nin şehir sahnesinde tek uzak gölge kaskatı 6,05–9,23 milyon
  üçgen taşıyordu.
- **Ölçüldü (PB3, 2026-12-28): LOD0 + HLOD yeter.** Şehirde aynı binalar motorun
  otomatik LOD yolundan çizilince (`?staticPath=gpu`) üçgenleri %62–83 azaldı,
  GPU süresi düşmedi, gönderim arttı (§8). Binanın maliyeti üçgen sayısından
  gelmiyor; 5.000 üçgen eşiğini indirmek zarar eder.
- **HLOD geçişi:** siluet ve renk tutuyor (§8). HLOD üretimi atlasın bantlarını
  bina stilinden okur, her yüzey kendi bandının ortalama rengini alır (`a9c81d30`).
- **İleride ölçüm yetmez derse** iki yol vardır ve ikisi de sunumun işidir: 5.000 üçgen
  eşiğini aşmayan binaları da otomatik LOD'a almak ya da statik mesh'e elle
  yazılmış LOD zinciri eklemek. İkincisi yeni bir motor özelliğidir, ayrıca
  sorulur. Üretici o gün aynı tariften daha kaba düzey yazabilir (girintisiz
  pencere, eksiz kütle); siluet korunur.
- HLOD geçişinde renk tutarlı kalsın diye materyalin temel renk çarpanı beyaz
  kalır, renk dokudan ve örnek tonundan gelir.
- Çok açılı impostor yoktur: bina kutuya yakındır.
- Çit, duvar ve donatıda uzaklıkla fade yeter; motor küçük statikleri boyutuna
  göre zaten eler.
- **Büyük şehirde uzak katman açık sorudur (BK8).** Slop New York'un çevre
  ilçeleri tek birim kutu, örnek başına ölçü + seed ve renk + stil niteliği
  kullanır, cephe gölgelendiricidedir; binlerce farklı ölçü tek materyal ve parça
  başına tek çizimdir (Ek A.3). Bu, HLOD'un seçeneğidir ve §1'deki
  "gölgelendiricide cephe" retinin kapsamına bağlıdır.
- **Meshlet hattı gelirse** (ana plan 9.9) çıktı ona uyar: aynalı örnek, köşe
  rengi, saydamlık ve çift yüz yok, materyal opak (Ek A.2). Köşe rengi yalnız
  `variation` oyukluğu istenirse yazılır ve bu kısıtı bozar.

### 6.8 Collider ve giriş noktası

- Bina: ayak izinin dikdörtgenleri × yükseklik kutuları; çatı için tek kutu.
  Saçak, balkon ve baca collider almaz.
- Navigasyon ayrı veri istemez: navmesh collider geometrisinden kurulur.
- Giriş noktası asset meta'sındadır (§5.2), aktörde tekrarlanmaz. Bir oyun
  kapıya etkileşim ya da kendi iç mekânını bağlamak isterse bu noktayı okur.
  Bugünkü model soketi kemik ister; nokta üretim kaydında durur (yol modülünün
  kesiti gibi, `extras.forgeGenerated`). Kemiksiz soket ancak bir oyun isteyince
  açılır.
- Kapının yeri modelin `entrances` alanındadır (§5.2):
  [buildings.ts](../../src/engine/worldbuilder/buildings.ts) girişi, basamağı, çit
  boşluğunu ve donatıyı ona göre kurar; alan boşsa ön yüzün ortası sayılır.

### 6.9 Katmanlar

Bitki planı §6.8 ile aynı düzen; ortak çekirdek paylaşılır.

| Yer | İçerik |
|---|---|
| `src/engine/procgen/` | Saf üretim: ayak izi, cephe ızgarası, çatı, doğrusal modül, donatı, collider, istatistik. three yok, DOM yok; çıktı typed array |
| `src/features/<ad>/schema.ts` | Üretici parametreleri ve cephe kuralı şeması; Node'da yüklenir |
| `src/render/materials/` | §6.6'daki yüzey işlemleri ve PB6'da camın arkasındaki sanal oda (§6.10). Materyaller sıradan `forge.material` |
| `src/features/<ad>/editor.ts` | Tarif panelinin bina önizlemesi |
| `tools/` | Bitki planının CLI'ı; yeni komut yok, yeni üretici var |
| İçerik paketi / oyun projesi | Ön ayarlar, üretilmiş çıktılar |

### 6.10 Pencere arkasında sanal oda (PB6a–g)

**Atlas-based Interior Mapping + Layered Interior Mapping.** Mevcut girinti,
çerçeve ve kayıtlar yerinde kalır. TSL gölgelendiricisi yalnız uygun cam
yüzeylerinde, kameradan camın görünen noktasına gelen ışını cephe yerel
eksenlerine çevirir. Işının sanal kutudan çıktığı yüz, oda atlasından hangi
duvarın, zeminin ya da tavanın okunacağını belirler. Pencere, odanın ön
duvarında bir açıklıktır. Örneğin sokaktan üst kata bakınca tavan görünür.
Cam opak çizilir. Oda, mobilya ve perde için sahneye nesne, çarpışma kutusu
veya saydam çizim geçişi eklenmez.

**Üreticiden çizime.** [Cam UV'leri](../../src/engine/procgen/building/buildingKit.ts)
doğrama atlasındaki renk veya perdeyi gösterir. Perde kırpılabilir ve
aynalanabilir. Bu UV'lerden odanın yönü ya da ölçüsü çıkarılamaz.
[Üretici](../../src/engine/procgen/building/buildingRooms.ts) doğrama yüzeyinde
`_PART` kimliğine göre açık camları bulur. [GLB yazıcısı](../../tools/procgen/buildingOutputs.ts)
ve [tarif önizlemesi](../../src/render/editor/buildingPreview.ts) aynı köşe verisini taşır.
[foldTint](../../src/render/materials/placementColor.ts) yıpranma verisi olan
geometriden `_part`'ı silmeden önce oda verisi ayrılmıştır.

- İsteğe bağlı `_ROOM` niteliği cam köşesinin oda içindeki yerini metreyle,
  kutu ölçülerini santimetreyle ve oda, açıklık, perde ve dükkân bilgisini
  dört sayıda taşır. Son iki sayının işaretleri cam köşesini verir. Ayna
  uygulandığında oda eksenleri de dönüşür. Kenar ve yıpranmayla ortak
  tampon kullanılır. Böylece sekiz WebGPU vertex buffer sınırı korunur.
- Sanal oda yalnız üreticinin işaretlediği açıklıklarda çalışır. Eski GLB,
  oda atlası olmayan stil, kapalı balkon ve sokak lambası
  bugünkü görünümünü korur. Kapalı kepengin arkasında oda çizilmez.
- **Kat planı bütün katlarda aynıdır** (kullanıcı kararı, 30 Aralık 2026).
  Odalar her duvar için bir kez, merdivenden dışarı doğru aynalı dizilir.
  Mutfağın üstünde mutfak, yatak odasının üstünde yatak odası durur. Kattan
  kata odanın çeşidi, duvar rengi ve eşya rengi değişir.
- Aynı kattaki iki veya üç komşu açıklık aynı oda kutusuna bağlanabilir.
  Her açıklık kutuya kendi konumundan bakar. Köşe, kat ve dükkân sınırı
  aşılmaz. Oda tipi, mobilya ve ışık oda kimliğinden, perde ve kir pencere
  kimliğinden seçilir. İlk sürümde World Builder'ın level ve yerleşimden
  türettiği aktör kimliğinin özeti, doğramanın kullanmadığı yeşil kanala
  yazılır. Kamera ve çizim grubundaki örnek sırası bu kimliği değiştirmez.
  Dünya tohumu ayrıca taşınmıyor. Aynı tohumla başka bir level kimliğinde
  aynı odalar garanti edilmiyor. Tarif önizlemesinde yerleşim tohumu sıfır.

**Atlas ve katmanlar.** Stil, `materials.interiorTrim` ile ayrı bir doğrama
materyali seçer. Materyalin `interiorAtlas` alanındaki 3072 × 4032 KTX2
atlasında 18 oda satırı vardır: ev (iki salon, mutfak, iki yatak odası ve
geleneksel oda, mutfak, yatak odası), dükkân (bakkal, fırın, berber,
kahvehane), sınıf, ofis, toplantı odası, atölye, ahır ve merdiven boşluğu.
Hücre 384 × 224 piksel, çevresinde 8 piksel taşma payı var. Stilin
`interiors` alanı satırları adlandırır ve kullanımını söyler; tarifin `rooms`
alanı o bina türünün hangi odaları gösterdiğini seçer (okulda sınıf,
belediyede ofis ve toplantı odası). Resimler `Forge-Assets` deposunda `InteriorLibrary/AnatolianTown`
altında istemleriyle durur, [paketleyici](../../tools/building-surfaces/interiors.ts)
atlası onlardan kurar ve boyanabilir duvar ile eşyanın maskesini çıkarır.
[Gölgelendirici](../../src/render/materials/interiorWindow.ts) dik ve
özgün ölçekte yerleştirilmiş binaları esas alır.

| Camdan içeriye doğru | İlk denemedeki uzaklık | Görüntü |
|---|---:|---|
| Cam | 0 | Bakış açısına bağlı çevre yansıması ve cama sabit kir |
| Tül ve fon perde | 10–20 ve 20–30 cm | Ayrı açıklık, desen ve geçirgenlik maskeleri |
| Ön mobilya | 0,5–1,5 m | Saksı, masa veya koltuk |
| Arka mobilya | 2–3 m | Dolap, raf veya televizyon |
| Oda kutusu | 3–5 m derinlik | Yan ve arka duvarlar, zemin ve tavan |

Gölgelendirici, ışının oda yüzeyine çarpmadan önce kestiği katmanları
arkadan öne maskeleriyle birleştirir. Böylece yan duvarın arkasındaki
mobilya görünmez. Cam yansıması ve kir en son uygulanır.

**Işık.** [Ortam saatine ve güneş yüksekliğine](../../src/engine/environment/environmentResolve.ts)
göre gün ışığı ile odanın yaydığı ışık ayrı hesaplanır. Tek pencereli
odalar bağımsız, ortak odanın pencereleri birlikte yanar. Konutta akşam
yanıp gece sönen, sürekli karanlık kalan ve geç saate kadar açık kalan
odalar bulunur. Dükkânın saatleri ayrıdır. Renk sıcaklığı ve açılış saati
oda başına kararlıdır. Saat ileri veya geri alındığında aynı görünüm
elde edilir. Pencere başına gerçek ışık kaynağı eklenmez.

**Uzaklık.** Aşağıdaki eşikler PB6g ölçümünün başlangıç değerleridir.
Yüklü binalarda yalnız camın gölgelendirme maliyeti kademelenir.
§6.7'deki LOD0 + HLOD düzeni korunur.

| Uzaklık | Camda çalışan işlem |
|---|---|
| 0–20 m | Oda kutusu, tüm katmanlar, yansıma ve kir |
| 20–50 m | Oda kutusu ve sadeleştirilmiş tek eşya katmanı |
| 50–100 m | Işın kesişimi olmadan tek atlas görünümü ve oda ışığı |
| 100 m ötesi, bina hâlâ yüklü | Odanın ortalama rengi ve ışığı; ışık 300–380 m'de söner |
| HLOD devraldığında | Mevcut yüzey ortalaması. Geçişten önce oda ayrıntısı ve ışık farkı sönümlenir |

Geçişte parlaklık sıçramamalı. Uzakta bırakılan katmanların doku okumaları
da durmalı. HLOD'da ayrı pencere ışıkları üretmek bu denemenin dışında.

**Deneme.** [Kurulum ve yeniden üretim](../../tools/building-surfaces/README.md#interior-windows-pb6)
ayrı bir geçici proje açar. İki apartman aynı modeli kullanır. Üçüncü
binada dükkân vardır. Tarif önizlemesindeki Hour yalnız o önizlemeyi etkiler.
Level'da World Environment saatiyle güneş yüksekliği kullanılır. Camın
yansıması standart materyalin çevre ışığından, kenar kiri binanın Wear
değerinden gelir. Geçiş aralıkları 16–22, 42–52 ve 80–100 m. 100 m'de
atlas okuması biter. Işık atlas okumadan, yakındaki görüntünün ortalama rengi ve
lambanın odadaki yeriyle sürer (kullanıcı kararı, 30 Aralık 2026) ve 300–380 m
arasında, hücrenin HLOD'u devralmadan söner. Bu aralık varsayılan Load Range'e
(384 m) göredir. HLOD'da pencere ışığı yoktur.

`node tools/building-surfaces/preview.ts --town --city` ayrıca iki World
Builder yerleşimi üretir. Bu projenin Interiors profilinde bina rolleri
yerel tarif kopyalarına bağlıdır. Paketin kendi modelleri de odalıdır:
Anatolian Town'u kullanan her dünya odaları doğrudan alır.

**29 Aralık doğrulaması.** Güncel PB5 paketindeki 12 tariften üretilen
28 prototipin oda verileri, önizleme ile GLB arasında bayt düzeyinde
karşılaştırıldı. Interiors profiliyle doğrudan üretilen kasabada 51,
şehirde 144 bina oda verili model kullanıyor. Yer tutucular yalnızca
meydan zeminlerinde kaldı (kasabada bir, şehirde üç).
[WebGPU testi](../../tests/smoke/pb6/windows.spec.ts) tarifte saati geri
almayı, konut ve dükkân saatlerini, gece yarısını, hareketli kamerayı,
mesafe geçişini ve hücrenin devreden çıkıp geri gelmesini kapsar.
Geçici model bir süre penceresiz görünebilir. Test gerçek doğrama
örnekleri geri geldiğinde yerleşim anahtarlarını ve görüntüyü karşılaştırır.
Eşiklerdeki görsel süreklilik, atlasın sanat kalitesi ve bütçe kabulü açık.

---

## 7. World Builder bağlantısı

### 7.1 Bugünkü durum (2026-12-27, kodla doğrulandı)

- **Bina** ([stages/buildings.ts](../../src/engine/worldbuilder/stages/buildings.ts)):
  modeli olmayan rolde parsel başına bir küp, girişi (+Z) sokağa bakar. Ayak izi
  rolün aralığından seed'le çekilir. Yola, komşu temele ya da duvara değerse geri çekilir, sonra
  %50'ye kadar küçülür. Kutu temel kotunun 0,5 m altına iner (`FOUNDATION`).
- **Eğim:** temel çevresinde istinat duvarı, girişte basamak, açık parselde teras
  ([terraces.ts](../../src/engine/worldbuilder/terraces.ts)). Duvar ve merdiven
  kolu birer `forge.structure` aktörüdür (PB1); teras gövdesi küp.
- **Model bağlama (PB0a):** bina rolü modelini brief'in model satırlarından
  (hazır dosya ya da `generated` tarif), satırı yoksa bölge profilinin `assetIds`
  alanından alır ([modelResolver.ts](../../src/engine/worldbuilder/build/modelResolver.ts),
  [buildingModels.ts](../../src/engine/worldbuilder/buildingModels.ts)). Kurallar
  §7.2'de. Çit küp kalır; donatı modelini eskisi gibi profilden alır.
- **Roller** (nötr profil): müstakil ev 8–12 × 8–11 m, 1–2 kat; apartman 9–13 ×
  10–14 m, 3–4 kat, 4 hane; dükkân, atölye, okul, belediye 1–2 kat.
- **Çit:** parsel sınırında en çok 4 m'lik düz parçalar, zemin 0,25 m'den çok
  yükselince 1 m'ye kadar bölünür; her parça bir aktör.

`Games/ForgeEditor` dünyalarındaki sayımlar (kayıtlı aktörler; L02 ve L04 artık o
projede yok, sayılar karşılaştırma için duruyor):

| Level | Aktör | Bina | Apartman | İstinat duvarı | Basamak küpü | Çit parçası |
|---|---:|---:|---:|---:|---:|---:|
| L01 (düz; dünya sonradan değişti, 2026-12-29'da 2.227 aktör, 1.810 çit parçası) | 507 | 171 | 150 | 2 | 0 | 0 |
| L02 (tepelik) | 2.170 | 171 | 150 | 687 | 1.190 | 0 |
| L04 (iki yerleşim türü) | 3.519 | 299 | 150 | 6 | 10 | 2.834 |
| PB0b (dağ, köy + kasaba; PB1'den önce) | 2.162 | 43 | 9 | 213 | 504 | 1.234 |
| PB1 (aynı brief, PB1'den sonra) | 1.673 | 43 | 9 | 213 | 0 (34 kol) | 1.215 |
| PB2 (aynı brief, paketin profili, PB4'ten önce) | 1.674 | 44 | – | 219 | 0 (34 kol) | 1.207 |
| PB2 (PB4'ten sonra) | **510** | 44 | – | 219 | 0 (34 kol) | **38** (parsel başına bir) |

PB1'in brief'i PB4'ten sonra 571 aktör verir (45 çit). Satır satır karşılaştırılmaz: brief'in
andığı modeller geçici kopyada olmadığından 43 yerine 52 bina ve 266 istinat duvarı çıkar.

İki sonuç: City'nin baskın binası apartmandır; aktörlerin çoğu bina değil,
eğimde basamak ve duvar (L02 %86), müstakil evlerde çit (L04 %81). PB1 birinci
yarıyı çözdü: 504 basamak küpü yerine 34 merdiven kolu. PB4 ikincisini çözdü: aynı 44
binalı dünya 1.674 yerine 510 aktör.

### 7.2 Bağlantı

1–4 PB0a'da, 6 PB1'de, 7–9 PB2'de (2026-12-27), 5 PB4'te, 10 BK12'yle (2026-12-29) uygulandı.

1. **Takas hattı (PB0a).** Bina rolü hazır modeli (`assetIds`, brief'in model
   satırı) ve üretilmiş prototipi (`generated`) aynı yoldan alır; ikisi de varsa
   brief geçerlidir. Üretici olmadan
   da çalışır: Blender ya da hazır model bugünkü dünyalarda görünür. Dünya
   üretimi belgesinin E3 eksiği budur.
2. **Prototip seçimi.** Rolün modeli varsa World Builder ayak izini aralıktan
   çekmez: modellerin ayak izini okur (BK9, §11), parselin yapılaşabilir alanına
   sığanlar arasından seed'le seçer ve temeli seçilenin ayak izinden kurar. Komşu
   parselde aynı modeli art arda seçmekten kaçınır. **Model ölçeklenmez:** bugünkü
   küçültme araması yerine daha küçük prototip denenir. Hiçbiri sığmazsa en
   küçüğü konur ve raporlanır; en küçüğü de yola ya da temele değiyorsa parsel
   bugünkü kuralla atlanır.
3. **Modeli olmayan rol küp kalır,** çıktısı bugünküyle aynıdır.
4. **Kot:** model pivotuyla (alt orta nokta) temel kotuna oturur, temel eteği
   onun altına uzanır.
5. **Çit.** Parselin çiti tek aktördür; düz parça, türün hedef aralığına yakın eşit
   aralıklara bölünür (§6.3). Bölge profilinin `fence` kuralı stil listesi (`assetIds`) ve
   yıpranma alır, parsel hep aynı stili seçer; stil yoksa düz alçak duvar. Kapı yalnız
   boşluk bütünüyle serbest ve düzse asılır; girişin basamakları çit çizgisinden geçiyorsa
   (PB2 dünyasında 38 parselin çoğu) boşluk kapısız kalır.
6. **İstinat duvarı ve basamak** doğrusal modülden gelir (PB1). Çit ve donatı,
   duvarın ve merdivenin ayak izinden uzak durur.
7. **Örnek çeşitliliği:** renk tonu yerleşimde verilir (§6.6). Ayna örnek başına
   verilmez, ayrı varyanttır (§5.3). Renkler rolün `colors` paletindedir;
   yan yana iki bina aynı rengi almaz.
8. **Tarif rolü doldurur.** Rolün `assetIds` listesi model yerine bina tarifi de
   anabilir; o zaman tarifin bütün prototipleri adaydır.
9. **Profil devralma.** Profil `base` ile başka bir profili genişletir: nesneler
   anahtar anahtar birleşir, listeler ve değerler değişir. Stil paketi yalnız
   rollerini yazar, yol ve parsel kuralları nötr profilde kalır. World Builder,
   projenin seçtiği paketlerden kendi profili olanı varsayılan alır; yoksa nötr.
10. **Konut dağılımı (BK12).** Profilin `housing` alanı yerleşim türü başına konut
   rollerini merkezden dışa sıralar; `share` o rolün konut binaları içindeki payıdır.
   İçteki tür önce yerleşir, sonraki kalan parselleri merkezden dışa alır; sınır düz bir
   çember değildir, iki tür yarıçapın %15'i kadar karışır (`housing.ts`, `landUse.ts`).
   Parsel yetmezse var olanlar aynı payla bölünür; birinin kullanamadığını öteki alır.
   Bina sayısı hane sayısından çıkar, apartman dört hane sayılır. Listede olmayan tür tek
   konut rolüyle kalır. Pakette `town`: %60 geleneksel ev (yeni rol
   `building.residential.traditional`, yalnız ahşap ev), %40 apartman; köy, mezra ve şehir
   değişmedi. Aynı brief'le ölçüldü (180 kişi, 60 hane): düzce arazide 60 müstakil ev
   yerine 17 geleneksel (merkezden 40–131 m) + 11 apartman (105–167 m); dağda (PB2)
   60 evin 25'i sığıyordu, şimdi 17 geleneksel (34–147 m) + 9 apartman (143–347 m), yani
   25 yerine 53 hane. Deneme level'ı `Games/ForgeEditor` `content/levels/BK12`
   (180 kişi). *Kabul edildi (kullanıcı, 2026-12-29);* aynı istekle kasabanın varsayılan
   nüfusu 300 oldu: düzce arazide 28 geleneksel (48–187 m) + 18 apartman (152–291 m) ve
   bir okul, dağda 21 + 12 (69 hane; 46 konutun 33'ü sığıyor). Paylar 2026-12-31'de değişti:
   geleneksel ev kasabada %10, şehirde %5 (kullanıcı; PSL.11). Bitişik dükkân sırası PSL.13'te.

### 7.3 Yerleşim tarafında kalan eksikler (bu planın dışında)

Sokak deseni, ada ve parsel çıkarımı, yoğunluk ve City
[PSL planında](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) uygulandı (PSL.4–8);
kaldırım, bordür, yol yüzeyi ve park cebi [PRI planında](PRI_PROCEDURAL_ROADS_PLAN.md).
Kalanların sahibi:

| Eksik | Düzenin sahibi | Bina tarafına etkisi |
|---|---|---|
| Bitişik nizam ve köşe parseli | PSL (parsel), biçimle birlikte PB6 | Yan duvarı kör, köşede iki cepheli prototip |
| Park ve meydanın iç düzeni | PSL | Yok; varlıkları bitki planı ve PB4 verir |
| Otopark ve yükleme alanı | PSL | Yok; yüzey işaretlerinin kaynağı §4.1'de açık |
| Otobüs cebi, rögar ve mazgal konumu | PRI (yol kesiti) | Yok; varlık kaynağı §4.1'de açık |
| Donatı dizilişi ada kenarı boyunca: kısa kenar atlanır, cadde ve sokakta farklı oran, trafik ışığı kavşağın çapraz köşelerinde (Ek A.3) | World Builder'ın donatı aşaması | Yok |

Kural: düzen (nerede, kaç tane) PSL ya da PRI'nindir, biçim bu planındır. PSL'in
"Ertelenenler" bölümü park, otopark ve otobüs cebini bu plana bırakıyor; o
cümle PSL'in sonraki güncellemesinde bu tabloya göre düzeltilir.

### 7.4 Konseptten sahne akışındaki yeri

Onay noktaları değişmez; bina ve donatıda üçüncü onayın konusu değişir:

1. Sahne planı.
2. Greybox sahne: yer tutucularla.
3. **Aile onayı:** tarif başına prototipler, ölçü çubuğu ve insan boyu
   işaretiyle. Bitkilerin onay sayfası (`forge.familySheet`) genişletilir, ikinci
   sayfa türü açılmaz. Blender greybox modeli yerine üretilmiş prototip
   gösterilir.
4. Ayrıntı: yer tutucular üretilmiş asset'lerle değişir.

Stil kiti (§5.5) kullanılıyorsa üçüncü onayın sayfaları kitin ④ adımında
üretilir.

Onaydan sonra sahne kullanıcınındır. Tarifi değiştirip yeniden üretmek açık bir
eylemdir ve yalnız asset dosyalarını yeniler; yerleşim yeniden çalışmaz.

---

## 8. Bütçeler

PB3'te R1 (RTX 3060) üstünde ölçüldü (2026-12-28). Ana planın G6 sınırı (60 Hz:
render gönderimi ≤ 3 ms, ana iş parçacığı ≤ 6 ms) üretilmiş yerleşimle de
tutmalıdır; bugün tutmuyor, nedeni aşağıda.

**Üçgen (prototip başına, LOD0).** Sınırlar kaldı; paketin 19 prototipi içinde.

| Varlık | Bütçe | Pakette ölçülen | Uzak |
|---|---:|---:|---|
| Az katlı bina (1–2 kat) | ≤ 9.500 (yarım yuvarlak kiremit saçağından önce 6.000) | 1.292–9.328 | HLOD |
| Apartman (3–4 kat) | ≤ 8.000 | 5.624–7.735 | HLOD |
| Yardımcı yapı (ahır, depo, kulübe) | ≤ 2.000 | yok | HLOD |
| Çit panosu / duvar parçası / merdiven kolu | ≤ 300 | duvar ve merdiven ortalaması 143 | Fade |
| Donatı | ≤ 800 | PB4 | Fade |

**Ölçüm düzeni.** `npm run measure:buildings`: iki World Builder dünyası (2 km,
tepelik, orman, tohum 11), kasabada 64, şehirde 144 bina. Dört poz: sokak, meydan,
60 m yüksekten genel bakış (bütün hücreler yakın) ve uzak (bütün binalar HLOD).
1080p `high`, 60 Hz adımlı, gerçek WebGPU. Binanın payı, paketli dünya eksi aynı
dünyanın binasız kopyası; duvarın payı, o kopya eksi duvarsız ve basamaksız kopya.
Bitkiler kopyalarda birebir aynı. Değerler ortancadır, birden çok koşuda aralık.

**Binaların payı** (çizim ve üçgen: ana görünüm + üç gölge kaskatı):

| Poz | Çizim | Üçgen (milyon) | Gönderim | Ana iş parçacığı | GPU |
|---|---:|---:|---:|---:|---:|
| Kasaba, sokak | 29 + 66 | 0,18 + 0,42 | 1,8–2,1 ms | 2,0–2,1 ms | 0,1–0,7 ms |
| Kasaba, meydan | 30 + 54 | 0,18 + 0,27 | 1,4 ms | 1,7 ms | 0,7 ms |
| Kasaba, genel bakış | 39 + 45 | 0,19 + 0,31 | 1,4 ms | 1,7 ms | 0,4 ms |
| Kasaba, uzak (HLOD) | 21 + 0 | 0,06 + 0 | 0,8 ms | 0,9 ms | 0,5 ms |
| Şehir, sokak | 24 + 39 | 0,56 + 1,40 | 1,0–1,5 ms | 1,0–1,7 ms | 2,0–2,2 ms |
| Şehir, meydan | 12 + 38 | 0,68 + 1,75 | 1,1–1,3 ms | 1,1–1,5 ms | 0,9–1,8 ms |
| Şehir, genel bakış | 30 + 21 | 0,62 + 0,56 | 0,9–1,3 ms | 1,2–1,5 ms | 0,8 ms |
| Şehir, uzak (HLOD) | 3 + 0 | 0,20 + 0 | 0,4 ms | 0,2 ms | 0,1 ms |

GPU saati ölçüm sırasında basamak değiştirir (1.777–1.912 MHz) ve aynı kareyi ~1 ms
oynatır; 0,5 ms'nin altındaki GPU farkları gürültü sayılır. Şehir sokağı eşit
saatlerde de 2,1–2,2 ms'dir.

**G6: tutmuyor, binasız da tutmuyor.** Kasaba ve şehirde bütün pozlar:

| Hâl | Gönderim (sınır 3) | Ana iş parçacığı (sınır 6) | GPU |
|---|---:|---:|---:|
| Paketli | 9,0–12,1 ms | 10,4–14,2 ms | 12,1–14,7 ms |
| Paketsiz (küp binalar) | 8,1–10,9 ms | 9,5–12,8 ms | 11,8–13,1 ms |
| Binasız | 8,2–10,3 ms | 9,5–12,2 ms | 11,8–12,8 ms |
| Binasız, duvarsız, basamaksız | 7,5–9,9 ms | 9,0–11,1 ms | 11,9–13,1 ms |

Sınırı orman, arazi, yollar ve çevrenin yükü tek başına aşıyor. Şehir sokağında o
hâl karede ~128 bitki, 90 yol ve 18 HLOD çizimi yapıyor. Tek sayfayla ve adımsız,
kendi hızında koşan döngüyle yapılan denetim aynı gönderimi verdi. Bu, binaların
değil ana planın işidir.

**Duvar ve basamak** (`forge.structure`): kare başına 51–70 çizim, 0,1–0,15 milyon
üçgen, 0,5–1,2 ms gönderim, 0,9–1,8 ms ana iş parçacığı; GPU farkı ölçülemiyor. Payı
binalarınkine yakın: her 128 m'lik hücre, materyal başına ayrı çizilir.

**Üçgen azaltmak işe yaramıyor** (şehir, binaların payı):

| Poz | Üçgen, bugün → otomatik LOD | GPU | Gönderim |
|---|---:|---:|---:|
| Sokak | 1,97 → 0,45 milyon | 2,0 → 2,4 ms | 1,3 → 2,3 ms |
| Meydan | 2,43 → 0,41 milyon | 0,9 → 0,5 ms | 1,1 → 2,2 ms |
| Genel bakış | 1,18 → 0,45 milyon | 0,8 → 1,1 ms | 1,3 → 2,5 ms |

Aynı sokakta küp binalar 0,5–0,6 ms GPU tutuyor. Üçgen azalınca süre düşmediği için
farkın dokulu yüzeyden geldiği düşünülüyor; ayrı ölçülmedi.

**Prototip sayısı ve çizim çağrısı.** Bütçe **yerleşim başınadır**: en çok 20 farklı
bina prototipi × 3 materyal yuvası = 60 çizim, ana görünümde ve ayrıca her gölge
kaskatında. Gönderimi belirleyen budur, bina sayısı değil: 13 prototipli kasaba
(64 bina), 10 prototipli şehirden (144 bina) pahalı. Çizim başına gönderim ~0,02 ms;
20 prototip bu oranla ~3 ms eder, yani G6'nın tamamı. *Karar (kullanıcı,
2026-12-28):* sınır 20 kalır, bina çeşidi azaltılmaz; kazanç ana planın G6 işinden
(gönderimi ucuzlatmak) gelir. Nesne bölgeleri (zone) ve
materyal farkı batch'i böler; `forge stats` sayar.

**HLOD geçişi** (yükleme mesafesinin hemen ötesi, 444 ve 470 m; bitkiler ve çitler
hariç, aynı kameradan gerçek bina / HLOD). Önce: yuva başına tek renk; sonra: atlas
bandı başına renk (`a9c81d30`):

| Kare | Siluet örtüşmesi (IoU) | Ortalama renk farkı (ΔE) | Parlaklık farkı (L*) |
|---|---:|---:|---:|
| Şehir, uzun odak | 0,95 → 0,97 | 5,1 → 0,3 | −5,1 → −0,1 |
| Şehir, oyun görüşü | 0,94 → 0,95 | 4,6 → 0,3 | −4,6 → −0,1 |
| Kasaba, uzun odak | 0,88 → 0,90 | 4,0 → 2,9 | +3,9 → +2,8 |
| Kasaba, oyun görüşü | 0,74 → 0,77 | 3,2 → 3,4 | −2,3 → −1,5 |

Kasabanın oyun görüşünde binalar birkaç piksel olduğu için örtüşme kenar
piksellerine duyarlıdır; ortalama renk oradaki düzelmeyi göstermez. Çekimlerde taş alt
kat, bodrum bandı, hatıl, kepenk ve kapı artık kendi renginde. Kalan fark: ince parçalar
(pencere çerçevesi, saçak ucu) sadeleşirken düşer, perdesiz pencere bütünüyle koyu
görünür. HLOD'un üçgen sayısı ve dosya boyutu değişmedi. Var olan level'lar
`forge hlod` ile yeniden üretilince yeni rengi alır.
Geçici çit küplerinin çoğu HLOD'a girmiyor: PB1'de 1.215 parçanın 146'sı kalıyor, çünkü
eşik parçanın boyuna bakıyor. *Karar (kullanıcı, 2026-12-29):* yeni çitte masif kısım
(taş duvar, kaide) HLOD'a girer, ince tahta ve parmaklık girmez (384 m'de çit ~3 piksel).

**Çit ve donatı** (PB4, 2026-12-29; `measure:buildings -- -g "town fences"`, aynı kasaba,
60 parsel çiti, 1.147 panel; ana görünüm + üç gölge kaskatı). Çitin payı, çitsiz kopyaya göre:

| Poz | Çizim | Üçgen (milyon) | Gönderim | Ana iş parçacığı | GPU |
|---|---:|---:|---:|---:|---:|
| Sokak | 26 + 30 | 0,37 + 0,49 | 1,1–1,3 ms | 1,3–1,5 ms | 0,4 ms |
| Meydan | 19 + 32 | 0,28 + 0,61 | 1,0 ms | 1,4 ms | 0,4 ms |
| Genel bakış | 28 + 20 | 0,42 + 0,33 | 1,1 ms | 1,4 ms | ≤ 1,6 ms (saat değişti; eşit saatte küpe göre +0,5) |
| Uzak (HLOD) | 3 + 0 | 0,06 + 0 | 0,5 ms | 0,6 ms | ölçülemiyor |

Eski küp çite göre fark: gönderim +0,3–1,2 ms, GPU +0,5–0,6 ms. Donatının payı ölçüm
gürültüsünde (gönderim ≤ 0,3 ms). Aktör sayısı düştü ama çizim arttı: küpler tek örnekli
çizimdi, çitin her hücresi materyal başına ayrı çizilir (duvar ve basamaktaki gibi). G6'nın
gönderim işi ana planda bunu da kapsar.

Çit üretimi ana iş parçacığında durmaz: 38 çit Node'da 3,3 s tutuyordu (en kötü hücre
668 ms). Köşe birleştirme ve kenar araması hızlandırıldı (2,4 s, çıktı bayt bayt aynı) ve
üretim worker'a alındı; hücre, çitleri hazır olunca çizilir.

Ölçüm var olan bir hatayı da buldu: 5 m'den küçük, yıpranan bir model kalabalık
yerleşimde WebGPU'nun sekiz köşe tamponunu aşıyor ve çizilmiyordu (kasabanın lambaları).
Kenar ve yıpranma verisi artık tek tamponu paylaşır.

**Aktör sayısı.** Merdiven kolu ve parsel çiti birer aktördür (§6.3). L02 ve L04
aynı tohumla yeniden üretildiğinde aktör sayısı §7.1'deki tabloyla karşılaştırılır.

**Doku belleği** (sıkıştırılmış, piksel başına 1 bayt sınıfı; mip zinciriyle):

| Doku | Boyut | Bellek |
|---|---|---:|
| Duvar ya da çatı karosu, 3 doku | 1024² | ≈ 4 MiB |
| Duvar ya da doğrama atlası, 3 doku | 1024 × 2048 | ≈ 8 MiB |

Bir yerleşim stili **20 MiB** (ölçüldü, şehir: duvar 8 + doğrama 8 + çatı 4), iki
stilli kasaba 32 MiB (ikinci duvar ve çatı +12). İlk hedef 13 MiB'di; atlaslar
512² yerine 1024 × 2048 oldu. Sınır: ortak oda atlası dışında stil başına 20 MiB, oda
atlasıyla yerleşim başına 48 MiB (kullanıcı kararı, 30 Aralık 2026; önceki 32). Bütün
prototiplerde ortaktır; KTX2 zorunludur. Bina geometrisi ve örnekleri ayrıca
4–9 MiB tampon tutar.

**PB6 oda atlası (30 Aralık 2026).** 18 odalı atlas doku belleğinde
15,75 MiB tutar ve iki stilde ortaktır. Tek stil 35,75, iki stil 47,75 MiB
olur; 48 MiB yerleşim sınırının içinde kalır, yeni bir oda satırına yer yoktur.

Kısa ölçüm: 13 binalık sokak, aynı yerleşim, paketin odasız modelleri ile
odalı kopyaları. Gerçek WebGPU (NVIDIA Ampere), High, 1920 × 1080, boş
makine, dönüşümlü dörder blok, blok başına 40 kare, eşit GPU saatinde (1777 MHz)
medyan farkı. Çizim sayısı aynı, gönderim farkı en çok 0,2 ms.

| Kamera | GPU farkı, saat 12.00 / 20.00 (ms) |
|---|---:|
| Cepheye yakın (okul ekranı kaplıyor) | +0,13 / +0,13 |
| Sokak, göz hizası | +0,07 / 0 |
| Genel bakış | +0,07 / +0,07 |

**PB6g kasaba ve şehir (30 Aralık 2026).** `measure:buildings -- -g "town rooms"` ve
`"city rooms"`: PB3'ün dünyaları güncel paketle yeniden kuruldu (kasabada 51, şehirde
144 odalı bina). Karşılaştırılan kopyada aynı binalar odasız üretilmiş modelleriyle
durur, başka hiçbir şey değişmez. Gerçek WebGPU (NVIDIA Ampere), High, 1920 × 1080,
60 Hz adımlı, dönüşümlü dörder blok, blok başına 20 kare. Farklar odalı eksi odasız,
saat 12.00 / 20.00; GPU eşit saatte ortanca (kasaba meydanı 12.00'de eşit saatli
yeterli kare yok, ham ortanca yazıldı).

| Yerleşim ve kamera | GPU farkı (ms) | Gönderim farkı (ms) | Ana iş parçacığı farkı (ms) | Odalı karenin tamamı: GPU / gönderim / ana iş parçacığı (ms) |
|---|---:|---:|---:|---:|
| Kasaba, sokak | 0 / 0 | +0,2 / −0,2 | +0,3 / −0,2 | 12,3 / 9,1 / 10,6 |
| Kasaba, meydan | +0,26 (ham) / +0,07 | +0,2 / −0,1 | +0,5 / 0 | 14,2 / 8,7 / 10,3 |
| Kasaba, genel bakış | 0 / 0 | 0 / 0 | 0 / +0,1 | 13,5 / 7,5 / 8,9 |
| Kasaba, uzak (HLOD) | −0,07 / 0 | 0 / 0 | −0,2 / +0,1 | 13,9 / 6,2 / 7,3 |
| Şehir, sokak | +0,07 / +0,13 | −0,1 / −0,1 | −0,1 / −0,1 | 14,8 / 7,6 / 9,1 |
| Şehir, meydan | +0,07 / +0,07 | 0 / +0,2 | 0 / +0,1 | 13,6 / 7,2 / 8,9 |
| Şehir, genel bakış | +0,07 / +0,07 | +0,1 / 0 | +0,1 / +0,1 | 12,1 / 7,6 / 9,2 |
| Şehir, uzak (HLOD) | −0,07 / +0,07 | −0,2 / −0,1 | −0,2 / −0,2 | 11,3 / 5,7 / 6,8 |

Son sütun saat 12.00'nindir. GPU sayacının adımı 0,066 ms olduğu için bir adımlık fark
ölçüm sınırındadır; gönderim ve ana iş parçacığı farkları gürültüdür. Çizim sayısı her
karede aynı. Üçgen de aynı; yalnız ayrı üretilen HLOD'da 3–22 üçgen eksik. Doku
+15,75 MiB, tampon +0,4–1,8 MiB.

G6 (gönderim 3 ms, ana iş parçacığı 6 ms) odalarla da odasız da aşılıyor: gönderim
5,7–9,1 ms, ana iş parçacığı 6,7–10,6 ms. Odaların bunda payı yok; iş ana planındır.

**Mesafe basamakları.** `-g "room distance day"` / `"… night"`: apartman ve okulun
cephesi, görüş açısı mesafeyle daraltılarak hep aynı büyüklükte. Tek sınıf penceresi
ekranı doldururken (en kötü hâl) odaların GPU payı, eşit saatte, 12.00 / 20.00:

| Uzaklık | Camda çalışan | GPU payı (ms) |
|---|---|---:|
| 12 m | bütün katmanlar | +0,92 / +0,79 |
| 32 m | oda kutusu, tek eşya | +0,79 / +0,85 |
| 66 m | tek atlas görünümü | +0,52 / +0,79 |
| 110 m | atlas okuması yok | +0,46 / +0,46 |
| 150 m | atlas okuması yok | +0,13 / +0,33 |

Odasız sürümün kendi süresi de uzakta 0,5 ms arttığı ve 110 ile 150 m aynı işi yaptığı
için basamak başına kazanç kesin değildir; okunabilen, payın uzakta yarıya ve altına
indiğidir. Eşikleri yaklaştırmanın yerleşim karelerinde ölçülebilir bir kazancı olmaz.

Geçişler: 8–150 m arası iki metrede bir kare, gidiş ve dönüş. En büyük parlaklık adımı
gündüz 0,49, gece 0,29 (255 üzerinden; odasızda 0,40 ve 0,26), dönüşte aynı kare gelir
ve eşik ortasında dururken titreme odasızdan fazla değildir. Sıçrama yok, ama 80–100 m
arasında cam gündüz düz koyu griye iner.

*Sonra (aynı gün):* bu ölçüm sırasında gece ışığı 100 m'de bitiyordu, genel bakışta hiç
pencere ışığı görünmüyordu. Işık artık 300–380 m'ye kadar sürüyor (§6.10). Yakın ve uzak
renk dört pencerede karşılaştırıldı: perdeli evde parlaklık farkı ~%4, okulun merdiven
penceresinde uzakta ~%15 daha sönük. Şehrin genel bakış ve uzak pozları yeniden ölçüldü:
gönderim farkı en çok +0,2 ms, çizim aynı; uzak pozda eşit saatte GPU farkı 0. Genel
bakışta eşit saatli kare yetmedi, ham fark −0,13 / −0,06 ms. Mesafe basamakları tablosu
değişiklikten öncedir.

Aşağıdaki paragraf ve tablo dört odalı ilk sürüme aittir.

**PB6 ilk deneme (29 Aralık 2026).** Sanal odalar için tek KTX2
atlası iki stilde de paylaşılır. Yüklendiğinde doku belleğine 2,67 MiB
ekler. PNG ile ilk denemede bu artış 10,67 MiB idi. PB3 hesabıyla tek
stil 22,67 MiB, iki stil birlikte 34,67 MiB eder. Mevcut sınırlar aşılır.
O sırada sınırlar değiştirilmedi ve varsayılan profilde atlas yüklenmiyordu.

Bu ölçüm PB5'in 28 prototipli paketinden önce hazırlanan 19 prototipli
karşılaştırma sahnelerine aittir. Kasaba ve şehrin birer kopyasında 51 ve 144 binanın
model referansları değiştirildi. Yerleşimler ve aktör kimlikleri korundu.
HLOD iki sürümde ayrı üretildi. Gerçek WebGPU (NVIDIA Ampere), High,
1920 × 1080, duraklatılmış dünyalar, her pozda dönüşümlü dörder blok,
blok başına 20 kare. Tablodaki süreler açık ve kapalı sürümlerin medyanları
arasındaki farktır (ms). Çizim ve üçgen sayaçları ayrıca toplandı.
Ölçüm sırasında makinede başka işler de çalıştı. Özellikle CPU ve gönderim
sürelerindeki dalgalanma, farkın tümünü gölgelendiriciye bağlamayı engeller.
G6'nın 3 ms gönderim ve 6 ms ana iş parçacığı sınırları iki sürümde de aşıldı.

Her hücrede ilk değer saat 10.00, ikinci değer 20.00 içindir. Sayaç
farkları iki saatte de aynıydı. Tampon farkı tüm sahneyi kapsar.

| Yerleşim ve kamera | GPU (ms) | Gönderim (ms) | Ana iş parçacığı (ms) | Çizim farkı | Üçgen farkı | Tampon farkı (MiB) |
|---|---:|---:|---:|---:|---:|---:|
| Kasaba sokak | −0,066 / −0,066 | −0,2 / +0,2 | −0,6 / −0,1 | 0 | 0 | +1,38 |
| Kasaba meydan | +0,656 / −0,065 | +2,5 / +4,8 | +3,3 / +4,9 | 0 | 0 | +1,13 |
| Kasaba genel | +0,066 / 0 | +1,1 / +4,6 | +1,4 / +3,0 | 0 | 0 | +1,13 |
| Kasaba uzak | 0 / 0 | +4,3 / −2,0 | +4,1 / −2,2 | 0 | +1 | +0,98 |
| Şehir sokak | −0,065 / 0 | +1,9 / −6,3 | +2,1 / −6,7 | 0 | 0 | +1,33 |
| Şehir meydan | 0 / −0,197 | −2,1 / −3,8 | −2,0 / −4,1 | 0 | 0 | +1,32 |
| Şehir genel | 0 / 0 | +5,9 / +5,0 | +6,4 / +4,7 | 0 | −16 | +1,57 |
| Şehir uzak | 0 / +0,065 | −1,4 / −3,8 | −1,1 / −3,7 | 0 | −26 | −0,13 |

Sokak ve meydanda iki saatte de çizim ve üçgen sayıları aynı. HLOD
yeniden üretildiği için uzak kadrajlarda toplam üçgen sayıları küçük
farklar gösteriyor. Örneğin şehirde gece sokak kadrajında iki sürümde
de 625 çizim ve 8.696.246 üçgen var. GPU medyanı ikisinde de 15,794 ms.
Bu deneme tek başına performans kabulü sağlamıyor.

**Rapor:** her üretim köşe, üçgen, materyal yuvası ve
collider sayısını yazar; bütçeyi aşan tarif uyarı verir.

---

## 9. Editör ve ajan yüzeyi

Bitki planı §9'daki tarif paneli ve komut satırı aynen kullanılır. Bu işin
eklediği:

- **Önizleme:** prototipler yan yana; ölçü çubuğu ve insan boyu
  işareti. Seçilen prototipin ölçüleri (ayak izi, yükseklik, kat) sayaçtadır.
- **Cephe kuralı listesi** şemadan üretilen satır formudur: ekle, sil, sırala.
- **Parsel denemesi:** verilen parsel eni ve boyu için hangi prototiplerin
  sığdığını gösterir; World Builder'ın seçimi sürpriz olmaz.
- Işık, renk ve pozlama ayarı kullanıcıdadır; panel yalnız parametreleri açar.
- Komut satırı çıktısına prototip ölçüleri ve parsel kapsaması eklenir.

---

## 10. Adımlar

Her adım dikey bir dilimdir ve kendi kapısıyla biter. Görsel beğeni kullanıcı
kabulüdür; kapılar işlevsel ve ölçülebilirdir.

Sıra kullanıcı onaylı (2026-12-27). Numaralar korunur, çünkü PRI ve PSL planları
onlara başvuruyor.

- [x] **PB0a Takas hattı** (2026-12-27, `aed1b28c`). Ana plana bağlantı satırı; BK9 kapanır. Bina rolüne
      model bağlama, parsele sığanı seçme, temeli modelin ölçüsünden kurma
      (§7.2, 1–4); hazır model ve `generated` aynı yoldan. *Kapı:* birkaç deneme
      modeliyle üretilen dünyada bina çakışması ve temel–ayak izi uyumsuzluğu yok,
      giriş sokağa bakıyor, model ölçeklenmiyor; model bağlanmamış profilin
      çıktısı değişmiyor (test); tek kontrol çekimi.
      *Sonuç:* `Games/ForgeEditor` `PB0a` level'ında 39 modelli bina (dört
      Safranbolu komşu evi; sınır kutusu yolu Derekavak eviyle denendi, o model
      sonra kaldırıldı); çakışma, temel uyumsuzluğu,
      ölçeklenen model ve sokağa bakmayan giriş yok. Belediye ve atölye küp kaldı.
      *Sınırlar:* model küçülmediği için dar ya da eğimli yerde daha az bina
      çıkar: PB0a'nın köyünde konut 20 yerine 13, kasabasında bina 25 yerine 24,
      başka bir tepelik kasabada 47 yerine 44; düz şehirde fark yok (150). Collision kutusu olmayan modelin ayak izi saçağı da sayar, raporda
      yazar. Kapının yeri PB2'den beri modelden okunur (§6.8).
- [x] **PB0b Görsel deneme** (2026-12-27). Anadolu dağ kasabasından (§5.6) bir geleneksel ev
      ve bir betonarme apartman, hazır dokularla (§6.5), PB0a'nın yolundan bir
      dünyada. *Ön koşul:* onaylı stil özeti (§5.5 ①). Modeller Blender'dan gelebilir;
      Safranbolu evleri karşılaştırma için yanında durur. *Kapı:* **kullanıcının
      görsel kabulü.** Kabul edilen iki bina PB2'nin çıtasıdır; kabul gelmeden
      üretici altyapısı yazılmaz. Gerekçe: ağaç, kaya ve dokuda ilk üretilen
      sürümler kullanıcı incelemesinden geçmedi.
      *Sonuç:* iki model `PB0b` level'ında, kullanıcı kabul etti; sayılar §5.6'da.
      Modeller Blender'da çalışan, binaya özel betiklerden çıkar; üretici değildir.
- [x] **PB1 Duvar ve basamak** (2026-12-27, kullanıcı kabul etti). PRI.10b'nin doğrusal modülü World Builder'ın
      istinat duvarı, bahçe duvarı ve basamak rollerine bağlanır; ikinci modül
      açılmaz. Merdiven kolu tek aktör olur. BK10 kapanır, BK11'in merdiven yarısı
      kapanır. *Ön koşul:* PRI.10b ve 10d. *Kapı:* `structure.retainingWall` ve
      `structure.stairs` hazır model olmadan doluyor; doku ölçüsü farklı boydaki
      duvarlarda aynı; basamakta yürünüyor; L02'nin aktör sayısı §7.1'e göre
      raporlanıyor.
      *Sonuç* (`eb013b11`): yeni bileşen `forge.structure` (kullanıcı kararı, BK11).
      Duvarın görünen yüzü açık tarafa bakar, iki duvar köşede birleşir, arkasında
      araziyle kaplı toprak durur. Elle eklemek için Add Actor > Shapes: Garden
      Wall, Retaining Wall, Steps. Yürüme testi: karakter merdiveni çıkıyor, duvar
      yüzünde duruyor, duvar arkasındaki topraktan temele geçiyor. L02 artık projede
      yok; ölçü PB0b level'ının aynı brief'iyle alındı (§7.1): 2.162 aktör yerine
      1.673, level verisi 2,07 MB yerine 1,68 MB, 247 yapıda 36.108 üçgen.
      *Sınırlar:* en alttaki iki üç basamakta zemin yer yer ince şerit hâlinde
      görünür. World Builder bahçe duvarı yerleştirmiyor (rolü yok), parsel sınırı
      çit kalır; ince duvar kipi yalnız elle eklenir. Çizimin GPU süresi ölçülmedi
      (PB3).
- [x] **PB2 Basit bina üreticisi** (2026-12-27, kullanıcı kabul etti). Dikdörtgen ayak izi, 1–4 kat, temel eteği,
      cephe ızgarası ve kural listesi, pencere ve kapı, dört çatı tipi, üç
      materyal yuvası, slot başına ton seçeneği, kutu collider, giriş noktası,
      LOD0; prototip seti; tarif paneli. *Kapı:* bina rolleri hazır model olmadan
      doluyor; ped seçilen prototipin ayak iziyle eşleşiyor; bütçe içinde
      sonlanma; aynı tarif iki koşuda aynı baytlar; düzenle → kaydet → yeniden aç
      aynı çıktı; PB0b'nin çıtasıyla yan yana kullanıcı kabulü.
      *Sonuç* (`a9c1a805`, `67056cda`): kapsam kullanıcı kararıyla genişledi (BK4):
      üst kat çıkması, payanda, geniş saçak ve balkon da burada. `anatolian-town`
      paketi yedi tarif ve 19 prototip taşır: ahşap ev, betonarme ev, apartman,
      dükkân, belediye, okul, atölye. `Games/ForgeEditor` `PB2` level'ında (PB0b'nin
      brief'i) 44 binanın hiçbiri küp değil; bütün prototipler bütçede (1–2 kat
      ≤ 6.000, 3–4 kat ≤ 8.000 üçgen). Kapı prototipe göre sol, orta ya da sağda.
      Paketi seçmeyen projenin dünyası değişmez. Editörde tarif açılınca
      prototipler ölçüleriyle yan yana görünür; parsel denemesi (§9) yok, yerine
      cephe aralığı yazılır.
      *Sınırlar:* apartman yalnız şehir rolünde, kasabada iki dönemin karışımı
      BK12'de. Pakette düz ve tek eğim çatılı prototip yok; üretici ikisini de
      yapar. Zeminden yukarı kir ve akıntı lekesi (§6.6) yazılmadı. GPU süresi
      ölçülmedi (PB3).
- [x] **PB3 Ölçüm.** Üretilmiş City ve kasabada LOD0 + HLOD ölçülür: çizim,
      gönderim, GPU, gölge kaskatları, HLOD geçişinde siluet ve renk. *Kapı:* §8
      bütçeleri R1'de ölçüldü ve güncellendi; G6 üretilmiş yerleşimli sahnede
      sınırın içinde. LOD yalnız ölçüm gerektirirse ve ayrı kararla (§6.7).
      *Ölçüldü (2026-12-28, `npm run measure:buildings`):* §8 güncel, LOD
      gerekmiyor. Kapının G6 yarısı geçmedi: binasız sahne tek başına 8,2–10,3 ms
      gönderimde (sınır 3); binalar 0,9–2,1 ms ekliyor. *Kapandı (kullanıcı,
      2026-12-28):* G6 ana plana bırakıldı, prototip sınırı 20 kaldı, HLOD rengi
      atlas bandından okunuyor (`a9c81d30`).
- [x] **PB3b Katmanlı yıpranma, kenar ve pah denemesi** (kullanıcı, 2026-12-28). §6.6'da
      yazılmamış kalan zeminden yukarı kir ve akıntı lekesi, altındaki malzemeyi
      gösteren dökülmeyle birlikte denenir. Fikir Saltline'dan (Ek A.4): yıpranma
      tek bir leke dokusu değil, sıralı katmanlardır; her katman rengi, pürüzü ve
      kabartmayı birlikte değiştirir. PB3'ten sonra gelir, çünkü ek maliyet onun
      ölçümüyle karşılaştırılır.
      *Katmanlar:* sıvada temiz yüzey → solma ve kir → dökülme → alttaki taş;
      metalde boya → astar → pas → çıplak metal. Akıntı izi pencere altından ve
      saçaktan, kir zeminden başlar; yeri binanın biçiminden gelir, rastgele
      serpilmez.
      *Kenar aşınması:* kenar uzaklığından başlar (§6.6), malzemeye göre değişir:
      ahşapta boya kalkar ve açık odun çıkar, sıvada köşe kırılır ve alttaki
      malzeme görünür, metalde boya astara ve pasa iner. Şerit her kenarda aynı
      genişlikte olmaz.
      *Pah:* bütün kenarlarda gölgelendiriciyle; gerçek pah yalnız giriş basamağı,
      balkon döşemesi, parapet harpuştası, baca başlığı ve kalın ahşap dikmede,
      §8'in üçgen bütçesi içinde.
      *Oyuk ve temas kiri:* pencere içi, saçak altı ve zemin hattı; maskeyi
      üretici yazar.
      *Doku kuralı (§6.5):* görünen yüzeyler hazır dokulardır. Gürültü yalnız
      katmanlar arasındaki sınırı belirler, yüzeyin kendisini çizmez.
      *Sıra:* (1) küçük bir cephe parçası: bir bina köşesi, bir pencere, bir ahşap
      dikme ve metal korkuluk; bugünkü hâli / yalnız pah / az / çok yıpranmış yan
      yana, bir kontrol çekimi. Düz duvar yetmez, kenar ve pah orada görülmez.
      Kullanıcı beğenmezse iş burada biter ve kod kalmaz; pahı yıpranmadan ayrı
      kabul edebilir. (2) Bir PB2
      binasının cephesi. (3) Miktar materyalde ayar olur, örnek başına değişir;
      varsayılanı kullanıcı seçer.
      *Kapı:* kullanıcının görsel kabulü; yıpranma kapalıyken görüntü ve maliyet
      bugünküyle aynı; açıkken GPU farkı ve köşe verisinin artışı ölçülüp §8'e
      yazıldı; üçgen bütçesi ve üç materyal yuvası aşılmadı; kenar çizgisi uzakta
      titremiyor; ıslaklık ve kar üstünde doğru çalışıyor; HLOD'a geçişte renk
      sıçraması yok.
      *Adım 1 uygulandı (2026-12-28, `65f2e60c`), görsel kabul bekliyor:* `Games/ForgeEditor`
      `content/levels/PB3b`, dört cephe yan yana. `forge.material` `wear` grubu
      (varsayılan kapalı), gölgelendirici `surfaceWear.ts`, kenar verisi
      `buildingEdges.ts` (`_EDGE`, `_WEAR`; yalnız istenince yazılır, paketin
      modelleri değişmedi), pahlı kutu. Alttan çıkan yüzeyler Poly Haven dokuları.
      *Ölçüldü* (1080p, cephe ekranı kaplıyor, eşit GPU saati): yalnız pah 0,07 ms,
      yıpranma 0,8–1,0 ms. Köşe sayısı ahşap evde %2,1, apartmanda %10,7 artıyor,
      köşe başına 32 bayt ekleniyor. *Adım 2'ye kalan:* paketin stiline yüzey türleri,
      üreticide gerçek pah yerleri, GPU güdümlü yolda yerleşim renginin dökülen yeri
      boyamaması, ıslaklık, kar, uzak titreme ve HLOD rengi.
      *Pah kabul edildi (kullanıcı, 2026-12-28).* Yıpranma ayarlanabilir olacak, aşırıya
      kaçmayacak ve bütün binalara uygulanmayacak.
      *Adım 2 ve 3 uygulandı (2026-12-29, `fdc6e814`); kapandı (kullanıcının görsel kabulü, 2026-12-29):*
      paketin 19 modeli kenar verisi ve gerçek pah taşıyor (üretici sürüm 2; basamak, açık
      balkon döşemesi, harpuşta, baca başlığı, ara dikme; üçgen bütçesi ve üç yuva
      aşılmadı). Miktar bina başına (§6.6), denemenin "çok" hâli kalktı, en çoğu "az"dır.
      Kasaba profilinde yıpranan pay: müstakil ev %30, dükkân %20, atölye %40, apartman
      %25; belediye ve okul hep temiz. Var olan dünyalar yeniden üretilince değişir.
      *Ölçüldü* (`measure:building-wear`, 1080p, eşit GPU saati, bina ekranı kaplıyor,
      materyalin `wear` grubu kapalı hâline göre): temiz bina 0–0,2 ms, yarım 0,4–0,6 ms, en
      çok 0,4–0,7 ms. Uzakta kayan kamerada kare farkı aynı (2,07 / 2,07). Temiz ile en
      yıpranmış cephenin ortalama rengi ΔE 0,7'den az ayrılıyor, HLOD'a düzeltme gerekmedi.
      Islak, karlı ve GPU güdümlü çekimler doğru. Paketin modelleri 5,7 → 10,8 MB, yeni
      dokular 10,3 MB. Deneme level'ı aynı yerde: iki ev temiz / yarım / en çok ve altı
      binalık sokak.
- [x] **PB4 Çit ve donatı.** Doğrusal modülün panolu kipi (çit, korkuluk,
      kapı); Direk, Döndürme ve Kasa üreticileri; World Builder'da çit parça
      boyu ve parsel başına tek çit aktörü (BK11). *Kapı:* çit ve donatı rolleri
      hazır model olmadan doluyor; çit eğimde zemine oturuyor ve girişte boşluk
      bırakıyor; donatı en çok 800 üçgen; PB1'in brief'i geçici kopyada yeniden üretilir ve
      aktör sayısı §7.1'e göre raporlanır (L04 artık yok).
      *İlk set (kullanıcı onayı, 2026-12-29; referanslar `Cevre_Mimarisi` ve
      `Sokak_Donatilari`):* çit: üç kayıtlı ahşap, dik tahta, kaide üstü demir parmaklık,
      kiremit harpuştalı taş duvar; kapı: sade ahşap, demir bahçe kapısı, saçaklı avlu
      kapısı; korkuluk: baklava motifli metal, basamağa isteğe bağlı küpeşte; Direk: fenerli
      lamba, yerleşim tabelası, sokak / yön levhası, telsiz beton elektrik direği; Döndürme:
      duba, çöp kutusu; Kasa: bank, elektrik panosu. World Builder lamba, tabela, sokak
      levhası ve çöp kutusunu dizer; ötekiler elle konur. Sonraya: tel örgü, sürgülü araç
      kapısı.
      *Adım 2, üreticiler ve World Builder (2026-12-29, `217ec2ec`); kapandı (kullanıcının
      görsel kabulü, 2026-12-29):* `forge.structure`'ın `fence` türü, `forge.fenceStyle` ve
      `forge.propRecipe`; paketin beş çit stili, küpeştesi ve sekiz donatısı
      (`content/packs/anatolian-town/{fences,props}`). Yıpranma varsayılan temizdir; paketin
      profili çitlerin bir bölümünü 0,2–0,7 yıpratır. Kapıya göre: roller hazır modelsiz doluyor;
      çit eğimde zemini izliyor (taş duvar kademeli), girişte boşluk var; donatı 270–788
      üçgen; 2 m'lik çit aralığı 72–300; aktör sayısı §7.1'de, maliyet §8'de. Çekimler
      `npm run measure:street-pieces` (`render-refs/candidates/pb4/`) ve kasabada
      `render-refs/candidates/pb4-town-*`.
      *Adım 1, görsel deneme (2026-12-29, `30f846be`), kabul edildi (kullanıcı, 2026-12-29):* `Games/ForgeEditor`
      `content/levels/PB4` (üreten `tools/pb4/`): kaide üstü parmaklık ve demir kapı, düz
      parselde sıva + iki kanat, %12 ve %22 eğimde taş + tek kanat; fenerli lamba, bank.
      Geometri `structures/fence.ts` ve `procgen/props/`; paketin doğrama ve duvar atlasını
      kullanır, yeni doku yok. Üçgen: 2 m'lik aralık ≤ 300, 38 direkli parsel çiti 8.746,
      lamba 684, bank 620. Çit denemede GLB'ydi.
      *Yıpranma eklendi (kullanıcı isteği, 2026-12-29, `9ac25a43`), kabul edildi:* binaların
      yıpranma sınırı ince demirde ve bankta görünmüyordu. Sokak parçaları aynı dokularla
      kendi materyallerini alır (sınır 0,75–0,85; bina 0,3–0,4), miktar yine yerleşim başına:
      çitler 0,5 ve 0,7, banklar 0,4 ve 0,7, lambalar 0–0,8. Koyu demir paslanır, fener camı
      yıpranmaz, bankın ahşabı cilalı sayılır. Eğimde kir modelin sıfırından değil o noktadaki
      zeminden başlar (`_WEAR`'ın ikinci kanalı eksi değerle zeminden yüksekliği taşır). Paketin
      üç bina tarifi yeniden üretildi, çıktı aynı. Bu materyaller ve yüzeyler pakette ayrı
      stildir (`TownStreet`, `TownStreetStone`); bina stilleri değişmedi.
- [x] **PB5 Bina genişlemesi** (2026-12-29, kullanıcı kabul etti). L, T ve U ayak izi; düz iskelet çatı; zemin kat
      dükkânı (vitrin, tente); sundurma; aile onay sayfası. *Kapı:* bileşik ayak izinde çatı kapalı (açık
      kenar ve çakışan yüz yok, test); onay sayfası Content Browser'da görünüyor;
      üretilen bir yerleşimde sıradan bina, çit ve donatı için hazır model yok.
      *Adım 1, üretici ve görsel deneme (2026-12-29, `0cd8e6ea`), kabul edildi (kullanıcı, 2026-12-29):*
      `Games/ForgeEditor` `content/levels/PB5` (üreten `tools/pb5/`), on bina: L (ahşap,
      apartman, alçak kanatlı ev), U okul, T hizmet binası, üç dükkânlı bina, yanda ve ön
      cephe boyunca sundurma. Bina dikdörtgen kütlelerdir: aynı yükseklikteki kanatlar duvarı
      ve tek düz iskelet çatıyı paylaşır, alçak kanat gövdeye yaslanır; tarifin genişlik ve
      derinliği bütünün dış ölçüsüdür. Dik açılı planda iskelet olay benzetimi olmadan, saçak
      kenarı başına kapalı formülle çıkar (`roofSkeleton.ts`). Dükkân vitrin + kapı ya da
      kepenk, tabela ve tentedir; kapıları modelin `entrances`'ına eklenir. Her kütlenin kendi
      collision kutusu var. Dikdörtgen binalar eski yolda kalır: paketin 19 prototipi bayt bayt
      aynı. Kapıya göre: bileşik planda çatı kapalı (test); onay sayfası bina ve donatı
      tariflerinin üretilmiş modellerini de çizer (editör smoke'u), sayfa asset'i projede
      açılır. Üçgen 2.415–9.541; üç katlı L apartman 10.603 (bütçe 8.000, sınır 16.000), ahşap
      dükkân 10.018 (bütçe 9.000). Çekimler `npm run measure:building-plans`
      (`render-refs/candidates/pb5/`).
      *Kullanıcının iki düzeltmesi (2026-12-29, `22286a53`), kabul edildi (kullanıcı, 2026-12-29):*
      *Kiremit:* saçaktaki kiremit uçları yarım yuvarlak ve çatı dokusunun sıralarıyla
      hizalı (stilin `roofColumns` ve `roofColumnStart` alanları). Paketin beş ahşap evi
      yeniden üretildi, öteki 14 model bayt bayt aynı. Ahşap evin üçgeni %37–76 arttı, bütçe
      9.000 oldu; en büyük parça 4.350 üçgen, yani GPU güdümlü yolun 5.000 eşiği aşılmıyor.
      *Tente:* sarkan, dilimli etekli, iki yüzü görünen kumaş; dokuması aşınma atlasının
      üçüncü sayfası (Poly Haven `rough_linen`). Rüzgârda köşe gölgelendiricisi oynatır
      (`clothWind.ts`): duvar ve ön çubuk tutar, etek en çok oynar, miktar `_WEAR`'ın dördüncü
      kanalında durur, yeni köşe tamponu yok. Simülasyon değildir, oyuncuya çarpmaz.
      `measure:building-plans` eteğin iki çizim yolunda da oynadığını denetler.
      *Adım 2, paket (2026-12-29, `7cea9636`), kutu kapandı (kullanıcı onayı, 2026-12-29):* 12 tarif, 28 prototip.
      Yeni tarifler: `TimberWingHouse` (L, köşe sundurması), `TimberPorchHouse` (ön cephe
      boyunca sundurma), `TimberShop`, `ShopFlats` (dükkân üstü daire), `TimberBarn` (yanda
      sundurma, atölye rolü). `ConcreteHouse` alçak kanatlı L, `ConcreteFlats` L, `TownHall` T,
      `TownSchool` U varyantı kazandı; `TownShop`'un iki binası vitrin ve tente aldı. Öteki 17
      model bayt bayt aynı. Ölçüler rollerin parsel aralığına göredir. Prototip sınırı artık
      yerleşim başına denetlenir (`anatolianTownProfile.test.ts`): rolün bina sayısı, o rolden
      çizilebilecek prototipi de sınırlar. Üçgen bütçesi aşılmıyor, en büyük parça 5.000'in altında.
      *Kapı:* `Games/ForgeEditor` `content/levels/PB5Town` (World Builder, kasaba ve köy, tohum
      11): 79 bina, 53 çit ve 37 donatının hepsi üretilmiş, hazır model yok; bir yerleşim en çok 17
      farklı bina çiziyor. Meydan zemini hâlâ düz renkli yer tutucudur (açık alan rolü, bina
      değil). `content/models/AnatolianTown.familysheet.json` paketin 12 bina ve 8 donatı tarifini
      listeler, Content Browser'dan açılır. `content/levels/PB5Pack` yeni ve değişen 11 modeli yan
      yana gösterir. *Sonraya bırakıldı (kullanıcı):* dükkân rolü hane saymıyor, `ShopFlats`'in
      daireleri nüfusa girmez; meydanın yer tutucu zemini.
- [ ] **PB6 Genişleme.** Sanal oda ve gece pencere ışığı aşağıdaki adımlara
      ayrıldı (§6.10). Diğer konular bir oyun isteyince ayrı açılır. Bunlar
      bitişik nizam ve köşe binası (komşuya bakan duvar kör), 5 kat ve üstü
      bina, giydirme cephe ve yeni donatı üreticileridir. §4.1'deki açık
      kaynaklı varlıklardan üretici seçilenler (BK3) buraya ya da PB4'e eklenir.
  - [x] **PB6a Tek pencerede perspektif.** Bir apartman cephesinde tek
        açıklık, beş yüzü ayırt edilen boş bir oda. *Kapı:* gerçek WebGPU'da
        önden, sağdan, soldan ve aşağıdan çekim ile kesintisiz kamera geçişi.
        Kayıtların arkasında oda kesilmez, eğik bakışta duvarlar yer
        değiştirmez. Tarif önizlemesi ve yüklenen GLB aynı perspektifi verir.
        Sekiz tampon sınırı korunur. Görsel kabulden sonra çeşitlendirilir.
  - [x] **PB6b Oda atlası.** Stil paketinde oda havuzu ve komşu açıklıkların
        eşlenmesi. *Kapı:* iki pencereden aynı odanın farklı bölümleri
        görünür. Aynı tohum aynı seçimi verir. Dar, geniş ve aynalı
        açıklıklarda doku ters dönmez, komşu atlas hücresi görünmez.
  - [x] **PB6c Mobilya ve perdeler.** İki eşya derinliği, tül ve fon perde
        çeşitleri. *Kapı:* yana yürürken yakın eşya arka duvara göre daha
        fazla kayar. Perde eşyayı örter, yan duvardan eşya taşmaz. Ek üçgen
        veya pencere başına çizim çağrısı oluşmaz.
  - [x] **PB6d Cam.** Yansıma, pürüzlülük ve kir. *Kapı:* hareketli kamerada
        yansıma açıyla değişir, kir camda sabit kalır. Temiz ve yıpranmış
        iki örnekte oda seçimi, duvar tonu ve doğrama görünümü korunur.
  - [x] **PB6e Gece ve gündüz.** Konut ve dükkân için ışık saatleri ve renk
        sıcaklığı. *Kapı:* sabah, öğle, akşam, gece ve gece yarısı geçişinde
        editör ve Play aynı saatte aynı ışıkları gösterir. Saat geri alınınca
        sonuç tekrarlanır. Ortak odada çelişen ışık ve kareler arası titreme yok.
  - [x] **PB6f World Builder.** Kasaba ve şehirde yerleşim kimliğini oda
        seçimine bağla. *Kapı:* aynı prototipin farklı parsellerdeki örnekleri
        çeşitlenir. Hücreyi boşaltıp yüklemek ve aynı dünyayı yeniden üretmek
        seçimleri korur. Eski model, atlası olmayan stil ve donatı değişmez.
  - [ ] **PB6g Uzaklık ve maliyet.** §8'deki kasaba ve şehir pozlarında,
        aynı dünya, saat ve kamerayla özelliği kapalı ve açık karşılaştır.
        *Kapı:* gerçek WebGPU'da gündüz ve gece için GPU, gönderim, ana iş
        parçacığı, çizim, üçgen ve doku belleği farklarını kaydet. Eşiklerden
        iki yönde geçerken titreme ve ışık sıçraması olmadığını, uzakta pahalı
        örneklemelerin durduğunu doğrula. G6'nın mevcut aşımını ayrıca raporla.
        Son eşikler ölçüm ve görsel kabulden sonra belirlenir.
        *Ölçüldü (30 Aralık 2026, §8):* yerleşim karelerinde GPU farkı en çok
        ~0,1 ms, çizim aynı, geçişlerde sıçrama ve titreme yok. *Açık:* eşiklerin
        görsel kabulü (kullanıcı). Gece 100 m'de sönen ışık 300–380 m'ye uzatıldı.

**İş bölümü.** Saf ve iyi tanımlı parçalar (cephe ızgarası
bölme, çatı geometrisi, düz iskelet, profil döndürme) imza + kabul ölçütüyle
Codex'e verilebilir; tasarım, TSL materyalleri, editör paneli, World Builder
bağlantısı ve inceleme Claude'da.

---

## 11. Kararlar

**Kapalı:**

| Konu | Karar |
|---|---|
| Tarifin türü, çıktının saklanışı | Bitki planı §11'deki kararlar bu iş için de geçerli (kullanıcı, 2026-11-11); üretici başına ayrı asset türü (kullanıcı, 2026-11-18) |
| Yerleşimin yeniden üretimi | Yok (kullanıcı, 2026-11-07; plan 2b) |
| İnsan yapımı prop'lar | Bu işte (kullanıcı, 2026-11-11) |
| Zamanlama | Sıra PB0a → PB0b → PB1 …; her adım kullanıcı söyleyince başlar (2026-12-27) |
| Kapsam | Yalnız biçim üretimi; binanın yerini World Builder seçer (kullanıcı, 2026-11-11) |
| Bina çeşitliliği | Prototip seti; World Builder parsele uyanı seçer (kullanıcı, 2026-11-11; §5.3) |
| Cephe yöntemi | Bütün mesh + karo doku; modüler montaj ve gölgelendiricide cephe reddedildi (kullanıcı, 2026-11-11; §6.2) |
| İç mekân | Yalnız dış kabuk (kullanıcı, 2026-11-11) |
| Ölçek sırası | Önce köy / kasaba, şehir sonra (kullanıcı, 2026-10-28) |
| Kapsam envanteri belgesi (eski BK1) | Kaldırıldı; bulguları Ek A ve Ek B'de (kullanıcı, 2026-11-11) |
| Doku kaynağı | Desen doku üreticisi yok; hazır dokular (kullanıcı, 2026-12-27; §6.5) |
| Takas hattı ve görsel deneme | Üreticiden önce; PB0b'nin görsel kabulü üretici altyapısının ön koşulu (kullanıcı, 2026-12-27; §10) |
| LOD | Önce LOD0 + HLOD ölçülür; LOD1, LOD2 ve pişmiş uzak cephe çıktı (kullanıcı, 2026-12-27; §6.7) |
| Kat sınırı | PB2'de 1–4 kat, ayrık nizam apartman dahil (kullanıcı, 2026-12-27) |
| Materyal yuvası ve bütçe | En çok üç yuva, tek yuva hedefi yok; yerleşim başına en çok 20 prototip (kullanıcı, 2026-12-27; §8) |
| Aktör sayısı | Merdiven kolu ve parsel çiti birer aktör (kullanıcı, 2026-12-27; §6.3) |
| İlk stil kiti | Anadolu dağ kasabası; dönem karışık (geleneksel + betonarme); gerçekçi ama sade cephe (kullanıcı, 2026-12-27; §5.6) |
| Hazır modelin ayak izi (eski BK9) | Modelin collision kutularından (`forge.model` `collision.primitives`); yoksa sınır kutusundan, raporda uyarıyla. Yeni şema alanı yok (PB0a, 2026-12-27) |
| Ön ayarların yeri (eski BK2) | Bina için ayrı stil paketi: `content/packs/anatolian-town`; seçen projede World Builder onu kullanır, seçmeyende küp kalır (kullanıcı, 2026-12-27) |
| PB2'nin kapsamı (eski BK4'ün yarısı) | Üst kat çıkması, ahşap payanda, geniş saçak ve balkon PB2'de; L / T / U plan, dükkân vitrini ve sundurma PB5'te (kullanıcı, 2026-12-27) |
| Giriş yeri (eski BK13) | `forge.model` import ayarında `entrances`; üretici yazar, hazır modelde elle girilir, boşsa ön yüzün ortası (kullanıcı, 2026-12-27) |
| Parsel çiti (eski BK11) | `forge.structure`'a çit türü: tek aktör, direk ayaklarının listesi; aralık panel, kapı ya da açık. Pano modelleri ve parsel başına GLB elendi (kullanıcı, 2026-12-29; §6.3) |
| Kasabada iki dönemin evleri (eski BK12) | Eski merkezde geleneksel ev, çevrede apartman; seçim merkezden uzaklıkla, bölge profilindeki payla (kullanıcı, 2026-12-29). Uygulandı ve kabul edildi (§7.2 madde 10) |
| Üreticinin yeri | Motorda; Blender betikleri yalnız referans ve tekil yapı (kullanıcı, 2026-12-27; §5.5) |

**Öneriyle yazılanlar** (kullanıcıya 2026-11-11'de sunuldu, itiraz gelmedi;
açık onay da verilmedi):

| Konu | Yazılan |
|---|---|
| Trafik ve yaya semantiği | Kapsam dışı; bina aktörü GUID + rol, asset giriş noktası taşır |
| Simgesel yapı, köprü, araç, karakter | Bugünkü kaynaklar |
| Gerçek coğrafi veriden bina | Kapsam dışı |
| Stil ve tipoloji kataloğu | Motor deposuna girmez |

**Açık:**

| ID | Soru | Öneri |
|---|---|---|
| BK3 | §4.1'deki her varlığın kaynağı hazır model mi, üretici mi (hangi aile)? | Kullanıcı kararı (2026-11-12): şimdilik açık. Bir oyun ya da yerleşim varlığı isteyince varlık başına karar verilir, §5.5'teki kaynak seçimi ölçütüyle. Yer tutucu bu sürede çalışmaya devam eder. PB4'te (2026-12-29): tekerlekli konteyner ve taş çeşme hazır model ya da Blender; rögar kapağı ve yağmur ızgarası decal ya da yol işi; trafik ışığı, durak, hidrant ve direkler arası tel açık |
| BK14 | Yamaçta iki kottan girilen bina (görünen bodrum, garaj) desteklenir mi? | Öneri yok. Bugünkü tek kotlu temel ve istinat duvarı PB0b ve PB2'ye yeter; istenirse temel ile yerleşim birlikte değişir |

**Açık (stil kiti, §5.5; 2026-11-12'de sunuldu, karar bekliyor):**

| ID | Soru | Öneri |
|---|---|---|
| BK4 | Yeni üretici ailesi nerede yaşar? (Hangi parametrelerin PB2'ye girdiği kapandı) | Yalnız motorda ve yalnız en az iki stilde tekrar eden geometrik boşluk için; stile özgü biçim Blender'a gider. Ajan her şehir için üretici kodu yazmaz. Oyun projesinin SDK ile kendi üreticisini getirmesi yeni bir mimari sorudur; varsayılmaz, istenirse ayrıca açılır |
| BK5 | Bileşik tarif plana girer mi? | Evet: alt tarifler bağlanma noktalarına oturur, çıktı tek mesh. PB5 adayı |
| BK6 | İlk stil Anadolu dağ kasabası oldu (§5.6). Bitişik nizam ve düz çatı ekipmanı PB6'dan öne alınır mı? | Hayır: dağ kasabasında ayrık nizam yeter, apartman PB2'de. Referans görseller bitişik sıra gösterirse yeniden sorulur |
| BK7 | Stil özeti ve varlık envanteri ayrı bir asset türü mü (editörde formla düzenlenir), paket içinde belge mi? | İlk kit paket içinde belgeyle yapılır; formla düzenleme ihtiyacı ikinci kitte görülürse A13 veri asset'ine geçilir |

**Açık (büyük şehir, 2026-11-19'da sunuldu, karar bekliyor):**

| ID | Soru | Öneri |
|---|---|---|
| BK8 | §1'deki "gölgelendiricide çizilen cephe" reddi uzak katmanı da kapsıyor mu? On binlerce binalı şehirde uzak katman HLOD mu (§6.7), Slop New York'un parametreli kutu + gölgelendirici cephesi mi (Ek A.3)? | Öneri yok; mimari sorudur, varsayılmaz. Kapanması yüksek katlı adımı (PB6) bekleyebilir; köy / kasaba ölçeğini etkilemez |

---

## 12. Riskler

| Risk | Karşılık |
|---|---|
| Aynı prototipin tekrarı göze batar | Örnek başına ton; ayna varyantı; tarif başına 4–8 prototip; baskın role (apartman) daha çok prototip. Yetmezse parsel başına benzersiz bina ayrı kullanıcı kararıdır |
| Hiçbir prototip dar ya da düzensiz parsele sığmaz | World Builder en küçüğünü koyar ve raporlar; panelde parsel denemesi; ön ayar setinde dar cepheli prototip |
| Prosedürel bina kutu gibi görünür | Açıklık girintisi, saçak, temel, baca, sundurma; pah ve kenar aşınması (PB3b); kullanıcı kabulü PB0b'de, altyapıdan önce; hazır model yolu açık kalır |
| Büyük duvarda karo tekrarı görünür | Gölgelendiricideki değişim katmanı (`variation`) |
| Kenar aşınması her binada aynı çizgi gibi durur, yapay görünür | Miktar malzemeye ve örneğe göre değişir, sınır gürültüyle bozulur, görünen yüzey hazır dokudur; ilk kabul küçük cephe parçasında (PB3b) |
| Derz açıklık kenarında bölünür | Düzenli sırada modül hizalama (§6.6); moloz taş ve sıvada göze batmaz |
| Çizim çağrısı sayısı artar | En çok 3 materyal yuvası; yerleşim başına en çok 20 prototip; HLOD; PB3 ölçümü |
| LOD0 + HLOD yakın ve orta uzaklıkta pahalı çıkar | PB3 ölçer; iki çözüm yolu §6.7'de hazır |
| World Builder dosyalarında yol ve yerleşim işiyle çakışma | Bina aşamasına dokunan adım aynı anda ayrı oturumda yürütülmez (§2) |
| Ana plan statik mesh'te GPU güdümlü bir yola geçer ve üreticinin çıktısı uymaz | Çıktı baştan o yolun kısıtlarına uygun: ayna ayrı varyant, köşe rengi yok, indeksli ve kaynaklı köşe, opak tek yüz (§6.2, §6.7) |
| Kapsam envanterdeki 13 kategoriye doğru büyür | Üretici ailesi başına ayrı adım. PB6a–g yalnız pencere görüntüsünü kapsar, diğer PB6 işleri oyun isteyince açılır |
| Donatı üreticileri genel modelleyiciye dönüşür | Sabit topoloji kuralı (§4) |
| Kaynağı açık varlıklar (§4.1) sahipsiz kalır ya da sessizce kapsama girer | Tek tabloda kayıtlı, BK3 açık; üreticiye gidenler adım olarak yazılır, gitmeyenler hazır model kalır |
| Üretici değişince eski tarifler başka görünür | `generatorVersion` + çıktının kalıcı dosya olması |
| Stil kiti akışı her şehir için yeni üretici koduna döner, motor şişer | Kit veridir (§5.5); yeni aile yalnız iki stilde tekrar eden geometrik boşluk için (BK4) |
| Görselden çıkarım kalıp yargıya ya da uydurma ölçüye kayar | Özette "görselden / varsayım" işareti, sıklığa göre envanter, kullanıcı onayı; birden çok görsel (§5.5) |

---

## Ek A — Referans incelemesi

2026-11-11, 2026-11-12 ve 2026-11-19'da bu plan için açılan kaynaklar. Kodu okunan üç
kaynak ayrı başlıktadır; "→" bu plana etkisini gösterir. Okunmayan dosyalar her
başlıkta adıyla yazılıdır.

### A.1 three r187 şehir üreticisi

[Örnek](https://threejs.org/examples/?q=city#webgpu_generator_city). Okunan:
`examples/jsm/generators/CityGenerator.js` (679 satır),
`city/SkyscraperGenerator.js` (1.799; oda ışın atma gövdeleri hariç),
`city/InstancedMeshGenerator.js`, `city/StreetlightGenerator.js` ve örnek
sayfanın betiği. `city/` altındaki öteki üreticiler (trafik ışığı, bank, çöp
kutusu, hidrant, sokak ağacı, kaldırım, araç, yaya) okunmadı; PB4 başında
okunur.

- **Yerleşim sabit ızgaradır:** ada × parsel. Her parsele kendi seed'iyle ayrı
  bir gökdelen üretilir; köşe parselinde binanın sokağa bakan köşesi pahlanır.
  → Yerleşim World Builder'ın işi. Parsel başına benzersiz bina bu planın
  seçimi değil (§5.3); meshlet örneği de geometri paylaşmak için şehri karo
  olarak çoğaltıyor (A.2).
- **Cephe çerçevesi.** Ayak izi çokgeninin her kenarı bir yüz çerçevesidir (u
  kenar boyunca, v yukarı, n dışarı). Cephe düz (u, v) uzayında dizilir ve tek
  matrisle yerine konur. Aks sayısı `floor(uzunluk / aks genişliği)`; artan pay
  iki uca eşit marjdır. Köşede çift parça çıkmasın diye her yüz yalnız kendi
  başlangıç köşesine payanda koyar. → §6.2'deki ızgara aynı düzendir.
- **Modül hizalama.** Kat yüksekliği, pencere yüksekliği, aks ve payanda
  genişliği tuğla modülüne (0,3 × 0,6 m) yuvarlanır; toplam yükseklik buna göre
  düzeltilir. → §6.6.
- **Tek mesh, tek materyal.** Küçük hazır parçalar (payanda, pencere çerçevesi,
  cam, alem) matrislerle çoğaltılır ve tek geometriye yazılır. Her köşe `partId`
  taşır; materyal onu düz enterpolasyonla okur ve dallanır. Yazım sırası çizim
  sırasıdır: cephe önden arkaya, gizli arka duvar en sonda. Çıktı indekssizdir.
  → Parça kimliği ve üçgen sırası §6.2; indeksli çıktı farkı A.2.
- **Pencere en pahalı parçadır:** delikli çerçeve yüzü + dört girinti yüzü + düz
  bir kayıt; arka kapak ve dış yan yüz yazılmaz. → §6.2 açıklık, §8 bütçesi.
- **Materyal tuğlayı doku kullanmadan çizer:** bina yerel konumundan şaşırtmalı
  sıra, piksel ayak izine göre yumuşatılan derz, tuğla başına hash'li ton. Çok
  düşük frekanslı ton köşede hesaplanır; akıntı dikeyde gerilmiş gürültüdür;
  çatı kiri yalnız yatay yüzeyde çalışan bir daldır; hash tamsayıdır. Bina
  rengi, dünya konumundan parsel hücresi hash'lenerek paletten seçilir.
  → Ucuzluk kuralları §6.6; konumdan ton §2 nokta 1. Tuğlayı gölgelendiricide
  çizmek alınmadı: doku yolu kapalı karardır (pişmiş karo + gölgelendirici
  değişimi, §11).
- **İç mekân izlenimi.** Her cam köşesi baktığı odanın merkezini ve boyunu
  taşır; komşu iki üç aks aynı odayı paylaşır; gölgelendirici o kutuya ışın
  atar. Uzak materyal ışın atmaz, odanın ortalama rengini ve ışığını verir.
  → Pencere kimliği §6.2; PB6.
- **Donatı.** Her tür tek birleşik geometri + `partId` + tek materyaldir ve
  `InstancedMesh` ile dizilir. Yerleşim ada kenarı boyunca yürür (lamba ≈ 30 m,
  ağaç ≈ 16 m, köşede çöp kutusu). → §6.4; aralıklar World Builder'ın konusu.
- **Kutu vekili.** Kule başına bir kutu, tek çizim çağrısı. Yalnız GI probe
  bake'inde ayrıntılı şehrin yerine çizilir; gölge için değildir. → Bu planın
  işi değil; uzakta aynı ihtiyacı HLOD karşılar.

### A.2 three r187 meshlet hattı

[Örnek](https://threejs.org/examples/?q=city#webgpu_meshlets_city). Okunan:
örnek sayfanın betiği; `pipelines/MeshletDrawingPipeline.js` (5.571 satır)
içinden sınıf belgesi ve destek denetimleri; `utils/MeshletGeometryUtils.js`
başı. Ayıklama ve çizim gövdeleri okunmadı. Hat three çekirdeğinde değil, örnek
eklentisidir (`renderer.drawingPipeline`).

- Geometri bir kez işlenir: aynı köşeler kaynaklanır, 64 üçgenlik kümeler ve
  meshoptimizer ile en çok altı sadeleştirilmiş düzey çıkar (üçgen oranı 1 →
  0,015). Kaynaklanmayan indekssiz girdide küme ≈ 21 üçgende kalır ve düzey
  çıkmaz.
- Her karede compute shader nesne başına düzey seçer; nesneler ve kümeler
  frustum ve hiyerarşik derinlikle ayıklanır. Aynı geometri + materyali paylaşan
  bütün nesneler tek dolaylı çizimdir. Gölge geçişinde düzey ayrı eşikle
  seçilir.
- **Destek koşulları:** materyal opak ya da alfa testli ve ön yüzlü;
  `vertexColors`, `flatShading`, saydamlık, displacement ve `vertexNode` yok;
  dünya matrisinin determinantı pozitif (aynalı nesne yok); skinned, morph ve
  batched mesh yok. `positionNode` desteklenir. Uymayan nesne olağan hatta
  çizilir.
- Örnek şehri 6 × 6 karo olarak çoğaltır; karolar kule geometrilerini paylaşır.
  Her kule bir `LOD` nesnesindedir: aynı geometri, 340 m'den sonra ucuz
  materyal (oda ortalaması; yıpranma ve kabartma yok). Statik içerik
  `BundleGroup` ile GPU'da tutulur.
- → §2 nokta 2, §5.3 (ayna ayrı varyant), §6.2 (indeksli ve kaynaklı köşe),
  §6.7, §12. Hattı kullanıp kullanmamak ana planın kararıdır.

### A.3 Slop New York

[Depo](https://github.com/mrdoob/slop-newyork), commit `2813185` (2026-11-10).
Okunan: README, `PORTING.md`, `js/buildings.js`, `js/building-footprints.js`,
`js/building-details.js`, `js/scene-culling.js`; `js/tsl-materials.js` (3.498
satır) içinden `filteredPulse`, `distantWindowLight`, `facadeCell` ve
`createPreWarBuildingMaterial`'in başı. Yol ağı, trafik, yaya, simge yapı ve
öteki materyaller okunmadı.

- **Veri.** 37.353 bina NYC Open Data'dan gelir: avlulu ayak izi çokgeni, çatı
  yüksekliği, yapım on yılı; 0,5 m ızgarada ≈ 440 KB ikili dosya. Aynı biçimi
  OpenStreetMap'ten üreten araç vardır (ODbL). Kod MIT. → Gerçek veriden şehir
  ayrı bir sorundur ve veri lisansı taşır; kapsam dışı (§1).
- **Bina geometrisi yalnız kütledir.** Ayak izi duvarlara ekstrüde edilir, düz
  çatı üçgenlenir; binalar cephe materyali × 1 km hücre başına tek mesh'te
  birleşir. Beş cephe materyali vardır (iki kagir, üç giydirme cam); yapım
  yılına göre seçilir.
- **Cephe tümüyle gölgelendiricidedir.** Köşeler duvarın enini, yüksekliğini,
  komşu çatının üstünde açıkta kalan yüksekliği, seed'i, duvar boyunca konumu ve
  duvar türünü taşır. Gölgelendirici bundan aks × kat hücresini kurar (köşeler
  arasına tam aks sığdırır); pencere, kayıt, klima, korniş ve tuğlayı çizer.
  İnce çizgiler piksel ayak izine göre kutu filtresiyle yumuşatılır; uzak
  pencere ışıkları kümelenir. Duvar türü dörttür: dükkânlı ön, ön, avlu ve
  komşuya bitişik (kör); bitişiklik komşu ayak izleri örneklenerek bulunur.
  → Gölgelendiricide cephe reddedildi (§1); yüksek katlı adımda yeniden bakılır
  (PB6). Kör duvar PB6'daki bitişik nizam maddesinin karşılığıdır.
- **Ayrıntılar** (korniş, su deposu, HVAC, tente, tabela, iskele) üst sınırlı
  `InstancedMesh` havuzlarıdır. Quadtree ile oyuncunun 560 m çevresi için
  doldurulur, oyuncu 18 m yürüyünce yenilenir, yakın bina önce gelir.
  → Alınmadı: bu planda ekler prototip mesh'inin parçasıdır.
- **Ayıklama ve gölge.** Küçük varlığın görünürlük mesafesi tipik boyutu ×
  1.100'dür (en az 300 m; 2.000 m'yi aşan hep görünür). Büyük statik gölge
  atıcılar yalnız konum taşıyan, 500 m'lik hücrelere bölünmüş vekillerle gölge
  atar; vekilleri yalnız gölge kameraları çizer. → §6.7. Boyuta göre gölge
  cull'u, küçük statiklerde örnek başına cull ve bina akışı ana planın R9c
  adımlarında motora girdi (katmanlı çizim bütçesi planı); bu plan için yeni
  bir iş doğurmaz.

**İkinci okuma (2026-11-19, aynı commit).** Okunan: `js/boroughs.js` (3.367
satır) içinden arazi kullanımı, bölge ızgaraları, zemin ve bina materyali,
ada üreticisi ve örnekli çizim; `tools/geo-blocks.mjs` (tamamı);
`js/city-grid.js` içinden kaldırım ve bordür bölümü; `js/street-details.js`
içinden direk ve lamba yerleşimi, kümelenmiş ışık havuzu; `js/road-paint.js`
ve `js/road-network.js` başı; `js/fire-escapes.js` başı ve materyal
bayrakları; `js/tsl-materials.js` içinden `canyonSkyAONode`,
`facadeCell`, `createCurtainWallMaterial` başı, yol, yol işareti ve kaldırım
materyallerinin başı. Okunmayanlar: trafik, yaya, araç, simge yapılar, su,
`nyc-map.js`, ses; topluluk çatalları ([Slop Cities](https://github.com/zz85/slop-cities)).

- **Manhattan prosedürel değildir, çevre ilçeler prosedüreldir.** New
  Jersey, Brooklyn, Queens ve Bronx, Manhattan kıyısından 9 km'ye kadar
  `boroughs.js`'te üretilir. Sıra: elle boyanmış arazi kullanımı dokusu
  (park, sanayi, banliyö, bataklık; 1024 × 1664, bulanıklaştırılmış) → bölge
  haritası (texel başına bir bayt; 12 bölge, her biri tek döndürülmüş ızgara:
  açı, orijin, ada aralığı, sokak genişliği, parsel eni) → ada başına üretici
  → kutu listesi. → §7.3 ızgara satırı.
- **CPU ve GPU aynı bölge haritasını okur.** Binalar 9 km'de biter; zemin
  gölgelendiricisi aynı ızgaradan yolu, kaldırımı, çatıları, arka bahçe
  ağaçlarını ve gece sokak lambalarını ufka kadar çizer, bina ile "şehir
  halısı" kaymaz. → Uzak katman sorusu (BK8).
- **Mahalle karakteri tablosu.** Yükseklik aralığı, palet, parsel eni, sıra
  derinliği, boşluk oranı, yüksek bina payı ve aralığı, park içinde kule
  payı. Adayı beş tipolojiden biri doldurur: uzun sokağa bakan iki sıra
  parsel, sanayi sundurması, banliyö evi, park içinde artı planlı kule (iki
  kesişen kutu), kule kümesinde podyum + 1–3 kule. Kule kümesi merkez,
  yarıçap, yükseklik aralığı ve olasılıktır, etkisi `1 − (d/r)²` ile söner;
  simge kuleler elle konur, köprü yaklaşımları dışlama alanıdır. → §7.3
  mahalle karakteri satırı. Tipoloji listesi oyun verisidir (§5.4).
- **Uzaklıkla sadeleşme yerleşimdedir.** 1 km'den sonra olasılıkla
  seyreltme; parsel eni uzaklıkla × 1 / 2,2 / 3,4 / 5 (uzakta komşu parseller
  tek binada birleşir); çatı kutuları yalnız 2 km içinde. Çevre ilçelere
  gidilemediği için bu bir kez yapılır. → Alınmadı: açık dünyada oyuncu her
  yere gider; uzaklığa bağlı sadeleşme HLOD'un ve akışın işidir.
- **Uzak binaların çizimi.** Alt yüzü olmayan tek birim kutu; örnek başına
  ölçü + seed ve renk + stil niteliği; 1,2 km'lik `InstancedMesh` parçaları,
  tek materyal, gölge yok. Cephe gölgelendiricide beş stildir (aks, kat
  yüksekliği, pencere oranı, yanık pencere olasılığı, cam oranı); uzakta
  pencere ışığı ortalamaya söner. Gürültü `fract(sin())` iledir. → §6.7,
  BK8; hash kuralı §6.6.
- **Ada ve parsel çıkarımı** (`geo-blocks.mjs`). Yol orta çizgileri genişlikleriyle
  1 m'lik rastere kapsül olarak basılır; kalan alan 4-bağlı etiketlenir (kaldırım
  adaları); 4,6 m kare erozyon mülk sınırını verir; mülk alanı histogramda en
  büyük dikdörtgenle açgözlü biçimde en çok 8 parselle, %93'e kadar kaplanır.
  Düzensiz adada kenar yönleri 90° modunda ±7° içinde en çok üç kümeye
  ayrılır, her küme kendi döndürülmüş çerçevesinde yeniden rasterlenir.
  Algoritma ağın kaynağına bakmaz. → §7.3 parsel satırı; §7.2 prototip seçimi.
- **Kaldırım spline'sızdır** (`city-grid.js`). Dikdörtgen adalar örnekli kutu;
  öteki adalarda bordür ada çokgeninden 0,18 m, kaldırım 0,25 m içeriden
  0,22 m ekstrüde edilir; bütün yollar tek düz asfalt düzlemidir. Adalar yol
  raster'ının tümleyeni olduğu için kavşakta ayrı geometri gerekmez. Yol ağı
  (trafik için) bu kurulmuş zeminden çıkarılır. → §2 nokta 3, PB6.
- **Donatı ada kenarı boyunca dizilir** (`street-details.js`). 24 m'den kısa
  kenar atlanır; iç / dış yön ada sınamasıyla bulunur ve kenarın yola baktığı
  doğrulanır; cadde ve sokak kenarında farklı oranlar; direkler arası en az
  6,5 m. Trafik ışığı direkleri kavşağın çapraz iki köşesindedir. Lambaların
  ışığı kameraya yakın havuzdan atanır (36 spot, 48 nokta ışığı, 128 m
  hücreler). → §7.3 donatı satırı.
- **Yol işaretleri** yol ağı kenarlarından şerit geometrisidir; `paint`
  niteliği kenar boyunca metre, periyot ve doluluğu taşır, kesik desen
  gölgelendiricidedir. Ekranda 1,5 px'ten ince şerit 16 kata kadar genişletilip
  soldurulur; materyal saydam ve derinlik yazmaz. Asfalt aşınması, yama,
  çukur ve rögar da gölgelendiricidedir. → §4.1 yol yüzeyi satırı.
- **Yangın merdiveni** merdiven başına bir örnektir: örnek niteliği en ve kat
  sayısını taşır, korkuluk ızgarası gölgelendiricide maskelenir; yakında
  basamak, uzakta silüet, gölge yalnız 115 m içinde. Materyal çift yüzlü,
  alfa kaplamalı. → §4.1 çatı üstü donatı satırı; §6.7 hat kısıtı.
- **Kanyon gökyüzü örtmesi:** yüksekliğe göre basit AO (0–68 m), parkta açık.
  Görsel ayardır; yalnız kayıt.

### A.4 Öteki kaynaklar

| Kaynak | Görülen | Bu plana etkisi |
|---|---|---|
| [City Sample PCG](https://dev.epicgames.com/documentation/unreal-engine/city-sample-pcg-for-unreal-engine?lang=en-US) (Epic belgesi) | 18 PCG grafı. Parsel grafı ayak izini üretir; bina, ayak izinin en az–en çok yüksekliğe ekstrüzyonu ve üstüne shape grammar uygulanmasıdır. Shape grammar, modüler mesh'leri spline ya da çokgen boyunca bir dizgi diliyle dizen veri asset'idir. Trafik, yaya ve trafik ışığı kurulumu yok | Kütle / stil ayrımı alındı (§4). Dizgi dili ve modül kitaplığı alınmadı (§1) |
| Forge WebGL `engine/worldbuilder` | §7.1 | World Builder bağlantısı (§7.2) |
| Saltline (claude.ai yapıtı, three r180 + WebGL2, tek HTML ~1,4 MB; 2026-12-28'de kodun bir kısmı okundu, çalıştırılmadı; [FPS notu](../reference/SALTLINE_FPS_REFERENCE.md)) | Model dosyası yok: sahne kutu, silindir, boru ve kiriş yardımcılarıyla kodda elle kurulmuş; konteyner gibi eşyalar renk, yıpranma ve tohum alan tarifler. Boyalı yüzey sıralı katmanlar (tozlanma, kir, pas akıntısı, astar, pas, çıplak metal); kir ve pas izleri ayrıca decal | Katmanlı yıpranma denenecek (PB3b). Sahneyi koda gömmek ve yüzeyi bütünüyle gürültüden üretmek alınmadı (§1, §6.5) |

**Doğrulanamayanlar:** Epic'in 27 Ağustos 2026 duyurusu (sayfa 403 verdi);
orijinal City Sample sayfaları (açılmadı). Bu plan bunlara dayanmaz.

Bu kaynaklardan kod, veri ya da içerik alınmaz; algoritmalar Forge'un katman ve
asset kurallarına göre yeniden yazılır.

## Ek B — Kapsam envanterinin bu plandaki karşılığı

Kullanıcının U01–U13 listesi 13 ayrı araç değildir; aynı hattın aşamalarıdır.
Aynı liste her stil kitinde varlık envanterinin (§5.5 ②) kontrol listesidir.

| Envanter | Bu planda |
|---|---|
| U01 Yerleşim planlama | World Builder; kapsam dışı |
| U02 Bölgeler ve imar | World Builder ve bölge profili; kapsam dışı |
| U03 Yollar ve ulaşım | World Builder (yol sınıfı, spline, kavşak, köprü Forge'da var); yol yüzeyi türleri, işaretler, bordür ve kaldırım, menfez ve istinat [PRI planında](PRI_PROCEDURAL_ROADS_PLAN.md); köprü gövdesi Blender (PRI-K7) |
| U04 Şehir adaları ve parseller | World Builder; kapsam dışı |
| U05 Prosedürel binalar | Bina kabuğu üreticisi (PB2, PB5); tipoloji oyun verisi |
| U06 Sokak çevresi | Doğrusal modül (PB1, PB4); yerleşimi World Builder; rögar, mazgal, otobüs cebi, yük indirme: kaynak açık (§4.1) |
| U07 Şehir nesneleri | Direk, Döndürme, Kasa (PB4); trafik ışığı, durak, hidrant ve sabit topolojiye sığmayan öteki donatı: kaynak açık (§4.1) |
| U08 Parklar ve kamusal alanlar | Düzeni World Builder (§7.3); varlıkları bitki planı ve PB4 |
| U09 Altyapı | Direk üreticisi (elektrik direği); hidrant, menfez, drenaj: kaynak açık (§4.1); gerisi oyun isteyince |
| U10 Mimari ve kentsel ayrıntılar | Bina ekleri (PB2, PB5) ve gölgelendirici payı (§6.6); çatı üstü donatı ve yangın merdiveni: kaynak açık (§4.1) |
| U11 Özel işlev alanları | Kapsam dışı; oyun isteyince. Köy ölçeği yardımcı yapılar (sera, kümes, odunluk) ve otopark çizgileri: kaynak açık (§4.1) |
| U12 Simgesel ve özel yapılar | Kapsam dışı; hazır model ya da Blender |
| U13 Şehir anlam ve bağlantı verileri | Trafik ve yaya kapsam dışı; kalan: GUID + rol, giriş noktası (§6.8) |

## İlerleme kaydı

| Tarih | Sürüm | Not |
|---|---|---|
| 2026-11-11 | v0.1 | Plan yazıldı. Kapsam envanteri değerlendirildi; kullanıcı kararları: yalnız biçim üretimi, prototip seti, bütün mesh + karo doku, yalnız dış kabuk. Uygulama yok |
| 2026-11-12 | v0.3 | Kapsam envanterinde olup hiçbir yere atanmamış varlıklar §4.1'e işlendi: trafik ışığı, durak, hidrant, yol yüzeyi ve işaretleri, rögar ve mazgal, otobüs cebi ve yük indirme, çatı üstü donatı ve yangın merdiveni, köy ölçeği yapılar, öteki sığmayan donatı. Kullanıcı kararı: kaynakları (hazır model / üretici) şimdilik açık; BK3. §1, §4, §7.3, PB6, §12 ve Ek B ona göre güncellendi. Uygulama yok |
| 2026-11-12 | v0.2 | Üç referansın kodu okundu (three r187 şehir üreticisi ve meshlet hattı, Slop New York); Ek A yeniden yazıldı. Gövdeye girenler: ayna ayrı varyant, parça kimliği niteliği (donatıda da), üçgen sırası, modül hizalama varsayılan, gölge vekili ve meshlet kısıtları kodla düzeltildi. Kapsam envanteri belgesi kaldırıldı (kullanıcı onayı). Uygulama yok |
| 2026-11-12 | v0.4 | Kullanıcının referans görselden stil kiti fikri §5.5'e işlendi (kültür değişince üslup ve bina türleri değişir; çağ ve kültürü çıkar, tekrar eden varlıkları listele, kaynağını seç, üret). Eklenenler: kaynak seçimi ölçütü, kültürler arası kelime dağarcığı adayları, bileşik tarif, görselden çıkarımın sınırları, kod öncesi sınama önerisi; açık sorular BK4–BK7; iki risk. Kullanıcı: bugün başlanmıyor. Uygulama yok |
| 2026-11-19 | v0.5 | Slop New York ikinci okuma (aynı commit `2813185`), büyük şehir açısından: çevre ilçelerin prosedürel şehri, ada ve parsel çıkarımı, ada ekstrüzyonuyla kaldırım, ada kenarı boyunca donatı, yol işaretleri, yangın merdiveni (Ek A.3). Notlar §2 nokta 3, §4.1 (iki satır), §6.7, §7.3 (bir satır genişledi, üç satır eklendi), PB6; açık soru BK8 (uzak katmanda gölgelendirici cephe). Uygulama yok |
| 2026-12-13 | v0.6 | Yol planı açıldı (PRI, kullanıcı kararı): kaldırım ve bordür PB6'dan, yol yüzeyi türleri ve işaretleri §4.1'in açık satırından PRI planına geçti; köprü gövdesi Blender, menfez ve istinat duvarı PB1 masif duvarla ortak doğrusal modül (PRI-K7). Uygulama yok |
| 2026-12-13 | v0.7 | §7.3'ün yerleşim eksikleri [PSL planına](PSL_PROCEDURAL_SETTLEMENT_LAYOUT_PLAN.md) geçti; kaldırım PRI.7. Uygulama yok |
| 2026-12-27 | v0.8 | Plan bugünkü kod, kararlar ve ölçümlerle karşılaştırıldı; öneriler kullanıcı onaylı. Çıkanlar: Desen doku üreticisi (§6.5), LOD1 / LOD2 ve pişmiş uzak cephe (§6.7), tek materyal yuvası hedefi. Girenler: takas hattı (PB0a) ve görsel deneme (PB0b) üreticiden önce, 3–4 katlı apartman PB2'de, basamak PB1'de, merdiven kolu ve parsel çiti birer aktör, yerleşim başına prototip sınırı. Düzeltilenler: §2'nin beş sorusu yanıtlandı, ayna çelişkisi, ölçeklenen duvarda doku gerilmesi, tonun bütün slotları boyaması, §7.1 bugünkü kodla yeniden yazıldı, §7.3'te sahipler belirlendi. Safranbolu evleri referans (§5.5). Yeni açık sorular BK9–BK11. Uygulama yok |
| 2026-12-27 | v0.9 | İlk stil kiti (kullanıcı): Anadolu dağ kasabası, karışık dönem, gerçekçi ama sade cephe; §5.6 taslağı, referans görsel listesi, BK12. BK4 ve BK6 önerileri buna göre. Referans görselleri kullanıcı hazırlıyor. Uygulama yok |
| 2026-12-27 | v0.10 | PB0a uygulandı (`aed1b28c`): bina rolü modelini brief'ten ya da profilin `assetIds` alanından alıyor, `generated` aynı çözücüden geçiyor. Temel, çakışma denetimi, çit ve donatı engeli ile parsel ihtiyacı modelin ayak izini kullanıyor. Modelsiz dünyaların çıktısı değişmedi (üç dünya öncesi / sonrası aynı, sabit özetli test). Küpten iki fark: model komşu temelin üstüne hiç binmez, sığmazsa parsel atlanır; parsel ihtiyacına arka boşluk da girer. BK9 kapandı. Sırada PB0b |
| 2026-12-27 | v0.11 | Kullanıcının birinci aşama referans seti (37 görsel) incelendi: §5.6'ya set, üreticiden ve World Builder'dan istedikleri ve PB0b için iki bina önerisi yazıldı. Ölçü alınacak örnek artık bu set; Derekavak köy evi çıktı. Yeni açık sorular BK13 (giriş yeri), BK14 (iki kotlu bina) |
| 2026-12-27 | v0.12 | §5.6'daki taslak tablo yerine PB0b'nin iki binası için stil özeti yazıldı: ölçü, cephe, malzeme, renk ve yapım kuralları, her satır görselden / ölçüldü / varsayım işaretli. Onay bekliyor |
| 2026-12-27 | v0.13 | Stil özeti onaylandı; PB0b'nin iki modeli üç yuvayla ve bütçe içinde yapıldı, `ForgeEditor`'da `PB0b` level'ına yerleşti (§5.6 sonuç tablosu). Görsel kabul bekliyor; PB1 başlamadı |
| 2026-12-27 | v0.14 | Kullanıcı iki binayı kabul etti: PB0b kapandı, ikisi PB2'nin çıtası. PB1 başladı |
| 2026-12-27 | v0.15 | PB1 uygulandı (`eb013b11`), görsel kabul bekliyor. BK10 kapandı: ölçeklenen model yerine geometri duvarın gerçek ölçüsüyle üretilir, doku koordinatı metredir. BK11'in merdiven yarısı kapandı (kullanıcı kararı): ölçü tutan yeni bileşen `forge.structure`, geometri yüklenirken üretilir. Çitler, duvarların birleştiği köşelerde artık duvarda bitiyor; binaların, parsellerin ve donatının yeri değişmedi (test) |
| 2026-12-27 | v0.16 | PB2 uygulandı (`a9c1a805`, `67056cda`), görsel kabul bekliyor. Kullanıcı kararları: PB2'nin kapsamı genişledi, stil ayrı pakette, girişler modelin import ayarında; BK2 ve BK13 kapandı, BK4'ün yarısı kapandı. Yeni: `forge.buildingRecipe`, `forge.buildingStyle`, materyalde `placementColor`, bölge profilinde `base` ve `colors`, `anatolian-town` paketi. Tarif materyal yerine stili anar (§5.1) |
| 2026-12-27 | v0.17 | Kullanıcı PB1 ve PB2'yi görsel olarak kabul etti; ikisi de kapandı. Sırada PB3 |
| 2026-12-28 | v0.18 | PB3b eklendi (kullanıcı): Saltline'dan esinlenen katmanlı yıpranma, önce tek duvarda denenir, beğenilmezse bırakılır. Kaynak Ek A.4'te. Uygulama yok; sırada PB3 |
| 2026-12-28 | v0.19 | PB3b genişledi (kullanıcı): kenar aşınması, pah ve oyuk / temas kiri. Üretici kenar uzaklığını yazar, pah görünümü ve aşınma aynı niteliği okur; gerçek pah yalnız birkaç parçada, çünkü bütün kenarlarda üçgen bütçesi aşılıyor (§6.6). İlk deneme tek duvar yerine köşesi, penceresi ve dikmesi olan küçük bir cephe parçası. Uygulama yok; sırada PB3 |
| 2026-12-28 | v0.20 | PB3 ölçüldü: `measure:buildings`, aynı tohumla kasaba ve şehir, paketli / küp / binasız / duvarsız. LOD0 + HLOD yeter; otomatik LOD üçgeni %62–83 azaltıp GPU'yu düşürmedi, gönderimi artırdı. G6 binasız sahnede de aşılıyor. §8 bütçeleri ölçülen değerlerle yazıldı, stil başına doku 13 → 20 MiB. HLOD silueti tutuyor, atlas bantlarının rengi kayboluyor. Kutu açık, üç karar kullanıcıda |
| 2026-12-28 | v0.21 | PB3 kapandı (kullanıcı): G6 aşımı ana planın işi, prototip sınırı 20 kalır. HLOD her yüzeyin rengini bina stilindeki atlas bandından okuyor (`a9c81d30`): şehirde renk farkı ΔE 5,1 → 0,3, kasabada 4,0 → 2,9. Sırada PB3b |
| 2026-12-28 | v0.22 | PB3b adım 1 uygulandı (`65f2e60c`): kenar ve akıntı köşe verisi, katmanlı yıpranma ve pah gölgelendiricisi, dört hâlli deneme cephesi. Pah 0,07 ms, yıpranma 0,8–1,0 ms (cephe ekranı kaplarken). Kabul gelmezse geri alınır. Codex: kenar verisi, dokular ve sahne |
| 2026-12-29 | v0.23 | PB3b: pah kabul edildi; adım 2 ve 3 uygulandı (`fdc6e814`), yıpranma görsel kabul bekliyor. Yıpranma bina başına ayar (`forge.staticMesh` `wear`, varsayılan temiz), World Builder'da bölge profilinin payıyla. Codex: üreticide kenar verisi ve gerçek pah |
| 2026-12-29 | v0.24 | PB3b kapandı: kullanıcı yıpranmayı da kabul etti. Sırada PB4 |
| 2026-12-29 | v0.25 | PB4 başladı. BK11 kapandı (kullanıcı): parsel çiti `forge.structure`'a yeni tür, direk ayaklarının listesi; kapı kanatları açık durur, HLOD'a yalnız masif kısım girer. İlk set ve BK3'e kalanlar §4.1 ile §10'da. Görsel deneme uygulandı (`30f846be`), kabul bekliyor. Codex: lamba, bank ve döndürme |
| 2026-12-29 | v0.26 | PB4 denemesine yıpranma eklendi (kullanıcı isteği, `9ac25a43`), görsel kabul bekliyor: sokak parçalarının kendi yıpranma sınırı, eğimde zeminden ölçülen kir. Binalar değişmedi |
| 2026-12-29 | v0.27 | Kullanıcı görsel denemeyi ve yıpranmayı kabul etti. PB4'ün üreticileri, paketin çit ve donatı ön ayarları ve World Builder bağlantısı yazıldı (`217ec2ec`). Aynı dünya 1.674 → 510 aktör; çitin payı gönderimde ~1 ms, GPU'da ~0,4 ms (§8). Küçük yıpranan modellerin çizilmemesi düzeltildi. Yeni türler görsel kabul bekliyor |
| 2026-12-29 | v0.28 | PB4 kapandı: kullanıcı yeni çit, kapı, küpeşte ve donatı türlerini kabul etti. BK12 kapandı (kullanıcı): merkezde geleneksel ev, çevrede apartman; uygulanmadı. PB5 kullanıcının komutunu bekliyor |
| 2026-12-29 | v0.29 | BK12 uygulandı (`cd562458`), görsel kabul bekliyor: bölge profilinde `housing`, pakette geleneksel ev rolü (§7.2 madde 10). Nüfus aynı kaldığı için kasabanın bina sayısı azalır |
| 2026-12-29 | v0.30 | BK12 kapandı (kullanıcı kabulü). Kasabanın varsayılan nüfusu 180 yerine 300 (kullanıcı). Parsel yetmeyince merkezdeki türün hepsini alması düzeltildi: yer aynı payla bölünür. Sırada PB5, kullanıcının komutuyla |
| 2026-12-29 | v0.31 | PB5 başladı (kullanıcı). Adım 1 (`0cd8e6ea`): L / T / U plan ve düz iskelet çatı, dükkân, sundurma, onay sayfasında bina ve donatı; deneme level'ı görsel kabul bekliyor, paket değişmedi. Kullanıcının iki düzeltmesi (`22286a53`): kiremit uçları doku sıralarında ve yarım yuvarlak, tente rüzgârda oynayan kumaş; az katlı bina bütçesi 9.000 üçgen. Kullanıcı kabul etti; adım 2 (`7cea9636`): paket 12 tarif ve 28 prototip, onay sayfası projede, hazır modelsiz kasaba. PB5 kapandı (kullanıcı) |
| 2026-12-29 | v0.32 | PB6a–g planlandı (§6.10, §10). Atlas ve katmanlarla sanal oda, pencere ışığı, World Builder bağlantısı ve uzaklık ölçümü. İlk deneme tek apartman penceresinde. Uygulama yok, PB5'in kabul durumu değişmedi |
| 2026-12-29 | v0.33 | PB6 için isteğe bağlı ilk sürüm, örnek atlas, tarif önizlemesi ve World Builder deneme projesi eklendi (§6.10). İki yerleşimin gündüz ve gece karşılaştırması §8'de. PB5'in kabul durumu ve varsayılan bina modelleri değişmedi |
| 2026-12-30 | v0.34 | (`78572db4`) Fotoğraf gerçekliğindeki odalar ve pileli perdeler motora taşındı, oda sayısı 4'ten 18'e çıktı: okulda sınıf, belediyede ofis ve toplantı odası, ayrıca dükkân türleri, atölye, ahır, merdiven boşluğu (§6.10). Kat planı bütün katlarda aynı (kullanıcı kararı). Deneme level'ı `Games/ForgeEditor` `content/levels/PB6`. Kısa maliyet ölçümü §8'de. Kullanıcı kararı: odalar pakette varsayılan açık (28 bina modeli yeniden üretildi), yerleşim başına doku sınırı 48 MiB. PB6a–f kapandı, PB6g'nin kasaba ve şehir ölçümü açık |
| 2026-12-30 | v0.35 | PB6g ölçüldü (§8): güncel paketle yeniden kurulan kasaba ve şehirde odalar en çok ~0,1 ms GPU tutuyor, gönderim ve çizim değişmiyor, doku +15,75 MiB. Mesafe geçişlerinde sıçrama ve titreme yok. Bulgu: gece pencere ışığı 100 m'de bitiyor, ilk sürümdeki 100–140 m sönmesi `78572db4` ile kaybolmuş (§6.10). Eşiklerin görsel kabulü açık |
| 2026-12-30 | v0.36 | Gece pencere ışığı 100 m'den sonra da sürüyor (kullanıcı isteği): atlas okumadan, oda başına renk ve lamba yeriyle, 300–380 m arasında söner (§6.10, §8). Görsel kabul bekliyor |
| 2027-01-01 | v0.37 | Müstakil evlerde yan ve arka pencereler her katta tam sıra (kullanıcı isteği): aks başına atılan zar katları birbirinden ayırıyordu. Geleneksel evlerin ve `TownShop`'un üst yan cephesi de aynı; geleneksel evin zemin katı bilerek seyrek kaldı. Az katlı bina bütçesi 9.000 → 9.500 (kullanıcı), en büyüğü `TimberHouse_15` 9.328 üçgen |
