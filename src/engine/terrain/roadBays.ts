// Where a street's parking bays end (roads plan PRI-K19). A bay is the asphalt between a road's edge line and its kerb;
// before a side road, and before the junction the road itself ends at, the kerb comes out to the line and the sidewalk
// behind it widens. Pure: distances along one side of a road, and how far out its kerb stands at each.
import type { RoadJunctionModule } from "./roadChains.ts";
import { carriagewayHeight, sidePieces, type RoadSide } from "./roadPatches.ts";

/** Asphalt beyond the edge line from which it is a parking bay, metres; less is a margin. */
const MIN_WIDTH = 1.5;
/** The kerb stands out this long before a corner, and comes out over this long, metres. */
const HOLD = 2;
const TAPER = 3.5;
/** The least length to come out over; with less room before the corner the bay runs on to it. */
const MIN_TAPER = 2;
/** A bay shorter than a car is none, metres. */
const MIN_LENGTH = 6;
/** The gutter lies this far above the asphalt it stands out on, metres. */
const LIP = 0.015;

/** Width of a road's parking bay on one side: from its kerb to its edge line, which stays clear. */
export function bayWidth(module: RoadJunctionModule, side: RoadSide): number {
  const { markings } = module.section;
  if (!markings?.edges || markings.inset - markings.width < MIN_WIDTH) return 0;
  const kinds = sidePieces(module, side).map(({ piece }) => piece.kind), kerb = kinds.indexOf("kerb");
  return kerb >= 0 && kinds[kerb + 1] === "sidewalk" ? markings.inset - markings.width : 0;
}

/** A stretch of one side where the kerb stands out, whole at a junction it touches. */
export interface BayEnd { readonly side: RoadSide; readonly from: number; readonly to: number; readonly width: number; readonly junction: readonly [boolean, boolean] }

/** `from` and `to` are the road's ends, `ends` whether each is a junction; `mouths` are the side roads' on this side. */
export function bayEnds(side: RoadSide, width: number, from: number, to: number, ends: readonly [boolean, boolean], mouths: readonly { readonly from: number; readonly to: number }[]): BayEnd[] {
  if (!(width > 0)) return [];
  const out: BayEnd[] = [];
  const add = (a: number, b: number, junction: readonly [boolean, boolean]): void => { out.push({ side, from: a, to: b, width, junction }); };
  const between = (a: number, b: number, first: boolean, last: boolean): void => {
    const length = b - a, reach = HOLD + TAPER;
    if (length < 1e-3) return;
    if (first && last) {
      if (length < 2 * reach + MIN_LENGTH) add(a, b, [true, true]);
      else {
        add(a, a + reach, [true, false]);
        add(b - reach, b, [false, true]);
      }
    } else if ((first || last) && length >= MIN_TAPER) {
      const own = Math.min(reach, length);
      add(first ? a : b - own, first ? a + own : b, [first, last]);
    }
  };
  let at = from, open = ends[0];
  for (const mouth of [...mouths].sort((a, b) => a.from - b.from)) {
    between(at, mouth.from, open, true);
    at = Math.max(at, mouth.to);
    open = true;
  }
  between(at, to, open, ends[1]);
  return out;
}

/** How far out of its place the kerb stands at a distance along the road. */
export function bayEndAt(stretches: readonly BayEnd[], side: RoadSide, at: number): number {
  let most = 0;
  for (const { side: own, from, to, width, junction } of stretches) {
    if (own !== side || at < from - 1e-6 || at > to + 1e-6) continue;
    const taper = Math.min(TAPER, to - from), t = junction[0] && junction[1] ? 1 : Math.max(0, Math.min(1, (junction[0] ? to - at : at - from) / taper));
    most = Math.max(most, width * t * t * (3 - 2 * t));
  }
  return most;
}

/** Height of the asphalt, over the road's edge, that a kerb standing `by` metres out rests on. */
export function bayRise(module: RoadJunctionModule, side: RoadSide, by: number): number {
  const half = module.section.carriagewayWidth / 2;
  return Math.max(0, carriagewayHeight(module, side * (half - by)) - carriagewayHeight(module, side * half)) + LIP * Math.min(1, by / 0.2);
}
