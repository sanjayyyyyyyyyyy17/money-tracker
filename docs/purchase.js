// The sheet for adding, changing and deleting one purchase.
let editingPurchase = null;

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

function openPurchase(expense) {
  editingPurchase = expense;
  $("purchase-form").reset();
  resetSplit();
  $("purchase-error").textContent = "";
  $("sheet-title").textContent = expense ? "Edit purchase" : "Add a purchase";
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
function deleteQuestion({ paid_cents, paid_by }) {
  if (paid_by) {
    return "Delete this purchase? What you owe stays under Coming back.";
  }
  return paid_cents
    ? "Delete this purchase? What your friends owe stays under Coming back."
    : "Delete this purchase?";
}

$("purchase-delete").onclick = () => {
  if (!confirm(deleteQuestion(editingPurchase))) return;
  applyPurchase(() => api("DELETE", `/api/expenses/${editingPurchase.id}`));
};
$("add-purchase").onclick = () => openPurchase(null);
$("sheet-close").onclick = closePurchase;
