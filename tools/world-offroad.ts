// npm run world:offroad
//
// Rewrites the off-road test level of samples/offroad from its generator
// (plan phase 8, F8-I; Forge WebGL `npm run world:offroad`). Deterministic:
// a second run writes the same bytes.

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeOffroadTestWorld } from "./world/offroadTestWorld.ts";

const engineRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const written = await writeOffroadTestWorld(engineRoot);
console.log(`[world:offroad] wrote ${written.length} files under samples/offroad`);
