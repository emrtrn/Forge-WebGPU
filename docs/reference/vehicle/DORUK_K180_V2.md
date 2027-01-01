# Doruk K-180 v2 araç sözleşmesi

Doruk K-180, Forge WebGPU'nun 4.500 kg kütleli, arkadan çekişli referans kamyonudur. `vehicles` paketi motor sesi için `starter` paketini kullanır. Model metre birimindedir. +Y yukarı, +Z aracın önü ve +X aracın soludur. [Araç paketi](../../../content/packs/vehicles/README.md) · Blender kaynağı: `Forge-Assets` deposunda `art/vehicles/doruk-k180/`

## Varlık bağlantıları

| Dosya | Sözleşme |
| --- | --- |
| `DorukK180.glb` ve `.glb.meta.json` | Tek görsel gövde, tekerlek düğümleri ve hasar parçaları. Metadata model GUID'ini taşır. |
| `DorukK180.vehicle.json` | Kütle, ağırlık merkezi, RWD aktarma, motor sesi, süspansiyon ve tekerlek eşlemesi. `visualNode` değerleri `Wheel_FL`, `Wheel_FR`, `Wheel_RL`, `Wheel_RR`. Her arka düğüm aynı taraftaki ikiz lastiği taşır. |
| `DorukK180.json` | Model, araç tanımı ve göçük verisine GUID ile bağlanan aktör sınıfı. Şasi, kabin ve tampon üç kutulu çarpıştırıcıdır. Sürüş kamerası `forge.vehicleController` bileşeninde ayarlanır. |
| `DorukK180.deformable.json` | Kararlı parça kimlikleri, GLB düğüm adları ve kök uzayında metre cinsinden darbe bölgeleri. |

`Socket_DriverSeat`, `Socket_CameraAnchor` ve `Socket_CargoAnchor` modelde montaj referanslarıdır. Varsayılan sürüş kamerası aktör sınıfındaki uzaklık ve pivot yüksekliğini kullanır. Yeni dışa aktarımlarda tekerlek pivotlarını, düğüm adlarını ve model GUID bağını koru.

## Farlar ve göçük

`headlightLeft` ve `headlightRight`, `Headlight_L` ve `Headlight_R` optiklerinin önündeki aktör yerel spot ışıklarıdır. Referans ayarı 36 m erişim ve yaklaşık 5° aşağı yön verir. İki ışık sürekli açıktır, araçla birlikte hareket eder ve gölge haritası oluşturmaz. Far optiği ve ışık huzmesi farklı varlıklardır. Huzmenin yerel konumu aktör sınıfında düzenlenir.

Tampon, kaput, kapılar, aynalar, ön aydınlatma, çamurluklar, yakıt deposu ve kasa parçaları göçük verisinde adlandırılmıştır. K-180 için göçük 8 cm ile sınırlıdır ve parça kopması kapalıdır. Far, sinyal ve ızgara darbesi `alsoDents` ilişkileri üzerinden komşu parçalara da yayılabilir. `rigid_core`, şasi ve kabin içi gibi düğümleri görsel göçükten korur. Çarpıştırıcı kutuları göçükle yeniden üretilmez.

## Deneme

`samples/offroad` projesinde kuru yol, boyanmış çamur, kar ve kum, canlı hava ve yandaki birikinti aynı araçla denenebilir. Gece ayarı farların yol üzerinde ve dönüş sırasında okunmasını sağlar. Hasar için parkurdaki sandık, duvar ve panel kullanılır. [Offroad deneme adımları](../../../samples/offroad/README.md)
