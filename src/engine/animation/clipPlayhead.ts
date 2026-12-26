// Where one playing clip stands. The skeletal binding keeps it itself, apart
// from three's mixer: a mesh that is out of view or small on screen is not
// posed every frame, and its events must not wait for its next pose.

import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";
import { forEachCrossedAnimationEvent } from "./animationEvents.ts";

export interface ClipPlayhead {
  /** Seconds into the clip; a clip that does not loop stays at its end. */
  time: number;
  started: boolean;
}

/** Moves the playhead by `advance` clip seconds and visits the markers it crosses. False when it does not move. */
export function advancePlayhead(
  playhead: ClipPlayhead,
  clip: { readonly advance: number; readonly duration: number; readonly loop: boolean },
  markers: readonly ModelAnimationEvent[] | null,
  visit: (marker: ModelAnimationEvent) => void,
): boolean {
  const { advance, duration, loop } = clip;
  if (!(advance > 0) || (!loop && playhead.started && playhead.time >= duration)) return false;
  if (markers) forEachCrossedAnimationEvent(markers, { start: playhead.time, advance, duration, loop, entering: !playhead.started }, visit);
  const end = playhead.time + advance;
  playhead.started = true;
  playhead.time = !(duration > 0) ? 0 : loop ? end - duration * Math.floor(end / duration) : Math.min(end, duration);
  return true;
}
