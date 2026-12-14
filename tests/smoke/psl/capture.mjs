// node tests/smoke/psl/capture.mjs .forge-cache/psl/baseline [--only=PslMountainTowns]
// Same pack check, real WebGPU, 1080p High and per-level evidence as PRI.0.
// PSL scenes contain only still poses.
import { capture } from "../pri/capture.mjs";
await capture();
