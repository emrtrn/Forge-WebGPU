// Violation: gameplay code outside the controllers imports a controller.
import { controllerRunner } from "./controllers/runner.ts";

export const value = controllerRunner;
