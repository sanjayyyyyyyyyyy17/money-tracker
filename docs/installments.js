// Paying a loan or a debt back in installments: the schedule. Nothing is
// stored per installment; which are done follows from what has been repaid.
const PLAN_EVERY = ["week", "month"];
const PLAN_MOST = 600;

// Number 1 falls on the start date.
function installmentDate({ every, start }, number) {
  return every === "week"
    ? isoDay(Date.parse(start) + (number - 1) * WEEK_DAYS * DAY_MS)
    : monthsOn(start, number - 1);
}

const installmentCount = ({ each_cents, base_cents }, amount_cents) =>
  Math.ceil((amount_cents - base_cents) / each_cents);

// Throws for a plan too long to keep, or with a date that can't be read back.
function checkPlanLength(plan, amount_cents) {
  const count = installmentCount(plan, amount_cents);
  if (count > PLAN_MOST) {
    throw new Error(`That's more than ${PLAN_MOST} installments`);
  }
  parseDate(installmentDate(plan, count));
}

// The schedule with what is still missing of each installment; the missing
// parts add up to what is still outstanding. Null without a plan.
function planOf({ plan, amount_cents }, repaid) {
  if (!plan) return null;
  const { every, start, each_cents, base_cents } = plan;
  const planned = amount_cents - base_cents;
  const count = installmentCount(plan, amount_cents);
  const rows = Array.from({ length: count }, (_, i) => {
    const before = i * each_cents;
    const cents = Math.min(each_cents, planned - before);
    const missing = Math.max(0, base_cents + before + cents - repaid);
    // Below base, an earlier return was deleted: installment 1 takes that on.
    return { number: i + 1, date: installmentDate(plan, i + 1), cents,
      left_cents: i ? Math.min(cents, missing) : missing };
  });
  const first = rows.find(row => row.left_cents);
  return { every, start, each_cents, count,
    done: rows.filter(row => !row.left_cents).length, rows,
    next: first ? { ...first, due: first.date <= today() } : null };
}

// The plan as typed, for an entry that has had `repaid` of it paid back.
function parsePlan(body, amount_cents, repaid) {
  if (!PLAN_EVERY.includes(body?.every)) throw new Error("Choose how often");
  const start = parseDate(body.start);
  const each = parseAmount(body.each);
  const left = amount_cents - repaid;
  if (left <= 0) throw new Error("Nothing is left to pay back");
  if (each > left) {
    throw new Error(`That's more than what's left (${plain(left)})`);
  }
  checkPlanLength({ every: body.every, start, each_cents: each,
    base_cents: repaid }, amount_cents);
  return { every: body.every, start, each };
}

// What is stored on the entry.
function newPlan(body, amount_cents, repaid) {
  const { every, start, each } = parsePlan(body, amount_cents, repaid);
  return { every, start, each_cents: each, base_cents: repaid };
}

// The stored plan of a backup's entry.
function checkPlan(plan, kept, label) {
  const bad = new Error(`${label} has bad installments`);
  const { every, start, each_cents, base_cents } = plan ?? {};
  if (kept.kind === "investment" || !PLAN_EVERY.includes(every) ||
      !isDate(start) || !isId(each_cents) || each_cents > Number(MAX_CENTS) ||
      !Number.isSafeInteger(base_cents) || base_cents < 0 ||
      base_cents >= kept.amount_cents) {
    throw bad;
  }
  const clean = { every, start, each_cents, base_cents };
  try {
    checkPlanLength(clean, kept.amount_cents);
  } catch (failure) {
    throw bad;
  }
  return { ...kept, plan: clean };
}
