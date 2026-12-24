import { enumOf, text, type FieldValues } from "../schema/fields.ts";
import { isJsonObject } from "../json.ts";

export const ROOT_MOTION_LOCKS = ["lockXYZ", "lockXZ"] as const;

export const ModelRootMotionFields = {
  clip: text({ required: true, hint: "Yerinde oynatılacak klip." }),
  mode: enumOf(ROOT_MOTION_LOCKS, {
    default: "lockXYZ", labels: { lockXYZ: "Lock All", lockXZ: "Lock Horizontal" },
    hint: "Lock All kökü klibin ilk karesindeki yerinde tutar; Lock Horizontal yalnız yatay yolu siler, yükselip alçalma kalır.",
  }),
  rootNode: text({ hint: "Yolu taşıyan düğüm; boşsa kalça ya da kök kemiği kendiliğinden bulunur." }),
} as const;

export type ModelRootMotion = FieldValues<typeof ModelRootMotionFields>;

/** Reads the root motion locks from normalized model import settings. */
export function modelRootMotionOf(settings: unknown): readonly ModelRootMotion[] {
  return isJsonObject(settings) && Array.isArray(settings.rootMotion) ? settings.rootMotion as unknown as readonly ModelRootMotion[] : [];
}
