// The month's limit as a thin stick: filled as far as you have spent, with
// a notch at today. Filled past the notch means faster than the month.
const LIMIT_STICK = { width: 350, height: 38, left: 14, right: 338, top: 12,
  bottom: 34, notch: 9 };

// The stick's outline from x0 to x1, with the notches that fall inside.
function stickPart(name, x0, x1, notches) {
  const { left, top, bottom, notch } = LIMIT_STICK;
  const depth = x => Math.max(0,
    ...notches.map(n => notch - Math.abs(x - n)));
  const corners = [x0,
    ...notches.flatMap(n => [n - notch, n, n + notch]), x1]
    .filter(x => x >= x0 && x <= x1).sort((a, b) => a - b)
    .map(x => `L${x.toFixed(1)} ${(top + depth(x)).toFixed(1)}`);
  const start = x0 === left
    ? `M${left} ${bottom}C${left - 12} ${bottom} ${left - 12} ${top} ` +
      `${left} ${top}` : `M${x0.toFixed(1)} ${bottom}`;
  return svgNode("path", { class: name,
    d: `${start}${corners.join("")}V${bottom}Z` });
}

function drawLimitStick(spent, limit, day, days) {
  const { width, height, left, right, notch } = LIMIT_STICK;
  const room = right - left;
  // Past the limit the whole stick is what was spent.
  const full = Math.max(spent, limit);
  const at = cents => left + cents / full * room;
  // Kept clear of both ends, so that the notch is always whole.
  const today = Math.min(Math.max(at(limit * day / days), left + notch),
    right - notch);
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`,
    role: "img", "aria-label": `${rupees(spent)} of ${rupees(limit)} ` +
    `spent, day ${day} of ${days}` });
  if (spent > 0) {
    svg.append(stickPart("past", left, at(Math.min(spent, limit)), [today]));
  }
  if (spent > limit) svg.append(stickPart("over", at(limit), right, [today]));
  svg.append(stickPart("edge", left, right, [today]));
  return svg;
}

// A goal's stick: filled as far as you have saved, notched at each quarter.
function drawGoalStick(saved, target) {
  const { width, height, left, right } = LIMIT_STICK;
  const room = right - left;
  const notches = [1, 2, 3].map(quarter => left + room * quarter / 4);
  const svg = svgNode("svg", { viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": `${rupees(saved)} of ${rupees(target)} saved` });
  if (saved >= target) {
    svg.append(stickPart("done", left, right, notches));
  } else if (saved > 0) {
    // Kept clear of both ends, so that a part always reads as a part.
    const filled = Math.min(Math.max(saved / target * room, 8), room - 8);
    svg.append(stickPart("past", left, left + filled, notches));
  }
  svg.append(stickPart("edge", left, right, notches));
  return svg;
}
