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

// Text is only ever added as text nodes, so user input is never parsed.
function el(tag, props, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function svgIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = document.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "glyph");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

function today() {
  const d = new Date();
  const two = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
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
  if (!dataKey) return;
  try {
    const data = await api("GET", "/api/entries");
    state.entries = data.entries;
    renderSummary(data.summary);
    renderList();
    renderBackupStatus();
    await loadSpending();
    await loadWaiting();
    $("banner").textContent = "";
  } catch (failure) {
    $("banner").textContent = "Could not load: " + failure.message;
  }
}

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

function showPanel(name) {
  for (const button of $("nav").children) {
    const on = button.dataset.panel === name;
    $(`panel-${button.dataset.panel}`).hidden = !on;
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}

for (const button of $("nav").children) {
  button.onclick = () => showPanel(button.dataset.panel);
}
for (const node of document.querySelectorAll("[data-icon]")) {
  node.prepend(svgIcon(node.dataset.icon));
}
const symbol = svgIcon("lock");
symbol.setAttribute("viewBox", "10 4 44 56");
symbol.setAttribute("class", "symbol");
symbol.firstChild.setAttribute("d", SYMBOL);
$("brand").prepend(symbol);
showPanel("spending");

navigator.storage?.persist?.()?.catch(() => {});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js");
}
