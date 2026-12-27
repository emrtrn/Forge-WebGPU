# Structure

Ölçülerinden üretilen duvar ve basamaklar (bina planı PB1, BK10 / BK11). World
Builder'ın istinat duvarı, bahçe duvarı ve merdiven kolu birer aktördür; Add
Actor > Shapes altında Garden Wall, Retaining Wall ve Steps vardır.

- `schema.ts`: `forge.structure@1`. Mesh değil ölçü tutar. Aktörün ölçeği
  ölçüleri çarpar, geometriyi germez; doku koordinatları metre olduğundan taş
  her boyda aynı büyüklüktedir. Yerel +Z duvarın görünen yüzü ve basamakların
  çıkış yönüdür. Duvar kendi uzunluğunun ortasında, basamaklar ayağında durur.
- 0,75 m'den derin duvar arkasında toprak tutar (`fillTop`, `fillDrop`); ince
  duvar iki yüzlüdür.
- Geometri ve çarpışma `src/engine/procgen/structures/placedStructure.ts`'te:
  çizim, fizik, HLOD ve `forge stats` aynı üreticiyi okur.
- `render.ts`: 128 m'lik hücre, bölge ve gölge anahtarı başına, materyal başına
  tek birleşik geometri. Editör seçimi üçgenden aktörü bulur (`tagPickPieces`).
- Çarpışma `features/physics/runtime.ts`'te: duvarda taş gövde + toprak,
  basamakta her basamağa bir kutu.
