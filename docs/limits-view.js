// Monthly limits: the block under the total, and the sheet that sets them.
const limitSheet = makeSheet("limit-sheet");
let planLimits = null;

// The small text of a category row, with what its limit leaves.
function categoryDetail({ category, count, total_cents }, { month }) {
  const bought = count === 1 ? "1 purchase" : `${count} purchases`;
  const limit = month === today().slice(0, 7)
    ? planLimits?.by_category[category] : undefined;
  if (!limit) return bought;
  const left = limit - total_cents;
  return left >= 0 ? `${bought}, ${rupees(left)} left of ${rupees(limit)}`
    : `${bought}, ${rupees(-left)} over ${rupees(limit)}`;
}

function limitText(spent, limit, toGo) {
  if (spent > limit) {
    return `${rupees(spent - limit)} over your ${rupees(limit)} limit`;
  }
  if (spent === limit) return `Your ${rupees(limit)} limit is reached`;
  const days = toGo === 0 ? "last day"
    : toGo === 1 ? "1 day to go" : `${toGo} days to go`;
  return `${rupees(limit - spent)} left of ${rupees(limit)}, ${days}`;
}

function limitBlock({ month, total_cents: spent }) {
  if (month !== today().slice(0, 7)) return [];
  const { total_cents: limit, by_category } = planLimits;
  const link = el("button", { type: "button", className: "link",
    textContent: limit ? "Change" : Object.keys(by_category).length
      ? "Change limits" : "Set a monthly limit",
    onclick: openLimits });
  if (!limit) return [link];
  const day = Number(today().slice(8));
  const days = daysIn(month);
  link.setAttribute("aria-label", "Change limits");
  return [drawLimitStick(spent, limit, day, days),
    el("div", { className: "limit-line" },
      asideLine(limitText(spent, limit, days - day)), link)];
}

// The category rows carry limits too, so they are drawn again.
function renderLimits(limits) {
  planLimits = limits;
  renderSpending(spendingData);
  $("month-limit").replaceChildren(...limitBlock(spendingData));
}

function limitRow(category, cents) {
  const input = el("input", { type: "text", inputMode: "decimal",
    autocomplete: "off", value: cents ? typedAmount(cents) : "" });
  input.setAttribute("aria-label", `${CATEGORY_NAMES[category]} limit`);
  const node = el("label", { className: "limit-row" }, svgIcon(category),
    el("span", { textContent: CATEGORY_NAMES[category] }), input);
  return { category, node, input };
}

// The box as typed, checked here so the error can say which box it is.
function limitValue(input, box) {
  const text = input.value.replaceAll(",", "").trim();
  if (!text) return "";
  try {
    parseAmount(text);
  } catch (failure) {
    throw new Error(box ? `${box}: ${failure.message}` : failure.message);
  }
  return text;
}

async function saveLimits(total, rows) {
  await api("PUT", "/api/limits", { total: limitValue(total),
    by_category: Object.fromEntries(rows.map(r =>
      [r.category, limitValue(r.input, CATEGORY_NAMES[r.category])])) });
  limitSheet.close();
  await load();
}

function openLimits() {
  const { total_cents, by_category } = planLimits;
  const total = amountField(
    total_cents ? typedAmount(total_cents) : "", "For everything");
  const rows = CATEGORIES.map(c => limitRow(c, by_category[c]));
  const error = errorLine();
  const save = el("button",
    { className: "primary wide", textContent: "Save limits" });
  const form = el("form", { noValidate: true }, total.node,
    el("details", { open: Object.keys(by_category).length > 0 },
      el("summary", { textContent: "By category" }),
      ...rows.map(r => r.node)),
    asideLine("Leave a box empty for no limit."), error, save);
  form.onsubmit = event => {
    event.preventDefault();
    runSheetAction([save], error,
      () => saveLimits(total.node.querySelector("input"), rows));
  };
  limitSheet.title.textContent = "Monthly limits";
  limitSheet.body.replaceChildren(form);
  limitSheet.open();
}
