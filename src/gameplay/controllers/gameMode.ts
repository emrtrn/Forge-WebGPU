// Game Mode assets (plan S11): `level.settings.gameMode` naming a
// `forge.gameMode` asset spawns its pawn class at the Player Start (or takes
// the level's placed player character) and possesses it; the controller on the
// pawn does the rest. A code mode id (`defineGameModule({ gameModes })`) is not
// an asset id and is left to the game module.

import { isId, LevelSettingsKey, type AssetId, type SubsystemContext, type WorldActor } from "../../core/index.ts";
import { ActorMotionKey } from "../../engine/world/actorMotion.ts";
import { PlayerServiceKey } from "../player/playerSpawn.ts";

export interface GameModeSettings {
  readonly pawn: AssetId | null;
  readonly startTag: string;
  readonly usePlacedPawn: boolean;
}

/** Reads a Game Mode asset; null (and a warning of its own) when it cannot. */
export type GameModeLoader = (id: AssetId) => Promise<GameModeSettings | null>;

/** `controlled` tells whether an actor carries a controller: a placed player without one is not taken. */
export function startGameMode(world: SubsystemContext, mode: GameModeSettings, controlled: (actor: WorldActor) => boolean): boolean {
  const players = world.services.get(PlayerServiceKey);
  if (!players) return false;
  const existing = mode.usePlacedPawn ? players.existing() : undefined;
  const placed = existing && controlled(existing) ? existing : undefined;
  const tag = mode.startTag ? { tag: mode.startTag } : {};
  if (placed) {
    if (world.componentsOf("forge.playerStart").length) {
      const start = players.start(tag);
      world.services.get(ActorMotionKey)?.setTransforms([{ actor: placed.id, transform: { ...placed.transform, p: start.p, r: start.r } }], "forge.player");
    }
    players.possess(placed.id);
    return true;
  }
  if (!mode.pawn) {
    console.warn("Game Mode: it names no pawn class and the level has no placed player.");
    return false;
  }
  players.possess(players.spawn({ ...tag, class: mode.pawn, name: "Player" }).id);
  return true;
}

export function createGameModeRunner(world: SubsystemContext, load: GameModeLoader, controlled: (actor: WorldActor) => boolean) {
  let generation = 0;
  let started = false;
  return {
    beginPlay() {
      const id = world.services.get(LevelSettingsKey)?.current.gameMode;
      if (!id || !isId(id, "asset")) return;
      const ticket = ++generation;
      void load(id).then((mode) => {
        if (ticket !== generation || !mode) return;
        try { started = startGameMode(world, mode, controlled); }
        catch (error) { console.warn(`Game Mode ${id} could not start.`, error); }
      });
    },
    endPlay() {
      generation += 1;
      if (started) world.services.get(PlayerServiceKey)?.possess(null);
      started = false;
    },
  };
}
