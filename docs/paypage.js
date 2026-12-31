// The page behind a payment link. A friend opens it without the app, so all it
// knows is in the part of the address after #, which is never sent anywhere.
const byId = id => document.getElementById(id);
const POPUP_MS = 1000;
const ON_ANDROID = /Android/i.test(navigator.userAgent);
const IPHONE_APPS = [["Google Pay", "tez://upi/pay"],
  ["PhonePe", "phonepe://pay"], ["Paytm", "paytmmp://pay"],
  ["Other UPI app", "upi://pay"]];

function showSum(cents) {
  return new Intl.NumberFormat("en-IN", { style: "currency",
    currency: "INR", minimumFractionDigits: cents % 100 ? 2 : 0,
    maximumFractionDigits: 2 }).format(cents / 100);
}

function readLink() {
  const given = new URLSearchParams(location.hash.slice(1));
  try {
    return { ...parseUpi({ id: given.get("pa"), name: given.get("pn") }),
      cents: parseAmount(given.get("am") ?? "") };
  } catch (failure) {
    return null;
  }
}

// Android lists the UPI apps itself. An iPhone needs a link for each app, in
// a panel of its own. On a computer there is only the code to scan.
function payApps() {
  if (ON_ANDROID) {
    return [["Open my UPI app", "upi://pay"]];
  }
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    navigator.maxTouchPoints > 1;
  return iPhone ? IPHONE_APPS : [];
}

function button(textContent, className, onclick) {
  return Object.assign(document.createElement("button"),
    { type: "button", textContent, className, onclick });
}

const appButton = ([name, start], className, link) =>
  button(name, className, () => {
    location.href = link.replace("upi://pay", start);
  });

const openApps = () => byId("pay-apps").showModal();
const closeApps = () => closeDialog(byId("pay-apps"));

// Fills the page's own button, and on an iPhone the panel behind it.
function offerApps(link, { name, cents }) {
  const apps = payApps();
  if (apps !== IPHONE_APPS) {
    byId("pay-with").replaceChildren(
      ...apps.map(app => appButton(app, "primary wide", link)));
    return;
  }
  byId("pay-apps-what").textContent = `${showSum(cents)} to ${name}. ` +
    "Check the name in your app before you pay.";
  byId("pay-apps-list").replaceChildren(
    ...apps.map(app => appButton(app, "wide", link)));
  byId("pay-with").replaceChildren(
    button("Choose an app", "primary wide", openApps));
}

async function copyId(id) {
  let text = "Copied";
  try {
    await navigator.clipboard.writeText(id);
  } catch (failure) {
    text = id;
  }
  byId("copy-id").textContent = text;
}

// Android can list the UPI apps right away. Chrome allows that without a tap
// here when a chat opened the page. Elsewhere the button does it. A reload or
// coming back shows the page instead.
function justOpened() {
  const [visit] = performance.getEntriesByType("navigation");
  return visit?.type === "navigate";
}

// Returns the link to open right away, if there is one.
function showPayment() {
  const payment = readLink();
  if (!payment) return null;
  const { id, name, cents } = payment;
  const link = payLink(payment, cents);
  byId("payee").textContent = `Pay ${name}`;
  byId("sum").textContent = showSum(cents);
  byId("payee-id").textContent =
    `To ${id}. Check the name in your app before you pay.`;
  offerApps(link, payment);
  byId("copy-id").onclick = () => copyId(id);
  byId("pay-code").replaceChildren(
    drawQr(link, `QR code to pay ${showSum(cents)} to ${name}`));
  byId("pay-ready").hidden = false;
  return ON_ANDROID && justOpened() ? link : null;
}

// Stays blank while the list of apps comes up, so that is all a friend sees.
// The page is there a moment later in case the list was blocked or closed.
function start() {
  const link = showPayment();
  const reveal = () => {
    byId("pay-page").hidden = false;
    // Only an iPhone has apps in the panel.
    if (byId("pay-apps-list").hasChildNodes()) openApps();
  };
  if (!link) return reveal();
  setTimeout(reveal, POPUP_MS);
  location.href = link;
}

byId("pay-apps-close").append(svgIcon("close"));
byId("pay-apps-close").onclick = closeApps;
byId("pay-apps-skip").onclick = closeApps;
closeOnOutsideTap(byId("pay-apps"), closeApps);
window.addEventListener("hashchange", () => location.reload());
start();
