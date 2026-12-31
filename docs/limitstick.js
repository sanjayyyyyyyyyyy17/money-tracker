// The month's limit as a thin stick: filled as far as you have spent, with
// a notch at today. Filled past the notch means faster than the month.
const LIMIT_STICK = { width: 350, height: 38, left: 14, right: 338, top: 12,
  bottom: 34, notch: 9 };

// The stick's outline from x0 to x1, with the notch when it falls inside.
function limitPart(name, x0, x1, today) {
  const { left, top, bottom, notch } = LIMIT_STICK;
  const depth = x => Math.max(notch - Math.abs(x - today), 0);
  const corners = [x0, today - notch, today, today + notch, x1]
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
    svg.append(limitPart("past", left, at(Math.min(spent, limit)), today));
  }
  if (spent > limit) svg.append(limitPart("over", at(limit), right, today));
  svg.append(limitPart("edge", left, right, today));
  return svg;
}
