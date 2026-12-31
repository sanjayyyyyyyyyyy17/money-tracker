// Drawing with SVG nodes, shared by the app and the payment page.
function svgNode(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }
  return node;
}

function svgIcon(name) {
  const svg = svgNode("svg",
    { viewBox: "0 0 24 24", "aria-hidden": "true", class: "glyph" });
  svg.append(svgNode("path", { d: ICONS[name] }));
  return svg;
}
