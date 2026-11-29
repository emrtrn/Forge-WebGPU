// The starter game module: the smallest game the engine opens. It imports
// nothing but @forge/sdk. A game adds its features (components, subsystems)
// to `features` and reacts to the start and end of play.
import {
  ActorMotionKey, InputServiceKey, InteractionKey, TimeControlKey, UiServiceKey, defineBehavior, defineFeature,
  defineGameModule, defineSubsystem, type ActorId, type WidgetHandle,
} from "@forge/sdk";

const CheckpointMenu = defineFeature({
  id: "starter.checkpoint",
  subsystems: [defineSubsystem({
    id: "starter.checkpoint",
    tickGroups: ["postPhysics"],
    create(world) {
      const input = world.services.require(InputServiceKey);
      const time = world.services.require(TimeControlKey);
      const ui = world.services.require(UiServiceKey);
      let open = false;
      let generation = 0;
      let handle: WidgetHandle | null = null;
      const close = () => {
        open = false;
        generation += 1;
        time.resume("starter.checkpoint");
        handle?.dispose();
        handle = null;
      };
      return {
        tick() {
          if (!input.get("menu").pressed) return;
          if (open) {
            close();
            return;
          }
          open = true;
          time.pause("starter.checkpoint");
          const ticket = ++generation;
          void ui.show("ast_1d6a8c427b8343e180ba871cbed4a552", {
            interactive: true,
            onMessage: (message) => { if (message === "menu:resume") close(); },
          }).then((widget) => {
            if (ticket !== generation) widget?.dispose();
            else if (widget) handle = widget;
            else close();
          }).catch((error: unknown) => {
            if (ticket !== generation) return;
            close();
            console.warn("Checkpoint menu could not open.", error);
          });
        },
        dispose: close,
      };
    },
  })],
});

// Interaction (plan S1): the engine says which actor the player would use; the
// prompt and what using it does are the game's. The prompt floats over the
// focused actor; the TPS pilot's door swings about its hinge.
const PROMPT_WIDGET = "ast_5b824f0984a644b89e24f94e311211d2";
const PROMPT_THEME = { schema: 1, type: "uiTheme", name: "Prompt", tokens: { "color.label": "#effbff", "color.surface": "#182935" } } as const;

const InteractionPrompt = defineFeature({
  id: "starter.interactionPrompt",
  subsystems: [defineSubsystem({
    id: "starter.interactionPrompt",
    tickGroups: ["postPhysics"],
    create(world) {
      const ui = world.services.require(UiServiceKey);
      let shown: ActorId | null = null;
      let handle: WidgetHandle | null = null;
      let generation = 0;
      const hide = () => {
        generation += 1;
        handle?.dispose();
        handle = null;
        shown = null;
      };
      return {
        tick() {
          const focus = world.services.get(InteractionKey)?.focused() ?? null;
          if (focus?.actor === shown) return;
          hide();
          if (!focus) return;
          shown = focus.actor;
          ui.set({ "interaction.prompt": `E  ${focus.label || "Use"}` });
          const ticket = generation;
          void ui.show(PROMPT_WIDGET, { anchor: { actor: focus.actor, position: [0, 2.3, 0] }, theme: PROMPT_THEME })
            .then((widget) => {
              if (ticket !== generation) widget?.dispose();
              else handle = widget;
            })
            .catch((error: unknown) => console.warn("Interaction prompt could not open.", error));
        },
        dispose: hide,
      };
    },
  })],
});

const DOOR_OPEN = Math.PI / 2;
const DOOR_SPEED = Math.PI * 1.5;
interface DoorState { readonly closed: number; yaw: number; open: boolean }
/** Per World, so two Worlds (editor and Play) never share a door. */
const doors = new WeakMap<object, Map<ActorId, DoorState>>();

const Door = defineBehavior({
  id: "starter.door",
  events: {
    beginPlay({ actor, world }) {
      const yaw = 2 * Math.atan2(actor.transform.r[1], actor.transform.r[3]);
      let open = doors.get(world);
      if (!open) doors.set(world, open = new Map());
      open.set(actor.id, { closed: yaw, yaw, open: false });
    },
    interact({ actor, world }) {
      const door = doors.get(world)?.get(actor.id);
      if (door) door.open = !door.open;
    },
    endPlay({ actor, world }) { doors.get(world)?.delete(actor.id); },
  },
  tick({ actor, world, deltaSeconds }) {
    const door = doors.get(world)?.get(actor.id);
    if (!door) return;
    const target = door.closed + (door.open ? DOOR_OPEN : 0);
    if (door.yaw === target) return;
    const step = DOOR_SPEED * deltaSeconds;
    door.yaw = Math.abs(target - door.yaw) <= step ? target : door.yaw + Math.sign(target - door.yaw) * step;
    world.services.get(ActorMotionKey)?.setTransforms([{
      actor: actor.id, transform: { ...actor.transform, r: [0, Math.sin(door.yaw / 2), 0, Math.cos(door.yaw / 2)] },
    }]);
  },
});

export default defineGameModule({
  id: "starter.main",
  features: [CheckpointMenu, InteractionPrompt],
  behaviors: [Door],
  onBeginPlay: (ctx) => {
    console.info(`Starter: playing with ${[...ctx.actors()].length} actor(s).`);
  },
});
