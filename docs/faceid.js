// Face ID unlock: a passkey whose PRF output wraps the data key.
const FACE_TIMEOUT_MS = 60000;
const CHALLENGE_BYTES = 32;
const PRF_SALT_BYTES = 32;
const USER_ID_BYTES = 16;
const ES256 = -7;
const RS256 = -257;
const FACE_UNSUPPORTED =
  "Face ID unlock isn't supported here (needs iOS 18 or later)";
const FACE_NO_KEY = "Face ID didn't return a key; use your PIN";
const FACE_CANCELLED = "Face ID was cancelled";
let faceRequest = null;

const isCancel = failure =>
  failure.name === "NotAllowedError" || failure.name === "AbortError";

function showFaceError(line, failure) {
  line.className = isCancel(failure) ? "muted" : "error";
  line.textContent = isCancel(failure) ? FACE_CANCELLED : failure.message;
}

async function faceAvailable() {
  if (!window.PublicKeyCredential) return false;
  try {
    return await PublicKeyCredential
      .isUserVerifyingPlatformAuthenticatorAvailable();
  } catch (failure) {
    console.warn("Face ID check failed: %s", failure.message);
    return false;
  }
}

function abortFace() {
  faceRequest?.abort();
  faceRequest = null;
}

// We do not verify assertion signatures: only the right PRF key decrypts.
async function faceSecret(face) {
  abortFace();
  faceRequest = new AbortController();
  const assertion = await navigator.credentials.get({
    signal: faceRequest.signal,
    publicKey: {
      challenge: randomBytes(CHALLENGE_BYTES),
      rpId: location.hostname,
      allowCredentials: [{ type: "public-key",
        id: fromB64(face.credential_id),
        transports: ["internal", "hybrid"] }],
      userVerification: "required",
      timeout: FACE_TIMEOUT_MS,
      extensions: { prf: { eval: { first: fromB64(face.prf_salt) } } }
    }
  });
  const secret = assertion.getClientExtensionResults().prf?.results?.first;
  if (!secret) throw new Error(FACE_NO_KEY);
  return secret;
}

// Returns the raw data key. The caller zeroes it when done.
async function rawKeyFromFace(face) {
  const kek = await faceKey(await faceSecret(face));
  try {
    return await unseal(kek, face);
  } catch (failure) {
    if (failure.name !== "OperationError") throw failure;
    throw new Error(FACE_NO_KEY, { cause: failure });
  }
}

const createPasskey = prfSalt => navigator.credentials.create({
  publicKey: {
    rp: { name: "Money Tracker", id: location.hostname },
    user: { id: randomBytes(USER_ID_BYTES), name: "money-tracker",
      displayName: "Money Tracker" },
    challenge: randomBytes(CHALLENGE_BYTES),
    pubKeyCredParams: [{ type: "public-key", alg: ES256 },
      { type: "public-key", alg: RS256 }],
    authenticatorSelection: { authenticatorAttachment: "platform",
      residentKey: "required", userVerification: "required" },
    timeout: FACE_TIMEOUT_MS,
    extensions: { prf: { eval: { first: prfSalt } } }
  }
});

async function storeFaceWrap(ids, secret, raw) {
  const kek = await faceKey(secret);
  const face = { ...ids, ...await seal(kek, raw) };
  updateVault(vault => { vault.face = face; });
  try {
    (await unseal(kek, readVault().face)).fill(0);
  } catch (failure) {
    updateVault(vault => { vault.face = null; });
    throw new Error(SAVE_ERROR, { cause: failure });
  }
}
