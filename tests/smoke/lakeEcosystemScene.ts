// measure:lake-ecosystem's project and levels, shared by its config (which builds them) and its spec.
import { join } from "node:path";
import { REPO_ROOT } from "./renderPaths.ts";

/** A copy of samples/starter; the sample itself is never written. */
export const LAKE_PROJECT = join(REPO_ROOT, ".forge-cache", "measure-lake-ecosystem", "starter");
/** The World Builder level with its lakes' ecosystems, and the same level without them. */
export const LAKE_LEVELS = { on: "content/levels/Lakes", off: "content/levels/LakesBare" } as const;
