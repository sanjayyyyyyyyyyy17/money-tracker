// Repeating purchases and the usual ones: the data side.
const USUAL_DAYS = 60;
const USUAL_LEAST = 2;
const USUAL_MOST = 4;
const WEEK_DAYS = 7;

const isoDay = ms => new Date(ms).toISOString().slice(0, 10);
const monthIndex = date =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

// The start's day, that many months on, held to the month's last day.
function monthsOn(start, months) {
  const index = monthIndex(start) + months;
  const month = `${String(Math.floor(index / 12)).padStart(4, "0")}-` +
    String(index % 12 + 1).padStart(2, "0");
  const day = Math.min(Number(start.slice(8)), daysIn(month));
  return `${month}-${String(day).padStart(2, "0")}`;
}

// The first time it falls due strictly after `after`. Past the year 9999 it
// throws, so a date that can't be read back is never saved.
function nextDue(start, every, after) {
  if (every === "week") {
    const from = Date.parse(start);
    const step = WEEK_DAYS * DAY_MS;
    const count = Math.max(0,
      Math.floor((Date.parse(after) - from) / step) + 1);
    return parseDate(isoDay(from + count * step));
  }
  const step = every === "year" ? 12 : 1;
  let count = Math.max(0,
    Math.floor((monthIndex(after) - monthIndex(start)) / step));
  if (monthsOn(start, count * step) <= after) count++;
  return parseDate(monthsOn(start, count * step));
}

// Called inside the change that records or confirms a purchase.
function trackRepeat(data, purchase, { every, repeat_id }) {
  const { category, amount_cents, note, date } = purchase;
  const repeat = data.repeats.find(r => r.id === repeat_id);
  if (repeat) {
    const next = nextDue(repeat.start, repeat.every, repeat.next);
    Object.assign(repeat, { category, amount_cents, note, next });
  } else if (every) {
    data.repeats.push({ id: data.next_repeat_id++, category, amount_cents,
      note, every, start: date, next: nextDue(date, every, date),
      created_at: timestamp() });
  }
}

// The stored repeats of a backup; `common` checks what every row has.
function checkRepeats(rows = [], common) {
  if (!Array.isArray(rows)) {
    throw new Error("repeating purchases are damaged");
  }
  const seen = new Map();
  return rows.map((row, i) => {
    const label = `repeating purchase ${i + 1}`;
    const fail = what => { throw new Error(`${label} has ${what}`); };
    if (!isDate(row?.start) || !isDate(row.next) || row.next < row.start) {
      fail("bad dates");
    }
    const { category, every, next, note } = row;
    if (!CATEGORIES.includes(category)) fail("a bad category");
    if (!REPEAT_EVERY.includes(every)) fail("a bad repeat");
    if (typeof note === "string" && chars(note) > MAX_NOTE_CHARS) {
      fail("a bad note");
    }
    const { date: start, ...base } =
      common({ ...row, date: row.start }, seen, label);
    return { ...base, category, every, start, next };
  });
}

function listRepeats() {
  const now = today();
  const repeats = [...store.repeats]
    .sort((a, b) => a.next.localeCompare(b.next) || a.id - b.id)
    .map(({ id, category, amount_cents, note, every, next }) => ({ id,
      category, amount_cents, note, every, next, due: next <= now,
      waiting: store.payments.some(p => p.repeat_id === id) }));
  return { repeats };
}

async function skipRepeat(id) {
  await change(data => {
    const row = findRow(data.repeats, id);
    row.next = nextDue(row.start, row.every, row.next);
  });
  return null;
}

const usualKey = ({ category, note }) => `${category}\n${personKey(note)}`;

// Purchases made again and again lately, by note, or by amount without one.
function usualPurchases() {
  const now = today();
  const from = isoDay(Date.parse(now) - USUAL_DAYS * DAY_MS);
  const recent = store.expenses.filter(e => e.date >= from &&
    e.date <= now && !e.paid_cents && !e.paid_by)
    .sort((a, b) => byDate(b, a));
  const repeating = new Set(store.repeats.map(usualKey));
  const groups = new Map();
  for (const row of recent) {
    if (repeating.has(usualKey(row))) continue;
    const key = personKey(row.note) ? usualKey(row)
      : `${usualKey(row)}\n${row.amount_cents}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  // Newest first already, and the sort is stable.
  const usual = [...groups.values()]
    .filter(rows => rows.length >= USUAL_LEAST)
    .sort((a, b) => b.length - a.length)
    .slice(0, USUAL_MOST)
    .map(([{ category, note, amount_cents }]) =>
      ({ category, note, amount_cents }));
  return { usual };
}
