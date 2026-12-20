// The experimental ground data is paired with the actual generated deck
// placements in the disposable project. No width inferred from road IDs.
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { SHAPE_PRIMITIVE_SIZE } from "../../../src/engine/forgeImport/primitiveIds.ts";

export async function roadGroundForLevel(run, name, level) {
  const data = JSON.parse(await readFile(join(run, name + ".json"), "utf8"));
  const dir = join(run, "starter", level);
  const cells = join(dir, "cells");
  const files = [join(dir, "level.json"), ...(await readdir(cells)).filter(f => f.endsWith(".json")).map(f => join(cells, f))];
  const actors = (await Promise.all(files.map(async f => JSON.parse(await readFile(f, "utf8"))))).flatMap(c => c.actors);
  const bridgeDecks = actors.flatMap(actor => {
    if (actor.components?.role?.role !== "structure.bridge" || actor.components.role.stage !== "roads" || actor.components?.shape?.primitive !== "cube") return [];
    const { p, r, s } = actor.transform;
    // The generator uses a horizontal cube whose local X follows the bridge.
    if (Math.abs(r[0]) > 1e-6 || Math.abs(r[2]) > 1e-6) return [];
    const [x, y, z] = p;
    return [{ center: [x, z], direction: [1 - 2*r[1]**2, -2*r[1]*r[3]],
      halfLength: s[0] * SHAPE_PRIMITIVE_SIZE / 2, halfWidth: s[2] * SHAPE_PRIMITIVE_SIZE / 2,
      top: y + s[1] * SHAPE_PRIMITIVE_SIZE / 2 }];
  });
  return { ...data, bridgeDecks };
}
