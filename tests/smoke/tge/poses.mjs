// Fixed world-space metres for cross-version comparisons. Coast's z=0 is a shared tile edge.
// Valley rock is the central scatter rock. The root target is a generated MeadowBaseGrass_31
// instance near the valley floor at (0.521, 8.291, 0.008).
export const baselinePoses = {
  Coast: [
    { id: "overview", position: [-426, 145, 180], target: [-251, 0.917, 0] },
    { id: "walk", position: [-260, 1.881, 18], target: [-271, 1.196, -20] },
    { id: "tile-edge", position: [-264, 3.191, 4], target: [-281, -0.098, 0] },
  ],
  Valley: [
    { id: "overview", position: [193.614, 145, 90.513], target: [128.614, 22.173, 15.513] },
    { id: "rock", position: [132.614, 26.587, 20.513], target: [128.614, 22.623, 15.513] },
    { id: "roots", position: [1.921, 8.966, 1.508], target: [0.521, 8.361, 0.008] },
  ],
};
export const routeDeltaX = 60;
