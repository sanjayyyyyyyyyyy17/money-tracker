// First run: choosing the PIN and moving old plaintext data.
function showSetup() {
  stopCountdown();
  $("locked").hidden = true;
  $("setup").hidden = false;
  $("setup").reset();
  $("setup-error").textContent = "";
}

function removePlaintext() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key === STORE_KEY || key.startsWith(CORRUPT_PREFIX)) {
        localStorage.removeItem(key);
      }
    }
  } catch (failure) {
    $("storage-banner").textContent =
      "Couldn't remove the old unencrypted copy: " + failure.message;
  }
}

// Moves any plaintext data into a new vault. Plaintext that fails the
// check is left where it is, so nothing is lost.
async function setUpVault(pin) {
  const old = localStorage.getItem(STORE_KEY);
  let data = emptyData();
  let damaged = "";
  if (old !== null) {
    try {
      data = checkBackup(JSON.parse(old));
    } catch (failure) {
      damaged = failure.message;
    }
  }
  dataKey = await createVault(pin, data);
  store = data;
  showApp();
  if (damaged) {
    $("storage-banner").textContent = "The data saved on this phone is " +
      `damaged (${damaged}). It was left as it is and the app started empty.`;
  } else {
    removePlaintext();
  }
  offerFace();
}

async function submitSetup(event) {
  event.preventDefault();
  const button = $("setup").querySelector("button");
  $("setup-error").textContent = "";
  button.disabled = true;
  try {
    const pin = chosenPin($("setup-pin").value, $("setup-pin-again").value);
    if (vaultExists()) boot(true);
    else await setUpVault(pin);
    $("setup").reset();
  } catch (failure) {
    $("setup-error").textContent = failure.message;
  }
  button.disabled = false;
}

$("setup").onsubmit = submitSetup;
