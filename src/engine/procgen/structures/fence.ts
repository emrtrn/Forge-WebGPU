// A fence round a lot, with its gate (buildings plan PB4, §6.3): one solid from the points it runs through, its measures
// and its style. fenceLine.ts has the points and spans; each kind draws its own posts and panels.
import { dot, type Vec3 } from "../vector.ts";
import type { BuildingKit } from "../building/buildingKit.ts";
import { CORNER, fencePillars, fencePosts, spansOf, under, type FenceDraw, type FencePoint, type Panel, type Post, type Span } from "./fenceLine.ts";
import { drawGate } from "./fenceGates.ts";
import { IRON_POST, railingPanel, railingPost } from "./railingFence.ts";
import { wallPanel, wallPost, wallTops } from "./wallFence.ts";
import { woodPanel, woodPost } from "./woodFence.ts";

/**
 * Draws the fence through `points`, on the ground, in order round the lot with the lot on the left; the last span joins
 * the first point again unless it is `open`. Long panels are cut in bays.
 */
export function drawFence(draw: FenceDraw, points: readonly FencePoint[]): void {
  const { kits, style } = draw, posts = fencePosts(points, style.bay), n = posts.length;
  const spans = spansOf(posts), pillars = fencePillars(posts), tops = style.kind === "wall" ? wallTops(draw, posts) : [];
  const topOf = (i: number): number | null => (spans[(i + n) % n]!.kind === "panel" ? tops[(i + n) % n]! : null);
  const stand = (ground: BuildingKit["ground"]): void => { for (const kit of [kits.wall, kits.trim]) kit.ground = ground; };
  const as = (part: "addition" | "door", work: () => void): void => kits.wall.as(part, () => kits.trim.as(part, work));
  let u = 0;
  spans.forEach((span, i) => {
    const before = spans[(i + n - 1) % n]!, after = spans[(i + 1) % n]!;
    // A courtyard gate stands on heavy posts of its own.
    const hung = style.gate.kind === "courtyard" && (span.kind === "gate" || before.kind === "gate");
    const stands = posts[i]!.post !== false && !hung && (span.kind !== "open" || before.kind !== "open");
    if (stands) {
      stand(() => span.from[1]);
      const axis = span.kind === "open" ? before : before.kind === "open" || dot(before.along, span.along) < CORNER ? span : before;
      const post: Post = { at: span.from, axes: [axis.along, axis.out], pillar: pillars[i]!, u };
      as("addition", () => (style.kind === "wall" ? wallPost(draw, post, [topOf(i - 1), topOf(i)]) : style.kind === "railing" ? railingPost(draw, post) : woodPost(draw, post)));
    }
    stand((p) => under(span, p));
    if (span.kind === "gate") as("door", () => drawGate(draw, span));
    if (span.kind === "panel") {
      const joint = (a: Span, b: Span): Vec3 => {
        const sum: Vec3 = [a.out[0] + b.out[0], 0, a.out[2] + b.out[2]], scale = 2 / dot(sum, sum);
        return [sum[0] * scale, 0, sum[2] * scale];
      };
      const next = (i + 1) % n;
      const half = (k: number): number => (posts[k]!.post === false ? 0 : pillars[k] || style.kind !== "railing" ? style.pillar.width : IRON_POST) / 2;
      // Masonry pillars hide the ends (a garden wall has them at its ends alone); elsewhere two walls meet on the line between them.
      const covered = (k: number): boolean => pillars[k]! && style.pillar.band !== "" && style.kind !== "wall";
      const panel: Panel = {
        span, posts: [half(i), half(next)], u,
        ends: [covered(i) || before.kind !== "panel" ? span.out : joint(before, span), covered(next) || after.kind !== "panel" ? span.out : joint(span, after)],
      };
      as("addition", () => (style.kind === "wall" ? wallPanel(draw, panel, [topOf(i - 1), tops[i]!, topOf(i + 1)]) : style.kind === "railing" ? railingPanel(draw, panel) : woodPanel(draw, panel)));
    }
    u += span.length;
  });
  stand(null);
}
