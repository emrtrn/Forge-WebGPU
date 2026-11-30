# Korunaklı Koy kıyı biçimi

Karşılaştırmada önceki incelemenin `e65513e` arazileri ile yeni üretilen altı ada kullanıldı. Her harita kuzey yukarı bakacak şekilde 2.048 × 2.048 m. Ayarlar köy, mezra, orta dağ yüksekliği ve Orman örtüsü. Sarı çizgi kaydedilen köy–mezra yolunu gösteriyor. [Altı tohumun önce ve sonra karşılaştırması](built-seeds-before-after.png)

## WebGPU editör çekimleri

Çekimler başlıklı Chrome’da NVIDIA GeForce RTX 3060 üzerinde alındı. Her önce/sonra çifti aynı kamera konumu ve bakış yönünü kullanıyor. Yakın çekimlerde kamera deniz kotunun 4 m üzerinde. Editör bu seviyelerde gri deniz tabanını gösteriyor.

| Tohum ve kadraj | Önce | Sonra |
| --- | --- | --- |
| 1 · Üstten | [Görüntü](before-seed-1-top.jpg) | [Görüntü](after-seed-1-top.jpg) |
| 1 · Karşı kıyı | [Görüntü](before-seed-1-inner.jpg) | [Görüntü](after-seed-1-inner.jpg) |
| 6 · Üstten | [Görüntü](before-seed-6-top.jpg) | [Görüntü](after-seed-6-top.jpg) |
| 6 · İç kıyı | [Görüntü](before-seed-6-inner.jpg) | [Görüntü](after-seed-6-inner.jpg) |
| 6 · Dış burun | [Görüntü](before-seed-6-tip.jpg) | [Görüntü](after-seed-6-tip.jpg) |

Tohum 1’in koy ağzına bakan karşı kıyısı daha geniş bir yayla dönüyor. Yayın güneyinde, iç kıyıya inerken kısa ve düz bir parça hâlâ seçiliyor. Tohum 6’nın uzun iç kıyısı yarımadanın ortasında kavisleniyor ve burun daha dar, asimetrik bitiyor. Koyun ana kara tarafındaki kıyı parçası hâlâ yer yer düz görünüyor. Tohum 2 ve 3’ün genel kanca biçimleri ve yönleri birbirine yakın.

## Kayıt ve arazi kontrolleri

Her tohumun iki sürümünde de 2 m aralıklı kaydedilmiş arazide tek bağlı kara ve tek bağlı deniz bulundu. Yarımadanın burnu ana karayla aynı kara parçasında kaldı. Koy içinden harita kenarına, kıyıdan en az 24 m uzakta kalan bir geçiş bulundu. Kaydedilen arazi örneklerinin tamamı brief poligonuyla aynı tarafta kaldı.

Yolun merkezini ve iki kenarını yaklaşık 0,5 m aralıklarla örnekledim. Altı yolun tamamı deniz kotunun üstünde kaldı. Tohum 2’de yeni kıyıya göre seçilen mezra yeri yolu 661 m’den 389 m’ye indirdi. Burun ve iç kıyı kotları ilgili kıyı çizgisinden 35 m içeride ölçüldü.

| Tohum | Kara önce / sonra (km²) | Yol önce / sonra (m) | Yeni yolun en düşük kotu (m) | Yeni burun / iç kıyı kotu (m) |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0,942 / 0,918 | 334 / 334 | 8,99 | 44,2 / 3,9 |
| 2 | 0,782 / 0,772 | 661 / 389 | 11,02 | 42,7 / 3,2 |
| 3 | 0,963 / 0,928 | 658 / 664 | 6,45 | 38,9 / 2,7 |
| 4 | 0,924 / 0,889 | 495 / 495 | 10,35 | 48,0 / 3,7 |
| 5 | 0,850 / 0,835 | 398 / 398 | 12,13 | 38,2 / 3,3 |
| 6 | 0,943 / 0,904 | 947 / 949 | 2,70 | 41,7 / 4,5 |

Altı yeni kıyı aynı ayarlarla yeniden üretildi. Kaydedilen brief’teki poligon ile önizlemedeki kara ve deniz ayrımı 160 × 160 örnek üzerinde eşleşti. Tohum 1 ve 6’nın eski brief’leri yeniden kurulduğunda brief’ler bayt düzeyinde, her tohumun 66 arazi dosyası da SHA-256 düzeyinde eşleşti.
