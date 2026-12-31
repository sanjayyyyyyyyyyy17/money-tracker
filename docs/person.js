// One friend's sheet, recording a payment, and the reminder.
const personSheet = makeSheet("person-sheet");
const paymentSheet = makeSheet("payment-sheet");
const reminderSheet = makeSheet("reminder-sheet");
let shownPerson = null;

const isOpen = entry => entry.status === "open";
// A loan in installments asks for the next one only.
const askedOf = entry =>
  entry.plan?.next.left_cents ?? entry.outstanding_cents;

function entryTitle({ kind, name, note }) {
  if (kind === "investment") return name;
  const text = note.replace(/^(Split|Paid for you): /, "");
  return text || (kind === "loan" ? "Money lent" : "Money owed");
}

function personEntryLine(entry, icon) {
  const open = () => openEntry(entry.id);
  if (!isOpen(entry)) {
    return openLine("settled", entryTitle(entry), shortDate(entry.date),
      rupees(entry.amount_cents), open);
  }
  const { plan } = entry;
  const back = plan ? `, ${plan.done} of ${plan.count} paid`
    : entry.repaid_cents ? `, ${rupees(entry.repaid_cents)} of ` +
      `${rupees(entry.amount_cents)} back` : "";
  return openLine(icon, entryTitle(entry), shortDate(entry.date) + back,
    rupees(entry.outstanding_cents), open);
}

// A single open entry can be changed right here; of several, one is chosen.
function personLists({ loans, debts }, error) {
  const open = [...loans, ...debts].filter(isOpen);
  const group = (title, entries, icon) => entries.length ? [
    el("h3", { className: "day", textContent: title }),
    ...entries.map(e => personEntryLine(e, icon))] : [];
  const settled = [...loans, ...debts].filter(e => !isOpen(e))
    .sort((a, b) => byDate(b, a));
  return [...(open.length > 1 ? [asideLine(
    "Tap one to edit it, delete it or set installments.")] : []),
    ...group("They owe you", loans.filter(isOpen), "money-lent"),
    ...group("You owe them", debts.filter(isOpen), "owed"),
    ...(open.length === 1 ? [entryActions(open[0], error)] : []),
    ...(settled.length ? [el("details", {},
      el("summary", { textContent: `Settled (${settled.length})` }),
      ...settled.map(e => personEntryLine(e)))] : [])];
}

function payPerson({ name, net_cents }) {
  const theyPay = net_cents > 0;
  openPayment({ title: theyPay ? `${name} paid you` : `You paid ${name}`,
    fill_cents: Math.abs(net_cents),
    send: values => api("POST", "/api/people/payment",
      { name, from: theyPay ? "them" : "you", ...values }) });
}

function personActions(person, error) {
  const button = (textContent, onclick, className = "primary wide") =>
    el("button", { type: "button", className, textContent, onclick });
  const { net_cents: net, name } = person;
  if (net > 0) {
    return [button("They paid me back", () => payPerson(person)),
      el("div", { className: "person-more" },
        button("Send a reminder", () => openReminder(person), ""),
        button("Show QR", () => showPayMe(person), ""))];
  }
  if (net < 0) return [button("I paid them back", () => payPerson(person))];
  if (!person.open) return [];
  const clear = button("Clear both", () => runSheetAction([clear], error,
    async () => {
      await api("POST", "/api/people/clear", { name, date: today() });
      await load();
    }));
  return [clear];
}

function renderPerson(person) {
  const { name, net_cents: net, owed_cents: owed, owing_cents: owing } =
    person;
  const where = net > 0 ? `${name} owes you`
    : net < 0 ? `You owe ${name}` : "You're even";
  const error = errorLine();
  personSheet.title.textContent = name;
  personSheet.body.replaceChildren(
    sheetTotal(Math.abs(net)),
    asideLine(where),
    ...(owed && owing ? [asideLine(
      `They owe ${rupees(owed)}. You owe ${rupees(owing)}.`)] : []),
    error, ...personActions(person, error),
    ...personLists(person, error));
}

function openPerson(key) {
  const person = listPeople(state.entries).find(p => p.key === key);
  shownPerson = key;
  renderPerson(person);
  personSheet.open();
}

// After fresh data: the sheet follows it, or closes if the person is gone.
function refreshPerson(people) {
  if (!personSheet.dialog.open) return;
  const person = people.find(p => p.key === shownPerson);
  if (person) redraw(personSheet, () => renderPerson(person));
  else personSheet.close();
}

function openPayment({ title, fill_cents, send, save: saveText }) {
  const empty = fill_cents === undefined;
  const amount = amountField(empty ? "" : typedAmount(fill_cents));
  const { node, date, note } = dateAndNote(today(), "");
  const error = errorLine();
  const save = el("button",
    { className: "primary wide", textContent: saveText ?? "Save payment" });
  const form = el("form", { noValidate: true }, amount.node, node, error,
    save);
  form.onsubmit = event => {
    event.preventDefault();
    runSheetAction([save], error, async () => {
      await send({ amount: amount.read(), date: date.value,
        note: note.value.trim() });
      paymentSheet.close();
      await load();
    });
  };
  paymentSheet.title.textContent = title;
  paymentSheet.body.replaceChildren(form);
  paymentSheet.open();
  if (empty) amount.node.querySelector("input").focus();
}

function reminderText(person, cents = askedFor(person)) {
  const { name, loans, debts, net_cents, owing_cents } = person;
  const pay = store.upi ? `\nPay ${rupees(cents)} here: ` +
    `${payPageLink(store.upi, cents)}\nOr to my UPI ID: ${store.upi.id}` : "";
  if (cents !== askedFor(person)) {
    const rest = net_cents - cents;
    return `Hey ${name}, could you send me ${rupees(cents)}?` +
      (rest ? ` That leaves ${rupees(rest)}.` : "") + pay;
  }
  const open = loans.filter(isOpen).sort(byDate);
  const owing = debts.some(isOpen);
  const planned = open.some(e => e.plan);
  const what = e => rupees(askedOf(e)) +
    (e.note ? ` for ${entryTitle(e)}` : "");
  const late = e => e.plan?.next.date < today();
  const when = e => e.plan
    ? `${late(e) ? "was due" : "due"} ${shortDate(e.plan.next.date)}`
    : shortDate(e.date);
  const ask = "Could you send it when you can?" + pay;
  if (open.length === 1 && !owing) {
    const [only] = open;
    const rest = only.outstanding_cents - askedOf(only);
    return `Hey ${name}, a reminder about ${what(only)}` +
      `${late(only) ? ", which " : planned ? ", " : " on "}${when(only)}. ` +
      (rest ? `That leaves ${rupees(rest)}. ` : "") + ask;
  }
  const sum = open.reduce((total, e) => total + askedOf(e), 0);
  const forNow = [`That's ${rupees(sum)} for now.`,
    ...(owing ? [`I owe you ${rupees(owing_cents)} as well.`] : [])];
  const inAll = owing ? `I owe you ${rupees(owing_cents)}, so that leaves ` +
    `${rupees(net_cents)}.` : `That's ${rupees(net_cents)} in all.`;
  return [`Hey ${name}, a reminder of what's open:`,
    ...open.map(e => `- ${what(e)}, ${when(e)}`),
    ...(planned ? forNow : [inAll]), ask].join("\n");
}

// Both ways out run inside the tap, as iOS requires.
async function shareMessage(text, aside) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
    } catch (failure) {
      if (failure.name !== "AbortError") throw failure;
    }
    return;
  }
  await navigator.clipboard.writeText(text);
  aside.textContent = "Message copied";
}

function openReminder(person) {
  const message = el("textarea", { rows: 7, value: reminderText(person) });
  const aside = asideLine("You choose the chat and send it yourself.");
  const error = errorLine();
  const amount = amountField(typedAmount(askedFor(person)));
  const asked = () => {
    const cents = parseAmount(amount.read());
    if (cents > person.net_cents) {
      throw new Error(`${person.name} owes you ${rupees(person.net_cents)}`);
    }
    return cents;
  };
  // Always written again, so the message and its link ask for this amount.
  amount.node.addEventListener("input", () => {
    error.textContent = "";
    try {
      message.value = reminderText(person, asked());
    } catch (failure) {
      error.textContent = failure.message;
    }
  });
  const upi = store.upi ? [] : [el("button", { type: "button",
    className: "link", textContent: "Add your UPI ID for a payment link",
    onclick: () => openUpiForm(() => openReminder(person)) })];
  const written = () => {
    asked();
    if (!message.value.trim()) throw new Error("Write a message first");
    return message.value;
  };
  const whatsapp = el("button", { type: "button", className: "primary wide",
    textContent: "Open WhatsApp", onclick: () => runSheetAction([], error,
      async () => {
        location.href =
          "whatsapp://send?text=" + encodeURIComponent(written());
      }) });
  const other = el("button", { type: "button", className: "link",
    textContent: "Send another way", onclick: () => runSheetAction([other],
      error, async () => shareMessage(written(), aside)) });
  reminderSheet.title.textContent = "Send a reminder";
  reminderSheet.body.replaceChildren(amount.node,
    labelled("Message", message), ...upi, error, whatsapp, other, aside);
  reminderSheet.open();
}
