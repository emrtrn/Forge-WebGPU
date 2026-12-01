// The World Builder measurement's project and level (measure:world-builder), shared by its config (which
// prepares them) and its spec.
import { join } from "node:path";
import { REPO_ROOT } from "./renderScenes.ts";

/** A copy of samples/starter; the sample itself is never written. */
export const WORLD_BUILDER_PROJECT = join(REPO_ROOT, ".forge-cache", "measure-world-builder", "starter");
export const WORLD_BUILDER_LEVEL = "content/levels/World";
/** The copy's project name: the editor keys its remembered camera pose by it. */
export const WORLD_BUILDER_PROJECT_NAME = "Starter";
