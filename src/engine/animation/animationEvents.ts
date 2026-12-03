import { createServiceKey, type ActorId } from "../../core/index.ts";
import type { ModelAnimationEvent } from "../../core/assets/modelAnimationEvents.ts";

export interface SkeletalAnimationEvent {
  readonly actor: ActorId;
  readonly component: string;
  readonly clip: string;
  readonly name: string;
  readonly time: number;
}

/** The animation binding queues events, and the World delivers them to subscribers. */
export const SkeletalAnimationEventQueueKey = createServiceKey<(event: SkeletalAnimationEvent) => void>("forge.skeletalAnimationEventQueue");

/** The markers for one clip, ordered by time and then by their authored order. */
export function clipAnimationEvents(events: readonly ModelAnimationEvent[], clip: string, duration: number): ModelAnimationEvent[] {
  return events.filter((event) => event.clip === clip && event.time >= 0 && event.time <= duration)
    .sort((a, b) => a.time - b.time);
}

/** Visits markers crossed by this forward step. The start is included only on entry and loop wrap. */
export function forEachCrossedAnimationEvent(
  markers: readonly ModelAnimationEvent[],
  playhead: { start: number; advance: number; duration: number; loop: boolean; entering: boolean },
  visit: (marker: ModelAnimationEvent) => void,
): void {
  const { start, advance, duration, loop, entering } = playhead;
  if (markers.length === 0 || !(advance > 0) || !Number.isFinite(advance) || !(duration > 0) || !Number.isFinite(duration)) return;
  const end = start + advance;
  const wraps = loop ? Math.floor(end / duration) : 0;
  for (let cycle = 0; cycle <= wraps; cycle++) {
    const from = cycle === 0 ? start : 0;
    const to = cycle < wraps ? duration : Math.min(duration, end - cycle * duration);
    const includeStart = cycle !== 0 || entering;
    for (const marker of markers) {
      if (marker.time > to) break;
      if (marker.time > from || (includeStart && marker.time === from)) visit(marker);
    }
  }
}
