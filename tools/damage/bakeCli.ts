import { parseArgs } from "node:util";
import { fileRevision } from "../assets/revision.ts";
import { openEditProject } from "../edit/editProject.ts";
import { normalizeProjectPath } from "../server/projectPaths.ts";
import { saveFractureBake } from "./bake.ts";

const USAGE = "Usage: npm run forge -- fracture bake --project <path> --asset <content/file.fracture.json>";

export async function fractureMain(args: readonly string[], engineRoot: string): Promise<number> {
  try {
    const [command, ...options] = args;
    const { values } = parseArgs({ args: options, options: { project: { type: "string" }, asset: { type: "string" } } });
    if (command !== "bake" || !values.project || !values.asset) throw new Error(USAGE);
    const path = normalizeProjectPath(values.asset);
    const { authoring } = await openEditProject(engineRoot, values.project);
    const bytes = await authoring.read(path);
    if (!bytes) throw new Error(`Missing asset: ${path}`);
    const { body } = await saveFractureBake(authoring, path, fileRevision(bytes), JSON.parse(bytes.toString("utf8")));
    if (body.status === "conflict") { console.error("Files changed on disk. Re-run the bake."); return 2; }
    if (body.status !== "saved") {
      console.error("message" in body ? body.message : body.issues.map(issue => issue.message).join("\n"));
      return 1;
    }
    for (const file of body.files) console.log(file.path);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
