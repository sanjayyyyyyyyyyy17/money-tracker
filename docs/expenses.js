// Everyday spending. Kept apart from entries: spent money is not coming back.
const expenseJson = ({ id, category, amount_cents, date, note, paid_cents,
  paid_by, shares, repeat_id }) => ({ id, category, amount_cents, date, note,
  ...(paid_cents === undefined ? {} : { paid_cents }),
  ...(paid_by === undefined ? {} : { paid_by }),
  ...(shares?.length ? { shares } : {}),
  ...(repeat_id === undefined ? {} : { repeat_id }) });
const spentIn = month =>
  store.expenses.filter(e => e.date.startsWith(month + "-"));
const spentTotal = rows =>
  rows.reduce((sum, r) => sum + r.amount_cents, 0);

// From the text alone: a local Date would shift with the time zone.
function monthBefore(month) {
  const [year, number] = month.split("-").map(Number);
  const before = number === 1 ? [year - 1, 12] : [year, number - 1];
  return String(before[0]).padStart(4, "0") + "-" +
    String(before[1]).padStart(2, "0");
}

// The sort is stable, so equal totals stay in CATEGORIES order.
const categoryTotals = rows => CATEGORIES.map(category => {
  const own = rows.filter(r => r.category === category);
  return { category, total_cents: spentTotal(own), count: own.length };
}).filter(c => c.count > 0).sort((a, b) => b.total_cents - a.total_cents);

function listExpenses(month) {
  if (typeof month !== "string" || !isDate(month + "-01")) {
    throw new Error("Month must be YYYY-MM");
  }
  const rows = spentIn(month);
  const previous = monthBefore(month);
  return { month, total_cents: spentTotal(rows), count: rows.length,
    previous_month: previous,
    previous_total_cents: spentTotal(spentIn(previous)),
    by_category: categoryTotals(rows),
    expenses: rows.sort((a, b) => byDate(b, a)).map(expenseJson) };
}

// The note on the entry that a purchase leaves under Coming back.
const entryNote = (prefix, row) =>
  [...`${prefix}: ${row.note || CATEGORY_NAMES[row.category]}`]
    .slice(0, MAX_NOTE_CHARS).join("");

// Friends' shares are money lent; only the rest is spending. Returns null
// when nothing is left over to record as a purchase.
function recordPurchase(data, row, shares) {
  const mine = shares.reduce((left, s) => left - s.amount_cents,
    row.amount_cents);
  for (const share of shares) {
    data.entries.push({ id: data.next_entry_id++, kind: "loan",
      name: share.name, amount_cents: share.amount_cents, date: row.date,
      note: entryNote("Split", row), created_at: timestamp() });
  }
  if (mine <= 0) return null;
  const { id, category, date, note, created_at } = row;
  const expense = { id, category, amount_cents: mine, date, note, created_at,
    ...(shares.length ? { paid_cents: row.amount_cents } : {}) };
  data.expenses.push(expense);
  return expenseJson(expense);
}

// A friend paid: all of it is your spending, and you owe it to them.
function recordFriendPaid(data, row, payer) {
  const expense = { ...row, paid_by: payer };
  data.expenses.push(expense);
  data.entries.push({ id: data.next_entry_id++, kind: "debt", name: payer,
    amount_cents: row.amount_cents, date: row.date,
    note: entryNote("Paid for you", row), created_at: timestamp() });
  return expenseJson(expense);
}

// Kept apart from the purchase: only a waiting payment stores these.
function parseRepeatChoice({ every, repeat_id }) {
  const none = every === undefined || every === null || every === "";
  if (!none && !REPEAT_EVERY.includes(every)) {
    throw new Error("Choose how often it repeats");
  }
  return { ...(none ? {} : { every }),
    ...(isId(repeat_id) ? { repeat_id } : {}) };
}

async function createExpense(body) {
  const values = parseExpense(body);
  const shares = parseShares(body.shares, values.amount_cents);
  const payer = body.paid_by ? parseName(body.paid_by) : "";
  if (payer && shares.length) {
    throw new Error("Choose either a split or a friend who paid");
  }
  const repeat = parseRepeatChoice(body);
  return change(data => {
    const row = { id: data.next_expense_id++, ...values,
      created_at: timestamp() };
    trackRepeat(data, row, repeat);
    return payer ? recordFriendPaid(data, row, payer)
      : recordPurchase(data, row, shares);
  });
}

// Waiting payments share the expense ids, so confirming one keeps its id.
// The full amount waits: nothing is split until it is confirmed.
async function createPayment(body) {
  const values = parseExpense(body);
  const shares = parseShares(body.shares, values.amount_cents);
  const repeat = parseRepeatChoice(body);
  return change(data => {
    const row = { id: data.next_expense_id++, ...values, shares, ...repeat,
      created_at: timestamp() };
    data.payments.push(row);
    return expenseJson(row);
  });
}

const listPayments = () => ({ payments: [...store.payments]
  .sort((a, b) => a.id - b.id).map(expenseJson) });

async function confirmPayment(id) {
  return change(data => {
    const row = findRow(data.payments, id);
    data.payments = data.payments.filter(r => r.id !== id);
    trackRepeat(data, row, row);
    return recordPurchase(data, row, row.shares);
  });
}

async function updateExpense(id, body) {
  const values = parseExpense(body);
  return change(data => {
    const row = findRow(data.expenses, id);
    Object.assign(row, values);
    if (!(row.paid_cents > row.amount_cents)) delete row.paid_cents;
    return expenseJson(row);
  });
}
