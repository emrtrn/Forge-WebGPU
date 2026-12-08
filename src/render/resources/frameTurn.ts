// A main-thread budget for streamed work that cannot be split (P0 first-use
// stutter): parsing a model takes ~10 ms, and models met in flight arrive
// together; five of them held one World Builder frame for 80 ms. Steps wait
// in line and run one per task, so a step's own promise chain is over before
// the next is let in. A turn lets steps through until it has run for its
// budget (a level's opening still parses several small models a frame); then
// the next turn starts after the next frame. A hidden page draws no frames,
// so nothing can stutter: steps run at once (the browser also slows a hidden
// page's timers to one a second, which would load one model a second).

/** Main-thread time one turn may take, ms. */
const TURN_BUDGET_MS = 8;
/** Without a frame, the next turn starts after this long, ms. */
const HIDDEN_TURN_MS = 100;

const line: (() => void)[] = [];
let turnStart = -Infinity;
let scheduled = false;

const hidden = (): boolean => typeof document !== "undefined" && document.hidden;

// Going hidden lets every waiting step through.
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) for (const step of line.splice(0)) step();
  });
}

const schedule = (step: () => void): void => {
  scheduled = true;
  setTimeout(() => { scheduled = false; step(); }, 0);
};

const newTurn = (): void => {
  scheduled = true;
  let done = false;
  const start = (): void => {
    if (done) return;
    done = true;
    scheduled = false;
    turnStart = performance.now();
    grant();
  };
  requestAnimationFrame(() => setTimeout(start, 0));
  setTimeout(start, HIDDEN_TURN_MS);
};

function grant(): void {
  if (line.length === 0) return;
  if (performance.now() - turnStart >= TURN_BUDGET_MS) { newTurn(); return; }
  line.shift()!();
  if (line.length > 0) schedule(grant);
}

/** Resolves when a step of streamed work may run: call it right before the step, run the step at once. */
export function frameTurn(): Promise<void> {
  if (typeof requestAnimationFrame !== "function" || hidden()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    line.push(resolve);
    // A turn spent (or none yet) waits for the next frame: the caller may be inside a long frame itself.
    if (!scheduled) schedule(grant);
  });
}
