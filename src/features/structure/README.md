# Structure

Ölçülerinden üretilen duvar, basamak ve çitler (bina planı PB1 ve PB4, BK10 /
BK11). World Builder'ın istinat duvarı, bahçe duvarı, merdiven kolu ve parsel
çiti birer aktördür; Add Actor > Shapes altında Garden Wall, Retaining Wall,
Steps ve Fence vardır.

- `schema.ts`: `forge.structure@1`. Mesh değil ölçü tutar. Aktörün ölçeği
  ölçüleri çarpar, geometriyi germez; doku koordinatları metre olduğundan taş
  her boyda aynı büyüklüktedir. Yerel +Z duvarın görünen yüzü ve basamakların
  çıkış yönüdür. Duvar kendi uzunluğunun ortasında, basamaklar ayağında durur.
- 0,75 m'den derin duvar arkasında toprak tutar (`fillTop`, `fillDrop`); ince
  duvar iki yüzlüdür.
- **Çit** direk ayaklarının listesidir (`points`, parsel solda kalır): her nokta
  bir sonrakine panel, kapı ya da açıklıkla bağlanır, son nokta `open` değilse
  çit kapanır. Yükseklik ve kalınlık `size`'dadır; nasıl yapıldığı `fence`
  alanındaki `forge.fenceStyle` varlığında (tür, aralık, kaide, harpuşta, dolgu,
  kapı). Aralık hedefe en yakın eşit parçalara bölünür, hiçbir şey gerilmez.
  Kapı kanatları içeri açık durur, geçiş çarpışmasızdır. Stil yoksa düz alçak
  duvar çizilir. Basamakta aynı alan iki yana küpeşte koyar.
- Çiti `src/engine/procgen/structures/placedFence.ts` üretir; çizim bunu
  worker'da yapar (`src/render/sync/fenceGeometry.ts`), hücre çitleri gelince
  çizilir. HLOD'a yalnız masif kısım girer.
- Yıpranma (`wear`) köşelere yazılır: temiz ve yıpranmış çitler tek çizimdir.
- Geometri ve çarpışma `src/engine/procgen/structures/placedStructure.ts`'te:
  çizim, fizik, HLOD ve `forge stats` aynı üreticiyi okur.
- `render.ts`: 128 m'lik hücre, bölge ve gölge anahtarı başına, materyal başına
  tek birleşik geometri. Editör seçimi üçgenden aktörü bulur (`tagPickPieces`).
- Çarpışma `features/physics/runtime.ts`'te: duvarda taş gövde + toprak,
  basamakta her basamağa bir kutu, çitte panel başına bir kutu.
