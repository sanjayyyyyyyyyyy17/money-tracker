const CURRENCY = "INR";
const formatter = new Intl.NumberFormat("en-IN",
  { style: "currency", currency: CURRENCY });
const state = { entries: [] };
const $ = id => document.getElementById(id);
const money = cents => formatter.format(cents / 100);

// Text is only ever added as text nodes, so user input is never parsed.
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function svgIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "glyph");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

function today() {
  const d = new Date();
  const two = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// A total in the display face, smaller as it gets longer.
function showTotal(node, cents) {
  const total = rupees(cents);
  node.textContent = total;
  node.classList.toggle("long", total.length > 9);
  node.classList.toggle("longer", total.length > 12);
}

// The amount at the top of a sheet, never larger than the page's own total.
function sheetTotal(cents, node = el("p", { className: "total" })) {
  showTotal(node, cents);
  node.classList.add("long");
  return node;
}

// A row that opens something: icon, title with a detail under it, and a sum.
function iconLine(icon, title, detail, sum, onclick) {
  return el("button", { type: "button", className: "line", onclick },
    svgIcon(icon),
    el("span", { className: "what" },
      el("span", { textContent: title }),
      ...(detail ? [el("small", { textContent: detail })] : [])),
    el("span", { className: "sum", textContent: sum }));
}

// The same row with an arrow, where there is more to do behind it.
function openLine(...row) {
  const line = iconLine(...row);
  line.classList.add("opens");
  line.append(svgIcon("next"));
  return line;
}

async function load() {
  if (!dataKey) return;
  try {
    const data = await api("GET", "/api/entries");
    const { people } = await api("GET", "/api/people");
    if (!dataKey) return;
    state.entries = data.entries;
    dropOldUndo();
    renderBack(data, people);
    refreshPerson(people);
    refreshEntry();
    renderBackupStatus();
    renderUpi();
    await loadSpending();
    await loadPlans();
    await loadWaiting();
    $("banner").textContent = "";
  } catch (failure) {
    $("banner").textContent = "Could not load: " + failure.message;
  }
}

function showPanel(name) {
  for (const button of $("nav").children) {
    const on = button.dataset.panel === name;
    $(`panel-${button.dataset.panel}`).hidden = !on;
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}

for (const button of $("nav").children) {
  button.onclick = () => showPanel(button.dataset.panel);
}
for (const node of document.querySelectorAll("[data-icon]")) {
  node.prepend(svgIcon(node.dataset.icon));
}
const symbol = svgIcon("lock");
symbol.setAttribute("viewBox", "10 4 44 56");
symbol.setAttribute("class", "symbol");
symbol.firstChild.setAttribute("d", SYMBOL);
$("brand").prepend(symbol);
showPanel("spending");

navigator.storage?.persist?.()?.catch(() => {});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js");
}
