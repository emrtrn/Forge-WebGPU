import { array, assetRef, bool, defineComponent, num, object, text, type FieldValues } from "../../core/index.ts";

const AttachmentFields = {
  socket: text({ required: true, hint: "Name of a socket in the skeletal model." }),
  model: assetRef({ assetType: "forge.model", hint: "Model drawn at the socket." }),
};

export type SkeletalAttachment = FieldValues<typeof AttachmentFields>;

export const SkeletalMesh = defineComponent("forge.skeletalMesh", 1, {
  model: assetRef({ assetType: "forge.model", hint: "İskelet ve klipleri olan GLB modeli." }),
  clip: text({ hint: "Açılışta oynatılan animasyon klibi." }),
  speed: num({ default: 1, min: 0, max: 8, hint: "Animasyon hızı." }),
  loop: bool({ default: true }),
  castShadow: bool({ default: true }),
  attachments: array(object(AttachmentFields, { label: "Attachment" }), { label: "Socket Models" }),
}, { label: "Skeletal Mesh", spatial: true });
