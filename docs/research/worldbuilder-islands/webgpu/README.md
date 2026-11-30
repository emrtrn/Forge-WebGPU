# Korunaklı Koy · Görsel inceleme

## Tohum 5

[Önceki pilot](http://127.0.0.1:5190/?editor&level=content/levels/ShelteredBay) ve [editörden üretilen ada](http://127.0.0.1:5190/?editor&level=content/levels/GeneratedBay5) aynı inceleme projesinde açılır. Görüntüler NVIDIA Ampere üzerinde WebGPU ile alındı. Üstten çekimler aynı kamera yüksekliğinde ve kuzey yukarıda. Yakın çekimler her adanın dış burun ve iç kıyı yönüne göre kadrajlandı. Deniz yüzeyi çizilmediği için görüntülerde deniz tabanı açıkta.

| Ada | Üstten | Açık denize bakan burun | Koy içinden kıyı |
| --- | --- | --- | --- |
| Önceki pilot | [Görüntü](pilot-seed-5-top.png) | [Görüntü](pilot-seed-5-headland.png) | [Görüntü](pilot-seed-5-beach.png) |
| Yeni üretim | [Görüntü](generated-seed-5-top.png) | [Görüntü](generated-seed-5-headland.png) | [Görüntü](generated-seed-5-beach.png) |

Yeni ada 0,850 km². Pilotun 0,864 km² ölçeğine yakın, dış burun ile alçak iç kıyı ayrımı korunuyor. Orman örtüsüyle üretilen iç kıyıda hazır örtü tarifinin gri yatak malzemesi görülüyor.

## Tohum 1–6

[Kaydedilen arazi ve gerçek yollar](built-seeds-1-6.png) · [Editör önizlemeleri](editor-previews-1-6.jpg) · [Ada Biçimi seçicisi](world-builder-bay.png)

Her kare kuzey yukarıda ve 2.048 × 2.048 m ölçeğinde. Her tohumda köy, mezra, orta dağ yüksekliği ve Orman örtüsü kullanıldı. 2 m aralıklı kaydedilmiş arazi örnekleri, altı tarifte de saklanan kıyı poligonuyla aynı tarafta kaldı. Koyun içinden harita kenarına kıyıdan en az 24 m uzakta kalan bir su geçişi bulundu. Her yarımadanın burnu, deniz seviyesinde ana karaya bağlı kaldı.

Aynı ayarlar altı tarifin de kayıtlı kıyı poligonunu yeniden üretti. Tohum 5 ayrı bir kopyada kayıtlı tariften yeniden kurulduğunda 66 arazi dosyasının SHA-256 özeti eşleşti.

Yol uzunluğu, kaydedilen eğrinin yatay uzunluğu. Yolun en düşük kotu, merkez ve iki kenar boyunca yaklaşık 0,5 m aralıklı örneklerden alındı. Burun ve iç kıyı kotları, seçilen kıyı kesitlerinden 35 m içeride ölçüldü.

| Tohum | Kara, km² | Yol, m | Yolun en düşük kotu, m | Burun / iç kıyı, m |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0,942 | 334 | 8,99 | 45,5 / 3,9 |
| 2 | 0,782 | 661 | 9,97 | 44,4 / 3,2 |
| 3 | 0,963 | 658 | 4,50 | 36,1 / 2,7 |
| 4 | 0,924 | 495 | 10,35 | 45,5 / 3,7 |
| 5 | 0,850 | 398 | 12,13 | 40,5 / 3,3 |
| 6 | 0,943 | 947 | 2,77 | 39,0 / 4,5 |

Tohum 1’in karşı kıyısı düz bitiyor ve köşesi keskin. Tohum 6’nın uzun iç kıyısı cetvelle çizilmiş gibi, burnu da küt. Tohum 2 ve 3’ün genel kanca biçimi birbirine yakın. Önizlemede Tohum 6’nın düz yerleşim çizgisi suya taşıyor. Üretilen yol koyu karadan dolaşıyor ve merkez hattı kıyıya en çok 26,8 m yaklaşıyor.

[Kıyı biçimi düzeltmesi · Önce ve sonra](shoreline/README.md)
