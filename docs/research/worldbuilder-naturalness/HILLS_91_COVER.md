# Hills 91 · Kaya, boya ve orman sınırı

13 Aralık 2026 · Aşama 3 · **Kullanıcı bu sürümü şimdilik kabul etti.** [Onaylanan yamaç](HILLS_91_SLOPE.md) ve [başlangıç](BASELINE.md) kayıtları korunuyor.

[Karşılaştırma paneli](../../../.forge-cache/tge/cover-JCJpMa/index.html) · [150 m yürüyüş](../../../.forge-cache/tge/cover-JCJpMa/Hills-walk.mp4) · [Üretim](../../../.forge-cache/tge/cover-JCJpMa/generation.json) · [Bitki sayımı](../../../.forge-cache/tge/cover-JCJpMa/plants.json) · [Dengelenmiş kopya](../../../.forge-cache/tge/budget-NVGhjQ/generation.json)

## Görsel karşılaştırma

Paneli yerel dosya olarak açın. Önce **Yapısal kaya** ve **Yalnız boya** arasında geçiş yapın. Sonra **Karışım → Aday** ve **Karışım → Dengelenmiş** seçeneklerinde aynı yamaç, başlangıç, 75 metre ve kontrol 3 açılarını karşılaştırın. Kamera konumları, hedefleri, 44° görüş alanı, aydınlatma, açık yaz havası ve saat 16.00 sabit. Tek renk yüzey için Aşama 2 kaydı geçerli. Bütün yükseklikler aynı.

- **Yamaç** açısında karşı çanaktaki bağımsız koyu leke kayboldu. Kaya arkasındaki toprak ve genç ağacın gölgesi zeminin sürekliliğini güçlendiriyor. Öndeki iri plakaların düz kenarları ve birbirine benzeyen katmanları hâlâ seçiliyor.
- **Başlangıç ve 75 metre** açılarında ot kümeleri taşın altından çanağa doğru uzanıyor. Yarıntı tabanındaki çalılar, daha yukarıdaki genç ağaçlarla birleşiyor. Yakın otların bir kısmı benzer boyda ve araları ilk fotoğraftakinden fazla açık. Ara durakta sol kenardaki küçük yuvarlak taş hâlâ kopuk görünüyor.
- **Kontrol 3** açısında sol taraftaki koyu ovalin yerini düzensiz bitki kümeleri aldı. Ön omuz sakin kaldı. **Kontrol 1 ve yürüyüş sonu** ikinci fotoğraftaki katmanlı orman sınırından daha seyrek. Kontrol 2'de sabit kamera yaprakların içinde kaldığı için tam örtü görüntüsü araziyi göstermiyor.
- İlk denemede açık kaya boyası omuzları fazla kapladı. İkinci denemede bağımsız lekeler azaldı ama ana taşların arkasında geniş ve keskin koyu alanlar kaldı. Üçüncüde üst kenardaki kaya ağırlığını ve uçlardaki boyayı azalttım. Üç denemenin aynı açılardaki görüntüleri panelde. İkinci ve üçüncü deneme arasında karışım da değişti. Tek değişkenli karşılaştırma için son adayın kendi karışım kontrolünü kullanın.

## Yöntem

[Doğal yamaç işlemi](../../../src/engine/worldbuilder/naturalCover.ts) aynı sırtın 12 m boyunca eğimini ve 24 m kesitindeki yerel yükselti farkını okur. Çıplak kaya, ince topraklı omuz, yan kol ve birikim eteği, korunaklı çukur ağırlıkları biyom için yaklaşık uygunluk verir. Çıkıntılar grup halinde çevrilir. Zemin üçgenlerinde taban, orta ve ön temas koşullarını sağlayan dönüş ve gömülme uygulanır. Uzun platform zincirlerinin ek yerleri korunur. Adayda 35 modülün yönü ve gömülme derinliği değişti.

Kaya boyası son ayak izinin açık yüzünde güçlenip üst kenarında ve uçlarda incelir. Bağımsız boya elipsleri bastırılır, mevcut saçılım kısıtları korunur. Çevredeki orman oranı, çanak ve birikim alanları ot, çalı ve genç ağaçlar için farklı geçişler oluşturur. Bitki yerleştirici kaya ayak izlerini dışarıda tutar. Kamera veya rotaya özel yerleşim yok. PG8, PG11, içerik paketleri, materyal ve shader dosyaları sabit.

## Sayım

Aşama 1'de baskın orman zemini %33,29 ve yapısal modül sayısı 103'tü. Aşağıdaki dört sahnede 121 modül, 178 statik mesh ve 74 bitki kuralı var.

| Üretim | Orman zemini | Ağaç örtüsü | Yetişkin | Genç | Çalı | Otsu | Sınırda genç / çalı |
|---|---:|---:|---:|---:|---:|---:|---:|
| Aşama 2 | %33,22 | %28,93 | 3.865 | 1.937 | 4.141 | 2.463.978 | 139 / 1.256 |
| Yalnız karışım | %33,22 | %27,61 | 3.644 | 1.992 | 5.228 | 2.617.713 | 194 / 2.535 |
| Yamaca bağlı | %33,90 | %28,58 | 3.703 | 2.341 | 8.790 | 2.679.271 | 494 / 6.169 |
| Dengelenmiş | %33,90 | %27,48 | 3.460 | 2.174 | 5.272 | 2.679.271 | 461 / 3.721 |

[Sayım](../../../tests/smoke/tge/naturalCoverStats.mjs) kaydedilen katmanlar ve gerçek hücre üreticisiyle tam yoğunlukta çalışır. Bu sayılar tek karede çizilen bitki sayısı değildir. Orman zemini ağırlığı en az %50 olan örneklerin oranıdır. Sınır, %8 ile %50 arasındaki ağırlıktır. [Ağaç örtüsü](../../../tests/smoke/tge/naturalCanopy.mjs) LOD0 model üçgenlerinin ölçek ve dönüş uygulanmış üstten izdüşümüdür. 25 cm ızgarada örtüşme bir kez sayılır. Yaprak saydamlığı, rüzgâr, kamera perspektifi ve uzakta LOD değişimi hesaba katılmadı.

Dengelenmiş kopyada ağaç ve çalı yoğunlukları grup halinde azaltıldı. Karışıma göre toplam ağaç farkı −2, çalı +44, otsu +61.558 (%2,35). Sınırda 267 fazla genç ağaç ve 1.186 fazla çalı kaldı. Dengelenmiş kopyada orta plandaki kayanın yüzü daha açık, 75 metrede bir genç ağaç çanağın yönünü belirginleştiriyor. Bu açıları daha başarılı buldum. Tam adayın ilave yoğunluğu da görüntüyü etkiliyor. Yoğunluk değişince yerleştiricinin aday konumları da değiştiğinden bu kopya, aynı ağaçlardan bir alt küme değildir.

## Geometri ve performans

[Ortak kenarlar ve drenaj](../../../.forge-cache/tge/cover-JCJpMa/checks.json) · [Model teması](../../../.forge-cache/tge/cover-JCJpMa/contact.json) · [Yürüme kontrolü](../../../.forge-cache/tge/cover-JCJpMa/Hills-walk.json)

- 2 m aralık, 64 tile, sekiz boya kanalı içinde yedi tanımlı katman. Onaylı arazi ile kot farkı sıfır. 7.280 ortak kenar örneğinde yükseklik ve boya aynı. Eğim p95 26,36°. 20 ana yatak ve 43 yan kolda 15 cm üzeri ters adım yok. En büyük ters yükselme ana yatakta 8,6 cm, yan kolda 0.
- Bütün statik modellerin LOD0 köşeleri zeminin iki yanında. 128 statik mesh'te çarpışma açık. Bu kontrol modelin her noktasının uygun biçimde oturduğunu garanti etmez.
- 38,27 saniyelik 1080p yürüyüşte 301 Rapier örneğinin tamamında zemin bulundu, engel yok. En yüksek zemin farkı 7,8 cm ve ardışık adım 24,2 cm. Videoda 6–13. saniyelerde karşı yamaçtaki küçük taşın silüetine, 22–31. saniyelerde alçak otlardan çalılara ve ormana geçişe bakın.
- Geçici kopyada kaydetme dahil karışım 5,02 sn, aday 6,63 sn, tekrarı 6,34 sn sürdü. Adayın iki üretiminde tile, global harita, analiz, kaya, yerleşim ve bitki özetleri aynı. Eş zamanlı diğer deneme nedeniyle bu süreler yaklaşık değerlerdir.

| 1080p High · WebGPU | Kare ort. ms | p95 ms | p99 ms | GPU ort. ms | Draw medyanı |
|---|---:|---:|---:|---:|---:|
| Aşama 2 · Çıplak uçuş | 6,29 | 7,3 | 8,8 | 5,31 | 28 |
| Aday · Çıplak uçuş | 6,46 | 7,3 | 8,5 | 5,45 | 28 |
| Aşama 2 · Tam uçuş | 9,61 | 15,3 | 31,2 | 8,54 | 145 |
| Karışım · Tam uçuş | 8,91 | 13,2 | 16,2 | 9,33 | 145 |
| Aday · Tam uçuş | 8,82 | 12,8 | 16,4 | 10,13 | 147 |
| Dengelenmiş · Tam uçuş | 8,59 | 11,6 | 15,4 | 9,53 | 145 |
| Aşama 2 · Yürüyüş | 16,92 | 33,7 | 43,1 | 11,43 | 305 |
| Karışım · Yürüyüş | 15,70 | 32,6 | 40,2 | 9,64 | 307 |
| Aday · Yürüyüş | 16,80 | 34,1 | 48,1 | 10,44 | 351 |
| Dengelenmiş · Yürüyüş | 16,32 | 34,2 | 48,0 | 10,07 | 345 |

Yürüyüşte ortalama 14 ms ve p95 16,6 ms hedefleri aşıldı. Video ayrı kaydedildi. Aşama 2 ve dengelenmiş kopya ayrı oturumlarda ölçüldü. Yalnız karışım ve tam aday aynı tarayıcı oturumunda ölçüldü. Tek geçişten performans kazancı çıkarılmamalı.

World Builder üretimi, yeryüzü şekilleri ve dünya araçları için üç dosyadaki 37 test geçti. Yerel HTML panelinde 108 görüntü çifti, iki referans fotoğrafı, eş zamanlı oynatma ve dar ekran görünümü Chrome ile denetlendi. Tam gate çalıştırılmadı.

## Tekrar üretme

Aşağıdaki araçlar yeni geçici klasörler oluşturur. Önceden kaydedilmiş bir klasöre tekrar çekim yapmayın. Eski denemelerin görüntüleri istenirse son komuta `cover-TBFMom` ve `cover-NLRngM` dizinlerinin yollarını da ekleyin.

```powershell
node tests/smoke/tge/naturalCoverRun.mjs .forge-cache/tge/slope-j9NLSu
$run = Read-Host 'Yeni cover- klasörünün tam yolu'
node tests/smoke/tge/naturalSlopeCheck.mjs $run
node tests/smoke/tge/naturalContact.mjs $run
node tests/smoke/tge/naturalCoverStats.mjs $run
node tests/smoke/tge/naturalCoverStats.mjs $run --match
$budget = Read-Host 'Yeni budget- klasörünün tam yolu'
$env:FORGE_SMOKE_PORT = '5543'
node tests/smoke/tge/naturalCapture.mjs $run --only=Hills-bare,Hills-covered,Mix-covered,Hills-rock,Mix-rock
node tests/smoke/tge/naturalWalk.mjs $run Hills
node tests/smoke/tge/naturalCapture.mjs $budget --only=Hills-covered
node tests/smoke/tge/naturalCoverReport.mjs $run $budget
```

Deney yalnız bu Hills 91 örneğinde çalıştırıldı. Boya son arazi ve oturtulmuş modeller üzerinden hesaplanır. Burada yol, yapı tabanı ve su yok. Bu kesişimler, başka tohumlar, editör ve oyuncu denetleyicisiyle Play doğrulanmadı.

**Geçici kabulün kapsamı** · [Aşama 4](HILLS_91_SURFACE.md) için `cover-JCJpMa` içindeki Hills, Hills-rock ve Hills-bare kopyalandı. Dengelenmiş sürüm ayrı kalıyor. Bu kabul standart üretime geçiş anlamına gelmiyor. Örtü ve yürüyüş maliyeti daha sonra yeniden ele alınabilir.

## Editörde Natural Hills 91

Boş bir level açın. **Add Actor → Terrain → World Builder → Natural Hills 91** ile 1 km, Hills, Medium dağ, Meadow, High orman, Rugged / Granite ve 91 tohumunu yükleyin. Ön ayar yerleşim, göl ve nehir sayısını sıfırlar. **Create** açık level'ın arazisini, nesnelerini ve boyanmış bitkilerini değiştirir.

Önizleme aynı yamaçları kullanır. Son boya, kayalar ve bitki yerleşimi üretim sırasında hesaplanır. Tam Aşama 3 adayı ve [Aşama 4 E yüzeyleri](HILLS_91_SURFACE.md) kullanılır. Dengelenmiş kontrol ayrı deney olarak kaldı. **Use Standard** aynı form değerleriyle standart üretime döner. **Use Natural Hills** uyumlu seçimlerde şekillendirme ve örtüyü yeniden açar. Tohumu değiştirmek modu kapatmaz. Boyut, arazi, örtü, jeoloji, yol, su veya yerleşim ayarları uyumsuz hale gelirse standart moda dönülür.

Seçim worldbrief içinde `naturalHills: 1` olarak saklanır. Mevcut dünyalarda bu alan yoksa standart üretim korunur. Editör açık level'ın ışık ve ortamını koruduğundan renkler ve ilk kamera araştırma görüntülerinden farklı olabilir.
