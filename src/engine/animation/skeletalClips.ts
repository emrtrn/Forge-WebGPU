import { createServiceKey, type ActorId } from "../../core/index.ts";
import type { BlendSampleWeight } from "./blendSpace.ts";
import type { SkeletalAnimationEvent } from "./animationEvents.ts";

export interface SkeletalClips {
  /** Selects a clip on a skeletal mesh. Null restores the authored clip. */
  play(actor: ActorId, component: string, clip: string | null): void;
  current(actor: ActorId, component: string): string | undefined;
  /** Selects weighted clips with individual weights in [0, 1]. An empty selection restores the authored clip. */
  blend(actor: ActorId, component: string, clips: readonly BlendSampleWeight[]): void;
  currentBlend(actor: ActorId, component: string): readonly BlendSampleWeight[] | undefined;
  /** Subscribes to markers crossed by a single playing clip. Returns the unsubscribe. */
  onAnimationEvent(listener: (event: SkeletalAnimationEvent) => void): () => void;
}

export const SkeletalClipsKey = createServiceKey<SkeletalClips>("forge.skeletalClips");
