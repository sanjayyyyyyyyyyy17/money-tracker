// The bar after a one-tap change: says what was recorded and takes it back.
const UNDO_MS = 10000;
let undoable = null;

function hideUndo() {
  clearTimeout(undoable?.timer);
  undoable = null;
  $("undo").replaceChildren();
}

// `before` is the store as it was. Every change makes a new one, so the bar
// goes as soon as anything else is saved.
function offerUndo(text, before) {
  hideUndo();
  $("undo").replaceChildren(el("span", { textContent: text }),
    el("button", { type: "button", className: "link", textContent: "Undo",
      onclick: takeBack }));
  undoable = { before, after: store, timer: setTimeout(hideUndo, UNDO_MS) };
}

function dropOldUndo() {
  if (undoable && undoable.after !== store) hideUndo();
}

async function takeBack() {
  const { before, after } = undoable;
  hideUndo();
  try {
    await change(data => {
      if (store !== after) throw new Error("something else was saved since");
      Object.assign(data, copy(before));
    });
  } catch (failure) {
    $("banner").textContent = "Couldn't undo: " + failure.message;
    return;
  }
  await load();
}
