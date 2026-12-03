import { num, text, type FieldValues } from "../schema/fields.ts";
import { isJsonObject } from "../json.ts";

export const ModelAnimationEventFields = {
  clip: text({ required: true, hint: "Clip name in the model." }),
  name: text({ required: true, hint: "Event name delivered to the game." }),
  time: num({ min: 0, default: 0, hint: "Seconds from the start of the clip." }),
} as const;

export type ModelAnimationEvent = FieldValues<typeof ModelAnimationEventFields>;

/** Reads the animation events from normalized model import settings or an editor draft. */
export function modelAnimationEventsOf(settings: unknown): readonly ModelAnimationEvent[] {
  return isJsonObject(settings) && Array.isArray(settings.animationEvents)
    ? settings.animationEvents as unknown as readonly ModelAnimationEvent[]
    : [];
}
