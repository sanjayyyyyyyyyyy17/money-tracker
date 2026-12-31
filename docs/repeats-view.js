// Repeating purchases: what is due, the full list and one repeat's sheet.
const EVERY_NAMES = { week: "Every week", month: "Every month",
  year: "Every year" };
const repeatSheet = makeSheet("repeat-sheet");
let payingDue = false;

const repeatTitle = ({ note, category }) => note || CATEGORY_NAMES[category];

const repeatLine = (repeat, detail) => iconLine(repeat.category,
  repeatTitle(repeat), `${EVERY_NAMES[repeat.every]}, ${detail}`,
  rupees(repeat.amount_cents), () => openRepeat(repeat));

const paidButtons = () => [...$("app").querySelectorAll(".paid")];

// Records one due payment. A second tap must not reach the next one, so every
// Paid button stays off until the screen has settled. The next one can look
// just like it, so `text` says what was recorded.
async function payDue(buttons, errorNode, text, record) {
  if (payingDue) return;
  payingDue = true;
  const before = store;
  await runSheetAction([...paidButtons(), ...buttons], errorNode,
    async () => {
      await record();
      if (dataKey) offerUndo(text, before);
      if (paidButtons().length) {
        await new Promise(r => setTimeout(r, NEXT_ASK_MS));
      }
    });
  payingDue = false;
  paidButtons().forEach(b => { b.disabled = false; });
}

// Records a due repeat as it stands.
const payRepeat = (repeat, buttons, errorNode) =>
  payDue(buttons, errorNode, `${repeatTitle(repeat)}, ` +
    `${rupees(repeat.amount_cents)} recorded`, async () => {
    const { id, category, amount_cents, note, next } = repeat;
    await api("POST", "/api/expenses", { category, note, date: next,
      amount: typedAmount(amount_cents), repeat_id: id });
    repeatSheet.close();
    await load();
  });

function dueRow(repeat, error) {
  const paid = el("button", { type: "button", className: "paid",
    textContent: "Paid", disabled: payingDue,
    onclick: () => payRepeat(repeat, [], error) });
  paid.setAttribute("aria-label", `Paid ${repeatTitle(repeat)}`);
  const row = el("div", { className: "due" },
    repeatLine(repeat, shortDate(repeat.next)), paid);
  row.dataset.row = String(repeat.id);
  return row;
}

function renderDue(repeats) {
  const due = repeats.filter(r => r.due && !r.waiting);
  const error = errorLine();
  closeUpRows([$("month-due")], () => $("month-due").replaceChildren(
    ...(due.length ? [el("h2", { textContent: "Due now" }),
      ...due.map(r => dueRow(r, error)), error] : [])));
}

function renderRepeatList(repeats) {
  const open = Boolean($("month-repeats").querySelector("details")?.open);
  $("month-repeats").replaceChildren(...(repeats.length ? [el("details",
    { open },
    el("summary", { textContent: `Repeating (${repeats.length})` }),
    ...repeats.map(r => repeatLine(r,
      r.waiting ? "waiting to confirm" : `next ${shortDate(r.next)}`)))]
    : []));
}

function renderRepeats(repeats) {
  renderDue(repeats);
  renderRepeatList(repeats);
}

// Runs a change from the sheet, then closes it and shows the result.
function changeRepeat(buttons, error, method, url, undoText) {
  const before = store;
  runSheetAction(buttons, error, async () => {
    await api(method, url);
    repeatSheet.close();
    await load();
    if (undoText && dataKey) offerUndo(undoText, before);
  });
}

// Skip, stop, and the two ways to pay. Waiting leaves only stop.
function repeatActions(repeat, error) {
  const buttons = [];
  const button = (textContent, className, onclick) => {
    const node = el("button",
      { type: "button", textContent, className, onclick });
    buttons.push(node);
    return node;
  };
  const url = `/api/repeats/${repeat.id}`;
  const stop = button("Stop repeating", "link danger-text", () => {
    if (!confirm(`Stop repeating "${repeatTitle(repeat)}"? ` +
        "Purchases already recorded stay.")) return;
    changeRepeat(buttons, error, "DELETE", url);
  });
  if (repeat.waiting) return [el("div", { className: "row" }, stop)];
  const paid = repeat.due ? [button("Paid", "primary wide",
    () => payRepeat(repeat, buttons, error))] : [];
  const other = button("Change or pay now", "wide", () => {
    const { id, category, amount_cents, note, next, due } = repeat;
    repeatSheet.close();
    openPurchase(null, { category, amount_cents, note,
      date: due ? next : today(), repeat_id: id });
  });
  const skip = button("Skip this time", "link",
    () => changeRepeat(buttons, error, "POST", `${url}/skip`,
      `${repeatTitle(repeat)} skipped this time`));
  return [...paid, other, el("div", { className: "row" }, skip, stop)];
}

function openRepeat(repeat) {
  const error = errorLine();
  repeatSheet.title.textContent = repeatTitle(repeat);
  repeatSheet.body.replaceChildren(
    sheetTotal(repeat.amount_cents),
    asideLine(repeat.waiting ? "Waiting for you to confirm the payment."
      : `${EVERY_NAMES[repeat.every]}, next on ${shortDate(repeat.next)}`),
    error, ...repeatActions(repeat, error));
  repeatSheet.open();
}
