// Monthly limits: the data side.
function checkLimits(value = { total_cents: null, by_category: {} }) {
  const isObject = v =>
    v !== null && typeof v === "object" && !Array.isArray(v);
  const isCents = n => isId(n) && n <= Number(MAX_CENTS);
  if (!isObject(value) || !isObject(value.by_category) ||
      (value.total_cents !== null && !isCents(value.total_cents)) ||
      !Object.entries(value.by_category).every(
        ([category, cents]) => CATEGORIES.includes(category) &&
          isCents(cents))) {
    throw new Error("limits are damaged");
  }
  return { total_cents: value.total_cents,
    by_category: { ...value.by_category } };
}

const getLimits = () => copy(store.limits);

// Replaces them all. An empty box means no limit.
async function setLimits({ total, by_category = {} }) {
  const none = value =>
    value === undefined || value === null || value === "";
  const limits = { total_cents: none(total) ? null : parseAmount(total),
    by_category: {} };
  for (const [category, value] of Object.entries(by_category)) {
    parseCategory(category);
    if (!none(value)) limits.by_category[category] = parseAmount(value);
  }
  await change(data => { data.limits = limits; });
  return null;
}
