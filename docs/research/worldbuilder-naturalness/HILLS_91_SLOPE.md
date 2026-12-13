# Hills 91 · Çıplak yamaç deneyi

13 Aralık 2026 · Aşama 2 · **Hills 91 adayı kullanıcıdan görsel onay aldı.**

[Karşılaştırma paneli](../../../.forge-cache/tge/slope-j9NLSu/index.html) · [Çıplak yürüyüş](../../../.forge-cache/tge/slope-j9NLSu/Hills-bare-walk.mp4) · [Tam örtülü yürüyüş](../../../.forge-cache/tge/slope-j9NLSu/Hills-walk.mp4) · [Başlangıç](BASELINE.md)

Paneli yerel dosya olarak açın. **Yamaç → Genel görünüm → Kaya yanı → Başlangıç** sırasıyla önce tek renk, sonra boyalı çıplak zemine bakın. Sağ üst menüde üç önceki tek renk denemesi de var. Yürüyüşte 3–10. saniyeler arasında sırtın arkasının açılışını, 15–21. saniyelerde yarıntının karşı kıyısını, son 10 saniyede açıklığın gerisindeki alçak eşiği izleyin.

## Görsel değerlendirme

- **Yamaç** görünümünde eskiden ön planı kaplayan kesintisiz yüzeyin yerinde bir omuz ve onun altında yan çanak var. Karşı yamacın ana oluğa bağlandığı birkaç ayrı eğim okunuyor. Tek renk görünümde de belirgin. İlk fotoğraftaki gibi yakındaki sırt ileriyi kısmen kapatıyor. Sırtın üstü fotoğrafa göre hâlâ çok yuvarlak ve pürüzsüz.
- **Genel görünümde** ana oluğun iki tarafı artık aynı kesitte ilerlemiyor. Kolların birleştiği yerler seçiliyor. Çıkışlarda üretilen birikim eteklerini aynı kadrajda ayırt etmek zor. Özellikle sol tarafta benzer boyda şişkinlikler var. Bazı dik yüzlerde ince gölge çizgileri görünüyor.
- **Yaya hizasında** yakın görüş yer yer kapanıyor, orta bölümden sonra daha uzun bakışlar açılıyor. Son duraktaki alçak sağ omuz silüeti değiştiriyor. İkinci fotoğraftaki orman açıklığının derinliği ve kırık yüzey çeşitliliği henüz yok. İlk kontrol açısında fark küçük. İkinci kontrolde tam örtü kamerayı başlangıçta da adayda da kapatıyor.
- Boyada koyu oval izler sürüyor. Ara durakta solda kopuk görünen taşın model köşeleri zeminin hem altında hem üstünde. Bu denemede kaya yerleştirici, bitki, materyal, ışık ve su değişmedi. Mevcut yerleştirici farklı eğimlerde farklı adaylar seçti. Tam örtü tek başına geometri karşılaştırması için uygun değil.

## Yöntem ve elenen denemeler

[Yamaç kodu](../../../src/engine/worldbuilder/naturalSlope.ts) dünya koordinatında mevcut sekiler, yarıntılar ve termal aşınma sonrasında, kaya rezervasyonu ve yol seçiminden önce çalışır. Koruma uzaklığı dışında eğim ve enine eğrilikten sırt adayları seçilir. Asimetrik omuzla yan çanak birlikte şekillenir. Yerel yön ve genişlik değişimleri bu şekillerle sınırlıdır. Yan kollar erozyon sonrası üçgen kenarlarında aşağı yöndeki akıştan, ağızlar ise mevcut yarıntıların son kesitlerinden türetilir. Birikim yaklaşık bir biçimdir. Taşınan sediment miktarı simüle edilmedi.

Yedi üretim varyantından dördü tek renk WebGPU çekiminde incelendi. İlkinde yan kol tabanları yer yer geri yükseldi. İkincide ana yatakta 17,7 cm ters basamak ve yakında fazla keskin bir şev çıktı. Üçüncüde akış düzeldi ama yakın görüş çok açık kaldı. Sonraki denemelerde daha güçlü omuzların yürüyüşe yakın kaya yerleşimleri ve sekiz yönlü akışın üçgen çaprazlarında ters basamak üretmesi nedeniyle bu seçenekler elendi. Son aday gerçek üçgen kenarlarını izliyor. Kamera veya rotaya özel şekil eklenmedi.

## Sonuçlar

[Üretim](../../../.forge-cache/tge/slope-j9NLSu/generation.json) · [Kameralar](../../../.forge-cache/tge/slope-j9NLSu/cameras.json) · [Tile ve drenaj](../../../.forge-cache/tge/slope-j9NLSu/checks.json) · [Model teması](../../../.forge-cache/tge/slope-j9NLSu/contact.json)

- 1.024 × 1.024 m, 2 m, 64 tile. Sekiz kanalın yedisi iki üretimde de tanımlı. 112 ortak kenardaki 7.280 yükseklik ve boya karşılaştırmasında fark yok. İki ayrı aday üretiminde tile, global harita, analiz, oluşum, yerleşim ve bitki özetleri aynı. Deney kapalıyken başlangıç özetleri geri geliyor.
- 341 omuz adayı uygulandı, 43 yan kol ve 16 ağız planlandı. 20 ana yatakta 1.624, yan kollarda 1.240 adım incelendi. 2 m veya daha kısa adımlarda 15 cm üzeri geri yükselme yok. Ana yataklarda en yüksek geri yükselme her iki dünyada da 8,6 cm, yeni kollarda 0. Bu kontrol seçilen hatları kapsar. Tüm havzalarda su birikmeyeceğini kanıtlamaz.
- 262.144 örneğin %46,95'inde mutlak fark en az 25 cm. Medyan fark 20,2 cm, en büyük fark 3,47 m. Eğim p95 22,17° → 26,36°. Orman boyasının en az yarıyı kapladığı örnek oranı %33,29 → %33,22.
- 301 yürüyüş noktasında aynı bakış doğrultusunda 1,65 m yüksekliğindeki hedefi zemin 15 m'de 0 → 9, 30 m'de 33 → 35, 60 m'de 69 → 40 kez örttü. İki aday klibinde Rapier kapsül taraması 0 kayıp zemin, 0 engel, 7,8 cm en büyük yüzey farkı ve 24,2 cm en büyük ardışık adım verdi. Başlangıçta son iki değer 6,6 ve 19,7 cm idi.
- Yapısal modül 103 → 121, toplam mesh 145 → 178, çarpışması açık statik mesh 107 → 128, bitki kuralı 74 → 74. Kayıtlı mesh'lerin LOD0 köşeleri zeminle karşılaştırıldı. Tamamen yukarıda veya aşağıda kalan model görülmedi. Çalışma anındaki aktif fizik nesnesi sayısı ölçülmedi.

| 1080p High · WebGPU | Ortalama ms | p95 ms | p99 ms | GPU ort. ms | CPU gönderim ms | Draw medyanı |
|---|---:|---:|---:|---:|---:|---:|
| Çıplak uçuş | 6,46 → 6,29 | 7,3 → 7,3 | 9,0 → 8,8 | 5,65 → 5,31 | 4,79 → 4,44 | 28 → 28 |
| Tam uçuş | 8,46 → 9,61 | 10,8 → 15,3 | 13,4 → 31,2 | 8,76 → 8,54 | 6,45 → 8,14 | 121 → 145 |
| Tam yürüyüş | 15,38 → 16,92 | 33,3 → 33,7 | 40,8 → 43,1 | 9,52 → 11,43 | 14,95 → 15,31 | 290 → 305 |

Aynı geçici kopyada kayıt dahil v5 tekrar üretimi 4,36 sn, iki aday 5,08 ve 4,71 sn. Aday ortalaması yaklaşık 0,54 sn daha uzun. Çekimler aynı paketlerle farklı oturumlarda yapıldı. Yürüyüş 14 ms ortalama ve 16,6 ms p95 hedeflerini aşıyor. Uçuşlar sınır içinde, ancak tam uçuşta özellikle p99 kötüleşti. Örtülü ölçüm farkının ne kadarı görünürlükten, yerleşim sayısından veya oturum koşullarından geliyor ayrıştırılmadı.

## Yeniden çalıştırma

Yerel başlangıç klasörüne yazmayın. Yeni üretim komutunun yazdığı farklı `slope-` klasörünü sonraki komutlarda kullanın. Gerekirse boş bir smoke portu seçin. Önceki üç denemeyi menüye eklemek için rapor komutuna sırayla `slope-5nCnFM`, `slope-LJrrce` ve `slope-WRXy8B` klasörlerinin yollarını ekleyin.

```powershell
node tests/smoke/tge/naturalSlopeRun.mjs .forge-cache/tge/natural-UdsqgC
$run = Read-Host 'Yeni slope- klasörünün tam yolu'
node tests/smoke/tge/naturalSlopeCheck.mjs $run
$env:FORGE_SMOKE_PORT = '5542'
node tests/smoke/tge/naturalCapture.mjs $run --only=Hills-clay,Hills-bare,Hills-covered
node tests/smoke/tge/naturalWalk.mjs $run Hills --bare
node tests/smoke/tge/naturalWalk.mjs $run Hills
node tests/smoke/tge/naturalSlopeReport.mjs $run
```

Bu aşamanın eski deney brief'i normal yolla yeniden üretildiğinde standart v5 verir. World Builder'da sonradan eklenen [Natural Hills 91](HILLS_91_COVER.md) ön ayarı bu yamacı Aşama 3 örtüsüyle birlikte üretir. Deneysel arazi ve medya yerel önbellektedir. Başka tohumlar, su ve yerleşim içeren deneysel sahneler, editör önizlemesi ve oyuncu denetleyicisiyle Play bu karşılaştırmaya dahil edilmedi.

**Aşama 3** onaylanan yüksekliği koruyarak kaya, boya ve bitkiyi aynı yamaca bağlar. Birikim etekleri, yuvarlak sırtlar ve yürüyüş maliyetiyle ilgili gözlemler geçerliliğini koruyor.
