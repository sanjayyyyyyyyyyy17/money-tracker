// The Security box and the Face ID offer shown after setup.
const PIN_PATTERN = /^\d{4}$/;
const PIN_RULE = "PIN must be 4 digits";
const PIN_MISMATCH = "The PINs don't match";

async function renderSecurity() {
  const canUse = await faceAvailable();
  if (!dataKey) return;
  const on = Boolean(readVault()?.face);
  $("face-unavailable").hidden = canUse;
  $("face-on-form").hidden = !canUse || on ||
    faceFlow?.view === settingsView;
  $("face-on-state").hidden = !on;
  $("change-face").hidden = !canUse || !on;
  if (on) $("face-offer").hidden = true;
}

async function offerFace() {
  const canUse = await faceAvailable();
  if (dataKey) $("face-offer").hidden = !canUse;
}

// Turning Face ID on is done in steps, so that each passkey call follows its
// own tap: iOS refuses one that comes long after the tap.
const FACE_IDLE_MS = 2 * 60 * 1000;
const FACE_CONTINUE = "Continue with Face ID";
const FACE_CONFIRM = "Confirm with Face ID";
const FACE_RETRY = "Face ID was cancelled. Tap to try again.";
const faceView = (name, pin, line) => ({ form: $(`${name}-form`),
  pin: $(pin), step: $(`${name}-step`), next: $(`${name}-next`),
  line: $(line) });
const offerView = faceView("offer", "offer-pin", "offer-error");
const settingsView = faceView("face-on", "face-pin", "face-error");
let pendingFaceRaw = null;
let faceFlow = null;
let faceTurn = 0;

// Every ending comes through here: the raw key is zeroed and dropped.
function endFace() {
  faceTurn++;
  pendingFaceRaw?.fill(0);
  pendingFaceRaw = null;
  if (!faceFlow) return;
  const { view, timer, busy } = faceFlow;
  faceFlow = null;
  clearTimeout(timer);
  if (busy) abortFace();
  view.next.disabled = false;
  view.step.hidden = true;
  view.form.hidden = false;
}

function waitForTap(label) {
  clearTimeout(faceFlow.timer);
  faceFlow.timer = setTimeout(endFace, FACE_IDLE_MS);
  faceFlow.busy = false;
  faceFlow.view.next.disabled = false;
  if (label) faceFlow.view.next.textContent = label;
}

async function startFace(event, view) {
  event.preventDefault();
  endFace();
  const turn = faceTurn;
  const button = event.submitter;
  const pin = view.pin.value;
  view.pin.value = "";
  view.line.textContent = "";
  button.disabled = true;
  try {
    const raw = await unwrapWithPin(pin, readVault().pin);
    if (turn !== faceTurn) {
      raw.fill(0);
    } else {
      pendingFaceRaw = raw;
      faceFlow = { view, prfSalt: randomBytes(PRF_SALT_BYTES), ids: null };
      view.form.hidden = true;
      view.step.hidden = false;
      waitForTap(FACE_CONTINUE);
    }
  } catch (failure) {
    showFaceError(view.line, failure);
  }
  button.disabled = false;
}

// Returns the PRF output, or nothing when a second tap is needed for it.
function newPasskeySecret(flow, credential) {
  const prf = credential.getClientExtensionResults().prf;
  if (prf?.enabled !== true) throw new Error(FACE_UNSUPPORTED);
  flow.ids = { credential_id: toB64(credential.rawId),
    prf_salt: toB64(flow.prfSalt) };
  // Safari often returns no PRF result at creation time.
  return prf.results?.first;
}

async function finishFace(flow, secret) {
  const raw = pendingFaceRaw.slice();
  try {
    await storeFaceWrap(flow.ids, secret, raw);
  } finally {
    raw.fill(0);
  }
  if (faceFlow !== flow) return;
  endFace();
  $("face-offer").hidden = true;
  await renderSecurity();
}

// Runs from a tap. Nothing may be awaited before the passkey call.
async function continueFace() {
  const flow = faceFlow;
  if (!flow || flow.busy) return;
  const confirming = Boolean(flow.ids);
  flow.busy = true;
  flow.view.next.disabled = true;
  flow.view.line.textContent = "";
  try {
    const result = await (confirming
      ? faceSecret(flow.ids) : createPasskey(flow.prfSalt));
    if (faceFlow !== flow) return;
    const secret = confirming ? result : newPasskeySecret(flow, result);
    if (secret) await finishFace(flow, secret);
    else waitForTap(FACE_CONFIRM);
  } catch (failure) {
    if (faceFlow !== flow) return;
    if (failure.name === "NotAllowedError") {
      flow.view.line.className = "muted";
      flow.view.line.textContent = FACE_RETRY;
      waitForTap();
    } else {
      showFaceError(flow.view.line, failure);
      endFace();
    }
  }
}

function turnOffFace() {
  $("face-error").textContent = "";
  try {
    updateVault(vault => { vault.face = null; });
  } catch (failure) {
    $("face-error").textContent = failure.message;
  }
  renderSecurity();
}

function chosenPin(pin, again) {
  if (!PIN_PATTERN.test(pin)) throw new Error(PIN_RULE);
  if (pin !== again) throw new Error(PIN_MISMATCH);
  return pin;
}

// authorise() resolves to the raw data key, from the old PIN or Face ID.
async function changePin(authorise) {
  const line = $("change-error");
  const buttons = $("change-form").querySelectorAll("button");
  line.textContent = "";
  $("change-done").textContent = "";
  buttons.forEach(b => { b.disabled = true; });
  try {
    const pin = chosenPin($("new-pin").value, $("new-pin-again").value);
    const raw = await authorise();
    try {
      const wrap = await wrapWithPin(pin, raw);
      updateVault(vault => { vault.pin = wrap; });
      closeExport();  // a file prepared earlier uses the old PIN
    } finally {
      raw.fill(0);
    }
    $("change-form").reset();
    $("change-done").textContent = "PIN changed";
  } catch (failure) {
    showFaceError(line, failure);
  }
  buttons.forEach(b => { b.disabled = false; });
}

function resetSecurity() {
  endFace();
  for (const id of ["change-form", "face-on-form", "offer-form",
    "export-form"]) $(id).reset();
  for (const id of ["change-error", "change-done", "face-error",
    "offer-error"]) $(id).textContent = "";
  $("face-offer").hidden = true;
}

$("change-form").onsubmit = event => {
  event.preventDefault();
  changePin(() => unwrapWithPin($("current-pin").value, readVault().pin));
};
$("change-face").onclick = () =>
  changePin(() => rawKeyFromFace(readVault().face));
$("face-on-form").onsubmit = event => startFace(event, settingsView);
$("offer-form").onsubmit = event => startFace(event, offerView);
offerView.next.onclick = continueFace;
settingsView.next.onclick = continueFace;
$("face-on-cancel").onclick = () => {
  endFace();
  $("face-error").textContent = "";
};
function skipOffer() {
  endFace();
  $("offer-form").reset();
  $("offer-error").textContent = "";
  $("face-offer").hidden = true;
}
$("offer-skip").onclick = skipOffer;
$("offer-cancel").onclick = skipOffer;
$("face-off").onclick = turnOffFace;
