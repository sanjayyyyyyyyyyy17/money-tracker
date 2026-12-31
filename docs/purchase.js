// The sheet for adding, changing and deleting one purchase.
let editingPurchase = null;

for (const category of CATEGORIES) {
  $("purchase-categories").append(el("label", { className: "tile" },
    el("input", { type: "radio", name: "purchase-category",
      value: category }), svgIcon(category),
    el("span", { textContent: CATEGORY_NAMES[category] })));
}

// A saved split can't be changed here, so editing only says where it went.
function showPaidSplit(expense) {
  $("purchase-split").replaceChildren(...(expense.paid_cents ? [el("p",
    { className: "aside", textContent:
      `Your share of ${rupees(expense.paid_cents)}. What your friends owe ` +
      "is under Coming back." })] : []));
}

function openPurchase(expense) {
  editingPurchase = expense;
  $("purchase-form").reset();
  resetSplit();
  $("purchase-error").textContent = "";
  $("sheet-title").textContent = expense ? "Edit purchase" : "Add a purchase";
  $("purchase-save").textContent = expense ? "Save changes" : "Already paid";
  $("purchase-save").classList.toggle("primary", Boolean(expense));
  $("purchase-pay").hidden = Boolean(expense);
  showPayApp();
  $("purchase-delete").hidden = !expense;
  $("purchase-date").value = expense ? expense.date : today();
  if (expense) {
    $("purchase-amount").value = plain(expense.amount_cents)
      .replace(/\.00$/, "");
    $("purchase-note").value = expense.note;
    $("purchase-form").querySelector(`[value="${expense.category}"]`)
      .checked = true;
    showPaidSplit(expense);
  }
  $("sheet").showModal();
  if (!expense) $("purchase-amount").focus();
}

function closePurchase() {
  editingPurchase = null;
  if ($("sheet").open) $("sheet").close();
  $("purchase-form").reset();
  resetSplit();
}

// Runs one change with the buttons off, then shows the month it falls in.
async function applyPurchase(send, month) {
  const buttons = [$("purchase-save"), $("purchase-pay"),
    $("purchase-delete")];
  let done = false;
  $("purchase-error").textContent = "";
  buttons.forEach(b => { b.disabled = true; });
  try {
    await send();
    closePurchase();
    if (month) spendingMonth = month;
    await load();
    done = true;
  } catch (failure) {
    $("purchase-error").textContent = failure.message;
  }
  buttons.forEach(b => { b.disabled = false; });
  return done;
}

// The sheet's values, checked in the order the fields are filled in.
function readPurchase() {
  const body = { date: $("purchase-date").value,
    note: $("purchase-note").value.trim(),
    // People type 1,200 the way it is printed.
    amount: $("purchase-amount").value.replaceAll(",", ""),
    category: $("purchase-categories").querySelector(":checked")?.value };
  if (!editingPurchase) body.shares = splitShares();
  if (!body.amount.trim()) throw new Error("Enter an amount");
  parseAmount(body.amount);
  parseExpense(body);
  parseShares(body.shares, parseAmount(body.amount));
  return body;
}

$("purchase-form").onsubmit = event => {
  event.preventDefault();
  applyPurchase(async () => {
    const body = readPurchase();
    if (editingPurchase) {
      return api("PUT", `/api/expenses/${editingPurchase.id}`, body);
    }
    // Nothing of it was your spending: show where it went instead.
    if (!await api("POST", "/api/expenses", body)) showPanel("back");
  }, $("purchase-date").value.slice(0, 7));
};
$("purchase-delete").onclick = () => {
  if (!confirm(editingPurchase.paid_cents
    ? "Delete this purchase? What your friends owe stays under Coming back."
    : "Delete this purchase?")) return;
  applyPurchase(() => api("DELETE", `/api/expenses/${editingPurchase.id}`));
};
$("add-purchase").onclick = () => openPurchase(null);
$("sheet-close").onclick = closePurchase;
