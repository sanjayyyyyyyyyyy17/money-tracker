// Splitting a new purchase with friends, on the purchase sheet.
// Set once a share is typed by hand, so it is not written over.
let splitTyped = false;

const friendRows = () =>
  [...$("purchase-split").querySelectorAll(".friend")];
const shareText = input => input.value.replaceAll(",", "").trim();

// Null while the amount is empty or half typed.
function typedCents(input) {
  try {
    return parseAmount(shareText(input));
  } catch (failure) {
    return null;
  }
}

function fillShares(rows, total) {
  const all = $("purchase-split").querySelector('[value="all"]').checked;
  const people = all ? rows.length : rows.length + 1;
  const each = total === null ? 0 : Math.floor(total / people);
  // All for them: the leftover paise go to the first friends, one each.
  const extra = all && total !== null ? total - each * people : 0;
  rows.forEach((row, i) => {
    const cents = each + (i < extra ? 1 : 0);
    row.querySelector(".share").value =
      cents ? plain(cents).replace(/\.00$/, "") : "";
  });
}

function mineText(rows, total) {
  if (total === null) return "";
  const mine = rows.reduce((left, row) =>
    left - (typedCents(row.querySelector(".share")) ?? 0), total);
  if (mine < 0) return "The shares add up to more than the amount.";
  if (mine === 0) {
    return "None of this is your spending. It all goes to Coming back.";
  }
  return `Your share is ${rupees(mine)}. The rest goes to Coming back.`;
}

function updateSplit() {
  const rows = friendRows();
  if (!rows.length) return;
  const total = typedCents($("purchase-amount"));
  if (!splitTyped) fillShares(rows, total);
  $("split-mine").textContent = mineText(rows, total);
}

// A tap on the mode, even the one already chosen, fills the shares again.
function refillShares() {
  splitTyped = false;
  updateSplit();
}

function splitMode(value, text) {
  return el("label", { className: "tile" },
    el("input", { type: "radio", name: "split-mode", value,
      checked: value === "equal", onclick: refillShares }),
    el("span", { textContent: text }));
}

function removeFriend(row) {
  row.remove();
  if (friendRows().length) updateSplit();
  else resetSplit();
}

function friendRow() {
  const name = el("input", { type: "text", placeholder: "Name",
    enterKeyHint: "done", maxLength: 100, autocomplete: "off" });
  name.setAttribute("aria-label", "Friend's name");
  name.setAttribute("list", "people-names");
  const share = el("input", { type: "text", className: "share",
    inputMode: "decimal", autocomplete: "off", placeholder: "0",
    oninput: () => {
      splitTyped = true;
      updateSplit();
    } });
  share.setAttribute("aria-label", "Their share");
  const remove = el("button", { type: "button", className: "icon" },
    svgIcon("close"));
  remove.setAttribute("aria-label", "Remove");
  const row = el("div", { className: "friend" }, name, share, remove);
  remove.onclick = () => removeFriend(row);
  return row;
}

function openSplit() {
  const first = friendRow();
  const rows = el("div", {}, first);
  const add = el("button", { type: "button", className: "link",
    textContent: "Add another person", onclick: () => {
      rows.append(friendRow());
      updateSplit();
    } });
  $("purchase-split").replaceChildren(el("section", {},
    el("fieldset", {}, el("legend", { textContent: "Split" }),
      splitMode("equal", "Equally"), splitMode("all", "All for them")),
    rows, add,
    el("p", { className: "aside", id: "split-mine" }),
    el("button", { type: "button", className: "link",
      textContent: "Don't split", onclick: resetSplit })));
  fillPeopleNames();
  updateSplit();
  first.querySelector("input").focus();
}

// While a friend paid there is nothing to pay now, only to save.
function showFriendPaid(on) {
  const editing = Boolean(editingPurchase);
  const save = $("purchase-save");
  save.textContent = editing ? "Save changes"
    : on ? "Save purchase" : "Already paid";
  save.classList.toggle("primary", editing || on);
  $("purchase-pay").hidden = editing || on;
  showPayApp();
  if (on) $("pay-app-change").hidden = true;
}

function openPaidBy() {
  const name = el("input", { type: "text", id: "paid-by", maxLength: 100,
    enterKeyHint: "done", autocomplete: "off" });
  name.setAttribute("list", "people-names");
  $("purchase-split").replaceChildren(el("section", {},
    el("label", {}, el("span", { textContent: "Who paid?" }), name),
    el("p", { className: "aside", textContent:
      "This counts as your spending, and as money you owe them." }),
    el("button", { type: "button", className: "link",
      textContent: "I paid myself", onclick: resetSplit })));
  fillPeopleNames();
  showFriendPaid(true);
  name.focus();
}

// Back to closed: no name or share stays in the page.
function resetSplit() {
  splitTyped = false;
  const link = (textContent, onclick) => el("button",
    { type: "button", className: "link", textContent, onclick });
  $("purchase-split").replaceChildren(el("div", { className: "row" },
    link("Split with friends", openSplit),
    link("A friend paid for me", openPaidBy)));
  clearPeopleNames();
  showFriendPaid(false);
}

// What the sheet holds; empty when not split.
function splitShares() {
  return friendRows().map(row => ({
    name: row.querySelector("input").value.trim(),
    amount: shareText(row.querySelector(".share")) }));
}

$("purchase-amount").addEventListener("input", updateSplit);
