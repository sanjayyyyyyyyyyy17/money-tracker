// Getting paid: saving a UPI ID and showing a friend the QR code for it.
const upiSheet = makeSheet("upi-sheet");
const qrSheet = makeSheet("qr-sheet");
const UPI_DAY_CENTS = 10000000;

function upiInputs() {
  const id = el("input", { type: "text", inputMode: "email",
    autocomplete: "off", spellcheck: false, enterKeyHint: "done",
    maxLength: 70, placeholder: "name@okhdfcbank",
    value: store.upi?.id ?? "" });
  id.setAttribute("autocapitalize", "none");
  const name = el("input", { type: "text", maxLength: 40,
    autocomplete: "off", enterKeyHint: "done",
    value: store.upi?.name ?? "" });
  return { id, name };
}

// `then` runs after a save, to go on to what needed the ID.
function openUpiForm(then) {
  const { id, name } = upiInputs();
  const error = errorLine();
  const save = el("button",
    { className: "primary wide", textContent: "Save UPI ID" });
  const buttons = [save];
  const send = (method, body, after) => runSheetAction(buttons, error,
    async () => {
      await api(method, "/api/upi", body);
      upiSheet.close();
      await load();
      if (dataKey) after?.();
    });
  const form = el("form", { noValidate: true },
    labelled("Your UPI ID", id), labelled("Your name", name),
    asideLine("Copy the ID from your UPI app. With a wrong one, the money " +
      "goes to someone else."),
    error, save);
  form.onsubmit = event => {
    event.preventDefault();
    send("PUT", { id: id.value, name: name.value }, then);
  };
  if (store.upi && then === undefined) {
    const remove = el("button", { type: "button",
      className: "link danger-text", textContent: "Remove UPI ID",
      onclick: () => {
        if (confirm("Remove your UPI ID from this app?")) send("DELETE");
      } });
    buttons.push(remove);
    form.append(remove);
  }
  upiSheet.title.textContent =
    store.upi ? "Change UPI ID" : "Add your UPI ID";
  upiSheet.body.replaceChildren(form);
  upiSheet.open();
}

// What the reminder would ask for: never more than the net.
const askedFor = person => Math.min(person.net_cents, person.loans
  .filter(isOpen).reduce((sum, entry) => sum + askedOf(entry), 0));

function qrHint(person, cents) {
  if (cents === null) return "Enter an amount to see the code.";
  if (cents > UPI_DAY_CENTS) {
    return `Most banks limit UPI to ${rupees(UPI_DAY_CENTS)} a day, so ` +
      "this may not go through in one payment.";
  }
  return `${person.name} can scan this with any UPI app. ` +
    `It pays ${store.upi.id}.`;
}

async function recordQrPayment(person, amount) {
  const before = store;
  await api("POST", "/api/people/payment",
    { name: person.name, from: "them", amount, date: today(), note: "" });
  // An open sheet would cover the bar with Undo.
  qrSheet.close();
  personSheet.close();
  await load();
  if (dataKey) {
    offerUndo(`${rupees(parseAmount(amount))} from ${person.name} recorded`,
      before);
  }
}

function openQr(person) {
  const amount = amountField(typedAmount(askedFor(person)));
  const input = amount.node.querySelector("input");
  const code = el("div", { className: "pay-code" });
  const hint = asideLine("");
  const error = errorLine();
  const draw = () => {
    const cents = typedCents(input);
    code.replaceChildren(...(cents === null ? [] : [drawQr(
      payLink(store.upi, cents),
      `QR code to pay ${rupees(cents)} to ${store.upi.name}`)]));
    hint.textContent = qrHint(person, cents);
  };
  amount.node.addEventListener("input", draw);
  const done = el("button", { type: "button", className: "primary wide",
    textContent: "It arrived, record it", onclick: () => runSheetAction(
      [done], error, () => recordQrPayment(person, amount.read())) });
  draw();
  qrSheet.title.textContent = `${person.name} pays you`;
  qrSheet.body.replaceChildren(amount.node, code, hint, error, done);
  qrSheet.open();
}

function showPayMe(person) {
  if (store.upi) openQr(person);
  else openUpiForm(() => openQr(person));
}

function renderUpi() {
  $("upi-line").textContent = store.upi
    ? `${store.upi.id}, ${store.upi.name}` : "No UPI ID yet";
  $("upi-change").textContent = store.upi ? "Change UPI ID" : "Add UPI ID";
}

$("upi-change").onclick = () => openUpiForm();
