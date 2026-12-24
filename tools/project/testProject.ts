// `forge test` (architecture §4.8, A8): a game project's own tests.
//
// A game has no node_modules; its tests run with the engine's Vitest, and
// `@forge/sdk` resolves to this engine, as in `forge dev`. Tests sit beside
// their module (`src/**/*.test.ts`). `forge check` lets those files import
// `vitest` and nothing else more than the game itself may.

import { join, resolve } from "node:path";
import { startVitest } from "vitest/node";
import { EDITOR_SDK_SPECIFIER, SDK_SPECIFIER } from "./check.ts";

/** Runs the tests whose path contains one of `filters` (none: all). True when every test passed. */
export async function testProject(projectRoot: string, engineRoot: string, filters: readonly string[] = []): Promise<boolean> {
  const vitest = await startVitest("test", [...filters], {
    root: resolve(projectRoot),
    config: false,
    watch: false,
    include: ["src/**/*.test.ts"],
    // Both caches stay with the engine: nothing is written into the game's
    // folder but what `forge check` generates.
    fsModuleCachePath: join(resolve(engineRoot), "node_modules/.vitest-project-cache"),
  }, {
    cacheDir: join(resolve(engineRoot), "node_modules/.vite-project-tests"),
    resolve: {
      alias: {
        [SDK_SPECIFIER]: join(engineRoot, "src/sdk/index.ts"),
        [EDITOR_SDK_SPECIFIER]: join(engineRoot, "src/editor-sdk/index.ts"),
      },
    },
    server: { fs: { allow: [resolve(projectRoot), resolve(engineRoot)] } },
  });
  const failed = vitest.state.getCountOfFailedTests() > 0 || vitest.state.getUnhandledErrors().length > 0
    || vitest.state.getFiles().some((file) => file.result?.state === "fail");
  const none = vitest.state.getFiles().length === 0;
  await vitest.close();
  return !failed && !none;
}
