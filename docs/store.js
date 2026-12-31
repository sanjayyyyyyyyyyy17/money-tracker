// The unlocked data, held in memory only, and the routes that change it.
const LOCKED_ERROR = "Money tracker is locked";
let dataKey = null;
let store = emptyData();

async function save(next) {
  const key = dataKey;
  if (!key) throw new Error(LOCKED_ERROR);
  try {
    const box = await sealStore(key, next);
    updateVault(vault => { vault.data = box; });
  } catch (failure) {
    throw new Error(SAVE_ERROR, { cause: failure });
  }
  // A lock during the write must not put the data back in memory.
  if (dataKey) store = next;
  closeExport();  // a file prepared earlier would miss this change
}

// One change at a time, so a slow write can't undo the one before it.
let pendingChange = Promise.resolve();

function change(apply) {
  const run = pendingChange.then(async () => {
    if (!dataKey) throw new Error(LOCKED_ERROR);
    const next = copy(store);
    const result = apply(next);
    await save(next);
    return result;
  });
  pendingChange = run.catch(() => {});
  return run;
}

const byDate = (a, b) => a.date < b.date ? -1 : a.date > b.date ? 1
  : a.id - b.id;
const repaymentJson = ({ id, amount_cents, date, note }) =>
  ({ id, amount_cents, date, note });

function entryJson(data, row) {
  const repayments = data.repayments.filter(r => r.entry_id === row.id)
    .sort(byDate).map(repaymentJson);
  const repaid = repayments.reduce((sum, r) => sum + r.amount_cents, 0);
  const outstanding = row.amount_cents - repaid;
  const { id, kind, name, amount_cents, date, note } = row;
  return { id, kind, name, amount_cents, date, note, repaid_cents: repaid,
    outstanding_cents: outstanding,
    status: outstanding === 0 ? "settled" : "open", repayments,
    ...(row.plan ? { plan: planOf(row, repaid) } : {}) };
}

function totals(entries) {
  const out = entries.reduce((sum, e) => sum + e.amount_cents, 0);
  const returned = entries.reduce((sum, e) => sum + e.repaid_cents, 0);
  return { total_out_cents: out, total_returned_cents: returned,
    outstanding_cents: out - returned };
}

function listEntries() {
  const entries = [...store.entries].sort((a, b) => byDate(b, a))
    .map(row => entryJson(store, row))
    .sort((a, b) => (a.status === "settled") - (b.status === "settled"));
  // What you owe is not money coming back.
  const summary = totals(entries.filter(e => e.kind !== "debt"));
  summary.by_kind = Object.fromEntries(KINDS.map(
    kind => [kind, totals(entries.filter(e => e.kind === kind))]));
  summary.open_count = entries.filter(e => e.status === "open").length;
  return { entries, summary };
}

const notFound = () => new Error("Not found");

function findRow(rows, id) {
  const row = rows.find(r => r.id === id);
  if (!row) throw notFound();
  return row;
}

const timestamp = () =>
  new Date().toISOString().slice(0, 19).replace("T", " ");

function refusePlan(kind) {
  if (kind === "investment") {
    throw new Error("Investments can't have installments");
  }
}

async function createEntry(body) {
  const values = parseEntry(body);
  if (body.plan !== undefined && body.plan !== null) {
    refusePlan(values.kind);
    values.plan = newPlan(body.plan, values.amount_cents, 0);
  }
  return change(data => {
    const row = { id: data.next_entry_id++, ...values,
      created_at: timestamp() };
    data.entries.push(row);
    return entryJson(data, row);
  });
}

async function updateEntry(id, body) {
  const values = parseEntry(body);
  return change(data => {
    const row = findRow(data.entries, id);
    const repaid = entryJson(data, row).repaid_cents;
    if (values.amount_cents < repaid) {
      throw new Error("Amount can't be less than what's already " +
        `been returned (${plain(repaid)})`);
    }
    Object.assign(row, values);
    if (row.plan) {
      // A plan with nothing left to cover goes; a kept one must still fit.
      if (row.kind === "investment" ||
          row.plan.base_cents >= row.amount_cents) delete row.plan;
      else checkPlanLength(row.plan, row.amount_cents);
    }
    return entryJson(data, row);
  });
}

async function setPlan(id, body) {
  return change(data => {
    const row = findRow(data.entries, id);
    refusePlan(row.kind);
    row.plan = newPlan(body, row.amount_cents,
      entryJson(data, row).repaid_cents);
    return entryJson(data, row);
  });
}

async function removePlan(id) {
  await change(data => {
    delete findRow(data.entries, id).plan;
  });
  return null;
}

function addRepayment(data, entryId, values) {
  const row = { id: data.next_repayment_id++, entry_id: entryId, ...values,
    created_at: timestamp() };
  data.repayments.push(row);
  return row;
}

async function createRepayment(entryId, body) {
  const values = { amount_cents: parseAmount(body.amount),
    date: parseDate(body.date), note: parseNote(body.note) };
  return change(data => {
    const entry = findRow(data.entries, entryId);
    const owed = entryJson(data, entry).outstanding_cents;
    if (values.amount_cents > owed) {
      throw new Error("That's more than what's still owed " +
        `(${plain(owed)})`);
    }
    return repaymentJson(addRepayment(data, entryId, values));
  });
}

// Entries go together with what was paid back on them.
function dropEntries(data, rows) {
  const ids = new Set(rows.map(r => r.id));
  data.entries = data.entries.filter(r => !ids.has(r.id));
  data.repayments = data.repayments.filter(r => !ids.has(r.entry_id));
}

async function deleteRow(table, id) {
  if (table === "expenses") return deleteExpense(id);
  await change(data => {
    const row = findRow(data[table], id);
    if (table === "entries") dropEntries(data, [row]);
    else data[table] = data[table].filter(r => r.id !== id);
  });
  return null;
}

// Same routes and JSON shapes as the server, answered from this phone.
async function api(method, url, body) {
  if (!dataKey) throw new Error(LOCKED_ERROR);
  if (url.startsWith("/api/goals")) return goalRoute(method, url, body);
  const item =
    /^\/api\/(entries|repayments|expenses|payments|repeats)\/(\d{1,18})$/
      .exec(url);
  const skipped = /^\/api\/repeats\/(\d{1,18})\/skip$/.exec(url);
  const sub = /^\/api\/entries\/(\d{1,18})\/repayments$/.exec(url);
  const month = /^\/api\/expenses\?month=(.*)$/.exec(url);
  const plan = /^\/api\/entries\/(\d{1,18})\/plan$/.exec(url);
  const confirmed = /^\/api\/payments\/(\d{1,18})\/confirm$/.exec(url);
  if (url === "/api/entries" && method === "GET") return listEntries();
  if (url === "/api/entries" && method === "POST") return createEntry(body);
  if (url === "/api/people" && method === "GET") {
    return { people: listPeople(listEntries().entries) };
  }
  if (url === "/api/people/payment" && method === "POST") {
    return recordPersonPayment(body);
  }
  if (url === "/api/people/clear" && method === "POST") {
    return clearPerson(body);
  }
  if (sub && method === "POST") return createRepayment(Number(sub[1]), body);
  if (plan && method === "PUT") return setPlan(Number(plan[1]), body);
  if (plan && method === "DELETE") return removePlan(Number(plan[1]));
  if (month && method === "GET") return listExpenses(month[1]);
  if (url === "/api/expenses" && method === "POST") return createExpense(body);
  if (url === "/api/payments" && method === "GET") return listPayments();
  if (url === "/api/payments" && method === "POST") return createPayment(body);
  if (confirmed && method === "POST") {
    return confirmPayment(Number(confirmed[1]));
  }
  if (url === "/api/repeats" && method === "GET") return listRepeats();
  if (skipped && method === "POST") return skipRepeat(Number(skipped[1]));
  if (url === "/api/usual" && method === "GET") return usualPurchases();
  if (url === "/api/limits" && method === "GET") return getLimits();
  if (url === "/api/limits" && method === "PUT") return setLimits(body);
  if (url === "/api/upi" && method === "PUT") return setUpi(body);
  if (url === "/api/upi" && method === "DELETE") return removeUpi();
  if (item && item[1] === "entries" && method === "PUT") {
    return updateEntry(Number(item[2]), body);
  }
  if (item && item[1] === "expenses" && method === "PUT") {
    return updateExpense(Number(item[2]), body);
  }
  if (item && method === "DELETE") {
    return deleteRow(item[1], Number(item[2]));
  }
  throw notFound();
}
