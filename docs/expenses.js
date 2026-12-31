// Everyday spending. Kept apart from entries: spent money is not coming back.
const expenseJson = ({ id, category, amount_cents, date, note }) =>
  ({ id, category, amount_cents, date, note });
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

// Waiting payments share the expense ids, so confirming one keeps its id.
async function addSpending(table, body) {
  const values = parseExpense(body);
  return change(data => {
    const row = { id: data.next_expense_id++, ...values,
      created_at: timestamp() };
    data[table].push(row);
    return expenseJson(row);
  });
}

const createExpense = body => addSpending("expenses", body);
const createPayment = body => addSpending("payments", body);

const listPayments = () => ({ payments: [...store.payments]
  .sort((a, b) => a.id - b.id).map(expenseJson) });

async function confirmPayment(id) {
  return change(data => {
    const row = findRow(data.payments, id);
    data.payments = data.payments.filter(r => r.id !== id);
    data.expenses.push(row);
    return expenseJson(row);
  });
}

async function updateExpense(id, body) {
  const values = parseExpense(body);
  return change(data => {
    const row = findRow(data.expenses, id);
    Object.assign(row, values);
    return expenseJson(row);
  });
}
