// Savings goals: the data side. No money moves; this keeps count.
function checkGoals(value = []) {
  const damaged = () => { throw new Error("savings goals are damaged"); };
  const isObject = v => v !== null && typeof v === "object";
  const kept = (parse, given) => {
    try {
      return parse(given);
    } catch (failure) {
      return damaged();
    }
  };
  const max = Number(MAX_CENTS);
  const seen = new Set();
  const freshId = id => {
    if (!isId(id) || seen.has(id)) damaged();
    seen.add(id);
    return id;
  };
  const move = row => {
    if (!isObject(row)) damaged();
    const { cents, date } = row;
    if (!Number.isSafeInteger(cents) || cents === 0 ||
        Math.abs(cents) > max || !isDate(date)) damaged();
    return { id: freshId(row.id), cents, date,
      note: kept(parseNote, row.note) };
  };
  if (!Array.isArray(value)) damaged();
  return value.map(row => {
    if (!isObject(row)) damaged();
    const { target_cents, created_at } = row;
    if (!isId(target_cents) || target_cents > max ||
        typeof created_at !== "string" || !Array.isArray(row.moves)) {
      damaged();
    }
    const goal = { id: freshId(row.id), name: kept(parseName, row.name),
      target_cents, created_at, moves: row.moves.map(move) };
    const saved = savedIn(goal);
    if (saved < 0 || saved > max) damaged();
    return goal;
  });
}

const savedIn = goal => goal.moves.reduce((sum, m) => sum + m.cents, 0);

// Goals still being saved for come first, each group in the order added.
function listGoals() {
  const reached = goal => goal.saved_cents >= goal.target_cents;
  return copy(store.goals)
    .map(goal => ({ ...goal, saved_cents: savedIn(goal),
      moves: goal.moves.sort((a, b) => byDate(b, a)) }))
    .sort((a, b) => reached(a) - reached(b));
}

const parseGoal = body => ({ name: parseName(body.name),
  target_cents: parseAmount(body.target) });

async function createGoal(body) {
  const values = parseGoal(body);
  await change(data => {
    data.goals.push({ id: data.next_goal_id++, ...values,
      created_at: timestamp(), moves: [] });
  });
  return null;
}

async function updateGoal(id, body) {
  const values = parseGoal(body);
  await change(data => { Object.assign(findRow(data.goals, id), values); });
  return null;
}

// More than this could not be read back from storage.
function refuseTooMuch(cents) {
  if (cents > Number(MAX_CENTS)) throw new Error("Amount is too large");
}

async function moveGoal(id, { amount, date, note, out }) {
  const cents = parseAmount(amount);
  const values = { date: parseDate(date), note: parseNote(note) };
  await change(data => {
    const goal = findRow(data.goals, id);
    const saved = savedIn(goal);
    if (out && cents > saved) {
      throw new Error(`That's more than you've saved (${plain(saved)})`);
    }
    if (!out) refuseTooMuch(saved + cents);
    goal.moves.push({ id: data.next_goal_id++,
      cents: out ? -cents : cents, ...values });
  });
  return null;
}

async function deleteGoal(id) {
  await change(data => {
    findRow(data.goals, id);
    data.goals = data.goals.filter(g => g.id !== id);
  });
  return null;
}

async function deleteMove(goalId, moveId) {
  await change(data => {
    const goal = findRow(data.goals, goalId);
    const rest = savedIn(goal) - findRow(goal.moves, moveId).cents;
    if (rest < 0) {
      throw new Error("That would leave less than nothing. " +
        "Delete what you took out first.");
    }
    refuseTooMuch(rest);
    goal.moves = goal.moves.filter(m => m.id !== moveId);
  });
  return null;
}

function goalRoute(method, url, body) {
  const goal = /^\/api\/goals\/(\d{1,18})$/.exec(url);
  const moves = /^\/api\/goals\/(\d{1,18})\/moves$/.exec(url);
  const move = /^\/api\/goals\/(\d{1,18})\/moves\/(\d{1,18})$/.exec(url);
  if (url === "/api/goals" && method === "GET") return listGoals();
  if (url === "/api/goals" && method === "POST") return createGoal(body);
  if (goal && method === "PUT") return updateGoal(Number(goal[1]), body);
  if (goal && method === "DELETE") return deleteGoal(Number(goal[1]));
  if (moves && method === "POST") return moveGoal(Number(moves[1]), body);
  if (move && method === "DELETE") {
    return deleteMove(Number(move[1]), Number(move[2]));
  }
  throw notFound();
}
