// Envelope encryption. A random data key encrypts the entries; that key is
// stored only wrapped, once by the PIN and optionally once by Face ID.
const VAULT_KEY = "money-tracker-vault-v1";
const PIN_ITERATIONS = 600000;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const DATA_AAD = "money-tracker-data-v1";
const FACE_INFO = "money-tracker face unlock v1";
const WRONG_PIN = "Wrong PIN";
const NO_PIN = "Enter your PIN";
const B64_CHUNK = 0x8000;

const utf8 = text => new TextEncoder().encode(text);
const randomBytes = count => crypto.getRandomValues(new Uint8Array(count));
const fromB64 = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

function toB64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  // In chunks: spreading a large array into one call overflows the stack.
  for (let i = 0; i < bytes.length; i += B64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + B64_CHUNK));
  }
  return btoa(binary);
}

const gcm = (iv, aad) => aad
  ? { name: "AES-GCM", iv, additionalData: utf8(aad) }
  : { name: "AES-GCM", iv };

async function seal(key, bytes, aad) {
  const iv = randomBytes(IV_BYTES);
  const ct = await crypto.subtle.encrypt(gcm(iv, aad), key, bytes);
  return { iv: toB64(iv), ct: toB64(ct) };
}

async function unseal(key, box, aad) {
  return new Uint8Array(await crypto.subtle.decrypt(
    gcm(fromB64(box.iv), aad), key, fromB64(box.ct)));
}

async function deriveKey(secret, params) {
  const base = await crypto.subtle.importKey("raw", secret, params.name,
    false, ["deriveKey"]);
  return crypto.subtle.deriveKey(params, base,
    { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const pinKey = (pin, salt, iterations) => deriveKey(utf8(pin),
  { name: "PBKDF2", hash: "SHA-256", salt, iterations });

const faceKey = secret => deriveKey(secret, { name: "HKDF",
  hash: "SHA-256", salt: new Uint8Array(0), info: utf8(FACE_INFO) });

async function wrapWithPin(pin, raw) {
  const salt = randomBytes(SALT_BYTES);
  const kek = await pinKey(pin, salt, PIN_ITERATIONS);
  return { salt: toB64(salt), iterations: PIN_ITERATIONS,
    ...await seal(kek, raw) };
}

// Returns the raw data key. The caller zeroes it when done.
async function unwrapWithPin(pin, wrap) {
  if (!pin) throw new Error(NO_PIN);
  const kek = await pinKey(pin, fromB64(wrap.salt), wrap.iterations);
  try {
    return await unseal(kek, wrap);
  } catch (failure) {
    if (failure.name !== "OperationError") throw failure;
    throw new Error(WRONG_PIN, { cause: failure });
  }
}

const importDataKey = raw => crypto.subtle.importKey("raw", raw, "AES-GCM",
  false, ["encrypt", "decrypt"]);

const vaultExists = () => localStorage.getItem(VAULT_KEY) !== null;

function readVault() {
  const raw = localStorage.getItem(VAULT_KEY);
  return raw === null ? null : JSON.parse(raw);
}

function writeVault(vault) {
  try {
    localStorage.setItem(VAULT_KEY, JSON.stringify(vault));
  } catch (failure) {
    throw new Error(SAVE_ERROR, { cause: failure });
  }
}

// Read and write with no await between, so no other change is overwritten.
function updateVault(apply) {
  const vault = readVault();
  if (!vault) throw new Error(SAVE_ERROR);
  apply(vault);
  writeVault(vault);
}

const sealStore = (key, data) =>
  seal(key, utf8(JSON.stringify(data)), DATA_AAD);

async function openStore(key, box) {
  const bytes = await unseal(key, box, DATA_AAD);
  return checkBackup(JSON.parse(new TextDecoder().decode(bytes)));
}

// Opens the stored data with a raw data key, then zeroes the key bytes.
async function openVault(raw) {
  try {
    const key = await importDataKey(raw);
    return { key, data: await openStore(key, readVault().data) };
  } catch (failure) {
    throw new Error("The data saved on this phone is damaged " +
      `(${failure.message || failure.name})`, { cause: failure });
  } finally {
    raw.fill(0);
  }
}

// Writes a new vault and reads it back. Returns the data key.
async function createVault(pin, data) {
  const raw = randomBytes(KEY_BYTES);
  try {
    const key = await importDataKey(raw);
    writeVault({ version: 1, pin: await wrapWithPin(pin, raw), face: null,
      data: await sealStore(key, data) });
    try {
      await openStore(key, readVault().data);
    } catch (failure) {
      localStorage.removeItem(VAULT_KEY);
      throw new Error(SAVE_ERROR, { cause: failure });
    }
    return key;
  } finally {
    raw.fill(0);
  }
}
