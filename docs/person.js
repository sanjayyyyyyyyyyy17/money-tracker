// One friend's sheet, recording a payment, and the reminder.
const personSheet = makeSheet("person-sheet");
const paymentSheet = makeSheet("payment-sheet");
const reminderSheet = makeSheet("reminder-sheet");
let shownPerson = null;

const isOpen = entry => entry.status === "open";

function entryTitle({ kind, name, note }) {
  const text = note.replace(/^(Split|Paid for you): /, "");
  if (text) return text;
  return { loan: "Money lent", debt: "Money owed", investment: name }[kind];
}

function personEntryLine(entry, icon) {
  const open = () => openEntry(entry.id);
  if (!isOpen(entry)) {
    return iconLine("settled", entryTitle(entry), shortDate(entry.date),
      rupees(entry.amount_cents), open);
  }
  const back = entry.repaid_cents ? `, ${rupees(entry.repaid_cents)} of ` +
    `${rupees(entry.amount_cents)} back` : "";
  return iconLine(icon, entryTitle(entry), shortDate(entry.date) + back,
    rupees(entry.outstanding_cents), open);
}

function personLists({ loans, debts }) {
  const group = (title, entries, icon) => entries.length ? [
    el("h3", { className: "day", textContent: title }),
    ...entries.map(e => personEntryLine(e, icon))] : [];
  const settled = [...loans, ...debts].filter(e => !isOpen(e))
    .sort((a, b) => byDate(b, a));
  return [...group("They owe you", loans.filter(isOpen), "money-lent"),
    ...group("You owe them", debts.filter(isOpen), "owed"),
    ...(settled.length ? [el("details", {},
      el("summary", { textContent: `Settled (${settled.length})` }),
      ...settled.map(e => personEntryLine(e)))] : [])];
}

function payPerson({ name, net_cents }) {
  const theyPay = net_cents > 0;
  openPayment({ title: theyPay ? `${name} paid you` : `You paid ${name}`,
    max_cents: Math.abs(net_cents),
    send: values => api("POST", "/api/people/payment",
      { name, from: theyPay ? "them" : "you", ...values }) });
}

function personActions(person, error) {
  const button = (textContent, onclick, className = "primary wide") =>
    el("button", { type: "button", className, textContent, onclick });
  const { net_cents: net, name } = person;
  if (net > 0) {
    return [button("They paid me back", () => payPerson(person)),
      button("Send a reminder", () => openReminder(person), "wide")];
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
    el("p", { className: "total long", textContent: rupees(Math.abs(net)) }),
    asideLine(where),
    ...(owed && owing ? [asideLine(
      `They owe ${rupees(owed)}. You owe ${rupees(owing)}.`)] : []),
    error, ...personActions(person, error), ...personLists(person));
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
  if (person) renderPerson(person);
  else personSheet.close();
}

function openPayment({ title, max_cents, send }) {
  const amount = amountField(typedAmount(max_cents));
  const { node, date, note } = dateAndNote(today(), "");
  const error = errorLine();
  const save = el("button",
    { className: "primary wide", textContent: "Save payment" });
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
}

function reminderText({ name, loans, debts, net_cents, owing_cents }) {
  const open = loans.filter(isOpen).sort(byDate);
  const owing = debts.some(isOpen);
  const what = e => rupees(e.outstanding_cents) +
    (e.note ? ` for ${entryTitle(e)}` : "");
  const ask = "Could you send it when you can?";
  if (open.length === 1 && !owing) {
    return `Hey ${name}, a reminder about ${what(open[0])} on ` +
      `${shortDate(open[0].date)}. ${ask}`;
  }
  return [`Hey ${name}, a reminder of what's open:`,
    ...open.map(e => `- ${what(e)}, ${shortDate(e.date)}`),
    owing ? `I owe you ${rupees(owing_cents)}, so that leaves ` +
      `${rupees(net_cents)}.` : `That's ${rupees(net_cents)} in all.`,
    ask].join("\n");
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
  const written = () => {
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
  reminderSheet.body.replaceChildren(labelled("Message", message), whatsapp,
    other, aside, error);
  reminderSheet.open();
}
