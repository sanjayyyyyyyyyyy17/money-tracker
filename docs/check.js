// Limits, field validation and the backup format check.
const STORE_KEY = "money-tracker-v1";
const CORRUPT_PREFIX = STORE_KEY + "-corrupt-";
const KINDS = ["investment", "loan", "debt"];
const CATEGORIES = ["food", "groceries", "travel", "home", "bills",
  "shopping", "health", "fun", "other"];
const MAX_CENTS = 100000000000000n;
const MAX_UNITS = 1e12;
const MAX_NAME_CHARS = 100;
const MAX_NOTE_CHARS = 500;
const MAX_SHARES = 20;
const SAVE_ERROR =
  "Couldn't save on this phone: storage is full or blocked";

// 7, so that an older copy of the app refuses this data instead of silently
// dropping savings goals on its next save.
const DATA_VERSION = 7;
const REPEAT_EVERY = ["week", "month", "year"];
const emptyData = () => ({ version: DATA_VERSION, next_entry_id: 1,
  next_repayment_id: 1, next_expense_id: 1, entries: [], repayments: [],
  expenses: [], payments: [], next_repeat_id: 1, repeats: [],
  limits: { total_cents: null, by_category: {} }, upi: null,
  next_goal_id: 1, goals: [] });
const copy = value => JSON.parse(JSON.stringify(value));
const chars = text => [...text].length;
const isId = n => Number.isSafeInteger(n) && n > 0;
const daysIn = month => new Date(Date.UTC(Number(month.slice(0, 4)),
  Number(month.slice(5)), 0)).getUTCDate();

const plain = cents =>
  Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");

function parseAmount(value) {
  const invalid = new Error("Enter a valid amount");
  if (typeof value !== "string" && typeof value !== "number") throw invalid;
  const text = String(value).trim();
  const positive = "Amount must be greater than zero";
  if (/^\d{1,13}(\.\d{1,2})?$/.test(text)) {
    const [whole, frac = ""] = text.split(".");
    const cents = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
    if (cents === 0n) throw new Error(positive);
    if (cents > MAX_CENTS) throw new Error("Amount is too large");
    return Number(cents);
  }
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text)) throw invalid;
  if (Number(text) <= 0) throw new Error(positive);
  if (Number(text) > MAX_UNITS) throw new Error("Amount is too large");
  if (/\.\d{3}/.test(text)) {
    throw new Error("Amount can have at most 2 decimal places");
  }
  throw invalid;
}

function isDate(value) {
  const match = typeof value === "string" &&
    /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match || match[1] === "0000") return false;
  const d = new Date(0);
  d.setUTCFullYear(+match[1], match[2] - 1, +match[3]);
  return d.toISOString().slice(0, 10) === value;
}

function parseDate(value) {
  if (!isDate(value)) throw new Error("Choose a date");
  return value;
}

function parseNote(value) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || chars(value) > MAX_NOTE_CHARS) {
    throw new Error("Note must be 500 characters or fewer");
  }
  return value;
}

function parseKind(value) {
  if (!KINDS.includes(value)) {
    throw new Error("Kind must be investment, loan or debt");
  }
  return value;
}

function parseName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name) throw new Error("Enter a name");
  if (chars(name) > MAX_NAME_CHARS) {
    throw new Error("Name must be 100 characters or fewer");
  }
  return name;
}

const parseEntry = body => ({ kind: parseKind(body.kind),
  name: parseName(body.name), amount_cents: parseAmount(body.amount),
  date: parseDate(body.date), note: parseNote(body.note) });

function parseCategory(value) {
  if (!CATEGORIES.includes(value)) throw new Error("Choose a category");
  return value;
}

const parseExpense = body => ({ category: parseCategory(body.category),
  amount_cents: parseAmount(body.amount), date: parseDate(body.date),
  note: parseNote(body.note) });

// The friends' part of a purchase, as typed on the sheet.
function parseShares(value, totalCents) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_SHARES) {
    throw new Error("Split with up to 20 people");
  }
  const shares = value.map(item => {
    if (typeof item?.name !== "string" || !item.name.trim()) {
      throw new Error("Enter each person's name");
    }
    return { name: parseName(item.name),
      amount_cents: parseAmount(item.amount) };
  });
  if (shares.reduce((sum, s) => sum + s.amount_cents, 0) > totalCents) {
    throw new Error("The shares add up to more than the amount");
  }
  return shares;
}

// What was paid in full for a purchase that was split.
function checkPaid(row, kept, label) {
  const paid = row.paid_cents;
  if (paid === undefined) return kept;
  if (!Number.isSafeInteger(paid) || paid <= kept.amount_cents ||
      paid > Number(MAX_CENTS)) {
    throw new Error(`${label} has a bad split`);
  }
  return { ...kept, paid_cents: paid };
}

// The friend who paid for a purchase, who is owed all of it.
function checkPayer(row, kept, label) {
  if (row.paid_by === undefined) return kept;
  const bad = new Error(`${label} has a bad payer`);
  if (row.paid_cents !== undefined) throw bad;
  try {
    return { ...kept, paid_by: parseName(row.paid_by) };
  } catch (failure) {
    throw bad;
  }
}

// The stored shares of a waiting payment, already in cents.
function checkShares(row, kept, label) {
  const bad = new Error(`${label} has a bad split`);
  const given = row.shares === undefined ? [] : row.shares;
  if (!Array.isArray(given) || given.length > MAX_SHARES) throw bad;
  let left = kept.amount_cents;
  const shares = given.map(share => {
    const cents = share?.amount_cents;
    if (!Number.isSafeInteger(cents) || cents <= 0) throw bad;
    left -= cents;
    try {
      return { name: parseName(share.name), amount_cents: cents };
    } catch (failure) {
      throw bad;
    }
  });
  if (left < 0) throw bad;
  return { ...kept, shares };
}

// How often a waiting payment repeats, or which repeat it pays.
function checkRepeatChoice(row, kept, label) {
  const { every, repeat_id } = row;
  if ((every !== undefined && !REPEAT_EVERY.includes(every)) ||
      (repeat_id !== undefined && !isId(repeat_id))) {
    throw new Error(`${label} has a bad repeat`);
  }
  return { ...kept, ...(every === undefined ? {} : { every }),
    ...(repeat_id === undefined ? {} : { repeat_id }) };
}

// Checks a stored or imported backup and returns a clean copy of it.
function checkBackup(raw) {
  const fail = reason => { throw new Error(reason); };
  if (!raw || ![1, 2, 3, 4, 5, 6, DATA_VERSION].includes(raw.version)) {
    fail("unsupported version");
  }
  if (!Array.isArray(raw.entries) || !Array.isArray(raw.repayments)) {
    fail("entries or repayments are missing");
  }
  // Version 1 was written before spending existed.
  const spending = raw.version === 1 ? [] : raw.expenses;
  if (!Array.isArray(spending)) fail("spending is missing");
  // Absent from backups written before payments could wait.
  const waiting = raw.payments === undefined ? [] : raw.payments;
  if (!Array.isArray(waiting)) fail("waiting payments are missing");
  const common = (row, seen, label) => {
    if (!row || !isId(row.id) || seen.has(row.id)) {
      fail(`${label} has a bad or repeated id`);
    }
    if (!isId(row.amount_cents) || row.amount_cents > Number(MAX_CENTS)) {
      fail(`${label} has a bad amount`);
    }
    if (!isDate(row.date)) fail(`${label} has a bad date`);
    if (typeof row.note !== "string") fail(`${label} has a bad note`);
    if (typeof row.created_at !== "string") {
      fail(`${label} has no created_at`);
    }
    seen.set(row.id, row.amount_cents);
    return { id: row.id, amount_cents: row.amount_cents,
      date: row.date, note: parseNote(row.note),
      created_at: row.created_at };
  };
  const owed = new Map();
  const entries = raw.entries.map((row, i) => {
    const base = common(row, owed, `entry ${i + 1}`);
    const entry =
      { ...base, kind: parseKind(row.kind), name: parseName(row.name) };
    return row.plan === undefined ? entry
      : checkPlan(row.plan, entry, `entry ${i + 1}`);
  });
  const paidIds = new Map();
  const repayments = raw.repayments.map((row, i) => {
    const base = common(row, paidIds, `return ${i + 1}`);
    if (!owed.has(row.entry_id)) {
      fail(`return ${i + 1} belongs to a missing entry`);
    }
    owed.set(row.entry_id, owed.get(row.entry_id) - row.amount_cents);
    if (owed.get(row.entry_id) < 0) {
      fail("returns add up to more than the amount put out");
    }
    return { ...base, entry_id: row.entry_id };
  });
  const spentIds = new Map();
  const spentRow = kind => (row, i) => {
    const base = common(row, spentIds, `${kind} ${i + 1}`);
    return { ...base, category: parseCategory(row.category) };
  };
  const expenses = spending.map((row, i) => {
    const label = `purchase ${i + 1}`;
    return checkPayer(row, checkPaid(row, spentRow("purchase")(row, i), label),
      label);
  });
  // Only a link to a purchase that is there is kept.
  const bought = new Set(expenses.map(e => e.id));
  entries.forEach((entry, i) => {
    const { expense_id } = raw.entries[i];
    if (bought.has(expense_id)) entry.expense_id = expense_id;
  });
  const payments = waiting.map((row, i) => {
    const label = `waiting payment ${i + 1}`;
    return checkRepeatChoice(row, checkShares(row,
      spentRow("waiting payment")(row, i), label), label);
  });
  const repeats = checkRepeats(raw.repeats, common);
  const limits = checkLimits(raw.limits);
  const upi = checkUpi(raw.upi);
  const goals = checkGoals(raw.goals);
  const nextId = (given, rows) => {
    const least = rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    return isId(given) && given >= least ? given : least;
  };
  return { version: DATA_VERSION,
    next_entry_id: nextId(raw.next_entry_id, entries),
    next_repayment_id: nextId(raw.next_repayment_id, repayments),
    next_expense_id: nextId(
      raw.version === 1 ? 1 : raw.next_expense_id,
      [...expenses, ...payments]),
    next_repeat_id: nextId(raw.next_repeat_id, repeats),
    next_goal_id: nextId(raw.next_goal_id,
      goals.flatMap(g => [g, ...g.moves])),
    entries, repayments, expenses, payments, repeats, limits, upi, goals };
}
