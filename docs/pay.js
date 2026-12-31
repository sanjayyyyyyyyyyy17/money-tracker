// Paying through a UPI app. The app reports nothing back, so the purchase
// waits, uncounted, until the person says whether it was paid.
const UPI_APP_KEY = "money-tracker-upi-app";
const UPI_APPS = {
  gpay: { name: "Google Pay", url: "gpay://" },
  phonepe: { name: "PhonePe", url: "phonepe://" },
  paytm: { name: "Paytm", url: "paytmmp://" }
};
const COPIED_HINT = "The amount is copied, ready to paste.";
// Long enough that a double tap can't also answer the next payment.
const NEXT_ASK_MS = 700;
const ASK_BUTTONS = ["ask-yes", "ask-no", "ask-open", "ask-later"];
let unsavedApp = null;
let afterChoice = null;
let askingAbout = null;
let waitingPayments = [];
const askedLater = new Set();

function chosenApp() {
  let id = unsavedApp;
  if (!id) {
    try {
      id = localStorage.getItem(UPI_APP_KEY);
    } catch (failure) {
      console.warn("UPI app choice not read: %s", failure.message);
    }
  }
  return Object.hasOwn(UPI_APPS, id) ? id : null;
}

function chooseApp(id) {
  try {
    localStorage.setItem(UPI_APP_KEY, id);
    unsavedApp = null;
  } catch (failure) {
    console.warn("UPI app choice not saved: %s", failure.message);
    unsavedApp = id;
  }
}

// The app's name on the sheet and on the pop-up.
function showPayApp() {
  const app = UPI_APPS[chosenApp()];
  const change = $("pay-app-change");
  change.hidden = Boolean(editingPurchase) || !app;
  change.textContent = app ? `Pays with ${app.name}. Change` : "";
  $("ask-open").textContent = app ? `Open ${app.name} again` : "Open UPI app";
}

function openChooser(then) {
  afterChoice = then;
  $("pay-apps").showModal();
}

// Runs inside the tap, so what follows may still copy and open the app.
function pickApp(id) {
  chooseApp(id);
  $("pay-apps").close();
  showPayApp();
  const then = afterChoice;
  afterChoice = null;
  then?.();
}

// Resolves to whether it worked. Must be called straight from a tap.
function copyAmount(text) {
  const failed = failure => {
    console.warn("Amount not copied: %s", failure.message);
    return false;
  };
  try {
    const written = navigator.clipboard?.writeText(text);
    return written ? written.then(() => true, failed)
      : Promise.resolve(false);
  } catch (failure) {
    return Promise.resolve(failed(failure));
  }
}

function showCopied(copied, payment) {
  copied.then(ok => {
    if (askingAbout === payment) {
      $("ask-copied").textContent = ok ? COPIED_HINT : "";
    }
  });
}

function openUpiApp() {
  location.href = UPI_APPS[chosenApp()].url;
}

function payNow() {
  $("purchase-error").textContent = "";
  let body;
  try {
    body = readPurchase();
  } catch (failure) {
    $("purchase-error").textContent = failure.message;
    return;
  }
  if (chosenApp()) startPayment(body);
  else openChooser(() => startPayment(body));
}

async function startPayment(body) {
  // Before any await: the clipboard needs the tap.
  const copied = copyAmount(body.amount.trim());
  let payment;
  const saved = await applyPurchase(async () => {
    payment = await api("POST", "/api/payments", body);
  });
  if (!saved || !dataKey) return;
  openAsk(payment);
  showCopied(copied, payment);
  openUpiApp();
}

// "A", "A and B" or "A, B and C".
const joinNames = names => names.length < 2 ? names.join("")
  : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function splitText({ amount_cents, shares }) {
  if (!shares) return "";
  const names = joinNames(shares.map(s => s.name));
  const lent = shares.reduce((sum, s) => sum + s.amount_cents, 0);
  return lent === amount_cents ? `. All for ${names}.`
    : `. Split with ${names}.`;
}

function openAsk(payment) {
  askingAbout = payment;
  const category = CATEGORY_NAMES[payment.category];
  sheetTotal(payment.amount_cents, $("ask-amount"));
  const what = payment.note ? `${payment.note}, ${category}` : category;
  $("ask-what").textContent = what + splitText(payment);
  $("ask-copied").textContent = "";
  $("ask-error").textContent = "";
  showPayApp();
  if (!$("ask").open) $("ask").showModal();
}

function closeAsk() {
  askingAbout = null;
  if ($("ask").open) $("ask").close();
}

function askNext() {
  if (!dataKey || ["sheet", "ask", "pay-apps"].some(id => $(id).open)) return;
  const next = waitingPayments.find(p => !askedLater.has(p.id));
  if (next) openAsk(next);
}

function setAskBusy(busy) {
  for (const id of ASK_BUTTONS) $(id).disabled = busy;
}

async function answerAsk(send) {
  setAskBusy(true);
  $("ask-error").textContent = "";
  try {
    await send();
    closeAsk();
    await load();
    askNext();
    if (askingAbout) await new Promise(r => setTimeout(r, NEXT_ASK_MS));
  } catch (failure) {
    $("ask-error").textContent = failure.message;
  }
  setAskBusy(false);
}

function askLater() {
  askedLater.add(askingAbout.id);
  closeAsk();
}

function openAgain() {
  const payment = askingAbout;
  if (!chosenApp()) {
    openChooser(openAgain);
    return;
  }
  showCopied(copyAmount(plain(payment.amount_cents).replace(/\.00$/, "")),
    payment);
  openUpiApp();
}

function renderWaiting(payments) {
  $("month-waiting").replaceChildren(...(payments.length ? [
    el("h2", { textContent: "Waiting to confirm" }),
    el("p", { className: "aside",
      textContent: "Not counted in your total yet." }),
    ...payments.map(p => moneyLine(p,
      dayName(p.date) + (p.shares ? ", split" : ""), () => openAsk(p)))]
    : []));
}

async function loadWaiting() {
  const data = await api("GET", "/api/payments");
  if (!dataKey) return;
  waitingPayments = data.payments;
  renderWaiting(waitingPayments);
}

// Called when the app locks: no figure or note may stay in the page.
function clearPayments() {
  closeAsk();
  if ($("pay-apps").open) $("pay-apps").close();
  for (const id of ["ask-amount", "ask-what", "ask-copied", "ask-error",
    "month-waiting"]) {
    $(id).replaceChildren();
  }
  afterChoice = null;
  waitingPayments = [];
  askedLater.clear();
}

for (const [id, app] of Object.entries(UPI_APPS)) {
  $("pay-apps-list").append(el("button", { type: "button", className: "wide",
    textContent: app.name, onclick: () => pickApp(id) }));
}
$("purchase-pay").onclick = payNow;
$("pay-app-change").onclick = () => openChooser(null);
$("pay-apps-close").onclick = () => $("pay-apps").close();
closeOnOutsideTap($("pay-apps"), () => $("pay-apps").close());
$("ask-yes").onclick = () => {
  const { id, date } = askingAbout;
  answerAsk(async () => {
    // Nothing of it was your spending: show where it went instead.
    if (!await api("POST", `/api/payments/${id}/confirm`)) showPanel("back");
    spendingMonth = date.slice(0, 7);
  });
};
$("ask-no").onclick = () => {
  const { id } = askingAbout;
  answerAsk(() => api("DELETE", `/api/payments/${id}`));
};
$("ask-open").onclick = openAgain;
$("ask-later").onclick = askLater;
// Escape means later, and waits like the buttons while a change runs.
$("ask").addEventListener("cancel", event => {
  event.preventDefault();
  if (!$("ask-later").disabled) askLater();
});
