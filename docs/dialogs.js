// How dialogs close, shared by the app and the payment page.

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

// Same as the .2s in app.css.
const LEAVE_MS = 200;
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Leaves a picture of the dialog that slides down while the real one is
// already closed, so all logic stays immediate.
function slideAway(dialog) {
  if (calm() || !dialog.checkVisibility?.() ||
      typeof dialog.showPopover !== "function") return;
  const picture = dialog.cloneNode(true);
  // A copy doesn't keep what is chosen in a select.
  const chosen = dialog.querySelectorAll("select");
  picture.querySelectorAll("select").forEach((select, i) => {
    select.value = chosen[i].value;
  });
  picture.removeAttribute("open");
  picture.popover = "manual";
  picture.inert = true;
  picture.setAttribute("aria-hidden", "true");
  picture.classList.add("leaving");
  // A checked radio with the same name would uncheck the real one.
  picture.querySelectorAll("[name]")
    .forEach(node => node.removeAttribute("name"));
  picture.style.height = `${dialog.getBoundingClientRect().height}px`;
  // After, so that getElementById still finds the real one first.
  dialog.after(picture);
  // The top layer keeps it above other open sheets.
  picture.showPopover();
  picture.scrollTop = dialog.scrollTop;
  setTimeout(() => picture.remove(), LEAVE_MS);
}

function closeDialog(dialog) {
  if (!dialog.open) return;
  slideAway(dialog);
  dialog.close();
}

// Called when the app locks: no name or figure may stay.
const dropLeaving = () => document.querySelectorAll(".leaving")
  .forEach(node => node.remove());
