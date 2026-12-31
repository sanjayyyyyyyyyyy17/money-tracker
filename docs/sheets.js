// Bottom sheets built from script, and the fields they share.
const sheets = [];
const peopleNames = el("datalist", { id: "people-names" });
$("app").append(peopleNames);

// A tap beside a sheet closes it, unless something was typed into it.
function closeOnOutsideTap(dialog, close) {
  let typed = false;
  dialog.addEventListener("input", () => { typed = true; });
  dialog.addEventListener("close", () => { typed = false; });
  dialog.addEventListener("click", ({ target, clientX: x, clientY: y }) => {
    if (target !== dialog || typed) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (x < left || x > right || y < top || y > bottom) close();
  });
}

// The keyboard's return key puts the keyboard away. It must not save a form
// that is still being filled in.
document.addEventListener("keydown", event => {
  if (event.key !== "Enter" || !event.target.matches("dialog input")) return;
  event.preventDefault();
  event.target.blur();
});

// Closing by any route empties the sheet, so no name stays in the page.
function makeSheet(id) {
  const title = el("h2", { id: `${id}-title` });
  const body = el("div", { className: "sheet-body" });
  const shut = el("button", { type: "button", className: "icon" },
    svgIcon("close"));
  shut.setAttribute("aria-label", "Close");
  const dialog = el("dialog", { id },
    el("div", { className: "sheet-head" }, title, shut), body);
  dialog.setAttribute("aria-labelledby", title.id);
  const empty = () => {
    title.textContent = "";
    body.replaceChildren();
  };
  const sheet = { dialog, title, body,
    open() {
      if (!dialog.open) dialog.showModal();
    },
    close() {
      if (dialog.open) dialog.close();
      empty();
    } };
  shut.onclick = sheet.close;
  closeOnOutsideTap(dialog, sheet.close);
  // The event comes late: the sheet may have been opened again by then.
  dialog.addEventListener("close", () => {
    if (!dialog.open) empty();
  });
  $("app").append(dialog);
  sheets.push(sheet);
  return sheet;
}

const closeSheets = () => sheets.forEach(sheet => sheet.close());

// Draws a sheet again after a change, with its list still open if it was.
function redraw({ body }, render) {
  const open = body.querySelector("details")?.open;
  render();
  const list = body.querySelector("details");
  if (open && list) list.open = true;
}

// Resolves to whether it worked. The buttons stay off while it runs.
async function runSheetAction(buttons, errorNode, action) {
  errorNode.textContent = "";
  buttons.forEach(b => { b.disabled = true; });
  let done = false;
  try {
    await action();
    done = true;
  } catch (failure) {
    errorNode.textContent = failure.message;
  }
  buttons.forEach(b => { b.disabled = false; });
  return done;
}

function errorLine() {
  const node = el("p", { className: "error" });
  node.setAttribute("role", "alert");
  return node;
}

const asideLine = text => el("p", { className: "aside", textContent: text });
const labelled = (caption, input) =>
  el("label", {}, el("span", { textContent: caption }), input);
// Cents as they are typed: no ".00".
const typedAmount = cents => plain(cents).replace(/\.00$/, "");

function amountField(value, caption = "Amount") {
  const input = el("input", { type: "text", inputMode: "decimal",
    autocomplete: "off", placeholder: "0", value });
  const rupee = el("span", { textContent: "\u20B9" });
  rupee.setAttribute("aria-hidden", "true");
  const node = labelled(caption,
    el("span", { className: "money" }, rupee, input));
  node.className = "amount";
  // People type 1,200 the way it is printed.
  const read = () => {
    const text = input.value.replaceAll(",", "").trim();
    if (!text) throw new Error("Enter an amount");
    return text;
  };
  return { node, read };
}

function dateAndNote(day, text) {
  const date = el("input", { type: "date", value: day });
  const note = el("input", { type: "text", maxLength: 500,
    enterKeyHint: "done", autocomplete: "off", value: text });
  const node = el("div", { className: "pair" }, labelled("Date", date),
    labelled("Note (optional)", note));
  return { node, date, note };
}

function fillPeopleNames() {
  peopleNames.replaceChildren(...listPeople(state.entries)
    .map(person => el("option", { value: person.name })));
}

const clearPeopleNames = () => peopleNames.replaceChildren();
