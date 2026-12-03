import { text, transform, type FieldValues } from "../schema/fields.ts";

export const ModelSocketFields = {
  name: text({ required: true, hint: "Unique socket name within this model." }),
  bone: text({ required: true, hint: "The name of a bone in the model's skeleton." }),
  local: transform({ label: "Bone Offset", hint: "Bone-relative position in metres, orientation and scale." }),
} as const;

export type ModelSocket = FieldValues<typeof ModelSocketFields>;
