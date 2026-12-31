// The lock screen, wrong-PIN waits and auto-lock. Loaded last.
const LOCKOUT_KEY = "money-tracker-lockout";
const FREE_TRIES = 5;
const FIRST_WAIT_MS = 30000;
const MAX_WAIT_MS = 15 * 60 * 1000;
const LOCK_AFTER_MS = 5 * 60 * 1000;
const TICK_MS = 1000;
const NO_FACE_HERE = "Face ID unlock isn't available on this device";
const AUTO_FACE_TRIES = 2;
const FACE_WAITING = "Waiting for Face ID";
const FACE_FELL_BACK = "Face ID didn't work. Enter your PIN.";
let countdown = null;
let faceRun = null;  // the automatic tries under way, if any
let hiddenAt = 0;

function readLockout() {
  const none = { fails: 0, until: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem(LOCKOUT_KEY));
    return Number.isSafeInteger(saved?.fails) &&
      Number.isFinite(saved.until) ? saved : none;
  } catch (failure) {
    console.warn("Unreadable lockout record: %s", failure.message);
    return none;
  }
}

function recordWrongPin() {
  const fails = readLockout().fails + 1;
  const wait = fails < FREE_TRIES ? 0
    : Math.min(FIRST_WAIT_MS * 2 ** (fails - FREE_TRIES), MAX_WAIT_MS);
  try {
    localStorage.setItem(LOCKOUT_KEY,
      JSON.stringify({ fails, until: wait && Date.now() + wait }));
  } catch (failure) {
    $("lock-note").textContent = SAVE_ERROR;
  }
}

function stopCountdown() {
  clearInterval(countdown);
  countdown = null;
  $("unlock-pin").disabled = false;
}

function showWait() {
  stopCountdown();
  const { until } = readLockout();
  if (until <= Date.now()) return;
  const tick = () => {
    const left = until - Date.now();
    if (left <= 0) {
      stopCountdown();
      $("lock-error").textContent = "";
      return;
    }
    $("unlock-pin").disabled = true;
    $("lock-error").textContent = "Too many wrong PINs. Try again in " +
      `${Math.ceil(left / TICK_MS)} s`;
  };
  countdown = setInterval(tick, TICK_MS);
  tick();
}

function showApp() {
  stopCountdown();
  hiddenAt = 0;
  $("landing").hidden = true;
  $("lock-view").hidden = true;
  $("app").hidden = false;
  $("lock-button").hidden = false;
  $("unlock-pin").value = "";
  $("add").querySelector("form")?.remove();
  $("add").append(entryForm(null));
  load().then(askNext);
  renderSecurity();
}

async function unlockWith(raw) {
  const { key, data } = await openVault(raw);
  if (dataKey) return;
  faceRun = null;
  abortFace();
  dataKey = key;
  store = data;
  try {
    localStorage.removeItem(LOCKOUT_KEY);
  } catch (failure) {
    console.warn("Lockout not cleared: %s", failure.message);
  }
  showApp();
}

async function submitPin() {
  const input = $("unlock-pin");
  if (readLockout().until > Date.now()) return showWait();
  const pin = input.value;
  input.disabled = true;
  $("lock-error").textContent = "";
  $("lock-note").textContent = "";
  try {
    await unlockWith(await unwrapWithPin(pin, readVault().pin));
  } catch (failure) {
    if (failure.message === WRONG_PIN) recordWrongPin();
    $("lock-error").textContent = failure.message;
  }
  input.value = "";
  input.disabled = false;
  if (dataKey) return;
  showWait();
  input.focus();
}

async function faceUnlock() {
  $("lock-note").textContent = "";
  try {
    await unlockWith(await rawKeyFromFace(readVault().face));
  } catch (failure) {
    if (dataKey || failure.name === "AbortError") return;
    if (failure.name === "NotAllowedError") {
      $("lock-note").textContent = FACE_CANCELLED;
    } else {
      $("lock-error").textContent = failure.message;
    }
  }
}

// While Face ID is being tried, the PIN is one tap away behind use-pin.
function showPinField(shown) {
  $("unlock-field").hidden = !shown;
  $("forgot").hidden = !shown;
  $("use-pin").hidden = shown;
}

function endFaceRun() {
  faceRun = null;
  abortFace();
  showPinField(true);
}

// Asks for Face ID by itself, then hands over to the PIN. iOS may refuse a
// prompt that no tap asked for; that counts as a try, so nobody gets stuck.
async function autoFace(face) {
  const run = {};
  faceRun = run;
  showPinField(false);
  $("face-unlock").hidden = true;
  $("lock-error").textContent = "";
  $("lock-note").textContent = FACE_WAITING;
  let note = FACE_FELL_BACK;
  for (let tries = 0; tries < AUTO_FACE_TRIES; tries++) {
    try {
      const raw = await rawKeyFromFace(face);
      if (faceRun !== run) return raw.fill(0);
      return await unlockWith(raw);
    } catch (failure) {
      if (faceRun !== run) return;
      if (failure.name === "NotAllowedError") continue;
      $("lock-error").textContent = failure.message;
      note = "";
      break;
    }
  }
  endFaceRun();
  leaveLanding();
  $("face-unlock").hidden = false;
  $("lock-note").textContent = note;
  $("unlock-pin").focus();
}

async function showFaceButton(face, tryNow) {
  const canUse = Boolean(face) && await faceAvailable();
  if (dataKey) return;
  $("face-unlock").hidden = !canUse;
  if (face && !canUse) $("lock-note").textContent = NO_FACE_HERE;
  if (canUse && tryNow && document.visibilityState === "visible") {
    autoFace(face);
  }
}

function showLockScreen(tryFace) {
  endFaceRun();
  $("setup").hidden = true;
  $("locked").hidden = false;
  $("face-unlock").hidden = true;
  $("forgot-help").hidden = true;
  $("lock-note").textContent = "";
  $("lock-error").textContent = "";
  $("unlock-pin").value = "";
  let face = null;
  try {
    face = readVault().face;
  } catch (failure) {
    $("lock-error").textContent =
      `The data saved on this phone is damaged (${failure.message})`;
  }
  $("forgot-text").textContent = face
    ? "Unlock with Face ID, then use Change PIN"
    : "A forgotten PIN can't be recovered.";
  showWait();
  showFaceButton(face, tryFace);
}

// Shows the landing page, with setup or the lock screen ready behind it.
function boot(tryFace) {
  let exists;
  try {
    exists = vaultExists();
  } catch (failure) {
    $("storage-banner").textContent =
      "Couldn't read the data saved on this phone: " + failure.message;
    return;
  }
  showLanding(exists);
  if (exists) showLockScreen(tryFace);
  else showSetup();
}

// Forgets the key and takes every figure and name out of the page.
function lock(tryFace = false) {
  abortFace();
  dataKey = null;
  store = emptyData();
  state.entries = [];
  state.expanded.clear();
  $("app").hidden = true;
  $("lock-button").hidden = true;
  for (const id of ["cards", "headline", "split", "list", "banner",
    "storage-banner", "backup-error", "last-backup"]) {
    $(id).replaceChildren();
  }
  $("search").value = "";
  $("add").querySelector("form")?.remove();
  clearSpending();
  closeImport();
  closeExport();
  resetSecurity();
  boot(tryFace);
}

function lockIfAway() {
  if (dataKey && hiddenAt && Date.now() - hiddenAt >= LOCK_AFTER_MS) lock(true);
}

// The privacy class covers the figures in the app switcher.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    // A prompt that hides the page must not start another on its way back.
    hiddenAt = faceRun ? 0 : Date.now();
    document.body.classList.add("privacy");
    return;
  }
  if (dataKey) lockIfAway();
  else if (hiddenAt && !$("locked").hidden) {
    const wasOnPin = $("landing").hidden;
    boot(true);
    if (wasOnPin) leaveLanding();
  }
  document.body.classList.remove("privacy");
});
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  lockIfAway();
  document.body.classList.remove("privacy");
});

// Another open copy of the app saved: pick up its data instead of
// overwriting it on our next save.
window.addEventListener("storage", async event => {
  if (event.key !== VAULT_KEY && event.key !== null) return;
  if (!dataKey) return boot(false);
  // Erased in the other copy.
  if (!vaultExists()) return lock();
  const key = dataKey;
  try {
    const data = await openStore(key, readVault().data);
    if (dataKey !== key) return;
    store = data;
    load();
    renderSecurity();
  } catch (failure) {
    console.warn("Saved data changed and can't be read: %s", failure.name);
    lock();
  }
});

$("unlock-pin").oninput = event => {
  const input = event.target;
  input.value = input.value.replace(/\D/g, "");
  if (input.value.length === input.maxLength) submitPin();
};
$("face-unlock").onclick = faceUnlock;
$("use-pin").onclick = () => {
  endFaceRun();
  $("face-unlock").hidden = false;
  $("lock-note").textContent = "";
  $("unlock-pin").focus();
};
$("forgot").onclick = () => {
  $("forgot-help").hidden = !$("forgot-help").hidden;
};
$("lock-button").onclick = () => lock();
$("lock-now").onclick = () => lock();
boot(true);
