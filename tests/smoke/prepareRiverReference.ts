// Standalone CPU checks for the PRE shots. Also usable without a GPU or browser.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareRiverProject, RIVER_CAMERA, RIVER_WORLDS } from "./riverReference.ts";
import { surveyRiver } from "./riverSurvey.ts";

const project = prepareRiverProject();
const worlds = RIVER_WORLDS.map(world => surveyRiver(project, world));
const path = join(project, "..", "survey.json");
writeFileSync(path, JSON.stringify({ camera: RIVER_CAMERA, worlds }, null, 2) + "\n");
console.log("PRE survey", path);
