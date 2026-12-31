// The page behind a payment link. A friend opens it without the app, so all it
// knows is in the part of the address after #, which is never sent anywhere.
const byId = id => document.getElementById(id);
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

// Android lists the UPI apps itself. An iPhone needs a link for each app. On
// a computer there is only the code to scan.
function payApps() {
  if (/Android/i.test(navigator.userAgent)) {
    return [["Open my UPI app", "upi://pay"]];
  }
  const iPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    navigator.maxTouchPoints > 1;
  return iPhone ? IPHONE_APPS : [];
}

function payButton([name, start], i, link) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = i ? "wide" : "primary wide";
  button.textContent = name;
  button.onclick = () => {
    location.href = link.replace("upi://pay", start);
  };
  return button;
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

function showPayment() {
  const payment = readLink();
  if (!payment) return;
  const { id, name, cents } = payment;
  const link = payLink(payment, cents);
  byId("payee").textContent = `Pay ${name}`;
  byId("sum").textContent = showSum(cents);
  byId("payee-id").textContent =
    `To ${id}. Check the name in your app before you pay.`;
  byId("pay-with").replaceChildren(
    ...payApps().map((app, i) => payButton(app, i, link)));
  byId("copy-id").onclick = () => copyId(id);
  byId("pay-code").replaceChildren(
    drawQr(link, `QR code to pay ${showSum(cents)} to ${name}`));
  byId("pay-ready").hidden = false;
}

window.addEventListener("hashchange", () => location.reload());
showPayment();
