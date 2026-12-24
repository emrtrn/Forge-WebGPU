import { array, assetRef, bool, defineComponent, num, object, text, transform, type FieldValues } from "../../core/index.ts";

const AttachmentFields = {
  socket: text({ required: true, hint: "Name of a socket in the skeletal model." }),
  model: assetRef({ assetType: "forge.model", hint: "Model drawn at the socket." }),
  local: transform({ label: "Socket Offset", hint: "Modelin sokete göre konumu (metre), dönüşü ve ölçeği." }),
};

export type SkeletalAttachment = FieldValues<typeof AttachmentFields>;

export const SkeletalMesh = defineComponent("forge.skeletalMesh", 1, {
  model: assetRef({ assetType: "forge.model", hint: "İskelet ve klipleri olan GLB modeli." }),
  clip: text({ hint: "Açılışta oynatılan animasyon klibi." }),
  speed: num({ default: 1, min: 0, max: 8, hint: "Animasyon hızı." }),
  loop: bool({ default: true }),
  castShadow: bool({ default: true }),
  materials: array(assetRef({ assetType: "forge.material", hint: "Bu slotun materyali; boşsa modelin varsayılanı." }), {
    hint: "Slot başına materyal değişikliği (Element 0, 1, …). Boş liste modelin materyallerini kullanır.",
  }),
  attachments: array(object(AttachmentFields, { label: "Attachment" }), { label: "Socket Models" }),
}, { label: "Skeletal Mesh", spatial: true });
