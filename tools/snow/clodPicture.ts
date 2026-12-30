import sharp from "sharp";
import { TRACK_SIZE as size } from "../../src/engine/environment/snowTrackMap.ts";

// ImageGen: overhead ploughed snow clods and slabs, 5–30 cm in a 2.4 m repeat.
// The greyscale source already wraps. Preserve the tyre and crumb bytes.
const path = "src/render/materials/snow-tracks.png";
const tracks = await sharp(path).raw().toBuffer({ resolveWithObject: true });
const clods = await sharp("tools/snow/art/clods.png").greyscale().raw().toBuffer({ resolveWithObject: true });
for (const { info } of [tracks, clods]) {
  if (info.width !== size || info.height !== size) throw new Error("Expected square snow detail at track resolution");
}
const rgb = tracks.data;
for (let i = 0; i < clods.data.length; i++) rgb[i * 3 + 2] = clods.data[i]!;
await sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path);
