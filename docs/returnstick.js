// The stick on the Coming back screen: a tally stick split along its length.
// The part that has come back is closed; the rest still stands open.
const RETURN_STICK = { width: 350, height: 82, left: 14, right: 338,
  open: 32, seam: 48, half: 26, notch: 9, every: 36, least: 24 };

function returnMarks(x0, x1) {
  const { every, notch } = RETURN_STICK;
  const room = x1 - x0;
  const count = Math.max(Math.floor(room / every), room > notch * 3 ? 1 : 0);
  return Array.from({ length: count },
    (_, i) => x0 + (i + .5) * room / count);
}

// One half from x0 to x1. Its notched edge lies on y; side is 1 for the half
// below the seam and -1 for the one above. The stick's own end is rounded.
function stickHalf(name, marks, x0, x1, y, side) {
  const { left, half, notch } = RETURN_STICK;
  const back = y + side * half;
  const edge = marks.filter(x => x > x0 && x < x1)
    .map(x => `H${x - notch}L${x} ${y + side * notch}L${x + notch} ${y}`);
  const end = x0 === left
    ? `C${x0 - 7} ${back} ${x0 - 10} ${y + side * half / 2} ${x0 - 10} ${y}`
    : `V${y}`;
  return svgNode("path", { class: name,
    d: `M${x0} ${y}${edge.join("")}H${x1}V${back}H${x0}${end}Z` });
}

function drawReturnStick(returned, total) {
  const { width, height, left, right, open, seam, least } = RETURN_STICK;
  const room = right - left;
  const part = total ? returned / total : 0;
  // A little of each part always shows, unless it is all or nothing.
  const cut = part <= 0 ? left : part >= 1 ? right
    : left + Math.min(Math.max(part * room, least), room - least);
  const marks = [...returnMarks(left, cut), ...returnMarks(cut, right)];
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`,
    role: "img", "aria-label":
    `${rupees(returned)} of ${rupees(total)} has come back` });
  svg.append(stickHalf("past", marks, left, right, seam, 1));
  if (cut > left) svg.append(stickHalf("past", marks, left, cut, seam, -1));
  if (cut < right) svg.append(stickHalf("out", marks, cut, right, open, -1));
  return svg;
}
