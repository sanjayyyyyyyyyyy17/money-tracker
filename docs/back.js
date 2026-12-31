// The Coming back screen: one line per friend and per investment.
const SEARCH_FROM = 6;
let backPeople = [];
let shownQuery = "";

function shortDate(date) {
  const month = MONTHS[Number(date.slice(5, 7)) - 1].slice(0, 3);
  const text = `${Number(date.slice(8))} ${month}`;
  const year = date.slice(0, 4);
  return year === today().slice(0, 4) ? text : `${text} ${year}`;
}

// Where a person stands: the icon and words for the net of both sides.
function standing({ net_cents, owed_cents, owing_cents }) {
  const both = owed_cents > 0 && owing_cents > 0;
  if (net_cents > 0) {
    return { icon: "money-lent",
      detail: both ? "Owes you, after what you owe" : "Owes you" };
  }
  if (net_cents < 0) {
    return { icon: "owed",
      detail: both ? "You owe, after what they owe" : "You owe" };
  }
  return { icon: "settled", detail: "You're even" };
}

// The earliest next installment, when only the side that counts is open.
function nextOfPerson({ net_cents, loans, debts }) {
  const [side, other] = net_cents > 0 ? [loans, debts] : [debts, loans];
  if (!net_cents || other.some(isOpen)) return null;
  return side.filter(e => isOpen(e) && e.plan).map(e => e.plan.next)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
}

function personLine(person) {
  const open = () => openPerson(person.key);
  if (!person.open) {
    return openLine("settled", person.name, "Settled", "", open);
  }
  const { icon, detail } = standing(person);
  const next = nextOfPerson(person);
  const due = next ? `, ${next.due ? "" : "next "}${nextAmount(next)}` : "";
  return openLine(icon, person.name, detail + due,
    rupees(Math.abs(person.net_cents)), open);
}

function investmentLine(entry) {
  const open = () => openEntry(entry.id);
  if (entry.status === "settled") {
    return openLine("settled", entry.name, "All back",
      rupees(entry.amount_cents), open);
  }
  const detail = entry.repaid_cents
    ? `${rupees(entry.repaid_cents)} of ${rupees(entry.amount_cents)} is back`
    : shortDate(entry.date);
  return openLine("investment", entry.name, detail,
    rupees(entry.outstanding_cents), open);
}

const matches = (query, name, entries) =>
  [name, ...entries.map(e => e.note)].join("\n").toLowerCase()
    .includes(query);

const backSection = (title, rows) => rows.length
  ? [el("h2", { textContent: title }), ...rows] : [];

function emptyBack() {
  return el("div", { className: "empty" },
    el("img", { src: "./art/no-entries.svg?v=14", alt: "" }),
    el("h2", { textContent: "Nothing to come back yet" }),
    el("p", { textContent: "Add money you've lent, owe or invested. " +
      "Each return joins the stick back together." }));
}

// A row with the key that closeUpRows knows it by.
function keyed(row, key) {
  row.dataset.row = key;
  return row;
}

// Draws again, and lets each row that is gone close up instead of vanishing.
// While a sheet covers the list it waits (see .going in app.css).
function closeUpRows(boxes, draw) {
  const rowsIn = box => [...box.querySelectorAll("[data-row]")];
  const before = boxes.map(box => rowsIn(box).map(node =>
    ({ node, key: node.dataset.row, height: node.offsetHeight })));
  draw();
  if (calm()) return;
  boxes.forEach((box, i) => {
    const rows = rowsIn(box);
    const now = new Map(rows.map(node => [node.dataset.row, node]));
    // Stands for the previous earlier row.
    let last = null;
    for (const { node, key, height } of before[i]) {
      if (now.has(key)) {
        last = now.get(key);
      } else if (height > 0) {
        node.classList.add("going");
        node.inert = true;
        node.setAttribute("aria-hidden", "true");
        node.style.height = `${height}px`;
        if (last) last.after(node);
        else if (rows.length) rows[0].before(node);
        else box.append(node);
        node.addEventListener("animationend", () => node.remove(),
          { once: true });
        last = node;
      }
    }
  });
}

function renderBackLists() {
  const query = $("search").value.trim().toLowerCase();
  const people = backPeople.filter(
    p => matches(query, p.name, [...p.loans, ...p.debts]));
  const investments = state.entries.filter(
    e => e.kind === "investment" && matches(query, e.name, [e]));
  $("back-people").replaceChildren(...backSection("Friends",
    people.filter(p => p.open)
      .map(p => keyed(personLine(p), p.key))));
  $("back-investments").replaceChildren(...backSection("Investments",
    investments.filter(e => e.status === "open")
      .map(e => keyed(investmentLine(e), String(e.id)))));
  const settled = [...people.filter(p => !p.open).map(personLine),
    ...investments.filter(e => e.status === "settled").map(investmentLine)];
  // Left as the person had it, except that a search opens it for a while.
  const open = query !== "" || (shownQuery === "" &&
    Boolean($("back-settled").querySelector("details")?.open));
  shownQuery = query;
  $("back-settled").replaceChildren(...(settled.length ? [el("details",
    { open },
    el("summary", { textContent: `Settled (${settled.length})` }),
    ...settled)] : []));
  if (!state.entries.length) {
    $("back-people").replaceChildren(emptyBack());
  } else if (query && !people.length && !investments.length) {
    $("back-people").replaceChildren(asideLine("Nothing matches."));
  }
}

// What the stick shows: the entries still open. One that is all back would
// otherwise stay in the sum for good. With none open, the closed stick stays.
function openTotals() {
  const own = state.entries.filter(e => e.kind !== "debt");
  const open = own.filter(isOpen);
  return totals(open.length ? open : own);
}

function renderBack({ summary }, people) {
  backPeople = people;
  const { total_out_cents: out, total_returned_cents: returned,
    outstanding_cents: left } = openTotals();
  const owing = summary.by_kind.debt.outstanding_cents;
  showTotal($("back-total"), left);
  $("back-aside").textContent = out && !left ? "Everything is back"
    : `Still to come back${out ? `, of ${rupees(out)} put out` : ""}`;
  $("back-owe").textContent = owing ? `You owe ${rupees(owing)}` : "";
  $("back-stick").hidden = !out;
  $("back-stick").replaceChildren(...(out ? [drawReturnStick(returned, out),
    el("figcaption", { textContent:
      "The closed part is back. The open part is still out." })] : []));
  const investments = state.entries.filter(e => e.kind === "investment");
  $("search").hidden = people.length + investments.length < SEARCH_FROM;
  // A hidden search must not go on filtering.
  if ($("search").hidden) $("search").value = "";
  renderBackDue();
  closeUpRows([$("back-people"), $("back-investments")], renderBackLists);
}

// Called when the app locks: no figure or name may stay in the page.
function clearBack() {
  closeSheets();
  clearPeopleNames();
  backPeople = [];
  markBackDue(false);
  for (const id of ["back-total", "back-aside", "back-owe", "back-stick",
    "back-due", "back-people", "back-investments", "back-settled"]) {
    $(id).replaceChildren();
  }
  $("search").value = "";
}

$("search").oninput = renderBackLists;
