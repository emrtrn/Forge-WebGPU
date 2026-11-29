// Interaction (plan Faz 6 S1, INV-D47): the engine finds the interactable the
// possessed character would use and tells the game when it is used. What the
// prompt says and what using it does are the game's (behaviors, listeners).
//
// Focus is chosen after physics from the character's chest: within the actor's
// own `distance`, inside the camera's horizontal view cone, with a clear line of
// sight; smallest angle first. The interact key is read by the controllers,
// which try `interact()` before getting into a vehicle, so the key uses what the
// player saw prompted on the last frame.

import { createServiceKey, parseComponentTypeTag, type ActorId, type SubsystemContext, type Vec3 } from "../../core/index.ts";
import { CameraServiceKey } from "../../engine/camera/worldCamera.ts";
import { rotate } from "../../engine/math/affine.ts";
import { PhysicsServiceKey } from "../../engine/physics/physicsService.ts";
import { actorMatrix } from "../../engine/world/worldMatrices.ts";
import { PlayerServiceKey } from "../player/playerSpawn.ts";
import { rankInteractionCandidates, type InteractionCandidate } from "./interactionTarget.ts";

export interface InteractionFocus {
  readonly actor: ActorId;
  /** The interactable's `label`; empty when it has none. */
  readonly label: string;
}

export interface InteractionEvent extends InteractionFocus {
  /** The character that used it. */
  readonly instigator: ActorId;
}

export interface InteractionService {
  /** The interactable the possessed character would use now; null when none. */
  focused(): InteractionFocus | null;
  /**
   * Uses the focused interactable: every listener runs, the actor's behaviors
   * among them (an `interact` event). Returns the used actor, or null when
   * nothing is focused.
   */
  interact(): ActorId | null;
  /** Runs on every use; returns the unsubscribe. */
  onInteract(listener: (event: InteractionEvent) => void): () => void;
}

export const InteractionKey = createServiceKey<InteractionService>("forge.interaction");

const COMPONENT = "forge.interaction";
/** Reach and sight are measured from here above the feet, like getting into a vehicle. */
const CHEST_HEIGHT = 0.85;

interface Interactable {
  readonly enabled: boolean;
  readonly distance: number;
  readonly label: string;
}

function interactableOf(world: SubsystemContext, id: ActorId): Interactable | null {
  const actor = world.actor(id);
  if (!actor) return null;
  for (const component of Object.values(actor.components)) {
    if (parseComponentTypeTag(component.type)?.name !== COMPONENT) continue;
    return {
      enabled: component.enabled !== false,
      distance: typeof component.distance === "number" ? component.distance : 2,
      label: typeof component.label === "string" ? component.label : "",
    };
  }
  return null;
}

export function createInteraction(world: SubsystemContext): InteractionService & { update(): void; clear(): void } {
  const listeners = new Set<(event: InteractionEvent) => void>();
  let focus: (InteractionFocus & { readonly instigator: ActorId }) | null = null;

  const choose = (): typeof focus => {
    const pawn = world.services.get(PlayerServiceKey)?.possessed();
    // Only a walking character interacts; a driven car or a camera pawn does not.
    if (!pawn || !world.componentsOf("forge.characterMovement").some(({ actor }) => actor.id === pawn.id)) return null;
    const feet = actorMatrix(pawn, world.actor);
    const origin: Vec3 = [feet[12]!, feet[13]! + CHEST_HEIGHT, feet[14]!];
    const camera = world.services.get(CameraServiceKey)?.current();
    const forward = rotate(camera?.quaternion ?? pawn.transform.r, [0, 0, -1]);
    const candidates: InteractionCandidate[] = [];
    const seen = new Set<ActorId>();
    for (const { actor } of world.componentsOf(COMPONENT)) {
      if (actor.id === pawn.id || seen.has(actor.id)) continue;
      seen.add(actor.id);
      const settings = interactableOf(world, actor.id);
      if (!settings?.enabled) continue;
      const matrix = actorMatrix(actor, world.actor);
      candidates.push({ actor: actor.id, position: [matrix[12]!, matrix[13]!, matrix[14]!], distance: settings.distance });
    }
    if (candidates.length === 0) return null;
    const query = world.services.get(PhysicsServiceKey);
    const positions = new Map(candidates.map(({ actor, position }) => [actor, position]));
    for (const { actor } of rankInteractionCandidates({ origin, forward }, candidates)) {
      const to = positions.get(actor)!;
      const direction: Vec3 = [to[0] - origin[0], to[1] - origin[1], to[2] - origin[2]];
      const distance = Math.hypot(...direction);
      if (query && distance > 1e-6 && query.castRay({ origin, direction, distance }, { physicalChannel: "pawn", ignore: [pawn.id, actor] })) continue;
      return { actor, label: interactableOf(world, actor)!.label, instigator: pawn.id };
    }
    return null;
  };

  return {
    focused: () => focus && { actor: focus.actor, label: focus.label },
    interact() {
      const used = focus;
      // A behavior may have turned it off or removed it since the frame was shown.
      const settings = used ? interactableOf(world, used.actor) : null;
      if (!used || !settings?.enabled || !world.actor(used.instigator)) return null;
      const event: InteractionEvent = { actor: used.actor, label: settings.label, instigator: used.instigator };
      for (const listener of [...listeners]) listener(event);
      return used.actor;
    },
    onInteract(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update() { focus = choose(); },
    clear() {
      focus = null;
      listeners.clear();
    },
  };
}
