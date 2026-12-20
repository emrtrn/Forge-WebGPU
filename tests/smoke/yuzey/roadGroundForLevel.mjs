// The experimental ground data is paired with the actual generated deck
// placements in the disposable project. No width inferred from road IDs.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { roadDeckPlacement } from "../../../src/engine/terrain/roadSurfaceFile.ts";

export async function roadGroundForLevel(run, name, level) {
  const data = JSON.parse(await readFile(join(run, name + ".json"), "utf8"));
  const dir = join(run, "starter", level);
  const cells = join(dir, "cells");
  const files = [join(dir, "level.json"), ...(await readdir(cells)).filter(f => f.endsWith(".json")).map(f => join(cells, f))];
  const actors = (await Promise.all(files.map(async f => JSON.parse(await readFile(f, "utf8"))))).flatMap(c => c.actors);
  const bridgeDecks = actors.flatMap(actor => {
    const bridge = actor.class === null ? roadDeckPlacement(actor) : null;
    return bridge ? [bridge.deck] : [];
  });
  return { ...data, bridgeDecks };
}
