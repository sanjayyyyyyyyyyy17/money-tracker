// The sheet for adding, changing and deleting one purchase.
let editingPurchase = null;
// Set when the new purchase pays a repeating one.
let purchaseRepeatId = null;

for (const category of CATEGORIES) {
  $("purchase-categories").append(el("label", { className: "tile" },
    el("input", { type: "radio", name: "purchase-category",
      value: category }), svgIcon(category),
    el("span", { textContent: CATEGORY_NAMES[category] })));
}

// A saved split or payer can't be changed here, so editing only says where
// it went.
function showPaidSplit({ paid_cents, paid_by }) {
  const text = paid_by ? `${paid_by} paid. What you owe is under Coming back.`
    : paid_cents ? `Your share of ${rupees(paid_cents)}. What your friends ` +
      "owe is under Coming back." : "";
  $("purchase-split").replaceChildren(...(text ? [asideLine(text)] : []));
}

// A new purchase filled in from a usual or repeating one.
function fillPurchase({ category, amount_cents, note, date }) {
  $("purchase-amount").value = typedAmount(amount_cents);
  $("purchase-date").value = date;
  $("purchase-note").value = note;
  $("purchase-form").querySelector(`[value="${category}"]`).checked = true;
}

function openPurchase(expense, preset) {
  editingPurchase = expense;
  const filled = expense ?? preset;
  purchaseRepeatId = expense ? null : preset?.repeat_id ?? null;
  $("purchase-form").reset();
  resetSplit();
  $("purchase-error").textContent = "";
  $("sheet-title").textContent = expense ? "Edit purchase" : "Add a purchase";
  showPayApp();
  $("purchase-delete").hidden = !expense;
  $("purchase-repeat").hidden = Boolean(expense || purchaseRepeatId);
  $("purchase-date").value = today();
  if (filled) fillPurchase(filled);
  if (expense) showPaidSplit(expense);
  $("sheet").showModal();
  if (!filled) $("purchase-amount").focus();
}

function closePurchase() {
  editingPurchase = null;
  purchaseRepeatId = null;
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
    category: $("purchase-categories").querySelector(":checked")?.value,
    every: $("purchase-every").value };
  if (purchaseRepeatId) body.repeat_id = purchaseRepeatId;
  const payer = $("paid-by");
  if (!editingPurchase) {
    body.shares = splitShares();
    if (payer) body.paid_by = payer.value.trim();
  }
  if (!body.amount.trim()) throw new Error("Enter an amount");
  parseAmount(body.amount);
  parseExpense(body);
  parseShares(body.shares, parseAmount(body.amount));
  if (payer && !body.paid_by) throw new Error("Enter who paid");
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

// Says what goes with the purchase, or stays when it can't be told apart.
function deleteQuestion({ id, paid_cents, paid_by }) {
  const ask = "Delete this purchase?";
  const rows = entriesOf(store, findRow(store.expenses, id));
  if (!rows.length) {
    if (!paid_by && !paid_cents) return ask;
    return `${ask} Anything ${paid_by ? "you owe" : "your friends owe"} ` +
      "for it stays under Coming back.";
  }
  const names = rows.map(r => `${r.name} ${rupees(r.amount_cents)}`);
  const back = rows.reduce((sum, r) => sum + entryJson(store, r).repaid_cents,
    0);
  return `${ask} ${paid_by ? "What you owe" : "What your friends owe"} for ` +
    `it is deleted too: ${names.join(", ")}.` +
    (back ? ` ${rupees(back)} of that was already paid back.` : "");
}

$("purchase-delete").onclick = () => {
  if (!confirm(deleteQuestion(editingPurchase))) return;
  applyPurchase(() => api("DELETE", `/api/expenses/${editingPurchase.id}`));
};
$("add-purchase").onclick = () => openPurchase(null);
$("sheet-close").onclick = closePurchase;
closeOnOutsideTap($("sheet"), closePurchase);
