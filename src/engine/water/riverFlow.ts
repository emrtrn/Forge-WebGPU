const FLOW_SMOOTH_RADIUS = 4;

function limitSpeed(ratio: number): number {
  // Match the slope of the raw ratio and of the flat caps at each join.
  if (ratio < 0.6) return 0.5 + Math.max(0, ratio - 0.4) ** 2 / 0.4;
  if (ratio > 1.7) return 1.8 - Math.max(0, 1.9 - ratio) ** 2 / 0.4;
  return ratio;
}

/** Metres the current covers at the authored speed while it runs down a chain at its local ones. */
export function riverTravel(distance: ArrayLike<number>, multiplier: ArrayLike<number>): number[] {
  const travel = [0];
  for (let i = 1; i < distance.length; i++) {
    const slowness = (1 / multiplier[i - 1]! + 1 / multiplier[i]!) / 2;
    travel.push(travel[i - 1]! + (distance[i]! - distance[i - 1]!) * slowness);
  }
  return travel;
}

/** Distances are nondecreasing arc lengths in metres along one chain. */
export function riverFlowMultipliers({ distance, area, held }: {
  distance: ArrayLike<number>;
  area: ArrayLike<number>;
  held?: ArrayLike<number | boolean>;
}): number[] {
  const count = distance.length;
  const result = new Array<number>(count).fill(1);
  const wet = (i: number) => Number.isFinite(area[i]) && area[i]! > 0;
  const sections: { area: number; length: number }[] = [];
  let totalLength = 0;
  for (let i = 0; i < count; i++) {
    if (held?.[i] || !wet(i)) continue;
    // A row represents half the distance to each adjacent row.
    const length = (distance[Math.min(i + 1, count - 1)]! - distance[Math.max(0, i - 1)]!) / 2;
    sections.push({ area: area[i]!, length });
    totalLength += length;
  }
  if (!sections.length) return result;
  sections.sort((a, b) => a.area - b.area);
  let median = 0;
  if (totalLength > 0) {
    let covered = sections[0]!.length;
    while (covered < totalLength / 2) covered += sections[++median]!.length;
  } else median = Math.floor(sections.length / 2);
  const reference = sections[median]!.area;

  const change = new Float64Array(count);
  const integral = new Float64Array(count);
  for (let first = 0; first < count;) {
    if (held?.[first]) { first++; continue; }
    let end = first + 1;
    while (end < count && !held?.[end]) end++;

    // Bridge dry rows between wet samples, extending the nearest value at either end.
    let previous = first - 1;
    for (let i = first; i < end; i++) {
      if (!wet(i)) continue;
      const value = limitSpeed(reference / area[i]!) - 1;
      const span = previous >= first ? distance[i]! - distance[previous]! : 0;
      for (let j = previous + 1; j < i; j++) {
        change[j] = span > 0 ? value + (change[previous]! - value) * (distance[i]! - distance[j]!) / span : value;
      }
      change[i] = value;
      previous = i;
    }
    if (previous >= first) change.fill(change[previous]!, previous + 1, end);

    // Integrate the piecewise linear speed over a centred 8 m window.
    for (let i = first + 1; i < end; i++) {
      integral[i] = integral[i - 1]! + (change[i - 1]! + change[i]!) * (distance[i]! - distance[i - 1]!) / 2;
    }
    const integralCursor = () => {
      let i = first;
      return (at: number): number => {
        while (i + 1 < end && distance[i + 1]! <= at) i++;
        const length = at - distance[i]!;
        if (length === 0 || i + 1 === end) return integral[i]!;
        const t = length / (distance[i + 1]! - distance[i]!);
        return integral[i]! + (change[i]! + (change[i + 1]! - change[i]!) * t / 2) * length;
      };
    };
    const before = integralCursor(), after = integralCursor();
    for (let i = first; i < end; i++) {
      const d = distance[i]!;
      const lo = Math.max(distance[first]!, d - FLOW_SMOOTH_RADIUS);
      const hi = Math.min(distance[end - 1]!, d + FLOW_SMOOTH_RADIUS);
      const average = hi > lo ? (after(hi) - before(lo)) / (hi - lo) : change[i]!;
      // Ease to the authored speed on either side of held rows.
      const toHeld = Math.min(first > 0 ? d - distance[first - 1]! : Infinity,
        end < count ? distance[end]! - d : Infinity);
      const t = Math.min(1, toHeld / FLOW_SMOOTH_RADIUS);
      const speed = 1 + average * t * t * (3 - 2 * t);
      result[i] = Math.max(0.5, Math.min(1.8, speed));
    }
    first = end;
  }
  return result;
}
