// Fixed world-space metres for cross-version comparisons. The Hills tile edge is z=0.
// Valley rock is the central scatter rock. The root target is a generated MeadowBaseGrass_31
// instance near the valley floor at (0.521, 8.291, 0.008).
export const baselinePoses = {
  Hills: [
    { id: "overview", position: [-226, 145, 180], target: [0, 5, 0] },
    { id: "walk", position: [0, -3.6, 18], target: [-20, 1.2, -20] },
    { id: "tile-edge", position: [0, 0.3, 4], target: [20, -1.3, 0] },
  ],
  Valley: [
    { id: "overview", position: [193.614, 145, 90.513], target: [128.614, 22.173, 15.513] },
    { id: "rock", position: [132.614, 26.587, 20.513], target: [128.614, 22.623, 15.513] },
    { id: "roots", position: [1.921, 8.966, 1.508], target: [0.521, 8.361, 0.008] },
  ],
};
export const routeDeltaX = 60;
