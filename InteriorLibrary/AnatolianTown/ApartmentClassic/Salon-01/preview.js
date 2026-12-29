// Dimensions in metres. The opening is z=0, looking into negative z.
// The files are original source cutouts. Placement is local to this preview.
const layers = [
  ["01-back", "Arka duvar"], ["02-side", "Yan duvar"],
  ["03-floor", "Zemin"], ["04-ceiling", "Tavan"],
  ["05-far", "Vitrin ve TV"], ["06-near", "Çekyat"],
  ["07-drapes", "Fon perde"], ["08-sheer", "Tül"]
];
const el = id => document.getElementById(id);
for (const [file, title] of layers) {
  const a = document.createElement("a"), image = new Image();
  image.src = a.href = file + ".png";
  image.alt = "";
  a.append(image, title);
  el("layers").append(a);
}
const frame = el("frame");
const planes = [0, 1, 1, 2, 3, 4, 5, 6, 7].map(i => {
  const image = new Image();
  image.src = layers[i][0] + ".png";
  image.alt = "";
  frame.append(image);
  return image;
});
let aperture = false;
function draw() {
  const scale = frame.clientWidth / (aperture ? 1.9 : 3.8);
  const dist = Number(el("z").value);
  const shiftX = Number(el("x").value) * .006;
  const shiftY = Number(el("y").value) * .004;
  const px = n => n * scale + "px";
  frame.style.perspective = px(dist);
  frame.style.perspectiveOrigin = (frame.clientWidth/2 - shiftX * dist * scale) + "px " +
    (frame.clientHeight/2 - shiftY * dist * scale) + "px";
  function plane(i, left, top, depth, width, height, rotate = "") {
    const css = planes[i].style;
    css.width = px(width);
    css.height = px(height);
    css.transform = "translate3d(" + px(left) + "," + px(top) + "," + px(-depth) + ") " + rotate;
  }
  // One side texture reused on opposite walls. Slight overlaps hide subpixel seams.
  plane(0, -2.01, -1.41, 3.8, 4.02, 2.82);
  plane(1, -2, -1.41, 0, 3.81, 2.82, "rotateY(90deg)");
  plane(2, 2, -1.41, 3.81, 3.81, 2.82, "rotateY(-90deg)");
  plane(3, -2.01, 1.4, 3.81, 4.02, 3.81, "rotateX(90deg)");
  plane(4, -2.01, -1.4, 3.81, 4.02, 3.81, "rotateX(90deg)");
  plane(5, -2.08, -1.02, 2.65, 2.42, 2.42);
  plane(6, -.12, .39, 1.15, 2.10, 1.05);
  // Limit the movement of the cloth to keep both outer edges outside the opening.
  function curtain(i, depth, margin) {
    const w = .95 * (1 + depth/dist) + margin;
    const h = .7 * (1 + depth/dist) + margin;
    const offset = s => Math.max(-margin + .01, Math.min(margin - .01, s * depth));
    plane(i, -w + offset(shiftX), -h + offset(shiftY), depth, w*2, h*2);
  }
  curtain(7, .24, .055);
  curtain(8, .12, .03);
  planes[8].style.opacity = el("opacity").value / 100;
  el("opacity").disabled = !el("sheer").checked;
  ["far", "near", "drapes", "sheer"].forEach((id, n) => {
    planes[n + 5].hidden = !el(id).checked;
  });
}
function mode(isWindow) {
  aperture = isWindow;
  el("room").setAttribute("aria-pressed", !isWindow);
  el("window").setAttribute("aria-pressed", isWindow);
  el("drapes").checked = el("sheer").checked = isWindow;
  el("z").value = isWindow ? 3.5 : 6;
  el("x").value = el("y").value = 0;
  draw();
}
for (const input of document.querySelectorAll("input")) {
  input.oninput = () => {
    if (!aperture && (input.id === "drapes" || input.id === "sheer")) {
      const drapes = el("drapes").checked, sheer = el("sheer").checked;
      mode(true);
      el("drapes").checked = drapes;
      el("sheer").checked = sheer;
    }
    draw();
  };
}
el("room").onclick = () => mode(false);
el("window").onclick = () => mode(true);
el("reset").onclick = () => {
  el("far").checked = el("near").checked = true;
  el("opacity").value = 21;
  mode(false);
};
let start;
frame.onpointerdown = e => {
  frame.setPointerCapture(e.pointerId);
  start = [e.clientX, e.clientY, +el("x").value, +el("y").value];
};
frame.onpointermove = e => {
  if (!frame.hasPointerCapture(e.pointerId)) return;
  el("x").value = start[2] - (e.clientX - start[0]) / frame.clientWidth * 200;
  el("y").value = start[3] - (e.clientY - start[1]) / frame.clientHeight * 200;
  draw();
};
new ResizeObserver(draw).observe(frame);
draw();
