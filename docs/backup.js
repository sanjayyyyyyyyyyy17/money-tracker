// Encrypted export, import, and erasing everything.
const LAST_BACKUP_KEY = "money-tracker-last-backup";
const STALE_BACKUP_DAYS = 30;
const DAY_MS = 86400000;
const REVOKE_DELAY_MS = 60000;
// Above what the phone's storage can hold, so every export can come back.
const MAX_BACKUP_BYTES = 8 * 1024 * 1024;
const BACKUP_FORMAT = "money-tracker-backup";
const BACKUP_VERSION = 2;
const BACKUP_AAD = "money-tracker-backup-v2";
const INVALID_BACKUP = "This file isn't a valid backup: ";
let pendingBackup = null;
let pendingExport = null;
let exportTurn = 0;

function renderBackupStatus() {
  let last = null;
  try {
    last = localStorage.getItem(LAST_BACKUP_KEY);
  } catch (failure) {
    $("backup-error").textContent = failure.message;
  }
  if (!isDate(last)) last = null;
  const records = store.entries.length + store.expenses.length +
    store.goals.length;
  const stale = records > 0 && (!last ||
    (Date.parse(today()) - Date.parse(last)) / DAY_MS > STALE_BACKUP_DAYS);
  const line = $("last-backup");
  line.textContent = last ? `Last backup: ${shortDate(last)}`
    : "No backup yet";
  line.className = stale ? "error" : "muted";
}

function download(file) {
  const url = URL.createObjectURL(file);
  el("a", { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

async function encryptBackup(pin, text) {
  const salt = randomBytes(SALT_BYTES);
  const kek = await pinKey(pin, salt, PIN_ITERATIONS);
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION,
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations: PIN_ITERATIONS,
      salt: toB64(salt) },
    ...await seal(kek, utf8(text), BACKUP_AAD) });
}

// Returns null if the app locked while the file was being prepared.
async function backupFile(pin) {
  (await unwrapWithPin(pin, readVault().pin)).fill(0);
  if (!dataKey) return null;
  const sealed = await encryptBackup(pin, JSON.stringify(store, null, 2));
  return new File([sealed], `money-tracker-backup-${today()}.json`,
    { type: "application/json" });
}

function closeExport() {
  exportTurn++;
  pendingExport = null;
  $("export-save").hidden = true;
}

const exportError = ({ message }) => [WRONG_PIN, NO_PIN].includes(message)
  ? message : "Couldn't export the backup: " + message;
const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Step one builds the file. Sharing it needs a fresh tap, so it is step two.
async function exportBackup(event) {
  event.preventDefault();
  closeExport();
  const turn = exportTurn;
  $("backup-error").textContent = "";
  $("export").disabled = true;
  try {
    const file = await backupFile($("export-pin").value);
    if (file && turn === exportTurn) {
      pendingExport = file;
      $("export-save").hidden = false;
    }
  } catch (failure) {
    $("backup-error").textContent = exportError(failure);
  }
  $("export").disabled = false;
}

// Runs from a tap. Nothing may be awaited before the share call.
async function saveBackup() {
  const file = pendingExport;
  if (!file) return;
  $("backup-error").textContent = "";
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file],
        title: "Money tracker backup" });
    } else {
      download(file);
    }
  } catch (failure) {
    if (!["AbortError", "NotAllowedError"].includes(failure.name)) {
      $("backup-error").textContent = exportError(failure);
    }
    return;
  }
  if (pendingExport === file) {
    closeExport();
    $("export-pin").value = "";
  }
  try {
    localStorage.setItem(LAST_BACKUP_KEY, today());
  } catch (failure) {
    $("backup-error").textContent = SAVE_ERROR;
  }
  if (dataKey) renderBackupStatus();
}

async function decryptBackup(pin, backup) {
  if (!pin) throw new Error(NO_PIN);
  const damaged = "it is damaged or incomplete";
  const iterations = backup.kdf?.iterations;
  if (!Number.isSafeInteger(iterations) || iterations <= 0) {
    throw new Error(INVALID_BACKUP + damaged);
  }
  try {
    const kek = await pinKey(pin, fromB64(backup.kdf.salt), iterations);
    const bytes = await unseal(kek, backup, BACKUP_AAD);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (failure) {
    throw new Error(failure.name === "OperationError"
      ? "Wrong PIN for this backup" : INVALID_BACKUP + damaged,
    { cause: failure });
  }
}

async function applyBackup(raw) {
  let data;
  try {
    data = checkBackup(raw);
  } catch (failure) {
    $("backup-error").textContent = INVALID_BACKUP + failure.message;
    return;
  }
  const counts = [counted(data.entries.length, "entry", "entries"),
    counted(data.expenses.length + data.payments.length, "purchase",
      "purchases")];
  if (data.goals.length) {
    counts.push(counted(data.goals.length, "savings goal", "savings goals"));
  }
  const last = counts.pop();
  const what = `${counts.join(", ")} and ${last}`;
  if (!dataKey || !confirm("Replace everything on this phone with " +
      `${what} from the backup?`)) return;
  try {
    await change(next => { Object.assign(next, data); });
  } catch (failure) {
    $("backup-error").textContent = failure.message;
    return;
  }
  await load();
  if (dataKey) $("backup-done").textContent = `Restored ${what}.`;
}

function closeImport() {
  $("backup-done").textContent = "";
  pendingBackup = null;
  $("import-pin").value = "";
  $("import-form").hidden = true;
}

async function importBackup(file) {
  $("backup-error").textContent = "";
  closeImport();
  if (file.size > MAX_BACKUP_BYTES) {
    $("backup-error").textContent = INVALID_BACKUP + "it is too large";
    return;
  }
  let raw;
  try {
    raw = JSON.parse(await file.text());
  } catch (failure) {
    $("backup-error").textContent = INVALID_BACKUP + (
      failure instanceof SyntaxError
        ? "it isn't readable JSON" : failure.message);
    return;
  }
  if (!dataKey) return;
  if (raw?.format === BACKUP_FORMAT && raw.version === BACKUP_VERSION) {
    pendingBackup = raw;
    $("import-form").hidden = false;
    $("import-pin").focus();
    return;
  }
  await applyBackup(raw);
}

async function importEncrypted(event) {
  event.preventDefault();
  $("backup-error").textContent = "";
  if (!pendingBackup) return;
  let raw;
  try {
    raw = await decryptBackup($("import-pin").value, pendingBackup);
  } catch (failure) {
    $("backup-error").textContent = failure.message;
    $("import-pin").value = "";
    return;
  }
  closeImport();
  await applyBackup(raw);
}

function eraseAll() {
  if (!confirm("Erase every purchase, entry, return and savings goal " +
    "on this phone?")) return;
  if (!confirm("This can't be undone. Erase everything?")) return;
  const owned = [VAULT_KEY, LOCKOUT_KEY, LAST_BACKUP_KEY, UPI_APP_KEY];
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(STORE_KEY) || owned.includes(key)) {
        localStorage.removeItem(key);
      }
    }
  } catch (failure) {
    $("banner").textContent = "Couldn't erase: " + failure.message;
    return;
  }
  lock();
}

$("export-form").onsubmit = exportBackup;
$("export-save").onclick = saveBackup;
$("import-form").onsubmit = importEncrypted;
$("import-cancel").onclick = () => {
  closeImport();
  $("backup-error").textContent = "";
};
$("erase").onclick = eraseAll;
$("forgot-erase").onclick = eraseAll;
$("import").onclick = () => $("import-file").click();
$("import-file").onchange = async event => {
  const [file] = event.target.files;
  if (file) await importBackup(file);
  event.target.value = "";
};
