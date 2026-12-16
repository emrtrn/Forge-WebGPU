// The river falls check's project and level, shared by its config (which builds them) and its spec.
import { join } from "node:path";
import { REPO_ROOT } from "./renderPaths.ts";

/** A copy of samples/starter; the sample itself is never written. */
export const FALLS_PROJECT = join(REPO_ROOT, ".forge-cache", "river-falls", "starter");
export const FALLS_LEVEL = "content/levels/Falls";
