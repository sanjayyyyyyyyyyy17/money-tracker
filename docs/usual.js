// Quick add on the Spending screen, and the loading of all three plans.
function usualButton(item) {
  return el("button", { type: "button",
    onclick: () => openPurchase(null, { ...item, date: today() }) },
  svgIcon(item.category),
  el("span", { className: "name",
    textContent: item.note || CATEGORY_NAMES[item.category] }),
  el("span", { className: "sum",
    textContent: rupees(item.amount_cents) }));
}

function renderUsual(usual) {
  const current = spendingData.month === today().slice(0, 7);
  $("month-usual").replaceChildren(...(current && usual.length ? [
    el("h3", { className: "day" },
      el("span", { textContent: "Your usual" })),
    el("div", { className: "usual" }, ...usual.map(usualButton))] : []));
}

// Runs after loadSpending, whose month the limit and usual blocks follow.
async function loadPlans() {
  const [limits, { repeats }, { usual }] = await Promise.all([
    api("GET", "/api/limits"), api("GET", "/api/repeats"),
    api("GET", "/api/usual")]);
  if (!dataKey || !spendingData) return;
  renderLimits(limits);
  renderRepeats(repeats);
  renderUsual(usual);
}
