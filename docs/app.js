const CURRENCY = "INR";
const formatter = new Intl.NumberFormat("en-IN",
  { style: "currency", currency: CURRENCY });
const FILTERS = {
  All: () => true,
  Investments: e => e.kind === "investment",
  Loans: e => e.kind === "loan",
  Open: e => e.status === "open",
  Settled: e => e.status === "settled"
};
const state = { entries: [], filter: "All", expanded: new Set() };
const $ = id => document.getElementById(id);
const money = cents => formatter.format(cents / 100);
const plain = cents =>
  Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");

// Text is only ever added as text nodes, so user input is never parsed.
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function today() {
  const d = new Date();
  const two = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const STORE_KEY = "money-tracker-v1";
const CORRUPT_PREFIX = STORE_KEY + "-corrupt-";
const KINDS = ["investment", "loan"];
const MAX_CENTS = 100000000000000n;
const MAX_UNITS = 1e12;
const MAX_NAME_CHARS = 100;
const MAX_NOTE_CHARS = 500;
const SAVE_ERROR =
  "Couldn't save on this phone: storage is full or blocked";

const emptyData = () => ({ version: 1, next_entry_id: 1,
  next_repayment_id: 1, entries: [], repayments: [] });
const copy = value => JSON.parse(JSON.stringify(value));
const chars = text => [...text].length;
let writesBlocked = false;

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
  if (!isDate(value)) throw new Error("Date must be YYYY-MM-DD");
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
    throw new Error("Kind must be investment or loan");
  }
  return value;
}

function parseName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || chars(name) > MAX_NAME_CHARS) {
    throw new Error("Name must be 1 to 100 characters");
  }
  return name;
}

const parseEntry = body => ({ kind: parseKind(body.kind),
  name: parseName(body.name), amount_cents: parseAmount(body.amount),
  date: parseDate(body.date), note: parseNote(body.note) });

// Checks a stored or imported backup and returns a clean copy of it.
function checkBackup(raw) {
  const fail = reason => { throw new Error(reason); };
  const isId = n => Number.isSafeInteger(n) && n > 0;
  if (!raw || raw.version !== 1) fail("unsupported version");
  if (!Array.isArray(raw.entries) || !Array.isArray(raw.repayments)) {
    fail("entries or repayments are missing");
  }
  const common = (row, seen, label) => {
    if (!row || !isId(row.id) || seen.has(row.id)) {
      fail(`${label} has a bad or repeated id`);
    }
    if (!isId(row.amount_cents) || row.amount_cents > Number(MAX_CENTS)) {
      fail(`${label} has a bad amount`);
    }
    if (typeof row.note !== "string") fail(`${label} has a bad note`);
    if (typeof row.created_at !== "string") {
      fail(`${label} has no created_at`);
    }
    seen.set(row.id, row.amount_cents);
    return { id: row.id, amount_cents: row.amount_cents,
      date: parseDate(row.date), note: parseNote(row.note),
      created_at: row.created_at };
  };
  const owed = new Map();
  const entries = raw.entries.map((row, i) => {
    const base = common(row, owed, `entry ${i + 1}`);
    return { ...base, kind: parseKind(row.kind), name: parseName(row.name) };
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
  const nextId = (given, rows) => {
    const least = rows.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    return isId(given) && given >= least ? given : least;
  };
  return { version: 1,
    next_entry_id: nextId(raw.next_entry_id, entries),
    next_repayment_id: nextId(raw.next_repayment_id, repayments),
    entries, repayments };
}

// The bad value stays where it is until a copy of it is safely stored.
function keepCorrupt(raw) {
  const kept = Object.keys(localStorage).some(key =>
    key.startsWith(CORRUPT_PREFIX) && localStorage.getItem(key) === raw);
  if (!kept) localStorage.setItem(CORRUPT_PREFIX + Date.now(), raw);
}

function readStore() {
  const banner = $("storage-banner");
  let raw;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch (failure) {
    writesBlocked = true;
    banner.textContent = "Couldn't read the data saved on this phone: " +
      failure.message;
    return emptyData();
  }
  if (raw === null) return emptyData();
  try {
    return checkBackup(JSON.parse(raw));
  } catch (failure) {
    banner.textContent = "The data saved on this phone is damaged " +
      `(${failure.message}). `;
  }
  try {
    keepCorrupt(raw);
    banner.textContent += "A copy was kept and the app started empty.";
  } catch (failure) {
    writesBlocked = true;
    banner.textContent += "No copy could be made, so nothing will be saved.";
  }
  return emptyData();
}

let store = readStore();

function save(next) {
  if (writesBlocked) throw new Error(SAVE_ERROR);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch (failure) {
    throw new Error(SAVE_ERROR, { cause: failure });
  }
  store = next;
}

function change(apply) {
  const next = copy(store);
  const result = apply(next);
  save(next);
  return result;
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
    status: outstanding === 0 ? "settled" : "open", repayments };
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
  const summary = totals(entries);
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

function createEntry(body) {
  const values = parseEntry(body);
  return change(data => {
    const row = { id: data.next_entry_id++, ...values,
      created_at: timestamp() };
    data.entries.push(row);
    return entryJson(data, row);
  });
}

function updateEntry(id, body) {
  const values = parseEntry(body);
  return change(data => {
    const row = findRow(data.entries, id);
    const repaid = entryJson(data, row).repaid_cents;
    if (values.amount_cents < repaid) {
      throw new Error("Amount can't be less than what's already " +
        `been returned (${plain(repaid)})`);
    }
    Object.assign(row, values);
    return entryJson(data, row);
  });
}

function createRepayment(entryId, body) {
  const values = { amount_cents: parseAmount(body.amount),
    date: parseDate(body.date), note: parseNote(body.note) };
  return change(data => {
    const entry = findRow(data.entries, entryId);
    const owed = entryJson(data, entry).outstanding_cents;
    if (values.amount_cents > owed) {
      throw new Error("That's more than what's still owed " +
        `(${plain(owed)})`);
    }
    const row = { id: data.next_repayment_id++, entry_id: entryId,
      ...values, created_at: timestamp() };
    data.repayments.push(row);
    return repaymentJson(row);
  });
}

function deleteRow(table, id) {
  change(data => {
    findRow(data[table], id);
    data[table] = data[table].filter(r => r.id !== id);
    if (table === "entries") {
      data.repayments = data.repayments.filter(r => r.entry_id !== id);
    }
  });
  return null;
}

// Same routes and JSON shapes as the server, answered from this phone.
async function api(method, url, body) {
  const item = /^\/api\/(entries|repayments)\/(\d{1,18})$/.exec(url);
  const sub = /^\/api\/entries\/(\d{1,18})\/repayments$/.exec(url);
  if (url === "/api/entries" && method === "GET") return listEntries();
  if (url === "/api/entries" && method === "POST") return createEntry(body);
  if (sub && method === "POST") return createRepayment(Number(sub[1]), body);
  if (item && item[1] === "entries" && method === "PUT") {
    return updateEntry(Number(item[2]), body);
  }
  if (item && method === "DELETE") {
    return deleteRow(item[1], Number(item[2]));
  }
  throw notFound();
}

function field(label, props) {
  const input = el("input", props);
  const caption = el("span", { textContent: label });
  return { input, caption, node: el("label", {}, caption, input) };
}

function makeForm(fields, extra, submitText, send, onCancel) {
  const error = el("p", { className: "error" });
  const submit = el("button", { className: "primary", textContent: submitText });
  const buttons = el("div", { className: "row" }, submit);
  if (onCancel) {
    buttons.append(el("button",
      { type: "button", textContent: "Cancel", onclick: onCancel }));
  }
  const grid = el("div", { className: "grid" },
    ...Object.values(fields).map(f => f.node));
  const form = el("form", {}, ...extra, grid, buttons, error);
  form.onsubmit = async event => {
    event.preventDefault();
    error.textContent = "";
    submit.disabled = true;
    try {
      await send();
      await load();
    } catch (failure) {
      error.textContent = failure.message;
    }
    submit.disabled = false;
  };
  return form;
}

function moneyFields(amount, date, note) {
  return {
    amount: field("Amount", { type: "number", step: "0.01", min: "0.01",
      inputMode: "decimal", required: true, value: amount }),
    date: field("Date", { type: "date", required: true, value: date }),
    note: field("Note (optional)", { maxLength: 500, value: note })
  };
}

const values = fields => Object.fromEntries(
  Object.entries(fields).map(([key, f]) => [key, f.input.value]));

function entryForm(entry, onCancel) {
  const fields = {
    name: field("", { maxLength: 100, required: true,
      value: entry ? entry.name : "" }),
    ...moneyFields(entry ? plain(entry.amount_cents) : "",
      entry ? entry.date : today(), entry ? entry.note : "")
  };
  let kind = entry ? entry.kind : "investment";
  const rename = () => fields.name.caption.textContent =
    kind === "loan" ? "Person's name" : "Investment name";
  const group = "kind-" + (entry ? entry.id : "new");
  const radios = [["investment", "Investment"], ["loan", "Money lent"]].map(
    ([value, text]) => el("label", {}, el("input", { type: "radio",
      name: group, checked: value === kind,
      onchange: () => { kind = value; rename(); } }), text));
  rename();
  return makeForm(fields, [el("div", { className: "kinds" }, ...radios)],
    entry ? "Save" : "Add", async () => {
      const body = { kind, ...values(fields) };
      if (entry) return api("PUT", `/api/entries/${entry.id}`, body);
      await api("POST", "/api/entries", body);
      for (const key of ["name", "amount", "note"]) fields[key].input.value = "";
      fields.date.input.value = today();
    }, onCancel);
}

function returnForm(entry, onCancel) {
  const fields = moneyFields(plain(entry.outstanding_cents), today(), "");
  return makeForm(fields, [], "Save return", () =>
    api("POST", `/api/entries/${entry.id}/repayments`, values(fields)),
    onCancel);
}

function deleteButton(text, question, url) {
  return el("button", { textContent: text, onclick: async () => {
    if (!confirm(question)) return;
    try {
      await api("DELETE", url);
      await load();
    } catch (failure) {
      $("banner").textContent = failure.message;
    }
  } });
}

function repaymentList(entry) {
  const rows = entry.repayments.map(r => el("div", { className: "repayment" },
    el("span", { textContent: [r.date, money(r.amount_cents), r.note]
      .filter(Boolean).join(" - ") }),
    deleteButton("Delete", "Delete this return?", `/api/repayments/${r.id}`)));
  const details = el("details", { open: state.expanded.has(entry.id) },
    el("summary", { textContent: `Returns (${rows.length})` }), ...rows);
  details.ontoggle = () =>
    state.expanded[details.open ? "add" : "delete"](entry.id);
  return details;
}

function card(entry) {
  const slot = el("div", {});
  const close = () => slot.replaceChildren();
  const show = form => slot.replaceChildren(
    el("div", { className: "row" }), form);
  const actions = el("div", { className: "row" });
  if (entry.status === "open") {
    actions.append(el("button", { className: "primary",
      textContent: "Record return",
      onclick: () => show(returnForm(entry, close)) }));
  }
  actions.append(
    el("button", { textContent: "Edit",
      onclick: () => show(entryForm(entry, close)) }),
    deleteButton("Delete", `Delete "${entry.name}" and its returns?`,
      `/api/entries/${entry.id}`));
  const head = el("div", {},
    el("span", { className: `badge ${entry.kind}`,
      textContent: entry.kind === "loan" ? "Loan" : "Investment" }), " ",
    el("strong", { textContent: entry.name }), " ",
    el("span", { className: "muted", textContent: entry.date }), " ");
  if (entry.status === "settled") {
    head.append(el("span", { className: "badge done", textContent: "Settled" }));
  }
  return el("article", { className: "box" }, head,
    el("div", { className: "muted", textContent: entry.note }),
    el("div", { textContent: `Principal ${money(entry.amount_cents)} | ` +
      `Returned ${money(entry.repaid_cents)} | ` +
      `Outstanding ${money(entry.outstanding_cents)}` }),
    el("progress", { max: entry.amount_cents, value: entry.repaid_cents }),
    actions, slot,
    ...(entry.repayments.length ? [repaymentList(entry)] : []));
}

function renderList() {
  const query = $("search").value.trim().toLowerCase();
  const shown = state.entries.filter(e => FILTERS[state.filter](e) &&
    (e.name + "\n" + e.note).toLowerCase().includes(query));
  const empty = state.entries.length ? "Nothing matches."
    : "No entries yet. Add your first investment or loan above.";
  $("list").replaceChildren(...(shown.length ? shown.map(card)
    : [el("p", { className: "box muted", textContent: empty })]));
}

function renderSummary(summary) {
  const box = (title, ...lines) => el("div", { className: "box" },
    el("div", { className: "muted", textContent: title }), ...lines);
  $("cards").replaceChildren(...[
    ["Total put out", summary.total_out_cents],
    ["Returned so far", summary.total_returned_cents],
    ["Still to come back", summary.outstanding_cents]
  ].map(([title, cents]) =>
    box(title, el("div", { className: "big", textContent: money(cents) }))));
  $("headline").textContent = "When everything comes back you'll have " +
    `${money(summary.total_out_cents)} back in hand (principal only)`;
  $("split").replaceChildren(...[["Investments", "investment"],
    ["Loans", "loan"]].map(([title, kind]) => {
      const t = summary.by_kind[kind];
      return box(title, el("div", { textContent:
        `Out ${money(t.total_out_cents)} | ` +
        `Returned ${money(t.total_returned_cents)} | ` +
        `Outstanding ${money(t.outstanding_cents)}` }));
    }));
}

async function load() {
  try {
    const data = await api("GET", "/api/entries");
    state.entries = data.entries;
    renderSummary(data.summary);
    renderList();
    renderBackupStatus();
    $("banner").textContent = "";
  } catch (failure) {
    $("banner").textContent = "Could not load: " + failure.message;
  }
}

const LAST_BACKUP_KEY = "money-tracker-last-backup";
const STALE_BACKUP_DAYS = 30;
const DAY_MS = 86400000;
const REVOKE_DELAY_MS = 60000;

function renderBackupStatus() {
  let last = null;
  try {
    last = localStorage.getItem(LAST_BACKUP_KEY);
  } catch (failure) {
    $("backup-error").textContent = failure.message;
  }
  if (!isDate(last)) last = null;
  const stale = !last || (store.entries.length > 0 &&
    (Date.parse(today()) - Date.parse(last)) / DAY_MS > STALE_BACKUP_DAYS);
  const line = $("last-backup");
  line.textContent = last ? `Last backup: ${last}` : "No backup yet";
  line.className = stale ? "error" : "muted";
}

function download(file) {
  const url = URL.createObjectURL(file);
  el("a", { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

async function exportBackup() {
  $("backup-error").textContent = "";
  const file = new File([JSON.stringify(store, null, 2)],
    `money-tracker-backup-${today()}.json`, { type: "application/json" });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file],
        title: "Money tracker backup" });
    } else {
      download(file);
    }
  } catch (failure) {
    if (failure.name !== "AbortError") {
      $("backup-error").textContent =
        "Couldn't export the backup: " + failure.message;
    }
    return;
  }
  try {
    localStorage.setItem(LAST_BACKUP_KEY, today());
  } catch (failure) {
    $("backup-error").textContent = SAVE_ERROR;
  }
  renderBackupStatus();
}

const MAX_BACKUP_BYTES = 2 * 1024 * 1024;

async function importBackup(file) {
  $("backup-error").textContent = "";
  if (file.size > MAX_BACKUP_BYTES) {
    $("backup-error").textContent =
      "This file isn't a valid backup: it is too large";
    return;
  }
  let data;
  try {
    data = checkBackup(JSON.parse(await file.text()));
  } catch (failure) {
    const reason = failure instanceof SyntaxError
      ? "it isn't readable JSON" : failure.message;
    $("backup-error").textContent =
      `This file isn't a valid backup: ${reason}`;
    return;
  }
  if (!confirm("Replace everything on this phone with " +
      `${data.entries.length} entries from the backup?`)) return;
  try {
    save(data);
  } catch (failure) {
    $("backup-error").textContent = failure.message;
    return;
  }
  state.expanded.clear();
  await load();
}

function eraseAll() {
  if (!confirm("Erase every entry and return on this phone?")) return;
  if (!confirm("This can't be undone. Erase everything?")) return;
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(STORE_KEY) || key === LAST_BACKUP_KEY) {
        localStorage.removeItem(key);
      }
    }
  } catch (failure) {
    $("banner").textContent = "Couldn't erase: " + failure.message;
    return;
  }
  writesBlocked = false;
  $("storage-banner").textContent = "";
  store = emptyData();
  state.expanded.clear();
  load();
}

$("export").onclick = exportBackup;
$("erase").onclick = eraseAll;
$("import").onclick = () => $("import-file").click();
$("import-file").onchange = async event => {
  const [file] = event.target.files;
  if (file) await importBackup(file);
  event.target.value = "";
};

for (const name of Object.keys(FILTERS)) {
  $("tabs").append(el("button", { textContent: name,
    className: name === state.filter ? "on" : "", onclick: event => {
      state.filter = name;
      for (const b of $("tabs").children) b.className = "";
      event.target.className = "on";
      renderList();
    } }));
}
$("search").oninput = renderList;
// Another open copy of the app saved: pick up its data instead of
// overwriting it on our next save.
window.addEventListener("storage", event => {
  if (event.key !== STORE_KEY && event.key !== null) return;
  store = readStore();
  load();
});
$("add").append(entryForm(null));
load();
navigator.storage?.persist?.()?.catch(() => {});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js");
}
