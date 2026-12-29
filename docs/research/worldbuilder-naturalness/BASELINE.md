# Doğal arazi ve sahil · Başlangıç kaydı

> **29 Aralık 2026.** World Builder'ın Coast arazisi kaldırıldı (kullanıcı kararı). Bu kayıt tarihseldir: Coast sahneleri ve onları kuran betikler (`tests/smoke/tge/naturalCoast*`, `naturalBeach*`, `naturalIslandCape.mjs`, `coast.mjs`) yalnız `696d04f9` commit'inde çalışır. Island ve tepe sahneleri geçerlidir.

12 Aralık 2026 · [Araştırma](README.md) · [Uygulama sırası](../../planned/FORGE_WEBGPU_REBUILD_PLAN.md#tge-sonrası-doğal-arazi-ve-sahil) · `640d8830` ve çalışma dizinindeki değişiklikler

**[21 açıyı dört görünümde incele](../../../.forge-cache/tge/natural-UdsqgC/index.html)** · [Hills yürüyüşü](../../../.forge-cache/tge/natural-UdsqgC/Hills-walk.mp4) · [Coast yürüyüşü](../../../.forge-cache/tge/natural-UdsqgC/Coast-walk.mp4)

Panoyu Chrome’da yerel dosya olarak aç. **Hedefle karşılaştır** düğmesi seçili açının yanına masaüstündeki örnek fotoğrafı getirir. Ok tuşlarıyla aynı sahnede ilerle. Fotoğraflar farklı ışık ve kadrajlarda çekildi. Biçimi, ölçeği ve geçişleri kıyasla. Kareye tıklayarak orijinal PNG’yi açabilirsin.

## Önce hangi görüntülere bakmalı?

1. **Hills 91 → Yamaç ve Genel görünüm.** Tek renkte ön yamaç geniş, yumuşak ve kesintisiz. Arkasında keskin bir oluk var. Boyada iki koyu leke beliriyor. Kayalar açıldığında bu lekelerin üzerine üç parça oturuyor. Kayanın devamını düşündürecek bir sırt ya da eteğinde toplanmış birikinti göremiyorum. İlk deneyde bu geçişi tek renk yüzeyde arayacağız.
2. **Hills 91 → Ara durak ve Yürüyüş sonu.** Yarığın kenarındaki toprak şeridini, karşı yamaçtaki otları ve ileride gölgeye giren ağaç altını izle. Açıklıktan ormana geçerken çalı ve genç ağaçların devraldığı ara kuşak zayıf kalıyor.
3. **Coast 1203 → Falez ve Kaya platformu.** Denizden bakınca falezin üst çizgisi uzun süre aynı kotta kalıyor. Kayalar açıldığında benzer genişlikte yüzeyler ve dikey ekler bir duvar izlenimi veriyor.
4. **Coast 1203 → Burun, Koy ve Açık plaj.** Koyun iki yanındaki çıkıntıları ve kumun arka yamaca bağlandığı kesiti izle. Altı sahil fotoğrafının hepsi panoda. Yürüyüş sonundaki çakıl fotoğrafı sonraki çalışma için hedef. Bugünkü rota kumda bitiyor.

## Aynı dünya, dört görünüm

İki dünya da 1.024 × 1.024 m, örnek aralığı 2 m. Meadow, Rugged, Granite v5 ve Medium yükseklik kullanıldı. Jeoloji yoğunluğu profilden geliyor. Hills ormanı High, Coast ormanı Medium. Diğer yoğunluklar Medium. Deniz batıda. Yerleşim, nehir ve göl kapalı, yol seçimi `between`.

| Sahne | İlk üretim | Aynı brief ile tekrar | Yapısal kaya | Mesh yerleşimi | Bitki kuralı | Kamera |
|---|---:|---:|---:|---:|---:|---:|
| Hills 91 | 3,53 sn | 3,17 sn | 103 | 145 | 74 | 9 |
| Coast 1203 | 3,54 sn | 3,81 sn | 195 | 295 | 74 | 12 |

İki üretimde de 64 arazi parçasının birleşik özeti, global harita, jeoloji analizi, oluşumlar, yerleşim grupları ve bitki kuralları eşleşti. Her kopyada parça dosyaları ve global harita diskten tekrar okundu. Yer tutucu sayısı sıfır. İki profilde de yerel yol modeli ve parsel rolü uyarısı var. Yerleşim içermeyen bu sahnelerde sokak ve çit kullanılmıyor.

Her açı için tek renk zemin, boyalı çıplak zemin, yalnız yapısal kayaları eklenmiş zemin ve tam örtü kaydedildi. Tek renk yüzeyde de ışık, gökyüzü ve varsa deniz korunuyor. Kaya görünümü `cliff`, `outcrop`, `ledge` ve `shelf` gruplarını içeriyor. Her sahnede üç ek kontrol açısı ana rotadan bağımsız seçildi.

## Yürüyüş ve zemin kontrolü

Kamera yatayda 4 m/sn hızla, örneklenen arazinin 1,65 m üstünde ilerliyor. Hills rotası, kaya kümelerinin yanından açık yamaç üzerinden orman sınırına yönelen 150 m’lik bir çizgi. Coast, mevcut `coastRoute` yolunu izliyor. Ara durak, kayıtlı örneklerin ortasındaki nokta. Kıyı yolu kıvrıldığı için mesafenin tam ortasından önce geliyor.

| Rota | Ara durak | Bitiş | Sorgu noktası | Zemin bulunamadı | Geçiş engeli | En büyük kot farkı | Ardışık en büyük adım |
|---|---:|---:|---:|---:|---:|---:|---:|
| [Hills](../../../.forge-cache/tge/natural-UdsqgC/Hills-walk.json) | 75 m | 150 m | 301 | 0 | 0 | 6,6 cm | 19,7 cm |
| [Coast](../../../.forge-cache/tge/natural-UdsqgC/Coast-walk.json) | 124,5 m | 280,9 m | 1.161 | 0 | 0 | 2,2 cm | 7,5 cm |

Rapier ile her noktada aşağı doğru ve bir sonraki noktaya doğru kapsül taraması yapıldı. Kapsül yarıçapı 30 cm, silindir yarı yüksekliği 60 cm, aşılabilir adım 40 cm. Kot farkı, arazi örneğiyle kapsül tabanının bulduğu yüzey arasındaki mutlak fark. Klipler kayıtlı kamera hareketini gösteriyor. Oyuncu denetleyicisiyle Play sınaması yapılmadı.

## Ölçüm

Pencereli Chrome 157.0.8103.81, NVIDIA Ampere, WebGPU zaman damgaları açık. 1920 × 1080, High, uyarlamalı kalite kapalı, DPR 1, görüş açısı 44°. Yaz, saat 16.00, açık hava, kuru zemin. Sahnedeki güneş şiddeti 8, gök ışığı 0,8, pozlama 1. Her geçiş öncesi 10 sn ısınma. Video kodlaması ölçümlerde kapalı. Değerler tek çalıştırmadaki kare dağılımını gösterir.

| Sahne ve rota | Kare aralığı sayısı | Ort. ms | p95 ms | p99 ms | GPU ort. ms | CPU gönderim ort. ms | Draw medyanı | JS bellek tepe MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Hills · çıplak uçuş | 2.324 | 6,46 | 7,30 | 9,00 | 5,65 | 4,79 | 28 | 127,82 |
| Hills · tam uçuş | 1.774 | 8,46 | 10,80 | 13,40 | 8,76 | 6,45 | 121 | 488,07 |
| Hills · tam yürüyüş | 2.442 | **15,38** | **33,30** | 40,80 | 9,52 | 14,95 | 290 | 479,45 |
| Coast · çıplak uçuş | 1.520 | 9,88 | 11,70 | 26,50 | 6,30 | 6,52 | 30 | 187,95 |
| Coast · tam uçuş | 1.320 | 11,38 | 13,20 | 14,20 | 6,58 | 7,20 | 95 | 526,76 |
| Coast · tam yürüyüş | 4.494 | **15,64** | **33,50** | 35,30 | 6,42 | 11,57 | 256 | 522,67 |

**İki yürüyüşte de 14 ms ortalama ve 16,6 ms p95 sınırları aşıldı.** Tüm uçuşlar bu iki sınırın içinde kaldı. Coast çıplak uçuşta p99 ayrıca yüksek. Uçuşlarda 15 sn boyunca +X yönünde 60 m gidildi. Coast, TGE.0 başlangıç açısını kullanıyor. Hills aynı yöntemle yeni bir genel açıdan ölçüldü.

GPU süreleri kayan ortalama örneklerinden, CPU süresi çizim komutlarının gönderiminden geliyor. Bu iki değer toplanarak kare süresi hesaplanamaz. İzlenen GPU kaynaklarının sahne boyunca ulaştığı tepe, çıplak ve tam görünümde sırasıyla Hills için 275,9 ve 502,3 MiB, Coast için 341,7 ve 565,3 MiB. Uçuş ile yürüyüş kamera yüksekliği, bakış yönü ve görünür içerik bakımından farklı. Çizim sayısı ve CPU gönderimi birlikte yükseliyor. Nedeni ayırmak için aynı yürüyüşte katmanları tek tek ölçmek gerekir.

## Yeniden üretim

[Üretim girdileri ve özetler](../../../.forge-cache/tge/natural-UdsqgC/generation.json) · [Kamera konumları, hedefler ve rotalar](../../../.forge-cache/tge/natural-UdsqgC/cameras.json) · [Çekim araçları](../../../tests/smoke/tge/)

PNG, MP4, sahne kopyaları ve JSON dosyaları yerel `.forge-cache/tge/natural-UdsqgC` klasöründe. Bu klasör temizlenirse yukarıdaki yerel bağlantılar çalışmaz. Hedef fotoğraflar masaüstündeki `Referans Görseller` klasöründen okunuyor. Yeni çekim için repo kökünde Node 24, Chrome, ffmpeg ve ffprobe ile şu sırayı kullan.

```powershell
node tests/smoke/tge/naturalPrepare.mjs
$run = Read-Host 'İlk komutun yazdığı yeni natural- klasörünün tam yolu'
node tests/smoke/tge/naturalPoses.mjs $run
$env:FORGE_SMOKE_PORT = '5536'
node tests/smoke/tge/naturalCapture.mjs $run
node tests/smoke/tge/naturalWalk.mjs $run
node tests/smoke/tge/naturalReport.mjs $run
```

Kamera seçimini yalnız başlangıç dünyasında yap. Aday için dış kameraları sabit tut. Yaya çekimlerinde mevcut X/Z ve bakış yönlerini koru, yeni zemine göre göz ve hedef yüksekliğini birlikte güncelle. Başlangıçtaki `cameras.json` SHA-256 özeti `895fba2635fe4ad6f6b85f096e64f6935ca3bff3c5f1d8e11caf4d5fb2d31c3b`. İçerik değişirse başlangıç ve adayı aynı paketlerle yeniden çek. İlk kayıtları koru.

**Görsel karar açık.** Bu kayıt mevcut üretimi gösteriyor. Sıradaki deney Hills 91’de çıplak yüzeyde omuz, sığ çanak ve yarıntı ağzında birikim eteği oluşturmak.
