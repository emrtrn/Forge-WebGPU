# Ground Marker

Zemine boyanan halka ya da dikdörtgen: seçim, alan sınırı, hedef.

- `schema.ts`: `forge.groundMarker@1`, uzamsal bileşen: biçim, boyut, çizgi
  kalınlığı, dolgu, renk, opaklık ve zemini aradığı pay (`height`). Alanlar her
  karede okunur; oyun canlı bileşeni yazarak değiştirir.
- `render.ts`: dünyadaki bütün işaretler tek örneklenmiş çizim
  (`render/sync/groundMarkers.ts`), geç katmanda. Post Process'li karede sahnenin
  derinliğini okur ve zemine örtülür; onsuz düz çizilir, `height`'ın yarısı kadar
  göze doğru çekilir, dik ya da geniş yerde bir kısmı gömülebilir.
- `editor.ts`: Add Actor > Visual Effects > Ground Marker.
