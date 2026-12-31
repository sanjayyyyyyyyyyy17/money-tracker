// The Spending screen: one month, its stick of notches, and its purchases.
const CATEGORY_NAMES = { food: "Food", groceries: "Groceries",
  travel: "Travel", home: "Home", bills: "Bills", shopping: "Shopping",
  health: "Health", fun: "Fun", other: "Other" };
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday",
  "Friday", "Saturday"];
const STICK = { width: 350, left: 14, right: 338, first: 34, last: 308,
  top: 4, bottom: 48, shallow: 5, deep: 24 };
let spendingMonth = today().slice(0, 7);
let categoryFilter = null;
let spendingData = null;

const whole = new Intl.NumberFormat("en-IN", { style: "currency",
  currency: CURRENCY, maximumFractionDigits: 0 });
const rupees = cents =>
  cents % 100 ? money(cents) : whole.format(cents / 100);
const monthOnly = month => MONTHS[Number(month.slice(5)) - 1];
const daysIn = month => new Date(Date.UTC(Number(month.slice(0, 4)),
  Number(month.slice(5)), 0)).getUTCDate();

function monthAfter(month) {
  const [year, number] = month.split("-").map(Number);
  return number === 12 ? `${String(year + 1).padStart(4, "0")}-01`
    : `${month.slice(0, 5)}${String(number + 1).padStart(2, "0")}`;
}

function dayName(date) {
  const now = today();
  if (date === now) return "Today";
  const at = new Date(date + "T00:00:00Z");
  if (Date.parse(now) - at.getTime() === DAY_MS) return "Yesterday";
  return `${WEEKDAYS[at.getUTCDay()]} ${Number(date.slice(8))}`;
}

function svgNode(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }
  return node;
}

function dayTotals(data) {
  const days = Array(daysIn(data.month)).fill(0);
  for (const e of data.expenses) {
    days[Number(e.date.slice(8)) - 1] += e.amount_cents;
  }
  return days;
}

// The top edge of the stick from x0 to x1: 45 degree notches, merged where
// neighbouring days overlap.
function notchedEdge(notches, x0, x1) {
  const depth = x => notches.reduce(
    (most, n) => Math.max(most, n.depth - Math.abs(x - n.x)), 0);
  const points = [];
  for (let x = x0; x < x1; x += .5) points.push([x, STICK.top + depth(x)]);
  points.push([x1, STICK.top + depth(x1)]);
  return points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L");
}

function stickLabel(data, days) {
  const spent = days.filter(Boolean).length;
  if (!spent) return `No purchases in ${monthOnly(data.month)}`;
  const most = Math.max(...days);
  return `Purchases on ${spent} of ${days.length} days. The most was ` +
    `${rupees(most)} on ${days.indexOf(most) + 1} ${monthOnly(data.month)}.`;
}

function drawStick(data) {
  const { width, left, right, first, last, top, bottom, shallow, deep } =
    STICK;
  const days = dayTotals(data);
  const step = (last - first) / days.length;
  const at = day => first + (day - .5) * step;
  const most = Math.max(...days);
  const notches = days.map((cents, i) => ({ x: at(i + 1), depth: cents
    ? shallow + (deep - shallow) * Math.sqrt(cents / most) : 0 }))
    .filter(n => n.depth);
  const now = today();
  const passed = data.month < now.slice(0, 7) ? days.length
    : data.month > now.slice(0, 7) ? 0 : Number(now.slice(8));
  const split = passed === days.length ? right : first + passed * step;
  const middle = (top + bottom) / 2;
  const start = `M${left} ${bottom}C2 ${bottom} 2 ${top} ${left} ${top}`;
  const svg = svgNode("svg", { viewBox: `0 0 ${width} 72`, role: "img",
    "aria-label": stickLabel(data, days) });
  if (passed) {
    svg.append(svgNode("path", { class: "past", d: start +
      `L${notchedEdge(notches, left, split)}L${split} ${bottom}Z` }));
  }
  svg.append(
    svgNode("path", { class: "edge", d: start +
      `L${notchedEdge(notches, left, right)}` +
      `M${left} ${bottom}H${right}` }),
    svgNode("ellipse", { class: "end", cx: right, cy: middle, rx: 10,
      ry: (bottom - top) / 2 }),
    svgNode("ellipse", { class: "edge", cx: right, cy: middle, rx: 4,
      ry: 9 }));
  for (const day of [1, 8, 15, 22, 29]) {
    if (day > days.length) continue;
    const label = svgNode("text", { x: at(day), y: 67 });
    label.textContent = day;
    svg.append(label);
  }
  return svg;
}

function categoryRow(row, data) {
  const on = categoryFilter === row.category;
  const bar = el("span", { className: "bar" }, el("span", {}));
  bar.firstChild.style.width =
    `${row.total_cents / data.by_category[0].total_cents * 100}%`;
  const button = el("button", { type: "button", className: "line",
    onclick: () => {
      categoryFilter = on ? null : row.category;
      renderSpending(spendingData);
      $("month-categories").querySelector(
        `[data-category="${row.category}"]`)?.focus();
    } },
  svgIcon(row.category),
  el("span", { className: "what" },
    el("span", { textContent: CATEGORY_NAMES[row.category] }),
    el("small", { textContent: row.count === 1 ? "1 purchase"
      : `${row.count} purchases` })),
  el("span", { className: "sum", textContent: rupees(row.total_cents) }),
  bar);
  button.setAttribute("aria-pressed", on);
  button.dataset.category = row.category;
  return button;
}

function moneyLine(row, detail, onclick) {
  return el("button", { type: "button", className: "line", onclick },
    svgIcon(row.category),
    el("span", { className: "what" },
      el("span", { textContent: row.note || CATEGORY_NAMES[row.category] }),
      ...(detail ? [el("small", { textContent: detail })] : [])),
    el("span", { className: "sum", textContent: rupees(row.amount_cents) }));
}

// The category is already the title of a purchase without a note.
function purchaseDetail({ category, note, paid_cents }) {
  const name = note ? CATEGORY_NAMES[category] : "";
  if (!paid_cents) return name;
  const share = `your share of ${rupees(paid_cents)}`;
  return name ? `${name}, ${share}` : "Y" + share.slice(1);
}

const purchaseRow = expense => moneyLine(expense, purchaseDetail(expense),
  () => openPurchase(expense));

function purchaseDays(expenses) {
  const days = new Map();
  for (const e of expenses) {
    days.set(e.date, [...(days.get(e.date) ?? []), e]);
  }
  return [...days].flatMap(([date, rows]) => [
    el("h3", { className: "day" }, el("span", { textContent: dayName(date) }),
      // One purchase already shows the day's total in its own row.
      ...(rows.length > 1 ? [el("span",
        { textContent: rupees(spentTotal(rows)) })] : [])),
    ...rows.map(purchaseRow)]);
}

function emptyMonth(data) {
  const now = data.month === today().slice(0, 7);
  return el("div", { className: "empty" },
    el("img", { src: "./art/spending.svg?v=6", alt: "" }),
    el("h2", { textContent: `Nothing spent in ${monthOnly(data.month)}` }),
    el("p", { textContent: now
      ? "Each purchase you add cuts a notch in this month\u2019s stick."
      : "No purchases are recorded for this month." }));
}

function renderSpending(data) {
  spendingData = data;
  const current = today().slice(0, 7);
  const before = monthOnly(data.previous_month);
  if (!data.by_category.some(c => c.category === categoryFilter)) {
    categoryFilter = null;
  }
  $("month-name").textContent =
    `${monthOnly(data.month)} ${data.month.slice(0, 4)}`;
  $("month-next").disabled = data.month >= current;
  const total = rupees(data.total_cents);
  $("month-total").textContent = total;
  $("month-total").classList.toggle("long", total.length > 9);
  $("month-total").classList.toggle("longer", total.length > 13);
  $("month-compare").textContent = data.previous_total_cents
    ? `${before} came to ${rupees(data.previous_total_cents)}`
    : `Nothing recorded in ${before}`;
  $("month-stick").hidden = !data.count;
  $("month-stick").replaceChildren(drawStick(data), el("figcaption",
    { textContent: "Each notch is a day you spent. Deeper means more." }));
  $("month-categories").replaceChildren(...(data.count ? [
    el("h2", { textContent: "Where it went" }),
    ...data.by_category.map(row => categoryRow(row, data))]
    : [emptyMonth(data)]));
  const shown = data.expenses.filter(
    e => !categoryFilter || e.category === categoryFilter);
  const head = el("div", { className: "list-head" }, el("h2", { textContent:
    categoryFilter ? CATEGORY_NAMES[categoryFilter] : "Purchases" }));
  if (categoryFilter) {
    head.append(el("button", { type: "button", className: "link",
      textContent: "Show all", onclick: () => {
        categoryFilter = null;
        renderSpending(spendingData);
      } }));
  }
  $("month-purchases").replaceChildren(
    ...(data.count ? [head, ...purchaseDays(shown)] : []));
}

async function loadSpending() {
  const data = await api("GET", `/api/expenses?month=${spendingMonth}`);
  if (dataKey) renderSpending(data);
}

async function showMonth(month) {
  spendingMonth = month;
  try {
    await loadSpending();
  } catch (failure) {
    $("banner").textContent = "Could not load: " + failure.message;
  }
}

// Called when the app locks: no figure or note may stay in the page.
function clearSpending() {
  closePurchase();
  clearPayments();
  spendingData = null;
  categoryFilter = null;
  spendingMonth = today().slice(0, 7);
  for (const id of ["month-name", "month-total", "month-compare",
    "month-stick", "month-categories", "month-purchases"]) {
    $(id).replaceChildren();
  }
  showPanel("spending");
}

$("month-previous").onclick = () => showMonth(monthBefore(spendingMonth));
$("month-next").onclick = () => showMonth(monthAfter(spendingMonth));
