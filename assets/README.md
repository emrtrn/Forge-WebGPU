# Yerel hazır model kütüphanesi

Hazır modeller (üretilmiş, satın alınmış, elle getirilmiş) burada durur. Git
yalnız bu belgeyi ve `*.treegenrecipe.json` tariflerini tutar; modeller ve
dokular bu makinede kalır. Yedeği `../Forge-Assets` deposunun `assets/`
klasöründedir ve kendiliğinden güncellenmez (komutlar oranın README'sinde).

- Her proje bu klasörü seçmeden görür: Content Browser'da **Model Library**,
  yol etiketi `engine:assets/…`. Proje kipinde salt okunurdur;
  `npm run dev -- --engine-content` ile editörden yazılır (içe aktarma dahil).
- Oyun build'i yalnız projenin kullandığı modelleri ve onların dokularını alır.
- Motor içeriği ve paketler buraya başvurmaz (`verify:assets` bu klasörü
  okumaz). Burayı kullanan bir oyun, modeller olmayan makinede eksik asset
  bildirir.
- Başka konular için yeni klasör açın (`assets/<konu>/`).

## `rocks/`: TreeGen Studio 2.17.1 kayaları (MIT)

World Builder zemine bakarak bir kaya ailesi seçer
(`src/engine/worldbuilder/rockFamilies.ts`, brief'te `rockFamily`):

| Aile | Nerede | Modeller |
|---|---|---|
| `granite` | orman, çayır, alpin | `Granite*` (granit, buzultaşı, gnays, şist, arduvaz) |
| `limestone` | tarla, bozkır, deniz kıyısı | `Limestone*` (kireçtaşı, mermer) + çakıltaşı |
| `sandstone` | çöl | `Sandstone*` (kumtaşı, demirtaşı, çakıltaşı) |
| `basalt` | ada | `Basalt*` (sütun öbekleri, cüruf, süngertaşı, obsidyen, aşınmış bazalt) |

Ailenin bir modeli eksikse dünya starter paketinin üretilen kayalarıyla kurulur
ve uyarı yazılır. `rockFamily` satırı brief'ten silinirse brief'in kendi
`prop.rock` satırları ve jeoloji profilinin modelleri geçerlidir.

Yerleştirilmeyen, elle kullanılacaklar: `SandstoneArch`, `SandstoneCliffFace`.
`Pebble*` altı çakıl türüdür (Flint ve Serpentinite şimdilik seçilmez, çakıl zeminde parlak ve koyu durur); World Builder yeni nehirlerin çakıl bantlarına kaya ailesiyle birlikte serer (`RIVER_PEBBLES`, `rockFamilies.ts`).

Yeniden üretim (aynı baytlar):

```
npm run forge -- generate --library --recipe assets/rocks/<ad>.treegenrecipe.json --force
```

TreeGen kaynağı tarifteki sürümle `.forge-cache/treegen/` altında bulunmalıdır.
Uçurum, çıkıntı ve sahanlık parçalarının kökeni ön yüzün üst ortasıdır
(`origin: "front"`); sütunlu bazalt `cluster` ile tek sütundan öbeklenir.
