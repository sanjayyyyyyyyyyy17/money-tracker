// The Savings screen, one goal's sheet, and the form that adds or edits one.
const goalSheet = makeSheet("goal-sheet");
const goalFormSheet = makeSheet("goal-form-sheet");
let shownGoal = null;

function goalRow(goal) {
  const { id, name, target_cents: target, saved_cents: saved } = goal;
  const left = saved >= target ? "All saved"
    : `${rupees(target - saved)} to go`;
  return keyed(el("button", { type: "button", className: "goal",
    onclick: () => openGoal(id) },
  el("span", { className: "goal-name", textContent: name }),
  drawGoalStick(saved, target),
  el("span", { className: "goal-line" },
    el("span", { textContent: `${rupees(saved)} of ${rupees(target)}` }),
    el("span", { textContent: left }))), String(id));
}

const noGoals = () => el("div", { className: "empty" },
  el("h2", { textContent: "Nothing to save for yet" }),
  el("p", { textContent: "Set a goal, like a new phone, and note what you " +
    "put aside for it. The money stays wherever you keep it." }));

function renderGoals() {
  const goals = listGoals();
  const sum = key => goals.reduce((total, goal) => total + goal[key], 0);
  $("savings-total").hidden = !goals.length;
  $("savings-aside").hidden = !goals.length;
  showTotal($("savings-total"), sum("saved_cents"));
  $("savings-aside").textContent = goals.length
    ? `Set aside, of ${rupees(sum("target_cents"))} for ` +
      counted(goals.length, "goal", "goals") : "";
  closeUpRows([$("goals")], () => $("goals").replaceChildren(
    ...(goals.length ? goals.map(goalRow) : [noGoals()])));
}

function goalStanding({ saved_cents: saved, target_cents: target }) {
  if (saved < target) {
    return `Saved, of ${rupees(target)}. ${rupees(target - saved)} to go.`;
  }
  if (saved === target) return `All ${rupees(target)} saved`;
  return `Saved. That's ${rupees(saved - target)} more than your ` +
    `${rupees(target)} goal.`;
}

function moveRows({ id, moves }, error) {
  if (!moves.length) return [];
  const sum = cents => cents > 0 ? rupees(cents) : `\u2212${rupees(-cents)}`;
  return [el("h3", { className: "day", textContent: "Added and taken out" }),
    ...moves.map(m => el("div", { className: "return" },
      el("span", { className: "what" },
        el("span", { textContent: shortDate(m.date) }),
        ...(m.note ? [el("small", { textContent: m.note })] : [])),
      el("span", { className: "sum", textContent: sum(m.cents) }),
      deleteLink("Delete this?", `/api/goals/${id}/moves/${m.id}`, error)))];
}

// Money put aside for a goal, or taken back out of it.
function openMove({ id, name }, out) {
  openPayment({
    title: out ? `Take out of ${name}` : `Add to ${name}`,
    save: out ? "Take money out" : "Add money",
    send: values => api("POST", `/api/goals/${id}/moves`,
      { ...values, out }) });
}

const deleteGoalQuestion = ({ name, moves }) => `Delete the ${name} goal?` +
  (moves.length ? " The record of what you saved for it goes too." : "");

function renderGoal(goal) {
  const { id, name, target_cents: target, saved_cents: saved } = goal;
  const error = errorLine();
  const button = (textContent, className, onclick) =>
    el("button", { type: "button", className, textContent, onclick });
  goalSheet.title.textContent = name;
  goalSheet.body.replaceChildren(
    sheetTotal(saved),
    asideLine(goalStanding(goal)),
    el("figure", { className: "goal-stick" }, drawGoalStick(saved, target)),
    error,
    button("Add money", "primary wide", () => openMove(goal, false)),
    ...(saved > 0 ? [button("Take money out", "wide",
      () => openMove(goal, true))] : []),
    el("div", { className: "entry-actions" },
      button("Edit", "", () => openGoalForm(goal)),
      deleteLink(deleteGoalQuestion(goal), `/api/goals/${id}`, error,
        "danger-text")),
    ...moveRows(goal, error));
}

function openGoal(id) {
  shownGoal = id;
  renderGoal(listGoals().find(g => g.id === id));
  goalSheet.open();
}

// After fresh data: the sheet follows it, or closes if the goal is gone.
function refreshGoal() {
  if (!goalSheet.dialog.open) return;
  const goal = listGoals().find(g => g.id === shownGoal);
  if (goal) redraw(goalSheet, () => renderGoal(goal));
  else goalSheet.close();
}

function openGoalForm(goal) {
  const amount = amountField(
    goal ? typedAmount(goal.target_cents) : "", "How much you need");
  const name = el("input", { type: "text", maxLength: 100,
    enterKeyHint: "done", autocomplete: "off", value: goal?.name ?? "" });
  const error = errorLine();
  const save = el("button",
    { className: "primary wide", textContent: "Save" });
  const form = el("form", { noValidate: true }, amount.node,
    labelled("What it's for", name), error, save);
  form.onsubmit = event => {
    event.preventDefault();
    runSheetAction([save], error, async () => {
      const body = { name: name.value, target: amount.read() };
      if (goal) await api("PUT", `/api/goals/${goal.id}`, body);
      else await api("POST", "/api/goals", body);
      goalFormSheet.close();
      await load();
    });
  };
  goalFormSheet.title.textContent = goal ? "Edit goal" : "New goal";
  goalFormSheet.body.replaceChildren(form);
  goalFormSheet.open();
  if (!goal) amount.node.querySelector("input").focus();
}

// Called when the app locks: no figure or name may stay in the page.
function clearGoals() {
  shownGoal = null;
  for (const id of ["savings-total", "savings-aside", "goals"]) {
    $(id).replaceChildren();
  }
}

$("add-goal").onclick = () => openGoalForm(null);
