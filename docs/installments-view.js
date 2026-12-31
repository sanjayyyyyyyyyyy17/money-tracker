// Installments on screen: the form fields, the entry sheet's part, the plan
// sheet and what is due on Coming back.
const planSheet = makeSheet("plan-sheet");

// Each time, rounded up to a whole rupee but never above what is left.
const eachFor = (left, count) =>
  Math.min(left, Math.ceil(left / (count * 100)) * 100);

function typedCount(input) {
  const text = input.value.trim();
  return /^\d+$/.test(text) ? Number(text) : 0;
}

// Says what will be saved; empty while there is nothing that could be.
function planPreview(left, each, every, start) {
  if (!left || !each || each > left || !isDate(start)) return "";
  const count = Math.ceil(left / each);
  if (count > PLAN_MOST) return "";
  const end = installmentDate({ every, start }, count);
  if (!isDate(end)) return "";
  if (count === 1) {
    return `One payment of ${rupees(left)} on ${shortDate(end)}.`;
  }
  const last = left - (count - 1) * each;
  const many = `${count} installments of ${rupees(each)}`;
  return last < each
    ? `${many}, the last ${rupees(last)}, on ${shortDate(end)}.`
    : `${many}. The last one is on ${shortDate(end)}.`;
}

// `left` gives the cents still to pay back, or null while unknown. `plan` is
// the entry's current one, if it has one.
function planFields({ left, plan }) {
  const field = (inputMode, value) =>
    el("input", { type: "text", inputMode, autocomplete: "off", value });
  const count = field("numeric", "");
  const each = field("decimal", plan ? typedAmount(plan.each_cents) : "");
  const every = el("select", {}, ...["month", "week"].map(value =>
    el("option", { value, textContent: EVERY_NAMES[value] })));
  every.value = plan?.every ?? "month";
  const date = el("input",
    { type: "date", value: plan?.next.date ?? monthsOn(today(), 1) });
  const preview = asideLine("");
  // The one typed last; the other follows from it.
  let source = plan ? each : null;
  const refresh = () => {
    const total = left();
    if (source === count) {
      const times = typedCount(count);
      each.value = total && times ? typedAmount(eachFor(total, times)) : "";
    } else if (source === each) {
      const cents = typedCents(each);
      count.value = total && cents ? String(Math.ceil(total / cents)) : "";
    }
    preview.textContent =
      planPreview(total, typedCents(each), every.value, date.value);
  };
  const often = labelled("How often", every);
  often.className = "choice";
  const node = el("div", { className: "plan" },
    el("div", { className: "pair" }, labelled("How many", count),
      labelled("Each time", each)),
    el("div", { className: "pair" }, often, labelled("First one on", date)),
    preview);
  node.oninput = ({ target }) => {
    if (target === count || target === each) source = target;
    refresh();
  };
  const read = () => {
    if (!shareText(count) && !shareText(each)) {
      throw new Error("Enter how many or how much each time");
    }
    return { every: every.value, start: date.value, each: shareText(each) };
  };
  refresh();
  return { node, read, refresh };
}

// The part of the add form that opens and closes the fields.
function planOption(left) {
  let fields = null;
  const node = el("div", { className: "plan-option" });
  const link = (textContent, onclick) => el("button",
    { type: "button", className: "link", textContent, onclick });
  const open = () => {
    fields = planFields({ left, plan: null });
    node.replaceChildren(fields.node, link("No installments", close));
  };
  const close = () => {
    fields = null;
    node.replaceChildren(link("Pay back in installments", open));
  };
  close();
  return { node, fields: () => fields, refresh: () => fields?.refresh(),
    allow(allowed) {
      if (!allowed) close();
      node.hidden = !allowed;
    } };
}

function nextAmount({ date, left_cents }) {
  const now = today();
  const when = date === now ? "due today"
    : `${date < now ? "was due" : "by"} ${shortDate(date)}`;
  return `${rupees(left_cents)} ${when}`;
}

const nextText = ({ next, count }) =>
  `Installment ${next.number} of ${count}: ${nextAmount(next)}`;

function installmentRow({ date, cents, left_cents }) {
  const note = !left_cents ? "Paid"
    : left_cents !== cents ? `${rupees(left_cents)} still missing`
    : date < today() ? "Late" : "";
  return el("div", { className: "return installment" },
    el("span", { className: "what" },
      el("span", { textContent: shortDate(date) }),
      ...(note ? [el("small", { textContent: note })] : [])),
    el("span", { className: "sum", textContent: rupees(cents) }));
}

// There can be hundreds of rows, so they are built when first looked at.
function installmentList({ rows, done, count }) {
  const list = el("details", {}, el("summary",
    { textContent: `Installments (${done} of ${count} paid)` }));
  list.ontoggle = () => {
    if (list.open && list.children.length === 1) {
      list.append(...rows.map(installmentRow));
    }
  };
  return list;
}

// Sets, changes or removes an open entry's plan.
function openPlan({ id, outstanding_cents, plan }) {
  const fields = planFields({ left: () => outstanding_cents, plan });
  const error = errorLine();
  const url = `/api/entries/${id}/plan`;
  const save = el("button",
    { className: "primary wide", textContent: "Save installments" });
  const remove = plan ? [el("button", { type: "button",
    className: "link danger-text", textContent: "Remove installments" })] : [];
  const run = action => runSheetAction([save, ...remove], error, async () => {
    await action();
    planSheet.close();
    await load();
  });
  remove.forEach(button => {
    button.onclick = () => run(() => api("DELETE", url));
  });
  const form = el("form", { noValidate: true }, fields.node, error, save,
    ...remove);
  form.onsubmit = event => {
    event.preventDefault();
    run(() => api("PUT", url, fields.read()));
  };
  planSheet.title.textContent = "Installments";
  planSheet.body.replaceChildren(form);
  planSheet.open();
}

function payInstallment({ id, kind, name, plan: { next } }, error) {
  const text = `${rupees(next.left_cents)} ` +
    `${kind === "loan" ? "from" : "to"} ${name} recorded`;
  return payDue([], error, text, async () => {
    await api("POST", `/api/entries/${id}/repayments`,
      { amount: typedAmount(next.left_cents), date: today(), note: "" });
    await load();
  });
}

function dueEntryRow(entry, error) {
  const { id, kind, name, note, plan: { next, count } } = entry;
  const title = note ? `${entryTitle(entry)}, ` : "";
  const paid = el("button", { type: "button", className: "paid",
    textContent: "Paid", disabled: payingDue,
    onclick: () => payInstallment(entry, error) });
  paid.setAttribute("aria-label", `Paid ${name}`);
  const row = el("div", { className: "due" },
    iconLine(kind === "loan" ? "money-lent" : "owed", name,
      `${title}${next.number} of ${count}, ${shortDate(next.date)}`,
      rupees(next.left_cents), () => openEntry(id)),
    paid);
  row.dataset.row = String(id);
  return row;
}

function markBackDue(due) {
  const button = [...$("nav").children].find(b => b.dataset.panel === "back");
  button.classList.toggle("has-due", due);
  if (due) button.setAttribute("aria-label", "Coming back, payments due");
  else button.removeAttribute("aria-label");
}

function renderBackDue() {
  const due = state.entries
    .filter(e => e.status === "open" && e.plan?.next.due)
    .sort((a, b) => a.plan.next.date.localeCompare(b.plan.next.date));
  const error = errorLine();
  closeUpRows([$("back-due")], () => $("back-due").replaceChildren(
    ...(due.length ? [el("h2", { textContent: "Due now" }),
      ...due.map(e => dueEntryRow(e, error)), error] : [])));
  markBackDue(due.length > 0);
}
