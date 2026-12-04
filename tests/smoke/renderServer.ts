import { createServer } from "vite";
import { SMOKE_PORT } from "./renderPaths.ts";

// The render probes hold live scene state in one page throughout each test.
// A source watch or Vite's dependency reload can discard that state mid-probe.
const server = await createServer({
  server: { host: "127.0.0.1", port: SMOKE_PORT, strictPort: true, watch: null, hmr: false },
});
await server.listen();
