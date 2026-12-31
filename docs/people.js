// Each friend's loans and debts together, and payments across them.
const SET_OFF_NOTE = "Set off: you owed each other";
const PAYMENT_SIDES = { them: "loan", you: "debt" };

const personKey = name => name.trim().replace(/\s+/g, " ").toLowerCase();
const outstandingOf = entries =>
  entries.reduce((sum, e) => sum + e.outstanding_cents, 0);

function personJson(group) {
  const owed = outstandingOf(group.loans);
  const owing = outstandingOf(group.debts);
  return { ...group, owed_cents: owed, owing_cents: owing,
    net_cents: owed - owing,
    open: [...group.loans, ...group.debts].some(e => e.status === "open") };
}

// Open first, the most owed to you at the top; then the settled by name.
const byStanding = (a, b) => b.open - a.open ||
  (a.open ? b.net_cents - a.net_cents : a.name.localeCompare(b.name));

function listPeople(entries) {
  const groups = new Map();
  const newest = entries.filter(e => e.kind !== "investment")
    .sort((a, b) => byDate(b, a));
  for (const entry of newest) {
    const key = personKey(entry.name);
    if (!groups.has(key)) {
      groups.set(key, { key, name: entry.name, loans: [], debts: [] });
    }
    groups.get(key)[entry.kind === "loan" ? "loans" : "debts"].push(entry);
  }
  return [...groups.values()].map(personJson).sort(byStanding);
}

// One person's open entries of a kind, oldest first.
const openEntries = (data, key, kind) => data.entries
  .filter(row => row.kind === kind && personKey(row.name) === key)
  .sort(byDate).map(row => entryJson(data, row))
  .filter(e => e.status === "open");

// When each owes the other the same, pays off every open entry on both sides.
function setOff(data, key, date) {
  const loans = openEntries(data, key, "loan");
  const debts = openEntries(data, key, "debt");
  const owed = outstandingOf(loans);
  if (!owed || owed !== outstandingOf(debts)) return false;
  for (const entry of [...loans, ...debts]) {
    addRepayment(data, entry.id, { amount_cents: entry.outstanding_cents,
      date, note: SET_OFF_NOTE });
  }
  return true;
}

async function recordPersonPayment({ name, from, amount, date, note }) {
  if (!Object.hasOwn(PAYMENT_SIDES, from)) {
    throw new Error("A payment is from them or from you");
  }
  const key = personKey(parseName(name));
  const values = { amount_cents: parseAmount(amount), date: parseDate(date),
    note: parseNote(note) };
  await change(data => {
    const open = openEntries(data, key, PAYMENT_SIDES[from]);
    if (!open.length) throw notFound();
    const total = outstandingOf(open);
    let left = values.amount_cents;
    if (left > total) {
      throw new Error("That's more than what's still owed " +
        `(${plain(total)})`);
    }
    for (const entry of open) {
      if (!left) break;
      const part = Math.min(left, entry.outstanding_cents);
      addRepayment(data, entry.id, { ...values, amount_cents: part });
      left -= part;
    }
    setOff(data, key, values.date);
  });
  return null;
}

async function clearPerson({ name, date }) {
  const key = personKey(parseName(name));
  const day = parseDate(date);
  await change(data => {
    if (!setOff(data, key, day)) {
      throw new Error("You still owe each other different amounts");
    }
  });
  return null;
}
