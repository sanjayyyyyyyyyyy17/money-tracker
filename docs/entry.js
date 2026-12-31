// One entry's sheet, and the form that adds or edits an entry.
const ENTRY_KINDS = [["loan", "I lent", "money-lent"],
  ["debt", "I owe", "owed"], ["investment", "I invested", "investment"]];
const entrySheet = makeSheet("entry-sheet");
const formSheet = makeSheet("form-sheet");
let shownEntry = null;

// Asks first, deletes, then shows what is left.
function deleteLink(question, url, error, className = "link") {
  const button = el("button", { type: "button", className,
    textContent: "Delete", onclick: () => {
      if (!confirm(question)) return;
      runSheetAction([button], error, async () => {
        await api("DELETE", url);
        await load();
      });
    } });
  return button;
}

function returnRows(entry, error) {
  if (!entry.repayments.length) return [];
  const debt = entry.kind === "debt";
  const question = debt ? "Delete this payment?" : "Delete this return?";
  return [el("h3", { className: "day",
    textContent: debt ? "Payments" : "Returns" }),
  ...entry.repayments.map(r => el("div", { className: "return" },
    el("span", { className: "what" },
      el("span", { textContent: shortDate(r.date) }),
      ...(r.note ? [el("small", { textContent: r.note })] : [])),
    el("span", { className: "sum", textContent: rupees(r.amount_cents) }),
    deleteLink(question, `/api/repayments/${r.id}`, error)))];
}

function entryStanding({ kind, status, amount_cents }) {
  const debt = kind === "debt";
  if (status === "settled") return debt ? "All paid back" : "All back";
  return `Still to ${debt ? "pay" : "come"} back, of ${rupees(amount_cents)}`;
}

function recordFor(entry) {
  openPayment({
    title: entry.kind === "debt" ? "Record a payment" : "Record a return",
    fill_cents: entry.plan?.next?.left_cents ?? entry.outstanding_cents,
    send: values =>
      api("POST", `/api/entries/${entry.id}/repayments`, values) });
}

function deleteEntryQuestion({ kind, name, amount_cents, repayments }) {
  const what = { loan: "you lent", debt: "you owe", investment: "in" }[kind];
  return `Delete the ${rupees(amount_cents)} ${what} ${name}?` +
    (repayments.length ? " What was paid back on it is deleted too." : "");
}

// What can be changed about one entry, shown wherever it stands alone.
function entryActions(entry, error) {
  const { id, kind, status } = entry;
  const button = (textContent, onclick) =>
    el("button", { type: "button", textContent, onclick });
  return el("div", { className: "entry-actions" },
    button("Edit", () => openEntryForm(entry)),
    ...(status === "open" && kind !== "investment"
      ? [button("Installments", () => openPlan(entry))] : []),
    deleteLink(deleteEntryQuestion(entry), `/api/entries/${id}`, error,
      "danger-text"));
}

function renderEntry(entry) {
  const { kind, name, date, status, plan } = entry;
  const investment = kind === "investment";
  const open = status === "open";
  const error = errorLine();
  const record = open ? [el("button", { type: "button",
    className: "primary wide", textContent:
      kind === "debt" ? "Record a payment" : "Record a return",
    onclick: () => recordFor(entry) })] : [];
  entrySheet.title.textContent = entryTitle(entry);
  entrySheet.body.replaceChildren(
    sheetTotal(open ? entry.outstanding_cents : entry.amount_cents),
    asideLine(entryStanding(entry)),
    asideLine(investment ? shortDate(date) : `${shortDate(date)}, ${name}`),
    ...(plan?.next ? [asideLine(nextText(plan))] : []),
    error, ...record, entryActions(entry, error),
    ...(plan ? [installmentList(plan)] : []), ...returnRows(entry, error));
}

function openEntry(id) {
  shownEntry = id;
  renderEntry(state.entries.find(e => e.id === id));
  entrySheet.open();
}

function refreshEntry() {
  if (!entrySheet.dialog.open) return;
  const entry = state.entries.find(e => e.id === shownEntry);
  if (entry) redraw(entrySheet, () => renderEntry(entry));
  else entrySheet.close();
}

// The three kinds as tiles, and the name field that follows the choice.
function kindAndName(kind, value, changed) {
  const input = el("input", { type: "text", maxLength: 100,
    enterKeyHint: "done", autocomplete: "off", value });
  const caption = el("span", {});
  let chosen = kind;
  const show = () => {
    const investment = chosen === "investment";
    caption.textContent = investment ? "Investment name" : "Friend's name";
    if (investment) input.removeAttribute("list");
    else input.setAttribute("list", "people-names");
  };
  const tiles = ENTRY_KINDS.map(([id, text, icon]) => el("label",
    { className: "tile" },
    el("input", { type: "radio", name: "entry-kind", value: id,
      checked: id === kind, onchange: () => {
        chosen = id;
        show();
        changed(id);
      } }),
    svgIcon(icon), el("span", { textContent: text })));
  show();
  return { tiles: el("fieldset", {}, ...tiles), input,
    label: el("label", {}, caption, input), kind: () => chosen };
}

function openEntryForm(entry) {
  const amount = amountField(entry ? typedAmount(entry.amount_cents) : "");
  // Installments are offered for new money lent or owed.
  const plan = entry ? null : planOption(
    () => typedCents(amount.node.querySelector("input")));
  amount.node.addEventListener("input", () => plan?.refresh());
  const who = kindAndName(entry ? entry.kind : "loan",
    entry ? entry.name : "", kind => plan?.allow(kind !== "investment"));
  const { node, date, note } = dateAndNote(entry ? entry.date : today(),
    entry ? entry.note : "");
  const error = errorLine();
  const save = el("button",
    { className: "primary wide", textContent: "Save" });
  const form = el("form", { noValidate: true }, amount.node, who.tiles,
    who.label, node, ...(plan ? [plan.node] : []), error, save);
  form.onsubmit = event => {
    event.preventDefault();
    runSheetAction([save], error, async () => {
      const text = amount.read();
      parseAmount(text);
      const body = { kind: who.kind(), name: who.input.value, amount: text,
        date: date.value, note: note.value.trim() };
      const fields = plan?.fields();
      if (fields) {
        // The entry's own mistakes are reported before the plan's.
        parseEntry(body);
        body.plan = fields.read();
      }
      if (entry) await api("PUT", `/api/entries/${entry.id}`, body);
      else await api("POST", "/api/entries", body);
      formSheet.close();
      await load();
    });
  };
  fillPeopleNames();
  formSheet.title.textContent = entry ? "Edit" : "Add money";
  formSheet.body.replaceChildren(form);
  formSheet.open();
  if (!entry) amount.node.querySelector("input").focus();
}

formSheet.dialog.addEventListener("close", () => {
  if (!formSheet.dialog.open) clearPeopleNames();
});
$("add-entry").onclick = () => openEntryForm(null);
