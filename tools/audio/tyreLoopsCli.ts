import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { ASSET_META_SCHEMA, stringifyDocument } from "../../src/core/index.ts";
import { PROJECT_LICENSE } from "../import-forge-webgl/provenance.ts";
import { encodeWavPcm16, synthTyreLoop } from "./tyreLoops.ts";

const audioDirectory = new URL("../../content/packs/starter/Audio/", import.meta.url);
const assets = [
  { kind: "mud", name: "AM_Tyre_Mud_Loop.wav", id: "ast_8697d0703bd14c16a975fc8d9b4f3300" },
  { kind: "snow", name: "AM_Tyre_Snow_Loop.wav", id: "ast_b88a91b32ddf4baea34b9489f4b4d1da" },
] as const;

const sampleRate = 44_100;
for (const { kind, name, id } of assets) {
  const wav = encodeWavPcm16(synthTyreLoop(kind, { sampleRate }), sampleRate);
  const meta = {
    schema: ASSET_META_SCHEMA,
    id,
    type: "forge.audio@1",
    license: PROJECT_LICENSE,
    source: { origin: "generated", author: "", url: "" },
    import: {},
    generated: {
      generator: "tyreLoop",
      generatorVersion: 1,
      contentHash: createHash("sha256").update(wav).digest("hex"),
    },
  };
  await writeFile(new URL(name, audioDirectory), wav);
  await writeFile(new URL(`${name}.meta.json`, audioDirectory), stringifyDocument(meta));
}
