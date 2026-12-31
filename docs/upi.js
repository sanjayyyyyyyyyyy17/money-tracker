// The user's UPI ID and the payment link made from it: the data side.
const UPI_ID = /^[a-z0-9][a-z0-9._-]{1,48}@[a-z][a-z0-9]{1,20}$/;
const MAX_PAYEE_CHARS = 40;

function parseUpi({ id, name }) {
  const address = typeof id === "string" ? id.trim().toLowerCase() : "";
  if (!UPI_ID.test(address)) {
    throw new Error("Enter your UPI ID, like name@okhdfcbank");
  }
  const payee = typeof name === "string" ? name.trim() : "";
  if (!payee) throw new Error("Enter your name");
  if (chars(payee) > MAX_PAYEE_CHARS) {
    throw new Error("Name must be 40 characters or fewer");
  }
  return { id: address, name: payee };
}

// The stored one, which older data and backups don't have.
function checkUpi(value) {
  if (value === undefined || value === null) return null;
  try {
    return parseUpi(value);
  } catch (failure) {
    throw new Error("the UPI ID is damaged");
  }
}

async function setUpi(body) {
  const parsed = parseUpi(body);
  await change(data => { data.upi = parsed; });
  return null;
}

async function removeUpi() {
  await change(data => { data.upi = null; });
  return null;
}

// A web link to pay.html, as chats don't make upi:// links tappable. What it
// carries comes after #, so it never reaches the site.
function payPageLink({ id, name }, cents) {
  const link = new URL("pay.html", location.href);
  link.hash = new URLSearchParams({ pa: id, pn: name, am: plain(cents) });
  return link.href;
}

const payLink = ({ id, name }, cents) => `upi://pay?pa=${id}` +
  `&pn=${encodeURIComponent(name)}&am=${plain(cents)}&cu=INR`;
